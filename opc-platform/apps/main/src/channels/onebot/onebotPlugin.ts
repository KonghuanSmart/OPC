import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type {
  ChannelAccessConfig,
  ChannelConnectionTestResult,
  ChannelPairingRequest,
  ChannelRuntimeStatus,
  ChannelTargetView,
  ChannelTestDraft,
  ChannelView,
  ChatAttachmentRef,
} from '@opc/shared/domain';
import type { ChannelStore } from '../store';
import type {
  ChannelInboundMessage,
  ChannelPlugin,
  ChannelPluginContext,
  ChannelSendPayload,
  ChannelSendResult,
} from '../types';
import {
  OneBotApi,
  normalizeOneBotBaseUrl,
  normalizeOneBotWsUrl,
  type OneBotEvent,
  type OneBotMessageRecord,
} from './onebotApi';
import {
  buildOneBotOutboundMessages,
  buildOneBotOutboundText,
  formatOneBotAddress,
  formatOneBotMessageId,
  parseOneBotAddress,
  parseOneBotReplyTargetId,
  type OneBotMessageScene,
  type OneBotOutgoingSegment,
} from './onebotFormat';
import { downloadOneBotMedia } from './onebotMedia';
import { OneBotSocketClient } from './onebotSocket';
import { renderMarkdownToImagePng } from '../../mdImage/service';
import { shouldRenderMarkdownToImage } from '../../mdImage/shouldRenderMarkdownToImage';

const MAX_SEEN_MESSAGES = 500;
const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp']);

/** 群名/群成员昵称缓存 TTL：成功缓存 30 分钟，失败回退缓存 1 分钟后重试。 */
const GROUP_NAME_TTL_MS = 30 * 60_000;
const GROUP_NAME_FAILURE_TTL_MS = 60_000;
const SENDER_NAME_TTL_MS = 30 * 60_000;
const SENDER_NAME_FAILURE_TTL_MS = 60_000;
const MAX_PROFILE_CACHE_ENTRIES = 500;

/** 入站单个媒体文件的大小上限（图片/文件/语音/视频共用）。 */
const MAX_INBOUND_MEDIA_BYTES = 20 * 1024 * 1024;

/** 引用预览与合并转发展开的截断上限。 */
const REPLY_PREVIEW_MAX_CHARS = 120;
const FORWARD_PREVIEW_MAX_NODES = 20;
const FORWARD_NODE_MAX_CHARS = 200;
const FORWARD_PREVIEW_MAX_CHARS = 1200;

/** 断线重连后补拉历史的窗口、条数与目标上限。 */
const HISTORY_OVERLAP_MS = 60_000;
const HISTORY_FETCH_COUNT = 50;
const HISTORY_MAX_PAGES = 4;
const HISTORY_MAX_TARGETS = 10;
const HISTORY_ACTIVE_WINDOW_MS = 24 * 60 * 60_000;
const MAX_RECENT_TARGETS = 50;

const START_RETRY_BASE_MS = 1000;
const START_RETRY_MAX_MS = 30_000;
const START_RETRY_JITTER_MS = 500;

const EMPTY_MESSAGE_ID_SET: ReadonlySet<string> = new Set<string>();

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function asPositiveInteger(raw: unknown): number | null {
  const value = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : NaN;
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

function asIdText(raw: unknown): string | null {
  if (typeof raw === 'number' && Number.isSafeInteger(raw)) return String(raw);
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    return trimmed ? trimmed : null;
  }
  return null;
}

function nonEmptyText(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return trimmed ? trimmed : undefined;
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function truncateText(text: string, limit: number): string {
  return text.length <= limit ? text : `${text.slice(0, limit)}…`;
}

function asByteSize(raw: unknown): number | null {
  const value = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : NaN;
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : null;
}

function unescapeCqText(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&#91;/g, '[')
    .replace(/&#93;/g, ']')
    .replace(/&#44;/g, ',');
}

function parseCqString(input: string): unknown[] {
  const segments: unknown[] = [];
  let pos = 0;
  while (pos < input.length) {
    const start = input.indexOf('[CQ:', pos);
    if (start < 0) {
      const text = unescapeCqText(input.slice(pos));
      if (text) segments.push({ type: 'text', data: { text } });
      break;
    }
    if (start > pos) {
      const text = unescapeCqText(input.slice(pos, start));
      if (text) segments.push({ type: 'text', data: { text } });
    }
    const end = input.indexOf(']', start);
    if (end < 0) {
      const text = unescapeCqText(input.slice(start));
      if (text) segments.push({ type: 'text', data: { text } });
      break;
    }
    const inside = input.slice(start + 4, end);
    const tokens = inside.split(',');
    const type = tokens.shift() ?? '';
    const data: Record<string, string> = {};
    for (const token of tokens) {
      const eq = token.indexOf('=');
      if (eq <= 0) continue;
      data[token.slice(0, eq)] = unescapeCqText(token.slice(eq + 1));
    }
    if (type) segments.push({ type, data });
    pos = end + 1;
  }
  return segments;
}

interface InboundImagePart {
  kind: 'image';
  file: string | null;
  url: string | null;
  name: string | null;
}

interface InboundFilePart {
  kind: 'file';
  file: string | null;
  url: string | null;
  name: string | null;
  size: number | null;
}

interface InboundRecordPart {
  kind: 'record';
  file: string | null;
  url: string | null;
}

interface InboundVideoPart {
  kind: 'video';
  file: string | null;
  url: string | null;
}

interface InboundForwardPart {
  kind: 'forward';
  resId: string | null;
}

type InboundMediaPart = InboundImagePart | InboundFilePart | InboundRecordPart | InboundVideoPart;

type RenderedOneBotPart = { kind: 'text'; text: string } | InboundMediaPart | InboundForwardPart;

interface RenderedOneBotContent {
  parts: RenderedOneBotPart[];
  mentionsBot: boolean;
  replyRawMessageId: string | null;
}

function partPlaceholder(part: RenderedOneBotPart): string {
  switch (part.kind) {
    case 'text':
      return part.text;
    case 'image':
      return '[图片]';
    case 'file':
      return part.name ? `[文件: ${part.name}]` : '[文件]';
    case 'record':
      return '[语音]';
    case 'video':
      return '[视频]';
    case 'forward':
      return '[合并转发]';
  }
}

function partsToPlaceholderText(parts: readonly RenderedOneBotPart[]): string {
  return parts.map(partPlaceholder).join('').trim();
}

/** 合并转发卡片（com.tencent.multimsg）里的 resid，可直接交给 get_forward_msg。 */
function extractForwardResIdFromCard(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('{')) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  const meta = isRecord(parsed.meta) ? parsed.meta : null;
  const detail = meta && isRecord(meta.detail) ? meta.detail : null;
  const resid = detail?.resid;
  return typeof resid === 'string' && resid.trim() ? resid.trim() : null;
}

function renderOneBotSegments(
  segments: readonly unknown[],
  botId: number | null,
  botMessageIds: ReadonlySet<string>,
): RenderedOneBotContent {
  const parts: RenderedOneBotPart[] = [];
  let mentionsBot = false;
  let replyRawMessageId: string | null = null;

  const pushText = (text: string) => {
    parts.push({ kind: 'text', text });
  };

  for (const segment of segments) {
    if (!isRecord(segment)) continue;
    const type = typeof segment.type === 'string' ? segment.type : '';
    const data = isRecord(segment.data) ? segment.data : {};

    switch (type) {
      case 'text':
        if (typeof data.text === 'string') pushText(data.text);
        break;
      case 'at': {
        const qqText =
          typeof data.qq === 'number'
            ? String(data.qq)
            : typeof data.qq === 'string'
              ? data.qq.trim()
              : '';
        if (qqText === 'all') {
          pushText('@全体成员');
          break;
        }
        const userId = asPositiveInteger(qqText);
        if (userId !== null && botId !== null && userId === botId) {
          mentionsBot = true;
          break;
        }
        const name = nonEmptyText(data.name) ?? (userId !== null ? String(userId) : qqText);
        if (name) pushText(`@${name}`);
        break;
      }
      case 'reply': {
        const replyId = asIdText(data.id);
        if (replyId !== null) {
          if (replyRawMessageId === null) replyRawMessageId = replyId;
          if (botMessageIds.has(replyId)) mentionsBot = true;
        }
        break;
      }
      case 'face':
        pushText('[表情]');
        break;
      case 'mface':
        pushText('[贴图表情]');
        break;
      case 'image':
        parts.push({
          kind: 'image',
          file: nonEmptyText(data.file) ?? null,
          url: nonEmptyText(data.url) ?? null,
          name: nonEmptyText(data.file_name) ?? nonEmptyText(data.name) ?? null,
        });
        break;
      case 'record':
        parts.push({
          kind: 'record',
          file: nonEmptyText(data.file) ?? null,
          url: nonEmptyText(data.url) ?? null,
        });
        break;
      case 'video':
        parts.push({
          kind: 'video',
          file: nonEmptyText(data.file) ?? null,
          url: nonEmptyText(data.url) ?? null,
        });
        break;
      case 'file':
        parts.push({
          kind: 'file',
          file: nonEmptyText(data.file) ?? null,
          url: nonEmptyText(data.url) ?? null,
          name: nonEmptyText(data.name) ?? nonEmptyText(data.file_name) ?? null,
          size: asByteSize(data.file_size),
        });
        break;
      case 'json': {
        const resId = extractForwardResIdFromCard(data.data);
        if (resId) parts.push({ kind: 'forward', resId });
        else pushText('[卡片消息]');
        break;
      }
      case 'forward':
      case 'node':
        parts.push({
          kind: 'forward',
          resId: nonEmptyText(data.id) ?? nonEmptyText(data.resid) ?? null,
        });
        break;
      case 'poke':
        pushText('[戳一戳]');
        break;
      case 'dice':
        pushText('[骰子]');
        break;
      case 'rps':
        pushText('[猜拳]');
        break;
      case 'music':
      case 'share':
        pushText('[分享]');
        break;
      case 'contact':
        pushText('[名片]');
        break;
      default:
        if (type) pushText(`[${type}]`);
        break;
    }
  }

  return { parts, mentionsBot, replyRawMessageId };
}

interface CachedValue {
  value: string;
  expiresAt: number;
}

interface RecentTargetActivity {
  lastSequence: number;
  lastActiveAt: number;
}

interface ReplyPreview {
  preview: string;
  fromBot: boolean;
}

function sortHistoryAscending(records: readonly OneBotMessageRecord[]): OneBotMessageRecord[] {
  return [...records].sort((left, right) => {
    const leftSeq = asPositiveInteger(left.realId) ?? 0;
    const rightSeq = asPositiveInteger(right.realId) ?? 0;
    if (leftSeq !== rightSeq) return leftSeq - rightSeq;
    return (left.time ?? 0) - (right.time ?? 0);
  });
}

export class OneBotPlugin implements ChannelPlugin {
  readonly id = 'onebot' as const;
  readonly name = 'OneBot v11 / DeepSuki';
  readonly transport = 'socket' as const;

  private ctx: ChannelPluginContext | null = null;
  private api: OneBotApi | null = null;
  private socketClient: OneBotSocketClient | null = null;
  private eventUrl: string | null = null;
  private botUin: number | null = null;
  private seenMessages = new Set<string>();
  private botMessageIds = new Set<string>();
  private groupNameCache = new Map<string, CachedValue>();
  private groupNamePending = new Set<string>();
  private senderNameCache = new Map<string, CachedValue>();
  private senderNamePending = new Set<string>();
  private recentGroups = new Map<string, RecentTargetActivity>();
  private recentPrivatePeers = new Map<string, RecentTargetActivity>();
  private lastConnectedAt: number | null = null;
  private historyBackfillRunning = false;
  private startRetryTimer: ReturnType<typeof setTimeout> | null = null;
  private startRetryAttempts = 0;
  private startGeneration = 0;
  private status: ChannelRuntimeStatus = {
    channelId: 'onebot',
    transport: 'socket',
    state: 'disabled',
  };

  constructor(private readonly store: ChannelStore) {}

  isConfigured(): boolean {
    return Boolean(this.store.getOneBotConfig().baseUrl);
  }

  isEnabled(): boolean {
    return this.store.getOneBotConfig().enabled;
  }

  shouldMirrorToDesktop(): boolean {
    return this.store.getOneBotConfig().mirrorToDesktop;
  }

  getAccessConfig(): ChannelAccessConfig {
    return this.store.getOneBotConfig().access;
  }

  getRuntimeStatus(): ChannelRuntimeStatus {
    return { ...this.status };
  }

  toChannelView(extra: {
    pendingPairings: ChannelPairingRequest[];
    knownTargets: ChannelTargetView[];
  }): ChannelView {
    return {
      id: this.id,
      name: this.name,
      transport: this.transport,
      configured: this.isConfigured(),
      status: this.getRuntimeStatus(),
      settings: this.store.getOneBotSettingsView(),
      pendingPairings: extra.pendingPairings,
      knownTargets: extra.knownTargets,
    };
  }

  matchesAddress(address: string): boolean {
    return parseOneBotAddress(address) !== null;
  }

  formatTargetAddress(
    chatKind: 'p2p' | 'group',
    ids: { chatId: string; senderId: string },
  ): string {
    const targetId = chatKind === 'group' ? ids.chatId || ids.senderId : ids.senderId || ids.chatId;
    return formatOneBotAddress(chatKind, targetId);
  }

  extractDisplayChatId(address: string): string {
    return parseOneBotAddress(address)?.targetId ?? address;
  }

  private setStatus(patch: Partial<ChannelRuntimeStatus>): void {
    this.status = {
      ...this.status,
      ...patch,
      channelId: this.id,
      transport: this.transport,
    };
    this.ctx?.onStatusChange();
  }

  private clearStartRetryTimer(): void {
    if (this.startRetryTimer) {
      clearTimeout(this.startRetryTimer);
      this.startRetryTimer = null;
    }
  }

  private stopSocketOnly(): void {
    this.startGeneration += 1;
    this.clearStartRetryTimer();
    if (this.socketClient) {
      this.socketClient.stop();
      this.socketClient = null;
    }
    this.api = null;
    this.eventUrl = null;
    this.botUin = null;
  }

  private scheduleStartRetry(generation: number, message: string): void {
    if (this.startGeneration !== generation) return;
    this.setStatus({
      state: 'reconnecting',
      lastError: message,
      lastErrorAt: Date.now(),
    });
    if (this.startRetryTimer) return;
    const delay = Math.min(
      START_RETRY_BASE_MS * 2 ** this.startRetryAttempts +
        Math.floor(Math.random() * START_RETRY_JITTER_MS),
      START_RETRY_MAX_MS,
    );
    this.startRetryAttempts += 1;
    console.warn(`[channels:onebot] 连接失败，${delay}ms 后重试: ${message}`);
    this.startRetryTimer = setTimeout(() => {
      this.startRetryTimer = null;
      if (this.startGeneration !== generation) return;
      const ctx = this.ctx;
      if (!ctx) return;
      void this.runStartAttempt(ctx).catch((error) => {
        console.warn(`[channels:onebot] 重试连接失败: ${describeError(error)}`);
      });
    }, delay);
    this.startRetryTimer.unref?.();
  }

  async start(ctx: ChannelPluginContext): Promise<void> {
    this.startRetryAttempts = 0;
    await this.runStartAttempt(ctx);
  }

  private async runStartAttempt(ctx: ChannelPluginContext): Promise<void> {
    this.ctx = ctx;
    this.stopSocketOnly();
    const generation = this.startGeneration;

    const cfg = this.store.getOneBotConfig();
    if (!cfg.enabled) {
      this.setStatus({
        state: 'disabled',
        lastError: undefined,
        lastErrorAt: undefined,
      });
      return;
    }

    let api: OneBotApi;
    let eventUrl: string;
    try {
      const baseUrl = normalizeOneBotBaseUrl(cfg.baseUrl);
      eventUrl = normalizeOneBotWsUrl(cfg.wsUrl);
      api = new OneBotApi({
        baseUrl,
        accessToken: cfg.accessToken,
      });
    } catch (error) {
      this.setStatus({
        state: 'error',
        lastError: describeError(error),
        lastErrorAt: Date.now(),
      });
      return;
    }
    this.api = api;
    this.eventUrl = eventUrl;

    this.setStatus({
      state: 'connecting',
      lastError: undefined,
      lastErrorAt: undefined,
    });

    try {
      const login = await api.getLoginInfo();
      if (this.startGeneration !== generation) return;
      this.botUin = login.userId;
      this.setStatus({
        botName: login.nickname || String(login.userId),
        botOpenId: String(login.userId),
      });
    } catch (error) {
      if (this.startGeneration !== generation) return;
      this.stopSocketOnly();
      this.scheduleStartRetry(this.startGeneration, describeError(error));
      return;
    }

    const socketClient = new OneBotSocketClient({
      getEventUrl: () => {
        if (!this.eventUrl) {
          throw new Error('OneBot 事件流地址未配置');
        }
        return this.eventUrl;
      },
      getToken: () => api.getAccessToken(),
      onConnected: () => {
        if (this.socketClient !== socketClient) return;
        this.handleSocketConnected();
      },
      onReconnecting: () => {
        if (this.socketClient !== socketClient) return;
        this.setStatus({ state: 'reconnecting' });
      },
      onError: (message) => {
        if (this.socketClient !== socketClient) return;
        this.setStatus({
          state: 'error',
          lastError: message,
          lastErrorAt: Date.now(),
        });
      },
      onEvent: (event) => this.handleEvent(event),
    });
    this.socketClient = socketClient;

    try {
      await socketClient.start();
    } catch (error) {
      if (this.startGeneration !== generation || this.socketClient !== socketClient) return;
      this.stopSocketOnly();
      this.scheduleStartRetry(this.startGeneration, describeError(error));
    }
  }

  async stop(): Promise<void> {
    this.stopSocketOnly();
    this.startRetryAttempts = 0;
    const cfg = this.store.getOneBotConfig();
    this.setStatus({
      state: cfg.enabled ? 'disconnected' : 'disabled',
    });
  }

  async reconnect(): Promise<void> {
    if (!this.ctx) return;
    await this.start(this.ctx);
  }

  async testConnection(draft?: unknown): Promise<ChannelConnectionTestResult> {
    const startMs = Date.now();
    const raw = (draft && typeof draft === 'object' ? draft : {}) as ChannelTestDraft;
    const saved = this.store.getOneBotConfig();
    const accessToken =
      typeof raw.accessToken === 'string' && raw.accessToken.trim()
        ? raw.accessToken.trim()
        : saved.accessToken;

    try {
      const baseUrl = normalizeOneBotBaseUrl(
        typeof raw.baseUrl === 'string' ? raw.baseUrl : saved.baseUrl,
      );
      const api = new OneBotApi({ baseUrl, accessToken });
      const [login, status, version] = await Promise.all([
        api.getLoginInfo(),
        api.getStatus(),
        api.getVersionInfo(),
      ]);
      if (!status.online) {
        return {
          ok: false,
          error: 'OneBot 协议端 get_status 返回未在线（online=false），请先在 DeepSukiQQNT 完成 QQ 登录',
          latencyMs: Date.now() - startMs,
        };
      }
      const appText = [version.appName || 'OneBot', version.appVersion].filter(Boolean).join(' ');
      const protocolText = version.protocolVersion ? ` (${version.protocolVersion})` : '';
      const wsText =
        this.status.state === 'connected'
          ? '事件通道 WebSocket 已连接'
          : '事件通道 WebSocket 未连接';
      return {
        ok: true,
        botName: login.nickname || String(login.userId),
        botOpenId: String(login.userId),
        detail: `${appText}${protocolText} · 在线${status.good ? '' : '（状态异常）'} · ${wsText}`,
        latencyMs: Date.now() - startMs,
      };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
        latencyMs: Date.now() - startMs,
      };
    }
  }

  private handleSocketConnected(): void {
    this.clearStartRetryTimer();
    this.startRetryAttempts = 0;
    const previousConnectedAt = this.lastConnectedAt;
    this.lastConnectedAt = Date.now();
    this.setStatus({
      state: 'connected',
      connectedAt: this.lastConnectedAt,
      lastError: undefined,
      lastErrorAt: undefined,
    });
    if (previousConnectedAt === null) return;
    void this.backfillMissedMessages(previousConnectedAt).catch((error) => {
      console.warn(`[onebot] 重连后补拉历史消息失败: ${describeError(error)}`);
    });
  }

  private rememberSeenMessage(messageId: string): boolean {
    if (this.seenMessages.has(messageId)) return false;
    this.seenMessages.add(messageId);
    if (this.seenMessages.size > MAX_SEEN_MESSAGES) {
      const oldest = this.seenMessages.values().next().value;
      if (oldest) this.seenMessages.delete(oldest);
    }
    return true;
  }

  private rememberBotMessageId(rawId: string): void {
    if (!rawId) return;
    this.botMessageIds.add(rawId);
    if (this.botMessageIds.size > MAX_SEEN_MESSAGES) {
      const oldest = this.botMessageIds.values().next().value;
      if (oldest) this.botMessageIds.delete(oldest);
    }
  }

  private readCache(cache: Map<string, CachedValue>, key: string): string | null {
    const entry = cache.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      cache.delete(key);
      return null;
    }
    return entry.value;
  }

  private writeCache(
    cache: Map<string, CachedValue>,
    key: string,
    value: string,
    ttlMs: number,
  ): void {
    cache.delete(key);
    cache.set(key, { value, expiresAt: Date.now() + ttlMs });
    while (cache.size > MAX_PROFILE_CACHE_ENTRIES) {
      const oldest = cache.keys().next().value;
      if (!oldest) break;
      cache.delete(oldest);
    }
  }

  private resolveGroupTitle(groupId: string): string {
    const cached = this.readCache(this.groupNameCache, groupId);
    if (cached) return cached;
    void this.prefetchGroupName(groupId);
    return `QQ 群 ${groupId}`;
  }

  private async prefetchGroupName(groupId: string): Promise<void> {
    const api = this.api;
    const numericId = asPositiveInteger(groupId);
    if (!api || numericId === null || this.groupNamePending.has(groupId)) return;
    this.groupNamePending.add(groupId);
    try {
      const info = await api.getGroupInfo(numericId);
      if (this.api !== api) return;
      this.writeCache(this.groupNameCache, groupId, info.groupName, GROUP_NAME_TTL_MS);
    } catch (error) {
      if (this.api !== api) return;
      console.warn(`[onebot] 获取群 ${groupId} 信息失败，回退为群号显示: ${describeError(error)}`);
      if (!this.readCache(this.groupNameCache, groupId)) {
        this.writeCache(
          this.groupNameCache,
          groupId,
          `QQ 群 ${groupId}`,
          GROUP_NAME_FAILURE_TTL_MS,
        );
      }
    } finally {
      this.groupNamePending.delete(groupId);
    }
  }

  private resolveSenderName(
    scene: OneBotMessageScene,
    chatId: string,
    senderId: string,
    sender: Record<string, unknown>,
  ): string {
    const card = nonEmptyText(sender.card);
    const nickname = nonEmptyText(sender.nickname);
    const cacheKey = scene === 'group' ? `group:${chatId}:${senderId}` : `dm:${senderId}`;
    const cached = this.readCache(this.senderNameCache, cacheKey);
    if (scene === 'group') {
      if (card) return card;
      if (nickname) return nickname;
    } else if (nickname) {
      return nickname;
    }
    if (cached) return cached;
    void this.prefetchSenderName(scene, chatId, senderId);
    return senderId;
  }

  private async prefetchSenderName(
    scene: OneBotMessageScene,
    chatId: string,
    senderId: string,
  ): Promise<void> {
    const api = this.api;
    const cacheKey = scene === 'group' ? `group:${chatId}:${senderId}` : `dm:${senderId}`;
    if (!api || this.senderNamePending.has(cacheKey)) return;
    const userId = asPositiveInteger(senderId);
    if (userId === null) return;
    const groupId = scene === 'group' ? asPositiveInteger(chatId) : null;
    if (scene === 'group' && groupId === null) return;
    this.senderNamePending.add(cacheKey);
    try {
      const name =
        groupId !== null
          ? await api.getGroupMemberInfo(groupId, userId).then((info) => info.card || info.nickname)
          : await api.getStrangerInfo(userId).then((info) => info.nickname);
      if (this.api !== api) return;
      if (name) {
        this.writeCache(this.senderNameCache, cacheKey, name, SENDER_NAME_TTL_MS);
      }
    } catch (error) {
      if (this.api !== api) return;
      console.warn(`[onebot] 获取发送者 ${senderId} 昵称失败: ${describeError(error)}`);
      if (!this.readCache(this.senderNameCache, cacheKey)) {
        this.writeCache(
          this.senderNameCache,
          cacheKey,
          senderId,
          SENDER_NAME_FAILURE_TTL_MS,
        );
      }
    } finally {
      this.senderNamePending.delete(cacheKey);
    }
  }

  private noteRecentTarget(scene: OneBotMessageScene, chatId: string, raw: OneBotEvent): void {
    const map = scene === 'group' ? this.recentGroups : this.recentPrivatePeers;
    const sequence = asPositiveInteger(raw.real_id) ?? 0;
    const existing = map.get(chatId);
    const next: RecentTargetActivity = {
      lastSequence: Math.max(existing?.lastSequence ?? 0, sequence),
      lastActiveAt: Date.now(),
    };
    map.delete(chatId);
    map.set(chatId, next);
    while (map.size > MAX_RECENT_TARGETS) {
      const oldest = map.keys().next().value;
      if (!oldest) break;
      map.delete(oldest);
    }
  }

  private recentTargets(map: Map<string, RecentTargetActivity>): Array<[string, RecentTargetActivity]> {
    const now = Date.now();
    return [...map.entries()]
      .filter(([, activity]) => now - activity.lastActiveAt <= HISTORY_ACTIVE_WINDOW_MS)
      .sort((left, right) => right[1].lastActiveAt - left[1].lastActiveAt)
      .slice(0, HISTORY_MAX_TARGETS);
  }

  private extractIncomingSegments(message: unknown, rawMessage: unknown): unknown[] {
    if (Array.isArray(message)) return message;
    if (typeof message === 'string') return parseCqString(message);
    if (isRecord(message)) return [message];
    if (typeof rawMessage === 'string') return parseCqString(rawMessage);
    return [];
  }

  private async resolveReplyPreview(replyRawMessageId: string): Promise<ReplyPreview> {
    const api = this.api;
    if (!api) return { preview: '[引用消息]', fromBot: false };
    try {
      const record = await api.getMsg(replyRawMessageId);
      const quotedSegments = this.extractIncomingSegments(record.message, record.rawMessage);
      const rendered = renderOneBotSegments(quotedSegments, null, EMPTY_MESSAGE_ID_SET);
      const quotedText = partsToPlaceholderText(rendered.parts).replace(/\s+/g, ' ').trim();
      const senderName =
        record.senderName || (record.senderUserId !== null ? String(record.senderUserId) : '对方');
      const fromBot =
        this.botUin !== null &&
        record.senderUserId !== null &&
        record.senderUserId === this.botUin;
      return {
        preview: quotedText
          ? `${senderName}：${truncateText(quotedText, REPLY_PREVIEW_MAX_CHARS)}`
          : `${senderName} 的消息`,
        fromBot,
      };
    } catch (error) {
      console.warn(
        `[onebot] 获取被引用消息 ${replyRawMessageId} 失败，降级为占位文本: ${describeError(error)}`,
      );
      return { preview: '[引用消息]', fromBot: false };
    }
  }

  private async expandForward(
    resId: string | null,
    scene: OneBotMessageScene,
    chatId: string,
  ): Promise<string> {
    const api = this.api;
    if (!resId || !api) return '[合并转发]';
    const numericPeer = asPositiveInteger(chatId);
    if (numericPeer === null) return '[合并转发]';
    try {
      const nodes = await api.getForwardMsg(
        resId,
        scene === 'group' ? { groupId: numericPeer } : { userId: numericPeer },
      );
      if (nodes.length === 0) return '[合并转发]';
      const lines = ['[合并转发]'];
      for (const node of nodes.slice(0, FORWARD_PREVIEW_MAX_NODES)) {
        const nodeSegments = this.extractIncomingSegments(node.content, undefined);
        const rendered = renderOneBotSegments(nodeSegments, null, EMPTY_MESSAGE_ID_SET);
        const body = partsToPlaceholderText(rendered.parts).replace(/\s+/g, ' ').trim();
        const label = node.nickname || (node.userId !== null ? String(node.userId) : '未知发送者');
        lines.push(`${label}: ${truncateText(body, FORWARD_NODE_MAX_CHARS)}`);
      }
      if (nodes.length > FORWARD_PREVIEW_MAX_NODES) {
        lines.push(`…共 ${nodes.length} 条`);
      }
      return truncateText(lines.join('\n'), FORWARD_PREVIEW_MAX_CHARS);
    } catch (error) {
      console.warn(`[onebot] 展开合并转发失败 (resid ${resId}): ${describeError(error)}`);
      return '[合并转发]';
    }
  }

  private async buildInboundText(
    parts: readonly RenderedOneBotPart[],
    scene: OneBotMessageScene,
    chatId: string,
  ): Promise<string> {
    const chunks: string[] = [];
    for (const part of parts) {
      if (part.kind === 'forward') {
        chunks.push(await this.expandForward(part.resId, scene, chatId));
        continue;
      }
      chunks.push(partPlaceholder(part));
    }
    return chunks.join('').trim();
  }

  private async collectInboundAttachments(
    messageId: string,
    parts: readonly RenderedOneBotPart[],
    scene: OneBotMessageScene,
    chatId: string,
  ): Promise<ChatAttachmentRef[]> {
    const ctx = this.ctx;
    const api = this.api;
    const mediaParts = parts.filter((part): part is InboundMediaPart =>
      part.kind === 'image' || part.kind === 'file' || part.kind === 'record' || part.kind === 'video',
    );
    if (!ctx || !api || mediaParts.length === 0) return [];

    const dir = ctx.getAttachmentsDir();
    const numericChatId = asPositiveInteger(chatId);
    const attachments: ChatAttachmentRef[] = [];

    for (let index = 0; index < mediaParts.length; index += 1) {
      const part = mediaParts[index]!;
      try {
        if (part.kind === 'image') {
          let url = part.url;
          let fileName = part.name;
          if (!url && part.file) {
            try {
              const info = await api.getImage(part.file);
              url = info.url;
              fileName = fileName ?? info.fileName ?? null;
            } catch (error) {
              console.warn(
                `[onebot] 获取图片下载地址失败 (file=${part.file}): ${describeError(error)}`,
              );
            }
          }
          if (!url) continue;
          const saved = await downloadOneBotMedia({
            url,
            dir,
            ...(fileName ? { name: fileName } : {}),
            idPrefix: 'onebot',
            idSeed: `${messageId}:${index}`,
            maxBytes: MAX_INBOUND_MEDIA_BYTES,
            fallbackName: `onebot-image-${index + 1}`,
            fallbackExt: '.jpg',
          });
          attachments.push({
            id: saved.id,
            name: saved.name,
            path: saved.path,
            size: saved.size,
            mimeType: saved.mimeType,
            source: 'file',
            availability: 'available',
          });
          continue;
        }

        if (part.kind === 'file') {
          if (part.size !== null && part.size > MAX_INBOUND_MEDIA_BYTES) {
            console.warn(
              `[onebot] 跳过超大入站文件 ${part.name ?? part.file ?? ''}: ${part.size} 字节`,
            );
            continue;
          }
          let url = part.url;
          if (!url && part.file && scene === 'group' && numericChatId !== null) {
            try {
              url = await api.getGroupFileUrl(
                numericChatId,
                part.file,
                part.name ?? undefined,
              );
            } catch (error) {
              console.warn(
                `[onebot] 获取群文件下载地址失败 (file=${part.file}): ${describeError(error)}`,
              );
            }
          }
          if (!url) continue;
          const saved = await downloadOneBotMedia({
            url,
            dir,
            ...(part.name ? { name: part.name } : {}),
            idPrefix: 'onebot',
            idSeed: `${messageId}:${index}`,
            maxBytes: MAX_INBOUND_MEDIA_BYTES,
            fallbackName: `onebot-file-${index + 1}`,
            fallbackExt: '',
          });
          attachments.push({
            id: saved.id,
            name: saved.name,
            path: saved.path,
            size: saved.size,
            mimeType: saved.mimeType,
            source: 'file',
            availability: 'available',
          });
          continue;
        }

        // record / video: DeepSuki 当前事件通常只带 file_id，没有可下载 URL；有 URL 时按同样上限下载。
        const mediaUrl = part.url;
        if (!mediaUrl) continue;
        const saved = await downloadOneBotMedia({
          url: mediaUrl,
          dir,
          idPrefix: 'onebot',
          idSeed: `${messageId}:${index}`,
          maxBytes: MAX_INBOUND_MEDIA_BYTES,
          fallbackName: `onebot-${part.kind}-${index + 1}`,
          fallbackExt: part.kind === 'video' ? '.mp4' : '',
        });
        attachments.push({
          id: saved.id,
          name: saved.name,
          path: saved.path,
          size: saved.size,
          mimeType: saved.mimeType,
          source: 'file',
          availability: 'available',
        });
      } catch (error) {
        const hint = part.url ?? part.file;
        console.warn(
          `[onebot] 下载入站 ${part.kind} 失败 (${hint ?? 'unknown'}): ${describeError(error)}`,
        );
      }
    }

    return attachments;
  }

  private async ingestHistoryRecord(
    scene: OneBotMessageScene,
    chatId: string,
    record: OneBotMessageRecord,
    lowerBoundMs: number,
    nowMs: number,
  ): Promise<void> {
    if (!record.messageId) return;
    const timeMs = record.time !== undefined && record.time > 0 ? record.time * 1000 : 0;
    if (timeMs > 0 && (timeMs < lowerBoundMs || timeMs > nowMs + 5_000)) return;
    const senderId = record.senderUserId;
    if (senderId === null) return;
    if (this.botUin !== null && senderId === this.botUin) return;
    if (scene === 'group' && record.groupId !== undefined && String(record.groupId) !== chatId) {
      return;
    }
    const event: OneBotEvent = {
      post_type: 'message',
      message_type: scene,
      ...(scene === 'group' ? { group_id: Number(chatId) } : {}),
      user_id: senderId,
      message_id: record.messageId,
      ...(record.realId ? { real_id: record.realId } : {}),
      ...(record.time !== undefined ? { time: record.time } : {}),
      sender: { user_id: senderId, nickname: record.senderName },
      message: record.message,
      ...(record.rawMessage !== undefined ? { raw_message: record.rawMessage } : {}),
      ...(this.botUin !== null ? { self_id: this.botUin } : {}),
    };
    await this.handleEvent(event);
  }

  private async backfillMissedMessages(lastConnectedAtMs: number): Promise<void> {
    if (this.historyBackfillRunning) return;
    const api = this.api;
    if (!api) return;
    this.historyBackfillRunning = true;
    const nowMs = Date.now();
    const lowerBoundMs = lastConnectedAtMs - HISTORY_OVERLAP_MS;
    try {
      for (const [groupId, activity] of this.recentTargets(this.recentGroups)) {
        if (this.api !== api) return;
        const numericGroupId = asPositiveInteger(groupId);
        if (numericGroupId === null || activity.lastSequence <= 0) continue;
        const baselineSeq = activity.lastSequence;
        let cursor = baselineSeq;
        try {
          for (let page = 0; page < HISTORY_MAX_PAGES; page += 1) {
            const history = await api.getGroupMsgHistory(numericGroupId, {
              messageSeq: cursor + HISTORY_FETCH_COUNT,
              count: HISTORY_FETCH_COUNT,
            });
            if (history.length === 0) break;
            const sorted = sortHistoryAscending(history);
            let maxSequence = cursor;
            for (const record of sorted) {
              if (this.api !== api) return;
              const sequence = asPositiveInteger(record.realId) ?? 0;
              if (sequence > 0 && sequence <= cursor) continue;
              if (sequence > maxSequence) maxSequence = sequence;
              await this.ingestHistoryRecord('group', groupId, record, lowerBoundMs, nowMs);
            }
            if (sorted.length < HISTORY_FETCH_COUNT || maxSequence <= cursor) break;
            cursor = maxSequence;
          }
        } catch (error) {
          console.warn(`[onebot] 补拉群 ${groupId} 历史消息失败: ${describeError(error)}`);
        }
      }

      for (const [userId, activity] of this.recentTargets(this.recentPrivatePeers)) {
        if (this.api !== api) return;
        const numericUserId = asPositiveInteger(userId);
        if (numericUserId === null || activity.lastSequence <= 0) continue;
        const baselineSeq = activity.lastSequence;
        try {
          const history = await api.getFriendMsgHistory(numericUserId, HISTORY_FETCH_COUNT);
          for (const record of sortHistoryAscending(history)) {
            if (this.api !== api) return;
            const sequence = asPositiveInteger(record.realId) ?? 0;
            if (sequence > 0 && sequence <= baselineSeq) continue;
            await this.ingestHistoryRecord('private', userId, record, lowerBoundMs, nowMs);
          }
        } catch (error) {
          console.warn(`[onebot] 补拉私聊 ${userId} 历史消息失败: ${describeError(error)}`);
        }
      }
    } finally {
      this.historyBackfillRunning = false;
    }
  }

  private async handleEvent(raw: OneBotEvent): Promise<void> {
    const ctx = this.ctx;
    if (!ctx) return;
    if (raw.post_type !== 'message') return;

    const messageType = raw.message_type;
    if (messageType !== 'private' && messageType !== 'group') return;
    const scene: OneBotMessageScene = messageType === 'group' ? 'group' : 'private';

    const eventSelfId = asPositiveInteger(raw.self_id);
    const senderId = asPositiveInteger(raw.user_id ?? raw.sender?.user_id);
    if (senderId === null) return;
    if (eventSelfId !== null && senderId === eventSelfId) return;
    if (this.botUin !== null && senderId === this.botUin) return;

    let peerId: number;
    if (scene === 'group') {
      const groupId = asPositiveInteger(raw.group_id);
      if (groupId === null) return;
      peerId = groupId;
    } else {
      peerId = senderId;
    }

    const rawMessageId = asIdText(raw.message_id);
    if (rawMessageId === null) return;
    const botId = eventSelfId ?? this.botUin;
    const messageId = formatOneBotMessageId(scene, String(peerId), rawMessageId);
    if (!this.rememberSeenMessage(messageId)) return;

    this.setStatus({ lastEventAt: Date.now() });

    const isGroup = scene === 'group';
    const chatId = String(peerId);
    this.noteRecentTarget(scene, chatId, raw);

    const segments = this.extractIncomingSegments(raw.message, raw.raw_message);
    const rendered = renderOneBotSegments(segments, botId, this.botMessageIds);

    const senderIdStr = String(senderId);
    const sender = isRecord(raw.sender) ? raw.sender : {};
    const senderName = this.resolveSenderName(scene, chatId, senderIdStr, sender);
    const chatTitle = isGroup ? this.resolveGroupTitle(chatId) : senderName;

    const replyRawMessageId = rendered.replyRawMessageId;
    const replyToMessageId =
      replyRawMessageId !== null
        ? formatOneBotMessageId(scene, chatId, replyRawMessageId)
        : undefined;

    const [reply, text, attachments] = await Promise.all([
      replyRawMessageId !== null
        ? this.resolveReplyPreview(replyRawMessageId)
        : Promise.resolve<ReplyPreview | null>(null),
      this.buildInboundText(rendered.parts, scene, chatId),
      this.collectInboundAttachments(messageId, rendered.parts, scene, chatId),
    ]);
    if (!text && attachments.length === 0) return;

    const timestamp =
      typeof raw.time === 'number' && raw.time > 0 ? raw.time * 1000 : Date.now();
    const address = formatOneBotAddress(isGroup ? 'group' : 'p2p', chatId);
    const threadKey = isGroup
      ? `im:onebot:group:${chatId}:${senderIdStr}`
      : `im:onebot:dm:${chatId}`;
    const mentionsBot = isGroup ? rendered.mentionsBot || reply?.fromBot === true : true;

    const inbound: ChannelInboundMessage = {
      channelId: this.id,
      channelName: this.name,
      transport: this.transport,
      threadKey,
      messageId,
      ...(replyToMessageId ? { replyToMessageId } : {}),
      ...(reply ? { replyPreview: reply.preview } : {}),
      chatId,
      chatKind: isGroup ? 'group' : 'p2p',
      chatTitle,
      senderId: senderIdStr,
      senderName,
      isBotSender: false,
      mentionsBot,
      text,
      attachments,
      timestamp,
      replyTarget: {
        adapterId: this.id,
        source: 'im',
        address,
        messageId,
      },
    };

    await ctx.onInboundMessage(inbound);
  }

  async sendMessage(payload: ChannelSendPayload): Promise<ChannelSendResult> {
    const parsed = parseOneBotAddress(payload.address);
    if (!parsed) {
      return { ok: false, error: `无效的 OneBot 会话地址: ${payload.address}` };
    }
    const targetId = Number(parsed.targetId);
    if (!Number.isSafeInteger(targetId) || targetId <= 0) {
      return { ok: false, error: `无效的 QQ 号或群号: ${parsed.targetId}` };
    }
    const api = this.api;
    if (!api) {
      return {
        ok: false,
        error: 'OneBot 渠道当前未连接，请先在设置中启用并连接 DeepSukiQQNT',
      };
    }

    const mentionIds: number[] = [];
    for (const raw of payload.mentions ?? []) {
      const userId = Number(String(raw).trim());
      if (!Number.isSafeInteger(userId) || userId <= 0) {
        return { ok: false, error: `无效的 @ QQ 号: ${raw}` };
      }
      mentionIds.push(userId);
    }

    const imageSegments: OneBotOutgoingSegment[] = [];
    const fileAttachments: Array<{ path: string; name: string }> = [];
    for (const attachment of payload.attachments ?? []) {
      const fileName = attachment.name?.trim() || path.basename(attachment.path);
      const ext = path.extname(attachment.path).toLowerCase();
      const mime = (attachment.mimeType ?? '').toLowerCase();
      if (mime.startsWith('image/') || IMAGE_EXTENSIONS.has(ext)) {
        imageSegments.push({
          type: 'image',
          data: { file: pathToFileURL(attachment.path).href },
        });
        continue;
      }
      fileAttachments.push({ path: attachment.path, name: fileName });
    }

    const outboundText = buildOneBotOutboundText(payload.blocks, payload.text);
    const scene: OneBotMessageScene = parsed.chatKind === 'group' ? 'group' : 'private';
    const replyRawId = payload.replyToMessageId
      ? parseOneBotReplyTargetId(payload.replyToMessageId)
      : null;

    const sendSegments = async (segments: OneBotOutgoingSegment[]) => {
      const result =
        parsed.chatKind === 'group'
          ? await api.sendGroupMessage(targetId, segments)
          : await api.sendPrivateMessage(targetId, segments);
      if (result.messageId) this.rememberBotMessageId(result.messageId);
      return result;
    };

    const leadingSegments = (): OneBotOutgoingSegment[] => {
      const segments: OneBotOutgoingSegment[] = [];
      if (replyRawId) {
        segments.push({ type: 'reply', data: { id: replyRawId } });
      }
      for (const userId of mentionIds) {
        segments.push({ type: 'at', data: { qq: String(userId) } });
      }
      return segments;
    };

    const toSendResult = (lastSentId: string): ChannelSendResult => ({
      ok: true,
      ...(lastSentId
        ? {
            messageId: formatOneBotMessageId(scene, String(targetId), lastSentId),
          }
        : {}),
    });

    const sendTextAndImages = async (): Promise<ChannelSendResult> => {
      if (outboundText && (shouldRenderMarkdownToImage(outboundText) || payload.forceImage === true)) {
        let imagePath: string | null = null;
        try {
          imagePath = await renderMarkdownToImagePng(outboundText);
          const result = await sendSegments([
            ...leadingSegments(),
            { type: 'image', data: { file: pathToFileURL(imagePath).href } },
            ...imageSegments,
          ]);
          return toSendResult(result.messageId);
        } catch (error) {
          console.warn(
            `[onebot] Markdown 转图片发送失败，回退为纯文本发送: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        } finally {
          if (imagePath) {
            try {
              fs.rmSync(imagePath, { force: true });
            } catch (error) {
              console.warn('[onebot] 清理 Markdown 临时图片失败', error);
            }
          }
        }
      }

      const chunks = buildOneBotOutboundMessages(payload.blocks, payload.text);
      if (chunks.length === 0 && imageSegments.length === 0) {
        return { ok: true };
      }

      let lastSentId = '';
      try {
        if (chunks.length === 0) {
          const result = await sendSegments([...leadingSegments(), ...imageSegments]);
          lastSentId = result.messageId;
          return toSendResult(lastSentId);
        }

        for (let index = 0; index < chunks.length; index += 1) {
          const segments: OneBotOutgoingSegment[] = [];
          if (index === 0) {
            segments.push(...leadingSegments());
          }
          const chunk = chunks[index]!;
          const text =
            index === 0 && mentionIds.length > 0 && !/^\s/.test(chunk) ? ` ${chunk}` : chunk;
          segments.push({ type: 'text', data: { text } });
          if (index === chunks.length - 1) {
            segments.push(...imageSegments);
          }

          const result = await sendSegments(segments);
          if (result.messageId) lastSentId = result.messageId;
        }
        return toSendResult(lastSentId);
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    };

    const textResult = await sendTextAndImages();
    if (!textResult.ok) return textResult;

    for (const file of fileAttachments) {
      const stat = fs.statSync(file.path, { throwIfNoEntry: false });
      if (!stat?.isFile()) {
        return { ok: false, error: `OneBot 渠道无法发送不存在的文件: ${file.name}` };
      }
      const absPath = path.resolve(file.path);
      try {
        if (parsed.chatKind === 'group') {
          await api.uploadGroupFile(targetId, absPath, file.name);
        } else {
          await api.uploadPrivateFile(targetId, absPath, file.name);
        }
      } catch (error) {
        return {
          ok: false,
          error: `OneBot 文件发送失败 (${file.name}): ${describeError(error)}`,
        };
      }
    }

    return textResult;
  }
}
