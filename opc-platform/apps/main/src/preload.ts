import {
  IPC,
  type AuthPromptRequest,
  type ChatSnapshot,
  type OpcBridge,
  type ResetChatOptions,
  type ResetChatResult,
  type SendMessageInput,
  type BrowserStatus,
  type BrowserInstallProgress,
  type DocPreviewSource,
  type DesktopStatus,
  type DesktopInstallProgress,
  type DouyinStatus,
  type DouyinInstallProgress,
  type AssistantToolsSettings,
  type AssistantSearchProvider,
  type AssistantSearchTestResult,
  type BuddyOverlayPrefsPatch,
  type BuddyOverlaySignalPayload,
  type BuddyOverlayState,
  type UsageFilter,
  type UsageReport,
  type AndroidApkReleaseInfo,
  type RelayDeployProfileView,
  type RelayDeployProgressEvent,
  type RelayDeployRequest,
  type RelayDeployResult,
  type RelayInstallGuideView,
  type RelayProbeResult,
  type RemoteDeviceTierView,
  type RemotePairedDeviceView,
  type RemotePairingCompletion,
  type RemotePairingRequestItem,
  type RemotePairingSessionResult,
  type RemoteSettingsView,
  type RemoteStatusView,
} from "@opc/shared/ipc";
import type { OcrSettings } from "@opc/shared/ocr";
import type { ShortcutSettingsPatch, ShortcutSnapshot } from "@opc/shared/shortcuts";
import type {
  BundledRuntime,
  CatalogProvider,
  CompanyProfile,
  CompanyProfilePatch,
  BillingSettings,
  BillingSettingsPatch,
  ModelOption,
  CompactionSettings,
  CreateTaskInput,
  ModelDefaults,
  ModelKeyScope,
  ModelRef,
  ModelRole,
  ProviderConfig,
  ProviderDraft,
  ProviderTestResult,
  ProxyConfig,
  ProxyConfigInput,
  ProxyTestResult,
  RuntimeInspection,
  RuntimeKind,
  RuntimeProfileDraft,
  RuntimeSnapshot,
  RuntimeState,
  ShellExecutionSettings,
  ShellExecutionStatus,
  SpeechStreamEvent,
  SpeechStreamStartInput,
  SpeechStreamStartResult,
  SpeechStreamStopResult,
  SpeechSynthesizeInput,
  SpeechSynthesizeResult,
  SpeechTranscribeInput,
  SpeechTranscribeResult,
  DecisionClassifyInput,
  DecisionClassifyResult,
  TranslateStreamEvent,
  TranslateTextInput,
  TranslateTextResult,
  TaskTrace,
  WorkTask,
  WorkerProgressEvent,
  RouterContextStats,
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
  SlackChannelSettingsPatch,
  TelegramChannelSettingsPatch,
  WeComChannelSettingsPatch,
  QQChannelSettingsPatch,
  MilkyChannelSettingsPatch,
  OneBotChannelSettingsPatch,
  GitHubChannelSettingsPatch,
  GitHubRepoListResult,
} from "@opc/shared/domain";
import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from "electron";

/**
 * The only surface the renderer may touch. No Node, no filesystem, no SQLite.
 * Runs in a sandboxed preload, so it must stay CommonJS-compatible.
 */
const bridge: OpcBridge = {
  isElectron: true,
  platform: process.platform,
  app: {
    getInfo: () => ipcRenderer.invoke(IPC.app.getInfo),
    openExternal: (url: string) =>
      ipcRenderer.invoke(IPC.app.openExternal, url),
    openLocalPath: (rawPath: string) =>
      ipcRenderer.invoke(IPC.app.openLocalPath, rawPath),
    revealLocalPath: (rawPath: string) =>
      ipcRenderer.invoke(IPC.app.revealLocalPath, rawPath),
    getFavicon: (rawUrlOrDomain: string) =>
      ipcRenderer.invoke(IPC.app.getFavicon, rawUrlOrDomain),
  },
  window: {
    minimize: () => ipcRenderer.invoke(IPC.window.minimize),
    toggleMaximize: () => ipcRenderer.invoke(IPC.window.toggleMaximize),
    close: () => ipcRenderer.invoke(IPC.window.close),
  },
  network: {
    get: () => ipcRenderer.invoke(IPC.network.get) as Promise<ProxyConfig>,
    update: (input: ProxyConfigInput) =>
      ipcRenderer.invoke(IPC.network.update, input) as Promise<ProxyConfig>,
    test: (input: ProxyConfigInput) =>
      ipcRenderer.invoke(IPC.network.test, input) as Promise<ProxyTestResult>,
    onChanged: (listener: (config: ProxyConfig) => void) => {
      const handler = (_event: IpcRendererEvent, config: ProxyConfig) =>
        listener(config);
      ipcRenderer.on(IPC.network.changedEvent, handler);
      return () => {
        ipcRenderer.off(IPC.network.changedEvent, handler);
      };
    },
  },
  assistantTools: {
    getSettings: () => ipcRenderer.invoke(IPC.assistantTools.getSettings) as Promise<AssistantToolsSettings>,
    updateSettings: (patch: { timezone?: string | null; weatherCity?: string; defaultSearch?: AssistantSearchProvider; enabled?: Partial<Record<AssistantSearchProvider, boolean>>; keys?: Partial<Record<AssistantSearchProvider, string | null>> }) =>
      ipcRenderer.invoke(IPC.assistantTools.updateSettings, patch) as Promise<AssistantToolsSettings>,
    testSearch: (provider: AssistantSearchProvider, apiKey?: string) =>
      ipcRenderer.invoke(IPC.assistantTools.testSearch, provider, apiKey) as Promise<AssistantSearchTestResult>,
  },
  runtime: {
    snapshot: () =>
      ipcRenderer.invoke(IPC.runtime.snapshot) as Promise<RuntimeSnapshot>,
    probe: () =>
      ipcRenderer.invoke(IPC.runtime.probe) as Promise<RuntimeSnapshot>,
    setActive: (kind: RuntimeKind, profileId: string | null) =>
      ipcRenderer.invoke(
        IPC.runtime.setActive,
        kind,
        profileId,
      ) as Promise<RuntimeState>,
    chooseBinary: (kind: RuntimeKind) =>
      ipcRenderer.invoke(IPC.runtime.chooseBinary, kind) as Promise<string>,
    inspect: (kind: RuntimeKind, binary: string) =>
      ipcRenderer.invoke(
        IPC.runtime.inspect,
        kind,
        binary,
      ) as Promise<RuntimeInspection>,
    saveProfile: (draft: RuntimeProfileDraft) =>
      ipcRenderer.invoke(
        IPC.runtime.saveProfile,
        draft,
      ) as Promise<RuntimeState>,
    removeProfile: (profileId: string) =>
      ipcRenderer.invoke(
        IPC.runtime.removeProfile,
        profileId,
      ) as Promise<RuntimeState>,
    bundled: () =>
      ipcRenderer.invoke(IPC.runtime.bundled) as Promise<BundledRuntime[]>,
    ocr: () => ipcRenderer.invoke(IPC.runtime.ocr) as Promise<OcrSettings>,
    setOcr: (next: OcrSettings) =>
      ipcRenderer.invoke(IPC.runtime.setOcr, next) as Promise<OcrSettings>,
    shellExecution: () =>
      ipcRenderer.invoke(IPC.runtime.shellExecution) as Promise<ShellExecutionStatus>,
    setShellExecution: (next: ShellExecutionSettings) =>
      ipcRenderer.invoke(IPC.runtime.setShellExecution, next) as Promise<ShellExecutionStatus>,
  },
  company: {
    get: () => ipcRenderer.invoke(IPC.company.get) as Promise<CompanyProfile>,
    update: (patch: CompanyProfilePatch) =>
      ipcRenderer.invoke(IPC.company.update, patch) as Promise<CompanyProfile>,
    onChanged: (listener: (profile: CompanyProfile) => void) => {
      const handler = (_event: IpcRendererEvent, profile: CompanyProfile) =>
        listener(profile);
      ipcRenderer.on(IPC.company.changedEvent, handler);
      return () => {
        ipcRenderer.off(IPC.company.changedEvent, handler);
      };
    },
  },
  chat: {
    getSnapshot: () =>
      ipcRenderer.invoke(IPC.chat.getSnapshot) as Promise<ChatSnapshot>,
    loadOlderMessages: (conversationId: string, beforeMessageId: string) =>
      ipcRenderer.invoke(IPC.chat.loadOlderMessages, conversationId, beforeMessageId),
    searchMessages: (input) => ipcRenderer.invoke(IPC.chat.searchMessages, input),
    sendMessage: (input: SendMessageInput) =>
      ipcRenderer.invoke(IPC.chat.sendMessage, input),
    chooseAttachments: () => ipcRenderer.invoke(IPC.chat.chooseAttachments),
    resolveDroppedFiles: (files: File[]) => {
      const paths = files
        .map((file) => {
          try {
            return webUtils.getPathForFile(file);
          } catch {
            return (file as File & { path?: string }).path ?? '';
          }
        })
        .filter((value) => typeof value === 'string' && value.length > 0);
      return ipcRenderer.invoke(IPC.chat.registerDroppedAttachments, paths);
    },
    materializeClipboardAttachment: (input: { name: string; mimeType?: string; bytes: ArrayBuffer }) =>
      ipcRenderer.invoke(IPC.chat.materializeClipboardAttachment, input),
    markRead: (conversationId: string) =>
      ipcRenderer.invoke(IPC.chat.markRead, conversationId),
    ensureAssistant: () =>
      ipcRenderer.invoke(IPC.chat.ensureAssistant) as Promise<string>,
    archive: (conversationId: string) =>
      ipcRenderer.invoke(IPC.chat.archive, conversationId) as Promise<{
        archived: boolean;
        written: number;
      }>,
    restore: (conversationId: string) =>
      ipcRenderer.invoke(IPC.chat.restore, conversationId) as Promise<void>,
    interrupt: (reason?: string) =>
      ipcRenderer.invoke(IPC.chat.interrupt, reason) as Promise<{ ok: boolean; abortedThreads: number }>,
    getContextStats: () =>
      ipcRenderer.invoke(IPC.chat.getContextStats) as Promise<RouterContextStats>,
    compactContext: () =>
      ipcRenderer.invoke(IPC.chat.compactContext) as Promise<{ ok: boolean; reason?: string }>,
    resetContext: (options?: ResetChatOptions | string) =>
      ipcRenderer.invoke(IPC.chat.resetContext, options) as Promise<ResetChatResult>,
    onSnapshot: (listener: (snapshot: ChatSnapshot) => void) => {
      const handler = (_event: IpcRendererEvent, snapshot: ChatSnapshot) =>
        listener(snapshot);
      ipcRenderer.on(IPC.chat.snapshotEvent, handler);
      return () => {
        ipcRenderer.off(IPC.chat.snapshotEvent, handler);
      };
    },
  },
  mcp: {
    list: () => ipcRenderer.invoke(IPC.mcp.list),
    save: (draft: unknown) => ipcRenderer.invoke(IPC.mcp.save, draft),
    setEnabled: (name: string, enabled: boolean) =>
      ipcRenderer.invoke(IPC.mcp.setEnabled, { name, enabled }),
    setAutoApprove: (name: string, enabled: boolean) =>
      ipcRenderer.invoke(IPC.mcp.setAutoApprove, { name, enabled }),
    listTools: (name: string) => ipcRenderer.invoke(IPC.mcp.listTools, name),
    setToolAutoApprove: (server: string, tool: string, enabled: boolean | null) =>
      ipcRenderer.invoke(IPC.mcp.setToolAutoApprove, { server, tool, enabled }),
    resetToolApprovals: (server: string, enabled: boolean) =>
      ipcRenderer.invoke(IPC.mcp.resetToolApprovals, { server, enabled }),
    remove: (name: string) => ipcRenderer.invoke(IPC.mcp.remove, name),
    test: (name: string) => ipcRenderer.invoke(IPC.mcp.test, name),
    login: (name: string) => ipcRenderer.invoke(IPC.mcp.login, name),
    cancelLogin: (name: string) => ipcRenderer.invoke(IPC.mcp.cancelLogin, name),
    completeLoginWithUrl: (name: string, redirectUrl: string) =>
      ipcRenderer.invoke(IPC.mcp.completeLoginWithUrl, { name, redirectUrl }),
    logout: (name: string) => ipcRenderer.invoke(IPC.mcp.logout, name),
    connectPreset: (input: unknown) => ipcRenderer.invoke(IPC.mcp.connectPreset, input),
    importJson: (rawJson: string) => ipcRenderer.invoke(IPC.mcp.importJson, rawJson),
  },
  browser: {
    status: () => ipcRenderer.invoke(IPC.browser.status),
    install: () => ipcRenderer.invoke(IPC.browser.install),
    uninstall: (deleteProfile?: boolean, deleteBrowserCache?: boolean) => ipcRenderer.invoke(IPC.browser.uninstall, { deleteProfile: deleteProfile === true, deleteBrowserCache: deleteBrowserCache === true }),
    doctor: () => ipcRenderer.invoke(IPC.browser.doctor),
    getSettings: () => ipcRenderer.invoke(IPC.browser.getSettings),
    setSettings: (patch: unknown) => ipcRenderer.invoke(IPC.browser.setSettings, patch),
    show: (taskId: string) => ipcRenderer.invoke(IPC.browser.show, taskId),
    hide: (taskId?: string) => ipcRenderer.invoke(IPC.browser.hide, taskId),
    capturePreview: (taskId: string, selector?: string) =>
      ipcRenderer.invoke(IPC.browser.capturePreview, {
        taskId,
        ...(selector ? { selector } : {}),
      }),
    openWindow: (url?: string) => ipcRenderer.invoke(IPC.browser.openWindow, url),
    testConnection: () => ipcRenderer.invoke(IPC.browser.testConnection),
    resetProfile: (userId?: string) => ipcRenderer.invoke(IPC.browser.resetProfile, userId),
    onChanged: (listener: (status: BrowserStatus) => void) => {
      const handler = (_event: IpcRendererEvent, status: BrowserStatus) => listener(status);
      ipcRenderer.on(IPC.browser.changedEvent, handler);
      return () => ipcRenderer.off(IPC.browser.changedEvent, handler);
    },
    onInstallProgress: (listener: (progress: BrowserInstallProgress | null) => void) => {
      const handler = (_event: IpcRendererEvent, progress: BrowserInstallProgress | null) => listener(progress);
      ipcRenderer.on(IPC.browser.installProgressEvent, handler);
      return () => ipcRenderer.off(IPC.browser.installProgressEvent, handler);
    },
  },
  desktop: {
    status: () => ipcRenderer.invoke(IPC.desktop.status) as Promise<DesktopStatus>,
    install: () => ipcRenderer.invoke(IPC.desktop.install) as Promise<DesktopStatus>,
    uninstall: (deleteRuntime?: boolean) => ipcRenderer.invoke(IPC.desktop.uninstall, deleteRuntime !== false) as Promise<DesktopStatus>,
    doctor: () => ipcRenderer.invoke(IPC.desktop.doctor) as Promise<DesktopStatus>,
    permissions: () => ipcRenderer.invoke(IPC.desktop.permissions) as Promise<DesktopStatus>,
    permissionsGuide: () => ipcRenderer.invoke(IPC.desktop.permissionsGuide) as Promise<DesktopStatus>,
    getSettings: () => ipcRenderer.invoke(IPC.desktop.getSettings),
    setSettings: (patch: unknown) => ipcRenderer.invoke(IPC.desktop.setSettings, patch),
    listApps: () => ipcRenderer.invoke(IPC.desktop.listApps),
    listWindows: () => ipcRenderer.invoke(IPC.desktop.listWindows),
    inspect: (taskId: string) => ipcRenderer.invoke(IPC.desktop.inspect, taskId),
    show: (taskId: string) => ipcRenderer.invoke(IPC.desktop.show, taskId),
    hide: (taskId?: string) => ipcRenderer.invoke(IPC.desktop.hide, taskId),
    capturePreview: (taskId: string, appId?: string) =>
      ipcRenderer.invoke(IPC.desktop.capturePreview, {
        taskId,
        ...(appId ? { appId } : {}),
      }),
    onChanged: (listener: (status: DesktopStatus) => void) => {
      const handler = (_event: IpcRendererEvent, status: DesktopStatus) => listener(status);
      ipcRenderer.on(IPC.desktop.changedEvent, handler);
      return () => ipcRenderer.off(IPC.desktop.changedEvent, handler);
    },
    onInstallProgress: (listener: (progress: DesktopInstallProgress | null) => void) => {
      const handler = (_event: IpcRendererEvent, progress: DesktopInstallProgress | null) => listener(progress);
      ipcRenderer.on(IPC.desktop.installProgressEvent, handler);
      return () => ipcRenderer.off(IPC.desktop.installProgressEvent, handler);
    },
  },
  douyin: {
    status: () => ipcRenderer.invoke(IPC.douyin.status) as Promise<DouyinStatus>,
    install: () => ipcRenderer.invoke(IPC.douyin.install) as Promise<DouyinStatus>,
    uninstall: (deleteConfig?: boolean) =>
      ipcRenderer.invoke(IPC.douyin.uninstall, deleteConfig === true) as Promise<DouyinStatus>,
    checkUpdate: () => ipcRenderer.invoke(IPC.douyin.checkUpdate) as Promise<DouyinStatus>,
    upgrade: () => ipcRenderer.invoke(IPC.douyin.upgrade) as Promise<DouyinStatus>,
    getSettings: () => ipcRenderer.invoke(IPC.douyin.getSettings),
    setSettings: (patch: unknown) => ipcRenderer.invoke(IPC.douyin.setSettings, patch),
    beginLogin: (force?: boolean) => ipcRenderer.invoke(IPC.douyin.beginLogin, force === true),
    completeLogin: () => ipcRenderer.invoke(IPC.douyin.completeLogin),
    refreshTakeoverQr: (taskId: string) => ipcRenderer.invoke(IPC.douyin.refreshTakeoverQr, taskId),
    logout: () => ipcRenderer.invoke(IPC.douyin.logout) as Promise<DouyinStatus>,
    onChanged: (listener: (status: DouyinStatus) => void) => {
      const handler = (_event: IpcRendererEvent, status: DouyinStatus) => listener(status);
      ipcRenderer.on(IPC.douyin.changedEvent, handler);
      return () => ipcRenderer.off(IPC.douyin.changedEvent, handler);
    },
    onInstallProgress: (listener: (progress: DouyinInstallProgress | null) => void) => {
      const handler = (_event: IpcRendererEvent, progress: DouyinInstallProgress | null) => listener(progress);
      ipcRenderer.on(IPC.douyin.installProgressEvent, handler);
      return () => ipcRenderer.off(IPC.douyin.installProgressEvent, handler);
    },
  },
  threads: {
    start: (goal: string) => ipcRenderer.invoke(IPC.threads.start, goal),
    list: (limit?: number) => ipcRenderer.invoke(IPC.threads.list, limit),
    markRead: (reportId: string) =>
      ipcRenderer.invoke(IPC.threads.markRead, reportId),
    decide: (input: unknown) => ipcRenderer.invoke(IPC.threads.decide, input),
    answer: (input: unknown) => ipcRenderer.invoke(IPC.threads.answer, input),
    close: (threadId: string) =>
      ipcRenderer.invoke(IPC.threads.close, threadId),
  },
  billing: {
    get: () => ipcRenderer.invoke(IPC.billing.get) as Promise<BillingSettings>,
    update: (patch: BillingSettingsPatch) =>
      ipcRenderer.invoke(IPC.billing.update, patch) as Promise<BillingSettings>,
    onChanged: (listener: (settings: BillingSettings) => void) => {
      const handler = (_event: IpcRendererEvent, settings: BillingSettings) =>
        listener(settings);
      ipcRenderer.on(IPC.billing.changedEvent, handler);
      return () => {
        ipcRenderer.off(IPC.billing.changedEvent, handler);
      };
    },
  },
  usage: {
    report: (filter: UsageFilter) => ipcRenderer.invoke(IPC.usage.report, filter) as Promise<UsageReport>,
    exportCsv: (filter: UsageFilter) => ipcRenderer.invoke(IPC.usage.exportCsv, filter) as Promise<boolean>,
    onChanged: (listener: () => void) => {
      const handler = () => listener();
      ipcRenderer.on(IPC.usage.changedEvent, handler);
      return () => ipcRenderer.off(IPC.usage.changedEvent, handler);
    },
  },
  memory: {
    listDocs: () => ipcRenderer.invoke(IPC.memory.listDocs),
    readDoc: (relPath: string) => ipcRenderer.invoke(IPC.memory.readDoc, relPath),
    writeDoc: (relPath: string, content: string) =>
      ipcRenderer.invoke(IPC.memory.writeDoc, relPath, content),
    deleteDoc: (relPath: string) =>
      ipcRenderer.invoke(IPC.memory.deleteDoc, relPath),
    search: (query: string, limit?: number, includeArchive?: boolean) =>
      ipcRenderer.invoke(IPC.memory.search, query, limit, includeArchive),
    reflectNow: () => ipcRenderer.invoke(IPC.memory.reflectNow),
    listSnapshots: () => ipcRenderer.invoke(IPC.memory.listSnapshots),
    rollbackSnapshot: (snapshotId: string) =>
      ipcRenderer.invoke(IPC.memory.rollbackSnapshot, snapshotId),
    restoreArchive: (relPath: string) =>
      ipcRenderer.invoke(IPC.memory.restoreArchive, relPath),
    openFolder: () => ipcRenderer.invoke(IPC.memory.openFolder),
    status: () => ipcRenderer.invoke(IPC.memory.status),
  },
  facts: {
    list: (filter?: { threadId?: string }) =>
      ipcRenderer.invoke(IPC.facts.list, filter),
    write: (input: unknown) => ipcRenderer.invoke(IPC.facts.write, input),
    remove: (id: string) => ipcRenderer.invoke(IPC.facts.remove, id),
  },
  router: {
    getTriage: () => ipcRenderer.invoke(IPC.router.getTriage),
    setTriage: (patch: unknown) =>
      ipcRenderer.invoke(IPC.router.setTriage, patch),
    listSchedules: () => ipcRenderer.invoke(IPC.router.listSchedules),
    createSchedule: (draft: unknown) => ipcRenderer.invoke(IPC.router.createSchedule, draft),
    updateSchedule: (id: string, patch: unknown) => ipcRenderer.invoke(IPC.router.updateSchedule, id, patch),
    cancelSchedule: (id: string) => ipcRenderer.invoke(IPC.router.cancelSchedule, id),
    listScheduleOccurrences: (id: string) => ipcRenderer.invoke(IPC.router.listScheduleOccurrences, id),
    onScheduleChanged: (listener: () => void) => {
      const handler = () => listener();
      ipcRenderer.on(IPC.router.scheduleChangedEvent, handler);
      return () => ipcRenderer.removeListener(IPC.router.scheduleChangedEvent, handler);
    },
    listRealtimeFlows: () => ipcRenderer.invoke(IPC.router.listRealtimeFlows),
    createRealtimeFlow: (draft: unknown) =>
      ipcRenderer.invoke(IPC.router.createRealtimeFlow, draft),
    updateRealtimeFlow: (id: string, patch: unknown) =>
      ipcRenderer.invoke(IPC.router.updateRealtimeFlow, id, patch),
    pauseRealtimeFlow: (id: string) =>
      ipcRenderer.invoke(IPC.router.pauseRealtimeFlow, id),
    deleteRealtimeFlow: (id: string) =>
      ipcRenderer.invoke(IPC.router.deleteRealtimeFlow, id),
    testRealtimeFlow: (spec: unknown) =>
      ipcRenderer.invoke(IPC.router.testRealtimeFlow, spec),
    listRealtimeFlowTriggers: (id: string, limit?: number) =>
      ipcRenderer.invoke(IPC.router.listRealtimeFlowTriggers, id, limit),
    listRealtimeFlowChecks: (id: string, limit?: number) =>
      ipcRenderer.invoke(IPC.router.listRealtimeFlowChecks, id, limit),
    getRealtimeWebhookBaseUrl: () =>
      ipcRenderer.invoke(IPC.router.getRealtimeWebhookBaseUrl),
    onRealtimeFlowChanged: (listener: () => void) => {
      const handler = () => listener();
      ipcRenderer.on(IPC.router.realtimeFlowChangedEvent, handler);
      return () => ipcRenderer.removeListener(IPC.router.realtimeFlowChangedEvent, handler);
    },
  },
  watchdog: {
    incidents: () => ipcRenderer.invoke(IPC.watchdog.incidents),
    actions: () => ipcRenderer.invoke(IPC.watchdog.actions),
    ask: (question: string) => ipcRenderer.invoke(IPC.watchdog.ask, question),
    getPolicy: () => ipcRenderer.invoke(IPC.watchdog.getPolicy),
    savePolicy: (patch: unknown) =>
      ipcRenderer.invoke(IPC.watchdog.savePolicy, patch),
    getModel: () => ipcRenderer.invoke(IPC.watchdog.getModel),
    setModel: (ref: unknown) => ipcRenderer.invoke(IPC.watchdog.setModel, ref),
  },
  channels: {
    list: () => ipcRenderer.invoke(IPC.channels.list) as Promise<ChannelView[]>,
    updateFeishu: (patch: FeishuChannelSettingsPatch) =>
      ipcRenderer.invoke(IPC.channels.updateFeishu, patch) as Promise<ChannelView[]>,
    updateDingTalk: (patch: DingTalkChannelSettingsPatch) =>
      ipcRenderer.invoke(IPC.channels.updateDingTalk, patch) as Promise<ChannelView[]>,
    updateSlack: (patch: SlackChannelSettingsPatch) =>
      ipcRenderer.invoke(IPC.channels.updateSlack, patch) as Promise<ChannelView[]>,
    updateWeCom: (patch: WeComChannelSettingsPatch) =>
      ipcRenderer.invoke(IPC.channels.updateWeCom, patch) as Promise<ChannelView[]>,
    updateTelegram: (patch: TelegramChannelSettingsPatch) =>
      ipcRenderer.invoke(IPC.channels.updateTelegram, patch) as Promise<ChannelView[]>,
    updateQQ: (patch: QQChannelSettingsPatch) =>
      ipcRenderer.invoke(IPC.channels.updateQQ, patch) as Promise<ChannelView[]>,
    updateMilky: (patch: MilkyChannelSettingsPatch) =>
      ipcRenderer.invoke(IPC.channels.updateMilky, patch) as Promise<ChannelView[]>,
    updateOneBot: (patch: OneBotChannelSettingsPatch) =>
      ipcRenderer.invoke(IPC.channels.updateOneBot, patch) as Promise<ChannelView[]>,
    updateGitHub: (patch: GitHubChannelSettingsPatch) =>
      ipcRenderer.invoke(IPC.channels.updateGitHub, patch) as Promise<ChannelView[]>,
    testConnection: (
      channelId: string,
      draft?: ChannelTestDraft,
    ) =>
      ipcRenderer.invoke(
        IPC.channels.testConnection,
        channelId,
        draft,
      ) as Promise<ChannelConnectionTestResult>,
    listGitHubRepos: (
      draft?: Pick<ChannelTestDraft, "token" | "apiBaseUrl">,
    ) =>
      ipcRenderer.invoke(
        IPC.channels.listGitHubRepos,
        draft,
      ) as Promise<GitHubRepoListResult>,
    reconnect: (channelId: string) =>
      ipcRenderer.invoke(IPC.channels.reconnect, channelId) as Promise<ChannelView[]>,
    approvePairing: (requestId: string) =>
      ipcRenderer.invoke(IPC.channels.approvePairing, requestId) as Promise<ChannelView[]>,
    rejectPairing: (requestId: string) =>
      ipcRenderer.invoke(IPC.channels.rejectPairing, requestId) as Promise<ChannelView[]>,
    removeAllowlistEntry: (channelId: string, kind: "dm" | "group", entryId: string) =>
      ipcRenderer.invoke(
        IPC.channels.removeAllowlistEntry,
        channelId,
        kind,
        entryId,
      ) as Promise<ChannelView[]>,
    forgetTarget: (channelId: string, address: string) =>
      ipcRenderer.invoke(IPC.channels.forgetTarget, channelId, address) as Promise<
        ChannelView[]
      >,
    onChanged: (listener: (channels: ChannelView[]) => void) => {
      const handler = (_event: IpcRendererEvent, payload: ChannelView[]) =>
        listener(payload);
      ipcRenderer.on(IPC.channels.changedEvent, handler);
      return () => {
        ipcRenderer.off(IPC.channels.changedEvent, handler);
      };
    },
  },
  workers: {
    list: () => ipcRenderer.invoke(IPC.workers.list),
  },
  artifacts: {
    read: (taskId: string, relPath: string) =>
      ipcRenderer.invoke(IPC.artifacts.read, taskId, relPath),
    saveAs: (taskId: string, relPath: string) =>
      ipcRenderer.invoke(IPC.artifacts.saveAs, taskId, relPath),
    delete: (taskId: string, relPath: string) =>
      ipcRenderer.invoke(IPC.artifacts.delete, taskId, relPath),
    deleteBatch: (items: ReadonlyArray<{ taskId: string; relPath: string }>) =>
      ipcRenderer.invoke(IPC.artifacts.deleteBatch, items),
  },
  docPreview: {
    openSession: (source: DocPreviewSource) =>
      ipcRenderer.invoke(IPC.docPreview.openSession, source),
    closeSession: (sessionId: string) =>
      ipcRenderer.invoke(IPC.docPreview.closeSession, sessionId),
    readSpreadsheetPage: (input: {
      sessionId: string;
      sheetIndex?: number;
      offset?: number;
      limit?: number;
    }) => ipcRenderer.invoke(IPC.docPreview.readSpreadsheetPage, input),
    openExternal: (source: DocPreviewSource) =>
      ipcRenderer.invoke(IPC.docPreview.openExternal, source),
    saveAs: (source: DocPreviewSource) =>
      ipcRenderer.invoke(IPC.docPreview.saveAs, source),
  },
  chatMedia: {
    register: (input: unknown) => ipcRenderer.invoke(IPC.chatMedia.register, input),
  },
  auth: {
    login: (providerId: string, type: "oauth" | "apiKey") =>
      ipcRenderer.invoke(IPC.auth.login, providerId, type),
    cancel: (providerId: string) =>
      ipcRenderer.invoke(IPC.auth.cancel, providerId),
    logout: (providerId: string) =>
      ipcRenderer.invoke(IPC.auth.logout, providerId),
    status: () => ipcRenderer.invoke(IPC.auth.status),
    answer: (promptId: string, value: string | null) =>
      ipcRenderer.invoke(IPC.auth.answer, promptId, value),
    onPrompt: (listener: (request: AuthPromptRequest) => void) => {
      const handler = (_event: IpcRendererEvent, request: AuthPromptRequest) =>
        listener(request);
      ipcRenderer.on(IPC.auth.promptEvent, handler);
      return () => {
        ipcRenderer.off(IPC.auth.promptEvent, handler);
      };
    },
    onPromptDismiss: (listener: (promptId: string) => void) => {
      const handler = (_event: IpcRendererEvent, promptId: string) =>
        listener(promptId);
      ipcRenderer.on(IPC.auth.promptDismissEvent, handler);
      return () => {
        ipcRenderer.off(IPC.auth.promptDismissEvent, handler);
      };
    },
    onNotify: (
      listener: (event: { providerId?: string; text: string; url?: string }) => void,
    ) => {
      const handler = (
        _event: IpcRendererEvent,
        payload: { providerId?: string; text: string; url?: string },
      ) => listener(payload);
      ipcRenderer.on(IPC.auth.notifyEvent, handler);
      return () => {
        ipcRenderer.off(IPC.auth.notifyEvent, handler);
      };
    },
  },
  models: {
    list: () =>
      ipcRenderer.invoke(IPC.models.list) as Promise<ProviderConfig[]>,
    getCatalog: () =>
      ipcRenderer.invoke(IPC.models.getCatalog) as Promise<CatalogProvider[]>,
    saveProvider: (draft: ProviderDraft) =>
      ipcRenderer.invoke(IPC.models.saveProvider, draft),
    removeProvider: (providerId: string) =>
      ipcRenderer.invoke(IPC.models.removeProvider, providerId),
    setKey: (providerId: string, apiKey: string, scope?: ModelKeyScope) =>
      ipcRenderer.invoke(IPC.models.setKey, providerId, apiKey, scope),
    getKey: (providerId: string, scope?: ModelKeyScope) =>
      ipcRenderer.invoke(IPC.models.getKey, providerId, scope),
    test: (providerId: string, scope?: ModelKeyScope) =>
      ipcRenderer.invoke(
        IPC.models.test,
        providerId,
        scope,
      ) as Promise<ProviderTestResult>,
    refreshModels: (providerId: string, scope?: 'llm' | 'video') =>
      ipcRenderer.invoke(IPC.models.refreshModels, providerId, scope),
    addModel: (providerId: string, input: unknown) =>
      ipcRenderer.invoke(IPC.models.addModel, providerId, input),
    supportsOauth: (providerId: string) =>
      ipcRenderer.invoke(
        IPC.models.supportsOauth,
        providerId,
      ) as Promise<boolean>,
    getDefaults: () =>
      ipcRenderer.invoke(IPC.models.getDefaults) as Promise<ModelDefaults>,
    setDefault: (role: ModelRole, ref: ModelRef | null) =>
      ipcRenderer.invoke(IPC.models.setDefault, role, ref),
    importFromPi: () => ipcRenderer.invoke(IPC.models.importFromPi),
    getCompaction: () =>
      ipcRenderer.invoke(
        IPC.models.getCompaction,
      ) as Promise<CompactionSettings>,
    setCompaction: (next: CompactionSettings) =>
      ipcRenderer.invoke(IPC.models.setCompaction, next),
    setModelContext: (
      providerId: string,
      modelId: string,
      contextWindow: number,
    ) =>
      ipcRenderer.invoke(
        IPC.models.setModelContext,
        providerId,
        modelId,
        contextWindow,
      ),
    setModels: (providerId: string, models: ModelOption[]) =>
      ipcRenderer.invoke(IPC.models.setModels, providerId, models),
    setModelApi: (providerId: string, modelId: string, api: string) =>
      ipcRenderer.invoke(IPC.models.setModelApi, providerId, modelId, api),
    setModelPricing: (
      providerId: string,
      modelId: string,
      price: {
        input: number;
        output: number;
        cacheRead: number;
        cacheWrite: number;
      },
    ) =>
      ipcRenderer.invoke(
        IPC.models.setModelPricing,
        providerId,
        modelId,
        price,
      ),
    applyBuiltinPricing: (providerId: string) =>
      ipcRenderer.invoke(IPC.models.applyBuiltinPricing, providerId),
    getThinking: () =>
      ipcRenderer.invoke(IPC.models.getThinking) as Promise<string>,
    setThinking: (level: string | null) =>
      ipcRenderer.invoke(IPC.models.setThinking, level),
    getRouterThinking: () =>
      ipcRenderer.invoke(IPC.models.getRouterThinking) as Promise<string>,
    setRouterThinking: (level: string | null) =>
      ipcRenderer.invoke(
        IPC.models.setRouterThinking,
        level,
      ) as Promise<string>,
  },
  speech: {
    transcribe: (input: SpeechTranscribeInput) =>
      ipcRenderer.invoke(
        IPC.speech.transcribe,
        input,
      ) as Promise<SpeechTranscribeResult>,
    synthesize: (input: SpeechSynthesizeInput) =>
      ipcRenderer.invoke(
        IPC.speech.synthesize,
        input,
      ) as Promise<SpeechSynthesizeResult>,
    startStream: (input?: SpeechStreamStartInput) =>
      ipcRenderer.invoke(
        IPC.speech.startStream,
        input ?? {},
      ) as Promise<SpeechStreamStartResult>,
    pushAudio: (sessionId: string, pcm16: Uint8Array) => {
      ipcRenderer.send(IPC.speech.pushAudio, { sessionId, pcm16 });
    },
    stopStream: (sessionId: string) =>
      ipcRenderer.invoke(
        IPC.speech.stopStream,
        sessionId,
      ) as Promise<SpeechStreamStopResult>,
    cancelStream: (sessionId: string) =>
      ipcRenderer.invoke(IPC.speech.cancelStream, sessionId) as Promise<void>,
    onStreamEvent: (listener: (event: SpeechStreamEvent) => void) => {
      const handler = (_event: IpcRendererEvent, payload: SpeechStreamEvent) =>
        listener(payload);
      ipcRenderer.on(IPC.speech.streamEvent, handler);
      return () => {
        ipcRenderer.off(IPC.speech.streamEvent, handler);
      };
    },
  },
  decisions: {
    classify: (input: DecisionClassifyInput) =>
      ipcRenderer.invoke(
        IPC.decisions.classify,
        input,
      ) as Promise<DecisionClassifyResult>,
  },
  translation: {
    translate: (input: TranslateTextInput) =>
      ipcRenderer.invoke(
        IPC.translation.translate,
        input,
      ) as Promise<TranslateTextResult>,
    cancel: (requestId: string) =>
      ipcRenderer.invoke(IPC.translation.cancel, requestId) as Promise<void>,
    onStreamEvent: (listener: (event: TranslateStreamEvent) => void) => {
      const handler = (_event: IpcRendererEvent, payload: TranslateStreamEvent) =>
        listener(payload);
      ipcRenderer.on(IPC.translation.streamEvent, handler);
      return () => {
        ipcRenderer.off(IPC.translation.streamEvent, handler);
      };
    },
  },
  work: {
    listTasks: (limit?: number) =>
      ipcRenderer.invoke(IPC.work.listTasks, limit) as Promise<WorkTask[]>,
    createTask: (input: CreateTaskInput) =>
      ipcRenderer.invoke(IPC.work.createTask, input),
    runTask: (taskId: string) => ipcRenderer.invoke(IPC.work.runTask, taskId),
    userDecision: (
      taskId: string,
      decision: "approve" | "reject",
      reason?: string,
    ) =>
      ipcRenderer.invoke(
        IPC.work.userDecision,
        taskId,
        decision,
        reason,
      ) as Promise<WorkTask>,
    setIssueMeta: (taskId: string, patch: unknown) =>
      ipcRenderer.invoke(
        IPC.work.setIssueMeta,
        taskId,
        patch,
      ) as Promise<WorkTask>,
    linkTasks: (
      fromId: string,
      toId: string,
      type?: "blocks" | "duplicates" | "relates",
    ) =>
      ipcRenderer.invoke(
        IPC.work.linkTasks,
        fromId,
        toId,
        type,
      ) as Promise<WorkTask>,
    subtasks: (taskId: string) =>
      ipcRenderer.invoke(IPC.work.subtasks, taskId) as Promise<WorkTask[]>,
    trace: (taskId: string, limit?: number) =>
      ipcRenderer.invoke(IPC.work.trace, taskId, limit) as Promise<TaskTrace[]>,
    onTaskChanged: (listener: (task: WorkTask) => void) => {
      const handler = (_event: IpcRendererEvent, task: WorkTask) =>
        listener(task);
      ipcRenderer.on(IPC.work.taskEvent, handler);
      return () => {
        ipcRenderer.off(IPC.work.taskEvent, handler);
      };
    },
    abortThread: (threadId: string, reason?: string) =>
      ipcRenderer.invoke(IPC.work.abortThread, threadId, reason) as Promise<{
        ok: boolean;
        abortedTasks?: number;
        reason?: string;
      }>,
    onProgress: (listener: (event: WorkerProgressEvent) => void) => {
      const handler = (_event: IpcRendererEvent, progress: WorkerProgressEvent) =>
        listener(progress);
      ipcRenderer.on(IPC.work.progressEvent, handler);
      return () => {
        ipcRenderer.off(IPC.work.progressEvent, handler);
      };
    },
  },
  capabilities: {
    list: () => ipcRenderer.invoke(IPC.capabilities.list),
  },
  extensions: {
    list: () => ipcRenderer.invoke(IPC.extensions.list),
    setEnabled: (id: string, enabled: boolean, trusted?: boolean) =>
      ipcRenderer.invoke(IPC.extensions.setEnabled, id, enabled, trusted),
  },
  skills: {
    list: () => ipcRenderer.invoke(IPC.skills.list),
    setEnabled: (id: string, enabled: boolean) =>
      ipcRenderer.invoke(IPC.skills.setEnabled, id, enabled),
    onChanged: (listener) => {
      const handler = (_event: IpcRendererEvent, catalog: Parameters<typeof listener>[0]) => listener(catalog);
      ipcRenderer.on(IPC.skills.changedEvent, handler);
      return () => {
        ipcRenderer.off(IPC.skills.changedEvent, handler);
      };
    },
  },
  skillPacks: {
    list: () => ipcRenderer.invoke(IPC.skillPacks.list),
    prepareEnv: () => ipcRenderer.invoke(IPC.skillPacks.prepareEnv),
    setEnabled: (packId: string, enabled: boolean) =>
      ipcRenderer.invoke(IPC.skillPacks.setEnabled, packId, enabled),
    enableAll: () => ipcRenderer.invoke(IPC.skillPacks.enableAll),
    upgradeEnv: () => ipcRenderer.invoke(IPC.skillPacks.upgradeEnv),
    uninstallEnv: () => ipcRenderer.invoke(IPC.skillPacks.uninstallEnv),
    onChanged: (listener) => {
      const handler = (_event: IpcRendererEvent, catalog: unknown) =>
        listener(catalog as never);
      ipcRenderer.on(IPC.skillPacks.changedEvent, handler);
      return () => {
        ipcRenderer.off(IPC.skillPacks.changedEvent, handler);
      };
    },
    onProgress: (listener) => {
      const handler = (_event: IpcRendererEvent, progress: unknown) =>
        listener(progress as never);
      ipcRenderer.on(IPC.skillPacks.progressEvent, handler);
      return () => {
        ipcRenderer.off(IPC.skillPacks.progressEvent, handler);
      };
    },
  },
  observatory: {
    snapshot: () =>
      ipcRenderer.invoke(IPC.observatory.snapshot) as Promise<ObservatorySnapshot>,
    taskDetail: (taskId: string) =>
      ipcRenderer.invoke(
        IPC.observatory.taskDetail,
        taskId,
      ) as Promise<ObservatoryTaskDetail | null>,
    openWorkspace: (taskId: string) =>
      ipcRenderer.invoke(IPC.observatory.openWorkspace, taskId) as Promise<{
        ok: boolean;
        error?: string;
      }>,
    revealArtifact: (taskId: string, relPath: string) =>
      ipcRenderer.invoke(
        IPC.observatory.revealArtifact,
        taskId,
        relPath,
      ) as Promise<{ ok: boolean; error?: string }>,
    onRouterEvent: (listener: (event: ObservatoryRouterEvent) => void) => {
      const handler = (_event: IpcRendererEvent, event: ObservatoryRouterEvent) =>
        listener(event);
      ipcRenderer.on(IPC.observatory.routerEvent, handler);
      return () => {
        ipcRenderer.off(IPC.observatory.routerEvent, handler);
      };
    },
  },
  wallpaper: {
    choose: () => ipcRenderer.invoke(IPC.wallpaper.choose),
    importFile: (sourcePath: string) => ipcRenderer.invoke(IPC.wallpaper.importFile, sourcePath),
    importDroppedFile: (file: File) => {
      let sourcePath: string;
      try {
        sourcePath = webUtils.getPathForFile(file);
      } catch {
        sourcePath = (file as File & { path?: string }).path ?? "";
      }
      if (!sourcePath) {
        return Promise.resolve({ ok: false, error: "无法读取拖拽文件的本地路径。" });
      }
      return ipcRenderer.invoke(IPC.wallpaper.importFile, sourcePath);
    },
    savePoster: (input: {
      filename: string;
      dataUrl: string;
      width?: number;
      height?: number;
      durationSec?: number;
    }) => ipcRenderer.invoke(IPC.wallpaper.savePoster, input) as Promise<WallpaperAsset | null>,
    getCurrent: () => ipcRenderer.invoke(IPC.wallpaper.getCurrent) as Promise<WallpaperAsset | null>,
    clear: () => ipcRenderer.invoke(IPC.wallpaper.clear) as Promise<{ ok: boolean }>,
    getPowerState: () =>
      ipcRenderer.invoke(IPC.wallpaper.getPowerState) as Promise<WallpaperPowerState>,
    onPowerState: (listener: (state: WallpaperPowerState) => void) => {
      const handler = (_event: IpcRendererEvent, state: WallpaperPowerState) => listener(state);
      ipcRenderer.on(IPC.wallpaper.powerStateEvent, handler);
      return () => {
        ipcRenderer.off(IPC.wallpaper.powerStateEvent, handler);
      };
    },
  },
  notifications: {
    getStatus: () =>
      ipcRenderer.invoke(IPC.notifications.getStatus) as Promise<NotificationStatus>,
    update: (patch: NotificationSettingsPatch) =>
      ipcRenderer.invoke(IPC.notifications.update, patch) as Promise<NotificationStatus>,
    test: () =>
      ipcRenderer.invoke(IPC.notifications.test) as Promise<{ ok: boolean; reason?: string }>,
    setContext: (context: NotificationContextUpdate) =>
      ipcRenderer.invoke(IPC.notifications.setContext, context) as Promise<void>,
    onAction: (listener: (event: NotificationActionEvent) => void) => {
      const handler = (_event: IpcRendererEvent, payload: NotificationActionEvent) =>
        listener(payload);
      ipcRenderer.on(IPC.notifications.actionEvent, handler);
      return () => {
        ipcRenderer.off(IPC.notifications.actionEvent, handler);
      };
    },
  },
  updates: {
    getSnapshot: () =>
      ipcRenderer.invoke(IPC.updates.getSnapshot) as Promise<AppUpdateSnapshot>,
    check: (options?: { manual?: boolean }) =>
      ipcRenderer.invoke(IPC.updates.check, options) as Promise<AppUpdateSnapshot>,
    download: () =>
      ipcRenderer.invoke(IPC.updates.download) as Promise<AppUpdateSnapshot>,
    install: () =>
      ipcRenderer.invoke(IPC.updates.install) as Promise<{ ok: boolean; error?: string }>,
    skipVersion: (version?: string) =>
      ipcRenderer.invoke(IPC.updates.skipVersion, version) as Promise<AppUpdateSnapshot>,
    remindLater: (hours?: number) =>
      ipcRenderer.invoke(IPC.updates.remindLater, hours) as Promise<AppUpdateSnapshot>,
    dismissPrompt: () =>
      ipcRenderer.invoke(IPC.updates.dismissPrompt) as Promise<AppUpdateSnapshot>,
    openPrompt: () =>
      ipcRenderer.invoke(IPC.updates.openPrompt) as Promise<AppUpdateSnapshot>,
    setAutoCheck: (enabled: boolean) =>
      ipcRenderer.invoke(IPC.updates.setAutoCheck, enabled) as Promise<AppUpdateSnapshot>,
    listReleases: (refresh?: boolean) =>
      ipcRenderer.invoke(IPC.updates.listReleases, refresh) as Promise<AppUpdateRelease[]>,
    openReleasePage: (version?: string) =>
      ipcRenderer.invoke(IPC.updates.openReleasePage, version) as Promise<{
        ok: boolean;
        error?: string;
      }>,
    onChanged: (listener: (snapshot: AppUpdateSnapshot) => void) => {
      const handler = (_event: IpcRendererEvent, snapshot: AppUpdateSnapshot) =>
        listener(snapshot);
      ipcRenderer.on(IPC.updates.changedEvent, handler);
      return () => {
        ipcRenderer.off(IPC.updates.changedEvent, handler);
      };
    },
  },
  diagnostics: {
    report: () => ipcRenderer.invoke(IPC.diagnostics.report),
  },
  buddy: {
    getState: () =>
      ipcRenderer.invoke(IPC.buddy.getState) as Promise<BuddyOverlayState | null>,
    syncState: (state: BuddyOverlayState) =>
      ipcRenderer.invoke(IPC.buddy.syncState, state) as Promise<void>,
    emitSignal: (signal: BuddyOverlaySignalPayload) =>
      ipcRenderer.invoke(IPC.buddy.emitSignal, signal) as Promise<void>,
    setInteractive: (interactive: boolean) =>
      ipcRenderer.invoke(IPC.buddy.setInteractive, interactive) as Promise<void>,
    dragStart: () => ipcRenderer.invoke(IPC.buddy.dragStart) as Promise<void>,
    dragMove: () => ipcRenderer.invoke(IPC.buddy.dragMove) as Promise<void>,
    dragEnd: () =>
      ipcRenderer.invoke(IPC.buddy.dragEnd) as Promise<{ x: number; y: number } | null>,
    resetPosition: () => ipcRenderer.invoke(IPC.buddy.resetPosition) as Promise<void>,
    updatePrefs: (patch: BuddyOverlayPrefsPatch) =>
      ipcRenderer.invoke(IPC.buddy.updatePrefs, patch) as Promise<void>,
    focusMain: (route?: string) =>
      ipcRenderer.invoke(IPC.buddy.focusMain, route) as Promise<void>,
    onState: (listener: (state: BuddyOverlayState) => void) => {
      const handler = (_event: IpcRendererEvent, state: BuddyOverlayState) => listener(state);
      ipcRenderer.on(IPC.buddy.stateEvent, handler);
      return () => {
        ipcRenderer.off(IPC.buddy.stateEvent, handler);
      };
    },
    onSignal: (listener: (signal: BuddyOverlaySignalPayload) => void) => {
      const handler = (_event: IpcRendererEvent, signal: BuddyOverlaySignalPayload) =>
        listener(signal);
      ipcRenderer.on(IPC.buddy.signalEvent, handler);
      return () => {
        ipcRenderer.off(IPC.buddy.signalEvent, handler);
      };
    },
    onPrefsPatch: (listener: (patch: BuddyOverlayPrefsPatch) => void) => {
      const handler = (_event: IpcRendererEvent, patch: BuddyOverlayPrefsPatch) =>
        listener(patch);
      ipcRenderer.on(IPC.buddy.prefsPatchEvent, handler);
      return () => {
        ipcRenderer.off(IPC.buddy.prefsPatchEvent, handler);
      };
    },
    onNavigate: (listener: (route: string) => void) => {
      const handler = (_event: IpcRendererEvent, route: string) => listener(route);
      ipcRenderer.on(IPC.buddy.navigateEvent, handler);
      return () => {
        ipcRenderer.off(IPC.buddy.navigateEvent, handler);
      };
    },
  },
  shortcuts: {
    get: () => ipcRenderer.invoke(IPC.shortcuts.get) as Promise<ShortcutSnapshot>,
    update: (patch: ShortcutSettingsPatch) =>
      ipcRenderer.invoke(IPC.shortcuts.update, patch) as Promise<ShortcutSnapshot>,
    reset: () => ipcRenderer.invoke(IPC.shortcuts.reset) as Promise<ShortcutSnapshot>,
    setGlobalSuspended: (suspended: boolean) =>
      ipcRenderer.invoke(IPC.shortcuts.setGlobalSuspended, suspended) as Promise<void>,
    onChanged: (listener: (snapshot: ShortcutSnapshot) => void) => {
      const handler = (_event: IpcRendererEvent, snapshot: ShortcutSnapshot) => listener(snapshot);
      ipcRenderer.on(IPC.shortcuts.changedEvent, handler);
      return () => {
        ipcRenderer.off(IPC.shortcuts.changedEvent, handler);
      };
    },
    onSummoned: (listener: () => void) => {
      const handler = () => listener();
      ipcRenderer.on(IPC.shortcuts.summonedEvent, handler);
      return () => {
        ipcRenderer.off(IPC.shortcuts.summonedEvent, handler);
      };
    },
  },
  remote: {
    getStatus: () => ipcRenderer.invoke(IPC.remote.getStatus) as Promise<RemoteStatusView>,
    updateSettings: (patch: Partial<RemoteSettingsView>) =>
      ipcRenderer.invoke(IPC.remote.updateSettings, patch) as Promise<RemoteStatusView>,
    createPairingSession: () =>
      ipcRenderer.invoke(IPC.remote.createPairingSession) as Promise<RemotePairingSessionResult>,
    approvePairing: (requestId: string, tier?: RemoteDeviceTierView) =>
      ipcRenderer.invoke(IPC.remote.approvePairing, { requestId, ...(tier ? { tier } : {}) }) as Promise<boolean>,
    rejectPairing: (requestId: string) =>
      ipcRenderer.invoke(IPC.remote.rejectPairing, requestId) as Promise<boolean>,
    setDeviceTier: (deviceId: string, tier: RemoteDeviceTierView) =>
      ipcRenderer.invoke(IPC.remote.setDeviceTier, { deviceId, tier }) as Promise<RemotePairedDeviceView>,
    revokeDevice: (deviceId: string) =>
      ipcRenderer.invoke(IPC.remote.revokeDevice, deviceId) as Promise<boolean>,
    getRelayDeployProfile: () =>
      ipcRenderer.invoke(IPC.remote.getRelayDeployProfile) as Promise<RelayDeployProfileView | null>,
    getRelayInstallGuide: (options?: { relayPort?: number; domain?: string; mirrorPrefix?: string }) =>
      ipcRenderer.invoke(IPC.remote.getRelayInstallGuide, options) as Promise<RelayInstallGuideView>,
    deployRelay: (input: RelayDeployRequest) =>
      ipcRenderer.invoke(IPC.remote.deployRelay, input) as Promise<RelayDeployResult>,
    probeRelay: (relayUrl: string) =>
      ipcRenderer.invoke(IPC.remote.probeRelay, relayUrl) as Promise<RelayProbeResult>,
    getAndroidApkInfo: (refresh?: boolean) =>
      ipcRenderer.invoke(IPC.remote.getAndroidApkInfo, Boolean(refresh)) as Promise<AndroidApkReleaseInfo>,
    prepareAndroidApkDownload: (refresh?: boolean) =>
      ipcRenderer.invoke(IPC.remote.prepareAndroidApkDownload, Boolean(refresh)) as Promise<AndroidApkReleaseInfo>,
    onChanged: (listener: (status: RemoteStatusView) => void) => {
      const handler = (_event: IpcRendererEvent, status: RemoteStatusView) => listener(status);
      ipcRenderer.on(IPC.remote.changedEvent, handler);
      return () => {
        ipcRenderer.off(IPC.remote.changedEvent, handler);
      };
    },
    onPairingRequest: (listener: (request: RemotePairingRequestItem) => void) => {
      const handler = (_event: IpcRendererEvent, req: RemotePairingRequestItem) => listener(req);
      ipcRenderer.on(IPC.remote.pairingRequestEvent, handler);
      return () => {
        ipcRenderer.off(IPC.remote.pairingRequestEvent, handler);
      };
    },
    onPairingCompleted: (listener: (result: RemotePairingCompletion) => void) => {
      const handler = (_event: IpcRendererEvent, result: RemotePairingCompletion) => listener(result);
      ipcRenderer.on(IPC.remote.pairingCompletedEvent, handler);
      return () => ipcRenderer.off(IPC.remote.pairingCompletedEvent, handler);
    },
    onRelayDeployProgress: (listener: (event: RelayDeployProgressEvent) => void) => {
      const handler = (_event: IpcRendererEvent, payload: RelayDeployProgressEvent) => listener(payload);
      ipcRenderer.on(IPC.remote.relayDeployProgressEvent, handler);
      return () => {
        ipcRenderer.off(IPC.remote.relayDeployProgressEvent, handler);
      };
    },
  },
};

contextBridge.exposeInMainWorld("opc", bridge);
