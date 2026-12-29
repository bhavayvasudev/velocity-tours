import { useEffect, useState } from 'react';
import { apiFetch } from './api';
import { useAuth } from '../context/AuthContext';
import { useFinancialRefresh } from './useFinancialRefresh';
import { readCachedJson } from './queryCache';

export function useGstFilings() {
  const { user, loading: authLoading } = useAuth();
  const revision = useFinancialRefresh();
  const [snapshot, setSnapshot] = useState(() => ({ account: user?.id || null, filings: [], settings: null, states: {}, ...readCachedJson('/api/gst/filings') }));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [day, setDay] = useState(0);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    // Refresh on the next Indian calendar day, including a tab left open
    // overnight. No polling job or external notification service is needed.
    const now = Date.now();
    const nextDay = (Math.floor((now + 19800000) / 86400000) + 1) * 86400000 - 19800000;
    const timer = setTimeout(() => setDay((value) => value + 1), nextDay - now + 50);
    return () => clearTimeout(timer);
  }, [day]);
  useEffect(() => {
    if (!user?.id || authLoading) return;
    const controller = new AbortController();
    apiFetch('/api/gst/filings', { signal: controller.signal }).then(async (response) => {
      if (!response.ok) throw new Error('GST filing reminders could not be loaded.');
      const data = await response.json();
      if (!controller.signal.aborted) { setSnapshot({ ...data, account: user.id }); setError(''); }
    }).catch((failure) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [user?.id, authLoading, revision, day, retry]);
  const mutate = async (path, body) => {
    if (busy) return false;
    setBusy(true);
    try {
      const response = await apiFetch(`/api/gst/${path}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Filing information could not be saved.');
      setError('');
      return true;
    } catch (failure) { setError(failure.message); return false; }
    finally { setBusy(false); }
  };
  const current = !authLoading && snapshot.account === user?.id;
  return { filings: current ? snapshot.filings : [], settings: current ? snapshot.settings : null, states: current ? snapshot.states : {},
    error, busy, retry: () => setRetry((value) => value + 1),
    setFiled: (row, filed) => mutate(`filings/${row.returnType}/${row.period}`, { filed }),
    saveSettings: (settings) => mutate('settings', settings) };
}
