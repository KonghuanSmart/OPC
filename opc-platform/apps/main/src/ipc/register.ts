import {
  IPC,
  isAssistantSearchProvider,
  type WatchdogActionView,
  type WatchdogIncidentView,
  type ResetChatOptions,
  type ResetChatResult,
  type SendMessageInput,
  type ChatSearchInput,
  type UsageFilter,
  type DocPreviewSource,
  type BuddyOverlayState,
  type BuddyOverlaySignalPayload,
  type BuddyOverlayPrefsPatch,
} from "@opc/shared/ipc";
import type {
  ApprovalPermitScope,
  BundledRuntime,
  ChannelTestDraft,
  ChannelView,
  CompactionSettings,
  CompanyProfilePatch,
  CreateTaskInput,
  DecisionClassifyInput,
  DingTalkChannelSettingsPatch,
  FeishuChannelSettingsPatch,
  SlackChannelSettingsPatch,
  TelegramChannelSettingsPatch,
  WeComChannelSettingsPatch,
  QQChannelSettingsPatch,
  MilkyChannelSettingsPatch,
  OneBotChannelSettingsPatch,
  GitHubChannelSettingsPatch,
  ModelKeyScope,
  ModelOption,
  ModelRef,
  ProviderDraft,
  RuntimeProfileDraft,
  ShellExecutionSettings,
  ShellExecutionStatus,
  BillingSettingsPatch,
  TriagePolicyPatch,
  WorkThread,
  RouterContextStats,
  RouterScheduleDraft,
  RouterSchedulePatch,
  RealtimeFlowDraft,
  RealtimeFlowPatch,
  RealtimeFlowSpec,
  ObservatoryRouterEvent,
  WallpaperPowerState,
  NotificationContextUpdate,
  NotificationSettingsPatch,
  NotificationStatus,
} from "@opc/shared/domain";
import {
  isTranslateTargetLanguage,
  MAX_CHAT_ATTACHMENT_BYTES,
  MAX_CHAT_ATTACHMENTS_PER_MESSAGE,
  MAX_CHAT_ATTACHMENT_TOTAL_BYTES,
  MODEL_ROLES,
  type ModelRole,
} from "@opc/shared/domain";
import { app, BrowserWindow, dialog, ipcMain, shell } from "electron";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { getAppInfo } from "../appInfo";
import {
  collectLocalBaseDirs,
  isSafeExternalUrl,
  runSafeOpenLocalPath,
  runSafeRevealLocalPath,
} from "../system/localPathActions";
import type { ChatService } from "../chat/chatService";
import { runDiagnostics } from "../diagnostics/report";
import type { OcrSettings } from "@opc/shared/ocr";
import type { FactService } from "../memory/factService";
import type { TriagePolicyStore } from "../router/triagePolicy";
import type { ChannelManager } from "../channels/channelManager";
import type { ThreadRepository } from "../data/threadRepository";
import type { MarkdownMemoryStore } from "../memory/markdownMemoryStore";
import type { MemorySearchIndex } from "../memory/memorySearchIndex";
import type { MemoryReflector } from "../memory/memoryReflector";
import type { AuthService } from "../models/authService";
import type { CompanyService } from "../company/companyService";
import { readImageArtifact } from "../work/artifacts";
import { registerArtifactMedia, registerLocalMediaFile, registerRemoteMedia } from "../chat/mediaProtocol";
import type { DocPreviewService } from "../preview/docPreviewService";
import { appPaths } from "../paths";
import { clearMcpFailureBackoff, closeAllMcpConnections, isSystemNpxAvailable } from "../mcp/connection";
import {
  connectPresetServer,
  importServersFromJson,
  listServers,
  removeServer,
  saveServer,
  setAutoApprove,
  setServerEnabled,
  listTools,
  setToolAutoApprove,
  resetToolApprovals,
  testServer,
} from "../mcp/settings";
import { normalizeOAuth, readMcpConfig } from "../mcp/config";
import {
  McpAuthStore,
  authFile,
  cancelMcpLogin,
  isHttp,
  loginMcp,
  submitMcpLoginRedirectUrl,
} from "../mcp/auth";
import type { McpAuthMode, McpExposure, McpServerConfig } from "../mcp/contract";
import type { ModelConfigService } from "../models/modelConfigService";
import type { DecisionService } from "../models/decisionService";
import type { SpeechService } from "../models/speechService";
import type { TranslationService } from "../models/translationService";
import type { NetworkProxyService } from "../network/proxyService";
import { probeProxy } from "../network/proxyRuntime";
import { isRuntimeKind } from "../runtime/profiles";
import type { RuntimeService } from "../runtime/service";
import type { PiExtensionHost } from "../extensions/host";
import type { PiSkillHost } from "../skills/host";
import type { SkillPackService } from "../skills/packs";
import type { WorkService } from "../work/workService";
import type { BillingSettingsService } from "../work/billingSettings";
import type { RealtimeFlowService } from "../realtime/service";
import type { BrowserBroker } from "../browser/broker";
import type { DesktopBroker } from "../desktop/broker";
import type { DouyinBroker } from "../douyin/broker";
import type { AssistantToolsService } from "../assistant/assistantTools";
import type { UsageRepository } from "../data/usageRepository";
import type { RouterScheduleRepository } from "../data/routerScheduleRepository";
import type { ObservatoryService } from "../observatory/observatoryService";
import type { WallpaperService } from "../appearance/wallpaperService";
import type { NotificationService } from "../notifications/notificationService";
import type { FaviconService } from "../system/faviconService";
import type { BuddyWindowService } from "../buddy/buddyWindowService";
import type { ShortcutService } from "../system/shortcutService";
import type { AppUpdateService } from "../update/updateService";
import type { RemoteGatewayServer } from "../remote/remoteGatewayServer";
import type { RelayDeployService } from "../remote/relayDeployService";
import type { MobileReleaseService } from "../remote/mobileReleaseService";
import type { RemoteEventHub } from "../remote/eventHub";
import { isCapabilityTier, type RemoteSettingsPatch } from "@opc/remote-protocol";
import type { ShortcutSettingsPatch } from "@opc/shared/shortcuts";
import { DEFAULT_SHORTCUT_SETTINGS } from "@opc/shared/shortcuts";

interface RegisterOptions {
  chat: ChatService;
  work: WorkService;
  models: ModelConfigService;
  /** Watchdog 的只读入口与规则（W7）。 */
  watchdog: {
    incidents: { listRecent(limit?: number): WatchdogIncidentView[] };
    actions: { listRecent(limit?: number): WatchdogActionView[] };
    policy: {
      view(): unknown;
      save(patch: unknown): unknown;
    };
    /** 它自己的模型；`null` = 跟随默认 LLM。 */
    model: { get(): unknown; set(ref: unknown): unknown };
    /**
     * 模型或钥匙变了：让 Watchdog 子进程重拿一份配置。
     * 它只在内存里拿着上次的 provider + 钥匙，不发这一下就要等重启才生效。
     */
    onModelChanged?: () => void;
    ask(question: string): Promise<unknown>;
  };
  speech: SpeechService;
  decisions: DecisionService;
  translation: TranslationService;
  auth: AuthService;
  company: CompanyService;
  /** 网络代理：保存即生效，失败会作为 IPC 错误抛回设置页。 */
  network: NetworkProxyService;
  assistantTools: AssistantToolsService;
  /** 全局基础运行环境（Node / Python），所有执行体共用。 */
  runtime: RuntimeService;
  /** 随应用分发的引擎（OCR）：读的是磁盘，不是偏好。 */
  bundled: { inspect: () => Promise<BundledRuntime[]> };
  /** OCR 开关与输出粒度，和 Node/Python 一样是工作台级选择。 */
  ocrSettings: {
    get: () => OcrSettings;
    set: (next: OcrSettings) => OcrSettings;
  };
  /** 终端命令执行权限与沙箱状态。 */
  shellExecution?: {
    status: () => ShellExecutionStatus;
    set: (next: ShellExecutionSettings) => ShellExecutionSettings;
  };
  /** 计费口径：定价策略、展示币种、手工汇率（设置 → 通用 → 计费）。 */
  billingSettings: BillingSettingsService;
  usage: UsageRepository;
  /** Resolves artifact paths to the workspace root (injected by bootstrap). */
  workspaceRoot: string;
  /** v2 核心：工作线 / 执行体 / 事件 / 汇报。 */
  threads: ThreadRepository;
  /** 你丢一个目标：开线 + 入队事件 + 立刻推一次 Router（由 bootstrap 注入）。 */
  startGoal: (goal: string) => Promise<WorkThread>;
  facts: FactService;
  memoryStore: MarkdownMemoryStore;
  memoryIndex: MemorySearchIndex;
  memoryReflector: MemoryReflector;
  /** 两层过滤的策略（设置 → 通用 → 调度）：写进 `app_setting`，调度每轮读。 */
  triage: TriagePolicyStore;
  schedules: RouterScheduleRepository;
  realtimeFlows?: RealtimeFlowService;
  /** 外部应用渠道（飞书等）。 */
  channels: ChannelManager;
  /** Pi 扩展的发现、加载与开关；扫描只读文件，加载才执行代码。 */
  piExtensions: PiExtensionHost;
  /** 本机技能（SKILL.md）的发现与开关；纯文本，不需要信任。 */
  piSkills: PiSkillHost;
  /** 内置托管办公技能包与隔离 Python 环境。 */
  skillPacks?: SkillPackService;
  browser?: BrowserBroker;
  desktop?: DesktopBroker;
  douyin?: DouyinBroker;
  /** Interrupt and context hygiene controls for the live Router session. */
  routerControls?: {
    interrupt(reason?: string): Promise<{ ok: boolean; abortedThreads: number }>;
    getContextStats(): Promise<RouterContextStats>;
    compactContext(): Promise<{ ok: boolean; reason?: string }>;
    resetContext(options?: ResetChatOptions): Promise<ResetChatResult>;
  };
  observatory?: ObservatoryService;
  docPreview?: DocPreviewService;
  subscribeObservatoryRouter?: (
    listener: (event: ObservatoryRouterEvent) => void,
  ) => () => void;
  wallpaper?: WallpaperService;
  getWallpaperPowerState?: () => WallpaperPowerState;
  subscribeWallpaperPowerState?: (
    listener: (state: WallpaperPowerState) => void,
  ) => () => void;
  notifications?: NotificationService;
  updates?: AppUpdateService;
  favicons?: FaviconService;
  buddy?: BuddyWindowService;
  shortcuts?: ShortcutService;
  remote?: RemoteGatewayServer;
  relayDeploy?: RelayDeployService;
  mobileRelease?: MobileReleaseService;
  remoteEventHub?: RemoteEventHub;
}

/** Thin transport adapters: validate, delegate, broadcast. No business logic here. */
export function registerIpc({
  chat,
  work,
  models,
  speech,
  decisions,
  translation,
  auth,
  workspaceRoot,
  threads,
  startGoal,
  facts,
  memoryStore,
  memoryIndex,
  memoryReflector,
  company,
  network,
  assistantTools,
  runtime,
  bundled,
  ocrSettings,
  shellExecution,
  billingSettings,
  usage,
  piExtensions,
  piSkills,
  skillPacks,
  triage,
  schedules,
  realtimeFlows,
  channels,
  watchdog,
  browser,
  desktop,
  douyin,
  routerControls,
  observatory,
  docPreview,
  subscribeObservatoryRouter,
  wallpaper,
  getWallpaperPowerState,
  subscribeWallpaperPowerState,
  notifications,
  updates,
  favicons,
  buddy,
  shortcuts,
  remote,
  relayDeploy,
  mobileRelease,
  remoteEventHub,
}: RegisterOptions): () => void {
  // Pending interactive prompts, keyed by prompt id; answered from the renderer.
  const pending = new Map<string, (value: string | null) => void>();

  const isOcrWindow = (win: BrowserWindow): boolean => {
    try {
      return win.webContents.getURL().startsWith("opc-ocr://");
    } catch {
      return false;
    }
  };
  const isMainAppWindow = (win: BrowserWindow): boolean =>
    !win.isDestroyed() && !buddy?.isBuddyWindow(win) && !isOcrWindow(win);

  /** Broadcasts app-level events only to main application windows (never Buddy overlay or hidden OCR). */
  const broadcast = (channel: string, payload: unknown) => {
    for (const window of BrowserWindow.getAllWindows()) {
      if (isMainAppWindow(window)) window.webContents.send(channel, payload);
    }
  };
  /** Broadcasts worker progress to main windows AND Buddy overlay (still excluding hidden OCR). */
  const broadcastWithBuddy = (channel: string, payload: unknown) => {
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed() && !isOcrWindow(window)) {
        window.webContents.send(channel, payload);
      }
    }
  };
  const unsubscribeUsage = usage.subscribe(() =>
    broadcast(IPC.usage.changedEvent, undefined),
  );
  const broadcastSchedules = () => {
    broadcast(IPC.router.scheduleChangedEvent, undefined);
    remoteEventHub?.publish('router:scheduleChanged', undefined);
  };
  const unsubscribeSchedules = schedules.subscribe(broadcastSchedules);
  const unsubscribeRealtimeFlows = realtimeFlows?.subscribe(() => {
    broadcast(IPC.router.realtimeFlowChangedEvent, undefined);
  });

  /** IPC may deliver a Uint8Array, an ArrayBuffer or another view. */
  const toBytes = (value: unknown): Uint8Array | undefined => {
    if (value instanceof Uint8Array) return value;
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    if (ArrayBuffer.isView(value)) {
      return new Uint8Array(
        value.buffer as ArrayBuffer,
        value.byteOffset,
        value.byteLength,
      );
    }
    return undefined;
  };

  const resolveDialogWindow = (sender: Electron.WebContents): BrowserWindow | undefined => {
    const direct = BrowserWindow.fromWebContents(sender);
    if (direct && !direct.isDestroyed() && !buddy?.isBuddyWindow(direct)) return direct;
    return BrowserWindow.getAllWindows().find(
      (win) => !win.isDestroyed() && !buddy?.isBuddyWindow(win),
    );
  };

  const authBridge = {
    ask: (request: {
      id: string;
      providerId: string;
      kind: string;
      message: string;
      placeholder?: string;
      options?: readonly { id: string; label: string; description?: string }[];
    }) =>
      new Promise<string | null>((resolve) => {
        pending.set(request.id, resolve);
        broadcast(IPC.auth.promptEvent, request);
      }),
    dismissPrompt: (promptId: string) => {
      pending.delete(promptId);
      broadcast(IPC.auth.promptDismissEvent, promptId);
    },
    notify: (event: { providerId: string; text: string; url?: string }) =>
      broadcast(IPC.auth.notifyEvent, event),
  };

  const unsubscribeWork = work.subscribe((task) => {
    broadcast(IPC.work.taskEvent, task);
    remoteEventHub?.publish('work:taskChanged', task);
  });
  const unsubscribeWorkProgress = work.subscribeProgress((progress) => {
    broadcastWithBuddy(IPC.work.progressEvent, progress);
    remoteEventHub?.publish('work:progress', progress);
  });
  const unsubscribeObservatoryRouter = subscribeObservatoryRouter
    ? subscribeObservatoryRouter((event) => {
        broadcast(IPC.observatory.routerEvent, event);
      })
    : () => undefined;

  const unsubscribeWallpaperPower = subscribeWallpaperPowerState
    ? subscribeWallpaperPowerState((state) => {
        broadcast(IPC.wallpaper.powerStateEvent, state);
      })
    : () => undefined;

  const unsubscribe = chat.subscribe((snapshot) => {
    broadcast(IPC.chat.snapshotEvent, snapshot);
    remoteEventHub?.publish('chat:snapshot', snapshot);
  });

  ipcMain.handle(IPC.billing.get, () => billingSettings.get());
  ipcMain.handle(IPC.billing.update, (_event, input: unknown) => {
    if (input === null || typeof input !== "object" || Array.isArray(input)) {
      throw new Error("billing:update 参数非法");
    }
    const draft = input as Record<string, unknown>;
    const allowed = new Set(["pricingMode", "displayCurrency", "usdCnyRate"]);
    for (const key of Object.keys(draft)) {
      if (!allowed.has(key)) throw new Error(`billing:update 未知字段 ${key}`);
    }
    // The service validates values (mode/currency whitelists, rate range); this
    // layer only rejects shapes that are not a patch at all.
    const stored = billingSettings.update(draft as BillingSettingsPatch);
    broadcast(IPC.billing.changedEvent, stored);
    return stored;
  });

  ipcMain.handle(IPC.usage.report, async (_event, input: unknown) => {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Usage 筛选参数无效');
    try {
      const mode = billingSettings.get().pricingMode;
      if (mode !== 'provider_only') {
        const resolver = await models.createPricingResolver();
        usage.repriceUnpricedCalls(resolver, mode);
      }
    } catch {
      // Best-effort pricing backfill; never block usage reporting.
    }
    return usage.report(input as UsageFilter);
  });
  ipcMain.handle(IPC.usage.exportCsv, async (event, input: unknown) => {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Usage 筛选参数无效');
    const window = BrowserWindow.fromWebContents(event.sender);
    const result = await dialog.showSaveDialog(window ?? undefined!, {
      title: '导出 Usage 用量明细', defaultPath: 'opc-usage.csv', filters: [{ name: 'CSV', extensions: ['csv'] }],
    });
    if (result.canceled || !result.filePath) return false;
    const calls = usage.rowsForExport(input as UsageFilter);
    const headers = ['时间', '执行体', '任务 ID', '会话 ID', '能力', '调用来源', 'Provider', '模型', '结果', '输入 Token', '输出 Token', '缓存读取 Token', '缓存写入 Token', '总 Token', '计量单位', '计量数量', '服务商费用 USD', '估算费用 USD', '统计费用 USD', '计价来源', '耗时 ms', '错误'];
    const cell = (value: unknown) => {
      const text = value === null || value === undefined ? '' : String(value);
      return `"${(/^[=+@\\-\\t\\r]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`;
    };
    const rows = [headers, ...calls.map((call) => [
      new Date(call.startedAt).toISOString(), call.workerName, call.taskId, call.conversationId,
      call.capability, call.operation, call.providerId, call.modelId, call.status, call.inputTokens,
      call.outputTokens, call.cacheReadTokens, call.cacheWriteTokens, call.totalTokens, call.billingUnit,
      call.billedQuantity, call.providerCostUsd, call.configuredCostUsd, call.chargedCostUsd,
      call.costSource, call.durationMs, call.error,
    ])].map((row) => row.map(cell).join(',')).join('\r\n');
    fs.writeFileSync(result.filePath, `\uFEFF${rows}`, 'utf8');
    return true;
  });

  ipcMain.handle(IPC.app.getInfo, () => getAppInfo());

  const safeGetElectronPath = (name: "desktop" | "documents" | "downloads") => {
    try {
      return app.getPath(name);
    } catch {
      return undefined;
    }
  };

  const localBaseDirs = () =>
    collectLocalBaseDirs({
      workspaceRoot,
      threadRelPaths: threads.listThreads({ limit: 200 }).map((thread) => thread.workspaceRelPath),
      taskRelPaths: work.listTasks(200).map((task) => task.workspaceRelPath),
      artifactsDir: appPaths.artifactsDir,
      userDataDir: appPaths.userData,
      cwd: process.cwd(),
      appPath: app.getAppPath(),
      desktopDir: safeGetElectronPath("desktop"),
      documentsDir: safeGetElectronPath("documents"),
      downloadsDir: safeGetElectronPath("downloads"),
      homeDir: os.homedir(),
    });

  ipcMain.handle(IPC.app.openExternal, async (_event, url: unknown) => {
    if (typeof url !== "string" || !isSafeExternalUrl(url)) {
      return { ok: false, error: "不支持或非法的链接协议" };
    }
    try {
      await shell.openExternal(url.trim());
      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  });

  ipcMain.handle(IPC.app.openLocalPath, (_event, rawPath: unknown) => {
    if (typeof rawPath !== "string") {
      return { ok: false, error: "路径参数非法" };
    }
    return runSafeOpenLocalPath(rawPath, {
      baseDirs: localBaseDirs(),
      openPath: (absPath) => shell.openPath(absPath),
    });
  });

  ipcMain.handle(IPC.app.revealLocalPath, (_event, rawPath: unknown) => {
    if (typeof rawPath !== "string") {
      return { ok: false, error: "路径参数非法" };
    }
    return runSafeRevealLocalPath(rawPath, {
      baseDirs: localBaseDirs(),
      showItemInFolder: (absPath) => shell.showItemInFolder(absPath),
    });
  });

  ipcMain.handle(IPC.app.getFavicon, (_event, raw: unknown) =>
    typeof raw === "string" && favicons ? favicons.getFavicon(raw) : Promise.resolve(null),
  );

  ipcMain.handle(IPC.buddy.getState, () => buddy?.getState() ?? null);
  ipcMain.handle(IPC.buddy.syncState, (_event, raw: unknown) => {
    if (buddy && raw && typeof raw === "object") {
      buddy.syncState(raw as BuddyOverlayState);
    }
  });
  ipcMain.handle(IPC.buddy.emitSignal, (_event, raw: unknown) => {
    if (buddy && raw && typeof raw === "object") {
      buddy.emitSignal(raw as BuddyOverlaySignalPayload);
    }
  });
  ipcMain.handle(IPC.buddy.setInteractive, (_event, interactive: unknown) => {
    if (buddy && typeof interactive === "boolean") {
      buddy.setInteractive(interactive);
    }
  });
  ipcMain.handle(IPC.buddy.dragStart, () => {
    buddy?.dragStart();
  });
  ipcMain.handle(IPC.buddy.dragMove, () => {
    buddy?.dragMove();
  });
  ipcMain.handle(IPC.buddy.dragEnd, () => buddy?.dragEnd() ?? null);
  ipcMain.handle(IPC.buddy.resetPosition, () => {
    buddy?.resetPosition();
  });
  ipcMain.handle(IPC.buddy.updatePrefs, (_event, raw: unknown) => {
    if (buddy && raw && typeof raw === "object") {
      buddy.updatePrefsFromOverlay(raw as BuddyOverlayPrefsPatch);
    }
  });
  ipcMain.handle(IPC.buddy.focusMain, (_event, route: unknown) => {
    buddy?.focusMain(typeof route === "string" ? route : undefined);
  });

  ipcMain.handle(IPC.window.minimize, (event) => {
    BrowserWindow.fromWebContents(event.sender)?.minimize();
  });
  ipcMain.handle(IPC.window.toggleMaximize, (event) => {
    const target = BrowserWindow.fromWebContents(event.sender);
    if (!target) return false;
    if (target.isMaximized()) target.unmaximize();
    else target.maximize();
    return target.isMaximized();
  });
  ipcMain.handle(IPC.window.close, (event) => {
    BrowserWindow.fromWebContents(event.sender)?.close();
  });

  ipcMain.handle(IPC.shortcuts.get, () =>
    shortcuts?.getSnapshot() ?? {
      globalSummon: { ...DEFAULT_SHORTCUT_SETTINGS.globalSummon },
      bindings: {},
      globalRegistered: false,
    },
  );
  ipcMain.handle(IPC.shortcuts.update, (_event, patch: unknown) => {
    if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
      throw new Error("shortcuts:update 参数非法");
    }
    if (!shortcuts) throw new Error("快捷键服务未就绪");
    return shortcuts.update(patch as ShortcutSettingsPatch);
  });
  ipcMain.handle(IPC.shortcuts.reset, () => {
    if (!shortcuts) throw new Error("快捷键服务未就绪");
    return shortcuts.reset();
  });
  ipcMain.handle(IPC.shortcuts.setGlobalSuspended, (_event, suspended: unknown) => {
    if (typeof suspended !== "boolean") {
      throw new Error("shortcuts:setGlobalSuspended 参数非法");
    }
    shortcuts?.setGlobalSuspended(suspended);
  });

  ipcMain.handle(IPC.network.get, () => network.get());

  ipcMain.handle(IPC.network.update, async (_event, input: unknown) => {
    const config = await network.update(input);
    // Other windows show the same setting; they re-render from this payload.
    broadcast(IPC.network.changedEvent, config);
    return config;
  });

  ipcMain.handle(IPC.network.test, (_event, input: unknown) =>
    probeProxy(network.candidate(input)),
  );

  ipcMain.handle(IPC.assistantTools.getSettings, () => assistantTools.getSettings());
  ipcMain.handle(IPC.assistantTools.updateSettings, (_event, patch: unknown) => {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('助手工具设置参数非法');
    return assistantTools.updateSettings(patch as Parameters<AssistantToolsService['updateSettings']>[0]);
  });
  ipcMain.handle(IPC.assistantTools.testSearch, (_event, provider: unknown, apiKey?: unknown) => {
    if (!isAssistantSearchProvider(provider)) throw new Error('assistantTools:testSearch provider 非法');
    if (apiKey !== undefined && typeof apiKey !== 'string') throw new Error('assistantTools:testSearch apiKey 非法');
    return assistantTools.testSearch(provider, apiKey);
  });

  ipcMain.handle(IPC.runtime.snapshot, () => runtime.snapshot());

  // Re-detects every profile; the settings page calls this explicitly so a
  // version is never probed during a tool call.
  ipcMain.handle(IPC.runtime.probe, () => runtime.probe());

  ipcMain.handle(
    IPC.runtime.setActive,
    (_event, kind: unknown, profileId: unknown) => {
      if (!isRuntimeKind(kind)) throw new Error("runtime:setActive kind 非法");
      if (profileId !== null && typeof profileId !== "string") {
        throw new Error("runtime:setActive profileId 非法");
      }
      return runtime.setActive(kind, profileId);
    },
  );

  ipcMain.handle(IPC.runtime.chooseBinary, async (event, kind: unknown) => {
    if (!isRuntimeKind(kind)) throw new Error("runtime:chooseBinary kind 非法");
    const window = resolveDialogWindow(event.sender);
    const options = {
      title: kind === "node" ? "选择 Node 解释器" : "选择 Python 解释器",
      // Interpreters have no stable extension; let the user pick any executable.
      properties: ["openFile" as const],
    };
    const result = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options);
    return result.canceled ? "" : (result.filePaths[0] ?? "");
  });

  ipcMain.handle(
    IPC.runtime.inspect,
    (_event, kind: unknown, binary: unknown) => {
      if (!isRuntimeKind(kind)) throw new Error("runtime:inspect kind 非法");
      if (typeof binary !== "string")
        throw new Error("runtime:inspect binary 非法");
      return runtime.inspect({ kind, binary });
    },
  );

  ipcMain.handle(IPC.runtime.saveProfile, (_event, draft: unknown) => {
    if (!isRuntimeProfileDraft(draft))
      throw new Error("runtime:saveProfile 参数非法");
    return runtime.saveProfile(draft);
  });

  ipcMain.handle(IPC.runtime.removeProfile, (_event, profileId: unknown) => {
    if (typeof profileId !== "string")
      throw new Error("runtime:removeProfile 参数非法");
    return runtime.removeProfile(profileId);
  });

  ipcMain.handle(IPC.runtime.bundled, () => bundled.inspect());
  ipcMain.handle(IPC.runtime.ocr, () => ocrSettings.get());
  ipcMain.handle(IPC.runtime.setOcr, (_event, next: unknown) => {
    if (!next || typeof next !== "object")
      throw new Error("runtime:setOcr 参数非法");
    const raw = next as { enabled?: unknown; detail?: unknown };
    return ocrSettings.set({
      enabled: raw.enabled !== false,
      detail: raw.detail === "lines" ? "lines" : "text",
    });
  });

  ipcMain.handle(IPC.runtime.shellExecution, () => {
    if (!shellExecution) throw new Error("runtime:shellExecution 未初始化");
    return shellExecution.status();
  });

  ipcMain.handle(IPC.runtime.setShellExecution, (_event, next: unknown) => {
    if (!shellExecution) throw new Error("runtime:setShellExecution 未初始化");
    if (!next || typeof next !== "object")
      throw new Error("runtime:setShellExecution 参数非法");
    const raw = next as { windowsMode?: unknown };
    if (raw.windowsMode !== 'ask' && raw.windowsMode !== 'auto' && raw.windowsMode !== 'disabled') {
      throw new Error("runtime:setShellExecution windowsMode 非法");
    }
    shellExecution.set({ windowsMode: raw.windowsMode });
    return shellExecution.status();
  });

  ipcMain.handle(IPC.company.get, () => company.get());

  ipcMain.handle(IPC.company.update, (_event, patch: unknown) => {
    if (!isCompanyPatch(patch)) throw new Error("company:update 参数非法");
    const profile = company.update(patch);
    // Every window renders the title bar, so a rename has to reach all of them.
    broadcast(IPC.company.changedEvent, profile);
    remoteEventHub?.publish('company:changed', null);
    return profile;
  });

  ipcMain.handle(IPC.diagnostics.report, () => runDiagnostics());

  ipcMain.handle(IPC.chat.getSnapshot, () => chat.getSnapshot());
  ipcMain.handle(IPC.chat.loadOlderMessages, (_event, conversationId: unknown, beforeMessageId: unknown) => {
    if (typeof conversationId !== 'string' || !conversationId.trim()) throw new Error('会话标识无效');
    if (typeof beforeMessageId !== 'string' || !beforeMessageId.trim()) throw new Error('历史消息游标无效');
    return chat.loadOlderMessages(conversationId, beforeMessageId);
  });
  ipcMain.handle(IPC.chat.searchMessages, (_event, input: unknown) => {
    if (!input || typeof input !== 'object') throw new Error('聊天搜索参数无效');
    return chat.searchMessages(input as ChatSearchInput);
  });

  ipcMain.handle(IPC.chat.chooseAttachments, async (event) => {
    const window = resolveDialogWindow(event.sender);
    const result = window
      ? await dialog.showOpenDialog(window, { title: '选择附件', properties: ['openFile', 'multiSelections'] })
      : await dialog.showOpenDialog({ title: '选择附件', properties: ['openFile', 'multiSelections'] });
    if (result.canceled) return [];
    const refs = validateAttachmentPaths(result.filePaths);
    docPreview?.authorizeStagedAttachments(refs);
    return refs;
  });

  ipcMain.handle(IPC.chat.registerDroppedAttachments, (_event, paths: unknown) => {
    if (!Array.isArray(paths) || !paths.every((entry) => typeof entry === 'string')) {
      throw new Error('chat:registerDroppedAttachments 参数非法');
    }
    const refs = validateAttachmentPaths(paths);
    docPreview?.authorizeStagedAttachments(refs);
    return refs;
  });

  ipcMain.handle(IPC.chat.materializeClipboardAttachment, async (_event, input: unknown) => {
    if (!input || typeof input !== 'object') throw new Error('chat:materializeClipboardAttachment 参数非法');
    const value = input as { name?: unknown; mimeType?: unknown; bytes?: unknown };
    if (typeof value.name !== 'string' || !(value.bytes instanceof ArrayBuffer)) throw new Error('剪贴板附件参数非法');
    if (value.bytes.byteLength > MAX_CHAT_ATTACHMENT_BYTES) throw new Error('单个附件不能超过 100MB');
    const dir = path.join(app.getPath('userData'), 'chat-attachments');
    fs.mkdirSync(dir, { recursive: true });
    const id = crypto.randomUUID();
    const safe = path.basename(value.name).replaceAll(/[^\w.\- ]/g, '_') || 'clipboard-file';
    const target = path.join(dir, `${id}-${safe}`);
    fs.writeFileSync(target, Buffer.from(value.bytes));
    const ref = { id, name: safe, path: target, size: value.bytes.byteLength, ...(typeof value.mimeType === 'string' ? { mimeType: value.mimeType } : {}), source: 'clipboard' as const, availability: 'available' as const };
    docPreview?.authorizeStagedAttachments([ref]);
    return ref;
  });

  ipcMain.handle(IPC.chat.sendMessage, (_event, input: unknown) => {
    if (!isSendMessageInput(input))
      throw new Error("chat:sendMessage 参数非法");
    if (input.attachments) validateIncomingAttachments(input.attachments);
    chat.sendMessage(input);
  });

  ipcMain.handle(IPC.chat.ensureAssistant, () => chat.ensureAssistant());
  ipcMain.handle(IPC.chat.archive, (_event, conversationId: unknown) => {
    if (typeof conversationId !== "string")
      throw new Error("chat:archive 参数非法");
    return chat.archiveConversation(conversationId);
  });
  ipcMain.handle(IPC.chat.restore, (_event, conversationId: unknown) => {
    if (typeof conversationId !== "string")
      throw new Error("chat:restore 参数非法");
    chat.restoreConversation(conversationId);
  });
  ipcMain.handle(IPC.chat.markRead, (_event, conversationId: unknown) => {
    if (typeof conversationId !== "string")
      throw new Error("chat:markRead 参数非法");
    chat.markRead(conversationId);
  });
  ipcMain.handle(IPC.chat.interrupt, async (_event, reason: unknown) => {
    const label = typeof reason === "string" && reason.trim() ? reason.trim() : "用户点击停止";
    if (routerControls) return routerControls.interrupt(label);
    const result = await work.abortActiveThreads(label);
    return { ok: true, abortedThreads: result.abortedThreads };
  });
  ipcMain.handle(IPC.chat.getContextStats, async () => {
    if (routerControls) return routerControls.getContextStats();
    return {
      estimatedTokens: 0,
      contextWindow: 128_000,
      usageRatio: 0,
      entryCount: 0,
      prunedCount: 0,
      busy: false,
      compacting: false,
    } satisfies RouterContextStats;
  });
  ipcMain.handle(IPC.chat.compactContext, async () => {
    if (!routerControls) return { ok: false, reason: "Router 尚未就绪" };
    return routerControls.compactContext();
  });
  ipcMain.handle(IPC.chat.resetContext, async (_event, raw: unknown) => {
    if (!routerControls) return { ok: false, reason: "Router 尚未就绪" };
    let options: ResetChatOptions | undefined;
    if (typeof raw === "string") {
      options = { handoff: raw };
    } else if (raw !== null && typeof raw === "object" && !Array.isArray(raw)) {
      const candidate = raw as Record<string, unknown>;
      options = {
        ...(typeof candidate.handoff === "string" ? { handoff: candidate.handoff } : {}),
        ...(typeof candidate.clearHistory === "boolean" ? { clearHistory: candidate.clearHistory } : {}),
        ...(typeof candidate.reflectMemory === "boolean" ? { reflectMemory: candidate.reflectMemory } : {}),
        ...(typeof candidate.abortRunningTasks === "boolean"
          ? { abortRunningTasks: candidate.abortRunningTasks }
          : {}),
      };
    }
    return routerControls.resetContext(options);
  });
  ipcMain.handle(IPC.work.abortThread, async (_event, threadId: unknown, reason: unknown) => {
    if (typeof threadId !== "string" || !threadId.trim()) {
      throw new Error("work:abortThread 需要 threadId");
    }
    const label = typeof reason === "string" && reason.trim() ? reason.trim() : "用户中止任务";
    return work.abortThread(threadId, label, { closeThread: false, pruneFailedTurn: true });
  });

  ipcMain.handle(IPC.models.list, () => models.listProviders());
  ipcMain.handle(IPC.models.getCatalog, async () => {
    const { getCatalog } = await import("../models/catalog");
    return getCatalog();
  });
  ipcMain.handle(IPC.models.saveProvider, async (_event, draft: unknown) => {
    if (!isProviderDraft(draft))
      throw new Error("models:saveProvider 参数非法");
    const saved = models.saveProvider(draft);
    // Watchdog 手里有一份 provider 副本（含钥匙）：改了地址/接口就要重发。
    watchdog.onModelChanged?.();
    await work.invalidateAllHarnesses();
    return saved;
  });
  ipcMain.handle(IPC.models.removeProvider, async (_event, providerId: unknown) => {
    if (typeof providerId !== "string")
      throw new Error("models:removeProvider 参数非法");
    const removed = models.removeProvider(providerId);
    watchdog.onModelChanged?.();
    await work.invalidateAllHarnesses();
    return removed;
  });
  ipcMain.handle(
    IPC.models.setKey,
    async (_event, providerId: unknown, apiKey: unknown, rawScope: unknown) => {
      if (typeof providerId !== "string" || typeof apiKey !== "string") {
        throw new Error("models:setKey 参数非法");
      }
      const keyScope = parseOptionalKeyScope(rawScope, "models:setKey");
      const saved = models.setKey(providerId, apiKey, keyScope);
      // 钥匙换了但子进程还拿着旧的：不发这一下，判断会一直用旧钥匙直到重启。
      watchdog.onModelChanged?.();
      await work.invalidateAllHarnesses();
      return saved;
    },
  );
  ipcMain.handle(IPC.models.getKey, (_event, providerId: unknown, rawScope: unknown) => {
    if (typeof providerId !== "string")
      throw new Error("models:getKey 参数非法");
    const keyScope = parseOptionalKeyScope(rawScope, "models:getKey");
    return models.readKey(providerId, keyScope) ?? "";
  });
  ipcMain.handle(IPC.models.test, (_event, providerId: unknown, rawScope: unknown) => {
    if (typeof providerId !== "string") throw new Error("models:test 参数非法");
    const keyScope = parseOptionalKeyScope(rawScope, "models:test");
    return models.test(providerId, keyScope);
  });
  ipcMain.handle(
    IPC.models.addModel,
    async (_event, providerId: unknown, input: unknown) => {
      if (
        typeof providerId !== "string" ||
        typeof input !== "object" ||
        input === null
      ) {
        throw new Error("models:addModel 参数非法");
      }
      const {
        id,
        name,
        contextWindow,
        api,
        capability,
        inputUsdPerM,
        outputUsdPerM,
        cacheReadUsdPerM,
        cacheWriteUsdPerM,
        usdPerSecond,
      } = input as Record<string, unknown>;
      if (typeof id !== "string")
        throw new Error("models:addModel 需要模型 id");
      const price = (value: unknown) =>
        typeof value === "number" && Number.isFinite(value) && value >= 0
          ? value
          : undefined;
      const updated = models.addModel(providerId, {
        id,
        name: typeof name === "string" ? name : undefined,
        contextWindow:
          typeof contextWindow === "number" ? contextWindow : undefined,
        api: typeof api === "string" ? api : undefined,
        capability:
          capability === "image" ||
          capability === "video" ||
          capability === "classifier" ||
          capability === "asr" ||
          capability === "tts" ||
          capability === "chat"
            ? capability
            : undefined,
        inputUsdPerM: price(inputUsdPerM),
        outputUsdPerM: price(outputUsdPerM),
        cacheReadUsdPerM: price(cacheReadUsdPerM),
        cacheWriteUsdPerM: price(cacheWriteUsdPerM),
        usdPerSecond: price(usdPerSecond),
      });
      await work.invalidateAllHarnesses();
      return updated;
    },
  );
  ipcMain.handle(IPC.models.supportsOauth, (_event, providerId: unknown) => {
    if (typeof providerId !== "string")
      throw new Error("models:supportsOauth 参数非法");
    return models.supportsOauth(providerId);
  });
  ipcMain.handle(IPC.models.refreshModels, (_event, providerId: unknown, scope: unknown) => {
    if (typeof providerId !== "string")
      throw new Error("models:refreshModels 参数非法");
    const validScope = scope === "llm" || scope === "video" ? scope : undefined;
    return models.refreshModels(providerId, validScope);
  });
  ipcMain.handle(IPC.models.getDefaults, () => models.getDefaults());
  ipcMain.handle(
    IPC.models.setDefault,
    async (_event, role: unknown, ref: unknown) => {
      // 名单只有一份（`MODEL_ROLES`）：手写这串判断漏一个角色，界面上就是
      // “改了但没保存”，而且不会报错。
      if (
        typeof role !== "string" ||
        !MODEL_ROLES.includes(role as ModelRole)
      ) {
        throw new Error("models:setDefault role 非法");
      }
      if (ref !== null && !isModelRef(ref))
        throw new Error("models:setDefault ref 非法");
      const saved = models.setDefault(role as ModelRole, ref);
      // 没配 `watchdog.model` 时，判断跟随默认 LLM——默认换了也要重发。
      if (role === "llm") watchdog.onModelChanged?.();
      // `llm` and `router` defaults are resolved dynamically per turn via live models;
      // only non-chat capability defaults (image/video/asr/tts/decision) can affect tool availability.
      if (role !== "llm" && role !== "router") {
        await work.invalidateAllHarnesses();
      }
      return saved;
    },
  );
  ipcMain.handle(IPC.models.importFromPi, () => models.importFromPi());
  ipcMain.handle(IPC.models.getCompaction, () => models.getCompaction());
  ipcMain.handle(
    IPC.models.setModels,
    async (_event, providerId: unknown, modelList: unknown) => {
      if (typeof providerId !== "string" || !Array.isArray(modelList)) {
        throw new Error("models:setModels 参数非法");
      }
      const updated = models.setModels(providerId, modelList as ModelOption[]);
      watchdog.onModelChanged?.();
      await work.invalidateAllHarnesses();
      return updated;
    },
  );

  ipcMain.handle(
    IPC.models.setModelApi,
    async (_event, providerId: unknown, modelId: unknown, api: unknown) => {
      if (
        typeof providerId !== "string" ||
        typeof modelId !== "string" ||
        typeof api !== "string" ||
        !api.trim()
      ) {
        throw new Error("models:setModelApi 参数非法");
      }
      const next = models.setModelApi(providerId, modelId, api.trim());
      watchdog.onModelChanged?.();
      await work.invalidateAllHarnesses();
      return next;
    },
  );

  ipcMain.handle(
    IPC.models.setModelPricing,
    async (_event, providerId: unknown, modelId: unknown, price: unknown) => {
      const rates = (price ?? {}) as Record<string, unknown>;
      if (
        typeof providerId !== "string" ||
        typeof modelId !== "string" ||
        typeof rates.input !== "number" ||
        typeof rates.output !== "number" ||
        typeof rates.cacheRead !== "number" ||
        typeof rates.cacheWrite !== "number"
      ) {
        throw new Error("models:setModelPricing 参数非法");
      }
      const next = models.setModelPricing(providerId, modelId, {
        input: rates.input,
        output: rates.output,
        cacheRead: rates.cacheRead,
        cacheWrite: rates.cacheWrite,
      });
      watchdog.onModelChanged?.();
      await work.invalidateAllHarnesses();
      try {
        const mode = billingSettings.get().pricingMode;
        if (mode !== "provider_only") {
          const resolver = await models.createPricingResolver();
          usage.repriceUnpricedCalls(resolver, mode);
        }
      } catch {
        // Best-effort repricing when unit rates change.
      }
      return next;
    },
  );

  ipcMain.handle(IPC.speech.transcribe, (_event, input: unknown) => {
    if (typeof input !== "object" || input === null)
      throw new Error("speech:transcribe 参数非法");
    const raw = input as Record<string, unknown>;
    const audio = toBytes(raw.audio);
    if (!audio || audio.byteLength === 0)
      throw new Error("speech:transcribe 需要音频数据");
    if (typeof raw.mimeType !== "string" || raw.mimeType.length === 0) {
      throw new Error("speech:transcribe 需要 mimeType");
    }
    if (raw.modelId !== undefined && typeof raw.modelId !== "string") {
      throw new Error("speech:transcribe modelId 非法");
    }
    const language =
      raw.language === "auto" || raw.language === "zh" || raw.language === "en"
        ? raw.language
        : undefined;

    return speech.transcribe({
      audio,
      mimeType: raw.mimeType,
      language,
      modelId: raw.modelId as string | undefined,
    });
  });

  ipcMain.handle(IPC.speech.synthesize, (_event, input: unknown) => {
    if (typeof input !== "object" || input === null)
      throw new Error("speech:synthesize 参数非法");
    const raw = input as Record<string, unknown>;
    if (typeof raw.text !== "string" || raw.text.trim().length === 0) {
      throw new Error("speech:synthesize 需要文本");
    }
    if (raw.voice !== undefined && typeof raw.voice !== "string") {
      throw new Error("speech:synthesize voice 非法");
    }
    if (raw.modelId !== undefined && typeof raw.modelId !== "string") {
      throw new Error("speech:synthesize modelId 非法");
    }
    const format =
      raw.format === "wav" || raw.format === "mp3" ? raw.format : undefined;

    return speech.synthesize({
      text: raw.text,
      voice: raw.voice as string | undefined,
      format,
      modelId: raw.modelId as string | undefined,
    });
  });

  const watchedSpeechOwners = new Set<number>();
  ipcMain.handle(IPC.speech.startStream, (event, input: unknown) => {
    const raw =
      typeof input === "object" && input !== null
        ? (input as Record<string, unknown>)
        : {};
    if (raw.modelId !== undefined && typeof raw.modelId !== "string") {
      throw new Error("speech:startStream modelId 非法");
    }
    const language =
      raw.language === "auto" || raw.language === "zh" || raw.language === "en"
        ? raw.language
        : undefined;
    const sender = event.sender;
    const ownerId = sender.id;
    if (!watchedSpeechOwners.has(ownerId)) {
      watchedSpeechOwners.add(ownerId);
      sender.once("destroyed", () => {
        watchedSpeechOwners.delete(ownerId);
        speech.cancelStreamsForOwner(ownerId);
      });
    }
    return speech.startStream(
      ownerId,
      {
        language,
        modelId: raw.modelId as string | undefined,
      },
      (streamEvent) => {
        if (!sender.isDestroyed()) {
          sender.send(IPC.speech.streamEvent, streamEvent);
        }
      },
    );
  });

  const handleSpeechPushAudio = (_event: Electron.IpcMainEvent, input: unknown) => {
    if (typeof input !== "object" || input === null) return;
    const raw = input as Record<string, unknown>;
    if (typeof raw.sessionId !== "string" || !raw.sessionId) return;
    const pcm16 = toBytes(raw.pcm16);
    if (!pcm16 || pcm16.byteLength === 0) return;
    speech.pushAudio(raw.sessionId, pcm16);
  };
  ipcMain.on(IPC.speech.pushAudio, handleSpeechPushAudio);

  ipcMain.handle(IPC.speech.stopStream, (_event, sessionId: unknown) => {
    if (typeof sessionId !== "string" || !sessionId) {
      throw new Error("speech:stopStream 需要 sessionId");
    }
    return speech.stopStream(sessionId);
  });

  ipcMain.handle(IPC.speech.cancelStream, (_event, sessionId: unknown) => {
    if (typeof sessionId !== "string" || !sessionId) return;
    speech.cancelStream(sessionId);
  });

  ipcMain.handle(IPC.decisions.classify, (_event, input: unknown) => {
    if (typeof input !== "object" || input === null)
      throw new Error("decisions:classify 参数非法");
    const raw = input as Record<string, unknown>;
    if (typeof raw.state !== "string")
      throw new Error("decisions:classify 需要 state");
    if (
      typeof raw.questions !== "object" ||
      raw.questions === null ||
      Array.isArray(raw.questions)
    ) {
      throw new Error("decisions:classify 需要 questions");
    }
    if (raw.providerId !== undefined && typeof raw.providerId !== "string") {
      throw new Error("decisions:classify providerId 非法");
    }
    if (raw.modelId !== undefined && typeof raw.modelId !== "string") {
      throw new Error("decisions:classify modelId 非法");
    }

    return decisions.classify({
      state: raw.state,
      questions: raw.questions as DecisionClassifyInput["questions"],
      providerId: raw.providerId as string | undefined,
      modelId: raw.modelId as string | undefined,
    });
  });

  ipcMain.handle(IPC.translation.translate, (event, input: unknown) => {
    if (typeof input !== "object" || input === null)
      throw new Error("translation:translate 参数非法");
    const raw = input as Record<string, unknown>;
    if (typeof raw.requestId !== "string" || !raw.requestId.trim())
      throw new Error("translation:translate 需要 requestId");
    if (typeof raw.text !== "string")
      throw new Error("translation:translate 需要 text");
    if (!isTranslateTargetLanguage(raw.targetLanguage))
      throw new Error("translation:translate targetLanguage 非法");
    if (raw.sourceLanguage !== undefined && typeof raw.sourceLanguage !== "string")
      throw new Error("translation:translate sourceLanguage 非法");
    if (raw.providerId !== undefined && typeof raw.providerId !== "string")
      throw new Error("translation:translate providerId 非法");
    if (raw.modelId !== undefined && typeof raw.modelId !== "string")
      throw new Error("translation:translate modelId 非法");

    const sender = event.sender;
    return translation.translate(
      {
        requestId: raw.requestId,
        text: raw.text,
        targetLanguage: raw.targetLanguage,
        ...(raw.sourceLanguage !== undefined ? { sourceLanguage: raw.sourceLanguage } : {}),
        ...(raw.providerId !== undefined ? { providerId: raw.providerId } : {}),
        ...(raw.modelId !== undefined ? { modelId: raw.modelId } : {}),
      },
      (streamEvent) => {
        if (!sender.isDestroyed()) {
          sender.send(IPC.translation.streamEvent, streamEvent);
        }
      },
    );
  });

  ipcMain.handle(IPC.translation.cancel, (_event, requestId: unknown) => {
    if (typeof requestId !== "string" || !requestId) return;
    translation.cancel(requestId);
  });

  ipcMain.handle(IPC.workers.list, () => threads.listAllWorkers());
  ipcMain.handle(IPC.capabilities.list, () => work.capabilities());
  ipcMain.handle(IPC.extensions.list, () => piExtensions.list());
  ipcMain.handle(
    IPC.extensions.setEnabled,
    async (_event, id: unknown, enabled: unknown, trusted: unknown) => {
      if (typeof id !== "string" || !id)
        throw new Error("extensions:setEnabled 参数非法");
      if (typeof enabled !== "boolean")
        throw new Error("extensions:setEnabled 参数非法");
      const catalog = await piExtensions.setEnabled(
        id,
        enabled,
        trusted === true,
      );
      // Registries are fixed at harness open time; drop them so the next task
      // (or message) sees the new tool set instead of waiting for a restart.
      await work.invalidateAllHarnesses();
      return catalog;
    },
  );
  const unsubscribeSkills = piSkills.subscribe((catalog) => broadcast(IPC.skills.changedEvent, catalog));
  ipcMain.handle(IPC.skills.list, () => piSkills.list());
  ipcMain.handle(
    IPC.skills.setEnabled,
    async (_event, id: unknown, enabled: unknown) => {
      if (typeof id !== "string" || !id)
        throw new Error("skills:setEnabled 参数非法");
      if (typeof enabled !== "boolean")
        throw new Error("skills:setEnabled 参数非法");
      const catalog = piSkills.setEnabled(id, enabled);
      // The prompt section is part of the registry, so cached harnesses are stale.
      await work.invalidateAllHarnesses();
      return catalog;
    },
  );
  if (skillPacks) {
    const syncAndBroadcastSkillPacks = async (catalog: ReturnType<SkillPackService["list"]>) => {
      piSkills.invalidateCache();
      await work.invalidateAllHarnesses();
      broadcast(IPC.skillPacks.changedEvent, catalog);
      return catalog;
    };
    const emitSkillPackProgress = (progress: { phase: string; percent: number; message: string }) => {
      broadcast(IPC.skillPacks.progressEvent, progress);
    };
    ipcMain.handle(IPC.skillPacks.list, () => skillPacks.list());
    ipcMain.handle(IPC.skillPacks.prepareEnv, async () => {
      try {
        const catalog = await skillPacks.prepareEnv(emitSkillPackProgress);
        return await syncAndBroadcastSkillPacks(catalog);
      } finally {
        broadcast(IPC.skillPacks.progressEvent, null);
      }
    });
    ipcMain.handle(IPC.skillPacks.setEnabled, async (_event, packId: unknown, enabled: unknown) => {
      if (typeof packId !== "string" || !packId.trim() || typeof enabled !== "boolean") {
        throw new Error("skillPacks:setEnabled 参数非法");
      }
      try {
        const catalog = await skillPacks.setEnabled(packId.trim(), enabled, emitSkillPackProgress);
        return await syncAndBroadcastSkillPacks(catalog);
      } finally {
        broadcast(IPC.skillPacks.progressEvent, null);
      }
    });
    ipcMain.handle(IPC.skillPacks.enableAll, async () => {
      try {
        const catalog = await skillPacks.enableAll(emitSkillPackProgress);
        return await syncAndBroadcastSkillPacks(catalog);
      } finally {
        broadcast(IPC.skillPacks.progressEvent, null);
      }
    });
    ipcMain.handle(IPC.skillPacks.upgradeEnv, async () => {
      try {
        const catalog = await skillPacks.upgradeEnv(emitSkillPackProgress);
        return await syncAndBroadcastSkillPacks(catalog);
      } finally {
        broadcast(IPC.skillPacks.progressEvent, null);
      }
    });
    ipcMain.handle(IPC.skillPacks.uninstallEnv, async () => {
      const catalog = skillPacks.uninstallEnv();
      return await syncAndBroadcastSkillPacks(catalog);
    });
  }
  ipcMain.handle(IPC.memory.listDocs, () => memoryStore.listDocs());
  ipcMain.handle(IPC.memory.readDoc, (_event, relPath: unknown) => {
    if (typeof relPath !== "string" || !relPath.trim()) {
      throw new Error("memory:readDoc 参数非法");
    }
    return memoryStore.readDoc(relPath);
  });
  ipcMain.handle(IPC.memory.writeDoc, (_event, relPath: unknown, content: unknown) => {
    if (typeof relPath !== "string" || typeof content !== "string") {
      throw new Error("memory:writeDoc 参数非法");
    }
    return memoryStore.writeDoc(relPath, content, { reason: "manual-ui" });
  });
  ipcMain.handle(IPC.memory.deleteDoc, (_event, relPath: unknown) => {
    if (typeof relPath !== "string" || !relPath.trim()) {
      throw new Error("memory:deleteDoc 参数非法");
    }
    return memoryStore.deleteDoc(relPath, "manual-ui-delete");
  });
  ipcMain.handle(
    IPC.memory.search,
    (_event, query: unknown, limit: unknown, includeArchive: unknown) => {
      if (typeof query !== "string") {
        throw new Error("memory:search 参数非法");
      }
      return memoryIndex.search(query, {
        limit: typeof limit === "number" && Number.isFinite(limit) ? limit : 12,
        minScore: 0.1,
        includeArchive: includeArchive === true,
      });
    },
  );
  ipcMain.handle(IPC.memory.reflectNow, () => memoryReflector.reflectNow());
  ipcMain.handle(IPC.memory.listSnapshots, () => memoryStore.listSnapshots());
  ipcMain.handle(IPC.memory.rollbackSnapshot, (_event, snapshotId: unknown) => {
    if (typeof snapshotId !== "string" || !snapshotId.trim()) {
      throw new Error("memory:rollbackSnapshot 参数非法");
    }
    return memoryStore.rollbackSnapshot(snapshotId);
  });
  ipcMain.handle(IPC.memory.restoreArchive, (_event, relPath: unknown) => {
    if (typeof relPath !== "string" || !relPath.trim()) {
      throw new Error("memory:restoreArchive 参数非法");
    }
    return memoryStore.restoreArchivedDoc(relPath, "manual-ui-restore");
  });
  ipcMain.handle(IPC.memory.openFolder, async () => {
    memoryStore.ensureInitialized();
    const root = memoryStore.getRootDir();
    const openError = await shell.openPath(root);
    return { ok: !openError, path: root };
  });
  ipcMain.handle(IPC.memory.status, () =>
    memoryStore.status(memoryReflector.isReflecting()),
  );

  const unsubscribeChannels = channels.onChanged(() => {
    broadcast(IPC.channels.changedEvent, channels.listViews());
  });
  ipcMain.handle(IPC.channels.list, (): ChannelView[] => channels.listViews());
  ipcMain.handle(IPC.channels.updateFeishu, (_event, raw: unknown) => {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      throw new Error("channels:updateFeishu 参数非法");
    }
    return channels.updateFeishu(raw as FeishuChannelSettingsPatch);
  });
  ipcMain.handle(IPC.channels.updateDingTalk, (_event, raw: unknown) => {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      throw new Error("channels:updateDingTalk 参数非法");
    }
    return channels.updateDingTalk(raw as DingTalkChannelSettingsPatch);
  });
  ipcMain.handle(IPC.channels.updateSlack, (_event, raw: unknown) => {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      throw new Error("channels:updateSlack 参数非法");
    }
    return channels.updateSlack(raw as SlackChannelSettingsPatch);
  });
  ipcMain.handle(IPC.channels.updateWeCom, (_event, raw: unknown) => {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      throw new Error("channels:updateWeCom 参数非法");
    }
    return channels.updateWeCom(raw as WeComChannelSettingsPatch);
  });
  ipcMain.handle(IPC.channels.updateTelegram, (_event, raw: unknown) => {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      throw new Error("channels:updateTelegram 参数非法");
    }
    return channels.updateTelegram(raw as TelegramChannelSettingsPatch);
  });
  ipcMain.handle(IPC.channels.updateQQ, (_event, raw: unknown) => {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      throw new Error("channels:updateQQ 参数非法");
    }
    return channels.updateQQ(raw as QQChannelSettingsPatch);
  });
  ipcMain.handle(IPC.channels.updateMilky, (_event, raw: unknown) => {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      throw new Error("channels:updateMilky 参数非法");
    }
    return channels.updateMilky(raw as MilkyChannelSettingsPatch);
  });
  ipcMain.handle(IPC.channels.updateOneBot, (_event, raw: unknown) => {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      throw new Error("channels:updateOneBot 参数非法");
    }
    return channels.updateOneBot(raw as OneBotChannelSettingsPatch);
  });
  ipcMain.handle(IPC.channels.updateGitHub, (_event, raw: unknown) => {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      throw new Error("channels:updateGitHub 参数非法");
    }
    return channels.updateGitHub(raw as GitHubChannelSettingsPatch);
  });
  ipcMain.handle(
    IPC.channels.testConnection,
    (_event, channelId: unknown, draft?: unknown) => {
      if (typeof channelId !== "string" || !channelId.trim()) {
        throw new Error("channels:testConnection 参数非法");
      }
      return channels.testConnection(
        channelId.trim(),
        typeof draft === "object" && draft !== null
          ? (draft as ChannelTestDraft)
          : undefined,
      );
    },
  );
  ipcMain.handle(
    IPC.channels.listGitHubRepos,
    (_event, draft?: unknown) => {
      return channels.listGitHubRepos(
        typeof draft === "object" && draft !== null
          ? (draft as Pick<ChannelTestDraft, "token" | "apiBaseUrl">)
          : undefined,
      );
    },
  );
  ipcMain.handle(IPC.channels.reconnect, (_event, channelId: unknown) => {
    if (typeof channelId !== "string" || !channelId.trim()) {
      throw new Error("channels:reconnect 参数非法");
    }
    return channels.reconnect(channelId.trim());
  });
  ipcMain.handle(IPC.channels.approvePairing, (_event, requestId: unknown) => {
    if (typeof requestId !== "string" || !requestId.trim()) {
      throw new Error("channels:approvePairing 参数非法");
    }
    return channels.approvePairing(requestId.trim());
  });
  ipcMain.handle(IPC.channels.rejectPairing, (_event, requestId: unknown) => {
    if (typeof requestId !== "string" || !requestId.trim()) {
      throw new Error("channels:rejectPairing 参数非法");
    }
    return channels.rejectPairing(requestId.trim());
  });
  ipcMain.handle(
    IPC.channels.removeAllowlistEntry,
    (_event, channelId: unknown, kind: unknown, entryId: unknown) => {
      if (
        typeof channelId !== "string" ||
        (kind !== "dm" && kind !== "group") ||
        typeof entryId !== "string"
      ) {
        throw new Error("channels:removeAllowlistEntry 参数非法");
      }
      return channels.removeAllowlistEntry(channelId, kind, entryId);
    },
  );
  ipcMain.handle(
    IPC.channels.forgetTarget,
    (_event, channelId: unknown, address: unknown) => {
      if (typeof channelId !== "string" || typeof address !== "string") {
        throw new Error("channels:forgetTarget 参数非法");
      }
      return channels.forgetTarget(channelId, address);
    },
  );

  ipcMain.handle(IPC.router.getTriage, () => triage.get());
  ipcMain.handle(IPC.router.setTriage, (_event, patch: unknown) => {
    if (typeof patch !== "object" || patch === null || Array.isArray(patch)) {
      throw new Error("router:setTriage 参数非法");
    }
    return triage.set(patch as TriagePolicyPatch);
  });
  ipcMain.handle(IPC.router.listSchedules, () => schedules.list());
  ipcMain.handle(IPC.router.listScheduleOccurrences, (_event, id: unknown) => {
    if (typeof id !== 'string') throw new Error('router:listScheduleOccurrences 参数非法');
    return schedules.occurrences(id);
  });
  ipcMain.handle(IPC.router.createSchedule, (_event, draft: unknown) => {
    if (!draft || typeof draft !== 'object' || Array.isArray(draft)) throw new Error('router:createSchedule 参数非法');
    return schedules.create(draft as RouterScheduleDraft);
  });
  ipcMain.handle(IPC.router.updateSchedule, (_event, id: unknown, patch: unknown) => {
    if (typeof id !== 'string' || !patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('router:updateSchedule 参数非法');
    return schedules.update(id, patch as RouterSchedulePatch);
  });
  ipcMain.handle(IPC.router.cancelSchedule, (_event, id: unknown) => {
    if (typeof id !== 'string') throw new Error('router:cancelSchedule 参数非法');
    return schedules.cancel(id);
  });
  if (realtimeFlows) {
    ipcMain.handle(IPC.router.listRealtimeFlows, () => realtimeFlows.list());
    ipcMain.handle(IPC.router.createRealtimeFlow, (_event, draft: unknown) => {
      if (!draft || typeof draft !== 'object' || Array.isArray(draft)) {
        throw new Error('router:createRealtimeFlow 参数非法');
      }
      return realtimeFlows.create(draft as RealtimeFlowDraft);
    });
    ipcMain.handle(IPC.router.updateRealtimeFlow, (_event, id: unknown, patch: unknown) => {
      if (typeof id !== 'string' || !patch || typeof patch !== 'object' || Array.isArray(patch)) {
        throw new Error('router:updateRealtimeFlow 参数非法');
      }
      return realtimeFlows.update(id, patch as RealtimeFlowPatch);
    });
    ipcMain.handle(IPC.router.pauseRealtimeFlow, (_event, id: unknown) => {
      if (typeof id !== 'string') throw new Error('router:pauseRealtimeFlow 参数非法');
      return realtimeFlows.pause(id);
    });
    ipcMain.handle(IPC.router.deleteRealtimeFlow, (_event, id: unknown) => {
      if (typeof id !== 'string') throw new Error('router:deleteRealtimeFlow 参数非法');
      return realtimeFlows.delete(id);
    });
    ipcMain.handle(IPC.router.testRealtimeFlow, (_event, spec: unknown) => {
      if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
        throw new Error('router:testRealtimeFlow 参数非法');
      }
      return realtimeFlows.test(spec as RealtimeFlowSpec);
    });
    ipcMain.handle(IPC.router.listRealtimeFlowTriggers, (_event, id: unknown, limit: unknown) => {
      if (typeof id !== 'string') throw new Error('router:listRealtimeFlowTriggers 参数非法');
      const safeLimit = typeof limit === 'number' ? limit : undefined;
      return realtimeFlows.listTriggers(id, safeLimit);
    });
    ipcMain.handle(IPC.router.listRealtimeFlowChecks, (_event, id: unknown, limit: unknown) => {
      if (typeof id !== 'string') throw new Error('router:listRealtimeFlowChecks 参数非法');
      const safeLimit = typeof limit === 'number' ? limit : undefined;
      return realtimeFlows.listChecks(id, safeLimit);
    });
    ipcMain.handle(IPC.router.getRealtimeWebhookBaseUrl, () =>
      realtimeFlows.getWebhookBaseUrl(),
    );
  }

  // Watchdog（W7）：看 + 问 + 调规则。没有"修"——修复由它自己按白名单发起。
  ipcMain.handle(IPC.watchdog.incidents, () =>
    watchdog.incidents.listRecent(50),
  );
  ipcMain.handle(IPC.watchdog.actions, () => watchdog.actions.listRecent(20));
  ipcMain.handle(IPC.watchdog.ask, (_event, question: unknown) => {
    if (typeof question !== "string")
      throw new Error("watchdog:ask 需要一个字符串");
    return watchdog.ask(question);
  });
  ipcMain.handle(IPC.watchdog.getPolicy, () => watchdog.policy.view());
  ipcMain.handle(IPC.watchdog.savePolicy, (_event, patch: unknown) => {
    if (typeof patch !== "object" || patch === null || Array.isArray(patch)) {
      throw new Error("watchdog:savePolicy 参数非法");
    }
    return watchdog.policy.save(patch);
  });
  ipcMain.handle(IPC.watchdog.getModel, () => watchdog.model.get());
  ipcMain.handle(IPC.watchdog.setModel, (_event, ref: unknown) => {
    if (ref === null) {
      const next = watchdog.model.set(null);
      watchdog.onModelChanged?.();
      return next;
    }
    if (typeof ref !== "object" || Array.isArray(ref))
      throw new Error("watchdog:setModel 参数非法");
    const input = ref as { providerId?: unknown; modelId?: unknown };
    if (
      typeof input.providerId !== "string" ||
      typeof input.modelId !== "string"
    ) {
      throw new Error("watchdog:setModel 需要 providerId 与 modelId");
    }
    const next = watchdog.model.set({
      providerId: input.providerId,
      modelId: input.modelId,
    });
    // 保存了就立刻生效：子进程手里那份配置是内存里的旧值。
    watchdog.onModelChanged?.();
    return next;
  });

  ipcMain.handle(IPC.facts.list, (_event, filter: unknown) => {
    const parsed = (
      typeof filter === "object" && filter !== null ? filter : {}
    ) as {
      threadId?: unknown;
    };
    // 只有两层：这条线自己的规定，或者整个工作台的规定。中间那两层（部门/项目）
    // 在库里已经没有对应的表了，留着参数只会让人以为它们还有用。
    if (typeof parsed.threadId === "string" && parsed.threadId) {
      return facts.current(
        [{ type: "thread" as const, id: parsed.threadId }],
        50,
      );
    }
    return facts.current([{ type: "global" as const }], 50);
  });
  ipcMain.handle(IPC.facts.write, (_event, input: unknown) => {
    if (typeof input !== "object" || input === null)
      throw new Error("facts:write 参数非法");
    const { scopeType, scopeId, subject, object, statement } = input as Record<
      string,
      unknown
    >;
    if (
      typeof subject !== "string" ||
      typeof object !== "string" ||
      typeof scopeType !== "string"
    ) {
      throw new Error("facts:write 需要 scopeType / subject / object");
    }
    const written = facts.write({
      scopeType: scopeType === "thread" ? "thread" : "global",
      scopeId: typeof scopeId === "string" ? scopeId : undefined,
      subject,
      object,
      statement: typeof statement === "string" ? statement : undefined,
    });
    return facts.current(
      written.scopeType === "global"
        ? [{ type: "global" as const }]
        : [{ type: written.scopeType, id: written.scopeId }],
      50,
    );
  });
  ipcMain.handle(IPC.facts.remove, (_event, id: unknown) => {
    if (typeof id !== "string" || !id.trim()) {
      throw new Error("facts:remove 需要有效 id");
    }
    return facts.remove(id);
  });

  // ── Work threads ───────────────────────────────────────────────────────
  ipcMain.handle(IPC.threads.start, (_event, goal: unknown) => {
    if (typeof goal !== "string" || goal.trim().length === 0) {
      throw new Error("threads:start 需要一个目标");
    }
    return startGoal(goal.trim());
  });
  ipcMain.handle(IPC.threads.list, (_event, limit: unknown) =>
    threads.listThreads({ limit: typeof limit === "number" ? limit : 50 }),
  );
  ipcMain.handle(IPC.threads.markRead, (_event, reportId: unknown) => {
    if (typeof reportId !== "string")
      throw new Error("threads:markRead 参数非法");
    threads.markReportRead(reportId);
  });
  ipcMain.handle(IPC.threads.decide, (_event, raw: unknown) => {
    if (typeof raw !== "object" || raw === null)
      throw new Error("threads:decide 参数非法");
    const draft = raw as Record<string, unknown>;
    if (typeof draft.reportId !== "string")
      throw new Error("threads:decide 需要 reportId");
    if (typeof draft.threadId !== "string")
      throw new Error("threads:decide 需要 threadId");
    if (draft.decision !== "approve" && draft.decision !== "rework") {
      throw new Error("threads:decide 需要 decision（approve / rework）");
    }
    const result = work.decideThread(
      draft.threadId,
      draft.decision,
      typeof draft.note === "string" ? draft.note : undefined,
      draft.reportId,
    );
    if (!result.ok) throw new Error(result.error);
    return result.thread;
  });
  /*
   * MCP 的那一页（M2）。配置存在 `<userData>/mcp.json`——那是 MCP 生态的公共格式，
   * 手写得、能进版本库；设置页只是它的编辑器，不是它的所有者。
   *
   * 改完之后必须做两件事：关掉旧连接（配置变了，那些进程已经没有意义），并把执行体的
   * 注册表作废（工具是在建注册表时装的）。不然界面上改了、活里还是旧的。
   */
  const mcpOptions = () => ({ userDataDir: appPaths.userData });
  const reloadMcp = async () => {
    await closeAllMcpConnections();
    await work.invalidateAllHarnesses();
  };

  ipcMain.handle(IPC.mcp.list, () => ({
    ...listServers(mcpOptions()),
    npxAvailable: isSystemNpxAvailable(),
  }));
  ipcMain.handle(IPC.mcp.save, async (_event, raw: unknown) => {
    const { config, secrets } = draftToMcpConfig(raw);
    const result = saveServer(mcpOptions(), config, secrets);
    await reloadMcp();
    return result;
  });
  ipcMain.handle(IPC.mcp.setEnabled, async (_event, raw: unknown) => {
    if (typeof raw !== "object" || raw === null) throw new Error("mcp:setEnabled 参数非法");
    const draft = raw as Record<string, unknown>;
    if (typeof draft.name !== "string" || typeof draft.enabled !== "boolean") {
      throw new Error("mcp:setEnabled 需要服务器名和布尔值");
    }
    const result = setServerEnabled(mcpOptions(), draft.name.trim(), draft.enabled);
    await reloadMcp();
    return result;
  });
  ipcMain.handle(IPC.mcp.setAutoApprove, async (_event, raw: unknown) => {
    if (typeof raw !== "object" || raw === null) throw new Error("mcp:setAutoApprove 参数非法");
    const draft = raw as Record<string, unknown>;
    if (typeof draft.name !== "string" || typeof draft.enabled !== "boolean") {
      throw new Error("mcp:setAutoApprove 需要服务器名和布尔值");
    }
    const result = setAutoApprove(mcpOptions(), draft.name.trim(), draft.enabled);
    await reloadMcp();
    return result;
  });
  ipcMain.handle(IPC.mcp.listTools, async (_event, name: unknown) => {
    if (typeof name !== 'string' || !name.trim()) throw new Error('mcp:listTools 需要服务器名');
    return listTools(mcpOptions(), name.trim());
  });
  ipcMain.handle(IPC.mcp.setToolAutoApprove, async (_event, raw: unknown) => {
    if (typeof raw !== 'object' || raw === null) throw new Error('mcp:setToolAutoApprove 参数非法');
    const draft = raw as Record<string, unknown>;
    if (typeof draft.server !== 'string' || typeof draft.tool !== 'string' ||
      (typeof draft.enabled !== 'boolean' && draft.enabled !== null)) {
      throw new Error('mcp:setToolAutoApprove 参数非法');
    }
    const result = await setToolAutoApprove(mcpOptions(), draft.server.trim(), draft.tool, draft.enabled);
    await reloadMcp();
    return result;
  });
  ipcMain.handle(IPC.mcp.resetToolApprovals, async (_event, raw: unknown) => {
    if (typeof raw !== 'object' || raw === null) throw new Error('mcp:resetToolApprovals 参数非法');
    const draft = raw as Record<string, unknown>;
    if (typeof draft.server !== 'string' || typeof draft.enabled !== 'boolean') {
      throw new Error('mcp:resetToolApprovals 参数非法');
    }
    const result = resetToolApprovals(mcpOptions(), draft.server.trim(), draft.enabled);
    await reloadMcp();
    return result;
  });
  ipcMain.handle(IPC.mcp.remove, async (_event, name: unknown) => {
    if (typeof name !== "string" || !name.trim())
      throw new Error("mcp:remove 需要服务器名");
    const result = removeServer(mcpOptions(), name.trim());
    await reloadMcp();
    return result;
  });
  const mcpConfigFor = (name: unknown): McpServerConfig => {
    if (typeof name !== "string" || !name.trim())
      throw new Error("mcp 需要服务器名");
    const config = readMcpConfig({
      userDataDir: appPaths.userData,
    }).servers.find((server) => server.name === name.trim());
    if (!config) throw new Error(`没有这个服务器：${name}`);
    return config;
  };
  ipcMain.handle(IPC.mcp.test, async (_event, name: unknown) => {
    const config = mcpConfigFor(name);
    clearMcpFailureBackoff(config.name);
    return testServer(config, undefined, appPaths.userData);
  });

  ipcMain.handle(IPC.mcp.login, async (_event, name: unknown) => {
    const config = mcpConfigFor(name);
    if (!isHttp(config))
      throw new Error(
        "只有 HTTP 服务器需要登录：stdio 的凭据在它自己的环境变量里",
      );
    const store = new McpAuthStore(authFile(appPaths.userData), config.name);
    const result = await loginMcp(config, {
      store,
      openBrowser: (url) => shell.openExternal(url),
    });
    if (!result.ok) throw new Error(result.error);
    await reloadMcp();
    return listServers(mcpOptions());
  });
  ipcMain.handle(IPC.mcp.cancelLogin, (_event, name: unknown) => {
    if (typeof name !== "string" || !name.trim()) {
      throw new Error("mcp:cancelLogin 需要服务器名");
    }
    return { ok: cancelMcpLogin(name.trim()) };
  });
  ipcMain.handle(IPC.mcp.completeLoginWithUrl, (_event, raw: unknown) => {
    if (typeof raw !== "object" || raw === null) {
      throw new Error("mcp:completeLoginWithUrl 参数非法");
    }
    const payload = raw as Record<string, unknown>;
    if (typeof payload.name !== "string" || typeof payload.redirectUrl !== "string") {
      throw new Error("mcp:completeLoginWithUrl 需要服务器名与回调链接");
    }
    return { ok: submitMcpLoginRedirectUrl(payload.name.trim(), payload.redirectUrl) };
  });
  ipcMain.handle(IPC.mcp.logout, async (_event, name: unknown) => {
    const config = mcpConfigFor(name);
    new McpAuthStore(authFile(appPaths.userData), config.name).clear();
    await reloadMcp();
    return listServers(mcpOptions());
  });
  ipcMain.handle(IPC.mcp.connectPreset, async (_event, raw: unknown) => {
    if (typeof raw !== "object" || raw === null) {
      throw new Error("mcp:connectPreset 参数非法");
    }
    const payload = raw as Record<string, unknown>;
    if (typeof payload.presetId !== "string" || !payload.presetId.trim()) {
      throw new Error("mcp:connectPreset 需要 presetId");
    }
    const result = await connectPresetServer(
      mcpOptions(),
      {
        presetId: payload.presetId.trim(),
        ...(typeof payload.secretValue === "string"
          ? { secretValue: payload.secretValue }
          : {}),
      },
      { openBrowser: (url) => shell.openExternal(url) },
    );
    if (result.ok) await reloadMcp();
    return result;
  });
  ipcMain.handle(IPC.mcp.importJson, async (_event, rawJson: unknown) => {
    if (typeof rawJson !== "string" || !rawJson.trim()) {
      throw new Error("请粘贴合法的 mcpServers JSON 配置");
    }
    const result = importServersFromJson(mcpOptions(), rawJson);
    if (result.imported.length > 0) await reloadMcp();
    return result;
  });

  if (browser) {
    const browserBroadcast = () => broadcast(IPC.browser.changedEvent, browser.status());
    ipcMain.handle(IPC.browser.status, () => browser.status());
    ipcMain.handle(IPC.browser.install, async () => {
      try {
        const result = await browser.installBrowser((progress) => {
          browserBroadcast();
          broadcast(IPC.browser.installProgressEvent, progress);
        });
        await work.invalidateAllHarnesses();
        return result;
      } finally {
        broadcast(IPC.browser.installProgressEvent, null);
        browserBroadcast();
      }
    });
    ipcMain.handle(IPC.browser.uninstall, async (_event, request: unknown) => {
      const options = request && typeof request === 'object'
        ? request as { deleteProfile?: unknown; deleteBrowserCache?: unknown }
        : { deleteProfile: request };
      const result = await browser.uninstallBrowser(options.deleteProfile === true, options.deleteBrowserCache === true);
      browserBroadcast();
      await work.invalidateAllHarnesses();
      return result;
    });
    ipcMain.handle(IPC.browser.doctor, () => { const result = browser.doctor(); browserBroadcast(); return result; });
    ipcMain.handle(IPC.browser.getSettings, () => browser.settings());
    ipcMain.handle(IPC.browser.setSettings, async (_event, patch: unknown) => {
      if (!patch || typeof patch !== 'object') throw new Error('browser:setSettings 参数非法');
      const result = browser.setSettings(patch as Record<string, unknown>);
      await work.invalidateAllHarnesses();
      browserBroadcast();
      return result;
    });
    ipcMain.handle(IPC.browser.show, (_event, taskId: unknown) => {
      if (typeof taskId !== 'string' || !taskId.trim()) throw new Error('browser:show 需要 taskId');
      return browser.show(taskId);
    });
    ipcMain.handle(IPC.browser.hide, (_event, taskId: unknown) => browser.hide(typeof taskId === 'string' ? taskId : undefined));
    ipcMain.handle(IPC.browser.capturePreview, async (_event, request: unknown) => {
      const taskId =
        typeof request === 'string'
          ? request
          : request && typeof request === 'object' && typeof (request as { taskId?: unknown }).taskId === 'string'
            ? (request as { taskId: string }).taskId
            : '';
      if (!taskId.trim()) throw new Error('browser:capturePreview 需要 taskId');
      const selector =
        request && typeof request === 'object' && typeof (request as { selector?: unknown }).selector === 'string'
          ? (request as { selector: string }).selector.trim() || undefined
          : undefined;
      return browser.capturePreview(taskId.trim(), selector);
    });
    ipcMain.handle(IPC.browser.openWindow, async (_event, url: unknown) => {
      const result = await browser.openWindow(typeof url === 'string' && url.trim() ? url.trim() : undefined);
      browserBroadcast();
      return result;
    });
    ipcMain.handle(IPC.browser.testConnection, async () => {
      const result = await browser.testConnection();
      browserBroadcast();
      return result;
    });
    ipcMain.handle(IPC.browser.resetProfile, (_event, userId: unknown) => browser.resetProfile(typeof userId === 'string' && userId.trim() ? userId : 'user'));
  }

  if (desktop) {
    const desktopBroadcast = () => broadcast(IPC.desktop.changedEvent, desktop.status());
    ipcMain.handle(IPC.desktop.status, () => desktop.status());
    ipcMain.handle(IPC.desktop.install, async () => {
      try {
        const result = await desktop.installRuntime((progress) => {
          desktopBroadcast();
          broadcast(IPC.desktop.installProgressEvent, progress);
        });
        await work.invalidateAllHarnesses();
        return result;
      } finally {
        broadcast(IPC.desktop.installProgressEvent, null);
        desktopBroadcast();
      }
    });
    ipcMain.handle(IPC.desktop.uninstall, async (_event, deleteRuntime: unknown) => { const result = await desktop.uninstallRuntime(deleteRuntime !== false); desktopBroadcast(); await work.invalidateAllHarnesses(); return result; });
    ipcMain.handle(IPC.desktop.doctor, () => { const result = desktop.doctor(); desktopBroadcast(); return result; });
    ipcMain.handle(IPC.desktop.permissions, async () => { const result = await desktop.permissions(); desktopBroadcast(); return result; });
    ipcMain.handle(IPC.desktop.permissionsGuide, async () => { const result = await desktop.permissionsGuide(); desktopBroadcast(); return result; });
    ipcMain.handle(IPC.desktop.getSettings, () => desktop.settings());
    ipcMain.handle(IPC.desktop.setSettings, async (_event, patch: unknown) => {
      if (!patch || typeof patch !== 'object') throw new Error('desktop:setSettings 参数非法');
      const next = desktop.setSettings(patch as Record<string, unknown>);
      await work.invalidateAllHarnesses();
      desktopBroadcast();
      return next;
    });
    ipcMain.handle(IPC.desktop.listApps, () => desktop.listApps());
    ipcMain.handle(IPC.desktop.listWindows, () => desktop.listWindows());
    ipcMain.handle(IPC.desktop.inspect, (_event, taskId: unknown) => {
      if (typeof taskId !== 'string' || !taskId.trim()) throw new Error('desktop:inspect 需要 taskId');
      return desktop.inspect({ taskId, workerId: 'inspector' });
    });
    ipcMain.handle(IPC.desktop.show, (_event, taskId: unknown) => desktop.show(typeof taskId === 'string' ? taskId : ''));
    ipcMain.handle(IPC.desktop.hide, (_event, taskId: unknown) => desktop.hide(typeof taskId === 'string' ? taskId : undefined));
    ipcMain.handle(IPC.desktop.capturePreview, (_event, request: unknown) => {
      const taskId =
        typeof request === 'string'
          ? request
          : request && typeof request === 'object' && typeof (request as { taskId?: unknown }).taskId === 'string'
            ? (request as { taskId: string }).taskId
            : '';
      if (!taskId.trim()) throw new Error('desktop:capturePreview 需要 taskId');
      const appId =
        request && typeof request === 'object' && typeof (request as { appId?: unknown }).appId === 'string'
          ? (request as { appId: string }).appId.trim() || undefined
          : undefined;
      return desktop.capturePreview(taskId.trim(), appId);
    });
  }

  let unsubscribeDouyin: (() => void) | undefined;
  if (douyin) {
    const douyinBroadcast = () => broadcast(IPC.douyin.changedEvent, douyin.status());
    unsubscribeDouyin = douyin.onChanged((status) => broadcast(IPC.douyin.changedEvent, status));
    ipcMain.handle(IPC.douyin.status, () => douyin.status());
    ipcMain.handle(IPC.douyin.install, async () => {
      try {
        const result = await douyin.install((progress) => {
          douyinBroadcast();
          broadcast(IPC.douyin.installProgressEvent, progress);
        });
        piSkills.invalidateCache();
        await work.invalidateAllHarnesses();
        return result;
      } finally {
        broadcast(IPC.douyin.installProgressEvent, null);
        douyinBroadcast();
      }
    });
    ipcMain.handle(IPC.douyin.uninstall, async (_event, deleteConfig: unknown) => {
      const result = douyin.uninstall(deleteConfig === true);
      piSkills.invalidateCache();
      await work.invalidateAllHarnesses();
      douyinBroadcast();
      return result;
    });
    ipcMain.handle(IPC.douyin.checkUpdate, async () => {
      const result = await douyin.checkUpdate();
      douyinBroadcast();
      return result;
    });
    ipcMain.handle(IPC.douyin.upgrade, async () => {
      try {
        const result = await douyin.upgrade((progress) => {
          douyinBroadcast();
          broadcast(IPC.douyin.installProgressEvent, progress);
        });
        piSkills.invalidateCache();
        await work.invalidateAllHarnesses();
        return result;
      } finally {
        broadcast(IPC.douyin.installProgressEvent, null);
        douyinBroadcast();
      }
    });
    ipcMain.handle(IPC.douyin.getSettings, () => douyin.settings());
    ipcMain.handle(IPC.douyin.setSettings, async (_event, patch: unknown) => {
      if (!patch || typeof patch !== "object") throw new Error("douyin:setSettings 参数非法");
      const next = douyin.setSettings(patch as Record<string, unknown>);
      piSkills.invalidateCache();
      await work.invalidateAllHarnesses();
      douyinBroadcast();
      return next;
    });
    ipcMain.handle(IPC.douyin.beginLogin, async (_event, force: unknown) => {
      const res = await douyin.beginLogin(force === true);
      const { qrImagePath: _internalQrPath, ...safe } = res;
      douyinBroadcast();
      return safe;
    });
    ipcMain.handle(IPC.douyin.completeLogin, async () => {
      const res = await douyin.completeLogin();
      douyinBroadcast();
      return res;
    });
    ipcMain.handle(IPC.douyin.refreshTakeoverQr, async (_event, taskId: unknown) => {
      if (typeof taskId !== "string" || !taskId.trim()) {
        throw new Error("douyin:refreshTakeoverQr 需要 taskId");
      }
      const res = await douyin.refreshTakeoverQr(taskId.trim());
      douyinBroadcast();
      return res;
    });
    ipcMain.handle(IPC.douyin.logout, async () => {
      const result = await douyin.logout();
      douyinBroadcast();
      return result;
    });
  }

  ipcMain.handle(IPC.threads.answer, async (_event, raw: unknown) => {
    if (typeof raw !== "object" || raw === null)
      throw new Error("threads:answer 参数非法");
    const draft = raw as Record<string, unknown>;
    if (typeof draft.reportId !== "string")
      throw new Error("threads:answer 需要 reportId");
    if (typeof draft.text !== "string")
      throw new Error("threads:answer 需要 text");
    if (draft.allow !== undefined && typeof draft.allow !== "boolean") {
      throw new Error("threads:answer 的 allow 只能是 true / false");
    }
    if (
      draft.scope !== undefined &&
      draft.scope !== "once" &&
      draft.scope !== "task" &&
      draft.scope !== "always"
    ) {
      throw new Error("threads:answer 的 scope 非法");
    }
    const result = await work.answerFor({
      reportId: draft.reportId,
      text: draft.text,
      ...(typeof draft.allow === "boolean" ? { allow: draft.allow } : {}),
      ...(draft.scope ? { scope: draft.scope as ApprovalPermitScope } : {}),
    });
    if (!result.ok) throw new Error(result.error);
    return result.delivered;
  });
  ipcMain.handle(IPC.threads.close, (_event, threadId: unknown) => {
    if (typeof threadId !== "string") throw new Error("threads:close 参数非法");
    return threads.setState(threadId, "done");
  });

  ipcMain.handle(
    IPC.artifacts.read,
    (_event, taskId: unknown, relPath: unknown) => {
      if (typeof taskId !== "string" || typeof relPath !== "string") {
        throw new Error("artifacts:read 参数非法");
      }
      const task = work.getTask(taskId);
      if (!task) return { ok: false, error: "未知任务" };
      return readImageArtifact(workspaceRoot, task.workspaceRelPath, relPath);
    },
  );

  ipcMain.handle(IPC.chatMedia.register, async (_event, input: unknown) => {
    if (!input || typeof input !== 'object') return { ok: false, error: '参数非法' };
    const value = input as Record<string, unknown>;
    if (!['image', 'video', 'audio'].includes(String(value.kind))) return { ok: false, error: '媒体类型非法' };
    try {
      const kind = value.kind as 'image' | 'video' | 'audio';
      if (typeof value.url === 'string') {
        const rawUrl = value.url.trim();
        if (rawUrl.startsWith('opc-file://local?') || /^file:\/\//i.test(rawUrl)) {
          let localPath: string | null = null;
          if (rawUrl.startsWith('opc-file://local?')) {
            localPath = new URL(rawUrl).searchParams.get('path');
          } else {
            const parsedFile = new URL(rawUrl);
            localPath = decodeURIComponent(parsedFile.pathname);
            if (process.platform === 'win32' && /^\/[A-Za-z]:/.test(localPath)) {
              localPath = localPath.slice(1);
            }
          }
          if (!localPath) return { ok: false, error: '本地媒体路径无效' };
          const realTarget = fs.realpathSync(path.resolve(localPath));
          const realWorkspace = fs.realpathSync(path.resolve(workspaceRoot));
          if (realTarget !== realWorkspace && !realTarget.startsWith(`${realWorkspace}${path.sep}`)) {
            return { ok: false, error: '媒体文件不在授权工作区内' };
          }
          return { ok: true, url: registerLocalMediaFile(realTarget, kind) };
        }
        return { ok: true, url: await registerRemoteMedia(rawUrl, kind) };
      }
      if (typeof value.messageId === 'string' && typeof value.attachmentId === 'string') {
        if (!docPreview) return { ok: false, error: '文档服务未启用' };
        const conversationId =
          typeof value.conversationId === 'string' && value.conversationId.trim()
            ? value.conversationId.trim()
            : undefined;
        const resolved = docPreview.resolveSourceFile({
          kind: 'attachment',
          messageId: value.messageId,
          attachmentId: value.attachmentId,
          ...(conversationId ? { conversationId } : {}),
        });
        if (!resolved.ok) return { ok: false, error: resolved.error };
        return { ok: true, url: registerLocalMediaFile(resolved.filePath, kind) };
      }
      if (typeof value.taskId !== 'string' || typeof value.relPath !== 'string') return { ok: false, error: '媒体来源非法' };
      const normalizedRelPath = value.relPath.replace(/\\/g, '/').replace(/^\.\//, '');
      const task = work.getTask(value.taskId);
      if (
        !task ||
        !task.artifacts.some(
          (artifact) => artifact.relPath.replace(/\\/g, '/').replace(/^\.\//, '') === normalizedRelPath,
        )
      ) {
        return { ok: false, error: '任务产物未登记' };
      }
      return { ok: true, url: registerArtifactMedia(value.taskId, task.workspaceRelPath, normalizedRelPath, kind, workspaceRoot) };
    } catch (error) { return { ok: false, error: error instanceof Error ? error.message : String(error) }; }
  });

  ipcMain.handle(
    IPC.artifacts.saveAs,
    async (event, taskId: unknown, relPath: unknown) => {
      if (typeof taskId !== "string" || typeof relPath !== "string") {
        throw new Error("artifacts:saveAs 参数非法");
      }
      const task = work.getTask(taskId);
      if (!task) return { ok: false, error: "未知任务" };

      if (!task.artifacts.some((artifact) => artifact.relPath === relPath)) return { ok: false, error: '任务产物未登记' };
      const source = path.resolve(workspaceRoot, task.workspaceRelPath, relPath);
      const taskDir = path.resolve(workspaceRoot, task.workspaceRelPath);
      if (source !== taskDir && !source.startsWith(`${taskDir}${path.sep}`)) return { ok: false, error: '路径越界' };
      const stat = fs.statSync(source, { throwIfNoEntry: false });
      if (!stat?.isFile()) return { ok: false, error: '文件不存在' };

      const window = BrowserWindow.fromWebContents(event.sender);
      const result = await dialog.showSaveDialog(window ?? undefined!, {
        defaultPath: path.basename(relPath),
      });
      if (result.canceled || !result.filePath)
        return { ok: false, error: "已取消" };

      fs.copyFileSync(source, result.filePath);
      return { ok: true, path: result.filePath };
    },
  );

  ipcMain.handle(
    IPC.artifacts.delete,
    async (_event, taskId: unknown, relPath: unknown) => {
      if (typeof taskId !== "string" || typeof relPath !== "string") {
        throw new Error("artifacts:delete 参数非法");
      }
      const res = await work.deleteArtifacts([{ taskId, relPath }], {
        trashFile: (absPath) => shell.trashItem(absPath),
      });
      if (!res.ok) {
        return { ok: false, error: res.failed[0]?.error ?? "删除失败" };
      }
      return { ok: true, trashed: true };
    },
  );

  ipcMain.handle(
    IPC.artifacts.deleteBatch,
    async (_event, rawItems: unknown) => {
      if (!Array.isArray(rawItems) || rawItems.length > 200) {
        throw new Error("artifacts:deleteBatch 参数非法");
      }
      const items: Array<{ taskId: string; relPath: string }> = [];
      for (const entry of rawItems) {
        if (
          !entry ||
          typeof entry !== "object" ||
          typeof (entry as { taskId?: unknown }).taskId !== "string" ||
          typeof (entry as { relPath?: unknown }).relPath !== "string"
        ) {
          throw new Error("artifacts:deleteBatch 条目格式非法");
        }
        items.push({
          taskId: (entry as { taskId: string }).taskId,
          relPath: (entry as { relPath: string }).relPath,
        });
      }
      return work.deleteArtifacts(items, {
        trashFile: (absPath) => shell.trashItem(absPath),
      });
    },
  );

  if (docPreview) {
    ipcMain.handle(IPC.docPreview.openSession, (_event, source: unknown) => {
      if (!isDocPreviewSource(source)) throw new Error("docPreview:openSession 参数非法");
      return docPreview.openSession(source);
    });
    ipcMain.handle(IPC.docPreview.closeSession, (_event, sessionId: unknown) => {
      if (typeof sessionId !== "string" || !sessionId.trim()) return;
      docPreview.closeSession(sessionId);
    });
    ipcMain.handle(IPC.docPreview.readSpreadsheetPage, (_event, input: unknown) => {
      if (!input || typeof input !== "object") {
        throw new Error("docPreview:readSpreadsheetPage 参数非法");
      }
      const value = input as Record<string, unknown>;
      if (typeof value.sessionId !== "string" || !value.sessionId.trim()) {
        throw new Error("docPreview:readSpreadsheetPage 需要 sessionId");
      }
      return docPreview.readSpreadsheetPage({
        sessionId: value.sessionId,
        ...(typeof value.sheetIndex === "number" ? { sheetIndex: value.sheetIndex } : {}),
        ...(typeof value.offset === "number" ? { offset: value.offset } : {}),
        ...(typeof value.limit === "number" ? { limit: value.limit } : {}),
      });
    });
    ipcMain.handle(IPC.docPreview.openExternal, (_event, source: unknown) => {
      if (!isDocPreviewSource(source)) throw new Error("docPreview:openExternal 参数非法");
      return docPreview.openExternal(source);
    });
    ipcMain.handle(IPC.docPreview.saveAs, async (event, source: unknown) => {
      if (!isDocPreviewSource(source)) throw new Error("docPreview:saveAs 参数非法");
      const resolved = docPreview.resolveSourceFile(source);
      if (!resolved.ok) return { ok: false, error: resolved.error };
      const window = BrowserWindow.fromWebContents(event.sender);
      const result = await dialog.showSaveDialog(window ?? undefined!, {
        defaultPath: resolved.fileName,
      });
      if (result.canceled || !result.filePath) {
        return { ok: false, error: "已取消" };
      }
      fs.copyFileSync(resolved.filePath, result.filePath);
      return { ok: true, path: result.filePath };
    });
  }

  ipcMain.handle(
    IPC.auth.answer,
    (_event, promptId: unknown, value: unknown) => {
      if (typeof promptId !== "string") throw new Error("auth:answer 参数非法");
      const resolve = pending.get(promptId);
      if (!resolve) return;
      pending.delete(promptId);
      resolve(typeof value === "string" ? value : null);
    },
  );

  ipcMain.handle(
    IPC.auth.login,
    async (_event, providerId: unknown, type: unknown) => {
      if (
        typeof providerId !== "string" ||
        (type !== "oauth" && type !== "apiKey")
      ) {
        throw new Error("auth:login 参数非法");
      }
      const result = await auth.login(
        providerId,
        type === "oauth" ? "oauth" : "api_key",
        authBridge,
      );
      if (result.ok) {
        await models.ensureCatalogProvider(providerId);
        await work.invalidateAllHarnesses();
      }
      return result;
    },
  );

  ipcMain.handle(IPC.auth.cancel, (_event, providerId: unknown) => {
    if (typeof providerId !== "string") throw new Error("auth:cancel 参数非法");
    auth.cancel(providerId);
  });

  ipcMain.handle(IPC.auth.logout, async (_event, providerId: unknown) => {
    if (typeof providerId !== "string") throw new Error("auth:logout 参数非法");
    const result = await auth.logout(providerId);
    if (result.ok) {
      models.invalidateLiveModels();
      await work.invalidateAllHarnesses();
    }
    return result;
  });

  ipcMain.handle(IPC.auth.status, () => auth.status());

  ipcMain.handle(IPC.models.getThinking, () => models.getThinking());
  ipcMain.handle(
    IPC.models.applyBuiltinPricing,
    async (_event, providerId: unknown) => {
      if (typeof providerId !== "string")
        throw new Error("models:applyBuiltinPricing 参数非法");
      const applied = await models.applyBuiltinPricing(providerId);
      watchdog.onModelChanged?.();
      await work.invalidateAllHarnesses();
      try {
        const mode = billingSettings.get().pricingMode;
        if (mode !== "provider_only") {
          const resolver = await models.createPricingResolver();
          usage.repriceUnpricedCalls(resolver, mode);
        }
      } catch {
        // Best-effort repricing after applying official catalog prices.
      }
      return applied;
    },
  );

  ipcMain.handle(IPC.models.setThinking, (_event, level: unknown) => {
    if (level !== null && typeof level !== "string")
      throw new Error("models:setThinking 参数非法");
    return models.setThinking(level);
  });

  ipcMain.handle(IPC.models.getRouterThinking, () =>
    models.getRouterThinking(),
  );
  ipcMain.handle(IPC.models.setRouterThinking, (_event, level: unknown) => {
    if (level !== null && typeof level !== "string") {
      throw new Error("models:setRouterThinking 参数非法");
    }
    return models.setRouterThinking(level);
  });

  ipcMain.handle(IPC.models.setCompaction, (_event, next: unknown) => {
    if (!isCompaction(next)) throw new Error("models:setCompaction 参数非法");
    return models.setCompaction(next);
  });
  ipcMain.handle(
    IPC.models.setModelContext,
    (_event, providerId: unknown, modelId: unknown, contextWindow: unknown) => {
      if (
        typeof providerId !== "string" ||
        typeof modelId !== "string" ||
        typeof contextWindow !== "number"
      ) {
        throw new Error("models:setModelContext 参数非法");
      }
      return models.setModelContext(providerId, modelId, contextWindow);
    },
  );

  ipcMain.handle(
    IPC.work.setIssueMeta,
    (_event, taskId: unknown, patch: unknown) => {
      if (
        typeof taskId !== "string" ||
        typeof patch !== "object" ||
        patch === null
      ) {
        throw new Error("work:setIssueMeta 参数非法");
      }
      const { priority, labels, dueAt } = patch as Record<string, unknown>;
      return work.setIssueMeta(taskId, {
        priority:
          typeof priority === "string" &&
          ["P0", "P1", "P2", "P3"].includes(priority)
            ? (priority as "P0" | "P1" | "P2" | "P3")
            : undefined,
        labels: Array.isArray(labels)
          ? labels.filter((label): label is string => typeof label === "string")
          : undefined,
        dueAt:
          dueAt === null ? null : typeof dueAt === "number" ? dueAt : undefined,
      });
    },
  );
  ipcMain.handle(
    IPC.work.linkTasks,
    (_event, fromId: unknown, toId: unknown, type: unknown) => {
      if (typeof fromId !== "string" || typeof toId !== "string") {
        throw new Error("work:linkTasks 参数非法");
      }
      const kind =
        type === "duplicates" || type === "relates" ? type : "blocks";
      // An empty fromId unlinks — one channel, no separate delete verb to get wrong.
      return fromId === ""
        ? work.unlinkTasks("", toId, kind)
        : work.linkTasks(fromId, toId, kind);
    },
  );
  ipcMain.handle(IPC.work.listTasks, (_event, limit: unknown) =>
    work.listTasks(typeof limit === "number" ? limit : undefined),
  );
  ipcMain.handle(
    IPC.work.userDecision,
    (_event, taskId: unknown, decision: unknown, reason: unknown) => {
      if (
        typeof taskId !== "string" ||
        (decision !== "approve" && decision !== "reject")
      ) {
        throw new Error("work:userDecision 参数非法");
      }
      return work.userDecision(
        taskId,
        decision,
        typeof reason === "string" ? reason : undefined,
      );
    },
  );
  ipcMain.handle(IPC.work.subtasks, (_event, taskId: unknown) => {
    if (typeof taskId !== "string") throw new Error("work:subtasks 参数非法");
    return work.listSubtasks(taskId);
  });

  ipcMain.handle(IPC.work.trace, (_event, taskId: unknown, limit: unknown) => {
    if (typeof taskId !== "string") throw new Error("work:trace 参数非法");
    return work.listTrace(
      taskId,
      typeof limit === "number" ? limit : undefined,
    );
  });

  ipcMain.handle(IPC.work.createTask, (_event, input: unknown) => {
    if (!isCreateTaskInput(input)) throw new Error("work:createTask 参数非法");
    return work.createTask(input);
  });

  ipcMain.handle(IPC.work.runTask, (_event, taskId: unknown) => {
    if (typeof taskId !== "string") throw new Error("work:runTask 参数非法");
    work.runTask(taskId);
  });

  if (observatory) {
    ipcMain.handle(IPC.observatory.snapshot, () => observatory.snapshot());
    ipcMain.handle(IPC.observatory.taskDetail, (_event, taskId: unknown) => {
      if (typeof taskId !== "string" || !taskId.trim()) {
        throw new Error("observatory:taskDetail 需要 taskId");
      }
      return observatory.taskDetail(taskId);
    });
    ipcMain.handle(IPC.observatory.openWorkspace, (_event, taskId: unknown) => {
      if (typeof taskId !== "string" || !taskId.trim()) {
        throw new Error("observatory:openWorkspace 需要 taskId");
      }
      return observatory.openWorkspace(taskId);
    });
    ipcMain.handle(
      IPC.observatory.revealArtifact,
      (_event, taskId: unknown, relPath: unknown) => {
        if (typeof taskId !== "string" || typeof relPath !== "string" || !relPath.trim()) {
          throw new Error("observatory:revealArtifact 参数非法");
        }
        return observatory.revealArtifact(taskId, relPath);
      },
    );
  }

  if (wallpaper) {
    ipcMain.handle(IPC.wallpaper.choose, (event) => {
      const window = BrowserWindow.fromWebContents(event.sender);
      return wallpaper.choose(window);
    });
    ipcMain.handle(IPC.wallpaper.importFile, (_event, sourcePath: unknown) => {
      if (typeof sourcePath !== "string" || !sourcePath.trim()) {
        throw new Error("wallpaper:importFile 需要文件路径");
      }
      return wallpaper.importFromPath(sourcePath);
    });
    ipcMain.handle(IPC.wallpaper.savePoster, (_event, raw: unknown) => {
      if (typeof raw !== "object" || raw === null) {
        throw new Error("wallpaper:savePoster 参数非法");
      }
      const input = raw as Record<string, unknown>;
      if (typeof input.filename !== "string" || typeof input.dataUrl !== "string") {
        throw new Error("wallpaper:savePoster 参数缺少 filename/dataUrl");
      }
      return wallpaper.savePoster({
        filename: input.filename,
        dataUrl: input.dataUrl,
        ...(typeof input.width === "number" ? { width: input.width } : {}),
        ...(typeof input.height === "number" ? { height: input.height } : {}),
        ...(typeof input.durationSec === "number" ? { durationSec: input.durationSec } : {}),
      });
    });
    ipcMain.handle(IPC.wallpaper.getCurrent, () => wallpaper.getCurrent());
    ipcMain.handle(IPC.wallpaper.clear, () => wallpaper.clear());
  }

  ipcMain.handle(IPC.wallpaper.getPowerState, (): WallpaperPowerState =>
    getWallpaperPowerState?.() ?? {
      windowVisible: true,
      windowFocused: true,
      windowMinimized: false,
      systemSuspended: false,
      onBattery: false,
    },
  );

  const unsubscribeNotificationActions =
    notifications?.subscribeAction((event) =>
      broadcast(IPC.notifications.actionEvent, event),
    ) ?? (() => undefined);

  const defaultNotificationStatus = (): NotificationStatus => ({
    supported: false,
    platform:
      process.platform === "darwin" || process.platform === "win32"
        ? process.platform
        : "linux",
    settings: {
      enabled: false,
      when: "background",
      sound: true,
      showPreview: true,
      attentionCue: true,
      events: { needsAction: true, replies: true, errors: true },
    },
  });

  ipcMain.handle(IPC.notifications.getStatus, (): NotificationStatus =>
    notifications?.getStatus() ?? defaultNotificationStatus(),
  );
  ipcMain.handle(IPC.notifications.update, (_event, raw: unknown): NotificationStatus => {
    if (!notifications) return defaultNotificationStatus();
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      throw new Error("notifications:update 参数非法");
    }
    const candidate = raw as Record<string, unknown>;
    const patch: NotificationSettingsPatch = {};
    if (typeof candidate.enabled === "boolean") patch.enabled = candidate.enabled;
    if (candidate.when === "background" || candidate.when === "always") patch.when = candidate.when;
    if (typeof candidate.sound === "boolean") patch.sound = candidate.sound;
    if (typeof candidate.showPreview === "boolean") patch.showPreview = candidate.showPreview;
    if (typeof candidate.attentionCue === "boolean") patch.attentionCue = candidate.attentionCue;
    if (typeof candidate.events === "object" && candidate.events !== null && !Array.isArray(candidate.events)) {
      const ev = candidate.events as Record<string, unknown>;
      const eventsPatch: NonNullable<NotificationSettingsPatch["events"]> = {};
      if (typeof ev.needsAction === "boolean") eventsPatch.needsAction = ev.needsAction;
      if (typeof ev.replies === "boolean") eventsPatch.replies = ev.replies;
      if (typeof ev.errors === "boolean") eventsPatch.errors = ev.errors;
      patch.events = eventsPatch;
    }
    return notifications.updateSettings(patch);
  });
  ipcMain.handle(IPC.notifications.test, () =>
    notifications?.sendTest() ?? { ok: false, reason: "unavailable" },
  );
  ipcMain.handle(IPC.notifications.setContext, (_event, raw: unknown) => {
    if (!notifications || typeof raw !== "object" || raw === null || Array.isArray(raw)) return;
    const candidate = raw as Record<string, unknown>;
    const update: NotificationContextUpdate = {};
    if (candidate.route === "chat" || candidate.route === "other") update.route = candidate.route;
    if (candidate.locale === "zh-CN" || candidate.locale === "en-US") update.locale = candidate.locale;
    notifications.setContext(update);
  });

  const unsubscribeUpdates =
    updates?.subscribe((snapshot) => broadcast(IPC.updates.changedEvent, snapshot)) ??
    (() => undefined);

  const unavailableUpdateSnapshot = () => ({
    state: "idle" as const,
    currentVersion: app.getVersion(),
    installMode: "release-page" as const,
    autoCheck: true,
    skippedVersion: null,
    remindAfter: null,
    promptVisible: false,
  });

  ipcMain.handle(IPC.updates.getSnapshot, () =>
    updates?.getSnapshot() ?? unavailableUpdateSnapshot(),
  );
  ipcMain.handle(IPC.updates.check, (_event, raw: unknown) => {
    if (!updates) return unavailableUpdateSnapshot();
    const manual =
      typeof raw === "object" && raw !== null && (raw as Record<string, unknown>).manual === true;
    return updates.check({ manual });
  });
  ipcMain.handle(IPC.updates.download, () =>
    updates ? updates.download() : unavailableUpdateSnapshot(),
  );
  ipcMain.handle(IPC.updates.install, () =>
    updates ? updates.install() : { ok: false, error: "更新服务不可用" },
  );
  ipcMain.handle(IPC.updates.skipVersion, (_event, raw: unknown) => {
    if (!updates) return unavailableUpdateSnapshot();
    const version = typeof raw === "string" ? raw : undefined;
    return updates.skipVersion(version);
  });
  ipcMain.handle(IPC.updates.remindLater, (_event, raw: unknown) => {
    if (!updates) return unavailableUpdateSnapshot();
    const hours = typeof raw === "number" && Number.isFinite(raw) ? raw : undefined;
    return updates.remindLater(hours);
  });
  ipcMain.handle(IPC.updates.dismissPrompt, () =>
    updates?.dismissPrompt() ?? unavailableUpdateSnapshot(),
  );
  ipcMain.handle(IPC.updates.openPrompt, () =>
    updates?.openPrompt() ?? unavailableUpdateSnapshot(),
  );
  ipcMain.handle(IPC.updates.setAutoCheck, (_event, raw: unknown) =>
    updates ? updates.setAutoCheck(Boolean(raw)) : unavailableUpdateSnapshot(),
  );
  ipcMain.handle(IPC.updates.listReleases, (_event, raw: unknown) =>
    updates ? updates.listReleases(Boolean(raw)) : [],
  );
  ipcMain.handle(IPC.updates.openReleasePage, (_event, raw: unknown) =>
    updates
      ? updates.openReleasePage(typeof raw === "string" ? raw : undefined)
      : { ok: false, error: "更新服务不可用" },
  );

  if (remote) {
    ipcMain.handle(IPC.remote.getStatus, () => remote.getStatus());
    ipcMain.handle(IPC.remote.updateSettings, (_event, patch: unknown) => {
      if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
        throw new Error("remote:updateSettings 参数非法");
      }
      return remote.updateSettings(patch as RemoteSettingsPatch);
    });
    ipcMain.handle(IPC.remote.createPairingSession, () => remote.createPairingSession());
    ipcMain.handle(IPC.remote.approvePairing, (_event, raw: unknown) => {
      if (!raw || typeof raw !== "object") throw new Error("remote:approvePairing 参数非法");
      const value = raw as { requestId?: unknown; tier?: unknown };
      if (typeof value.requestId !== "string" || !value.requestId.trim()) {
        throw new Error("remote:approvePairing 需要 requestId");
      }
      const tier = value.tier !== undefined && isCapabilityTier(value.tier) ? value.tier : undefined;
      return remote.approvePairing(value.requestId, tier);
    });
    ipcMain.handle(IPC.remote.rejectPairing, (_event, requestId: unknown) => {
      if (typeof requestId !== "string" || !requestId.trim()) {
        throw new Error("remote:rejectPairing 需要 requestId");
      }
      return remote.rejectPairing(requestId);
    });
    ipcMain.handle(IPC.remote.setDeviceTier, (_event, raw: unknown) => {
      if (!raw || typeof raw !== "object") throw new Error("remote:setDeviceTier 参数非法");
      const value = raw as { deviceId?: unknown; tier?: unknown };
      if (typeof value.deviceId !== "string" || !isCapabilityTier(value.tier)) {
        throw new Error("remote:setDeviceTier 参数非法");
      }
      return remote.setDeviceTier(value.deviceId, value.tier);
    });
    ipcMain.handle(IPC.remote.revokeDevice, (_event, deviceId: unknown) => {
      if (typeof deviceId !== "string" || !deviceId.trim()) {
        throw new Error("remote:revokeDevice 需要 deviceId");
      }
      return remote.revokeDevice(deviceId);
    });
  }
  if (relayDeploy) {
    ipcMain.handle(IPC.remote.getRelayDeployProfile, () => relayDeploy.getSavedProfile());
    ipcMain.handle(IPC.remote.getRelayInstallGuide, (_event, raw: unknown) => {
      const opts =
        raw && typeof raw === "object"
          ? (raw as { relayPort?: number; domain?: string; mirrorPrefix?: string })
          : undefined;
      return relayDeploy.getInstallGuide(opts);
    });
    ipcMain.handle(IPC.remote.deployRelay, (_event, raw: unknown) => {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        throw new Error("remote:deployRelay 参数非法");
      }
      return relayDeploy.deploy(raw as Parameters<RelayDeployService["deploy"]>[0]);
    });
    ipcMain.handle(IPC.remote.probeRelay, (_event, raw: unknown) => {
      if (typeof raw !== "string") throw new Error("remote:probeRelay 需要中继地址");
      return relayDeploy.probeRelay(raw);
    });
  }
  if (mobileRelease) {
    ipcMain.handle(IPC.remote.getAndroidApkInfo, (_event, raw: unknown) =>
      mobileRelease.getLatestAndroidApkInfo(Boolean(raw)),
    );
    ipcMain.handle(IPC.remote.prepareAndroidApkDownload, (_event, raw: unknown) =>
      mobileRelease.prepareAndroidApkDownload(Boolean(raw)),
    );
  }

  return () => {
    for (const channel of [
      IPC.speech.transcribe,
      IPC.speech.synthesize,
      IPC.speech.startStream,
      IPC.speech.stopStream,
      IPC.speech.cancelStream,
    ]) {
      ipcMain.removeHandler(channel);
    }
    ipcMain.removeListener(IPC.speech.pushAudio, handleSpeechPushAudio);
    speech.disposeAllStreams();
    ipcMain.removeHandler(IPC.translation.translate);
    ipcMain.removeHandler(IPC.translation.cancel);
    translation.disposeAll();
    for (const channel of [
      IPC.remote.getStatus,
      IPC.remote.updateSettings,
      IPC.remote.createPairingSession,
      IPC.remote.approvePairing,
      IPC.remote.rejectPairing,
      IPC.remote.setDeviceTier,
      IPC.remote.revokeDevice,
      IPC.remote.getRelayDeployProfile,
      IPC.remote.getRelayInstallGuide,
      IPC.remote.deployRelay,
      IPC.remote.probeRelay,
      IPC.remote.getAndroidApkInfo,
      IPC.remote.prepareAndroidApkDownload,
    ]) {
      ipcMain.removeHandler(channel);
    }
    for (const channel of Object.values(IPC.models))
      ipcMain.removeHandler(channel);
    for (const channel of Object.values(IPC.runtime))
      ipcMain.removeHandler(channel);
    unsubscribeWork();
    unsubscribeUsage();
    unsubscribeSchedules();
    unsubscribeRealtimeFlows?.();
    unsubscribeSkills();
    unsubscribeDouyin?.();
    ipcMain.removeHandler(IPC.skills.list);
    ipcMain.removeHandler(IPC.skills.setEnabled);
    unsubscribeWorkProgress();
    unsubscribeObservatoryRouter();
    unsubscribeWallpaperPower();
    unsubscribeNotificationActions();
    unsubscribeUpdates();
    unsubscribeChannels();
    for (const channel of [
      IPC.channels.list,
      IPC.channels.updateFeishu,
      IPC.channels.updateDingTalk,
      IPC.channels.updateSlack,
      IPC.channels.updateWeCom,
      IPC.channels.updateTelegram,
      IPC.channels.updateQQ,
      IPC.channels.updateMilky,
      IPC.channels.updateOneBot,
      IPC.channels.updateGitHub,
      IPC.channels.testConnection,
      IPC.channels.listGitHubRepos,
      IPC.channels.reconnect,
      IPC.channels.approvePairing,
      IPC.channels.rejectPairing,
      IPC.channels.removeAllowlistEntry,
      IPC.channels.forgetTarget,
    ]) {
      ipcMain.removeHandler(channel);
    }
    ipcMain.removeHandler(IPC.billing.get);
    for (const channel of [IPC.router.listSchedules, IPC.router.createSchedule, IPC.router.updateSchedule,
      IPC.router.cancelSchedule, IPC.router.listScheduleOccurrences]) ipcMain.removeHandler(channel);
    if (realtimeFlows) {
      for (const channel of [
        IPC.router.listRealtimeFlows,
        IPC.router.createRealtimeFlow,
        IPC.router.updateRealtimeFlow,
        IPC.router.pauseRealtimeFlow,
        IPC.router.deleteRealtimeFlow,
        IPC.router.testRealtimeFlow,
        IPC.router.listRealtimeFlowTriggers,
        IPC.router.listRealtimeFlowChecks,
        IPC.router.getRealtimeWebhookBaseUrl,
      ]) {
        ipcMain.removeHandler(channel);
      }
    }
    ipcMain.removeHandler(IPC.billing.update);
    ipcMain.removeHandler(IPC.usage.report);
    ipcMain.removeHandler(IPC.usage.exportCsv);
    unsubscribe();
    ipcMain.removeHandler(IPC.work.listTasks);
    ipcMain.removeHandler(IPC.work.setIssueMeta);
    ipcMain.removeHandler(IPC.work.linkTasks);
    ipcMain.removeHandler(IPC.work.userDecision);
    ipcMain.removeHandler(IPC.work.trace);
    ipcMain.removeHandler(IPC.work.createTask);
    ipcMain.removeHandler(IPC.work.runTask);
    ipcMain.removeHandler(IPC.work.abortThread);
    for (const channel of Object.values(IPC.artifacts)) ipcMain.removeHandler(channel);
    for (const channel of Object.values(IPC.mcp)) ipcMain.removeHandler(channel);
    for (const channel of [
      IPC.auth.login,
      IPC.auth.cancel,
      IPC.auth.logout,
      IPC.auth.status,
      IPC.auth.answer,
    ]) {
      ipcMain.removeHandler(channel);
    }
    for (const channel of Object.values(IPC.browser)) ipcMain.removeHandler(channel);
    for (const channel of Object.values(IPC.douyin)) ipcMain.removeHandler(channel);
    for (const channel of Object.values(IPC.buddy)) ipcMain.removeHandler(channel);
    for (const channel of [
      IPC.shortcuts.get,
      IPC.shortcuts.update,
      IPC.shortcuts.reset,
      IPC.shortcuts.setGlobalSuspended,
    ]) {
      ipcMain.removeHandler(channel);
    }
    ipcMain.removeHandler(IPC.app.getInfo);
    ipcMain.removeHandler(IPC.app.getFavicon);
    ipcMain.removeHandler(IPC.company.get);
    ipcMain.removeHandler(IPC.company.update);
    ipcMain.removeHandler(IPC.diagnostics.report);
    ipcMain.removeHandler(IPC.chat.chooseAttachments);
    ipcMain.removeHandler(IPC.chat.registerDroppedAttachments);
    ipcMain.removeHandler(IPC.chat.materializeClipboardAttachment);
    ipcMain.removeHandler(IPC.chat.getSnapshot);
    ipcMain.removeHandler(IPC.chat.loadOlderMessages);
    ipcMain.removeHandler(IPC.chat.sendMessage);
    ipcMain.removeHandler(IPC.chat.markRead);
    ipcMain.removeHandler(IPC.chat.ensureAssistant);
    ipcMain.removeHandler(IPC.chat.archive);
    ipcMain.removeHandler(IPC.chat.restore);
    ipcMain.removeHandler(IPC.chat.interrupt);
    ipcMain.removeHandler(IPC.chat.getContextStats);
    ipcMain.removeHandler(IPC.chat.compactContext);
    ipcMain.removeHandler(IPC.chat.resetContext);
    for (const channel of Object.values(IPC.docPreview))
      ipcMain.removeHandler(channel);
    ipcMain.removeHandler(IPC.observatory.snapshot);
    ipcMain.removeHandler(IPC.observatory.taskDetail);
    ipcMain.removeHandler(IPC.observatory.openWorkspace);
    ipcMain.removeHandler(IPC.observatory.revealArtifact);
    for (const channel of [
      IPC.wallpaper.choose,
      IPC.wallpaper.importFile,
      IPC.wallpaper.savePoster,
      IPC.wallpaper.getCurrent,
      IPC.wallpaper.clear,
      IPC.wallpaper.getPowerState,
    ]) {
      ipcMain.removeHandler(channel);
    }
    for (const channel of [
      IPC.notifications.getStatus,
      IPC.notifications.update,
      IPC.notifications.test,
      IPC.notifications.setContext,
    ]) {
      ipcMain.removeHandler(channel);
    }
    for (const channel of [
      IPC.updates.getSnapshot,
      IPC.updates.check,
      IPC.updates.download,
      IPC.updates.install,
      IPC.updates.skipVersion,
      IPC.updates.remindLater,
      IPC.updates.dismissPrompt,
      IPC.updates.openPrompt,
      IPC.updates.setAutoCheck,
      IPC.updates.listReleases,
      IPC.updates.openReleasePage,
    ]) {
      ipcMain.removeHandler(channel);
    }
  };
}

function isCompanyPatch(value: unknown): value is CompanyProfilePatch {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  const fields = [
    "name",
    "domain",
    "goal",
    "colorId",
    "userName",
    "assistantName",
    "logo",
    "userAvatar",
    "replyTone",
    "replyDetail",
    "replyInstructions",
  ] as const;
  // Every present field must be a string; `undefined` means "leave as is".
  return fields.every(
    (field) =>
      candidate[field] === undefined || typeof candidate[field] === "string",
  );
}

function isCompaction(value: unknown): value is CompactionSettings {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.enabled === "boolean" &&
    typeof candidate.reserveTokens === "number" &&
    Number.isFinite(candidate.reserveTokens) &&
    typeof candidate.keepRecentTokens === "number" &&
    Number.isFinite(candidate.keepRecentTokens) &&
    typeof candidate.backgroundTokens === "number" &&
    Number.isFinite(candidate.backgroundTokens) &&
    (candidate.safetyMarginPercent === undefined ||
      (typeof candidate.safetyMarginPercent === "number" &&
        Number.isFinite(candidate.safetyMarginPercent)))
  );
}

function isModelKeyScope(value: unknown): value is ModelKeyScope {
  return (
    value === "llm" ||
    value === "decision" ||
    value === "image" ||
    value === "video" ||
    value === "voice"
  );
}

function parseOptionalKeyScope(rawScope: unknown, channel: string): ModelKeyScope | undefined {
  if (rawScope === undefined) return undefined;
  if (!isModelKeyScope(rawScope)) {
    throw new Error(`${channel} scope 参数非法`);
  }
  return rawScope;
}

function isProviderDraft(value: unknown): value is ProviderDraft {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.id === "string" &&
    typeof candidate.name === "string" &&
    typeof candidate.baseUrl === "string" &&
    typeof candidate.api === "string" &&
    typeof candidate.isCustom === "boolean" &&
    (candidate.scope === undefined ||
      candidate.scope === "llm" ||
      candidate.scope === "decision" ||
      candidate.scope === "video") &&
    (candidate.icon === undefined || typeof candidate.icon === "string") &&
    (candidate.apiKey === undefined || typeof candidate.apiKey === "string") &&
    (candidate.apiKeyScope === undefined || isModelKeyScope(candidate.apiKeyScope))
  );
}

function isModelRef(value: unknown): value is ModelRef {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.providerId === "string" &&
    typeof candidate.modelId === "string"
  );
}

function isCreateTaskInput(value: unknown): value is CreateTaskInput {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  const contract = candidate.contract;
  if (typeof contract !== 'object' || contract === null) return false;
  const c = contract as Record<string, unknown>;
  if (
    typeof c.objective !== 'string' ||
    typeof c.deliverable !== 'string' ||
    !Array.isArray(c.outputs) ||
    c.outputs.length === 0 ||
    !c.outputs.every((output) => {
      if (typeof output !== 'object' || output === null) return false;
      const item = output as Record<string, unknown>;
      return typeof item.description === 'string' &&
        (item.kind === 'text' || (item.kind === 'file' && typeof item.path === 'string'));
    })
  ) return false;
  if (c.acceptance !== undefined) {
    if (typeof c.acceptance !== 'object' || c.acceptance === null) return false;
    const acceptance = c.acceptance as Record<string, unknown>;
    if (!Array.isArray(acceptance.command) || !acceptance.command.every((part) => typeof part === 'string')) return false;
    if (acceptance.template !== undefined && !['http-ok', 'node-test', 'image-200', 'review-verdict'].includes(String(acceptance.template))) return false;
  }
  return (
    typeof candidate.title === "string" &&
    typeof candidate.assigneeId === "string" &&
    typeof candidate.estTokens === "number"
  );
}

function isSendMessageInput(value: unknown): value is SendMessageInput {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.conversationId === "string" &&
    typeof candidate.text === "string" &&
    (candidate.attachments === undefined || isAttachmentList(candidate.attachments)) &&
    (candidate.mentionIds === undefined ||
      (Array.isArray(candidate.mentionIds) &&
        candidate.mentionIds.every((id) => typeof id === "string")))
  );
}

function isAttachmentList(value: unknown): boolean {
  if (!Array.isArray(value) || value.length > MAX_CHAT_ATTACHMENTS_PER_MESSAGE) return false;
  let totalBytes = 0;
  for (const item of value) {
    if (!item || typeof item !== 'object') return false;
    const a = item as Record<string, unknown>;
    if (
      typeof a.id !== 'string' ||
      typeof a.name !== 'string' ||
      typeof a.path !== 'string' ||
      typeof a.size !== 'number' ||
      a.size < 0 ||
      a.size > MAX_CHAT_ATTACHMENT_BYTES ||
      (a.source !== 'file' && a.source !== 'clipboard')
    ) {
      return false;
    }
    totalBytes += a.size;
  }
  return totalBytes <= MAX_CHAT_ATTACHMENT_TOTAL_BYTES;
}

function validateAttachmentPaths(paths: string[]) {
  if (paths.length > MAX_CHAT_ATTACHMENTS_PER_MESSAGE) {
    throw new Error(`最多选择 ${MAX_CHAT_ATTACHMENTS_PER_MESSAGE} 个附件`);
  }
  const seen = new Set<string>();
  let totalBytes = 0;
  return paths.map((filePath) => {
    const resolved = path.resolve(filePath);
    if (seen.has(resolved)) throw new Error('附件不能重复');
    seen.add(resolved);
    const stat = fs.statSync(resolved);
    if (!stat.isFile()) throw new Error('附件必须是普通文件');
    if (stat.size > MAX_CHAT_ATTACHMENT_BYTES) throw new Error('单个附件不能超过 100MB');
    totalBytes += stat.size;
    if (totalBytes > MAX_CHAT_ATTACHMENT_TOTAL_BYTES) throw new Error('单次附件总大小不能超过 250MB');
    return { id: crypto.createHash('sha1').update(resolved).digest('hex').slice(0, 20), name: path.basename(resolved), path: resolved, size: stat.size, source: 'file' as const, availability: 'available' as const };
  });
}

function validateIncomingAttachments(attachments: NonNullable<SendMessageInput['attachments']>): void {
  if (attachments.length > MAX_CHAT_ATTACHMENTS_PER_MESSAGE) {
    throw new Error(`最多发送 ${MAX_CHAT_ATTACHMENTS_PER_MESSAGE} 个附件`);
  }
  let totalBytes = 0;
  for (const attachment of attachments) {
    const resolved = path.resolve(attachment.path);
    if (resolved !== attachment.path) throw new Error('附件路径必须是绝对规范路径');
    const stat = fs.statSync(resolved);
    if (!stat.isFile()) throw new Error(`附件不是普通文件：${attachment.name}`);
    if (stat.size > MAX_CHAT_ATTACHMENT_BYTES) throw new Error(`单个附件不能超过 100MB：${attachment.name}`);
    totalBytes += stat.size;
  }
  if (totalBytes > MAX_CHAT_ATTACHMENT_TOTAL_BYTES) {
    throw new Error('单条消息附件总大小不能超过 250MB');
  }
}

function isDocPreviewSource(value: unknown): value is DocPreviewSource {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  if (candidate.kind === "artifact") {
    return (
      typeof candidate.taskId === "string" &&
      candidate.taskId.trim().length > 0 &&
      typeof candidate.relPath === "string" &&
      candidate.relPath.trim().length > 0
    );
  }
  if (candidate.kind === "attachment") {
    return (
      typeof candidate.messageId === "string" &&
      candidate.messageId.trim().length > 0 &&
      typeof candidate.attachmentId === "string" &&
      candidate.attachmentId.trim().length > 0 &&
      (candidate.conversationId === undefined || typeof candidate.conversationId === "string")
    );
  }
  if (candidate.kind === "staged") {
    return typeof candidate.attachmentId === "string" && candidate.attachmentId.trim().length > 0;
  }
  return false;
}

function isRuntimeProfileDraft(value: unknown): value is RuntimeProfileDraft {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    isRuntimeKind(candidate.kind) &&
    typeof candidate.name === "string" &&
    typeof candidate.binary === "string"
  );
}

/**
 * 界面送来的一行 → 服务器配置。
 *
 * `target` 是给手打的：stdio 那行是 `npx -y server-fs`，按空白切开；带空格的路径走
 * `args`。名字只留字母数字、`_`、`-`——它会成为工具名的一部分。
 */
function sanitizeStringMap(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const entries = Object.entries(raw as Record<string, unknown>)
    .filter((pair): pair is [string, string] => typeof pair[1] === "string")
    .map(([key, value]) => [key.trim(), value.trim()] as const)
    .filter(([key, value]) => key.length > 0 && value.length > 0);
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

function draftToMcpConfig(raw: unknown): {
  config: McpServerConfig;
  secrets?: Record<string, string>;
} {
  if (typeof raw !== "object" || raw === null)
    throw new Error("mcp:save 参数非法");
  const draft = raw as Record<string, unknown>;
  const name = typeof draft.name === "string" ? draft.name.trim() : "";
  if (!/^[A-Za-z0-9_-]+$/.test(name)) {
    throw new Error(
      "服务器名只能用字母、数字、_ 和 -（它会成为工具名的一部分）",
    );
  }
  const target = typeof draft.target === "string" ? draft.target.trim() : "";
  if (!target) throw new Error("填一个命令或一个地址");

  const exposure: McpExposure | undefined =
    draft.exposure === "deferred" ||
    draft.exposure === "direct" ||
    draft.exposure === "hidden"
      ? draft.exposure
      : undefined;
  const common = {
    name,
    ...(draft.enabled === false ? { enabled: false } : {}),
    ...(draft.autoApprove === true ? { autoApprove: true } : {}),
    ...(exposure ? { exposure } : {}),
    ...(typeof draft.description === "string" && draft.description.trim()
      ? { description: draft.description.trim() }
      : {}),
    ...(typeof draft.connectorId === "string" && draft.connectorId.trim()
      ? { connectorId: draft.connectorId.trim() }
      : {}),
  };

  const secrets = sanitizeStringMap(draft.secrets);

  if (draft.transport === "http") {
    if (!/^https?:\/\//i.test(target))
      throw new Error("HTTP 服务器要一个 http(s) 地址");
    const headers = sanitizeStringMap(draft.headers);
    const oauth = normalizeOAuth(draft.oauth);
    const authMode: McpAuthMode | undefined =
      draft.authMode === "oauth" ||
      draft.authMode === "secret" ||
      draft.authMode === "none"
        ? draft.authMode
        : undefined;
    // 若客户端通过表单传入 oauth.clientSecret，自动存入加密库并改用占位符，避免明文落进 mcp.json。
    let safeOAuth = oauth;
    let mergedSecrets = secrets ? { ...secrets } : undefined;
    if (oauth?.clientSecret && !/^\$\{[A-Za-z_][A-Za-z0-9_]*\}$/.test(oauth.clientSecret)) {
      mergedSecrets = { ...(mergedSecrets ?? {}), OAUTH_CLIENT_SECRET: oauth.clientSecret };
      safeOAuth = { ...oauth, clientSecret: "${OAUTH_CLIENT_SECRET}" };
    }
    return {
      config: {
        ...common,
        url: target,
        ...(headers ? { headers } : {}),
        ...(safeOAuth ? { oauth: safeOAuth } : {}),
        ...(authMode ? { authMode } : {}),
      },
      ...(mergedSecrets ? { secrets: mergedSecrets } : {}),
    };
  }

  const explicitArgs = Array.isArray(draft.args)
    ? draft.args.filter((item): item is string => typeof item === "string")
    : null;
  const parts = explicitArgs ?? target.split(/\s+/);
  const [command, ...args] = parts;
  if (!command) throw new Error("填一个命令");
  const env = sanitizeStringMap(draft.env);
  const cwd = typeof draft.cwd === "string" && draft.cwd.trim() ? draft.cwd.trim() : undefined;
  return {
    config: {
      ...common,
      command,
      ...(args.length > 0 ? { args } : {}),
      ...(env ? { env } : {}),
      ...(cwd ? { cwd } : {}),
    },
    ...(secrets ? { secrets } : {}),
  };
}
