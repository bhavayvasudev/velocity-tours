// Share the exact import promises between React.lazy and intentional nav hover.
const loaders = {
  layout: () => import('../components/AdminLayout'),
  overview: () => import('../components/DashboardHome'),
  bookings: () => import('../components/Bookings'),
  payments: () => import('../components/Payments'),
  customers: () => import('../components/CustomerLedger'),
  vendors: () => import('../components/Vendors'),
  expenses: () => import('../components/Expenses'),
  cash: () => import('../components/CashManagement'),
  gst: () => import('../components/GST'),
  reports: () => import('../components/Reports'),
  settings: () => import('../components/Settings'),
};
const promises = new Map();
const modules = new Map();
export function loadPrimaryRoute(name) {
  if (!promises.has(name)) promises.set(name, loaders[name]().then((module) => { modules.set(name, module); return module; }).catch((error) => { promises.delete(name); throw error; }));
  return promises.get(name);
}
export const loadedPrimaryRoute = (name) => modules.get(name)?.default;
export function prefetchPrimaryRoute(path) {
  if (navigator.connection?.saveData || /(^|-)2g$/.test(navigator.connection?.effectiveType || '')) return;
  const name = routeName(path);
  if (name) void loadPrimaryRoute(name).catch(() => {});
}

export function routeName(path) {
  const pathname = path.split('?')[0].replace(/\/$/, '');
  return pathname === '/app' ? 'overview' : /^\/app\/[^/]+$/.test(pathname) && loaders[pathname.slice(5)] ? pathname.slice(5) : null;
}

export function preloadWorkspace(path) {
  if (!/^\/app(?:\/|$)/.test(path)) return;
  // Public code only; RequireAuth still gates rendering and every API checks
  // the session. Start both graphs together instead of nesting their loads.
  void loadPrimaryRoute('layout').catch(() => {});
  if (path === '/app' || path === '/app/') void loadPrimaryRoute('overview').catch(() => {});
}
