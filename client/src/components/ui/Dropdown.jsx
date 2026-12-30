import { Dropdown as HeroDropdown } from '@heroui/react/dropdown';
import { MotionConfig } from 'framer-motion';

/**
 * `items`: [{ key, label, icon: Icon, description, danger, onSelect }]
 * Collapses HeroUI's Dropdown.Trigger(implicit)/Popover/Menu/Item into a
 * single `trigger + items` API for menus like the Bookings export button
 * and the sidebar user menu.
 */
export default function Dropdown({ trigger, items, align = "end", label = "Actions", className = "", selectedKey, header, defaultOpen }) {
  const byKey = Object.fromEntries(items.map((item) => [item.key, item]));
  const groups = [...new Set(items.map((item) => item.group || ""))];
  const renderItem = (item) => (
    <HeroDropdown.Item key={item.key} id={item.key} textValue={item.label}
      onHoverStart={item.onHoverStart} onFocus={item.onFocus}
      href={item.href} variant={item.danger ? "danger" : "default"}
      className={selectedKey === item.key ? "menu-current" : ""}>
      <div className="context-menu-row">
        {item.icon && <span className="context-menu-icon"><item.icon size={18} /></span>}
        <div className="context-menu-copy">
          <span className="context-menu-label">{item.label}</span>
          {item.description && <p>{item.description}</p>}
        </div>
        {selectedKey === item.key && <span className="menu-current-dot" aria-label="Current page" />}
      </div>
    </HeroDropdown.Item>
  );

  return (
    <MotionConfig reducedMotion="user">
    <HeroDropdown defaultOpen={defaultOpen}>
      {trigger}
      <HeroDropdown.Popover className={`app-menu ${className}`} placement={align === "end" ? "bottom end" : "bottom start"}>
        {header}
        <HeroDropdown.Menu aria-label={label} onAction={(key) => byKey[key]?.onSelect?.()}>
          {groups.length > 1 ? groups.map((group) => (
            <HeroDropdown.Section key={group} aria-label={group} className="context-menu-group">
              {items.filter((item) => (item.group || "") === group).map(renderItem)}
            </HeroDropdown.Section>
          )) : items.map(renderItem)}
        </HeroDropdown.Menu>
      </HeroDropdown.Popover>
    </HeroDropdown>
    </MotionConfig>
  );
}
