/**
 * Small observable store for site-wide state (`ctx.state`).
 *
 *   ctx.state.get('pinned')                 -> ['string_functional', ...]  (model / set ids)
 *   ctx.state.set('theme', 'dark')          'light' | 'dark' | 'auto'
 *   const off = ctx.state.on('pinned', (value) => ...);   // off() stops listening
 *   ctx.state.pinned, isPinned(id), pin(id), unpin(id), togglePin(id)
 *
 * `pinned`, `theme` and keys starting with "pref." are kept in localStorage (per browser); other keys
 * live in memory only. Storage may be unavailable (private windows, blocked site data), so every access
 * is wrapped in try/catch and the site works without it. index.html reads the same "atlas:theme" key
 * before the first paint.
 */

const PREFIX = 'atlas:';
const DEFAULTS = { pinned: [], theme: 'auto' };
const isPersisted = (key) => Object.prototype.hasOwnProperty.call(DEFAULTS, key) || key.startsWith('pref.');

function readStored(key) {
  try {
    const raw = window.localStorage.getItem(PREFIX + key);
    return raw === null ? undefined : JSON.parse(raw);
  } catch {
    return undefined;
  }
}

function writeStored(key, value) {
  try {
    if (value === undefined) window.localStorage.removeItem(PREFIX + key);
    else window.localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    /* storage unavailable: the value stays in memory for this visit */
  }
}

/** Keep stored values well-formed (they may come from an older version or be edited by hand). */
function validate(key, value) {
  if (key === 'pinned') return Array.isArray(value) ? [...new Set(value.filter((v) => typeof v === 'string' && v))] : [];
  if (key === 'theme') return ['light', 'dark', 'auto'].includes(value) ? value : 'auto';
  return value;
}

const copy = (v) => (Array.isArray(v) ? [...v] : v);

export function createState() {
  const values = new Map();
  const listeners = new Map();

  for (const [key, fallback] of Object.entries(DEFAULTS)) {
    const stored = readStored(key);
    values.set(key, validate(key, stored === undefined ? fallback : stored));
  }

  function emit(key) {
    const value = copy(values.get(key));
    for (const fn of [...(listeners.get(key) || [])]) {
      try {
        fn(value, key);
      } catch (err) {
        console.error(`[atlas] a listener of "${key}" failed:`, err);
      }
    }
  }

  const api = {
    get(key) {
      if (!values.has(key) && isPersisted(key)) {
        const stored = readStored(key);
        if (stored !== undefined) values.set(key, stored);
      }
      return copy(values.get(key));
    },

    set(key, value) {
      const next = validate(key, value);
      if (JSON.stringify(next) === JSON.stringify(values.get(key))) return;
      values.set(key, next);
      if (isPersisted(key)) writeStored(key, next);
      emit(key);
    },

    /** Listen to changes of one key; returns a function that removes the listener. */
    on(key, fn) {
      if (!listeners.has(key)) listeners.set(key, new Set());
      listeners.get(key).add(fn);
      return () => listeners.get(key)?.delete(fn);
    },

    get pinned() {
      return api.get('pinned');
    },
    isPinned(id) {
      return values.get('pinned').includes(id);
    },
    pin(id) {
      if (!api.isPinned(id)) api.set('pinned', [...values.get('pinned'), id]);
    },
    unpin(id) {
      api.set('pinned', values.get('pinned').filter((x) => x !== id));
    },
    togglePin(id) {
      if (api.isPinned(id)) api.unpin(id);
      else api.pin(id);
    },
  };

  // keep several open tabs in step (pins and theme changed in another tab)
  window.addEventListener('storage', (e) => {
    if (!e.key || !e.key.startsWith(PREFIX)) return;
    const key = e.key.slice(PREFIX.length);
    if (!isPersisted(key)) return;
    const stored = readStored(key);
    const next = validate(key, stored === undefined ? DEFAULTS[key] : stored);
    if (JSON.stringify(next) === JSON.stringify(values.get(key))) return;
    values.set(key, next);
    emit(key);
  });

  return api;
}
