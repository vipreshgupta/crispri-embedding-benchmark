/**
 * Colours (`ctx.colours`), all derived from the CSS tokens in site.css and the group colours in
 * models.yaml, so both themes stay consistent.
 *
 *   token('--accent')     current value of a CSS custom property ('accent' works too)
 *   group(id)             colour of a model group (--g-<id>, set from models.yaml at boot)
 *   model(id)             a model's colour: its own `colour` in models.yaml (hex or '--token'),
 *                         Train Mean -> --tm, Upper Bound -> --ub, Best single -> --muted, otherwise its group's colour
 *   shade(hex, t)         mix from the surface colour (t = 0) to hex (t = 1), in OKLab
 *   mix(a, b, t)          mix two colours in OKLab
 *   textOn(hex)           dark or white text, whichever contrasts more with the background hex
 *   sequential(t)         t in [0, 1] on the --seq-0 / --seq-1 / --seq-2 scale
 *   diverging(t)          t in [-1, 1]: --div-neg (worse) / --div-mid / --div-pos (better)
 *   scale('sequential' | 'diverging', n)   Plotly colorscale [[0, c], ..., [1, c]]
 *   categorical(i)        i-th colour of the --cat-0..9 palette (cycles)
 *   alpha(hex, a)         'rgba(r, g, b, a)'
 *   refresh()             forget cached token values (called on theme change)
 */

/** Models drawn in a reference colour token instead of their group colour (DEVELOPER.md, "Look"). */
// Best single is grey everywhere (matrix rows, bars, drawer, dots), so it never looks like a model group
const REFERENCE_TOKENS = { train_mean: '--tm', upper_bound: '--ub', best_single: '--muted' };

const clamp01 = (x) => Math.min(1, Math.max(0, x));

/** '#rgb' | '#rrggbb' | '#rrggbbaa' | 'rgb(...)' | 'rgba(...)' -> [r, g, b, a] (0-255, a 0-1) or null */
export function parseColour(c) {
  if (!c) return null;
  const s = String(c).trim();
  let m = /^#([0-9a-f]{3,8})$/i.exec(s);
  if (m) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = [...h].map((x) => x + x).join('');
    if (h.length !== 6 && h.length !== 8) return null;
    const n = (i) => parseInt(h.slice(i, i + 2), 16);
    return [n(0), n(2), n(4), h.length === 8 ? n(6) / 255 : 1];
  }
  m = /^rgba?\(([^)]+)\)$/i.exec(s);
  if (m) {
    const parts = m[1].split(/[\s,/]+/).filter(Boolean).map((x) => parseFloat(x));
    if (parts.length >= 3) return [parts[0], parts[1], parts[2], parts.length > 3 ? parts[3] : 1];
  }
  return null;
}

const hex2 = (v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0');
export function toHex([r, g, b]) {
  return `#${hex2(r)}${hex2(g)}${hex2(b)}`;
}

const toLinear = (c) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const fromLinear = (c) => {
  const v = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
  return clamp01(v) * 255;
};

// OKLab (Björn Ottosson) for perceptually even mixing
function toOklab([r, g, b]) {
  const lr = toLinear(r);
  const lg = toLinear(g);
  const lb = toLinear(b);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
function fromOklab([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    fromLinear(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    fromLinear(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    fromLinear(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

/** Mix colour a (t = 0) with colour b (t = 1) in OKLab; returns hex. */
export function mix(a, b, t) {
  const ca = parseColour(a);
  const cb = parseColour(b);
  if (!ca) return b;
  if (!cb) return a;
  const k = clamp01(t);
  const la = toOklab(ca);
  const lb = toOklab(cb);
  return toHex(fromOklab(la.map((v, i) => v + (lb[i] - v) * k)));
}

/** WCAG relative luminance (0-1). */
export function luminance(c) {
  const p = parseColour(c);
  if (!p) return 0;
  const [r, g, b] = p.map((v, i) => (i < 3 ? toLinear(v) : v));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const DARK_TEXT = '#16181d';
const LIGHT_TEXT = '#ffffff';

export function createColours(registry) {
  const cache = new Map();
  const root = () => document.documentElement;

  function token(name) {
    const key = String(name).startsWith('--') ? String(name) : `--${name}`;
    if (!cache.has(key)) cache.set(key, getComputedStyle(root()).getPropertyValue(key).trim());
    return cache.get(key);
  }

  function refresh() {
    cache.clear();
  }

  const isDark = () => root().dataset.theme === 'dark';

  /** Set --g-<group id> for every models.yaml group (slightly lighter in the dark theme). */
  function applyGroups() {
    for (const g of registry.groups()) {
      if (!g.colour || !parseColour(g.colour)) continue;
      const value = isDark() ? mix(g.colour, '#ffffff', 0.14) : g.colour;
      root().style.setProperty(`--g-${g.id}`, value);
    }
    cache.clear();
  }

  function group(id) {
    return token(`--g-${id}`) || registry.group(id)?.colour || token('--muted');
  }

  function model(id) {
    const m = registry.model(id);
    if (m && m.colour) return String(m.colour).startsWith('--') ? token(m.colour) : m.colour;
    if (REFERENCE_TOKENS[id]) return token(REFERENCE_TOKENS[id]);
    if (m && m.group) return group(m.group);
    return token('--muted');
  }

  function shade(hex, t, from) {
    return mix(from || token('--surface'), hex, t);
  }

  function textOn(bg) {
    return contrast(bg, DARK_TEXT) >= contrast(bg, LIGHT_TEXT) ? DARK_TEXT : LIGHT_TEXT;
  }

  function sequential(t) {
    const x = clamp01(Number.isFinite(t) ? t : 0);
    return x <= 0.5 ? mix(token('--seq-0'), token('--seq-1'), x * 2) : mix(token('--seq-1'), token('--seq-2'), (x - 0.5) * 2);
  }

  function diverging(t) {
    const x = Math.max(-1, Math.min(1, Number.isFinite(t) ? t : 0));
    return x < 0 ? mix(token('--div-mid'), token('--div-neg'), -x) : mix(token('--div-mid'), token('--div-pos'), x);
  }

  function scale(kind = 'sequential', n = 9) {
    const steps = Math.max(2, n);
    return Array.from({ length: steps }, (_, i) => {
      const t = i / (steps - 1);
      return [t, kind === 'diverging' ? diverging(t * 2 - 1) : sequential(t)];
    });
  }

  function categorical(i) {
    const k = ((Math.trunc(i) % 10) + 10) % 10;
    return token(`--cat-${k}`);
  }

  function alpha(c, a) {
    const p = parseColour(c);
    return p ? `rgba(${Math.round(p[0])}, ${Math.round(p[1])}, ${Math.round(p[2])}, ${a})` : c;
  }

  return { token, refresh, applyGroups, isDark, group, model, shade, mix, textOn, contrast, luminance, sequential, diverging, scale, categorical, alpha, parse: parseColour, toHex };
}
