import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { notificationsApi } from '../services/api';
import { NotificationsRealtime, type RealtimeStatus } from '../services/realtime';
import { disablePush, enablePush, getPushState, getWebPushProblem, showPagePopup, syncPush, type PushState } from '../services/push';
import type { NotificationItem } from '../types';
import { useLocation, useNavigate } from 'react-router-dom';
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
  /** System pop-ups on this computer. */
  pushState: PushState;
  /** Why pop-ups won't arrive while the portal is closed on this browser (null = fine / not tried). */
  pushProblem: string | null;
  turnOnPopups: () => Promise<PushState>;
  turnOffPopups: () => Promise<void>;
  /** Notifications the student must close one by one (blocking pop-up, oldest first). */
  alerts: NotificationItem[];
  /** Close = the student has seen it: marked as read. */
  closeAlert: (id: string) => Promise<void>;
  closeAllAlerts: () => Promise<void>;
  /** True on the Notifications page (there the list itself shows everything, no blocking pop-up). */
  onNotificationsPage: boolean;
}

const NotificationsContext = createContext<NotificationsState | undefined>(undefined);

const TOAST_MS = 6000;
/** Unread notifications this recent also pop up when the student opens the portal (missed while offline). */
const BACKLOG_DAYS = 7;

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

  // Blocking pop-ups. Kept in a ref too, so the live handler (created once per sign-in) sees the current page.
  const location = useLocation();
  const onNotificationsPage = location.pathname.startsWith('/notifications');
  const onNotificationsPageRef = useRef(onNotificationsPage);
  onNotificationsPageRef.current = onNotificationsPage;
  const [alerts, setAlerts] = useState<NotificationItem[]>([]);
  const queued = useRef(new Set<string>());
  const backlogDone = useRef(false);

  const addAlerts = useCallback((items: NotificationItem[]) => {
    const fresh = items.filter((n) => !n.isRead && !queued.current.has(n.id));
    if (fresh.length === 0) return;
    fresh.forEach((n) => queued.current.add(n.id));
    setAlerts((list) => [...list, ...fresh].sort((a, b) => Date.parse(a.createdAtUtc) - Date.parse(b.createdAtUtc)));
  }, []);

  // Pop-ups closed in another tab or device: ask the server which are still unread and drop the rest.
  const alertsCount = useRef(0);
  alertsCount.current = alerts.length;
  const pruneAlerts = useCallback(() => {
    if (alertsCount.current === 0) return;
    notificationsApi.list().then((list) => {
      const unread = new Set(list.filter((n) => !n.isRead).map((n) => n.id));
      // Not in the latest 50 any more: keep it (we can't tell), it was unread when it arrived.
      setAlerts((cur) => cur.filter((n) => unread.has(n.id) || !list.some((x) => x.id === n.id)));
    }).catch(() => undefined);
  }, []);

  const emit = useCallback((e: NotificationEvent) => {
    setRecent((list) => apply(list, e));
    // Read or deleted anywhere: it no longer needs to pop up.
    if (e.kind === 'read' || e.kind === 'removed') setAlerts((list) => list.filter((n) => n.id !== e.id));
    if (e.kind === 'readAll') setAlerts([]);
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
        if (onNotificationsPageRef.current) {
          // The list on this page shows it at once: a short toast is enough.
          setToast(n);
          if (toastTimer.current) clearTimeout(toastTimer.current);
          toastTimer.current = setTimeout(() => setToast(null), TOAST_MS);
        } else {
          addAlerts([n]);
        }
        // Portal open in a background tab and the server doesn't push to this browser: show the pop-up from the page.
        void showPagePopup(n, notificationLink(n)).catch(() => undefined);
      },
      onUnreadCount: (count: number) => {
        setUnreadCount(count);
        if (count === 0) setAlerts([]); // read in another tab or device
        else pruneAlerts();
      },
      onRemoved: (ids, count) => {
        ids.forEach((id) => emit({ kind: 'removed', id }));
        setUnreadCount(count);
        setToast((t) => (t && ids.includes(t.id) ? null : t));
      },
      onConnected: () => {
        void refresh();
        listeners.current.forEach((l) => l({ kind: 'resync' }));
      },
      onStatus: setStatus,
    });
    realtime.start();
    void refresh();
    // Pop-ups were turned on earlier: make sure this browser is registered for the signed-in student.
    void syncPush()
      .then(getPushState)
      .then((s) => {
        setPushState(s);
        setPushProblem(getWebPushProblem());
      })
      .catch(() => undefined);
    return () => {
      void realtime.stop();
    };
  }, [token, emit, refresh, addAlerts, pruneAlerts]);

  // New sign-in: forget the previous student's pop-ups.
  useEffect(() => {
    backlogDone.current = false;
    queued.current.clear();
    setAlerts([]);
    // The backlog must come from THIS sign-in's list, never the previous one.
    setRecentLoaded(false);
  }, [token]);

  // Opening the portal: unread notifications of the last days (missed while offline) pop up too, once.
  useEffect(() => {
    if (!recentLoaded || backlogDone.current || !token) return;
    backlogDone.current = true;
    if (onNotificationsPageRef.current) return;
    const since = Date.now() - BACKLOG_DAYS * 86400000;
    addAlerts(recent.filter((n) => !n.isRead && Date.parse(n.createdAtUtc) >= since));
  }, [recentLoaded, recent, token, addAlerts]);

  // Clicking a pop-up when the portal can't be navigated by the service worker: it asks the page instead.
  const navigate = useNavigate();
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const onMessage = (e: MessageEvent) => {
      const data = e.data as { type?: string; url?: string } | null;
      if (data?.type === 'open' && data.url) navigate(new URL(data.url).pathname);
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [navigate]);

  const [pushState, setPushState] = useState<PushState>('off');
  const [pushProblem, setPushProblem] = useState<string | null>(null);
  useEffect(() => {
    void getPushState().then(setPushState).catch(() => setPushState('unsupported'));
  }, []);

  const turnOnPopups = useCallback(async () => {
    const state = await enablePush();
    setPushState(state);
    setPushProblem(state === 'on' ? getWebPushProblem() : null);
    return state;
  }, []);

  const turnOffPopups = useCallback(async () => {
    await disablePush();
    setPushProblem(null);
    setPushState(await getPushState());
  }, []);

  // Coming back to the tab: make sure the badge is right (cheap: one count request).
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && token) {
        notificationsApi.unreadCount().then((c) => setUnreadCount(c.unreadCount)).catch(() => undefined);
        // Closed in another tab meanwhile: drop those pop-ups here too.
        pruneAlerts();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [token, pruneAlerts]);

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

  const closeAlert = useCallback(async (id: string) => {
    setAlerts((list) => list.filter((n) => n.id !== id));
    await markRead(id);
  }, [markRead]);

  const closeAllAlerts = useCallback(async () => {
    const ids = alerts.map((n) => n.id);
    setAlerts([]);
    await Promise.all(ids.map((id) => markRead(id)));
  }, [alerts, markRead]);

  const subscribe = useCallback((listener: (e: NotificationEvent) => void) => {
    listeners.current.add(listener);
    return () => {
      listeners.current.delete(listener);
    };
  }, []);

  const value = useMemo<NotificationsState>(
    () => ({ unreadCount, recent, recentLoaded, status, toast, dismissToast, markRead, markAllRead, remove, removeRead, refresh, subscribe, pushState, pushProblem, turnOnPopups, turnOffPopups, alerts, closeAlert, closeAllAlerts, onNotificationsPage }),
    [unreadCount, recent, recentLoaded, status, toast, dismissToast, markRead, markAllRead, remove, removeRead, refresh, subscribe, pushState, pushProblem, turnOnPopups, turnOffPopups, alerts, closeAlert, closeAllAlerts, onNotificationsPage],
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
