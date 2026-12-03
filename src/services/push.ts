import { notificationsApi } from './api';
import type { NotificationItem } from '../types';

/**
 * System pop-up notifications for this browser.
 *
 * Two levels, decided automatically:
 *  • Web Push (server has VAPID keys): the service worker (/sw.js) shows a pop-up even when the portal tab is closed.
 *  • Page pop-ups (fallback): while the portal is open in some tab but not in front, the page shows the pop-up itself.
 * Both need the student to allow notifications once.
 */

export type PushState =
  | 'unsupported' // this browser can't show notifications (or not over https)
  | 'denied'      // the student blocked notifications for this site
  | 'off'         // allowed but not turned on yet (or turned off)
  | 'on';         // pop-ups are on

const ENABLED_KEY = 'sseuropa_student_popups';

export const pushSupported = () =>
  typeof window !== 'undefined' && 'Notification' in window && 'serviceWorker' in navigator && window.isSecureContext;

const webPushSupported = () => pushSupported() && 'PushManager' in window;

function remember(on: boolean) {
  try {
    if (on) localStorage.setItem(ENABLED_KEY, '1');
    else localStorage.removeItem(ENABLED_KEY);
  } catch {
    /* ignore */
  }
}

const remembered = () => {
  try {
    return localStorage.getItem(ENABLED_KEY) === '1';
  } catch {
    return false;
  }
};

async function registration() {
  return (await navigator.serviceWorker.getRegistration('/')) ?? navigator.serviceWorker.register('/sw.js', { scope: '/' });
}

function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const padded = (value + '='.repeat((4 - (value.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/** True when the server pushes to this browser (so the page must not show its own pop-up too). */
let webPushActive = false;

/** Why background pop-ups (portal closed) don't work on this browser, or null when they do / weren't tried. */
let webPushProblem: string | null = null;
export const getWebPushProblem = () => webPushProblem;

export async function getPushState(): Promise<PushState> {
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  if (Notification.permission !== 'granted' || !remembered()) return 'off';
  if (webPushSupported()) {
    const reg = await navigator.serviceWorker.getRegistration('/');
    webPushActive = !!(await reg?.pushManager.getSubscription());
  }
  return 'on';
}

/**
 * Called on every sign-in / page load while pop-ups are on: makes sure the server knows this browser
 * belongs to the signed-in student (e.g. after another student used the same computer).
 */
export async function syncPush(): Promise<void> {
  if ((await getPushState()) !== 'on') return;
  await subscribeWebPush().catch(rememberProblem);
}

function rememberProblem(err: unknown): false {
  webPushActive = false;
  const raw = err instanceof Error && err.message ? err.message : '';
  // The usual causes, in plain words (the raw browser text stays at the end for support).
  if (/permission denied|push service|not available|AbortError/i.test(raw))
    webPushProblem = `This browser blocks background pop-ups (Brave: turn on “Use Google services for push messaging”; private windows never allow them). ${raw}`.trim();
  else if (/network|failed to fetch|cannot reach/i.test(raw))
    webPushProblem = `No internet connection while registering. ${raw}`.trim();
  else webPushProblem = raw || 'The browser could not register for pop-ups.';
  return false;
}

async function subscribeWebPush(): Promise<boolean> {
  webPushActive = false;
  webPushProblem = null;
  if (!webPushSupported()) {
    webPushProblem = 'This browser does not support background pop-ups.';
    return false;
  }
  const config = await notificationsApi.pushConfig();
  if (!config.enabled || !config.publicKey) {
    webPushProblem = 'Pop-ups are not set up on the server yet.';
    return false;
  }

  const reg = await registration();
  await navigator.serviceWorker.ready;
  const key = base64UrlToBytes(config.publicKey);
  let sub = await reg.pushManager.getSubscription();
  // A subscription made with another server key can't be reused.
  const oldKey = sub?.options.applicationServerKey;
  if (sub && oldKey && !sameBytes(new Uint8Array(oldKey), key)) {
    await sub.unsubscribe();
    sub = null;
  }
  // The browser's push service sometimes fails the first registration (slow start / network): try a few times.
  for (let attempt = 1; !sub; attempt++) {
    try {
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    } catch (err) {
      if (attempt >= 4) throw err;
      await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }

  const json = sub.toJSON();
  await notificationsApi.pushSubscribe({
    endpoint: sub.endpoint,
    keys: { p256dh: json.keys?.p256dh ?? '', auth: json.keys?.auth ?? '' },
    userAgent: navigator.userAgent.slice(0, 120),
  });
  webPushActive = true;
  return true;
}

function sameBytes(a: Uint8Array, b: Uint8Array) {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/** Asks for permission (must be called from a click) and turns pop-ups on. */
export async function enablePush(): Promise<PushState> {
  if (!pushSupported()) return 'unsupported';
  const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
  if (permission === 'denied') return 'denied';
  if (permission !== 'granted') return 'off';
  await registration();
  remember(true);
  await subscribeWebPush().catch(rememberProblem); // without Web Push the page-level pop-ups still work
  return 'on';
}

/**
 * Turns pop-ups off for this browser and tells the server.
 * On sign-out the preference is kept (keepPreference) so pop-ups come back for whoever signs in next,
 * but the server stops pushing the signed-out student's notifications to this computer straight away.
 */
export async function disablePush(keepPreference = false): Promise<void> {
  if (!keepPreference) remember(false);
  webPushActive = false;
  webPushProblem = null;
  if (!pushSupported()) return;
  const reg = await navigator.serviceWorker.getRegistration('/');
  const sub = await reg?.pushManager?.getSubscription();
  if (!sub) return;
  await notificationsApi.pushUnsubscribe(sub.endpoint).catch(() => undefined);
  await sub.unsubscribe().catch(() => undefined);
}

/**
 * Page-level pop-up for a live notification, used only when the server doesn't push to this browser
 * and the portal isn't in front (otherwise the in-page toast is enough).
 */
export async function showPagePopup(n: NotificationItem, url: string | null) {
  if (webPushActive || !pushSupported() || Notification.permission !== 'granted' || !remembered()) return;
  if (document.visibilityState === 'visible' && document.hasFocus()) return;
  const reg = await navigator.serviceWorker.getRegistration('/');
  const options: NotificationOptions = { body: n.message, icon: '/icon.png', badge: '/icon.png', tag: n.id, data: { url: url ?? '/notifications', id: n.id } };
  if (reg) await reg.showNotification(n.title, options);
  else new Notification(n.title, options);
}
