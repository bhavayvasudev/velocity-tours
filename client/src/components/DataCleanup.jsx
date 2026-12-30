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
  const [deletion, setDeletion] = useState(null);
  const [page, setPage] = useState(0);
  const rows = (category === 'issues' ? report?.issues : report?.records.filter((r) => r.type === category)) || [];
  const filtered = rows.filter((r) => `${r.label} ${r.id} ${r.issues.join(' ')}`.toLowerCase().includes(search.toLowerCase()));
  const visible = filtered.slice(page * 25, page * 25 + 25);
  const selectedRecords = report?.records.filter((r) => selected.has(r.key)) || [];
  const orphanCount = report?.summary.confirmedOrphanCount || 0;
  const changeSelection = (next) => setSelected(next);
  const confirmDeletion = (records, allOrphans = false) => {
    setError('');
    setDeletion({ selection: records.map(({ type, id }) => ({ type, id })), allOrphans,
      count: new Set(records.map((r) => r.id)).size });
  };

  const scan = async () => {
    setBusy('scan'); setError(''); setSelected(new Set());
    try { setReport(await request('scan')); setPage(0); }
    catch (err) { setError(err.message); }
    finally { setBusy(''); }
  };
  const download = async () => {
    setBusy('backup'); setError('');
    try {
      const data = await request('backup', { selection: selectedRecords.map(({ type, id }) => ({ type, id })) });
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url; link.download = `velocity-cleanup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      notify('Backup downloaded.', 'success');
    } catch (err) { setError(err.message); }
    finally { setBusy(''); }
  };
  const clean = async () => {
    if (!deletion) return;
    setBusy('clean'); setError('');
    try {
      const result = await request('execute', deletion.allOrphans ? { allOrphans: true, confirmed: true }
        : { selection: deletion.selection, confirmed: true });
      setDeletion(null); setSelected(new Set());
      notify(result.message, 'success');
      setReport(result.report); setPage(0);
    } catch (err) { setError(err.message); setDeletion(null); }
    finally { setBusy(''); }
  };
  const recalculate = async () => {
    setBusy('recalculate'); setError('');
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
      <p>Delete confirmed orphan records. Existing bookings, linked expenses and independent expenses are protected. A backup download is optional.</p>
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
        {['customer-payments', 'vendor-payments'].includes(category) && <p>Payments share their booking or expense record. Deleting an orphan vendor payment also removes its orphan expense.</p>}
        <div className="cleanup-actions">
          <Button variant="danger" size="sm" disabled={!!busy || !orphanCount} onPress={() => confirmDeletion(report.records.filter((r) => r.canDelete), true)}>Delete all confirmed orphans</Button>
          <Button variant="ghost" size="sm" disabled={!!busy || !visible.some((r) => r.canDelete)} onPress={() => changeSelection(new Set([...selected, ...visible.filter((r) => r.canDelete).map((r) => r.key)]))}>Select this page</Button>
          <Button variant="ghost" size="sm" disabled={!!busy || !selected.size} onPress={() => changeSelection(new Set())}>Clear selection</Button>
        </div>
        <ul className="cleanup-records" aria-label="Financial records">
          {visible.map((record) => <li key={record.key}>
            <label><input type="checkbox" aria-label={`Select ${record.label}`} checked={selected.has(record.key)} disabled={!!busy || !record.canDelete} onChange={(e) => {
              const next = new Set(selected); if (e.target.checked) next.add(record.key); else next.delete(record.key); changeSelection(next);
            }} /><span><strong>{record.label}</strong><small>{record.type} · {record.id}</small>
              {record.issues.map((issue) => <small key={issue}>{issue}</small>)}
              {!record.canDelete && <small>Cannot delete: {record.deletionReason}</small>}</span><span className="cleanup-amount">{formatMoney(record.amount)}</span></label>
            {record.canDelete && <div className="cleanup-actions cleanup-record-action"><Button variant="danger" size="sm" disabled={!!busy} onPress={() => confirmDeletion([record])}>Delete</Button></div>}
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
          <Button variant="danger" size="sm" disabled={!!busy || !selected.size || selected.size > 500} onPress={() => confirmDeletion(selectedRecords)}>Delete selected records</Button>
        </div>
      </>}
      <Dialog open={!!deletion} onOpenChange={(open) => { if (!busy && !open) setDeletion(null); }} title={deletion?.allOrphans ? 'Delete all confirmed orphans?' : 'Delete orphan records?'} size="sm"
        footer={<><Button variant="outline" disabled={!!busy} onPress={() => setDeletion(null)}>Cancel</Button>
          <Button variant="danger" loading={busy === 'clean'} disabled={!!busy} onPress={clean}>Delete permanently</Button></>}>
        <p>{deletion?.allOrphans ? 'Delete all records still confirmed as orphans when this action runs' : `Delete ${deletion?.count || 0} selected orphan record${deletion?.count === 1 ? '' : 's'} and their associated entries`}? This cannot be undone.</p>
        <p className="mt-3">Orphan status is checked again before deletion. Valid bookings, independent expenses and valid payment allocations are kept.</p>
        <p className="mt-3">Deleting internal records does not reverse actual bank transactions or statutory documents. Allocations for other bookings are kept.</p>
      </Dialog>
    </div>
  </section>;
}
