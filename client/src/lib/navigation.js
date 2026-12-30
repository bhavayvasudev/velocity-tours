import { apiFetch } from './api.js';
import { overviewUrl } from './dashboardData.js';
import { prefetchPrimaryRoute, routeName, loadPrimaryRoute } from './routeModules.js';
import { hasPendingQueries } from './queryCache.js';
import { loadReportCharts } from './reportChartModules.js';
import { afterPaint } from './afterPaint.js';

// Exact existing GET keys, in the same private 15-second cache as page reads.
// Full ledgers are fetched on user intent only, never speculatively at startup.
export function routeDataUrls(path) {
  switch (routeName(path)) {
    case 'overview': return [overviewUrl(), '/api/cash/summary', '/api/gst/filings'];
    case 'bookings': return ['/api/bookings?page=1&limit=10'];
    case 'payments': return ['/api/bookings'];
    case 'customers': return ['/api/customers'];
    case 'vendors': return ['/api/vendors'];
    case 'expenses': return ['/api/expenses', '/api/bookings'];
    case 'cash': return ['/api/cash', '/api/cash/summary'];
    case 'gst': return ['/api/bookings', '/api/expenses', '/api/gst/filings'];
    case 'reports': return ['/api/bookings', '/api/expenses', '/api/customers', '/api/vendors'];
    default: return [];
  }
}

const constrained = () => navigator.connection?.saveData || /(^|-)2g$/.test(navigator.connection?.effectiveType || '');
export function prefetchNavigation(path) {
  if (constrained()) return;
  prefetchPrimaryRoute(path);
  if (path.startsWith('/app/reports?') && /tab=(revenue|expenses|payments)(?:&|$)/.test(path)) void loadReportCharts().catch(() => {});
  // No persistent snapshots, authorization shortcuts, or separate cache.
  for (const url of routeDataUrls(path)) void apiFetch(url, { priority: 'low' }).catch(() => {});
}

export function warmNavigation() {
  if (constrained()) return () => {};
  let stopped = false;
  let idle;
  let retry;
  // The protected workspace must paint and its private reads must settle
  // before warming begins. Each job finishes before the next idle slot.
  const jobs = [
    () => Promise.allSettled([loadPrimaryRoute('bookings'), apiFetch('/api/bookings?page=1&limit=10', { priority: 'low' })]),
    () => loadPrimaryRoute('settings'),
    // Heavy form/chart routes stay on explicit hover/focus/click intent.
  ];
  const next = () => {
    if (stopped || !jobs.length) return;
    if (hasPendingQueries()) { retry = setTimeout(next, 200); return; }
    const run = () => { if (!stopped) void Promise.resolve(jobs.shift()()).catch(() => {}).finally(next); };
    idle = window.requestIdleCallback ? window.requestIdleCallback(run) : setTimeout(run, 200);
  };
  let observer;
  let cancelPaint = () => {};
  const painted = () => { observer?.disconnect(); cancelPaint = afterPaint(next); };
  if (performance.getEntriesByName('first-contentful-paint').length) painted();
  else if (typeof PerformanceObserver !== 'undefined' && PerformanceObserver.supportedEntryTypes?.includes('paint')) {
    observer = new PerformanceObserver((list) => { if (list.getEntries().some((entry) => entry.name === 'first-contentful-paint')) painted(); });
    observer.observe({ type: 'paint', buffered: true });
  } else painted();
  return () => { stopped = true; observer?.disconnect(); cancelPaint(); clearTimeout(retry); if (window.cancelIdleCallback) window.cancelIdleCallback(idle); else clearTimeout(idle); };
}
