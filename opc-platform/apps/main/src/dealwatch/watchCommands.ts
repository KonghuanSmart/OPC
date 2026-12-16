export type WatchCommandName =
  | 'add-rule'
  | 'remove-rule'
  | 'list-rules'
  | 'authorize'
  | 'revoke'
  | 'list-authorized'
  | 'help';

export type WatchCommand =
  | { name: 'add-rule'; keyword: string }
  | { name: 'remove-rule'; id: number }
  | { name: 'list-rules'; page: number }
  | { name: 'authorize'; qq: string }
  | { name: 'revoke'; qq: string }
  | { name: 'list-authorized'; page: number }
  | { name: 'help' };

export type WatchCommandParse =
  | { kind: 'command'; command: WatchCommand }
  | { kind: 'invalid'; name: WatchCommandName; message: string };

export const ADD_RULE_USAGE = '监控 <关键词>';
export const REMOVE_RULE_USAGE = '取消监控 <编号>';
export const LIST_RULES_USAGE = '查看监控 [页码]';
export const AUTHORIZE_USAGE = '授权 <QQ号>';
export const REVOKE_USAGE = '取消授权 <QQ号>';
export const LIST_AUTHORIZED_USAGE = '查看授权 [页码]';
export const HELP_USAGE = '帮助';

const KEYWORD_PATTERN = /^[\p{L}\p{N}]+$/u;
const POSITIVE_INT_PATTERN = /^[1-9]\d{0,15}$/;

function parsePositiveInt(token: string | undefined): number | null {
  if (!token || !POSITIVE_INT_PATTERN.test(token)) return null;
  const value = Number(token);
  return Number.isSafeInteger(value) ? value : null;
}

function invalid(name: WatchCommandName, message: string): WatchCommandParse {
  return { kind: 'invalid', name, message };
}

export function parseWatchCommand(text: string): WatchCommandParse | null {
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  const head = tokens[0];
  if (!head) return null;

  const lowerHead = head.toLowerCase();
  if (lowerHead === '帮助' || lowerHead === 'help' || lowerHead === '?') {
    if (tokens.length !== 1) return invalid('help', `用法：${HELP_USAGE}`);
    return { kind: 'command', command: { name: 'help' } };
  }

  switch (head) {
    case '监控': {
      const keyword = tokens[1];
      if (tokens.length !== 2) return invalid('add-rule', `用法：${ADD_RULE_USAGE}`);
      if (!keyword || !KEYWORD_PATTERN.test(keyword)) {
        return invalid('add-rule', `关键词只能是中文、英文或数字。用法：${ADD_RULE_USAGE}`);
      }
      return { kind: 'command', command: { name: 'add-rule', keyword } };
    }
    case '取消监控': {
      const id = tokens.length === 2 ? parsePositiveInt(tokens[1]) : null;
      if (id === null) return invalid('remove-rule', `用法：${REMOVE_RULE_USAGE}`);
      return { kind: 'command', command: { name: 'remove-rule', id } };
    }
    case '查看监控': {
      if (tokens.length === 1) {
        return { kind: 'command', command: { name: 'list-rules', page: 1 } };
      }
      const page = tokens.length === 2 ? parsePositiveInt(tokens[1]) : null;
      if (page === null) return invalid('list-rules', `用法：${LIST_RULES_USAGE}`);
      return { kind: 'command', command: { name: 'list-rules', page } };
    }
    case '授权': {
      const qq = tokens[1];
      if (tokens.length !== 2 || !qq || parsePositiveInt(qq) === null) {
        return invalid('authorize', `用法：${AUTHORIZE_USAGE}`);
      }
      return { kind: 'command', command: { name: 'authorize', qq } };
    }
    case '取消授权': {
      const qq = tokens[1];
      if (tokens.length !== 2 || !qq || parsePositiveInt(qq) === null) {
        return invalid('revoke', `用法：${REVOKE_USAGE}`);
      }
      return { kind: 'command', command: { name: 'revoke', qq } };
    }
    case '查看授权': {
      if (tokens.length === 1) {
        return { kind: 'command', command: { name: 'list-authorized', page: 1 } };
      }
      const page = tokens.length === 2 ? parsePositiveInt(tokens[1]) : null;
      if (page === null) return invalid('list-authorized', `用法：${LIST_AUTHORIZED_USAGE}`);
      return { kind: 'command', command: { name: 'list-authorized', page } };
    }
    default:
      return null;
  }
}
