import fs from 'node:fs';
import path from 'node:path';

export const DEAL_WATCH_SUPER_ADMIN_QQ = '2296794234';

const GROUP_TARGET_PREFIX = 'onebot:group:';
const LEGACY_MILKY_GROUP_PREFIX = 'milky:group:';

const LEGACY_DEFAULT_RULE: Omit<WatchRule, 'createdAt'> = {
  id: 1,
  keyword: 'k80',
  sourceGroupId: '1090406168',
  targetAddress: `${GROUP_TARGET_PREFIX}531645712`,
  mentionQQ: '2296794234',
  createdBy: '2296794234',
};

export interface WatchRule {
  id: number;
  keyword: string;
  sourceGroupId: string;
  targetAddress: string;
  mentionQQ: string;
  createdBy: string;
  createdAt: number;
}

export interface WatchRulesFile {
  nextId: number;
  rules: WatchRule[];
  authorizedUsers: string[];
}

export interface WatchRuleInput {
  keyword: string;
  sourceGroupId: string;
  targetAddress: string;
  mentionQQ: string;
  createdBy: string;
}

export function groupTargetAddress(groupId: string): string {
  return `${GROUP_TARGET_PREFIX}${groupId}`;
}

export function targetGroupId(targetAddress: string): string {
  if (targetAddress.startsWith(GROUP_TARGET_PREFIX)) {
    return targetAddress.slice(GROUP_TARGET_PREFIX.length);
  }
  return targetAddress;
}

function createDefaultFile(): WatchRulesFile {
  return {
    nextId: LEGACY_DEFAULT_RULE.id + 1,
    rules: [{ ...LEGACY_DEFAULT_RULE, createdAt: Date.now() }],
    authorizedUsers: [],
  };
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function migrateTargetAddress(targetAddress: string): string {
  if (!targetAddress.startsWith(LEGACY_MILKY_GROUP_PREFIX)) return targetAddress;
  return `${GROUP_TARGET_PREFIX}${targetAddress.slice(LEGACY_MILKY_GROUP_PREFIX.length)}`;
}

function normalizeRule(raw: unknown): WatchRule | null {
  if (!isRecord(raw)) return null;
  const { id, keyword, sourceGroupId, targetAddress, mentionQQ, createdBy, createdAt } = raw;
  if (typeof id !== 'number' || !Number.isInteger(id) || id <= 0) return null;
  if (typeof keyword !== 'string' || !keyword.trim()) return null;
  if (typeof sourceGroupId !== 'string' || !sourceGroupId) return null;
  if (typeof targetAddress !== 'string' || !targetAddress) return null;
  if (typeof mentionQQ !== 'string' || !mentionQQ) return null;
  if (typeof createdBy !== 'string' || !createdBy) return null;
  if (typeof createdAt !== 'number' || !Number.isFinite(createdAt)) return null;
  return {
    id,
    keyword: keyword.trim(),
    sourceGroupId,
    targetAddress: migrateTargetAddress(targetAddress),
    mentionQQ,
    createdBy,
    createdAt,
  };
}

function normalizeRulesFile(raw: unknown): WatchRulesFile | null {
  if (!isRecord(raw) || !Array.isArray(raw.rules)) return null;

  const rules: WatchRule[] = [];
  const seenIds = new Set<number>();
  let droppedRules = 0;
  for (const entry of raw.rules) {
    const rule = normalizeRule(entry);
    if (!rule || seenIds.has(rule.id)) {
      droppedRules += 1;
      continue;
    }
    seenIds.add(rule.id);
    rules.push(rule);
  }
  if (droppedRules > 0) {
    console.warn('[deal-watch] 监控规则文件中有无效条目，已忽略', droppedRules);
  }
  rules.sort((a, b) => a.id - b.id);

  const authorizedUsers: string[] = [];
  const seenUsers = new Set<string>();
  if (Array.isArray(raw.authorizedUsers)) {
    for (const entry of raw.authorizedUsers) {
      if (typeof entry !== 'string' || !entry || seenUsers.has(entry)) continue;
      seenUsers.add(entry);
      authorizedUsers.push(entry);
    }
  }

  const maxId = rules.reduce((max, rule) => Math.max(max, rule.id), 0);
  const storedNextId =
    typeof raw.nextId === 'number' && Number.isInteger(raw.nextId) && raw.nextId > 0
      ? raw.nextId
      : 1;

  return {
    nextId: Math.max(storedNextId, maxId + 1),
    rules,
    authorizedUsers,
  };
}

export class WatchRuleStore {
  private state: WatchRulesFile;

  constructor(private readonly filePath: string) {
    this.state = this.load();
  }

  listRules(): WatchRule[] {
    return this.state.rules.map((rule) => ({ ...rule }));
  }

  addRule(input: WatchRuleInput): { rule: WatchRule; saved: boolean } {
    const rule: WatchRule = {
      id: this.state.nextId,
      ...input,
      createdAt: Date.now(),
    };
    this.state.nextId += 1;
    this.state.rules.push(rule);
    this.state.rules.sort((a, b) => a.id - b.id);
    return { rule: { ...rule }, saved: this.persist() };
  }

  removeRule(id: number): { rule: WatchRule | null; saved: boolean } {
    const index = this.state.rules.findIndex((rule) => rule.id === id);
    if (index < 0) return { rule: null, saved: true };
    const removed = this.state.rules.splice(index, 1)[0];
    if (!removed) return { rule: null, saved: true };
    return { rule: { ...removed }, saved: this.persist() };
  }

  listAuthorizedUsers(): string[] {
    return [...this.state.authorizedUsers];
  }

  isAuthorized(qq: string): boolean {
    return this.state.authorizedUsers.includes(qq);
  }

  authorize(qq: string): { added: boolean; saved: boolean } {
    if (this.state.authorizedUsers.includes(qq)) return { added: false, saved: true };
    this.state.authorizedUsers.push(qq);
    return { added: true, saved: this.persist() };
  }

  revoke(qq: string): { removed: boolean; saved: boolean } {
    const index = this.state.authorizedUsers.indexOf(qq);
    if (index < 0) return { removed: false, saved: true };
    this.state.authorizedUsers.splice(index, 1);
    return { removed: true, saved: this.persist() };
  }

  private load(): WatchRulesFile {
    let raw: string;
    try {
      raw = fs.readFileSync(this.filePath, 'utf8');
    } catch (error) {
      const initial = createDefaultFile();
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        try {
          this.writeFile(initial);
        } catch (writeError) {
          console.warn('[deal-watch] 创建监控规则文件失败', describeError(writeError));
        }
      } else {
        console.warn('[deal-watch] 读取监控规则文件失败，使用默认规则', describeError(error));
      }
      return initial;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      console.warn('[deal-watch] 监控规则文件已损坏，备份后用默认规则恢复', describeError(error));
      return this.recoverFromCorruptFile();
    }

    const normalized = normalizeRulesFile(parsed);
    if (!normalized) {
      console.warn('[deal-watch] 监控规则文件格式不正确，备份后用默认规则恢复');
      return this.recoverFromCorruptFile();
    }
    return normalized;
  }

  private recoverFromCorruptFile(): WatchRulesFile {
    const backupPath = `${this.filePath}.corrupt-${Date.now()}.bak`;
    try {
      fs.copyFileSync(this.filePath, backupPath);
    } catch (error) {
      console.warn('[deal-watch] 备份损坏的监控规则文件失败', describeError(error));
    }
    const recovered = createDefaultFile();
    try {
      this.writeFile(recovered);
    } catch (error) {
      console.warn('[deal-watch] 写入恢复后的监控规则文件失败', describeError(error));
    }
    return recovered;
  }

  private persist(): boolean {
    try {
      this.writeFile(this.state);
      return true;
    } catch (error) {
      console.warn('[deal-watch] 保存监控规则文件失败', describeError(error));
      return false;
    }
  }

  private writeFile(state: WatchRulesFile): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmpPath = `${this.filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tmpPath, this.filePath);
  }
}
