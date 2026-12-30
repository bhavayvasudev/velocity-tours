import { apiFetch, setCsrfToken, setQueryAccount } from './api.js';
import { readCachedJson } from './queryCache.js';

export const overviewUrl = () => `/api/bookings/overview?timeZone=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)}`;

export function prepareDashboardStartup(startup) {
  if (!startup || Date.now() - startup.startedAt >= 15_000) return;
  // Resolve already-authorized HTML reads while the public route modules
  // evaluate. Never delay mounting for a slow session or slow API: AuthProvider
  // uses its ordinary loading path unless this has finished by first render.
  startup.preparing ||= startup.session.then(async ({ response, data }) => {
    if (!response.ok) return;
    setCsrfToken(data.csrfToken);
    setQueryAccount(data.user.id);
    await preloadDashboardData(startup.requests);
    // A failed/revoked read cannot seed an authenticated first frame.
    if (readCachedJson(overviewUrl())) startup.ready = data;
  }).catch(() => {});
}

export function preloadDashboardData(requests) {
  // Called only after AuthProvider establishes the verified account scope.
  // The existing private memory cache coalesces these with component reads,
  // expires in 15 seconds and clears on edits, account changes and sign-out.
  const reads = [overviewUrl(), '/api/cash/summary', '/api/gst/filings'].map((url) =>
    apiFetch(url, { startupResponse: requests?.get(url), decodeJson: true }));
  // Only the actual overview gates its first frame. Cash and filing reminders
  // are independent and their mounted consumers share the in-flight reads.
  void Promise.allSettled(reads);
  return reads[0].catch(() => {});
}
