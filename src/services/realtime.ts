import {
  HubConnection,
  HubConnectionBuilder,
  HubConnectionState,
  LogLevel,
  type IRetryPolicy,
  type RetryContext,
} from '@microsoft/signalr';
import { API_BASE, getStoredToken } from './api';
import type { NotificationItem } from '../types';

/**
 * Live notifications from the API's SignalR hub (/hubs/notifications).
 *
 * Notifications are always saved on the server first, so this connection is only a fast path:
 * when it is down, nothing is lost — the app reloads the list and the unread count from the API
 * every time the connection (re)starts.
 */

export type RealtimeStatus = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

export interface RealtimeHandlers {
  onNotification: (n: NotificationItem) => void;
  onUnreadCount: (count: number) => void;
  onCourseUpdated?: (courseId: string) => void;
  /** The sender deleted these notifications. */
  onRemoved?: (ids: string[], unreadCount: number) => void;
  /** Connected for the first time or again after a drop: reload what may have been missed. */
  onConnected: () => void;
  onStatus: (status: RealtimeStatus) => void;
}

/** Keeps trying for ever (0 s, 2 s, 5 s, 10 s, then every 30 s): students often have patchy mobile data. */
const retryForever: IRetryPolicy = {
  nextRetryDelayInMilliseconds: (ctx: RetryContext) => [0, 2000, 5000, 10000][ctx.previousRetryCount] ?? 30000,
};

export class NotificationsRealtime {
  private connection: HubConnection | null = null;
  private stopped = false;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly handlers: RealtimeHandlers) {}

  start() {
    this.stopped = false;
    if (!this.connection) this.connection = this.build();
    void this.connect();
    window.addEventListener('online', this.onOnline);
  }

  async stop() {
    this.stopped = true;
    window.removeEventListener('online', this.onOnline);
    if (this.restartTimer) clearTimeout(this.restartTimer);
    const c = this.connection;
    this.connection = null;
    if (c) await c.stop().catch(() => undefined);
    this.handlers.onStatus('disconnected');
  }

  private build() {
    const connection = new HubConnectionBuilder()
      .withUrl(`${API_BASE}/hubs/notifications`, {
        // Read on every (re)connect so a renewed sign-in is used. Sent as a header, or as
        // ?access_token= for WebSockets (browsers can't add headers there).
        accessTokenFactory: () => getStoredToken() ?? '',
        // No cookies are used: keeps CORS simple.
        withCredentials: false,
      })
      .withAutomaticReconnect(retryForever)
      .configureLogging(import.meta.env.DEV ? LogLevel.Information : LogLevel.Warning)
      .build();

    connection.on('notificationReceived', (n: NotificationItem) => this.handlers.onNotification(n));
    connection.on('unreadCountChanged', (c: { unreadCount: number }) => this.handlers.onUnreadCount(c.unreadCount));
    connection.on('courseUpdated', (e: { courseId: string }) => this.handlers.onCourseUpdated?.(e.courseId));
    connection.on('notificationsRemoved', (e: { ids: string[]; unreadCount: number }) => this.handlers.onRemoved?.(e.ids, e.unreadCount));

    connection.onreconnecting(() => this.handlers.onStatus('reconnecting'));
    connection.onreconnected(() => {
      this.handlers.onStatus('connected');
      this.handlers.onConnected();
    });
    // Automatic reconnect gave up, or the server closed the connection (e.g. the sign-in expired).
    connection.onclose(() => {
      this.handlers.onStatus('disconnected');
      this.scheduleRestart(15000);
    });
    return connection;
  }

  private async connect() {
    const c = this.connection;
    if (!c || this.stopped || c.state !== HubConnectionState.Disconnected) return;
    if (!getStoredToken()) return;
    this.handlers.onStatus('connecting');
    try {
      await c.start();
      this.handlers.onStatus('connected');
      this.handlers.onConnected();
    } catch {
      this.handlers.onStatus('disconnected');
      this.scheduleRestart(10000);
    }
  }

  private scheduleRestart(ms: number) {
    if (this.stopped) return;
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.restartTimer = setTimeout(() => void this.connect(), ms);
  }

  /** Back online after losing the internet: try straight away instead of waiting for the next retry. */
  private onOnline = () => {
    if (this.restartTimer) clearTimeout(this.restartTimer);
    void this.connect();
  };
}
