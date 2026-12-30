import { cloneElement, useEffect, useState } from 'react';
import { afterPaint } from '../../lib/afterPaint';

let ready;
let pending;
const load = () => pending ||= import('./Dropdown').then((module) => (ready = module.default));

export default function DeferredDropdown(props) {
  const [open, setOpen] = useState(false);
  const [Dropdown, setDropdown] = useState(() => ready);
  useEffect(() => {
    let active = true;
    const cancel = afterPaint(() => { void load().then((component) => { if (active) setDropdown(() => component); }).catch(() => {}); });
    return () => { active = false; cancel(); };
  }, []);
  return Dropdown ? <Dropdown {...props} defaultOpen={open} />
    : cloneElement(props.trigger, { onPress: () => setOpen(true), 'aria-haspopup': 'menu', 'aria-busy': true });
}
