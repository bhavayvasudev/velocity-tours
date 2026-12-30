import { Button as HeroButton } from '@heroui/react/button';
import { Spinner } from '@heroui/react/spinner';
import { useAuth } from "../../context/AuthContext";

/**
 * App-wide Button. Thin wrapper over HeroUI's Button so call sites get a
 * `loading` prop (maps to HeroUI's `isPending`) instead of hand-rolling
 * spinners everywhere.
 */
export default function Button({
  variant = "primary",
  size = "md",
  loading = false,
  disabled = false,
  fullWidth = false,
  requiresData = false,
  icon: Icon,
  className = "",
  children,
  ...rest
}) {
  const { sessionError } = useAuth();
  return (
    <HeroButton
      variant={variant}
      size={size}
      isPending={loading}
      isDisabled={disabled || loading || (requiresData && !!sessionError)}
      fullWidth={fullWidth}
      isIconOnly={!children && !!Icon}
      className={`app-button ${className}`}
      {...rest}
    >
      {loading ? <Spinner size="sm" color="current" /> : Icon ? <Icon size={18} /> : null}
      {children}
    </HeroButton>
  );
}
