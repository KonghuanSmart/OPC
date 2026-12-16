/**
 * Domain contracts shared by the Electron main process and the renderer.
 * Pure types only — no runtime imports, no IO, no framework.
 */

export type AgentStatus = 'working' | 'online' | 'idle' | 'paused';

/** An employed agent. Mirrors the daemon's `employee` projection. */
export interface Agent {
  id: string;
  name: string;
  role: string;
  level: string;
  departmentId: string;
  avatarUrl?: string;
  model: string;
  status: AgentStatus;
  skills: string[];
  /** Per-employee working notes; rendered in the dossier drawer. */
  briefMd: string;
}

export type ConversationKind = 'dm' | 'group' | 'channel';

/**
 * §7.5 lifecycle. `cooling` is an idle thread that must not generate new replies;
 * `escalated` is one that never converged and now needs you (§7.3 turn limit).
 * Archiving is tracked separately (`archivedAt`) because the sweep queries it.
 */
export type ConversationStatus = 'open' | 'cooling' | 'escalated';

export interface Conversation {
  id: string;
  title: string;
  kind: ConversationKind;
  avatarUrl?: string;
  lastMessage: string;
  /** Optional prefix rendered in the danger color (e.g. `[@everyone]`). */
  lastMessageHighlight?: string;
  timestamp: string;
  unreadCount?: number;
  muted?: boolean;
  departmentId?: string;
  memberIds: string[];
  /** Set once the conversation is archived and its lessons consolidated. */
  archivedAt?: number;
  primaryAgentId?: string;
  /** Employee-authored turns; the your own messages never count (§7.3 ②). */
  turnCount?: number;
  /** Defaults to `open` when absent (payloads written before Step 3). */
  status?: ConversationStatus;
  statusChangedAt?: number;
  messages: Message[];
}

export const MAX_CHAT_ATTACHMENT_BYTES = 100 * 1024 * 1024;
export const MAX_CHAT_ATTACHMENTS_PER_MESSAGE = 20;
export const MAX_CHAT_ATTACHMENT_TOTAL_BYTES = 250 * 1024 * 1024;

/** A user-provided file reference. The bytes stay on disk; the runtime carries this path. */
export interface ChatAttachmentRef {
  id: string;
  name: string;
  path: string;
  size: number;
  mimeType?: string;
  source: 'file' | 'clipboard';
  /** Main-process projection for historical messages; never trusted for authorization. */
  availability?: 'available' | 'missing';
}

export interface DeliverableMeta {
  workId: string;
  accountName: string;
  status: string;
  campaigns: string;
  link: string;
  specsTitle: string;
  specs: string[];
  pitfallsTitle: string;
  pitfalls: string[];
}

export interface Deliverable {
  intro: string;
  title: string;
  meta: DeliverableMeta;
}

export type MessageKind = 'text' | 'deliverable' | 'system' | 'task';

export interface McpApprovalArgItem {
  key: string;
  value: string;
}

export interface McpApprovalMetadata {
  /** Configured server name in `mcp.json` (e.g. `luckin`, `notion`, `github`). */
  serverName: string;
  /** Matched built-in connector id when available (e.g. `luckin`, `mcdonalds`, `notion`). */
  connectorId?: string;
  /** Human-readable service name (e.g. `瑞幸咖啡`, `Notion`, or custom server name). */
  serviceTitle: string;
  /** Raw MCP tool name without `mcp__<server>__` prefix. */
  toolName: string;
  /** Optional MCP server-provided human title for the tool. */
  toolTitle?: string;
  /** Concise description of what this tool does. */
  toolDescription?: string;
  /** Risk classification flags driving the approval gate. */
  risk: ('destructive' | 'openWorld' | 'guard')[];
  /** Sanitized key-value summary of arguments about to be sent. */
  args?: McpApprovalArgItem[];
  /** Compact redacted JSON arguments for collapsible technical inspection. */
  rawArgsJson?: string;
  /** Clean task title without internal task UUID. */
  taskTitle?: string;
}

export interface QrCodeChatBlock {
  type: 'qrcode';
  /** Exact raw payload encoded into the QR code (e.g. `weixin://wxpay/...` or `https://...`). */
  url: string;
  /** Optional browser-openable fallback URL (e.g. official H5 payment page). */
  openUrl?: string;
  /** Optional display title (e.g. `瑞幸咖啡 · 待支付订单`). */
  title?: string;
  /** Optional formatted amount (e.g. `¥16.60`). */
  amount?: string;
  /** Optional order number or trade reference. */
  orderNo?: string;
  /** Optional scan hint or expiry notice. */
  note?: string;
}

export interface DouyinApprovalMetadata {
  action: 'takeover' | 'write';
  kind?: 'login' | 'publish' | 'comment' | 'update' | 'delete' | 'other';
  accountLabel?: string;
  instructions?: string;
  verificationUrl?: string;
  qrImage?: { taskId: string; relPath: string };
  expiresAt?: string;
  retryAfterSeconds?: number;
  commandPreview?: string;
  dryRunOutput?: string;
  mediaPreview?: { taskId: string; relPath: string; kind: 'video' | 'image' };
}

/** Ordered, renderer-safe content in an assistant reply. */
export type ChatContentBlock =
  | { type: 'markdown'; text: string }
  | QrCodeChatBlock
  | {
      type: 'approval';
      reportId: string;
      threadId: string;
      taskId: string;
      tool: string;
      mcp?: McpApprovalMetadata;
      browser?: {
        action: string;
        kind?: 'login' | 'captcha' | 'registration' | 'payment' | 'other';
        url?: string;
        preview?: string;
        instructions?: string;
        sessionId?: string;
        screenshot?: { taskId: string; relPath: string };
        screenshotSelector?: string;
      };
      desktop?: {
        action: string;
        kind?: 'login' | 'captcha' | 'confirm' | 'payment' | 'other';
        appId?: string;
        windowId?: string;
        preview?: string;
        instructions?: string;
        sessionId?: string;
        screenshot?: { taskId: string; relPath: string };
      };
      douyin?: DouyinApprovalMetadata;
      shell?: { command: string; cwd?: string };
      title: string;
      body: string;
      state: 'pending' | 'allowed' | 'denied';
    }
  | {
      type: 'workflow';
      reportId: string;
      threadId: string;
      taskId?: string;
      kind: 'question' | 'report';
      title: string;
      body: string;
      state: 'pending' | 'resolved';
    }
  | { type: 'image' | 'video' | 'audio'; source: { type: 'url'; url: string } | { type: 'artifact'; taskId: string; relPath: string }; alt?: string; title?: string }
  | { type: 'file'; source: { type: 'artifact'; taskId: string; relPath: string }; name?: string; title?: string };

/** The only user-visible response boundary of the Router. */
export interface RouterResponse {
  /** Blocks are rendered in this exact order. */
  blocks: ChatContentBlock[];
  /** An explicitly supplied external reply address, when one was present. */
  replyTarget?: string;
}

/** A durable, evidence-backed result handed from a Worker to the Router. */
export interface WorkResult {
  taskId: string;
  status: 'accepted' | 'rejected' | 'failed' | 'waiting';
  conclusion: string;
  artifacts: TaskArtifact[];
  /** Optional typed UI content blocks produced by tools (e.g. payment QR cards), delivered directly without LLM transcription. */
  blocks?: ChatContentBlock[];
  acceptance: TaskAcceptance | null;
  evidence: Array<{
    kind: 'source' | 'record';
    label: string;
    url?: string;
    refId?: string;
    excerpt?: string;
  }>;
}

/** ── Work / task pipeline (Phase 0) ─────────────────────────────────────── */

export type IssuePriority = 'P0' | 'P1' | 'P2' | 'P3';

export type LinkType = 'blocks' | 'duplicates' | 'relates';

export interface IssueLink {
  taskId: string;
  issueKey?: string;
  title: string;
  status: TaskStatus;
}

export type TaskStatus =
  | 'open'
  | 'running'
  | 'review'
  | 'accepted'
  | 'delivered'
  | 'rejected'
  | 'failed'
  /** Cancelled by the system, e.g. the assignee was terminated (F10). */
  | 'cancelled';

export interface TaskArtifact {
  id: string;
  /** Path relative to the task workspace. */
  relPath: string;
  bytes: number;
  sha256: string;
}

export interface TaskEvidence {
  /** argv form — never a shell string. */
  command: string[];
  exitCode: number | null;
  stdoutTail: string;
  stderrTail: string;
  durationMs: number;
}

export interface TaskAcceptance {
  verdict: 'pass' | 'fail';
  reason: string;
  evidence: TaskEvidence;
  createdAt: number;
}

export interface TaskStep {
  at: number;
  text: string;
}

/**
 * 执行体留在**过程**档里的一个动作（`09-worker-spec.md` W6）。
 *
 * 和 `TaskStep` 的分工是给谁看，不是详略：
 *
 * - `steps` 是**写给人读的叙述**：派了活、注入了几条记录、验收结论。一次尝试只有四条。
 * - `trace` 是**模型真实做了什么**：调了哪个工具、带了什么参数摘要、成没成、用了多久。
 *
 * 为什么必须分开：结论进 `report`（Router 与你看），过程进 `trace`（界面、Watchdog、
 * 事后复盘）。混成一档只有两种结局——Router 变成日志消费者，或者 Watchdog 什么也判不了。
 * 所以 **Router 两档都不读**，它只读 `report` 和事件。
 */
export type TaskTraceKind = 'tool' | 'file' | 'decision' | 'usage' | 'error';

export interface TaskTrace {
  id: string;
  taskId: string;
  /**
   * 单调递增。裁剪之后会留空洞——读的人据此得到「略去 N 步」，
   * 而不是以为这一段什么都没发生。
   */
  seq: number;
  at: number;
  kind: TaskTraceKind;
  /** 工具名或事件名：`bash` / `write` / `模型用量`。 */
  name: string;
  /** 参数摘要，一行；**不落全文**（长命令只留开头和长度）。 */
  argsDigest: string;
  /**
   * `true` / `false` = 确认成功 / 失败；`null` = **没拿到结果行，不知道**。
   *
   * 第三态是必需的：pi 在两种情况下会发出 `tool_execution_end` 却不带结果——
   * 工具任务 faulted，或者调用所在的运行结束了。前者是真失败，后者常常什么都没发生。
   * 把"不知道"画成 ✗ 会让界面替系统撒谎，所以宁可留一个空档。
   */
  ok: boolean | null;
  ms?: number;
  tokens?: number;
}

/**
 * 你在活还没干完时改的一句话。
 *
 * 单独一个类型而不是裸 `string[]`：它以后大概会长出「谁说的」「针对哪一版交付」，
 * 而那时库里已经存着旧数据了——加字段比重解释一个字符串便宜。
 */
export interface TaskSteering {
  note: string;
  at: number;
  /**
   * 这句话是什么。
   *
   * `steer`：你中途改方向（"主色换成蓝的"）。
   * `answer`：他回答了你请示的那个问题——它是对**你问的那句**的回复，不是新要求，
   * 所以进提示词时单独一段，而不是混在"改方向"里。
   */
  kind?: 'steer' | 'answer';
}

/**
 * 执行体看到的一条**原始记录**（§3.3）。
 *
 * 在这之前执行体只看到 Router 写的一句话（`brief`）——原始事件、这条线之前的汇报、
 * 之前跑过的任务，它一概看不到。后果不是"信息少"，是**不可自纠**：Router 把 A 理解成
 * B 时，执行体是唯一有机会发现的人，而它手里没有 A。
 *
 * 这里给的是 **ID + 摘要**，不是全文。全文留在库里，要用就 `recall <id>`——和 Router
 * 那一侧用的是同一个 spill 函数，所以两层看到的是同一段文字。
 */
export interface TaskRecord {
  kind: 'event' | 'report' | 'task';
  /** `recall <id>` 用的就是它。 */
  id: string;
  title: string;
  /** 已 spill 过的正文：头尾 + 略去了多少 + 全文怎么取。 */
  excerpt: string;
}

/**
 * 一个子任务交给父的**产出**（原文 §2.2 的 Agent Team）。
 *
 * 收口的判据只能是产物，不能是"它说它做完了"：父要拿这些文件合成自己的交付物，
 * 所以这里给的是**路径 + 结论**，不是一段叙述。
 */
export interface TaskChild {
  id: string;
  title: string;
  status: TaskStatus;
  /** 闸门的结论；没跑完、或根本没有闸门时为 null——那不叫通过。 */
  verdict: 'pass' | 'fail' | null;
  /** 为什么没过 / 为什么结束。父汇总时唯一有用的就是这句。 */
  reason: string;
  /** 它自己工作目录里的产物，相对路径。父要合成的东西在这些里面。 */
  artifacts: string[];
}

export interface WorkTask {
  id: string;
  title: string;
  brief: string;
  /** What must exist when the task is done, in plain language. */
  deliverableSpec: string;
  /** The Router-owned completion contract. */
  contract?: TaskContract;
  assigneeId: string;
  assigneeName: string;
  parentTaskId?: string;
  /** The project this work is charged to (§8.1); absent = no project axis. */
  projectGroupId?: string;
  /**
   * The v2 line of work this task belongs to. Absent for tasks created before
   * threads existed, and for work that never belonged to a goal.
   */
  threadId?: string;
  /**
   * The execution body that ran this task. Its id is the harness key, so two
   * workers on one thread never share a runtime. Absent on legacy tasks.
   */
  workerId?: string;
  /** How this task relates to prior turns on the same thread. */
  turnMode?: 'initial' | 'append' | 'pivot' | 'rework';
  /** Durable conversation entry id before this turn began (for clean pivot pruning). */
  checkpointEntryId?: number | null;
  /** Human handle, e.g. `ENG-12`; derived from the assignee's department code. */
  issueKey?: string;
  /** P0 (do it now) … P3 (someday). Defaults to P2. */
  priority: IssuePriority;
  labels: string[];
  dueAt?: number;
  /** Unfinished blockers: the task is not allowed to start until they are done. */
  blockedBy: IssueLink[];
  /** Set when a task is the manager sign-off of another task. */
  reviewOfTaskId?: string;
  /** Review tasks are judged by you, never by another manager review. */
  isReview: boolean;
  /** 0 for tasks you dispatched directly. */
  depth: number;
  /** How many subtasks this task decomposed into (0 for leaves). */
  childCount: number;
  estTokens: number;
  /** System-owned checker, run in the task workspace. */
  acceptanceCommand: string[];
  /** The assignee's charter, when it has one. */
  /** The job's responsibilities, read live from `position → job` at task load. */
  /** Standing core memory injected every run (USER.md excerpt + RULES.md). */
  memoryCore?: string;
  /** Matched pitfall warnings from PLAYBOOK.md for this task. */
  memoryPlaybook?: string[];
  /** Matched topic snippets from topics/*.md for this task. */
  memoryTopics?: string[];
  /** Current workspace rules (fact), most specific last. */
  facts?: { statement: string; scopeType: string }[];
  /**
   * 这件事的原始记录（事件 / 汇报 / 之前跑过的任务），带 ID 与摘要。
   *
   * 有了它，执行体才能"顺着引用图往回走"，而不是只能相信 Router 的转述。
   */
  records?: TaskRecord[];
  /**
   * 子任务的产出（拆解过才有）。只在父汇总那一轮注入。
   *
   * 在这里而不是塞进 `records`：记录是"这件事的来由"，子任务产物是"这件事的一部分
   * 已经做完了"。混在一起，父就分不清"谁说过什么"和"谁交了什么"。
   */
  children?: TaskChild[];
  /**
   * 你中途改的方向。
   *
   * 和 `brief` 分开存，因为它们是两种东西：`brief` 是派活时说的话，`steering` 是
   * 你后来改主意说的话，**后者优先**。每次尝试都会重新从库里读任务，所以写在
   * 这里的话下一轮一定带得上——这是 §8.2「随时介入」在双层架构里的落点。
   */
  steering?: TaskSteering[];
  /** Which system checker to run: an HTTP service or "an image is served with 200". */
  acceptanceTemplate: AcceptanceTemplate;
  status: TaskStatus;
  workspaceRelPath: string;
  createdAt: number;
  /** Last write to the row; used to detect abandoned running tasks. */
  updatedAt: number;
  startedAt?: number;
  finishedAt?: number;
  artifacts: TaskArtifact[];
  /** Final assistant answer captured from the worker conversation. */
  answer?: string;
  acceptance?: TaskAcceptance;
  /** How many times the system checked this task (1 = no repair needed). */
  attempts: number;
  /** Real token spend accumulated across attempts (charged on settle). */
  tokensUsed: number;
  /** Real spend in USD, from the model's price and pi's usage accounting. */
  costUsd: number;
  error?: string;
  /**
   * 这次停下**是哪一类**（`09-worker-spec.md` §3.7）。
   *
   * 只有一句 `error` 时，「缺模型」和「闸门没过」长得一模一样，于是前者会得到一个
   * 永远不会好的重试、后者会被说成"跑挂了"。分类的作用不是好看，是决定**要不要重试**、
   * **线该停在哪个状态**、**要不要打扰人**。
   */
  errorKind?: TaskFailureKind;
  steps: TaskStep[];
}

/**
 * 任务停下（或差点停下）的七种原因。
 *
 * 前五种由任务自己判定并落库；后两种是**线的状态**而不是任务的失败——它们由线程
 * 与汇报表达（`escalate` / `hand_back`），这里留着是为了让界面只有一套词。
 */
export type TaskFailureKind =
  /** 模型 5xx / 超时 / 工具瞬时错：消耗尝试，值得再跑一次。 */
  | 'retryable'
  /** 闸门没过：带反馈重试，用尽尝试后停下。 */
  | 'rejected'
  /** 没有可执行闸门：跑完了也判不了对错，只能等人看。 */
  | 'unverified'
  /** 等拍板（`escalate`）：线挂在 `waiting`，不消耗尝试。 */
  | 'needs_decision'
  /** 交回（`hand_back`）：不该我做，不算失败。 */
  | 'handed_back'
  /** 起不来：没模型、前置未完成——重试一万次也不会好。 */
  | 'blocked'
  /** 被收线或被人取消。 */
  | 'cancelled';

/** ── 你是谁：工作台资料与称呼 ─────────────────────────────────────────── */

/**
 * 一个执行体不许调用的工具。
 *
 * 用**黑名单**而不是白名单：空策略的意思是"当前运行时能装的都给它"，所以新扩展会
 * 自动出现在已有执行体身上，而不是因为有人拨过一次开关就被静默关掉。
 */
export interface ToolPolicy {
  /** Extension names (e.g. `opc.image`) this executor must not get. */
  disabledExtensions: string[];
  /** Tool names (e.g. `bash`) this executor must not get, even when installed. */
  disabledTools: string[];
}

/**
 * 这台机器上的那个工作台：`company` 那一行，加上没有自己列的那点资料
 * （你在做什么、一句话目标、配色、怎么称呼你）。读写都走 `window.opc.company`，
 * 所以渲染层不会在 localStorage 里存第二份。
 */
export interface CompanyProfile {
  id: string;
  /** Displayed in the title bar and on the onboarding card. */
  name: string;
  /** `content` | `ecommerce` | … — 渲染层拥有这份词汇表。 */
  domain: string;
  goal: string;
  /** Brand palette id; unknown ids fall back to the default palette entry. */
  colorId: string;
  /** What you are called in the UI ("我" by default). */
  userName: string;
  /** Custom display name for the chat assistant ("Buddy" by default). */
  assistantName: string;
  /** Uploaded logo as a base64 data URL; absent = monogram. */
  logo?: string;
  /** Uploaded avatar as a base64 data URL; absent = initials. */
  userAvatar?: string;
  /** Personal response preferences, applied by the Router on every turn. */
  replyTone: 'friendly' | 'balanced' | 'professional';
  replyDetail: 'concise' | 'balanced' | 'detailed';
  replyInstructions: string;
}

/** Partial update; omitted fields keep their stored value. */
export interface CompanyProfilePatch {
  name?: string;
  domain?: string;
  goal?: string;
  colorId?: string;
  userName?: string;
  assistantName?: string;
  /** Data URL; `''` removes the uploaded image. */
  logo?: string;
  userAvatar?: string;
  replyTone?: 'friendly' | 'balanced' | 'professional';
  replyDetail?: 'concise' | 'balanced' | 'detailed';
  replyInstructions?: string;
}

/** ── Runtime environments (global base environment) ────────────────────── */

/** Languages the app knows how to launch. */
export type RuntimeKind = 'node' | 'python';

/**
 * One selectable interpreter. The environment is company-wide: every employee
 * shares it, so there is deliberately no per-employee or per-task override.
 */
export interface RuntimeProfile {
  id: string;
  name: string;
  kind: RuntimeKind;
  /** Absolute interpreter path; '' for a built-in that is detected at use time. */
  binary: string;
  /** Directories prepended to PATH (venv/bin, nvm/.../bin, conda env bin). */
  binDirs: string[];
  /** Variables overlaid on the child process. */
  env: Record<string, string>;
  /** Built-ins come from code and cannot be deleted. */
  isCustom: boolean;
  createdAt: number;
}

/** Which profile is in force for each language. `null` = auto-pick. */
export interface RuntimeState {
  profiles: RuntimeProfile[];
  active: Record<RuntimeKind, string | null>;
}

/** Availability of one profile, refreshed by a probe. */
export interface RuntimeStatus {
  profileId: string;
  available: boolean;
  /** Resolved absolute binary, when it exists. */
  binary?: string;
  version?: string;
  /** Why it is unavailable, or a non-fatal note. */
  detail?: string;
}

export interface RuntimeSnapshot extends RuntimeState {
  statuses: RuntimeStatus[];
}

/** The only fields the settings page may submit for a new custom profile. */
export interface RuntimeProfileDraft {
  name: string;
  kind: RuntimeKind;
  binary: string;
}

/** Result of inspecting an interpreter before saving it. */
export interface RuntimeInspection {
  ok: boolean;
  binary: string;
  version?: string;
  detail?: string;
  /** Derived by looking at the interpreter's layout (venv / conda). */
  binDirs: string[];
  env: Record<string, string>;
}

/**
 * An engine whose models ship *with* the app — you cannot pick another one,
 * so it is never a profile. It still belongs on the runtime page: "can this
 * machine read a picture" is machine state, exactly like a missing interpreter.
 *
 * Deliberately thin: the page answers "on or off", and the file inventory is a
 * build-time concern that belongs in the error message, not in the UI.
 */
export interface BundledRuntime {
  id: string;
  name: string;
  /** What actually runs it, e.g. `onnxruntime-web · WASM/WebGPU`. */
  engine: string;
  version: string;
  /**
   * `incomplete` = a file is missing or truncated (reinstall fixes it);
   * `corrupt` = right size, wrong bytes (only a hash can see that).
   */
  state: 'ok' | 'incomplete' | 'corrupt';
  /** How many of the expected files failed; nothing when `state` is `ok`. */
  broken: number;
}

/** ── Model providers (slice A) ─────────────────────────────────────────── */

export type ModelCapability = 'chat' | 'image' | 'classifier' | 'asr' | 'tts' | 'video';

/** Primary chat wire protocols offered in Settings → Models → LLM. */
export const PRIMARY_CHAT_PROTOCOLS = [
  'openai-completions',
  'openai-responses',
  'anthropic-messages',
  'google-generative-ai',
] as const;

/** All chat wire protocols supported by pi-ai (`runtime.ts:apiFor`). */
export const CHAT_PROTOCOLS = [
  ...PRIMARY_CHAT_PROTOCOLS,
  'google-interactions',
  'openai-codex-responses',
  'azure-openai-responses',
  'bedrock-converse-stream',
  'google-vertex',
  'mistral-conversations',
  'pi-messages',
] as const;

export type ChatProtocol = (typeof CHAT_PROTOCOLS)[number];

/** Suggests a native chat protocol from a model id (used for presets & manual-add hints). */
export function inferNativeChatProtocol(modelId: string): ChatProtocol {
  const normalized = modelId.trim().toLowerCase().replace(/^[^/]+\//, '');
  if (normalized.startsWith('claude-')) return 'anthropic-messages';
  if (normalized.startsWith('gemini-')) return 'google-generative-ai';
  return 'openai-completions';
}

/** Wire protocols supported by the video generation engine. Mirrors `ModelOption.api`. */
export const VIDEO_PROTOCOLS = [
  'fal-queue',
  'openrouter-videos',
  'volcengine-ark-video',
  'kling-video',
  'minimax-video',
  'google-veo',
  'openai-videos',
  'new-api-videos',
] as const;

export type VideoProtocol = (typeof VIDEO_PROTOCOLS)[number];

/** Normalized controls exposed by the image tool. Provider adapters translate them to wire fields. */
export type ImageParameterName =
  | 'size'
  | 'aspect_ratio'
  | 'quality'
  | 'style'
  | 'background'
  | 'output_format'
  | 'frame_count'
  | 'frame_duration_ms'
  | 'complexity'
  | 'seed'
  | 'negative_prompt';

export interface ImageParameterSpec {
  type: 'string' | 'number' | 'integer' | 'boolean' | 'enum';
  values?: string[];
  format?: 'gpt-image-size' | 'dashscope-image-size';
  minimum?: number;
  maximum?: number;
  default?: string | number | boolean;
  description?: string;
}

/** Per-model image controls. Omitted parameters must not be sent to the provider. */
export interface ImageModelCapabilities {
  parameters: Partial<Record<ImageParameterName, ImageParameterSpec>>;
}

/** One selectable model, flattened for the UI. */
export interface ModelOption {
  id: string;
  name: string;
  capability: ModelCapability;
  /** Context window in tokens; compaction thresholds are derived from it. */
  contextWindow?: number;
  /** API kind of this model (`openai-completions`, `anthropic-messages`, ...). */
  api?: string;
  /** Whether the model accepts image input. Absent = unknown. */
  vision?: boolean;
  /** Whether the model supports reasoning/thinking. Absent = unknown. */
  reasoning?: boolean;
  /** USD per 1M tokens. Mirrors pi's ModelCost, cache included. */
  inputUsdPerM?: number;
  outputUsdPerM?: number;
  cacheReadUsdPerM?: number;
  cacheWriteUsdPerM?: number;
  /** USD per generated second for video models (Settings → Video). */
  usdPerSecond?: number;
  /** Context-bucket pricing: rates above `inputTokensAbove` input tokens. */
  tiers?: PriceTier[];
  /**
   * Switched on for image generation (Settings → Image).
   *
   * An image-capable row can sit in the list for other reasons — the LLM page
   * materialises a provider's whole catalog, image models included — so "the row
   * exists" must never be read as "this model is enabled for images".
   */
  imageEnabled?: boolean;
  /** Parameters the model accepts when used by `generate_image`. */
  imageParameters?: ImageModelCapabilities;
  /** Switched on for video generation (Settings → Video). */
  videoEnabled?: boolean;
  /**
   * Switched on for speech (Settings → Voice). Separate from `capability`
   * because the LLM page materialises a provider's whole catalog, voice models
   * included; a stored row alone must not make the mic or read-aloud resolve
   * to it.
   */
  voiceEnabled?: boolean;
  /**
   * Switched on for chat (Settings → LLM). Absent means enabled: every row
   * stored before this switch existed keeps working, so the flag is opt-out.
   * A disabled model is not registered with the runtime, which is how a
   * provider with 600 catalog models stays usable.
   */
  chatEnabled?: boolean;
  /**
   * Switched on for decisions (Settings → Decision).
   *
   * Classifier rows are a different operation, not a chat variant: Jev answers
   * typed questions about a `state` and never produces text. The LLM page may
   * have stored such an id as a chat row before this switch existed, so only the
   * explicit flag makes it resolvable by `decisions.classify`.
   */
  decisionEnabled?: boolean;
}

/** A chat row is usable unless it was explicitly switched off. */
export function isChatModelEnabled(model: { chatEnabled?: boolean }): boolean {
  return model.chatEnabled !== false;
}

/**
 * Whether the LLM page should list this provider.
 *
 * The LLM page is the chat page. Two kinds of rows do not belong there:
 *
 * - relays created on the Decision page (`scope: 'decision'`), whose models are
 *   classifiers;
 * - rows written before `scope` existed that only own classifier models.
 *
 * A provider that mixes chat and classifier models (OpenRouter) stays visible:
 * one row legitimately serves both pages.
 */
export function isLlmProvider(provider: {
  scope?: ProviderScope;
  models?: readonly { capability?: string }[];
}): boolean {
  if (provider.scope === 'decision' || provider.scope === 'video') return false;
  const models = provider.models ?? [];
  // Empty means "just created, no models yet" — that row is still being set up,
  // so it stays where it was created instead of vanishing from both pages.
  return !(
    models.length > 0 &&
    models.every((model) => model.capability === 'classifier' || model.capability === 'video')
  );
}

export interface CatalogModel {
  id: string;
  name: string;
  type: 'chat' | 'image' | 'video' | 'classifier' | 'asr' | 'tts';
  api: string;
  contextWindow?: number;
  reasoning?: boolean;
  /**
   * pi 自己算出来的可用思考档位（`getSupportedThinkingLevels`）。
   *
   * 不是猜的，也不是我们维护的映射表：`reasoning` 为 false 时是 `['off']`，
   * 支持思考的模型会带上 `thinkingLevelMap` 里允许的那几档（`xhigh` / `max`
   * 只有映射里明确写了才出现）。手填的、目录里没有的模型没有这个字段，
   * 由界面退回默认三档。
   */
  thinkingLevels?: string[];
  vision?: boolean;
  /** Parameters the model accepts when used by `generate_image`. */
  imageParameters?: ImageModelCapabilities;
  /** USD per generated second for video models. */
  usdPerSecond?: number;
  price?: {
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
    tiers?: {
      inputTokensAbove: number;
      input: number;
      output: number;
      cacheRead: number;
      cacheWrite: number;
    }[];
  };
}

export interface CatalogProvider {
  id: string;
  baseUrl: string;
  apis: string[];
  /** Whether this built-in provider supports OAuth login (computed from pi-ai metadata). */
  supportsOauth?: boolean;
  counts: { chat: number; image: number; video: number; classifier: number; asr: number; tts: number };
  models: CatalogModel[];
}

export interface PriceTier {
  inputTokensAbove: number;
  inputUsdPerM: number;
  outputUsdPerM: number;
  cacheReadUsdPerM: number;
  cacheWriteUsdPerM: number;
}

/** Mirror of pi's compaction policy, edited in Settings → 工作区与压缩. */
export interface CompactionSettings {
  enabled: boolean;
  /** Free space kept for the answer; compaction starts above `contextWindow - reserve`. */
  reserveTokens: number;
  /** Recent context kept verbatim. */
  keepRecentTokens: number;
  /** Start a background compaction this far below the blocking threshold; 0 disables. */
  backgroundTokens: number;
  /** Extra safety margin (%) reserved on >128K models for Worker runs; 0 disables. */
  safetyMarginPercent: number;
}

export const DEFAULT_MODEL_CONTEXT_WINDOW = 128_000;
export const WORKER_SAFETY_MARGIN_MIN_WINDOW = 128_000;
export const ROUTER_EFFECTIVE_WINDOW_CAP = 272_000;
export const COMPACTION_MIN_ACTIVE_HEADROOM = 8_192;

export const DEFAULT_COMPACTION_SETTINGS: CompactionSettings = {
  enabled: true,
  reserveTokens: 16_384,
  keepRecentTokens: 20_000,
  backgroundTokens: 32_768,
  safetyMarginPercent: 15,
};

export interface ResolvedCompactionThresholds {
  /** Real model context window after fallback for missing/zero metadata. */
  realWindow: number;
  /** Window ceiling actually used for scheduling (Worker = realWindow; Router = min(realWindow, 272K)). */
  effectiveWindow: number;
  /** Extra safety margin tokens reserved above `reserveTokens` (Worker >128K models only). */
  safetyMarginTokens: number;
  /** Effective `reserveTokens` relative to `realWindow` (passed to pi-durable `modelOverrides`). */
  effectiveReserveTokens: number;
  /** Context size where generation blocks to compact (`effectiveWindow - userReserve - safetyMargin`). */
  blockingTokens: number;
  /** Context size where background/soft compaction starts; `undefined` when disabled or `backgroundTokens === 0`. */
  backgroundTokensTrigger: number | undefined;
  /** Override for pi-durable `backgroundTokens` only when clamped below absurdly large user values. */
  effectiveBackgroundTokensOverride: number | undefined;
  /** Whether the model's stored contextWindow metadata fell back to 128K default. */
  usedDefaultWindow: boolean;
}

/** Normalizes partial or legacy stored compaction objects against defaults. */
export function normalizeCompactionSettings(
  settings?: Partial<CompactionSettings> | null,
): CompactionSettings {
  const clampInt = (val: unknown, fallback: number, min: number, max: number): number => {
    if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
    return Math.min(max, Math.max(min, Math.round(val)));
  };
  return {
    enabled: settings?.enabled ?? DEFAULT_COMPACTION_SETTINGS.enabled,
    reserveTokens: clampInt(
      settings?.reserveTokens,
      DEFAULT_COMPACTION_SETTINGS.reserveTokens,
      1024,
      1_000_000,
    ),
    keepRecentTokens: clampInt(
      settings?.keepRecentTokens,
      DEFAULT_COMPACTION_SETTINGS.keepRecentTokens,
      0,
      1_000_000,
    ),
    backgroundTokens: clampInt(
      settings?.backgroundTokens,
      DEFAULT_COMPACTION_SETTINGS.backgroundTokens,
      0,
      1_000_000,
    ),
    safetyMarginPercent: clampInt(
      settings?.safetyMarginPercent,
      DEFAULT_COMPACTION_SETTINGS.safetyMarginPercent,
      0,
      40,
    ),
  };
}

/** Resolves a model's context window, falling back to 128K when absent or `<= 0`. */
export function effectiveContextWindow(contextWindow?: number): number {
  if (typeof contextWindow === 'number' && Number.isFinite(contextWindow) && contextWindow > 0) {
    return Math.round(contextWindow);
  }
  return DEFAULT_MODEL_CONTEXT_WINDOW;
}

function resolveCompactionThresholdsCore(
  settings: Partial<CompactionSettings> | CompactionSettings,
  rawContextWindow: number | undefined,
  options: { effectiveWindowCap?: number; applySafetyMargin: boolean },
): ResolvedCompactionThresholds {
  const normalized = normalizeCompactionSettings(settings);
  const usedDefaultWindow = !(
    typeof rawContextWindow === 'number' &&
    Number.isFinite(rawContextWindow) &&
    rawContextWindow > 0
  );
  const realWindow = effectiveContextWindow(rawContextWindow);
  const effectiveWindow =
    options.effectiveWindowCap && options.effectiveWindowCap > 0
      ? Math.min(realWindow, options.effectiveWindowCap)
      : realWindow;

  const safetyMarginTokens =
    options.applySafetyMargin &&
    realWindow > WORKER_SAFETY_MARGIN_MIN_WINDOW &&
    normalized.safetyMarginPercent > 0
      ? Math.round(realWindow * (normalized.safetyMarginPercent / 100))
      : 0;

  const minActiveBudget = Math.min(COMPACTION_MIN_ACTIVE_HEADROOM, Math.floor(effectiveWindow / 2));
  const maxReserveInsideEffective = Math.max(0, effectiveWindow - minActiveBudget);
  const clampedEffectiveReserve = Math.min(
    maxReserveInsideEffective,
    normalized.reserveTokens + safetyMarginTokens,
  );
  const blockingTokens = effectiveWindow - clampedEffectiveReserve;
  const effectiveReserveTokens = realWindow - blockingTokens;

  if (!normalized.enabled || normalized.backgroundTokens <= 0) {
    return {
      realWindow,
      effectiveWindow,
      safetyMarginTokens,
      effectiveReserveTokens,
      blockingTokens,
      backgroundTokensTrigger: undefined,
      effectiveBackgroundTokensOverride: undefined,
      usedDefaultWindow,
    };
  }

  const rawBackgroundTrigger = blockingTokens - normalized.backgroundTokens;
  const minBackgroundTrigger = Math.min(
    Math.max(minActiveBudget, normalized.keepRecentTokens),
    Math.max(minActiveBudget, blockingTokens - 1024),
  );
  const backgroundTokensTrigger = Math.max(minBackgroundTrigger, rawBackgroundTrigger);
  const adjustedBackgroundHeadroom = blockingTokens - backgroundTokensTrigger;
  const effectiveBackgroundTokensOverride =
    adjustedBackgroundHeadroom !== normalized.backgroundTokens
      ? Math.max(1024, adjustedBackgroundHeadroom)
      : undefined;

  return {
    realWindow,
    effectiveWindow,
    safetyMarginTokens,
    effectiveReserveTokens,
    blockingTokens,
    backgroundTokensTrigger,
    effectiveBackgroundTokensOverride,
    usedDefaultWindow,
  };
}

/** Resolves Worker compaction thresholds from real contextWindow + extra safety margin + UI settings. */
export function resolveWorkerCompactionThresholds(
  settings: Partial<CompactionSettings> | CompactionSettings,
  contextWindow?: number,
): ResolvedCompactionThresholds {
  return resolveCompactionThresholdsCore(settings, contextWindow, { applySafetyMargin: true });
}

/** Resolves Router compaction thresholds with effective ceiling capped at 272K. */
export function resolveRouterCompactionThresholds(
  settings: Partial<CompactionSettings> | CompactionSettings,
  contextWindow?: number,
): ResolvedCompactionThresholds {
  return resolveCompactionThresholdsCore(settings, contextWindow, {
    effectiveWindowCap: ROUTER_EFFECTIVE_WINDOW_CAP,
    applySafetyMargin: false,
  });
}

/**
 * Which settings page owns a provider row.
 *
 * A custom relay created on the Decision page serves classifiers only, so the
 * LLM page must not offer it as a chat provider. Built-in providers are always
 * `llm`: they ship with the app and one row may serve chat and decisions at once
 * (OpenRouter is both). The field only decides *visibility*, never capability.
 */
export type ProviderScope = 'llm' | 'decision' | 'video';

/**
 * Settings capability scope that owns a saved API key for a provider.
 *
 * Keeping keys partitioned by capability ensures configuring an API key on one
 * page (e.g. Wordless on LLM) never overwrites or leaks into Decision, Image,
 * Video, or Voice.
 */
export type ModelKeyScope = 'llm' | 'decision' | 'image' | 'video' | 'voice';

export const MODEL_KEY_SCOPES: readonly ModelKeyScope[] = [
  'llm',
  'decision',
  'image',
  'video',
  'voice',
];

export interface ProviderConfig {
  id: string;
  name: string;
  /** Empty for providers whose SDK default applies. */
  baseUrl: string;
  /** pi api kind, e.g. `openai-completions` / `anthropic-messages`. */
  api: string;
  isCustom: boolean;
  /** Owner page; `undefined` means `llm`. */
  scope?: ProviderScope;
  /**
   * Provider id whose icon this one reuses (custom providers only). Empty or
   * undefined falls back to initials.
   */
  icon?: string;
  /** Never carries the secret: true when a key is saved for the `llm` scope. */
  hasKey: boolean;
  /** Per-capability key availability (`llm`, `decision`, `image`, `video`, `voice`). */
  keyScopes?: Partial<Record<ModelKeyScope, boolean>>;
  models: ModelOption[];
  updatedAt: number;
}

/**
 * Checks whether `provider` has a saved API key for `scope`.
 * Falls back to `provider.hasKey` only when `keyScopes` is omitted by legacy fixtures.
 */
export function hasProviderKeyForScope(
  provider: Pick<ProviderConfig, 'hasKey' | 'keyScopes'> | undefined,
  scope: ModelKeyScope = 'llm',
): boolean {
  if (!provider) return false;
  if (provider.keyScopes) return provider.keyScopes[scope] === true;
  return provider.hasKey;
}

/** Default built-in AI aggregation gateway provider (immutable; API keys are scoped per capability page). */
export const WORDLESS_PROVIDER_ID = 'wordless';
export const WORDLESS_PROVIDER_NAME = 'Wordless';
export const WORDLESS_BASE_URL = 'https://newapi.20250230.xyz/v1';
export const WORDLESS_SITE_URL = 'https://newapi.20250230.xyz';

/**
 * Which default slot a model can be written to.
 *
 * One list, because this union is repeated by the IPC bridge, the settings page
 * and the service. When the two copies drift, the failure is a silently rejected
 * write from the renderer — the kind of bug nobody notices until a setting
 * refuses to stick.
 */
export type ModelRole =
  | 'llm'
  | 'router'
  | 'translation'
  | 'image'
  | 'video'
  | 'asr'
  | 'tts'
  | 'decision';

export const MODEL_ROLES: readonly ModelRole[] = [
  'llm',
  'router',
  'translation',
  'image',
  'video',
  'asr',
  'tts',
  'decision',
];

/** Which model plays which role. `null` = not configured. */
export interface ModelDefaults {
  /** Writes deliverables for tasks (the execution bodies). */
  llm: ModelRef | null;
  /**
   * Runs the Router conversation: receiving events, deciding what to open,
   * talking to you.
   *
   * Separate from `llm` on purpose: the Router mostly reads short event
   * batches, so a light model is often enough, while the execution bodies may
   * need the strong one. `null` = follow `llm` (the historical behaviour).
   */
  router: ModelRef | null;
  /**
   * Dedicated chat model for selection/context translation.
   * `null` = auto-follow (`router` -> `llm` -> first enabled chat model).
   */
  translation: ModelRef | null;
  image: ModelRef | null;
  video: ModelRef | null;
  /** Speech recognition (microphone input). */
  asr: ModelRef | null;
  /** Speech synthesis (read aloud). */
  tts: ModelRef | null;
  /** Structured decisions (Jev / System One classifiers). */
  decision: ModelRef | null;
}

/** ── Decision (System One / classifier) ────────────────────────────────── */

/**
 * One typed question sent to a decision model.
 *
 * `bool` is the public name for TypeSafe's `noul` wire type; the pi adapter
 * translates between them, so the app never has to know the vendor vocabulary.
 */
export type DecisionQuestion =
  | {
      type: 'choice';
      /** What the model should decide. Required by every System One service. */
      instructions: string;
      /** Choice name → what it means. Jev requires at least one. */
      criteria: Record<string, string>;
    }
  | {
      type: 'score';
      instructions: string;
      /** Ordered rubric; index is the score (0-based). */
      criteria: string[];
    }
  | {
      type: 'bool';
      instructions: string;
      /** What true / false mean. pi's classifier contract requires both. */
      criteria: { true: string; false: string };
    };

export type DecisionAnswer =
  | {
      type: 'choice';
      choice: string;
      confidence: number;
      probabilities: Record<string, number>;
    }
  | {
      type: 'score';
      score: number;
      confidence: number;
      legend?: Record<string, string>;
      probabilities?: Record<string, number>;
    }
  | { type: 'bool'; probability: number };

export interface DecisionClassifyInput {
  /** Free text sent as the request's `state`, wrapped as `{ text }`. */
  state: string;
  questions: Record<string, DecisionQuestion>;
  /** Explicit provider; disambiguates when multiple providers enable the same `modelId`. */
  providerId?: string;
  /** Explicit model; omitted means the configured default decision model. */
  modelId?: string;
}

export type UsageCostSource =
  | 'provider'
  | 'configured'
  | 'builtin'
  | 'unpriced'
  | 'legacy';

export interface DecisionClassifyResult {
  ok: boolean;
  /** The configured model id that answered (`jev-latest`); aliases resolve upstream. */
  model?: string;
  answers?: Record<string, DecisionAnswer>;
  usage?: {
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens?: number;
    cacheWriteTokens?: number;
    costUsd?: number;
    costSource?: UsageCostSource;
  };
  error?: string;
}

/** ── Speech (ASR / TTS) ────────────────────────────────────────────────── */

export type SpeechLanguage = 'auto' | 'zh' | 'en';

export type SpeechStreamMode = 'realtime' | 'vad-chunked';

/**
 * Metadata registry for all ASR wire protocols supported across providers.
 * Used uniformly by the main speech service, the Settings → Voice page, and
 * batch-HTTP fallback routing for workspace audio transcription.
 */
export const SPEECH_ASR_PROTOCOL_META = {
  'volcengine-sauc-asr': { mode: 'realtime', batchHttp: false },
  'dashscope-realtime-asr': { mode: 'realtime', batchHttp: false },
  'dashscope-funasr-realtime': { mode: 'realtime', batchHttp: false },
  'openai-realtime-asr': { mode: 'realtime', batchHttp: false },
  'xiaomi-audio': { mode: 'vad-chunked', batchHttp: true },
  'openai-audio': { mode: 'vad-chunked', batchHttp: true },
} as const satisfies Record<string, { mode: SpeechStreamMode; batchHttp: boolean }>;

export type SpeechProtocol = keyof typeof SPEECH_ASR_PROTOCOL_META;

export const SPEECH_PROTOCOLS = Object.keys(
  SPEECH_ASR_PROTOCOL_META,
) as readonly SpeechProtocol[];

export function normalizeSpeechProtocol(value: string | undefined): SpeechProtocol {
  return SPEECH_PROTOCOLS.find((protocol) => protocol === value) ?? 'xiaomi-audio';
}

export function speechProtocolMode(protocol: string | undefined): SpeechStreamMode {
  return SPEECH_ASR_PROTOCOL_META[normalizeSpeechProtocol(protocol)].mode;
}

export function isBatchHttpSpeechProtocol(protocol: string | undefined): boolean {
  return SPEECH_ASR_PROTOCOL_META[normalizeSpeechProtocol(protocol)].batchHttp;
}

export interface SpeechStreamStartInput {
  language?: SpeechLanguage;
  /** Explicit model; omitted means the configured default ASR model. */
  modelId?: string;
}

export interface SpeechStreamStartResult {
  ok: boolean;
  sessionId?: string;
  mode?: SpeechStreamMode;
  /** Target PCM16 mono sample rate expected from renderer capture (16000 Hz). */
  sampleRate?: number;
  model?: string;
  error?: string;
}

export interface SpeechStreamStopResult {
  ok: boolean;
  error?: string;
}

export type SpeechStreamEvent =
  | {
      sessionId: string;
      type: 'status';
      status: 'connecting' | 'listening' | 'flushing';
    }
  | {
      sessionId: string;
      type: 'partial';
      itemId: string;
      text: string;
    }
  | {
      sessionId: string;
      type: 'commit';
      itemId: string;
      text: string;
    }
  | {
      sessionId: string;
      type: 'error';
      error: string;
      fatal: boolean;
    }
  | {
      sessionId: string;
      type: 'ended';
      totalSeconds?: number;
    };

export interface SpeechTranscribeInput {
  /** Raw audio bytes, never a data URL: the renderer records and sends WAV. */
  audio: Uint8Array;
  mimeType: string;
  language?: SpeechLanguage;
  /** Explicit model; omitted means the configured default ASR model. */
  modelId?: string;
}

export interface SpeechTranscribeResult {
  ok: boolean;
  text?: string;
  model?: string;
  /** Audio duration reported by the provider, when it does. */
  seconds?: number;
  error?: string;
}

export interface SpeechSynthesizeInput {
  text: string;
  /** Built-in voice id (Xiaomi) or an OpenAI voice name. */
  voice?: string;
  format?: 'wav' | 'mp3';
  /** Explicit model; omitted means the configured default TTS model. */
  modelId?: string;
}

export interface SpeechSynthesizeResult {
  ok: boolean;
  bytes?: Uint8Array;
  mimeType?: string;
  model?: string;
  error?: string;
}

export interface ModelRef {
  providerId: string;
  modelId: string;
}

export interface ProviderDraft {
  id: string;
  name: string;
  baseUrl: string;
  api: string;
  isCustom: boolean;
  /** `undefined` leaves the stored owner page untouched. */
  scope?: ProviderScope;
  /** Provider id whose icon to reuse; `''` clears it, `undefined` leaves it unchanged. */
  icon?: string;
  /** Optional plaintext key; encrypted in the main process and never echoed back. */
  apiKey?: string;
  /** Target capability page owning `apiKey`; defaults to `scope` (`decision` / `video`) or `llm`. */
  apiKeyScope?: ModelKeyScope;
}

export interface ProviderTestResult {
  ok: boolean;
  message: string;
  models?: ModelOption[];
  durationMs?: number;
}

/** ── Budget (Phase 0, slice B) ─────────────────────────────────────────── */

/**
 * The four axes a run can be charged on (§8.1). `project` and `department` exist
 * because a project is where money is actually decided; `company` is the backstop.
 */
export type BudgetScope = 'company' | 'employee' | 'project' | 'department';
export type BudgetState = 'ok' | 'warn' | 'stopped';


export interface Budget {
  id: string;
  scope: BudgetScope;
  scopeId: string;
  /** `YYYY-MM` for monthly budgets. */
  periodKey: string;
  limitTokens: number;
  usedTokens: number;
  reservedTokens: number;
  /** limit - used - reserved, never negative. */
  availableTokens: number;
  warnAt: number;
  hardStopAt: number;
  isStopped: boolean;
  state: BudgetState;
  updatedAt: number;
}

export type BudgetErrorCode =
  | 'BUDGET_STOPPED'
  | 'BUDGET_EXCEEDED'
  | 'BUDGET_MISSING'
  /** The assignee is unknown or no longer employed. */
  | 'ASSIGNEE_UNAVAILABLE'
  /** Decomposition refusals (depth / fan-out / budget / hierarchy). */
  | 'DECOMPOSE_EMPTY'
  | 'DECOMPOSE_DEPTH'
  | 'DECOMPOSE_FANOUT'
  | 'DECOMPOSE_BUDGET'
  | 'DECOMPOSE_NOT_ASSIGNABLE'
  | 'DECOMPOSE_SELF';

/** Structured refusal: the UI shows this verbatim instead of a generic error. */
export interface BudgetError {
  code: BudgetErrorCode;
  message: string;
  budget?: Budget;
  requestedTokens?: number;
}

/** Task-level refusal (budget, employment, decomposition). */
export type TaskError = BudgetError;

/**
 * How a call's money is decided (doc: `docs/ai-billing.md` §4.1).
 *
 * `provider_first` is the default: trust a provider-reported amount when there is
 * one, otherwise fall back to the price list you maintains. The two strict
 * modes exist for audit (`configured_only`) and invoice-parity (`provider_only`)
 * installs.
 */
export type PricingMode = 'provider_first' | 'configured_only' | 'provider_only';

/** Only USD is stored; CNY is a display conversion at a manual rate. */
export type DisplayCurrency = 'USD' | 'CNY';

/** Settings → 通用 → 计费. One row per install, stored in `app_setting`. */
export interface BillingSettings {
  pricingMode: PricingMode;
  displayCurrency: DisplayCurrency;
  /** 1 USD = N CNY. Display-only; the ledger never converts. */
  usdCnyRate: number;
  /** Last write to any of the three keys, for "最后修改" in the UI. */
  updatedAt: number;
}

/** `usdCnyRate` is a manual planning rate, not a live quote. */
export const DEFAULT_BILLING_SETTINGS: BillingSettings = {
  pricingMode: 'provider_first',
  displayCurrency: 'CNY',
  usdCnyRate: 7.3,
  updatedAt: 0,
};

export interface BillingSettingsPatch {
  pricingMode?: PricingMode;
  displayCurrency?: DisplayCurrency;
  usdCnyRate?: number;
}

export type CreateTaskResult =
  | { ok: true; task: WorkTask }
  | { ok: false; error: BudgetError };

export type AcceptanceTemplate =
  | 'http-ok'
  /** 交付物自带的 node:test 套件必须跑通（普通软件工作的默认闸门）。 */
  | 'node-test'
  | 'image-200'
  | 'review-verdict';

export type TaskOutputSpec =
  | { kind: 'text'; description: string }
  | { kind: 'file'; description: string; path: string };

/** Router's explicit task contract. It constrains completion, not implementation. */
export interface TaskContract {
  objective: string;
  deliverable: string;
  outputs: TaskOutputSpec[];
  attachments?: ChatAttachmentRef[];
  acceptance?: {
    command: string[];
    template?: AcceptanceTemplate;
  };
}

/** One subtask a manager wants to create. */
export interface SubtaskDraft {
  title: string;
  /** New callers should provide an explicit contract. Legacy decomposition
   * payloads are normalized at the service boundary during migration. */
  contract?: TaskContract;
  brief?: string;
  deliverableSpec?: string;
  assigneeId: string;
  estTokens: number;
  acceptanceTemplate?: AcceptanceTemplate;
}

export interface CreateTaskInput {
  title: string;
  contract?: TaskContract;
  /** Legacy internal callers are converted into a contract at the service boundary. */
  brief?: string;
  deliverableSpec?: string;
  assigneeId: string;
  /** Charges this project's budget as well; subtasks inherit it (§8.1). */
  projectGroupId?: string;
  /**
   * The line of work this task belongs to (v2 core). Subtasks inherit their
   * parent's thread, so one goal's worth of tasks can be recalled together.
   */
  threadId?: string;
  /**
   * Which execution body runs it. Set by the dispatcher when it has already
   * chosen a worker; omitted means "work it out from the assignee".
   */
  workerId?: string;
  /** How this task relates to prior turns on the same thread. */
  turnMode?: 'initial' | 'append' | 'pivot' | 'rework';
  /** Durable conversation entry id before this turn began. */
  checkpointEntryId?: number | null;
  estTokens: number;
  acceptanceCommand?: string[];
  acceptanceTemplate?: AcceptanceTemplate;
  /** Service-internal: mandatory system steps (manager sign-off) may overdraw. */
  allowOverdraft?: boolean;
}

/** ── 网络与代理 ──────────────────────────────────────────────────────────── */

/**
 * `system` follows the OS proxy, `direct` ignores every proxy, `manual` uses the
 * server below. The default is `system`, which is what an ordinary install does
 * today — the feature is opt-in but never silently re-routes traffic.
 */
export type ProxyMode = 'system' | 'direct' | 'manual';

/** `https` means "the proxy itself speaks TLS", not "proxy HTTPS traffic". */
export type ProxyProtocol = 'http' | 'https' | 'socks5';

/**
 * The stored config as the renderer sees it.
 *
 * `password` is deliberately absent: the secret is encrypted with the OS keychain
 * in `app_setting` and never crosses IPC. The UI only learns whether one exists.
 */
export interface ProxyConfig {
  mode: ProxyMode;
  protocol: ProxyProtocol;
  host: string;
  port: number;
  username: string;
  /** A password is stored for this proxy; the value itself is never returned. */
  hasPassword: boolean;
  /** Comma-separated hosts that skip the proxy; loopback is always added. */
  bypass: string;
}

/**
 * Write shape. `password: undefined` keeps the stored secret, `''` clears it and
 * any other value replaces it — the same three-state contract as `setKey`.
 */
export interface ProxyConfigInput {
  mode: ProxyMode;
  protocol: ProxyProtocol;
  host: string;
  port: number;
  username: string;
  password?: string;
  bypass: string;
}

export interface ProxyTestResult {
  ok: boolean;
  latencyMs: number;
  message: string;
  /** Egress IP observed by the probe endpoint, when it answered. */
  ip?: string;
}

export interface MessageChannelMeta {
  channelId: string;
  channelName: string;
  chatKind: 'p2p' | 'group';
  chatId: string;
  senderName?: string;
  direction: 'inbound' | 'outbound';
}

export interface Message {
  id: string;
  kind: MessageKind;
  /** Agent id, `'user'` for you, `'system'` for HR/system notices. */
  senderId: string;
  senderName: string;
  senderRole?: string;
  senderAvatarUrl?: string;
  /** Wall-clock label, already formatted (`14:05`). */
  timestamp: string;
  /** Optional centered divider shown above the message. */
  timeHeader?: string;
  text?: string;
  /** Structured assistant content; absent on legacy text-only messages. */
  content?: ChatContentBlock[];
  /** True while the Router is still producing this assistant message. */
  streaming?: boolean;
  deliverable?: Deliverable;
  /** Task card payload when `kind === 'task'`. */
  task?: WorkTask;
  mentions?: string[];
  attachments?: ChatAttachmentRef[];
  /** Present when mirrored to/from an external app channel (e.g. Feishu). */
  channelMeta?: MessageChannelMeta;
}

/**
 * ── v2 core: thread / worker / trigger / report ─────────────────────────────
 *
 * The centre of the model moved from `employee` to `thread`
 * (docs/v2/00-audit.md §2): what you follows is a line of work, not a
 * person. A `worker` is an execution body that exists for as long as a thread
 * needs it — it has a template and skills, and no career, no rank, no reporting
 * line, and no memory you is not allowed to read.
 */

export type ThreadState = 'open' | 'running' | 'waiting' | 'done' | 'failed' | 'archived';

/**
 * How loudly a thread is allowed to reach you.
 *
 * `silent` is the default and the point of the whole design: work that needs no
 * decision finishes without a notification. `decide` is the only level allowed
 * to interrupt, and every use of it spends the thread's attention quota.
 */
export type AttentionLevel = 'decide' | 'notify' | 'silent';

/** One line of work: goal in, deliverable + verdict out. */
export interface WorkThread {
  id: string;
  title: string;
  goal: string;
  /** Latest living goal evolved by steer_line / continue_line; defaults to goal. */
  livingGoal?: string | null;
  /** Persistent thread-level workspace directory shared across follow-up turns. */
  workspaceRelPath?: string | null;
  /**
   * 这条线在**环境里**的身份：`folder:inbox/report.md`、`im:dm-router`、
   * `github:o/r#12`。
   *
   * 它是直通（§3.2）的唯一依据。同一个话题的后续事件带着同一个 key 到达，
   * 程序查一次表就知道该不该绕过 Router 直接发给订阅它的 worker——不需要模型判断，
   * 也不会因为模型换了措辞就分成两条线。
   */
  threadKey: string | null;
  /** 这条线是哪个来源的影子。与 `threadKey` 的前缀一致，单独存一份为了能按来源筛。 */
  source: TriggerSource;
  /** 外面那个 id：`acme/api#12`、`oc_xxx:om_yyy`。没有身份的老线是 null。 */
  externalId: string | null;
  /** 原始外部信道的回复地址；Worker 完成后 Router 仍可回到来源。 */
  replyTarget?: {
    adapterId: string;
    source: TriggerSource;
    address: string;
    messageId?: string;
  } | null;
  state: ThreadState;
  attention: AttentionLevel;
  /**
   * 静默线（§3.4）。
   *
   * Router 判断"这件事值得跑，但值不值得让他知道还不确定"时开这种线。规矩是反的：
   * **汇报永远不是 `decide`**——跑通了才 `notify`，没跑通就 `silent` 归档。
   * `decide` 的意思是「我要你放下手上的事」，而投机的前提恰恰是它还没有确定性价值。
   */
  speculative: boolean;
  /** Hard token ceiling for the whole thread; null = only the global cap applies. */
  budgetTokens: number | null;
  spentTokens: number;
  createdAt: number;
  lastActivityAt: number;
  closedAt: number | null;
}

/** What kind of work a worker is instantiated for. Not a job title. */
export type WorkerTemplate = 'research' | 'code' | 'ops';

export type RouterScheduleRule =
  | { kind: 'once'; at: number }
  | { kind: 'daily' | 'weekdays'; time: string }
  | { kind: 'weekly'; time: string; daysOfWeek: number[] }
  | { kind: 'monthly'; time: string; dayOfMonth: number };

export type RouterScheduleStatus = 'active' | 'paused' | 'cancelled' | 'completed';

export interface RouterSchedule {
  id: string;
  title: string;
  instruction: string;
  rule: RouterScheduleRule;
  timezone: string;
  status: RouterScheduleStatus;
  nextRunAt: number | null;
  lastRunAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export type RouterScheduleDraft = Pick<RouterSchedule, 'title' | 'instruction' | 'rule'> & {
  timezone?: string;
};

export type RouterSchedulePatch = Partial<RouterScheduleDraft> & {
  status?: RouterScheduleStatus;
};

export interface RouterScheduleOccurrence {
  id: string;
  scheduleId: string;
  scheduledFor: number;
  enqueuedAt: number;
  eventId: string;
  missedCount: number;
  triage: TriageState;
}

/** Generic scalar value extracted by a domain-agnostic real-time workflow. */
export type RealtimeSampleValue = string | number | boolean | null;

/** Structured observation record emitted by extracting a raw real-time signal. */
export type RealtimeSample = Record<string, RealtimeSampleValue>;

export type RealtimeFlowStatus = 'active' | 'paused' | 'needs_attention' | 'completed' | 'error';

export type RealtimeUrgency = 'normal' | 'high';

export type RealtimeSourceSpec =
  | {
      kind: 'http';
      url: string;
      method?: 'GET' | 'POST';
      headers?: Record<string, string>;
      body?: string;
      intervalMs: number;
      timeoutMs?: number;
      responseType?: 'json' | 'text';
    }
  | {
      kind: 'websocket';
      url: string;
      headers?: Record<string, string>;
      subscribeMessages?: string[];
      heartbeatMessage?: string;
      heartbeatIntervalMs?: number;
      reconnectBaseMs?: number;
      reconnectMaxMs?: number;
    }
  | {
      kind: 'fs';
      path: string;
      mode: 'dir_watch' | 'file_tail';
      glob?: string;
      encoding?: 'utf8';
    }
  | {
      kind: 'sse';
      url: string;
      headers?: Record<string, string>;
      eventTypes?: string[];
      reconnectBaseMs?: number;
      reconnectMaxMs?: number;
    }
  | {
      kind: 'webhook';
      pathKey: string;
      secret?: string;
    }
  | {
      kind: 'browser_cdp';
      url: string;
      intervalMs: number;
      reloadOnPoll?: boolean;
      waitAfterLoadMs?: number;
    };

export type RealtimeExtractField =
  | {
      name: string;
      kind: 'json_path';
      path: string;
      coerce?: 'number' | 'string' | 'boolean';
    }
  | {
      name: string;
      kind: 'regex';
      pattern: string;
      flags?: string;
      group?: number | string;
      coerce?: 'number' | 'string' | 'boolean';
    }
  | {
      name: string;
      kind: 'css_selector';
      selector: string;
      attr?: string;
      mode?: 'text' | 'exists' | 'count';
      coerce?: 'number' | 'string' | 'boolean';
    }
  | {
      name: string;
      kind: 'meta';
      prop: 'status' | 'latencyMs' | 'length' | 'hash' | 'filename' | 'line';
    };

export interface RealtimeDerivedField {
  name: string;
  expr: string;
}

export interface RealtimeExtractSpec {
  fields: RealtimeExtractField[];
  derived?: RealtimeDerivedField[];
}

export type RealtimeConditionExpr =
  | { op: 'all' | 'any'; conditions: RealtimeConditionExpr[] }
  | { op: 'not'; condition: RealtimeConditionExpr }
  | {
      op: 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte';
      field: string;
      value: RealtimeSampleValue;
    }
  | { op: 'between'; field: string; min: number; max: number }
  | {
      op: 'cross_above' | 'cross_below';
      field: string;
      threshold: number;
      hysteresis?: number;
    }
  | {
      op: 'window_delta' | 'window_pct_change';
      field: string;
      windowMs: number;
      direction: 'up' | 'down' | 'either';
      threshold: number;
    }
  | { op: 'changed'; field: string }
  | {
      op: 'transition';
      field: string;
      from?: RealtimeSampleValue;
      to: RealtimeSampleValue;
    }
  | {
      op: 'contains' | 'not_contains';
      field: string;
      needle: string;
      caseSensitive?: boolean;
    }
  | { op: 'matches'; field: string; pattern: string; flags?: string }
  | { op: 'silence'; timeoutMs: number };

export interface RealtimeActiveWindow {
  /** ISO-style weekdays: 1 = Monday .. 7 = Sunday. Omit for every day. */
  daysOfWeek?: number[];
  /** Inclusive wall-clock start time in HH:mm. */
  start: string;
  /** Exclusive wall-clock end time in HH:mm (supports overnight wrap when end < start). */
  end: string;
}

export interface RealtimePolicySpec {
  timezone?: string;
  activeWindows?: RealtimeActiveWindow[];
  startsAt?: number;
  expiresAt?: number;
  triggerMode?: 'edge' | 'level' | 'every_change';
  consecutiveMatches?: number;
  cooldownMs?: number;
  maxTriggers?: number;
  maxConsecutiveErrors?: number;
}

export interface RealtimeReactionSpec {
  mode: 'notify_direct' | 'router_analyze' | 'notify_and_analyze';
  urgency?: RealtimeUrgency;
  callbackInstruction?: string;
  threadKey?: string;
  notifyTitleTemplate?: string;
  notifyBodyTemplate?: string;
  channelAddress?: string;
  focusBrowserOnTrigger?: boolean;
}

export interface RealtimeFlowSpec {
  source: RealtimeSourceSpec;
  extract: RealtimeExtractSpec;
  evaluate: RealtimeConditionExpr;
  policy?: RealtimePolicySpec;
  reaction: RealtimeReactionSpec;
}

export interface RealtimeFlowState {
  lastSample: RealtimeSample | null;
  prevSample: RealtimeSample | null;
  isConditionMet: boolean;
  consecutiveMatches: number;
  lastCheckedAt: number | null;
  lastTriggeredAt: number | null;
  consecutiveErrors: number;
  lastError: string | null;
}

export interface RealtimeFlow {
  id: string;
  title: string;
  description?: string;
  status: RealtimeFlowStatus;
  spec: RealtimeFlowSpec;
  state: RealtimeFlowState;
  triggerCount: number;
  checkCount?: number;
  createdAt: number;
  updatedAt: number;
}

export interface RealtimeFlowDraft {
  title: string;
  description?: string;
  spec: RealtimeFlowSpec;
}

export interface RealtimeFlowPatch {
  title?: string;
  description?: string;
  status?: 'active' | 'paused' | 'completed';
  spec?: RealtimeFlowSpec;
}

export interface RealtimeFlowTriggerRecord {
  id: string;
  flowId: string;
  triggeredAt: number;
  eventId: string | null;
  summary: string;
  sample: RealtimeSample | null;
  prevSample: RealtimeSample | null;
  matchedReasons: string[];
  deliveredFast: boolean;
  triage: TriageState | null;
}

export type RealtimeFlowCheckOutcome = 'sampled' | 'triggered' | 'not_modified' | 'error';

export interface RealtimeFlowCheckRecord {
  id: string;
  flowId: string;
  checkedAt: number;
  outcome: RealtimeFlowCheckOutcome;
  latencyMs?: number;
  sample: RealtimeSample | null;
  matched: boolean;
  reasons?: string[];
  error?: string;
}

export interface RealtimeFlowDryRunResult {
  ok: boolean;
  rawPreview?: string;
  sample?: RealtimeSample;
  matched?: boolean;
  matchedReasons?: string[];
  webhookEndpointUrl?: string;
  warnings: string[];
  error?: string;
  latencyMs: number;
}

export type WorkerStatus = 'idle' | 'running' | 'retired';

export interface Worker {
  id: string;
  name: string;
  template: WorkerTemplate;
  skills: string[];
  /** Null between threads: a spent worker is retired, not remade. */
  threadId: string | null;
  /**
   * Who fills this execution body. During the migration it is an employee id;
   * after B4 there is no employee table, and this becomes the worker's own name
   * and charter.
   */
  ownerId: string | null;
  modelProvider: string | null;
  modelId: string | null;
  /**
   * 这个执行体装了哪些工具（原样 JSON）。
   *
   * 原始字符串而不是解析后的对象：语义属于 `work/toolPolicy`，数据层只负责存取。
   * 这样加一条策略不用改表，也不用让仓储认识业务概念。
   */
  policyJson: string;
  status: WorkerStatus;
  /** Persistent pi-durable conversation id reused across follow-up turns on this thread. */
  conversationId?: string | null;
  /** Last known clean durable entry id in this worker's conversation (for pivot pruning). */
  lastCleanEntryId?: number | null;
  spentTokens: number;
  createdAt: number;
  retiredAt: number | null;
}

/** Where an event came from. v1 only wires `manual` and `folder` (§9). */
export type TriggerSource = 'manual' | 'folder' | 'calendar' | 'github' | 'im' | 'realtime';

/** Stable address used to send a Router reply back to its source channel. */
export interface TriggerReplyTarget {
  adapterId: string;
  source: TriggerSource;
  address: string;
  messageId?: string;
}

/**
 * The two-level filter of the Super-agent design: a program drops most noise
 * before a model ever sees it, so `pending` is the only state that costs tokens.
 */
/**
 * 一条 Trigger 走到哪一步了。
 *
 * 加 `routed` 是因为 v2 把"交给 Router 判断"和"并进某条线"分成了两件事：
 * v1 的 Router 一次调用就同时判定"要不要做"和"归哪条线"，所以一个 `accepted`
 * 够了；现在语义层是一个真会话，它可能先收下事件、下一轮才决定开哪条线，
 * 也可能判断"这事不需要线"。没有 `routed`，这条事件会在下一轮被再交一次。
 */
export type TriageState = 'pending' | 'routed' | 'accepted' | 'dropped' | 'merged';

export interface TriggerEvent {
  id: string;
  source: TriggerSource;
  kind: string;
  payload: Record<string, unknown>;
  threadId: string | null;
  triage: TriageState;
  createdAt: number;
  triagedAt: number | null;
}

/**
 * 两层过滤各自怎么判（§3.1）。
 *
 * 这是一个**策略**，不是常量：程序层挡掉什么、语义层由谁先看，都能在设置里换。
 * 默认值是"能便宜就便宜，拿不准就交给 Router"，所以换了策略只会影响花多少钱，
 * 不会影响活会不会丢——两层的失败方向都朝着"多问一次"。
 */
export interface TriagePolicy {
  /**
   * 程序层（零 token）：
   * - `noise`：只挡**确定**是噪声的（空内容、自己写出来的回环、窗口内重复），
   *   其余一律往上交。这是默认——它挡错东西的代价是丢活。
   * - `allowlist`：只放行 `sources` 里的来源。适合"我就想让它盯收件箱"的人，
   *   代价是新接的适配器要在这里登记一次，否则它的声音永远进不来。
   */
  fastPath: 'noise' | 'allowlist';
  /** `allowlist` 模式放行的来源；`noise` 模式下不用。 */
  sources: TriggerSource[];
  /**
   * 语义层由谁先看：
   * - `router`：直接交给 Router 会话，它自己判断（默认，最准，花 Router 的上下文）。
   * - `decision`：先用分类器判一遍"这是不是噪声"，通过的才进 Router。判不动的
   *   （模型没配、调用失败）一律放行——省钱的层不许有丢活的权力。
   */
  semantic: 'router' | 'decision';
  /** `decision` 模式：判为噪声的概率达到这个值就丢掉（0~1）。 */
  noiseThreshold: number;
  /**
   * `decision` 模式交给分类器的**策略本身**——一段提示词。
   *
   * 为什么它是配置而不是代码里的一句常量：什么算噪声，取决于你怎么用这个工作台。
   * 一个跑发布的人希望"CI 绿了"是噪声，一个盯代码的人希望它是一条事件。写死在
   * `semanticGate.ts` 里等于让写代码的人替所有人决定。
   */
  semanticPrompt: string;
}

/**
 * 语义层的默认策略。
 *
 * 它只回答一个问题：**这条事件里有没有一件需要动手的事**。写成一"条"而不是一"段"，
 * 是因为分类器要在一批里逐条套用它；写成可编辑的，是因为"什么算噪声"因工作台而异。
 */
export const DEFAULT_SEMANTIC_PROMPT = [
  '噪声 = 里面没有一件需要动手的事：',
  '通知与心跳、状态回执、流水线自己写出来的回环、同一件事的重复投递、',
  '已经处理过的旧消息被重新推送。',
  '只要它可能意味着"有人想要一个结果"，就不是噪声——宁可多问一句。',
].join(' ');

export const DEFAULT_TRIAGE_POLICY: TriagePolicy = {
  fastPath: 'noise',
  sources: ['im', 'folder', 'manual'],
  semantic: 'router',
  semanticPrompt: DEFAULT_SEMANTIC_PROMPT,
  noiseThreshold: 0.7,
};

export interface TriagePolicyPatch {
  fastPath?: TriagePolicy['fastPath'];
  sources?: TriggerSource[];
  semantic?: TriagePolicy['semantic'];
  noiseThreshold?: number;
  semanticPrompt?: string;
}

/** A thread's word to you. The three levels are the whole interface. */
/**
 * 汇报是三种不同的东西，收件动词各不相同。
 *
 * - `report`：给你看的结果（验收过了/没过、静默线跑完了）→ 认可 / 返工；
 * - `question`：执行体**卡住**了，要你回答一句 → 回答；
 * - `approval`：它要做一件可能造成后果的事（改东西、往外发），要你**点头** → 聊天卡片允许 / 不允许。
 *
 * 后两种都不是"结果给你看"，但也不是同一件事：一个要的是**内容**，一个要的是**放行**。
 * 用一个框收两种东西，收件端就只能猜它要什么。
 */
export type ReportKind = 'report' | 'question' | 'approval';

export interface WorkReport {
  id: string;
  threadId: string;
  /** 这条汇报是哪件活说的。没有就是"这条线本身"（老数据、线的收尾）。 */
  taskId: string | null;
  /**
   * 这条汇报是关于**哪个东西**的：审批时是工具名。
   *
   * 单独一列而不是从标题里抠：标题是给人看的话，改一次文案就会让"允许"落错地方。
   */
  subject: string | null;
  kind: ReportKind;
  level: AttentionLevel;
  title: string;
  body: string;
  /** Structured Worker result. Absent on legacy reports and non-task reports. */
  result?: WorkResult;
  /** 原始信道地址；没有就是桌面 Router 会话。 */
  replyTarget?: TriggerReplyTarget | null;
  createdAt: number;
  readAt: number | null;
}

/** Real-time sideband progress from a running Worker to the chat UI (never enters Router context). */
export interface WorkerProgressEvent {
  threadId: string;
  taskId: string;
  workerId?: string;
  title: string;
  toolName: string;
  summary: string;
  phase?: 'tool_start' | 'tool_end' | 'lifecycle';
  argsDigest?: string;
  ms?: number;
  ok: boolean | null;
  state: 'running' | 'completed' | 'aborted' | 'failed';
  at: number;
}

/** Live health metrics of the Router's active context window. */
export interface RouterContextStats {
  estimatedTokens: number;
  contextWindow: number;
  usageRatio: number;
  entryCount: number;
  prunedCount: number;
  busy: boolean;
  compacting: boolean;
}

export type WindowsShellMode = 'ask' | 'auto' | 'disabled';

export interface ShellExecutionSettings {
  windowsMode: WindowsShellMode;
}

export interface ShellExecutionStatus {
  settings: ShellExecutionSettings;
  platform: string;
  sandboxBackend: 'seatbelt' | 'bwrap' | 'windows-guarded' | 'none';
  sandboxDetail: string;
}

export type ApprovalPermitScope = 'once' | 'task' | 'always';

/** ── Execution Observatory Drawer (internal Worker & Router telemetry) ──── */

export type ObservatoryBlocker =
  | {
      kind: 'approval';
      reportId: string;
      title: string;
      body: string;
      tool?: string;
      createdAt: number;
    }
  | {
      kind: 'question';
      reportId: string;
      title: string;
      body: string;
      createdAt: number;
    }
  | {
      kind: 'waiting_children';
      children: Array<{ id: string; title: string; status: TaskStatus }>;
    }
  | {
      kind: 'error';
      message: string;
      exitCode?: number | null;
      stderrTail?: string;
    };

export interface ObservatoryThreadTaskSummary {
  id: string;
  title: string;
  turnMode?: 'initial' | 'append' | 'pivot' | 'rework';
  status: TaskStatus;
  createdAt: number;
  updatedAt: number;
  traceCount: number;
  tokensUsed: number;
}

export interface ObservatoryThreadItem {
  threadId: string;
  title: string;
  goal: string;
  livingGoal?: string | null;
  state: ThreadState;
  source: TriggerSource;
  lastActivityAt: number;
  spentTokens: number;
  worker?: {
    id: string;
    name: string;
    template: WorkerTemplate;
    status: WorkerStatus;
    modelLabel: string;
  };
  latestTask?: {
    id: string;
    title: string;
    status: TaskStatus;
    startedAt?: number;
    finishedAt?: number;
    updatedAt: number;
    totalTokens: number;
    costUsd: number;
    artifactCount: number;
    traceCount: number;
    lastTool?: {
      name: string;
      argsDigest: string;
      ok: boolean | null;
      at: number;
    };
  };
  tasks?: ObservatoryThreadTaskSummary[];
  blocker: ObservatoryBlocker | null;
}

export interface ObservatoryTaskDetail {
  task: WorkTask;
  trace: TaskTrace[];
  children: WorkTask[];
  blocker: ObservatoryBlocker | null;
  workspaceAbsPath: string | null;
  modelLabel: string;
}

export type RouterTraceKind = 'event_batch' | 'tool' | 'turn' | 'lifecycle';

export interface RouterTraceEntry {
  id: string;
  seq: number;
  at: number;
  kind: RouterTraceKind;
  name: string;
  summary: string;
  detail?: string;
  ok: boolean | null;
  ms?: number;
  threadId?: string;
}

export type RouterObservatoryPhase = 'idle' | 'thinking' | 'tool' | 'compacting' | 'error';

export interface RouterObservatoryState {
  phase: RouterObservatoryPhase;
  activeTool?: string;
  modelLabel: string;
  contextStats: RouterContextStats;
  lastError: string | null;
  trace: RouterTraceEntry[];
}

export interface ObservatorySnapshot {
  generatedAt: number;
  activeCount: number;
  blockedCount: number;
  errorCount: number;
  router: RouterObservatoryState;
  threads: ObservatoryThreadItem[];
}

export type ObservatoryRouterEvent =
  | { type: 'state'; state: RouterObservatoryState }
  | {
      type: 'trace';
      entry: RouterTraceEntry;
      phase: RouterObservatoryPhase;
      activeTool?: string;
    };

export { partitionTaskArtifacts, type PartitionedArtifacts } from './artifacts';

/** ── High-fidelity System Wallpaper ─────────────────────────────────────── */

export type WallpaperMediaKind = 'image' | 'animated-image' | 'video';

export interface WallpaperAsset {
  filename: string;
  posterFilename?: string;
  originalName: string;
  mediaKind: WallpaperMediaKind;
  mimeType: string;
  bytes: number;
  width?: number;
  height?: number;
  durationSec?: number;
  importedAt: number;
}

export interface WallpaperPowerState {
  windowVisible: boolean;
  windowFocused: boolean;
  windowMinimized: boolean;
  systemSuspended: boolean;
  onBattery: boolean;
}

/** ── Native Desktop Notifications ───────────────────────────────────────── */

export type NotificationWhen = 'background' | 'always';
export type NotificationCategory = 'approval' | 'question' | 'reply' | 'error' | 'update';
export type NotificationLocale = 'zh-CN' | 'en-US';
export type NotificationRouteScope = 'chat' | 'other';

export interface NotificationEventToggles {
  /** Blocking worker approval requests & clarification questions. */
  needsAction: boolean;
  /** Router replies, completed deliverable summaries & schedule outputs. */
  replies: boolean;
  /** Root task failures & Watchdog escalations. */
  errors: boolean;
}

export interface NotificationSettings {
  enabled: boolean;
  when: NotificationWhen;
  sound: boolean;
  showPreview: boolean;
  /** Windows taskbar flash / macOS Dock bounce & badge count. */
  attentionCue: boolean;
  events: NotificationEventToggles;
}

export interface NotificationSettingsPatch {
  enabled?: boolean;
  when?: NotificationWhen;
  sound?: boolean;
  showPreview?: boolean;
  attentionCue?: boolean;
  events?: Partial<NotificationEventToggles>;
}

export interface NotificationStatus {
  supported: boolean;
  platform: 'darwin' | 'win32' | 'linux';
  settings: NotificationSettings;
}

export interface NotificationContextUpdate {
  route?: NotificationRouteScope;
  locale?: NotificationLocale;
}

export type UpdateNotificationAction = 'open' | 'download' | 'skip' | 'later';

export interface NotificationActionEvent {
  category: NotificationCategory;
  target:
    | { kind: 'chat'; conversationId?: string }
    | { kind: 'observatory'; threadId: string; taskId?: string }
    | { kind: 'update'; action?: UpdateNotificationAction; version?: string };
}

/** ── External Messaging Channels (Plugin Architecture) ───────────────────── */

export type ChannelTransportKind = 'socket' | 'polling' | 'webhook';
export type ChannelConnectionState =
  | 'disabled'
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'error';
export type ChannelDmPolicy = 'pairing' | 'allowlist' | 'open';
export type ChannelGroupPolicy = 'mention' | 'allowlist' | 'open' | 'disabled';
export type FeishuDomain = 'feishu' | 'lark';

export interface ChannelAccessConfig {
  dmPolicy: ChannelDmPolicy;
  dmAllowlist: string[];
  groupPolicy: ChannelGroupPolicy;
  groupAllowlist: string[];
}

export interface ChannelPairingRequest {
  id: string;
  channelId: string;
  senderId: string;
  senderName: string;
  chatId: string;
  chatKind: 'p2p' | 'group';
  firstMessagePreview: string;
  createdAt: number;
}

export interface ChannelTargetView {
  channelId: string;
  address: string;
  chatKind: 'p2p' | 'group';
  title: string;
  lastActiveAt: number;
}

export interface FeishuChannelSettingsView {
  enabled: boolean;
  domain: FeishuDomain;
  appId: string;
  hasAppSecret: boolean;
  mirrorToDesktop: boolean;
  thinkingReaction: boolean;
  access: ChannelAccessConfig;
}

export interface FeishuChannelSettingsPatch {
  enabled?: boolean;
  domain?: FeishuDomain;
  appId?: string;
  /** Empty string clears the saved App Secret; omitted keeps the existing secret. */
  appSecret?: string;
  mirrorToDesktop?: boolean;
  thinkingReaction?: boolean;
  access?: Partial<ChannelAccessConfig>;
}

export interface DingTalkChannelSettingsView {
  enabled: boolean;
  clientId: string;
  hasClientSecret: boolean;
  robotCode: string;
  mirrorToDesktop: boolean;
  access: ChannelAccessConfig;
}

export interface DingTalkChannelSettingsPatch {
  enabled?: boolean;
  clientId?: string;
  /** Empty string clears the saved Client Secret; omitted keeps the existing secret. */
  clientSecret?: string;
  robotCode?: string;
  mirrorToDesktop?: boolean;
  access?: Partial<ChannelAccessConfig>;
}

export interface SlackChannelSettingsView {
  enabled: boolean;
  hasBotToken: boolean;
  hasAppToken: boolean;
  mirrorToDesktop: boolean;
  thinkingReaction: boolean;
  replyInThread: boolean;
  access: ChannelAccessConfig;
}

export interface SlackChannelSettingsPatch {
  enabled?: boolean;
  /** Empty string clears the saved Bot Token (xoxb-); omitted keeps existing. */
  botToken?: string;
  /** Empty string clears the saved App-Level Token (xapp-); omitted keeps existing. */
  appToken?: string;
  mirrorToDesktop?: boolean;
  thinkingReaction?: boolean;
  replyInThread?: boolean;
  access?: Partial<ChannelAccessConfig>;
}

export interface WeComChannelSettingsView {
  enabled: boolean;
  botId: string;
  hasSecret: boolean;
  mirrorToDesktop: boolean;
  thinkingStream: boolean;
  access: ChannelAccessConfig;
}

export interface WeComChannelSettingsPatch {
  enabled?: boolean;
  botId?: string;
  /** Empty string clears the saved Secret; omitted keeps the existing secret. */
  secret?: string;
  mirrorToDesktop?: boolean;
  thinkingStream?: boolean;
  access?: Partial<ChannelAccessConfig>;
}

export interface TelegramChannelSettingsView {
  enabled: boolean;
  hasBotToken: boolean;
  apiBaseUrl: string;
  mirrorToDesktop: boolean;
  typingAction: boolean;
  access: ChannelAccessConfig;
}

export interface TelegramChannelSettingsPatch {
  enabled?: boolean;
  /** Empty string clears the saved Bot Token; omitted keeps existing. */
  botToken?: string;
  apiBaseUrl?: string;
  mirrorToDesktop?: boolean;
  typingAction?: boolean;
  access?: Partial<ChannelAccessConfig>;
}

export interface QQChannelSettingsView {
  enabled: boolean;
  appId: string;
  hasAppSecret: boolean;
  sandbox: boolean;
  markdownEnabled: boolean;
  mirrorToDesktop: boolean;
  access: ChannelAccessConfig;
}

export interface QQChannelSettingsPatch {
  enabled?: boolean;
  appId?: string;
  /** Empty string clears the saved App Secret; omitted keeps the existing secret. */
  appSecret?: string;
  sandbox?: boolean;
  markdownEnabled?: boolean;
  mirrorToDesktop?: boolean;
  access?: Partial<ChannelAccessConfig>;
}

export interface MilkyChannelSettingsView {
  enabled: boolean;
  baseUrl: string;
  hasAccessToken: boolean;
  mirrorToDesktop: boolean;
  access: ChannelAccessConfig;
}

export interface MilkyChannelSettingsPatch {
  enabled?: boolean;
  baseUrl?: string;
  accessToken?: string;
  mirrorToDesktop?: boolean;
  access?: Partial<ChannelAccessConfig>;
}

export interface OneBotChannelSettingsView {
  enabled: boolean;
  baseUrl: string;
  wsUrl: string;
  hasAccessToken: boolean;
  mirrorToDesktop: boolean;
  access: ChannelAccessConfig;
}

export interface OneBotChannelSettingsPatch {
  enabled?: boolean;
  baseUrl?: string;
  wsUrl?: string;
  accessToken?: string;
  mirrorToDesktop?: boolean;
  access?: Partial<ChannelAccessConfig>;
}

export type GitHubPollingMode = 'notifications_and_repos' | 'repos_only';

export interface GitHubEventToggles {
  mention: boolean;
  reviewRequested: boolean;
  assigned: boolean;
  repoActivity: boolean;
}

export interface GitHubChannelSettingsView {
  enabled: boolean;
  hasToken: boolean;
  hasNotificationsToken: boolean;
  apiBaseUrl: string;
  pollIntervalSec: number;
  watchRepos: string[];
  events: GitHubEventToggles;
  wakeWord: string;
  autoReplyToGitHub: boolean;
  thinkingReaction: boolean;
  mirrorToDesktop: boolean;
  access: ChannelAccessConfig;
}

export interface GitHubChannelSettingsPatch {
  enabled?: boolean;
  /** Empty string clears the saved PAT; omitted keeps existing. */
  token?: string;
  /** Empty string clears the saved notifications Classic PAT; omitted keeps existing. */
  notificationsToken?: string;
  apiBaseUrl?: string;
  pollIntervalSec?: number;
  watchRepos?: string[];
  events?: Partial<GitHubEventToggles>;
  wakeWord?: string;
  autoReplyToGitHub?: boolean;
  thinkingReaction?: boolean;
  mirrorToDesktop?: boolean;
  access?: Partial<ChannelAccessConfig>;
}

export interface ChannelTestDraft {
  appId?: string;
  appSecret?: string;
  domain?: FeishuDomain;
  sandbox?: boolean;
  clientId?: string;
  clientSecret?: string;
  robotCode?: string;
  botToken?: string;
  appToken?: string;
  botId?: string;
  secret?: string;
  apiBaseUrl?: string;
  baseUrl?: string;
  accessToken?: string;
  token?: string;
  notificationsToken?: string;
}

export interface ChannelRuntimeStatus {
  channelId: string;
  transport: ChannelTransportKind;
  state: ChannelConnectionState;
  botName?: string;
  botOpenId?: string;
  pollingMode?: GitHubPollingMode;
  connectedAt?: number;
  lastEventAt?: number;
  lastError?: string;
  lastErrorAt?: number;
}

interface ChannelViewBase {
  name: string;
  transport: ChannelTransportKind;
  configured: boolean;
  status: ChannelRuntimeStatus;
  pendingPairings: ChannelPairingRequest[];
  knownTargets: ChannelTargetView[];
}

export interface FeishuChannelView extends ChannelViewBase {
  id: 'feishu';
  settings: FeishuChannelSettingsView;
}

export interface DingTalkChannelView extends ChannelViewBase {
  id: 'dingtalk';
  settings: DingTalkChannelSettingsView;
}

export interface SlackChannelView extends ChannelViewBase {
  id: 'slack';
  settings: SlackChannelSettingsView;
}

export interface WeComChannelView extends ChannelViewBase {
  id: 'wecom';
  settings: WeComChannelSettingsView;
}

export interface TelegramChannelView extends ChannelViewBase {
  id: 'telegram';
  settings: TelegramChannelSettingsView;
}

export interface GitHubChannelView extends ChannelViewBase {
  id: 'github';
  settings: GitHubChannelSettingsView;
}

export interface QQChannelView extends ChannelViewBase {
  id: 'qq';
  settings: QQChannelSettingsView;
}

export interface MilkyChannelView extends ChannelViewBase {
  id: 'milky';
  settings: MilkyChannelSettingsView;
}

export interface OneBotChannelView extends ChannelViewBase {
  id: 'onebot';
  settings: OneBotChannelSettingsView;
}

export type ChannelView =
  | FeishuChannelView
  | DingTalkChannelView
  | SlackChannelView
  | WeComChannelView
  | TelegramChannelView
  | QQChannelView
  | MilkyChannelView
  | OneBotChannelView
  | GitHubChannelView;

export interface ChannelConnectionTestResult {
  ok: boolean;
  botName?: string;
  botOpenId?: string;
  detail?: string;
  error?: string;
  latencyMs: number;
}

export interface GitHubRepoOption {
  fullName: string;
  private: boolean;
  description?: string;
  pushedAt?: string;
  archived?: boolean;
}

export interface GitHubRepoListResult {
  ok: boolean;
  repos: GitHubRepoOption[];
  hasMore?: boolean;
  error?: string;
}

/** ── App Updates & Release Feed ─────────────────────────────────────────── */

export type AppUpdateState =
  | 'idle'
  | 'checking'
  | 'available'
  | 'up-to-date'
  | 'downloading'
  | 'ready'
  | 'error';

export type AppUpdateInstallMode = 'auto' | 'installer' | 'manual-dmg' | 'release-page';

export interface AppUpdatePreferences {
  autoCheck: boolean;
  skippedVersion: string | null;
  remindAfter: number | null;
}

export interface AppUpdatePreferencesPatch {
  autoCheck?: boolean;
  skippedVersion?: string | null;
  remindAfter?: number | null;
}

export interface AppUpdateRelease {
  version: string;
  title: string;
  notes: string;
  publishedAt: string;
  htmlUrl: string;
  prerelease: boolean;
}

export interface AppUpdateSnapshot {
  state: AppUpdateState;
  currentVersion: string;
  installMode: AppUpdateInstallMode;
  autoCheck: boolean;
  availableVersion?: string;
  releaseTitle?: string;
  releaseNotes?: string;
  publishedAt?: string;
  htmlUrl?: string;
  assetName?: string;
  assetSize?: number;
  progress?: number;
  downloadedPath?: string;
  checkedAt?: number;
  skippedVersion: string | null;
  remindAfter: number | null;
  /** Whether the in-app update dialog should surface for the user right now. */
  promptVisible: boolean;
  error?: string;
}

/** ── Translation (Selection & Context Translation) ────────────────────── */

export const TRANSLATE_MAX_CHARS = 2_000;

export const TRANSLATE_LANGUAGES = [
  { code: 'zh-CN', label: '简体中文', englishName: 'Simplified Chinese' },
  { code: 'zh-TW', label: '繁體中文', englishName: 'Traditional Chinese' },
  { code: 'en', label: 'English', englishName: 'English' },
  { code: 'ja', label: '日本語', englishName: 'Japanese' },
  { code: 'ko', label: '한국어', englishName: 'Korean' },
  { code: 'fr', label: 'Français', englishName: 'French' },
  { code: 'de', label: 'Deutsch', englishName: 'German' },
  { code: 'es', label: 'Español', englishName: 'Spanish' },
  { code: 'pt', label: 'Português', englishName: 'Portuguese' },
  { code: 'ru', label: 'Русский', englishName: 'Russian' },
  { code: 'it', label: 'Italiano', englishName: 'Italian' },
  { code: 'ar', label: 'العربية', englishName: 'Arabic' },
  { code: 'vi', label: 'Tiếng Việt', englishName: 'Vietnamese' },
  { code: 'th', label: 'ไทย', englishName: 'Thai' },
] as const;

export type TranslateTargetLanguage = (typeof TRANSLATE_LANGUAGES)[number]['code'];

export function isTranslateTargetLanguage(value: unknown): value is TranslateTargetLanguage {
  return typeof value === 'string' && TRANSLATE_LANGUAGES.some((item) => item.code === value);
}

/** Counts Unicode code points so surrogate pairs (emoji / CJK ext) are counted accurately. */
export function countTranslateChars(text: string): number {
  return Array.from(text).length;
}

/** Slices text at a Unicode code-point boundary so surrogate pairs are never torn in half. */
export function sliceTranslateChars(text: string, maxChars = TRANSLATE_MAX_CHARS): string {
  return Array.from(text).slice(0, maxChars).join('');
}

export interface TranslateTextInput {
  requestId: string;
  text: string;
  targetLanguage: TranslateTargetLanguage;
  sourceLanguage?: string;
  /** Optional explicit override; omitted uses `defaults.translation` -> fallback chain. */
  providerId?: string;
  modelId?: string;
}

export interface TranslateStreamEvent {
  requestId: string;
  kind: 'delta' | 'done' | 'error';
  text?: string;
  error?: string;
}

export interface TranslateTextResult {
  ok: boolean;
  requestId: string;
  translatedText?: string;
  targetLanguage: TranslateTargetLanguage;
  model?: string;
  aborted?: boolean;
  usage?: {
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens?: number;
    cacheWriteTokens?: number;
    costUsd?: number;
    costSource?: UsageCostSource;
  };
  error?: string;
}

