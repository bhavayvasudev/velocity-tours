import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { ChevronDown } from "lucide-react";
import Button from "./DeferredButton";
import Dropdown from "./DeferredDropdown";
import { prefetchNavigation } from '../../lib/navigation';

export default function PillNav({ items }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  return (
    <nav aria-label="Primary" className="pill-nav">
      {items.map((item) => {
        const active = item.children
          ? item.children.some((child) => pathname === child.path || pathname.startsWith(`${child.path}/`))
          : item.end ? pathname === item.path : pathname.startsWith(item.path);
        return item.children ? (
          <Dropdown key={item.name} align="start" label="Accounts" className="accounts-menu"
            selectedKey={item.children.find((child) => pathname === child.path || pathname.startsWith(`${child.path}/`))?.path}
            trigger={<Button variant="ghost" className={`pill-nav-item ${active ? "is-active" : ""}`}
              aria-label="Accounts" aria-current={active ? "true" : undefined}>
              <item.icon size={16} /><span>{item.name}</span><ChevronDown size={12} className="nav-chevron" />
            </Button>}
            items={item.children.map((child) => ({ key: child.path, label: child.name, description: child.description,
              icon: child.icon, group: child.group,
              onHoverStart: () => prefetchNavigation(child.path), onFocus: () => prefetchNavigation(child.path),
              onSelect: () => { prefetchNavigation(child.path); navigate(child.path); } }))} />
        ) : (
          <NavLink key={item.path} to={item.path} end={item.end}
            onPointerEnter={() => prefetchNavigation(item.path)} onFocus={() => prefetchNavigation(item.path)}
            onClick={() => prefetchNavigation(item.path)}
            className={`pill-nav-item ${active ? "is-active" : ""}`}>
            <item.icon size={16} /><span>{item.name}</span>
          </NavLink>
        );
      })}
    </nav>
  );
}
