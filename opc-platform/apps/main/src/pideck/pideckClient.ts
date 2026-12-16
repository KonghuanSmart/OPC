import fs from 'node:fs';
import path from 'node:path';

export type PideckErrorKind = 'unreachable' | 'unauthorized' | 'http' | 'bad-response';

export class PideckError extends Error {
  readonly kind: PideckErrorKind;
  readonly status?: number;
  readonly code?: string;

  constructor(kind: PideckErrorKind, message: string, opts?: { status?: number; code?: string }) {
    super(message);
    this.name = 'PideckError';
    this.kind = kind;
    if (typeof opts?.status === 'number') this.status = opts.status;
    if (opts?.code) this.code = opts.code;
  }
}

export interface PideckProject {
  id: string;
  name?: string;
  path?: string;
  kind?: string;
  pinned?: boolean;
  sortOrder?: number;
  lastOpenedAt?: number;
}

export interface PideckSession {
  id: string;
  projectId?: string;
  title?: string;
  status?: string;
  projectPath?: string;
  parentSessionId?: string | null;
  updatedAt?: number | string;
  createdAt?: number | string;
}

export interface PideckRuntime {
  sessionId: string;
  agentId?: string;
  runtimeGeneration?: number;
  projectId?: string;
  status?: string;
}

export interface PideckPendingUiRequest {
  sessionId: string;
  agentId: string;
  runtimeGeneration: number;
  requestId: string;
  method: string;
  title?: string;
  options?: string[];
  placeholder?: string;
  prefill?: string;
}

export interface PideckState {
  projects: PideckProject[];
  sessions: PideckSession[];
  runtimes: PideckRuntime[];
  pendingUiRequests: PideckPendingUiRequest[];
  version?: string;
}

export interface PideckMessage {
  id?: string;
  agentId?: string;
  role?: string;
  text?: string;
  timestamp?: number;
  meta?: unknown;
}

export interface PideckUiResponseInput {
  sessionId: string;
  requestId: string;
  agentId: string;
  runtimeGeneration: number;
  response: Record<string, unknown>;
}

interface PideckSettings {
  token: string;
  port: number;
}

const DEFAULT_PORT = 8765;
const SETTINGS_DIRS = ['PiDeck', 'PiDeck Dev'];

export function readPideckSettings(appDataDir: string): PideckSettings | null {
  let fallback: PideckSettings | null = null;
  for (const dir of SETTINGS_DIRS) {
    let raw: string;
    try {
      raw = fs.readFileSync(path.join(appDataDir, dir, 'settings.json'), 'utf8');
    } catch {
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      continue;
    }
    if (!parsed || typeof parsed !== 'object') continue;
    const record = parsed as Record<string, unknown>;
    const token = typeof record.webServiceToken === 'string' ? record.webServiceToken.trim() : '';
    const port =
      typeof record.webServicePort === 'number' &&
      Number.isInteger(record.webServicePort) &&
      record.webServicePort > 0 &&
      record.webServicePort < 65536
        ? record.webServicePort
        : DEFAULT_PORT;
    const settings: PideckSettings = { token, port };
    if (token) return settings;
    if (!fallback) fallback = settings;
  }
  return fallback;
}

function describeFetchFailure(error: unknown): string {
  if (error instanceof Error) {
    const cause = (error as { cause?: { code?: unknown } }).cause;
    if (cause && typeof cause.code === 'string') {
      if (cause.code === 'ECONNREFUSED') return '连接被拒绝';
      return cause.code;
    }
    if (error.name === 'TimeoutError') return '请求超时';
    return error.message;
  }
  return String(error);
}

function normalizeState(raw: unknown): PideckState {
  const record = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const asArray = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);
  return {
    projects: asArray<PideckProject>(record.projects),
    sessions: asArray<PideckSession>(record.sessions),
    runtimes: asArray<PideckRuntime>(record.runtimes),
    pendingUiRequests: asArray<PideckPendingUiRequest>(record.pendingUiRequests),
    ...(typeof record.version === 'string' ? { version: record.version } : {}),
  };
}

export class PideckClient {
  private readonly appDataDir: string;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options: { appDataDir: string; fetchImpl?: typeof fetch; timeoutMs?: number }) {
    this.appDataDir = options.appDataDir;
    this.fetchFn = options.fetchImpl ?? globalThis.fetch;
    this.timeoutMs = options.timeoutMs ?? 15_000;
  }

  private resolveConnection(): { baseUrl: string; token: string } {
    const settings = readPideckSettings(this.appDataDir);
    const port = settings?.port ?? DEFAULT_PORT;
    return { baseUrl: `http://127.0.0.1:${port}`, token: settings?.token ?? '' };
  }

  private async requestJson<T>(method: 'GET' | 'POST', pathname: string, body?: unknown): Promise<T> {
    const { baseUrl, token } = this.resolveConnection();
    if (!token) {
      throw new PideckError(
        'unauthorized',
        '未找到 PiDeck Web 服务令牌（settings.json 的 webServiceToken）：请确认 PiDeck「设置 → Web 服务」已开启',
      );
    }
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    };
    if (body !== undefined) headers['Content-Type'] = 'application/json; charset=utf-8';

    let res: Response;
    try {
      res = await this.fetchFn(`${baseUrl}${pathname}`, {
        method,
        headers,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      throw new PideckError(
        'unreachable',
        `无法连接 PiDeck Web 服务（${baseUrl}）：${describeFetchFailure(error)}`,
      );
    }

    const rawText = await res.text().catch(() => '');
    let parsed: unknown = null;
    if (rawText) {
      try {
        parsed = JSON.parse(rawText);
      } catch {
        parsed = null;
      }
    }
    const payload =
      parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    const code = payload && typeof payload.code === 'string' ? payload.code : undefined;

    if (res.status === 401) {
      throw new PideckError('unauthorized', 'PiDeck Web 服务返回 401（令牌无效或已重置）', {
        status: 401,
        ...(code ? { code } : {}),
      });
    }
    if (!res.ok) {
      throw new PideckError(
        'http',
        `PiDeck 接口 ${pathname} 失败（HTTP ${res.status}${code ? `，${code}` : ''}）`,
        { status: res.status, ...(code ? { code } : {}) },
      );
    }
    if (!payload) {
      throw new PideckError('bad-response', `PiDeck 接口 ${pathname} 返回了无法解析的内容`);
    }
    return payload as T;
  }

  async getState(): Promise<PideckState> {
    return normalizeState(await this.requestJson<unknown>('GET', '/api/state'));
  }

  async createSession(projectId: string, title?: string): Promise<{ session?: PideckSession }> {
    return this.requestJson<{ session?: PideckSession }>('POST', '/api/sessions', {
      projectId,
      ...(title ? { title } : {}),
    });
  }

  async sendPrompt(sessionId: string, requestId: string, message: string): Promise<void> {
    const res = await this.requestJson<{ result?: { accepted?: boolean } }>(
      'POST',
      `/api/sessions/${encodeURIComponent(sessionId)}/prompt`,
      { requestId, message },
    );
    if (res.result && res.result.accepted === false) {
      throw new PideckError('http', 'PiDeck 未接受这条消息（accepted=false）');
    }
  }

  async getMessages(sessionId: string): Promise<PideckMessage[]> {
    const res = await this.requestJson<{ messages?: PideckMessage[] }>(
      'GET',
      `/api/sessions/${encodeURIComponent(sessionId)}/messages`,
    );
    return Array.isArray(res.messages) ? res.messages : [];
  }

  async sendUiResponse(input: PideckUiResponseInput): Promise<void> {
    await this.requestJson<Record<string, unknown>>('POST', '/api/ui-response', input);
  }

  async streamState(onState: (state: PideckState) => void, signal: AbortSignal): Promise<void> {
    const { baseUrl, token } = this.resolveConnection();
    if (!token) {
      throw new PideckError(
        'unauthorized',
        '未找到 PiDeck Web 服务令牌（settings.json 的 webServiceToken）',
      );
    }
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', onAbort, { once: true });

    let res: Response;
    try {
      res = await this.fetchFn(`${baseUrl}/api/events`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}`, Accept: 'text/event-stream' },
        signal: controller.signal,
      });
    } catch (error) {
      signal.removeEventListener('abort', onAbort);
      if (signal.aborted) return;
      throw new PideckError(
        'unreachable',
        `无法连接 PiDeck 事件流（${baseUrl}）：${describeFetchFailure(error)}`,
      );
    }

    if (res.status === 401) {
      signal.removeEventListener('abort', onAbort);
      throw new PideckError('unauthorized', 'PiDeck 事件流返回 401（令牌无效或已重置）', {
        status: 401,
      });
    }
    if (!res.ok || !res.body) {
      signal.removeEventListener('abort', onAbort);
      throw new PideckError('http', `PiDeck 事件流连接失败（HTTP ${res.status}）`, {
        status: res.status,
      });
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let eventName = '';
    let dataLines: string[] = [];

    const dispatch = () => {
      const name = eventName;
      const data = dataLines.join('\n');
      eventName = '';
      dataLines = [];
      if (!data) return;
      if (name && name !== 'state') return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(data);
      } catch {
        return;
      }
      onState(normalizeState(parsed));
    };

    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let newlineIndex = buffer.indexOf('\n');
        while (newlineIndex >= 0) {
          let line = buffer.slice(0, newlineIndex);
          buffer = buffer.slice(newlineIndex + 1);
          if (line.endsWith('\r')) line = line.slice(0, -1);
          if (line === '') {
            dispatch();
          } else if (!line.startsWith(':')) {
            const colon = line.indexOf(':');
            const field = colon >= 0 ? line.slice(0, colon) : line;
            let fieldValue = colon >= 0 ? line.slice(colon + 1) : '';
            if (fieldValue.startsWith(' ')) fieldValue = fieldValue.slice(1);
            if (field === 'event') eventName = fieldValue;
            else if (field === 'data') dataLines.push(fieldValue);
          }
          newlineIndex = buffer.indexOf('\n');
        }
      }
    } finally {
      signal.removeEventListener('abort', onAbort);
      try {
        await reader.cancel();
      } catch {
        // stream already closed
      }
    }
  }
}
