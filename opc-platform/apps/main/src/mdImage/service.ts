import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, session, type Session } from 'electron';
import { buildMarkdownImageHtml, MARKDOWN_IMAGE_PIXEL_WIDTH } from './markdownHtml';

const IMAGE_WIDTH = MARKDOWN_IMAGE_PIXEL_WIDTH;
const MAX_IMAGE_HEIGHT = 8000;
const MAX_MARKDOWN_CHARS = 20_000;
const MAX_PNG_BYTES = 8 * 1024 * 1024;
const RENDER_TIMEOUT_MS = 15_000;
const STALE_FILE_MS = 30 * 60_000;
const SESSION_PARTITION = 'opc-md-render';

const MEASURE_SCRIPT = `(async () => {
  try {
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
  } catch {}
  const root = document.getElementById('root') || document.body;
  return Math.ceil(root.getBoundingClientRect().height);
})()`;

const NEXT_FRAME_SCRIPT = `new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))`;

let activeWindow: BrowserWindow | null = null;
let configuredSession: Session | null = null;
let queue: Promise<unknown> = Promise.resolve();

function tempDir(): string {
  return path.join(app.getPath('userData'), 'md-render');
}

function pruneStaleFiles(dir: string): void {
  try {
    for (const entry of fs.readdirSync(dir)) {
      if (!entry.endsWith('.png') && !entry.endsWith('.html')) continue;
      const filePath = path.join(dir, entry);
      const stat = fs.statSync(filePath, { throwIfNoEntry: false });
      if (stat && Date.now() - stat.mtimeMs > STALE_FILE_MS) {
        fs.rmSync(filePath, { force: true });
      }
    }
  } catch (error) {
    console.warn('[md-image] 清理过期临时文件失败', error);
  }
}

function getRenderSession(): Session {
  const renderSession = session.fromPartition(SESSION_PARTITION);
  if (configuredSession !== renderSession) {
    renderSession.webRequest.onBeforeRequest((details, callback) => {
      const allowed = details.url.startsWith('file://') || details.url.startsWith('data:');
      callback({ cancel: !allowed });
    });
    renderSession.setPermissionRequestHandler((_webContents, _permission, callback) =>
      callback(false),
    );
    renderSession.setPermissionCheckHandler(() => false);
    configuredSession = renderSession;
  }
  return renderSession;
}

async function renderInWindow(htmlPath: string): Promise<Buffer> {
  const win = new BrowserWindow({
    show: false,
    width: IMAGE_WIDTH,
    height: 400,
    useContentSize: true,
    frame: false,
    backgroundColor: '#ffffff',
    skipTaskbar: true,
    focusable: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    hasShadow: false,
    paintWhenInitiallyHidden: true,
    webPreferences: {
      session: getRenderSession(),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      backgroundThrottling: false,
      spellcheck: false,
      devTools: false,
      offscreen: false,
    },
  });
  activeWindow = win;

  try {
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (event) => event.preventDefault());
    win.webContents.on('render-process-gone', () => {
      if (!win.isDestroyed()) win.destroy();
    });

    await win.loadFile(htmlPath);

    const measured = await win.webContents.executeJavaScript(MEASURE_SCRIPT);
    const height = typeof measured === 'number' ? Math.ceil(measured) : NaN;
    if (!Number.isFinite(height) || height <= 0) {
      throw new Error('无法测量 Markdown 渲染高度');
    }
    if (height > MAX_IMAGE_HEIGHT) {
      throw new Error(`Markdown 渲染高度 ${height}px 超过上限 ${MAX_IMAGE_HEIGHT}px`);
    }

    win.setContentSize(IMAGE_WIDTH, height);
    await win.webContents.executeJavaScript(NEXT_FRAME_SCRIPT);

    const image = await win.webContents.capturePage();
    if (image.isEmpty()) {
      throw new Error('Markdown 图片截图为空');
    }
    const png = image.toPNG();
    if (!png || png.byteLength === 0) {
      throw new Error('Markdown 图片 PNG 编码为空');
    }
    if (png.byteLength > MAX_PNG_BYTES) {
      throw new Error(`Markdown 图片体积 ${png.byteLength} 字节超过上限 ${MAX_PNG_BYTES} 字节`);
    }
    return png;
  } finally {
    if (activeWindow === win) activeWindow = null;
    if (!win.isDestroyed()) win.destroy();
  }
}

async function renderWithTimeout(htmlPath: string): Promise<Buffer> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`Markdown 图片渲染超时（${RENDER_TIMEOUT_MS / 1000} 秒）`));
    }, RENDER_TIMEOUT_MS);
    timer.unref?.();
  });

  try {
    return await Promise.race([renderInWindow(htmlPath), timeout]);
  } finally {
    if (timer) clearTimeout(timer);
    if (activeWindow && !activeWindow.isDestroyed()) activeWindow.destroy();
    activeWindow = null;
  }
}

async function runRender(markdown: string): Promise<string> {
  if (markdown.length > MAX_MARKDOWN_CHARS) {
    throw new Error(`Markdown 文本长度 ${markdown.length} 超过转图上限 ${MAX_MARKDOWN_CHARS}`);
  }

  const dir = tempDir();
  fs.mkdirSync(dir, { recursive: true });
  pruneStaleFiles(dir);

  const id = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
  const htmlPath = path.join(dir, `${id}.html`);
  const pngPath = path.join(dir, `${id}.png`);
  fs.writeFileSync(htmlPath, buildMarkdownImageHtml(markdown), 'utf8');

  try {
    const png = await renderWithTimeout(htmlPath);
    fs.writeFileSync(pngPath, png);
    return pngPath;
  } finally {
    try {
      fs.rmSync(htmlPath, { force: true });
    } catch (error) {
      console.warn('[md-image] 清理临时 HTML 失败', error);
    }
  }
}

export function renderMarkdownToImagePng(markdown: string): Promise<string> {
  const run = () => runRender(markdown);
  const result = queue.then(run, run);
  queue = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

export function disposeMarkdownImageRenderer(): void {
  const win = activeWindow;
  activeWindow = null;
  if (win && !win.isDestroyed()) win.destroy();
  try {
    fs.rmSync(tempDir(), { recursive: true, force: true });
  } catch (error) {
    console.warn('[md-image] 清理临时图片目录失败', error);
  }
}
