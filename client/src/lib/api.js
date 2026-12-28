// Same-origin /api is proxied to Express by Vite and Vercel.
export const API_URL = import.meta.env.DEV ? "" : (import.meta.env.VITE_API_URL || "");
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
