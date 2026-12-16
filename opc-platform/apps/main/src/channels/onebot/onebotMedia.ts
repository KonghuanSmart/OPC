import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const ONEBOT_MEDIA_DOWNLOAD_TIMEOUT_MS = 20_000;

const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.amr': 'audio/amr',
  '.silk': 'audio/silk',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.pdf': 'application/pdf',
  '.zip': 'application/zip',
  '.txt': 'text/plain',
  '.json': 'application/json',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

const EXT_BY_MIME: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/bmp': '.bmp',
  'video/mp4': '.mp4',
  'audio/amr': '.amr',
  'audio/mpeg': '.mp3',
  'audio/wav': '.wav',
  'audio/ogg': '.ogg',
  'application/pdf': '.pdf',
};

const SAFE_EXT_RE = /^\.[a-z0-9]{1,8}$/;

function safeExtension(raw: string): string {
  const ext = raw.toLowerCase();
  return SAFE_EXT_RE.test(ext) ? ext : '';
}

export function sanitizeOneBotFileName(raw: string): string {
  const withoutControls = [...path.basename(raw)]
    .map((ch) => (ch.charCodeAt(0) < 32 ? '_' : ch))
    .join('');
  const base = withoutControls.replace(/[<>:"/\\|?*]/g, '_').trim();
  return base || `onebot-file-${Date.now()}`;
}

export interface DownloadOneBotMediaInput {
  url: string;
  dir: string;
  name?: string;
  idPrefix: string;
  idSeed: string;
  maxBytes: number;
  fallbackName: string;
  fallbackExt: string;
}

export interface DownloadedOneBotMedia {
  id: string;
  name: string;
  path: string;
  size: number;
  mimeType: string;
}

export async function downloadOneBotMedia(
  input: DownloadOneBotMediaInput,
): Promise<DownloadedOneBotMedia> {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(input.url);
  } catch {
    throw new Error(`无效的媒体下载地址: ${input.url}`);
  }
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new Error(`不支持的媒体下载协议: ${parsedUrl.protocol}`);
  }

  const res = await fetch(input.url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(ONEBOT_MEDIA_DOWNLOAD_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`媒体下载失败 (HTTP ${res.status})`);
  }

  const headerMime = (res.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
  const declaredSize = Number(res.headers.get('content-length') ?? '');
  if (Number.isFinite(declaredSize) && declaredSize > input.maxBytes) {
    throw new Error(`媒体大小 ${declaredSize} 字节超过单文件上限 ${input.maxBytes} 字节`);
  }

  const suggested = input.name?.trim() ?? '';
  const ext =
    safeExtension(suggested ? path.extname(suggested) : '') ||
    safeExtension(path.extname(parsedUrl.pathname)) ||
    EXT_BY_MIME[headerMime] ||
    safeExtension(input.fallbackExt);
  const baseName = sanitizeOneBotFileName(suggested || input.fallbackName);
  const name = ext && !baseName.toLowerCase().endsWith(ext) ? `${baseName}${ext}` : baseName;

  const hash = createHash('sha1').update(input.idSeed).digest('hex').slice(0, 8);
  const id = `${input.idPrefix}-${hash}`;
  fs.mkdirSync(input.dir, { recursive: true });
  const destPath = path.join(input.dir, `${id}-${sanitizeOneBotFileName(name)}`);
  const tmpPath = `${destPath}.part`;

  let size = 0;
  const handle = await fs.promises.open(tmpPath, 'w');
  try {
    const body = res.body;
    if (!body) {
      const buffer = Buffer.from(await res.arrayBuffer());
      if (buffer.byteLength > input.maxBytes) {
        throw new Error(`媒体大小超过单文件上限 ${input.maxBytes} 字节`);
      }
      await handle.write(buffer);
      size = buffer.byteLength;
    } else {
      const reader = body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;
        size += value.byteLength;
        if (size > input.maxBytes) {
          throw new Error(`媒体大小超过单文件上限 ${input.maxBytes} 字节`);
        }
        await handle.write(value);
      }
    }
  } catch (error) {
    await handle.close().catch(() => undefined);
    fs.rmSync(tmpPath, { force: true });
    throw error;
  }
  await handle.close();
  fs.renameSync(tmpPath, destPath);

  const mimeType =
    headerMime && headerMime !== 'application/octet-stream'
      ? headerMime
      : (MIME_BY_EXT[ext] ?? 'application/octet-stream');

  return { id, name, path: destPath, size, mimeType };
}
