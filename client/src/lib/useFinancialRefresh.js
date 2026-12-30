import { useEffect, useState } from 'react';

// Revalidate mounted data in the background; do not remount forms or filters.
export function useFinancialRefresh({ ignoreSource } = {}) {
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const refresh = (event) => {
      // The mutation owner already applies the database-confirmed response.
      // Other surfaces and remote-tab changes still revalidate automatically.
      if (ignoreSource && event.detail?.source === ignoreSource) return;
      setRevision((value) => value + 1);
    };
    window.addEventListener('velocity:query-refresh', refresh);
    return () => window.removeEventListener('velocity:query-refresh', refresh);
  }, [ignoreSource]);
  return revision;
}
