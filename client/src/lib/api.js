// Both Vite and Vercel proxy /api to Express. Keep auth and business requests
// on the browser origin so the OAuth transaction and host-only cookie agree.
// Do not use the retired VITE_API_URL: deployed values included /api and caused
// cross-origin /api/api requests, bypassing the production proxy entirely.
export const API_URL = "";
let csrfToken = "";
export const setCsrfToken = (value) => { csrfToken = value || ""; };
export const authHeaders = (extra = {}) => ({ ...(csrfToken ? { "X-CSRF-Token": csrfToken } : {}), ...extra });

export async function apiFetch(url, options = {}) {
  const headers = new Headers(options.headers);
  if (!["GET", "HEAD", "OPTIONS"].includes((options.method || "GET").toUpperCase()) && csrfToken) headers.set("X-CSRF-Token", csrfToken);
  const response = await fetch(url, { ...options, headers, credentials: "include" });
  if (response.status === 401 || response.status === 403) {
    const data = await response.clone().json().catch(() => ({}));
    if (response.status === 401 || data.code === "ACCESS_DENIED") {
      setCsrfToken("");
      window.dispatchEvent(new CustomEvent("velocity:session-ended", { detail: data.code }));
    }
  }
  return response;
}
