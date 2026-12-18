import crypto from 'node:crypto';
import type { MemoryReflectionRunView } from '@opc/shared/ipc';
import {
  formatLocalDate,
  USER_PROFILE_SECTIONS,
  type MarkdownMemoryStore,
  type MemorySignalOrigin,
  type PlaybookAuditMergeOp,
  type PlaybookAuditResult,
  type PlaybookEntryRef,
} from './markdownMemoryStore';
import {
  DAILY_ACTIVE_DAYS,
  DAY_MS,
  formatLocalDateFromMs,
  formatRuntimePlatform,
  HOUSEKEEPING_INTERVAL_MS,
  MANUAL_PLAYBOOK_AUDIT_MIN_ENTRIES,
  MAX_PLAYBOOK_ENTRIES,
  parseDailyDateMs,
  PLAYBOOK_ARCHIVE_RETENTION,
  PLAYBOOK_COLD_FLOOR_COUNT,
  SOFT_PLAYBOOK_ENTRIES,
  TOPIC_COMPACT_CHARS,
  TOPIC_COMPACT_DELTA_CHARS,
  TOPIC_DORMANT_DAYS,
  topicMetaKey,
  USER_FOCUS_EXPIRE_DAYS,
} from './memoryLifecycle';
import type { MemorySearchIndex } from './memorySearchIndex';

export interface TranscriptMessageForReflection {
  id: string;
  senderId: string;
  text: string;
  createdAt: number;
}

export interface MemoryReflectorDeps {
  store: MarkdownMemoryStore;
  index?: MemorySearchIndex;
  complete: (input: { systemPrompt: string; userPrompt: string }) => Promise<string>;
  readMessagesSince: (
    afterMessageId: string | null,
    limit?: number,
  ) => readonly TranscriptMessageForReflection[];
  /** Idle wait before reflecting incremental conversation turns (default 10 min). */
  idleMs?: number;
  /** Minimum unreflected messages required for an idle reflection (default 2). */
  idleMinMessages?: number;
  /** Reflect automatically once this many new user messages accumulate (default 8). */
  messageBatchThreshold?: number;
  /** Debounce window after a correction / failure signal (default 15s). */
  signalDebounceMs?: number;
  now?: () => number;
  platform?: string;
  onChanged?: () => void;
}

interface PlaybookReplaceOp {
  section: string;
  old: string | string[];
  next: string;
}

interface ReflectionPatch {
  userSections?: Record<string, string[]>;
  userConfirm?: string[];
  rulesRemove?: string[];
  rulesReplace?: { old: string; next: string }[];
  rulesAdd?: string[];
  playbookRemove?: string[];
  playbookReplace?: PlaybookReplaceOp[];
  playbookUpserts?: { section: string; entry: string }[];
  topicUpdates?: { slug: string; title?: string; content: string; mode?: 'append' | 'replace' }[];
  dailyNote?: string | null;
}

const DEFAULT_IDLE_MS = 10 * 60_000;
const DEFAULT_SIGNAL_DEBOUNCE_MS = 15_000;
const DEFAULT_BATCH_THRESHOLD = 8;
const DEFAULT_IDLE_MIN_MESSAGES = 2;
const REFLECTION_PLAYBOOK_LIMIT = 12;

const ORIGIN_LABEL: Record<MemorySignalOrigin, string> = {
  rework: '用户退回返工',
  steering: '中途改方向（内部调度/路线微调，切勿当成系统权限或用户长期铁律）',
  pivot: '否定当前路线并转向',
  abort: '主动中止任务',
  task_recovery: '多次试错后修复成功（提炼避坑经验）',
  task_failure: '任务失败（提炼失败教训）',
  correction: '用户直接纠偏',
};

/**
 * Single-flight background memory consolidator, post-mortem reflector, and
 * lightweight lifecycle housekeeper.
 *
 * All automatic memory mutations share `activeRun` so reflection, archival,
 * and compaction never race on `.md` files or `.state.json`.
 */
export class MemoryReflector {
  private readonly idleMs: number;
  private readonly idleMinMessages: number;
  private readonly messageBatchThreshold: number;
  private readonly signalDebounceMs: number;
  private readonly getNow: () => number;
  private readonly platform: string;

  private pendingUserMessageCount = 0;
  private batchImmediate: ReturnType<typeof setImmediate> | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private signalTimer: ReturnType<typeof setTimeout> | null = null;
  private activeRun: Promise<MemoryReflectionRunView> | null = null;
  private disposed = false;

  constructor(private readonly deps: MemoryReflectorDeps) {
    this.idleMs = deps.idleMs ?? DEFAULT_IDLE_MS;
    this.idleMinMessages = deps.idleMinMessages ?? DEFAULT_IDLE_MIN_MESSAGES;
    this.messageBatchThreshold = deps.messageBatchThreshold ?? DEFAULT_BATCH_THRESHOLD;
    this.signalDebounceMs = deps.signalDebounceMs ?? DEFAULT_SIGNAL_DEBOUNCE_MS;
    this.getNow = deps.now ?? (() => Date.now());
    this.platform = deps.platform ?? process.platform;
  }

  isReflecting(): boolean {
    return this.activeRun !== null;
  }

  noteUserMessage(): void {
    if (this.disposed) return;
    this.pendingUserMessageCount += 1;
    this.clearIdleTimer();

    if (this.pendingUserMessageCount >= this.messageBatchThreshold) {
      this.pendingUserMessageCount = 0;
      // Defer reflection off the synchronous `chat.sendMessage` call stack so
      // disk/DB reads never add latency before the user message reaches Router.
      this.clearBatchImmediate();
      this.batchImmediate = setImmediate(() => {
        this.batchImmediate = null;
        if (!this.disposed) void this.trigger('conversation');
      });
      return;
    }

    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      if (this.pendingUserMessageCount >= this.idleMinMessages) {
        this.pendingUserMessageCount = 0;
        void this.trigger('conversation');
      }
    }, this.idleMs);
    this.idleTimer.unref?.();
  }

  recordSignal(input: {
    origin: MemorySignalOrigin;
    text: string;
    threadId?: string;
    taskId?: string;
  }): void {
    if (this.disposed) return;
    const saved = this.deps.store.recordSignal(input);
    if (!saved) return;
    this.armSignalTimer();
  }

  async flushBeforeCompact(): Promise<void> {
    this.pendingUserMessageCount = 0;
    this.clearBatchImmediate();
    this.clearIdleTimer();
    try {
      await this.trigger('compact');
    } catch {
      // Compaction and reset must never fail because of background reflection.
    }
  }

  /**
   * Synchronizes reflection state when the user starts a new conversation.
   * Preserves all `memory/*.md` files on disk, flushes or discards pending signals,
   * and resets the message reflection cursor.
   */
  async resetAfterConversationClear(options: { flush: boolean }): Promise<void> {
    this.pendingUserMessageCount = 0;
    this.clearBatchImmediate();
    this.clearIdleTimer();
    this.clearSignalTimer();
    if (options.flush) {
      await this.flushBeforeCompact();
    } else {
      const pending = this.deps.store.readState().pendingSignals;
      if (pending.length > 0) {
        this.deps.store.consumeSignals(pending.map((signal) => signal.id));
      }
    }
    this.deps.store.resetReflectionCursor(this.getNow());
  }

  reflectNow(): Promise<MemoryReflectionRunView> {
    this.pendingUserMessageCount = 0;
    this.clearBatchImmediate();
    this.clearIdleTimer();
    this.clearSignalTimer();
    return this.trigger('manual');
  }

  /**
   * Startup / idle lightweight sweep sharing the exact same single-flight lock.
   * Does nothing if housekeeping ran within the last 24 hours and PLAYBOOK is within cap.
   */
  runHousekeepingIfDue(): Promise<MemoryReflectionRunView> {
    return this.trigger('conversation', { housekeepingOnly: true });
  }

  dispose(): void {
    this.disposed = true;
    this.clearBatchImmediate();
    this.clearIdleTimer();
    this.clearSignalTimer();
  }

  private clearBatchImmediate(): void {
    if (this.batchImmediate !== null) {
      clearImmediate(this.batchImmediate);
      this.batchImmediate = null;
    }
  }

  private armSignalTimer(): void {
    this.clearSignalTimer();
    this.signalTimer = setTimeout(() => {
      this.signalTimer = null;
      void this.trigger('signal');
    }, this.signalDebounceMs);
    this.signalTimer.unref?.();
  }

  private clearIdleTimer(): void {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }

  private clearSignalTimer(): void {
    if (this.signalTimer) {
      clearTimeout(this.signalTimer);
      this.signalTimer = null;
    }
  }

  private trigger(
    trigger: MemoryReflectionRunView['trigger'],
    options: { housekeepingOnly?: boolean } = {},
  ): Promise<MemoryReflectionRunView> {
    if (this.activeRun) return this.activeRun;
    const run = this.execute(trigger, options).finally(() => {
      if (this.activeRun === run) this.activeRun = null;
      if (!this.disposed && this.deps.store.readState().pendingSignals.length > 0 && !this.signalTimer) {
        this.armSignalTimer();
      }
    });
    this.activeRun = run;
    return run;
  }

  private async execute(
    trigger: MemoryReflectionRunView['trigger'],
    options: { housekeepingOnly?: boolean } = {},
  ): Promise<MemoryReflectionRunView> {
    const startedAt = this.getNow();
    const id = `reflect-${startedAt}-${crypto.randomUUID().slice(0, 6)}`;
    this.deps.store.ensureInitialized();
    const state = this.deps.store.readState();
    const signals = options.housekeepingOnly ? [] : state.pendingSignals;
    const messages = options.housekeepingOnly
      ? []
      : this.deps
          .readMessagesSince(state.lastReflectedMessageId, 40)
          .filter((m) => m.text.trim().length > 0);

    const changedSet = new Set<string>();
    const summaryParts: string[] = [];

    if (messages.length > 0 || signals.length > 0) {
      const userPrompt = this.buildIncrementalPrompt({
        messages,
        signals,
        now: startedAt,
      });

      let rawOutput: string;
      try {
        rawOutput = await this.deps.complete({
          systemPrompt: REFLECTION_SYSTEM_PROMPT,
          userPrompt,
        });
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        const run: MemoryReflectionRunView = {
          id,
          trigger,
          startedAt,
          finishedAt: this.getNow(),
          status: reason.includes('未配置') ? 'skipped' : 'failed',
          summary: reason.includes('未配置') ? '未配置默认模型，已保留待处理记录' : '记忆整理调用失败',
          changedFiles: [],
          error: reason,
        };
        this.deps.store.appendRun(run);
        return run;
      }

      const patch = parseReflectionPatch(rawOutput);
      const reason = `auto-reflect:${trigger}`;
      const applyNow = this.getNow();

      if (patch.userSections) {
        for (const [sec, items] of Object.entries(patch.userSections)) {
          if (!Array.isArray(items)) continue;
          const valid = items.filter((item): item is string => typeof item === 'string');
          if (this.deps.store.updateUserSection(sec, valid, { mode: 'replace', reason, now: applyNow })) {
            changedSet.add('USER.md');
          }
        }
      }

      if (patch.userConfirm && patch.userConfirm.length > 0) {
        this.deps.store.confirmUserEntries(patch.userConfirm, applyNow);
      }

      for (const target of patch.rulesRemove ?? []) {
        if (this.deps.store.removeRule(target, reason).ok) {
          changedSet.add('RULES.md');
        }
      }

      for (const rep of patch.rulesReplace ?? []) {
        const res = this.deps.store.addRule(rep.next, { replace: rep.old, reason });
        if (res.ok && res.changed) changedSet.add('RULES.md');
      }

      for (const rule of patch.rulesAdd ?? []) {
        const res = this.deps.store.addRule(rule, { reason });
        if (res.ok && res.changed) changedSet.add('RULES.md');
      }

      if (patch.playbookRemove && patch.playbookRemove.length > 0) {
        if (this.deps.store.removePlaybookEntries(patch.playbookRemove, reason) > 0) {
          changedSet.add('PLAYBOOK.md');
        }
      }

      for (const rep of patch.playbookReplace ?? []) {
        const res = this.deps.store.replacePlaybookEntries(
          rep.section,
          rep.old,
          rep.next,
          reason,
          applyNow,
        );
        if (res.ok && res.changed) changedSet.add('PLAYBOOK.md');
      }

      for (const item of patch.playbookUpserts ?? []) {
        const res = this.deps.store.upsertPlaybookEntry(item.section, item.entry, reason, applyNow);
        if (res.ok && res.changed) changedSet.add('PLAYBOOK.md');
      }

      for (const topic of patch.topicUpdates ?? []) {
        const written = this.deps.store.upsertTopicDoc(
          topic.slug,
          topic.title || topic.slug,
          topic.content,
          { mode: topic.mode ?? 'append', reason },
        );
        changedSet.add(written.relPath);
      }

      if (patch.dailyNote && patch.dailyNote.trim()) {
        const daily = this.deps.store.appendDailyNote(
          patch.dailyNote,
          new Date(applyNow),
          reason,
        );
        if (daily) changedSet.add(daily.relPath);
      }

      const latestMessageId = messages.at(-1)?.id ?? null;
      this.deps.store.consumeSignals(signals.map((s) => s.id));
      this.deps.store.updateReflectionCursor(latestMessageId, applyNow);
    }

    // Run lightweight single-flight housekeeping (0-LLM TTL sweep + on-demand 4D playbook audit & compaction).
    const hk = await this.runHousekeepingStep({
      force: trigger === 'manual',
      isManual: trigger === 'manual',
      now: this.getNow(),
    });
    for (const file of hk.changedFiles) changedSet.add(file);
    if (hk.notes.length > 0) summaryParts.push(...hk.notes);

    const changedFiles = [...changedSet];
    if (messages.length === 0 && signals.length === 0 && changedFiles.length === 0) {
      const skipped: MemoryReflectionRunView = {
        id,
        trigger,
        startedAt,
        finishedAt: this.getNow(),
        status: 'skipped',
        summary: '没有新增对话、待处理纠偏信号或待清理过期记忆',
        changedFiles: [],
      };
      if (trigger === 'manual') this.deps.store.appendRun(skipped);
      return skipped;
    }

    const baseSummary =
      changedFiles.length > 0
        ? `更新了 ${changedFiles.join('、')}`
        : '已检查增量上下文，无需改写现有记忆';
    const summary =
      summaryParts.length > 0
        ? `${baseSummary}（${summaryParts.join('；')}）`
        : baseSummary;

    const run: MemoryReflectionRunView = {
      id,
      trigger,
      startedAt,
      finishedAt: this.getNow(),
      status: 'done',
      summary,
      changedFiles,
    };
    if (!options.housekeepingOnly || changedFiles.length > 0) {
      this.deps.store.appendRun(run);
    }
    if (changedFiles.length > 0) this.deps.onChanged?.();
    return run;
  }

  private buildIncrementalPrompt(input: {
    messages: readonly TranscriptMessageForReflection[];
    signals: readonly { origin: MemorySignalOrigin; text: string; createdAt: number }[];
    now: number;
  }): string {
    const today = formatLocalDate(new Date(input.now));
    const platform = formatRuntimePlatform(this.platform);
    const rulesDoc = this.deps.store.readDoc('RULES.md').content;
    const ruleCount = this.deps.store.listRules().length;
    const userAnnotated = this.renderAnnotatedUserDoc(input.now);

    const queryText = [
      ...input.signals.map((s) => s.text),
      ...input.messages.map((m) => m.text.slice(0, 300)),
    ].join(' ');

    const playbookSections = this.deps.store.listPlaybookSections();
    const totalPlaybook = this.deps.store.countPlaybookEntries();
    const relevantPlaybook = this.deps.index
      ? this.deps.index.selectRelevantPlaybookForReflection(
          queryText,
          REFLECTION_PLAYBOOK_LIMIT,
          input.now,
        )
      : this.deps.store
          .listPlaybookEntriesWithMeta(input.now)
          .sort((a, b) => b.meta.lastTouchedAt - a.meta.lastTouchedAt)
          .slice(0, REFLECTION_PLAYBOOK_LIMIT)
          .map((item) => ({
            section: item.section,
            entry: item.entry,
            hits: item.meta.hits,
            lastTouchedAt: item.meta.lastTouchedAt,
          }));

    const topicNames = this.deps.store
      .listTopicSummaries()
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 20)
      .map((doc) => `${doc.relPath} (${doc.title})`);

    const parts: string[] = [
      `今天日期：${today} · 当前实时系统平台：${platform}`,
      '',
      '### 现有 USER.md（带各条最后更新天数，仅供参考，请主动更新过时状态）',
      userAnnotated,
      '',
      `### 现有 RULES.md（当前 ${ruleCount}/20 条${ruleCount >= 18 ? '，已接近上限，优先用 rulesReplace 合并同义条目' : ''}）`,
      rulesDoc.trim(),
      '',
      `### 现有 PLAYBOOK.md（共 ${totalPlaybook} 条，活跃上限 ${MAX_PLAYBOOK_ENTRIES} 条）`,
      `已有场景目录：${playbookSections.length > 0 ? playbookSections.join('、') : '（暂无）'}`,
      relevantPlaybook.length > 0
        ? [
            `与本次上下文最相关的避坑条目（共展示 ${relevantPlaybook.length} 条，更新或合并请用 playbookReplace/playbookRemove）：`,
            ...relevantPlaybook.map((item) => {
              const ageDays = Math.max(0, Math.floor((input.now - item.lastTouchedAt) / DAY_MS));
              return `- [${item.section}] ${item.entry} <!-- ${ageDays}天前更新，命中${item.hits}次 -->`;
            }),
          ].join('\n')
        : '（暂无相关避坑条目）',
      '',
      '### 现有专题目录 (topics/，按最近活跃排序)',
      topicNames.length > 0 ? topicNames.join('、') : '（暂无）',
    ];

    if (input.signals.length > 0) {
      parts.push(
        '',
        '### 新增纠偏与复盘信号（高优先级，仔细提炼规则或避坑经验）',
        ...input.signals.map(
          (s) => `- [${ORIGIN_LABEL[s.origin] ?? s.origin}] ${s.text}`,
        ),
      );
    }

    if (input.messages.length > 0) {
      parts.push(
        '',
        '### 新增对话记录',
        ...input.messages.map((m) => {
          const day = Number.isFinite(m.createdAt) ? `[${formatLocalDateFromMs(m.createdAt)}] ` : '';
          return `${day}${m.senderId === 'user' ? '用户' : '助手'}：${m.text.slice(0, 800)}`;
        }),
      );
    }

    return parts.join('\n');
  }

  private renderAnnotatedUserDoc(now: number): string {
    const entries = this.deps.store.listUserEntriesWithMeta(now);
    const grouped = new Map<string, string[]>();
    for (const sec of USER_PROFILE_SECTIONS) grouped.set(sec, []);
    for (const item of entries) {
      const ageDays = Math.max(0, Math.floor((now - item.meta.lastTouchedAt) / DAY_MS));
      grouped.get(item.section)?.push(`- ${item.text} <!-- ${ageDays}天前更新 -->`);
    }
    const blocks: string[] = [];
    for (const sec of USER_PROFILE_SECTIONS) {
      const lines = grouped.get(sec) ?? [];
      blocks.push(`## ${sec}\n${lines.length > 0 ? lines.join('\n') : '（空）'}`);
    }
    return blocks.join('\n\n');
  }

  /**
   * Single-flight housekeeping:
   * - Step A (0 LLM): expires >30d `近期关注`, archives >30d `daily/`, >90d dormant `topics/`,
   *   and cold `PLAYBOOK` entries (`R < 0.25` when count > 30).
   * - Step B (on-demand LLM + deterministic fallback): runs ID-addressed 4D quality audit on
   *   `PLAYBOOK` (>= 40 entries automatically, or >= 10 on manual trigger) and enforces hard cap
   *   of 60; compacts oversized `topics/` (> 4000 chars with >= 1500 growth).
   */
  private async runHousekeepingStep(options: {
    force: boolean;
    isManual?: boolean;
    now: number;
  }): Promise<{ changedFiles: string[]; notes: string[] }> {
    const { force, isManual = false, now } = options;
    const state = this.deps.store.readState();
    const playbookCountBefore = this.deps.store.countPlaybookEntries();
    const sweepDue =
      force ||
      state.lastHousekeepingAt === null ||
      now - state.lastHousekeepingAt >= HOUSEKEEPING_INTERVAL_MS ||
      playbookCountBefore > MAX_PLAYBOOK_ENTRIES;

    const changedFiles = new Set<string>();
    const notes: string[] = [];

    if (sweepDue) {
      // 0. Strip any leaked prompt boilerplate prefixes (e.g. `合并后的精炼避坑：`) from existing PLAYBOOK entries
      const cleanedPrefixes = this.deps.store.stripPlaybookMetaPrefixes(
        'housekeeping:playbook-clean-prefix',
        now,
      );
      if (cleanedPrefixes > 0) {
        changedFiles.add('PLAYBOOK.md');
        notes.push(`清理 ${cleanedPrefixes} 条避坑冗余前缀`);
      }

      // 1. Archive expired USER.md#近期关注 (> 30 days untouched)
      const expiredFocus = this.deps.store
        .listUserEntriesWithMeta(now)
        .filter(
          (item) =>
            item.section === '近期关注' &&
            (now - item.meta.lastTouchedAt) / DAY_MS >= USER_FOCUS_EXPIRE_DAYS,
        );
      if (expiredFocus.length > 0) {
        const archived = this.deps.store.archiveUserEntries(
          expiredFocus.map((e) => ({ section: e.section, text: e.text })),
          'housekeeping:user-focus-expire',
          now,
        );
        if (archived > 0) {
          changedFiles.add('USER.md');
          changedFiles.add('archive/USER-expired.md');
          notes.push(`归档 ${archived} 条过期近期关注`);
        }
      }

      // 2. Archive daily/*.md older than 30 days (lossless move to archive/daily/)
      const activeDocs = this.deps.store.listDocFiles({ includeArchive: false });
      let archivedDailyCount = 0;
      for (const doc of activeDocs) {
        if (doc.category !== 'daily') continue;
        const dateMs = parseDailyDateMs(doc.relPath);
        if (dateMs === null) continue;
        if ((now - dateMs) / DAY_MS > DAILY_ACTIVE_DAYS) {
          const moved = this.deps.store.archiveDoc(doc.relPath, 'housekeeping:daily-archive');
          if (moved) {
            archivedDailyCount += 1;
            changedFiles.add(moved);
          }
        }
      }
      if (archivedDailyCount > 0) {
        notes.push(`归档 ${archivedDailyCount} 篇超 30 天日志`);
      }

      // 3. Archive dormant topics/*.md (> 90 days untouched and 0 hits)
      const freshState = this.deps.store.readState();
      let archivedTopicCount = 0;
      for (const doc of activeDocs) {
        if (doc.category !== 'topic') continue;
        const meta = freshState.entryMeta[topicMetaKey(doc.relPath)];
        const hits = meta?.hits ?? 0;
        const lastActive = Math.max(meta?.lastTouchedAt ?? 0, doc.mtimeMs);
        if (hits === 0 && (now - lastActive) / DAY_MS >= TOPIC_DORMANT_DAYS) {
          const moved = this.deps.store.archiveDoc(doc.relPath, 'housekeeping:topic-dormant');
          if (moved) {
            archivedTopicCount += 1;
            changedFiles.add(moved);
          }
        }
      }
      if (archivedTopicCount > 0) {
        notes.push(`归档 ${archivedTopicCount} 篇沉睡专题`);
      }

      // 4. Archive cold PLAYBOOK entries (R < 0.25) while keeping at least PLAYBOOK_COLD_FLOOR_COUNT
      const pbEntries = this.deps.store.listPlaybookEntriesWithMeta(now);
      if (pbEntries.length > PLAYBOOK_COLD_FLOOR_COUNT) {
        const cold = pbEntries
          .filter((item) => item.retention < PLAYBOOK_ARCHIVE_RETENTION)
          .sort((a, b) => a.retention - b.retention || a.meta.lastTouchedAt - b.meta.lastTouchedAt);
        const maxCanArchive = Math.max(0, pbEntries.length - PLAYBOOK_COLD_FLOOR_COUNT);
        const toArchive = cold.slice(0, maxCanArchive);
        if (toArchive.length > 0) {
          const archived = this.deps.store.archivePlaybookEntries(
            toArchive.map((e) => ({ section: e.section, entry: e.entry })),
            'housekeeping:playbook-cold',
            now,
          );
          if (archived > 0) {
            changedFiles.add('PLAYBOOK.md');
            changedFiles.add('archive/PLAYBOOK.md');
            notes.push(`归档 ${archived} 条冷门避坑`);
          }
        }
      }

      this.deps.store.updateHousekeepingState({ lastHousekeepingAt: now });
    }

    // Step B: On-demand LLM 4D quality audit for PLAYBOOK (>= 40 auto / >= 10 manual)
    // and compaction for oversized topics (> 4000 chars)
    const afterSweepState = this.deps.store.readState();
    const currentPlaybookCount = this.deps.store.countPlaybookEntries();
    const playbookAuditMin = isManual ? MANUAL_PLAYBOOK_AUDIT_MIN_ENTRIES : SOFT_PLAYBOOK_ENTRIES;
    const shouldAuditPlaybook = currentPlaybookCount >= playbookAuditMin;
    const oversizedTopics = this.findOversizedTopics(afterSweepState.topicCompactionChars);
    const compactAllowedByTime =
      force ||
      currentPlaybookCount > MAX_PLAYBOOK_ENTRIES ||
      afterSweepState.lastCompactedAt === null ||
      now - afterSweepState.lastCompactedAt >= HOUSEKEEPING_INTERVAL_MS;

    if (compactAllowedByTime && (shouldAuditPlaybook || oversizedTopics.length > 0)) {
      let ranCompact = false;

      if (shouldAuditPlaybook) {
        ranCompact = true;
        const audit = await this.compactPlaybookWithLlm(now, playbookAuditMin);
        if (audit.changed) {
          changedFiles.add('PLAYBOOK.md');
          if (audit.archivedCount > 0) changedFiles.add('archive/PLAYBOOK.md');
          const details: string[] = [];
          if (audit.mergedGroups > 0) details.push(`合并 ${audit.mergedGroups} 组`);
          if (audit.archivedCount > 0) details.push(`归档 ${audit.archivedCount} 条过时/一次性`);
          if (audit.removedCount > 0) details.push(`清理 ${audit.removedCount} 条冗余`);
          notes.push(
            `避坑 ${audit.beforeCount} → ${audit.afterCount} 条${details.length > 0 ? `：${details.join('、')}` : ''}`,
          );
        }
      }

      // Deterministic hard-cap enforcement (works even if LLM is unconfigured or fails)
      const postMergeEntries = this.deps.store.listPlaybookEntriesWithMeta(now);
      if (postMergeEntries.length > MAX_PLAYBOOK_ENTRIES) {
        ranCompact = true;
        const overflowCount = postMergeEntries.length - MAX_PLAYBOOK_ENTRIES;
        const coldest = [...postMergeEntries]
          .sort((a, b) => a.retention - b.retention || a.meta.lastTouchedAt - b.meta.lastTouchedAt)
          .slice(0, overflowCount);
        const archived = this.deps.store.archivePlaybookEntries(
          coldest.map((e) => ({ section: e.section, entry: e.entry })),
          'housekeeping:playbook-cap',
          now,
        );
        if (archived > 0) {
          changedFiles.add('PLAYBOOK.md');
          changedFiles.add('archive/PLAYBOOK.md');
          notes.push(`超限归档 ${archived} 条低频避坑`);
        }
      }

      // Compact at most 2 oversized topics per housekeeping pass to keep latency bounded.
      for (const relPath of oversizedTopics.slice(0, 2)) {
        ranCompact = true;
        const compactedChars = await this.compactTopicWithLlm(relPath, now);
        if (compactedChars !== null) {
          changedFiles.add(relPath);
          this.deps.store.updateHousekeepingState({
            topicCompactionChars: { [relPath]: compactedChars },
          });
          notes.push(`精简超长专题 ${relPath}`);
        }
      }

      if (ranCompact) {
        this.deps.store.updateHousekeepingState({ lastCompactedAt: now });
      }
    }

    return { changedFiles: [...changedFiles], notes };
  }

  private findOversizedTopics(baselines: Readonly<Record<string, number>>): string[] {
    const candidates: string[] = [];
    for (const summary of this.deps.store.listTopicSummaries()) {
      const detail = this.deps.store.readDoc(summary.relPath);
      if (detail.content.length <= TOPIC_COMPACT_CHARS) continue;
      const baseline = baselines[summary.relPath];
      if (baseline === undefined || detail.content.length - baseline >= TOPIC_COMPACT_DELTA_CHARS) {
        candidates.push(summary.relPath);
      }
    }
    return candidates;
  }

  private async compactPlaybookWithLlm(
    now: number,
    minEntries = SOFT_PLAYBOOK_ENTRIES,
  ): Promise<PlaybookAuditResult> {
    const entries = this.deps.store.listPlaybookEntriesWithMeta(now);
    const emptyResult: PlaybookAuditResult = {
      beforeCount: entries.length,
      afterCount: entries.length,
      mergedGroups: 0,
      mergedSourceCount: 0,
      archivedCount: 0,
      removedCount: 0,
      changed: false,
    };
    if (entries.length < minEntries) return emptyResult;

    const rules = this.deps.store.listRules();
    const platform = formatRuntimePlatform(this.platform);
    const lines = entries.map((item, idx) => {
      const ageDays = Math.max(0, Math.floor((now - item.meta.lastTouchedAt) / DAY_MS));
      return `#${idx + 1} [${item.section}] ${item.entry} (${ageDays}天前更新，命中${item.meta.hits}次)`;
    });

    let rawOutput: string;
    try {
      rawOutput = await this.deps.complete({
        systemPrompt: PLAYBOOK_COMPACT_SYSTEM_PROMPT,
        userPrompt: [
          `今天日期：${formatLocalDateFromMs(now)} · 当前实时系统平台：${platform}`,
          '',
          '### 现有 RULES.md 长期铁律（已被铁律覆盖的重复避坑可放入 removeIds）',
          rules.length > 0 ? rules.map((r) => `- ${r}`).join('\n') : '（暂无）',
          '',
          `### 当前 PLAYBOOK.md（共 ${entries.length} 条；活跃硬上限 ${MAX_PLAYBOOK_ENTRIES} 条，健康活跃区间通常 20~40 条，严禁凑数，宁缺毋滥）`,
          ...lines,
        ].join('\n'),
      });
    } catch {
      return emptyResult;
    }

    const auditPatch = parsePlaybookAuditPatch(rawOutput);
    const hasIdOps =
      auditPatch.merges.length > 0 ||
      auditPatch.archiveIds.length > 0 ||
      auditPatch.removeIds.length > 0;

    if (hasIdOps) {
      const byId = (id: number): PlaybookEntryRef | null => {
        if (!Number.isInteger(id) || id < 1 || id > entries.length) return null;
        const item = entries[id - 1]!;
        return { section: item.section, entry: item.entry };
      };

      const merges: PlaybookAuditMergeOp[] = [];
      for (const op of auditPatch.merges) {
        const seen = new Set<number>();
        const sources: PlaybookEntryRef[] = [];
        for (const id of op.ids) {
          if (seen.has(id)) continue;
          const ref = byId(id);
          if (ref) {
            seen.add(id);
            sources.push(ref);
          }
        }
        if (sources.length > 0) {
          merges.push({ section: op.section, sources, next: op.next });
        }
      }

      const archive = auditPatch.archiveIds
        .map(byId)
        .filter((ref): ref is PlaybookEntryRef => ref !== null);
      const remove = auditPatch.removeIds
        .map(byId)
        .filter((ref): ref is PlaybookEntryRef => ref !== null);

      return this.deps.store.applyPlaybookAuditPlan(
        { merges, archive, remove },
        'housekeeping:playbook-audit',
        now,
      );
    }

    // Legacy fallback: only used if a model ignores the ID schema and emits text-based ops.
    const legacy = parseReflectionPatch(rawOutput);
    let removedCount = 0;
    let mergedGroups = 0;
    if (legacy.playbookRemove && legacy.playbookRemove.length > 0) {
      removedCount = this.deps.store.removePlaybookEntries(
        legacy.playbookRemove,
        'housekeeping:playbook-compact',
      );
    }
    for (const rep of legacy.playbookReplace ?? []) {
      const res = this.deps.store.replacePlaybookEntries(
        rep.section,
        rep.old,
        rep.next,
        'housekeeping:playbook-compact',
        now,
      );
      if (res.ok && res.changed) mergedGroups += 1;
    }
    const afterCount = this.deps.store.countPlaybookEntries();
    return {
      beforeCount: entries.length,
      afterCount,
      mergedGroups,
      mergedSourceCount: mergedGroups,
      archivedCount: 0,
      removedCount,
      changed: removedCount > 0 || mergedGroups > 0,
    };
  }

  private async compactTopicWithLlm(relPath: string, now: number): Promise<number | null> {
    const doc = this.deps.store.readDoc(relPath);
    if (doc.content.length <= TOPIC_COMPACT_CHARS) return null;

    let rawOutput: string;
    try {
      rawOutput = await this.deps.complete({
        systemPrompt: TOPIC_COMPACT_SYSTEM_PROMPT,
        userPrompt: `今天日期：${formatLocalDateFromMs(now)}\n文档路径：${relPath}\n\n${doc.content}`,
      });
    } catch {
      return null;
    }

    const cleaned = stripMarkdownFence(rawOutput).trim();
    if (!cleaned || cleaned.length < 80 || cleaned.length >= doc.content.length) {
      return null;
    }
    const saved = this.deps.store.writeDoc(relPath, cleaned, {
      reason: 'housekeeping:topic-compact',
      now,
    });
    return saved.content.length;
  }
}

const REFLECTION_SYSTEM_PROMPT = [
  '你是用户的个人长期记忆整理器。你会看到：',
  '1) 当前已经存在于本地的四类记忆（USER.md、RULES.md、相关 PLAYBOOK.md 片段、topics/ 目录）',
  '2) 新增对话片段与用户纠偏/返工/任务复盘信号。',
  '',
  '请输出一个 **严格 JSON 对象**（可空字段直接省略），把真正长期有效或可复用避坑的知识合并更新到现有文件里，**严禁重复造近义词条目**：',
  '',
  '```json',
  '{',
  '  "userSections": {',
  `    "// 只包含需要更新的小节（可选值: ${USER_PROFILE_SECTIONS.join(' / ')}）；提供该小节整合去重后的完整列表": []`,
  '  },',
  '  "userConfirm": ["本次对话再次印证但无需改字的现有 USER.md 条目原文或关键词（用于刷新鲜度）"],',
  '  "rulesRemove": ["确实过时或被用户推翻的旧铁律原文或子串"],',
  '  "rulesReplace": [{ "old": "旧铁律", "next": "替换后的更准确铁律" }],',
  '  "rulesAdd": ["仅限用户明确要求且跨任务必守的硬规则（总数<=20）"],',
  '  "playbookRemove": ["已被证伪、环境修复或完全过时的旧避坑条目原文或子串"],',
  '  "playbookReplace": [',
  '    { "section": "场景分类", "old": ["旧条目1", "旧条目2"], "next": "避免：具体错误或踩坑原因 → 正确做法：具体可执行解法" }',
  '  ],',
  '  "playbookUpserts": [',
  '    { "section": "优先复用已有场景分类(如 Windows PowerShell / 前端UI)", "entry": "避免：具体错误或踩坑原因 → 正确做法：具体可执行解法" }',
  '  ],',
  '  "topicUpdates": [',
  '    { "slug": "英文或中文短名", "title": "专题标题", "content": "- 长期有效的项目架构/联系人/术语事实", "mode": "append" }',
  '  ],',
  '  "dailyNote": "仅用一句话概括今天完成的关键推进或重要决定；若无重要进展可省略"',
  '}',
  '```',
  '',
  '核心原则与禁止项（违反会导致记忆污染或过期）：',
  '- **相对时间绝对化**：写入 USER.md / topics/ / PLAYBOOK.md 时，严禁留“昨天/今天/本周/下周/最近刚”等模糊相对词，请结合“今天日期”改写为具体月份或日期（如“2026-12 推进记忆系统优化”）。',
  '- **状态变化即覆盖**：若对话表明用户已结束某项近期关注、更换了仓库/工具/系统或改变偏好，必须在 `userSections` 中移除/替换旧条，严禁新旧状态并存。',
  '- **不要重复造避坑**：优先复用已有 `## 场景` 名；若新经验与下方展示的已有避坑高度相似或能修正旧避坑，优先使用 `playbookReplace` 合并改写而非 `playbookUpserts` 叠加。条目正文直接写「避免：... → 正确做法：...」，严禁添加「合并后的精炼避坑：」「修正后的避坑：」等说明性前缀。',
  '- 不要把「助手刚执行了某次任务」「某条指令跑通了」当成铁律或避坑；一次性的寒暄、临时状态也不要进 USER.md/RULES.md。',
  '- 严禁把助手/Router 自己猜测的运行时/沙箱/权限/授权弹窗/附件路径结论（如“bash 被硬禁用”“用户端看不到授权弹窗”“附件只传 D 盘路径”）写入 RULES.md 或 USER.md。RULES.md 只记录用户亲口明确要求的跨任务行为/输出规范（称呼、语气、排版标准等），绝不记录内部 steer_line 改道话术或单次环境排查猜想。',
  '- 若现有 RULES.md 或 USER.md 中出现已被后续工具进展推翻的过时环境/权限限制条目，应主动通过 `rulesRemove` / `userSections` 清理。',
  '- 不要把泛泛而谈的空话（如"应当仔细检查需求"）写进 PLAYBOOK.md；避坑条必须指出**具体报错/环境/行为原因 + 明确替代做法**。',
  '- 若 USER.md 中某一小节需要补充信息，必须在 `userSections[sectionName]` 返回**合并旧条目+新信息并去重精简后的整节条目数组**。未变化的节不要输出。',
  '- 如果没有值得长期记住的变化，返回 `{}`。只输出 JSON，不要输出任何额外解释。',
].join('\n');

const PLAYBOOK_COMPACT_SYSTEM_PROMPT = [
  '你是避坑手册（PLAYBOOK.md）的四维质量审计与精简整理器。',
  '核心原则：**60 条是硬红线而不是目标配额，严禁为了凑数保留低价值条目，宁缺毋滥**。活跃手册应只保留高复用、跨任务仍可能再踩的实战避坑。',
  '',
  '请逐条审查输入的编号列表（`#1`, `#2`, ...），严格区分以下 4 种裁决并只输出严格 JSON（全部高质量且无需改动时返回 `{}`）：',
  '```json',
  '{',
  '  "merges": [',
  '    { "section": "统一后的场景名", "ids": [4, 19], "next": "避免：具体错误或踩坑原因 → 正确做法：明确可执行解法" }',
  '  ],',
  '  "archiveIds": [7, 23],',
  '  "removeIds": [12, 31]',
  '}',
  '```',
  '',
  '裁决标准：',
  '1. **合并 (`merges`)**：同根因、同工具或散落在不同分类（例如 `执行经验` 与具体技术场景）的重复/碎片条目，合并为 1 条结构清晰、保留关键报错与正确做法的精炼条目（`ids` 填 2 个及以上编号）。',
  '2. **无损归档 (`archiveIds`)**：移入 `archive/PLAYBOOK.md`（搜索勾「含归档」仍可找回，放心清理）：',
  '   - 一次性特定任务排查（绑死某个临时文件名、某次特定 PR/Commit、偶发网络波动或单次接口限流）；',
  '   - 已随项目架构/版本演进明显过时的旧环境坑或旧方案坑；',
  '   - 长期未再命中（0 命中）且跨任务复现概率极低的过窄经验。',
  '3. **直接删除 (`removeIds`)**：',
  '   - 空泛套话（如「修改前先仔细检查需求」「注意保持代码整洁」等无具体触发条件与替代做法的废话）；',
  '   - 与其他条目完全重复、无需再合并的纯冗余项；',
  '   - 已被 `RULES.md` 长期铁律完整覆盖的规范；',
  '   - 明显错误或已被后续进展证伪的旧猜想。',
  '4. **保留（不出现在上述任何字段中）**：具体、可跨任务反复复用、有明确错误信号与可执行替代方案的高价值避坑。',
  '',
  '严格要求：所有 `ids` / `archiveIds` / `removeIds` 必须使用输入列表中的正整数编号；`merges[].next` 直接写「避免：... → 正确做法：...」，严禁加「合并后的精炼避坑：」「整理后的避坑：」等说明性前缀；严禁编造输入中不存在的新经验；只输出 JSON，不要输出任何额外解释。',
].join('\n');

const TOPIC_COMPACT_SYSTEM_PROMPT = [
  '你是专题笔记精简整理器。请将这份超长 Markdown 专题去重并整理结构：',
  '- 保留 H1 标题和所有关键架构事实、路径、配置、最终决定与具体命令；',
  '- 消除因多次追加产生的重复条和已被后续结论推翻的过时流水账；',
  '- 禁止泛化成空洞总结，禁止编造原文没有的事实；',
  '- 直接输出整理后的完整 Markdown 正文（以 `# ` 开头），不要输出额外解释。',
].join('\n');

export const MEMORY_REFLECTION_SYSTEM_PROMPT = REFLECTION_SYSTEM_PROMPT;

export function parseReflectionPatch(raw: string): ReflectionPatch {
  const trimmed = raw.trim();
  if (!trimmed) return {};
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced ? fenced[1]!.trim() : extractFirstJsonObject(trimmed);
  if (!candidate) return {};

  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate);
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};

  const obj = parsed as Record<string, unknown>;
  const patch: ReflectionPatch = {};

  if (obj.userSections && typeof obj.userSections === 'object' && !Array.isArray(obj.userSections)) {
    const validSections: Record<string, string[]> = {};
    for (const [k, v] of Object.entries(obj.userSections as Record<string, unknown>)) {
      if (k.startsWith('//')) continue;
      if (Array.isArray(v)) {
        validSections[k] = v.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
      }
    }
    if (Object.keys(validSections).length > 0) patch.userSections = validSections;
  }

  if (Array.isArray(obj.userConfirm)) {
    patch.userConfirm = obj.userConfirm.filter(
      (v): v is string => typeof v === 'string' && v.trim().length > 0,
    );
  }

  if (Array.isArray(obj.rulesRemove)) {
    patch.rulesRemove = obj.rulesRemove.filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
  }
  if (Array.isArray(obj.rulesReplace)) {
    patch.rulesReplace = obj.rulesReplace.filter(
      (v): v is { old: string; next: string } =>
        Boolean(v) &&
        typeof v === 'object' &&
        typeof (v as Record<string, unknown>).old === 'string' &&
        typeof (v as Record<string, unknown>).next === 'string',
    );
  }
  if (Array.isArray(obj.rulesAdd)) {
    patch.rulesAdd = obj.rulesAdd.filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
  }
  if (Array.isArray(obj.playbookRemove)) {
    patch.playbookRemove = obj.playbookRemove.filter(
      (v): v is string => typeof v === 'string' && v.trim().length > 0,
    );
  }
  if (Array.isArray(obj.playbookReplace)) {
    const validReplaces: PlaybookReplaceOp[] = [];
    for (const entry of obj.playbookReplace) {
      if (!entry || typeof entry !== 'object') continue;
      const rec = entry as Record<string, unknown>;
      if (typeof rec.section !== 'string' || typeof rec.next !== 'string' || !rec.next.trim()) continue;
      if (typeof rec.old === 'string' && rec.old.trim()) {
        validReplaces.push({ section: rec.section, old: rec.old, next: rec.next });
      } else if (Array.isArray(rec.old)) {
        const olds = rec.old.filter((s): s is string => typeof s === 'string' && s.trim().length > 0);
        if (olds.length > 0) {
          validReplaces.push({ section: rec.section, old: olds, next: rec.next });
        }
      }
    }
    if (validReplaces.length > 0) patch.playbookReplace = validReplaces;
  }
  if (Array.isArray(obj.playbookUpserts)) {
    patch.playbookUpserts = obj.playbookUpserts.filter(
      (v): v is { section: string; entry: string } =>
        Boolean(v) &&
        typeof v === 'object' &&
        typeof (v as Record<string, unknown>).section === 'string' &&
        typeof (v as Record<string, unknown>).entry === 'string',
    );
  }
  if (Array.isArray(obj.topicUpdates)) {
    patch.topicUpdates = obj.topicUpdates.filter(
      (v): v is { slug: string; title?: string; content: string; mode?: 'append' | 'replace' } =>
        Boolean(v) &&
        typeof v === 'object' &&
        typeof (v as Record<string, unknown>).slug === 'string' &&
        typeof (v as Record<string, unknown>).content === 'string',
    );
  }
  if (typeof obj.dailyNote === 'string' && obj.dailyNote.trim()) {
    patch.dailyNote = obj.dailyNote.trim();
  }

  return patch;
}

interface PlaybookAuditPatch {
  merges: Array<{ section: string; ids: number[]; next: string }>;
  archiveIds: number[];
  removeIds: number[];
}

function parsePositiveIntId(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw > 0) return raw;
  if (typeof raw === 'string') {
    const match = /^#?(\d+)$/.exec(raw.trim());
    if (match) {
      const value = Number(match[1]);
      if (Number.isInteger(value) && value > 0) return value;
    }
  }
  return null;
}

function parseIdList(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<number>();
  const ids: number[] = [];
  for (const item of raw) {
    const id = parsePositiveIntId(item);
    if (id !== null && !seen.has(id)) {
      seen.add(id);
      ids.push(id);
    }
  }
  return ids;
}

export function parsePlaybookAuditPatch(raw: string): PlaybookAuditPatch {
  const empty: PlaybookAuditPatch = { merges: [], archiveIds: [], removeIds: [] };
  const trimmed = raw.trim();
  if (!trimmed) return empty;
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced ? fenced[1]!.trim() : extractFirstJsonObject(trimmed);
  if (!candidate) return empty;

  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate);
  } catch {
    return empty;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return empty;

  const obj = parsed as Record<string, unknown>;
  const merges: Array<{ section: string; ids: number[]; next: string }> = [];
  if (Array.isArray(obj.merges)) {
    for (const entry of obj.merges) {
      if (!entry || typeof entry !== 'object') continue;
      const rec = entry as Record<string, unknown>;
      const ids = parseIdList(rec.ids);
      const next = typeof rec.next === 'string' ? rec.next.trim() : '';
      const section = typeof rec.section === 'string' ? rec.section.trim() : '';
      if (ids.length > 0 && next) {
        merges.push({ section, ids, next });
      }
    }
  }

  return {
    merges,
    archiveIds: parseIdList(obj.archiveIds),
    removeIds: parseIdList(obj.removeIds),
  };
}

function extractFirstJsonObject(text: string): string | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  return text.slice(start, end + 1);
}

function stripMarkdownFence(raw: string): string {
  const trimmed = raw.trim();
  const fenced = /^```(?:markdown|md)?\s*([\s\S]*?)```$/i.exec(trimmed);
  return fenced ? fenced[1]! : trimmed;
}
