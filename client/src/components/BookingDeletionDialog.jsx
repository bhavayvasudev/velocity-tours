import { useRef, useState } from 'react';
import { API_URL, apiFetch } from '../lib/api';
import Dialog from './ui/Dialog';
import Button from './ui/Button';

export default function BookingDeletionDialog({ bookingId, onClose, onDeleted, refreshSource }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);

  const remove = async () => {
    if (submitting.current || !bookingId) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch(`${API_URL}/api/bookings/${bookingId}`, {
        method: 'DELETE', refreshSource,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Booking could not be deleted.');
      onDeleted(bookingId);
    } catch (err) { setError(err.message); }
    finally { submitting.current = false; setBusy(false); }
  };

  return <Dialog open={Boolean(bookingId)} onOpenChange={(open) => { if (!open && !busy) onClose(); }}
    title="Delete booking?" size="sm"
    footer={<><Button variant="outline" disabled={busy} onPress={onClose}>Cancel</Button>
      <Button variant="danger" disabled={busy} loading={busy} onPress={remove}>Delete</Button></>}>
    {error && <p role="alert">{error}</p>}
    <p className="text-sm">This will permanently delete this booking and its associated financial entries from Velocity Tours.</p>
  </Dialog>;
}
