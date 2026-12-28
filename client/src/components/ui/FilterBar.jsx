export default function FilterBar({ label, children, className = "" }) {
  return (
    <div className={`flex max-w-full flex-wrap items-center gap-2 ${className}`}>
      {label && <span className="text-xs text-[var(--color-text-muted)]">{label.replace(":", "")}</span>}
      {children}
    </div>
  );
}
