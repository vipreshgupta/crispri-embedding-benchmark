/**
 * Hash router (`ctx.router`). URLs look like  #/<section>/<page>[/<block anchor>][?key=value&...]
 *
 *   ctx.router.current()         -> {section, page, anchor, params}
 *   ctx.router.params()          -> {key: 'value'}  (strings)
 *   ctx.router.setParams({k: v}) merge into the URL without re-rendering (history.replaceState);
 *                                null / '' removes a key. Use it to make a view's state shareable.
 *   ctx.router.go(section, page, params?, anchor?)   navigate (new history entry, page re-renders);
 *                                also go('section/page', params?)
 *   ctx.router.href(section, page, params?, anchor?) -> '#/section/page?...'
 *   ctx.router.onChange(fn)      fn(route, previous) after every navigation
 */

function decode(s) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** '#/single/matrix/top?metric=pds_cosine' -> {section, page, anchor, params} */
export function parseHash(hash) {
  let path = String(hash || '').replace(/^#/, '');
  let query = '';
  const q = path.indexOf('?');
  if (q >= 0) {
    query = path.slice(q + 1);
    path = path.slice(0, q);
  }
  const parts = path.split('/').filter(Boolean).map(decode);
  const params = {};
  for (const [k, v] of new URLSearchParams(query)) params[k] = v;
  return { section: parts[0] || null, page: parts[1] || null, anchor: parts[2] || null, params };
}

/** Inverse of parseHash. Params with null / undefined / '' are left out; arrays are joined with commas. */
export function buildHash(section, page, params = {}, anchor = null) {
  let hash = '#/';
  if (section) {
    hash += encodeURIComponent(section);
    if (page) {
      hash += `/${encodeURIComponent(page)}`;
      if (anchor) hash += `/${encodeURIComponent(anchor)}`;
    }
  }
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) {
    if (v === null || v === undefined || v === '') continue;
    search.set(k, Array.isArray(v) ? v.join(',') : String(v));
  }
  const qs = search.toString();
  return qs ? `${hash}?${qs}` : hash;
}

/** go('a/b', params) and go('a', 'b', params) -> [section, page, params, anchor] */
function routeArgs(section, page, params, anchor) {
  if (typeof section === 'string' && section.includes('/') && (page === undefined || (page && typeof page === 'object'))) {
    const [s, p, a] = section.replace(/^#?\/?/, '').split('/');
    return [s, p, page || {}, a || null];
  }
  return [section, page, params || {}, anchor || null];
}

export function createRouter() {
  const listeners = new Set();
  let last = parseHash(window.location.hash);

  function emit(route, previous) {
    for (const fn of [...listeners]) {
      try {
        fn(route, previous);
      } catch (err) {
        console.error('[atlas] a route listener failed:', err);
      }
    }
  }

  window.addEventListener('hashchange', () => {
    const route = parseHash(window.location.hash);
    const previous = last;
    last = route;
    emit(route, previous);
  });

  const api = {
    current() {
      return parseHash(window.location.hash);
    },

    params() {
      return parseHash(window.location.hash).params;
    },

    setParams(obj, { replace = false } = {}) {
      const cur = parseHash(window.location.hash);
      const params = replace ? {} : { ...cur.params };
      for (const [k, v] of Object.entries(obj || {})) {
        if (v === null || v === undefined || v === '') delete params[k];
        else params[k] = Array.isArray(v) ? v.join(',') : String(v);
      }
      const hash = buildHash(cur.section, cur.page, params, cur.anchor);
      if (hash !== window.location.hash) window.history.replaceState(window.history.state, '', hash);
      last = parseHash(hash);
    },

    /** Replace the current URL (no new history entry, no re-render). */
    replace(section, page, params, anchor) {
      const hash = buildHash(...routeArgs(section, page, params, anchor));
      if (hash !== window.location.hash) window.history.replaceState(window.history.state, '', hash);
      last = parseHash(hash);
    },

    go(section, page, params, anchor) {
      const hash = buildHash(...routeArgs(section, page, params, anchor));
      if (hash === window.location.hash) {
        emit(parseHash(hash), last); // same URL: render again anyway (e.g. chosen from search)
      } else {
        window.location.hash = hash;
      }
    },

    href(section, page, params, anchor) {
      return buildHash(...routeArgs(section, page, params, anchor));
    },

    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
  return api;
}
