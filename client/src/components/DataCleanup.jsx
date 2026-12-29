import { useState } from 'react';
import { API_URL, apiFetch } from '../lib/api';
import { formatMoney } from '../lib/money';
import { useNotice } from './ui/NoticeProvider';
import Button from './ui/Button';
import Dialog from './ui/Dialog';

const categories = [
  ['issues', 'Detected issues'], ['bookings', 'Bookings'], ['vendor-expenses', 'Vendor expenses'],
  ['customer-payments', 'Customer payments'], ['vendor-payments', 'Vendor payments'],
  ['general-expenses', 'General expenses'], ['cashentries', 'Cash payments'],
];

async function request(path, body) {
  const response = await apiFetch(`${API_URL}/api/data-cleanup/${path}`, body === undefined ? { fresh: true } : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || 'Data cleanup could not be completed.');
  return data;
}

export default function DataCleanup() {
  const notify = useNotice();
  const [report, setReport] = useState(null);
  const [selected, setSelected] = useState(new Set());
  const [category, setCategory] = useState('issues');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [backup, setBackup] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [page, setPage] = useState(0);
  const rows = (category === 'issues' ? report?.issues : report?.records.filter((r) => r.type === category)) || [];
  const filtered = rows.filter((r) => `${r.label} ${r.id} ${r.issues.join(' ')}`.toLowerCase().includes(search.toLowerCase()));
  const visible = filtered.slice(page * 25, page * 25 + 25);
  const selectedRecords = report?.records.filter((r) => selected.has(r.key)) || [];
  const changeSelection = (next) => { setSelected(next); setBackup(null); };

  const scan = async () => {
    setBusy('scan'); setError(''); setBackup(null); setSelected(new Set());
    try { setReport(await request('scan')); setPage(0); }
    catch (err) { setError(err.message); }
    finally { setBusy(''); }
  };
  const download = async () => {
    setBusy('backup'); setError(''); setBackup(null);
    try {
      const data = await request('backup', { selection: selectedRecords.map(({ type, id }) => ({ type, id })) });
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url; link.download = `velocity-cleanup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setBackup(data);
    } catch (err) { setError(err.message); }
    finally { setBusy(''); }
  };
  const clean = async () => {
    if (!backup) return;
    setBusy('clean'); setError('');
    try {
      const result = await request('execute', { backupToken: backup.backupToken, confirmed: true });
      setConfirming(false); setBackup(null); setSelected(new Set());
      notify(result.message, 'success');
      setReport(await request('scan')); setPage(0);
    } catch (err) { setError(err.message); setBackup(null); setConfirming(false); }
    finally { setBusy(''); }
  };
  const recalculate = async () => {
    setBusy('recalculate'); setError(''); setBackup(null);
    try {
      const result = await request('recalculate', {});
      notify(`Financial totals refreshed. ${result.updatedRecords} derived records updated.`, 'success');
      setReport(await request('scan')); setSelected(new Set()); setPage(0);
    } catch (err) { setError(err.message); }
    finally { setBusy(''); }
  };

  return <section className="settings-section" aria-labelledby="cleanup-heading">
    <h2 id="cleanup-heading">Data Cleanup</h2>
    <div className="cleanup-content" aria-busy={!!busy}>
      <p>Review incorrect or obsolete records. Standalone expenses are kept unless you select them.</p>
      <div className="cleanup-actions">
        <Button variant="outline" size="sm" loading={busy === 'scan'} disabled={!!busy} onPress={scan}>Scan for issues</Button>
        <Button variant="outline" size="sm" loading={busy === 'recalculate'} disabled={!!busy} onPress={recalculate}>Recalculate totals</Button>
      </div>
      {error && <p role="alert" className="cleanup-error">{error}</p>}
      {report && <>
        <p role="status">{report.summary.affectedRecordCount} affected records · {report.summary.confirmedOrphanCount} confirmed orphaned records</p>
        <p>Orphan vendor costs: {formatMoney(report.summary.orphanVendorCost)} · Input GST: {formatMoney(report.summary.orphanInputGst)} · Vendor outstanding: {formatMoney(report.summary.orphanVendorOutstanding)}</p>
        <p>Possible profit understatement: {formatMoney(report.summary.possibleProfitUnderstatement)}. Duplicate and test candidates require review.</p>
        <div className="cleanup-filters">
          <label>Show records<select value={category} disabled={!!busy} onChange={(e) => { setCategory(e.target.value); setPage(0); }}>
            {categories.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          <label>Find a record<input type="search" value={search} placeholder="Name or record ID" onChange={(e) => { setSearch(e.target.value); setPage(0); }} /></label>
        </div>
        {['customer-payments', 'vendor-payments'].includes(category) && <p>Payments are recorded on bookings and vendor expenses. Removing a payment clears its recorded amount and payment details while keeping the booking or expense.</p>}
        <div className="cleanup-actions">
          <Button variant="ghost" size="sm" disabled={!!busy} onPress={() => changeSelection(new Set([...selected, ...report.issues.filter((r) => r.confirmedOrphan).map((r) => r.key)]))}>Select all confirmed orphans</Button>
          <Button variant="ghost" size="sm" disabled={!!busy || !visible.length} onPress={() => changeSelection(new Set([...selected, ...visible.map((r) => r.key)]))}>Select this page</Button>
          <Button variant="ghost" size="sm" disabled={!!busy || !selected.size} onPress={() => changeSelection(new Set())}>Clear selection</Button>
        </div>
        <ul className="cleanup-records" aria-label="Financial records">
          {visible.map((record) => <li key={record.key}>
            <label><input type="checkbox" checked={selected.has(record.key)} disabled={!!busy} onChange={(e) => {
              const next = new Set(selected); if (e.target.checked) next.add(record.key); else next.delete(record.key); changeSelection(next);
            }} /><span><strong>{record.label}</strong><small>{record.type} · {record.id}</small>
              {record.issues.map((issue) => <small key={issue}>{issue}</small>)}</span><span className="cleanup-amount">{formatMoney(record.amount)}</span></label>
          </li>)}
          {!visible.length && <li className="cleanup-empty">{category === 'issues' ? 'No issues found in this view.' : 'No records found.'}</li>}
        </ul>
        {filtered.length > 25 && <div className="cleanup-actions">
          <Button variant="ghost" size="sm" disabled={!page || !!busy} onPress={() => setPage(page - 1)}>Previous</Button>
          <span>Page {page + 1} of {Math.ceil(filtered.length / 25)}</span>
          <Button variant="ghost" size="sm" disabled={(page + 1) * 25 >= filtered.length || !!busy} onPress={() => setPage(page + 1)}>Next</Button>
        </div>}
        <p>{selected.size} selected{selected.size > 500 ? ' · Select at most 500 records per cleanup.' : ''}</p>
        <div className="cleanup-actions">
          <Button variant="outline" size="sm" disabled={!!busy || !selected.size || selected.size > 500} loading={busy === 'backup'} onPress={download}>Download backup</Button>
          <Button variant="danger" size="sm" disabled={!!busy || !backup || !selected.size} onPress={() => setConfirming(true)}>Clean selected records</Button>
        </div>
        {backup && <p>Backup downloaded for {backup.operations.length} affected records, including associated entries. Confirm cleanup within 30 minutes.</p>}
      </>}
      <Dialog open={confirming} onOpenChange={(open) => { if (!busy) setConfirming(open); }} title="Clean selected records?" size="sm"
        footer={<><Button variant="outline" disabled={!!busy} onPress={() => setConfirming(false)}>Cancel</Button>
          <Button variant="danger" loading={busy === 'clean'} disabled={!!busy} onPress={clean}>Delete permanently</Button></>}>
        <p>Permanently clean {backup?.operations.length || 0} internal records, including the associated entries listed in your backup? This cannot be undone.</p>
        <p className="mt-3">Deleting internal records does not reverse actual bank transactions or statutory documents. Allocations for other bookings are kept.</p>
      </Dialog>
    </div>
  </section>;
}
