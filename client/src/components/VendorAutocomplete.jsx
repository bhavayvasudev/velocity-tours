import { useId, useMemo, useRef, useState, useEffect } from 'react';
import { TextInput } from './ui/Field';
import { useVendorHistory } from '../lib/useVendorHistory';
import { vendorSuggestions } from '../lib/vendorHistory';

export default function VendorAutocomplete({ value = '', onChange, onSelect, onBlur, ...props }) {
  const { enabled, entries, registered, remove } = useVendorHistory({ directory: true });
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const listId = useId();
  const root = useRef(null);
  const suggestions = useMemo(() => vendorSuggestions(entries, registered, value), [entries, registered, value]);
  const visible = enabled && open && suggestions.length > 0;
  const selected = active >= 0 && active < suggestions.length ? active : -1;
  useEffect(() => {
    if (visible && selected >= 0) document.getElementById(`${listId}-${selected}`)?.scrollIntoView({ block: 'nearest' });
  }, [listId, selected, visible]);
  const choose = (entry) => { onChange(entry.name); onSelect?.(entry); setOpen(false); setActive(-1); };
  return <div ref={root} className="vendor-autocomplete" onBlur={(event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) { setOpen(false); setActive(-1); onBlur?.(); }
  }}>
    <TextInput {...props} value={value} autoComplete="off" role="combobox" aria-autocomplete="list"
      aria-expanded={visible} aria-controls={visible ? listId : undefined} aria-activedescendant={visible && selected >= 0 ? `${listId}-${selected}` : undefined}
      onFocus={() => { setOpen(true); setActive(-1); }}
      onChange={(event) => { onChange(event.target.value); onSelect?.(null); setActive(-1); setOpen(true); }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault(); setOpen(true);
          setActive((index) => !suggestions.length ? -1 : index < 0 ? (event.key === 'ArrowDown' ? 0 : suggestions.length - 1) : (index + (event.key === 'ArrowDown' ? 1 : -1) + suggestions.length) % suggestions.length);
        } else if (event.key === 'Enter' && visible && selected >= 0) { event.preventDefault(); choose(suggestions[selected]); }
        else if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); setOpen(false); setActive(-1); }
        else if (event.key === 'Tab') setOpen(false);
      }} />
    {visible && <div className="vendor-suggestions-panel">
      <ul id={listId} role="listbox" aria-label="Saved vendors" className="vendor-suggestions">
        {suggestions.map((entry, index) => <li key={entry.name.toLowerCase()} id={`${listId}-${index}`} role="option" aria-selected={selected === index}
          className={selected === index ? 'is-active' : ''} onPointerMove={() => setActive(index)} onMouseDown={(event) => event.preventDefault()} onClick={() => choose(entry)}>
          <span>{entry.name}{entry.id && <small>Registered vendor</small>}</span>
        </li>)}
      </ul>
      <div className="vendor-suggestion-tools">
        <span>{selected >= 0 ? suggestions[selected].name : 'Select a vendor to manage its suggestion'}</span>
        {selected >= 0 && <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => { remove(suggestions[selected].name); setActive(-1); }}>Remove suggestion</button>}
      </div>
      <details className="vendor-suggestion-manage"><summary>Manage suggestions</summary>
        <ul>{suggestions.map((entry) => <li key={entry.name}><span>{entry.name}</span><button type="button" aria-label={`Remove ${entry.name} suggestion`}
          onClick={() => { remove(entry.name); setActive(-1); }}>Remove</button></li>)}</ul>
      </details>
    </div>}
  </div>;
}
