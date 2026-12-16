import WebSocket, { type RawData } from 'ws';
import { createWsProxyAgent } from '../../network/wsProxyAgent';
import type { OneBotEvent } from './onebotApi';

const BASE_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 30_000;
const HANDSHAKE_TIMEOUT_MS = 15_000;

export interface OneBotSocketHooks {
  getEventUrl: () => string;
  getToken: () => string;
  onConnected: () => void;
  onReconnecting: () => void;
  onError: (message: string) => void;
  onEvent: (event: OneBotEvent) => Promise<void> | void;
}

export class OneBotSocketClient {
  private ws: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private handshakeTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingSettle: {
    resolve: () => void;
    reject: (error: Error) => void;
  } | null = null;
  private stopped = false;
  private attempts = 0;

  constructor(private readonly hooks: OneBotSocketHooks) {}

  async start(): Promise<void> {
    this.stopped = false;
    this.attempts = 0;
    await this.connectOnce();
  }

  stop(): void {
    this.stopped = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.teardownSocket(new Error('stopped'));
  }

  private clearHandshakeTimer(): void {
    if (this.handshakeTimer) {
      clearTimeout(this.handshakeTimer);
      this.handshakeTimer = null;
    }
  }

  private settlePending(error?: Error): void {
    this.clearHandshakeTimer();
    const pending = this.pendingSettle;
    this.pendingSettle = null;
    if (!pending) return;
    if (error) pending.reject(error);
    else pending.resolve();
  }

  private teardownSocket(error?: Error): void {
    if (error) this.settlePending(error);
    this.clearHandshakeTimer();
    if (this.ws) {
      const ws = this.ws;
      this.ws = null;
      try {
        ws.removeAllListeners();
        ws.on('error', () => undefined);
        if (
          ws.readyState === WebSocket.OPEN ||
          ws.readyState === WebSocket.CONNECTING
        ) {
          ws.terminate();
        }
      } catch {
        this.ws = null;
      }
    }
  }

  private scheduleReconnect(): void {
    if (this.stopped || this.reconnectTimer) return;
    this.hooks.onReconnecting();
    const delay = Math.min(
      BASE_BACKOFF_MS * 2 ** this.attempts + Math.floor(Math.random() * 500),
      MAX_BACKOFF_MS,
    );
    this.attempts += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.stopped) return;
      void this.connectOnce().catch((err) => {
        if (this.stopped) return;
        this.hooks.onError(err instanceof Error ? err.message : String(err));
        this.scheduleReconnect();
      });
    }, delay);
    this.reconnectTimer.unref?.();
  }

  private async connectOnce(): Promise<void> {
    this.teardownSocket(new Error('stopped'));
    const url = this.hooks.getEventUrl();
    const token = this.hooks.getToken();
    if (this.stopped) return;

    await new Promise<void>((resolve, reject) => {
      const agent = createWsProxyAgent(url);
      const headers: Record<string, string> = {};
      if (token) headers.Authorization = `Bearer ${token}`;
      const ws = new WebSocket(url, {
        ...(Object.keys(headers).length > 0 ? { headers } : {}),
        ...(agent ? { agent } : {}),
      });
      this.ws = ws;
      this.pendingSettle = { resolve, reject };
      let settled = false;

      const settleResolve = () => {
        if (!settled) {
          settled = true;
          this.settlePending();
        }
      };

      const settleReject = (err: Error) => {
        if (!settled) {
          settled = true;
          this.settlePending(err);
        }
      };

      this.handshakeTimer = setTimeout(() => {
        this.handshakeTimer = null;
        if (this.ws !== ws || settled) return;
        settled = true;
        this.settlePending(new Error('OneBot 事件流连接超时'));
        this.teardownSocket();
      }, HANDSHAKE_TIMEOUT_MS);
      this.handshakeTimer.unref?.();

      ws.on('open', () => {
        if (this.ws !== ws) return;
        this.attempts = 0;
        this.hooks.onConnected();
        settleResolve();
      });

      ws.on('message', (raw: RawData) => {
        if (this.ws !== ws) return;
        let payload: OneBotEvent;
        try {
          const parsed = JSON.parse(raw.toString('utf8')) as unknown;
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
          payload = parsed as OneBotEvent;
        } catch {
          return;
        }
        void Promise.resolve(this.hooks.onEvent(payload)).catch((err) => {
          console.warn('[channels:onebot] 处理入站事件失败', err);
        });
      });

      ws.on('error', (err) => {
        if (this.ws !== ws) return;
        const message = err instanceof Error ? err.message : String(err);
        if (!settled) {
          settleReject(err instanceof Error ? err : new Error(message));
        } else {
          this.hooks.onError(message);
        }
      });

      ws.on('close', (code, reason) => {
        if (this.ws !== ws) return;
        this.teardownSocket();
        if (this.stopped) {
          settleResolve();
          return;
        }
        const reasonText = reason?.toString('utf8') || '';
        const err = new Error(
          reasonText
            ? `OneBot 事件流连接断开 (${code}: ${reasonText})`
            : `OneBot 事件流连接断开 (${code})`,
        );
        if (!settled) {
          settleReject(err);
        } else {
          this.hooks.onError(err.message);
        }
        this.scheduleReconnect();
      });
    });
  }
}
