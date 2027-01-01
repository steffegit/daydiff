import { useState } from 'react';
import type { Locale, ProfileKind } from '../contracts.js';
import { api } from './api.js';

interface Props {
  onReady: (profileId: string, date?: string) => Promise<void>;
  onError: (message: string) => void;
}

const DAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']] as const;

export function Onboarding({ onReady, onError }: Props) {
  const [kind, setKind] = useState<ProfileKind>('work');
  const [name, setName] = useState('My work');
  const [id, setId] = useState('work');
  const [locale, setLocale] = useState<Locale>('en');
  const [timezone, setTimezone] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Bucharest');
  const [workingDays, setWorkingDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [holidays, setHolidays] = useState('');
  const [clientBoundary, setClientBoundary] = useState('');
  const [root, setRoot] = useState('');
  const [exclusions, setExclusions] = useState('');
  const [noDiacritics, setNoDiacritics] = useState(false);
  const [busy, setBusy] = useState(false);

  const create = async (): Promise<void> => {
    if (!name.trim() || !id.trim()) { onError('Profile name and ID are required'); return; }
    setBusy(true);
    try {
      await api('/api/profiles', {
        method: 'POST', body: {
          id: id.trim(), name: name.trim(), kind, locale, timezone, workingDays,
          holidays: holidays.split(',').map((value) => value.trim()).filter(Boolean),
          clientBoundary: clientBoundary.trim() || null,
          authorizedRoots: root.trim() ? [root.trim()] : [],
          exclusions: exclusions.split(',').map((value) => value.trim()).filter(Boolean), noDiacritics,
        },
      });
      await onReady(id.trim());
    } catch (error) { onError(error instanceof Error ? error.message : 'Could not create profile'); }
    finally { setBusy(false); }
  };

  const sample = async (): Promise<void> => {
    setBusy(true);
    try {
      await api('/api/demo/seed', { method: 'POST', body: {} });
      await onReady('work', '2027-01-08');
    } catch (error) { onError(error instanceof Error ? error.message : 'Could not load sample day'); }
    finally { setBusy(false); }
  };

  return (
    <main className="onboarding">
      <div className="onboarding-card">
        <header className="onboarding-head">
          <p className="wordmark">Daydiff</p>
          <p className="step-label">First run · local profile</p>
          <h1>Recover a busy day from evidence you choose.</h1>
          <p>You control what is collected, shared and logged. Daydiff works offline and never submits anything on its own.</p>
        </header>

        <section className="onboarding-options" aria-label="Starting options">
          <button type="button" className="option-card" disabled={busy} onClick={() => { void sample(); }}>
            <strong>Try sample day</strong>
            <span>Synthetic Friday 8 January 2027 with two agent threads, one operations note, one attended workshop and a hidden personal thread.</span>
          </button>
          <div className="option-card is-static">
            <strong>Import notes</strong>
            <span>After creating a profile, paste a note or add offline work directly in the review screen, or import CSV/Markdown from local sources.</span>
          </div>
          <div className="option-card is-static">
            <strong>Connect local sources</strong>
            <span>Discovery checks known app locations for availability only. Every source shows what it would access before you consent.</span>
          </div>
        </section>

        <form className="onboarding-form" onSubmit={(event) => { event.preventDefault(); void create(); }}>
          <fieldset className="kind-picker">
            <legend>Profile type</legend>
            {(['work', 'client', 'personal'] as ProfileKind[]).map((value) => (
              <button key={value} type="button" className={`kind-option ${kind === value ? 'is-active' : ''}`} aria-pressed={kind === value} onClick={() => setKind(value)}>
                {value === 'work' ? 'Work' : value === 'client' ? 'Client' : 'Personal'}
              </button>
            ))}
          </fieldset>
          <div className="onboarding-grid">
            <label>Profile name
              <input value={name} onChange={(event) => { setName(event.target.value); if (id === 'work' || id === 'client' || id === 'personal') setId(event.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'profile'); }} />
            </label>
            <label>Profile ID
              <input value={id} onChange={(event) => setId(event.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ''))} />
            </label>
            <label>Language
              <select value={locale} onChange={(event) => setLocale(event.target.value as Locale)}>
                <option value="en">English</option>
                <option value="ro">Română</option>
              </select>
            </label>
            <label>IANA timezone
              <input value={timezone} onChange={(event) => setTimezone(event.target.value)} />
            </label>
            <label>Client boundary (optional)
              <input placeholder="Only this client appears in client updates" value={clientBoundary} onChange={(event) => setClientBoundary(event.target.value)} />
            </label>
            <label>Approved local root (optional)
              <input placeholder="Defaults to the app working directory" value={root} onChange={(event) => setRoot(event.target.value)} />
            </label>
            <label>Holiday exceptions
              <input placeholder="YYYY-MM-DD, YYYY-MM-DD" value={holidays} onChange={(event) => setHolidays(event.target.value)} />
            </label>
            <label>Pinned exclusion phrases
              <input placeholder="personal, private, holiday" value={exclusions} onChange={(event) => setExclusions(event.target.value)} />
            </label>
          </div>
          <fieldset className="days-picker">
            <legend>Working days</legend>
            {DAYS.map(([value, label]) => (
              <label key={value} className="inline-check">
                <input type="checkbox" checked={workingDays.includes(value)} onChange={(event) => setWorkingDays((current) => event.target.checked ? [...current, value] : current.filter((day) => day !== value))} /> {label}
              </label>
            ))}
          </fieldset>
          <label className="inline-check"><input type="checkbox" checked={noDiacritics} onChange={(event) => setNoDiacritics(event.target.checked)} /> Romanian output without diacritics</label>
          <div className="form-actions">
            <button type="submit" className="primary-button" disabled={busy}>Create profile & open review</button>
            <span className="micro-copy">Review destination: the local loopback screen. No account, key or cloud service is required.</span>
          </div>
        </form>
      </div>
    </main>
  );
}
