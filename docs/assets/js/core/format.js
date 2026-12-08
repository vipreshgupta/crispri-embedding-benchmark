/**
 * Number and text formatting (`ctx.format`). Display only - downloads keep the raw numbers.
 *
 *   num(v, digits = 3)       0.624 ; negative numbers use a real minus sign; missing -> '—'
 *   metric(id, v)            num() with the metric's `digits` from metrics.yaml
 *   meanSd({mean, sd}, id)   '0.624 ± 0.004' ('0.624' when there is no SD); also meanSd(mean, sd, id)
 *   pct(v, digits = 1)       0.123 -> '12.3%'
 *   signed(v, digits = 3)    '+0.012' / '−0.012'
 *   int(v)                   1383 -> '1,383'
 *   seeds(n)                 '3 seeds' / '1 seed'
 *   date(iso), dateTime(iso) '8 Dec 2026' / '8 Dec 2026, 14:03'
 *   bytes(n)                 '1.2 MB'
 */

export const MINUS = '−';
export const DASH = '—';

const isNumber = (v) => typeof v === 'number' && Number.isFinite(v);
const intFormat = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });

export function createFormat(registry) {
  const digitsOf = (id) => registry?.metric(id)?.digits ?? 3;

  function num(v, digits = 3) {
    if (!isNumber(v)) return DASH;
    let s = v.toFixed(digits);
    if (/^-0(\.0+)?$/.test(s)) s = s.slice(1); // no "-0.000"
    return s.replace('-', MINUS);
  }

  function metric(id, v) {
    return num(v, digitsOf(id));
  }

  function meanSd(x, sdOrId, maybeId) {
    let m;
    let sd;
    let id;
    if (isNumber(x) || x === null || x === undefined) {
      // meanSd(mean, sd, id)
      m = x;
      sd = isNumber(sdOrId) ? sdOrId : null;
      id = typeof sdOrId === 'string' ? sdOrId : maybeId;
    } else {
      m = x.mean;
      sd = x.sd;
      id = sdOrId;
    }
    if (!isNumber(m)) return DASH;
    const d = id ? digitsOf(id) : 3;
    return isNumber(sd) ? `${num(m, d)} ± ${num(sd, d)}` : num(m, d);
  }

  function pct(v, digits = 1) {
    return isNumber(v) ? `${num(v * 100, digits)}%` : DASH;
  }

  function signed(v, digits = 3) {
    if (!isNumber(v)) return DASH;
    const s = num(v, digits);
    return Number(v.toFixed(digits)) > 0 ? `+${s}` : s;
  }

  function int(v) {
    return isNumber(v) ? intFormat.format(v).replace('-', MINUS) : DASH;
  }

  function seeds(n) {
    return n === 1 ? '1 seed' : `${isNumber(n) ? n : 0} seeds`;
  }

  function toDate(iso) {
    const d = iso instanceof Date ? iso : new Date(iso);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  function date(iso) {
    const d = toDate(iso);
    return d ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : String(iso ?? DASH);
  }

  function dateTime(iso) {
    const d = toDate(iso);
    if (!d) return String(iso ?? DASH);
    const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    return `${date(d)}, ${time}`;
  }

  function bytes(n) {
    if (!isNumber(n)) return DASH;
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  }

  return { num, metric, meanSd, pct, signed, int, seeds, date, dateTime, bytes, digits: digitsOf, dash: DASH, minus: MINUS };
}
