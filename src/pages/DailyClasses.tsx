import { useCallback, useEffect, useState } from 'react';
import { dailyClassesApi, type DailyClass } from '../services/api';
import { Icon } from '../components/Icons';
import { useI18n } from '../i18n';

const OPENS_BEFORE_MS = 5 * 60000;
const WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/**
 * My batches' live classes (a batch can have several). The Join button works (and blinks) from 5 minutes before the start until the end;
 * the rest of the time it is disabled. The server sends the link only while the class is open.
 */
export function DailyClasses({ onCount }: { onCount?: (count: number) => void }) {
  const [items, setItems] = useState<DailyClass[]>([]);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    try {
      const list = await dailyClassesApi.mine();
      setItems(list);
      onCount?.(list.length);
    } catch {
      /* the rest of the page still works */
    }
  }, [onCount]);

  useEffect(() => {
    void load();
    const tick = window.setInterval(() => setNow(Date.now()), 10000);
    const refresh = window.setInterval(() => void load(), 60000);
    return () => { window.clearInterval(tick); window.clearInterval(refresh); };
  }, [load]);

  // The window just opened (or closed) on this device's clock: fetch again to get (or drop) the link.
  const shouldBeOpen = (d: DailyClass) => !!d.nextStartUtc && !!d.nextEndUtc
    && now >= +new Date(d.nextStartUtc) - OPENS_BEFORE_MS && now < +new Date(d.nextEndUtc);
  const stale = items.some((d) => shouldBeOpen(d) !== d.isOpen || (!shouldBeOpen(d) && d.nextEndUtc && now >= +new Date(d.nextEndUtc)));
  useEffect(() => {
    if (stale) void load();
  }, [stale, load]);

  if (items.length === 0) return null;
  return (
    <div className="stack" style={{ gap: 12 }}>
      {items.map((d) => <DailyRow key={d.id} item={d} open={shouldBeOpen(d) && !!d.meetingUrl} />)}
    </div>
  );
}

function DailyRow({ item, open }: { item: DailyClass; open: boolean }) {
  const { t, locale } = useI18n();
  const dayName = (day: string) => {
    // Any date that falls on that weekday, shown in the student's language.
    const ref = new Date(Date.UTC(2024, 0, 1 + WEEK.indexOf(day))); // 1 Jan 2024 was a Monday
    return ref.toLocaleDateString(locale, { weekday: 'short', timeZone: 'UTC' });
  };

  let next = '';
  if (!open && item.nextStartUtc) {
    const s = new Date(item.nextStartUtc);
    const today = new Date().toDateString();
    const tomorrow = new Date(Date.now() + 86400000).toDateString();
    const day = s.toDateString() === today ? t('live.today') : s.toDateString() === tomorrow ? t('live.tomorrow')
      : s.toLocaleDateString(locale, { weekday: 'long' });
    next = t('live.nextClass', { day, time: s.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }) });
  }

  return (
    <article className={`card class-row daily-row ${open ? 'is-open' : ''}`}>
      <div className="class-date daily-clock">
        <Icon.Video size={20} />
      </div>
      <div className="class-info">
        <strong>
          {item.title}{item.title !== item.batchName ? ` · ${item.batchName}` : ''}
          {open && <span className="badge badge-red daily-live">{t('live.liveNow')}</span>}
        </strong>
        <span className="small" style={{ fontWeight: 700, color: 'var(--ink-2)' }}>
          {item.startTime}–{item.endTime} ({t('live.italyTime')}) · {WEEK.filter((w) => item.days.includes(w)).map(dayName).join(', ')}
        </span>
        <span className="muted small">{open ? item.mentorName : next || t('live.joinOpens')}</span>
      </div>
      {open ? (
        <a className="btn btn-danger daily-join" href={item.meetingUrl!} target="_blank" rel="noopener">
          <Icon.Video size={18} /> {t('live.joinNow')}
        </a>
      ) : (
        <button type="button" className="btn btn-primary" disabled title={t('live.joinOpens')}>
          <Icon.Video size={18} /> {t('live.join')}
        </button>
      )}
    </article>
  );
}
