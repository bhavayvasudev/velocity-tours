import { Outlet, useNavigate, useLocation } from "react-router-dom";
import { House, Calendar, BarChart3, Settings as SettingsIcon, LogOut, ChevronDown, Wallet, Users, Building2, Receipt, Percent, Banknote, CircleAlert } from "lucide-react";
import BrandLogo from "./BrandLogo";
import { useAuth } from "../context/AuthContext";
import { useNotice } from "./ui/NoticeProvider";
import PillNav from "./ui/PillNav";
import Dropdown from "./ui/DeferredDropdown";
import Button from "./ui/DeferredButton";
import { useEffect } from 'react';
import { clearQueryCache, setQueryAccount, financeSourceId } from '../lib/api';
import { warmNavigation, prefetchNavigation } from '../lib/navigation';

const workspaceItems = [
  { name: "Payments", description: "Collections & payment history", icon: Wallet, path: "/app/payments", group: "People & payments" },
  { name: "Customers", description: "Customer balances & ledgers", icon: Users, path: "/app/customers", group: "People & payments" },
  { name: "Vendors", description: "Vendor accounts & bill history", icon: Building2, path: "/app/vendors", group: "People & payments" },
  { name: "Expenses", description: "Bills, costs & vendor payments", icon: Receipt, path: "/app/expenses", group: "Books & tax" },
  { name: "GST", description: "Output tax & input credit", icon: Percent, path: "/app/gst", group: "Books & tax" },
  { name: "Cash ledger", description: "Cash movements & balance", icon: Banknote, path: "/app/cash", group: "Books & tax" },
];
const navItems = [
  { name: "Overview", icon: House, path: "/app", end: true },
  { name: "Bookings", icon: Calendar, path: "/app/bookings" },
  { name: "Accounts", icon: Wallet, children: workspaceItems },
  { name: "Reports", icon: BarChart3, path: "/app/reports" },
  { name: "Settings", icon: SettingsIcon, path: "/app/settings" },
];
export default function AdminLayout() {
  const { user, logout, sessionError } = useAuth();
  const navigate = useNavigate();
  const notify = useNotice();
  const { pathname } = useLocation();
  useEffect(warmNavigation, [user?.id]);
  useEffect(() => {
    const intent = (event) => {
      const link = event.target.closest?.('.app-main a[href]');
      if (link?.origin === window.location.origin && /^\/app(?:\/|$)/.test(link.pathname)) prefetchNavigation(link.pathname + link.search);
    };
    document.addEventListener('pointerover', intent);
    document.addEventListener('focusin', intent);
    document.addEventListener('click', intent, true);
    return () => {
      document.removeEventListener('pointerover', intent);
      document.removeEventListener('focusin', intent);
      document.removeEventListener('click', intent, true);
    };
  }, []);
  useEffect(() => {
    // Local handlers apply committed records without destroying active forms.
    let channel = null;
    try { if (typeof BroadcastChannel !== 'undefined') channel = new BroadcastChannel('velocity-finance'); }
    catch { /* Focus revalidation remains available if browser storage is blocked. */ }
    if (channel) channel.onmessage = (event) => {
      if (event.data?.source === financeSourceId) return;
      clearQueryCache();
      if (event.data === 'signed-out') {
        setQueryAccount(null);
        window.dispatchEvent(new CustomEvent('velocity:session-ended'));
      } else window.dispatchEvent(new Event('velocity:query-refresh'));
    };
    return () => {
      channel?.close();
    };
  }, []);
  const handleLogout = async () => { try { await logout(); navigate("/login", { replace: true }); } catch (error) { notify(error.message); } };
  return (
    <div className="app-shell">
      <a href="#main-content" className="skip-link">Skip to content</a>
      <header className="app-header">
        <div className="app-header-inner">
          <button onClick={() => navigate("/app")} aria-label="Velocity Tours overview" className="app-brand">
            <BrandLogo decorative />
            <span className="app-brand-name">Velocity Tours</span>
          </button>
          <div className="header-primary-nav"><PillNav items={navItems} /></div>
          <div className="header-utilities">
          <Dropdown label="Your workspace" header={<div className="account-menu-identity"><strong>{user?.name}</strong><span>{user?.email}</span></div>} trigger={<Button variant="ghost" aria-label="Account menu" className="profile-button">
            <span aria-hidden="true" className="relative overflow-hidden flex h-8 w-8 items-center justify-center rounded-full bg-[var(--color-tint-blue)] text-xs font-semibold text-blue-600 dark:text-blue-300">
              {user?.name?.charAt(0)?.toUpperCase() || "V"}
              {user?.picture && <img src={user.picture} alt="" referrerPolicy="no-referrer" className="profile-avatar" onError={(event) => { event.currentTarget.style.display = "none"; }} />}
            </span>
            <span className="hidden sm:inline">{user?.name?.split(" ")[0] || "Account"}</span>
            <ChevronDown size={13} />
          </Button>} items={[
            { key: "settings", label: "Account settings", icon: SettingsIcon, onSelect: () => navigate("/app/settings") },
            { key: "logout", label: "Sign out", icon: LogOut, danger: true, onSelect: handleLogout },
          ]} />
          </div>
        </div>
      </header>
      <main className="app-main" id="main-content" tabIndex={-1}>
        {sessionError && <div role="alert" className="connection-notice">
          <CircleAlert size={16} aria-hidden="true" />
          <span><strong>Business data is unavailable.</strong> {sessionError}</span>
          <button onClick={() => window.location.reload()}>Retry</button>
        </div>}
        <div key={`${user?.id}:${/^\/app\/(bookings|customers|vendors)\/.+/.test(pathname) ? pathname : ''}`}><Outlet /></div>
      </main>
    </div>
  );
}
