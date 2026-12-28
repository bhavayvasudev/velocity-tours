/* eslint-disable react-refresh/only-export-components -- shared context and hook */
import { createContext, useState, useEffect, useContext, useCallback } from "react";
import { API_URL, apiFetch, setCsrfToken } from "../lib/api";

const AuthContext = createContext();

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [sessionError, setSessionError] = useState("");
  const [authenticationReady, setAuthenticationReady] = useState(false);
  const [expiresAt, setExpiresAt] = useState(null);
  const [accessDenied, setAccessDenied] = useState(false);

  const refreshSession = useCallback(async (signal) => {
    try {
      const response = await apiFetch(`${API_URL}/api/auth/session`, { signal });
      const data = await response.json();
      if (signal?.aborted) return;
      setAuthenticationReady(response.status !== 503);
      if (response.status === 401) { setUser(null); setExpiresAt(null); setSessionError(data.code === "SESSION_EXPIRED" ? "Your session expired. Sign in again." : ""); return; }
      if (!response.ok) {
        if (response.status === 403) { setUser(null); if (data.code === "ACCESS_DENIED") setAccessDenied(true); }
        throw new Error(data.message || "Unable to verify your session. Please try again.");
      }
      setCsrfToken(data.csrfToken);
      setUser(data.user);
      setExpiresAt(data.expiresAt);
      setAccessDenied(false);
      setSessionError("");
    } catch (error) {
      if (!signal?.aborted) setSessionError(error.message || "Unable to connect. Please try again.");
    } finally { if (!signal?.aborted) setLoading(false); }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    // Remove obsolete browser credentials from earlier versions.
    for (const key of ["token", "user", "googleAccessToken"]) localStorage.removeItem(key);
    const ended = (event) => {
      setUser(null); setExpiresAt(null);
      if (event.detail === "ACCESS_DENIED") { setAccessDenied(true); setSessionError("This Google account is not authorized to access Velocity Tours. Please sign in with an authorized account."); }
      else if (event.detail === "SESSION_EXPIRED") setSessionError("Your session expired. Sign in again.");
    };
    const focus = () => { void refreshSession(controller.signal); };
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
    const response = await apiFetch(`${API_URL}/api/auth/logout`, { method: "POST" });
    if (!response.ok) throw new Error("Sign out could not be completed. Please try again.");
    setCsrfToken(""); setUser(null); setExpiresAt(null); setSessionError(""); setAccessDenied(false);
  };

  return <AuthContext.Provider value={{ user, loading, logout, sessionError, authenticationReady, accessDenied }}>{children}</AuthContext.Provider>;
}
export const useAuth = () => useContext(AuthContext);
