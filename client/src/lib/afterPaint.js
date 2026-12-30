// Give the current content a paint opportunity before progressive interaction
// code is discovered/evaluated. This never delays data or usable native UI.
export function afterPaint(callback) {
  let cancelled = false;
  let frame = requestAnimationFrame(() => {
    frame = requestAnimationFrame(() => { if (!cancelled) callback(); });
  });
  return () => { cancelled = true; cancelAnimationFrame(frame); };
}
