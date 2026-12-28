import { TrendingUp, TrendingDown } from "lucide-react";
import { useAuth } from "../../context/AuthContext";

export default function KpiCard({ label, value, deltaPct, subtext }) {
  const { sessionError } = useAuth();
  const hasDelta = !sessionError && deltaPct !== null && deltaPct !== undefined;
  const DeltaIcon = deltaPct >= 0 ? TrendingUp : TrendingDown;
  return (
    <div>
      <p className="summary-label">{label}</p>
      <p className="summary-value">{sessionError ? "—" : value}</p>
      <p className="summary-note">
        {hasDelta && <span className="inline-flex items-center gap-1 mr-1"><DeltaIcon size={12} />{Math.abs(deltaPct).toFixed(0)}%</span>}
        {sessionError ? "Awaiting connection" : subtext || (hasDelta ? "vs. last month" : "No prior month to compare")}
      </p>
    </div>
  );
}
