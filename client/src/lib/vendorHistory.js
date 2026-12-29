export const VENDOR_HISTORY_LIMIT = 200;
export const cleanVendorName = (name) => typeof name === 'string' ? name.trim().replace(/\s+/g, ' ').slice(0, 200) : '';
const keyForName = (name) => cleanVendorName(name).toLocaleLowerCase('en-IN');

// This deployment is one shared business workspace. The browser origin also
// isolates deployments; user IDs come exclusively from the authenticated session.
export function vendorHistoryKey(user, workspace = 'velocity-tours') {
  return user?.id ? `velocity:vendors:v1:${encodeURIComponent(workspace)}:${encodeURIComponent(user.id)}` : null;
}

function sanitize(entries) {
  if (!Array.isArray(entries)) return [];
  const unique = new Map();
  for (const entry of entries) {
    const name = cleanVendorName(entry?.name);
    if (!name || !Number.isSafeInteger(entry.uses) || entry.uses < 0 || !Number.isFinite(entry.lastUsed) || entry.lastUsed < 0) continue;
    const clean = { name, uses: Math.min(entry.uses, 1000000), lastUsed: entry.lastUsed, ...(entry.hidden ? { hidden: true } : {}) };
    const key = keyForName(name);
    if (!unique.has(key) || clean.lastUsed > unique.get(key).lastUsed) unique.set(key, clean);
  }
  return [...unique.values()].sort((a, b) => b.lastUsed - a.lastUsed).slice(0, VENDOR_HISTORY_LIMIT);
}

export function readVendorHistory(key, storage) {
  if (!key) return [];
  try {
    const data = JSON.parse((storage || window.localStorage).getItem(key));
    return data?.version === 1 ? sanitize(data.entries) : [];
  } catch { return []; }
}

export function writeVendorHistory(key, entries, storage) {
  if (!key) return;
  try { (storage || window.localStorage).setItem(key, JSON.stringify({ version: 1, entries: sanitize(entries) })); }
  catch { /* Private browsing/quota restrictions must never prevent a save. */ }
}

export function rememberVendor(entries, name, now = Date.now()) {
  name = cleanVendorName(name);
  if (!name) return entries;
  const previous = entries.find((entry) => keyForName(entry.name) === keyForName(name));
  return sanitize([{ name, uses: (previous?.uses || 0) + 1, lastUsed: now }, ...entries.filter((entry) => keyForName(entry.name) !== keyForName(name))]);
}

export function removeVendor(entries, name, now = Date.now()) {
  // A name-only tombstone also hides registered suggestions without deleting
  // business records. A subsequent successful use restores the suggestion.
  return sanitize([{ name, uses: 0, lastUsed: now, hidden: true }, ...entries.filter((entry) => keyForName(entry.name) !== keyForName(name))]);
}

export function vendorSuggestions(entries, registered = [], query = '', now = Date.now()) {
  const merged = new Map();
  for (const entry of entries) merged.set(keyForName(entry.name), { ...entry, id: null });
  for (const vendor of registered) {
    const name = cleanVendorName(vendor.name);
    if (!name || !vendor._id) continue;
    const key = keyForName(name);
    const local = merged.get(key);
    // Keep the directory's canonical name and existing ID.
    if (!local?.id) merged.set(key, { uses: 0, lastUsed: 0, ...local, name, id: vendor._id });
  }
  const search = keyForName(query);
  const score = (entry) => Math.log2(1 + entry.uses) + (entry.lastUsed ? 8 / (1 + Math.max(0, now - entry.lastUsed) / 604800000) : 0);
  return [...merged.values()].filter((entry) => !entry.hidden && keyForName(entry.name).includes(search))
    .sort((a, b) => score(b) - score(a) || b.lastUsed - a.lastUsed || a.name.localeCompare(b.name));
}
