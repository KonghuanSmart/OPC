import path from "node:path";
import type { Context } from "@earendil-works/chord/context";
import type { Harness, Registry, ToolRegistration } from "@earendil-works/pi-durable";
import { createRegistry } from "@earendil-works/pi-durable";
import { resolveToolActionKind } from "@opc/shared/buddyActions";
import {
  DEFAULT_COMPACTION_SETTINGS,
  effectiveContextWindow,
  type ChannelTargetView,
  type ChatAttachmentRef,
  type ChatContentBlock,
  type ModelRef,
  type ObservatoryRouterEvent,
  type PricingMode,
  type RouterContextStats,
  type RouterObservatoryState,
  type RouterResponse,
  type TaskContract,
  type TriagePolicy,
  type TriggerEvent,
} from "@opc/shared/domain";
import type { CompanyDatabase } from "../data/companyDatabase";
import type { RouterScheduleRepository } from "../data/routerScheduleRepository";
import type { UsageRepository } from "../data/usageRepository";
import type { FaultSink } from "../data/systemEventRepository";
import { buildRouterCompactionSettings } from "../work/contextHygiene";
import { TaskRepository } from "../data/taskRepository";
import { ThreadRepository } from "../data/threadRepository";
import type { FactService } from "../memory/factService";
import type { MarkdownMemoryStore } from "../memory/markdownMemoryStore";
import type { MemoryReflector } from "../memory/memoryReflector";
import type { MemorySearchIndex } from "../memory/memorySearchIndex";
import type { DecisionService } from "../models/decisionService";
import type { ModelConfigService } from "../models/modelConfigService";
import { createCacheDiagnosticsExtension } from "../models/cacheDiagnostics";
import { createToolCallStopReasonCompatExtension } from "../models/toolCallCompat";
import { Router } from "./router";
import { pickRouterModel } from "./routerModel";
import { RouterSession } from "./routerSession";
import { createRouterTraceExtension, RouterTraceCollector } from "./routerTrace";
import { openRouterStorage } from "./routerStorage";
import { createRouterTools, type LineSummary } from "./routerTools";
import type { AssistantToolsService } from "../assistant/assistantTools";
import type { ChannelStore } from "../channels/store";
import {
  createDecisionGate,
  keepAll,
  type SemanticScreener,
} from "./semanticGate";
import { bodyOf, createFastPath } from "./triage";
import { calculateTokenCost, resolveChargedCost } from "../work/usage";
import { unfinishedReason, unfinishedTasksOf } from "./threadBusy";
import type { OpenLineInput, OpenLineResult } from "./workDispatch";
import type { TriggerReplyTarget } from "@opc/shared/domain";
import { renderTrace } from "../work/trace";
import {
  formatReportLine,
  formatReportStatusTag,
  summarizeThreadLatestActivity,
} from "./routerRecallFormat";
import type { RouterWorkerCapability } from "./routerCapabilities";
import type { RealtimeFlowService } from "../realtime/service";

/**
 * 把 Router 装起来。
 *
 * 这里回答一个很容易被糊弄过去的问题：**Router 到底是不是一个真的会话？**
 *
 * 是。它有一份自己的 sqlite（`agents/router.sqlite`）、一个常驻的 conversation、
 * 一套只属于它的工具、自己的模型与 thinking、自己的压缩策略。进程重启后它记得
 * 之前发生过什么。它没有 bash、没有文件读写——按 §2.1，Router 是序点不是人手。
 *
 * 同时它**不是**聊天窗口：你看不到它的推理，只看到 `reply_to_user` 说出去的话。
 * 这个区分就是 v1 那个"单会话阻塞"和 v2 双层架构的分界线。
 */

export interface RouterHostDeps {
  db: CompanyDatabase;
  /** Use the application's shared repository so report observers see worker results. */
  threads?: ThreadRepository;
  /** 系统故障的去处（`system_event`）。没有就只打到控制台。 */
  faults?: FaultSink;
  /** Router 自己的运行时目录（与执行体分开，互不污染）。 */
  agentsDir: string;
  workspaceDir: string;
  modelConfig?: ModelConfigService;
  /** 执行体的环境（PATH 里的 node/python）；Router 用不到，但 pi 要一个 env。 */
  envFor: () => Record<string, string>;
  context: () => Promise<Context>;
  /** 派活：开线 + 建任务 + 启动，立刻返回。 */
  openLine: (input: OpenLineInput) => OpenLineResult;
  /** 对你说话。 */
  /** Desktop fallback; external sends can be injected without coupling Router to SDKs. */
  reply: (
    response: RouterResponse,
    target?: TriggerReplyTarget,
    content?: ChatContentBlock[],
  ) => void | Promise<void>;
  /** Optional desktop-only stream for the Router's plain-text final answer. */
  streamReply?: (event: {
    type: "delta" | "clear" | "finish";
    text?: string;
  }) => void;
  /** User-facing assistant lifecycle phase and optional direct tool activity hint. */
  onActivity?: (
    phase:
      | "thinking"
      | "delegating"
      | "working"
      | "organizing"
      | "typing"
      | "completed"
      | "error",
    meta?: { toolName?: string; detail?: string },
  ) => void;
  /** Optional platform sender. If absent, a targeted reply falls back to desktop and logs. */
  externalReply?: (
    target: TriggerReplyTarget,
    response: RouterResponse,
    fallbackText: string,
  ) => void | Promise<void>;
  /** Proactive external-channel tools exposed to Router when channels are wired. */
  channels?: {
    listTargets(): ChannelTargetView[];
    sendMessage(input: {
      address: string;
      text: string;
      filePaths?: string[];
    }): Promise<{ ok: boolean; messageId?: string; error?: string }>;
  };
  /** 中途改方向。`live` 是"真的插进正在跑的会话"的条数。 */
  steer?: (
    threadId: string,
    note: string,
    options?: {
      updatedObjective?: string;
      updatedOutputs?: TaskContract["outputs"];
      attachments?: ChatAttachmentRef[];
    },
  ) => Promise<{ ok: boolean; reason?: string; live: number; queued: number; continuedTaskId?: string }>;
  /** 在已有工作线上追加改动或转向（Living Worker）。 */
  continueLine?: (input: {
    threadId: string;
    instruction: string;
    mode: "append" | "pivot";
    updatedOutputs?: TaskContract["outputs"];
    acceptance?: TaskContract["acceptance"];
    attachments?: ChatAttachmentRef[];
  }) => Promise<
    | { ok: true; threadId: string; taskId: string | null; workerId?: string; mode: "append" | "pivot" | "steered" }
    | { ok: false; reason: string }
  >;
  /** 立即中止某条工作线上正在运行的任务。 */
  abortLine?: (
    threadId: string,
    reason: string,
    options?: { closeThread?: boolean },
  ) => Promise<{ ok: boolean; abortedTasks?: number; reason?: string }>;
  /** Optional hook called when `close_line` retires a thread worker so its SQLite/MCP runtime is evicted immediately. */
  onWorkerRetired?: (workerId: string) => void;
  /** 两层过滤怎么配（§3.1）；每一轮都重新读，改完立刻生效。 */
  policy: () => TriagePolicy;
  /** 语义门用的分类器。没配（或没模型）时这一层自然关掉。 */
  decisions?: DecisionService;
  /** Pure Markdown-first memory store (`<userData>/memory/`). */
  memoryStore?: MarkdownMemoryStore;
  /** Pure in-memory BM25 + CJK 2-gram search index. */
  memoryIndex?: MemorySearchIndex;
  /** Incremental conversation & signal reflector flushed on compact/reset. */
  memoryReflector?: MemoryReflector;
  /** 工作台的规矩：`fact` 的 global 那几条，每轮带进 Router 的上下文。 */
  facts?: FactService;
  /** User-owned response preferences, read every turn so changes apply immediately. */
  personalPreferences?: () => {
    tone: string;
    detail: string;
    instructions: string;
    assistantName?: string;
  };
  /** Dynamic metadata-only Worker tool directory; Router never receives the tools. */
  workerCapabilities?: () =>
    | readonly RouterWorkerCapability[]
    | Promise<readonly RouterWorkerCapability[]>;
  assistantTools?: AssistantToolsService;
  channelStore?: ChannelStore;
  usageRepository?: UsageRepository;
  pricingMode?: () => PricingMode;
  schedules?: RouterScheduleRepository;
  realtimeFlows?: RealtimeFlowService;
}

export interface RouterHost {
  router: Router;
  session: RouterSession;
  /** 一轮调度。定时器和 IPC 都调它。 */
  tick: () => ReturnType<Router["tick"]>;
  settle: () => Promise<void>;
  interrupt: (reason?: string, options?: { requeue?: boolean }) => Promise<boolean>;
  contextStats: () => Promise<RouterContextStats>;
  compactContext: () => Promise<{ ok: boolean; reason?: string }>;
  resetContext: (
    options?: string | { handoff?: string; reflectMemory?: boolean },
  ) => Promise<{ ok: boolean; reason?: string }>;
  observatoryState: () => Promise<RouterObservatoryState>;
  subscribeObservatory: (
    listener: (event: ObservatoryRouterEvent) => void,
  ) => () => void;
  /** Closes the underlying Router SQLite harness cleanly on app shutdown. */
  close: () => Promise<void>;
}

export function shouldRepairMissingReply(
  hasResponse: boolean,
  openedLine: boolean,
  hasDirectText = false,
): boolean {
  return !hasResponse && !openedLine && !hasDirectText;
}

export function createRouterHost(deps: RouterHostDeps): RouterHost {
  const threads = deps.threads ?? new ThreadRepository(deps.db);
  const tasks = new TaskRepository(deps.db);
  const traceCollector = new RouterTraceCollector();

  /**
   * Router 的模型：显式配的 `router` 一档优先，没配就跟随执行体的默认模型。
   *
   * 每轮重新读（`RouterSession.reconfigure`），所以设置里换完下一轮生效，不用重启。
   */
  const model = (): ModelRef | null =>
    pickRouterModel(deps.modelConfig?.getDefaults());

  let harnessPromise: Promise<Harness> | null = null;
  const harness = async (): Promise<Harness> => {
    await deps.modelConfig?.ensureLiveModels();
    harnessPromise ??= openRouterHarness(deps, registry());
    return harnessPromise;
  };
  const resetHarness = async (): Promise<void> => {
    const current = harnessPromise;
    harnessPromise = null;
    if (!current) return;
    const opened = await current.catch(() => null);
    if (!opened) return;
    await opened.close((await deps.context()) as never).catch(() => undefined);
  };

  // The target set belongs to the input currently being processed. Router tools can
  // only select one of these exact addresses; arbitrary model-supplied destinations
  // are never trusted.
  let activeReplyTargets: readonly TriggerReplyTarget[] = [];
  let openedLineThisTurn = false;
  let handledAsyncActionThisTurn = false;
  /** Attachments belonging to the current Router input. They are copied into
   * every newly opened line unless the model already supplied the same refs. */
  let activeInputAttachments: readonly ChatAttachmentRef[] = [];
  let routerGithubTools: readonly ToolRegistration[] = [];
  const isQqGroupOnlyTurn = (): boolean =>
    activeReplyTargets.length > 0 &&
    activeReplyTargets.every((target) => isQqGroupTarget(target));
  const isQqGroupThread = (threadId: string): boolean =>
    isQqGroupThreadKey(threads.getThread(threadId)?.threadKey);

  const routerContextWindow = (): number => {
    const selected = model();
    if (!selected || !deps.modelConfig) return effectiveContextWindow(undefined);
    const provider = deps.modelConfig.listProviders().find((p) => p.id === selected.providerId);
    const entry = provider?.models.find((m) => m.id === selected.modelId);
    return effectiveContextWindow(entry?.contextWindow);
  };

  const session = new RouterSession({
    harness,
    resetHarness,
    context: () => deps.context() as Promise<unknown>,
    model,
    thinking: () => deps.modelConfig?.getRouterThinking() ?? "low",
    cwd: () => deps.workspaceDir,
    hiddenTools: () =>
      deps.channelStore && !deps.channelStore.getGitHubConfig().hasToken
        ? routerGithubTools
        : [],
    contextWindow: routerContextWindow,
    compaction: () => deps.modelConfig?.getCompaction() ?? DEFAULT_COMPACTION_SETTINGS,
    onText: (text) => {
      if (activeReplyTargets.length > 0) return;
      deps.onActivity?.("typing");
      deps.streamReply?.({ type: "delta", text });
    },
    onToolRound: () => {
      traceCollector.setPhase("thinking");
      deps.onActivity?.("thinking");
      deps.streamReply?.({ type: "clear" });
    },
    onTurn: ({ ok, error, stopReason }) => {
      if (!ok) {
        traceCollector.setPhase("error", { error: error ?? "Router turn failed" });
        deps.onActivity?.("error");
        return;
      }
      if (stopReason === "length") {
        console.warn(
          "[router] Router 回复因达到模型输出上限被截断 (stopReason=length)",
        );
        traceCollector.record({
          kind: "turn",
          name: "output_truncated",
          summary: "模型输出达到 maxTokens 上限 (stopReason=length)",
          ok: false,
        });
        deps.faults?.recordSafely({
          kind: "router.output_truncated",
          severity: "warning",
          subjectType: "router",
          summary: "Router 本轮回复触发了模型输出上限（stopReason=length），可能存在尾部不完整。",
          detail: { stopReason },
        });
      }
    },
    onUsage: (usage) => {
      const providerCost = usage.providerCostUsd;
      let configuredCost = usage.configuredCostUsd;
      if (configuredCost === undefined && deps.modelConfig) {
        const provider = deps.modelConfig.listProviders().find((p) => p.id === usage.providerId);
        const entry = provider?.models.find((m) => m.id === usage.modelId);
        const fallback = calculateTokenCost(
          {
            input: usage.input,
            output: usage.output,
            cacheRead: usage.cacheRead ?? 0,
            cacheWrite: usage.cacheWrite ?? 0,
          },
          entry,
        );
        if (fallback > 0) configuredCost = fallback;
      }
      const { chargedCostUsd: chargedCost, costSource } = resolveChargedCost(
        deps.pricingMode?.() ?? "provider_first",
        providerCost,
        configuredCost,
      );
      const totalTokens =
        usage.total ??
        usage.input + usage.output + (usage.cacheRead ?? 0) + (usage.cacheWrite ?? 0);
      deps.usageRepository?.recordSafely({
        idempotencyKey: `router:${usage.conversationId}:${usage.startedAt}`,
        startedAt: usage.startedAt,
        finishedAt: usage.finishedAt,
        durationMs: usage.finishedAt - usage.startedAt,
        conversationId: usage.conversationId,
        capability: "chat",
        operation: "router conversation usage delta",
        origin: "router",
        providerId: usage.providerId,
        modelId: usage.modelId,
        status: usage.status,
        inputTokens: usage.input,
        outputTokens: usage.output,
        cacheReadTokens: usage.cacheRead ?? 0,
        cacheWriteTokens: usage.cacheWrite ?? 0,
        ...(usage.reasoning && usage.reasoning > 0 ? { reasoningTokens: usage.reasoning } : {}),
        totalTokens,
        tokenSource: "pi.session-delta",
        billingUnit: "token",
        ...(providerCost !== undefined ? { providerCostUsd: providerCost } : {}),
        ...(configuredCost !== undefined ? { configuredCostUsd: configuredCost } : {}),
        ...(chargedCost !== undefined ? { chargedCostUsd: chargedCost } : {}),
        costSource,
      });
    },
  });

  let pendingResponse: RouterResponse | null = null;

  // ── 工具背后的动作 ────────────────────────────────────────────────────

  const reply = async (
    input: RouterResponse | string,
    address?: string,
    content?: ChatContentBlock[],
  ): Promise<void> => {
    const response: RouterResponse =
      typeof input === "string"
        ? {
            blocks: content?.length
              ? content
              : [{ type: "markdown", text: input }],
            ...(address ? { replyTarget: address } : {}),
          }
        : input;
    if (pendingResponse)
      throw new Error("本轮已经提交过最终回复；reply_to_user 每轮只能调用一次");
    if (
      response.replyTarget &&
      !activeReplyTargets.some(
        (target) => target.address === response.replyTarget,
      )
    ) {
      throw new Error(`当前输入没有这个回复地址：${response.replyTarget}`);
    }
    for (const block of response.blocks) {
      if (
        block.type === "image" ||
        block.type === "video" ||
        block.type === "audio"
      ) {
        if (
          block.source.type === "url" &&
          !/^https?:$/i.test(new URL(block.source.url).protocol)
        ) {
          throw new Error("媒体 URL 只允许 http/https");
        }
      }
      if (
        (block.type === "image" ||
          block.type === "video" ||
          block.type === "audio" ||
          block.type === "file") &&
        block.source.type === "artifact"
      ) {
        const source = block.source as {
          type: "artifact";
          taskId: string;
          relPath: string;
        };
        const task = tasks.getTask(source.taskId);
        if (
          !task ||
          !task.artifacts.some(
            (artifact) => artifact.relPath === source.relPath,
          )
        ) {
          throw new Error(
            `未登记的任务产物：${source.taskId}/${source.relPath}`,
          );
        }
      }
    }
    pendingResponse = response;
  };

  const lines = (state: "active" | "all" = "active"): LineSummary[] => {
    const rows =
      state === "active"
        ? threads.listActiveThreads(30)
        : threads.listThreads({ limit: 30 });
    return rows.map((thread) => {
      const recentReports = threads.listReportsOf(thread.id, 5);
      const latestTask = tasks.latestForThread(thread.id);
      const recentTrace =
        latestTask && (latestTask.status === "running" || latestTask.status === "open")
          ? tasks.listTrace(latestTask.id, 3)
          : [];
      return {
        threadId: thread.id,
        title: thread.title,
        state: thread.state,
        attention: thread.attention,
        lastActivityAt: thread.lastActivityAt,
        latestReport: summarizeThreadLatestActivity({
          reports: recentReports,
          latestTask,
          recentTrace,
          renderTraceLines: renderTrace,
        }),
      };
    });
  };

  const recall = (id: string): string => {
    const thread = threads.getThread(id);
    if (thread) {
      const workers = threads.listWorkers(thread.id);
      const reports = threads.listReportsOf(thread.id, 5);
      const threadTasks = tasks.listByThread(thread.id, 5);
      const activeTask = threadTasks[0];
      const liveTrace =
        activeTask && (activeTask.status === "running" || activeTask.status === "open")
          ? tasks.listTrace(activeTask.id, 6)
          : [];
      const hasPendingApproval = reports.some(
        (report) => report.kind === "approval" && report.readAt === null,
      );
      return [
        `thread ${thread.id}「${thread.title}」`,
        `状态 ${thread.state} · 注意力 ${thread.attention} · 并线键 ${thread.threadKey ?? "（无）"}`,
        `目标：${thread.goal || "（空）"}`,
        `当前待用户审批：${hasPendingApproval ? "是" : "否（均已处理或无）"}`,
        workers.length > 0
          ? `执行体：${workers.map((worker) => `${worker.id}(${worker.name}, ${worker.template}, ${worker.status})`).join("、")}`
          : "执行体：无",
        threadTasks.length > 0
          ? `任务：\n${threadTasks
              .map((task) => `  - ${task.id} · ${task.status} · ${task.title}`)
              .join("\n")}`
          : "任务：无",
        ...(liveTrace.length > 0 && activeTask
          ? [
              `最近动作（${activeTask.id}，最后 ${liveTrace.length} 步）：\n${renderTrace(
                liveTrace,
              )
                .map((line) => `  - ${line}`)
                .join("\n")}`,
            ]
          : []),
        reports.length > 0
          ? `最近汇报：\n${reports
              .map((report) => `  - ${formatReportLine(report)}`)
              .join("\n")}`
          : "最近汇报：无",
      ].join("\n");
    }

    const worker = threads.getWorker(id);
    if (worker) {
      return [
        `worker ${worker.id}（${worker.name}）`,
        `模板 ${worker.template} · 状态 ${worker.status} · 技能 ${worker.skills.join("、") || "（无）"}`,
        worker.threadId ? `所属线：${worker.threadId}` : "所属线：无（空闲）",
      ].join("\n");
    }

    // `task:<id>` 与裸 id 等价：Router 从 `records` 里看到的是 `task-…`，
    // 但它也可能照着别处的写法带上前缀。两种都认。
    const task = tasks.getTask(
      id.startsWith("task:") ? id.slice("task:".length) : id,
    );
    if (task) {
      const trace = tasks.listTrace(task.id, 12);
      const pendingApproval = task.threadId
        ? threads
            .listReportsOf(task.threadId, 20)
            .find(
              (report) =>
                report.taskId === task.id &&
                report.kind === "approval" &&
                report.readAt === null,
            )
        : undefined;
      return [
        `task ${task.id}「${task.title}」`,
        `状态 ${task.status} · 线 ${task.threadId ?? "（无）"} · 执行体 ${task.workerId ?? task.assigneeId}`,
        `当前待用户审批：${pendingApproval ? `是（${pendingApproval.id} · ${pendingApproval.title}）` : "否"}`,
        `目标：${task.contract?.objective ?? task.brief}`,
        `交付：${task.contract?.deliverable ?? task.deliverableSpec}`,
        task.answer ? `执行体回答：${task.answer}` : "执行体回答：无",
        task.artifacts.length > 0
          ? `产出：${task.artifacts.map((artifact) => artifact.relPath).join("、")}`
          : "产出：无",
        // 动作流（W6）：Router 只看汇报，但「它到底在干什么」必须答得出来。
        trace.length > 0
          ? `最近动作（trace，最后 ${trace.length} 步）：\n${renderTrace(trace)
              .map((line) => `  - ${line}`)
              .join("\n")}`
          : "最近动作：无（这条任务没有动作记录）",
        task.error ? `错误：${task.error}` : "",
        task.acceptance
          ? `验收：${task.acceptance.verdict} · 退出码 ${task.acceptance.evidence.exitCode ?? "null"} · ${task.acceptance.reason}`
          : "验收：无",
      ]
        .filter(Boolean)
        .join("\n");
    }

    const report = threads.getReport(id);
    if (report) {
      return [
        `report ${report.id}（${report.level}）`,
        `类型与状态：${report.kind} · ${formatReportStatusTag(report)}`,
        `线：${report.threadId}`,
        `标题：${report.title}`,
        `内容：${report.body || "（空）"}`,
        ...(report.result
          ? [
              `结构化结果：${report.result.status} · ${report.result.conclusion}`,
              report.result.artifacts.length > 0
                ? `产物：${report.result.artifacts.map((artifact) => artifact.relPath).join("、")}`
                : "产物：无",
            ]
          : []),
      ].join("\n");
    }

    if (id.startsWith("memory:")) {
      const resolved = deps.memoryIndex?.readByRef(id);
      return resolved ?? `找不到 ${id}。可能是记忆引用写错了，或者该条目已被撤回。`;
    }

    const event = threads.getEvent(id);
    if (event) {
      return [
        `event ${event.id} · ${event.source}/${event.kind}`,
        `分诊 ${event.triage}${event.threadId ? ` · 线 ${event.threadId}` : ""}`,
        `内容：${JSON.stringify(event.payload)}`,
      ].join("\n");
    }

    return `找不到 ${id}。可能是 id 打错了，或者那条记录已经不在了。`;
  };

  const closeLine = (threadId: string, summary: string) => {
    const thread = threads.getThread(threadId);
    if (!thread) return { ok: false, reason: `未知的线：${threadId}` };

    // 手上还有活就不收线（和外部结束信号同一条判据）。收了线，执行体会被 retire，
    // 而任务还在后台跑——它的汇报之后会落到一条已经结束的线上。
    const blocking = unfinishedTasksOf(tasks, threadId);
    if (blocking.length > 0)
      return { ok: false, reason: unfinishedReason(blocking) };

    threads.setState(threadId, "done");
    // Closing a line records its final summary for history; the preceding task
    // report is the user-facing result, so this must remain audit-only.
    threads.addReport({
      threadId,
      level: "silent",
      title: thread.title,
      body: summary,
    });
    for (const worker of threads.listWorkers(threadId)) {
      threads.unsubscribe(threadId, worker.id);
      threads.retireWorker(worker.id);
      deps.onWorkerRetired?.(worker.id);
    }
    void session.collapseThreadTurns(threadId, summary, { minUsageRatio: 0.35 });
    return { ok: true };
  };

  const askUser = (threadId: string | null, question: string) => {
    const target = threadId ?? threads.listActiveThreads(1)[0]?.id ?? null;
    if (!target)
      return {
        ok: false,
        reason: "没有可以挂靠的线；用 reply_to_user 直接说话",
      };
    const task =
      unfinishedTasksOf(tasks, target)[0] ?? tasks.latestForThread(target);
    // Questions belong to the conversation that can answer them. Keep the
    // durable report for audit/recovery, but do not put it in the legacy
    // A second inbox makes it easy to answer the wrong copy; the conversation
    // card is the only user-facing action surface.
    threads.addReport({
      threadId: target,
      ...(task ? { taskId: task.id } : {}),
      level: "silent",
      kind: "question",
      title: "需要你回复",
      body: question,
    });
    return { ok: true };
  };

  const dispatchLine = (input: OpenLineInput): OpenLineResult => {
    deps.onActivity?.("delegating");
    const result = deps.openLine(input);
    if (result.ok) deps.onActivity?.("working");
    else deps.onActivity?.("error");
    return result;
  };

  const openLine = (input: OpenLineInput): OpenLineResult => {
    const resolved = resolveOpenLineAttachments(
      input.contract.attachments,
      activeInputAttachments,
    );
    if (!resolved.ok) return resolved;
    const { attachments: _ignored, ...restContract } = input.contract;
    if (input.replyTarget ? isQqGroupTarget(input.replyTarget) : isQqGroupOnlyTurn()) {
      return { ok: false, reason: "QQ 群聊只做日常对话，不创建任务，请直接回答用户。" };
    }
    const result = dispatchLine({
      ...input,
      contract: {
        ...restContract,
        ...(resolved.attachments.length > 0
          ? { attachments: resolved.attachments }
          : {}),
      },
    });
    if (result.ok) {
      openedLineThisTurn = true;
      session.noteThreadTouched(result.threadId);
    }
    return result;
  };

  const remember = async (
    text: string,
    options?: { standing?: boolean; kind?: string; subject?: string },
  ) => {
    if (!deps.memoryStore) return { ok: false, reason: "这个环境没有可用的记忆目录" };
    return deps.memoryStore.rememberFromRouter(text, options);
  };

  const forget = async (id: string) => {
    if (!deps.memoryStore) return { ok: false, reason: "这个环境没有可用的记忆目录" };
    const res = deps.memoryStore.forgetByRef(id, "router:forget");
    return res.ok
      ? { ok: true }
      : { ok: false, reason: `没找到这条记忆，或者它已经撤掉了：${id}` };
  };

  const recallMemory = async (query: string) => {
    if (!deps.memoryIndex) return { ok: false, reason: "这个环境没有可用的记忆索引" };
    let hits = deps.memoryIndex.search(query, { limit: 6, minScore: 0, includeArchive: false });
    if (hits.length === 0 || (hits[0]?.score ?? 0) < 0.45) {
      hits = deps.memoryIndex.search(query, { limit: 6, minScore: 0, includeArchive: true });
    }
    return {
      ok: true as const,
      items: hits.map((hit) => ({
        id: hit.id,
        kind: hit.category,
        content: `${hit.category === "archive" ? "[已归档] " : ""}[${hit.docTitle} / ${hit.sectionTitle}] ${hit.snippet}`,
        createdAt: hit.updatedAt,
        sourceType: hit.relPath,
        relevance: hit.score,
      })),
    };
  };

  function registry(): Registry {
    const built = createRegistry();
    built.install(createToolCallStopReasonCompatExtension());
    built.install(createCacheDiagnosticsExtension("router"));
    built.install(
      createRouterTraceExtension(traceCollector, () => session.busy, {
        onToolStart: ({ name, detail }) => {
          const actionKind = resolveToolActionKind(name, detail);
          if (!actionKind) return;
          const phase =
            actionKind === "coding" || actionKind === "working"
              ? "working"
              : "thinking";
          deps.onActivity?.(phase, { toolName: name, detail });
        },
        onToolEnd: ({ name, detail }) => {
          if (!resolveToolActionKind(name, detail)) return;
          deps.onActivity?.(session.busy ? "thinking" : "organizing");
        },
      }),
    );
    const routerToolsExtension = createRouterTools({
        openLine: (input) => {
          const target = input.replyTarget
            ? (activeReplyTargets.find(
                (candidate) => candidate.address === input.replyTarget,
              ) ?? null)
            : null;
          if (input.replyTarget && !target) {
            return {
              ok: false,
              reason: `当前输入没有这个回复地址：${input.replyTarget}`,
            };
          }
          const { replyTarget: _rawTarget, ...rest } = input;
          return openLine({
            ...rest,
            ...(target ? { replyTarget: target } : {}),
          });
        },
        reply,
        recall,
        lines,
        steerLine: async (threadId, note, options) => {
          if (isQqGroupThread(threadId)) {
            return {
              ok: false,
              reason: "QQ 群聊只做日常对话，不创建任务，请直接回答用户。",
              live: 0,
              queued: 0,
            };
          }
          session.noteThreadTouched(threadId);
          const mergedOptions =
            activeInputAttachments.length > 0
              ? { ...options, attachments: [...activeInputAttachments] }
              : options;
          const result = await (
            deps.steer?.(threadId, note, mergedOptions) ??
            Promise.resolve({
              ok: false,
              reason: "这个环境不支持中途改方向",
              live: 0,
              queued: 0,
            })
          );
          if (result.ok) {
            handledAsyncActionThisTurn = true;
            deps.onActivity?.("working");
          }
          return result;
        },
        continueLine: deps.continueLine
          ? async (input) => {
              if (isQqGroupThread(input.threadId)) {
                return {
                  ok: false as const,
                  reason: "QQ 群聊只做日常对话，不创建任务，请直接回答用户。",
                };
              }
              session.noteThreadTouched(input.threadId);
              deps.onActivity?.("delegating");
              const result = await deps.continueLine!(
                activeInputAttachments.length > 0
                  ? { ...input, attachments: [...activeInputAttachments] }
                  : input,
              );
              if (result.ok) {
                handledAsyncActionThisTurn = true;
                deps.onActivity?.("working");
              } else {
                deps.onActivity?.("error");
              }
              return result;
            }
          : undefined,
        abortLine: deps.abortLine
          ? async (threadId, reason, options) => {
              session.noteThreadTouched(threadId);
              const result = await deps.abortLine!(threadId, reason, options);
              if (result.ok) {
                handledAsyncActionThisTurn = true;
                void session.collapseThreadTurns(threadId, `已中止：${reason}`, { minUsageRatio: 0.35 });
              }
              return result;
            }
          : undefined,
        rulesSection: () => {
          const items = rules();
          if (items.length === 0) return undefined;
          return [
            `## 工作台的规矩（${items.length}，长期有效）`,
            ...items.map((item) => `- ${item}`),
          ].join("\n");
        },
        standingSection: () => standingBlock(),
        // Active-lines board is injected per-turn in `deliver()` rather than inside the
        // system prompt so volatile thread status/trace updates never bust LLM prompt prefix caching.
        askUser,
        closeLine,
        remember,
        forget,
        recallMemory,
        workerCapabilities: deps.workerCapabilities,
        schedules: deps.schedules ? {
          create: (draft) => deps.schedules!.create(draft),
          list: () => deps.schedules!.list(),
          update: (id, patch) => deps.schedules!.update(id, patch),
          cancel: (id) => deps.schedules!.cancel(id),
        } : undefined,
        realtimeFlows: deps.realtimeFlows ? {
          test: (spec) => deps.realtimeFlows!.test(spec),
          create: (draft) => deps.realtimeFlows!.create(draft),
          list: () => deps.realtimeFlows!.list(),
          update: (id, patch) => deps.realtimeFlows!.update(id, patch),
          pause: (id) => deps.realtimeFlows!.pause(id),
          delete: (id) => deps.realtimeFlows!.delete(id),
        } : undefined,
        channels: deps.channels,
        assistantTools: deps.assistantTools,
        channelStore: deps.channelStore,
      });
    routerGithubTools = (routerToolsExtension.tools ?? []).filter((tool) =>
      tool.name.startsWith("github_"),
    );
    built.install(routerToolsExtension);
    return built;
  }

  /** 程序层：策略由设置决定，每一轮重新读。 */
  const fastPath = createFastPath({ policy: () => deps.policy() });

  /**
   * 语义门：开了 `decision` 就先用分类器筛一遍噪声，关着就全部交给 Router。
   *
   * 这里每轮重新读策略，所以"在设置里把语义层换成分类器"不需要重启，下一轮生效。
   * 分类器没配时自动退回 `keepAll`——那不是错误，只是这一层没启用。
   */
  const gate = deps.decisions
    ? createDecisionGate({
        decisions: deps.decisions,
        threshold: () => deps.policy().noiseThreshold,
        // 判噪策略本身也是配置：什么算噪声，取决于你怎么用这个工作台，不取决于
        // 写代码的人怎么想。每次重新读，改完下一批生效。
        policy: () => deps.policy().semanticPrompt,
      })
    : null;

  const semantic: SemanticScreener = async (events) =>
    deps.policy().semantic === "decision" && gate
      ? gate(events)
      : keepAll(events);

  /** 工作台的规矩：Router 也得知道这些，否则"规矩"只有干活的人知道。 */
  const rules = (): string[] =>
    deps.facts
      ? deps.facts
          .current([{ type: "global" }], 12)
          .map((fact) => fact.statement)
      : [];

  /**
   * 常驻个人画像与长期铁律：直接由 Markdown 记忆目录与用户回复设置拼装，每轮在场。
   */
  const standingBlock = (): string | undefined => {
    const preferences = deps.personalPreferences?.();
    if (deps.memoryStore) {
      return deps.memoryStore.renderRouterStandingBlock(preferences, {
        platform: process.platform,
      });
    }
    if (!preferences) return undefined;
    const tone: Record<string, string> = {
      friendly: "友好自然",
      balanced: "自然平衡",
      professional: "专业正式",
    };
    const detail: Record<string, string> = {
      concise: "优先简洁，先给结论",
      balanced: "详略适中",
      detailed: "尽量充分展开并解释依据",
    };
    const lines = [
      `## 回复偏好（设置）`,
      ...(preferences.assistantName?.trim()
        ? [`- 你的名称/自称：${preferences.assistantName.trim()}。`]
        : []),
      `- 回复偏好：语气${tone[preferences.tone] ?? tone.balanced}；详略${detail[preferences.detail] ?? detail.balanced}。`,
    ];
    if (preferences.instructions.trim()) {
      lines.push(`- 补充回复要求：${preferences.instructions.trim()}`);
    }
    return lines.join("\n");
  };

  /** Live active-lines board attached per-turn (keeps system prompt prefix cacheable). */
  const buildActiveLinesBoard = (): string | undefined => {
    const recent = threads.listThreads({ limit: 8 }).filter((t) => t.state !== "archived");
    if (recent.length === 0) return undefined;
    const rows = recent.map((thread) => {
      const latest = tasks.latestBoardSummaryForThread(thread.id);
      const lastStep = latest?.status === "running" ? tasks.listTrace(latest.id, 1)[0] : undefined;
      const artifacts = latest?.artifactPaths.join(", ");
      const goal = (thread.livingGoal || thread.goal || "").replace(/\s+/g, " ").slice(0, 90);
      return (
        `- ${thread.id} · 「${thread.title}」 · 状态=${thread.state}` +
        (latest ? ` · 最新任务=${latest.id}(${latest.status})` : "") +
        (lastStep ? ` · 最新动作=${lastStep.name}(${lastStep.ok === false ? "✗" : "✓"})` : "") +
        (artifacts ? ` · 产物=[${artifacts}]` : "") +
        (goal ? ` · 目标=${goal}` : "")
      );
    });
    return [
      "## 当前工作线看板（追加或改方向请复用已有 thread_id 调 continue_line / steer_line）",
      ...rows,
    ].join("\n");
  };

  /** Pull-Auto 本地相关避坑与专题召回：每次仅在命中的事件上下文里附带少量高相关条目。 */
  const recallContext = (events: readonly TriggerEvent[]): string | undefined => {
    if (!deps.memoryIndex || events.length === 0) return undefined;
    const query = events
      .map((event) => bodyOf(event.payload) ?? "")
      .join(" ")
      .trim();
    if (!query) return undefined;
    const { playbook, snippets } = deps.memoryIndex.recallForRouter(query);
    if (playbook.length === 0 && snippets.length === 0) return undefined;
    const lines: string[] = ["## 自动召回的相关避坑与记忆（需要原文可用 recall <id>）"];
    for (const hit of playbook) {
      lines.push(`- [避坑·${hit.sectionTitle}] (${hit.id}) ${hit.snippet}`);
    }
    for (const hit of snippets) {
      lines.push(`- [${hit.docTitle}·${hit.sectionTitle}] (${hit.id}) ${hit.snippet}`);
    }
    return lines.join("\n");
  };

  const router = new Router({
    threads,
    ...(deps.faults ? { faults: deps.faults } : {}),
    prefilter: fastPath,
    semantic,
    recallContext,
    // rules & standing now live in dynamic PromptSections (workspace-rules / user-standing)
    // instead of being duplicated into every per-turn pi.user message!
    abortCurrent: (reason) => {
      deps.streamReply?.({ type: "clear" });
      return session.abortCurrent(reason).then(() => undefined);
    },
    deliver: async (text, targets = [], context = { attachments: [] }) => {
      activeReplyTargets = targets;
      activeInputAttachments = context.attachments;
      pendingResponse = null;
      openedLineThisTurn = false;
      handledAsyncActionThisTurn = false;
      const turnStartedAt = Date.now();
      const firstLine = text.split("\n").find((line) => line.trim())?.trim() ?? "";
      traceCollector.setPhase("thinking", { error: null });
      traceCollector.record({
        kind: "event_batch",
        name: "deliver",
        summary: firstLine || `输入批次 (${text.length} 字符)`,
        detail: [
          context.attachments.length > 0 ? `Attachments: ${context.attachments.length}` : "",
          targets.length > 0 ? `Targets: ${targets.map((t) => t.address).join(", ")}` : "",
          text.slice(0, 900),
        ]
          .filter(Boolean)
          .join("\n\n"),
        ok: true,
      });
      try {
        const board = buildActiveLinesBoard();
        let directText = (await session.deliver(board ? `${board}\n\n${text}` : text)).trim();
        if (
          shouldRepairMissingReply(
            Boolean(pendingResponse),
            openedLineThisTurn || handledAsyncActionThisTurn,
            directText.length > 0,
          )
        ) {
          directText = (
            await session.deliver(
              "协议修复：请直接输出面向用户的最终回复正文，或调用 reply_to_user 提交结构化 blocks。",
            )
          ).trim();
        }
        if (!pendingResponse && (openedLineThisTurn || handledAsyncActionThisTurn)) {
          deps.streamReply?.({ type: "clear" });
          traceCollector.setPhase("idle", { error: null });
          traceCollector.record({
            kind: "turn",
            name: "dispatch_complete",
            summary: openedLineThisTurn ? "已开启新工作线并在后台推进" : "已调度后台工作线",
            ok: true,
            ms: Date.now() - turnStartedAt,
          });
          return;
        }
        const rawResponse = pendingResponse as RouterResponse | null;
        const usedDirectTextStream = !rawResponse && directText.length > 0;
        const response: RouterResponse | null =
          rawResponse ??
          (directText.length > 0
            ? {
                blocks: [{ type: "markdown", text: directText }],
                ...(activeReplyTargets.length === 1
                  ? { replyTarget: activeReplyTargets[0]!.address }
                  : {}),
              }
            : null);
        if (!response) {
          deps.faults?.recordSafely({
            kind: "router.protocol_error",
            severity: "error",
            subjectType: "router",
            summary: "Router 两轮都没有提交结构化最终回复。",
            detail: {},
          });
          deps.streamReply?.({ type: "clear" });
          await deps.reply({
            blocks: [
              {
                type: "markdown",
                text: "这次运行没有提交完整的最终结果，请稍后重试。",
              },
            ],
          });
          deps.onActivity?.("error");
          traceCollector.setPhase("error", { error: "Router 未提交结构化回复" });
          traceCollector.record({
            kind: "turn",
            name: "protocol_error",
            summary: "Router 两轮都没有提交结构化最终回复",
            ok: false,
            ms: Date.now() - turnStartedAt,
          });
          return;
        }
        const inheritedBlocks = (context.resultBlocks ?? []).filter((candidate) => {
          if (candidate.type !== "qrcode") return true;
          return !response.blocks.some(
            (existing) => existing.type === "qrcode" && existing.url === candidate.url,
          );
        });
        const finalResponse: RouterResponse =
          inheritedBlocks.length > 0
            ? { ...response, blocks: [...response.blocks, ...inheritedBlocks] }
            : response;
        const target = finalResponse.replyTarget
          ? activeReplyTargets.find(
              (candidate) => candidate.address === finalResponse.replyTarget,
            )
          : undefined;
        if (target && deps.externalReply) {
          deps.streamReply?.({ type: "clear" });
          await deps.externalReply(
            target,
            finalResponse,
            formatExternalReplyFromBlocks(finalResponse.blocks),
          );
          deps.onActivity?.("completed");
        } else if (usedDirectTextStream && inheritedBlocks.length === 0 && deps.streamReply) {
          // Commit the already-streamed plain-text bubble in-place (zero duplicate message / zero flicker).
          deps.streamReply({ type: "finish", text: directText });
          deps.onActivity?.("completed");
        } else {
          if (target)
            console.warn(
              "[router] 没有外部回复器，目标信道回退到桌面会话",
              target.address,
            );
          deps.streamReply?.({ type: "clear" });
          await deps.reply(finalResponse);
          deps.onActivity?.("completed");
        }
        traceCollector.setPhase("idle", { error: null });
        traceCollector.record({
          kind: "turn",
          name: "reply_complete",
          summary: `已提交回复 (${response.blocks.length} blocks)`,
          ok: true,
          ms: Date.now() - turnStartedAt,
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        traceCollector.setPhase("error", { error: message });
        traceCollector.record({
          kind: "turn",
          name: "turn_error",
          summary: message,
          ok: false,
          ms: Date.now() - turnStartedAt,
        });
        throw error;
      } finally {
        activeReplyTargets = [];
        activeInputAttachments = [];
        pendingResponse = null;
        openedLineThisTurn = false;
        handledAsyncActionThisTurn = false;
      }
    },
    /**
     * 直通（§3.2 Fast Path）：这条事件流的归属已经确定，程序直接发给盯它的执行体，
     * 不经过 Router 的模型。它省的是 Router 的决策次数与读缓存 token（原文 7.1
     * 实测各约 30%），不是正确性。
     *
     * 事件自己的内容要带过去：直通省掉的是"判断"，不是"信息"。否则同一个话题里
     * 第二条事件到达时，执行体看到的还是第一条的目标。
     *
     * `workerId` 也带过去：归属已定的意思是**连人也定了**。不带它，`openLine` 会
     * 按目标从全库重新挑一次——单执行体的机器上看不出来，多执行体的机器上就是
     * 同一件事被两个人各干一半。
     */
    passthrough: (intent) => {
      const payload = intent.event.payload;
      if (isQqGroupPayload(payload)) return false;
      const fresh = bodyOf(payload);
      const objective =
        fresh?.trim() || intent.thread.goal || intent.thread.title;
      const result = dispatchLine({
        contract: {
          objective,
          deliverable: objective,
          outputs: [
            { kind: "text", description: "给出完成这条工作线后的简短结论。" },
          ],
          ...(intent.event.source === "im"
            ? attachmentsForPayload(payload)
            : {}),
        },
        title: intent.thread.title,
        threadKey: intent.thread.threadKey,
        workerId: intent.workerId,
        ...(replyTargetFromPayload(payload)
          ? { replyTarget: replyTargetFromPayload(payload) }
          : {}),
      });
      if (!result.ok) {
        traceCollector.record({
          kind: "lifecycle",
          name: "passthrough",
          summary: `${intent.thread.title} → 退回 Router (${result.reason ?? "failed"})`,
          threadId: intent.thread.id,
          ok: false,
        });
        console.warn(
          "[router] 直通失败，退回 Slow Path",
          intent.event.id,
          result.reason,
        );
        return false;
      }
      traceCollector.record({
        kind: "lifecycle",
        name: "passthrough",
        summary: `直通工作线「${intent.thread.title}」`,
        threadId: intent.thread.id,
        ok: true,
      });
      return true;
    },
  });

  const buildObservatoryState = async (): Promise<RouterObservatoryState> => {
    const contextStats = await session.contextStats();
    const phaseState = traceCollector.getPhaseState();
    const currentModel = model();
    const resolvedPhase =
      phaseState.phase === "idle" && session.busy
        ? "thinking"
        : contextStats.compacting
          ? "compacting"
          : phaseState.phase;
    return {
      phase: resolvedPhase,
      ...(phaseState.activeTool ? { activeTool: phaseState.activeTool } : {}),
      modelLabel: currentModel
        ? `${currentModel.providerId}/${currentModel.modelId}`
        : "未配置",
      contextStats,
      lastError: phaseState.lastError ?? session.error,
      trace: traceCollector.list(),
    };
  };

  return {
    router,
    session,
    tick: () => router.tick(),
    settle: () => session.settle(),
    interrupt: async (reason, options) => {
      const ok = await router.interrupt(reason, options);
      traceCollector.setPhase("idle", { error: null });
      traceCollector.record({
        kind: "lifecycle",
        name: "interrupt",
        summary: reason ? `中断当前轮次：${reason}` : "中断当前轮次",
        ok,
      });
      return ok;
    },
    contextStats: () => session.contextStats(),
    compactContext: async () => {
      traceCollector.setPhase("compacting");
      try {
        await deps.memoryReflector?.flushBeforeCompact();
        const res = await session.compactNow();
        traceCollector.setPhase("idle", { error: null });
        traceCollector.record({
          kind: "lifecycle",
          name: "compact",
          summary: res.ok ? "Router 上下文已压缩" : `压缩跳过：${res.reason ?? "无需压缩"}`,
          ok: res.ok,
        });
        return res;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        traceCollector.setPhase("error", { error: message });
        throw error;
      }
    },
    resetContext: async (options) => {
      const normalized =
        typeof options === "string"
          ? { handoff: options, reflectMemory: true }
          : {
              handoff: options?.handoff,
              reflectMemory: options?.reflectMemory !== false,
            };
      if (normalized.reflectMemory) {
        await deps.memoryReflector?.flushBeforeCompact();
      }
      const res = await session.resetTopic(normalized.handoff);
      traceCollector.setPhase("idle", { error: null });
      traceCollector.record({
        kind: "lifecycle",
        name: "reset",
        summary: res.ok ? "Router 会话已重置" : `重置失败：${res.reason ?? ""}`,
        ok: res.ok,
      });
      return res;
    },
    observatoryState: buildObservatoryState,
    subscribeObservatory: (listener) => traceCollector.subscribe(listener),
    close: () => resetHarness(),
  };
}

/** Convert renderer-only content blocks to a portable external-channel reply. */
export function formatExternalReply(
  text: string,
  content?: readonly ChatContentBlock[],
): string {
  const parts = [withoutDesktopMediaUrls(text.trim())].filter(Boolean);
  for (const block of content ?? []) {
    if (block.type === "approval") {
      parts.push(`需要审批：${block.title}\n${block.body}`);
      continue;
    }
    if (block.type === "workflow") {
      parts.push(
        `${block.kind === "question" ? "需要回复" : "需要确认"}：${block.title}\n${block.body}`,
      );
      continue;
    }
    if (block.type === "markdown") {
      if (block.text.trim())
        parts.push(withoutDesktopMediaUrls(block.text.trim()));
      continue;
    }
    if (block.type === "qrcode") {
      const head = [block.title ?? "扫码支付", block.amount].filter(Boolean).join(" · ");
      const link = block.openUrl ?? block.url;
      parts.push([head, block.orderNo ? `订单号：${block.orderNo}` : "", link].filter(Boolean).join("\n"));
      continue;
    }
    const label =
      ("alt" in block && block.alt?.trim()) ||
      block.title?.trim() ||
      block.type;
    if (block.source.type === "url") {
      // Keep the original public URL. The opc-media proxy is local to the
      // desktop renderer and must never be sent to an external IM adapter.
      try {
        const url = new URL(block.source.url);
        if (url.protocol === "https:" || url.protocol === "http:") {
          parts.push(`[${label}](${url.href})`);
        } else {
          parts.push(`[${label}]`);
        }
      } catch {
        parts.push(`[${label}]`);
      }
    } else {
      parts.push(`[${label}] (${block.source.relPath})`);
    }
  }
  return parts.join("\n\n");
}

function formatExternalReplyFromBlocks(
  blocks: readonly ChatContentBlock[],
): string {
  return formatExternalReply("", blocks);
}

/**
 * Resolves `open_line_of_work` contract attachments against the attachments
 * authorized for the current input batch.
 *
 * When `explicit` is omitted (`undefined`), all authorized input attachments
 * are carried forward so routine single-task dispatches stay ergonomic.
 * When `explicit` is supplied (including `[]`), only the requested authorized
 * subset is attached — preventing unrelated background attachments from leaking
 * into a new worker contract.
 */
export function resolveOpenLineAttachments(
  explicit: readonly ChatAttachmentRef[] | undefined,
  authorizedInput: readonly ChatAttachmentRef[],
): { ok: true; attachments: ChatAttachmentRef[] } | { ok: false; reason: string } {
  const authorized = new Map(
    authorizedInput.map((attachment) => [attachment.path, attachment]),
  );
  if (explicit !== undefined) {
    const unauthorized = explicit.find(
      (attachment) => !authorized.has(attachment.path),
    );
    if (unauthorized) {
      return {
        ok: false,
        reason: `附件未获当前输入授权：${unauthorized.name}`,
      };
    }
    const deduped = new Map<string, ChatAttachmentRef>();
    for (const attachment of explicit) {
      const canonical = authorized.get(attachment.path) ?? attachment;
      if (!deduped.has(canonical.path)) deduped.set(canonical.path, canonical);
    }
    return { ok: true, attachments: [...deduped.values()] };
  }
  const deduped = new Map<string, ChatAttachmentRef>();
  for (const attachment of authorizedInput) {
    if (!deduped.has(attachment.path)) deduped.set(attachment.path, attachment);
  }
  return { ok: true, attachments: [...deduped.values()] };
}

function attachmentsForPayload(
  payload: Record<string, unknown>,
): { attachments: ChatAttachmentRef[] } | Record<string, never> {
  const values = payload.attachments;
  if (!Array.isArray(values)) return {};
  const attachments = values.filter((value): value is ChatAttachmentRef => {
    if (!value || typeof value !== "object") return false;
    const item = value as Partial<ChatAttachmentRef>;
    return (
      typeof item.id === "string" &&
      typeof item.name === "string" &&
      typeof item.path === "string" &&
      typeof item.size === "number" &&
      (item.source === "file" || item.source === "clipboard")
    );
  });
  return attachments.length > 0 ? { attachments } : {};
}

function withoutDesktopMediaUrls(value: string): string {
  return value.replace(/opc-media:\/\/[^\s)\]>"']+/gi, "[媒体仅在桌面可用]");
}

function replyTargetFromPayload(
  payload: Record<string, unknown>,
): TriggerReplyTarget | null {
  const value = payload.replyTarget;
  if (!value || typeof value !== "object") return null;
  const target = value as Partial<TriggerReplyTarget>;
  if (
    typeof target.adapterId !== "string" ||
    typeof target.source !== "string" ||
    typeof target.address !== "string" ||
    !target.address.trim()
  )
    return null;
  return {
    adapterId: target.adapterId,
    source: target.source as TriggerReplyTarget["source"],
    address: target.address,
    ...(typeof target.messageId === "string"
      ? { messageId: target.messageId }
      : {}),
  };
}

/** 历史持久化的 Milky 目标与线程键仍需按 QQ 群处理。 */
function isQqGroupTarget(target: TriggerReplyTarget | null | undefined): boolean {
  if (!target) return false;
  if (target.adapterId !== "milky" && target.adapterId !== "onebot") return false;
  return target.address.startsWith(`${target.adapterId}:group:`);
}

function isQqGroupThreadKey(threadKey: string | null | undefined): boolean {
  return Boolean(
    threadKey &&
      (threadKey.startsWith("im:milky:group:") || threadKey.startsWith("im:onebot:group:")),
  );
}

function isQqGroupPayload(payload: Record<string, unknown>): boolean {
  const target = replyTargetFromPayload(payload);
  if (isQqGroupTarget(target)) return true;
  return (
    (payload.channelId === "milky" || payload.channelId === "onebot") &&
    payload.chatKind === "group"
  );
}

/**
 * Router 的 harness。
 *
 * 和执行体分开一个目录，原因不是洁癖：Router 的注册表里没有 bash、没有文件工具，
 * 而一个 harness 的注册表在打开时就固定了。混在一起，迟早会有一次派活让 Router
 * 拿到执行体的工具。
 */
async function openRouterHarness(
  deps: RouterHostDeps,
  registry: Registry,
): Promise<Harness> {
  const { Harness } = await import("@earendil-works/pi-durable");
  const { NodeExecutionEnv } =
    await import("@earendil-works/pi-durable/env/node");

  const context = await deps.context();
  if (deps.modelConfig) {
    await deps.modelConfig.ensureLiveModels();
  }
  const models = deps.modelConfig
    ? () => deps.modelConfig!.getLiveModelsSync()
    : (await import("@earendil-works/pi-ai/models")).createModels();

  let cachedCompaction: {
    version: number;
    value: ReturnType<typeof buildRouterCompactionSettings>;
  } | null = null;
  const getCachedRouterCompaction = () => {
    const config = deps.modelConfig!;
    const version = config.configVersion;
    if (cachedCompaction && cachedCompaction.version === version) {
      return cachedCompaction.value;
    }
    const value = buildRouterCompactionSettings(
      config.getCompaction(),
      config.listProviders(),
    );
    cachedCompaction = { version, value };
    return value;
  };

  const envCache = new Map<string, InstanceType<typeof NodeExecutionEnv>>();
  return Harness.open(
    await openRouterStorage(path.join(deps.agentsDir, "router.sqlite")),
    {
      models,
      registry,
      ...(deps.modelConfig
        ? {
            settings: () => ({
              compaction: getCachedRouterCompaction(),
              stream: { cacheRetention: "short" as const },
            }),
          }
        : {
            settings: { stream: { cacheRetention: "short" as const } },
          }),
      env: ({ cwd }: { cwd?: string }) => {
        const resolvedCwd = cwd ?? deps.workspaceDir;
        let cached = envCache.get(resolvedCwd);
        if (!cached) {
          cached = new NodeExecutionEnv({
            cwd: resolvedCwd,
            shellEnv: deps.envFor(),
          });
          envCache.set(resolvedCwd, cached);
        }
        return cached;
      },
    },
    context,
  );
}
