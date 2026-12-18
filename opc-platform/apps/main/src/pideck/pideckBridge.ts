import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { ChannelInboundMessage } from '../channels/types';
import {
  PideckClient,
  PideckError,
  type PideckMessage,
  type PideckPendingUiRequest,
  type PideckSession,
  type PideckState,
} from './pideckClient';
import { matchProjectInText, parseProjectMappings, type ProjectAliasMapping } from './projectMatch';

export const PIDECK_BRIDGE_OWNER_QQ = '2296794234';
export const PIDECK_BRIDGE_OWNER_ADDRESS = `milky:dm:${PIDECK_BRIDGE_OWNER_QQ}`;
export const PIDECK_BRIDGE_ONEBOT_ADDRESS = `onebot:dm:${PIDECK_BRIDGE_OWNER_QQ}`;

const STATE_VERSION = 1;
const MAX_MESSAGE_LINKS = 500;
const MAX_PENDING_LINKS = 200;
const FAILURE_NOTICE_INTERVAL_MS = 60_000;
const RECENT_SESSION_LIMIT = 10;
const NOTIFICATION_BODY_LIMIT = 1800;
const POLL_INTERVAL_MS = 30_000;
const SSE_RETRY_MIN_MS = 1_000;
const SSE_RETRY_MAX_MS = 30_000;

const SHORT_CODE_RE = /^#(\d{1,6})(?=\s|$)/;

interface BridgeSessionEntry {
  shortCode: number;
  title?: string;
  projectId?: string;
}

interface PendingUiEntry {
  requestId: string;
  sessionId: string;
  agentId: string;
  runtimeGeneration: number;
  method: string;
  title: string;
  options?: string[];
  outboundMessageId?: string;
  notifiedAt: number;
}

interface BridgeStateFile {
  version: number;
  nextShortCode: number;
  lastBotSessionId?: string;
  sessions: Record<string, BridgeSessionEntry>;
  messageToSession: Record<string, string>;
  messageToPending: Record<string, string>;
  pendingUi: Record<string, PendingUiEntry>;
  notifiedPending: Record<string, true>;
  notifiedMessages: Record<string, string>;
}

type BridgeCommand =
  | { name: 'new'; arg: string }
  | { name: 'sessions' }
  | { name: 'use'; arg: string }
  | { name: 'current' };

export interface PiDeckBridgeDeps {
  statePath: string;
  appDataDir: string;
  readUserDoc: () => string;
  sendDm: (text: string, address?: string) => Promise<{ ok: boolean; messageId?: string; error?: string }>;
  fetchImpl?: typeof fetch;
}

function createEmptyState(): BridgeStateFile {
  return {
    version: STATE_VERSION,
    nextShortCode: 1,
    sessions: {},
    messageToSession: {},
    messageToPending: {},
    pendingUi: {},
    notifiedPending: {},
    notifiedMessages: {},
  };
}

function asStringRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: Record<string, string> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (typeof raw === 'string' && raw) out[key] = raw;
  }
  return out;
}

function asNotifiedRecord(value: unknown): Record<string, true> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: Record<string, true> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (raw) out[key] = true;
  }
  return out;
}

function asSessionsRecord(value: unknown): Record<string, BridgeSessionEntry> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: Record<string, BridgeSessionEntry> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!raw || typeof raw !== 'object') continue;
    const entry = raw as Record<string, unknown>;
    if (typeof entry.shortCode !== 'number' || !Number.isInteger(entry.shortCode)) continue;
    out[key] = {
      shortCode: entry.shortCode,
      ...(typeof entry.title === 'string' ? { title: entry.title } : {}),
      ...(typeof entry.projectId === 'string' ? { projectId: entry.projectId } : {}),
    };
  }
  return out;
}

function asPendingRecord(value: unknown): Record<string, PendingUiEntry> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: Record<string, PendingUiEntry> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!raw || typeof raw !== 'object') continue;
    const entry = raw as Record<string, unknown>;
    if (
      typeof entry.requestId !== 'string' ||
      typeof entry.sessionId !== 'string' ||
      typeof entry.agentId !== 'string' ||
      typeof entry.runtimeGeneration !== 'number' ||
      typeof entry.method !== 'string'
    ) {
      continue;
    }
    out[key] = {
      requestId: entry.requestId,
      sessionId: entry.sessionId,
      agentId: entry.agentId,
      runtimeGeneration: entry.runtimeGeneration,
      method: entry.method,
      title: typeof entry.title === 'string' ? entry.title : '',
      ...(Array.isArray(entry.options)
        ? { options: entry.options.filter((item): item is string => typeof item === 'string') }
        : {}),
      ...(typeof entry.outboundMessageId === 'string'
        ? { outboundMessageId: entry.outboundMessageId }
        : {}),
      notifiedAt: typeof entry.notifiedAt === 'number' ? entry.notifiedAt : 0,
    };
  }
  return out;
}

function pruneRecord(record: Record<string, string>, max: number): void {
  const keys = Object.keys(record);
  for (let index = 0; index < keys.length - max; index += 1) {
    const key = keys[index];
    if (key !== undefined) delete record[key];
  }
}

function toTimeMs(value: number | string | undefined): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function truncate(text: string, limit: number): string {
  if (text.length <= limit) return text;
  return `${text.slice(0, limit)}…（已截断，完整内容见 PiDeck）`;
}

function hashText(text: string): string {
  return crypto.createHash('sha1').update(text).digest('hex').slice(0, 16);
}

export function stripThinking(text: string): string {
  return text
    .replace(/<think(?:ing)?(?:\s[^>]*)?>[\s\S]*?<\/think(?:ing)?>/gi, '')
    .replace(/<think(?:ing)?(?:\s[^>]*)?>[\s\S]*$/i, '')
    .replace(/<\/think(?:ing)?>/gi, '')
    .trim();
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function summarizeTitle(text: string): string | undefined {
  const firstLine = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  if (!firstLine) return undefined;
  const cleaned = firstLine.replace(/[`*_>#]/g, '').trim();
  if (!cleaned) return undefined;
  return cleaned.length > 30 ? `${cleaned.slice(0, 30)}…` : cleaned;
}

function splitLeadingShortCode(text: string): { code: number | null; rest: string } {
  const match = SHORT_CODE_RE.exec(text);
  if (!match) return { code: null, rest: text };
  const code = Number(match[1]);
  return { code: Number.isSafeInteger(code) ? code : null, rest: text.slice(match[0].length).trim() };
}

function parseCommand(text: string): BridgeCommand | null {
  const trimmed = text.trim();
  const newMatch = /^\/new(?:\s+([\s\S]*))?$/i.exec(trimmed);
  if (newMatch) return { name: 'new', arg: (newMatch[1] ?? '').trim() };
  if (/^\/sessions$/i.test(trimmed)) return { name: 'sessions' };
  const useMatch = /^\/use\s+([\s\S]+)$/i.exec(trimmed);
  if (useMatch) return { name: 'use', arg: (useMatch[1] ?? '').trim() };
  if (/^\/current$/i.test(trimmed)) return { name: 'current' };
  return null;
}

function parseConfirm(text: string): boolean | null {
  const normalized = text.trim().toLowerCase().replace(/[。.!！?？\s]+$/g, '');
  if (!normalized) return null;
  if (/^(?:是|是的|对|对的|好|好的|行|可以|确认|确定|同意|嗯|嗯嗯|yes|y|ok|okay|true|1)$/.test(normalized)) {
    return true;
  }
  if (/^(?:否|不是|不对|不|不要|不行|取消|拒绝|不同意|no|n|false|0)$/.test(normalized)) return false;
  return null;
}

function parseSelect(text: string, options: readonly string[]): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const numeric = /^#?(\d{1,3})$/.exec(trimmed);
  if (numeric) {
    const picked = options[Number(numeric[1]) - 1];
    if (picked !== undefined) return picked;
  }
  const lower = trimmed.toLowerCase();
  const exact = options.find((option) => option === trimmed);
  if (exact !== undefined) return exact;
  const exactLower = options.find((option) => option.toLowerCase() === lower);
  if (exactLower !== undefined) return exactLower;
  const partial = options.find(
    (option) => option.toLowerCase().includes(lower) || lower.includes(option.toLowerCase()),
  );
  return partial ?? null;
}

function buildUiResponse(entry: PendingUiEntry, text: string): Record<string, unknown> | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  switch (entry.method) {
    case 'confirm': {
      const confirmed = parseConfirm(trimmed);
      return confirmed === null ? null : { confirmed };
    }
    case 'select': {
      const picked = parseSelect(trimmed, entry.options ?? []);
      return picked === null ? null : { value: picked };
    }
    case 'input':
    case 'editor':
    case 'batch_ask':
      return { value: trimmed };
    default:
      return { value: trimmed };
  }
}

function pendingHint(entry: PendingUiEntry, label: string): string {
  if (entry.method === 'select' && (entry.options?.length ?? 0) > 0) {
    const lines = [`请回复序号或选项文本（${label}）：`];
    (entry.options ?? []).forEach((option, index) => lines.push(`${index + 1}. ${option}`));
    return lines.join('\n');
  }
  if (entry.method === 'confirm') return `请回复「是」或「否」（${label}）。`;
  return `请直接回复内容来回答${label}的提问。`;
}

function describeUiResponse(entry: PendingUiEntry, payload: Record<string, unknown>): string {
  if (entry.method === 'confirm') return payload.confirmed === true ? '是' : '否';
  return truncate(String(payload.value ?? ''), 80);
}

function toPendingEntry(req: PideckPendingUiRequest, notifiedAt: number): PendingUiEntry {
  return {
    requestId: req.requestId,
    sessionId: req.sessionId,
    agentId: req.agentId,
    runtimeGeneration: req.runtimeGeneration,
    method: req.method,
    title: typeof req.title === 'string' ? req.title : '',
    ...(Array.isArray(req.options)
      ? { options: req.options.filter((option): option is string => typeof option === 'string') }
      : {}),
    notifiedAt,
  };
}

function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

export class PiDeckBridge {
  private readonly client: PideckClient;
  private readonly state: BridgeStateFile;
  private latestState: PideckState | null = null;
  private prevRuntimeStatus = new Map<string, string>();
  private baselineReady = false;
  private queue: Promise<void> = Promise.resolve();
  private controller: AbortController | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private recentSessionIds: string[] = [];
  private readonly locallyCreated = new Map<string, number>();
  private readonly lastNoticeAt = new Map<string, number>();
  private connectionIssueLogged = false;
  private polling = false;
  private activeDmAddress: string | null = null;

  constructor(private readonly deps: PiDeckBridgeDeps) {
    this.client = new PideckClient({
      appDataDir: deps.appDataDir,
      ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
    });
    this.state = this.loadState();
  }

  private loadState(): BridgeStateFile {
    let raw: string;
    try {
      raw = fs.readFileSync(this.deps.statePath, 'utf8');
    } catch {
      return createEmptyState();
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return createEmptyState();
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return createEmptyState();
    const record = parsed as Record<string, unknown>;
    const sessions = asSessionsRecord(record.sessions);
    const maxShortCode = Object.values(sessions).reduce(
      (max, entry) => Math.max(max, entry.shortCode),
      0,
    );
    const storedNext =
      typeof record.nextShortCode === 'number' && Number.isInteger(record.nextShortCode)
        ? record.nextShortCode
        : 1;
    return {
      version: STATE_VERSION,
      nextShortCode: Math.max(storedNext, maxShortCode + 1, 1),
      ...(typeof record.lastBotSessionId === 'string'
        ? { lastBotSessionId: record.lastBotSessionId }
        : {}),
      sessions,
      messageToSession: asStringRecord(record.messageToSession),
      messageToPending: asStringRecord(record.messageToPending),
      pendingUi: asPendingRecord(record.pendingUi),
      notifiedPending: asNotifiedRecord(record.notifiedPending),
      notifiedMessages: asStringRecord(record.notifiedMessages),
    };
  }

  private persist(): void {
    try {
      fs.mkdirSync(path.dirname(this.deps.statePath), { recursive: true });
      const tmpPath = `${this.deps.statePath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(this.state, null, 2), 'utf8');
      fs.renameSync(tmpPath, this.deps.statePath);
    } catch (error) {
      console.warn('[pideck] 保存桥接状态失败', describeError(error));
    }
  }

  start(): void {
    if (this.controller) return;
    const controller = new AbortController();
    this.controller = controller;
    void this.runEvents(controller.signal);
    this.pollTimer = setInterval(() => {
      void this.pollOnce();
    }, POLL_INTERVAL_MS);
    this.pollTimer.unref();
    void this.pollOnce();
  }

  stop(): void {
    this.controller?.abort();
    this.controller = null;
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    this.baselineReady = false;
    this.prevRuntimeStatus = new Map();
  }

  async handleDirectMessage(message: ChannelInboundMessage): Promise<boolean> {
    if (message.chatKind !== 'p2p') return false;
    if (message.channelId !== 'milky' && message.channelId !== 'onebot') return false;
    if (message.senderId !== PIDECK_BRIDGE_OWNER_QQ) return false;
    const text = message.text.trim();
    if (!text) return true;
    this.activeDmAddress = message.replyTarget.address;
    try {
      await this.processDm(text, message);
    } catch (error) {
      console.warn('[pideck] 处理 QQ 私聊消息失败', describeError(error));
      await this.reportFailure('internal', `处理消息失败：${describeError(error)}`);
    }
    return true;
  }

  private async pollOnce(): Promise<void> {
    if (this.polling) return;
    this.polling = true;
    try {
      const state = await this.client.getState();
      this.noteConnectionOk();
      this.enqueueSnapshot(state);
    } catch (error) {
      this.noteConnectionIssue(error);
    } finally {
      this.polling = false;
    }
  }

  private async runEvents(signal: AbortSignal): Promise<void> {
    let delayMs = SSE_RETRY_MIN_MS;
    while (!signal.aborted) {
      try {
        await this.client.streamState((state) => this.enqueueSnapshot(state), signal);
        delayMs = SSE_RETRY_MIN_MS;
      } catch (error) {
        if (signal.aborted) break;
        this.noteConnectionIssue(error);
      }
      if (signal.aborted) break;
      await wait(delayMs, signal);
      delayMs = Math.min(delayMs * 2, SSE_RETRY_MAX_MS);
    }
  }

  private noteConnectionIssue(error: unknown): void {
    if (this.connectionIssueLogged) return;
    this.connectionIssueLogged = true;
    console.warn('[pideck] PiDeck Web 服务当前不可用', describeError(error));
  }

  private noteConnectionOk(): void {
    if (!this.connectionIssueLogged) return;
    this.connectionIssueLogged = false;
    console.warn('[pideck] PiDeck Web 服务已连接');
  }

  private enqueueSnapshot(state: PideckState): void {
    this.queue = this.queue
      .then(() => this.applySnapshot(state))
      .catch((error) => {
        console.warn('[pideck] 处理状态快照失败', describeError(error));
      });
  }

  private runSnapshot(state: PideckState): Promise<void> {
    const task = this.queue.then(() => this.applySnapshot(state));
    this.queue = task.catch((error) => {
      console.warn('[pideck] 处理状态快照失败', describeError(error));
    });
    return task;
  }

  private async applySnapshot(state: PideckState): Promise<void> {
    const previous = this.prevRuntimeStatus;
    const next = new Map<string, string>();
    for (const runtime of state.runtimes) {
      if (!runtime || typeof runtime.sessionId !== 'string') continue;
      next.set(runtime.sessionId, typeof runtime.status === 'string' ? runtime.status : 'idle');
    }
    this.latestState = state;
    this.rememberTitles(state);
    const firstSnapshot = !this.baselineReady;
    this.baselineReady = true;
    this.prevRuntimeStatus = next;
    await this.syncPending(state);
    if (firstSnapshot) return;
    for (const [sessionId, previousStatus] of previous) {
      const currentStatus = next.get(sessionId);
      const wasActive = previousStatus === 'running' || previousStatus === 'starting';
      const nowQuiet = currentStatus === 'idle' || currentStatus === undefined;
      if (!wasActive || !nowQuiet) continue;
      await this.notifyRoundFinished(sessionId);
    }
  }

  private rememberTitles(state: PideckState): void {
    for (const session of state.sessions) {
      const entry = this.state.sessions[session.id];
      if (!entry) continue;
      if (typeof session.title === 'string' && session.title.trim()) {
        entry.title = session.title.trim();
      }
      if (typeof session.projectId === 'string' && session.projectId) {
        entry.projectId = session.projectId;
      }
    }
  }

  private async syncPending(state: PideckState): Promise<void> {
    const requests = state.pendingUiRequests;
    const liveIds = new Set<string>();
    for (const request of requests) {
      if (request && typeof request.requestId === 'string') liveIds.add(request.requestId);
    }
    let changed = false;
    for (const requestId of Object.keys(this.state.pendingUi)) {
      if (!liveIds.has(requestId)) {
        delete this.state.pendingUi[requestId];
        changed = true;
      }
    }
    for (const requestId of Object.keys(this.state.notifiedPending)) {
      if (!liveIds.has(requestId)) {
        delete this.state.notifiedPending[requestId];
        changed = true;
      }
    }
    for (const request of requests) {
      if (!request || typeof request.requestId !== 'string' || typeof request.sessionId !== 'string') {
        continue;
      }
      if (this.state.notifiedPending[request.requestId] === true) continue;
      const entry = toPendingEntry(request, 0);
      this.state.pendingUi[request.requestId] = entry;
      const delivered = await this.notifyPending(entry);
      if (delivered) {
        this.state.notifiedPending[request.requestId] = true;
        changed = true;
      }
    }
    if (changed) this.persist();
  }

  private async notifyPending(entry: PendingUiEntry): Promise<boolean> {
    const label = this.labelFor(entry.sessionId);
    const lines = [`${label} 需要你回答`, '', entry.title.trim() || '（没有标题）'];
    const options = entry.options ?? [];
    if (entry.method === 'select' && options.length > 0) {
      lines.push(
        '',
        ...options.map((option, index) => `${index + 1}. ${option}`),
        '',
        '回复序号或选项文本即可。',
      );
    } else if (entry.method === 'confirm') {
      lines.push('', '回复「是」或「否」。');
    } else {
      lines.push('', '直接回复这条消息即可作答。');
    }
    const result = await this.sendDm(lines.join('\n'));
    if (!result.ok) {
      console.warn('[pideck] 发送待回答提问失败', result.error ?? '未知错误');
      return false;
    }
    entry.notifiedAt = Date.now();
    if (result.messageId) {
      entry.outboundMessageId = result.messageId;
      this.recordMessageLink(result.messageId, entry.sessionId);
      this.state.messageToPending[result.messageId] = entry.requestId;
      pruneRecord(this.state.messageToPending, MAX_PENDING_LINKS);
    }
    this.setLastBotSession(entry.sessionId);
    return true;
  }

  private async notifyRoundFinished(sessionId: string): Promise<void> {
    let messages: PideckMessage[];
    try {
      messages = await this.client.getMessages(sessionId);
    } catch (error) {
      console.warn('[pideck] 读取会话消息失败', sessionId, describeError(error));
      return;
    }
    let last: PideckMessage | null = null;
    let body = '';
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const message = messages[index];
      if (!message || message.role !== 'assistant') continue;
      if (typeof message.text !== 'string') continue;
      const cleaned = stripThinking(message.text);
      if (!cleaned) continue;
      last = message;
      body = cleaned;
      break;
    }
    if (!last) return;
    const messageKey =
      typeof last.id === 'string' && last.id ? last.id : `${last.timestamp ?? ''}:${hashText(body)}`;
    if (this.state.notifiedMessages[sessionId] === messageKey) return;
    const text = `${this.labelFor(sessionId)}\n${truncate(body, NOTIFICATION_BODY_LIMIT)}`;
    const result = await this.sendDm(text);
    if (!result.ok) {
      console.warn('[pideck] 发送会话完成通知失败', result.error ?? '未知错误');
      return;
    }
    if (result.messageId) this.recordMessageLink(result.messageId, sessionId);
    this.state.notifiedMessages[sessionId] = messageKey;
    this.setLastBotSession(sessionId);
    this.persist();
  }

  private async ensureState(): Promise<PideckState | null> {
    if (this.latestState) return this.latestState;
    try {
      const state = await this.client.getState();
      await this.runSnapshot(state);
      this.noteConnectionOk();
      return this.latestState;
    } catch (error) {
      this.noteConnectionIssue(error);
      return null;
    }
  }

  private async processDm(text: string, message: ChannelInboundMessage): Promise<void> {
    const command = parseCommand(text);
    if (command) {
      await this.runCommand(command);
      return;
    }

    const { code: explicitCode, rest } = splitLeadingShortCode(text);
    let explicitSessionId: string | null = null;
    if (explicitCode !== null) {
      explicitSessionId = this.findSessionByShortCode(explicitCode);
      if (!explicitSessionId) {
        await this.sendPlain(`没找到短号 #${explicitCode} 对应的会话，发 /sessions 查看最近会话。`);
        return;
      }
      if (!rest) {
        await this.switchToSession(explicitSessionId);
        return;
      }
    }

    const replyTo = message.replyToMessageId;
    const anchorSessionId = replyTo ? (this.state.messageToSession[replyTo] ?? null) : null;
    const anchorPendingId = replyTo ? (this.state.messageToPending[replyTo] ?? null) : null;
    const body = rest;

    let sessionId =
      explicitSessionId ??
      (anchorSessionId && this.sessionAlive(anchorSessionId) ? anchorSessionId : null);
    let creating = false;
    let createProjectId: string | null = null;

    if (!sessionId) {
      const last = this.state.lastBotSessionId ?? null;
      const lastAlive = last !== null && this.sessionAlive(last);
      const state = this.latestState;
      const mentionedProjectId = state ? this.matchProject(body, state) : null;
      const currentProjectId = lastAlive && last ? this.projectIdOfSession(last) : undefined;
      const otherProject = Boolean(mentionedProjectId && mentionedProjectId !== currentProjectId);
      if (!lastAlive || otherProject) {
        creating = true;
        createProjectId = mentionedProjectId ?? currentProjectId ?? null;
      } else {
        sessionId = last;
      }
    }

    if (sessionId) {
      const pending = this.findPendingForSession(sessionId, anchorPendingId);
      if (pending) {
        await this.answerPending(pending, body);
        return;
      }
    }

    if (creating || !sessionId) {
      const state = await this.ensureState();
      const projectId = createProjectId ?? (state ? this.defaultProjectId(state) : null);
      if (!projectId) {
        if (!state) {
          await this.reportUnreachable();
        } else {
          await this.sendPlain('无法新建 PiDeck 会话：PiDeck 里没有可用的项目。');
        }
        return;
      }
      const title = summarizeTitle(body);
      let created: PideckSession | undefined;
      try {
        const result = await this.client.createSession(projectId, title);
        created = result.session;
      } catch (error) {
        await this.reportRequestFailure(error);
        return;
      }
      const createdId = created?.id;
      if (!createdId) {
        await this.reportRequestFailure(new PideckError('bad-response', 'PiDeck 未返回新建会话的 id'));
        return;
      }
      const createdTitle =
        (typeof created?.title === 'string' && created.title.trim()) || title || '新会话';
      this.locallyCreated.set(createdId, Date.now());
      this.ensureShortCode(createdId, createdTitle, projectId);
      try {
        await this.client.sendPrompt(createdId, this.newRequestId(), body);
      } catch (error) {
        this.forgetMissingSession(createdId, error);
        await this.reportRequestFailure(error);
        return;
      }
      this.setLastBotSession(createdId);
      this.persist();
      await this.sendWithSession(`已新建${this.labelFor(createdId)}`, createdId);
      return;
    }

    try {
      await this.client.sendPrompt(sessionId, this.newRequestId(), body);
    } catch (error) {
      this.forgetMissingSession(sessionId, error);
      await this.reportRequestFailure(error);
      return;
    }
    await this.sendWithSession(`已发到${this.labelFor(sessionId)}`, sessionId);
  }

  private async runCommand(command: BridgeCommand): Promise<void> {
    const state = await this.ensureState();
    switch (command.name) {
      case 'new':
        await this.commandNew(command.arg, state);
        break;
      case 'sessions':
        await this.commandSessions(state);
        break;
      case 'use':
        await this.commandUse(command.arg, state);
        break;
      case 'current':
        await this.commandCurrent();
        break;
    }
  }

  private async commandNew(arg: string, state: PideckState | null): Promise<void> {
    const mentioned = arg && state ? this.matchProject(arg, state) : null;
    const projectId =
      mentioned ?? (state ? this.sandboxProjectId(state) ?? this.defaultProjectId(state) : null);
    if (!projectId) {
      if (!state) {
        await this.reportUnreachable();
      } else {
        await this.sendPlain('无法新建 PiDeck 会话：PiDeck 里没有可用的项目。');
      }
      return;
    }
    let created: PideckSession | undefined;
    try {
      const result = await this.client.createSession(projectId, arg || undefined);
      created = result.session;
    } catch (error) {
      await this.reportRequestFailure(error);
      return;
    }
    const createdId = created?.id;
    if (!createdId) {
      await this.reportRequestFailure(new PideckError('bad-response', 'PiDeck 未返回新建会话的 id'));
      return;
    }
    const title =
      (typeof created?.title === 'string' && created.title.trim()) || arg || '新会话';
    this.locallyCreated.set(createdId, Date.now());
    this.ensureShortCode(createdId, title, projectId);
    this.setLastBotSession(createdId);
    this.persist();
    await this.sendWithSession(`已新建${this.labelFor(createdId)}`, createdId);
  }

  private async commandSessions(state: PideckState | null): Promise<void> {
    if (!state) {
      await this.reportUnreachable();
      return;
    }
    this.refreshRecentSessionIds(state);
    const list = this.recentSessionIds
      .map((sessionId) => state.sessions.find((session) => session.id === sessionId))
      .filter((session): session is PideckSession => Boolean(session));
    if (list.length === 0) {
      await this.sendPlain('PiDeck 里还没有会话，发 /new 新建会话（命令必须带斜杠 /）。');
      return;
    }
    const runtimeStatus = new Map<string, string>();
    for (const runtime of state.runtimes) {
      if (runtime && typeof runtime.sessionId === 'string') {
        runtimeStatus.set(runtime.sessionId, runtime.status ?? 'idle');
      }
    }
    const pendingSessions = new Set(state.pendingUiRequests.map((request) => request.sessionId));
    const lines = ['最近会话：'];
    list.forEach((session, index) => {
      const label = this.labelFor(session.id);
      const status = pendingSessions.has(session.id)
        ? '等待回答'
        : this.statusLabel(runtimeStatus.get(session.id));
      const current = session.id === this.state.lastBotSessionId ? '（当前）' : '';
      lines.push(`${index + 1}. ${label}${current} · ${status}`);
    });
    lines.push(
      '',
      '回复 /use 序号 或 /use #短号 切换；发 /new [项目 标题] 新建会话，不带项目或项目匹配不到时落到 sandbox 项目。',
      '以上命令必须带斜杠 / 开头。',
    );
    await this.sendPlain(lines.join('\n'));
    this.persist();
  }

  private async commandUse(arg: string, state: PideckState | null): Promise<void> {
    const trimmed = arg.trim();
    let sessionId: string | null = null;
    const shortMatch = /^#?(\d{1,6})$/.exec(trimmed);
    if (shortMatch && trimmed.startsWith('#')) {
      sessionId = this.findSessionByShortCode(Number(shortMatch[1]));
    } else if (shortMatch) {
      if (state) this.refreshRecentSessionIds(state);
      sessionId = this.recentSessionIds[Number(shortMatch[1]) - 1] ?? null;
    } else {
      sessionId = this.findSessionByTitle(trimmed, state);
    }
    if (!sessionId) {
      await this.sendPlain(`没找到要切换的会话：${trimmed}。发 /sessions 查看最近会话。`);
      return;
    }
    await this.switchToSession(sessionId);
  }

  private async commandCurrent(): Promise<void> {
    const sessionId = this.state.lastBotSessionId;
    if (!sessionId) {
      await this.sendPlain(
        '当前没有绑定会话；下一条消息会新建一个 PiDeck 会话，也可发 /new 新建（命令必须带斜杠 /）。',
      );
      return;
    }
    const label = this.labelFor(sessionId);
    const state = this.latestState;
    const runtime = state?.runtimes.find((item) => item.sessionId === sessionId);
    const waiting =
      Boolean(state?.pendingUiRequests.some((request) => request.sessionId === sessionId)) ||
      Boolean(this.findPendingForSession(sessionId, null));
    const status = waiting ? '等待回答' : this.statusLabel(runtime?.status);
    await this.sendPlain(`当前会话：${label} · ${status}`);
    this.persist();
  }

  private refreshRecentSessionIds(state: PideckState): void {
    this.recentSessionIds = [...state.sessions]
      .filter((session) => typeof session.id === 'string' && session.id && !session.parentSessionId)
      .sort((left, right) => toTimeMs(right.updatedAt) - toTimeMs(left.updatedAt))
      .slice(0, RECENT_SESSION_LIMIT)
      .map((session) => session.id);
  }

  private statusLabel(runtimeStatus: string | undefined): string {
    switch (runtimeStatus) {
      case 'running':
        return '运行中';
      case 'starting':
        return '启动中';
      case 'idle':
        return '空闲';
      default:
        return '未运行';
    }
  }

  private async switchToSession(sessionId: string): Promise<void> {
    this.setLastBotSession(sessionId);
    this.persist();
    await this.sendWithSession(`已切换到${this.labelFor(sessionId)}`, sessionId);
  }

  private findSessionByShortCode(code: number): string | null {
    if (!Number.isSafeInteger(code)) return null;
    for (const [sessionId, entry] of Object.entries(this.state.sessions)) {
      if (entry.shortCode === code) return sessionId;
    }
    return null;
  }

  private findSessionByTitle(arg: string, state: PideckState | null): string | null {
    const needle = arg.trim().toLowerCase();
    if (!needle) return null;
    const sessions = state
      ? [...state.sessions]
          .filter((session) => !session.parentSessionId)
          .sort((left, right) => toTimeMs(right.updatedAt) - toTimeMs(left.updatedAt))
      : [];
    const exact = sessions.find((session) => (session.title ?? '').trim().toLowerCase() === needle);
    if (exact) return exact.id;
    const partial = sessions.find((session) =>
      (session.title ?? '').trim().toLowerCase().includes(needle),
    );
    if (partial) return partial.id;
    for (const [sessionId, entry] of Object.entries(this.state.sessions)) {
      if ((entry.title ?? '').trim().toLowerCase().includes(needle)) return sessionId;
    }
    return null;
  }

  private ensureShortCode(sessionId: string, title?: string, projectId?: string): number {
    const existing = this.state.sessions[sessionId];
    if (existing) {
      if (title) existing.title = title;
      if (projectId) existing.projectId = projectId;
      return existing.shortCode;
    }
    const shortCode = this.state.nextShortCode;
    this.state.nextShortCode = shortCode + 1;
    this.state.sessions[sessionId] = {
      shortCode,
      ...(title ? { title } : {}),
      ...(projectId ? { projectId } : {}),
    };
    return shortCode;
  }

  private titleOf(sessionId: string): string {
    const live = this.latestState?.sessions.find((session) => session.id === sessionId)?.title;
    if (typeof live === 'string' && live.trim()) return live.trim();
    const stored = this.state.sessions[sessionId]?.title;
    return stored?.trim() || '未命名会话';
  }

  private labelFor(sessionId: string): string {
    const shortCode = this.ensureShortCode(sessionId);
    return `《${this.titleOf(sessionId)}》#${shortCode}`;
  }

  private sessionAlive(sessionId: string): boolean {
    if (this.latestState) {
      if (this.latestState.sessions.some((session) => session.id === sessionId)) return true;
      const created = this.locallyCreated.get(sessionId);
      if (created !== undefined && Date.now() - created < 120_000) return true;
      return false;
    }
    return Boolean(this.state.sessions[sessionId]) || this.state.lastBotSessionId === sessionId;
  }

  private projectIdOfSession(sessionId: string): string | undefined {
    const live = this.latestState?.sessions.find((session) => session.id === sessionId)?.projectId;
    if (typeof live === 'string' && live) return live;
    return this.state.sessions[sessionId]?.projectId;
  }

  private sandboxProjectId(state: PideckState | null): string | null {
    const projects = state?.projects ?? [];
    const byName = projects.find(
      (project) => (project.name ?? '').trim().toLowerCase() === 'sandbox',
    );
    if (byName) return byName.id;
    const byId = projects.find(
      (project) => typeof project.id === 'string' && project.id.toLowerCase() === 'sandbox',
    );
    if (byId) return byId.id;
    const byPath = projects.find((project) => {
      const cleaned = (project.path ?? '').replace(/[\\/]+$/, '');
      if (!cleaned) return false;
      const base = cleaned.split(/[\\/]/).filter(Boolean).pop() ?? '';
      return base.toLowerCase() === 'sandbox';
    });
    return byPath?.id ?? null;
  }

  private defaultProjectId(state: PideckState | null): string | null {
    const projects = state?.projects ?? [];
    const chat =
      projects.find((project) => project.kind === 'chat') ??
      projects.find((project) => project.id === 'builtin-chat');
    const picked = chat ?? projects[0];
    return picked?.id ?? null;
  }

  private projectMappings(): ProjectAliasMapping[] {
    try {
      return parseProjectMappings(this.deps.readUserDoc());
    } catch {
      return [];
    }
  }

  private matchProject(text: string, state: PideckState): string | null {
    return matchProjectInText(text, state.projects, this.projectMappings());
  }

  private findPendingForSession(sessionId: string, preferredRequestId: string | null): PendingUiEntry | null {
    if (preferredRequestId) {
      const preferred = this.state.pendingUi[preferredRequestId];
      if (preferred && preferred.sessionId === sessionId) return preferred;
    }
    const entries = Object.values(this.state.pendingUi).filter(
      (entry) => entry.sessionId === sessionId,
    );
    if (entries.length === 0) return null;
    entries.sort((left, right) => right.notifiedAt - left.notifiedAt);
    return entries[0] ?? null;
  }

  private async answerPending(entry: PendingUiEntry, text: string): Promise<void> {
    const label = this.labelFor(entry.sessionId);
    const payload = buildUiResponse(entry, text);
    if (!payload) {
      await this.sendPlain(pendingHint(entry, label));
      return;
    }
    try {
      await this.client.sendUiResponse({
        sessionId: entry.sessionId,
        requestId: entry.requestId,
        agentId: entry.agentId,
        runtimeGeneration: entry.runtimeGeneration,
        response: payload,
      });
    } catch (error) {
      if (
        error instanceof PideckError &&
        (error.status === 409 || error.code === 'webError.runtimeTargetRequired')
      ) {
        this.dropPending(entry.requestId);
        this.persist();
        await this.sendWithSession(`${label} 的提问已过期（可能已在 PiDeck 里处理）。`, entry.sessionId);
        return;
      }
      await this.reportRequestFailure(error);
      return;
    }
    this.dropPending(entry.requestId);
    this.setLastBotSession(entry.sessionId);
    this.persist();
    await this.sendWithSession(`已回复${label}：${describeUiResponse(entry, payload)}`, entry.sessionId);
  }

  private dropPending(requestId: string): void {
    delete this.state.pendingUi[requestId];
    for (const [messageId, linked] of Object.entries(this.state.messageToPending)) {
      if (linked === requestId) delete this.state.messageToPending[messageId];
    }
  }

  private forgetMissingSession(sessionId: string, error: unknown): void {
    if (!(error instanceof PideckError)) return;
    if (error.status !== 404 || error.code !== 'webError.sessionNotFound') return;
    if (this.state.lastBotSessionId === sessionId) {
      delete this.state.lastBotSessionId;
      this.persist();
    }
  }

  private newRequestId(): string {
    return `qq-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  }

  private setLastBotSession(sessionId: string): void {
    this.state.lastBotSessionId = sessionId;
  }

  private recordMessageLink(messageId: string, sessionId: string): void {
    this.state.messageToSession[messageId] = sessionId;
    pruneRecord(this.state.messageToSession, MAX_MESSAGE_LINKS);
  }

  private sendDm(text: string) {
    return this.activeDmAddress
      ? this.deps.sendDm(text, this.activeDmAddress)
      : this.deps.sendDm(text);
  }

  private async sendWithSession(text: string, sessionId: string): Promise<boolean> {
    const result = await this.sendDm(text);
    if (!result.ok) {
      console.warn('[pideck] 发送 QQ 消息失败', result.error ?? '未知错误');
      this.persist();
      return false;
    }
    if (result.messageId) this.recordMessageLink(result.messageId, sessionId);
    this.setLastBotSession(sessionId);
    this.persist();
    return true;
  }

  private async sendPlain(text: string): Promise<boolean> {
    const result = await this.sendDm(text);
    if (!result.ok) {
      console.warn('[pideck] 发送 QQ 消息失败', result.error ?? '未知错误');
      return false;
    }
    return true;
  }

  private async reportUnreachable(): Promise<void> {
    await this.reportFailure(
      'unreachable',
      'PiDeck Web 服务未开启或无法连接（http://127.0.0.1:8765）。请在 PiDeck「设置 → Web 服务」确认已开启后重试。',
    );
  }

  private async reportRequestFailure(error: unknown): Promise<void> {
    if (error instanceof PideckError) {
      if (error.kind === 'unreachable') {
        await this.reportFailure(
          'unreachable',
          `${error.message}。请在 PiDeck「设置 → Web 服务」确认已开启后重试。`,
        );
        return;
      }
      if (error.kind === 'unauthorized') {
        await this.reportFailure(
          'unauthorized',
          'PiDeck Web 服务鉴权失败（401）：请确认 Web 服务已开启，且 settings.json 中的 webServiceToken 与当前服务一致。',
        );
        return;
      }
      if (error.status === 404 && error.code === 'webError.sessionNotFound') {
        await this.reportFailure(
          'session-missing',
          '对应的 PiDeck 会话不存在或已被删除；发 /sessions 查看最近会话，或 /new 新建会话。',
        );
        return;
      }
      await this.reportFailure(
        `http:${error.status ?? 0}:${error.code ?? ''}`,
        `PiDeck 调用失败：${error.message}`,
      );
      return;
    }
    await this.reportFailure('internal', `PiDeck 调用失败：${describeError(error)}`);
  }

  private async reportFailure(key: string, text: string): Promise<void> {
    const now = Date.now();
    const last = this.lastNoticeAt.get(key) ?? 0;
    if (now - last < FAILURE_NOTICE_INTERVAL_MS) return;
    this.lastNoticeAt.set(key, now);
    const result = await this.sendDm(text);
    if (!result.ok) {
      console.warn('[pideck] 发送错误提示到 QQ 失败', result.error ?? '未知错误');
    }
  }
}
