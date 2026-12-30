import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from './api';
import { useFinancialRefresh } from './useFinancialRefresh';
import { readVendorHistory, writeVendorHistory, vendorHistoryKey, rememberVendor, removeVendor } from './vendorHistory';

export function useVendorHistory({ directory = false } = {}) {
  const { user, loading } = useAuth();
  // Booking mutations never create or remove vendor directory records.
  const revision = useFinancialRefresh({ ignoreSource: 'bookings' });
  const key = !loading ? vendorHistoryKey(user) : null;
  const [snapshot, setSnapshot] = useState(() => ({ key, entries: key ? readVendorHistory(key) : [], registered: [] }));
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    const refresh = () => {
      const entries = readVendorHistory(key);
      // Storage reads return new arrays. Preserve an identical snapshot so a
      // cached table does not render every row/menu a second time on mount.
      setSnapshot((current) => current.key === key && JSON.stringify(current.entries) === JSON.stringify(entries)
        ? current : { key, entries, registered: current.key === key ? current.registered : [] });
    };
    refresh();
    const changed = (event) => { if (!event.key || event.key === key) refresh(); };
    window.addEventListener('storage', changed);
    window.addEventListener('velocity:vendors-changed', refresh);
    if (directory) apiFetch('/api/vendors?directory=1', { signal: controller.signal }).then(async (response) => {
      if (!response.ok) return;
      const registered = await response.json();
      if (!controller.signal.aborted) setSnapshot((current) => ({ ...current, registered }));
    }).catch(() => { /* Local names remain available when offline. */ });
    return () => { controller.abort(); window.removeEventListener('storage', changed); window.removeEventListener('velocity:vendors-changed', refresh); };
  }, [key, directory, revision]);
  const update = useCallback((name, transform) => {
    if (!key) return;
    const entries = transform(readVendorHistory(key), name);
    writeVendorHistory(key, entries);
    setSnapshot((current) => ({ ...current, key, entries }));
    window.dispatchEvent(new Event('velocity:vendors-changed'));
  }, [key]);
  return {
    enabled: !!key,
    entries: snapshot.key === key && key ? snapshot.entries : [],
    registered: snapshot.key === key && key ? snapshot.registered : [],
    remember: useCallback((name) => update(name, rememberVendor), [update]),
    remove: useCallback((name) => update(name, removeVendor), [update]),
  };
}
