// Compact inline status indicators, shared by record lists and ledgers.
export default function Badge({ color = "default", variant: _variant, size: _size, className = "", children, ...rest }) {
  return <span className={`app-status ${className}`} data-color={color} data-variant={_variant} data-size={_size} {...rest}>{children}</span>;
}

/**
 * Maps every status word used across the app — payment status
 * ("paid" | "partial" | "pending" | "overdue") and booking lifecycle
 * ("confirmed" | "completed" | "cancelled") — to a consistent Badge look,
 * so every module renders status the same way instead of each screen
 * inventing its own color logic.
 */
const STATUS_STYLES = {
  paid: { color: "success", label: "Paid" },
  partial: { color: "warning", label: "Partial" },
  pending: { color: "default", label: "Pending" },
  overdue: { color: "danger", label: "Overdue" },
  confirmed: { color: "accent", label: "Confirmed" },
  completed: { color: "success", label: "Completed" },
  cancelled: { color: "danger", label: "Cancelled" },
};

export function StatusBadge({ status, className = "" }) {
  const style = STATUS_STYLES[status] || STATUS_STYLES.pending;
  return (
    <Badge color={style.color} variant="soft" className={className}>
      {style.label}
    </Badge>
  );
}
