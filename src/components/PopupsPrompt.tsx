import { useState } from 'react';
import { useNotifications } from '../hooks/useNotifications';
import { useI18n } from '../i18n';
import { Icon } from './Icons';

/**
 * Turn system pop-ups on / off for this computer.
 * compact (bell dropdown): only shown while pop-ups are off or blocked.
 * full (notification centre): always shows the current state.
 */
export function PopupsPrompt({ compact = false }: { compact?: boolean }) {
  const { pushState, turnOnPopups, turnOffPopups } = useNotifications();
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);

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
    return (
      <div className="popups popups-on">
        <Icon.Check size={16} />
        <span>{t('notifications.popupsEnabled')}</span>
        <button type="button" className="link-btn" disabled={busy} onClick={() => void run(turnOffPopups)}>{t('notifications.popupsTurnOff')}</button>
      </div>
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
