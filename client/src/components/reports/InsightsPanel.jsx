const TONE_DOT = { emerald: "bg-emerald-500", amber: "bg-amber-500", red: "bg-red-500", blue: "bg-blue-500", neutral: "bg-slate-300" };

// Deterministic summaries of existing report data; no external service.
export default function InsightsPanel({ insights }) {
  return (
    <div className="workspace-panel panel-padding">
      <h3 className="mb-1 text-sm font-semibold">Business insights</h3>
      <p className="mb-4 text-xs text-[var(--color-text-muted)]">What changed, and who matters most</p>
      {insights.length === 0 ? <p className="py-4 text-center text-xs text-[var(--color-text-muted)]">Add a booking and a vendor bill to see insights here.</p> : (
        <ul className="space-y-2.5">{insights.map((insight, i) => (
          <li key={i} className="flex items-start gap-2.5 text-sm">
            <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${TONE_DOT[insight.tone] || TONE_DOT.neutral}`} />{insight.text}
          </li>
        ))}</ul>
      )}
    </div>
  );
}
