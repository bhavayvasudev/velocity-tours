// Share the exact import promises between React.lazy and intentional nav hover.
const loaders = {
  layout: () => import('../components/AdminLayout'),
  overview: () => import('../components/DashboardHome'),
  bookings: () => import('../components/Bookings'),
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
  const name = path === '/app' ? 'overview' : path === '/app/bookings' ? 'bookings' : null;
  if (name) void loadPrimaryRoute(name).catch(() => {});
}

export function preloadWorkspace(path) {
  if (!/^\/app(?:\/|$)/.test(path)) return;
  // Public code only; RequireAuth still gates rendering and every API checks
  // the session. Start both graphs together instead of nesting their loads.
  void loadPrimaryRoute('layout').catch(() => {});
  if (path === '/app' || path === '/app/') void loadPrimaryRoute('overview').catch(() => {});
}
