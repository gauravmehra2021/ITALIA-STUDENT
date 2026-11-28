import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { NOTIFICATION_EMOJI, notificationLink, useNotifications } from '../hooks/useNotifications';
import { useI18n } from '../i18n';
import type { NotificationItem } from '../types';
import { Icon } from './Icons';
import { PopupsPrompt } from './PopupsPrompt';
import './notifications.css';

const DROPDOWN_ITEMS = 6;

/** "5 min ago", "yesterday"… in the student's language. */
export function timeAgo(iso: string, locale: string): string {
  const seconds = Math.round((new Date(iso).getTime() - Date.now()) / 1000);
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  const abs = Math.abs(seconds);
  if (abs < 45) return rtf.format(0, 'second');
  if (abs < 3600) return rtf.format(Math.round(seconds / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(seconds / 3600), 'hour');
  if (abs < 86400 * 7) return rtf.format(Math.round(seconds / 86400), 'day');
  return new Date(iso).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Bell in the top bar: live unread badge, a dropdown with the latest notifications, and a toast when one arrives. */
export function NotificationBell() {
  const { unreadCount, recent, recentLoaded, status, toast, dismissToast, markRead, markAllRead } = useNotifications();
  const { t, locale } = useI18n();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => setOpen(false), [location.pathname]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  function openItem(n: NotificationItem) {
    if (!n.isRead) void markRead(n.id);
    setOpen(false);
    dismissToast();
    const to = notificationLink(n);
    navigate(to ?? '/notifications');
  }

  const items = recent.slice(0, DROPDOWN_ITEMS);
  const badge = unreadCount > 99 ? '99+' : String(unreadCount);

  return (
    <div className="bell" ref={ref}>
      <button
        type="button"
        className={`bell-btn ${open ? 'open' : ''}`}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={unreadCount ? t('notifications.bellUnread', { count: unreadCount }) : t('notifications.title')}
        title={t('notifications.title')}
      >
        <Icon.Bell size={20} />
        {unreadCount > 0 && <span className="bell-badge" aria-hidden>{badge}</span>}
        {status !== 'connected' && <span className={`bell-status ${status}`} aria-hidden />}
      </button>

      {open && (
        <div className="bell-panel" role="dialog" aria-label={t('notifications.title')}>
          <div className="bell-panel-head">
            <div>
              <strong>{t('notifications.title')}</strong>
              <span className="muted small">
                {unreadCount ? t('notifications.unreadCount', { count: unreadCount }) : t('notifications.allRead')}
              </span>
            </div>
            {unreadCount > 0 && (
              <button type="button" className="link-btn" onClick={() => void markAllRead()}>
                <Icon.Check size={15} /> {t('notifications.markAll')}
              </button>
            )}
          </div>

          {status === 'reconnecting' || status === 'disconnected' ? (
            <div className="bell-offline">{t('notifications.offline')}</div>
          ) : null}

          <PopupsPrompt compact />

          <div className="bell-list">
            {!recentLoaded ? (
              <div className="bell-empty muted small">{t('notifications.loading')}</div>
            ) : items.length === 0 ? (
              <div className="bell-empty">
                <span aria-hidden>🔔</span>
                <strong>{t('notifications.empty')}</strong>
                <span className="muted small">{t('notifications.emptyText')}</span>
              </div>
            ) : (
              items.map((n) => (
                <button key={n.id} type="button" className={`bell-item ${n.isRead ? '' : 'unread'}`} onClick={() => openItem(n)}>
                  <span className="bell-item-icon" aria-hidden>{NOTIFICATION_EMOJI[n.type] ?? '🔔'}</span>
                  <span className="bell-item-body">
                    <strong>{n.title}</strong>
                    <span className="bell-item-msg">{n.message}</span>
                    <span className="bell-item-time">{timeAgo(n.createdAtUtc, locale)}</span>
                  </span>
                  {!n.isRead && <span className="note-dot" aria-label={t('notifications.unread')} />}
                </button>
              ))
            )}
          </div>

          <Link to="/notifications" className="bell-panel-foot" onClick={() => setOpen(false)}>
            {t('notifications.viewAll')} <Icon.ArrowRight size={16} />
          </Link>
        </div>
      )}

      {toast && !open && (
        <div className="note-toast" role="status" aria-live="polite">
          <button type="button" className="note-toast-main" onClick={() => openItem(toast)}>
            <span className="bell-item-icon" aria-hidden>{NOTIFICATION_EMOJI[toast.type] ?? '🔔'}</span>
            <span className="bell-item-body">
              <span className="note-toast-label">{t('notifications.newOne')}</span>
              <strong>{toast.title}</strong>
              <span className="bell-item-msg">{toast.message}</span>
            </span>
          </button>
          <button type="button" className="icon-btn note-toast-close" onClick={dismissToast} aria-label={t('notifications.dismiss')}>
            <Icon.X size={16} />
          </button>
        </div>
      )}
    </div>
  );
}
