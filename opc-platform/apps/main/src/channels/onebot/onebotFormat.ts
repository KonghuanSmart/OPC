import type { ChatContentBlock } from '@opc/shared/domain';
import {
  buildWeComOutboundMessages,
  renderWeComOutboundText,
} from '../wecom/wecomFormat';

export const DEFAULT_ONEBOT_BASE_URL = 'http://127.0.0.1:5700';
export const DEFAULT_ONEBOT_WS_URL = 'ws://127.0.0.1:6700/event';

export type OneBotParsedAddress = {
  chatKind: 'p2p' | 'group';
  targetId: string;
};

export type OneBotMessageScene = 'private' | 'group';

export interface OneBotOutgoingTextSegment {
  type: 'text';
  data: { text: string };
}

export interface OneBotOutgoingReplySegment {
  type: 'reply';
  data: { id: string };
}

export interface OneBotOutgoingAtSegment {
  type: 'at';
  data: { qq: string };
}

export interface OneBotOutgoingImageSegment {
  type: 'image';
  data: { file: string };
}

export type OneBotOutgoingSegment =
  | OneBotOutgoingTextSegment
  | OneBotOutgoingReplySegment
  | OneBotOutgoingAtSegment
  | OneBotOutgoingImageSegment;

export interface OneBotMessageIdParts {
  scene: OneBotMessageScene;
  peerId: string;
  rawMessageId: string;
}

export function formatOneBotAddress(chatKind: 'p2p' | 'group', targetId: string): string {
  return chatKind === 'group' ? `onebot:group:${targetId}` : `onebot:dm:${targetId}`;
}

export function parseOneBotAddress(address: string): OneBotParsedAddress | null {
  const trimmed = address.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('onebot:dm:')) {
    const targetId = trimmed.slice('onebot:dm:'.length).trim();
    return targetId ? { chatKind: 'p2p', targetId } : null;
  }
  if (trimmed.startsWith('onebot:group:')) {
    const targetId = trimmed.slice('onebot:group:'.length).trim();
    return targetId ? { chatKind: 'group', targetId } : null;
  }
  return null;
}

export function formatOneBotMessageId(
  scene: OneBotMessageScene,
  peerId: string,
  messageId: string,
): string {
  return `onebot:${scene}:${peerId}:${messageId}`;
}

export function parseOneBotMessageId(messageId: string): OneBotMessageIdParts | null {
  const match = /^onebot:(private|group):(\d+):(.+)$/.exec(messageId.trim());
  if (!match) return null;
  const rawMessageId = match[3]!.trim();
  if (!rawMessageId) return null;
  return {
    scene: match[1] as OneBotMessageScene,
    peerId: match[2]!,
    rawMessageId,
  };
}

export function parseOneBotReplyTargetId(messageId: string): string | null {
  return parseOneBotMessageId(messageId)?.rawMessageId ?? null;
}

export function buildOneBotOutboundMessages(
  blocks?: readonly ChatContentBlock[],
  fallbackText?: string,
): string[] {
  return buildWeComOutboundMessages(blocks, fallbackText);
}

export function buildOneBotOutboundText(
  blocks?: readonly ChatContentBlock[],
  fallbackText?: string,
): string {
  return renderWeComOutboundText(blocks, fallbackText);
}
