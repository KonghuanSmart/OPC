import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MarkdownMemoryStore, MAX_PLAYBOOK_ENTRIES } from './markdownMemoryStore';
import { DAY_MS } from './memoryLifecycle';
import {
  MemoryReflector,
  parsePlaybookAuditPatch,
  parseReflectionPatch,
  type TranscriptMessageForReflection,
} from './memoryReflector';
import { MemorySearchIndex } from './memorySearchIndex';

describe('MemoryReflector', () => {
  let rootDir: string;
  let store: MarkdownMemoryStore;
  let messages: TranscriptMessageForReflection[];

  beforeEach(() => {
    rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opc-reflector-'));
    store = new MarkdownMemoryStore(rootDir);
    store.ensureInitialized();
    messages = [];
  });

  afterEach(() => {
    fs.rmSync(rootDir, { recursive: true, force: true });
  });

  it('applies whole-document JSON patches, advances cursor, consumes signals, and writes snapshots', async () => {
    messages.push(
      { id: 'm1', senderId: 'user', text: '我平时主要在 Windows 上用 pnpm 开发', createdAt: 1 },
      { id: 'm2', senderId: 'router', text: '明白，已记住你的开发环境。', createdAt: 2 },
    );

    const reflector = new MemoryReflector({
      store,
      readMessagesSince: (afterId) => {
        if (!afterId) return messages;
        const idx = messages.findIndex((m) => m.id === afterId);
        return idx >= 0 ? messages.slice(idx + 1) : messages;
      },
      complete: async ({ userPrompt }) => {
        // Prompt includes existing files + signals + incremental messages
        expect(userPrompt).toContain('现有 USER.md');
        expect(userPrompt).toContain('用户退回返工');
        return JSON.stringify({
          userSections: {
            工作与本地环境: ['Windows + PowerShell 环境，包管理器使用 pnpm'],
          },
          rulesAdd: ['所有回复先给结论，不写客套废话'],
          playbookUpserts: [
            { section: '数据可视化', entry: '避免：图表遗漏坐标轴单位 → 正确做法：所有图表必须在轴标题标注单位' },
          ],
          topicUpdates: [
            { slug: 'opc-workbench', title: 'OPC 工作台', content: '- 使用 Electron + React 19 + Markdown-First 记忆体系', mode: 'append' },
          ],
          dailyNote: '确定了基于本地 Markdown 的全新记忆工作台方案',
        });
      },
    });

    reflector.recordSignal({
      origin: 'rework',
      text: '图表要标上单位，以后都一样',
      threadId: 'th-1',
    });

    const run = await reflector.reflectNow();
    expect(run.status).toBe('done');
    expect(run.changedFiles).toContain('USER.md');
    expect(run.changedFiles).toContain('RULES.md');
    expect(run.changedFiles).toContain('PLAYBOOK.md');
    expect(run.changedFiles).toContain('topics/opc-workbench.md');

    expect(store.readDoc('USER.md').content).toContain('Windows + PowerShell 环境');
    expect(store.listRules()).toEqual(['所有回复先给结论，不写客套废话']);
    expect(store.readDoc('PLAYBOOK.md').content).toContain('数据可视化');
    expect(store.readState().lastReflectedMessageId).toBe('m2');
    expect(store.readState().pendingSignals).toHaveLength(0);
    expect(store.listSnapshots().length).toBeGreaterThanOrEqual(3);

    // Second manual run with no new messages or signals skips gracefully
    const skipped = await reflector.reflectNow();
    expect(skipped.status).toBe('skipped');
    reflector.dispose();
  });

  it('triggers debounced reflection automatically on failure/recovery signals and batch messages', async () => {
    vi.useFakeTimers();
    try {
      const complete = vi.fn(async () =>
        JSON.stringify({
          playbookUpserts: [
            { section: '端口检查', entry: '避免：未检查端口占用直接起服 → 正确做法：先清理残留进程' },
          ],
        }),
      );

      const reflector = new MemoryReflector({
        store,
        signalDebounceMs: 100,
        messageBatchThreshold: 3,
        idleMs: 500,
        readMessagesSince: () => messages,
        complete,
      });

      reflector.recordSignal({
        origin: 'task_recovery',
        text: '任务重试后通过：首次 EADDRINUSE 端口占用',
      });
      await vi.advanceTimersByTimeAsync(120);

      expect(complete).toHaveBeenCalledTimes(1);
      expect(store.readDoc('PLAYBOOK.md').content).toContain('端口检查');

      // 3rd user message hits batch threshold
      messages.push({ id: 'm10', senderId: 'user', text: '消息', createdAt: 10 });
      reflector.noteUserMessage();
      reflector.noteUserMessage();
      reflector.noteUserMessage();
      await vi.advanceTimersByTimeAsync(10);

      expect(complete).toHaveBeenCalledTimes(2);
      reflector.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('parses fenced JSON defensively and ignores malformed output', () => {
    const parsed = parseReflectionPatch(
      '这里有一些思考...\n```json\n{"rulesAdd": ["测试规则"], "userConfirm": ["Windows"], "playbookRemove": ["旧坑"], "playbookReplace": [{"section": "测试", "old": ["a", "b"], "next": "合并"}]}\n```',
    );
    expect(parsed.rulesAdd).toEqual(['测试规则']);
    expect(parsed.userConfirm).toEqual(['Windows']);
    expect(parsed.playbookRemove).toEqual(['旧坑']);
    expect(parsed.playbookReplace).toHaveLength(1);
    expect(parseReflectionPatch('not json at all')).toEqual({});
  });

  it('injects only top-12 relevant PLAYBOOK entries into incremental prompt and supports playbookReplace/remove', async () => {
    const index = new MemorySearchIndex(store);
    for (let i = 1; i <= 30; i += 1) {
      store.upsertPlaybookEntry(
        `领域${i}`,
        `避免：领域 ${i} 的 unique_err_${i} 问题 → 正确做法：使用 unique_fix_${i}`,
      );
    }

    messages.push({
      id: 'm-focus',
      senderId: 'user',
      text: '今天又遇到 unique_err_15 了，旧办法已经过时，应该改用全新方案',
      createdAt: Date.UTC(2026, 11, 14),
    });

    let capturedIncrementalPrompt = '';
    const reflector = new MemoryReflector({
      store,
      index,
      readMessagesSince: () => messages,
      complete: async ({ userPrompt }) => {
        if (!capturedIncrementalPrompt) {
          capturedIncrementalPrompt = userPrompt;
          return JSON.stringify({
            playbookReplace: [
              {
                section: '领域15',
                old: 'unique_err_15',
                next: '避免：领域 15 的 unique_err_15 问题 → 正确做法：升级使用 v2_fix_15',
              },
            ],
            playbookRemove: ['unique_err_1'],
          });
        }
        return '{}';
      },
    });

    const run = await reflector.reflectNow();
    expect(run.status).toBe('done');
    expect(capturedIncrementalPrompt).toContain('unique_err_15');
    // Prompt is bounded to top-12 relevant entries rather than dumping all 30
    const shownCount = (capturedIncrementalPrompt.match(/unique_err_\d+/g) ?? []).length;
    expect(shownCount).toBeLessThanOrEqual(14);
    expect(store.readDoc('PLAYBOOK.md').content).toContain('v2_fix_15');
    expect(store.readDoc('PLAYBOOK.md').content).not.toContain('unique_err_1 ');
    reflector.dispose();
  });

  it('runs single-flight housekeeping: expires 30d 近期关注, archives 30d daily & 90d dormant topics, enforces 60 PLAYBOOK cap even offline', async () => {
    const now = new Date(2026, 11, 14, 12, 0).getTime();

    // Seed USER.md: old identity (180d - must NEVER expire) + old focus (40d - must expire) + fresh focus (5d - must stay)
    store.updateUserSection('身份与角色', ['独立开发者'], { mode: 'replace', now: now - 180 * DAY_MS });
    store.updateUserSection('近期关注', ['40天前已完成的旧任务'], { mode: 'replace', now: now - 40 * DAY_MS });
    store.updateUserSection('近期关注', ['正在优化记忆系统'], { mode: 'append', now: now - 5 * DAY_MS });

    // Seed daily notes: one 45d old (archive) + one 2d old (stay)
    store.appendDailyNote('45天前日志内容', new Date(now - 45 * DAY_MS));
    store.appendDailyNote('2天前日志内容', new Date(now - 2 * DAY_MS));

    // Seed dormant topic (100d old, 0 hits -> archive) + active topic (3d old -> stay)
    store.upsertTopicDoc('dormant-proj', '沉睡项目', '- 旧资料');
    const dormantFull = path.join(rootDir, 'topics', 'dormant-proj.md');
    fs.utimesSync(dormantFull, new Date(now - 100 * DAY_MS), new Date(now - 100 * DAY_MS));
    const st = store.readState();
    st.entryMeta['doc::topics/dormant-proj.md'] = {
      createdAt: now - 100 * DAY_MS,
      lastTouchedAt: now - 100 * DAY_MS,
      hits: 0,
    };
    store.writeState(st);

    store.upsertTopicDoc('active-proj', '活跃项目', '- 正在推进');

    // Seed 65 PLAYBOOK entries with varying timestamps so cap enforcement archives the 5 coldest
    for (let i = 1; i <= 65; i += 1) {
      store.upsertPlaybookEntry(
        `分类${i}`,
        `避免：条目 ${i} 发生异常 err_cap_${i} → 正确做法：使用修复方法 fix_cap_${i}`,
        'seed',
        now - (66 - i) * DAY_MS,
      );
    }
    expect(store.countPlaybookEntries()).toBe(65);

    // Simulate LLM unavailable to verify deterministic fallback still guarantees all bounds
    const reflector = new MemoryReflector({
      store,
      now: () => now,
      readMessagesSince: () => [],
      complete: async () => {
        throw new Error('未配置默认 LLM 模型');
      },
    });

    const run = await reflector.runHousekeepingIfDue();
    expect(run.status).toBe('done');

    // USER.md: identity kept, fresh focus kept, expired focus archived
    const userContent = store.readDoc('USER.md').content;
    expect(userContent).toContain('独立开发者');
    expect(userContent).toContain('正在优化记忆系统');
    expect(userContent).not.toContain('40天前已完成的旧任务');
    expect(store.readDoc('archive/USER-expired.md').content).toContain('40天前已完成的旧任务');

    // daily/: old note moved losslessly to archive/daily/, fresh note stays
    const docs = store.listDocs({ includeArchive: true }).map((d) => d.relPath);
    expect(docs.some((p) => p.startsWith('archive/daily/'))).toBe(true);
    expect(docs.filter((p) => p.startsWith('daily/'))).toHaveLength(1);

    // topics/: dormant moved to archive/topics/, active stays
    expect(docs).toContain('archive/topics/dormant-proj.md');
    expect(docs).toContain('topics/active-proj.md');

    // PLAYBOOK.md: capped at MAX_PLAYBOOK_ENTRIES (60) and overflow saved in archive/PLAYBOOK.md
    expect(store.countPlaybookEntries()).toBeLessThanOrEqual(MAX_PLAYBOOK_ENTRIES);
    expect(store.readDoc('archive/PLAYBOOK.md').content).toContain('err_cap_1');

    reflector.dispose();
  });

  it('compacts oversized topic once and skips re-compaction until +1500 char growth', async () => {
    const now = Date.UTC(2026, 11, 14);
    const longBody = Array.from(
      { length: 160 },
      (_, i) => `- 架构记录第 ${i} 条：包含足够详细的配置说明与决策上下文。`,
    ).join('\n');
    store.upsertTopicDoc('big-arch', '大专题', longBody);

    const complete = vi.fn(async () => '# 大专题\n\n- 合并整理后的核心架构结论，包含精确路径与命令说明（已去除重复追加项），确保关键细节不丢失。'.repeat(4));
    const reflector = new MemoryReflector({
      store,
      now: () => now,
      readMessagesSince: () => [],
      complete,
    });

    await reflector.reflectNow();
    expect(complete).toHaveBeenCalledTimes(1);

    // Append a small amount (< 1500 chars) and force manual reflect -> should NOT re-compact
    store.upsertTopicDoc('big-arch', '大专题', '- 补充一条简短说明', { mode: 'append' });
    await reflector.reflectNow();
    expect(complete).toHaveBeenCalledTimes(1);

    reflector.dispose();
  });

  it('parses ID-addressed playbook audit JSON including numeric and #prefixed string IDs', () => {
    const parsed = parsePlaybookAuditPatch(
      '```json\n{"merges":[{"section":"构建","ids":[2,"#5",2,0,-1],"next":"合并条"}],"archiveIds":["#7",9,9],"removeIds":["12","bad"]}\n```',
    );
    expect(parsed).toEqual({
      merges: [{ section: '构建', ids: [2, 5], next: '合并条' }],
      archiveIds: [7, 9],
      removeIds: [12],
    });
  });

  it('reduces a 59-entry PLAYBOOK via ID-addressed 4D audit instead of pinning at 60/60', async () => {
    const now = Date.UTC(2026, 11, 16, 12, 0);
    const index = new MemorySearchIndex(store);
    store.addRule('回答必须使用简体中文并先给结论', { reason: 'seed' });

    for (let i = 1; i <= 59; i += 1) {
      store.upsertPlaybookEntry(
        `场景${Math.ceil(i / 10)}`,
        `避免：问题 item_err_${i} 引发失败 → 正确做法：使用方案 item_fix_${i}`,
        'seed',
        now - i * DAY_MS,
      );
    }
    expect(store.countPlaybookEntries()).toBe(59);

    messages.push(
      { id: 'm-new-1', senderId: 'user', text: '今天遇到两个新坑：new_err_a 和 new_err_b', createdAt: now },
    );

    let auditPrompt = '';
    const reflector = new MemoryReflector({
      store,
      index,
      now: () => now,
      readMessagesSince: () => messages,
      complete: async ({ systemPrompt, userPrompt }) => {
        if (systemPrompt.includes('四维质量审计')) {
          auditPrompt = userPrompt;
          return JSON.stringify({
            merges: [
              {
                section: '场景1',
                ids: [1, 2],
                next: '避免：item_err_1 与 item_err_2 合并根因 → 正确做法：统一采用 merged_fix_1_2',
              },
              {
                section: '场景2',
                ids: [11, 12, 13],
                next: '避免：item_err_11..13 合并根因 → 正确做法：统一采用 merged_fix_11_13',
              },
            ],
            archiveIds: [20, 21, 22, 23, 24, 25],
            removeIds: [30, 31, 32, 33],
          });
        }
        return JSON.stringify({
          playbookUpserts: [
            { section: '新场景', entry: '避免：触发 new_err_a 报错 → 正确做法：改用 new_fix_a' },
            { section: '新场景', entry: '避免：触发 new_err_b 报错 → 正确做法：改用 new_fix_b' },
          ],
        });
      },
    });

    const run = await reflector.reflectNow();
    expect(run.status).toBe('done');
    // Prompt includes RULES.md context and #1..#61 numbered list
    expect(auditPrompt).toContain('回答必须使用简体中文并先给结论');
    expect(auditPrompt).toContain('#1 [');
    expect(auditPrompt).toContain('#61 [');

    // 59 + 2 added = 61; merged (2->1: -1, 3->1: -2), archived 6 (-6), removed 4 (-4) => 48 entries!
    expect(store.countPlaybookEntries()).toBe(48);
    expect(run.changedFiles).toContain('PLAYBOOK.md');
    expect(run.changedFiles).toContain('archive/PLAYBOOK.md');
    expect(run.summary).toContain('避坑 61 → 48 条：合并 2 组、归档 6 条过时/一次性、清理 4 条冗余');

    // Archived entries remain searchable when includeArchive is enabled.
    const hits = index.search('item_err_20', { includeArchive: true });
    expect(hits.some((h) => h.relPath === 'archive/PLAYBOOK.md')).toBe(true);
    reflector.dispose();
  });

  it('audits PLAYBOOK on manual reflectNow when >= 10 entries, but skips auto housekeeping below soft threshold (40)', async () => {
    const now = Date.UTC(2026, 11, 16, 12, 0);
    for (let i = 1; i <= 12; i += 1) {
      store.upsertPlaybookEntry(
        '执行经验',
        `避免：低频条目 manual_err_${i} → 正确做法：改用 manual_fix_${i}`,
        'seed',
        now - i * DAY_MS,
      );
    }

    const complete = vi.fn(async () =>
      JSON.stringify({
        archiveIds: [1, 2],
        removeIds: [3],
      }),
    );

    const reflector = new MemoryReflector({
      store,
      now: () => now,
      readMessagesSince: () => [],
      complete,
    });

    // Background housekeeping at 12 entries (< 40) should NOT call LLM
    await reflector.runHousekeepingIfDue();
    expect(complete).toHaveBeenCalledTimes(0);
    expect(store.countPlaybookEntries()).toBe(12);

    // Manual "立即整理记忆" at 12 entries (>= 10) SHOULD run 4D audit and reduce 12 -> 9
    const manualRun = await reflector.reflectNow();
    expect(complete).toHaveBeenCalledTimes(1);
    expect(manualRun.status).toBe('done');
    expect(store.countPlaybookEntries()).toBe(9);
    expect(manualRun.summary).toContain('避坑 12 → 9 条：归档 2 条过时/一次性、清理 1 条冗余');
    reflector.dispose();
  });
});
