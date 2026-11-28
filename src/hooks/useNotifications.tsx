import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { notificationsApi } from '../services/api';
import { NotificationsRealtime, type RealtimeStatus } from '../services/realtime';
import type { NotificationItem } from '../types';
import { useAuth } from './useAuth';

/** Something changed: open lists (the bell dropdown, the notification centre) apply it to what they show. */
export type NotificationEvent =
  | { kind: 'new'; notification: NotificationItem }
  | { kind: 'read'; id: string }
  | { kind: 'readAll' }
  | { kind: 'removed'; id: string }
  | { kind: 'removedRead' }
  /** Reconnected after being offline: reload from the API. */
  | { kind: 'resync' };

interface NotificationsState {
  unreadCount: number;
  /** The latest notifications (for the bell dropdown), newest first. */
  recent: NotificationItem[];
  recentLoaded: boolean;
  status: RealtimeStatus;
  /** The notification that just arrived (shown briefly as a toast). */
  toast: NotificationItem | null;
  dismissToast: () => void;
  markRead: (id: string) => Promise<void>;
  markAllRead: () => Promise<void>;
  remove: (id: string) => Promise<void>;
  removeRead: () => Promise<void>;
  refresh: () => Promise<void>;
  subscribe: (listener: (e: NotificationEvent) => void) => () => void;
}

const NotificationsContext = createContext<NotificationsState | undefined>(undefined);

const TOAST_MS = 6000;

export function apply(list: NotificationItem[], e: NotificationEvent): NotificationItem[] {
  switch (e.kind) {
    case 'new':
      return list.some((n) => n.id === e.notification.id) ? list : [e.notification, ...list];
    case 'read':
      return list.map((n) => (n.id === e.id ? { ...n, isRead: true, readAtUtc: n.readAtUtc ?? new Date().toISOString() } : n));
    case 'readAll':
      return list.map((n) => (n.isRead ? n : { ...n, isRead: true, readAtUtc: new Date().toISOString() }));
    case 'removed':
      return list.filter((n) => n.id !== e.id);
    case 'removedRead':
      return list.filter((n) => !n.isRead);
    default:
      return list;
  }
}

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { token } = useAuth();
  const [unreadCount, setUnreadCount] = useState(0);
  const [recent, setRecent] = useState<NotificationItem[]>([]);
  const [recentLoaded, setRecentLoaded] = useState(false);
  const [status, setStatus] = useState<RealtimeStatus>('connecting');
  const [toast, setToast] = useState<NotificationItem | null>(null);
  const listeners = useRef(new Set<(e: NotificationEvent) => void>());
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const emit = useCallback((e: NotificationEvent) => {
    setRecent((list) => apply(list, e));
    listeners.current.forEach((l) => l(e));
  }, []);

  const refresh = useCallback(async () => {
    try {
      const [list, count] = await Promise.all([notificationsApi.list(), notificationsApi.unreadCount()]);
      setRecent(list);
      setUnreadCount(count.unreadCount);
      setRecentLoaded(true);
    } catch {
      /* offline: keep what we have; the next reconnect tries again */
    }
  }, []);

  const dismissToast = useCallback(() => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast(null);
  }, []);

  // One live connection per signed-in session.
  useEffect(() => {
    if (!token) return;
    const realtime = new NotificationsRealtime({
      onNotification: (n) => {
        emit({ kind: 'new', notification: n });
        if (!n.isRead) setUnreadCount((c) => c + 1);
        setToast(n);
        if (toastTimer.current) clearTimeout(toastTimer.current);
        toastTimer.current = setTimeout(() => setToast(null), TOAST_MS);
      },
      onUnreadCount: setUnreadCount,
      onConnected: () => {
        void refresh();
        listeners.current.forEach((l) => l({ kind: 'resync' }));
      },
      onStatus: setStatus,
    });
    realtime.start();
    void refresh();
    return () => {
      void realtime.stop();
    };
  }, [token, emit, refresh]);

  // Coming back to the tab: make sure the badge is right (cheap: one count request).
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && token) {
        notificationsApi.unreadCount().then((c) => setUnreadCount(c.unreadCount)).catch(() => undefined);
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [token]);

  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
  }, []);

  const markRead = useCallback(async (id: string) => {
    emit({ kind: 'read', id });
    try {
      setUnreadCount((await notificationsApi.markRead(id)).unreadCount);
    } catch {
      void refresh();
    }
  }, [emit, refresh]);

  const markAllRead = useCallback(async () => {
    emit({ kind: 'readAll' });
    setUnreadCount(0);
    try {
      setUnreadCount((await notificationsApi.markAllRead()).unreadCount);
    } catch {
      void refresh();
    }
  }, [emit, refresh]);

  const remove = useCallback(async (id: string) => {
    emit({ kind: 'removed', id });
    try {
      setUnreadCount((await notificationsApi.remove(id)).unreadCount);
    } catch {
      void refresh();
    }
  }, [emit, refresh]);

  const removeRead = useCallback(async () => {
    emit({ kind: 'removedRead' });
    try {
      setUnreadCount((await notificationsApi.removeRead()).unreadCount);
    } catch {
      void refresh();
    }
  }, [emit, refresh]);

  const subscribe = useCallback((listener: (e: NotificationEvent) => void) => {
    listeners.current.add(listener);
    return () => {
      listeners.current.delete(listener);
    };
  }, []);

  const value = useMemo<NotificationsState>(
    () => ({ unreadCount, recent, recentLoaded, status, toast, dismissToast, markRead, markAllRead, remove, removeRead, refresh, subscribe }),
    [unreadCount, recent, recentLoaded, status, toast, dismissToast, markRead, markAllRead, remove, removeRead, refresh, subscribe],
  );
  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}

export function useNotifications() {
  const ctx = useContext(NotificationsContext);
  if (!ctx) throw new Error('useNotifications must be used inside NotificationsProvider');
  return ctx;
}

/** Where tapping a notification takes the student (null: nothing to open). */
export function notificationLink(n: NotificationItem): string | null {
  switch (n.relatedEntityType) {
    case 'Lesson':
      return n.relatedEntityId ? `/lesson/${n.relatedEntityId}` : n.courseId ? `/courses/${n.courseId}` : null;
    case 'Course':
    case 'Unit':
    case 'Assignment':
    case 'Material':
      return n.courseId ? `/courses/${n.courseId}` : n.relatedEntityType === 'Course' && n.relatedEntityId ? `/courses/${n.relatedEntityId}` : null;
    case 'Class':
      return '/live-classes';
    default:
      return n.type === 'Class' ? '/live-classes' : n.courseId ? `/courses/${n.courseId}` : null;
  }
}

export const NOTIFICATION_EMOJI: Record<string, string> = {
  Class: '🎥',
  Announcement: '📢',
  Test: '🧪',
  Security: '🔒',
  System: '⚙️',
  Payment: '💳',
  Course: '📘',
  Lesson: '🎬',
  Assignment: '📝',
  Material: '📎',
};
