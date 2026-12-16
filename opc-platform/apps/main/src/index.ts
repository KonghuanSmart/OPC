import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { app, BrowserWindow, powerMonitor, powerSaveBlocker, session, shell, utilityProcess } from 'electron';
import { isSafeExternalUrl } from './system/localPathActions';
import {
  ensureWindowsDevStartMenuShortcut,
  removeLegacyWindowsToastShortcut,
  resolveBrandIconPath,
  resolveWindowsAppUserModelId,
} from './system/brandIcon';
import { migrateLegacyUserDataDir } from './system/legacyUserData';
import { MainWindowTray } from './system/mainWindowTray';
import { ShortcutService } from './system/shortcutService';
import type { Context } from '@earendil-works/chord/context';
import { ChatService } from './chat/chatService';
import {
  referencedConversationArtifacts,
  referencedConversationUserAttachments,
} from './chat/conversationArtifacts';
import { readMcpConfig } from './mcp/config';
import { closeAllMcpConnections, configureMcpAuth } from './mcp/connection';
import { configureMcpSecrets } from './mcp/secrets';
import { loadSmokeScript } from './smoke';
import { MarkdownMemoryStore } from './memory/markdownMemoryStore';
import { MemorySearchIndex } from './memory/memorySearchIndex';
import { MemoryReflector } from './memory/memoryReflector';
import { FactService } from './memory/factService';
import { resetCompany } from './seed/resetCompany';
import { compactIdleDatabase, openCompanyDatabase, type CompanyDatabase } from './data/companyDatabase';
import { registerIpc } from './ipc/register';
import { AuthService } from './models/authService';
import { FileCredentialStore } from './models/credentialStore';
import { ImageService } from './models/imageService';
import { VideoService } from './models/videoService';
import { ModelConfigService } from './models/modelConfigService';
import { DecisionService } from './models/decisionService';
import { SpeechService } from './models/speechService';
import { TranslationService } from './models/translationService';
import { MAX_CHAT_ATTACHMENTS_PER_MESSAGE, type SubtaskDraft, type WallpaperPowerState, type Worker, type WorkThread } from '@opc/shared/domain';
import { IPC } from '@opc/shared/ipc';
import { CompanyService } from './company/companyService';
import { NetworkProxyService } from './network/proxyService';
import {
  applyProxy,
  connectProxyRuntime,
  getActiveProxyCredentials,
  networkClient,
} from './network/proxyRuntime';
import { RuntimeService } from './runtime/service';
import { inspectOcrRuntime, resolveOcrAssetsDir } from './ocr/assets';
import { OcrSettingsStore } from './ocr/settings';
import { ShellExecutionSettingsStore } from './sandbox/settings';
import { handleChatMediaProtocol } from './chat/mediaProtocol';
import { handleWallpaperProtocol } from './appearance/wallpaperProtocol';
import { WallpaperService } from './appearance/wallpaperService';
import { NotificationSettingsStore } from './notifications/settings';
import { NotificationService } from './notifications/notificationService';
import { FaviconService } from './system/faviconService';
import { BuddyWindowService } from './buddy/buddyWindowService';
import { handleDocProtocol, resolvePdfjsAssetsDir } from './preview/docProtocol';
import { DOC_SCHEME } from './preview/docTypes';
import { OCR_SCHEME } from './ocr/protocol';
import { registerAppSchemes } from './protocols/registerSchemes';
import { DocPreviewService } from './preview/docPreviewService';
import type { SpreadsheetWorkerResponse } from './preview/spreadsheetWorker';
import { OcrService } from './ocr/service';
import { disposeMarkdownImageRenderer } from './mdImage/service';
import { decryptSecret, encryptSecret } from './models/keyCipher';
import { initAppPaths, appPaths } from './paths';
import { WorkService } from './work/workService';
import { shouldPromoteManualCompletion, shouldWakeRouterForReport } from './work/reportPolicy';
import { PiExtensionHost } from './extensions/host';
import { PiSkillHost } from './skills/host';
import { resolveBundledSkillsDir } from './skills/scanner';
import { resolveSkillPacksSourceDir, SkillPackService } from './skills/packs';
import { BillingSettingsService } from './work/billingSettings';
import { SystemEventRepository } from './data/systemEventRepository';
import { WatchdogIncidentRepository } from './data/watchdogIncidentRepository';
import { WatchdogActionRepository } from './data/watchdogActionRepository';
import { ThreadRepository } from './data/threadRepository';
import { FolderWatcher } from './router/folderWatcher';
import { ChannelManager } from './channels/channelManager';
import { createLazyChannelPlugins } from './channels/lazyPlugins';
import { ChannelStore } from './channels/store';
import {
  PiDeckBridge,
  PIDECK_BRIDGE_ONEBOT_ADDRESS,
  PIDECK_BRIDGE_OWNER_ADDRESS,
} from './pideck/pideckBridge';
import { DealWatchService } from './dealwatch/dealWatchService';
import { WatchdogHost } from './watchdog/host';
import { createWatchdogJudge } from './watchdog/judge';
import { WatchdogModelStore } from './watchdog/model';
import { createWatchdogAnswerer } from './watchdog/ask';
import { WatchdogPolicyStore } from './watchdog/policy';
import { createRouterHost } from './router/routerHost';
import { TriagePolicyStore } from './router/triagePolicy';
import { createLineOpener } from './router/workDispatch';
import type { TickReport } from './router/router';
import { Router } from './router/router';
import { createFastPath } from './router/triage';
import { createDecisionGate } from './router/semanticGate';
import type { SemanticScreener } from './router/semanticGate';
import { pickWorker } from './work/workerPool';
import { DEMO_TASK } from './work/acceptanceTemplate';
import { BrowserInstallService } from './browser/install';
import { BrowserBroker } from './browser/broker';
import { DesktopInstallService } from './desktop/install';
import { DesktopBroker } from './desktop/broker';
import { DouyinInstallService } from './douyin/install';
import { DouyinBroker } from './douyin/broker';
import { AssistantToolsService } from './assistant/assistantTools';
import { UsageRepository } from './data/usageRepository';
import { RouterScheduleRepository } from './data/routerScheduleRepository';
import { ScheduleEngine } from './router/scheduleEngine';
import { RealtimeFlowRepository } from './data/realtimeFlowRepository';
import { createBrowserCdpObserverBridge } from './realtime/adapters/browserCdpAdapter';
import { RealtimeWebhookServer } from './realtime/adapters/webhookServer';
import { RealtimeEngine } from './realtime/engine';
import { RealtimeFlowService } from './realtime/service';
import { ObservatoryService } from './observatory/observatoryService';
import { UpdatePrefsStore } from './update/updatePrefsStore';
import { ReleaseClient } from './update/releaseClient';
import { AppUpdateService } from './update/updateService';
import { getAppInfo } from './appInfo';
import { RemoteDeviceRepository } from './remote/remoteDeviceRepository';
import { RemoteEventHub } from './remote/eventHub';
import { CoreRpcRouter } from './remote/coreRpcRouter';
import { RemoteGatewayServer } from './remote/remoteGatewayServer';
import { RelayDeployService } from './remote/relayDeployService';
import { MobileReleaseService } from './remote/mobileReleaseService';

/** §7.5: idle → cooling (no auto replies); much older → archived + consolidated. */
const IDLE_COOLING_MS = 60 * 60 * 1000;
const IDLE_ARCHIVE_MS = 24 * 60 * 60 * 1000;

const isDev = !app.isPackaged;

// Must happen before `app.whenReady()` and in a single call: Electron allows
// `registerSchemesAsPrivileged()` only once across all custom app protocols.
registerAppSchemes();

/** Compile-time constant injected by electron-vite: `out/main`. */
const mainDir = __dirname;

const isSelfTest = process.argv.includes("--self-test");
/** `OPC_OCR_PROBE=<image>`: recognise one image end-to-end (hidden window, WebGPU/WASM), print JSON, exit. */
const isOcrProbe = process.env.OPC_OCR_PROBE;
/** `OPC_SMOKE=1`: boot the real window, exercise preload + IPC, print a report, exit. */
const isSmoke = process.env.OPC_SMOKE === "1";
/** `OPC_WORK_PROBE=1`: run the Phase 0 loop headlessly and print evidence. */
const isWorkProbe = process.env.OPC_WORK_PROBE === "1";
/** `OPC_MCP_PROBE=1`: 真的起一个 stdio MCP 子进程，连上、列工具、调一次。 */
const isMcpProbe = process.env.OPC_MCP_PROBE === '1';
/** `OPC_SUBAGENT_PROBE=1`: can a tool wait for another conversation in the same harness? (真模型) */
const isSubagentProbe = process.env.OPC_SUBAGENT_PROBE === '1';
/** `OPC_MODEL_PROBE=1`: import the local pi provider config and run one task with the model brain. */
const isModelProbe = process.env.OPC_MODEL_PROBE === "1";
/** `OPC_WATCHDOG_PROBE=1`: 起一个真正的 Watchdog 子进程，证明主进程堵住时它还在转。 */
const isWatchdogProbe = process.env.OPC_WATCHDOG_PROBE === '1';
/** `OPC_WATCHDOG_JUDGE_PROBE=1`: 用默认模型判一次合成证据，验证语义层通路。 */
const isWatchdogJudgeProbe = process.env.OPC_WATCHDOG_JUDGE_PROBE === '1';
/** `OPC_DECOMPOSE_PROBE=1`: hierarchy, three hard constraints, children run. */
const isDecomposeProbe = process.env.OPC_DECOMPOSE_PROBE === "1";
/** `OPC_BLOCKER_PROBE=1`: a task with an unfinished blocker refuses to start. */
const isBlockerProbe = process.env.OPC_BLOCKER_PROBE === '1';
/** `OPC_ISSUE_META_PROBE=1`: priority / labels / due date round-trip through the repo. */
const isIssueMetaProbe = process.env.OPC_ISSUE_META_PROBE === '1';
/** `OPC_PRICING_PROBE=1`: decorated model ids map onto pi's official prices. */
const isPricingProbe = process.env.OPC_PRICING_PROBE === '1';
/** `OPC_RUN_TASK=<issue key | task id>`: 用真实模型把一条任务跑到终态，然后退出。 */
const runTaskRef = process.env.OPC_RUN_TASK;
const isRunTask = Boolean(runTaskRef);
/** `OPC_FACT_PROBE=1`: company facts are versioned and reach the executor's prompt. */
const isFactProbe = process.env.OPC_FACT_PROBE === '1';
/** `OPC_CHAT_PERSIST_PROBE=1`: messages survive a ChatService restart. */
const isChatPersistProbe = process.env.OPC_CHAT_PERSIST_PROBE === '1';
/** `OPC_RESET_COMPANY=1`: wipe business rows, re-seed the one default executor. */
const isResetCompany = process.env.OPC_RESET_COMPANY === '1';
/** `OPC_FIRST_RUN_PROBE=1`: a temp userData dir → prove what a fresh install contains. */
const isFirstRunProbe = process.env.OPC_FIRST_RUN_PROBE === '1';
/** `OPC_CHAT_PROBE=1`: a 1v1 conversation is created once and reused. */
const isChatProbe = process.env.OPC_CHAT_PROBE === "1";
/** `OPC_TRIAGE_PROBE=1`: 两层过滤各自可配，而且两层都不丢活。 */
const isTriageProbe = process.env.OPC_TRIAGE_PROBE === '1';
/** `OPC_REVIEW_PROBE=1`: system pass → manager verdict.json → original accepted. */
const isReviewProbe = process.env.OPC_REVIEW_PROBE === "1";
/** `OPC_IMAGE_LOOP_PROBE=1`: mock image endpoint → agent tool → image-200 acceptance. */
const isImageLoopProbe = process.env.OPC_IMAGE_LOOP_PROBE === "1";
/** `OPC_CRASH_PROBE=start|resume`: kill the app mid-run, then prove it resumes. */
const crashProbe = process.env.OPC_CRASH_PROBE;
let mainWindow: BrowserWindow | null = null;
let ensureAndFocusMainWindow: (() => BrowserWindow | null) | null = null;
let buddyWindowService: BuddyWindowService | null = null;
let shortcutService: ShortcutService | null = null;
let chat: ChatService | null = null;
let work: WorkService | null = null;
let ocrService: OcrService | null = null;
let browserBroker: BrowserBroker | null = null;
let desktopBroker: DesktopBroker | null = null;
let douyinBroker: DouyinBroker | null = null;
let activeCompanyDb: CompanyDatabase | null = null;
/** Kept at module scope so IPC can trigger a manual wake (§7.2 P0). */
let disposeIpc: (() => void) | null = null;
const syncQuitCleanups: Array<() => void> = [];
const asyncQuitCleanups: Array<() => Promise<unknown>> = [];
let quitInFlight = false;
let quitCompleted = false;
let isQuittingForUpdate = false;
const SHUTDOWN_TIMEOUT_MS = 4_000;
function resolveBrandIcon(kind: Parameters<typeof resolveBrandIconPath>[0]): string | undefined {
	return resolveBrandIconPath(kind, {
		mainDir,
		appPath: app.getAppPath(),
		resourcesPath: process.resourcesPath,
		packaged: app.isPackaged,
	});
}
function createMainWindow() {
	const windowIcon =
		process.platform === "win32"
			? (resolveBrandIcon("ico") ?? resolveBrandIcon("png"))
			: process.platform === "darwin"
				? undefined
				: resolveBrandIcon("png");
	const window = new BrowserWindow({
		width: 1260,
		height: 800,
		minWidth: 980,
		minHeight: 650,
		roundedCorners: true,
		show: false,
		backgroundColor: "#dcdce0",
		title: "Buddy",
		...(windowIcon ? { icon: windowIcon } : {}),
		...process.platform === "darwin" ? {
			titleBarStyle: "hiddenInset",
			trafficLightPosition: {
				x: 14,
				y: 6
			}
		} : { titleBarStyle: "hidden" },
		webPreferences: {
			preload: path.join(mainDir, "../preload/index.cjs"),
			contextIsolation: true,
			nodeIntegration: false,
			sandbox: true,
			webSecurity: true,
			spellcheck: false
		}
	});
	if (process.platform === "win32" && windowIcon) {
		window.setIcon(windowIcon);
	}
	if (process.platform === "darwin") {
		// The renderer owns the right-side window controls; avoid duplicating the
		// native traffic lights on the left side of the title bar.
		window.setWindowButtonVisibility(false);
	}
	window.center();
	window.once("ready-to-show", () => {
		if (!isSmoke) window.show();
	});
	window.webContents.setWindowOpenHandler(({ url }) => {
		if (isSafeExternalUrl(url)) void shell.openExternal(url);
		return { action: "deny" };
	});
	window.webContents.on("will-navigate", (event, url) => {
		const devOrigin = process.env.ELECTRON_RENDERER_URL;
		if (!(devOrigin ? url.startsWith(devOrigin) : url.startsWith("file://"))) {
			event.preventDefault();
			if (isSafeExternalUrl(url)) void shell.openExternal(url);
		}
	});
	if (isSmoke) attachSmokeTest(window);
	if (isDev && process.env.ELECTRON_RENDERER_URL) window.loadURL(process.env.ELECTRON_RENDERER_URL);
	else window.loadFile(path.join(mainDir, "../renderer/index.html"));
	window.on("closed", () => {
		if (mainWindow === window) mainWindow = null;
	});
	return window;
}
/**
* End-to-end smoke test: proves that the window renders React, that the sandboxed
* preload injected `window.opc`, and that one IPC round-trip mutates the main-side
* service and streams a snapshot back.
*/
function attachSmokeTest(window: BrowserWindow) {
  window.webContents.once('did-finish-load', () => {
    void (async () => {
      try {
        const result = await window.webContents.executeJavaScript(loadSmokeScript());
        process.stdout.write(`SMOKE ${JSON.stringify(result)}\n`);
        app.exit(0);
      } catch (error) {
        console.error('SMOKE_FAILED', error);
        app.exit(1);
      }
    })();
  });
}

/** Where the shipped models live: beside the app in dev, in Resources when packaged. */
function ocrAssetsDir(): string {
  return resolveOcrAssetsDir({
    packaged: app.isPackaged,
    appPath: app.getAppPath(),
    resourcesPath: process.resourcesPath,
  });
}

/**
 * The OCR engine is a hidden renderer, created on first use. Constructing the
 * service only wires IPC; the window itself is lazy.
 */
function ensureOcr(settings?: OcrSettingsStore): OcrService {
  if (ocrService) return ocrService;
  ocrService = new OcrService({
    preload: path.join(mainDir, '../preload/ocr.cjs'),
    rendererDir: path.join(mainDir, '../renderer'),
    assetsDir: ocrAssetsDir(),
    ...(settings ? { settings } : {}),
    ...(process.env.ELECTRON_RENDERER_URL ? { devUrl: process.env.ELECTRON_RENDERER_URL } : {}),
  });
  return ocrService;
}

/** Lock the renderer down with a CSP once the window exists (dev needs HMR). */
function hardenSession() {
  if (isDev) return;
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    if (details.url.startsWith(`${DOC_SCHEME}://`) || details.url.startsWith(`${OCR_SCHEME}://`)) {
      callback({ responseHeaders: details.responseHeaders });
      return;
    }
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [
          "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' opc-doc://pdfjs; worker-src 'self' opc-doc: blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: opc-media: opc-doc: opc-wallpaper:; media-src 'self' blob: opc-media: opc-wallpaper:; font-src 'self' data: blob: opc-doc:; frame-src 'self' opc-doc: blob:; connect-src 'self' opc-doc: opc-wallpaper:",
        ],
      },
    });
  });
}

/** Loaded once: pi-durable is ESM-only, the main bundle is CJS. */
let routerContextPromise: Promise<Context> | null = null;
function getBackgroundContext() {
  routerContextPromise ??= import('@earendil-works/chord/context').then(
    (module) => module.BACKGROUND_CONTEXT,
  );
  return routerContextPromise;
}

/** 只有真到达你的东西才值得一行日志；安静是预期结果。 */
function logTick(report: TickReport): void {
  if (
    report.routed === 0 &&
    report.passthrough === 0 &&
    report.reports === 0 &&
    report.gated === 0 &&
    report.dropped === 0
  ) {
    return;
  }
}

/**
 * 全新安装时唯一需要的那个执行体。
 *
 * 界面上已经没有招聘、部门和组织架构了，但派活仍然需要一个执行体：模型、工具
 * 策略、技能都挂在 `worker` 行上。所以首次运行只建**一个**，而不是塞一个演示公司。
 *
 * 幂等：已经有执行体就返回第一个，重复调用不会多出第二个。
 */
const DEFAULT_EXECUTOR = {
  name: '小助手',
  template: 'research',
  // 三个模板都要能落在它身上：pickWorker 命中不了别人时也必须有人能干。
  skills: ['TypeScript', 'Node.js', 'Python', '调研', '写作', '分析', '部署', '运维'],
} as const;

function seedExecutor(db: CompanyDatabase): Worker {
  const threads = new ThreadRepository(db);
  const existing = threads.listAllWorkers()[0];
  if (existing) return existing;
  return threads.createWorker({
    name: DEFAULT_EXECUTOR.name,
    template: DEFAULT_EXECUTOR.template,
    skills: [...DEFAULT_EXECUTOR.skills],
  });
}

const BOOT_START_MS = performance.now();

function markBoot(stage: string): void {
  if (isHeadlessMode) return;
  const elapsed = Math.round(performance.now() - BOOT_START_MS);
  console.warn(`[perf] boot:${stage} +${elapsed}ms`);
}

async function bootstrap(): Promise<void> {
  markBoot('bootstrap-start');
  migrateLegacyUserDataDir({
    currentUserData: app.getPath('userData'),
    headless: isHeadlessMode,
  });
  initAppPaths();

  const db = openCompanyDatabase(appPaths.database);
  activeCompanyDb = db;
  markBoot('db-open');
  // 系统故障的去处。Watchdog（`11-watchdog-spec.md`）读的就是这张表；
  // 在这之前，这些事只存在于控制台，而读库的东西看不见控制台。
  const systemEvents = new SystemEventRepository(db);
  // Watchdog 的 incident 镜像（事实源在它自己的库里）。给 Router 与界面读。
  const watchdogIncidents = new WatchdogIncidentRepository(db);
  // 动作账本：认领 → 执行 → 回写。幂等键是 (incident, action)。
  const watchdogActions = new WatchdogActionRepository(db);
  // 规则（W7）：阈值、冷却、总开关。设置页写、子进程每轮读。
  const watchdogPolicy = new WatchdogPolicyStore(db);
  // 它自己的模型（W5）：没配就退回默认 LLM。
  const watchdogModel = new WatchdogModelStore(db);
  /**
   * 子进程的宿主。注册 IPC 时它还没建出来（下面要拿 `work` 等装配），
   * 所以用一个晚绑定的引用：设置页改了模型要能立刻通知到它。
   */
  let watchdogHost: WatchdogHost | null = null;
  const instanceId = randomUUID();
  const previousRun = systemEvents.uncleanExit(instanceId);
  if (previousRun) {
    systemEvents.recordSafely({
      kind: 'process.unclean_exit',
      severity: 'warning',
      subjectType: 'process',
      summary: '上一次运行时没有正常退出：有可能有任务停在中途。',
      detail: {
        lastSeenAt: new Date(previousRun.at).toISOString(),
        previousInstance: previousRun.instanceId,
        pid: previousRun.pid,
        state: previousRun.state,
      },
    });
  }
  systemEvents.beat({ instanceId, pid: process.pid });
  const heartbeat = setInterval(() => {
    try {
      systemEvents.beat({ instanceId, pid: process.pid });
    } catch (error) {
      // 心跳写不进去说明库有问题；它不该把整个应用带下去。
      console.warn('[heartbeat] 写不进去', error);
    }
  }, 15_000);
  heartbeat.unref?.();
  syncQuitCleanups.push(() => {
    clearInterval(heartbeat);
    try {
      systemEvents.beat({ instanceId, pid: process.pid, state: 'stopping' });
    } catch {
      // 退出路径上没什么可做的：下一次启动会把它当成异常退出，那也不算错。
    }
  });
  // `app.exit()`（探针全走这条路）不会触发 `before-quit`。没有这一条，每跑一次
  // 探针都会留下一条"上次没正常退出"，把真正的异常淹掉。
  process.on('exit', () => {
    try {
      systemEvents.beat({ instanceId, pid: process.pid, state: 'stopping' });
    } catch {
      // 同步写都失败，说明库已经不可用了；记录退出状态不是这时该做的事。
    }
  });
  const credentialStore = new FileCredentialStore(`${appPaths.userData}/credentials.json`);
  const modelConfig = new ModelConfigService(db, credentialStore, networkClient);
  const network = new NetworkProxyService(db, {
    cipher: { encrypt: encryptSecret, decrypt: decryptSecret },
    apply: applyProxy,
  });
  const assistantTools = new AssistantToolsService(db, networkClient);
  const companyService = new CompanyService(db);
  const notificationSettingsStore = new NotificationSettingsStore(db);
  let wallpaperPowerState: WallpaperPowerState = {
    windowVisible: true,
    windowFocused: true,
    windowMinimized: false,
    systemSuspended: false,
    onBattery: typeof powerMonitor.isOnBatteryPower === 'function' ? powerMonitor.isOnBatteryPower() : false,
  };
  const wallpaperPowerListeners = new Set<(state: WallpaperPowerState) => void>();
  const publishWallpaperPowerState = (patch: Partial<WallpaperPowerState>) => {
    const next: WallpaperPowerState = { ...wallpaperPowerState, ...patch };
    if (
      next.windowVisible === wallpaperPowerState.windowVisible &&
      next.windowFocused === wallpaperPowerState.windowFocused &&
      next.windowMinimized === wallpaperPowerState.windowMinimized &&
      next.systemSuspended === wallpaperPowerState.systemSuspended &&
      next.onBattery === wallpaperPowerState.onBattery
    ) {
      return;
    }
    wallpaperPowerState = next;
    for (const listener of wallpaperPowerListeners) {
      listener(next);
    }
  };
  const notifications = new NotificationService({
    settingsStore: notificationSettingsStore,
    getAssistantName: () => companyService.get().assistantName.trim() || 'Buddy',
    getWindow: () => (mainWindow && !mainWindow.isDestroyed() ? mainWindow : null),
    ensureWindow: () => ensureAndFocusMainWindow?.() ?? null,
    getWindowState: () => ({
      windowVisible: wallpaperPowerState.windowVisible,
      windowFocused: wallpaperPowerState.windowFocused,
      windowMinimized: wallpaperPowerState.windowMinimized,
    }),
    isHeadless: isHeadlessMode,
    resolveIconPath: () => resolveBrandIcon('png') ?? resolveBrandIcon('ico'),
  });
  let windowTray: MainWindowTray | null = null;
  const updatePrefsStore = new UpdatePrefsStore(db);
  const updateReleaseClient = new ReleaseClient({
    userDataPath: appPaths.userData,
    network: networkClient,
  });
  const updateService = new AppUpdateService({
    prefsStore: updatePrefsStore,
    releaseClient: updateReleaseClient,
    getProxyCredentials: getActiveProxyCredentials,
    onBeforeQuitForInstall: () => {
      isQuittingForUpdate = true;
      windowTray?.dispose();
    },
    onUpdatePrompt: (snapshot) => {
      if (!snapshot.availableVersion) return;
      notifications.notifyUpdate({
        version: snapshot.availableVersion,
        title: `v${snapshot.availableVersion}`,
        ...(snapshot.releaseNotes ? { body: snapshot.releaseNotes } : {}),
      });
    },
  });
  const unsubscribeUpdateActions = notifications.subscribeAction((event) => {
    if (event.target.kind !== 'update') return;
    const action = event.target.action ?? 'open';
    if (action === 'download') {
      updateService.openPrompt();
      void updateService.download();
    } else if (action === 'skip') {
      updateService.skipVersion(event.target.version);
    } else if (action === 'later') {
      updateService.remindLater();
    } else {
      updateService.openPrompt();
    }
  });
  // One instance for the process: the router writes threads here, IPC reads them.
  const threads = new ThreadRepository(db);
  // 全新安装要有一个人能干活：界面上已经没有招聘和组织架构了，
  // 所以这里自动建**一个**执行体（不是以前那个六个人的演示公司）。
  // 用 `OPC_COMPANY_SETUP=<file>` 导入模板仍然有效，它会先于这一步发生。
  try {
    const before = threads.listAllWorkers().length;
    seedExecutor(db);
    if (before === 0) console.warn('[OPC] 已创建默认执行体「小助手」：可以直接丢目标给它了。');
  } catch (error) {
    console.error('[OPC] 创建默认执行体失败', error);
  }

  chat = new ChatService({
    db,
    conversations: [],
  });
  threads.onReportCreated = (report) => {
    const conversationId = chat?.ensureAssistant();
    const activity = conversationId ? chat?.getActivity(conversationId) : undefined;
    // Normal chat-dispatched work may finish with a silent durable report.
    // While this conversation is active, promote that result into the Router
    // queue so completion can be summarized back to the user. Background or
    // speculative work stays silent when the assistant is idle.
    const reportThread = report.threadId ? threads.getThread(report.threadId) : null;
    // A normal user-dispatched line may finish after the short "working"
    // activity indicator has returned to idle. In that case gating promotion on
    // the current activity loses the completion forever: the durable report stays
    // silent and Router is never given a chance to summarize it. Manual lines are
    // the chat/goal path; folder/webhook and explicitly speculative lines keep
    // their background semantics.
    const reportTask = report.taskId ? work?.getTask(report.taskId) : undefined;
    if (conversationId && shouldPromoteManualCompletion(report, reportThread, reportTask)) {
      const promoted = threads.promoteReport(report.id);
      if (promoted) report = promoted;
    }
    const shouldWake = shouldWakeRouterForReport(report);
    if (shouldWake && conversationId && activity && activity.phase !== 'idle') {
      chat?.setActivity(conversationId, 'organizing');
    }
    // A completed worker writes its result through this callback. Updating the
    // activity indicator alone is not enough: the Router must be scheduled to
    // consume the new report, otherwise the conversation remains in thinking
    // forever until another user message happens to wake it.
    if (shouldWake) wakeRouter();
    // Worker reports are input to the Router's final response. Only a direct
    // question remains an interactive chat card; approvals have their own card
    // callback below. This keeps the user-facing transcript free of duplicate
    // report cards and intermediate execution details.
    if (!conversationId || report.kind !== 'question') return;
    chat?.appendWorkflowCard(conversationId, {
      type: 'workflow',
      reportId: report.id,
      threadId: report.threadId,
      ...(report.taskId ? { taskId: report.taskId } : {}),
      kind: report.kind === 'question' ? 'question' : 'report',
      title: report.title,
      body: report.body,
      state: 'pending',
    });
    notifications.notifyQuestion({
      reportId: report.id,
      threadId: report.threadId,
      ...(report.taskId ? { taskId: report.taskId } : {}),
      title: report.title,
      body: report.body,
    });
    if (report.level === 'decide') chat?.setActivity(conversationId, 'waiting_user');
  };
  threads.onReportRead = (reportId) => {
    chat?.updateWorkflowCard(reportId, 'resolved');
    const conversationId = chat?.ensureAssistant();
    if (conversationId && chat?.getActivity(conversationId)?.phase === 'waiting_user') {
      chat?.setActivity(conversationId, 'thinking');
    }
  };
  // Single scan of persisted action cards during startup (previously scanned 3×).
  const initialActionCards = chat.readActionCards();
  const persistedApprovalCards = new Set<string>();
  const existingWorkflowCards = new Set<string>();
  for (const { block } of initialActionCards) {
    if (block.type !== 'approval' && block.type !== 'workflow') continue;
    const report = threads.getReport(block.reportId);
    if (!report || report.readAt !== null || (block.type === 'workflow' && report.kind !== 'question')) {
      if (block.type === 'approval') chat.updateApprovalCard(block.reportId, 'allowed');
      else chat.updateWorkflowCard(block.reportId, 'resolved');
      continue;
    }
    if (block.type === 'approval') persistedApprovalCards.add(block.reportId);
    else existingWorkflowCards.add(block.reportId);
  }
  const routerConversation = chat.ensureAssistant();
  for (const report of threads.listPendingConversationReports(200).filter((item) => item.kind === 'question')) {
    if (existingWorkflowCards.has(report.id)) continue;
    chat.appendWorkflowCard(routerConversation, {
      type: 'workflow',
      reportId: report.id,
      threadId: report.threadId,
      ...(report.taskId ? { taskId: report.taskId } : {}),
      kind: report.kind === 'question' ? 'question' : 'report',
      title: report.title,
      body: report.body,
      state: 'pending',
    });
  }

  // Markdown-first memory engine (`<userData>/memory/`): pure .md files + in-memory BM25 index + incremental reflector.
  const memoryStore = new MarkdownMemoryStore(path.join(appPaths.userData, 'memory'));
  memoryStore.ensureInitialized();
  const memoryIndex = new MemorySearchIndex(memoryStore);
  const facts = new FactService(db);
  const billingSettings = new BillingSettingsService(db);
  billingSettings.ensureDefaults();
  const usage = new UsageRepository(db);
  try {
    const imported = usage.backfillLegacyTasks();
    if (imported > 0) console.warn(`[usage] 已导入 ${imported} 条历史任务汇总用量`);
  } catch (error) {
    console.warn('[usage] 历史任务汇总回填失败', error);
  }
  const imageService = new ImageService(modelConfig, networkClient, usage);
  const videoService = new VideoService(modelConfig, networkClient, usage, () => billingSettings.get().pricingMode);
  const speechService = new SpeechService(modelConfig, networkClient, usage);
  const decisionService = new DecisionService(modelConfig, usage, () => billingSettings.get().pricingMode);
  const translationService = new TranslationService(modelConfig, usage, () => billingSettings.get().pricingMode);

  const memoryReflector = new MemoryReflector({
    store: memoryStore,
    index: memoryIndex,
    complete: async ({ systemPrompt, userPrompt }) => {
      const defaults = modelConfig.getDefaults().llm;
      if (!defaults) throw new Error('未配置默认 LLM 模型');
      const models = await modelConfig.ensureLiveModels();
      const model = models.getModel(defaults.providerId, defaults.modelId);
      if (!model) throw new Error('找不到模型');
      const answer = await models.complete(model, {
        systemPrompt,
        messages: [{ role: 'user', content: [{ type: 'text', text: userPrompt }] }],
      } as never);
      return ((answer as { content?: { type: string; text?: string }[] }).content ?? [])
        .filter((block) => block.type === 'text')
        .map((block) => block.text ?? '')
        .join('');
    },
    readMessagesSince: (afterMessageId, limit = 40) => {
      const assistantId = chat?.ensureAssistant();
      if (!assistantId || !chat) return [];
      const transcript = chat.readRecentTranscriptForReflection(
        assistantId,
        Math.max(limit * 2, 80),
      );
      if (!afterMessageId) return transcript.slice(-limit);
      const idx = transcript.findIndex((m) => m.id === afterMessageId);
      const slice = idx >= 0 ? transcript.slice(idx + 1) : transcript.slice(-limit);
      return slice.slice(0, limit);
    },
  });
  const startupHousekeepingTimer = setTimeout(() => {
    void memoryReflector.runHousekeepingIfDue();
  }, 60_000);
  startupHousekeepingTimer.unref?.();
  syncQuitCleanups.push(() => {
    clearTimeout(startupHousekeepingTimer);
    memoryReflector.dispose();
    memoryStore.flushPendingState();
  });
  // One runtime service for the whole process: employees, acceptance scripts and
  // the settings page must see exactly the same interpreters. The app-owned
  // `<userData>/runtimes` directory is where the PATH shims live.
  const runtimeService = new RuntimeService(db, {
    userDataDir: appPaths.userData,
    network: networkClient,
  });
  const skillPacks = new SkillPackService({
    db,
    userDataDir: appPaths.userData,
    sourceDir: resolveSkillPacksSourceDir({
      packaged: app.isPackaged,
      appPath: app.getAppPath(),
      resourcesPath: process.resourcesPath,
    }),
    runtime: runtimeService,
    network: networkClient,
  });
  if (isHeadlessMode) {
    await skillPacks.initialize();
  }
  const bundledSkillsDir = resolveBundledSkillsDir({
    packaged: app.isPackaged,
    appPath: app.getAppPath(),
    resourcesPath: process.resourcesPath,
  });
  runtimeService.registerSkillEnvProvider({
    envOverlay: () => skillPacks.envOverlay(),
    sandboxRoots: () => [
      ...skillPacks.sandboxReadOnlyRoots(),
      ...(existsSync(bundledSkillsDir) ? [bundledSkillsDir] : []),
    ],
  });
  const browserInstall = new BrowserInstallService(db, appPaths.userData);
  browserBroker = new BrowserBroker(browserInstall, appPaths.artifactsDir);
  const desktopInstall = new DesktopInstallService(db, appPaths.userData);
  desktopBroker = new DesktopBroker(desktopInstall, appPaths.artifactsDir);
  if (isHeadlessMode) {
    await desktopBroker.initialize();
  }
  const douyinInstall = new DouyinInstallService(db, appPaths.userData);

  const ocrSettings = new OcrSettingsStore(db);
  const ocr = ensureOcr(ocrSettings);
  const shellExecutionSettings = new ShellExecutionSettingsStore(db);
  // 计费口径：定价策略 + 展示币种 + 手工汇率。汇率只影响渲染，不写进账本。
  // Pi extensions on this machine (`~/.pi/agent/extensions`). Scanning is free;
  // only the ones you turned on are imported.
  const piExtensions = new PiExtensionHost({ userDataDir: appPaths.userData });
  // Skills are Markdown, so there is nothing to trust: they are discovered and
  // available unless you switches them off.
  const piSkills = new PiSkillHost({
    userDataDir: appPaths.userData,
    bundledDir: bundledSkillsDir,
    managedDir: skillPacks.managedSkillsDir,
    extraManagedDirs: () =>
      douyinInstall.settings().enabled && douyinInstall.isSkillReady()
        ? [douyinInstall.skillsRootDir]
        : [],
    reservedNames: skillPacks.reservedSkillNames(),
  });
  skillPacks.onSkillsChanged = () => piSkills.invalidateCache();
  douyinInstall.onSkillsChanged = () => piSkills.invalidateCache();
  douyinBroker = new DouyinBroker(douyinInstall, {
    onSkillFilesUpdated: () => piSkills.invalidateCache(),
  });
  if (isHeadlessMode) {
    await douyinBroker.initialize();
  }
  // 外部能力（MCP）：读 `<userData>/mcp.json`，再读 pi 的 `~/.pi/agent/mcp.json`。
  // 一个服务器连不上只会让它的工具不在，不影响别的、也不影响这个应用能不能开。
  // OAuth 的 token 存在 userData 下（加密）：和模型的凭据分开放，两件事生命周期不一样。
  configureMcpAuth(appPaths.userData);
  configureMcpSecrets(appPaths.userData);
  const readMcp = () => readMcpConfig({ userDataDir: appPaths.userData }).servers;
  const mcpConfigured = readMcp();
  if (mcpConfigured.length > 0) {
    console.warn(`[mcp] 读到 ${mcpConfigured.length} 个服务器：${mcpConfigured.map((s) => s.name).join('、')}`);
  }
  let wakeRouter: () => void = () => undefined;
  let channelManager: ChannelManager | null = null;
  let pideckBridge: PiDeckBridge | null = null;
  let dealWatch: DealWatchService | null = null;
  const channelStore = new ChannelStore(db);
  work = new WorkService({
    db,
    threads,
    faults: systemEvents,
    paths: appPaths,
    upsertTaskCard: () => undefined,
    onApprovalCard: ({ report, task, tool, browser, desktop, douyin, shell, mcp }) => {
      const conversationId = chat?.ensureAssistant();
      if (!conversationId) return;
      chat?.appendApprovalCard(conversationId, {
        type: 'approval',
        reportId: report.id,
        threadId: report.threadId,
        taskId: task.id,
        tool,
        ...(mcp ? { mcp } : {}),
        ...(browser ? { browser } : {}),
        ...(desktop ? { desktop } : {}),
        ...(douyin ? { douyin } : {}),
        ...(shell ? { shell } : {}),
        title: report.title,
        body: report.body,
        state: 'pending',
      });
      notifications.notifyApproval({
        reportId: report.id,
        threadId: report.threadId,
        taskId: task.id,
        title: report.title,
        body: report.body,
        tool,
      });
      const sourceThread = threads.getThread(report.threadId);
      if (sourceThread?.replyTarget && channelManager) {
        void channelManager.sendApprovalNotice(sourceThread.replyTarget, {
          title: report.title,
          body: report.body,
          tool,
        });
      }
    },
    onApprovalResolved: (reportId, state) => {
      chat?.updateApprovalCard(reportId, state);
      const conversationId = chat?.ensureAssistant();
      if (conversationId) chat?.setActivity(conversationId, 'thinking');
    },
    shellExecution: shellExecutionSettings,
    mcp: readMcp,
    modelConfig,
    assistantTools,
    channelStore,
    usageRepository: usage,
    pricingMode: () => billingSettings.get().pricingMode,
    images: imageService,
    videos: videoService,
    speech: speechService,
    decisions: decisionService,
    memoryStore,
    memoryIndex,
    memoryReflector,
    facts,
    network: networkClient,
    runtime: runtimeService,
    ocr,
    piExtensions,
    piSkills,
    skillPacks,
    wakeRouter: () => wakeRouter(),
    browser: browserBroker,
    desktop: desktopBroker,
    douyin: douyinBroker,
  });
  const seenTaskStatus = new Map<string, string>();
  for (const row of db
    .prepare('SELECT id, status FROM task ORDER BY updated_at DESC LIMIT 200')
    .all() as Array<{ id: string; status: string }>) {
    seenTaskStatus.set(row.id, row.status);
  }
  let syncWatchdogDemand: () => void = () => undefined;
  const unsubscribeTaskNotify = work.subscribe((changedTask) => {
    const previous = seenTaskStatus.get(changedTask.id);
    seenTaskStatus.set(changedTask.id, changedTask.status);
    if (seenTaskStatus.size > 500) {
      const firstKey = seenTaskStatus.keys().next().value;
      if (firstKey) seenTaskStatus.delete(firstKey);
    }
    syncWatchdogDemand();
    const transitionedToFailure =
      (changedTask.status === 'failed' || changedTask.status === 'rejected') &&
      previous !== undefined &&
      previous !== 'failed' &&
      previous !== 'rejected';
    if (!transitionedToFailure || changedTask.parentTaskId || !changedTask.threadId) return;
    notifications.notifyError({
      dedupeId: changedTask.id,
      threadId: changedTask.threadId,
      taskId: changedTask.id,
      title: changedTask.title,
      body: changedTask.error || changedTask.acceptance?.reason || changedTask.title,
    });
  });
  // Development phase: discard approval prompts created before chat cards were
  // introduced, otherwise old queue state can leave threads permanently waiting.
  for (const threadId of threads.clearPendingApprovals(persistedApprovalCards)) {
    const thread = threads.getThread(threadId);
    const stillWaiting = threads.listReportsOf(threadId, 50).some(
      (report) => report.readAt === null && report.kind !== 'approval',
    );
    if (thread?.state === 'waiting' && !stillWaiting) threads.setState(threadId, 'open');
  }

  // v2 路由：在 IPC 之前建好，聊天输入可以直接创建工作线。
  // 定时器在下面按「非无头」条件启动——这里只创建，不驱动。
  /**
   * 两层过滤的配置（§3.1）。存在 `app_setting` 里，设置页写、调度循环每一轮读。
   */
  const triage = new TriagePolicyStore(db);
  const schedules = new RouterScheduleRepository(db);
  const realtimeFlowRepo = new RealtimeFlowRepository(db);

  const channelAttachmentsDir = path.join(appPaths.userData, 'channel-attachments');
  channelManager = new ChannelManager({
    store: channelStore,
    threads,
    ...(chat ? { chat } : {}),
    attachmentsDir: channelAttachmentsDir,
    allowedFileRoots: [appPaths.workspaceDir, channelAttachmentsDir],
    onAcceptedEvent: () => wakeRouter(),
    interceptDirectMessage: (message) =>
      pideckBridge ? pideckBridge.handleDirectMessage(message) : false,
    interceptGroupMessage: (message) => dealWatch?.handleGroupMessage(message) ?? false,
    onGitHubAvailabilityChanged: () => {
      void work?.invalidateAllHarnesses();
    },
    resolveTaskArtifactPath: (taskId, relPath) => {
      if (!taskId || !work) return null;
      const task = work.getTask(taskId);
      if (!task) return null;
      const taskDir = path.resolve(appPaths.workspaceDir, task.workspaceRelPath);
      const target = path.resolve(taskDir, relPath);
      if (target !== taskDir && !target.startsWith(`${taskDir}${path.sep}`)) return null;
      return target;
    },
    onPairingRequest: (req, channelName) => {
      notifications.notifyQuestion({
        reportId: req.id,
        title: `${channelName} 配对请求：${req.senderName}`,
        body: req.firstMessagePreview
          ? `消息预览：${req.firstMessagePreview}（请到「设置 → 应用渠道」审批）`
          : '请到「设置 → 应用渠道」允许或拒绝该用户的私聊访问。',
      });
    },
  });
  for (const plugin of createLazyChannelPlugins(channelStore)) {
    channelManager.registerPlugin(plugin);
  }
  dealWatch = new DealWatchService({
    models: modelConfig,
    rulesPath: path.join(appPaths.userData, 'watch-rules.json'),
    send: ({ address, text, mentions, forceImage }) => {
      if (!channelManager) return Promise.resolve({ ok: false, error: '渠道服务未就绪' });
      let resolvedAddress = address;
      if (
        address.startsWith('milky:group:') &&
        !channelStore.getMilkyConfig().enabled &&
        channelStore.getOneBotConfig().enabled
      ) {
        resolvedAddress = `onebot:group:${address.slice('milky:group:'.length)}`;
      } else if (
        address.startsWith('onebot:group:') &&
        !channelStore.getOneBotConfig().enabled &&
        channelStore.getMilkyConfig().enabled
      ) {
        resolvedAddress = `milky:group:${address.slice('onebot:group:'.length)}`;
      }
      return channelManager.sendProactiveMessage({
        address: resolvedAddress,
        text,
        mentions,
        forceImage,
      });
    },
  });
  pideckBridge = new PiDeckBridge({
    statePath: path.join(appPaths.userData, 'pideck-bridge.json'),
    appDataDir: app.getPath('appData'),
    readUserDoc: () => {
      try {
        return memoryStore.readDoc('USER.md').content;
      } catch {
        return '';
      }
    },
    sendDm: async (text, address) => {
      if (!channelManager) return { ok: false, error: '渠道服务未就绪' };
      const resolvedAddress =
        address ??
        (channelStore.getMilkyConfig().enabled
          ? PIDECK_BRIDGE_OWNER_ADDRESS
          : channelStore.getOneBotConfig().enabled
            ? PIDECK_BRIDGE_ONEBOT_ADDRESS
            : PIDECK_BRIDGE_OWNER_ADDRESS);
      return channelManager.sendProactiveMessage({
        address: resolvedAddress,
        text,
      });
    },
  });

  const realtimeWebhookServer = new RealtimeWebhookServer();
  const realtimeBrowserBridge = browserBroker
    ? createBrowserCdpObserverBridge(browserBroker)
    : undefined;
  const realtimeEngine = new RealtimeEngine({
    repo: realtimeFlowRepo,
    network: networkClient,
    ...(realtimeBrowserBridge ? { browserBridge: realtimeBrowserBridge } : {}),
    webhookServer: realtimeWebhookServer,
    faults: systemEvents,
    onEventEnqueued: () => wakeRouter(),
    notifyDesktop: (input) =>
      notifications.notifyRealtimeAlert({
        triggerId: input.triggerId,
        title: input.title,
        body: input.body,
        urgency: input.urgency,
      }),
    sendChannelMessage: (input) =>
      channelManager
        ? channelManager.sendProactiveMessage(input)
        : Promise.resolve({ ok: false, error: '渠道服务未就绪' }),
  });
  const realtimeFlows = new RealtimeFlowService({
    repo: realtimeFlowRepo,
    engine: realtimeEngine,
    network: networkClient,
    ...(realtimeBrowserBridge ? { browserBridge: realtimeBrowserBridge } : {}),
    webhookServer: realtimeWebhookServer,
  });

  /**
   * Router：一个真的会话。
   *
   * 从这一版起，`router` 不是"一个会调模型的循环"，而是**一个常驻的 LLM 会话**
   * （自己的 sqlite、自己的上下文、自己的工具），外面套一层确定性的调度循环：
   * 程序层过滤 → 直通判定 → 攒批交给会话。语义判断全在会话里，不在这个循环里。
   */
  let activeRouterStream: { conversationId: string; messageId: string } | null = null;
  const routerHost = createRouterHost({
    db,
    threads,
    faults: systemEvents,
    agentsDir: appPaths.agentsDir,
    workspaceDir: appPaths.workspaceDir,
    modelConfig,
    assistantTools,
    channelStore,
    usageRepository: usage,
    pricingMode: () => billingSettings.get().pricingMode,
    envFor: () => runtimeService.envFor() as Record<string, string>,
    context: () => getBackgroundContext(),
    /** 两层过滤怎么配：设置页写、每一轮读（改完立刻生效）。 */
    policy: () => triage.get(),
    /** 语义门用的分类器；没配模型时这一层自动关掉，不是错误。 */
    decisions: decisionService,
    memoryStore,
    memoryIndex,
    memoryReflector,
    /** 工作台的规矩：执行体的提示词里有，Router 也得有。 */
    facts,
    personalPreferences: () => companyService.getPersonalPreferences(),
    workerCapabilities: () => work?.routerCapabilities() ?? [],
    schedules,
    realtimeFlows,
    openLine: createLineOpener({
      threads,
      createTask: work!.createTask,
      // 启动但不等待：派活是异步的，Router 拿到 id 就结束这一轮（§4.1）。
      startTask: (taskId) => work!.runTask(taskId),
      // 谁来干：按模板匹配技能，而不是"名单里的第一个"。
      resolveWorker: ({ threadId, template, hint }) => {
        const templates = threads.listTemplateWorkers();
        const pool = templates.length > 0 ? templates : threads.listAllWorkers();
        const people = pool.map((worker) => ({
          ownerId: worker.id,
          name: worker.name,
          skills: worker.skills,
        }));
        const picked = pickWorker(people, template, hint);
        if (!picked) return null;
        const worker = threads.ensureWorker({
          threadId,
          ownerId: picked.ownerId,
          name: picked.name,
          template,
        });
        return { ownerId: picked.ownerId, workerId: worker.id };
      },
    }),
    // Router 对你说话：走聊天这条唯一的外观信道（§2.2）。
    reply: (response) => {
      const conversationId = chat!.ensureAssistant();
      if (activeRouterStream) {
        chat!.clearRouterStream(activeRouterStream.conversationId);
        activeRouterStream = null;
      }
      const markdownText = response.blocks
        .filter((block) => block.type === 'markdown')
        .map((block) => block.text)
        .join('\n\n');
      chat!.appendRouterMessage(conversationId, markdownText, response.blocks);
      const fallbackText = response.blocks
        .map((block) =>
          'title' in block && typeof block.title === 'string'
            ? block.title
            : 'summary' in block && typeof block.summary === 'string'
              ? block.summary
              : '',
        )
        .filter(Boolean)
        .join(' · ');
      notifications.notifyReply({
        conversationId,
        text: markdownText.trim() || fallbackText,
      });
    },
    streamReply: (event) => {
      if (!chat) return;
      if (event.type === 'clear') {
        if (activeRouterStream) {
          chat.clearRouterStream(activeRouterStream.conversationId);
          activeRouterStream = null;
        }
        return;
      }
      if (event.type === 'delta') {
        const text = event.text ?? '';
        if (!text) return;
        if (!activeRouterStream) {
          const conversationId = chat.ensureAssistant();
          const messageId = chat.beginRouterStream(conversationId);
          if (!messageId) return;
          activeRouterStream = { conversationId, messageId };
        }
        chat.updateRouterStream(activeRouterStream.conversationId, activeRouterStream.messageId, text);
        return;
      }
      // event.type === 'finish'
      const finalText = event.text?.trim() ?? '';
      if (activeRouterStream) {
        const { conversationId, messageId } = activeRouterStream;
        activeRouterStream = null;
        chat.finishRouterStream(conversationId, messageId, finalText || undefined);
        if (finalText) {
          notifications.notifyReply({ conversationId, text: finalText });
        }
        return;
      }
      if (finalText) {
        const conversationId = chat.ensureAssistant();
        chat.appendRouterMessage(conversationId, finalText);
        notifications.notifyReply({ conversationId, text: finalText });
      }
    },
    externalReply: async (target, response, fallbackText) => {
      await channelManager?.sendExternalReply(target, response, fallbackText);
    },
    channels: {
      listTargets: () => channelManager?.listTargets() ?? [],
      sendMessage: (input) =>
        channelManager
          ? channelManager.sendProactiveMessage(input)
          : Promise.resolve({ ok: false, error: '渠道服务未就绪' }),
    },
    onActivity: (phase, meta) => {
      const conversationId = chat?.ensureAssistant();
      if (!conversationId) return;
      if (phase === 'completed') {
        chat?.completeActivity(conversationId);
      } else if (phase === 'error') {
        chat?.showActivityError(conversationId);
      } else {
        chat?.setActivity(conversationId, phase, undefined, meta);
      }
    },
    /**
     * 你中途改方向（§8.2）。
     *
     * 没有这一行，`steer_line` 就是一个空插座：模型会调它、会失败，而"改主意"
     * 在双层架构里没有第二条路可走——你只能看着一条跑错方向的活跑完。
     */
    steer: (threadId, note, options) => work!.steerThread(threadId, note, options),
    continueLine: (input) => work!.continueThread(input),
    abortLine: (threadId, reason, options) =>
      work!.abortThread(threadId, reason, {
        closeThread: options?.closeThread === true,
        pruneFailedTurn: true,
      }),
    onWorkerRetired: (workerId) => {
      void work?.evictWorkerRuntime(workerId);
    },
  });
  const goalRouter = routerHost;

  const ROUTER_RETRY_BACKOFF_MS = [5_000, 15_000, 30_000, 60_000] as const;
  let routerRetryTimer: ReturnType<typeof setTimeout> | null = null;
  let routerRetryAttempt = 0;

  const clearRouterRetry = (): void => {
    if (routerRetryTimer !== null) {
      clearTimeout(routerRetryTimer);
      routerRetryTimer = null;
    }
    routerRetryAttempt = 0;
  };

  const scheduleRouterRetry = (): void => {
    if (routerRetryTimer !== null || isHeadlessMode) return;
    const delay =
      ROUTER_RETRY_BACKOFF_MS[Math.min(routerRetryAttempt, ROUTER_RETRY_BACKOFF_MS.length - 1)] ??
      60_000;
    routerRetryAttempt += 1;
    routerRetryTimer = setTimeout(() => {
      routerRetryTimer = null;
      pushTick();
    }, delay);
    routerRetryTimer.unref?.();
  };

  syncQuitCleanups.push(() => {
    clearRouterRetry();
  });

  /**
   * 推一轮调度，不等它跑完。
   *
   * `tick` 是 `async` 的（语义门和 Router 会话都可能等待），调用方不 await 它，所以
   * 你打完字仍会立刻看到自己的消息；同一时间的后续触发由 Router 单飞并在当前轮结束
   * 后自动补跑。失败只记日志，事件会回到队列并按指数退避重试（平时零轮询）。
   */
  const pushTick = (): void => {
    const activity = chat?.getActivity(routerConversation);
    if (activity?.phase === 'delivered') chat?.setActivity(routerConversation, 'thinking');
    void goalRouter.tick().then(
      (report) => {
        logTick(report);
        if (report.failed > 0) {
          scheduleRouterRetry();
        } else {
          clearRouterRetry();
        }
      },
      (error: unknown) => {
        console.error('[router] 一轮调度失败', error);
        chat?.showActivityError(routerConversation);
        scheduleRouterRetry();
      },
    );
  };
  wakeRouter = pushTick;

  /**
   * 你在聊天里说话 = 一条 Trigger（§3「事件驱动」）。
   *
   * 注意这里**不带 `threadKey`**：聊天是人对 Router 说话的信道，不是某条工作线的
   * 事件流。带上键的话，一旦 Router 为这个话题开过线，后面每句话都会被直通给那个
   * 执行体，Router 就再也听不到你说话了——那是把信道和执行流混成一件事。
   */
  chat.onUserMessage = ({ conversationId, text, attachments }) => {
    memoryReflector.noteUserMessage();
    const transcript = chat!.readRecentTranscript(conversationId, 40);
    const priorMessages = transcript.slice(0, -1);
    const priorUserAttachments = referencedConversationUserAttachments({
      text,
      messages: priorMessages,
      hasCurrentAttachments: Boolean(attachments?.length),
    });
    const priorArtifacts = referencedConversationArtifacts({
      text,
      messages: transcript,
      workspaceRoot: appPaths.workspaceDir,
      getTask: (taskId) => work?.getTask(taskId),
    });
    const comparable = (value: string) => {
      const resolved = path.resolve(value);
      return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
    };
    const seenPaths = new Set<string>();
    const files = [...(attachments ?? []), ...priorUserAttachments, ...priorArtifacts]
      .filter((attachment) => {
        const key = comparable(attachment.path);
        if (seenPaths.has(key)) return false;
        seenPaths.add(key);
        return true;
      })
      .slice(0, MAX_CHAT_ATTACHMENTS_PER_MESSAGE);
    threads.enqueueEvent({
      source: 'im',
      kind: 'user_message',
      payload: { text, directUser: true, ...(files.length ? { attachments: files } : {}) },
    });
    // Option A: If Router is mid-generation, preemptively abort it and prune its dead turn,
    // then immediately run a fresh tick so Router can decide steer/continue/abort/open in 1-2s.
    if (goalRouter.router.busy || goalRouter.session.busy) {
      void goalRouter
        .interrupt('user_new_message', { requeue: true })
        .catch(() => undefined)
        .finally(() => pushTick());
      return;
    }
    pushTick();
  };

  /**
   * 你在对话里丢一个目标。
   *
   * 只开线 + 写入事件，**不直接建任务**：这件事值不值得做、该给谁做，仍然是
   * Router 的决定。开线在这里做，是为了让 UI 立刻能显示它，而不是等下一轮 tick。
   */
  const startGoal = async (goal: string): Promise<WorkThread> => {
    const title = goal.split('\n')[0]?.slice(0, 60).trim() || '未命名目标';
    const thread = threads.createThread({ title, goal });
    threads.enqueueEvent({ source: 'manual', kind: 'goal', payload: { goal }, threadId: thread.id });
    // 你刚打的字不该等 20 秒：立刻推一次，剩下的交给定时器。
    pushTick();
    return thread;
  };

  // Rows created before issue keys existed get one now; new tasks allocate at insert.
  // Runs in headless mode too, so probes and the issue list see the same data.
  try {
    const filled = work.backfillIssueKeys();
    if (filled > 0) console.warn(`backfilled ${filled} issue keys`);
  } catch (error) {
    console.warn('issue key backfill failed', error);
  }

  const docPreview = new DocPreviewService({
    workspaceRoot: appPaths.workspaceDir,
    getTask: (taskId) => work?.getTask(taskId),
    findAttachment: (messageId, attachmentId, conversationId) =>
      chat!.findAttachment(messageId, attachmentId, conversationId),
    openPath: (absPath) => shell.openPath(absPath),
    workerPath: path.join(mainDir, 'spreadsheetWorker.js'),
    createWorker: (workerPath) => {
      const child = utilityProcess.fork(workerPath, [], {
        serviceName: 'opc-spreadsheet-worker',
        stdio: 'pipe',
      });
      child.stderr?.on('data', (chunk: Buffer) => {
        process.stderr.write(`[spreadsheet-worker] ${chunk.toString().trimEnd()}\n`);
      });
      return {
        postMessage: (msg) => child.postMessage(msg),
        onMessage: (cb) =>
          child.on('message', (msg) => cb(msg as SpreadsheetWorkerResponse)),
        onError: () => undefined,
        onExit: (cb) => child.on('exit', cb),
        terminate: () => {
          child.kill();
        },
      };
    },
  });

  const wallpapersDir = appPaths.wallpapersDir ?? path.join(appPaths.userData, 'wallpapers');
  const wallpaperService = new WallpaperService(wallpapersDir);
  const faviconService = new FaviconService({
    cacheDir: path.join(appPaths.cacheDir, 'favicons'),
    network: networkClient,
  });
  buddyWindowService = new BuddyWindowService({
    mainDir,
    isDev,
    ...(process.env.ELECTRON_RENDERER_URL ? { rendererUrl: process.env.ELECTRON_RENDERER_URL } : {}),
    isSmoke,
  });
  windowTray = isHeadlessMode ? null : new MainWindowTray({
    platform: process.platform,
    iconPath: resolveBrandIcon(process.platform === 'darwin' ? 'tray-template' : process.platform === 'win32' ? 'ico' : 'png'),
    locale: app.getLocale(),
    showWindow: () => ensureAndFocusMainWindow?.(),
    onHiddenChanged: (hidden) => buddyWindowService?.setMainWindowHiddenToTray(hidden),
  });
  shortcutService = new ShortcutService({
    db,
    isHeadless: isHeadlessMode,
    onSummon: () => {
      if (
        mainWindow &&
        !mainWindow.isDestroyed() &&
        mainWindow.isVisible() &&
        !mainWindow.isMinimized() &&
        mainWindow.isFocused()
      ) {
        mainWindow.minimize();
        return;
      }
      if (process.platform === 'darwin') {
        app.focus({ steal: true });
      }
      const win = ensureAndFocusMainWindow?.();
      if (win && !win.isDestroyed()) {
        win.webContents.send(IPC.shortcuts.summonedEvent);
      }
    },
    onChanged: (snapshot) => {
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed()) win.webContents.send(IPC.shortcuts.changedEvent, snapshot);
      }
    },
  });

  const docProtocolOptions = {
    pdfjsAssetsDir: resolvePdfjsAssetsDir({
      rendererDir: path.join(mainDir, '../renderer'),
      appPath: app.getAppPath(),
    }),
    resolveSessionFile: (id: string, subPath?: string) => docPreview.resolveProtocolFile(id, subPath),
  };

  const routerControls = {
    interrupt: async (reason = '用户点击停止') => {
      await goalRouter.interrupt(reason, { requeue: false }).catch(() => undefined);
      const aborted = await work!.abortActiveThreads(reason);
      const conversationId = chat?.ensureAssistant();
      if (conversationId) {
        chat?.setActivity(conversationId, 'idle');
      }
      return { ok: true, abortedThreads: aborted.abortedThreads };
    },
    getContextStats: () => goalRouter.contextStats(),
    compactContext: () => goalRouter.compactContext(),
    resetContext: async (options?: Parameters<NonNullable<Parameters<typeof registerIpc>[0]['routerControls']>['resetContext']>[0]) => {
      await goalRouter.interrupt('开启新对话', { requeue: false }).catch(() => undefined);
      let abortedThreads = 0;
      if (options?.abortRunningTasks !== false) {
        const aborted = await work!.abortActiveThreads('开启新对话');
        abortedThreads = aborted.abortedThreads;
      }
      await memoryReflector.resetAfterConversationClear({
        flush: options?.reflectMemory !== false,
      });
      threads.discardPendingEvents();
      threads.clearPendingApprovals(new Set());
      const archivedThreads = threads.archiveThreads({
        includeRunning: options?.abortRunningTasks !== false,
      });
      const clearedMessages =
        options?.clearHistory !== false && chat
          ? chat.clearConversation(routerConversation)
          : 0;
      const resetResult = await goalRouter.resetContext({
        ...(options?.handoff ? { handoff: options.handoff } : {}),
        reflectMemory: false,
      });
      return {
        ...resetResult,
        clearedMessages,
        abortedThreads,
        archivedThreads,
      };
    },
  };

  const remoteRepo = new RemoteDeviceRepository(db);
  const remoteEventHub = new RemoteEventHub();
  const remoteUploadDir = path.join(channelAttachmentsDir, 'remote');
  let remotePowerBlockerId: number | null = null;
  const remoteGatewayRef: { current: RemoteGatewayServer | null } = { current: null };
  const mobileReleaseRef: { current: MobileReleaseService | null } = { current: null };
  const remoteRpcRouter = new CoreRpcRouter(
    {
      chat,
      work,
      threads,
      schedules,
      company: companyService,
      speech: speechService,
      workspaceRoot: appPaths.workspaceDir,
      getAppInfo,
      startGoal,
      docPreview,
      eventHub: remoteEventHub,
      routerControls,
      signRemoteAssetPath: (pathname, deviceId) => {
        if (!remoteGatewayRef.current) throw new Error('RemoteGatewayServer not initialized');
        return remoteGatewayRef.current.signRemoteAssetPath(pathname, deviceId);
      },
      issueHttpToken: (deviceId) => {
        if (!remoteGatewayRef.current) throw new Error('RemoteGatewayServer not initialized');
        return remoteGatewayRef.current.issueHttpTokenForDevice(deviceId);
      },
      saveUploadedAttachment: (bytes, fileName, mimeType) => {
        if (!remoteGatewayRef.current) throw new Error('RemoteGatewayServer not initialized');
        return remoteGatewayRef.current.saveUploadedAttachment(bytes, fileName, mimeType);
      },
      emitDeviceEvent: (deviceId, topic, payload) => {
        remoteGatewayRef.current?.sendDeviceEvent(deviceId, topic, payload);
      },
      trashArtifactFile: (absPath) => shell.trashItem(absPath),
      getMobileRelease: async (refresh) =>
        mobileReleaseRef.current
          ? mobileReleaseRef.current.getLatestAndroidApkInfo(Boolean(refresh))
          : { available: false, error: '更新服务初始化中' },
      prepareMobileUpdate: async (refresh) =>
        mobileReleaseRef.current
          ? mobileReleaseRef.current.prepareAndroidApkDownload(Boolean(refresh))
          : { available: false, error: '更新服务初始化中' },
    },
    [remoteUploadDir, channelAttachmentsDir],
  );
  const broadcastRemote = (channel: string, payload: unknown) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed() && !buddyWindowService?.isBuddyWindow(win)) {
        win.webContents.send(channel, payload);
      }
    }
  };
  const remoteGateway = new RemoteGatewayServer({
    repository: remoteRepo,
    rpcRouter: remoteRpcRouter,
    eventHub: remoteEventHub,
    uploadDir: remoteUploadDir,
    docPreview,
    docProtocolOptions,
    appVersion: app.getVersion(),
    resolveApkDownloadToken: (token) => mobileReleaseRef.current?.resolveDownloadToken(token) ?? null,
    onDeviceDisconnected: (deviceId) => {
      speechService.cancelStreamsForOwner(`remote:${deviceId}`);
    },
    setPowerSaveActive: (active) => {
      if (active && remotePowerBlockerId === null) {
        remotePowerBlockerId = powerSaveBlocker.start('prevent-app-suspension');
      } else if (!active && remotePowerBlockerId !== null) {
        if (powerSaveBlocker.isStarted(remotePowerBlockerId)) {
          powerSaveBlocker.stop(remotePowerBlockerId);
        }
        remotePowerBlockerId = null;
      }
    },
    onStatusChanged: (status) => broadcastRemote(IPC.remote.changedEvent, status),
    onPairingRequest: (req) => {
      broadcastRemote(IPC.remote.pairingRequestEvent, req);
      notifications.notifyQuestion({
        reportId: req.requestId,
        title: `新安卓设备请求配对：${req.deviceName}`,
        body: `来自 ${req.remoteIp}，请到「设置 → 手机远程连接」确认是否允许接入。`,
      });
    },
    onPairingCompleted: (sessionId, error) => broadcastRemote(IPC.remote.pairingCompletedEvent, { sessionId, error }),
  });
  remoteGatewayRef.current = remoteGateway;

  const relayDeployService = new RelayDeployService({
    db,
    appVersion: app.getVersion(),
    getHostIdentity: async () => {
      const identity = await remoteRepo.getOrCreateHostIdentity();
      return { hostId: identity.hostId, hostSignPub: identity.signKeyPair.publicKeyB64 };
    },
    applyDeployedRelayUrl: async (relayUrl) => {
      await remoteGateway.updateSettings({ enabled: true, relayUrl });
    },
    onProgress: (progress) => broadcastRemote(IPC.remote.relayDeployProgressEvent, progress),
  });
  remoteGateway.setBundledRelayVersion(relayDeployService.getBundledVersion());

  const mobileReleaseService = new MobileReleaseService({
    releaseClient: updateReleaseClient,
    cacheDir: path.join(app.getPath('userData'), 'updates', 'mobile-apk'),
    getLanGatewayUrls: () => remoteGateway.getStatus().lanUrls,
    ensureLanGatewayUrls: async () => {
      let current = remoteGateway.getStatus();
      if (!current.running) {
        current = await remoteGateway.updateSettings({ enabled: true });
      }
      return current.lanUrls;
    },
  });
  mobileReleaseRef.current = mobileReleaseService;

  disposeIpc = registerIpc({
    chat,
    work,
    models: modelConfig,
    speech: speechService,
    decisions: decisionService,
    translation: translationService,
    facts,
    memoryStore,
    memoryIndex,
    memoryReflector,
    browser: browserBroker,
    desktop: desktopBroker,
    douyin: douyinBroker,
    favicons: faviconService,
    buddy: buddyWindowService,
    shortcuts: shortcutService,
    remote: remoteGateway,
    relayDeploy: relayDeployService,
    mobileRelease: mobileReleaseService,
    remoteEventHub,
    triage,
    schedules,
    realtimeFlows,
    watchdog: {
      incidents: watchdogIncidents,
      actions: watchdogActions,
      policy: watchdogPolicy,
      model: watchdogModel,
      ask: createWatchdogAnswerer({
        models: modelConfig,
        incidents: watchdogIncidents,
        actions: watchdogActions,
        events: systemEvents,
      }),
      // 模型/钥匙在别的页面改的：这里把子进程手里的那份刷新掉。
      onModelChanged: () => watchdogHost?.refreshModel(),
    },
    channels: channelManager,
    company: companyService,
    network,
    assistantTools,
    runtime: runtimeService,
    // 设置 → 运行时: engines we ship are read-only, so the page reads the disk
    // rather than a stored preference.
    bundled: { inspect: async () => [await inspectOcrRuntime(ocrAssetsDir())] },
    ocrSettings,
    shellExecution: shellExecutionSettings,
    billingSettings,
    usage,
    auth: new AuthService(() => modelConfig.runtime.createModels(), credentialStore, {
      getDeviceId: () => modelConfig.getOrCreateDeviceId(),
      agentName: 'Buddy',
    }),
    workspaceRoot: appPaths.workspaceDir,
    threads,
    startGoal,
    piExtensions,
    piSkills,
    skillPacks,
    routerControls,
    observatory: new ObservatoryService({
      work,
      threads,
      models: modelConfig,
      workspaceRoot: appPaths.workspaceDir,
      getRouterState: () => goalRouter.observatoryState(),
      openPath: (absPath) => shell.openPath(absPath),
      showItemInFolder: (absPath) => shell.showItemInFolder(absPath),
    }),
    docPreview,
    subscribeObservatoryRouter: (listener) => goalRouter.subscribeObservatory(listener),
    wallpaper: wallpaperService,
    getWallpaperPowerState: () => wallpaperPowerState,
    subscribeWallpaperPowerState: (listener) => {
      wallpaperPowerListeners.add(listener);
      return () => {
        wallpaperPowerListeners.delete(listener);
      };
    },
    notifications,
    updates: updateService,
  });

  if (!isHeadlessMode) {
    updateService.startAutoCheck();
  }

  // MCP 服务器、浏览器、桌面代理、执行体、Router、Watchdog、通道均纳入统一异步退出编排，
  // 避免 Electron 未等子进程清理完成就退出导致孤儿进程或 WAL 未收口。
  syncQuitCleanups.push(() => {
    unsubscribeTaskNotify();
    unsubscribeUpdateActions();
    if (!isQuittingForUpdate) updateService.dispose();
    notifications.dispose();
    docPreview.dispose();
    remoteEventHub.dispose();
    if (remotePowerBlockerId !== null && powerSaveBlocker.isStarted(remotePowerBlockerId)) {
      powerSaveBlocker.stop(remotePowerBlockerId);
      remotePowerBlockerId = null;
    }
    windowTray?.dispose();
    windowTray = null;
  });
  asyncQuitCleanups.push(
    () => closeAllMcpConnections(),
    () => routerHost.close(),
    () => remoteGateway.dispose(),
  );

  // Watchdog 是**另一个进程**（`docs/v2/11-watchdog-spec.md` W2）：它读同一个业务库
  // （只读连接），写自己的库；主进程卡住或崩掉时它还在。
  // 探针不加它：几十次短命进程各 fork 一个观测者，只会把探针本身拖慢。
  const watchdog = new WatchdogHost({
    // 探针可以指向一个临时业务库：它要验证"子进程真的去问了模型并落了结论"，
    // 那不该往真实的库里塞假任务。生产路径永远是 `appPaths.database`。
    businessDb:
      (isWatchdogProbe && process.env.OPC_WATCHDOG_PROBE_BUSINESS_DB) || appPaths.database,
    sessionDb: path.join(appPaths.userData, 'watchdog', 'watchdog.sqlite'),
    faults: systemEvents,
    incidents: watchdogIncidents,
    judge: createWatchdogJudge(modelConfig, () => watchdogModel.get()),
    /**
     * 判断模型的钥匙：主进程解密，只通过这条专用通道交给子进程（不进环境变量、
     * 不写盘）。拿不到静态 key（OAuth-only）时返回 null，判断退回主进程。
     */
    modelWire: () => {
      const target = watchdogModel.get() ?? modelConfig.getDefaults().llm;
      if (!target) return null;
      const provider = modelConfig.listProviders().find((entry) => entry.id === target.providerId);
      const model = provider?.models.find((entry) => entry.id === target.modelId);
      const apiKey = modelConfig.readKey(target.providerId);
      if (!provider || !model || !apiKey) return null;
      return {
        providerId: provider.id,
        providerName: provider.name,
        baseUrl: provider.baseUrl,
        api: model.api ?? provider.api,
        modelId: model.id,
        modelName: model.name ?? model.id,
        apiKey,
      };
    },
    /**
     * 白名单动作（W6）。三件事按顺序做，缺一步都不算"修过"：
     *
     * 1. **认领**：`(incident, action)` 唯一键，重复请求直接返回"已执行过"；
     * 2. **执行**：只有 `mcp.reconnect`。断开共享连接并让 harness 失效，
     *    下一个任务会重新挂着试——幂等，最坏结果是"还是连不上"；
     * 3. **回写**：成功写 `done`，失败写 `failed` + 原因。**失败不改 incident 状态**。
     */
    performAction: async (payload) => {
      const claim = watchdogActions.claim({
        incidentId: payload.incidentId,
        action: payload.action,
        reason: payload.reason,
        evidence: payload.evidence,
      });
      // "没认领到"有四种原因，每一种的下一步都不同。旧实现把它们都说成
      // "已经执行过"——一次认领后崩溃会被永久当成修好了。
      if (claim === 'done') return { ok: true, message: '这条动作已经执行过（幂等跳过）' };
      // "正在执行"不是"已经执行"：另一次请求还没回，这一条**没有**被执行。
      // 回 ok 会让子进程把它记成修过了——与动作账本的本意相反。
      if (claim === 'in_flight') {
        return { ok: false, message: '这条动作正在别处执行，本次没有重复执行' };
      }
      if (claim === 'refused') return { ok: false, message: '这条动作之前被拒绝过，不再重试' };
      if (claim === 'exhausted') return { ok: false, message: '这条动作已经试满次数，不再重试' };

      try {
        if (payload.action === 'mcp.reconnect') {
          await closeAllMcpConnections();
          await work?.invalidateAllHarnesses();
          watchdogActions.finish(
            payload.incidentId,
            payload.action,
            'done',
            '已断开共享连接并让执行体缓存失效，下一个任务会重新挂载',
          );
          return { ok: true, message: '已重连' };
        }
        watchdogActions.finish(payload.incidentId, payload.action, 'refused', '不在白名单里');
        return { ok: false, message: `不在白名单里：${payload.action}` };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        watchdogActions.finish(payload.incidentId, payload.action, 'failed', message);
        return { ok: false, message };
      }
    },
    /**
     * 唯一的人可见出口：一条 incident 升级成 escalated 时，在这件活所属的线上
     * 放一条 `decide`。旧的主进程 Watchdog 退休之后，这句话就靠这里说。
     *
     * 只处理挂在任务上的：进程级的事（主进程不响应）没有"线"可以说话，
     * 它在库里、在镜像里，等 W7 的入口。
     */
    onEscalated: (incident) => {
      // 只有挂在任务上的升级才有"线"可以说话。进程级的事没有线，这句现在
      // 发不出去——返回 false，让镜像保持"未通知"，而不是假装已经通知过。
      if (incident.subjectType !== 'task') return false;
      const row = db
        .prepare(`SELECT thread_id, title FROM task WHERE id = ?`)
        .get(incident.subjectId) as { thread_id: string | null; title: string } | undefined;
      if (!row?.thread_id) return false;
      threads.addReport({
        threadId: row.thread_id,
        level: 'decide',
        title: row.title,
        body: [
          incident.summary,
          incident.verdict
            ? `Watchdog 判断：${incident.verdict}（置信度 ${Math.round((incident.verdictConfidence ?? 0) * 100)}%）${incident.verdictReason ? `；${incident.verdictReason}` : ''}`
            : '',
        ]
          .filter(Boolean)
          .join('\n'),
        taskId: incident.subjectId,
      });
      notifications.notifyError({
        dedupeId: incident.subjectId || incident.id,
        threadId: row.thread_id,
        taskId: incident.subjectId,
        title: row.title,
        body: incident.summary,
      });
      return true;
    },
    ...(isWatchdogProbe ? { intervalMs: 1_000 } : {}),
  });
  watchdogHost = watchdog;
  // On-demand Watchdog (Plan A): spawn only while active worker tasks exist,
  // and stop gracefully after 2 minutes idle to save ~100 MB idle RAM.
  const WATCHDOG_IDLE_STOP_MS = 2 * 60_000;
  let watchdogIdleTimer: ReturnType<typeof setTimeout> | null = null;
  const hasActiveWorkerTasks = (): boolean => {
    try {
      return Boolean(
        db
          .prepare("SELECT 1 FROM task WHERE status IN ('open', 'running', 'review') LIMIT 1")
          .get(),
      );
    } catch {
      return false;
    }
  };
  syncWatchdogDemand = () => {
    if (isHeadlessMode) return;
    if (hasActiveWorkerTasks()) {
      if (watchdogIdleTimer) {
        clearTimeout(watchdogIdleTimer);
        watchdogIdleTimer = null;
      }
      watchdog.start();
      return;
    }
    if (watchdog.pidForProbe() !== null && !watchdogIdleTimer) {
      watchdogIdleTimer = setTimeout(() => {
        watchdogIdleTimer = null;
        if (!hasActiveWorkerTasks()) {
          void watchdog.stop();
        }
      }, WATCHDOG_IDLE_STOP_MS);
      watchdogIdleTimer.unref?.();
    }
  };
  syncQuitCleanups.push(() => {
    if (watchdogIdleTimer) {
      clearTimeout(watchdogIdleTimer);
      watchdogIdleTimer = null;
    }
  });
  asyncQuitCleanups.push(() => watchdog.stop());

  if (isWatchdogJudgeProbe) {
    // 一条合成证据：同一个命令失败三次、中间夹着别的动作——正是 W4 抓到的形状。
    const verdict = await createWatchdogJudge(modelConfig)({
      taskId: 'probe',
      title: '修构建',
      goal: 'server.js 能通过 node --check，并且 README 说明用法',
      candidate: {
        kind: 'repeat_failure',
        summary: '同一个动作失败了 3 次（bash node --check server.js）',
        detail: '{"attempts":3,"seqs":[2,4,6]}',
      },
      trace: [
        { seq: 1, at: Date.now() - 5000, name: 'read', argsDigest: 'src/app.ts', ok: true },
        { seq: 2, at: Date.now() - 4000, name: 'bash', argsDigest: 'node --check server.js', ok: false },
        { seq: 3, at: Date.now() - 3000, name: 'write', argsDigest: 'server.js', ok: true },
        { seq: 4, at: Date.now() - 2000, name: 'bash', argsDigest: 'node --check server.js', ok: false },
        { seq: 5, at: Date.now() - 1000, name: 'read', argsDigest: 'src/app.ts', ok: true },
        { seq: 6, at: Date.now(), name: 'bash', argsDigest: 'node --check server.js', ok: false },
      ],
    });
    process.stdout.write(`WATCHDOG_JUDGE ${JSON.stringify(verdict)}\n`);
    app.exit(verdict.ok ? 0 : 1);
  }

  if (isWatchdogProbe) {
    watchdog.start();
    const ready = await watchdog.whenReady(8_000);
    const firstPid = watchdog.pidForProbe();
    // W8：模拟一次崩溃，看它会不会按退避策略自己回来。
    watchdog.crashForProbe();
    await new Promise((resolve) => setTimeout(resolve, 2_500));
    const restarted = await watchdog.ping();
    const secondPid = watchdog.pidForProbe();
    const before = await watchdog.ping();
    // 主进程**故意堵住自己**：一段同步忙等。同一进程里的定时器这时会停，
    // 子进程不该停——这是 W2 唯一真正要证明的事。
    const until = Date.now() + 3_000;
    while (Date.now() < until) {
      // busy wait on purpose
    }
    const after = await watchdog.ping();
    const advanced = (after?.lastTickAt ?? 0) > (before?.lastTickAt ?? 0);
    // 等这次判断落地：基线是 ready 时的计数，等到它变大或超时。
    const judgeDeadline = Date.now() + 60_000;
    const baseline = before?.judged ?? 0;
    let judged = after?.judged ?? 0;
    while (judged <= baseline && Date.now() < judgeDeadline) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      judged = (await watchdog.ping())?.judged ?? 0;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
    process.stdout.write(
      `WATCHDOG_PROBE ${JSON.stringify({
        ready,
        before,
        after,
        tickAdvancedWhileBlocked: advanced,
        restarted: Boolean(restarted) && secondPid !== null && secondPid !== firstPid,
        pids: [firstPid, secondPid],
        sessionDbExists: existsSync(path.join(appPaths.userData, 'watchdog', 'watchdog.sqlite')),
        judged,
        mirror: watchdogIncidents.listOpen(5).map((row) => ({ kind: row.kind, state: row.state })),
        actions: watchdogActions.listRecent(3),
      })}\n`,
    );
    await watchdog.stop();
    app.exit(ready && advanced && restarted ? 0 : 1);
  }

  // Auto lifecycle (§7.5): an idle thread cools first — it stops auto-replying but
  // stays readable — and only a much older one is archived, which is what triggers
  // consolidation. Probes drive both explicitly instead of waiting.
  if (!isHeadlessMode) {
    const timer = setInterval(() => {
      chat?.coolIdleConversations(IDLE_COOLING_MS);
      void chat?.sweepIdleConversations(IDLE_ARCHIVE_MS).catch(() => undefined);
    }, 5 * 60 * 1000);
    timer.unref?.();
    const dbMaintenanceTimer = setInterval(() => {
      if (!hasActiveWorkerTasks()) {
        compactIdleDatabase(db);
      }
    }, 15 * 60 * 1000);
    dbMaintenanceTimer.unref?.();
    syncQuitCleanups.push(() => {
      clearInterval(timer);
      clearInterval(dbMaintenanceTimer);
    });
  }

  // The v2 loop: a folder you drops files into becomes lines of work.
  //
  // This is the whole point of the重构 — nothing is typed into a chat window. A file
  // lands, the router decides it is worth doing, a thread opens, a task runs, and the
  // result either closes quietly or asks for a decision. Headless probes drive the
  // router themselves instead of waiting for a timer.
  let scheduleEngine: ScheduleEngine | null = null;
  if (!isHeadlessMode && work) {
    const inboxDir = path.join(appPaths.userData, 'inbox');
    try {
      mkdirSync(inboxDir, { recursive: true });
    } catch (error) {
      console.warn('[OPC] 无法创建收件目录，文件夹触发源本次不启用', error);
    }

    asyncQuitCleanups.push(() => channelManager?.stopAll() ?? Promise.resolve());
    asyncQuitCleanups.push(() => {
      pideckBridge?.stop();
      return Promise.resolve();
    });

    const watcher = new FolderWatcher({
      dir: inboxDir,
      onFile: (file) => {
        threads.enqueueEvent({
          source: 'folder',
          kind: 'folder.added',
          payload: {
            file: file.relPath,
            goal: `处理新到的文件 ${file.relPath}，把结果留在工作区并附一个可运行的验收脚本`,
          },
        });
        pushTick();
      },
    });
    watcher.start();

    scheduleEngine = new ScheduleEngine({
      schedules,
      onDue: (result, reason) => {
        console.warn(
          `[router] 已触发 ${result.due.length} 个定时计划（来源：${reason}），合并 ${result.skipped} 次过期执行`,
        );
        pushTick();
      },
      onError: (error, reason) => {
        console.error(`[router] 定时计划检查失败（来源：${reason}）`, error);
      },
    });
    scheduleEngine.start();
    realtimeFlows.start();

    // Drain any pending events left over from a prior crash without requiring periodic polling.
    if (threads.listPendingEvents(1).length > 0) {
      pushTick();
    }

    asyncQuitCleanups.push(() => realtimeFlows.stop());
    syncQuitCleanups.push(() => {
      scheduleEngine?.stop();
      watcher.stop();
    });

    // 旧的程序层 Watchdog 已经退休（W4）：判据从 `task.steps` 搬到了 `task_trace`，
    // 跑在子进程里（`watchdog/child.ts`）。它唯一的用户可见出口——
    // 「这条线可能卡住了」——由 `onEscalated` 接着发，判据是 incident 升级。
  }

  // Install proxy fetch bridge BEFORE window creation; actual WinHTTP/session proxy
  // resolution runs asynchronously in the background while `networkFetch` awaits it
  // before the first outbound request so local `file://index.html` paints immediately.
  connectProxyRuntime();
  if (isHeadlessMode) {
    try {
      await applyProxy(network.resolve());
    } catch (error) {
      console.error('[OPC] 代理配置未能生效，本次按原设置继续', error);
    }
  }

  hardenSession();
  handleChatMediaProtocol(session.defaultSession, appPaths.workspaceDir);
  handleWallpaperProtocol(session.defaultSession, wallpapersDir);
  handleDocProtocol(session.defaultSession, docProtocolOptions);
  const attachAndFocusMainWindow = (): BrowserWindow => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      if (!mainWindow.isVisible()) mainWindow.show();
      mainWindow.focus();
      return mainWindow;
    }

    const window = createMainWindow();
    window.once('ready-to-show', () => markBoot('window-ready-to-show'));
    mainWindow = window;
    buddyWindowService?.attachMainWindow(window);

    const onWindowFocus = () => {
      publishWallpaperPowerState({ windowFocused: true, windowMinimized: false, windowVisible: true });
      notifications.onWindowFocused();
    };
    const onWindowBlur = () => publishWallpaperPowerState({ windowFocused: false });
    const onWindowMinimize = () => publishWallpaperPowerState({ windowMinimized: true, windowFocused: false });
    const onWindowRestore = () =>
      publishWallpaperPowerState({ windowMinimized: false, windowVisible: true });
    const onWindowHide = () => publishWallpaperPowerState({ windowVisible: false, windowFocused: false });
    const onWindowShow = () => publishWallpaperPowerState({ windowVisible: true });

    window.on('focus', onWindowFocus);
    window.on('blur', onWindowBlur);
    window.on('minimize', onWindowMinimize);
    window.on('restore', onWindowRestore);
    window.on('hide', onWindowHide);
    window.on('show', onWindowShow);
    window.on('closed', () => {
      if (mainWindow === window) mainWindow = null;
    });
    windowTray?.attachWindow(window);

    return window;
  };
  ensureAndFocusMainWindow = attachAndFocusMainWindow;

  const onSystemSuspend = () => publishWallpaperPowerState({ systemSuspended: true });
  const onSystemResume = () => {
    publishWallpaperPowerState({ systemSuspended: false });
    scheduleEngine?.reconcile('system-resume');
    realtimeFlows.reconcile('system-resume');
    if (routerRetryTimer !== null || threads.listPendingEvents(1).length > 0) {
      clearRouterRetry();
      pushTick();
    }
    void channelManager?.onSystemResume();
    remoteGateway.onSystemResume();
  };
  const onLockScreen = () => publishWallpaperPowerState({ systemSuspended: true, windowFocused: false });
  const onUnlockScreen = () => {
    publishWallpaperPowerState({ systemSuspended: false });
    scheduleEngine?.reconcile('unlock-screen');
    realtimeFlows.reconcile('unlock-screen');
  };
  const onBattery = () => publishWallpaperPowerState({ onBattery: true });
  const onAc = () => publishWallpaperPowerState({ onBattery: false });

  powerMonitor.on('suspend', onSystemSuspend);
  powerMonitor.on('resume', onSystemResume);
  powerMonitor.on('lock-screen', onLockScreen);
  powerMonitor.on('unlock-screen', onUnlockScreen);
  powerMonitor.on('on-battery', onBattery);
  powerMonitor.on('on-ac', onAc);

  syncQuitCleanups.push(() => {
    powerMonitor.off('suspend', onSystemSuspend);
    powerMonitor.off('resume', onSystemResume);
    powerMonitor.off('lock-screen', onLockScreen);
    powerMonitor.off('unlock-screen', onUnlockScreen);
    powerMonitor.off('on-battery', onBattery);
    powerMonitor.off('on-ac', onAc);
  });

  markBoot('window-create');
  attachAndFocusMainWindow();

  // Deferred background boot: run slow subprocess probes, archive sync, proxy discovery,
  // crash recovery, and channel connections strictly AFTER main window creation.
  if (!isHeadlessMode) {
    setImmediate(() => {
      void applyProxy(network.resolve()).catch((error) => {
        console.error('[OPC] 代理配置未能生效，本次按原设置继续', error);
      });
      void skillPacks
        .initialize()
        .then(() => {
          piSkills.invalidateCache();
          markBoot('skill-packs-ready');
        })
        .catch((error) => {
          console.warn('[skill-packs] 后台初始化失败', error);
        });
      void desktopBroker
        ?.initialize()
        .then(() => markBoot('desktop-broker-ready'))
        .catch((error) => {
          console.warn('[desktop] 后台初始化失败', error);
        });
      void douyinBroker
        ?.initialize()
        .then(() => {
          piSkills.invalidateCache();
          markBoot('douyin-broker-ready');
        })
        .catch((error) => {
          console.warn('[douyin] 后台初始化失败', error);
        });
      void work
        ?.recover()
        .then(() => {
          syncWatchdogDemand();
          markBoot('work-recover-ready');
        })
        .catch(() => undefined);
      syncWatchdogDemand();
      void channelManager?.startEnabled();
      pideckBridge?.start();
      void remoteGateway.initialize().catch((error) => {
        console.warn('[remote] 远程网关初始化失败', error);
      });
    });
  } else {
    void work.recover();
  }
}

/**
 * One instance per installation: two writers on one SQLite file is a data bug.
 * Diagnostic/probe modes are short-lived by design and must stay runnable while
 * the app is open (otherwise CI and one-off probes silently no-op).
 */
const isHeadlessMode =
  isSelfTest ||
  isSmoke ||
  isWatchdogProbe ||
  isWatchdogJudgeProbe ||
  Boolean(isOcrProbe) ||
  isWorkProbe ||
  isMcpProbe ||
  isSubagentProbe ||
  isModelProbe ||
  isBlockerProbe ||
  isIssueMetaProbe ||
  isPricingProbe ||
  isFactProbe ||
  isChatPersistProbe ||
  isResetCompany ||
  isFirstRunProbe ||
  isChatProbe ||
  isTriageProbe ||
  isReviewProbe ||
  isRunTask;
const hasLock = isHeadlessMode ? true : app.requestSingleInstanceLock();
if (!hasLock) {
  app.quit();
} else {
  if (process.platform === 'win32') {
    app.setAppUserModelId(resolveWindowsAppUserModelId(app.isPackaged));
  }
  app.on('second-instance', () => {
    ensureAndFocusMainWindow?.();
  });

  void app.whenReady().then(async () => {
    if (!isHeadlessMode) {
      if (process.platform === 'darwin' && !app.isPackaged) {
        const dockIcon = resolveBrandIcon('png');
        if (dockIcon) app.dock?.setIcon(dockIcon);
      }
      setImmediate(() => {
        if (process.platform === 'win32' && app.isPackaged) {
          removeLegacyWindowsToastShortcut(app.getPath('appData'), shell.readShortcutLink);
        }
        const devIco = resolveBrandIcon('ico');
        ensureWindowsDevStartMenuShortcut({
          platform: process.platform,
          packaged: app.isPackaged,
          headless: isHeadlessMode,
          appDataDir: app.getPath('appData'),
          execPath: process.execPath,
          appPath: app.getAppPath(),
          cwd: path.resolve(mainDir, '../..'),
          ...(process.argv[1] ? { scriptArg: process.argv[1] } : {}),
          ...(devIco ? { iconPath: devIco } : {}),
          readShortcutLink: (shortcutPath) => shell.readShortcutLink(shortcutPath),
          writeShortcutLink: (shortcutPath, operation, details) =>
            shell.writeShortcutLink(shortcutPath, operation, details),
        });
      });
    }

    if (isOcrProbe) {
      // Proves the whole path outside of a task: protocol → hidden window →
      // worker → WebGPU/WASM, with no model and no database involved.
      try {
        initAppPaths();
        const { readFile } = await import('node:fs/promises');
        const bytes = await readFile(path.resolve(isOcrProbe));
        const repeat = Math.max(1, Number(process.env.OPC_OCR_PROBE_REPEAT ?? '1'));
        for (let index = 0; index < repeat; index += 1) {
          const result = await ensureOcr().recognize(new Uint8Array(bytes));
          process.stdout.write(`OCR_PROBE ${JSON.stringify(result)}\n`);
        }
        await ocrService?.dispose();
        app.exit(0);
      } catch (error) {
        console.error('OCR_PROBE_FAILED', error);
        await ocrService?.dispose();
        app.exit(1);
      }
      return;
    }

    if (isRunTask) {
      // 单条任务跑到底：给"真实工作台 + 真实模型"一个非交互的入口，也方便回归。
      // 用真库（就是你正在用的那份），不改任何别的任务。
      initAppPaths();
      const db = openCompanyDatabase(appPaths.database);
      const credentialStore = new FileCredentialStore(`${appPaths.userData}/credentials.json`);
      const modelConfig = new ModelConfigService(db, credentialStore, networkClient);
      seedExecutor(db);
      const memoryStore = new MarkdownMemoryStore(path.join(appPaths.userData, 'memory'));
      memoryStore.ensureInitialized();
      const work = new WorkService({
        db,
        paths: appPaths,
        upsertTaskCard: () => undefined,
        modelConfig,
        memoryStore,
        memoryIndex: new MemorySearchIndex(memoryStore),
        facts: new FactService(db),
      });

      try {
        const tasks = work.listAllTasks(500);
        const target =
          tasks.find((task) => task.issueKey === runTaskRef) ?? tasks.find((task) => task.id === runTaskRef);
        if (!target) throw new Error(`找不到任务：${runTaskRef}`);

        // 被中断过的任务先回到 open，避免带着旧的 running 状态再跑一遍。
        if (target.status === 'running' || target.status === 'failed') {
          db.prepare("UPDATE task SET status = 'open', finished_at = NULL, error = NULL WHERE id = ?").run(target.id);
        }

        let finished = await work.runTaskAndWait(target.id);

        // 自动验收通过后任务会停在 `review`：`openManagerReview` 已经自己启动了负责人
        // 验收（fire-and-forget），这里等它落地，而不是再跑一遍（并发会写坏 session）。
        if (finished.status === 'review') {
          const deadline = Date.now() + 240_000;
          while (Date.now() < deadline) {
            await new Promise((resolve) => setTimeout(resolve, 1_000));
            const current = work.getTask(finished.id);
            if (!current) break;
            finished = current;
            if (current.status !== 'review') break;
          }
        }
        process.stdout.write(
          `${JSON.stringify(
            {
              probe: 'run-task',
              task: finished.issueKey,
              title: finished.title,
              status: finished.status,
              attempts: finished.attempts,
              tokensUsed: finished.tokensUsed,
              costUsd: finished.costUsd,
              acceptance: finished.acceptance
                ? {
                    verdict: finished.acceptance.verdict,
                    reason: finished.acceptance.reason,
                    exitCode: finished.acceptance.evidence.exitCode,
                    stdoutTail: finished.acceptance.evidence.stdoutTail.slice(-400),
                  }
                : null,
              artifacts: finished.artifacts.map((artifact) => artifact.relPath),
              steps: finished.steps.map((step) => step.text).slice(-14),
            },
            null,
            2,
          )}\n`,
        );
        await work.dispose();
        app.exit(finished.status === 'accepted' ? 0 : 1);
      } catch (error) {
        console.error('RUN_TASK_FAILED', error);
        await work.dispose().catch(() => undefined);
        app.exit(1);
      }
      return;
    }


    if (isBlockerProbe) {
      process.env.OPC_BRAIN_VARIANT ??= 'ok';
      app.setPath('userData', mkdtempSync(path.join(tmpdir(), 'opc-blocker-')));
      initAppPaths();
      const db = openCompanyDatabase(appPaths.database);
      const executor = seedExecutor(db);
      const work = new WorkService({
        db,
        paths: appPaths,
        upsertTaskCard: () => undefined,
      });

      const dispatch = (title: string) => {
        const created = work.createTask({
          title,
          brief: 'b',
          deliverableSpec: 'server.js 返回 200',
          assigneeId: executor.id,
          estTokens: 1000,
          acceptanceCommand: [],
          acceptanceTemplate: 'http-ok',
        });
        if (!created.ok) throw new Error('创建失败');
        return created.task;
      };

      const blocker = dispatch('前置任务');
      const blocked = dispatch('被阻塞的任务');
      work.linkTasks(blocker.id, blocked.id, 'blocks');

      const linked = work.getTask(blocked.id)!;
      await work.runTaskAndWait(blocked.id);
      const refused = work.getTask(blocked.id)!;

      await work.runTaskAndWait(blocker.id);
      await work.runTaskAndWait(blocked.id);
      const afterBlockerDone = work.getTask(blocked.id)!;

      process.stdout.write(
        JSON.stringify({
          probe: 'blocker',
          blockedBy: linked.blockedBy.map((link) => `${link.issueKey}:${link.status}`),
          refusedStatus: refused.status,
          refusedError: refused.error,
          afterBlockerDone: afterBlockerDone.status,
        }) + '\n',
      );
      app.exit(
        refused.status === 'failed' && afterBlockerDone.status === 'accepted' ? 0 : 1,
      );
      return;
    }

    if (isIssueMetaProbe) {
      process.env.OPC_BRAIN_VARIANT ??= 'ok';
      app.setPath('userData', mkdtempSync(path.join(tmpdir(), 'opc-meta-')));
      initAppPaths();
      const db = openCompanyDatabase(appPaths.database);
      const executor = seedExecutor(db);
      const work = new WorkService({
        db,
        paths: appPaths,
        upsertTaskCard: () => undefined,
      });
      const created = work.createTask({
        title: '优先级探针',
        brief: 'b',
        deliverableSpec: 'server.js 返回 200',
        assigneeId: executor.id,
        estTokens: 1000,
        acceptanceCommand: [],
        acceptanceTemplate: 'http-ok',
      });
      if (!created.ok) throw new Error('创建失败');
      const before = work.getTask(created.task.id)!;
      const updated = work.setIssueMeta(created.task.id, {
        priority: 'P0',
        labels: ['增长', '前端'],
        dueAt: Date.now() - 60_000,
      });
      const reread = work.getTask(created.task.id)!;

      process.stdout.write(
        JSON.stringify({
          probe: 'issue-meta',
          defaultPriority: before.priority,
          priority: updated.priority,
          labels: reread.labels,
          overdueInThePast: reread.dueAt !== undefined && reread.dueAt < Date.now(),
          issueKey: before.issueKey,
        }) + '\n',
      );
      app.exit(updated.priority === 'P0' && reread.labels.length === 2 && reread.dueAt !== undefined ? 0 : 1);
      return;
    }

    if (isPricingProbe) {
      app.setPath('userData', mkdtempSync(path.join(tmpdir(), 'opc-pricing-')));
      initAppPaths();
      const db = openCompanyDatabase(appPaths.database);
      const credentialStore = new FileCredentialStore(`${appPaths.userData}/credentials.json`);
      const modelConfig = new ModelConfigService(db, credentialStore, networkClient);

      modelConfig.saveProvider({
        id: 'probe-gateway',
        name: 'Probe Gateway',
        api: 'openai-completions',
        baseUrl: 'https://example.invalid/v1',
        models: [],
      } as never);
      const providerId = 'probe-gateway';
      for (const id of ['openai/gpt-4o-2024-08-06', 'claude-sonnet-4-5-20250929', 'brand-new-model']) {
        modelConfig.addModel(providerId, { id });
      }

      // A gateway with no usable /models must report that, not pretend.
      const refresh = await modelConfig.refreshModels(providerId);
      let builtinDeleteRefused = false;
      try {
        modelConfig.removeProvider('anthropic');
      } catch (error) {
        builtinDeleteRefused = String(error).includes('内置提供商不可删除');
      }
      const result = await modelConfig.applyBuiltinPricing(providerId);
      const priced = result.providers
        .find((provider) => provider.id === providerId)!
        .models.map((model) => `${model.id}=${model.inputUsdPerM}`);
      process.stdout.write(
        JSON.stringify({
          probe: 'pricing',
          refreshOk: refresh.ok,
          refreshMessage: refresh.message,
          builtinDeleteRefused,
          matched: result.matched,
          unmatched: result.unmatched,
          prices: priced,
        }) + '\n',
      );
      app.exit(result.matched >= 2 && result.unmatched.includes('brand-new-model') ? 0 : 1);
      return;
    }


    if (isFactProbe) {
      process.env.OPC_BRAIN_VARIANT ??= 'ok';
      app.setPath('userData', mkdtempSync(path.join(tmpdir(), 'opc-fact-')));
      initAppPaths();
      const db = openCompanyDatabase(appPaths.database);
      const executor = seedExecutor(db);
      const facts = new FactService(db);
      const memoryStore = new MarkdownMemoryStore(path.join(appPaths.userData, 'memory'));
      memoryStore.ensureInitialized();
      const threads = new ThreadRepository(db);
      // 作用域只剩两层：整个工作台的规定，和某条工作线自己的规定。
      const line = threads.createThread({ title: '写季度留存方案' });
      const otherLine = threads.createThread({ title: '另一条线' });

      const first = facts.write({ scopeType: 'global', subject: 'Q4目标', object: '先做留存', statement: 'Q4 目标：先做留存，不做新功能' });
      const second = facts.write({ scopeType: 'global', subject: 'Q4目标', object: '先做留存与复购', statement: 'Q4 目标：先做留存与复购' });
      facts.write({
        scopeType: 'thread',
        scopeId: line.id,
        subject: '交付规范',
        object: '必须带 README',
        statement: '这条线的规定：每个交付必须带 README',
      });
      facts.write({
        scopeType: 'thread',
        scopeId: otherLine.id,
        subject: '交付规范',
        object: '另一条线的私有规定',
        statement: '另一条线的规定（不应该出现在这条线的上下文里）',
      });

      const current = facts.current([{ type: 'global' }, { type: 'thread', id: line.id }]);
      const history = facts.history('Q4目标');

      const work = new WorkService({
        db,
        paths: appPaths,
        upsertTaskCard: () => undefined,
        memoryStore,
        memoryIndex: new MemorySearchIndex(memoryStore),
        facts,
      });
      const created = work.createTask({
        title: '写季度留存方案',
        brief: '按工作台 Q4 目标写',
        deliverableSpec: 'server.js 在 3000 端口返回 200',
        assigneeId: executor.id,
        estTokens: 4000,
        acceptanceCommand: [],
        acceptanceTemplate: 'http-ok',
        threadId: line.id,
      });
      if (!created.ok) throw new Error('事实探针创建任务失败');
      const finished = await work.runTaskAndWait(created.task.id);

      process.stdout.write(
        JSON.stringify({
          probe: 'facts',
          firstSuperseded: first.id !== second.id && history.length === 2,
          currentStatements: current.map((fact) => fact.statement),
          leakedOtherLine: current.some((fact) => fact.statement.includes('另一条线')),
          injectedIntoPrompt: finished.steps.find((step) => step.text.startsWith('注入'))?.text ?? null,
          taskStatus: finished.status,
        }) + '\n',
      );
      app.exit(current.length === 2 && !current.some((fact) => fact.statement.includes('另一条线')) ? 0 : 1);
      return;
    }

    if (isChatPersistProbe) {
      initAppPaths();
      const db = openCompanyDatabase(appPaths.database);
      // 装一个执行体在库里，正是为了证明**它不会**开口：聊天里说话的人只有你和
      // Router（§2.2）。这条断言取代了原来那句"回复是否老实"，因为现在根本不该
      // 有回复——回复要等 Router 决定。
      const executor = seedExecutor(db);

      const first = new ChatService({ db, conversations: [] });
      const conversationId = first.ensureAssistant();
      first.sendMessage({ conversationId, text: '最近有什么产品上线了么' });
      const firstCount = first.readTranscript(conversationId).length;
      first.dispose();

      // "Restart": a brand-new service reading the same SQLite file.
      const second = new ChatService({ db, conversations: [] });
      const restoredMessages = second.readTranscript(conversationId);
      const restoredTexts = restoredMessages.map((message) => message.text ?? message.kind);
      const speakers = [...new Set(restoredMessages.map((message) => message.senderId))];

      process.stdout.write(
        JSON.stringify({
          probe: 'chat-persist',
          conversationId,
          messagesBeforeRestart: firstCount,
          conversationsAfterRestart: second.getSnapshot().conversations.length,
          restoredMessages: restoredTexts,
          speakers,
          workerSilent: !speakers.includes(executor.id),
          persists: firstCount > 0 && restoredTexts.length === firstCount,
        }) + '\n',
      );
      second.dispose();
      app.exit(firstCount > 0 && restoredTexts.length === firstCount && !speakers.includes(executor.id) ? 0 : 1);
      return;
    }

    if (isResetCompany) {
      initAppPaths();
      const db = openCompanyDatabase(appPaths.database);
      const removed = resetCompany(db);
      const threads = new ThreadRepository(db);
      const first = seedExecutor(db);
      const second = seedExecutor(db);
      const workers = threads.listAllWorkers();
      process.stdout.write(
        JSON.stringify({
          probe: 'reset-company',
          removed,
          seeded: `${first.name}/${first.template}`,
          idempotent: first.id === second.id,
          workers: workers.map((worker) => `${worker.name}:${worker.status}`),
          storedRows: (db.prepare('SELECT COUNT(*) AS n FROM worker').get() as { n: number }).n,
        }) + '\n',
      );
      app.exit(0);
      return;
    }

    if (isFirstRunProbe) {
      app.setPath('userData', mkdtempSync(path.join(tmpdir(), 'opc-first-run-')));
      initAppPaths();
      const db = openCompanyDatabase(appPaths.database);
      const threads = new ThreadRepository(db);
      const before = threads.listAllWorkers().length;
      const first = seedExecutor(db);
      const second = seedExecutor(db);
      const workers = threads.listAllWorkers();
      const chat = new ChatService({
        conversations: [],
      });
      const snapshot = chat.getSnapshot();
      process.stdout.write(
        JSON.stringify({
          probe: 'first-run',
          createdOnFirstCall: before === 0 && workers.length === 1,
          createdOnSecondCall: first.id !== second.id,
          workers: workers.map((worker) => `${worker.name}/${worker.template}`),
          skills: first.skills,
          seededConversations: snapshot.conversations.length,
          storedRows: (
            db.prepare('SELECT COUNT(*) AS n FROM worker WHERE status != ?').get('retired') as { n: number }
          ).n,
        }) + '\n',
      );
      app.exit(0);
      return;
    }

    if (isChatProbe) {
      // v2：聊天只有一条会话，对面是 Router。探针查三件事——重复调用不出第二条、
      // 你的话变成一条 Trigger、Router 说话走唯一出口。
      initAppPaths();
      const service = new ChatService({ agents: [], conversations: [] });
      const first = service.ensureAssistant();
      const second = service.ensureAssistant();

      const triggers: string[] = [];
      service.onUserMessage = (input) => triggers.push(input.text);
      service.sendMessage({ conversationId: first, text: '在吗' });
      service.appendRouterMessage(first, '在。');

      const conversation = service.getSnapshot().conversations.find((item) => item.id === first);
      const last = conversation?.messages.at(-1);
      process.stdout.write(
        JSON.stringify({
          probe: 'chat',
          conversations: service.getSnapshot().conversations.length,
          reused: first === second,
          members: conversation?.memberIds.length ?? 0,
          triggers,
          lastSender: last?.senderId ?? null,
        }) + '\n',
      );
      app.exit(
        first === second &&
          service.getSnapshot().conversations.length === 1 &&
          triggers.length === 1 &&
          last?.senderId === 'router'
          ? 0
          : 1,
      );
      return;
    }

    if (isTriageProbe) {
      // 两层过滤（§3.1）在真实装配下走一遍。这里不碰 harness：要验的是
      // 「策略 → 程序层 / 语义门 → 调度循环」这条链，而不是模型说得好不好。
      initAppPaths();
      const db = openCompanyDatabase(appPaths.database);
      db.exec('DELETE FROM event; DELETE FROM report; DELETE FROM subscription; DELETE FROM worker; DELETE FROM thread;');
      const threads = new ThreadRepository(db);
      const store = new TriagePolicyStore(db);

      const makeRouter = (screen?: SemanticScreener) => {
        const delivered: string[] = [];
        const router = new Router({
          threads,
          prefilter: createFastPath({ policy: () => store.get() }),
          ...(screen ? { semantic: screen } : {}),
          deliver: (text) => delivered.push(text),
        });
        return { router, delivered };
      };

      const run = async () => {
        // ① 名单模式：没登记的来源进不来，登记了的照常进。
        store.set({ fastPath: 'allowlist', sources: ['folder'] });
        threads.enqueueEvent({ source: 'github', kind: 'pr.opened', payload: { text: 'PR #12' } });
        threads.enqueueEvent({ source: 'folder', kind: 'folder.added', payload: { path: 'inbox/a.md' } });
        const allowlist = await makeRouter().router.tick();

        // ② 噪声模式：回环与重复挡掉，人说的话一条不少。
        store.set({ fastPath: 'noise', semantic: 'router' });
        db.exec('DELETE FROM event;');
        threads.enqueueEvent({ source: 'folder', kind: 'folder.added', payload: { path: 'out/x.md', origin: 'self' } });
        threads.enqueueEvent({ source: 'folder', kind: 'folder.added', payload: { path: 'inbox/b.md' } });
        threads.enqueueEvent({ source: 'folder', kind: 'folder.added', payload: { path: 'inbox/b.md' } });
        threads.enqueueEvent({ source: 'im', kind: 'user_message', payload: { text: '在吗' } });
        threads.enqueueEvent({ source: 'im', kind: 'user_message', payload: { text: '在吗' } });
        const noise = await makeRouter().router.tick();

        // ③ 语义门：分类器判掉的那条既不进 Router，也在库里记成 dropped。
        store.set({ fastPath: 'noise', semantic: 'decision', noiseThreshold: 0.7 });
        db.exec('DELETE FROM event;');
        threads.enqueueEvent({ source: 'im', kind: 'user_message', payload: { text: '心跳' } });
        threads.enqueueEvent({ source: 'im', kind: 'user_message', payload: { text: '把周报写出来' } });
        const decisions = {
          classify: async (input: { questions: Record<string, unknown> }) => {
            const answers: Record<string, unknown> = {};
            let index = 0;
            for (const key of Object.keys(input.questions)) {
              answers[key] = { type: 'bool', probability: index === 0 ? 0.95 : 0.05 };
              index += 1;
            }
            return { ok: true, answers };
          },
        } as unknown as DecisionService;
        const gated = await makeRouter(
          createDecisionGate({ decisions, threshold: () => store.get().noiseThreshold }),
        ).router.tick();

        // ④ 分类器挂了：一条都不能丢。
        db.exec('DELETE FROM event;');
        threads.enqueueEvent({ source: 'im', kind: 'user_message', payload: { text: '在吗' } });
        const broken = {
          classify: async () => {
            throw new Error('没有决策模型');
          },
        } as unknown as DecisionService;
        const fallback = await makeRouter(
          createDecisionGate({ decisions: broken, threshold: () => 0.7 }),
        ).router.tick();

        const droppedRows = (
          db.prepare("SELECT COUNT(*) AS n FROM event WHERE triage = 'dropped'").get() as { n: number }
        ).n;

        // ⑤ 工作台的规矩进 Router 的上下文：执行体的提示词里有，调度的人也得有。
        db.exec('DELETE FROM event;');
        const facts = new FactService(db);
        facts.write({ scopeType: 'global', subject: '交付', object: '每个交付必须带 README' });
        threads.enqueueEvent({ source: 'im', kind: 'user_message', payload: { text: '在吗' } });
        const withRules: string[] = [];
        const rulesRouter = new Router({
          threads,
          prefilter: createFastPath({ policy: () => store.get() }),
          rules: () => facts.current([{ type: 'global' }], 12).map((fact) => fact.statement),
          deliver: (text) => withRules.push(text),
        });
        await rulesRouter.tick();

        process.stdout.write(
          JSON.stringify({
            probe: 'triage',
            allowlist: { dropped: allowlist.dropped, routed: allowlist.routed },
            // ② 五条事件：回环 + 重复各挡一条，剩下的三条（两份人的话 + 一份文件）都往上交。
            noise: { dropped: noise.dropped, routed: noise.routed },
            gated: { gated: gated.gated, routed: gated.routed },
            fallback: { gated: fallback.gated, routed: fallback.routed },
            droppedRowsAfterFallback: droppedRows,
            rulesInPrompt: withRules[0]?.includes('每个交付必须带 README') ?? false,
          }) + '\n',
        );

        app.exit(
          allowlist.dropped === 1 &&
            allowlist.routed === 1 &&
            noise.dropped === 2 &&
            noise.routed === 3 &&
            gated.gated === 1 &&
            gated.routed === 1 &&
            fallback.gated === 0 &&
            fallback.routed === 1 &&
            droppedRows === 0 &&
            withRules[0]?.includes('每个交付必须带 README') === true
            ? 0
            : 1,
        );
      };

      void run().catch((error: unknown) => {
        console.error('[triage probe]', error);
        app.exit(1);
      });
      return;
    }

    if (isReviewProbe) {
      process.env.OPC_BRAIN_VARIANT ??= 'ok';
      initAppPaths();
      const db = openCompanyDatabase(appPaths.database);
      db.exec('DELETE FROM acceptance; DELETE FROM artifact; DELETE FROM task_step; DELETE FROM task;');
      const executor = seedExecutor(db);

      const work = new WorkService({
        db,
        paths: appPaths,
        upsertTaskCard: () => undefined,
      });
      const created = work.createTask({
        title: '写一个健康检查服务',
        brief: 'node:http，/health 返回 200',
        deliverableSpec: 'server.js 在 3000 端口返回 200',
        assigneeId: executor.id,
        estTokens: 5000,
        acceptanceCommand: [],
        acceptanceTemplate: 'http-ok',
      });
      if (!created.ok) {
        process.stdout.write(JSON.stringify({ probe: 'review', ok: false }) + '\n');
        app.exit(1);
        return;
      }
      void work.runTaskAndWait(created.task.id).then(async () => {
        const final = work.getTask(created.task.id)!;
        const delivered = final.status === 'accepted' ? work.userDecision(created.task.id, 'approve') : null;
        const reviewList = work.listReviews(created.task.id);
        process.stdout.write(
          JSON.stringify({
            probe: 'review',
            finalStatus: final.status,
            acceptanceLevels: final.acceptance ? final.acceptance.reason : null,
            error: final.error ?? null,
            reviewTasks: reviewList.length,
            reviewStatus: reviewList[0]?.status ?? null,
            deliveredStatus: delivered?.status ?? null,
          }) + '\n',
        );
        app.exit(final.status === 'accepted' || final.status === 'delivered' ? 0 : 1);
      });
      return;
    }

    if (isDecomposeProbe) {
      process.env.OPC_BRAIN_VARIANT ??= 'ok';
      initAppPaths();
      const db = openCompanyDatabase(appPaths.database);
      const threads = new ThreadRepository(db);
      const manager = threads.createWorker({
        name: '李雷',
        template: 'research',
        skills: ['交付', '管理', '验收'],
      });
      const worker = threads.createWorker({
        name: '韩梅梅',
        template: 'code',
        skills: ['TypeScript', 'Node.js', '前端'],
      });
      const outsider = threads.createWorker({
        name: '外人',
        template: 'research',
        skills: ['调研'],
      });

      const work = new WorkService({
        db,
        paths: appPaths,
        upsertTaskCard: () => undefined,
      });

      const parent = work.createTask({ ...DEMO_TASK, assigneeId: manager.id, estTokens: 20000 });
      if (!parent.ok) {
        process.stdout.write(`${JSON.stringify({ parentRefused: parent.error })}\n`);
        app.exit(2);
        return;
      }

      const good: SubtaskDraft[] = [
        {
          title: '写页面',
          brief: '按交付物要求写前端页面',
          deliverableSpec: 'server.js：GET / 返回 ok',
          assigneeId: worker.id,
          estTokens: 6000,
          acceptanceTemplate: 'http-ok',
        },
      ];
      const created = work.decompose(parent.task.id, manager.id, good);
      const refusals = {
        subordinate: work.decompose(parent.task.id, manager.id, [
          { ...good[0]!, assigneeId: outsider.id },
        ]),
        fanout: work.decompose(parent.task.id, manager.id, Array.from({ length: 6 }, (_, index) => ({
          ...good[0]!,
          title: `子任务 ${index}`,
        }))),
        budget: work.decompose(parent.task.id, manager.id, [{ ...good[0]!, estTokens: 999999 }]),
        self: work.decompose(parent.task.id, manager.id, [{ ...good[0]!, assigneeId: manager.id }]),
        depth: (() => {
          // Put the parent at maxDepth-1 so the next level is refused.
          db.prepare('UPDATE task SET depth = 2 WHERE id = ?').run(parent.task.id);
          const result = work.decompose(parent.task.id, manager.id, good);
          db.prepare('UPDATE task SET depth = 0 WHERE id = ?').run(parent.task.id);
          return result;
        })(),
      };

      const childResults: string[] = [];
      if (created.ok) {
        for (const child of created.created) {
          const finished = await work.runTaskAndWait(child.id);
          childResults.push(`${finished.title}:${finished.status}`);
        }
      }

      process.stdout.write(
        `${JSON.stringify(
          {
            created: created.ok ? created.created.map((task) => `${task.assigneeName}:${task.title}@${task.depth}`) : created,
            refusals: Object.fromEntries(
              Object.entries(refusals).map(([key, value]) => [key, value.ok ? 'accepted?' : value.error.code]),
            ),
            childResults,
            subtree: work.listTasks().filter((task) => task.id === parent.task.id || task.parentTaskId === parent.task.id)
              .map((task) => ({ title: task.title, depth: task.depth, status: task.status })),
          },
          null,
          2,
        )}\n`,
      );
      await work.dispose();
      app.exit(created.ok && childResults.every((entry) => entry.endsWith('accepted')) ? 0 : 1);
      return;
    }

    if (isImageLoopProbe) {
      initAppPaths();
      const db = openCompanyDatabase(appPaths.database);

      // A local OpenAI-compatible image endpoint: proves the loop end to end
      // without a real provider key.
      const { createServer } = await import('node:http');
      const png = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
        'base64',
      );
      const server = createServer((request, response) => {
        if (request.url?.includes('/images/generations')) {
          response.writeHead(200, { 'content-type': 'application/json' }).end(
            JSON.stringify({ data: [{ b64_json: png.toString('base64') }] }),
          );
          return;
        }
        response.writeHead(404).end();
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const port = (server.address() as { port: number }).port;

      const credentialStore = new FileCredentialStore(`${appPaths.userData}/credentials.json`);
      const modelConfig = new ModelConfigService(db, credentialStore, networkClient);
      modelConfig.importFromPi();
      modelConfig.saveProvider({
        id: 'mock-image',
        name: 'Mock Image',
        baseUrl: `http://127.0.0.1:${port}/v1`,
        api: 'openai-completions',
        isCustom: true,
      });
      modelConfig.setKey('mock-image', 'test-key', 'image');
      modelConfig.setModels('mock-image', [
        { id: 'mock/png-1', name: 'Mock PNG', capability: 'image', api: 'openai-images', imageEnabled: true },
      ]);
      modelConfig.setDefault('image', { providerId: 'mock-image', modelId: 'mock/png-1' });

      const images = new ImageService(modelConfig);
      const executor = seedExecutor(db);
      const work = new WorkService({
        db,
        paths: appPaths,
        upsertTaskCard: () => undefined,
        modelConfig,
        images,
      });

      const created = work.createTask({
        title: '生成一张占位图片',
        brief:
          '必须调用 generate_image 工具生成一张图片，filename 用 icon.png。不要自己写 Base64，也不要只回复文字。',
        deliverableSpec: 'icon.png：一张 PNG 图片',
        assigneeId: executor.id,
        estTokens: 6000,
        acceptanceCommand: ['node', '{checks}/verify.mjs'],
        acceptanceTemplate: 'image-200',
      });

      if (!created.ok) {
        process.stdout.write(`${JSON.stringify({ refused: created.error })}\n`);
        server.close();
        app.exit(2);
        return;
      }

      const finished = await work.runTaskAndWait(created.task.id);
      process.stdout.write(
        `${JSON.stringify(
          {
            status: finished.status,
            verdict: finished.acceptance?.verdict ?? null,
            template: finished.acceptanceTemplate,
            exitCode: finished.acceptance?.evidence.exitCode ?? null,
            artifacts: finished.artifacts.map((artifact) => `${artifact.relPath} (${artifact.bytes}B)`),
            steps: finished.steps.map((step) => step.text),
            error: finished.error ?? null,
          },
          null,
          2,
        )}\n`,
      );
      server.close();
      await work.dispose();
      app.exit(finished.status === 'accepted' ? 0 : 1);
      return;
    }

    if (crashProbe === 'start') {
      process.env.OPC_BRAIN_VARIANT ??= 'ok'; // probes are deterministic and must not spend tokens
      initAppPaths();
      const db = openCompanyDatabase(appPaths.database);
      const executor = seedExecutor(db);
      const work = new WorkService({
        db,
        paths: appPaths,
        upsertTaskCard: () => undefined,
      });
      const created = work.createTask({ ...DEMO_TASK, assigneeId: executor.id });
      if (!created.ok) {
        process.stdout.write(`${JSON.stringify({ refused: created.error })}\n`);
        app.exit(2);
        return;
      }
      process.stdout.write(`${JSON.stringify({ started: created.task.id })}\n`);
      work.runTask(created.task.id);
      // Stay alive; the test harness kills this process mid-run.
      return;
    }

    if (crashProbe === 'resume') {
      process.env.OPC_BRAIN_VARIANT ??= 'ok'; // probes are deterministic and must not spend tokens
      initAppPaths();
      const db = openCompanyDatabase(appPaths.database);
      seedExecutor(db);
      const work = new WorkService({
        db,
        paths: appPaths,
        upsertTaskCard: () => undefined,
      });
      const before = work.listTasks().filter((task) => task.status === 'running').length;

      await work.recover();

      const deadline = Date.now() + 30_000;
      let latest = work.listTasks()[0];
      while (Date.now() < deadline) {
        latest = work.listTasks()[0];
        if (latest && latest.status !== 'running' && latest.status !== 'open') break;
        await new Promise((resolve) => setTimeout(resolve, 300));
      }

      process.stdout.write(
        `${JSON.stringify(
          {
            runningBeforeRecovery: before,
            status: latest?.status ?? null,
            attempts: latest?.attempts ?? null,
            exitCode: latest?.acceptance?.evidence.exitCode ?? null,
            resumedSteps:
              latest?.steps
                .map((step) => step.text)
                .filter((text) => text.includes('继续') || text.includes('启动恢复')) ?? [],
          },
          null,
          2,
        )}\n`,
      );
      await work.dispose();
      app.exit(latest?.status === 'accepted' ? 0 : 1);
      return;
    }

    if (isMcpProbe) {
      // 外部能力（MCP）的端到端验证：真子进程、真握手、真调用、真收尸。
      try {
        const { probeMcp } = await import('./mcp/probe');
        const outcome = await probeMcp();
        process.stdout.write(`${JSON.stringify({ probe: 'mcp', ...outcome }, null, 2)}\n`);
        app.exit(outcome.ok ? 0 : 1);
      } catch (error) {
        console.error('MCP_PROBE_FAILED', error);
        app.exit(1);
      }
      return;
    }

    if (isSubagentProbe) {
      // 迁移子代理之前的一次前置验证（09-team.md §8）：工具里等另一轮 generation
      // 在同一个 harness 里成不成立。用真库的模型配置 + 临时存储，不碰任何真会话。
      initAppPaths();
      const db = openCompanyDatabase(appPaths.database);
      const credentialStore = new FileCredentialStore(`${appPaths.userData}/credentials.json`);
      const modelConfig = new ModelConfigService(db, credentialStore, networkClient);
      const llm = modelConfig.getDefaults().llm;
      if (!llm) {
        process.stdout.write(`${JSON.stringify({ probe: 'subagent', ok: false, error: '没有配置默认模型' }, null, 2)}\n`);
        app.exit(2);
        return;
      }

      try {
        const { mkdtempSync } = await import('node:fs');
        const { tmpdir } = await import('node:os');
        const { probeWorkSubagent } = await import('./work/subagentProbe');
        const outcome = await probeWorkSubagent({
          modelConfig,
          root: mkdtempSync(path.join(tmpdir(), 'opc-subagent-probe-')),
        });
        process.stdout.write(`${JSON.stringify({ probe: 'subagent', ...outcome }, null, 2)}\n`);
        app.exit(outcome.ok ? 0 : 1);
      } catch (error) {
        console.error('SUBAGENT_PROBE_FAILED', error);
        app.exit(1);
      } finally {
        db.close();
      }
      return;
    }

    if (isModelProbe) {
      initAppPaths();
      const db = openCompanyDatabase(appPaths.database);
      const credentialStore = new FileCredentialStore(`${appPaths.userData}/credentials.json`);
      const modelConfig = new ModelConfigService(db, credentialStore, networkClient);
      const imported = modelConfig.importFromPi();
      const defaults = modelConfig.getDefaults();
      // Price the model so the ledger has a money column to verify.
      if (defaults.llm) {
        modelConfig.setModelPricing(defaults.llm.providerId, defaults.llm.modelId, {
          input: 0.14,
          output: 0.28,
          cacheRead: 0.014,
          cacheWrite: 0.14,
        });
      }

      const executor = seedExecutor(db);
      const work = new WorkService({
        db,
        paths: appPaths,
        upsertTaskCard: () => undefined,
        modelConfig,
      });

      const created = work.createTask({ ...DEMO_TASK, assigneeId: executor.id });
      if (!created.ok) {
        process.stdout.write(`${JSON.stringify({ refused: created.error }, null, 2)}\n`);
        app.exit(2);
        return;
      }

      const finished = await work.runTaskAndWait(created.task.id);
      process.stdout.write(
        `${JSON.stringify(
          {
            importedProviders: imported.imported,
            defaultLlm: defaults.llm,
            status: finished.status,
            verdict: finished.acceptance?.verdict ?? null,
            exitCode: finished.acceptance?.evidence.exitCode ?? null,
            steps: finished.steps.map((step) => step.text),
            error: finished.error ?? null,
            artifactChars: finished.artifacts[0]?.bytes ?? 0,
            tokensUsed: finished.tokensUsed,
            costUsd: finished.costUsd,
          },
          null,
          2,
        )}\n`,
      );
      await work.dispose();
      app.exit(finished.status === 'accepted' ? 0 : 1);
      return;
    }

    if (isWorkProbe) {
      process.env.OPC_BRAIN_VARIANT ??= 'ok'; // probes are deterministic and must not spend tokens
      initAppPaths();
      const db = openCompanyDatabase(appPaths.database);
      const executor = seedExecutor(db);
      const work = new WorkService({
        db,
        paths: appPaths,
        upsertTaskCard: () => undefined,
      });
      try {
        const created = work.createTask({ ...DEMO_TASK, assigneeId: executor.id });
        if (!created.ok) {
          process.stdout.write(`${JSON.stringify({ refused: created.error }, null, 2)}\n`);
          await work.dispose();
          app.exit(2);
          return;
        }
        const finished = await work.runTaskAndWait(created.task.id);
        process.stdout.write(
          `${JSON.stringify(
            {
              taskId: finished.id,
              status: finished.status,
              assignee: finished.assigneeName,
              artifacts: finished.artifacts,
              acceptance: finished.acceptance,
              steps: finished.steps.map((step) => step.text),
            },
            null,
            2,
          )}\n`,
        );
        await work.dispose();
        app.exit(finished.status === 'accepted' ? 0 : 1);
      } catch (error) {
        console.error('WORK_PROBE_FAILED', error);
        app.exit(1);
      }
      return;
    }

    if (isSelfTest) {
      initAppPaths();
      const { runDiagnostics } = await import('./diagnostics/report');
      const report = await runDiagnostics();
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
      app.exit(report.errors.length > 0 ? 1 : 0);
      return;
    }

    await bootstrap();

    app.on('activate', () => {
      ensureAndFocusMainWindow?.();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('will-quit', () => {
    shortcutService?.dispose();
    shortcutService = null;
  });

  // Coordinated graceful async shutdown: prevent default once so child processes
  // (agent-browser, desktop broker, stdio MCP, Watchdog, workers, channels, OCR)
  // terminate cleanly and SQLite checkpoints its WAL within a bounded budget,
  // then re-enter `app.quit()` so `will-quit` (including NSIS updater) runs normally.
  app.on('before-quit', (event) => {
    if (quitCompleted) return;
    event.preventDefault();
    if (quitInFlight) return;
    quitInFlight = true;

    for (const cleanup of syncQuitCleanups.splice(0)) {
      try {
        cleanup();
      } catch (error) {
        console.warn('[OPC] 同步退出清理失败', error);
      }
    }
    disposeIpc?.();
    disposeIpc = null;
    shortcutService?.dispose();
    shortcutService = null;
    buddyWindowService?.dispose();
    buddyWindowService = null;
    disposeMarkdownImageRenderer();
    chat?.dispose();
    chat = null;

    const currentOcr = ocrService;
    ocrService = null;
    const currentWork = work;
    work = null;
    const currentBrowser = browserBroker;
    browserBroker = null;
    const currentDesktop = desktopBroker;
    desktopBroker = null;
    douyinBroker = null;

    const tasks: Array<() => Promise<unknown>> = [
      ...asyncQuitCleanups.splice(0),
      ...(currentBrowser ? [() => currentBrowser.dispose()] : []),
      ...(currentDesktop ? [() => currentDesktop.dispose()] : []),
      ...(currentWork ? [() => currentWork.dispose()] : []),
      ...(currentOcr ? [() => currentOcr.dispose()] : []),
    ];

    const timeout = new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, SHUTDOWN_TIMEOUT_MS);
      timer.unref?.();
    });

    void Promise.race([
      Promise.allSettled(tasks.map((fn) => Promise.resolve().then(fn))),
      timeout,
    ]).finally(() => {
      const dbToClose = activeCompanyDb;
      activeCompanyDb = null;
      if (dbToClose) {
        try {
          dbToClose.close();
        } catch {
          // Database may already be closed or locked on abnormal shutdown.
        }
      }
      quitCompleted = true;
      app.quit();
    });
  });
}
