import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MarkdownMemoryStore,
  MAX_PLAYBOOK_ENTRIES,
  MAX_RULES,
  MAX_SNAPSHOTS,
  MAX_USER_PROFILE_CHARS,
} from './markdownMemoryStore';
import { DAY_MS } from './memoryLifecycle';
import { MemoryReflector } from './memoryReflector';

describe('MarkdownMemoryStore', () => {
  let rootDir: string;
  let store: MarkdownMemoryStore;

  beforeEach(() => {
    rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opc-md-memory-'));
    store = new MarkdownMemoryStore(rootDir);
    store.ensureInitialized();
  });

  afterEach(() => {
    fs.rmSync(rootDir, { recursive: true, force: true });
  });

  it('initializes clean slate templates with zero legacy migration', () => {
    const docs = store.listDocs();
    expect(docs.map((d) => d.relPath)).toEqual(['USER.md', 'RULES.md', 'PLAYBOOK.md']);
    expect(store.readDoc('USER.md').content).toContain('## 身份与角色');
    expect(store.readDoc('USER.md').content).toContain('## 工作与本地环境');
    expect(store.readDoc('USER.md').content).toContain('## 沟通与输出习惯');
    expect(store.readDoc('USER.md').content).toContain('## 近期关注');
    expect(store.listRules()).toEqual([]);
  });

  it('rejects path traversal, hidden paths, and non-markdown writes', () => {
    expect(() => store.readDoc('../secret.md')).toThrow();
    expect(() => store.writeDoc('.snapshots/hack.md', 'x')).toThrow();
    expect(() => store.writeDoc('topics/notes.txt', 'x')).toThrow();
    expect(() => store.writeDoc('UNKNOWN.md', 'x')).toThrow();
    expect(() => store.deleteDoc('RULES.md')).toThrow();
  });

  it('enforces MAX_RULES=20, deduplicates, replaces, and removes cleanly', () => {
    for (let i = 1; i <= MAX_RULES; i += 1) {
      const res = store.addRule(`铁律条目 ${i}`);
      expect(res.ok).toBe(true);
    }
    expect(store.listRules()).toHaveLength(MAX_RULES);

    // Duplicate rule does not error and does not add a 21st line
    const dup = store.addRule('铁律条目 1');
    expect(dup.ok).toBe(true);
    if (dup.ok) expect(dup.changed).toBe(false);

    // 21st distinct rule is rejected
    const overflow = store.addRule('第 21 条超限铁律');
    expect(overflow.ok).toBe(false);

    // Replace existing rule succeeds even at capacity
    const replaced = store.addRule('更新后的铁律 2', { replace: '铁律条目 2' });
    expect(replaced.ok).toBe(true);
    expect(store.listRules()).toContain('更新后的铁律 2');
    expect(store.listRules()).not.toContain('铁律条目 2');

    // Remove by memory:RULES.md#1 reference
    const removed = store.removeRule('memory:RULES.md#1');
    expect(removed.ok).toBe(true);
    expect(store.listRules()).toHaveLength(MAX_RULES - 1);
  });

  it('creates automatic snapshots capped at 30 and supports reversible rollback', () => {
    store.writeDoc('PLAYBOOK.md', '# 避坑\n\n## 初始\n- 初始版本\n', { reason: 'seed' });
    for (let i = 1; i <= MAX_SNAPSHOTS + 5; i += 1) {
      store.upsertPlaybookEntry('场景', `避坑条目 ${i}`, `auto-${i}`);
    }
    const snapshots = store.listSnapshots();
    expect(snapshots.length).toBeLessThanOrEqual(MAX_SNAPSHOTS);

    const target = snapshots.at(-1)!;
    const rollback = store.rollbackSnapshot(target.id);
    expect(rollback.ok).toBe(true);
    expect(rollback.relPath).toBe('PLAYBOOK.md');
    expect(store.readDoc('PLAYBOOK.md').content).not.toContain(`避坑条目 ${MAX_SNAPSHOTS + 5}`);
  });

  it('updates USER.md sections while enforcing MAX_USER_PROFILE_CHARS budget', () => {
    store.updateUserSection('工作与本地环境', ['Windows 11 + PowerShell 7', '使用 pnpm']);
    const longFocus = Array.from({ length: 40 }, (_, i) => `正在深入推进第 ${i} 号长期重点工程与多阶段改造细节项目`);
    store.updateUserSection('近期关注', longFocus);
    const content = store.readDoc('USER.md').content;
    expect(content.length).toBeLessThanOrEqual(MAX_USER_PROFILE_CHARS);
    expect(content).toContain('Windows 11 + PowerShell 7');
  });

  it('routes Router remember/forget and renders Router & Worker core blocks', () => {
    const r1 = store.rememberFromRouter('回答一律先给结论，不超过三句', { standing: true });
    expect(r1.ok).toBe(true);

    const r2 = store.rememberFromRouter('避免使用 bash sleep 做定时等待 → 正确做法：使用 schedule 工具', {
      kind: 'workflow',
      subject: '调度习惯',
    });
    expect(r2.ok).toBe(true);

    const r3 = store.rememberFromRouter('核心仓库位于 E:\\code\\opc-platform', { kind: 'fact' });
    expect(r3.ok).toBe(true);

    store.upsertTopicDoc('release', '发布流程', '- 打包前先跑 pnpm typecheck');

    const routerBlock = store.renderRouterStandingBlock({
      tone: 'balanced',
      detail: 'concise',
      instructions: '',
      assistantName: 'Friday',
    });
    expect(routerBlock).toContain('你的名称/自称：Friday');
    expect(routerBlock).toContain('回答一律先给结论，不超过三句');
    expect(routerBlock).toContain('核心仓库位于');
    expect(routerBlock).toContain('topics/release.md');

    const workerBlock = store.renderWorkerCoreBlock();
    expect(workerBlock).toContain('核心仓库位于');
    expect(workerBlock).toContain('[铁律] 回答一律先给结论，不超过三句');

    if (r1.ok) {
      expect(store.forgetByRef(r1.id).ok).toBe(true);
      expect(store.listRules()).toEqual([]);
    }
  });

  it('deduplicates signals in .state.json and tracks reflection cursor', () => {
    const s1 = store.recordSignal({ origin: 'rework', text: '图表必须带单位', threadId: 'th-1' });
    const s2 = store.recordSignal({ origin: 'rework', text: '图表必须带单位', threadId: 'th-1' });
    expect(s1).not.toBeNull();
    expect(s2).toBeNull();
    expect(store.readState().pendingSignals).toHaveLength(1);

    store.consumeSignals([s1!.id]);
    expect(store.readState().pendingSignals).toHaveLength(0);

    store.updateReflectionCursor('msg-99', 123456);
    expect(store.readState().lastReflectedMessageId).toBe('msg-99');
    expect(store.readState().lastReflectedAt).toBe(123456);
  });

  it('resetAfterConversationClear flushes memory when requested and discards pending signals when skipped', async () => {
    store.addRule('回答先给结论', { reason: 'user' });
    store.recordSignal({ origin: 'correction', text: '以后用简洁表格', threadId: 'th-1' });
    store.updateReflectionCursor('msg-50', 100);

    const complete = vi.fn(async () => JSON.stringify({ dailyNote: '记录一条重要偏好' }));
    const reflector = new MemoryReflector({
      store,
      complete,
      readMessagesSince: () => [
        { id: 'msg-51', senderId: 'user', text: '记住以后优先给表格', createdAt: 200 },
      ],
    });

    // When flush = false, skip LLM reflection, drop pending signals, reset cursor, keep RULES.md intact
    await reflector.resetAfterConversationClear({ flush: false });
    expect(complete).not.toHaveBeenCalled();
    expect(store.readState().pendingSignals).toHaveLength(0);
    expect(store.readState().lastReflectedMessageId).toBeNull();
    expect(store.listRules()).toEqual(['回答先给结论']);

    // When flush = true, run reflection first then reset cursor
    store.updateReflectionCursor('msg-60', 300);
    store.recordSignal({ origin: 'correction', text: '图表附单位', threadId: 'th-2' });
    await reflector.resetAfterConversationClear({ flush: true });
    expect(complete).toHaveBeenCalledTimes(1);
    expect(store.readState().pendingSignals).toHaveLength(0);
    expect(store.readState().lastReflectedMessageId).toBeNull();
    expect(store.listRules()).toEqual(['回答先给结论']);

    reflector.dispose();
  });

  it('replaces existing USER.md entry with the same subject and avoids conflicting duplicates', () => {
    store.rememberFromRouter('主开发仓库在 D:\\old-repo', {
      kind: 'fact',
      subject: 'workspace.repo',
    });
    expect(store.readDoc('USER.md').content).toContain('D:\\old-repo');

    store.rememberFromRouter('主开发仓库在 E:\\code\\austin\\OPC', {
      kind: 'fact',
      subject: 'workspace.repo',
    });
    const content = store.readDoc('USER.md').content;
    expect(content).toContain('E:\\code\\austin\\OPC');
    expect(content).not.toContain('D:\\old-repo');
  });

  it('annotates stale 近期关注 in standing block, orders topics by updatedAt DESC, and archives evicted focus', () => {
    const now = new Date(2026, 11, 14, 12, 0).getTime();
    const twentyDaysAgo = now - 20 * DAY_MS;

    store.updateUserSection('近期关注', ['推进旧版原型验证'], {
      mode: 'replace',
      now: twentyDaysAgo,
    });
    store.updateUserSection('近期关注', ['打磨记忆稳定性'], {
      mode: 'append',
      now,
    });

    // Create 13 topics where z-latest is newest so alphabetical slicing would have hidden it
    for (let i = 1; i <= 12; i += 1) {
      const slug = `a-old-${String(i).padStart(2, '0')}`;
      store.upsertTopicDoc(slug, `旧专题 ${i}`, `- 旧内容 ${i}`);
      const fullPath = path.join(rootDir, 'topics', `${slug}.md`);
      const oldDate = new Date(now - (20 - i) * DAY_MS);
      fs.utimesSync(fullPath, oldDate, oldDate);
    }
    store.upsertTopicDoc('z-latest-memory', '最新记忆重构', '- 最新结论');
    const latestPath = path.join(rootDir, 'topics', 'z-latest-memory.md');
    fs.utimesSync(latestPath, new Date(now), new Date(now));

    const block = store.renderRouterStandingBlock(undefined, { now, platform: 'win32' })!;
    expect(block).toContain('推进旧版原型验证（记录于 2026-11-24，可能已变化）');
    expect(block).toContain('- 打磨记忆稳定性');
    expect(block).not.toContain('打磨记忆稳定性（记录于');
    expect(block).toContain('Windows');
    expect(block).toContain('topics/z-latest-memory.md');
    expect(block).toContain('共 13 篇');
  });

  it('supports PLAYBOOK near-duplicate dedupe, multi-entry replace, archive, restore, and health summary', () => {
    const now = Date.UTC(2026, 11, 14);
    const a = store.upsertPlaybookEntry(
      'Windows PowerShell',
      '避免：PowerShell 用 && 连接命令报错 → 正确做法：改用 ; 或换行',
      'seed',
      now,
    );
    expect(a.ok && a.changed).toBe(true);

    // Case-insensitive heading match + near-duplicate upgrades entry instead of adding duplicate
    const b = store.upsertPlaybookEntry(
      'windows powershell',
      '避免：Windows PowerShell 里用 && 连接命令报错 → 正确做法：改用 ; 或分步执行命令',
      'seed',
      now + 1000,
    );
    expect(b.ok).toBe(true);
    expect(store.countPlaybookEntries()).toBe(1);
    expect(store.readDoc('PLAYBOOK.md').content).toContain('分步执行命令');

    // Add two distinct entries then merge via replacePlaybookEntries
    store.upsertPlaybookEntry('构建部署', '避免：遗漏 pnpm typecheck 直接打包 → 正确做法：先跑 typecheck', 'seed', now);
    store.upsertPlaybookEntry('构建部署', '避免：忘记跑 eslint 校验直接发布 → 正确做法：先跑定向 eslint', 'seed', now);
    const merged = store.replacePlaybookEntries(
      '构建部署',
      ['遗漏 pnpm typecheck', '忘记跑 eslint'],
      '避免：跳过静态检查直接打包发布 → 正确做法：发布前先跑 pnpm typecheck 与定向 eslint',
      'merge',
      now + 2000,
    );
    expect(merged.ok && merged.changed).toBe(true);
    expect(store.countPlaybookEntries()).toBe(2);

    // Archive and restore
    const archivedCount = store.archivePlaybookEntries(
      [{ section: '构建部署', entry: '避免：跳过静态检查直接打包发布 → 正确做法：发布前先跑 pnpm typecheck 与定向 eslint' }],
      'housekeeping',
      now + 3000,
    );
    expect(archivedCount).toBe(1);
    expect(store.countPlaybookEntries()).toBe(1);
    expect(store.status().health?.archiveDocCount).toBe(1);
    expect(store.status().health?.maxPlaybook).toBe(MAX_PLAYBOOK_ENTRIES);

    const restored = store.restoreArchivedDoc('archive/PLAYBOOK.md', 'manual-restore', now + 4000);
    expect(restored.ok).toBe(true);
    expect(restored.targetRelPath).toBe('PLAYBOOK.md');
    expect(store.countPlaybookEntries()).toBe(2);
    expect(store.status().health?.archiveDocCount).toBe(0);
  });

  it('keeps renderRouterStandingBlock topic catalog stably ordered by relPath when an existing topic is updated', () => {
    const now = Date.UTC(2026, 11, 14, 10, 0, 0);

    store.upsertTopicDoc('zeta-topic', 'Zeta 专题', '- 初始内容', { reason: 'seed' });
    store.upsertTopicDoc('alpha-topic', 'Alpha 专题', '- 初始内容', { reason: 'seed' });
    // Ensure alpha-topic is newer than zeta-topic initially
    const alphaPath = path.join(rootDir, 'topics', 'alpha-topic.md');
    const zetaPath = path.join(rootDir, 'topics', 'zeta-topic.md');
    fs.utimesSync(zetaPath, new Date(now - 60_000), new Date(now - 60_000));
    fs.utimesSync(alphaPath, new Date(now), new Date(now));
    const before = store.renderRouterStandingBlock(undefined, { now: now + 2_000, platform: 'win32' });

    // Updating zeta-topic makes its mtime newer than alpha-topic, yet catalog order must remain stable.
    store.upsertTopicDoc('zeta-topic', 'Zeta 专题', '- 追加进展', { mode: 'append', reason: 'update' });
    fs.utimesSync(zetaPath, new Date(now + 60_000), new Date(now + 60_000));
    const after = store.renderRouterStandingBlock(undefined, { now: now + 6_000, platform: 'win32' });

    expect(before).toBe(after);
    expect(before?.indexOf('topics/alpha-topic.md')).toBeLessThan(before?.indexOf('topics/zeta-topic.md') ?? -1);
  });

  it('deduplicates near-identical PLAYBOOK entries across different sections and cleans formatted match targets', () => {
    const now = Date.UTC(2026, 11, 16);
    store.upsertPlaybookEntry(
      'Windows PowerShell',
      '避免：PowerShell 用 && 连接命令报错 → 正确做法：改用 ; 分隔或换行执行',
      'seed',
      now,
    );
    // Worker defaults to `执行经验`; cross-section guard must update the existing section instead of duplicating.
    const cross = store.upsertPlaybookEntry(
      '执行经验',
      '避免：Windows PowerShell 用 && 连接命令报错 → 正确做法：改用 ; 分隔或换行分步执行命令',
      'worker:remember',
      now + 1000,
    );
    expect(cross.ok).toBe(true);
    if (cross.ok) expect(cross.section).toBe('Windows PowerShell');
    expect(store.countPlaybookEntries()).toBe(1);
    expect(store.readDoc('PLAYBOOK.md').content).toContain('分步执行命令');

    // Defensive match cleaning strips `- [section] ... <!-- ... -->` formatting copied from prompts.
    const removed = store.removePlaybookEntries([
      '- [Windows PowerShell] 避免：Windows PowerShell 用 && 连接命令报错 → 正确做法：改用 ; 分隔或换行分步执行命令 <!-- 12天前，命中0次 -->',
    ]);
    expect(removed).toBe(1);
    expect(store.countPlaybookEntries()).toBe(0);
  });

  it('atomically applies ID-resolved audit plans with merges, lossless archives, deletions, and priority resolution', () => {
    const now = Date.UTC(2026, 11, 16);
    const e1 = '避免：Electron 打包前未运行 pnpm typecheck 报错 → 正确做法：先执行 pnpm typecheck';
    const e2 = '避免：忘记跑 eslint 导致构建失败 → 正确做法：提交前执行定向 eslint';
    const e3 = '避免：临时调试脚本 tmp_debug_1201.ps1 找不到路径 → 正确做法：传绝对路径';
    const e4 = '避免：修改代码前应仔细阅读需求文档 → 正确做法：先看清要求再动手';
    const e5 = '避免：SQLite 并发写入锁表 SQLITE_BUSY → 正确做法：启用 WAL 模式并设 busy_timeout';

    store.upsertPlaybookEntry('构建', e1, 'seed', now - 20 * 86_400_000);
    store.upsertPlaybookEntry('执行经验', e2, 'seed', now - 10 * 86_400_000);
    store.upsertPlaybookEntry('临时排查', e3, 'seed', now - 15 * 86_400_000);
    store.upsertPlaybookEntry('通用经验', e4, 'seed', now - 5 * 86_400_000);
    store.upsertPlaybookEntry('数据库', e5, 'seed', now - 2 * 86_400_000);

    // Bump hits on e2 to verify merged entry inherits max hits and earliest createdAt.
    const e2Key = store.listPlaybookEntriesWithMeta(now).find((x) => x.entry === e2)!.key;
    store.recordRecallHits([e2Key], now);
    store.flushPendingState();

    const audit = store.applyPlaybookAuditPlan(
      {
        merges: [
          {
            section: '构建与校验',
            sources: [
              { section: '构建', entry: e1 },
              { section: '执行经验', entry: e2 },
            ],
            next: '避免：跳过静态检查直接构建发布 → 正确做法：构建前先执行 pnpm typecheck 与定向 eslint',
          },
        ],
        // Deliberately include e1 in archive too to verify merges > archive priority.
        archive: [
          { section: '构建', entry: e1 },
          { section: '临时排查', entry: e3 },
        ],
        remove: [{ section: '通用经验', entry: e4 }],
      },
      'housekeeping:playbook-audit',
      now,
    );

    expect(audit).toMatchObject({
      beforeCount: 5,
      afterCount: 2,
      mergedGroups: 1,
      mergedSourceCount: 2,
      archivedCount: 1,
      removedCount: 1,
      changed: true,
    });
    expect(store.countPlaybookEntries()).toBe(2);
    const activeContent = store.readDoc('PLAYBOOK.md').content;
    expect(activeContent).toContain('pnpm typecheck 与定向 eslint');
    expect(activeContent).toContain('SQLITE_BUSY');
    expect(activeContent).not.toContain('tmp_debug_1201.ps1');
    expect(activeContent).not.toContain('仔细阅读需求文档');

    // Archived entry is preserved losslessly in archive/PLAYBOOK.md; removed fluff is NOT archived.
    const archiveContent = store.readDoc('archive/PLAYBOOK.md').content;
    expect(archiveContent).toContain('tmp_debug_1201.ps1');
    expect(archiveContent).not.toContain('仔细阅读需求文档');

    const mergedMeta = store
      .listPlaybookEntriesWithMeta(now)
      .find((item) => item.entry.includes('pnpm typecheck 与定向 eslint'))?.meta;
    expect(mergedMeta?.createdAt).toBe(now - 20 * 86_400_000);
    expect(mergedMeta?.hits).toBeGreaterThanOrEqual(1);
  });

  it('strips leaked prompt meta-prefixes on write and cleans legacy polluted PLAYBOOK entries while preserving metadata', () => {
    const now = Date.UTC(2026, 11, 16);
    const oldTime = now - 15 * 86_400_000;

    // New writes strip meta-prefixes automatically without touching normal content.
    store.upsertPlaybookEntry(
      '构建',
      '合并后的精炼避坑：避免：直接打包跳过编译 → 正确做法：先执行 pnpm build',
      'seed',
      now,
    );
    store.upsertPlaybookEntry(
      'Git',
      '合并 PR 前避免：直接 force push 主分支 → 正确做法：走正常 rebase 与审查',
      'seed',
      now,
    );
    const afterUpsert = store.readDoc('PLAYBOOK.md').content;
    expect(afterUpsert).not.toContain('合并后的精炼避坑：');
    expect(afterUpsert).toContain('- 避免：直接打包跳过编译 → 正确做法：先执行 pnpm build');
    expect(afterUpsert).toContain('- 合并 PR 前避免：直接 force push 主分支 → 正确做法：走正常 rebase 与审查');

    // Simulate legacy PLAYBOOK.md file that already contains polluted lines on disk.
    const legacyLine = '合并或修正后的精炼避坑：避免：旧环境代理超时 → 正确做法：配置本地镜像';
    const boldLegacyLine = '**合并后的精炼避坑**：避免：PowerShell 编码乱码 → 正确做法：设置 UTF-8';
    store.writeDoc(
      'PLAYBOOK.md',
      `# 避坑与经验手册（PLAYBOOK.md）\n\n## 网络与终端\n- ${legacyLine}\n- ${boldLegacyLine}\n`,
      { reason: 'legacy-seed', now: oldTime },
    );
    const oldKey = store.listPlaybookEntriesWithMeta(now).find((e) => e.entry === legacyLine)!.key;
    store.recordRecallHits([oldKey], oldTime);
    store.flushPendingState();

    const cleaned = store.stripPlaybookMetaPrefixes('housekeeping:playbook-clean-prefix', now);
    expect(cleaned).toBe(2);
    const content = store.readDoc('PLAYBOOK.md').content;
    expect(content).not.toContain('合并或修正后的精炼避坑');
    expect(content).not.toContain('合并后的精炼避坑');
    expect(content).toContain('- 避免：旧环境代理超时 → 正确做法：配置本地镜像');
    expect(content).toContain('- 避免：PowerShell 编码乱码 → 正确做法：设置 UTF-8');

    // Metadata (hits & timestamps) must survive prefix stripping untouched.
    const preserved = store
      .listPlaybookEntriesWithMeta(now)
      .find((e) => e.entry === '避免：旧环境代理超时 → 正确做法：配置本地镜像')?.meta;
    expect(preserved?.hits).toBe(1);
    expect(preserved?.lastTouchedAt).toBe(oldTime);
  });
});
