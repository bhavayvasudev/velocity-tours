import { useEffect, useState } from 'react';
import { API_URL, apiFetch, authHeaders } from '../lib/api';
import Dialog from './ui/Dialog';
import Button from './ui/Button';

const money = (value) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(value || 0);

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
    title="Review booking deletion" description={impact?.bookingName}
    footer={<><Button variant="outline" disabled={busy} onPress={onClose}>Keep booking</Button>
      <Button disabled={!impact?.canDelete || busy} loading={busy} onPress={remove}>Confirm permanent deletion</Button></>}>
    {error && <p role="alert">{error}</p>}
    {!impact && !error && <p role="status">Loading financial impact…</p>}
    {impact && <div className="space-y-4">
      <dl className="space-y-2">
        {[
          ['Booking value', impact.bookingValue], ['Associated vendor cost', impact.vendorCost],
          ['Customer payments received', impact.customerPaymentsReceived], ['Vendor payments made', impact.vendorPaymentsMade],
          ['Customer outstanding for this booking', impact.customerOutstanding], ['Vendor outstanding for this booking', impact.vendorOutstanding],
          ['Output GST included in booking value', impact.outputGst], ['Recorded input GST', impact.inputGst],
          ['Booking profit contribution', impact.profit],
        ].map(([label, value]) => <div key={label} className="flex justify-between gap-4 text-sm"><dt>{label}</dt><dd>{money(value)}</dd></div>)}
      </dl>
      {impact.costs.length > 0 && <div><p className="font-semibold text-sm">Associated costs</p>
        <ul className="space-y-1 text-sm">{impact.costs.map((cost) => <li key={cost.id}>
          {cost.vendorName}: {money(cost.amount)} · {cost.source === 'booking-generated' ? 'Booking cost' : 'Requires ownership review'}
        </li>)}</ul></div>}
      {impact.canDelete ? <p className="text-sm">{impact.action} This cannot be undone.</p> :
        <div role="alert" className="space-y-2 text-sm"><p className="font-semibold">Deletion blocked</p>
          {impact.blockers.map((reason) => <p key={reason}>{reason}</p>)}
          <p>Keep the booking and arrange a confirmed cancellation, reversal or refund with your accountant. This app does not yet record that workflow.</p>
        </div>}
    </div>}
  </Dialog>;
}
