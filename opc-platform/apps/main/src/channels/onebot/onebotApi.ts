import {
  DEFAULT_ONEBOT_BASE_URL,
  DEFAULT_ONEBOT_WS_URL,
  type OneBotOutgoingSegment,
} from './onebotFormat';

export type FetchLike = typeof fetch;

export function normalizeOneBotBaseUrl(raw?: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return DEFAULT_ONEBOT_BASE_URL;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`无效的 OneBot HTTP 接口地址: ${trimmed}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`OneBot HTTP 接口地址仅支持 http/https 协议: ${trimmed}`);
  }
  return parsed.toString().replace(/\/+$/, '');
}

export function normalizeOneBotWsUrl(raw?: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return DEFAULT_ONEBOT_WS_URL;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`无效的 OneBot 事件 WebSocket 地址: ${trimmed}`);
  }
  if (parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') {
    throw new Error(`OneBot 事件 WebSocket 地址仅支持 ws/wss 协议: ${trimmed}`);
  }
  return parsed.toString();
}

export class OneBotApiError extends Error {
  readonly retcode?: number;

  constructor(message: string, opts?: { retcode?: number }) {
    super(message);
    this.name = 'OneBotApiError';
    if (typeof opts?.retcode === 'number') {
      this.retcode = opts.retcode;
    }
  }
}

export interface OneBotLoginInfo {
  userId: number;
  nickname: string;
}

export interface OneBotSendResult {
  messageId: string;
}

export interface OneBotStatus {
  online: boolean;
  good: boolean;
}

export interface OneBotVersionInfo {
  appName: string;
  appVersion: string;
  protocolVersion: string;
}

export interface OneBotGroupInfo {
  groupId: number;
  groupName: string;
  memberCount: number;
  maxMemberCount: number;
}

export interface OneBotGroupMemberInfo {
  userId: number;
  nickname: string;
  card: string;
}

export interface OneBotStrangerInfo {
  userId: number;
  nickname: string;
}

export interface OneBotMessageRecord {
  messageId: string;
  realId: string;
  messageType?: 'group' | 'private';
  groupId?: number;
  userId: number | null;
  time?: number;
  senderUserId: number | null;
  senderName: string;
  message: unknown;
  rawMessage?: string;
}

export interface OneBotForwardNode {
  userId: number | null;
  nickname: string;
  time?: number;
  content: unknown;
}

export interface OneBotImageInfo {
  url: string;
  fileName?: string;
  fileSize?: number;
}

export interface OneBotFileUploadResult {
  fileId: string;
}

export interface OneBotApiConfig {
  baseUrl: string;
  accessToken?: string;
  fetchImpl?: FetchLike;
}

export interface OneBotEvent {
  post_type?: string;
  message_type?: string;
  sub_type?: string;
  meta_event_type?: string;
  time?: number;
  self_id?: number | string;
  message_id?: number | string;
  real_id?: number | string;
  user_id?: number | string;
  group_id?: number | string;
  message?: unknown;
  raw_message?: string;
  sender?: {
    user_id?: number | string;
    nickname?: string;
    card?: string;
    role?: string;
  };
  [key: string]: unknown;
}

interface OneBotGeneralResponse<T> {
  status?: string;
  retcode?: number;
  data?: T | null;
  message?: string;
  wording?: string;
}

interface RawLoginInfoOutput {
  user_id?: number | string;
  nickname?: string;
}

interface RawSendMessageOutput {
  message_id?: number | string;
}

interface RawStatusOutput {
  online?: boolean;
  good?: boolean;
}

interface RawVersionInfoOutput {
  app_name?: string;
  app_version?: string;
  protocol_version?: string;
}

interface RawGroupInfoOutput {
  group_id?: number | string;
  group_name?: string;
  member_count?: number | string;
  max_member_count?: number | string;
}

interface RawGroupMemberInfoOutput {
  group_id?: number | string;
  user_id?: number | string;
  nickname?: string;
  card?: string;
}

interface RawStrangerInfoOutput {
  user_id?: number | string;
  nickname?: string;
}

interface RawMessageRecordOutput {
  time?: number | string;
  message_type?: string;
  message_id?: number | string;
  real_id?: number | string;
  group_id?: number | string;
  user_id?: number | string;
  sender?: { user_id?: number | string; nickname?: string; card?: string };
  message?: unknown;
  raw_message?: string;
}

interface RawMessageListOutput {
  messages?: RawMessageRecordOutput[];
}

interface RawForwardNodeOutput {
  user_id?: number | string;
  nickname?: string;
  time?: number | string;
  content?: unknown;
}

interface RawForwardListOutput {
  messages?: RawForwardNodeOutput[];
}

interface RawImageOutput {
  file?: string;
  file_id?: string;
  url?: string;
  file_name?: string;
  file_size?: number | string;
}

interface RawFileUrlOutput {
  url?: string;
}

interface RawFileUploadOutput {
  file_id?: string;
}

const ONEBOT_REQUEST_TIMEOUT_MS = 15_000;

function normalizeReturnedMessageId(raw: unknown): string {
  if (typeof raw === 'number' && Number.isSafeInteger(raw)) return String(raw);
  if (typeof raw === 'string') return raw.trim();
  return '';
}

function normalizeIdNumber(raw: unknown): number | null {
  const value = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : NaN;
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

function normalizeCount(raw: unknown): number {
  const value = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : NaN;
  return Number.isSafeInteger(value) && value > 0 ? value : 0;
}

function normalizeTime(raw: unknown): number | undefined {
  const value = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : NaN;
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

function normalizeRecord(raw: RawMessageRecordOutput | null | undefined): OneBotMessageRecord {
  const sender = raw?.sender && typeof raw.sender === 'object' ? raw.sender : undefined;
  const messageType = raw?.message_type === 'group' || raw?.message_type === 'private'
    ? raw.message_type
    : undefined;
  const groupId = normalizeIdNumber(raw?.group_id);
  const senderUserId = normalizeIdNumber(sender?.user_id ?? raw?.user_id);
  const nickname = typeof sender?.nickname === 'string' ? sender.nickname.trim() : '';
  const card = typeof sender?.card === 'string' ? sender.card.trim() : '';
  const time = normalizeTime(raw?.time);
  return {
    messageId: normalizeReturnedMessageId(raw?.message_id),
    realId: normalizeReturnedMessageId(raw?.real_id),
    ...(messageType ? { messageType } : {}),
    ...(groupId !== null ? { groupId } : {}),
    userId: normalizeIdNumber(raw?.user_id),
    ...(time !== undefined ? { time } : {}),
    senderUserId,
    senderName: nickname || card,
    message: raw?.message,
    ...(typeof raw?.raw_message === 'string' ? { rawMessage: raw.raw_message } : {}),
  };
}

export class OneBotApi {
  private readonly fetchFn: FetchLike;
  private readonly baseUrl: string;
  private readonly accessToken: string;

  constructor(config: OneBotApiConfig) {
    this.fetchFn = config.fetchImpl ?? globalThis.fetch;
    this.baseUrl = normalizeOneBotBaseUrl(config.baseUrl);
    this.accessToken = (config.accessToken ?? '').trim();
  }

  getAccessToken(): string {
    return this.accessToken;
  }

  private async call<T extends object>(
    action: string,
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
      res = await this.fetchFn(`${this.baseUrl}/${action}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(ONEBOT_REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new OneBotApiError(`无法连接 OneBot 协议端 ${this.baseUrl}: ${message}`);
    }

    const rawText = await res.text();
    let parsed: OneBotGeneralResponse<T> | null = null;
    if (rawText) {
      try {
        const candidate = JSON.parse(rawText) as unknown;
        if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
          parsed = candidate as OneBotGeneralResponse<T>;
        }
      } catch {
        parsed = null;
      }
    }

    if (!res.ok) {
      const detail = parsed?.message?.trim() || parsed?.wording?.trim() || rawText.trim();
      if (res.status === 401) {
        throw new OneBotApiError(
          'OneBot 协议端鉴权失败 (HTTP 401)，请检查 Access Token 是否与 DeepSukiQQNT OneBot 端点一致',
        );
      }
      if (res.status === 403) {
        throw new OneBotApiError('OneBot 协议端 Access Token 无效 (HTTP 403)');
      }
      if (res.status === 404) {
        throw new OneBotApiError(`OneBot 协议端不存在接口 /${action} (HTTP 404)`);
      }
      throw new OneBotApiError(
        `OneBot API 请求失败 (HTTP ${res.status}): ${detail || action}`,
      );
    }

    if (!parsed || typeof parsed.status !== 'string') {
      throw new OneBotApiError(`OneBot 协议端返回了无法解析的响应: /${action}`);
    }

    if (
      parsed.status !== 'ok' ||
      (typeof parsed.retcode === 'number' && parsed.retcode !== 0)
    ) {
      throw new OneBotApiError(
        `OneBot 协议端返回错误 (retcode ${parsed.retcode ?? 'unknown'}): ${
          parsed.message?.trim() || parsed.wording?.trim() || '未知错误'
        }`,
        { ...(typeof parsed.retcode === 'number' ? { retcode: parsed.retcode } : {}) },
      );
    }

    return (parsed.data ?? {}) as T;
  }

  async getLoginInfo(): Promise<OneBotLoginInfo> {
    const data = await this.call<RawLoginInfoOutput>('get_login_info', {});
    const userId = Number(data.user_id);
    if (!Number.isSafeInteger(userId) || userId <= 0) {
      throw new OneBotApiError('OneBot 协议端未返回有效的登录 QQ 号');
    }
    return {
      userId,
      nickname: typeof data.nickname === 'string' ? data.nickname : '',
    };
  }

  async getStatus(): Promise<OneBotStatus> {
    const data = await this.call<RawStatusOutput>('get_status', {});
    return {
      online: data.online === true,
      good: data.good === true,
    };
  }

  async getVersionInfo(): Promise<OneBotVersionInfo> {
    const data = await this.call<RawVersionInfoOutput>('get_version_info', {});
    return {
      appName: typeof data.app_name === 'string' ? data.app_name : '',
      appVersion: typeof data.app_version === 'string' ? data.app_version : '',
      protocolVersion: typeof data.protocol_version === 'string' ? data.protocol_version : '',
    };
  }

  async getGroupInfo(groupId: number): Promise<OneBotGroupInfo> {
    const data = await this.call<RawGroupInfoOutput>('get_group_info', { group_id: groupId });
    const resolvedId = normalizeIdNumber(data.group_id) ?? groupId;
    const groupName = typeof data.group_name === 'string' ? data.group_name.trim() : '';
    if (!groupName) {
      throw new OneBotApiError(`OneBot 协议端未返回群 ${groupId} 的群名`);
    }
    return {
      groupId: resolvedId,
      groupName,
      memberCount: normalizeCount(data.member_count),
      maxMemberCount: normalizeCount(data.max_member_count),
    };
  }

  async getGroupMemberInfo(groupId: number, userId: number): Promise<OneBotGroupMemberInfo> {
    const data = await this.call<RawGroupMemberInfoOutput>('get_group_member_info', {
      group_id: groupId,
      user_id: userId,
    });
    return {
      userId: normalizeIdNumber(data.user_id) ?? userId,
      nickname: typeof data.nickname === 'string' ? data.nickname.trim() : '',
      card: typeof data.card === 'string' ? data.card.trim() : '',
    };
  }

  async getStrangerInfo(userId: number): Promise<OneBotStrangerInfo> {
    const data = await this.call<RawStrangerInfoOutput>('get_stranger_info', { user_id: userId });
    return {
      userId: normalizeIdNumber(data.user_id) ?? userId,
      nickname: typeof data.nickname === 'string' ? data.nickname.trim() : '',
    };
  }

  async getMsg(messageId: string): Promise<OneBotMessageRecord> {
    const numeric = Number(messageId);
    const payload = {
      message_id: Number.isSafeInteger(numeric) && numeric > 0 ? numeric : messageId,
    };
    const data = await this.call<RawMessageRecordOutput>('get_msg', payload);
    const record = normalizeRecord(data);
    if (!record.messageId) {
      throw new OneBotApiError(`OneBot get_msg 未返回有效的 message_id: ${messageId}`);
    }
    return record;
  }

  async getForwardMsg(
    resId: string,
    target: { groupId?: number; userId?: number },
  ): Promise<OneBotForwardNode[]> {
    const payload: Record<string, unknown> = { id: resId };
    if (target.groupId) payload.group_id = target.groupId;
    else if (target.userId) payload.user_id = target.userId;
    const data = await this.call<RawForwardListOutput>('get_forward_msg', payload);
    const nodes = Array.isArray(data.messages) ? data.messages : [];
    return nodes
      .filter((node): node is RawForwardNodeOutput => Boolean(node) && typeof node === 'object')
      .map((node) => {
        const time = normalizeTime(node.time);
        return {
          userId: normalizeIdNumber(node.user_id),
          nickname: typeof node.nickname === 'string' ? node.nickname.trim() : '',
          ...(time !== undefined ? { time } : {}),
          content: node.content,
        };
      });
  }

  async getImage(file: string): Promise<OneBotImageInfo> {
    const data = await this.call<RawImageOutput>('get_image', { file });
    const url = typeof data.url === 'string' ? data.url.trim() : '';
    if (!url) {
      throw new OneBotApiError('OneBot get_image 未返回图片下载地址');
    }
    const fileName = typeof data.file_name === 'string' ? data.file_name.trim() : '';
    const fileSize = normalizeCount(data.file_size);
    return {
      url,
      ...(fileName ? { fileName } : {}),
      ...(fileSize > 0 ? { fileSize } : {}),
    };
  }

  async getGroupFileUrl(groupId: number, fileId: string, name?: string): Promise<string> {
    const payload: Record<string, unknown> = { group_id: groupId, file_id: fileId };
    if (name) payload.name = name;
    const data = await this.call<RawFileUrlOutput>('get_group_file_url', payload);
    const url = typeof data.url === 'string' ? data.url.trim() : '';
    if (!url) {
      throw new OneBotApiError('OneBot get_group_file_url 未返回下载地址');
    }
    return url;
  }

  async getGroupMsgHistory(
    groupId: number,
    options: { messageSeq?: number; count?: number } = {},
  ): Promise<OneBotMessageRecord[]> {
    const payload: Record<string, unknown> = { group_id: groupId };
    if (options.messageSeq && options.messageSeq > 0) payload.message_seq = options.messageSeq;
    if (options.count && options.count > 0) payload.count = options.count;
    const data = await this.call<RawMessageListOutput>('get_group_msg_history', payload);
    return this.normalizeHistoryList(data);
  }

  async getFriendMsgHistory(userId: number, count?: number): Promise<OneBotMessageRecord[]> {
    const payload: Record<string, unknown> = { user_id: userId };
    if (count && count > 0) payload.count = count;
    const data = await this.call<RawMessageListOutput>('get_friend_msg_history', payload);
    return this.normalizeHistoryList(data);
  }

  private normalizeHistoryList(data: RawMessageListOutput): OneBotMessageRecord[] {
    const list = Array.isArray(data.messages) ? data.messages : [];
    return list
      .filter((item): item is RawMessageRecordOutput => Boolean(item) && typeof item === 'object')
      .map((item) => normalizeRecord(item));
  }

  async uploadGroupFile(groupId: number, filePath: string, name: string): Promise<OneBotFileUploadResult> {
    const data = await this.call<RawFileUploadOutput>('upload_group_file', {
      group_id: groupId,
      file: filePath,
      name,
    });
    return { fileId: typeof data.file_id === 'string' ? data.file_id.trim() : '' };
  }

  async uploadPrivateFile(userId: number, filePath: string, name: string): Promise<OneBotFileUploadResult> {
    const data = await this.call<RawFileUploadOutput>('upload_private_file', {
      user_id: userId,
      file: filePath,
      name,
    });
    return { fileId: typeof data.file_id === 'string' ? data.file_id.trim() : '' };
  }

  async sendPrivateMessage(
    userId: number,
    message: readonly OneBotOutgoingSegment[],
  ): Promise<OneBotSendResult> {
    const data = await this.call<RawSendMessageOutput>('send_private_msg', {
      user_id: userId,
      message,
    });
    return {
      messageId: normalizeReturnedMessageId(data.message_id),
    };
  }

  async sendGroupMessage(
    groupId: number,
    message: readonly OneBotOutgoingSegment[],
  ): Promise<OneBotSendResult> {
    const data = await this.call<RawSendMessageOutput>('send_group_msg', {
      group_id: groupId,
      message,
    });
    return {
      messageId: normalizeReturnedMessageId(data.message_id),
    };
  }
}
