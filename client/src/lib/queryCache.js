// Private, bounded, account-scoped memory only. No persistent browser storage.
const entries = new Map();
const pending = new Map();
let account = null;
let generation = 0;
const TTL = 15_000;
const MAX_ENTRIES = 40;
export const hasPendingQueries = () => pending.size > 0;

export function clearQueryCache() {
  generation++;
  entries.clear();
  pending.clear();
}
export function setQueryAccount(id) {
  if (account !== id) { clearQueryCache(); account = id; }
}

function withSignal(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(signal.reason || new DOMException('Aborted', 'AbortError'));
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason || new DOMException('Aborted', 'AbortError'));
    signal.addEventListener('abort', abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

export function readCachedJson(key) {
  const cached = account && entries.get(key);
  return cached && Date.now() - cached.time < TTL ? cached.json : undefined;
}

// Seed only a snapshot assembled from a successful mutation response. All
// other financial snapshots have already been invalidated by apiFetch.
export function seedQueryCache(key, json, expectedAccount) {
  if (!account || account !== expectedAccount) return;
  if (entries.size >= MAX_ENTRIES) entries.delete(entries.keys().next().value);
  entries.set(key, { response: Response.json(json), json, time: Date.now() });
}

export function cachedRequest(key, fetcher, { signal, fresh = false, revalidate = false, decodeJson = false } = {}) {
  if (!account) return fetcher(signal);
  const cached = entries.get(key);
  const age = cached ? Date.now() - cached.time : Infinity;
  // Pages already painted the still-valid decoded snapshot. Refresh aging
  // entries in the background, without a request on every quick revisit.
  if (!fresh && age < TTL && !(revalidate && age >= TTL / 2)) return withSignal(Promise.resolve(cached.response.clone()), signal);
  let request = pending.get(key);
  if (!request) {
    const version = generation;
    request = fetcher().then(async (response) => {
      const json = decodeJson && response.ok ? await response.clone().json() : undefined;
      // Reads begun before an edit/sign-out cannot refill the new cache.
      if (version !== generation) throw new DOMException('Data changed while this request was loading. Retry the request.', 'AbortError');
      if (response.ok) {
        if (entries.size >= MAX_ENTRIES) entries.delete(entries.keys().next().value);
        entries.set(key, { response: response.clone(), json, time: Date.now() });
      }
      return response;
    }).finally(() => { if (pending.get(key) === request) pending.delete(key); });
    pending.set(key, request);
  }
  // Independent bodies/cancellation keep StrictMode aborts from cancelling peers.
  return withSignal(request.then((response) => response.clone()), signal);
}
