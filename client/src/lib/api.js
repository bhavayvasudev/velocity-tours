// Both Vite and Vercel proxy /api to Express. Keep auth and business requests
// on the browser origin so the OAuth transaction and host-only cookie agree.
// Do not use the retired VITE_API_URL: deployed values included /api and caused
// cross-origin /api/api requests, bypassing the production proxy entirely.
export const API_URL = "";
import { cachedRequest, clearQueryCache, setQueryAccount } from './queryCache.js';
export { clearQueryCache, setQueryAccount } from './queryCache.js';
let csrfToken = "";
// A sender and subscriber are separate channel objects in this tab. Tag local
// notifications so the mounted workspace does not treat its own save as remote.
export const financeSourceId = globalThis.crypto.randomUUID();
export const setCsrfToken = (value) => { csrfToken = value || ""; if (!csrfToken) setQueryAccount(null); };
export const authHeaders = (extra = {}) => ({ ...(csrfToken ? { "X-CSRF-Token": csrfToken } : {}), ...extra });

export async function apiFetch(url, options = {}) {
  const { fresh = false, revalidate = false, startupResponse, decodeJson = true, refreshSource, ...fetchOptions } = options;
  const method = (options.method || 'GET').toUpperCase();
  const financial = /\/api\/(bookings|expenses|vendors|customers|cash|gst)(\/|\?|$)/.test(String(url));
  const headers = new Headers(options.headers);
  if (!["GET", "HEAD", "OPTIONS"].includes((options.method || "GET").toUpperCase()) && csrfToken) headers.set("X-CSRF-Token", csrfToken);
  const fetcher = (signal) => startupResponse || fetch(url, { ...fetchOptions, signal, cache: 'no-store', headers, credentials: "include" });
  const response = method === 'GET' && financial
    ? await cachedRequest(String(url), fetcher, { signal: options.signal, fresh, revalidate, decodeJson })
    : await fetcher(options.signal);
  if (response.status === 401 || response.status === 403) {
    const data = await response.clone().json().catch(() => ({}));
    if (response.status === 401 || data.code === "ACCESS_DENIED") {
      setCsrfToken("");
      window.dispatchEvent(new CustomEvent("velocity:session-ended", { detail: data.code }));
    }
  }
  if (response.ok && !["GET", "HEAD", "OPTIONS"].includes((options.method || "GET").toUpperCase()) &&
      /\/api\/(bookings|expenses|vendors|cash|gst|data-cleanup\/(execute|recalculate))(\/|$)/.test(String(url))) {
    clearQueryCache();
    window.dispatchEvent(new CustomEvent('velocity:finance-changed', { detail: { remote: false } }));
    window.dispatchEvent(new CustomEvent('velocity:query-refresh', { detail: { source: refreshSource } }));
    // Other open tabs must discard their in-memory ledger/report snapshots too.
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        const channel = new BroadcastChannel('velocity-finance');
        channel.postMessage({ type: 'changed', source: financeSourceId });
        channel.close();
      } catch { /* Storage restrictions cannot turn a committed save into an error. */ }
    }
  }
  return response;
}
