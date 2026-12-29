import { useEffect, useState } from 'react';

// Revalidate mounted data in the background; do not remount forms or filters.
export function useFinancialRefresh() {
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const refresh = () => setRevision((value) => value + 1);
    window.addEventListener('velocity:query-refresh', refresh);
    return () => window.removeEventListener('velocity:query-refresh', refresh);
  }, []);
  return revision;
}
