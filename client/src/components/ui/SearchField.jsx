import { Search } from "lucide-react";

export default function SearchField({ value, onChange, placeholder = "Search...", className = "" }) {
  return (
    <div className={`search-field ${className}`}>
      <Search size={15} aria-hidden="true" />
      <input type="search" aria-label={placeholder.replace(/\.\.\.$/, "")} value={value}
        onChange={(e) => onChange?.(e.target.value)} placeholder={placeholder} />
    </div>
  );
}
