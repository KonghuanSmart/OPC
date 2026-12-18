import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  MemoryDocCategory,
  MemoryDocDetail,
  MemoryDocSummary,
  MemoryHealthSummary,
  MemoryReflectionRunView,
  MemorySnapshotView,
  MemoryStatusView,
} from '@opc/shared/ipc';
import {
  computeRetention,
  DAY_MS,
  entryMetaKey,
  formatLocalDateFromMs,
  formatLocalYearMonth,
  formatRuntimePlatform,
  HALF_LIFE_PLAYBOOK_DAYS,
  MAX_PLAYBOOK_ENTRIES,
  normalizeEntryText,
  SOFT_PLAYBOOK_ENTRIES,
  textOverlapSimilarity,
  topicMetaKey,
  USER_FOCUS_WARN_DAYS,
  type MemoryEntryMeta,
} from './memoryLifecycle';

export const MAX_RULES = 20;
export const MAX_USER_PROFILE_CHARS = 1200;
export const MAX_SNAPSHOTS = 50;
export const MAX_RECENT_RUNS = 30;
export const MAX_PENDING_SIGNALS = 50;
export { MAX_PLAYBOOK_ENTRIES, SOFT_PLAYBOOK_ENTRIES };

export const USER_PROFILE_SECTIONS = [
  '身份与角色',
  '工作与本地环境',
  '沟通与输出习惯',
  '近期关注',
] as const;

export type UserProfileSection = (typeof USER_PROFILE_SECTIONS)[number];

export type MemorySignalOrigin =
  | 'rework'
  | 'steering'
  | 'pivot'
  | 'abort'
  | 'task_recovery'
  | 'task_failure'
  | 'correction';

export interface PendingMemorySignal {
  id: string;
  origin: MemorySignalOrigin;
  text: string;
  threadId?: string;
  taskId?: string;
  createdAt: number;
}

export interface MemoryRuntimeState {
  lastReflectedMessageId: string | null;
  lastReflectedAt: number | null;
  pendingSignals: PendingMemorySignal[];
  recentRuns: MemoryReflectionRunView[];
  entryMeta: Record<string, MemoryEntryMeta>;
  lastHousekeepingAt: number | null;
  lastCompactedAt: number | null;
  topicCompactionChars: Record<string, number>;
}

const DEFAULT_USER_MD = [
  '# 个人画像（USER.md）',
  '',
  '## 身份与角色',
  '<!-- 例如：全栈开发工程师 / 独立开发者，主导 OPC 工作台桌面端 -->',
  '',
  '## 工作与本地环境',
  '<!-- 例如：Windows + PowerShell、仓库 E:\\code\\...、包管理器 pnpm -->',
  '',
  '## 沟通与输出习惯',
  '<!-- 例如：结论先行、中文回复、不要客套话 -->',
  '',
  '## 近期关注',
  '<!-- 例如：正在重构记忆系统、打磨桌面端体验 -->',
  '',
].join('\n');

const DEFAULT_RULES_MD = [
  '# 长期铁律（RULES.md）',
  '',
  '<!-- 每行一条铁律，以 "- " 开头；最多 20 条，每轮都会强注入给助手和执行体 -->',
  '',
].join('\n');

const DEFAULT_PLAYBOOK_MD = [
  '# 避坑与经验手册（PLAYBOOK.md）',
  '',
  '<!-- 按场景小标题组织：## 场景名，下方用 "- 避免：... → 正确做法：..." 记录可复用经验 -->',
  '',
].join('\n');

const DEFAULT_STATE: MemoryRuntimeState = {
  lastReflectedMessageId: null,
  lastReflectedAt: null,
  pendingSignals: [],
  recentRuns: [],
  entryMeta: {},
  lastHousekeepingAt: null,
  lastCompactedAt: null,
  topicCompactionChars: {},
};

const CORE_FILES = new Set(['USER.md', 'RULES.md', 'PLAYBOOK.md']);
const ARCHIVE_ROOT_FILES = new Set(['archive/PLAYBOOK.md', 'archive/USER-expired.md']);
const HIT_FLUSH_DEBOUNCE_MS = 5_000;

/**
 * Pure Markdown-First local memory store (`<userData>/memory/`).
 *
 * All durable user memory lives in human-editable `.md` files with automatic
 * `.snapshots/` rollback history and lightweight `.state.json` cursor/signals.
 */
export interface PlaybookEntryRef {
  section: string;
  entry: string;
}

export interface PlaybookAuditMergeOp {
  section: string;
  sources: readonly PlaybookEntryRef[];
  next: string;
}

export interface PlaybookAuditResult {
  beforeCount: number;
  afterCount: number;
  mergedGroups: number;
  mergedSourceCount: number;
  archivedCount: number;
  removedCount: number;
  changed: boolean;
}

const PLAYBOOK_META_PREFIX =
  /^(?:\*{1,2})?(?:(?:(?:合并(?:或修正)?后?|修正后?|更新后?|精简后?|整理后?)的?(?:精炼|综合)?(?:避坑(?:条目|指南|经验)?|经验|条目)|精炼避坑(?:条目|指南|经验)?)\s*(?:\*{1,2})?[：:]\s*(?:\*{1,2})?)+/;

/** Strips accidental prompt boilerplate prefixes (e.g. `合并后的精炼避坑：`) from a playbook entry. */
export function sanitizePlaybookEntry(raw: string): string {
  const line = singleLine(raw);
  if (!line) return '';
  const stripped = line.replace(PLAYBOOK_META_PREFIX, '').trim();
  return stripped || line;
}

const CROSS_SECTION_SIMILARITY_THRESHOLD = 0.72;

export class MarkdownMemoryStore {
  private readonly snapshotsDir: string;
  private readonly topicsDir: string;
  private readonly dailyDir: string;
  private readonly archiveDir: string;
  private readonly statePath: string;
  private readonly docCache = new Map<
    string,
    { mtimeMs: number; size: number; detail: MemoryDocDetail }
  >();
  private stateCache: { mtimeMs: number; size: number; state: MemoryRuntimeState } | null = null;
  private stateDirty = false;
  private stateFlushTimer: ReturnType<typeof setTimeout> | null = null;
  private initialized = false;

  constructor(private readonly rootDir: string) {
    this.snapshotsDir = path.join(rootDir, '.snapshots');
    this.topicsDir = path.join(rootDir, 'topics');
    this.dailyDir = path.join(rootDir, 'daily');
    this.archiveDir = path.join(rootDir, 'archive');
    this.statePath = path.join(rootDir, '.state.json');
  }

  getRootDir(): string {
    return this.rootDir;
  }

  ensureInitialized(): void {
    if (this.initialized && fs.existsSync(this.rootDir)) return;
    fs.mkdirSync(this.rootDir, { recursive: true });
    fs.mkdirSync(this.topicsDir, { recursive: true });
    fs.mkdirSync(this.dailyDir, { recursive: true });
    fs.mkdirSync(this.archiveDir, { recursive: true });
    fs.mkdirSync(this.snapshotsDir, { recursive: true });

    this.ensureFile('USER.md', DEFAULT_USER_MD);
    this.ensureFile('RULES.md', DEFAULT_RULES_MD);
    this.ensureFile('PLAYBOOK.md', DEFAULT_PLAYBOOK_MD);

    if (!fs.existsSync(this.statePath)) {
      this.atomicWriteAbsolute(this.statePath, JSON.stringify(DEFAULT_STATE, null, 2));
      this.stateCache = null;
    }
    this.initialized = true;
  }

  normalizeRelPath(raw: string): string {
    const cleaned = raw
      .replace(/\\/g, '/')
      .replace(/^\.?\//, '')
      .trim();
    if (!cleaned) throw new Error('记忆文件路径不能为空');
    const segments = cleaned.split('/').filter(Boolean);
    if (segments.length === 0) throw new Error('记忆文件路径非法');
    for (const seg of segments) {
      if (seg === '.' || seg === '..' || seg.startsWith('.') || /[:*?"<>|]/.test(seg)) {
        throw new Error(`记忆文件路径非法：${raw}`);
      }
    }
    const normalized = segments.join('/');
    if (!normalized.toLowerCase().endsWith('.md')) {
      throw new Error('仅支持 .md 记忆文档');
    }
    if (segments.length === 1) {
      if (!CORE_FILES.has(normalized)) {
        throw new Error(`根目录仅允许 USER.md / RULES.md / PLAYBOOK.md：${normalized}`);
      }
      return normalized;
    }
    if (segments.length === 2 && (segments[0] === 'topics' || segments[0] === 'daily')) {
      return normalized;
    }
    if (segments.length === 2 && ARCHIVE_ROOT_FILES.has(normalized)) {
      return normalized;
    }
    if (
      segments.length === 3 &&
      segments[0] === 'archive' &&
      (segments[1] === 'daily' || segments[1] === 'topics')
    ) {
      return normalized;
    }
    throw new Error(`记忆路径必须位于根目录或 topics/、daily/、archive/ 下：${normalized}`);
  }

  categoryOf(relPath: string): MemoryDocCategory {
    if (relPath === 'USER.md') return 'user';
    if (relPath === 'RULES.md') return 'rules';
    if (relPath === 'PLAYBOOK.md') return 'playbook';
    if (relPath.startsWith('archive/')) return 'archive';
    if (relPath.startsWith('topics/')) return 'topic';
    return 'daily';
  }

  /**
   * Stat-only enumeration of all Markdown memory documents (no file content reads).
   * Used by `MemorySearchIndex.refresh()` so unchanged files skip `fs.readFileSync`.
   */
  listDocFiles(options: { includeArchive?: boolean } = {}): Array<{
    relPath: string;
    category: MemoryDocCategory;
    fullPath: string;
    mtimeMs: number;
    size: number;
  }> {
    this.ensureInitialized();
    const candidates: string[] = ['USER.md', 'RULES.md', 'PLAYBOOK.md'];
    for (const dirName of ['topics', 'daily'] as const) {
      const dir = path.join(this.rootDir, dirName);
      if (!fs.existsSync(dir)) continue;
      const entries = fs
        .readdirSync(dir, { withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.md'))
        .map((entry) => `${dirName}/${entry.name}`)
        .sort((a, b) => (dirName === 'daily' ? b.localeCompare(a) : a.localeCompare(b)));
      candidates.push(...entries);
    }
    if (options.includeArchive) {
      for (const rel of ['archive/PLAYBOOK.md', 'archive/USER-expired.md'] as const) {
        if (fs.existsSync(path.resolve(this.rootDir, rel))) {
          candidates.push(rel);
        }
      }
      for (const sub of ['topics', 'daily'] as const) {
        const dir = path.join(this.archiveDir, sub);
        if (!fs.existsSync(dir)) continue;
        const entries = fs
          .readdirSync(dir, { withFileTypes: true })
          .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.md'))
          .map((entry) => `archive/${sub}/${entry.name}`)
          .sort((a, b) => (sub === 'daily' ? b.localeCompare(a) : a.localeCompare(b)));
        candidates.push(...entries);
      }
    }
    const files: Array<{
      relPath: string;
      category: MemoryDocCategory;
      fullPath: string;
      mtimeMs: number;
      size: number;
    }> = [];
    for (const relPath of candidates) {
      const fullPath = path.resolve(this.rootDir, relPath);
      try {
        const stat = fs.statSync(fullPath);
        if (!stat.isFile()) continue;
        files.push({
          relPath,
          category: this.categoryOf(relPath),
          fullPath,
          mtimeMs: stat.mtimeMs,
          size: stat.size,
        });
      } catch {
        // Ignore files removed concurrently between readdir and stat.
      }
    }
    return files;
  }

  listDocs(options: { includeArchive?: boolean } = { includeArchive: true }): MemoryDocSummary[] {
    const files = this.listDocFiles({ includeArchive: options.includeArchive !== false });
    return files.map((file) => {
      const cached = this.docCache.get(file.relPath);
      if (cached && cached.mtimeMs === file.mtimeMs && cached.size === file.size) {
        return {
          relPath: cached.detail.relPath,
          category: cached.detail.category,
          title: cached.detail.title,
          size: cached.detail.size,
          updatedAt: cached.detail.updatedAt,
          ...(cached.detail.itemCount !== undefined ? { itemCount: cached.detail.itemCount } : {}),
        };
      }
      return this.summarizeDoc(file.relPath);
    });
  }

  /**
   * Lists only `topics/*.md` summaries using mtime+size caching, avoiding full
   * scans of `daily/*.md` history on every Router turn.
   */
  listTopicSummaries(): MemoryDocSummary[] {
    this.ensureInitialized();
    if (!fs.existsSync(this.topicsDir)) return [];
    const names = fs
      .readdirSync(this.topicsDir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.md'))
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b));

    const results: MemoryDocSummary[] = [];
    const liveKeys = new Set<string>();
    for (const name of names) {
      const relPath = `topics/${name}`;
      liveKeys.add(relPath);
      try {
        const detail = this.readDoc(relPath);
        results.push({
          relPath: detail.relPath,
          category: detail.category,
          title: detail.title,
          size: detail.size,
          updatedAt: detail.updatedAt,
          ...(detail.itemCount !== undefined ? { itemCount: detail.itemCount } : {}),
        });
      } catch {
        // Ignore files removed concurrently between readdir and read.
      }
    }
    for (const cachedKey of this.docCache.keys()) {
      if (cachedKey.startsWith('topics/') && !liveKeys.has(cachedKey)) {
        this.docCache.delete(cachedKey);
      }
    }
    return results;
  }

  readDoc(rawRelPath: string): MemoryDocDetail {
    this.ensureInitialized();
    const relPath = this.normalizeRelPath(rawRelPath);
    const fullPath = this.resolveWithinRoot(relPath);
    let stat: fs.Stats;
    try {
      stat = fs.statSync(fullPath);
    } catch {
      this.docCache.delete(relPath);
      throw new Error(`记忆文档不存在：${relPath}`);
    }
    const cached = this.docCache.get(relPath);
    if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
      return cached.detail;
    }
    const content = fs.readFileSync(fullPath, 'utf8');
    const summary = this.summarizeDoc(relPath, content, stat);
    const detail: MemoryDocDetail = { ...summary, content };
    this.docCache.set(relPath, { mtimeMs: stat.mtimeMs, size: stat.size, detail });
    return detail;
  }

  writeDoc(
    rawRelPath: string,
    content: string,
    options: { snapshot?: boolean; reason?: string; now?: number } = {},
  ): MemoryDocDetail {
    this.ensureInitialized();
    const relPath = this.normalizeRelPath(rawRelPath);
    const fullPath = this.resolveWithinRoot(relPath);
    const normalizedContent = normalizeMarkdown(content);

    if (relPath === 'RULES.md') {
      const rules = extractRuleBullets(normalizedContent);
      if (rules.length > MAX_RULES) {
        throw new Error(`铁律数量达到上限（最多 ${MAX_RULES} 条，当前 ${rules.length} 条），请精简旧条目`);
      }
    }

    const previous = fs.existsSync(fullPath) ? fs.readFileSync(fullPath, 'utf8') : null;
    if (previous === normalizedContent) {
      return { ...this.summarizeDoc(relPath, normalizedContent), content: normalizedContent };
    }

    if (options.snapshot !== false && previous !== null) {
      this.createSnapshot(relPath, previous, options.reason ?? 'edit');
    }

    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    this.atomicWriteAbsolute(fullPath, normalizedContent);
    this.docCache.delete(relPath);
    const stat = fs.statSync(fullPath);
    const summary = this.summarizeDoc(relPath, normalizedContent, stat);
    const detail: MemoryDocDetail = { ...summary, content: normalizedContent };
    this.docCache.set(relPath, { mtimeMs: stat.mtimeMs, size: stat.size, detail });

    this.reconcileDocMetadata(relPath, normalizedContent, options.now ?? Date.now());
    return detail;
  }

  deleteDoc(rawRelPath: string, reason = 'manual-delete'): boolean {
    this.ensureInitialized();
    const relPath = this.normalizeRelPath(rawRelPath);
    if (CORE_FILES.has(relPath)) {
      throw new Error(`核心记忆文档不可删除：${relPath}`);
    }
    const fullPath = this.resolveWithinRoot(relPath);
    if (!fs.existsSync(fullPath)) {
      this.docCache.delete(relPath);
      return false;
    }
    const previous = fs.readFileSync(fullPath, 'utf8');
    this.createSnapshot(relPath, previous, reason);
    fs.unlinkSync(fullPath);
    this.docCache.delete(relPath);
    if (relPath.startsWith('topics/')) {
      this.pruneTopicState(relPath);
    }
    return true;
  }

  listSnapshots(): MemorySnapshotView[] {
    this.ensureInitialized();
    if (!fs.existsSync(this.snapshotsDir)) return [];
    const files = fs
      .readdirSync(this.snapshotsDir)
      .filter((name) => name.endsWith('.json'))
      .sort((a, b) => b.localeCompare(a));
    const views: MemorySnapshotView[] = [];
    for (const file of files) {
      try {
        const parsed = JSON.parse(
          fs.readFileSync(path.join(this.snapshotsDir, file), 'utf8'),
        ) as Partial<MemorySnapshotView & { content: string }>;
        if (
          typeof parsed.id === 'string' &&
          typeof parsed.relPath === 'string' &&
          typeof parsed.createdAt === 'number' &&
          typeof parsed.content === 'string'
        ) {
          views.push({
            id: parsed.id,
            relPath: parsed.relPath,
            createdAt: parsed.createdAt,
            reason: typeof parsed.reason === 'string' ? parsed.reason : 'snapshot',
            size: Buffer.byteLength(parsed.content, 'utf8'),
          });
        }
      } catch {
        // Ignore malformed snapshot entries cleanly.
      }
    }
    return views.sort((a, b) => b.createdAt - a.createdAt);
  }

  rollbackSnapshot(snapshotId: string): { ok: boolean; relPath?: string; reason?: string } {
    this.ensureInitialized();
    if (!/^[a-zA-Z0-9._-]+$/.test(snapshotId)) {
      return { ok: false, reason: '快照 ID 非法' };
    }
    const snapPath = path.join(this.snapshotsDir, `${snapshotId}.json`);
    if (!fs.existsSync(snapPath)) {
      return { ok: false, reason: `未找到快照：${snapshotId}` };
    }
    const parsed = JSON.parse(fs.readFileSync(snapPath, 'utf8')) as {
      relPath?: string;
      content?: string;
    };
    if (!parsed.relPath || typeof parsed.content !== 'string') {
      return { ok: false, reason: '快照内容损坏' };
    }
    const relPath = this.normalizeRelPath(parsed.relPath);
    this.writeDoc(relPath, parsed.content, {
      snapshot: true,
      reason: `rollback:${snapshotId}`,
    });
    return { ok: true, relPath };
  }

  // ── Structured Operations on Core Files ──────────────────────────────────

  listRules(): string[] {
    return extractRuleBullets(this.readDoc('RULES.md').content);
  }

  addRule(
    rawRule: string,
    options: { replace?: string; reason?: string } = {},
  ): { ok: true; index: number; rules: string[]; changed: boolean } | { ok: false; reason: string } {
    const clean = singleLine(rawRule);
    if (!clean) return { ok: false, reason: '铁律内容不能为空' };

    const current = this.readDoc('RULES.md').content;
    const { headerLines, bullets } = parseRulesMarkdown(current);
    const normNew = normalizeComparable(clean);

    let nextBullets = [...bullets];
    if (options.replace) {
      const normReplace = normalizeComparable(options.replace);
      const replaceIdx = nextBullets.findIndex(
        (item) => normalizeComparable(item) === normReplace || normalizeComparable(item).includes(normReplace),
      );
      if (replaceIdx >= 0) {
        nextBullets[replaceIdx] = clean;
        const rebuilt = buildRulesMarkdown(headerLines, dedupeComparable(nextBullets));
        this.writeDoc('RULES.md', rebuilt, { reason: options.reason ?? 'replace-rule' });
        const finalRules = extractRuleBullets(rebuilt);
        return { ok: true, index: finalRules.findIndex((r) => r === clean) + 1 || 1, rules: finalRules, changed: true };
      }
    }

    const existingIndex = nextBullets.findIndex((item) => normalizeComparable(item) === normNew);
    if (existingIndex >= 0) {
      return { ok: true, index: existingIndex + 1, rules: nextBullets, changed: false };
    }

    if (nextBullets.length >= MAX_RULES) {
      return {
        ok: false,
        reason: `长期铁律已满（${MAX_RULES} 条上限），请先用 forget_memory 撤掉旧规矩再记新的`,
      };
    }

    nextBullets = [...nextBullets, clean];
    const rebuilt = buildRulesMarkdown(headerLines, nextBullets);
    this.writeDoc('RULES.md', rebuilt, { reason: options.reason ?? 'add-rule' });
    return { ok: true, index: nextBullets.length, rules: nextBullets, changed: true };
  }

  removeRule(target: string, reason = 'remove-rule'): { ok: boolean; removed?: string } {
    const clean = target.trim();
    if (!clean) return { ok: false };
    const current = this.readDoc('RULES.md').content;
    const { headerLines, bullets } = parseRulesMarkdown(current);

    let idx = -1;
    const refMatch = /^(?:memory:)?RULES\.md#(\d+)$/i.exec(clean);
    if (refMatch) {
      const oneBased = Number(refMatch[1]);
      if (oneBased >= 1 && oneBased <= bullets.length) idx = oneBased - 1;
    } else {
      const norm = normalizeComparable(clean);
      idx = bullets.findIndex((item) => normalizeComparable(item) === norm);
      if (idx < 0 && norm.length >= 2) {
        idx = bullets.findIndex((item) => normalizeComparable(item).includes(norm));
      }
    }

    if (idx < 0 || idx >= bullets.length) return { ok: false };
    const [removed] = bullets.splice(idx, 1);
    const rebuilt = buildRulesMarkdown(headerLines, bullets);
    this.writeDoc('RULES.md', rebuilt, { reason });
    return { ok: true, removed };
  }

  updateUserSection(
    sectionTitle: string,
    nextItems: readonly string[],
    options: { mode?: 'replace' | 'append'; reason?: string; subject?: string; now?: number } = {},
  ): boolean {
    const targetSection = matchUserSection(sectionTitle);
    if (!targetSection) return false;

    const now = options.now ?? Date.now();
    const cleanItems = dedupeComparable(nextItems.map(singleLine).filter(Boolean));
    const current = this.readDoc('USER.md').content;
    const parsed = parseH2Document(current, '# 个人画像（USER.md）');

    const map = new Map<UserProfileSection, string[]>();
    for (const sec of USER_PROFILE_SECTIONS) {
      map.set(sec, cleanSectionLines(parsed.sections.get(sec) ?? []));
    }

    const state = this.readState();
    const nextMeta: Record<string, MemoryEntryMeta> = { ...state.entryMeta };
    const normSubject = options.subject?.trim()
      ? normalizeEntryText(options.subject.trim())
      : undefined;

    let subjectReplaced = false;
    if (normSubject && cleanItems.length > 0) {
      for (const sec of USER_PROFILE_SECTIONS) {
        const list = map.get(sec) ?? [];
        const matchIdx = list.findIndex((line) => {
          const key = entryMetaKey('USER.md', sec, line);
          return nextMeta[key]?.subject === normSubject;
        });
        if (matchIdx >= 0) {
          const [oldLine] = list.splice(matchIdx, 1);
          if (oldLine) {
            delete nextMeta[entryMetaKey('USER.md', sec, oldLine)];
          }
          map.set(sec, list);
          subjectReplaced = true;
          break;
        }
      }
    }

    const previous = map.get(targetSection) ?? [];
    let merged: string[];
    let refreshedOnly = false;
    if (options.mode === 'append') {
      const working = [...previous];
      for (const item of cleanItems) {
        const exactIdx = working.findIndex(
          (line) => normalizeComparable(line) === normalizeComparable(item),
        );
        if (exactIdx >= 0) {
          const key = entryMetaKey('USER.md', targetSection, working[exactIdx]!);
          const existing = nextMeta[key];
          nextMeta[key] = {
            createdAt: existing?.createdAt ?? now,
            lastTouchedAt: now,
            hits: existing?.hits ?? 0,
            ...(normSubject ? { subject: normSubject } : existing?.subject ? { subject: existing.subject } : {}),
          };
          refreshedOnly = true;
          continue;
        }
        const simIdx = working.findIndex((line) => textOverlapSimilarity(line, item) >= 0.72);
        if (simIdx >= 0) {
          const oldLine = working[simIdx]!;
          const oldKey = entryMetaKey('USER.md', targetSection, oldLine);
          const oldMeta = nextMeta[oldKey];
          delete nextMeta[oldKey];
          working[simIdx] = item;
          const newKey = entryMetaKey('USER.md', targetSection, item);
          nextMeta[newKey] = {
            createdAt: oldMeta?.createdAt ?? now,
            lastTouchedAt: now,
            hits: oldMeta?.hits ?? 0,
            ...(normSubject ? { subject: normSubject } : oldMeta?.subject ? { subject: oldMeta.subject } : {}),
          };
          continue;
        }
        working.push(item);
        const newKey = entryMetaKey('USER.md', targetSection, item);
        nextMeta[newKey] = {
          createdAt: now,
          lastTouchedAt: now,
          hits: 0,
          ...(normSubject ? { subject: normSubject } : {}),
        };
      }
      merged = dedupeComparable(working);
    } else {
      merged = cleanItems;
      for (const item of merged) {
        const key = entryMetaKey('USER.md', targetSection, item);
        const existing = nextMeta[key];
        nextMeta[key] = {
          createdAt: existing?.createdAt ?? now,
          lastTouchedAt: existing ? existing.lastTouchedAt : now,
          hits: existing?.hits ?? 0,
          ...(normSubject ? { subject: normSubject } : existing?.subject ? { subject: existing.subject } : {}),
        };
      }
    }

    const unchanged =
      !subjectReplaced &&
      previous.length === merged.length &&
      previous.every((line, i) => line === merged[i]);
    if (unchanged) {
      if (refreshedOnly) {
        this.writeState({ ...state, entryMeta: nextMeta });
      }
      return false;
    }

    map.set(targetSection, merged);
    const evictedToArchive: Array<{ section: UserProfileSection; text: string }> = [];
    let rendered = renderUserMarkdown(map);

    if (rendered.length > MAX_USER_PROFILE_CHARS) {
      const evictionOrder: ReadonlyArray<{ section: UserProfileSection; minKeep: number; archive: boolean }> = [
        { section: '近期关注', minKeep: 0, archive: true },
        { section: '工作与本地环境', minKeep: 1, archive: true },
        { section: '沟通与输出习惯', minKeep: 1, archive: false },
        { section: '身份与角色', minKeep: 1, archive: false },
      ];
      for (const rule of evictionOrder) {
        const arr = [...(map.get(rule.section) ?? [])];
        while (rendered.length > MAX_USER_PROFILE_CHARS && arr.length > rule.minKeep) {
          // Pick oldest lastTouchedAt entry instead of blindly shifting index 0.
          let oldestIdx = 0;
          let oldestTs = Infinity;
          for (let i = 0; i < arr.length; i += 1) {
            const key = entryMetaKey('USER.md', rule.section, arr[i]!);
            const ts = nextMeta[key]?.lastTouchedAt ?? 0;
            if (ts < oldestTs) {
              oldestTs = ts;
              oldestIdx = i;
            }
          }
          const [removed] = arr.splice(oldestIdx, 1);
          if (removed && rule.archive) {
            evictedToArchive.push({ section: rule.section, text: removed });
          }
          map.set(rule.section, arr);
          rendered = renderUserMarkdown(map);
        }
      }
    }

    // Persist metadata before writeDoc so reconcile retains subjects & timestamps.
    this.writeState({ ...state, entryMeta: nextMeta });
    this.writeDoc('USER.md', rendered, { reason: options.reason ?? 'update-user', now });

    if (evictedToArchive.length > 0) {
      this.appendToExpiredUserArchive(evictedToArchive, now);
    }
    return true;
  }

  confirmUserEntries(targets: readonly string[], now = Date.now()): number {
    if (targets.length === 0) return 0;
    const current = this.readDoc('USER.md').content;
    const parsed = parseH2Document(current, '# 个人画像（USER.md）');
    const state = this.readState();
    const nextMeta: Record<string, MemoryEntryMeta> = { ...state.entryMeta };
    let confirmed = 0;

    for (const rawTarget of targets) {
      const norm = normalizeComparable(rawTarget);
      if (norm.length < 2) continue;
      for (const sec of USER_PROFILE_SECTIONS) {
        const lines = cleanSectionLines(parsed.sections.get(sec) ?? []);
        for (const line of lines) {
          const normLine = normalizeComparable(line);
          if (normLine === norm || (norm.length >= 4 && normLine.includes(norm))) {
            const key = entryMetaKey('USER.md', sec, line);
            const prev = nextMeta[key];
            nextMeta[key] = {
              createdAt: prev?.createdAt ?? now,
              lastTouchedAt: now,
              hits: prev?.hits ?? 0,
              ...(prev?.subject ? { subject: prev.subject } : {}),
            };
            confirmed += 1;
          }
        }
      }
    }

    if (confirmed > 0) {
      this.writeState({ ...state, entryMeta: nextMeta });
    }
    return confirmed;
  }

  archiveUserEntries(
    entries: ReadonlyArray<{ section: UserProfileSection; text: string }>,
    reason = 'housekeeping:user-expire',
    now = Date.now(),
  ): number {
    if (entries.length === 0) return 0;
    const current = this.readDoc('USER.md').content;
    const parsed = parseH2Document(current, '# 个人画像（USER.md）');
    const map = new Map<UserProfileSection, string[]>();
    for (const sec of USER_PROFILE_SECTIONS) {
      map.set(sec, cleanSectionLines(parsed.sections.get(sec) ?? []));
    }

    const dropKeys = new Set(entries.map((e) => `${e.section}::${normalizeComparable(e.text)}`));
    const archived: Array<{ section: UserProfileSection; text: string }> = [];

    for (const sec of USER_PROFILE_SECTIONS) {
      const list = map.get(sec) ?? [];
      const kept: string[] = [];
      for (const line of list) {
        if (dropKeys.has(`${sec}::${normalizeComparable(line)}`)) {
          archived.push({ section: sec, text: line });
        } else {
          kept.push(line);
        }
      }
      map.set(sec, kept);
    }

    if (archived.length === 0) return 0;
    this.writeDoc('USER.md', renderUserMarkdown(map), { reason, now });
    this.appendToExpiredUserArchive(archived, now);
    return archived.length;
  }

  listUserEntriesWithMeta(now = Date.now()): Array<{
    section: UserProfileSection;
    text: string;
    key: string;
    meta: MemoryEntryMeta;
  }> {
    const doc = this.readDoc('USER.md');
    const parsed = parseH2Document(doc.content, '# 个人画像（USER.md）');
    const state = this.readState();
    const out: Array<{
      section: UserProfileSection;
      text: string;
      key: string;
      meta: MemoryEntryMeta;
    }> = [];
    for (const sec of USER_PROFILE_SECTIONS) {
      for (const text of cleanSectionLines(parsed.sections.get(sec) ?? [])) {
        const key = entryMetaKey('USER.md', sec, text);
        const meta = state.entryMeta[key] ?? {
          createdAt: doc.updatedAt || now,
          lastTouchedAt: doc.updatedAt || now,
          hits: 0,
        };
        out.push({ section: sec, text, key, meta });
      }
    }
    return out;
  }

  upsertPlaybookEntry(
    sectionTitle: string,
    entryText: string,
    reason = 'upsert-playbook',
    now = Date.now(),
  ): { ok: true; section: string; changed: boolean } | { ok: false; reason: string } {
    const rawSection = sanitizeHeading(sectionTitle) || '通用经验';
    const entry = sanitizePlaybookEntry(entryText);
    if (!entry) return { ok: false, reason: '避坑条目不能为空' };

    const current = this.readDoc('PLAYBOOK.md').content;
    const parsed = parseH2Document(current, '# 避坑与经验手册（PLAYBOOK.md）');
    const section = matchExistingHeading(parsed.sections, rawSection);
    const existingLines = cleanSectionLines(parsed.sections.get(section) ?? []);
    const normNew = normalizeComparable(entry);

    const exactLine = existingLines.find((line) => normalizeComparable(line) === normNew);
    if (exactLine) {
      this.touchSingleEntryMeta('PLAYBOOK.md', section, exactLine, now);
      return { ok: true, section, changed: false };
    }

    const simIdx = existingLines.findIndex((line) => textOverlapSimilarity(line, entry) >= 0.65);
    if (simIdx >= 0) {
      const oldLine = existingLines[simIdx]!;
      const oldKey = entryMetaKey('PLAYBOOK.md', section, oldLine);
      const state = this.readState();
      const oldMeta = state.entryMeta[oldKey];
      if (entry.length > oldLine.length) {
        existingLines[simIdx] = entry;
        parsed.sections.set(section, existingLines.map((line) => `- ${line}`));
        const nextMeta: Record<string, MemoryEntryMeta> = { ...state.entryMeta };
        delete nextMeta[oldKey];
        nextMeta[entryMetaKey('PLAYBOOK.md', section, entry)] = {
          createdAt: oldMeta?.createdAt ?? now,
          lastTouchedAt: now,
          hits: oldMeta?.hits ?? 0,
        };
        this.writeState({ ...state, entryMeta: nextMeta });
        this.writeDoc('PLAYBOOK.md', renderH2Document(parsed.preamble, parsed.sections), { reason, now });
        return { ok: true, section, changed: true };
      }
      this.touchSingleEntryMeta('PLAYBOOK.md', section, oldLine, now);
      return { ok: true, section, changed: false };
    }

    // Cross-section deduplication guard: prevents the same pitfall from piling up
    // under different headings (e.g. generic `执行经验` vs `Windows PowerShell`).
    for (const [otherSection, otherRawLines] of parsed.sections.entries()) {
      if (otherSection === section) continue;
      const otherLines = cleanSectionLines(otherRawLines);
      const crossIdx = otherLines.findIndex(
        (line) =>
          normalizeComparable(line) === normNew ||
          textOverlapSimilarity(line, entry) >= CROSS_SECTION_SIMILARITY_THRESHOLD,
      );
      if (crossIdx < 0) continue;
      const oldLine = otherLines[crossIdx]!;
      const oldKey = entryMetaKey('PLAYBOOK.md', otherSection, oldLine);
      const state = this.readState();
      const oldMeta = state.entryMeta[oldKey];
      if (normalizeComparable(oldLine) !== normNew && entry.length > oldLine.length) {
        otherLines[crossIdx] = entry;
        parsed.sections.set(otherSection, otherLines.map((line) => `- ${line}`));
        const nextMeta: Record<string, MemoryEntryMeta> = { ...state.entryMeta };
        delete nextMeta[oldKey];
        nextMeta[entryMetaKey('PLAYBOOK.md', otherSection, entry)] = {
          createdAt: oldMeta?.createdAt ?? now,
          lastTouchedAt: now,
          hits: oldMeta?.hits ?? 0,
        };
        this.writeState({ ...state, entryMeta: nextMeta });
        this.writeDoc('PLAYBOOK.md', renderH2Document(parsed.preamble, parsed.sections), { reason, now });
        return { ok: true, section: otherSection, changed: true };
      }
      this.touchSingleEntryMeta('PLAYBOOK.md', otherSection, oldLine, now);
      return { ok: true, section: otherSection, changed: false };
    }

    existingLines.push(entry);
    parsed.sections.set(section, existingLines.map((line) => `- ${line}`));
    const rebuilt = renderH2Document(parsed.preamble, parsed.sections);
    this.writeDoc('PLAYBOOK.md', rebuilt, { reason, now });
    return { ok: true, section, changed: true };
  }

  replacePlaybookEntries(
    sectionTitle: string,
    oldTargets: string | readonly string[],
    nextEntryText: string,
    reason = 'replace-playbook',
    now = Date.now(),
  ): { ok: boolean; section: string; changed: boolean } {
    const rawTargets = (Array.isArray(oldTargets) ? oldTargets : [oldTargets])
      .map((t) => String(t).trim())
      .filter((t) => normalizeComparable(t).length >= 2);
    const nextEntry = sanitizePlaybookEntry(nextEntryText);
    const rawSection = sanitizeHeading(sectionTitle) || '通用经验';
    if (!nextEntry || rawTargets.length === 0) return { ok: false, section: rawSection, changed: false };

    const current = this.readDoc('PLAYBOOK.md').content;
    const parsed = parseH2Document(current, '# 避坑与经验手册（PLAYBOOK.md）');
    const state = this.readState();
    const nextMeta: Record<string, MemoryEntryMeta> = { ...state.entryMeta };

    const flat: Array<{ sec: string; line: string; norm: string }> = [];
    for (const [sec, lines] of parsed.sections.entries()) {
      for (const line of cleanSectionLines(lines)) {
        flat.push({ sec, line, norm: normalizeComparable(line) });
      }
    }

    const matchedIndices = resolveUniquePlaybookMatches(flat, rawTargets);
    if (matchedIndices.size === 0) {
      return { ok: false, section: rawSection, changed: false };
    }

    let inheritedCreatedAt = now;
    let inheritedHits = 0;
    let firstMatchedSection: string | null = null;
    for (const idx of matchedIndices) {
      const item = flat[idx]!;
      if (!firstMatchedSection) firstMatchedSection = item.sec;
      const oldKey = entryMetaKey('PLAYBOOK.md', item.sec, item.line);
      const oldMeta = nextMeta[oldKey];
      if (oldMeta) {
        inheritedCreatedAt = Math.min(inheritedCreatedAt, oldMeta.createdAt);
        inheritedHits = Math.max(inheritedHits, oldMeta.hits);
        delete nextMeta[oldKey];
      }
    }

    const rebuiltSections = new Map<string, string[]>();
    for (let i = 0; i < flat.length; i += 1) {
      if (matchedIndices.has(i)) continue;
      const item = flat[i]!;
      const arr = rebuiltSections.get(item.sec) ?? [];
      arr.push(item.line);
      rebuiltSections.set(item.sec, arr);
    }

    const targetSection = matchExistingHeading(
      rebuiltSections,
      sanitizeHeading(sectionTitle) || firstMatchedSection || '通用经验',
    );
    const targetLines = rebuiltSections.get(targetSection) ?? [];
    if (!targetLines.some((l) => normalizeComparable(l) === normalizeComparable(nextEntry))) {
      targetLines.push(nextEntry);
    }
    rebuiltSections.set(targetSection, targetLines);

    const renderedSections = new Map<string, string[]>();
    for (const [sec, lines] of rebuiltSections.entries()) {
      if (lines.length > 0) {
        renderedSections.set(sec, lines.map((l) => `- ${l}`));
      }
    }

    nextMeta[entryMetaKey('PLAYBOOK.md', targetSection, nextEntry)] = {
      createdAt: inheritedCreatedAt,
      lastTouchedAt: now,
      hits: inheritedHits,
    };
    this.writeState({ ...state, entryMeta: nextMeta });
    this.writeDoc('PLAYBOOK.md', renderH2Document(parsed.preamble, renderedSections), { reason, now });
    return { ok: true, section: targetSection, changed: true };
  }

  removePlaybookEntries(targets: readonly string[], reason = 'remove-playbook'): number {
    const rawTargets = targets
      .map((t) => String(t).trim())
      .filter((t) => normalizeComparable(t).length >= 2);
    if (rawTargets.length === 0) return 0;

    const current = this.readDoc('PLAYBOOK.md').content;
    const parsed = parseH2Document(current, '# 避坑与经验手册（PLAYBOOK.md）');
    const flat: Array<{ sec: string; line: string; norm: string }> = [];
    for (const [sec, lines] of parsed.sections.entries()) {
      for (const line of cleanSectionLines(lines)) {
        flat.push({ sec, line, norm: normalizeComparable(line) });
      }
    }

    const matchedIndices = resolveUniquePlaybookMatches(flat, rawTargets);
    if (matchedIndices.size === 0) return 0;

    const renderedSections = new Map<string, string[]>();
    for (let i = 0; i < flat.length; i += 1) {
      if (matchedIndices.has(i)) continue;
      const item = flat[i]!;
      const arr = renderedSections.get(item.sec) ?? [];
      arr.push(`- ${item.line}`);
      renderedSections.set(item.sec, arr);
    }

    this.writeDoc('PLAYBOOK.md', renderH2Document(parsed.preamble, renderedSections), { reason });
    return matchedIndices.size;
  }

  archivePlaybookEntries(
    entries: ReadonlyArray<{ section: string; entry: string }>,
    reason = 'housekeeping:playbook-archive',
    now = Date.now(),
  ): number {
    if (entries.length === 0) return 0;
    const current = this.readDoc('PLAYBOOK.md').content;
    const parsed = parseH2Document(current, '# 避坑与经验手册（PLAYBOOK.md）');
    const dropSet = new Set(
      entries.map((item) => `${normalizeComparable(item.section)}::${normalizeComparable(item.entry)}`),
    );

    const archived: Array<{ section: string; entry: string }> = [];
    for (const [sec, lines] of [...parsed.sections.entries()]) {
      const cleaned = cleanSectionLines(lines);
      const kept: string[] = [];
      for (const line of cleaned) {
        if (dropSet.has(`${normalizeComparable(sec)}::${normalizeComparable(line)}`)) {
          archived.push({ section: sec, entry: line });
        } else {
          kept.push(line);
        }
      }
      if (kept.length === 0) parsed.sections.delete(sec);
      else parsed.sections.set(sec, kept.map((l) => `- ${l}`));
    }

    if (archived.length === 0) return 0;
    this.writeDoc('PLAYBOOK.md', renderH2Document(parsed.preamble, parsed.sections), { reason, now });
    this.appendToPlaybookArchive(archived, now);
    return archived.length;
  }

  /**
   * Atomically applies an ID-resolved playbook audit plan (merges, lossless archives,
   * and deletions) in a single write + snapshot pass. Priority for conflicting targets:
   * `merges` > `archive` > `remove`.
   */
  applyPlaybookAuditPlan(
    plan: {
      merges?: readonly PlaybookAuditMergeOp[];
      archive?: readonly PlaybookEntryRef[];
      remove?: readonly PlaybookEntryRef[];
    },
    reason = 'housekeeping:playbook-audit',
    now = Date.now(),
  ): PlaybookAuditResult {
    const current = this.readDoc('PLAYBOOK.md').content;
    const parsed = parseH2Document(current, '# 避坑与经验手册（PLAYBOOK.md）');
    const state = this.readState();
    const nextMeta: Record<string, MemoryEntryMeta> = { ...state.entryMeta };

    const flat: Array<{ sec: string; line: string; pairKey: string }> = [];
    for (const [sec, lines] of parsed.sections.entries()) {
      for (const line of cleanSectionLines(lines)) {
        flat.push({
          sec,
          line,
          pairKey: `${normalizeComparable(sec)}::${normalizeComparable(line)}`,
        });
      }
    }
    const beforeCount = flat.length;
    if (beforeCount === 0) {
      return {
        beforeCount: 0,
        afterCount: 0,
        mergedGroups: 0,
        mergedSourceCount: 0,
        archivedCount: 0,
        removedCount: 0,
        changed: false,
      };
    }

    const consumed = new Set<number>();
    const findUnconsumed = (ref: PlaybookEntryRef): number => {
      const pairKey = `${normalizeComparable(ref.section)}::${normalizeComparable(ref.entry)}`;
      const exact = flat.findIndex((item, idx) => !consumed.has(idx) && item.pairKey === pairKey);
      if (exact >= 0) return exact;
      const normEntry = normalizeComparable(ref.entry);
      return flat.findIndex((item, idx) => !consumed.has(idx) && normalizeComparable(item.line) === normEntry);
    };

    const additions: Array<{ section: string; entry: string; createdAt: number; hits: number }> = [];
    let mergedGroups = 0;
    let mergedSourceCount = 0;

    for (const merge of plan.merges ?? []) {
      const nextEntry = sanitizePlaybookEntry(merge.next);
      if (!nextEntry || merge.sources.length === 0) continue;
      const matched: number[] = [];
      for (const src of merge.sources) {
        const idx = findUnconsumed(src);
        if (idx >= 0 && !matched.includes(idx)) matched.push(idx);
      }
      if (matched.length === 0) continue;

      const firstItem = flat[matched[0]!]!;
      const requestedSection = sanitizeHeading(merge.section) || firstItem.sec || '通用经验';
      if (
        matched.length === 1 &&
        normalizeComparable(firstItem.line) === normalizeComparable(nextEntry) &&
        normalizeEntryText(firstItem.sec) === normalizeEntryText(requestedSection)
      ) {
        continue;
      }

      let inheritedCreatedAt = now;
      let inheritedHits = 0;
      for (const idx of matched) {
        consumed.add(idx);
        const item = flat[idx]!;
        const oldKey = entryMetaKey('PLAYBOOK.md', item.sec, item.line);
        const oldMeta = nextMeta[oldKey];
        if (oldMeta) {
          inheritedCreatedAt = Math.min(inheritedCreatedAt, oldMeta.createdAt);
          inheritedHits = Math.max(inheritedHits, oldMeta.hits);
          delete nextMeta[oldKey];
        }
      }

      additions.push({
        section: requestedSection,
        entry: nextEntry,
        createdAt: inheritedCreatedAt,
        hits: inheritedHits,
      });
      mergedGroups += 1;
      mergedSourceCount += matched.length;
    }

    const toArchive: PlaybookEntryRef[] = [];
    for (const ref of plan.archive ?? []) {
      const idx = findUnconsumed(ref);
      if (idx < 0) continue;
      consumed.add(idx);
      const item = flat[idx]!;
      toArchive.push({ section: item.sec, entry: item.line });
      delete nextMeta[entryMetaKey('PLAYBOOK.md', item.sec, item.line)];
    }

    let removedCount = 0;
    for (const ref of plan.remove ?? []) {
      const idx = findUnconsumed(ref);
      if (idx < 0) continue;
      consumed.add(idx);
      const item = flat[idx]!;
      delete nextMeta[entryMetaKey('PLAYBOOK.md', item.sec, item.line)];
      removedCount += 1;
    }

    if (mergedGroups === 0 && toArchive.length === 0 && removedCount === 0) {
      return {
        beforeCount,
        afterCount: beforeCount,
        mergedGroups: 0,
        mergedSourceCount: 0,
        archivedCount: 0,
        removedCount: 0,
        changed: false,
      };
    }

    const rebuiltSections = new Map<string, string[]>();
    for (let i = 0; i < flat.length; i += 1) {
      if (consumed.has(i)) continue;
      const item = flat[i]!;
      const arr = rebuiltSections.get(item.sec) ?? [];
      arr.push(item.line);
      rebuiltSections.set(item.sec, arr);
    }

    for (const addition of additions) {
      const targetSection = matchExistingHeading(rebuiltSections, addition.section);
      const lines = rebuiltSections.get(targetSection) ?? [];
      const normNext = normalizeComparable(addition.entry);
      if (!lines.some((line) => normalizeComparable(line) === normNext)) {
        lines.push(addition.entry);
      }
      rebuiltSections.set(targetSection, lines);
      nextMeta[entryMetaKey('PLAYBOOK.md', targetSection, addition.entry)] = {
        createdAt: addition.createdAt,
        lastTouchedAt: now,
        hits: addition.hits,
      };
    }

    let afterCount = 0;
    const renderedSections = new Map<string, string[]>();
    for (const [sec, lines] of rebuiltSections.entries()) {
      if (lines.length === 0) continue;
      afterCount += lines.length;
      renderedSections.set(sec, lines.map((line) => `- ${line}`));
    }

    this.writeState({ ...state, entryMeta: nextMeta });
    this.writeDoc('PLAYBOOK.md', renderH2Document(parsed.preamble, renderedSections), { reason, now });
    if (toArchive.length > 0) {
      this.appendToPlaybookArchive(toArchive, now);
    }

    return {
      beforeCount,
      afterCount,
      mergedGroups,
      mergedSourceCount,
      archivedCount: toArchive.length,
      removedCount,
      changed: true,
    };
  }

  /**
   * Deterministically strips leaked prompt boilerplate prefixes (such as
   * `合并后的精炼避坑：`) from existing `PLAYBOOK.md` entries while preserving
   * each entry's `createdAt` / `lastTouchedAt` / `hits` metadata.
   */
  stripPlaybookMetaPrefixes(reason = 'housekeeping:playbook-clean-prefix', now = Date.now()): number {
    const current = this.readDoc('PLAYBOOK.md').content;
    const parsed = parseH2Document(current, '# 避坑与经验手册（PLAYBOOK.md）');
    const state = this.readState();
    const nextMeta: Record<string, MemoryEntryMeta> = { ...state.entryMeta };

    let cleanedCount = 0;
    const renderedSections = new Map<string, string[]>();

    for (const [sec, rawLines] of parsed.sections.entries()) {
      const lines = cleanSectionLines(rawLines);
      const kept: string[] = [];
      const seenNorm = new Set<string>();
      for (const line of lines) {
        const cleaned = sanitizePlaybookEntry(line);
        const norm = normalizeComparable(cleaned);
        if (!norm) continue;
        const oldKey = entryMetaKey('PLAYBOOK.md', sec, line);
        const newKey = entryMetaKey('PLAYBOOK.md', sec, cleaned);
        if (cleaned !== line) {
          cleanedCount += 1;
          const oldMeta = nextMeta[oldKey];
          if (oldMeta) {
            delete nextMeta[oldKey];
            const existingMeta = nextMeta[newKey];
            nextMeta[newKey] = existingMeta
              ? {
                  createdAt: Math.min(existingMeta.createdAt, oldMeta.createdAt),
                  lastTouchedAt: Math.max(existingMeta.lastTouchedAt, oldMeta.lastTouchedAt),
                  hits: Math.max(existingMeta.hits, oldMeta.hits),
                }
              : oldMeta;
          }
        }
        if (!seenNorm.has(norm)) {
          seenNorm.add(norm);
          kept.push(`- ${cleaned}`);
        }
      }
      if (kept.length > 0) renderedSections.set(sec, kept);
    }

    if (cleanedCount === 0) return 0;
    this.writeState({ ...state, entryMeta: nextMeta });
    this.writeDoc('PLAYBOOK.md', renderH2Document(parsed.preamble, renderedSections), { reason, now });
    return cleanedCount;
  }

  listPlaybookEntriesWithMeta(now = Date.now()): Array<{
    section: string;
    entry: string;
    key: string;
    meta: MemoryEntryMeta;
    retention: number;
  }> {
    const doc = this.readDoc('PLAYBOOK.md');
    const parsed = parseH2Document(doc.content, '# 避坑与经验手册（PLAYBOOK.md）');
    const state = this.readState();
    const out: Array<{
      section: string;
      entry: string;
      key: string;
      meta: MemoryEntryMeta;
      retention: number;
    }> = [];
    for (const [section, lines] of parsed.sections.entries()) {
      for (const entry of cleanSectionLines(lines)) {
        const key = entryMetaKey('PLAYBOOK.md', section, entry);
        const meta = state.entryMeta[key] ?? {
          createdAt: doc.updatedAt || now,
          lastTouchedAt: doc.updatedAt || now,
          hits: 0,
        };
        out.push({
          section,
          entry,
          key,
          meta,
          retention: computeRetention(meta, HALF_LIFE_PLAYBOOK_DAYS, now),
        });
      }
    }
    return out;
  }

  listPlaybookSections(): string[] {
    const parsed = parseH2Document(this.readDoc('PLAYBOOK.md').content, '');
    return [...parsed.sections.keys()];
  }

  countPlaybookEntries(): number {
    return extractRuleBullets(this.readDoc('PLAYBOOK.md').content).length;
  }

  archiveDoc(rawRelPath: string, reason = 'housekeeping:archive'): string | null {
    this.ensureInitialized();
    const relPath = this.normalizeRelPath(rawRelPath);
    if (!relPath.startsWith('daily/') && !relPath.startsWith('topics/')) {
      return null;
    }
    const fullPath = this.resolveWithinRoot(relPath);
    if (!fs.existsSync(fullPath)) return null;

    const content = fs.readFileSync(fullPath, 'utf8');
    const archiveRelPath = `archive/${relPath}`;
    this.writeDoc(archiveRelPath, content, { snapshot: false, reason });
    this.deleteDoc(relPath, reason);
    return archiveRelPath;
  }

  restoreArchivedDoc(
    rawRelPath: string,
    reason = 'manual-restore',
    now = Date.now(),
  ): { ok: boolean; targetRelPath?: string; reason?: string } {
    this.ensureInitialized();
    let relPath: string;
    try {
      relPath = this.normalizeRelPath(rawRelPath);
    } catch (error) {
      return { ok: false, reason: error instanceof Error ? error.message : String(error) };
    }
    if (!relPath.startsWith('archive/')) {
      return { ok: false, reason: `不是归档文档：${relPath}` };
    }
    const fullPath = this.resolveWithinRoot(relPath);
    if (!fs.existsSync(fullPath)) {
      return { ok: false, reason: `归档文档不存在：${relPath}` };
    }

    const content = fs.readFileSync(fullPath, 'utf8');

    if (relPath.startsWith('archive/daily/') || relPath.startsWith('archive/topics/')) {
      const targetRelPath = relPath.slice('archive/'.length);
      this.writeDoc(targetRelPath, content, { snapshot: true, reason, now });
      fs.unlinkSync(fullPath);
      this.docCache.delete(relPath);
      return { ok: true, targetRelPath };
    }

    if (relPath === 'archive/PLAYBOOK.md') {
      const bullets = extractRuleBullets(content);
      for (const bullet of bullets) {
        const match = /^\[([^\]]+)\]\s*(.+)$/.exec(bullet);
        const section = match ? match[1]!.trim() : '通用经验';
        const entry = match ? match[2]!.trim() : bullet;
        this.upsertPlaybookEntry(section, entry, reason, now);
      }
      this.createSnapshot(relPath, content, reason);
      fs.unlinkSync(fullPath);
      this.docCache.delete(relPath);
      return { ok: true, targetRelPath: 'PLAYBOOK.md' };
    }

    if (relPath === 'archive/USER-expired.md') {
      const bullets = extractRuleBullets(content);
      const grouped = new Map<UserProfileSection, string[]>();
      for (const bullet of bullets) {
        const match = /^\[([^\]]+)\]\s*(.+)$/.exec(bullet);
        const sec = (match ? matchUserSection(match[1]!) : null) ?? '近期关注';
        const text = match ? match[2]!.trim() : bullet;
        const arr = grouped.get(sec) ?? [];
        arr.push(text);
        grouped.set(sec, arr);
      }
      for (const [sec, items] of grouped.entries()) {
        this.updateUserSection(sec, items, { mode: 'append', reason, now });
      }
      this.createSnapshot(relPath, content, reason);
      fs.unlinkSync(fullPath);
      this.docCache.delete(relPath);
      return { ok: true, targetRelPath: 'USER.md' };
    }

    return { ok: false, reason: `不支持恢复的归档类型：${relPath}` };
  }

  upsertTopicDoc(
    rawSlug: string,
    title: string,
    bodyMarkdown: string,
    options: { mode?: 'replace' | 'append'; reason?: string } = {},
  ): MemoryDocDetail {
    this.ensureInitialized();
    const slug = sanitizeSlug(rawSlug || title);
    const relPath = `topics/${slug}.md`;
    const cleanTitle = sanitizeHeading(title) || slug;
    const body = bodyMarkdown.trim();
    const exists = fs.existsSync(this.resolveWithinRoot(relPath));

    if (exists && options.mode === 'append' && body) {
      const prev = this.readDoc(relPath).content.trimEnd();
      if (prev.includes(body)) return this.readDoc(relPath);
      return this.writeDoc(relPath, `${prev}\n${body.startsWith('-') || body.startsWith('#') ? body : `- ${body}`}\n`, {
        reason: options.reason ?? 'append-topic',
      });
    }

    const formatted = body.startsWith('# ')
      ? `${body}\n`
      : `# ${cleanTitle}\n\n${body}\n`;
    return this.writeDoc(relPath, formatted, { reason: options.reason ?? 'upsert-topic' });
  }

  appendDailyNote(line: string, date = new Date(), reason = 'daily-note'): MemoryDocDetail | null {
    this.ensureInitialized();
    const clean = singleLine(line);
    if (!clean) return null;
    const stamp = formatLocalDate(date);
    const relPath = `daily/${stamp}.md`;
    const fullPath = this.resolveWithinRoot(relPath);
    const existing = fs.existsSync(fullPath)
      ? fs.readFileSync(fullPath, 'utf8')
      : `# ${stamp} 日志与摘要\n\n`;
    const existingBullets = extractRuleBullets(existing);
    if (existingBullets.some((item) => normalizeComparable(item) === normalizeComparable(clean))) {
      return this.readDoc(relPath);
    }
    const next = `${existing.trimEnd()}\n- ${clean}\n`;
    return this.writeDoc(relPath, next, { snapshot: true, reason });
  }

  rememberFromRouter(
    text: string,
    options: { standing?: boolean; kind?: string; subject?: string } = {},
  ): { ok: true; id: string } | { ok: false; reason: string } {
    this.ensureInitialized();
    const clean = singleLine(text);
    if (!clean) return { ok: false, reason: '内容是空的' };

    const kind = options.kind ?? 'preference';
    if (options.standing === true || kind === 'constraint') {
      const added = this.addRule(clean, { reason: 'router:remember' });
      if (!added.ok) return added;
      return { ok: true, id: `memory:RULES.md#${added.index}` };
    }

    if (kind === 'workflow' || kind === 'format') {
      const section = options.subject?.trim() || (kind === 'format' ? '输出格式习惯' : '工作流与经验');
      const saved = this.upsertPlaybookEntry(section, clean, 'router:remember');
      if (!saved.ok) return saved;
      return { ok: true, id: `memory:PLAYBOOK.md#${saved.section}` };
    }

    if (options.subject && /^(topic|project):/i.test(options.subject.trim())) {
      const slug = options.subject.trim().replace(/^(topic|project):/i, '').trim() || 'general';
      const detail = this.upsertTopicDoc(slug, slug, `- ${clean}`, {
        mode: 'append',
        reason: 'router:remember',
      });
      return { ok: true, id: `memory:${detail.relPath}` };
    }

    const section = inferUserSection(clean, kind, options.subject);
    this.updateUserSection(section, [clean], {
      mode: 'append',
      reason: 'router:remember',
      ...(options.subject?.trim() ? { subject: options.subject.trim() } : {}),
    });
    return { ok: true, id: `memory:USER.md#${section}` };
  }

  forgetByRef(rawRef: string, reason = 'router:forget'): { ok: boolean; detail?: string } {
    this.ensureInitialized();
    const ref = rawRef.trim();
    if (!ref) return { ok: false };

    const stripped = ref.startsWith('memory:') ? ref.slice('memory:'.length) : ref;
    const hashIdx = stripped.indexOf('#');
    const docPart = hashIdx >= 0 ? stripped.slice(0, hashIdx) : stripped;
    const anchor = hashIdx >= 0 ? stripped.slice(hashIdx + 1).trim() : '';

    if (/^RULES\.md$/i.test(docPart)) {
      const res = this.removeRule(ref, reason);
      return res.ok ? { ok: true, detail: res.removed } : { ok: false };
    }

    if (/^PLAYBOOK\.md$/i.test(docPart) && anchor) {
      const removed = this.removePlaybookMatch(anchor, reason);
      return removed ? { ok: true, detail: removed } : { ok: false };
    }

    if (/^USER\.md$/i.test(docPart) && anchor) {
      const removed = this.removeUserLineMatch(anchor, reason);
      return removed ? { ok: true, detail: removed } : { ok: false };
    }

    if (/^(topics|daily)\/.+\.md$/i.test(docPart) && !anchor) {
      try {
        const deleted = this.deleteDoc(docPart, reason);
        return deleted ? { ok: true, detail: docPart } : { ok: false };
      } catch {
        return { ok: false };
      }
    }

    // Fallback: search by text across RULES -> PLAYBOOK -> USER
    const fromRule = this.removeRule(ref, reason);
    if (fromRule.ok) return { ok: true, detail: fromRule.removed };

    const fromPlaybook = this.removePlaybookMatch(ref, reason);
    if (fromPlaybook) return { ok: true, detail: fromPlaybook };

    const fromUser = this.removeUserLineMatch(ref, reason);
    if (fromUser) return { ok: true, detail: fromUser };

    return { ok: false };
  }

  // ── Prompt Rendering ─────────────────────────────────────────────────────

  renderRouterStandingBlock(
    personalPreferences?: {
      tone: string;
      detail: string;
      instructions: string;
      assistantName?: string;
    },
    runtimeHints?: { now?: number; platform?: string },
  ): string | undefined {
    this.ensureInitialized();
    const now = runtimeHints?.now ?? Date.now();
    const today = formatLocalDateFromMs(now);
    const platform = formatRuntimePlatform(runtimeHints?.platform);
    const blocks: string[] = [];

    if (personalPreferences) {
      const toneMap: Record<string, string> = {
        friendly: '友好自然',
        balanced: '自然平衡',
        professional: '专业正式',
      };
      const detailMap: Record<string, string> = {
        concise: '优先简洁，先给结论',
        balanced: '详略适中',
        detailed: '尽量充分展开并解释依据',
      };
      const prefLines = [
        ...(personalPreferences.assistantName?.trim()
          ? [`你的名称/自称：${personalPreferences.assistantName.trim()}。`]
          : []),
        `回复偏好：语气${toneMap[personalPreferences.tone] ?? toneMap.balanced}；详略${detailMap[personalPreferences.detail] ?? detailMap.balanced}。`,
      ];
      if (personalPreferences.instructions.trim()) {
        prefLines.push(`补充回复要求：${personalPreferences.instructions.trim()}`);
      }
      blocks.push('## 回复偏好（设置）\n' + prefLines.map((l) => `- ${l}`).join('\n'));
    }

    const userDoc = this.readDoc('USER.md');
    const userSections = parseH2Document(userDoc.content, '').sections;
    const entryMeta = this.readState().entryMeta;
    const populatedUser: string[] = [];
    for (const sec of USER_PROFILE_SECTIONS) {
      const items = cleanSectionLines(userSections.get(sec) ?? []);
      if (items.length > 0) {
        const renderedItems = items.map((line) => {
          if (sec === '近期关注') {
            const meta = entryMeta[entryMetaKey('USER.md', sec, line)];
            const touchedAt = meta?.lastTouchedAt ?? userDoc.updatedAt;
            const ageDays = Math.floor((now - touchedAt) / DAY_MS);
            if (ageDays >= USER_FOCUS_WARN_DAYS) {
              return `- ${line}（记录于 ${formatLocalDateFromMs(touchedAt)}，可能已变化）`;
            }
          }
          return `- ${line}`;
        });
        populatedUser.push(`### ${sec}\n${renderedItems.join('\n')}`);
      }
    }
    if (populatedUser.length > 0) {
      blocks.push(
        `## 用户画像（USER.md，历史记录；当前 ${today} · ${platform}，若与本轮对话或实时环境冲突以当前事实为准）\n${populatedUser.join('\n')}`,
      );
    }

    const rules = this.listRules();
    if (rules.length > 0) {
      blocks.push(
        `## 长期铁律（RULES.md，共 ${rules.length}/${MAX_RULES} 条，每轮必须遵守）\n` +
          rules.map((rule, idx) => `- [memory:RULES.md#${idx + 1}] ${rule}`).join('\n'),
      );
    }

    const topics = this.listTopicSummaries().sort((a, b) => b.updatedAt - a.updatedAt);
    if (topics.length > 0) {
      // Keep the top-12 active set ordered stably by relPath so updating a topic's
      // timestamp does not reorder `messages[0]` and bust Router prompt prefix caches.
      const stableTopTopics = topics
        .slice(0, 12)
        .sort((a, b) => a.relPath.localeCompare(b.relPath));
      const compactIndex = stableTopTopics
        .map((doc) => `${doc.title} (${doc.relPath})`)
        .join('、');
      const countHint = topics.length > 12 ? `，共 ${topics.length} 篇、显示最近活跃前 12 篇` : '';
      blocks.push(
        `## 专题记忆目录（需要详情可用 recall_memory 或 recall memory:topics/<slug>.md${countHint}）\n- ${compactIndex}`,
      );
    }

    return blocks.length > 0 ? blocks.join('\n\n') : undefined;
  }

  renderWorkerCoreBlock(runtimeHints?: { platform?: string }): string | undefined {
    this.ensureInitialized();
    const parts: string[] = [];
    const userSections = parseH2Document(this.readDoc('USER.md').content, '').sections;
    const platform = formatRuntimePlatform(runtimeHints?.platform);
    for (const sec of ['工作与本地环境', '沟通与输出习惯'] as const) {
      const items = cleanSectionLines(userSections.get(sec) ?? []);
      if (items.length > 0) {
        const suffix =
          sec === '工作与本地环境'
            ? `（当前实时平台 ${platform}；若与工作区实际探测不符，以实际环境为准）`
            : '';
        parts.push(`[${sec}] ${items.join('；')}${suffix}`);
      }
    }
    const rules = this.listRules();
    for (const rule of rules) {
      parts.push(`[铁律] ${rule}`);
    }
    return parts.length > 0 ? parts.map((line) => `- ${line}`).join('\n') : undefined;
  }

  // ── Runtime State, Reflection Cursor & Signals ───────────────────────────

  readState(): MemoryRuntimeState {
    this.ensureInitialized();
    if (this.stateDirty && this.stateCache) {
      return this.stateCache.state;
    }
    try {
      const stat = fs.statSync(this.statePath);
      if (
        this.stateCache &&
        this.stateCache.mtimeMs === stat.mtimeMs &&
        this.stateCache.size === stat.size
      ) {
        return this.stateCache.state;
      }
      const parsed = JSON.parse(fs.readFileSync(this.statePath, 'utf8')) as Partial<MemoryRuntimeState>;
      const normalized = normalizeRuntimeState(parsed);
      this.stateCache = { mtimeMs: stat.mtimeMs, size: stat.size, state: normalized };
      return normalized;
    } catch {
      return {
        ...DEFAULT_STATE,
        pendingSignals: [],
        recentRuns: [],
        entryMeta: {},
        topicCompactionChars: {},
      };
    }
  }

  writeState(next: MemoryRuntimeState): void {
    this.ensureInitialized();
    this.clearStateFlushTimer();
    this.stateDirty = false;
    const normalized = normalizeRuntimeState(next);
    const json = JSON.stringify(normalized, null, 2);
    this.atomicWriteAbsolute(this.statePath, json);
    try {
      const stat = fs.statSync(this.statePath);
      this.stateCache = { mtimeMs: stat.mtimeMs, size: stat.size, state: normalized };
    } catch {
      this.stateCache = null;
    }
  }

  /**
   * Read-only snapshot of entry lifecycle metadata for search scoring.
   * Uses mtime-cached state so repeated queries incur zero `fs.readFileSync`.
   */
  getEntryMetaSnapshot(): Readonly<Record<string, MemoryEntryMeta>> {
    return this.readState().entryMeta;
  }

  /**
   * Non-blocking hit reinforcement: mutates cached state in memory and flushes
   * to `.state.json` on a 5-second debounce so search paths stay fast.
   */
  recordRecallHits(keys: readonly string[], now = Date.now()): void {
    const unique = [...new Set(keys.filter(Boolean))];
    if (unique.length === 0) return;
    const state = this.readState();
    const nextMeta: Record<string, MemoryEntryMeta> = { ...state.entryMeta };
    for (const key of unique) {
      const prev = nextMeta[key];
      nextMeta[key] = {
        createdAt: prev?.createdAt ?? now,
        lastTouchedAt: now,
        hits: (prev?.hits ?? 0) + 1,
        ...(prev?.subject ? { subject: prev.subject } : {}),
      };
    }
    const nextState: MemoryRuntimeState = { ...state, entryMeta: nextMeta };
    this.stateCache = {
      mtimeMs: this.stateCache?.mtimeMs ?? 0,
      size: this.stateCache?.size ?? 0,
      state: nextState,
    };
    this.stateDirty = true;
    this.scheduleStateFlush();
  }

  flushPendingState(): void {
    this.clearStateFlushTimer();
    if (!this.stateDirty || !this.stateCache) return;
    this.stateDirty = false;
    try {
      if (!fs.existsSync(this.rootDir)) return;
      const json = JSON.stringify(this.stateCache.state, null, 2);
      this.atomicWriteAbsolute(this.statePath, json);
      const stat = fs.statSync(this.statePath);
      this.stateCache = { mtimeMs: stat.mtimeMs, size: stat.size, state: this.stateCache.state };
    } catch {
      // Ignore if rootDir was deleted concurrently (e.g. test temp dir teardown).
    }
  }

  updateHousekeepingState(patch: {
    lastHousekeepingAt?: number;
    lastCompactedAt?: number;
    topicCompactionChars?: Record<string, number>;
  }): void {
    const state = this.readState();
    this.writeState({
      ...state,
      ...(patch.lastHousekeepingAt !== undefined ? { lastHousekeepingAt: patch.lastHousekeepingAt } : {}),
      ...(patch.lastCompactedAt !== undefined ? { lastCompactedAt: patch.lastCompactedAt } : {}),
      ...(patch.topicCompactionChars !== undefined
        ? { topicCompactionChars: { ...state.topicCompactionChars, ...patch.topicCompactionChars } }
        : {}),
    });
  }

  recordSignal(input: {
    origin: MemorySignalOrigin;
    text: string;
    threadId?: string;
    taskId?: string;
    createdAt?: number;
  }): PendingMemorySignal | null {
    const clean = input.text.trim();
    if (!clean) return null;
    const now = input.createdAt ?? Date.now();
    const state = this.readState();
    const norm = normalizeComparable(clean);
    const duplicate = state.pendingSignals.some(
      (existing) =>
        existing.origin === input.origin &&
        normalizeComparable(existing.text) === norm &&
        now - existing.createdAt < 10 * 60 * 1000,
    );
    if (duplicate) return null;

    const signal: PendingMemorySignal = {
      id: `sig-${now}-${crypto.randomUUID().slice(0, 6)}`,
      origin: input.origin,
      text: clean.slice(0, 600),
      ...(input.threadId ? { threadId: input.threadId } : {}),
      ...(input.taskId ? { taskId: input.taskId } : {}),
      createdAt: now,
    };

    const nextSignals = [...state.pendingSignals, signal].slice(-MAX_PENDING_SIGNALS);
    this.writeState({ ...state, pendingSignals: nextSignals });
    return signal;
  }

  consumeSignals(ids: readonly string[]): void {
    if (ids.length === 0) return;
    const drop = new Set(ids);
    const state = this.readState();
    this.writeState({
      ...state,
      pendingSignals: state.pendingSignals.filter((s) => !drop.has(s.id)),
    });
  }

  updateReflectionCursor(messageId: string | null, at: number): void {
    const state = this.readState();
    this.writeState({
      ...state,
      lastReflectedMessageId: messageId ?? state.lastReflectedMessageId,
      lastReflectedAt: at,
    });
  }

  /** Explicitly clears the reflected message cursor when starting a fresh chat. */
  resetReflectionCursor(at = Date.now()): void {
    const state = this.readState();
    this.writeState({
      ...state,
      lastReflectedMessageId: null,
      lastReflectedAt: at,
    });
  }

  appendRun(run: MemoryReflectionRunView): void {
    const state = this.readState();
    this.writeState({
      ...state,
      recentRuns: [run, ...state.recentRuns].slice(0, MAX_RECENT_RUNS),
    });
  }

  status(reflecting = false): MemoryStatusView {
    const state = this.readState();
    const docs = this.listDocs({ includeArchive: true });
    const activeDocs = docs.filter((doc) => doc.category !== 'archive');
    const archiveDocCount = docs.length - activeDocs.length;
    const userContent = this.readDoc('USER.md').content;
    const health: MemoryHealthSummary = {
      userChars: userContent.length,
      maxUserChars: MAX_USER_PROFILE_CHARS,
      playbookCount: this.countPlaybookEntries(),
      softMaxPlaybook: SOFT_PLAYBOOK_ENTRIES,
      maxPlaybook: MAX_PLAYBOOK_ENTRIES,
      archiveDocCount,
      lastHousekeepingAt: state.lastHousekeepingAt,
    };
    return {
      rootDir: this.rootDir,
      docCount: activeDocs.length,
      ruleCount: this.listRules().length,
      maxRules: MAX_RULES,
      pendingSignals: state.pendingSignals.length,
      lastReflectedAt: state.lastReflectedAt,
      reflecting,
      recentRuns: state.recentRuns,
      health,
    };
  }

  // ── Private helpers ──────────────────────────────────────────────────────

  private scheduleStateFlush(): void {
    if (this.stateFlushTimer) return;
    this.stateFlushTimer = setTimeout(() => {
      this.stateFlushTimer = null;
      this.flushPendingState();
    }, HIT_FLUSH_DEBOUNCE_MS);
    this.stateFlushTimer.unref?.();
  }

  private clearStateFlushTimer(): void {
    if (this.stateFlushTimer) {
      clearTimeout(this.stateFlushTimer);
      this.stateFlushTimer = null;
    }
  }

  private touchSingleEntryMeta(
    relPath: string,
    section: string,
    text: string,
    now: number,
  ): void {
    const state = this.readState();
    const key = entryMetaKey(relPath, section, text);
    const prev = state.entryMeta[key];
    this.writeState({
      ...state,
      entryMeta: {
        ...state.entryMeta,
        [key]: {
          createdAt: prev?.createdAt ?? now,
          lastTouchedAt: now,
          hits: prev?.hits ?? 0,
          ...(prev?.subject ? { subject: prev.subject } : {}),
        },
      },
    });
  }

  private reconcileDocMetadata(relPath: string, content: string, now: number): void {
    if (relPath === 'USER.md' || relPath === 'PLAYBOOK.md') {
      const parsed = parseH2Document(content, '');
      const liveKeys = new Set<string>();
      const state = this.readState();
      const nextMeta: Record<string, MemoryEntryMeta> = { ...state.entryMeta };
      let changed = false;

      const sections =
        relPath === 'USER.md'
          ? USER_PROFILE_SECTIONS.map((sec) => [sec, parsed.sections.get(sec) ?? []] as const)
          : [...parsed.sections.entries()];

      for (const [sec, lines] of sections) {
        for (const item of cleanSectionLines(lines)) {
          const key = entryMetaKey(relPath, sec, item);
          liveKeys.add(key);
          if (!nextMeta[key]) {
            nextMeta[key] = { createdAt: now, lastTouchedAt: now, hits: 0 };
            changed = true;
          }
        }
      }

      const prefix = `${relPath}::`;
      for (const existingKey of Object.keys(nextMeta)) {
        if (existingKey.startsWith(prefix) && !liveKeys.has(existingKey)) {
          delete nextMeta[existingKey];
          changed = true;
        }
      }

      if (changed) {
        this.writeState({ ...state, entryMeta: nextMeta });
      }
      return;
    }

    if (relPath.startsWith('topics/')) {
      const state = this.readState();
      const key = topicMetaKey(relPath);
      const prev = state.entryMeta[key];
      this.writeState({
        ...state,
        entryMeta: {
          ...state.entryMeta,
          [key]: {
            createdAt: prev?.createdAt ?? now,
            lastTouchedAt: now,
            hits: prev?.hits ?? 0,
          },
        },
      });
    }
  }

  private pruneTopicState(relPath: string): void {
    const state = this.readState();
    const key = topicMetaKey(relPath);
    const hasMeta = key in state.entryMeta;
    const hasCompact = relPath in state.topicCompactionChars;
    if (!hasMeta && !hasCompact) return;
    const nextMeta = { ...state.entryMeta };
    delete nextMeta[key];
    const nextCompact = { ...state.topicCompactionChars };
    delete nextCompact[relPath];
    this.writeState({
      ...state,
      entryMeta: nextMeta,
      topicCompactionChars: nextCompact,
    });
  }

  private appendToExpiredUserArchive(
    entries: ReadonlyArray<{ section: UserProfileSection; text: string }>,
    now: number,
  ): void {
    if (entries.length === 0) return;
    const relPath = 'archive/USER-expired.md';
    const fullPath = this.resolveWithinRoot(relPath);
    const current = fs.existsSync(fullPath)
      ? fs.readFileSync(fullPath, 'utf8')
      : '# 过期画像归档（USER-expired.md）\n';
    const parsed = parseH2Document(current, '# 过期画像归档（USER-expired.md）');
    const heading = `${formatLocalYearMonth(now)} 归档`;
    const existing = cleanSectionLines(parsed.sections.get(heading) ?? []);
    const seen = new Set(existing.map((line) => normalizeComparable(line)));
    for (const item of entries) {
      const line = `[${item.section}] ${item.text}`;
      const norm = normalizeComparable(line);
      if (norm && !seen.has(norm)) {
        seen.add(norm);
        existing.push(line);
      }
    }
    parsed.sections.set(heading, existing.map((l) => `- ${l}`));
    this.writeDoc(relPath, renderH2Document(parsed.preamble, parsed.sections), {
      snapshot: false,
      reason: 'archive:user-expired',
      now,
    });
  }

  private appendToPlaybookArchive(
    entries: ReadonlyArray<{ section: string; entry: string }>,
    now: number,
  ): void {
    if (entries.length === 0) return;
    const relPath = 'archive/PLAYBOOK.md';
    const fullPath = this.resolveWithinRoot(relPath);
    const current = fs.existsSync(fullPath)
      ? fs.readFileSync(fullPath, 'utf8')
      : '# 避坑归档冷库（PLAYBOOK.md）\n';
    const parsed = parseH2Document(current, '# 避坑归档冷库（PLAYBOOK.md）');
    const heading = `${formatLocalYearMonth(now)} 归档`;
    const existing = cleanSectionLines(parsed.sections.get(heading) ?? []);
    const seen = new Set(existing.map((line) => normalizeComparable(line)));
    for (const item of entries) {
      const line = `[${item.section}] ${item.entry}`;
      const norm = normalizeComparable(line);
      if (norm && !seen.has(norm)) {
        seen.add(norm);
        existing.push(line);
      }
    }
    parsed.sections.set(heading, existing.map((l) => `- ${l}`));
    this.writeDoc(relPath, renderH2Document(parsed.preamble, parsed.sections), {
      snapshot: false,
      reason: 'archive:playbook',
      now,
    });
  }

  private ensureFile(relPath: string, defaultContent: string): void {
    const fullPath = this.resolveWithinRoot(relPath);
    if (!fs.existsSync(fullPath)) {
      this.atomicWriteAbsolute(fullPath, normalizeMarkdown(defaultContent));
    }
  }

  private resolveWithinRoot(relPath: string): string {
    const fullPath = path.resolve(this.rootDir, relPath);
    const rootResolved = path.resolve(this.rootDir);
    if (fullPath !== rootResolved && !fullPath.startsWith(`${rootResolved}${path.sep}`)) {
      throw new Error(`记忆文件路径越界：${relPath}`);
    }
    return fullPath;
  }

  private atomicWriteAbsolute(targetPath: string, content: string): void {
    const tmp = `${targetPath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    fs.writeFileSync(tmp, content, 'utf8');
    fs.renameSync(tmp, targetPath);
  }

  private createSnapshot(relPath: string, content: string, reason: string): void {
    fs.mkdirSync(this.snapshotsDir, { recursive: true });
    const now = Date.now();
    const id = `${now}-${crypto.randomUUID().slice(0, 6)}`;
    const payload = { id, relPath, createdAt: now, reason, content };
    this.atomicWriteAbsolute(path.join(this.snapshotsDir, `${id}.json`), JSON.stringify(payload, null, 2));

    const existing = fs
      .readdirSync(this.snapshotsDir)
      .filter((name) => name.endsWith('.json'))
      .sort((a, b) => b.localeCompare(a));
    for (const stale of existing.slice(MAX_SNAPSHOTS)) {
      fs.unlinkSync(path.join(this.snapshotsDir, stale));
    }
  }

  private summarizeDoc(relPath: string, preloaded?: string, preloadedStat?: fs.Stats): MemoryDocSummary {
    const fullPath = this.resolveWithinRoot(relPath);
    const stat = preloadedStat ?? fs.statSync(fullPath);
    const text = preloaded ?? fs.readFileSync(fullPath, 'utf8');
    const title = extractH1Title(text) ?? path.basename(relPath, '.md');
    const category = this.categoryOf(relPath);
    const itemCount =
      category === 'rules'
        ? extractRuleBullets(text).length
        : category === 'playbook' || category === 'user' || category === 'daily'
          ? extractRuleBullets(text).length
          : undefined;
    return {
      relPath,
      category,
      title,
      size: stat.size,
      updatedAt: stat.mtimeMs,
      ...(itemCount !== undefined ? { itemCount } : {}),
    };
  }

  private removePlaybookMatch(target: string, reason: string): string | null {
    const trimmed = target.trim();
    if (!trimmed) return null;
    const current = this.readDoc('PLAYBOOK.md').content;
    const parsed = parseH2Document(current, '# 避坑与经验手册（PLAYBOOK.md）');

    // Support exact bullet reference `<section>#<1-based-index>` produced by per-entry search chunks.
    const indexedRef = /^(.+)#(\d+)$/.exec(trimmed);
    if (indexedRef) {
      const secNorm = normalizeComparable(indexedRef[1]!);
      const oneBased = Number(indexedRef[2]);
      for (const [sec, lines] of parsed.sections.entries()) {
        if (normalizeComparable(sec) !== secNorm) continue;
        const cleaned = cleanSectionLines(lines);
        if (oneBased >= 1 && oneBased <= cleaned.length) {
          const [removedLine] = cleaned.splice(oneBased - 1, 1);
          if (cleaned.length === 0) parsed.sections.delete(sec);
          else parsed.sections.set(sec, cleaned.map((line) => `- ${line}`));
          this.writeDoc('PLAYBOOK.md', renderH2Document(parsed.preamble, parsed.sections), { reason });
          return `${sec}: ${removedLine}`;
        }
      }
    }

    const norm = normalizeComparable(trimmed);
    if (!norm) return null;
    let removed: string | null = null;
    for (const [sec, lines] of parsed.sections.entries()) {
      const cleaned = cleanSectionLines(lines);
      const next = cleaned.filter((line) => {
        if (removed) return true;
        const match =
          normalizeComparable(sec) === norm ||
          normalizeComparable(line) === norm ||
          (norm.length >= 3 && normalizeComparable(line).includes(norm));
        if (match) {
          removed = `${sec}: ${line}`;
          return false;
        }
        return true;
      });
      if (removed) {
        if (next.length === 0) parsed.sections.delete(sec);
        else parsed.sections.set(sec, next.map((line) => `- ${line}`));
        break;
      }
    }
    if (!removed) return null;
    this.writeDoc('PLAYBOOK.md', renderH2Document(parsed.preamble, parsed.sections), { reason });
    return removed;
  }

  private removeUserLineMatch(target: string, reason: string): string | null {
    const norm = normalizeComparable(target);
    if (!norm) return null;
    const current = this.readDoc('USER.md').content;
    const parsed = parseH2Document(current, '# 个人画像（USER.md）');
    const map = new Map<string, string[]>();
    for (const sec of USER_PROFILE_SECTIONS) {
      map.set(sec, cleanSectionLines(parsed.sections.get(sec) ?? []));
    }
    let removed: string | null = null;
    for (const sec of USER_PROFILE_SECTIONS) {
      const list = map.get(sec) ?? [];
      const next = list.filter((line) => {
        if (removed) return true;
        if (
          normalizeComparable(line) === norm ||
          (norm.length >= 3 && normalizeComparable(line).includes(norm))
        ) {
          removed = line;
          return false;
        }
        return true;
      });
      map.set(sec, next);
      if (removed) break;
    }
    if (!removed) return null;
    this.writeDoc('USER.md', renderUserMarkdown(map), { reason });
    return removed;
  }
}

// ── Markdown Parsing & Formatting Helpers ──────────────────────────────────

function normalizeMarkdown(raw: string): string {
  const unified = raw.replace(/\r\n/g, '\n').trimEnd();
  return unified ? `${unified}\n` : '\n';
}

function singleLine(raw: string): string {
  return raw.replace(/\r?\n+/g, ' ').replace(/\s+/g, ' ').replace(/^[-*]\s+/, '').trim();
}

function normalizeComparable(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/^[-*]\s+/, '')
    .replace(/[`*_~。，、！？!?,.:：；;（）()[\]【】\s]/g, '');
}

function dedupeComparable(items: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const key = normalizeComparable(item);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

function sanitizeHeading(raw: string): string {
  return raw.replace(/^#+\s*/, '').replace(/\r?\n+/g, ' ').trim();
}

export function sanitizeSlug(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/\.md$/i, '')
    .replace(/[\s/\\]+/g, '-')
    .replace(/[^a-z0-9\u4e00-\u9fa5_-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return cleaned.slice(0, 64) || `topic-${Date.now()}`;
}

export function formatLocalDate(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function extractH1Title(markdown: string): string | null {
  for (const line of markdown.replace(/\r\n/g, '\n').split('\n')) {
    const match = /^#\s+(.+)$/.exec(line.trim());
    if (match) return match[1]!.trim();
  }
  return null;
}

export function extractRuleBullets(markdown: string): string[] {
  const out: string[] = [];
  for (const line of markdown.replace(/\r\n/g, '\n').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('<!--')) continue;
    const match = /^[-*]\s+(.+)$/.exec(trimmed);
    if (match && match[1]!.trim()) out.push(match[1]!.trim());
  }
  return out;
}

function parseRulesMarkdown(markdown: string): { headerLines: string[]; bullets: string[] } {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const headerLines: string[] = [];
  const bullets: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    const bullet = /^[-*]\s+(.+)$/.exec(trimmed);
    if (bullet) {
      if (bullet[1]!.trim()) bullets.push(bullet[1]!.trim());
    } else if (bullets.length === 0) {
      headerLines.push(line);
    }
  }
  if (!headerLines.some((l) => l.trim().startsWith('# '))) {
    headerLines.unshift('# 长期铁律（RULES.md）', '');
  }
  return { headerLines, bullets };
}

function buildRulesMarkdown(headerLines: readonly string[], bullets: readonly string[]): string {
  const head = headerLines.join('\n').trimEnd();
  if (bullets.length === 0) return `${head}\n\n`;
  return `${head}\n\n${bullets.map((b) => `- ${b}`).join('\n')}\n`;
}

export function parseH2Document(
  markdown: string,
  fallbackTitle: string,
): { preamble: string[]; sections: Map<string, string[]> } {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const preamble: string[] = [];
  const sections = new Map<string, string[]>();
  let current: string | null = null;

  for (const line of lines) {
    const h2 = /^##\s+(.+)$/.exec(line.trim());
    if (h2) {
      current = h2[1]!.trim();
      if (!sections.has(current)) sections.set(current, []);
      continue;
    }
    if (current === null) {
      preamble.push(line);
    } else {
      sections.get(current)!.push(line);
    }
  }

  if (preamble.every((l) => !l.trim()) && fallbackTitle) {
    preamble.splice(0, preamble.length, fallbackTitle);
  }
  return { preamble, sections };
}

function cleanSectionLines(lines: readonly string[]): string[] {
  const items: string[] = [];
  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('<!--')) continue;
    items.push(trimmed.replace(/^[-*]\s+/, '').trim());
  }
  return items.filter(Boolean);
}

function renderH2Document(
  preamble: readonly string[],
  sections: ReadonlyMap<string, readonly string[]>,
): string {
  const blocks: string[] = [preamble.join('\n').trim()];
  for (const [heading, lines] of sections.entries()) {
    const body = lines.join('\n').trim();
    blocks.push(body ? `## ${heading}\n${body}` : `## ${heading}`);
  }
  return `${blocks.filter(Boolean).join('\n\n')}\n`;
}

function renderUserMarkdown(sections: ReadonlyMap<string, readonly string[]>): string {
  const placeholders: Record<UserProfileSection, string> = {
    身份与角色: '<!-- 例如：全栈开发工程师 / 独立开发者，主导 OPC 工作台桌面端 -->',
    工作与本地环境: '<!-- 例如：Windows + PowerShell、仓库 E:\\code\\...、包管理器 pnpm -->',
    沟通与输出习惯: '<!-- 例如：结论先行、中文回复、不要客套话 -->',
    近期关注: '<!-- 例如：正在重构记忆系统、打磨桌面端体验 -->',
  };
  const blocks: string[] = ['# 个人画像（USER.md）'];
  for (const sec of USER_PROFILE_SECTIONS) {
    const items = sections.get(sec) ?? [];
    if (items.length > 0) {
      blocks.push(`## ${sec}\n${items.map((l) => `- ${l}`).join('\n')}`);
    } else {
      blocks.push(`## ${sec}\n${placeholders[sec]}`);
    }
  }
  return `${blocks.join('\n\n')}\n`;
}

function matchUserSection(raw: string): UserProfileSection | null {
  const clean = raw.replace(/^##\s*/, '').trim();
  for (const sec of USER_PROFILE_SECTIONS) {
    if (sec === clean || clean.includes(sec)) return sec;
  }
  if (/身份|角色|role|profile/i.test(clean)) return '身份与角色';
  if (/环境|电脑|工具|路径|env|workspace/i.test(clean)) return '工作与本地环境';
  if (/沟通|输出|风格|语气|偏好|style|format/i.test(clean)) return '沟通与输出习惯';
  if (/近期|关注|目标|focus|goal/i.test(clean)) return '近期关注';
  return null;
}

function inferUserSection(text: string, kind: string, subject?: string): UserProfileSection {
  if (kind === 'goal' || /最近|正在|本周|本月|项目推进/.test(text)) return '近期关注';
  if (kind === 'person' || /我是|职业|岗位|工程师|设计师|负责/.test(text)) return '身份与角色';
  if (/windows|mac|linux|powershell|bash|node|pnpm|python|端口|目录|path|repo|分支|git/i.test(text + (subject ?? ''))) {
    return '工作与本地环境';
  }
  return '沟通与输出习惯';
}

function matchExistingHeading(
  sections: ReadonlyMap<string, readonly string[]>,
  candidate: string,
): string {
  const normCandidate = normalizeEntryText(candidate);
  if (!normCandidate) return candidate;
  for (const existing of sections.keys()) {
    if (normalizeEntryText(existing) === normCandidate) return existing;
  }
  return candidate;
}

function cleanPlaybookMatchTarget(raw: string): string {
  return raw
    .trim()
    .replace(/^[-*]\s+/, '')
    .replace(/^#\d+\s+/, '')
    .replace(/^\[[^\]]+\]\s*/, '')
    .replace(/\s*<!--[\s\S]*?-->\s*$/, '')
    .replace(/\s*[（(]\d+天前[^)）]*命中\d+次[)）]\s*$/, '')
    .trim();
}

/**
 * Resolves at most ONE playbook entry per target string (exact match first, then
 * boundary-aware raw substring match, then normalized substring), preventing a
 * prefix like `unique_err_1` from accidentally matching `unique_err_15`.
 */
function resolveUniquePlaybookMatches(
  flat: ReadonlyArray<{ sec: string; line: string; norm: string }>,
  rawTargets: readonly string[],
): Set<number> {
  const matched = new Set<number>();
  for (const rawInput of rawTargets) {
    const cleaned = cleanPlaybookMatchTarget(rawInput);
    const rawTarget = cleaned.length >= 2 ? cleaned : rawInput.trim();
    const normTarget = normalizeComparable(rawTarget);
    if (normTarget.length < 2) continue;

    // 1. Exact normalized match
    let bestIdx = flat.findIndex((item, idx) => !matched.has(idx) && item.norm === normTarget);

    // 2. Boundary-aware raw substring match (protects trailing digits/identifiers)
    if (bestIdx < 0 && rawTarget.length >= 4) {
      const escaped = rawTarget.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const boundary = new RegExp(
        `${/[a-z0-9_]$/i.test(rawTarget) ? `${escaped}(?![a-z0-9_])` : escaped}`,
        'i',
      );
      bestIdx = flat.findIndex((item, idx) => !matched.has(idx) && boundary.test(item.line));
    }

    // 3. Fallback normalized substring match (only if target does not end with a digit)
    if (bestIdx < 0 && normTarget.length >= 4 && !/\d$/.test(normTarget)) {
      bestIdx = flat.findIndex((item, idx) => !matched.has(idx) && item.norm.includes(normTarget));
    }

    if (bestIdx >= 0) matched.add(bestIdx);
  }
  return matched;
}

function normalizeRuntimeState(parsed: Partial<MemoryRuntimeState>): MemoryRuntimeState {
  const entryMeta: Record<string, MemoryEntryMeta> = {};
  if (parsed.entryMeta && typeof parsed.entryMeta === 'object' && !Array.isArray(parsed.entryMeta)) {
    for (const [k, v] of Object.entries(parsed.entryMeta)) {
      if (
        v &&
        typeof v === 'object' &&
        typeof v.createdAt === 'number' &&
        typeof v.lastTouchedAt === 'number' &&
        typeof v.hits === 'number'
      ) {
        entryMeta[k] = {
          createdAt: v.createdAt,
          lastTouchedAt: v.lastTouchedAt,
          hits: v.hits,
          ...(typeof v.subject === 'string' && v.subject.trim() ? { subject: v.subject.trim() } : {}),
        };
      }
    }
  }

  const topicCompactionChars: Record<string, number> = {};
  if (
    parsed.topicCompactionChars &&
    typeof parsed.topicCompactionChars === 'object' &&
    !Array.isArray(parsed.topicCompactionChars)
  ) {
    for (const [k, v] of Object.entries(parsed.topicCompactionChars)) {
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
        topicCompactionChars[k] = v;
      }
    }
  }

  return {
    lastReflectedMessageId:
      typeof parsed.lastReflectedMessageId === 'string' ? parsed.lastReflectedMessageId : null,
    lastReflectedAt: typeof parsed.lastReflectedAt === 'number' ? parsed.lastReflectedAt : null,
    pendingSignals: Array.isArray(parsed.pendingSignals) ? parsed.pendingSignals : [],
    recentRuns: Array.isArray(parsed.recentRuns) ? parsed.recentRuns : [],
    entryMeta,
    lastHousekeepingAt:
      typeof parsed.lastHousekeepingAt === 'number' ? parsed.lastHousekeepingAt : null,
    lastCompactedAt: typeof parsed.lastCompactedAt === 'number' ? parsed.lastCompactedAt : null,
    topicCompactionChars,
  };
}
