import { useState, type FormEvent } from 'react';
import { useAuth } from '../hooks/useAuth';
import { authApi } from '../services/api';
import { Icon } from '../components/Icons';
import { PopupsPrompt } from '../components/PopupsPrompt';
import { PhoneInput } from '../components/PhoneInput';
import { useI18n } from '../i18n';
import { LanguageSelect } from '../i18n/LanguagePicker';
import './pages.css';
import './profile.css';

/** The student's own account: details, language, pop-ups and changing the password. */
export function ProfilePage() {
  const { user, updateUser } = useAuth();
  const { t } = useI18n();

  const initials = (user?.fullName || user?.email || '?').split(' ').map((p) => p[0]).join('').slice(0, 2).toUpperCase();

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{t('profile.title')}</h1>
          <p>{t('profile.subtitle')}</p>
        </div>
      </div>

      <div className="profile-grid">
        <section className="card profile-card">
          <div className="profile-id">
            <div className="avatar profile-avatar">{initials}</div>
            <div>
              <strong>{user?.fullName || t('common.student')}</strong>
              <span>{user?.email}</span>
            </div>
          </div>
          <dl className="profile-dl">
            <div><dt>{t('profile.name')}</dt><dd>{user?.fullName}</dd></div>
            <div><dt>{t('profile.email')}</dt><dd>{user?.email}</dd></div>
          </dl>
          <p className="small muted">{t('profile.detailsHint')}</p>

          <PhoneRow />

          <div className="profile-row">
            <span className="profile-label">{t('profile.language')}</span>
            <LanguageSelect />
          </div>

          <div className="profile-popups">
            <span className="profile-label">{t('profile.popups')}</span>
            <PopupsPrompt />
          </div>
        </section>

        <ChangePasswordCard onChanged={() => updateUser({ mustChangePassword: false })} />
      </div>
    </div>
  );
}

/** The student's mobile / WhatsApp number: country code first, then the number. */
function PhoneRow() {
  const { user, updateUser } = useAuth();
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(user?.phoneNumber ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!user) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await authApi.updateProfile(user.firstName, user.lastName, value.trim() || null);
      updateUser({ phoneNumber: updated.phoneNumber ?? null });
      setEditing(false);
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('login.error'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="profile-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
      <span className="profile-label">{t('profile.phone')}</span>
      {saved && !editing && <div className="alert alert-success" role="status">{t('profile.phoneSaved')}</div>}
      {!editing ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <span className={user?.phoneNumber ? '' : 'muted'}>{user?.phoneNumber || t('profile.phoneNone')}</span>
          <button type="button" className="btn btn-sm" onClick={() => { setValue(user?.phoneNumber ?? ''); setSaved(false); setEditing(true); }}>
            {user?.phoneNumber ? t('profile.editPhone') : t('profile.addPhone')}
          </button>
        </div>
      ) : (
        <form onSubmit={save} className="stack">
          {error && <div className="alert alert-error" role="alert">{error}</div>}
          <PhoneInput id="pf-phone" value={value} onChange={setValue} required codeLabel={t('login.countryCode')} />
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-primary btn-sm" disabled={busy || !value.trim()}>{t('profile.savePhone')}</button>
            <button type="button" className="btn btn-sm" onClick={() => { setEditing(false); setError(null); }} disabled={busy}>{t('profile.cancel')}</button>
          </div>
        </form>
      )}
    </div>
  );
}

function ChangePasswordCard({ onChanged }: { onChanged: () => void }) {
  const { t } = useI18n();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setDone(false);
    if (next !== repeat) {
      setError(t('login.pwMismatch'));
      return;
    }
    setBusy(true);
    try {
      await authApi.changePassword(current, next);
      setCurrent('');
      setNext('');
      setRepeat('');
      setDone(true);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('login.error'));
    } finally {
      setBusy(false);
    }
  }

  const type = show ? 'text' : 'password';

  return (
    <section className="card profile-card">
      <h2 className="profile-h2"><Icon.Lock size={18} /> {t('profile.changePassword')}</h2>
      <p className="small muted" style={{ marginBottom: 16 }}>{t('profile.changePasswordHint')}</p>

      {done && <div className="alert alert-success" role="status">{t('profile.passwordChanged')}</div>}
      {error && <div className="alert alert-error" role="alert">{error}</div>}

      <form onSubmit={submit} className="stack">
        <div className="field">
          <label htmlFor="pf-current">{t('profile.currentPassword')}</label>
          <input id="pf-current" className="input" type={type} value={current} onChange={(e) => setCurrent(e.target.value)} required autoComplete="current-password" />
        </div>
        <div className="field">
          <label htmlFor="pf-new">{t('login.newPassword')}</label>
          <div className="password-wrap">
            <input id="pf-new" className="input" type={type} value={next} onChange={(e) => setNext(e.target.value)} required minLength={8} autoComplete="new-password" placeholder={t('login.pwRule')} />
            <button type="button" className="password-toggle" onClick={() => setShow((v) => !v)} aria-label={show ? t('login.hidePassword') : t('login.showPassword')}>
              <Icon.Eye size={18} />
            </button>
          </div>
        </div>
        <div className="field">
          <label htmlFor="pf-repeat">{t('login.repeatPassword')}</label>
          <input id="pf-repeat" className="input" type={type} value={repeat} onChange={(e) => setRepeat(e.target.value)} required minLength={8} autoComplete="new-password" />
        </div>
        <button className="btn btn-primary" disabled={busy || !current || !next || !repeat}>
          {busy ? t('login.savingPw') : t('profile.savePassword')}
        </button>
      </form>
    </section>
  );
}
