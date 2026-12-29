import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useGstFilings } from '../lib/useGstFilings';
import Button from './ui/Button';
import Select from './ui/Select';
import { TextInput } from './ui/Field';

const formatDate = (value) => new Date(`${value}T00:00:00+05:30`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });

function FilingConfiguration({ settings, states, save, busy }) {
  const [draft, setDraft] = useState(settings);
  return <details className="form-section">
    <summary>Filing configuration</summary>
    <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); save(draft); }}>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Select label="Filing frequency" value={draft.frequency} options={[{ value: 'monthly', label: 'Monthly' }, { value: 'quarterly', label: 'Quarterly (QRMP)' }]}
          onChange={(frequency) => setDraft({ ...draft, frequency })} />
        <Select label="Registered state / UT" value={draft.stateCode} options={Object.entries(states).map(([value, label]) => ({ value, label }))}
          onChange={(stateCode) => setDraft({ ...draft, stateCode })} />
        <TextInput label="First tracked period" type="month" required value={draft.startPeriod} onChange={(event) => setDraft({ ...draft, startPeriod: event.target.value })}
          hint="Use the first month of a quarter for QRMP." />
      </div>
      <p className="text-xs text-[var(--color-text-muted)]">Only periods from this date are tracked. Existing filing confirmations are retained when configuration changes.</p>
      <Button type="submit" variant="outline" loading={busy}>Save filing configuration</Button>
    </form>
  </details>;
}

function DeadlineOverride({ row, settings, save, busy }) {
  const [date, setDate] = useState(row.dueDate);
  return <details className="filing-override"><summary>Deadline override</summary>
    <form onSubmit={(event) => { event.preventDefault(); save({ ...settings, overrides: { ...settings.overrides, [row.key]: date } }); }}>
      <TextInput label={`${row.returnType} extended due date`} type="date" required value={date} onChange={(event) => setDate(event.target.value)} />
      <Button type="submit" variant="outline" size="sm" disabled={busy}>Apply</Button>
      {row.overridden && <Button variant="ghost" size="sm" disabled={busy} onPress={() => {
        const overrides = { ...settings.overrides }; delete overrides[row.key]; save({ ...settings, overrides });
      }}>Reset to standard date</Button>}
    </form>
  </details>;
}

export default function GstFilings({ compact = false }) {
  const { user } = useAuth();
  const { filings, settings, states, error, busy, retry, setFiled, saveSettings } = useGstFilings();
  if (error && !settings) return <p className="text-xs text-[var(--color-text-muted)]" role="status">{error} <button className="text-link" onClick={retry}>Retry</button></p>;
  if (!settings) return compact ? null : <p role="status" className="text-sm text-[var(--color-text-muted)]">Loading filing deadlines…</p>;
  const rows = compact ? filings.filter((row) => row.alert) : filings;
  if (compact && !rows.length) return null;
  return <section aria-label={compact ? 'GST filing reminders' : 'GST filing deadlines'} className={compact ? 'gst-filing-alerts' : 'gst-filing-section'}>
    {!compact && <div className="app-section-header"><div><h2 className="font-semibold">Filing deadlines</h2><p className="text-xs text-[var(--color-text-muted)]">{settings.frequency === 'quarterly' ? 'Quarterly QRMP' : 'Monthly'} · {states[settings.stateCode]} · Dates in Asia/Kolkata</p></div></div>}
    {error && <p role="alert" className="text-sm text-[var(--color-danger)]">{error} <button onClick={retry}>Retry</button></p>}
    <div className={compact ? 'gst-filing-alerts-list' : 'gst-filing-grid'}>
      {rows.map((row) => <article key={row.key} className={`gst-filing-card ${row.alert ? `filing-${row.tone}` : ''}`}>
        <div><p className="font-semibold text-sm">{compact ? <Link to="/app/gst">{row.message}</Link> : row.returnType}</p>
          <p className="text-xs text-[var(--color-text-muted)]">{row.periodLabel} · Due {formatDate(row.dueDate)}{row.overridden ? ' (override)' : ''}</p>
          {!compact && <p className="text-xs mt-1">{row.filedAt ? `Filed · ${new Date(row.filedAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}` : `${row.status === 'overdue' ? 'Overdue' : 'Unfiled'} · ${row.daysRemaining < 0 ? `${Math.abs(row.daysRemaining)} days overdue` : row.daysRemaining === 0 ? 'Due today' : row.daysRemaining === 1 ? 'Due tomorrow' : `${row.daysRemaining} days remaining`}`}</p>}
        </div>
        <Button size="sm" variant="outline" disabled={busy} onPress={() => setFiled(row, !row.filedAt)}>{row.filedAt ? 'Mark as Pending' : 'Mark as Filed'}</Button>
        {!compact && user?.role === 'admin' && <DeadlineOverride key={`${row.key}:${row.dueDate}`} row={row} settings={settings} save={saveSettings} busy={busy} />}
      </article>)}
    </div>
    {!rows.length && <p className="text-sm text-[var(--color-text-muted)]">No tracked reporting periods yet.</p>}
    {!compact && user?.role === 'admin' && <FilingConfiguration key={`${settings.frequency}:${settings.stateCode}:${settings.startPeriod}`} settings={settings} states={states} save={saveSettings} busy={busy} />}
  </section>;
}
