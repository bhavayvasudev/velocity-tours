import { useEffect, useState } from 'react';
import { API_URL, apiFetch, authHeaders } from '../lib/api';
import Dialog from './ui/Dialog';
import Button from './ui/Button';

export default function BookingDeletionDialog({ bookingId, onClose, onDeleted }) {
  const [impact, setImpact] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!bookingId) return;
    const controller = new AbortController();
    const load = async () => {
      setImpact(null);
      setError('');
      try {
        const res = await apiFetch(`${API_URL}/api/bookings/${bookingId}/deletion-impact`, { signal: controller.signal });
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || 'Financial impact could not be loaded.');
        if (!controller.signal.aborted) setImpact(data);
      } catch (err) { if (!controller.signal.aborted) setError(err.message); }
    };
    load();
    return () => controller.abort();
  }, [bookingId]);

  const remove = async () => {
    if (busy || !impact?.canDelete) return;
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch(`${API_URL}/api/bookings/${bookingId}`, {
        method: 'DELETE', headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ confirmationToken: impact.confirmationToken }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.impact) setImpact(data.impact);
        else setImpact(null);
        throw new Error(data.message || 'Booking could not be deleted.');
      }
      onDeleted(bookingId);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };

  return <Dialog open={Boolean(bookingId)} onOpenChange={(open) => { if (!open && !busy) onClose(); }}
    title="Delete booking?" size="sm"
    footer={<><Button variant="outline" disabled={busy} onPress={onClose}>Cancel</Button>
      <Button variant="danger" disabled={!impact?.canDelete || busy} loading={busy} onPress={remove}>Delete Booking</Button></>}>
    {error && <p role="alert">{error}</p>}
    {!impact && !error && <p role="status">Loading financial impact…</p>}
    <p className="text-sm">This will permanently delete this booking and its associated financial entries from Velocity Tours.</p>
    {impact?.hasPaymentsOrDocuments && <p className="text-sm mt-3 text-[var(--color-text-muted)]">Deleting internal records does not reverse actual bank transactions or statutory documents.</p>}
  </Dialog>;
}
