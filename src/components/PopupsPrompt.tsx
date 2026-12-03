import { useState } from 'react';
import { useNotifications } from '../hooks/useNotifications';
import { useI18n } from '../i18n';
import { notificationsApi } from '../services/api';
import { Icon } from './Icons';

/**
 * Turn system pop-ups on / off for this computer.
 * compact (bell dropdown): only shown while pop-ups are off or blocked.
 * full (notification centre): always shows the current state.
 */
export function PopupsPrompt({ compact = false }: { compact?: boolean }) {
  const { pushState, pushProblem, turnOnPopups, turnOffPopups } = useNotifications();
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [test, setTest] = useState<{ ok: boolean; text: string } | null>(null);

  if (compact && (pushState === 'on' || pushState === 'unsupported')) return null;

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  }

  if (pushState === 'unsupported') {
    return <div className="popups popups-muted"><Icon.Bell size={16} /> <span>{t('notifications.popupsUnsupported')}</span></div>;
  }

  if (pushState === 'denied') {
    return (
      <div className={`popups popups-warn ${compact ? 'compact' : ''}`}>
        <Icon.Lock size={16} />
        <span><strong>{t('notifications.popupsBlockedTitle')}</strong> {t('notifications.popupsBlocked')}</span>
      </div>
    );
  }

  if (pushState === 'on') {
    async function sendTest() {
      setTest({ ok: true, text: t('notifications.popupsTestSending') });
      try {
        const r = await notificationsApi.pushTest();
        setTest(r.sent > 0 ? { ok: true, text: t('notifications.popupsTestSent') } : { ok: false, text: r.problems.join(' ') });
      } catch (e) {
        setTest({ ok: false, text: e instanceof Error ? e.message : String(e) });
      }
    }

    return (
      <>
        <div className="popups popups-on">
          <Icon.Check size={16} />
          <span>{t('notifications.popupsEnabled')}</span>
          {!compact && !pushProblem && (
            <button type="button" className="link-btn" disabled={busy} onClick={() => void run(sendTest)}>{t('notifications.popupsTest')}</button>
          )}
          <button type="button" className="link-btn" disabled={busy} onClick={() => void run(turnOffPopups)}>{t('notifications.popupsTurnOff')}</button>
        </div>
        {!compact && pushProblem && (
          <div className="popups popups-warn">
            <Icon.Bell size={16} />
            <span><strong>{t('notifications.popupsBackgroundProblem')}</strong> {pushProblem}</span>
            <button type="button" className="link-btn" disabled={busy} onClick={() => void run(turnOnPopups)}>{t('notifications.popupsRetry')}</button>
          </div>
        )}
        {!compact && test && <div className={`popups ${test.ok ? 'popups-muted' : 'popups-warn'}`}><span>{test.text}</span></div>}
      </>
    );
  }

  return (
    <div className={`popups ${compact ? 'compact' : ''}`}>
      <span className="popups-icon" aria-hidden>🔔</span>
      <span className="popups-text">
        <strong>{t('notifications.popupsTitle')}</strong>
        <span>{t('notifications.popupsText')}</span>
      </span>
      <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => void run(turnOnPopups)}>
        {busy ? t('notifications.popupsWorking') : t('notifications.popupsTurnOn')}
      </button>
    </div>
  );
}
