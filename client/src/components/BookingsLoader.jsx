import BrandLogo from "./BrandLogo";

export default function BookingsLoader({ message = "Loading your records..." }) {
  return (
    <div className="page-skeleton" role="status" aria-label={message} aria-busy="true">
      <span className="sr-only">{message}</span>
      <BrandLogo className="loading-logo" decorative />
      <div className="skeleton-line h-6 w-44 mb-3" />
      <div className="skeleton-line h-3 w-60 mb-8" />
      <div className="workspace-panel p-6">
        <div className="skeleton-line h-4 w-32 mb-7" />
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex gap-6 py-4 border-t border-[var(--color-border-subtle)]">
            <div className="skeleton-line h-4 w-2/5" />
            <div className="skeleton-line h-4 w-1/5 ml-auto" />
            <div className="skeleton-line h-4 w-1/6" />
          </div>
        ))}
      </div>
    </div>
  );
}
