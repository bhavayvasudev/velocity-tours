import { Select as HeroSelect } from '@heroui/react/select';
import { Label } from '@heroui/react/label';
import { ListBox } from '@heroui/react/list-box';
import './select.css';

/**
 * `options`: [{ value, label }]. Collapses HeroUI's collection-based Select
 * (Select.Trigger/Value/Indicator/Popover + ListBox.Item) into the plain
 * value/onChange shape the rest of the app already expects from the native
 * <select> it's replacing (period filters, bank/payment-mode pickers...).
 */
export default function Select({ label, ariaLabel, options, value, onChange, placeholder = "Select...", className = "" }) {
  return (
    <div className={`app-select flex flex-col gap-1.5 ${className}`}>
      {label && <Label className="field-label">{label}</Label>}
      <HeroSelect
        aria-label={label || ariaLabel || placeholder}
        placeholder={placeholder}
        selectedKey={value ?? null}
        onSelectionChange={(key) => onChange?.(key)}
      >
        <HeroSelect.Trigger className="app-select-trigger !border-[var(--color-border-subtle)] !bg-[var(--color-surface)]">
          <HeroSelect.Value />
          <HeroSelect.Indicator />
        </HeroSelect.Trigger>
        <HeroSelect.Popover className="app-select-popover">
          <ListBox>
            {options.map((opt) => (
              <ListBox.Item key={opt.value} id={opt.value} textValue={String(opt.label)}>
                {opt.label}
                <ListBox.ItemIndicator />
              </ListBox.Item>
            ))}
          </ListBox>
        </HeroSelect.Popover>
      </HeroSelect>
    </div>
  );
}
