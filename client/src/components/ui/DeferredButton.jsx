import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { afterPaint } from '../../lib/afterPaint';

let ready;
let pending;
const load = () => pending ||= import('./Button').then((module) => (ready = module.default));

// Identical public CSS and native keyboard behavior while the interaction
// library downloads. The financial page does not suspend behind that library.
function NativeButton({ variant = 'primary', size = 'md', disabled, loading, fullWidth, requiresData, icon: Icon, className = '', children, onPress, ...rest }) {
  const { sessionError } = useAuth();
  return <button type="button" className={`button button--${variant} button--${size} ${fullWidth ? 'button--full-width' : ''} ${!children && Icon ? 'button--icon-only' : ''} app-button ${className}`}
    {...rest} disabled={disabled || loading || (requiresData && !!sessionError)} onClick={onPress || rest.onClick}>
    {Icon && <Icon size={18} />}{children}
  </button>;
}

export default function DeferredButton(props) {
  const [Button, setButton] = useState(() => ready);
  useEffect(() => {
    let active = true;
    const cancel = afterPaint(() => { void load().then((component) => { if (active) setButton(() => component); }).catch(() => {}); });
    return () => { active = false; cancel(); };
  }, []);
  return Button ? <Button {...props} /> : <NativeButton {...props} />;
}
