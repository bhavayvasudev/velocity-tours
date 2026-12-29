import { Link } from 'react-router-dom';
import { useGstFilings } from '../lib/useGstFilings';
import Button from './ui/DeferredButton';

// Dashboard reminders need no filing configuration, select or input controls.
export default function GstFilingReminders() {
  const { filings, settings, error, busy, retry, setFiled } = useGstFilings();
  if (error && !settings) return <p className="text-xs text-[var(--color-text-muted)]" role="status">{error} <button className="text-link" onClick={retry}>Retry</button></p>;
  if (!settings) return null;
  const rows = filings.filter((row) => row.alert);
  if (!rows.length) return null;
  return <section aria-label="GST filing reminders" className="gst-filing-alerts">
    {error && <p role="alert" className="text-sm text-[var(--color-danger)]">{error} <button onClick={retry}>Retry</button></p>}
    <div className="gst-filing-alerts-list">{rows.map((row) => <article key={row.key} className={`gst-filing-card filing-${row.tone}`}>
      <div><p className="font-semibold text-sm"><Link to="/app/gst">{row.message}</Link></p>
        <p className="text-xs text-[var(--color-text-muted)]">{row.periodLabel} · Due {new Date(`${row.dueDate}T00:00:00+05:30`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })}{row.overridden ? ' (override)' : ''}</p>
      </div>
      <Button size="sm" variant="outline" disabled={busy} onPress={() => setFiled(row, !row.filedAt)}>{row.filedAt ? 'Mark as Pending' : 'Mark as Filed'}</Button>
    </article>)}</div>
  </section>;
}
