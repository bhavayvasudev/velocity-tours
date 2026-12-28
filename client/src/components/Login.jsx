import { Navigate, useSearchParams, useLocation } from "react-router-dom";
import { PlaneTakeoff } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import GoogleSignInButton from "./GoogleSignInButton";

const errors = {
  access_denied: "This Google account is not authorized to access Velocity Tours. Please sign in with an authorized account.",
  account_not_linked: "Your Google account has not been linked to an existing workspace account. Contact your administrator.",
  account_conflict: "Your account could not be linked safely. Ask your administrator to review the account mapping.",
  unverified_email: "Sign in with a Google account that has a verified email address.",
  session_expired: "Your sign-in session expired. Please try again.",
  temporarily_unavailable: "The workspace is temporarily unavailable. Please try again.",
  sign_in_failed: "Google sign-in could not be completed. Please try again.",
};

export default function Login() {
  const { user, loading, sessionError, authenticationReady, accessDenied } = useAuth();
  const [params] = useSearchParams();
  const location = useLocation();
  const requested = location.state?.from || "/app";
  const returnTo = /^\/app(?:[/?#]|$)/.test(requested) ? requested : "/app";
  if (user && !loading) return <Navigate to={returnTo} replace />;
  const error = errors[params.get("error")] || sessionError;
  const denied = params.get("error") === "access_denied" || accessDenied;
  return (
    <main className="login-page">
      <div className="login-content">
        <div className="login-brand"><span className="app-brand-mark"><PlaneTakeoff size={25} aria-hidden="true" /></span><span>Velocity Tours</span></div>
        <h1>{denied ? "Access denied." : "Welcome back."}</h1>
        {denied ? <p role="alert" className="login-welcome">{errors.access_denied}</p> : <p className="login-welcome">Sign in to your workspace.</p>}
        <GoogleSignInButton returnTo={returnTo} disabled={loading || !authenticationReady} />
        {denied && <p className="mt-3 text-xs text-[var(--color-text-muted)]">Choose another account in Google sign-in.</p>}
        {error && !denied && <p role="alert" className="login-error">{error}</p>}
      </div>
    </main>
  );
}
