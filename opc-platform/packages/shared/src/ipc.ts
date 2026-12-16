import type {
  ShortcutSettingsPatch,
  ShortcutSnapshot,
} from "./shortcuts";
import type { FestivalThemeId } from "./themePresets";
import type {
  Agent,
  BillingSettings,
  BillingSettingsPatch,
  Conversation,
  Message,
  CreateTaskInput,
  CreateTaskResult,
  CatalogProvider,
  CompactionSettings,
  CompanyProfile,
  CompanyProfilePatch,
  DecisionClassifyInput,
  DecisionClassifyResult,
  WorkThread,
  Worker,
  WorkerStatus,
  WorkerTemplate,
  ToolPolicy,
  TriagePolicy,
  TriagePolicyPatch,
  RouterSchedule,
  RouterScheduleDraft,
  RouterScheduleOccurrence,
  RouterSchedulePatch,
  RealtimeFlow,
  RealtimeFlowCheckRecord,
  RealtimeFlowDraft,
  RealtimeFlowDryRunResult,
  RealtimeFlowPatch,
  RealtimeFlowSpec,
  RealtimeFlowTriggerRecord,
  ModelDefaults,
  ModelKeyScope,
  ModelOption,
  ModelRef,
  ModelRole,
  ProviderConfig,
  ProviderDraft,
  ProviderTestResult,
  UsageCostSource,
  ProxyConfig,
  ProxyConfigInput,
  ProxyTestResult,
  BundledRuntime,
  RuntimeInspection,
  RuntimeKind,
  RuntimeProfileDraft,
  RuntimeSnapshot,
  RuntimeState,
  ShellExecutionSettings,
  ShellExecutionStatus,
  ApprovalPermitScope,
  SpeechStreamEvent,
  SpeechStreamStartInput,
  SpeechStreamStartResult,
  SpeechStreamStopResult,
  SpeechSynthesizeInput,
  SpeechSynthesizeResult,
  SpeechTranscribeInput,
  SpeechTranscribeResult,
  TaskTrace,
  WorkTask,
  WorkerProgressEvent,
  RouterContextStats,
  ChatAttachmentRef,
  ObservatoryRouterEvent,
  ObservatorySnapshot,
  ObservatoryTaskDetail,
  WallpaperAsset,
  WallpaperPowerState,
  NotificationActionEvent,
  NotificationContextUpdate,
  NotificationSettingsPatch,
  NotificationStatus,
  AppUpdateRelease,
  AppUpdateSnapshot,
  ChannelConnectionTestResult,
  ChannelTestDraft,
  ChannelView,
  DingTalkChannelSettingsPatch,
  FeishuChannelSettingsPatch,
  GitHubRepoListResult,
  SlackChannelSettingsPatch,
  TelegramChannelSettingsPatch,
  TranslateStreamEvent,
  TranslateTextInput,
  TranslateTextResult,
  WeComChannelSettingsPatch,
  QQChannelSettingsPatch,
  MilkyChannelSettingsPatch,
  OneBotChannelSettingsPatch,
  GitHubChannelSettingsPatch,
} from "./domain";
import type { OcrSettings } from "./ocr";

/**
 * The typed surface between Electron main and renderer.
 *
 * Renderer never touches Node, SQLite or the filesystem: it only sees these
 * promises and one snapshot event stream.
 */

export const IPC = {
  chat: {
    getSnapshot: "chat:getSnapshot",
    loadOlderMessages: "chat:loadOlderMessages",
    searchMessages: "chat:searchMessages",
    sendMessage: "chat:sendMessage",
    markRead: "chat:markRead",
    ensureAssistant: "chat:ensureAssistant",
    archive: "chat:archive",
    restore: "chat:restore",
    snapshotEvent: "chat:snapshot",
    chooseAttachments: "chat:chooseAttachments",
    registerDroppedAttachments: "chat:registerDroppedAttachments",
    materializeClipboardAttachment: "chat:materializeClipboardAttachment",
    interrupt: "chat:interrupt",
    getContextStats: "chat:getContextStats",
    compactContext: "chat:compactContext",
    resetContext: "chat:resetContext",
  },
  diagnostics: {
    report: "diagnostics:report",
  },
  models: {
    list: "models:list",
    getCatalog: "models:getCatalog",
    saveProvider: "models:saveProvider",
    removeProvider: "models:removeProvider",
    setKey: "models:setKey",
    getKey: "models:getKey",
    test: "models:test",
    refreshModels: "models:refreshModels",
    addModel: "models:addModel",
    supportsOauth: "models:supportsOauth",
    getDefaults: "models:getDefaults",
    setDefault: "models:setDefault",
    importFromPi: "models:importFromPi",
    getCompaction: "models:getCompaction",
    setCompaction: "models:setCompaction",
    setModelContext: "models:setModelContext",
    setModels: "models:setModels",
    setModelApi: "models:setModelApi",
    setModelPricing: "models:setModelPricing",
    applyBuiltinPricing: "models:applyBuiltinPricing",
    getThinking: "models:getThinking",
    setThinking: "models:setThinking",
    getRouterThinking: "models:getRouterThinking",
    setRouterThinking: "models:setRouterThinking",
  },
  speech: {
    transcribe: "speech:transcribe",
    synthesize: "speech:synthesize",
    startStream: "speech:startStream",
    pushAudio: "speech:pushAudio",
    stopStream: "speech:stopStream",
    cancelStream: "speech:cancelStream",
    streamEvent: "speech:streamEvent",
  },
  decisions: {
    classify: "decisions:classify",
  },
  translation: {
    translate: "translation:translate",
    cancel: "translation:cancel",
    streamEvent: "translation:streamEvent",
  },
  facts: {
    list: "facts:list",
    write: "facts:write",
    remove: "facts:remove",
  },
  memory: {
    listDocs: "memory:listDocs",
    readDoc: "memory:readDoc",
    writeDoc: "memory:writeDoc",
    deleteDoc: "memory:deleteDoc",
    search: "memory:search",
    reflectNow: "memory:reflectNow",
    listSnapshots: "memory:listSnapshots",
    rollbackSnapshot: "memory:rollbackSnapshot",
    restoreArchive: "memory:restoreArchive",
    openFolder: "memory:openFolder",
    status: "memory:status",
  },
  router: {
    getTriage: "router:getTriage",
    setTriage: "router:setTriage",
    listSchedules: "router:listSchedules",
    createSchedule: "router:createSchedule",
    updateSchedule: "router:updateSchedule",
    cancelSchedule: "router:cancelSchedule",
    listScheduleOccurrences: "router:listScheduleOccurrences",
    scheduleChangedEvent: "router:scheduleChanged",
    listRealtimeFlows: "router:listRealtimeFlows",
    createRealtimeFlow: "router:createRealtimeFlow",
    updateRealtimeFlow: "router:updateRealtimeFlow",
    pauseRealtimeFlow: "router:pauseRealtimeFlow",
    deleteRealtimeFlow: "router:deleteRealtimeFlow",
    testRealtimeFlow: "router:testRealtimeFlow",
    listRealtimeFlowTriggers: "router:listRealtimeFlowTriggers",
    listRealtimeFlowChecks: "router:listRealtimeFlowChecks",
    getRealtimeWebhookBaseUrl: "router:getRealtimeWebhookBaseUrl",
    realtimeFlowChangedEvent: "router:realtimeFlowChanged",
  },
  channels: {
    list: "channels:list",
    updateFeishu: "channels:updateFeishu",
    updateDingTalk: "channels:updateDingTalk",
    updateSlack: "channels:updateSlack",
    updateWeCom: "channels:updateWeCom",
    updateTelegram: "channels:updateTelegram",
    updateQQ: "channels:updateQQ",
    updateMilky: "channels:updateMilky",
    updateOneBot: "channels:updateOneBot",
    updateGitHub: "channels:updateGitHub",
    testConnection: "channels:testConnection",
    listGitHubRepos: "channels:listGitHubRepos",
    reconnect: "channels:reconnect",
    approvePairing: "channels:approvePairing",
    rejectPairing: "channels:rejectPairing",
    removeAllowlistEntry: "channels:removeAllowlistEntry",
    forgetTarget: "channels:forgetTarget",
    changedEvent: "channels:changed",
  },
  threads: {
    start: "threads:start",
    list: "threads:list",
    markRead: "threads:markRead",
    decide: "threads:decide",
    /** 回答执行体的请示（`ReportKind = 'question'` 的那一类）。 */
    answer: "threads:answer",
    close: "threads:close",
  },
  mcp: {
    list: "mcp:list",
    save: "mcp:save",
    setEnabled: "mcp:setEnabled",
    setAutoApprove: "mcp:setAutoApprove",
    listTools: "mcp:listTools",
    setToolAutoApprove: "mcp:setToolAutoApprove",
    resetToolApprovals: "mcp:resetToolApprovals",
    remove: "mcp:remove",
    test: "mcp:test",
    login: "mcp:login",
    cancelLogin: "mcp:cancelLogin",
    completeLoginWithUrl: "mcp:completeLoginWithUrl",
    logout: "mcp:logout",
    connectPreset: "mcp:connectPreset",
    importJson: "mcp:importJson",
  },
  browser: {
    status: "browser:status",
    install: "browser:install",
    uninstall: "browser:uninstall",
    doctor: "browser:doctor",
    getSettings: "browser:getSettings",
    setSettings: "browser:setSettings",
    show: "browser:show",
    hide: "browser:hide",
    capturePreview: "browser:capturePreview",
    openWindow: "browser:openWindow",
    testConnection: "browser:testConnection",
    resetProfile: "browser:resetProfile",
    changedEvent: "browser:changed",
    installProgressEvent: "browser:installProgress",
  },
  desktop: {
    status: "desktop:status",
    install: "desktop:install",
    uninstall: "desktop:uninstall",
    doctor: "desktop:doctor",
    permissions: "desktop:permissions",
    permissionsGuide: "desktop:permissionsGuide",
    getSettings: "desktop:getSettings",
    setSettings: "desktop:setSettings",
    listApps: "desktop:listApps",
    listWindows: "desktop:listWindows",
    inspect: "desktop:inspect",
    show: "desktop:show",
    hide: "desktop:hide",
    capturePreview: "desktop:capturePreview",
    changedEvent: "desktop:changed",
    installProgressEvent: "desktop:installProgress",
  },
  douyin: {
    status: "douyin:status",
    install: "douyin:install",
    uninstall: "douyin:uninstall",
    checkUpdate: "douyin:checkUpdate",
    upgrade: "douyin:upgrade",
    getSettings: "douyin:getSettings",
    setSettings: "douyin:setSettings",
    beginLogin: "douyin:beginLogin",
    completeLogin: "douyin:completeLogin",
    refreshTakeoverQr: "douyin:refreshTakeoverQr",
    logout: "douyin:logout",
    changedEvent: "douyin:changed",
    installProgressEvent: "douyin:installProgress",
  },
  watchdog: {
    incidents: "watchdog:incidents",
    actions: "watchdog:actions",
    ask: "watchdog:ask",
    getPolicy: "watchdog:getPolicy",
    savePolicy: "watchdog:savePolicy",
    getModel: "watchdog:getModel",
    setModel: "watchdog:setModel",
  },
  workers: {
    list: "workers:list",
  },
  artifacts: {
    read: "artifacts:read",
    saveAs: "artifacts:saveAs",
    delete: "artifacts:delete",
    deleteBatch: "artifacts:deleteBatch",
  },
  docPreview: {
    openSession: "docPreview:openSession",
    closeSession: "docPreview:closeSession",
    readSpreadsheetPage: "docPreview:readSpreadsheetPage",
    openExternal: "docPreview:openExternal",
    saveAs: "docPreview:saveAs",
  },
  chatMedia: { register: "chatMedia:register" },
  auth: {
    login: "auth:login",
    cancel: "auth:cancel",
    logout: "auth:logout",
    status: "auth:status",
    answer: "auth:answer",
    promptEvent: "auth:prompt",
    promptDismissEvent: "auth:promptDismiss",
    notifyEvent: "auth:notify",
  },
  work: {
    listTasks: "work:listTasks",
    userDecision: "work:userDecision",
    setIssueMeta: "work:setIssueMeta",
    linkTasks: "work:linkTasks",
    subtasks: "work:subtasks",
    trace: "work:trace",
    createTask: "work:createTask",
    runTask: "work:runTask",
    abortThread: "work:abortThread",
    taskEvent: "work:taskChanged",
    progressEvent: "work:progress",
  },
  billing: {
    get: "billing:get",
    update: "billing:update",
    changedEvent: "billing:changed",
  },
  usage: {
    report: "usage:report",
    exportCsv: "usage:exportCsv",
    changedEvent: "usage:changed",
  },
  app: {
    getInfo: "app:getInfo",
    openExternal: "app:openExternal",
    openLocalPath: "app:openLocalPath",
    revealLocalPath: "app:revealLocalPath",
    getFavicon: "app:getFavicon",
  },
  window: {
    minimize: "window:minimize",
    toggleMaximize: "window:toggleMaximize",
    close: "window:close",
  },
  shortcuts: {
    get: "shortcuts:get",
    update: "shortcuts:update",
    reset: "shortcuts:reset",
    setGlobalSuspended: "shortcuts:setGlobalSuspended",
    changedEvent: "shortcuts:changed",
    summonedEvent: "shortcuts:summoned",
  },
  network: {
    get: "network:get",
    update: "network:update",
    test: "network:test",
    changedEvent: "network:changed",
  },
  assistantTools: {
    getSettings: "assistantTools:getSettings",
    updateSettings: "assistantTools:updateSettings",
    testSearch: "assistantTools:testSearch",
  },
  runtime: {
    snapshot: "runtime:snapshot",
    probe: "runtime:probe",
    setActive: "runtime:setActive",
    chooseBinary: "runtime:chooseBinary",
    inspect: "runtime:inspect",
    saveProfile: "runtime:saveProfile",
    removeProfile: "runtime:removeProfile",
    bundled: "runtime:bundled",
    ocr: "runtime:ocr",
    setOcr: "runtime:setOcr",
    shellExecution: "runtime:shellExecution",
    setShellExecution: "runtime:setShellExecution",
  },
  company: {
    get: "company:get",
    update: "company:update",
    changedEvent: "company:changed",
  },
  capabilities: {
    list: "capabilities:list",
  },
  extensions: {
    list: "extensions:list",
    setEnabled: "extensions:setEnabled",
  },
  skills: {
    list: "skills:list",
    setEnabled: "skills:setEnabled",
    changedEvent: "skills:changed",
  },
  skillPacks: {
    list: "skillPacks:list",
    prepareEnv: "skillPacks:prepareEnv",
    setEnabled: "skillPacks:setEnabled",
    enableAll: "skillPacks:enableAll",
    upgradeEnv: "skillPacks:upgradeEnv",
    uninstallEnv: "skillPacks:uninstallEnv",
    changedEvent: "skillPacks:changed",
    progressEvent: "skillPacks:progress",
  },
  observatory: {
    snapshot: "observatory:snapshot",
    taskDetail: "observatory:taskDetail",
    openWorkspace: "observatory:openWorkspace",
    revealArtifact: "observatory:revealArtifact",
    routerEvent: "observatory:routerEvent",
  },
  wallpaper: {
    choose: "wallpaper:choose",
    importFile: "wallpaper:importFile",
    savePoster: "wallpaper:savePoster",
    getCurrent: "wallpaper:getCurrent",
    clear: "wallpaper:clear",
    getPowerState: "wallpaper:getPowerState",
    powerStateEvent: "wallpaper:powerState",
  },
  notifications: {
    getStatus: "notifications:getStatus",
    update: "notifications:update",
    test: "notifications:test",
    setContext: "notifications:setContext",
    actionEvent: "notifications:action",
  },
  updates: {
    getSnapshot: "updates:getSnapshot",
    check: "updates:check",
    download: "updates:download",
    install: "updates:install",
    skipVersion: "updates:skipVersion",
    remindLater: "updates:remindLater",
    dismissPrompt: "updates:dismissPrompt",
    openPrompt: "updates:openPrompt",
    setAutoCheck: "updates:setAutoCheck",
    listReleases: "updates:listReleases",
    openReleasePage: "updates:openReleasePage",
    changedEvent: "updates:changed",
  },
  buddy: {
    getState: "buddy:getState",
    syncState: "buddy:syncState",
    emitSignal: "buddy:emitSignal",
    setInteractive: "buddy:setInteractive",
    dragStart: "buddy:dragStart",
    dragMove: "buddy:dragMove",
    dragEnd: "buddy:dragEnd",
    resetPosition: "buddy:resetPosition",
    updatePrefs: "buddy:updatePrefs",
    focusMain: "buddy:focusMain",
    stateEvent: "buddy:state",
    signalEvent: "buddy:signal",
    prefsPatchEvent: "buddy:prefsPatch",
    navigateEvent: "buddy:navigate",
  },
  remote: {
    getStatus: "remote:getStatus",
    updateSettings: "remote:updateSettings",
    createPairingSession: "remote:createPairingSession",
    approvePairing: "remote:approvePairing",
    rejectPairing: "remote:rejectPairing",
    setDeviceTier: "remote:setDeviceTier",
    revokeDevice: "remote:revokeDevice",
    getRelayDeployProfile: "remote:getRelayDeployProfile",
    getRelayInstallGuide: "remote:getRelayInstallGuide",
    deployRelay: "remote:deployRelay",
    probeRelay: "remote:probeRelay",
    getAndroidApkInfo: "remote:getAndroidApkInfo",
    prepareAndroidApkDownload: "remote:prepareAndroidApkDownload",
    changedEvent: "remote:changed",
    pairingRequestEvent: "remote:pairingRequest",
    pairingCompletedEvent: "remote:pairingCompleted",
    relayDeployProgressEvent: "remote:relayDeployProgress",
  },
} as const;

export interface ChatSnapshot {
  agents: Agent[];
  conversations: Conversation[];
  /** conversationId → whether older visible messages remain in storage. */
  hasOlderMessagesByConversation: Readonly<Record<string, boolean>>;
  /** conversationId → display names currently working. */
  typingByConversation: Readonly<Record<string, readonly string[]>>;
  /** The user-facing phase of the assistant for each conversation. */
  activityByConversation: Readonly<Record<string, AssistantActivity>>;
}

export type AssistantActivityPhase =
  | "idle"
  | "delivered"
  | "thinking"
  | "delegating"
  | "working"
  | "organizing"
  | "typing"
  | "waiting_user"
  | "completed"
  | "error";

export interface AssistantActivity {
  phase: AssistantActivityPhase;
  updatedAt: number;
  /** Active direct tool invocation (e.g. Router `web_search`), cleared once the tool settles. */
  toolName?: string;
  /** Short single-line argument or context hint for real-time Buddy status bubbles. */
  detail?: string;
}

export interface ChatMessagePage {
  messages: Message[];
  hasMore: boolean;
}

export interface ChatSearchInput {
  conversationId?: string;
  query?: string;
  senderId?: string;
  kind?: string;
  from?: string;
  to?: string;
  offset?: number;
  limit?: number;
}

export interface ChatSearchResult {
  conversationId: string;
  conversationTitle: string;
  createdAt: number;
  message: Message;
}

export interface ChatSearchPage {
  results: ChatSearchResult[];
  hasMore: boolean;
  total?: number;
}

export interface SendMessageInput {
  conversationId: string;
  text: string;
  mentionIds?: string[];
  attachments?: ChatAttachmentRef[];
}

/** Node/Electron platform strings, minus the dependency on @types/node. */
export type DesktopPlatform = "darwin" | "win32" | "linux";

export interface AppInfo {
  name: string;
  version: string;
  platform: DesktopPlatform;
  arch?: string;
  packaged?: boolean;
  repositoryUrl?: string;
  versions: {
    electron: string;
    chrome: string;
    node: string;
  };
  userDataPath: string;
}

export type ProbeStatus = "ok" | "failed" | "skipped";

export interface ProbeResult {
  id: string;
  title: string;
  status: ProbeStatus;
  /** Human readable detail, shown in Settings → 自检. */
  detail: string;
  /** Measured duration in ms, when meaningful. */
  durationMs?: number;
}

/** G0 acceptance evidence: native modules + durable runtime + isolation. */
export interface DiagnosticsReport {
  generatedAt: string;
  app: AppInfo;
  probes: ProbeResult[];
  errors: string[];
}

export interface ChatBridge {
  getSnapshot(): Promise<ChatSnapshot>;
  loadOlderMessages(
    conversationId: string,
    beforeMessageId: string,
  ): Promise<ChatMessagePage>;
  searchMessages(input: ChatSearchInput): Promise<ChatSearchPage>;
  onSnapshot(listener: (snapshot: ChatSnapshot) => void): () => void;
  sendMessage(input: SendMessageInput): Promise<void>;
  chooseAttachments(): Promise<ChatAttachmentRef[]>;
  resolveDroppedFiles?(files: File[]): Promise<ChatAttachmentRef[]>;
  materializeClipboardAttachment(input: {
    name: string;
    mimeType?: string;
    bytes: ArrayBuffer;
  }): Promise<ChatAttachmentRef>;
  markRead(conversationId: string): Promise<void>;
  /** 1v1 with an employee; creates the conversation on first use. */
  /** 唯一的那条会话：没有就建一条。没有执行体时返回 null。 */
  ensureAssistant(): Promise<string>;
  /** Archives a conversation and consolidates it once (idempotent). */
  archive(
    conversationId: string,
  ): Promise<{ archived: boolean; written: number }>;
  /** Moves an archived conversation back into the active list. */
  restore(conversationId: string): Promise<void>;
  /** Hard-stops active Router generation and active Worker threads. */
  interrupt(reason?: string): Promise<{ ok: boolean; abortedThreads: number }>;
  /** Live health stats of the Router's active context window. */
  getContextStats(): Promise<RouterContextStats>;
  /** Manually compacts the Router context window. */
  compactContext(): Promise<{ ok: boolean; reason?: string }>;
  /** Starts a fresh Router focus and optionally clears visible chat history. */
  resetContext(options?: ResetChatOptions | string): Promise<ResetChatResult>;
}

export interface ResetChatOptions {
  handoff?: string;
  clearHistory?: boolean;
  reflectMemory?: boolean;
  abortRunningTasks?: boolean;
}

export interface ResetChatResult {
  ok: boolean;
  reason?: string;
  clearedMessages?: number;
  abortedThreads?: number;
  archivedThreads?: number;
}

export interface WorkBridge {
  listTasks(limit?: number): Promise<WorkTask[]>;
  /** Direct subtasks of one task (the decomposition tree). */
  subtasks(taskId: string): Promise<WorkTask[]>;
  /**
   * 执行体的动作流（`09-worker-spec.md` W6）：它到底调了什么工具、成没成。
   *
   * 和 `steps` 分两档：`steps` 是写给人读的叙述，这里是真的动作。裁剪之后序号会
   * 留空洞，界面据此显示「略去 N 步」。
   */
  trace(taskId: string, limit?: number): Promise<TaskTrace[]>;
  createTask(input: CreateTaskInput): Promise<CreateTaskResult>;
  /** Fire-and-forget: progress arrives through `onTaskChanged`. */
  runTask(taskId: string): Promise<void>;
  /** You sign-off: approve → delivered, reject → parked with a reason. */
  userDecision(
    taskId: string,
    decision: "approve" | "reject",
    reason?: string,
  ): Promise<WorkTask>;
  setIssueMeta(
    taskId: string,
    patch: {
      priority?: "P0" | "P1" | "P2" | "P3";
      labels?: string[];
      dueAt?: number | null;
    },
  ): Promise<WorkTask>;
  /** `fromId blocks toId`; pass an empty `fromId` to remove the link. */
  linkTasks(
    fromId: string,
    toId: string,
    type?: "blocks" | "duplicates" | "relates",
  ): Promise<WorkTask>;
  onTaskChanged(listener: (task: WorkTask) => void): () => void;
  /** Immediately aborts running/queued tasks on a thread. */
  abortThread(threadId: string, reason?: string): Promise<{ ok: boolean; abortedTasks?: number; reason?: string }>;
  /** Real-time sideband Worker progress events for the chat UI. */
  onProgress(listener: (event: WorkerProgressEvent) => void): () => void;
}

export interface ModelsBridge {
  list(): Promise<ProviderConfig[]>;
  /** pi's whole built-in catalog (providers, models, prices, API kinds). */
  getCatalog(): Promise<CatalogProvider[]>;
  saveProvider(draft: ProviderDraft): Promise<ProviderConfig[]>;
  removeProvider(providerId: string): Promise<ProviderConfig[]>;
  /** Replace (or clear with an empty string) the stored API key for a capability scope (defaults to `llm`). */
  setKey(providerId: string, apiKey: string, scope?: ModelKeyScope): Promise<ProviderConfig[]>;
  /** The decrypted key for a capability scope, only so the settings page can show it masked with a reveal toggle. */
  getKey(providerId: string, scope?: ModelKeyScope): Promise<string>;
  test(providerId: string, scope?: ModelKeyScope): Promise<ProviderTestResult>;
  refreshModels(
    providerId: string,
    scope?: "llm" | "video",
  ): Promise<{
    providers: ProviderConfig[];
    ok: boolean;
    message: string;
    added: string[];
    total: number;
  }>;
  addModel(
    providerId: string,
    input: {
      id: string;
      name?: string;
      contextWindow?: number;
      api?: string;
      /** Defaults to `chat`; the Image/Video/Voice pages add their models explicitly. */
      capability?: "chat" | "image" | "video" | "classifier" | "asr" | "tts";
      /** USD per 1M tokens; omitted/0 means "unknown". */
      inputUsdPerM?: number;
      outputUsdPerM?: number;
      cacheReadUsdPerM?: number;
      cacheWriteUsdPerM?: number;
      usdPerSecond?: number;
    },
  ): Promise<ProviderConfig[]>;
  /** True only for providers pi can log into with OAuth; the rest use an API key. */
  supportsOauth(providerId: string): Promise<boolean>;
  getDefaults(): Promise<ModelDefaults>;
  setDefault(role: ModelRole, ref: ModelRef | null): Promise<ModelDefaults>;
  /** Imports an existing pi config as providers (explicit user action). */
  importFromPi(): Promise<{ imported: number; providers: ProviderConfig[] }>;
  getCompaction(): Promise<CompactionSettings>;
  setCompaction(next: CompactionSettings): Promise<CompactionSettings>;
  /** Context window of one model, used by the compaction thresholds. */
  setModelContext(
    providerId: string,
    modelId: string,
    contextWindow: number,
  ): Promise<ProviderConfig[]>;
  /** Replaces a provider's model list (used when importing the pi catalog). */
  setModels(
    providerId: string,
    models: ModelOption[],
  ): Promise<ProviderConfig[]>;
  /** Copies pi's built-in cost (cache + context tiers) onto every model. */
  applyBuiltinPricing(providerId: string): Promise<{
    providers: ProviderConfig[];
    matched: number;
    unmatched: string[];
  }>;
  /** Overrides the wire protocol (`model.api`) for one model on a provider. */
  setModelApi(
    providerId: string,
    modelId: string,
    api: string,
  ): Promise<ProviderConfig[]>;
  /** USD per 1M tokens; drives the ledger's money column. */
  setModelPricing(
    providerId: string,
    modelId: string,
    price: {
      input: number;
      output: number;
      cacheRead: number;
      cacheWrite: number;
    },
  ): Promise<ProviderConfig[]>;
  getThinking(): Promise<string>;
  /** `null` clears the explicit choice and falls back to the system default. */
  setThinking(level: string | null): Promise<string>;
  /** Router 的思考档位；没单独配时返回全局那一档。 */
  getRouterThinking(): Promise<string>;
  /** `null` clears it and follows the global level again. */
  setRouterThinking(level: string | null): Promise<string>;
}

export interface AuthPromptRequest {
  id: string;
  providerId: string;
  kind: "text" | "secret" | "select" | "manual_code";
  message: string;
  placeholder?: string;
  options?: readonly { id: string; label: string; description?: string }[];
}

export interface AuthMenuItem {
  providerId: string;
  type: string;
}

export interface AuthBridge {
  login(
    providerId: string,
    type: "oauth" | "apiKey",
  ): Promise<{ ok: boolean; message: string; cancelled?: boolean }>;
  cancel(providerId: string): Promise<void>;
  logout(providerId: string): Promise<{ ok: boolean; message: string }>;
  status(): Promise<AuthMenuItem[]>;
  /** Answer a pending prompt; `null` cancels the flow. */
  answer(promptId: string, value: string | null): Promise<void>;
  onPrompt(listener: (request: AuthPromptRequest) => void): () => void;
  onPromptDismiss(listener: (promptId: string) => void): () => void;
  onNotify(
    listener: (event: { providerId?: string; text: string; url?: string }) => void,
  ): () => void;
}

export interface ArtifactReadResult {
  ok: boolean;
  dataUrl?: string;
  bytes?: number;
  error?: string;
}

export interface FactView {
  id: string;
  scopeType: "global" | "thread";
  scopeId: string;
  subject: string;
  predicate: string;
  object: string;
  statement: string;
  confidence: number;
  validFrom: number;
}

/** One tool exactly as the runtime installed it for an agent. */
export interface CapabilityTool {
  name: string;
  description: string;
  /** Extension that registered it. */
  extension: string;
  /** Offered only through `tool_search` instead of every request. */
  deferred: boolean;
}

/**
 * One installed extension. Hooks / tasks / sections are counted because some
 * extensions (`opc.sandbox`, `opc.work`) add no tools at all.
 */
export interface CapabilityExtension {
  name: string;
  tools: string[];
  hooks: number;
  tasks: number;
  sections: number;
}

export interface AgentCapability {
  workerId: string;
  name: string;
  template: WorkerTemplate;
  status: WorkerStatus;
  /** Label of the model this execution body actually runs on. */
  model: string;
  /** Skills carried by the worker record; never injected into the prompt. */
  skills: string[];
  extensions: CapabilityExtension[];
  tools: CapabilityTool[];
}

export interface CapabilityCatalog {
  generatedAt: number;
  agents: AgentCapability[];
}

export interface CapabilitiesBridge {
  /** Installed extensions and tools per live execution body, read from the live registry. */
  list(): Promise<CapabilityCatalog>;
}

/** Where a Pi extension was discovered: the user's home or this project. */
export type PiExtensionScope = "global" | "project";

/** One Pi extension found on disk, whether or not it is loaded. */
export interface PiExtensionView {
  /** Stable handle: the absolute path of what was discovered (entry file or directory). */
  id: string;
  name: string;
  description: string;
  version: string;
  scope: PiExtensionScope;
  /** Absolute path of the module the main process imports. */
  entry: string;
  enabled: boolean;
  /** The user explicitly accepted that this code runs with full main-process rights. */
  trusted: boolean;
  /** True once the module was imported successfully. */
  loaded: boolean;
  /**
   * Tools the extension registered. Empty while disabled: importing it would
   * already run its code, so the list stays empty until the user opts in.
   */
  tools: string[];
  /** Pi lifecycle events it subscribes to. Only `tool_call` is wired today. */
  events: string[];
  commands: string[];
  /** Pi APIs it used that OPC has no equivalent for. */
  unsupported: string[];
  /** Import error, shown verbatim so a broken extension is diagnosable. */
  error?: string;
}

export interface PiExtensionCatalog {
  generatedAt: number;
  /** Directories that were scanned, so the empty state can name them. */
  roots: string[];
  entries: PiExtensionView[];
}

export interface ExtensionsBridge {
  /** Everything Pi would auto-discover, plus what OPC actually loaded. */
  list(): Promise<PiExtensionCatalog>;
  /**
   * Enables or disables one extension company-wide. Enabling runs the module in
   * the main process, so the first enable must pass `trusted: true`.
   */
  setEnabled(
    id: string,
    enabled: boolean,
    trusted?: boolean,
  ): Promise<PiExtensionCatalog>;
}

/** Where a skill folder was discovered: bundled with app, app-managed, user's home, or project. */
export type PiSkillScope = "bundled" | "managed" | "custom" | "global" | "project";

/** Top-level category displayed on the Skills page. */
export type PiSkillCategory = "office" | "work" | "lifestyle" | "creative";

/** One `SKILL.md` folder found on disk. */
export interface PiSkillView {
  /** Stable ID across scans and updates. */
  id: string;
  name: string;
  title?: string;
  summary?: string;
  category?: PiSkillCategory;
  description: string;
  scope: PiSkillScope;
  /** Folder holding the skill; its scripts and references live here. */
  dir: string;
  file: string;
  /** How many files ship with the skill (scripts, references, schemas). */
  files: number;
  enabled: boolean;
  /** Rough prompt cost of advertising it, so the page can be honest about tokens. */
  promptTokens: number;
}

export interface PiSkillCatalog {
  generatedAt: number;
  roots: string[];
  entries: PiSkillView[];
}

export interface SkillsBridge {
  /** Every discovered Buddy skill, including disabled entries. */
  list(): Promise<PiSkillCatalog>;
  /** Turns one skill on or off for every agent; no trust gate, a skill is text. */
  setEnabled(id: string, enabled: boolean): Promise<PiSkillCatalog>;
  onChanged(listener: (catalog: PiSkillCatalog) => void): () => void;
}

export type SkillPackEnvState = "uninstalled" | "installing" | "ready" | "error";

export interface SkillPackEnvStatus {
  id: string;
  state: SkillPackEnvState;
  pythonBinary?: string;
  pythonVersion?: string;
  venvDir: string;
  packages: string[];
  installedPackages: Record<string, string>;
  diskUsageBytes?: number;
  sandboxBackend: "seatbelt" | "bwrap" | "windows-guarded" | "none";
  sandboxDetail: string;
  error?: string;
}

export interface SkillPackView {
  id: string;
  name: string;
  title: string;
  description: string;
  category: "office";
  tier?: "core" | "ppt";
  version: string;
  envId: string;
  enabled: boolean;
  ready: boolean;
  error?: string;
  commands: string[];
  dir: string;
  files: number;
  promptTokens: number;
}

export interface SkillPackCatalogView {
  generatedAt: number;
  env: SkillPackEnvStatus;
  packs: SkillPackView[];
}

export interface SkillPackProgress {
  phase: "venv" | "packages" | "extract" | "verify" | "sync";
  percent: number;
  message: string;
}

export interface SkillPacksBridge {
  list(): Promise<SkillPackCatalogView>;
  prepareEnv(): Promise<SkillPackCatalogView>;
  setEnabled(packId: string, enabled: boolean): Promise<SkillPackCatalogView>;
  enableAll(): Promise<SkillPackCatalogView>;
  upgradeEnv(): Promise<SkillPackCatalogView>;
  uninstallEnv(): Promise<SkillPackCatalogView>;
  onChanged(listener: (catalog: SkillPackCatalogView) => void): () => void;
  onProgress(listener: (progress: SkillPackProgress | null) => void): () => void;
}

export type MemoryDocCategory = "user" | "rules" | "playbook" | "topic" | "daily" | "archive";

export interface MemoryDocSummary {
  relPath: string;
  category: MemoryDocCategory;
  title: string;
  size: number;
  updatedAt: number;
  itemCount?: number;
}

export interface MemoryDocDetail extends MemoryDocSummary {
  content: string;
}

export interface MemorySearchHit {
  id: string;
  relPath: string;
  category: MemoryDocCategory;
  docTitle: string;
  sectionTitle: string;
  snippet: string;
  score: number;
  updatedAt: number;
}

export interface MemorySnapshotView {
  id: string;
  relPath: string;
  createdAt: number;
  reason: string;
  size: number;
}

export interface MemoryReflectionRunView {
  id: string;
  trigger: "conversation" | "signal" | "compact" | "manual";
  startedAt: number;
  finishedAt: number;
  status: "done" | "skipped" | "failed";
  summary: string;
  changedFiles: string[];
  error?: string;
}

export interface MemoryHealthSummary {
  userChars: number;
  maxUserChars: number;
  playbookCount: number;
  softMaxPlaybook: number;
  maxPlaybook: number;
  archiveDocCount: number;
  lastHousekeepingAt: number | null;
}

export interface MemoryStatusView {
  rootDir: string;
  docCount: number;
  ruleCount: number;
  maxRules: number;
  pendingSignals: number;
  lastReflectedAt: number | null;
  reflecting: boolean;
  recentRuns: MemoryReflectionRunView[];
  health?: MemoryHealthSummary;
}

export interface MemoryBridge {
  listDocs(): Promise<MemoryDocSummary[]>;
  readDoc(relPath: string): Promise<MemoryDocDetail>;
  writeDoc(relPath: string, content: string): Promise<MemoryDocDetail>;
  deleteDoc(relPath: string): Promise<boolean>;
  search(query: string, limit?: number, includeArchive?: boolean): Promise<MemorySearchHit[]>;
  reflectNow(): Promise<MemoryReflectionRunView>;
  listSnapshots(): Promise<MemorySnapshotView[]>;
  rollbackSnapshot(snapshotId: string): Promise<{ ok: boolean; relPath?: string; reason?: string }>;
  restoreArchive(relPath: string): Promise<{ ok: boolean; targetRelPath?: string; reason?: string }>;
  openFolder(): Promise<{ ok: boolean; path: string }>;
  status(): Promise<MemoryStatusView>;
}

/**
 * 调度的两层过滤怎么配（§3.1）。
 *
 * 设置页只读这一份：改完立刻生效，不需要重启——Router 每一轮都重新读。
 */
export interface RouterBridge {
  getTriage(): Promise<TriagePolicy>;
  setTriage(patch: TriagePolicyPatch): Promise<TriagePolicy>;
  listSchedules(): Promise<RouterSchedule[]>;
  createSchedule(draft: RouterScheduleDraft): Promise<RouterSchedule>;
  updateSchedule(id: string, patch: RouterSchedulePatch): Promise<RouterSchedule>;
  cancelSchedule(id: string): Promise<RouterSchedule>;
  onScheduleChanged(listener: () => void): () => void;
  listScheduleOccurrences(id: string): Promise<RouterScheduleOccurrence[]>;
  listRealtimeFlows(): Promise<RealtimeFlow[]>;
  createRealtimeFlow(draft: RealtimeFlowDraft): Promise<RealtimeFlow>;
  updateRealtimeFlow(id: string, patch: RealtimeFlowPatch): Promise<RealtimeFlow>;
  pauseRealtimeFlow(id: string): Promise<RealtimeFlow>;
  deleteRealtimeFlow(id: string): Promise<void>;
  testRealtimeFlow(spec: RealtimeFlowSpec): Promise<RealtimeFlowDryRunResult>;
  listRealtimeFlowTriggers(id: string, limit?: number): Promise<RealtimeFlowTriggerRecord[]>;
  listRealtimeFlowChecks(id: string, limit?: number): Promise<RealtimeFlowCheckRecord[]>;
  getRealtimeWebhookBaseUrl(): Promise<string | null>;
  onRealtimeFlowChanged(listener: () => void): () => void;
}

/**
 * 外部应用渠道（内置飞书、钉钉、Slack、企业微信、Telegram、QQ 与 GitHub，后续可扩展更多插件）。
 *
 * 凭证由主进程 `safeStorage` 加密保管；渲染进程只拿到布尔标记，不回传明文密钥。
 */
export interface ChannelsBridge {
  list(): Promise<ChannelView[]>;
  updateFeishu(patch: FeishuChannelSettingsPatch): Promise<ChannelView[]>;
  updateDingTalk(patch: DingTalkChannelSettingsPatch): Promise<ChannelView[]>;
  updateSlack(patch: SlackChannelSettingsPatch): Promise<ChannelView[]>;
  updateWeCom(patch: WeComChannelSettingsPatch): Promise<ChannelView[]>;
  updateTelegram(patch: TelegramChannelSettingsPatch): Promise<ChannelView[]>;
  updateQQ(patch: QQChannelSettingsPatch): Promise<ChannelView[]>;
  updateMilky(patch: MilkyChannelSettingsPatch): Promise<ChannelView[]>;
  updateOneBot(patch: OneBotChannelSettingsPatch): Promise<ChannelView[]>;
  updateGitHub(patch: GitHubChannelSettingsPatch): Promise<ChannelView[]>;
  testConnection(
    channelId: string,
    draft?: ChannelTestDraft,
  ): Promise<ChannelConnectionTestResult>;
  listGitHubRepos(
    draft?: Pick<ChannelTestDraft, "token" | "apiBaseUrl">,
  ): Promise<GitHubRepoListResult>;
  reconnect(channelId: string): Promise<ChannelView[]>;
  approvePairing(requestId: string): Promise<ChannelView[]>;
  rejectPairing(requestId: string): Promise<ChannelView[]>;
  removeAllowlistEntry(
    channelId: string,
    kind: "dm" | "group",
    entryId: string,
  ): Promise<ChannelView[]>;
  forgetTarget(channelId: string, address: string): Promise<ChannelView[]>;
  onChanged(listener: (channels: ChannelView[]) => void): () => void;
}

export interface FactsBridge {
  /** 当前生效的事实：整条工作线的（给 threadId），或者整个工作台的。 */
  list(filter?: { threadId?: string }): Promise<FactView[]>;
  write(input: {
    scopeType: "global" | "thread";
    scopeId?: string;
    subject: string;
    object: string;
    statement?: string;
  }): Promise<FactView[]>;
  /** 彻底删除一条规矩记录。 */
  remove(id: string): Promise<boolean>;
}

/** One tool as the employee's stack page sees it. */
export interface ToolView {
  name: string;
  /** Short label key suffix under `capabilities.tools.*`; falls back to `name`. */
  label: string;
  /** Whether the runtime can install it for this employee at all. */
  available: boolean;
  /** Effective state: available, extension enabled, tool not explicitly disabled. */
  enabled: boolean;
}

/** One extension group in the employee's stack. */
export interface ToolExtensionView {
  name: string;
  /** Core extensions cannot be switched off, only their tools can be trimmed. */
  essential: boolean;
  available: boolean;
  /** When unavailable: `no-image-provider`, `no-speech-model`, `no-subordinates`, ... */
  reason?: string;
  enabled: boolean;
  tools: ToolView[];
}

/**
 * 一个执行体实际跑在什么上面。
 *
 * 与注册表装的是同一份目录，所以界面不可能描述一个模型拿不到的工具。
 * `model: null` 表示这个执行体跟随工作台默认。
 */
export interface WorkerStackView {
  workerId: string;
  name: string;
  model: ModelRef | null;
  modelLabel: string;
  defaultModel: ModelRef | null;
  policy: ToolPolicy;
  extensions: ToolExtensionView[];
}

export interface WorkerStackInput {
  /** Omit to leave unchanged; `null` clears the override and inherits the default. */
  model?: ModelRef | null;
  /** Omit to leave unchanged; the whole policy is replaced when present. */
  policy?: ToolPolicy;
}

/**
 * 执行体名单：onboarding 仍然要回答"现在有几个执行体"，组织树已经被界面删掉了
 * （docs/v2/00-audit.md §4），所以这里只返回 worker 行本身。
 */
export interface WorkersBridge {
  list(): Promise<Worker[]>;
}

export interface ArtifactDeleteResult {
  ok: boolean;
  trashed?: boolean;
  error?: string;
}

export interface ArtifactBatchDeleteResult {
  ok: boolean;
  deleted: number;
  failed: Array<{ taskId: string; relPath: string; error: string }>;
}

export interface ArtifactsBridge {
  /** Reads an image artifact as a data URL (used for card thumbnails). */
  read(taskId: string, relPath: string): Promise<ArtifactReadResult>;
  /** "Download": native save dialog + copy, so it works under file:// too. */
  saveAs(
    taskId: string,
    relPath: string,
  ): Promise<{ ok: boolean; path?: string; error?: string }>;
  /** Moves one task artifact to OS Trash (if present) and removes its DB registration without mutating chat history. */
  delete(taskId: string, relPath: string): Promise<ArtifactDeleteResult>;
  /** Batches multiple artifact deletions, emitting at most one task update per affected task. */
  deleteBatch(
    items: ReadonlyArray<{ taskId: string; relPath: string }>,
  ): Promise<ArtifactBatchDeleteResult>;
}

export interface ChatMediaBridge {
  register(input: {
    kind: "image" | "video" | "audio";
    url?: string;
    taskId?: string;
    relPath?: string;
    messageId?: string;
    attachmentId?: string;
    conversationId?: string;
  }): Promise<{ ok: boolean; url?: string; error?: string }>;
}

export type DocPreviewSource =
  | { kind: "artifact"; taskId: string; relPath: string }
  | { kind: "attachment"; conversationId?: string; messageId: string; attachmentId: string }
  | { kind: "staged"; attachmentId: string };

export type DocPreviewKind =
  | "pdf"
  | "docx"
  | "spreadsheet"
  | "pptx"
  | "html"
  | "text"
  | "image"
  | "unsupported";

export interface DocPreviewOpenResult {
  ok: boolean;
  sessionId?: string;
  docUrl?: string;
  kind?: DocPreviewKind;
  fileName?: string;
  ext?: string;
  bytes?: number;
  tooLargeForInApp?: boolean;
  canSaveAs?: boolean;
  error?: string;
}

export interface SpreadsheetSheetMeta {
  name: string;
  index: number;
  rowCount: number;
  colCount: number;
  truncatedRows?: boolean;
}

export interface SpreadsheetCellMerge {
  startRow: number;
  endRow: number;
  startCol: number;
  endCol: number;
}

export interface SpreadsheetPageResult {
  ok: boolean;
  sheets?: SpreadsheetSheetMeta[];
  activeSheetIndex?: number;
  startRow?: number;
  totalRows?: number;
  colCount?: number;
  rows?: string[][];
  colWidths?: number[];
  merges?: SpreadsheetCellMerge[];
  hasMore?: boolean;
  truncatedCols?: boolean;
  error?: string;
}

export interface DocPreviewBridge {
  openSession(source: DocPreviewSource): Promise<DocPreviewOpenResult>;
  closeSession(sessionId: string): Promise<void>;
  readSpreadsheetPage(input: {
    sessionId: string;
    sheetIndex?: number;
    offset?: number;
    limit?: number;
  }): Promise<SpreadsheetPageResult>;
  openExternal(source: DocPreviewSource): Promise<{ ok: boolean; error?: string }>;
  saveAs(source: DocPreviewSource): Promise<{ ok: boolean; path?: string; error?: string }>;
}

/**
 * The company row + its profile preferences (§1.3: one company per install).
 *
 * The name lives in `company.name`, the industry in `company.domain`; the rest
 * (vision / brand colour / how you is addressed) has no column and lives in
 * `app_setting`. The renderer treats this as the single source of truth — it keeps
 * no copy in localStorage.
 */
export interface CompanyBridge {
  get(): Promise<CompanyProfile>;
  /** Partial write; returns the stored profile so the UI can render the truth. */
  update(patch: CompanyProfilePatch): Promise<CompanyProfile>;
  /** Fires after any write, so every window stays in sync. */
  onChanged(listener: (profile: CompanyProfile) => void): () => void;
}

/**
 * Settings → 通用 → 计费: pricing policy + how money is shown.
 *
 * The ledger is USD-only. `usdCnyRate` is a manual planning rate applied at render
 * time, so changing it never rewrites history.
 */
export interface BillingBridge {
  get(): Promise<BillingSettings>;
  update(patch: BillingSettingsPatch): Promise<BillingSettings>;
  onChanged(listener: (settings: BillingSettings) => void): () => void;
}

/**
 * Outgoing network configuration. Saving applies immediately: main-process
 * `fetch`, Chromium's network stack and spawned child processes all switch at
 * once, and the stored config is re-applied on the next launch.
 */
export interface NetworkBridge {
  get(): Promise<ProxyConfig>;
  update(input: ProxyConfigInput): Promise<ProxyConfig>;
  /** Probes the draft without saving it (TCP dial + one egress request). */
  test(input: ProxyConfigInput): Promise<ProxyTestResult>;
  onChanged(listener: (config: ProxyConfig) => void): () => void;
}

export const ASSISTANT_SEARCH_PROVIDERS = ["exa", "tavily", "firecrawl"] as const;
export type AssistantSearchProvider = (typeof ASSISTANT_SEARCH_PROVIDERS)[number];

export function isAssistantSearchProvider(value: unknown): value is AssistantSearchProvider {
  return (
    typeof value === "string" &&
    (ASSISTANT_SEARCH_PROVIDERS as readonly string[]).includes(value)
  );
}

export interface AssistantSearchTestResult {
  ok: boolean;
  provider: AssistantSearchProvider;
  message: string;
  latencyMs?: number;
}

export interface AssistantToolsSettings {
  timezone: string | null;
  weatherCity: string;
  defaultSearch: AssistantSearchProvider;
  enabled: Record<AssistantSearchProvider, boolean>;
  configured: Record<AssistantSearchProvider, boolean>;
  keys: Partial<Record<AssistantSearchProvider, string>>;
}
export interface AssistantToolsBridge {
  getSettings(): Promise<AssistantToolsSettings>;
  updateSettings(patch: {
    timezone?: string | null;
    weatherCity?: string;
    defaultSearch?: AssistantSearchProvider;
    enabled?: Partial<Record<AssistantSearchProvider, boolean>>;
    keys?: Partial<Record<AssistantSearchProvider, string | null>>;
  }): Promise<AssistantToolsSettings>;
  testSearch(
    provider: AssistantSearchProvider,
    apiKey?: string,
  ): Promise<AssistantSearchTestResult>;
}

/**
 * The company-wide base environment (Settings → 运行时).
 *
 * There is deliberately no per-employee surface: one selection applies to every
 * agent's tool calls and to acceptance commands.
 */
export interface RuntimeBridge {
  /** Stored profiles plus the last known availability, without spawning. */
  snapshot(): Promise<RuntimeSnapshot>;
  /** Re-detects every profile (spawns `--version` with a timeout). */
  probe(): Promise<RuntimeSnapshot>;
  setActive(kind: RuntimeKind, profileId: string | null): Promise<RuntimeState>;
  /** Native picker; returns '' when the user cancels. */
  chooseBinary(kind: RuntimeKind): Promise<string>;
  /** Version + derived venv/conda variables, before saving. */
  inspect(kind: RuntimeKind, binary: string): Promise<RuntimeInspection>;
  /** Adds a custom profile and makes it current for its language. */
  saveProfile(draft: RuntimeProfileDraft): Promise<RuntimeState>;
  removeProfile(profileId: string): Promise<RuntimeState>;
  /**
   * Engines that ship with the app (no choice to make, nothing to install).
   * Sizes first, then a hash pass, so a same-size corrupted model is caught.
   */
  bundled(): Promise<BundledRuntime[]>;
  /** On/off and output shape for `ocr_image`; applies to the next call. */
  ocr(): Promise<OcrSettings>;
  setOcr(next: OcrSettings): Promise<OcrSettings>;
  /** Command execution policy (Windows approval/auto/disabled + host sandbox status). */
  shellExecution(): Promise<ShellExecutionStatus>;
  setShellExecution(next: ShellExecutionSettings): Promise<ShellExecutionStatus>;
}

/**
 * Speech runs in the main process because the API key never leaves it. The
 * renderer streams 16 kHz PCM16 frames (or sends WAV) and never sees keys.
 */
export interface SpeechBridge {
  transcribe(input: SpeechTranscribeInput): Promise<SpeechTranscribeResult>;
  synthesize(input: SpeechSynthesizeInput): Promise<SpeechSynthesizeResult>;
  startStream(input?: SpeechStreamStartInput): Promise<SpeechStreamStartResult>;
  pushAudio(sessionId: string, pcm16: Uint8Array): void;
  stopStream(sessionId: string): Promise<SpeechStreamStopResult>;
  cancelStream(sessionId: string): Promise<void>;
  onStreamEvent(listener: (event: SpeechStreamEvent) => void): () => void;
}

/**
 * Structured decisions (Jev / System One). Same rule as speech: the provider key
 * stays in the main process, the renderer only sends state + questions.
 */
export interface DecisionsBridge {
  classify(input: DecisionClassifyInput): Promise<DecisionClassifyResult>;
}

/**
 * Selection & context translation through the main process. Provider keys
 * remain in main; long selections stream delta updates keyed by `requestId`.
 */
export interface TranslationBridge {
  translate(input: TranslateTextInput): Promise<TranslateTextResult>;
  cancel(requestId: string): Promise<void>;
  onStreamEvent(listener: (event: TranslateStreamEvent) => void): () => void;
}

/**
 * Watchdog（`docs/v2/11-watchdog-spec.md` W7）。
 *
 * 这一组只有两件事：**看**（incident / 动作账本 / 问一句）与**调规则**。
 * 没有"修"——修复是 W6 的白名单，由 Watchdog 自己发起，不由界面代劳。
 */
export interface WatchdogIncidentView {
  id: string;
  kind: string;
  state: "active" | "rechecking" | "escalated" | "resolved";
  subjectType: string;
  subjectId: string;
  summary: string;
  detail?: string;
  /** 最近一次结构化判断；空表示还未判。 */
  verdict?: string;
  verdictReason?: string;
  verdictConfidence?: number;
  judgedAt?: number;
  judgedBy?: string;
  firstAt: number;
  lastSeenAt: number;
  reopenCount: number;
  resolvedAt?: number;
}

export interface WatchdogActionView {
  incidentId: string;
  action: string;
  status: "pending" | "done" | "failed" | "refused";
  at: number;
  result: string;
}

export interface WatchdogAskResult {
  ok: boolean;
  answer?: string;
  /** 喂给模型的证据编号（回答里的 `[i:…]` 应当落在这里面）。 */
  evidence?: string[];
  /** 模型实际引用、且确实存在的编号。 */
  citations?: string[];
  /** 被剔除的伪造引用条数。 */
  invalidCitations?: number;
  model?: string;
  error?: string;
}

/** 规则的可编辑面。时间单位都是毫秒。 */
export interface WatchdogPolicyView {
  enabled: boolean;
  idleTaskMs: number;
  repeatFailure: number;
  staleMainMs: number;
  recheckAfterMs: number;
  escalateAfterMs: number;
  judgeCooldownMs: number;
  actionCooldownMs: number;
  updatedAt: number | null;
}

export interface WatchdogBridge {
  incidents(): Promise<WatchdogIncidentView[]>;
  actions(): Promise<WatchdogActionView[]>;
  /** 问一句「为什么」。只读，带证据编号。 */
  ask(question: string): Promise<WatchdogAskResult>;
  getPolicy(): Promise<WatchdogPolicyView>;
  savePolicy(patch: Partial<WatchdogPolicyView>): Promise<WatchdogPolicyView>;
  /** 它自己的模型；`null` = 跟随默认 LLM。 */
  getModel(): Promise<{ providerId: string; modelId: string } | null>;
  setModel(
    ref: { providerId: string; modelId: string } | null,
  ): Promise<{ providerId: string; modelId: string } | null>;
}

export interface ObservatoryBridge {
  snapshot(): Promise<ObservatorySnapshot>;
  taskDetail(taskId: string): Promise<ObservatoryTaskDetail | null>;
  openWorkspace(taskId: string): Promise<{ ok: boolean; error?: string }>;
  revealArtifact(taskId: string, relPath: string): Promise<{ ok: boolean; error?: string }>;
  onRouterEvent(listener: (event: ObservatoryRouterEvent) => void): () => void;
}

export interface WallpaperImportResult {
  ok: boolean;
  canceled?: boolean;
  asset?: WallpaperAsset;
  error?: string;
}

export interface WallpaperBridge {
  choose(): Promise<WallpaperImportResult>;
  importFile(sourcePath: string): Promise<WallpaperImportResult>;
  importDroppedFile(file: File): Promise<WallpaperImportResult>;
  savePoster(input: {
    filename: string;
    dataUrl: string;
    width?: number;
    height?: number;
    durationSec?: number;
  }): Promise<WallpaperAsset | null>;
  getCurrent(): Promise<WallpaperAsset | null>;
  clear(): Promise<{ ok: boolean }>;
  getPowerState(): Promise<WallpaperPowerState>;
  onPowerState(listener: (state: WallpaperPowerState) => void): () => void;
}

export interface NotificationsBridge {
  getStatus(): Promise<NotificationStatus>;
  update(patch: NotificationSettingsPatch): Promise<NotificationStatus>;
  test(): Promise<{ ok: boolean; reason?: string }>;
  setContext(context: NotificationContextUpdate): Promise<void>;
  onAction(listener: (event: NotificationActionEvent) => void): () => void;
}

export interface UpdatesBridge {
  getSnapshot(): Promise<AppUpdateSnapshot>;
  check(options?: { manual?: boolean }): Promise<AppUpdateSnapshot>;
  download(): Promise<AppUpdateSnapshot>;
  install(): Promise<{ ok: boolean; error?: string }>;
  skipVersion(version?: string): Promise<AppUpdateSnapshot>;
  remindLater(hours?: number): Promise<AppUpdateSnapshot>;
  dismissPrompt(): Promise<AppUpdateSnapshot>;
  openPrompt(): Promise<AppUpdateSnapshot>;
  setAutoCheck(enabled: boolean): Promise<AppUpdateSnapshot>;
  listReleases(refresh?: boolean): Promise<AppUpdateRelease[]>;
  openReleasePage(version?: string): Promise<{ ok: boolean; error?: string }>;
  onChanged(listener: (snapshot: AppUpdateSnapshot) => void): () => void;
}

export interface LocalPathActionResult {
  ok: boolean;
  blockedExecutable?: boolean;
  error?: string;
}

export interface ShortcutsBridge {
  get(): Promise<ShortcutSnapshot>;
  update(patch: ShortcutSettingsPatch): Promise<ShortcutSnapshot>;
  reset(): Promise<ShortcutSnapshot>;
  setGlobalSuspended(suspended: boolean): Promise<void>;
  onChanged(listener: (snapshot: ShortcutSnapshot) => void): () => void;
  onSummoned(listener: () => void): () => void;
}

export interface OpcBridge {
  readonly platform: string;
  readonly isElectron: true;
  app: {
    getInfo(): Promise<AppInfo>;
    openExternal(url: string): Promise<{ ok: boolean; error?: string }>;
    openLocalPath(rawPath: string): Promise<LocalPathActionResult>;
    revealLocalPath(rawPath: string): Promise<LocalPathActionResult>;
    getFavicon(rawUrlOrDomain: string): Promise<string | null>;
  };
  window: {
    minimize(): Promise<void>;
    toggleMaximize(): Promise<boolean>;
    close(): Promise<void>;
  };
  network: NetworkBridge;
  assistantTools: AssistantToolsBridge;
  runtime: RuntimeBridge;
  company: CompanyBridge;
  chat: ChatBridge;
  work: WorkBridge;
  models: ModelsBridge;
  speech: SpeechBridge;
  decisions: DecisionsBridge;
  translation: TranslationBridge;
  auth: AuthBridge;
  artifacts: ArtifactsBridge;
  docPreview: DocPreviewBridge;
  chatMedia: ChatMediaBridge;
  workers: WorkersBridge;
  capabilities: CapabilitiesBridge;
  extensions: ExtensionsBridge;
  skills: SkillsBridge;
  skillPacks: SkillPacksBridge;
  facts: FactsBridge;
  memory: MemoryBridge;
  router: RouterBridge;
  channels: ChannelsBridge;
  billing: BillingBridge;
  usage: UsageBridge;
  threads: ThreadsBridge;
  mcp: McpBridge;
  browser: BrowserBridge;
  desktop: DesktopBridge;
  douyin: DouyinBridge;
  buddy: BuddyBridge;
  watchdog: WatchdogBridge;
  observatory: ObservatoryBridge;
  wallpaper: WallpaperBridge;
  notifications: NotificationsBridge;
  updates: UpdatesBridge;
  shortcuts: ShortcutsBridge;
  remote?: RemoteBridge;
  diagnostics: {
    report(): Promise<DiagnosticsReport>;
  };
}

export type BuddyOverlaySize = "sm" | "md" | "lg";
export type BuddyOverlayDock = "floating" | "peek";
export type BuddyPeekSide = "left" | "right";

export interface BuddyAnchorPosition {
  right: number;
  bottom: number;
}

export interface BuddyScreenPosition {
  x: number;
  y: number;
}

export type BuddyOverlayPrefsPatch = Partial<{
  enabled: boolean;
  size: BuddyOverlaySize;
  dock: BuddyOverlayDock;
  peekSide: BuddyPeekSide;
  bubbles: boolean;
  desktopFloat: boolean;
  alwaysOnTop: boolean;
  position: BuddyAnchorPosition | null;
  screenPosition: BuddyScreenPosition | null;
}>;

export type BuddyOverlaySignalPayload =
  | { kind: "typing" }
  | { kind: "file-drag"; active: boolean }
  | { kind: "file-drop" }
  | { kind: "sent" }
  | { kind: "brand-summon" }
  | { kind: "voice"; state: "idle" | "recording" | "transcribing" }
  | { kind: "tts"; speaking: boolean };

export interface BuddyOverlayState {
  enabled: boolean;
  desktopFloat: boolean;
  alwaysOnTop: boolean;
  size: BuddyOverlaySize;
  dock: BuddyOverlayDock;
  peekSide?: BuddyPeekSide;
  bubbles: boolean;
  anchorPosition?: BuddyAnchorPosition | null;
  screenPosition: BuddyScreenPosition | null;
  hidden: boolean;
  isOnChatPage: boolean;
  activity?: AssistantActivity;
  theme: "light" | "dark";
  festivalTheme?: FestivalThemeId;
  locale: string;
}

export interface BuddyBridge {
  getState(): Promise<BuddyOverlayState | null>;
  syncState(state: BuddyOverlayState): Promise<void>;
  emitSignal(signal: BuddyOverlaySignalPayload): Promise<void>;
  setInteractive(interactive: boolean): Promise<void>;
  dragStart(): Promise<void>;
  dragMove(): Promise<void>;
  dragEnd(): Promise<BuddyScreenPosition | null>;
  resetPosition(): Promise<void>;
  updatePrefs(patch: BuddyOverlayPrefsPatch): Promise<void>;
  focusMain(route?: string): Promise<void>;
  onState(listener: (state: BuddyOverlayState) => void): () => void;
  onSignal(listener: (signal: BuddyOverlaySignalPayload) => void): () => void;
  onPrefsPatch(listener: (patch: BuddyOverlayPrefsPatch) => void): () => void;
  onNavigate(listener: (route: string) => void): () => void;
}

export type UsageCapability =
  "chat" | "classifier" | "image" | "video" | "asr" | "tts" | "embedding";
export type UsageStatus =
  "ok" | "error" | "aborted" | "interrupted" | "unknown";
export type UsageBillingUnit =
  "token" | "character" | "second" | "image" | "video" | "megapixel";
export interface UsageFilter {
  startAt: number;
  endAt: number;
  timezone: string;
  capabilities?: UsageCapability[];
  providers?: string[];
  models?: string[];
  origins?: string[];
  workers?: string[];
  statuses?: UsageStatus[];
  costSources?: UsageCostSource[];
  query?: string;
  minTokens?: number;
  maxTokens?: number;
  minCostUsd?: number;
  maxCostUsd?: number;
  minDurationMs?: number;
  maxDurationMs?: number;
  metric?: "cost" | "tokens" | "requests";
  page?: number;
  pageSize?: number;
}
export interface UsageCallView {
  id: string;
  startedAt: number;
  finishedAt: number | null;
  durationMs: number | null;
  employeeId: string | null;
  workerId: string | null;
  workerName: string | null;
  taskId: string | null;
  conversationId: string | null;
  capability: UsageCapability;
  operation: string;
  origin: string;
  providerId: string;
  modelId: string;
  status: UsageStatus;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  reasoningTokens: number | null;
  totalTokens: number;
  tokenSource: string;
  billingUnit: UsageBillingUnit;
  billedQuantity: number;
  providerCostUsd: number | null;
  configuredCostUsd: number | null;
  chargedCostUsd: number | null;
  costSource: UsageCostSource;
  error: string | null;
}
export interface UsageFilterOptions {
  providers: string[];
  models: string[];
  origins: string[];
  workers: { id: string; name: string }[];
}
export interface UsageReport {
  summary: {
    chargedCostUsd: number;
    unpricedCalls: number;
    totalTokens: number;
    inputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
    cacheHitRate: number | null;
    requests: number;
    successRate: number | null;
    images: number;
    asrSeconds: number;
    ttsCharacters: number;
  };
  series: {
    at: number;
    label: string;
    costUsd: number;
    tokens: number;
    requests: number;
    unpricedCalls: number;
  }[];
  breakdown: {
    key: string;
    label: string;
    costUsd: number;
    tokens: number;
    inputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
    cacheHitRate: number | null;
    requests: number;
    unpricedCalls: number;
  }[];
  actors: {
    models: {
      key: string;
      label: string;
      costUsd: number;
      tokens: number;
      inputTokens: number;
      cacheReadTokens: number;
      cacheWriteTokens: number;
      cacheHitRate: number | null;
      requests: number;
      unpricedCalls: number;
    }[];
    modelSeries: {
      at: number;
      label: string;
      models: { key: string; label: string; requests: number }[];
    }[];
    router: { at: number; label: string; costUsd: number; tokens: number }[];
    workers: {
      id: string;
      name: string;
      costUsd: number;
      tokens: number;
      requests: number;
    }[];
    workerSeries: {
      at: number;
      label: string;
      workers: { id: string; name: string; costUsd: number; tokens: number }[];
    }[];
  };
  workerLifecycle: {
    at: number;
    label: string;
    active: number;
    created: number;
    retired: number;
  }[];
  calls: UsageCallView[];
  totalCalls: number;
  page: number;
  pageSize: number;
  options: UsageFilterOptions;
  /** Unfiltered option pool within [startAt, endAt) so multi-select dropdowns retain unselected choices. */
  rangeOptions?: UsageFilterOptions;
  coverage: {
    backfillComplete: boolean;
    backfillFrom: number | null;
    updatedAt: number;
  };
}
export interface UsageBridge {
  report(filter: UsageFilter): Promise<UsageReport>;
  exportCsv(filter: UsageFilter): Promise<boolean>;
  onChanged(listener: () => void): () => void;
}

/**
 * 一个 MCP 服务器在界面上的一行。
 *
 * 形状和主进程的 `McpServerView` 一致，但**故意分开声明**：IPC 是两台机器之间的合同，
 * 让它跟内部类型自动同步，等于让内部改名变成一次静默的协议变更。
 */
export type McpAuthStatus =
  | "signed-in"
  | "signed-out"
  | "needs-reauth"
  | "secret-configured"
  | "secret-missing"
  | "none";

export interface McpOAuthDraft {
  clientId?: string;
  clientSecret?: string;
  callbackPort?: number;
  callbackUrl?: string;
  scope?: string;
  clientName?: string;
  clientRegistration?: "auto" | "dcr" | "cimd";
  authServerMetadataUrl?: string;
}

export interface McpServerView {
  name: string;
  transport: "stdio" | "http";
  target: string;
  enabled: boolean;
  autoApprove: boolean;
  exposure: "deferred" | "direct" | "hidden";
  description?: string;
  connectorId?: string;
  tools?: number;
  resources?: number;
  error?: string;
  /** Legacy OAuth badge (`signed-in` | `signed-out`), kept for compatibility. */
  auth?: "signed-in" | "signed-out";
  /** Rich authentication state across OAuth, encrypted secrets, and public servers. */
  authStatus: McpAuthStatus;
  /** Epoch ms when the stored OAuth access token expires, if reported by the server. */
  authExpiresAt?: number;
  /** Names of encrypted secrets stored in `mcp-secrets.json` (never values). */
  secretKeys?: string[];
  /** Custom HTTP header names configured on this server (never values). */
  headerKeys?: string[];
  /** Custom stdio environment variable names configured on this server (never values). */
  envKeys?: string[];
  /** Whether explicit OAuth client overrides (`oauth` block) are configured. */
  oauthConfigured?: boolean;
}

/** 一份可写回的服务器配置（界面里能编辑的字段）。 */
export interface McpServerDraft {
  name: string;
  transport: "stdio" | "http";
  /** stdio：`npx -y server-fs`；http：URL。按空白切分，所以带空格的路径要写成数组形式。 */
  target: string;
  args?: string[];
  enabled?: boolean;
  autoApprove?: boolean;
  exposure?: "deferred" | "direct" | "hidden";
  description?: string;
  connectorId?: string;
  authMode?: "oauth" | "secret" | "none";
  headers?: Record<string, string>;
  env?: Record<string, string>;
  cwd?: string;
  /** Optional encrypted secrets to store in `mcp-secrets.json` alongside this server. */
  secrets?: Record<string, string>;
  oauth?: McpOAuthDraft;
}

export interface McpConnectPresetInput {
  presetId: string;
  /** Required when the preset uses `auth.kind === 'secret'`. */
  secretValue?: string;
}

export interface McpConnectPresetResult {
  ok: boolean;
  cancelled?: boolean;
  error?: string;
  server?: McpServerView;
  servers: McpServerView[];
  sources: string[];
}

export interface McpImportJsonResult {
  imported: string[];
  skipped: Array<{ name: string; reason: string }>;
  servers: McpServerView[];
  sources: string[];
}

export interface McpToolView {
  name: string;
  title?: string;
  description?: string;
  highImpact: boolean;
  risk: ("destructive" | "openWorld" | "guard")[];
  autoApprove: boolean;
  overridden: boolean;
}

export interface McpApprovalPolicyView {
  server: string;
  autoApprove: boolean;
  overrides: Record<string, boolean>;
}

export interface McpBridge {
  /** 当前生效的服务器清单，以及它读自哪几个文件；`npxAvailable` 指示本机是否有 npx。 */
  list(): Promise<{ servers: McpServerView[]; sources: string[]; npxAvailable?: boolean }>;
  /** 写入或改一台。返回写入后的清单。 */
  save(
    draft: McpServerDraft,
  ): Promise<{ servers: McpServerView[]; sources: string[] }>;
  /** Toggle one server enabled/disabled without losing OAuth grants or secrets. */
  setEnabled(
    name: string,
    enabled: boolean,
  ): Promise<{ servers: McpServerView[]; sources: string[] }>;
  /** Change only one server's approval policy without re-entering its command or URL. */
  setAutoApprove(
    name: string,
    enabled: boolean,
  ): Promise<{ servers: McpServerView[]; sources: string[] }>;
  listTools(name: string): Promise<McpToolView[]>;
  setToolAutoApprove(
    server: string,
    tool: string,
    enabled: boolean | null,
  ): Promise<McpApprovalPolicyView>;
  resetToolApprovals(
    server: string,
    enabled: boolean,
  ): Promise<McpApprovalPolicyView>;
  remove(
    name: string,
  ): Promise<{ servers: McpServerView[]; sources: string[] }>;
  /** 连一次、报工具数。不改配置。 */
  test(name: string): Promise<McpServerView>;
  /**
   * 走一遍 OAuth 登录（会打开浏览器）。
   *
   * 只有 HTTP 服务器需要：stdio 的凭据是它自己的环境变量。登录成功之后连接会重建，
   * 所以下一次干活就带上了——不用重启。
   */
  login(name: string): Promise<{ servers: McpServerView[]; sources: string[] }>;
  /** Abort an in-flight OAuth sign-in waiting for browser callback. */
  cancelLogin(name: string): Promise<{ ok: boolean }>;
  /** Manually complete an in-flight OAuth sign-in by pasting the browser redirect URL. */
  completeLoginWithUrl(name: string, redirectUrl: string): Promise<{ ok: boolean }>;
  logout(
    name: string,
  ): Promise<{ servers: McpServerView[]; sources: string[] }>;
  /** One-click install + authorize (or encrypted secret save) + probe for an official catalog preset. */
  connectPreset(input: McpConnectPresetInput): Promise<McpConnectPresetResult>;
  /** Import standard `{ "mcpServers": { ... } }` JSON into `<userData>/mcp.json`. */
  importJson(rawJson: string): Promise<McpImportJsonResult>;
}

export type BrowserInstallState =
  "uninstalled" | "installing" | "ready" | "disabled" | "error";
export type BrowserMode = "managed" | "attach" | "headless";
export type BrowserAttachMethod = "auto-connect" | "cdp";
export type BrowserInputMode = "human" | "smooth" | "instant";
export interface DetectedBrowser {
  id: "chrome" | "edge" | "brave" | "chromium" | "custom";
  name: string;
  executablePath: string;
}
export interface BrowserConnectionTestResult {
  ok: boolean;
  mode: BrowserMode;
  browserName?: string;
  cdpUrl?: string;
  tabCount?: number;
  message: string;
}
export interface BrowserPreviewResult {
  ok: boolean;
  taskId?: string;
  relPath?: string;
  url?: string;
  error?: string;
}
export interface BrowserStatus {
  installState: BrowserInstallState;
  enabled: boolean;
  mode: BrowserMode;
  detectedBrowsers: DetectedBrowser[];
  activeBrowserName?: string;
  managedRunning: boolean;
  cdpPort?: number;
  version?: string;
  binary?: string;
  healthy: boolean;
  downloadEstimateBytes: number;
  diskUsageBytes?: number;
  error?: string;
  profilePath: string;
}
export type BrowserInstallPhase = "dependencies" | "browser" | "finalizing";
export interface BrowserInstallProgress {
  phase: BrowserInstallPhase;
  percent: number;
  estimated: true;
}
export interface BrowserSettings {
  enabled: boolean;
  mode: BrowserMode;
  executablePath?: string;
  attachMethod: BrowserAttachMethod;
  cdpEndpoint: string;
  pinTab: boolean;
  headed: boolean;
  inputMode: BrowserInputMode;
  allowedDomains: string[];
  blockedDomains: string[];
  allowAllDomains: boolean;
  requireApprovalFor: string[];
  maxOutputBytes: number;
}
export interface BrowserBridge {
  status(): Promise<BrowserStatus>;
  install(): Promise<BrowserStatus>;
  uninstall(
    deleteProfile?: boolean,
    deleteBrowserCache?: boolean,
  ): Promise<BrowserStatus>;
  doctor(): Promise<BrowserStatus>;
  getSettings(): Promise<BrowserSettings>;
  setSettings(patch: Partial<BrowserSettings>): Promise<BrowserSettings>;
  show(taskId: string): Promise<void>;
  hide(taskId?: string): Promise<void>;
  capturePreview(taskId: string, selector?: string): Promise<BrowserPreviewResult>;
  openWindow(url?: string): Promise<{ ok: boolean; error?: string }>;
  testConnection(): Promise<BrowserConnectionTestResult>;
  resetProfile(userId?: string): Promise<void>;
  onChanged(listener: (status: BrowserStatus) => void): () => void;
  onInstallProgress(
    listener: (progress: BrowserInstallProgress | null) => void,
  ): () => void;
}

export type DesktopInstallState =
  | "uninstalled"
  | "installing"
  | "ready"
  | "disabled"
  | "permission-required"
  | "error";
export interface DesktopPermissionStatus {
  accessibility: "granted" | "denied" | "unknown" | "not_required";
  screenRecording: "granted" | "denied" | "unknown" | "not_required";
  automation: "granted" | "denied" | "unknown" | "not_required";
}
export type DesktopControlMode = 'hybrid' | 'background';
export type DesktopApprovalCategory =
  | 'send-message'
  | 'destructive'
  | 'payment'
  | 'quit-app'
  | 'system-settings';
export interface DesktopSettings {
  enabled: boolean;
  controlMode: DesktopControlMode;
  cursorOverlay: boolean;
  blockedApps: string[];
  requireApprovalFor: DesktopApprovalCategory[];
}
export interface DesktopPreviewResult {
  ok: boolean;
  taskId?: string;
  relPath?: string;
  appId?: string;
  error?: string;
}
export interface DesktopStatus {
  installState: DesktopInstallState;
  enabled: boolean;
  version?: string;
  binary?: string;
  runtimeHealthy: boolean;
  healthy: boolean;
  packageBytes?: number;
  diskUsageBytes?: number;
  permissions: DesktopPermissionStatus;
  supportedSurfaces: string[];
  mcpHealthy: boolean;
  mcpToolCount: number;
  mcpError?: string;
  error?: string;
}
export type DesktopInstallPhase =
  "download" | "verify" | "extract" | "activate" | "permissions";
export interface DesktopInstallProgress {
  phase: DesktopInstallPhase;
  /** Overall installation progress; later phases are time-based estimates. */
  percent: number;
  downloadedBytes?: number;
  totalBytes?: number;
}
export interface DesktopAppView {
  name: string;
  process?: string;
  bundleId?: string;
  windows?: number;
  icon?: string;
}
export interface DesktopWindowView {
  id: string;
  title?: string;
  app?: string;
  process?: string;
}
export interface DesktopBridge {
  status(): Promise<DesktopStatus>;
  install(): Promise<DesktopStatus>;
  uninstall(deleteRuntime?: boolean): Promise<DesktopStatus>;
  doctor(): Promise<DesktopStatus>;
  permissions(): Promise<DesktopStatus>;
  permissionsGuide(): Promise<DesktopStatus>;
  getSettings(): Promise<DesktopSettings>;
  setSettings(patch: Partial<DesktopSettings>): Promise<DesktopSettings>;
  listApps(): Promise<DesktopAppView[]>;
  listWindows(): Promise<DesktopWindowView[]>;
  inspect(taskId: string): Promise<unknown>;
  show(taskId: string): Promise<void>;
  hide(taskId?: string): Promise<void>;
  capturePreview(taskId: string, appId?: string): Promise<DesktopPreviewResult>;
  onChanged(listener: (status: DesktopStatus) => void): () => void;
  onInstallProgress(
    listener: (progress: DesktopInstallProgress | null) => void,
  ): () => void;
}

export type DouyinInstallState =
  | "uninstalled"
  | "installing"
  | "ready"
  | "disabled"
  | "error";

export type DouyinAuthState =
  | "unknown"
  | "logged_out"
  | "pending"
  | "authenticated"
  | "error";

export type DouyinInstallPhase =
  | "version"
  | "download"
  | "verify"
  | "extract"
  | "finalizing";

export interface DouyinInstallProgress {
  phase: DouyinInstallPhase;
  percent: number;
  message: string;
  downloadedBytes?: number;
  totalBytes?: number;
}

export interface DouyinSettings {
  enabled: boolean;
  requireApprovalForWrites: boolean;
}

export interface DouyinStatus {
  installState: DouyinInstallState;
  authState: DouyinAuthState;
  enabled: boolean;
  healthy: boolean;
  binary?: string;
  version?: string;
  latestVersion?: string;
  updateAvailable?: boolean;
  configDir: string;
  skillDir: string;
  skillReady: boolean;
  accountLabel?: string;
  diskUsageBytes?: number;
  error?: string;
}

export interface DouyinAuthBeginResult {
  status: "authenticated" | "pending" | "error";
  qrDataUrl?: string;
  verificationUrl?: string;
  expiresAt?: string;
  retryAfterSeconds?: number;
  accountLabel?: string;
  message?: string;
}

export interface DouyinAuthCompleteResult {
  status: "authenticated" | "pending" | "error";
  retryAfterSeconds?: number;
  accountLabel?: string;
  message?: string;
}

export interface DouyinTakeoverPreviewResult {
  ok: boolean;
  taskId?: string;
  relPath?: string;
  verificationUrl?: string;
  expiresAt?: string;
  retryAfterSeconds?: number;
  authenticated?: boolean;
  accountLabel?: string;
  error?: string;
}

export interface DouyinBridge {
  status(): Promise<DouyinStatus>;
  install(): Promise<DouyinStatus>;
  uninstall(deleteConfig?: boolean): Promise<DouyinStatus>;
  checkUpdate(): Promise<DouyinStatus>;
  upgrade(): Promise<DouyinStatus>;
  getSettings(): Promise<DouyinSettings>;
  setSettings(patch: Partial<DouyinSettings>): Promise<DouyinSettings>;
  beginLogin(force?: boolean): Promise<DouyinAuthBeginResult>;
  completeLogin(): Promise<DouyinAuthCompleteResult>;
  refreshTakeoverQr(taskId: string): Promise<DouyinTakeoverPreviewResult>;
  logout(): Promise<DouyinStatus>;
  onChanged(listener: (status: DouyinStatus) => void): () => void;
  onInstallProgress(
    listener: (progress: DouyinInstallProgress | null) => void,
  ): () => void;
}

export interface ThreadsBridge {
  /**
   * 你丢一个目标进来：开一条工作线 + 一条 manual 事件，立刻推一次 Router。
   * 不直接建任务——"这件事值不值得做、该给谁做"仍然是 Router 的决定。
   */
  start(goal: string): Promise<WorkThread>;
  /** 最近的工作线；静默完成的活也在这里，否则你没法确认它真的在干。 */
  list(limit?: number): Promise<WorkThread[]>;
  markRead(reportId: string): Promise<void>;
  /**
   * 在对话报告卡片上做的两个动作：认可（`approve`）或带着意见重做（`rework`）。
   * 这是唯一一处「人判定对不对」的入口——系统自己不宣称验收。
   */
  decide(input: {
    reportId: string;
    threadId: string;
    decision: "approve" | "rework";
    note?: string;
  }): Promise<WorkThread>;
  /**
   * 回答执行体的请示。
   *
   * 返回它去哪了：`live` 插进了正在跑的会话，`next-attempt` 记在那件活上等下一次尝试，
   * `new-task` 是那件活已经收尾、于是开了一件新活带上这个回答。界面上要说清是哪一种
   * ——"我答了，但它没收到"是最糟的一种沉默。
   */
  answer(input: {
    reportId: string;
    text: string;
    /** 审批行才有意义：允不允许。请示行不看它。 */
    allow?: boolean;
    /** 审批放行范围：单次（once）、本任务内（task）、后续自动执行（always）。 */
    scope?: ApprovalPermitScope;
  }): Promise<"live" | "next-attempt" | "new-task">;
  /** 关掉一条工作线（你手动收尾）。 */
  close(threadId: string): Promise<WorkThread>;
}

export type RemoteDeviceTierView = "standard";

export interface RemoteSettingsView {
  enabled: boolean;
  lanPort: number;
  allowLan: boolean;
  customEndpointUrl: string;
  relayUrl: string;
  preventAppSuspension: boolean;
  defaultTier: RemoteDeviceTierView;
}

export interface RemotePairedDeviceView {
  id: string;
  name: string;
  platform: "android";
  signPubB64: string;
  tier: RemoteDeviceTierView;
  createdAt: number;
  lastSeenAt: number | null;
  lastIp: string | null;
  revokedAt: number | null;
  online?: boolean;
}

export interface RemotePairingRequestItem {
  requestId: string;
  sessionId: string;
  deviceId: string;
  deviceName: string;
  platform: "android";
  remoteIp: string;
  requestedAt: number;
  expiresAt: number;
}

export interface RemoteStatusView {
  settings: RemoteSettingsView;
  running: boolean;
  hostId: string;
  hostName: string;
  hostSignPub: string;
  listenPort: number | null;
  lanUrls: string[];
  relayState: "disabled" | "disconnected" | "connecting" | "connected" | "error";
  relayError?: string;
  relayVersion?: string;
  bundledRelayVersion?: string;
  relayUpdateAvailable?: boolean;
  devices: RemotePairedDeviceView[];
  onlineDeviceIds: string[];
  pendingPairings: RemotePairingRequestItem[];
  lastError?: string;
}

export type RelayDeployAuthMode = "password" | "privateKey";

export interface RelayDeployProfileView {
  host: string;
  sshPort: number;
  username: string;
  authMode: RelayDeployAuthMode;
  relayPort: number;
  domain: string;
  restrictToThisHost: boolean;
  hostKeyFingerprint?: string;
  lastDeployedVersion?: string;
  lastDeployedAt?: number;
}

export interface RelayDeployRequest {
  host: string;
  sshPort?: number;
  username: string;
  authMode: RelayDeployAuthMode;
  /** Password used in-memory only; never persisted to disk. */
  password?: string;
  /** PEM/OpenSSH private key text used in-memory only; never persisted. */
  privateKey?: string;
  /** Optional passphrase for encrypted private key; never persisted. */
  passphrase?: string;
  relayPort?: number;
  /** Optional domain for automatic Caddy HTTPS/WSS reverse proxy. */
  domain?: string;
  /** Pin RELAY_ALLOWED_HOST_PUBS to this desktop host's ECDSA P-256 public key (default true). */
  restrictToThisHost?: boolean;
  /** Explicitly trust a changed SSH host key fingerprint after user confirmation. */
  trustChangedHostKey?: boolean;
}

export type RelayDeployStage =
  | "connecting"
  | "checking_env"
  | "installing_node"
  | "uploading_bundle"
  | "configuring_service"
  | "verifying_local"
  | "verifying_external"
  | "done"
  | "error";

export interface RelayDeployProgressEvent {
  stage: RelayDeployStage;
  message: string;
  percent: number;
  detail?: string;
}

export interface RelayDeployResult {
  ok: boolean;
  status: "deployed" | "firewall_blocked" | "host_key_changed" | "error";
  relayUrl?: string;
  version?: string;
  hostKeyFingerprint?: string;
  expectedFingerprint?: string;
  error?: string;
  logs: string[];
}

export interface RelayProbeResult {
  ok: boolean;
  reachable: boolean;
  relayUrl: string;
  version?: string;
  protocolVersion?: number;
  restricted?: boolean;
  latencyMs?: number;
  error?: string;
}

export interface RelayInstallGuideView {
  shellCommand: string;
  dockerComposeYaml: string;
  bundledVersion: string;
  relayPort: number;
}

export interface AndroidApkReleaseInfo {
  available: boolean;
  version?: string;
  fileName?: string;
  size?: number;
  sha256?: string;
  releaseUrl?: string;
  githubDownloadUrl?: string;
  lanDownloadUrl?: string;
  lanDownloadUrls?: string[];
  expiresAt?: number;
  notes?: string;
  publishedAt?: string;
  cached?: boolean;
  error?: string;
}

export interface RemotePairingSessionResult {
  sessionId: string;
  qrUri: string;
  manualCode: string;
  expiresAt: number;
}

export interface RemotePairingCompletion {
  sessionId: string;
  error?: string;
}

export interface RemoteBridge {
  getStatus(): Promise<RemoteStatusView>;
  updateSettings(patch: Partial<RemoteSettingsView>): Promise<RemoteStatusView>;
  createPairingSession(): Promise<RemotePairingSessionResult>;
  approvePairing(requestId: string, tier?: RemoteDeviceTierView): Promise<boolean>;
  rejectPairing(requestId: string): Promise<boolean>;
  setDeviceTier(deviceId: string, tier: RemoteDeviceTierView): Promise<RemotePairedDeviceView>;
  revokeDevice(deviceId: string): Promise<boolean>;
  getRelayDeployProfile(): Promise<RelayDeployProfileView | null>;
  getRelayInstallGuide(options?: { relayPort?: number; domain?: string; mirrorPrefix?: string }): Promise<RelayInstallGuideView>;
  deployRelay(input: RelayDeployRequest): Promise<RelayDeployResult>;
  probeRelay(relayUrl: string): Promise<RelayProbeResult>;
  getAndroidApkInfo(refresh?: boolean): Promise<AndroidApkReleaseInfo>;
  prepareAndroidApkDownload(refresh?: boolean): Promise<AndroidApkReleaseInfo>;
  onChanged(listener: (status: RemoteStatusView) => void): () => void;
  onPairingRequest(listener: (request: RemotePairingRequestItem) => void): () => void;
  onPairingCompleted(listener: (result: RemotePairingCompletion) => void): () => void;
  onRelayDeployProgress(listener: (event: RelayDeployProgressEvent) => void): () => void;
}
