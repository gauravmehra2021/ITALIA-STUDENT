/* SS Europa student portal — service worker for notification pop-ups (Web Push).
 *
 * The server pushes every saved notification to the browsers the student turned pop-ups on for.
 * If the portal is open and in front, the page already shows its own toast, so no pop-up is shown.
 * Otherwise (other tab, minimised, or the portal closed) a system pop-up appears; clicking it opens
 * the related course / lesson / live classes page.
 */

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

const ICONS = {
  Class: '🎥', Announcement: '📢', Test: '🧪', Security: '🔒', System: '⚙️',
  Course: '📘', Lesson: '🎬', Assignment: '📝', Material: '📎',
};

/** Same targets as notificationLink() in the app. */
function linkFor(n) {
  switch (n.relatedEntityType) {
    case 'Lesson':
      return n.relatedEntityId ? `/lesson/${n.relatedEntityId}` : n.courseId ? `/courses/${n.courseId}` : '/notifications';
    case 'Course':
    case 'Unit':
    case 'Assignment':
    case 'Material':
      return n.courseId ? `/courses/${n.courseId}` : '/notifications';
    case 'Class':
      return '/live-classes';
    default:
      return n.type === 'Class' ? '/live-classes' : n.courseId ? `/courses/${n.courseId}` : '/notifications';
  }
}

self.addEventListener('push', (event) => {
  let n = {};
  try {
    n = event.data ? event.data.json() : {};
  } catch {
    n = { title: 'SS Europa', body: event.data ? event.data.text() : '' };
  }

  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // The portal is open and in front: its own toast shows the notification.
    // (A test pop-up the student asked for is always shown, so they can see that pop-ups work.)
    const isTest = typeof n.id === 'string' && n.id.startsWith('test-');
    if (!isTest && windows.some((w) => w.visibilityState === 'visible' && w.focused)) return;

    const emoji = ICONS[n.type] || '🔔';
    await self.registration.showNotification(`${emoji} ${n.title || 'SS Europa'}`, {
      body: n.body || '',
      icon: '/icon.png',
      badge: '/icon.png',
      tag: n.id || undefined, // the same notification never shows twice
      timestamp: n.createdAtUtc ? Date.parse(n.createdAtUtc) : Date.now(),
      data: { url: linkFor(n), id: n.id },
    });
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || '/notifications', self.location.origin).href;

  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const portal = windows.find((w) => new URL(w.url).origin === self.location.origin);
    if (portal) {
      await portal.focus();
      try {
        await portal.navigate(url);
      } catch {
        portal.postMessage({ type: 'open', url });
      }
      return;
    }
    await self.clients.openWindow(url);
  })());
});

/* The browser replaced its push subscription (rare): the page subscribes again the next time it opens. */
self.addEventListener('pushsubscriptionchange', () => {});
