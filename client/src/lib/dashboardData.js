import { apiFetch } from './api';

export const overviewUrl = () => `/api/bookings/overview?timeZone=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)}`;

export function preloadDashboardData(requests) {
  // Called only after AuthProvider establishes the verified account scope.
  // The existing private memory cache coalesces these with component reads,
  // expires in 15 seconds and clears on edits, account changes and sign-out.
  return Promise.allSettled([overviewUrl(), '/api/cash/summary', '/api/gst/filings'].map((url) =>
    apiFetch(url, { startupResponse: requests?.get(url), decodeJson: true })));
}
