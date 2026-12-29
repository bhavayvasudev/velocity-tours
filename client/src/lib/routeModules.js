// Share the exact import promises between React.lazy and intentional nav hover.
const loaders = {
  overview: () => import('../components/DashboardHome'),
  bookings: () => import('../components/Bookings'),
};
const promises = new Map();
export function loadPrimaryRoute(name) {
  if (!promises.has(name)) promises.set(name, loaders[name]().catch((error) => { promises.delete(name); throw error; }));
  return promises.get(name);
}
export function prefetchPrimaryRoute(path) {
  if (navigator.connection?.saveData || /(^|-)2g$/.test(navigator.connection?.effectiveType || '')) return;
  const name = path === '/app' ? 'overview' : path === '/app/bookings' ? 'bookings' : null;
  if (name) void loadPrimaryRoute(name).catch(() => {});
}
