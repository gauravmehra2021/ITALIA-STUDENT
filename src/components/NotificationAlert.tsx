import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { NOTIFICATION_EMOJI, notificationLink, useNotifications } from '../hooks/useNotifications';
import { useI18n } from '../i18n';
import { timeAgo } from './NotificationBell';

/**
 * Client rule: no notification may be missed. While the student is anywhere in the portal except the
 * Notifications page, a new notification (or an unread one from the last days) covers the screen until the
 * student presses Close (or Open). Close marks it as read. Several wait in a queue, oldest first.
 */
export function NotificationAlert() {
  const { alerts, closeAlert, closeAllAlerts, onNotificationsPage } = useNotifications();
  const { t, locale } = useI18n();
  const navigate = useNavigate();
  const closeBtn = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);

  const current = alerts[0];
  const visible = !!current && !onNotificationsPage;

  // Keep keyboard focus on the dialog and stop the page behind it from scrolling.
  useEffect(() => {
    if (!visible) return;
    closeBtn.current?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [visible, current?.id]);

  if (!visible) return null;

  const link = notificationLink(current);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="note-alert-backdrop">
      <div
        className="note-alert"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="note-alert-title"
        aria-describedby="note-alert-msg"
        onKeyDown={(e) => {
          // Tab stays inside the dialog.
          if (e.key !== 'Tab') return;
          const items = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not([disabled])'));
          if (items.length === 0) return;
          const first = items[0], last = items[items.length - 1];
          if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
          else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        }}
      >
        <div className="note-alert-head">
          <span className="note-alert-icon" aria-hidden>{NOTIFICATION_EMOJI[current.type] ?? '🔔'}</span>
          <span className="note-alert-label">{t('notifications.newOne')}</span>
          {alerts.length > 1 && <span className="note-alert-count">{t('notifications.alertCount', { i: 1, n: alerts.length })}</span>}
        </div>
        <h2 id="note-alert-title">{current.title}</h2>
        <p id="note-alert-msg">{current.message}</p>
        <span className="note-alert-time">{timeAgo(current.createdAtUtc, locale)}</span>

        <div className="note-alert-actions">
          {alerts.length > 2 && (
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void run(closeAllAlerts)}>
              {t('notifications.alertCloseAll', { n: alerts.length })}
            </button>
          )}
          {link && (
            <button
              type="button"
              className="btn btn-ghost"
              disabled={busy}
              onClick={() => void run(async () => {
                await closeAlert(current.id);
                navigate(link);
              })}
            >
              {t('notifications.open')}
            </button>
          )}
          <button ref={closeBtn} type="button" className="btn btn-primary" disabled={busy} onClick={() => void run(() => closeAlert(current.id))}>
            {t('notifications.dismiss')}
          </button>
        </div>
      </div>
    </div>
  );
}
