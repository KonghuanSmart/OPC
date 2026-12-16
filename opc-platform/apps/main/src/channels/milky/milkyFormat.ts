import type { ChatContentBlock } from '@opc/shared/domain';
import {
  buildWeComOutboundMessages,
  renderWeComOutboundText,
} from '../wecom/wecomFormat';

export const DEFAULT_MILKY_BASE_URL = 'http://127.0.0.1:3000';

export type MilkyParsedAddress = {
  chatKind: 'p2p' | 'group';
  targetId: string;
};

export function formatMilkyAddress(chatKind: 'p2p' | 'group', targetId: string): string {
  return chatKind === 'group' ? `milky:group:${targetId}` : `milky:dm:${targetId}`;
}

export function parseMilkyAddress(address: string): MilkyParsedAddress | null {
  const trimmed = address.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('milky:dm:')) {
    const targetId = trimmed.slice('milky:dm:'.length).trim();
    return targetId ? { chatKind: 'p2p', targetId } : null;
  }
  if (trimmed.startsWith('milky:group:')) {
    const targetId = trimmed.slice('milky:group:'.length).trim();
    return targetId ? { chatKind: 'group', targetId } : null;
  }
  return null;
}

export function formatMilkyMessageId(
  scene: 'friend' | 'group',
  peerId: string,
  messageSeq: string,
): string {
  return `milky:${scene}:${peerId}:${messageSeq}`;
}

export function parseMilkyMessageSeq(messageId: string): number | null {
  const match = /^milky:(?:friend|group):\d+:(\d+)$/.exec(messageId.trim());
  if (!match) return null;
  const seq = Number(match[1]);
  return Number.isSafeInteger(seq) && seq > 0 ? seq : null;
}

export function buildMilkyOutboundMessages(
  blocks?: readonly ChatContentBlock[],
  fallbackText?: string,
): string[] {
  return buildWeComOutboundMessages(blocks, fallbackText);
}

export function buildMilkyOutboundText(
  blocks?: readonly ChatContentBlock[],
  fallbackText?: string,
): string {
  return renderWeComOutboundText(blocks, fallbackText);
}
