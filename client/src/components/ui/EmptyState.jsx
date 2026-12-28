import { CloudOff } from "lucide-react";
import { useAuth } from "../../context/AuthContext";

export default function EmptyState({ icon: Icon, title, description, action, className = "", ignoreSessionError = false }) {
  const { sessionError } = useAuth();
  const unavailable = !ignoreSessionError && !!sessionError;
  const DisplayIcon = unavailable ? CloudOff : Icon;
  return (
    <div className={`app-empty ${className}`} role="status">
      {DisplayIcon && <DisplayIcon size={26} className="app-empty-icon" aria-hidden="true" />}
      <h3>{unavailable ? "Records unavailable" : title}</h3>
      <p>{unavailable ? "Your business records will appear when the connection is restored." : description}</p>
      {action && !unavailable && <div className="mt-4">{action}</div>}
    </div>
  );
}
