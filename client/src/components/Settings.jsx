import { useEffect, useState } from "react";
import { LogOut, Monitor, Moon, Sun, Trash2 } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import { API_URL, apiFetch } from "../lib/api";
import { useNotice } from "./ui/NoticeProvider";
import PageHeader from "./ui/PageHeader";
import Button from "./ui/Button";
import Dialog from "./ui/Dialog";
import { TextInput } from "./ui/Field";
import DataCleanup from './DataCleanup';

const appearances = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
];

export default function Settings() {
  const { user, logout } = useAuth();
  const { theme, setTheme } = useTheme();
  const notify = useNotice();
  const [companyName, setCompanyName] = useState(() => localStorage.getItem("companyName") || "Velocity Tours");
  const [staff, setStaff] = useState([]);
  const [teamOpen, setTeamOpen] = useState(false);
  const [teamError, setTeamError] = useState("");
  const [teamLoading, setTeamLoading] = useState(false);
  const [teamRevision, setTeamRevision] = useState(0);
  const [removing, setRemoving] = useState(null);
  const [busy, setBusy] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    if (user?.role !== "admin" || !teamOpen) return;
    const controller = new AbortController();
    const load = async () => {
      setTeamLoading(true);
      setTeamError("");
      try {
        const response = await apiFetch(`${API_URL}/api/auth/users`, { signal: controller.signal });
        if (!response.ok) throw new Error("Team members could not be loaded.");
        setStaff(await response.json());
      } catch (error) {
        if (!controller.signal.aborted) setTeamError(error.message);
      } finally {
        if (!controller.signal.aborted) setTeamLoading(false);
      }
    };
    void load();
    return () => controller.abort();
  }, [user?.role, teamOpen, teamRevision]);

  const saveBusiness = (event) => {
    event.preventDefault();
    const name = companyName.trim();
    if (!name) return;
    try {
      localStorage.setItem("companyName", name);
      localStorage.setItem("companyEmail", user.email);
      setCompanyName(name);
      notify("Business name saved on this device.", "success");
    } catch { notify("The business name could not be saved on this device."); }
  };

  const removeMember = async () => {
    setBusy(true);
    try {
      const response = await apiFetch(`${API_URL}/api/auth/users/${removing._id}`, { method: "DELETE" });
      if (!response.ok) throw new Error("Team member could not be removed.");
      setRemoving(null);
      setTeamRevision((value) => value + 1);
      notify("Team member removed.", "success");
    } catch (error) { notify(error.message); }
    finally { setBusy(false); }
  };

  const signOut = async () => {
    setSigningOut(true);
    try { await logout(); }
    catch (error) { notify(error.message); }
    finally { setSigningOut(false); }
  };

  return (
    <div className="app-page settings-page">
      <PageHeader title="Settings" />
      <div className="settings-content">
        <section className="settings-section" aria-labelledby="account-heading">
          <h2 id="account-heading">Account</h2>
          <div className="settings-account">
            <span className="settings-avatar" aria-hidden="true">
              {user?.name?.charAt(0)?.toUpperCase() || "V"}
              {user?.picture && <img src={user.picture} alt="" referrerPolicy="no-referrer" onError={(event) => { event.currentTarget.style.display = "none"; }} />}
            </span>
            <div className="settings-identity"><h3>{user?.name}</h3><p>{user?.email}</p></div>
          </div>
        </section>
        <section className="settings-section" aria-labelledby="appearance-heading">
          <h2 id="appearance-heading">Appearance</h2>
          <fieldset className="appearance-options">
            <legend className="sr-only">Appearance</legend>
            {appearances.map(({ value, label, icon: Icon }) => (
              <label className="appearance-option" key={value}>
                <input type="radio" name="appearance" value={value} checked={theme === value} onChange={() => setTheme(value)} />
                <span><Icon size={18} aria-hidden="true" />{label}</span>
              </label>
            ))}
          </fieldset>
        </section>
        {user?.role === "admin" && <section className="settings-section" aria-labelledby="business-heading">
          <h2 id="business-heading">Business</h2>
          <div>
            <form onSubmit={saveBusiness} className="settings-business-form">
              <TextInput label="Business name" value={companyName} required maxLength={200} onChange={(event) => setCompanyName(event.target.value)} />
              <p>Saved on this device.</p>
              <Button type="submit" variant="outline" size="sm" disabled={!companyName.trim()}>Save</Button>
            </form>
            <details className="settings-team" onToggle={(event) => setTeamOpen(event.currentTarget.open)}>
              <summary>Team access</summary>
              <div aria-busy={teamLoading}>
                {teamLoading ? <p role="status">Loading team members…</p> : teamError ? <div role="alert"><p>{teamError}</p><Button variant="ghost" size="sm" onPress={() => setTeamRevision((value) => value + 1)}>Retry</Button></div> : staff.length === 0 ? <p>No team members found.</p> : staff.map((member) => (
                  <div className="settings-team-member" key={member._id}>
                    <div><h3>{member.name}{member._id === user.id ? " (You)" : ""}</h3><p>{member.email}</p><p className="capitalize">{member.role}</p></div>
                    {member._id !== user.id && <Button variant="ghost" size="sm" icon={Trash2} aria-label={`Remove ${member.name}`} onPress={() => setRemoving(member)} />}
                  </div>
                ))}
              </div>
            </details>
          </div>
        </section>}
        {user?.role === 'admin' && <DataCleanup />}
        <section className="settings-section settings-sign-out">
          <Button variant="ghost" icon={LogOut} loading={signingOut} onPress={signOut}>Sign out</Button>
        </section>
      </div>
      <Dialog open={!!removing} onOpenChange={(open) => { if (!open && !busy) setRemoving(null); }} title="Remove team member?"
        footer={<><Button variant="outline" disabled={busy} onPress={() => setRemoving(null)}>Cancel</Button><Button variant="danger" loading={busy} onPress={removeMember}>Remove member</Button></>}>
        <p>Remove {removing?.name} from the team? Business records will be kept. Google accounts on the authorized list can join again when they sign in.</p>
      </Dialog>
    </div>
  );
}
