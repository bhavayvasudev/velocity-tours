/* eslint-disable react-refresh/only-export-components -- shared context and hook */
import { createContext, useState, useEffect, useContext, useCallback, useRef } from "react";
import { API_URL, apiFetch, setCsrfToken, setQueryAccount, clearQueryCache } from "../lib/api";

const AuthContext = createContext();

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [sessionError, setSessionError] = useState("");
  const [authenticationReady, setAuthenticationReady] = useState(false);
  const [expiresAt, setExpiresAt] = useState(null);
  const [accessDenied, setAccessDenied] = useState(false);
  const sessionVersion = useRef(0);

  const refreshSession = useCallback(async (signal) => {
    const version = ++sessionVersion.current;
    try {
      const response = await apiFetch(`${API_URL}/api/auth/session`, { signal });
      const data = await response.json();
      if (signal?.aborted) return;
      setAuthenticationReady(response.status !== 503);
      if (version !== sessionVersion.current) return;
      if (response.status === 401) { setUser(null); setExpiresAt(null); setSessionError(data.code === "SESSION_EXPIRED" ? "Your session expired. Sign in again." : ""); return; }
      if (!response.ok) {
        if (response.status === 403) { setUser(null); if (data.code === "ACCESS_DENIED") setAccessDenied(true); }
        throw new Error(data.message || "Unable to verify your session. Please try again.");
      }
      setCsrfToken(data.csrfToken);
      setQueryAccount(data.user.id);
      setUser((current) => JSON.stringify(current) === JSON.stringify(data.user) ? current : data.user);
      setExpiresAt(data.expiresAt);
      setAccessDenied(false);
      setSessionError("");
      return true;
    } catch (error) {
      if (!signal?.aborted && version === sessionVersion.current) setSessionError(error.message || "Unable to connect. Please try again.");
    } finally { if (!signal?.aborted) setLoading(false); }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    // Remove obsolete browser credentials from earlier versions.
    for (const key of ["token", "user", "googleAccessToken"]) localStorage.removeItem(key);
    const ended = (event) => {
      sessionVersion.current++;
      setCsrfToken('');
      setUser(null); setExpiresAt(null);
      if (event.detail === "ACCESS_DENIED") { setAccessDenied(true); setSessionError("This Google account is not authorized to access Velocity Tours. Please sign in with an authorized account."); }
      else if (event.detail === "SESSION_EXPIRED") setSessionError("Your session expired. Sign in again.");
    };
    const focus = async () => {
      clearQueryCache();
      if (await refreshSession(controller.signal)) window.dispatchEvent(new Event('velocity:query-refresh'));
    };
    window.addEventListener("velocity:session-ended", ended);
    window.addEventListener("focus", focus);
    void refreshSession(controller.signal);
    return () => { controller.abort(); window.removeEventListener("velocity:session-ended", ended); window.removeEventListener("focus", focus); };
  }, [refreshSession]);

  useEffect(() => {
    if (!expiresAt) return;
    const timer = setTimeout(() => { setUser(null); setCsrfToken(""); setSessionError("Your session expired. Sign in again."); }, Math.max(0, expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [expiresAt]);

  const logout = async () => {
    sessionVersion.current++;
    const response = await apiFetch(`${API_URL}/api/auth/logout`, { method: "POST" });
    if (!response.ok) throw new Error("Sign out could not be completed. Please try again.");
    setCsrfToken(""); setUser(null); setExpiresAt(null); setSessionError(""); setAccessDenied(false);
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        const channel = new BroadcastChannel('velocity-finance');
        channel.postMessage('signed-out'); channel.close();
      } catch { /* Sign-out has already succeeded on the server. */ }
    }
  };

  return <AuthContext.Provider value={{ user, loading, logout, sessionError, authenticationReady, accessDenied }}>{children}</AuthContext.Provider>;
}
export const useAuth = () => useContext(AuthContext);
