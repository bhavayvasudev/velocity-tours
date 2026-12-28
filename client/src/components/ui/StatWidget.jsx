import { useAuth } from "../../context/AuthContext";

export default function StatWidget({ title, value, subtext, tone = "slate" }) {
  const { sessionError } = useAuth();
  return (
    <div>
      <h3 className="summary-label">{title}</h3>
      <p className={`summary-value ${tone === "orange" ? "summary-tone-warning" : tone === "red" ? "text-red-500" : ""}`}>{sessionError ? "—" : value}</p>
      {subtext && <p className="summary-note">{sessionError ? "Awaiting connection" : subtext}</p>}
    </div>
  );
}
