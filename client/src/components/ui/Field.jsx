import { useId } from "react";

export function TextInput({ label, error, hint, className = "", inputClassName = "", id, ...rest }) {
  const generatedId = useId();
  const fieldId = id || generatedId;
  const descriptionId = `${fieldId}-description`;
  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      {label && <label htmlFor={fieldId} className="field-label">{label}</label>}
      <input id={fieldId} aria-label={label} aria-invalid={!!error} aria-describedby={error || hint ? descriptionId : undefined} step={rest.type === "number" ? "0.01" : undefined} inputMode={rest.type === "number" ? "decimal" : undefined}
        className={`app-input w-full border border-[var(--field-border)] bg-[var(--field-background)] px-3 py-2 text-[var(--field-foreground)] outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 disabled:opacity-60 ${inputClassName}`} {...rest} />
      {(error || hint) && <p id={descriptionId} role={error ? "alert" : undefined} className={`text-xs ${error ? "text-[var(--color-danger)]" : "text-[var(--color-text-muted)]"}`}>{error || hint}</p>}
    </div>
  );
}

export function TextAreaField({ label, error, hint, className = "", id, ...rest }) {
  const generatedId = useId();
  const fieldId = id || generatedId;
  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      {label && <label htmlFor={fieldId} className="field-label">{label}</label>}
      <textarea id={fieldId} aria-label={label} aria-invalid={!!error} aria-describedby={error || hint ? `${fieldId}-description` : undefined}
        className="app-input min-h-20 w-full resize-y border border-[var(--field-border)] bg-[var(--field-background)] px-3 py-2 text-[var(--field-foreground)] outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15" {...rest} />
      {(error || hint) && <p id={`${fieldId}-description`} role={error ? "alert" : undefined} className={`text-xs ${error ? "text-[var(--color-danger)]" : "text-[var(--color-text-muted)]"}`}>{error || hint}</p>}
    </div>
  );
}
