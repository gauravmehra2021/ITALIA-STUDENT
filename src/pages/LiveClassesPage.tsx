import { useState } from 'react';
import { Empty } from '../components/ui';
import { useI18n } from '../i18n';
import { DailyClasses } from './DailyClasses';
import './pages.css';

/** Live classes: the daily class of each of my batches (days + time, set once by the team). */
export function LiveClassesPage() {
  const { t } = useI18n();
  // null = still loading
  const [count, setCount] = useState<number | null>(null);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{t('live.title')}</h1>
          <p>{t('live.subtitle')}</p>
        </div>
      </div>

      <div className="alert alert-info">
        {t('live.tips')}
      </div>

      <DailyClasses onCount={setCount} />

      {count === 0 && (
        <div className="card">
          <Empty icon="🗓️" title={t('live.none')}>
            <span>{t('live.noneEnrolled')}</span>
          </Empty>
        </div>
      )}
    </div>
  );
}
