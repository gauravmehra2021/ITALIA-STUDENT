import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { notificationsApi } from '../services/api';
import { apply, NOTIFICATION_EMOJI, notificationLink, useNotifications } from '../hooks/useNotifications';
import { Empty, ErrorState, Loading } from '../components/ui';
import { Icon } from '../components/Icons';
import { timeAgo } from '../components/NotificationBell';
import { PopupsPrompt } from '../components/PopupsPrompt';
import { useI18n } from '../i18n';
import type { NotificationItem } from '../types';
import './pages.css';
import '../components/notifications.css';

const PAGE_SIZE = 20;
type Filter = 'all' | 'unread';

/** Notification centre: the full history, page by page, updated live. */
export function NotificationsPage() {
  const { t, locale } = useI18n();
  const navigate = useNavigate();
  const { unreadCount, markRead, markAllRead, remove, removeRead, subscribe } = useNotifications();

  const [filter, setFilter] = useState<Filter>('all');
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const filterRef = useRef(filter);
  filterRef.current = filter;

  const load = useCallback(async (f: Filter) => {
    setLoading(true);
    setError(null);
    try {
      const res = await notificationsApi.history(1, PAGE_SIZE, f === 'unread');
      setItems(res.items);
      setTotal(res.totalCount);
      setPage(1);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('notifications.loadError'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load(filter);
  }, [filter, load]);

  // Live: new notifications appear at the top; changes made elsewhere (bell, other tab) show here too.
  useEffect(() => subscribe((e) => {
    if (e.kind === 'resync') {
      void load(filterRef.current);
      return;
    }
    setItems((list) => {
      const next = apply(list, e);
      if (filterRef.current === 'unread' && (e.kind === 'read' || e.kind === 'readAll')) return next.filter((n) => !n.isRead);
      return next;
    });
    if (e.kind === 'new') setTotal((n) => n + 1);
    if (e.kind === 'removed') setTotal((n) => Math.max(0, n - 1));
  }), [subscribe, load]);

  async function loadMore() {
    setLoadingMore(true);
    try {
      const res = await notificationsApi.history(page + 1, PAGE_SIZE, filter === 'unread');
      setItems((list) => [...list, ...res.items.filter((n) => !list.some((x) => x.id === n.id))]);
      setTotal(res.totalCount);
      setPage(page + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('notifications.loadError'));
    } finally {
      setLoadingMore(false);
    }
  }

  function open(n: NotificationItem) {
    if (!n.isRead) void markRead(n.id);
    const to = notificationLink(n);
    if (to) navigate(to);
  }

  async function onRemoveRead() {
    if (!window.confirm(t('notifications.deleteReadConfirm'))) return;
    await removeRead();
    void load(filter);
  }

  const hasRead = items.some((n) => n.isRead);
  const hasMore = items.length < total;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{t('notifications.title')}</h1>
          <p>{t('notifications.subtitle')}</p>
        </div>
        <div className="notes-actions">
          {unreadCount > 0 && (
            <button className="btn btn-sm" onClick={() => void markAllRead()}>
              <Icon.Check size={16} /> {t('notifications.markAll')}
            </button>
          )}
          {hasRead && filter === 'all' && (
            <button className="btn btn-sm btn-ghost" onClick={() => void onRemoveRead()}>
              {t('notifications.deleteRead')}
            </button>
          )}
        </div>
      </div>

      <div style={{ marginTop: 18 }}><PopupsPrompt /></div>

      <div className="notes-filters" role="tablist" aria-label={t('notifications.title')}>
        <button role="tab" aria-selected={filter === 'all'} className={`notes-filter ${filter === 'all' ? 'active' : ''}`} onClick={() => setFilter('all')}>
          {t('notifications.filterAll')}
        </button>
        <button role="tab" aria-selected={filter === 'unread'} className={`notes-filter ${filter === 'unread' ? 'active' : ''}`} onClick={() => setFilter('unread')}>
          {t('notifications.filterUnread')} {unreadCount > 0 && <span className="notes-filter-count">{unreadCount}</span>}
        </button>
      </div>

      {loading ? (
        <Loading label={t('notifications.loading')} />
      ) : error && items.length === 0 ? (
        <ErrorState message={error} onRetry={() => void load(filter)} />
      ) : (
        <div className="card" style={{ overflow: 'hidden' }}>
          {items.length === 0 ? (
            filter === 'unread'
              ? <Empty icon="✅" title={t('notifications.emptyUnread')}>{t('notifications.emptyUnreadText')}</Empty>
              : <Empty icon="🔔" title={t('notifications.empty')}>{t('notifications.emptyText')}</Empty>
          ) : (
            items.map((n, i) => {
              const link = notificationLink(n);
              return (
                <div key={n.id} className={`note ${n.isRead ? '' : 'unread'}`} style={{ borderTop: i ? '1px solid var(--line)' : undefined }}>
                  <span className={`note-dot ${n.isRead ? 'read' : ''}`} aria-label={n.isRead ? undefined : t('notifications.unread')} />
                  <span className="bell-item-icon" aria-hidden>{NOTIFICATION_EMOJI[n.type] ?? '🔔'}</span>
                  <button type="button" className="note-body" onClick={() => open(n)} disabled={!link && n.isRead}>
                    <strong>{n.title}</strong>
                    <span className="note-msg">{n.message}</span>
                    <span className="small muted">
                      <time dateTime={n.createdAtUtc} title={new Date(n.createdAtUtc).toLocaleString(locale, { dateStyle: 'full', timeStyle: 'short' })}>
                        {timeAgo(n.createdAtUtc, locale)} · {new Date(n.createdAtUtc).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })}
                      </time>
                      {n.senderName ? ` · ${n.senderName}` : ''}
                    </span>
                    {link && <span className="note-open">{t('notifications.open')} <Icon.ArrowRight size={14} /></span>}
                  </button>
                  <div className="note-tools">
                    {!n.isRead && (
                      <button type="button" className="icon-btn" onClick={() => void markRead(n.id)} title={t('notifications.markRead')} aria-label={t('notifications.markRead')}>
                        <Icon.Check size={16} />
                      </button>
                    )}
                    <button type="button" className="icon-btn" onClick={() => void remove(n.id)} title={t('notifications.delete')} aria-label={t('notifications.delete')}>
                      <Icon.X size={16} />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {!loading && hasMore && (
        <div className="notes-more">
          <button className="btn" onClick={() => void loadMore()} disabled={loadingMore}>
            {loadingMore ? t('notifications.loading') : t('notifications.loadMore')}
          </button>
          <span className="small muted">{t('notifications.showing', { shown: items.length, total })}</span>
        </div>
      )}
    </div>
  );
}
