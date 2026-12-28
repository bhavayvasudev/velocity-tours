import { useNotice } from "./ui/NoticeProvider";
import { useState, useEffect } from "react";
import {
  Save,
  Trash2,
  RefreshCcw,
  ShieldAlert,
  Building,
  Moon,
  Sun,
  LogOut,
  Users,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { API_URL as BASE_API_URL, authHeaders, apiFetch } from "../lib/api";
import PageHeader from "./ui/PageHeader";
import Card from "./ui/Card";
import Button from "./ui/Button";
import { TextInput } from "./ui/Field";

const API_URL = `${BASE_API_URL}/api`;

export default function Settings() {
  const notify = useNotice();
  const { logout, user } = useAuth();

  // ==========================================
  // 1. THEME MANAGEMENT
  // ==========================================
  const [isDarkMode, setIsDarkMode] = useState(
    localStorage.getItem("theme") === "dark"
  );

  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add("dark");
      localStorage.setItem("theme", "dark");
    } else {
      document.documentElement.classList.remove("dark");
      localStorage.setItem("theme", "light");
    }
  }, [isDarkMode]);

  const toggleTheme = () => {
    setIsDarkMode(!isDarkMode);
  };

  // ==========================================
  // 2. PROFILE SETTINGS
  // ==========================================
  const [profile, setProfile] = useState({
    companyName: localStorage.getItem("companyName") || "Velocity Tours",
    email: user?.email || "",
  });

  const handleSaveProfile = () => {
    localStorage.setItem("companyName", profile.companyName);
    localStorage.setItem("companyEmail", profile.email);
    notify("Company profile saved.", "success");
  };

  // ==========================================
  // 3. TEAM MANAGEMENT STATE
  // ==========================================
  const [staffList, setStaffList] = useState([]);

  // --- Fetch Users List ---
  const fetchUsers = async () => {
    try {
      const res = await apiFetch(`${API_URL}/auth/users`, {
        headers: authHeaders(),
      });
      if (res.ok) {
        setStaffList(await res.json());
      }
    } catch {
      console.error("Failed to load users");
    }
  };

  // Load users ONLY if Admin
  useEffect(() => {
    const loadUsers = async () => { await fetchUsers(); };
    if (user?.role === 'admin') {
      loadUsers();
    }
  }, [user]);

  // --- Delete Staff ---
  const handleDeleteUser = async (userId) => {
    if (window.confirm("Are you sure you want to delete this user?")) {
      try {
        const res = await apiFetch(`${API_URL}/auth/users/${userId}`, {
          method: "DELETE",
          headers: authHeaders(),
        });
        if (!res.ok) throw new Error("Delete failed");
        fetchUsers();
      } catch {
        notify("Failed to delete user");
      }
    }
  };

  // ==========================================
  // 4. SYSTEM MAINTENANCE
  // ==========================================
  const handleCleanGhosts = async () => {
    try {
      const res = await apiFetch(`${API_URL}/expenses/cleanup/ghosts`, {
        method: "POST",
        headers: authHeaders(),
      });
      if (!res.ok) throw new Error("Cleanup failed");
      notify("Ghost cleanup complete.", "success");
    } catch {
      notify("Error cleaning database.");
    }
  };

  const handleResetDatabase = async () => {
    if (window.confirm("DANGER: This will delete ALL bookings and expenses.")) {
      if (window.confirm("Are you 100% sure?")) {
        try {
          const res = await apiFetch(`${API_URL}/bookings/database/reset`, {
            method: "DELETE",
            headers: authHeaders(),
          });

          if (res.ok) {
              notify("Database has been reset.", "success");
              window.location.reload();
          } else {
              const data = await res.json();
              notify("Failed: " + (data.message || "Unknown error"));
          }
        } catch {
          notify("Error resetting database.");
        }
      }
    }
  };

  // ==========================================
  // RENDER UI
  // ==========================================
  return (
    <div className="app-page settings-page">
      <PageHeader title="Settings" />
      <div className="settings-content">
      <section className="settings-section">
        <div><h2>Appearance</h2><p>Choose the theme that works for you.</p></div>
        <div className="flex items-center justify-between gap-6">
          <div className="flex items-center gap-3">
            {isDarkMode ? <Moon size={18} className="text-[var(--color-text-muted)]" /> : <Sun size={18} className="text-[var(--color-text-muted)]" />}
            <div><h3 className="text-sm font-medium">Dark mode</h3><p>{isDarkMode ? "Dark appearance is on." : "Light appearance is on."}</p></div>
          </div>
          <button onClick={toggleTheme} role="switch" aria-checked={isDarkMode} aria-label="Dark mode"
            className={`w-11 h-6 flex items-center rounded-full p-0.5 transition-colors ${isDarkMode ? "bg-blue-600" : "bg-slate-300"}`}>
            <span className={`bg-white w-5 h-5 rounded-full shadow-sm transition-transform ${isDarkMode ? "translate-x-5" : ""}`} />
          </button>
        </div>
      </section>
      <section className="settings-section">
        <div><h2>Account</h2><p>Your current workspace access.</p></div>
        <div>
          <p className="!mt-0 !text-sm !text-[var(--color-dark)] font-medium">{user?.name || "Account unavailable"}</p>
          <p>{user?.email || "Connect to the database to load your account."}</p>
          {user?.role && <p className="capitalize">{user.role}</p>}
          <Button className="mt-4" variant="outline" icon={LogOut} onPress={async () => { try { await logout(); } catch (error) { notify(error.message); } }}>Sign out</Button>
        </div>
      </section>
      {user?.role === "admin" && <>
        <section className="settings-section">
          <div><h2>Company profile</h2><p>Company details used in this browser.</p></div>
          <div className="space-y-4">
            <TextInput label="Company Name" value={profile.companyName} onChange={(e) => setProfile({...profile, companyName:e.target.value})} />
            <TextInput label="Admin Email" type="email" disabled value={profile.email} />
            <Button icon={Save} onPress={handleSaveProfile}>Save Changes</Button>
          </div>
        </section>
        <section className="settings-section">
          <div><h2>Team members</h2><p>Manage access to your workspace.</p></div>
          <div className="divide-y divide-[var(--color-border-subtle)]">
            {staffList.length === 0 ? <p>No other team members found.</p> : staffList.map((staff) => (
              <div key={staff._id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0"><h3 className="text-sm font-medium">{staff.name}{staff._id === user.id ? " (You)" : ""}</h3><p className="break-all">{staff.email} · {staff.role}</p></div>
                {staff._id !== user.id && <Button variant="ghost" size="sm" icon={Trash2} aria-label={`Delete ${staff.name}`} onPress={() => handleDeleteUser(staff._id)} />}
              </div>
            ))}
          </div>
        </section>
        <section className="settings-section">
          <div><h2>Advanced</h2><p>Maintenance and permanent changes.</p></div>
          <details className="report-disclosure">
            <summary>Maintenance & data controls</summary>
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div><h3 className="text-sm font-medium">Clean ghost data</h3><p>Run the existing data cleanup.</p></div>
                <Button variant="outline" size="sm" icon={RefreshCcw} onPress={handleCleanGhosts}>Run Cleanup</Button>
              </div>
              <div className="border-t border-[var(--color-border-subtle)] pt-5">
                <h3 className="text-sm font-semibold text-red-500 flex gap-2 items-center"><ShieldAlert size={15} />Delete all business data</h3>
                <p className="mb-4">Permanently deletes all data. This action cannot be undone.</p>
                <Button variant="danger" size="sm" icon={Trash2} onPress={handleResetDatabase}>Delete Everything</Button>
              </div>
            </div>
          </details>
        </section>
      </>}
      </div>
    </div>
  );
}
