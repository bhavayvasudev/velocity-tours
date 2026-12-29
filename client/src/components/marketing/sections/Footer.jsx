import { Link } from "react-router-dom";
import BrandLogo from "../../BrandLogo";

export default function Footer() {
  return (
    <footer className="border-t border-slate-200 dark:border-slate-800 py-10 px-6">
      <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
        <span className="app-brand font-bold text-slate-800 dark:text-white">
          <BrandLogo decorative />
          Velocity<span className="text-blue-600">Tours</span>
        </span>
        <p className="text-xs text-slate-400">
          &copy; {new Date().getFullYear()} Velocity Tours & Travel Pvt. Ltd. Internal operations platform.
        </p>
        <Link to="/app" className="text-xs font-semibold text-blue-600 hover:underline">
          Open Dashboard
        </Link>
      </div>
    </footer>
  );
}
