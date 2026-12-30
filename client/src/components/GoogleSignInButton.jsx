import { API_URL } from "../lib/api";

// Official Google brand asset; see public/GOOGLE_BRANDING.md.
export default function GoogleSignInButton({ returnTo = "/app", disabled = false }) {
  return (
    <button type="button" className="google-sign-in" disabled={disabled}
      onClick={() => window.location.assign(`${API_URL}/api/auth/google?returnTo=${encodeURIComponent(returnTo)}`)}>
      <img src="/google-g-40.webp" srcSet="/google-g-40.webp 2x, /google-g.webp 3x" width="20" height="20" alt="" aria-hidden="true" />
      <span>Continue with Google</span>
    </button>
  );
}
