import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import type {
  ChannelAccessConfig,
  ChannelConnectionTestResult,
  ChannelPairingRequest,
  ChannelRuntimeStatus,
  ChannelTargetView,
  ChannelTestDraft,
  ChannelView,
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
  MilkyApi,
  normalizeMilkyBaseUrl,
  type MilkyEventEnvelope,
  type MilkyOutgoingSegment,
} from './milkyApi';
import {
  buildMilkyOutboundMessages,
  buildMilkyOutboundText,
  formatMilkyAddress,
  formatMilkyMessageId,
  parseMilkyAddress,
  parseMilkyMessageSeq,
} from './milkyFormat';
import { MilkySocketClient } from './milkySocket';
import { renderMarkdownToImagePng } from '../../mdImage/service';
import { shouldRenderMarkdownToImage } from '../../mdImage/shouldRenderMarkdownToImage';

const MAX_SEEN_MESSAGES = 500;

interface MilkyFriendEntity {
  user_id?: number;
  nickname?: string;
  remark?: string;
}

interface MilkyGroupEntity {
  group_id?: number;
  group_name?: string;
}

interface MilkyGroupMemberEntity {
  user_id?: number;
  nickname?: string;
  card?: string;
}

interface MilkyIncomingSegment {
  type?: string;
  data?: Record<string, unknown>;
}

interface MilkyIncomingMessage {
  message_scene?: string;
  peer_id?: number;
  message_seq?: number;
  sender_id?: number;
  time?: number;
  segments?: MilkyIncomingSegment[];
  friend?: MilkyFriendEntity;
  group?: MilkyGroupEntity;
  group_member?: MilkyGroupMemberEntity;
}

function asPositiveInteger(raw: unknown): number | null {
  const value = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : NaN;
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

function nonEmptyText(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return trimmed ? trimmed : undefined;
}

function renderMilkySegments(
  segments: readonly MilkyIncomingSegment[],
  botId: number | null,
): { text: string; mentionsBot: boolean; replyToMessageSeq: number | null } {
  const parts: string[] = [];
  let mentionsBot = false;
  let replyToMessageSeq: number | null = null;

  for (const segment of segments) {
    if (!segment || typeof segment !== 'object') continue;
    const type = typeof segment.type === 'string' ? segment.type : '';
    const data =
      segment.data && typeof segment.data === 'object' && !Array.isArray(segment.data)
        ? segment.data
        : {};

    switch (type) {
      case 'text':
        if (typeof data.text === 'string') parts.push(data.text);
        break;
      case 'mention': {
        const userId = asPositiveInteger(data.user_id);
        if (userId !== null && botId !== null && userId === botId) {
          mentionsBot = true;
          break;
        }
        const name = nonEmptyText(data.name) ?? (userId !== null ? String(userId) : undefined);
        if (name) parts.push(`@${name}`);
        break;
      }
      case 'mention_all':
        parts.push('@全体成员');
        break;
      case 'face':
        parts.push('[表情]');
        break;
      case 'reply': {
        const senderId = asPositiveInteger(data.sender_id);
        if (senderId !== null && botId !== null && senderId === botId) {
          mentionsBot = true;
        }
        const replySeq = asPositiveInteger(data.message_seq);
        if (replySeq !== null && replyToMessageSeq === null) {
          replyToMessageSeq = replySeq;
        }
        break;
      }
      case 'image':
        parts.push('[图片]');
        break;
      case 'record':
        parts.push('[语音]');
        break;
      case 'video':
        parts.push('[视频]');
        break;
      case 'file': {
        const fileName = nonEmptyText(data.file_name);
        parts.push(fileName ? `[文件: ${fileName}]` : '[文件]');
        break;
      }
      case 'forward':
        parts.push('[合并转发]');
        break;
      case 'market_face':
        parts.push('[贴图表情]');
        break;
      case 'light_app': {
        const appName = nonEmptyText(data.app_name);
        parts.push(appName ? `[小程序: ${appName}]` : '[小程序]');
        break;
      }
      case 'xml':
        parts.push('[XML 消息]');
        break;
      case 'markdown':
        if (typeof data.content === 'string') parts.push(data.content);
        break;
      default:
        if (type) parts.push(`[${type}]`);
        break;
    }
  }

  return { text: parts.join('').trim(), mentionsBot, replyToMessageSeq };
}

export class MilkyPlugin implements ChannelPlugin {
  readonly id = 'milky' as const;
  readonly name = 'Milky / Yogurt';
  readonly transport = 'socket' as const;

  private ctx: ChannelPluginContext | null = null;
  private api: MilkyApi | null = null;
  private socketClient: MilkySocketClient | null = null;
  private botUin: number | null = null;
  private seenMessages = new Set<string>();
  private status: ChannelRuntimeStatus = {
    channelId: 'milky',
    transport: 'socket',
    state: 'disabled',
  };

  constructor(private readonly store: ChannelStore) {}

  isConfigured(): boolean {
    return Boolean(this.store.getMilkyConfig().baseUrl);
  }

  isEnabled(): boolean {
    return this.store.getMilkyConfig().enabled;
  }

  shouldMirrorToDesktop(): boolean {
    return this.store.getMilkyConfig().mirrorToDesktop;
  }

  getAccessConfig(): ChannelAccessConfig {
    return this.store.getMilkyConfig().access;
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
      settings: this.store.getMilkySettingsView(),
      pendingPairings: extra.pendingPairings,
      knownTargets: extra.knownTargets,
    };
  }

  matchesAddress(address: string): boolean {
    return parseMilkyAddress(address) !== null;
  }

  formatTargetAddress(
    chatKind: 'p2p' | 'group',
    ids: { chatId: string; senderId: string },
  ): string {
    const targetId = chatKind === 'group' ? ids.chatId || ids.senderId : ids.senderId || ids.chatId;
    return formatMilkyAddress(chatKind, targetId);
  }

  extractDisplayChatId(address: string): string {
    return parseMilkyAddress(address)?.targetId ?? address;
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

  private stopSocketOnly(): void {
    if (this.socketClient) {
      this.socketClient.stop();
      this.socketClient = null;
    }
    this.api = null;
    this.botUin = null;
  }

  async start(ctx: ChannelPluginContext): Promise<void> {
    this.ctx = ctx;
    this.stopSocketOnly();

    const cfg = this.store.getMilkyConfig();
    if (!cfg.enabled) {
      this.setStatus({
        state: 'disabled',
        lastError: undefined,
        lastErrorAt: undefined,
      });
      return;
    }

    let api: MilkyApi;
    try {
      api = new MilkyApi({
        baseUrl: cfg.baseUrl,
        accessToken: cfg.accessToken,
      });
    } catch (error) {
      this.setStatus({
        state: 'error',
        lastError: error instanceof Error ? error.message : String(error),
        lastErrorAt: Date.now(),
      });
      return;
    }
    this.api = api;

    this.setStatus({
      state: 'connecting',
      lastError: undefined,
      lastErrorAt: undefined,
    });

    try {
      const login = await api.getLoginInfo();
      if (this.api !== api) return;
      this.botUin = login.uin;
      this.setStatus({
        botName: login.nickname || String(login.uin),
        botOpenId: String(login.uin),
      });
    } catch (error) {
      if (this.api !== api) return;
      this.api = null;
      this.botUin = null;
      this.setStatus({
        state: 'error',
        lastError: error instanceof Error ? error.message : String(error),
        lastErrorAt: Date.now(),
      });
      return;
    }

    const socketClient = new MilkySocketClient({
      getEventUrl: () => api.getEventUrl(),
      getToken: () => api.getAccessToken(),
      onConnected: () => {
        if (this.socketClient !== socketClient) return;
        this.setStatus({
          state: 'connected',
          connectedAt: Date.now(),
          lastError: undefined,
          lastErrorAt: undefined,
        });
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
      if (this.socketClient === socketClient) {
        this.setStatus({
          state: 'error',
          lastError: error instanceof Error ? error.message : String(error),
          lastErrorAt: Date.now(),
        });
      }
    }
  }

  async stop(): Promise<void> {
    this.stopSocketOnly();
    const cfg = this.store.getMilkyConfig();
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
    const saved = this.store.getMilkyConfig();
    const accessToken =
      typeof raw.accessToken === 'string' && raw.accessToken.trim()
        ? raw.accessToken.trim()
        : saved.accessToken;

    try {
      const baseUrl = normalizeMilkyBaseUrl(
        typeof raw.baseUrl === 'string' ? raw.baseUrl : saved.baseUrl,
      );
      const api = new MilkyApi({ baseUrl, accessToken });
      const login = await api.getLoginInfo();
      return {
        ok: true,
        botName: login.nickname || String(login.uin),
        botOpenId: String(login.uin),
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

  private rememberSeenMessage(messageId: string): boolean {
    if (this.seenMessages.has(messageId)) return false;
    this.seenMessages.add(messageId);
    if (this.seenMessages.size > MAX_SEEN_MESSAGES) {
      const oldest = this.seenMessages.values().next().value;
      if (oldest) this.seenMessages.delete(oldest);
    }
    return true;
  }

  private async handleEvent(raw: MilkyEventEnvelope): Promise<void> {
    const ctx = this.ctx;
    if (!ctx) return;
    if (raw.event_type !== 'message_receive') return;

    const data =
      raw.data && typeof raw.data === 'object' && !Array.isArray(raw.data)
        ? (raw.data as MilkyIncomingMessage)
        : null;
    if (!data) return;

    const scene =
      data.message_scene === 'friend'
        ? 'friend'
        : data.message_scene === 'group'
          ? 'group'
          : null;
    if (!scene) return;

    const peerId = asPositiveInteger(data.peer_id);
    const messageSeq = asPositiveInteger(data.message_seq);
    const senderId = asPositiveInteger(data.sender_id);
    if (peerId === null || messageSeq === null || senderId === null) return;

    const eventSelfId = asPositiveInteger(raw.self_id);
    if (eventSelfId !== null && senderId === eventSelfId) return;
    if (this.botUin !== null && senderId === this.botUin) return;
    const botId = eventSelfId ?? this.botUin;

    const messageId = formatMilkyMessageId(scene, String(peerId), String(messageSeq));
    if (!this.rememberSeenMessage(messageId)) return;

    this.setStatus({ lastEventAt: Date.now() });

    const segments = Array.isArray(data.segments)
      ? data.segments.filter(
          (item): item is MilkyIncomingSegment => Boolean(item) && typeof item === 'object',
        )
      : [];
    const { text, mentionsBot, replyToMessageSeq } = renderMilkySegments(segments, botId);
    if (!text) return;

    const isGroup = scene === 'group';
    const chatKind: 'p2p' | 'group' = isGroup ? 'group' : 'p2p';
    const chatId = String(peerId);
    const senderIdStr = String(senderId);
    const senderName = isGroup
      ? (nonEmptyText(data.group_member?.card) ??
        nonEmptyText(data.group_member?.nickname) ??
        senderIdStr)
      : (nonEmptyText(data.friend?.remark) ??
        nonEmptyText(data.friend?.nickname) ??
        senderIdStr);
    const chatTitle = isGroup
      ? (nonEmptyText(data.group?.group_name) ?? `QQ 群 ${chatId}`)
      : senderName;
    const timestamp =
      typeof data.time === 'number' && data.time > 0
        ? data.time * 1000
        : typeof raw.time === 'number' && raw.time > 0
          ? raw.time * 1000
          : Date.now();
    const address = formatMilkyAddress(chatKind, chatId);
    const threadKey = isGroup
      ? `im:milky:group:${chatId}:${senderIdStr}`
      : `im:milky:dm:${chatId}`;
    const replyToMessageId =
      replyToMessageSeq !== null
        ? formatMilkyMessageId(scene, chatId, String(replyToMessageSeq))
        : undefined;

    const inbound: ChannelInboundMessage = {
      channelId: this.id,
      channelName: this.name,
      transport: this.transport,
      threadKey,
      messageId,
      ...(replyToMessageId ? { replyToMessageId } : {}),
      chatId,
      chatKind,
      chatTitle,
      senderId: senderIdStr,
      senderName,
      isBotSender: false,
      mentionsBot: isGroup ? mentionsBot : true,
      text,
      attachments: [],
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
    const parsed = parseMilkyAddress(payload.address);
    if (!parsed) {
      return { ok: false, error: `无效的 Milky 会话地址: ${payload.address}` };
    }
    const targetId = Number(parsed.targetId);
    if (!Number.isSafeInteger(targetId) || targetId <= 0) {
      return { ok: false, error: `无效的 QQ 号或群号: ${parsed.targetId}` };
    }
    if (payload.attachments && payload.attachments.length > 0) {
      return { ok: false, error: 'Milky 暂不支持发送附件' };
    }
    const api = this.api;
    if (!api) {
      return { ok: false, error: 'Milky 渠道当前未连接，请先在设置中启用并连接 Yogurt' };
    }

    const mentionIds: number[] = [];
    for (const raw of payload.mentions ?? []) {
      const userId = Number(String(raw).trim());
      if (!Number.isSafeInteger(userId) || userId <= 0) {
        return { ok: false, error: `无效的 @ QQ 号: ${raw}` };
      }
      mentionIds.push(userId);
    }

    const outboundText = buildMilkyOutboundText(payload.blocks, payload.text);
    if (!outboundText) return { ok: true };

    const replySeq = payload.replyToMessageId
      ? parseMilkyMessageSeq(payload.replyToMessageId)
      : null;

    const sendSegments = (segments: MilkyOutgoingSegment[]) =>
      parsed.chatKind === 'group'
        ? api.sendGroupMessage(targetId, segments)
        : api.sendPrivateMessage(targetId, segments);

    const leadingSegments = (): MilkyOutgoingSegment[] => {
      const segments: MilkyOutgoingSegment[] = [];
      if (replySeq !== null) {
        segments.push({ type: 'reply', data: { message_seq: replySeq } });
      }
      for (const userId of mentionIds) {
        segments.push({ type: 'mention', data: { user_id: userId } });
      }
      return segments;
    };

    const toSendResult = (lastSentSeq: number): ChannelSendResult => ({
      ok: true,
      ...(lastSentSeq > 0
        ? {
            messageId: formatMilkyMessageId(
              parsed.chatKind === 'group' ? 'group' : 'friend',
              String(targetId),
              String(lastSentSeq),
            ),
          }
        : {}),
    });

    if (shouldRenderMarkdownToImage(outboundText) || payload.forceImage === true) {
      let imagePath: string | null = null;
      try {
        imagePath = await renderMarkdownToImagePng(outboundText);
        const result = await sendSegments([
          ...leadingSegments(),
          { type: 'image', data: { uri: pathToFileURL(imagePath).href } },
        ]);
        return toSendResult(result.messageSeq);
      } catch (error) {
        console.warn(
          `[milky] Markdown 转图片发送失败，回退为纯文本发送: ${error instanceof Error ? error.message : String(error)}`,
        );
      } finally {
        if (imagePath) {
          try {
            fs.rmSync(imagePath, { force: true });
          } catch (error) {
            console.warn('[milky] 清理 Markdown 临时图片失败', error);
          }
        }
      }
    }

    const chunks = buildMilkyOutboundMessages(payload.blocks, payload.text);
    if (chunks.length === 0) return { ok: true };

    let lastSentSeq = 0;
    try {
      for (let index = 0; index < chunks.length; index += 1) {
        const segments: MilkyOutgoingSegment[] = [];
        if (index === 0) {
          segments.push(...leadingSegments());
        }
        segments.push({ type: 'text', data: { text: chunks[index]! } });

        const result = await sendSegments(segments);
        if (result.messageSeq > 0) lastSentSeq = result.messageSeq;
      }
      return toSendResult(lastSentSeq);
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }
}
