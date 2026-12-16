import { DEFAULT_MILKY_BASE_URL } from './milkyFormat';

export type FetchLike = typeof fetch;

export function normalizeMilkyBaseUrl(raw?: string): string {
  const trimmed = (raw ?? '').trim().replace(/\/+$/, '');
  if (!trimmed) return DEFAULT_MILKY_BASE_URL;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`无效的 Milky 协议端地址: ${trimmed}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Milky 协议端地址仅支持 http/https 协议: ${trimmed}`);
  }
  return parsed.toString().replace(/\/+$/, '');
}

export class MilkyApiError extends Error {
  readonly retcode?: number;

  constructor(message: string, opts?: { retcode?: number }) {
    super(message);
    this.name = 'MilkyApiError';
    if (typeof opts?.retcode === 'number') {
      this.retcode = opts.retcode;
    }
  }
}

export interface MilkyLoginInfo {
  uin: number;
  nickname: string;
}

export interface MilkyOutgoingTextSegment {
  type: 'text';
  data: { text: string };
}

export interface MilkyOutgoingReplySegment {
  type: 'reply';
  data: { message_seq: number };
}

export interface MilkyOutgoingMentionSegment {
  type: 'mention';
  data: { user_id: number };
}

export interface MilkyOutgoingImageSegment {
  type: 'image';
  data: {
    uri: string;
    sub_type?: string;
    summary?: string;
  };
}

export type MilkyOutgoingSegment =
  | MilkyOutgoingTextSegment
  | MilkyOutgoingReplySegment
  | MilkyOutgoingMentionSegment
  | MilkyOutgoingImageSegment;

export interface MilkySendResult {
  messageSeq: number;
  time: number;
}

export interface MilkyApiConfig {
  baseUrl: string;
  accessToken?: string;
  fetchImpl?: FetchLike;
}

export interface MilkyEventEnvelope {
  event_type?: string;
  time?: number;
  self_id?: number;
  data?: unknown;
}

interface MilkyGeneralResponse<T> {
  status?: string;
  retcode?: number;
  data?: T;
  message?: string;
}

interface RawLoginInfoOutput {
  uin?: number;
  nickname?: string;
}

interface RawSendMessageOutput {
  message_seq?: number;
  time?: number;
}

const MILKY_REQUEST_TIMEOUT_MS = 15_000;

export class MilkyApi {
  private readonly fetchFn: FetchLike;
  private readonly baseUrl: string;
  private readonly accessToken: string;

  constructor(config: MilkyApiConfig) {
    this.fetchFn = config.fetchImpl ?? globalThis.fetch;
    this.baseUrl = normalizeMilkyBaseUrl(config.baseUrl);
    this.accessToken = (config.accessToken ?? '').trim();
  }

  getEventUrl(): string {
    const wsBase = this.baseUrl.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:');
    return `${wsBase}/event`;
  }

  getAccessToken(): string {
    return this.accessToken;
  }

  private async call<T extends object>(
    endpoint: string,
    payload: Record<string, unknown>,
  ): Promise<T> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json; charset=utf-8',
    };
    if (this.accessToken) {
      headers.Authorization = `Bearer ${this.accessToken}`;
    }

    let res: Response;
    try {
      res = await this.fetchFn(`${this.baseUrl}/api${endpoint}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(MILKY_REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new MilkyApiError(`无法连接 Milky 协议端 ${this.baseUrl}: ${message}`);
    }

    const rawText = await res.text();
    let parsed: MilkyGeneralResponse<T> = {};
    if (rawText) {
      try {
        parsed = JSON.parse(rawText) as MilkyGeneralResponse<T>;
      } catch {
        parsed = {};
      }
    }

    if (!res.ok) {
      const detail = parsed.message?.trim() || rawText.trim();
      if (res.status === 401) {
        throw new MilkyApiError('Milky 协议端鉴权失败 (HTTP 401)，请检查 Access Token 是否正确');
      }
      if (res.status === 404) {
        throw new MilkyApiError(`Milky 协议端不存在接口 /api${endpoint} (HTTP 404)`);
      }
      throw new MilkyApiError(
        `Milky API 请求失败 (HTTP ${res.status}): ${detail || endpoint}`,
      );
    }

    if (
      parsed.status !== 'ok' ||
      (typeof parsed.retcode === 'number' && parsed.retcode !== 0)
    ) {
      throw new MilkyApiError(
        `Milky 协议端返回错误 (retcode ${parsed.retcode ?? 'unknown'}): ${parsed.message?.trim() || '未知错误'}`,
        { ...(typeof parsed.retcode === 'number' ? { retcode: parsed.retcode } : {}) },
      );
    }

    return (parsed.data ?? {}) as T;
  }

  async getLoginInfo(): Promise<MilkyLoginInfo> {
    const data = await this.call<RawLoginInfoOutput>('/get_login_info', {});
    const uin = Number(data.uin);
    if (!Number.isSafeInteger(uin) || uin <= 0) {
      throw new MilkyApiError('Milky 协议端未返回有效的登录 QQ 号');
    }
    return {
      uin,
      nickname: typeof data.nickname === 'string' ? data.nickname : '',
    };
  }

  async sendPrivateMessage(
    userId: number,
    message: readonly MilkyOutgoingSegment[],
  ): Promise<MilkySendResult> {
    const data = await this.call<RawSendMessageOutput>('/send_private_message', {
      user_id: userId,
      message,
    });
    return {
      messageSeq: Number(data.message_seq ?? 0),
      time: Number(data.time ?? 0),
    };
  }

  async sendGroupMessage(
    groupId: number,
    message: readonly MilkyOutgoingSegment[],
  ): Promise<MilkySendResult> {
    const data = await this.call<RawSendMessageOutput>('/send_group_message', {
      group_id: groupId,
      message,
    });
    return {
      messageSeq: Number(data.message_seq ?? 0),
      time: Number(data.time ?? 0),
    };
  }
}
