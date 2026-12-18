import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  BookOpen,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Eye,
  FilePlus2,
  FolderOpen,
  History,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import remarkGfm from 'remark-gfm';
import { useTranslation } from 'react-i18next';
import type {
  MemoryDocSummary,
  MemorySearchHit,
  MemorySnapshotView,
  MemoryStatusView,
} from '@opc/shared/ipc';
import {
  CodeBlock,
  MarkdownBlockquote,
  MarkdownTable,
} from '@/features/chat/ui/MarkdownBlocks';
import { formatAppDate } from '@/shared/lib/appTime';
import { cn } from '@/shared/lib/cn';
import { buttonClass, PageHeader, Section } from '../kit';

type MemoryTab = 'user' | 'rules' | 'playbook' | 'topics';
export type MemoryEditorMode = 'preview' | 'edit';
export const TOPICS_PAGE_SIZE = 10;

type MarkdownComponents = ComponentProps<typeof ReactMarkdown>['components'];
type RemarkPlugins = ComponentProps<typeof ReactMarkdown>['remarkPlugins'];
type RehypePlugins = ComponentProps<typeof ReactMarkdown>['rehypePlugins'];

const REMARK_PLUGINS: RemarkPlugins = [remarkGfm];
const REHYPE_PLUGINS: RehypePlugins = [rehypeHighlight];

function parseRuleLines(markdown: string): string[] {
  const out: string[] = [];
  for (const line of markdown.replace(/\r\n/g, '\n').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('<!--')) continue;
    const match = /^[-*]\s+(.+)$/.exec(trimmed);
    if (match?.[1]?.trim()) out.push(match[1].trim());
  }
  return out;
}

function buildRulesMarkdown(rules: readonly string[]): string {
  const header = [
    '# 长期铁律（RULES.md）',
    '',
    '<!-- 每行一条铁律，以 "- " 开头；最多 20 条，每轮都会强注入给助手和执行体 -->',
    '',
  ];
  if (rules.length === 0) return header.join('\n');
  return `${header.join('\n')}\n${rules.map((r) => `- ${r}`).join('\n')}\n`;
}

function parsePlaybookHeadings(markdown: string): string[] {
  const headings: string[] = [];
  for (const line of markdown.replace(/\r\n/g, '\n').split('\n')) {
    const match = /^##\s+(.+)$/.exec(line.trim());
    if (match?.[1]?.trim()) headings.push(match[1].trim());
  }
  return headings;
}

/** Strips HTML comments (`<!-- ... -->`) outside fenced code blocks so template hints do not leak into rendered preview. */
function stripMarkdownComments(markdown: string): string {
  const normalized = markdown.replace(/\r\n/g, '\n');
  const segments = normalized.split(/(```[\s\S]*?```|~~~[\s\S]*?~~~)/g);
  return segments
    .map((segment, index) => {
      if (index % 2 === 1) return segment;
      return segment.replace(/<!--[\s\S]*?-->/g, '').replace(/\n{3,}/g, '\n\n');
    })
    .join('')
    .trim();
}

export function MemoryPage() {
  const { t } = useTranslation();
  const searchInputId = useId();
  const newRuleInputId = useId();
  const newTopicInputId = useId();

  const [tab, setTab] = useState<MemoryTab>('user');
  const [editorMode, setEditorMode] = useState<MemoryEditorMode>('preview');
  const [status, setStatus] = useState<MemoryStatusView | null>(null);
  const [docs, setDocs] = useState<MemoryDocSummary[]>([]);
  const [activeRelPath, setActiveRelPath] = useState<string>('USER.md');
  const [content, setContent] = useState<string>('');
  const [savedContent, setSavedContent] = useState<string>('');
  const [loadingDoc, setLoadingDoc] = useState(false);
  const [saving, setSaving] = useState(false);
  const [reflecting, setReflecting] = useState(false);
  const [restoringArchive, setRestoringArchive] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [pendingSwitch, setPendingSwitch] = useState<(() => Promise<void> | void) | null>(null);

  // Rules structured mode vs markdown preview/edit
  const [rulesRawMode, setRulesRawMode] = useState(false);
  const [newRule, setNewRule] = useState('');

  // Topic creation
  const [newTopicName, setNewTopicName] = useState('');
  const [creatingTopic, setCreatingTopic] = useState(false);

  // Instant search
  const [query, setQuery] = useState('');
  const [includeArchiveSearch, setIncludeArchiveSearch] = useState(false);
  const [hits, setHits] = useState<MemorySearchHit[] | null>(null);
  const [searching, setSearching] = useState(false);

  // Snapshots rollback popover
  const [showSnapshots, setShowSnapshots] = useState(false);
  const [snapshots, setSnapshots] = useState<MemorySnapshotView[]>([]);

  const dirty = content !== savedContent;

  const loadMeta = useCallback(async () => {
    const bridge = window.opc;
    if (!bridge) return;
    const [nextStatus, nextDocs] = await Promise.all([
      bridge.memory.status().catch(() => null),
      bridge.memory.listDocs().catch(() => []),
    ]);
    if (nextStatus) setStatus(nextStatus);
    setDocs(nextDocs);
  }, []);

  const openDocument = useCallback(
    async (relPath: string, nextMode: MemoryEditorMode = 'preview') => {
      const bridge = window.opc;
      if (!bridge) return;
      setLoadingDoc(true);
      setActiveRelPath(relPath);
      setEditorMode(nextMode);
      setPendingSwitch(null);
      try {
        const detail = await bridge.memory.readDoc(relPath);
        setContent(detail.content);
        setSavedContent(detail.content);
      } catch (error) {
        setNotice({ kind: 'error', text: error instanceof Error ? error.message : String(error) });
      } finally {
        setLoadingDoc(false);
      }
    },
    [],
  );

  useEffect(() => {
    void loadMeta();
    void openDocument('USER.md', 'preview');
  }, [loadMeta, openDocument]);

  const topicAndDailyDocs = useMemo(
    () => docs.filter((d) => d.category === 'topic' || d.category === 'daily' || d.category === 'archive'),
    [docs],
  );

  const runWithUnsavedGuard = (action: () => Promise<void> | void) => {
    if (dirty) {
      setPendingSwitch(() => action);
      return;
    }
    setPendingSwitch(null);
    void action();
  };

  const applyTabSwitch = (next: MemoryTab) => {
    setTab(next);
    setNotice(null);
    setEditorMode('preview');
    if (next === 'user') {
      void openDocument('USER.md', 'preview');
    } else if (next === 'rules') {
      void openDocument('RULES.md', 'preview');
    } else if (next === 'playbook') {
      void openDocument('PLAYBOOK.md', 'preview');
    } else {
      const firstTopic = topicAndDailyDocs[0];
      if (firstTopic) {
        void openDocument(firstTopic.relPath, 'preview');
      } else {
        setActiveRelPath('');
        setContent('');
        setSavedContent('');
      }
    }
  };

  const switchTab = (next: MemoryTab) => {
    if (next === tab) return;
    runWithUnsavedGuard(() => applyTabSwitch(next));
  };

  const handleSave = async (nextText = content, targetPath = activeRelPath): Promise<boolean> => {
    const bridge = window.opc;
    if (!bridge || !targetPath) return false;
    setSaving(true);
    setNotice(null);
    try {
      const saved = await bridge.memory.writeDoc(targetPath, nextText);
      setContent(saved.content);
      setSavedContent(saved.content);
      await loadMeta();
      setNotice({ kind: 'ok', text: `${t('settings.memory.saved')} · ${targetPath}` });
      return true;
    } catch (error) {
      setNotice({ kind: 'error', text: error instanceof Error ? error.message : String(error) });
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleReflectNow = async () => {
    const bridge = window.opc;
    if (!bridge || reflecting) return;
    setReflecting(true);
    setNotice(null);
    try {
      const run = await bridge.memory.reflectNow();
      await loadMeta();
      if (activeRelPath) await openDocument(activeRelPath, editorMode);
      setNotice({
        kind: run.status === 'failed' ? 'error' : 'ok',
        text: run.error ? `${run.summary}：${run.error}` : run.summary,
      });
    } catch (error) {
      setNotice({ kind: 'error', text: error instanceof Error ? error.message : String(error) });
    } finally {
      setReflecting(false);
    }
  };

  const handleSearch = async (text: string, withArchive = includeArchiveSearch) => {
    setQuery(text);
    const trimmed = text.trim();
    if (!trimmed) {
      setHits(null);
      return;
    }
    const bridge = window.opc;
    if (!bridge) return;
    setSearching(true);
    try {
      const results = await bridge.memory.search(trimmed, 10, withArchive);
      setHits(results);
    } finally {
      setSearching(false);
    }
  };

  const handleToggleArchiveSearch = (checked: boolean) => {
    setIncludeArchiveSearch(checked);
    if (query.trim()) {
      void handleSearch(query, checked);
    }
  };

  const handleRestoreArchive = async (relPath: string) => {
    const bridge = window.opc;
    if (!bridge || restoringArchive || !relPath.startsWith('archive/')) return;
    setRestoringArchive(true);
    setNotice(null);
    try {
      const res = await bridge.memory.restoreArchive(relPath);
      if (!res.ok) {
        setNotice({ kind: 'error', text: res.reason ?? '恢复失败' });
        return;
      }
      await loadMeta();
      const target = res.targetRelPath;
      if (target) {
        const nextTab: MemoryTab =
          target === 'USER.md'
            ? 'user'
            : target === 'RULES.md'
              ? 'rules'
              : target === 'PLAYBOOK.md'
                ? 'playbook'
                : 'topics';
        setTab(nextTab);
        await openDocument(target, 'preview');
      }
      setNotice({
        kind: 'ok',
        text: t('settings.memory.restoredNotice', { target: target ?? relPath }),
      });
    } catch (error) {
      setNotice({ kind: 'error', text: error instanceof Error ? error.message : String(error) });
    } finally {
      setRestoringArchive(false);
    }
  };

  const jumpToHit = (hit: MemorySearchHit) => {
    runWithUnsavedGuard(() => {
      setHits(null);
      setQuery('');
      const targetTab: MemoryTab =
        hit.category === 'user'
          ? 'user'
          : hit.category === 'rules'
            ? 'rules'
            : hit.category === 'playbook'
              ? 'playbook'
              : 'topics';
      setTab(targetTab);
      void openDocument(hit.relPath, 'preview');
    });
  };

  const toggleSnapshots = async () => {
    const next = !showSnapshots;
    setShowSnapshots(next);
    if (next && window.opc) {
      const rows = await window.opc.memory.listSnapshots().catch(() => []);
      setSnapshots(rows);
    }
  };

  const handleRollback = async (snapshotId: string) => {
    const bridge = window.opc;
    if (!bridge) return;
    const res = await bridge.memory.rollbackSnapshot(snapshotId);
    setShowSnapshots(false);
    if (!res.ok) {
      setNotice({ kind: 'error', text: res.reason ?? '回退失败' });
      return;
    }
    await loadMeta();
    if (res.relPath) {
      const nextTab: MemoryTab =
        res.relPath === 'USER.md'
          ? 'user'
          : res.relPath === 'RULES.md'
            ? 'rules'
            : res.relPath === 'PLAYBOOK.md'
              ? 'playbook'
              : 'topics';
      setTab(nextTab);
      await openDocument(res.relPath, 'preview');
    }
    setNotice({ kind: 'ok', text: `已回退 ${res.relPath ?? ''}` });
  };

  const ruleItems = useMemo(
    () => (activeRelPath === 'RULES.md' ? parseRuleLines(content) : []),
    [activeRelPath, content],
  );

  const playbookHeadings = useMemo(
    () => (activeRelPath === 'PLAYBOOK.md' ? parsePlaybookHeadings(content) : []),
    [activeRelPath, content],
  );

  const addRuleItem = (event?: FormEvent) => {
    event?.preventDefault();
    const trimmed = newRule.trim();
    if (!trimmed || saving) return;
    if (ruleItems.length >= (status?.maxRules ?? 20)) {
      setNotice({ kind: 'error', text: `铁律最多 ${status?.maxRules ?? 20} 条` });
      return;
    }
    const nextMd = buildRulesMarkdown([...ruleItems, trimmed]);
    setNewRule('');
    void handleSave(nextMd, 'RULES.md');
  };

  const removeRuleItem = (index: number) => {
    const next = ruleItems.filter((_, idx) => idx !== index);
    void handleSave(buildRulesMarkdown(next), 'RULES.md');
  };

  const createTopic = async (event?: FormEvent) => {
    event?.preventDefault();
    const name = newTopicName.trim();
    const bridge = window.opc;
    if (!name || !bridge || saving) return;
    const slug =
      name
        .toLowerCase()
        .replace(/[\s/\\]+/g, '-')
        .replace(/[^a-z0-9\u4e00-\u9fa5_-]/g, '')
        .slice(0, 48) || `topic-${Date.now()}`;
    const relPath = `topics/${slug}.md`;
    setCreatingTopic(false);
    setNewTopicName('');
    setTab('topics');
    await handleSave(`# ${name}\n\n- \n`, relPath);
    await openDocument(relPath, 'edit');
  };

  const deleteTopicOrDaily = async (relPath: string) => {
    const bridge = window.opc;
    if (!bridge) return;
    await bridge.memory.deleteDoc(relPath);
    await loadMeta();
    const remaining = docs.filter(
      (d) =>
        (d.category === 'topic' || d.category === 'daily' || d.category === 'archive') &&
        d.relPath !== relPath,
    );
    if (remaining[0]) {
      await openDocument(remaining[0].relPath, 'preview');
    } else {
      setActiveRelPath('');
      setContent('');
      setSavedContent('');
      setPendingSwitch(null);
    }
    setNotice({ kind: 'ok', text: `已删除 ${relPath}（可在快照中撤销）` });
  };

  const confirmPendingSaveAndSwitch = async () => {
    if (!pendingSwitch) return;
    const nextAction = pendingSwitch;
    const ok = await handleSave();
    if (!ok) return;
    setPendingSwitch(null);
    await nextAction();
  };

  const confirmPendingDiscardAndSwitch = () => {
    if (!pendingSwitch) return;
    const nextAction = pendingSwitch;
    setContent(savedContent);
    setPendingSwitch(null);
    void nextAction();
  };

  const activeDocMeta = docs.find((d) => d.relPath === activeRelPath);

  return (
    <>
      <PageHeader
        crumbs={[t('settings.title'), t('settings.group.behavior')]}
        title={t('settings.memory.title')}
        description={t('settings.memory.desc')}
        actions={
          <div className="relative flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={reflecting}
              onClick={() => void handleReflectNow()}
              className={buttonClass.primary}
            >
              <Sparkles className="size-3.5" aria-hidden="true" />
              {reflecting ? t('settings.memory.reflecting') : t('settings.memory.reflectNow')}
            </button>
            <button
              type="button"
              onClick={() => void window.opc?.memory.openFolder()}
              className={buttonClass.secondary}
            >
              <FolderOpen className="size-3.5" aria-hidden="true" />
              {t('settings.memory.openFolder')}
            </button>
            <button
              type="button"
              aria-expanded={showSnapshots}
              onClick={() => void toggleSnapshots()}
              className={buttonClass.secondary}
            >
              <History className="size-3.5" aria-hidden="true" />
              {t('settings.memory.snapshots')}
            </button>

            {showSnapshots ? (
              <div className="absolute top-10 right-0 z-30 w-80 overflow-hidden rounded-xl border border-line bg-surface shadow-lg">
                <div className="flex items-center justify-between border-b border-line px-3.5 py-2.5 text-xs font-medium text-ink">
                  <span>{t('settings.memory.snapshots')}</span>
                  <button
                    type="button"
                    aria-label={t('common.close', { defaultValue: 'Close' })}
                    onClick={() => setShowSnapshots(false)}
                    className="rounded p-0.5 text-ink-tertiary hover:text-ink"
                  >
                    <X className="size-3.5" aria-hidden="true" />
                  </button>
                </div>
                <div className="max-h-64 overflow-y-auto">
                  {snapshots.length === 0 ? (
                    <p className="px-3.5 py-4 text-xs text-ink-tertiary">
                      {t('settings.memory.noSnapshots')}
                    </p>
                  ) : (
                    snapshots.map((snap) => (
                      <div
                        key={snap.id}
                        className="flex items-center justify-between gap-2 border-t border-line/60 px-3.5 py-2 text-xs first:border-t-0"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-mono text-ink">{snap.relPath}</div>
                          <div className="truncate text-[11px] text-ink-tertiary">
                            {formatAppDate(snap.createdAt)} · {snap.reason}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleRollback(snap.id)}
                          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-line px-2 py-1 text-[11px] font-medium text-ink-secondary hover:bg-surface-hover hover:text-ink"
                        >
                          <RotateCcw className="size-3" aria-hidden="true" />
                          回退
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            ) : null}
          </div>
        }
      />

      {/* Search + live status strip */}
      <div className="mb-4 space-y-2.5">
        <search className="relative block">
          <div className="flex items-center gap-1.5 rounded-xl border border-line bg-surface pr-1.5 pl-3 transition-colors focus-within:border-accent">
            <Search
              className="pointer-events-none size-3.5 shrink-0 text-ink-quaternary"
              aria-hidden="true"
            />
            <label htmlFor={searchInputId} className="sr-only">
              {t('settings.memory.searchPlaceholder')}
            </label>
            <input
              id={searchInputId}
              type="search"
              value={query}
              onChange={(e) => void handleSearch(e.target.value)}
              placeholder={t('settings.memory.searchPlaceholder')}
              className="min-w-0 flex-1 bg-transparent py-2 text-sm text-ink placeholder:text-ink-quaternary focus:outline-none [&::-webkit-search-cancel-button]:hidden"
            />
            {query ? (
              <button
                type="button"
                onClick={() => void handleSearch('')}
                aria-label={t('settings.memory.clearSearch')}
                className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-ink-quaternary transition-colors hover:bg-surface-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            ) : null}
            <span className="h-4 w-px shrink-0 bg-line" aria-hidden="true" />
            <button
              type="button"
              data-testid="memory-search-archive-toggle"
              aria-pressed={includeArchiveSearch}
              onClick={() => handleToggleArchiveSearch(!includeArchiveSearch)}
              className={cn(
                'inline-flex min-h-7 shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent',
                includeArchiveSearch
                  ? 'bg-accent-soft font-medium text-accent-ink ring-1 ring-inset ring-accent/25'
                  : 'text-ink-tertiary hover:bg-surface-hover hover:text-ink',
              )}
            >
              <Archive className="size-3.5 shrink-0" aria-hidden="true" />
              <span>{t('settings.memory.includeArchive')}</span>
              {(status?.health?.archiveDocCount ?? 0) > 0 ? (
                <span
                  className={cn(
                    'font-mono text-[11px] tabular-nums',
                    includeArchiveSearch ? 'text-accent-ink/80' : 'text-ink-quaternary',
                  )}
                >
                  {status?.health?.archiveDocCount}
                </span>
              ) : null}
            </button>
          </div>
          {hits !== null ? (
            <div className="mt-1.5 overflow-hidden rounded-xl border border-line bg-surface shadow-sm">
              {searching ? (
                <p className="px-4 py-3 text-xs text-ink-tertiary">搜索中…</p>
              ) : hits.length === 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs text-ink-tertiary">
                  <span>未找到匹配的记忆片段</span>
                  {!includeArchiveSearch && (status?.health?.archiveDocCount ?? 0) > 0 ? (
                    <button
                      type="button"
                      onClick={() => handleToggleArchiveSearch(true)}
                      className="inline-flex min-h-6 items-center gap-1 rounded-md px-2 py-0.5 font-medium text-accent-ink transition-colors hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
                    >
                      <Archive className="size-3" aria-hidden="true" />
                      {t('settings.memory.searchTryIncludeArchive')}
                    </button>
                  ) : null}
                </div>
              ) : (
                <ul className="divide-y divide-line">
                  {hits.map((hit) => (
                    <li key={hit.id}>
                      <button
                        type="button"
                        onClick={() => jumpToHit(hit)}
                        className="block w-full px-4 py-2.5 text-left transition-colors hover:bg-surface-hover"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-medium text-ink">
                            {hit.category === 'archive' ? `[${t('settings.memory.archiveTag')}] ` : ''}
                            {hit.docTitle} · {hit.sectionTitle}
                          </span>
                          <span className="font-mono text-[11px] text-ink-quaternary">
                            {hit.relPath} · score {hit.score.toFixed(2)}
                          </span>
                        </div>
                        <p className="mt-1 line-clamp-2 text-xs text-ink-secondary">{hit.snippet}</p>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}
        </search>

        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-ink-tertiary">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>
              铁律配额：<strong className="font-mono text-ink">{status?.ruleCount ?? 0}</strong> /{' '}
              {status?.maxRules ?? 20}
            </span>
            {status?.health ? (
              <>
                <span
                  title={t('settings.memory.playbookQuotaHint', {
                    soft: status.health.softMaxPlaybook,
                    max: status.health.maxPlaybook,
                  })}
                >
                  {t('settings.memory.playbookQuota')}：
                  <strong
                    className={cn(
                      'font-mono',
                      status.health.playbookCount >= status.health.softMaxPlaybook
                        ? 'text-warning'
                        : 'text-ink',
                    )}
                  >
                    {status.health.playbookCount}
                  </strong>{' '}
                  / {status.health.maxPlaybook} {t('settings.memory.playbookQuotaCapSuffix')}
                </span>
                <span>
                  {t('settings.memory.profileChars')}：
                  <strong className="font-mono text-ink">{status.health.userChars}</strong> /{' '}
                  {status.health.maxUserChars}
                </span>
                {status.health.archiveDocCount > 0 ? (
                  <span>
                    {t('settings.memory.archiveCount')}：
                    <strong className="font-mono text-ink">{status.health.archiveDocCount}</strong>
                  </span>
                ) : null}
              </>
            ) : null}
            <span>文档数：{status?.docCount ?? docs.length}</span>
            <span>待整理信号：{status?.pendingSignals ?? 0}</span>
            {status?.lastReflectedAt ? (
              <span>上次整理：{formatAppDate(status.lastReflectedAt)}</span>
            ) : null}
          </div>
          {notice ? (
            <span
              role={notice.kind === 'error' ? 'alert' : 'status'}
              className={cn(
                'text-xs font-medium',
                notice.kind === 'error' ? 'text-danger' : 'text-success',
              )}
            >
              {notice.text}
            </span>
          ) : null}
        </div>
      </div>

      {/* 4 Editorial Tabs */}
      <div className="mb-4 flex flex-wrap items-center gap-1.5 border-b border-line pb-2.5">
        {(
          [
            { id: 'user', label: t('settings.memory.tabs.user') },
            { id: 'rules', label: `${t('settings.memory.tabs.rules')} (${status?.ruleCount ?? 0}/20)` },
            { id: 'playbook', label: t('settings.memory.tabs.playbook') },
            { id: 'topics', label: `${t('settings.memory.tabs.topics')} (${topicAndDailyDocs.length})` },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={tab === item.id}
            onClick={() => switchTab(item.id)}
            className={cn(
              'rounded-lg px-3 py-1.5 text-xs font-medium transition-colors',
              tab === item.id
                ? 'bg-ink text-surface'
                : 'text-ink-secondary hover:bg-surface-hover hover:text-ink',
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Unsaved-change barrier if user switches tab/doc while editing */}
      {pendingSwitch ? (
        <div
          role="alert"
          className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/40 bg-warning/10 px-4 py-2.5 text-xs text-ink"
        >
          <span className="inline-flex items-center gap-2 font-medium">
            <AlertTriangle className="size-3.5 shrink-0 text-warning" aria-hidden="true" />
            <span>{t('settings.memory.unsavedPrompt')}</span>
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => void confirmPendingSaveAndSwitch()}
              className="rounded-md bg-accent px-2.5 py-1 text-xs font-medium text-white transition-colors hover:bg-accent-hover disabled:opacity-45"
            >
              {t('settings.memory.saveAndContinue')}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={confirmPendingDiscardAndSwitch}
              className="rounded-md border border-line bg-surface px-2.5 py-1 text-xs font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink disabled:opacity-45"
            >
              {t('settings.memory.discardAndContinue')}
            </button>
            <button
              type="button"
              onClick={() => setPendingSwitch(null)}
              className="rounded-md px-2 py-1 text-xs text-ink-tertiary transition-colors hover:text-ink"
            >
              {t('settings.memory.stayHere')}
            </button>
          </div>
        </div>
      ) : null}

      {/* Tab Content */}
      {tab === 'rules' && !rulesRawMode ? (
        <Section
          title="长期铁律（RULES.md）"
          description="用户明令禁止或长期要求的行为准则，上限 20 条，永不衰减，每轮注入给助手与执行体。"
          action={
            <button
              type="button"
              onClick={() => {
                setRulesRawMode(true);
                setEditorMode('preview');
              }}
              className={buttonClass.secondary}
            >
              <Eye className="size-3.5" aria-hidden="true" />
              {t('settings.memory.markdownView')}
            </button>
          }
        >
          <div className="p-4">
            <form onSubmit={(e) => addRuleItem(e)} className="mb-3 flex gap-2">
              <label htmlFor={newRuleInputId} className="sr-only">
                新增一条长期铁律
              </label>
              <input
                id={newRuleInputId}
                type="text"
                value={newRule}
                onChange={(e) => setNewRule(e.target.value)}
                placeholder="新增一条长期铁律（例如：所有接口错误必须返回明确中文提示）"
                className="min-w-0 flex-1 rounded-lg border border-line bg-surface-muted/50 px-3 py-1.5 text-sm text-ink placeholder:text-ink-quaternary focus:border-accent focus:bg-surface focus:outline-none"
              />
              <button
                type="submit"
                disabled={!newRule.trim() || saving}
                className={buttonClass.primary}
              >
                <Plus className="size-3.5" aria-hidden="true" />
                添加
              </button>
            </form>

            {ruleItems.length === 0 ? (
              <p className="py-6 text-center text-sm text-ink-tertiary">
                暂无铁律。当你在对话中说「以后都这样」或手动添加时，会记录在这里。
              </p>
            ) : (
              <ul className="divide-y divide-line rounded-xl border border-line">
                {ruleItems.map((rule, index) => (
                  <li
                    key={`${index}-${rule}`}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm"
                  >
                    <div className="flex min-w-0 items-baseline gap-2.5">
                      <span className="shrink-0 font-mono text-xs text-ink-quaternary">
                        #{index + 1}
                      </span>
                      <span className="break-words text-ink">{rule}</span>
                    </div>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => removeRuleItem(index)}
                      aria-label={`删除铁律 ${rule}`}
                      className="shrink-0 rounded-md p-1.5 text-ink-tertiary transition-colors hover:bg-danger/10 hover:text-danger"
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Section>
      ) : tab === 'topics' ? (
        <div className="grid grid-cols-1 gap-4 md:h-[600px] md:grid-cols-[260px_1fr]">
          <MemoryTopicsSidebar
            docs={topicAndDailyDocs}
            activeRelPath={activeRelPath}
            creatingTopic={creatingTopic}
            newTopicName={newTopicName}
            newTopicInputId={newTopicInputId}
            saving={saving}
            onToggleCreate={() => setCreatingTopic((v) => !v)}
            onNewTopicNameChange={setNewTopicName}
            onCreateTopic={(e) => void createTopic(e)}
            onSelect={(relPath) => {
              if (relPath === activeRelPath) return;
              runWithUnsavedGuard(() => openDocument(relPath, 'preview'));
            }}
            onDelete={(relPath) => void deleteTopicOrDaily(relPath)}
          />

          <MarkdownEditorCard
            relPath={activeRelPath}
            updatedAt={activeDocMeta?.updatedAt}
            mode={editorMode}
            onModeChange={setEditorMode}
            fillHeight
            headerExtra={
              activeRelPath.startsWith('archive/') ? (
                <button
                  type="button"
                  disabled={restoringArchive || saving}
                  onClick={() => void handleRestoreArchive(activeRelPath)}
                  className={buttonClass.secondary}
                >
                  <ArchiveRestore className="size-3.5" aria-hidden="true" />
                  {restoringArchive
                    ? t('settings.memory.restoringArchive')
                    : t('settings.memory.restoreArchive')}
                </button>
              ) : undefined
            }
            content={content}
            dirty={dirty}
            loading={loadingDoc}
            saving={saving}
            onChange={setContent}
            onDiscard={() => {
              setContent(savedContent);
              setPendingSwitch(null);
            }}
            onSave={() => void handleSave()}
            saveLabel={t('settings.memory.save')}
          />
        </div>
      ) : (
        <MarkdownEditorCard
          relPath={activeRelPath}
          updatedAt={activeDocMeta?.updatedAt}
          mode={editorMode}
          onModeChange={setEditorMode}
          description={
            tab === 'user'
              ? '记录身份背景、Windows/软件环境、沟通偏好与近期关注，精简保持在 1200 字以内。'
              : tab === 'playbook'
                ? '按「## 场景」沉淀具体避坑经验（避免：... → 正确做法：...），执行体遇同类任务时自动注入。'
                : '查看或直接编辑 RULES.md 全文内容，也可切换回结构化列表视图。'
          }
          chips={tab === 'playbook' ? playbookHeadings : undefined}
          headerExtra={
            tab === 'rules' ? (
              <button
                type="button"
                onClick={() => setRulesRawMode(false)}
                className={buttonClass.secondary}
              >
                {t('settings.memory.listView')}
              </button>
            ) : undefined
          }
          content={content}
          dirty={dirty}
          loading={loadingDoc}
          saving={saving}
          onChange={setContent}
          onDiscard={() => {
            setContent(savedContent);
            setPendingSwitch(null);
          }}
          onSave={() => void handleSave()}
          saveLabel={t('settings.memory.save')}
        />
      )}
    </>
  );
}

function pageIndexForDoc(
  docs: readonly MemoryDocSummary[],
  relPath: string,
  pageSize: number,
): number {
  if (!relPath) return 0;
  const idx = docs.findIndex((doc) => doc.relPath === relPath);
  return idx >= 0 ? Math.floor(idx / pageSize) : 0;
}

export function MemoryTopicsSidebar({
  docs,
  activeRelPath,
  creatingTopic = false,
  newTopicName = '',
  newTopicInputId = 'memory-new-topic',
  saving = false,
  pageSize = TOPICS_PAGE_SIZE,
  onToggleCreate,
  onNewTopicNameChange,
  onCreateTopic,
  onSelect,
  onDelete,
}: {
  docs: readonly MemoryDocSummary[];
  activeRelPath: string;
  creatingTopic?: boolean;
  newTopicName?: string;
  newTopicInputId?: string;
  saving?: boolean;
  pageSize?: number;
  onToggleCreate: () => void;
  onNewTopicNameChange: (value: string) => void;
  onCreateTopic: (event: FormEvent) => void;
  onSelect: (relPath: string) => void;
  onDelete: (relPath: string) => void;
}) {
  const { t } = useTranslation();
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'topic' | 'daily' | 'archive'>('all');
  const filteredDocs = useMemo(
    () =>
      categoryFilter === 'all' ? docs : docs.filter((doc) => doc.category === categoryFilter),
    [categoryFilter, docs],
  );
  const [page, setPage] = useState(() => pageIndexForDoc(filteredDocs, activeRelPath, pageSize));
  const [syncedActivePath, setSyncedActivePath] = useState(activeRelPath);
  if (activeRelPath !== syncedActivePath) {
    setSyncedActivePath(activeRelPath);
    const nextIdx = filteredDocs.findIndex((doc) => doc.relPath === activeRelPath);
    if (nextIdx >= 0) {
      setPage(Math.floor(nextIdx / pageSize));
    }
  }

  const totalPages = Math.max(1, Math.ceil(filteredDocs.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);

  const pageDocs = filteredDocs.slice(safePage * pageSize, (safePage + 1) * pageSize);

  return (
    <Section
      title={`${t('settings.memory.docsListTitle')} · ${filteredDocs.length}`}
      className="flex h-full min-h-0 flex-col"
      action={
        <button
          type="button"
          aria-expanded={creatingTopic}
          aria-label="新建专题"
          onClick={onToggleCreate}
          className="rounded-md p-1 text-ink-secondary hover:bg-surface-hover hover:text-ink"
          title="新建专题"
        >
          <FilePlus2 className="size-4" aria-hidden="true" />
        </button>
      }
    >
      <div className="flex min-h-0 flex-1 flex-col p-2">
        {docs.length > 0 ? (
          <div
            role="group"
            aria-label={t('settings.memory.docsFilterAria')}
            className="mb-2 flex shrink-0 flex-wrap gap-1 px-0.5"
          >
            {(
              [
                { id: 'all', label: t('settings.memory.docsFilterAll') },
                { id: 'topic', label: t('settings.memory.topicTag') },
                { id: 'daily', label: t('settings.memory.dailyTag') },
                { id: 'archive', label: t('settings.memory.archiveTag') },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                data-testid={`memory-docs-filter-${opt.id}`}
                aria-pressed={categoryFilter === opt.id}
                onClick={() => {
                  setCategoryFilter(opt.id);
                  setPage(0);
                }}
                className={cn(
                  'min-h-6 rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors',
                  categoryFilter === opt.id
                    ? 'bg-ink text-surface'
                    : 'bg-surface-muted/60 text-ink-secondary hover:bg-surface-hover hover:text-ink',
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
        ) : null}

        {creatingTopic ? (
          <form onSubmit={onCreateTopic} className="mb-2 flex shrink-0 gap-1.5 p-1">
            <label htmlFor={newTopicInputId} className="sr-only">
              新建专题名称
            </label>
            <input
              id={newTopicInputId}
              type="text"
              value={newTopicName}
              onChange={(e) => onNewTopicNameChange(e.target.value)}
              placeholder="专题名，如 opc-架构"
              className="min-w-0 flex-1 rounded-md border border-line bg-surface-muted/50 px-2 py-1 text-xs text-ink focus:border-accent focus:bg-surface focus:outline-none"
            />
            <button
              type="submit"
              disabled={!newTopicName.trim() || saving}
              className="rounded-md bg-ink px-2 py-1 text-xs font-medium text-surface disabled:opacity-45"
            >
              创建
            </button>
          </form>
        ) : null}

        {filteredDocs.length === 0 ? (
          <p className="flex flex-1 items-center justify-center px-2 py-6 text-center text-xs text-ink-tertiary">
            {t('settings.memory.docsEmpty')}
          </p>
        ) : (
          <ul
            data-testid="memory-topics-list"
            className="max-h-[480px] min-h-0 flex-1 space-y-1 overflow-y-auto pr-0.5 md:max-h-none"
          >
            {pageDocs.map((doc) => {
              const active = activeRelPath === doc.relPath;
              const isDaily = doc.category === 'daily';
              const isArchive = doc.category === 'archive';
              return (
                <li
                  key={doc.relPath}
                  data-testid="memory-topic-row"
                  data-active={active ? 'true' : undefined}
                  className={cn(
                    'group flex items-center gap-1 rounded-lg pr-1',
                    active
                      ? 'bg-surface-active text-ink'
                      : 'text-ink-secondary hover:bg-surface-hover hover:text-ink',
                  )}
                >
                  <button
                    type="button"
                    aria-current={active ? 'true' : undefined}
                    onClick={() => onSelect(doc.relPath)}
                    className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium"
                  >
                    {isArchive ? (
                      <Archive
                        className={cn(
                          'size-3.5 shrink-0',
                          active ? 'text-accent-ink' : 'text-ink-quaternary',
                        )}
                        aria-hidden="true"
                      />
                    ) : isDaily ? (
                      <CalendarDays
                        className={cn(
                          'size-3.5 shrink-0',
                          active ? 'text-accent-ink' : 'text-ink-quaternary',
                        )}
                        aria-hidden="true"
                      />
                    ) : (
                      <BookOpen
                        className={cn(
                          'size-3.5 shrink-0',
                          active ? 'text-accent-ink' : 'text-ink-quaternary',
                        )}
                        aria-hidden="true"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="truncate">{doc.title}</span>
                        <span className="shrink-0 rounded bg-surface-muted/80 px-1 py-px text-[10px] font-normal text-ink-tertiary">
                          {isArchive
                            ? t('settings.memory.archiveTag')
                            : isDaily
                              ? t('settings.memory.dailyTag')
                              : t('settings.memory.topicTag')}
                        </span>
                      </div>
                      <div className="truncate font-mono text-[10px] font-normal text-ink-quaternary">
                        {doc.relPath}
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    aria-label={`删除文档 ${doc.title}`}
                    onClick={() => onDelete(doc.relPath)}
                    className="shrink-0 rounded p-1 text-ink-quaternary opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 focus-visible:opacity-100 hover:text-danger"
                    title="删除文档"
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {totalPages > 1 ? (
        <nav
          aria-label={t('settings.memory.docsPaginationAria')}
          data-testid="memory-topics-pagination"
          className="mt-auto flex shrink-0 items-center justify-between gap-2 border-t border-line px-3 py-2 text-xs text-ink-tertiary"
        >
          <span className="font-mono text-[11px] tabular-nums">
            {t('settings.memory.pageSummary', {
              page: safePage + 1,
              total: totalPages,
            })}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              data-testid="memory-topics-prev"
              disabled={safePage === 0}
              onClick={() => setPage(safePage - 1)}
              aria-label={t('settings.memory.prevPage')}
              title={t('settings.memory.prevPage')}
              className="inline-flex size-7 items-center justify-center rounded-md border border-line bg-surface text-ink-secondary transition-colors hover:border-line-strong hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronLeft className="size-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              data-testid="memory-topics-next"
              disabled={safePage >= totalPages - 1}
              onClick={() => setPage(safePage + 1)}
              aria-label={t('settings.memory.nextPage')}
              title={t('settings.memory.nextPage')}
              className="inline-flex size-7 items-center justify-center rounded-md border border-line bg-surface text-ink-secondary transition-colors hover:border-line-strong hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronRight className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        </nav>
      ) : null}
    </Section>
  );
}

const MEMORY_MARKDOWN_COMPONENTS: MarkdownComponents = {
  a: ({ href, children }) => (
    <a
      href={href}
      className="break-all text-accent-ink underline decoration-accent/35 underline-offset-2 hover:text-accent"
      onClick={(event) => {
        event.preventDefault();
        if (href && /^https?:\/\//i.test(href)) {
          void window.opc?.app.openExternal(href);
        }
      }}
    >
      {children}
    </a>
  ),
  pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
  table: ({ children }) => <MarkdownTable>{children}</MarkdownTable>,
  th: ({ children }) => (
    <th className="border-b border-line bg-surface-muted/70 px-3.5 py-2 text-left text-[12px] font-semibold text-ink-secondary">
      {children}
    </th>
  ),
  td: ({ children }) => (
    <td className="border-t border-line/70 px-3.5 py-2.5 align-top text-ink">{children}</td>
  ),
  blockquote: (props) => <MarkdownBlockquote {...props} />,
};

export function MarkdownEditorCard({
  relPath,
  updatedAt,
  description,
  chips,
  headerExtra,
  mode,
  onModeChange,
  fillHeight = false,
  content,
  dirty,
  loading,
  saving,
  onChange,
  onDiscard,
  onSave,
  saveLabel,
}: {
  relPath: string;
  updatedAt?: number;
  description?: string;
  chips?: string[];
  headerExtra?: ReactNode;
  mode: MemoryEditorMode;
  onModeChange: (next: MemoryEditorMode) => void;
  fillHeight?: boolean;
  content: string;
  dirty: boolean;
  loading: boolean;
  saving: boolean;
  onChange: (value: string) => void;
  onDiscard?: () => void;
  onSave: () => void;
  saveLabel: string;
}) {
  const { t } = useTranslation();
  const editorId = useId();
  const previewRef = useRef<HTMLDivElement | null>(null);
  const [pendingHeadingJump, setPendingHeadingJump] = useState<{
    heading: string;
    occurrence: number;
  } | null>(null);
  const previewMarkdown = useMemo(() => stripMarkdownComments(content), [content]);

  const scrollToHeading = useCallback((heading: string, occurrence: number) => {
    const container = previewRef.current;
    if (!container) return false;
    const matches = Array.from(container.querySelectorAll('h2')).filter(
      (node) => node.textContent?.trim() === heading,
    );
    const target = matches[occurrence] ?? matches[0];
    if (!target) return false;
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return true;
  }, []);

  useEffect(() => {
    if (mode !== 'preview' || !pendingHeadingJump) return;
    const frame = window.requestAnimationFrame(() => {
      scrollToHeading(pendingHeadingJump.heading, pendingHeadingJump.occurrence);
      setPendingHeadingJump(null);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [mode, pendingHeadingJump, scrollToHeading]);

  if (!relPath) {
    return (
      <Section
        title="选择或新建一篇文档"
        className={cn(fillHeight && 'flex h-full min-h-0 flex-col')}
      >
        <p
          className={cn(
            'px-4 py-10 text-center text-sm text-ink-tertiary',
            fillHeight && 'flex flex-1 items-center justify-center',
          )}
        >
          从左侧选择专题/日志，或点击右上角图标新建一篇专题笔记。
        </p>
      </Section>
    );
  }

  const handleHeadingChipClick = (heading: string, chipIndex: number) => {
    let occurrence = 0;
    if (chips) {
      for (let i = 0; i < chipIndex; i += 1) {
        if (chips[i] === heading) occurrence += 1;
      }
    }
    if (mode !== 'preview') {
      setPendingHeadingJump({ heading, occurrence });
      onModeChange('preview');
      return;
    }
    scrollToHeading(heading, occurrence);
  };

  const handleEditorKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      if (dirty && !saving && !loading) {
        onSave();
      }
    }
  };

  return (
    <Section
      title={relPath}
      description={
        description ??
        (updatedAt ? `最近更新：${formatAppDate(updatedAt)}` : undefined)
      }
      className={cn(fillHeight && 'flex h-full min-h-0 flex-col')}
      action={
        <div className="flex flex-wrap items-center justify-end gap-2">
          {dirty ? (
            <span className="rounded-full border border-warning/35 bg-warning/10 px-2 py-0.5 text-[11px] font-medium text-warning">
              {t('settings.memory.unsavedBadge')}
            </span>
          ) : null}

          <div
            role="group"
            aria-label={t('settings.memory.viewModeAria')}
            className="inline-flex items-center rounded-lg border border-line bg-surface-muted/75 p-0.5"
          >
            <button
              type="button"
              data-testid="memory-mode-preview"
              aria-pressed={mode === 'preview'}
              onClick={() => onModeChange('preview')}
              className={cn(
                'inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                mode === 'preview'
                  ? 'bg-surface text-ink shadow-card'
                  : 'text-ink-tertiary hover:text-ink',
              )}
            >
              <Eye className="size-3.5" aria-hidden="true" />
              <span>{t('settings.memory.previewMode')}</span>
            </button>
            <button
              type="button"
              data-testid="memory-mode-edit"
              aria-pressed={mode === 'edit'}
              onClick={() => onModeChange('edit')}
              className={cn(
                'inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                mode === 'edit'
                  ? 'bg-surface text-ink shadow-card'
                  : 'text-ink-tertiary hover:text-ink',
              )}
            >
              <Pencil className="size-3.5" aria-hidden="true" />
              <span>{t('settings.memory.editMode')}</span>
            </button>
          </div>

          {headerExtra}

          {dirty && onDiscard ? (
            <button
              type="button"
              disabled={saving || loading}
              onClick={onDiscard}
              className={buttonClass.secondary}
            >
              <RotateCcw className="size-3.5" aria-hidden="true" />
              {t('settings.memory.discard')}
            </button>
          ) : null}

          <button
            type="button"
            data-testid="memory-save"
            disabled={!dirty || saving || loading}
            onClick={onSave}
            className={dirty ? buttonClass.primary : buttonClass.secondary}
          >
            <Save className="size-3.5" aria-hidden="true" />
            {saving ? t('settings.memory.saving') : saveLabel}
          </button>
        </div>
      }
    >
      {chips && chips.length > 0 ? (
        <div className="flex shrink-0 flex-wrap gap-1.5 border-b border-line bg-surface-muted/30 px-4 py-2.5">
          {chips.map((heading, idx) => (
            <button
              key={`${idx}-${heading}`}
              type="button"
              onClick={() => handleHeadingChipClick(heading, idx)}
              className="rounded-md border border-line bg-surface px-2 py-0.5 text-[11px] text-ink-secondary transition-colors hover:border-accent/45 hover:bg-accent-soft hover:text-accent-ink"
            >
              ## {heading}
            </button>
          ))}
        </div>
      ) : null}

      {loading && !content ? (
        <p
          className={cn(
            'px-5 py-12 text-center text-xs text-ink-tertiary',
            fillHeight ? 'flex min-h-0 flex-1 items-center justify-center' : 'min-h-[360px]',
          )}
        >
          {t('settings.memory.loadingDoc')}
        </p>
      ) : mode === 'preview' ? (
        previewMarkdown ? (
          <div
            ref={previewRef}
            data-testid="memory-markdown-preview"
            aria-busy={loading || undefined}
            className={cn(
              'overflow-y-auto px-5 py-4',
              fillHeight ? 'min-h-0 flex-1' : 'min-h-[360px] max-h-[620px]',
            )}
          >
            <article className="opc-assistant-content text-[13.5px] leading-relaxed text-ink">
              <ReactMarkdown
                remarkPlugins={REMARK_PLUGINS}
                rehypePlugins={REHYPE_PLUGINS}
                components={MEMORY_MARKDOWN_COMPONENTS}
              >
                {previewMarkdown}
              </ReactMarkdown>
            </article>
          </div>
        ) : (
          <div
            data-testid="memory-markdown-empty"
            className={cn(
              'flex flex-col items-center justify-center gap-3 px-5 py-10 text-center',
              fillHeight ? 'min-h-0 flex-1' : 'min-h-[260px]',
            )}
          >
            <p className="text-sm text-ink-tertiary">{t('settings.memory.emptyDocHint')}</p>
            <button
              type="button"
              onClick={() => onModeChange('edit')}
              className={buttonClass.secondary}
            >
              <Pencil className="size-3.5" aria-hidden="true" />
              {t('settings.memory.switchToEdit')}
            </button>
          </div>
        )
      ) : (
        <div
          className={cn(
            'p-4',
            fillHeight ? 'flex min-h-0 flex-1 flex-col gap-2' : 'space-y-2',
          )}
        >
          <label htmlFor={editorId} className="sr-only">
            {t('settings.memory.editorAria')}
          </label>
          <textarea
            id={editorId}
            data-testid="memory-markdown-editor"
            value={content}
            disabled={loading}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={handleEditorKeyDown}
            rows={18}
            spellCheck={false}
            className={cn(
              'w-full resize-y rounded-xl border border-line bg-surface-muted/45 p-3.5 font-mono text-[13px] leading-relaxed text-ink focus:border-accent focus:bg-surface focus:outline-none',
              fillHeight && 'min-h-[260px] flex-1',
            )}
          />
          <div className="flex shrink-0 items-center justify-end text-[11px] text-ink-quaternary">
            <span>{t('settings.memory.saveShortcutHint')}</span>
          </div>
        </div>
      )}
    </Section>
  );
}
