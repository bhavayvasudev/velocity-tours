import { cloneElement, useEffect, useState } from 'react';

let ready;
let pending;
const load = () => pending ||= import('./Dropdown').then((module) => (ready = module.default));

export default function DeferredDropdown(props) {
  const [open, setOpen] = useState(false);
  const [Dropdown, setDropdown] = useState(() => ready);
  useEffect(() => {
    let active = true;
    void load().then((component) => { if (active) setDropdown(() => component); }).catch(() => {});
    return () => { active = false; };
  }, []);
  return Dropdown ? <Dropdown {...props} defaultOpen={open} />
    : cloneElement(props.trigger, { onPress: () => setOpen(true), 'aria-haspopup': 'menu', 'aria-busy': true });
}
