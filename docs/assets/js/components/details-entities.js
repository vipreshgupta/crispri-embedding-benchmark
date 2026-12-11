/**
 * Details renderers for models, metrics, results ("cells") and cell lines - the right-hand drawer that
 * opens on every click (core/details.js). This module replaces the minimal fallbacks of the core:
 *
 *   ctx.details.open({type: 'model',  id})                      what the model is, headline numbers,
 *                                                                rank, chosen settings, weights, actions
 *   ctx.details.open({type: 'metric', id})                      definitions, formula, availability,
 *                                                                top models, Upper Bound per line
 *   ctx.details.open({type: 'cell',   set, metric, line})       one number: seeds, rank, references,
 *                                                                gap closed, notes, the four lines
 *   ctx.details.open({type: 'line',   line})                    the cell line's data in plain words
 *
 * Everything is read from the registries (models.yaml, metrics.yaml, site.yaml) and docs/data/; nothing
 * about particular models or metrics is hard-coded except the three reference rows every page uses
 * (Train Mean, Best single, Upper Bound). The headline metrics of the model view can be changed with
 * site.yaml `details: {main_metrics: [...]}`.
 *
 * Colours are CSS custom properties (group colours --g-<group>, --tm, --ub, --good, --bad), so an open
 * drawer stays correct when the theme changes. Styles: assets/css/components/details.css (loaded here).
 */
import { registerDetails, kv, section } from '../core/details.js';
import { el } from '../core/ui.js';

// ---- constants -----------------------------------------------------------------------------------

/** Reference rows (ids in models.yaml) that every comparison uses. */
const TRAIN_MEAN = 'train_mean';
const BEST_SINGLE = 'best_single';
const UPPER_BOUND = 'upper_bound';

/** Default headline metrics of the model view (site.yaml `details.main_metrics` overrides them). */
const DEFAULT_MAIN_METRICS = ['pds_cosine', 'delta_pearson', 'pooled_r2', 'de_wilcoxon_overlap', 'vcc_score'];

/** The metric models are ranked by in the model view. */
const RANK_METRIC = 'pds_cosine';

/** Plain names of the model kinds (plural, for "3rd of 20 ..."). */
const KIND_PLURAL = {
  single: 'single embeddings',
  fusion: 'fusion methods',
  baseline: 'baselines',
  reference: 'references',
  control: 'control runs',
};
/** Tooltips of the models.yaml flags. */
const FLAG_TITLES = {
  secondary: 'Hidden by default in the matrices ("show all" shows it)',
  experimental: 'Experimental run',
  hidden_in_matrix: 'Not shown in the benchmark matrices ("show all" shows it)',
  known_issue: 'This run has a known issue: its numbers are not a result (see the description)',
};
const KIND_SINGULAR = {
  single: 'Single embedding',
  fusion: 'Fusion method',
  baseline: 'Baseline',
  reference: 'Reference',
  control: 'Control run',
};

// ---- styles --------------------------------------------------------------------------------------

/** Load assets/css/components/details.css once (index.html only links site.css). */
function ensureStyles() {
  if (document.querySelector('link[data-atlas-css="details"]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = new URL('../../css/components/details.css', import.meta.url).href;
  link.dataset.atlasCss = 'details';
  document.head.append(link);
}
ensureStyles();

// ---- small helpers -------------------------------------------------------------------------------

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** Resolve a promise to its value, or to null (the error is kept in `errors`). */
async function soft(promise, errors) {
  try {
    return await promise;
  } catch (err) {
    if (errors) errors.push(err.message || String(err));
    return null;
  }
}

/** Ordinal: 1 -> '1st', 2 -> '2nd', 11 -> '11th'. */
function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
}

/**
 * A model's colour as a CSS value that follows the theme: its own colour, the reference tokens
 * (--tm, --ub) or the group variable --g-<group> set by ctx.colours.applyGroups().
 */
function colourVar(ctx, id) {
  const m = ctx.registry.model(id);
  if (m && m.colour) return String(m.colour).startsWith('--') ? `var(${m.colour})` : m.colour;
  const resolved = ctx.colours.model(id);
  for (const token of ['--tm', '--ub', '--muted']) if (resolved && resolved === ctx.colours.token(token)) return `var(${token})`;
  if (m && m.group) return `var(--g-${m.group}, ${m.groupColour || 'var(--muted)'})`;
  return 'var(--muted)';
}

/** Small coloured dot for a model. */
function dot(ctx, id) {
  return el('span', { class: 'swatch swatch--dot', style: { '--swatch': colourVar(ctx, id) }, 'aria-hidden': 'true' });
}

/** Small pill. kind: '' | 'accent' | 'good' | 'bad' | 'warn' | 'tm' | 'ub' */
function pill(text, kind = '', title = null) {
  return el('span', { class: ['dx-pill', kind && `dx-pill--${kind}`], title }, text);
}

/** "Is a better than b" for a metric, from its direction. */
function better(ctx, metric, a, b) {
  return ctx.registry.metric(metric)?.direction === 'lower' ? a < b : a > b;
}

/** Signed difference as a coloured span (green = better for the metric, red = worse). */
function diffNode(ctx, metric, d) {
  const f = ctx.format;
  if (!isNum(d)) return el('span', { class: 'dx-muted' }, f.dash);
  const digits = f.digits(metric);
  const rounded = Number(d.toFixed(digits));
  const good = rounded !== 0 && better(ctx, metric, d, 0);
  const bad = rounded !== 0 && !good;
  return el('span', { class: ['dx-diff', good && 'is-good', bad && 'is-bad'] }, f.signed(d, digits));
}

/** Mean ± SD as two stacked parts (for narrow tables); single seed marked. */
function valueNode(ctx, v, metric, { compact = false } = {}) {
  const f = ctx.format;
  if (!v) return el('span', { class: 'dx-muted' }, f.dash);
  const one = v.nSeeds === 1;
  return el('span', { class: ['dx-val', compact && 'dx-val--compact'] },
    el('span', { class: 'dx-val-mean' }, f.metric(metric, v.mean),
      one ? el('sup', { class: 'dx-one', title: 'One seed only, so no SD' }, '1') : null),
    isNum(v.sd) ? el('span', { class: 'dx-val-sd' }, `± ${f.metric(metric, v.sd)}`) : null);
}

/** Markdown prose block. */
function prose(ctx, text, cls = '') {
  const box = el('div', { class: ['prose', 'prose--sm', cls] });
  ctx.md.render(box, String(text ?? ''));
  return box;
}

/**
 * First page with a block of `type` whose sets / references include `id` (or any such block). The home page
 * (an overview of everything) is only used when no other page has such a block.
 */
function pageWith(ctx, type, id) {
  const r = ctx.registry;
  const home = r.defaultPage();
  const isHome = (s, page) => Boolean(home) && home.section.id === s.id && home.page.id === page.id;
  let first = null;
  let homeHit = null;
  for (const { section: s, page } of r.pages()) {
    for (const block of page.blocks) {
      if (type && block.type !== type) continue;
      const hit = { section: s, page, block };
      if (!id) {
        if (!isHome(s, page)) return hit;
        if (!first) first = hit;
        continue;
      }
      const ids = new Set([
        ...(block.sets ? safeIds(r, block.sets) : []),
        ...(Array.isArray(block.references) ? block.references : []),
      ]);
      if (ids.has(id)) {
        if (!isHome(s, page)) return hit;
        if (!homeHit) homeHit = hit;
      }
    }
  }
  return id ? homeHit : first;
}

/** First page with a block for which pred(block) is true: {section, page, block} or null. */
function pageWhere(ctx, pred) {
  for (const { section: s, page } of ctx.registry.pages()) {
    const block = page.blocks.find((b) => {
      try {
        return pred(b);
      } catch {
        return false;
      }
    });
    if (block) return { section: s, page, block };
  }
  return null;
}

function safeIds(r, spec) {
  try {
    return r.ids(spec);
  } catch {
    return [];
  }
}

/** A button that closes the drawer and goes to a page. */
function goButton(ctx, label, hit, params, iconName = 'arrow-right') {
  if (!hit) return null;
  return ctx.ui.button({
    label,
    icon: iconName,
    small: true,
    title: `${hit.section.label} › ${hit.page.label}`,
    onClick: () => {
      ctx.details.close();
      ctx.router.go(hit.section.id, hit.page.id, params || {});
    },
  });
}

/** Line ids in display order. */
const lineIds = (ctx) => ctx.registry.lines().map((l) => l.id);

/** Header strip: colour bar + text + optional extra nodes. */
function headStrip(colour, ...children) {
  return el('div', { class: 'dx-head', style: { '--dx-colour': colour } }, ...children);
}

/** Section with a small heading and an optional hint line under it. */
function dsec(title, hint, ...children) {
  return section(title, hint ? el('p', { class: 'dx-hint' }, hint) : null, ...children);
}

/** Compact table: head = [labels], rows = [[cells]] (cells: string | Node | {node, cls}). */
function table(head, rows, cls = '') {
  const cell = (tag, c, i) => {
    const isObj = c && typeof c === 'object' && !(c instanceof Node);
    const content = isObj ? c.node : c;
    return el(tag, { class: [i > 0 && 'num', isObj && c.cls], title: isObj ? c.title : null, scope: tag === 'th' ? 'col' : null }, content ?? '');
  };
  return el('div', { class: 'table-wrap dx-table-wrap' },
    el('table', { class: ['dx-table', cls] },
      head ? el('thead', {}, el('tr', {}, head.map((h, i) => cell('th', h, i)))) : null,
      el('tbody', {}, rows.map((r) => el('tr', {}, r.map((c, i) => cell(i === 0 ? 'th' : 'td', c, i)))))));
}

/** Make a node open a result (cell) on click, with the default tooltip. */
function bindCell(ctx, node, set, metric, line) {
  ctx.ui.bind(node, { type: 'cell', set, metric, line });
  return node;
}

/** Headline metrics: site.yaml details.main_metrics or the default list, filtered to known metrics. */
function mainMetrics(ctx) {
  const wanted = ctx.config?.site?.details?.main_metrics || DEFAULT_MAIN_METRICS;
  const r = ctx.registry;
  return wanted.filter((id) => !r.metrics().length || r.metric(id));
}

/** Models of the same kind as `m` (controls: of the same base run), for ranks. */
function peers(ctx, m) {
  if (m.kind === 'control') return ctx.registry.models({ kind: 'control', base: m.base });
  return ctx.registry.models({ kind: m.kind });
}

function peersLabel(ctx, m) {
  if (m.kind === 'control') return `control runs of ${ctx.registry.label(m.base)}`;
  return KIND_PLURAL[m.kind] || 'models';
}

/** Short text for a settings label (settings.json `labels`), else the raw value. */
function labelOf(settings, kind, value) {
  const map = settings?.labels?.[kind];
  if (map && Object.prototype.hasOwnProperty.call(map, value)) return map[value];
  return value === null || value === undefined ? '' : String(value);
}

/** {pca: 50, dropout: 0.1} -> 'pca 50 · dropout 0.1' */
function candidateText(ctx, obj) {
  if (!obj || typeof obj !== 'object') return '';
  // numbers as written in the run's settings (0.1, 0.0001, 50), not rounded to a fixed number of digits
  const show = (v) => (isNum(v) ? String(v).replace('-', ctx.format.minus) : String(v));
  return Object.entries(obj).map(([k, v]) => `${k.replace(/_/g, ' ')} ${show(v)}`).join(' · ');
}

// =================================================================================================
// model
// =================================================================================================

registerDetails('model', async (box, e, ctx) => {
  const r = ctx.registry;
  const f = ctx.format;
  const m = r.model(e.id);
  if (!m) {
    box.append(ctx.ui.note(`There is no model "${e.id}" in models.yaml.`, 'warn'));
    return;
  }
  const errors = [];
  const [scores, settings, attention] = await Promise.all([
    soft(ctx.data.scores(), errors),
    soft(ctx.data.settings(), null),
    soft(ctx.data.attention(), null),
  ]);
  const lines = lineIds(ctx);
  const colour = colourVar(ctx, m.id);

  // ---- head: colour strip with the description, flags, line restriction and rank -------------------
  const flags = [...m.flags].sort((a, b) => (b === 'known_issue') - (a === 'known_issue'))
    .map((flag) => pill(flag.replace(/_/g, ' '), flag === 'experimental' || flag === 'known_issue' ? 'warn' : '', FLAG_TITLES[flag]));
  if (m.lines) flags.unshift(pill(`${m.lines.map((l) => r.lineLabel(l)).join(', ')} only`, 'warn', 'Run on these cell lines only'));
  const headMain = el('div', { class: 'dx-head-main' },
    m.description ? prose(ctx, m.description, 'dx-lead') : null,
    flags.length ? el('div', { class: 'dx-pills' }, flags) : null);
  box.append(headStrip(colour, headMain));

  // ---- actions -------------------------------------------------------------------------------------
  const compare = pageWith(ctx, 'compare-models');
  const matrix = pageWith(ctx, 'benchmark-matrix', m.id);
  const other = matrix ? null : pageWith(ctx, null, m.id);
  box.append(el('div', { class: 'dx-actions' },
    ctx.ui.pinButton(m.id),
    m.id !== TRAIN_MEAN && r.model(TRAIN_MEAN) ? goButton(ctx, `Compare with ${r.label(TRAIN_MEAN)}`, compare, { a: TRAIN_MEAN, b: m.id, line: m.lines?.[0] }) : null,
    matrix ? goButton(ctx, 'Show in matrix', matrix, {}, 'grid') : goButton(ctx, `Show on “${other?.page.label}”`, other, {}, 'grid')));

  if (!scores) {
    box.append(ctx.ui.note(errors[0] || 'The scores could not be loaded.', 'warn'));
  } else {
    // ---- headline table: main metrics x (all lines, each line) -------------------------------------
    const metrics = mainMetrics(ctx).filter((id) => scores.has(m.id, id));
    if (metrics.length) {
      let anyOne = false;
      const rows = metrics.map((metric) => {
        const label = ctx.ui.link({ type: 'metric', id: metric }, r.label(metric));
        return [label, ...['all', ...lines].map((line) => {
          if (line !== 'all' && !r.available(m.id, line)) return { node: el('span', { class: 'dx-muted' }, f.dash), title: 'Not run on this line' };
          const v = scores.value(m.id, line, metric);
          if (v && v.nSeeds === 1) anyOne = true;
          const node = valueNode(ctx, v, metric, { compact: true });
          if (v) bindCell(ctx, node, m.id, metric, line);
          return { node, cls: line === 'all' ? 'dx-col-all' : '' };
        })];
      });
      box.append(dsec('Headline results', 'Mean over the test knockdowns, ± SD over the split seeds. Click a number for its details.',
        table(['Metric', 'All lines', ...lines.map((l) => r.lineLabel(l))], rows, 'dx-table--headline'),
        anyOne ? el('p', { class: 'dx-foot' }, el('sup', { class: 'dx-one' }, '1'), ' one seed only (no SD).') : null));
    } else {
      box.append(ctx.ui.note('No headline metrics for this model in scores.json.', 'info'));
    }

    // ---- rank among the models of the same kind (shown in the head strip) ---------------------------
    if (m.kind !== 'reference' && scores.has(m.id, RANK_METRIC)) {
      // a model run on one line only is ranked on that line (its "all lines" value is that line's)
      const rankLine = m.lines && m.lines.length === 1 ? m.lines[0] : 'all';
      const group = peers(ctx, m).filter((p) => (rankLine === 'all' ? !p.lines || p.lines.length === lines.length || p.id === m.id : r.available(p.id, rankLine)));
      const ranks = scores.rank(group.map((p) => p.id), RANK_METRIC, rankLine);
      const rank = ranks.get(m.id);
      if (rank && ranks.size > 1) {
        headMain.append(el('p', { class: 'dx-rank' },
          el('strong', {}, ordinal(rank)), ` of ${ranks.size} ${peersLabel(ctx, m)} on `,
          ctx.ui.entity({ type: 'metric', id: RANK_METRIC }, r.label(RANK_METRIC)),
          m.lines && m.lines.length < lines.length ? ` (${m.lines.map((l) => r.lineLabel(l)).join(', ')})` : ' (mean of the lines)'));
      }
    }

    // ---- control runs: difference to the base run ---------------------------------------------------
    if (m.kind === 'control' && m.base) box.append(controlSection(ctx, scores, m, lines));
  }

  // ---- chosen settings, weights ---------------------------------------------------------------------
  if (settings) {
    const node = settingsSection(ctx, settings, m, lines);
    if (node) box.append(node);
  }
  const weights = weightsSection(ctx, attention, settings, m, lines);
  if (weights) box.append(weights);

  // ---- longer text, facts, notes ----------------------------------------------------------------------
  if (m.details) box.append(section('Details', prose(ctx, m.details)));
  box.append(section('About', kv([
    ['Kind', KIND_SINGULAR[m.kind] || m.kind],
    ['Group', m.groupLabel],
    ['Source', m.source],
    ['Dimensions', isNum(m.dims) ? f.int(m.dims) : m.dims],
    ['Variants', m.variants],
    ['Technique', m.technique],
    ['Head', m.head],
    ['Based on', m.base ? ctx.ui.link({ type: 'model', id: m.base }) : null],
    ['Change', m.variant],
    ['Cell lines', m.lines ? m.lines.map((l) => r.lineLabel(l)) : 'all'],
    ['Id', el('code', {}, m.id)],
  ])));
  const note = scores?.note(m.id);
  if (note) box.append(section('Data notes', el('p', { class: 'dx-note-text' }, note)));
}, {
  kicker: 'Model',
  title: (e, ctx) => ctx.registry.label(e.id),
  subtitle: (e, ctx) => {
    const m = ctx.registry.model(e.id);
    if (!m) return '';
    const kind = KIND_SINGULAR[m.kind] || m.kind;
    // "Control run · Control runs" says the same twice: then the kind alone
    const g = String(m.groupLabel || '').toLowerCase();
    const same = !g || g.startsWith(kind.toLowerCase()) || g === (KIND_PLURAL[m.kind] || '').toLowerCase() || g === `${kind.toLowerCase()}s`;
    return same ? kind : `${kind} · ${m.groupLabel}`;
  },
});

/** Control run vs its base run: seed-paired differences of the headline metrics. */
function controlSection(ctx, scores, m, lines) {
  const r = ctx.registry;
  const metrics = mainMetrics(ctx).filter((id) => scores.has(m.id, id) && scores.has(m.base, id));
  if (!metrics.length) return ctx.ui.note(`No metric is available for both this run and ${r.label(m.base)}.`, 'info');
  let paired = 0;
  let unpaired = 0;
  const seedsUsed = new Set();
  const rows = metrics.map((metric) => [
    ctx.ui.link({ type: 'metric', id: metric }, r.label(metric)),
    ...['all', ...lines].map((line) => {
      // paired by split seed; the 4-line mean only when both runs average the same lines (core/data.js)
      const d = scores.pairedDelta(m.id, m.base, metric, line);
      if (!d) return el('span', { class: 'dx-muted' }, ctx.format.dash);
      if (d.paired) {
        d.seeds.forEach((s) => seedsUsed.add(s));
        paired += 1;
      } else {
        unpaired += 1;
      }
      const node = diffNode(ctx, metric, d.mean);
      return { node, cls: line === 'all' ? 'dx-col-all' : '' };
    }),
  ]);
  const seeds = [...seedsUsed].sort((a, b) => a - b);
  const hint = paired
    ? `This run minus ${r.label(m.base)}, on the same split seed${seeds.length === 1 ? '' : 's'} (${seeds.join(', ')}). Green = the change helped.`
    : `This run minus ${r.label(m.base)} (difference of means). Green = the change helped.`;
  return dsec('Difference to the base run', hint,
    el('div', { class: 'dx-base' }, 'Base: ', ctx.ui.entity({ type: 'model', id: m.base }), m.variant ? el('span', { class: 'dx-muted' }, ` · change: ${m.variant}`) : null),
    table(['Metric', 'All lines', ...lines.map((l) => r.lineLabel(l))], rows, 'dx-table--headline'),
    unpaired && paired ? el('p', { class: 'dx-foot' }, `${unpaired} value${unpaired === 1 ? '' : 's'} without a shared seed: difference of means.`) : null);
}

/** "What the model chose" per line from settings.json. */
function settingsSection(ctx, settings, m, lines) {
  const r = ctx.registry;
  const f = ctx.format;
  const single = settings.single?.[m.id];
  const fusion = settings.fusion?.[m.id];
  if (!single && !fusion) return null;
  const rows = [];
  for (const line of lines) {
    const s = (single || fusion)[line]?.summary;
    if (!s) continue;
    const n = s.n_folds;
    const of = (k) => (isNum(k) && isNum(n) ? ` · ${k}/${n}` : '');
    const chips = [];
    if (single) {
      // head share: kNN vs ridge (and the Train Mean fallback, if any)
      const heads = Object.entries(s.head || {}).sort((a, b) => b[1] - a[1]);
      for (const [head, share] of heads) chips.push(pill(`${labelOf(settings, 'head', head)} ${f.pct(share, 0)}`, head === 'knn' ? 'accent' : ''));
      if (s.param_mode !== undefined && s.param_mode !== null) {
        const name = labelOf(settings, 'param', s.param_mode_head) || 'parameter';
        const count = s.params?.[s.param_mode_head]?.[String(s.param_mode)];
        chips.push(pill(`${name} = ${s.param_mode}${of(count)}`));
      }
      const models = Object.entries(s.models || {});
      if (models.length > 1 || (models.length === 1 && models[0][0] !== m.id)) {
        // Best single: which embedding was chosen
        for (const [id, k] of models.sort((a, b) => b[1] - a[1])) chips.push(pill(`${r.label(id)}${of(k)}`, '', 'Embedding chosen in these folds'));
      }
      const variant = labelOf(settings, 'variant', s.variant_mode);
      const vCount = s.variants?.[s.variant_mode];
      const nVariants = Object.keys(s.variants || {}).length;
      const post = labelOf(settings, 'post', s.post_mode);
      rows.push(el('div', { class: 'dx-set-row' },
        el('div', { class: 'dx-set-line' }, r.lineLabel(line)),
        el('div', { class: 'dx-set-body' },
          el('div', { class: 'dx-pills' }, chips),
          variant && nVariants ? el('div', { class: 'dx-set-text' }, el('span', { class: 'dx-muted' }, nVariants > 1 ? 'Most common variant: ' : 'Variant: '), variant, nVariants > 1 ? el('span', { class: 'dx-muted' }, of(vCount)) : null) : null,
          post ? el('div', { class: 'dx-set-text' }, el('span', { class: 'dx-muted' }, 'Preprocessing: '), post, el('span', { class: 'dx-muted' }, of(s.posts?.[s.post_mode]))) : null)));
    } else {
      const cand = candidateText(ctx, s.candidate_mode);
      if (cand) chips.push(pill(cand, 'accent', 'Most common candidate setting'));
      if (s.head_param_mode !== undefined && s.head_param_mode !== null) {
        // kNN heads tune k, ridge heads alpha (settings.json labels.param); other heads: 'head parameter'
        const head = m.head || r.model(m.base)?.head || '';
        const headKind = ['knn', 'ridge'].find((h) => String(head).includes(h));
        const name = headKind ? labelOf(settings, 'param', headKind) : 'head parameter';
        chips.push(pill(`${name} = ${s.head_param_mode}${of(s.head_param?.[String(s.head_param_mode)])}`));
      }
      if (s.epochs && isNum(s.epochs.mean)) {
        chips.push(pill(`epochs ${f.num(s.epochs.mean, 0)} (${f.int(s.epochs.min)}–${f.int(s.epochs.max)})`, '', 'Mean (range) of the final network\'s epochs over the folds'));
      }
      if (!chips.length) chips.push(el('span', { class: 'dx-muted' }, 'No tuned settings.'));
      rows.push(el('div', { class: 'dx-set-row' },
        el('div', { class: 'dx-set-line' }, r.lineLabel(line)),
        el('div', { class: 'dx-set-body' }, el('div', { class: 'dx-pills' }, chips))));
    }
  }
  if (!rows.length) return null;
  const n = (single || fusion)[lines.find((l) => (single || fusion)[l])]?.summary?.n_folds;
  const hint = single
    ? `Chosen in the inner cross-validation of each outer fold${isNum(n) ? ` (${n} folds per line)` : ''}: head, its parameter, the model variant and the preprocessing; the most common choice is shown.`
    : `Chosen in the inner cross-validation of each outer fold${isNum(n) ? ` (${n} folds per line)` : ''}; the most common choice is shown.`;
  // the page with the per-fold table of these settings (a data-table block reading settings-single / -fusion)
  const every = pageWhere(ctx, (b) => b.type === 'data-table' && b.source_data === (single ? 'settings-single' : 'settings-fusion'));
  return dsec('Chosen settings', hint, el('div', { class: 'dx-set' }, rows),
    every ? el('div', { class: 'dx-more' }, goButton(ctx, 'Every fold', every, {})) : null);
}

/** Per-embedding weights: attention.json (learned networks) or settings.json weights_mean. */
function weightsSection(ctx, attention, settings, m, lines) {
  const r = ctx.registry;
  const f = ctx.format;
  let perLine = null;
  let source = '';
  const att = attention?.weights?.[m.id];
  if (att) {
    perLine = Object.fromEntries(lines.filter((l) => att[l]?.mean).map((l) => [l, att[l].mean]));
    source = attention.notes?.weights || '';
  } else {
    const fus = settings?.fusion?.[m.id];
    if (fus) {
      perLine = Object.fromEntries(lines.filter((l) => fus[l]?.summary?.weights_mean).map((l) => [l, fus[l].summary.weights_mean]));
      source = 'Mean over the folds of the per-embedding weights recorded by the run (kernel / MKL weights, or the stacking weights of the chosen head parameter).';
    }
  }
  if (!perLine || !Object.keys(perLine).length) return null;
  const usedLines = Object.keys(perLine);
  const views = [...new Set(usedLines.flatMap((l) => Object.keys(perLine[l])))];
  const avg = views.map((v) => {
    const xs = usedLines.map((l) => perLine[l][v]).filter(isNum);
    return { view: v, mean: xs.length ? mean(xs) : null };
  }).sort((a, b) => (b.mean ?? -1) - (a.mean ?? -1));
  const max = Math.max(...avg.map((a) => a.mean ?? 0), 1e-9);
  const equal = avg.every((a) => isNum(a.mean) && Math.abs(a.mean - avg[0].mean) < 1e-3);
  const rows = avg.map(({ view, mean: w }) => {
    const row = el('div', { class: 'dx-bar-row' },
      el('span', { class: 'dx-bar-label' }, dot(ctx, view), r.label(view)),
      el('span', { class: 'dx-bar-track' }, el('span', { class: 'dx-bar', style: { width: `${Math.max(0, (w ?? 0) / max) * 100}%`, '--dx-colour': colourVar(ctx, view) } })),
      el('span', { class: 'dx-bar-value' }, f.num(w, 3)));
    ctx.ui.bind(row, { type: 'model', id: view }, () => ({
      title: r.label(view),
      subtitle: `Weight in ${r.label(m.id)}`,
      colour: ctx.colours.model(view),
      rows: [['Mean of the lines', f.num(w, 3), { strong: true }], ...usedLines.map((l) => [r.lineLabel(l), f.num(perLine[l][view], 3)])],
    }));
    return row;
  });
  const hint = `Mean weight of each embedding${usedLines.length > 1 ? ` over ${usedLines.length} lines` : ` (${r.lineLabel(usedLines[0])})`}; hover a bar for each line.${equal ? ' All weights are equal here.' : ''}`;
  return dsec('Embedding weights', hint, el('div', { class: 'dx-bars' }, rows),
    source ? el('p', { class: 'dx-foot' }, source) : null);
}

// =================================================================================================
// metric
// =================================================================================================

registerDetails('metric', async (box, e, ctx) => {
  const r = ctx.registry;
  const f = ctx.format;
  const m = r.metric(e.id);
  if (!m) {
    box.append(ctx.ui.note(`There is no metric "${e.id}" in metrics.yaml.`, 'warn'));
    return;
  }
  const group = r.metricGroup(m.group);
  const lines = lineIds(ctx);

  // ---- head: group, question, badges ------------------------------------------------------------------
  const badges = [
    pill(m.direction === 'lower' ? '↓ lower is better' : '↑ higher is better', 'accent'),
    m.vcc ? pill('VCC metric', '', 'One of the Virtual Cell Challenge metrics') : null,
    m.ceiling ? pill('Upper Bound defined', 'ub', 'Cell Eval 2 defines a data ceiling for this metric') : null,
  ];
  box.append(headStrip('var(--accent)',
    el('div', { class: 'dx-head-main' },
      el('div', { class: 'dx-head-kind' }, group?.label || m.groupLabel || 'Metric'),
      group?.question && !String(m.definition || '').toLowerCase().includes(group.question.toLowerCase().replace(/\?$/, '')) ? el('div', { class: 'dx-question' }, group.question) : null,
      el('div', { class: 'dx-pills' }, badges))));

  // ---- definition: plain words, then precisely ------------------------------------------------------
  if (m.definition) {
    const parts = String(m.definition).split(/\n\s*\n(?=\s*Precisely)/);
    box.append(prose(ctx, parts[0], 'dx-lead'));
    if (m.formula) box.append(el('div', { class: 'dx-formula' }, ctx.md.tex(el('div', { class: 'math-display' }), m.formula, true)));
    if (parts[1]) box.append(section('Precisely', prose(ctx, parts[1].replace(/^\s*Precisely:?\s*/, ''))));
  } else if (m.formula) {
    box.append(el('div', { class: 'dx-formula' }, ctx.md.tex(el('div', { class: 'math-display' }), m.formula, true)));
  }

  const rangeText = Array.isArray(m.range)
    ? `${isNum(m.range[0]) ? f.num(m.range[0], 0) : '−∞'} to ${isNum(m.range[1]) ? f.num(m.range[1], 0) : '∞'}`
    : m.range;
  box.append(section('About', kv([
    ['Better', m.direction === 'lower' ? 'Lower' : 'Higher'],
    ['Range', rangeText],
    ['Chance', isNum(m.chance) ? `${f.metric(m.id, m.chance)} (an uninformed guess)` : 'no fixed value'],
    ['Digits shown', String(m.digits)],
    ['Source', m.source],
    ['Id', el('code', {}, m.id)],
  ])));

  if (m.group === 'alignment') {
    await alignmentMetric(box, ctx, m, lines);
  } else {
    const errors = [];
    const scores = await soft(ctx.data.scores(), errors);
    if (!scores) box.append(ctx.ui.note(errors[0] || 'The scores could not be loaded.', 'warn'));
    else scoresMetric(box, ctx, scores, m, lines);
  }
  if (m.notes) box.append(section('Notes', prose(ctx, m.notes)));
}, {
  kicker: 'Metric',
  title: (e, ctx) => ctx.registry.label(e.id),
  subtitle: (e, ctx) => {
    const m = ctx.registry.metric(e.id);
    return m && m.short !== m.label ? m.short : '';
  },
});

/** Availability, top 5 and Upper Bound of a scores.json metric. */
function scoresMetric(box, ctx, scores, m, lines) {
  const r = ctx.registry;
  const f = ctx.format;
  // ---- which sets have it, by kind and number of seeds ----------------------------------------------
  const kinds = ['single', 'fusion', 'baseline', 'reference', 'control'];
  const rows = [];
  for (const kind of kinds) {
    const models = r.models({ kind });
    if (!models.length) continue;
    const have = models.filter((x) => scores.has(x.id, m.id));
    const seedCounts = have.map((x) => Math.max(0, ...scores.linesOf(x.id, m.id).map((l) => scores.value(x.id, l, m.id)?.nSeeds || 0)));
    const multi = seedCounts.filter((n) => n > 1).length;
    const one = seedCounts.filter((n) => n === 1).length;
    rows.push([KIND_SINGULAR[kind] ? `${KIND_PLURAL[kind][0].toUpperCase()}${KIND_PLURAL[kind].slice(1)}` : kind,
      `${f.int(have.length)} / ${f.int(models.length)}`,
      multi ? f.int(multi) : { node: el('span', { class: 'dx-muted' }, '0') },
      one ? { node: el('span', { class: 'dx-warn-text' }, f.int(one)) } : { node: el('span', { class: 'dx-muted' }, '0') }]);
  }
  box.append(dsec('Who has it', 'Models with a value for this metric, and how many of them have it for several split seeds or for one seed only.',
    table(['', 'With values', 'Several seeds', 'One seed'], rows)));

  // ---- top 5 on the 4-line mean (single embeddings and fusions run on every line) -------------------
  const pool = r.models({ kinds: ['single', 'fusion'] }).filter((x) => !x.lines || x.lines.length >= lines.length);
  const ranks = scores.rank(pool.map((x) => x.id), m.id, 'all');
  const top = [...ranks.entries()].sort((a, b) => a[1] - b[1]).slice(0, 5);
  if (top.length) {
    const list = el('ol', { class: 'dx-top' }, top.map(([id, rank]) => {
      const v = scores.value(id, 'all', m.id);
      const row = el('li', { class: 'dx-top-row' },
        el('span', { class: 'dx-top-rank' }, String(rank)),
        el('span', { class: 'dx-top-label' }, dot(ctx, id), r.label(id)),
        valueNode(ctx, v, m.id));
      return bindCell(ctx, row, id, m.id, 'all');
    }));
    const refs = [TRAIN_MEAN, BEST_SINGLE].filter((id) => scores.value(id, 'all', m.id));
    box.append(dsec('Top 5 on this metric', `Single embeddings and fusions, mean of the ${lines.length} lines. Click a row for the result.`, list,
      refs.length ? el('div', { class: 'dx-refs' }, refs.map((id) => bindCell(ctx, el('span', { class: 'dx-ref' }, dot(ctx, id), `${r.label(id)} `, valueNode(ctx, scores.value(id, 'all', m.id), m.id)), id, m.id, 'all'))) : null));
  }

  // ---- Upper Bound per line ------------------------------------------------------------------------------
  if (scores.has(UPPER_BOUND, m.id)) {
    const ubRows = lines.map((line) => {
      const v = scores.value(UPPER_BOUND, line, m.id);
      const node = valueNode(ctx, v, m.id);
      if (v) bindCell(ctx, node, UPPER_BOUND, m.id, line);
      return [r.lineLabel(line), node];
    });
    box.append(dsec(r.label(UPPER_BOUND), 'The data ceiling: how well one half of the real cells predicts the other half (± SD over the half-split seeds).',
      table(['Line', 'Value'], ubRows)));
  } else if (m.ceiling) {
    box.append(ctx.ui.note(`${r.label(UPPER_BOUND)} values are not in scores.json yet.`, 'info'));
  }
}

/** Top spaces and chance per line of an alignment metric (alignment.json). */
async function alignmentMetric(box, ctx, m, lines) {
  const r = ctx.registry;
  const f = ctx.format;
  const al = await soft(ctx.data.alignment());
  if (!al) {
    box.append(ctx.ui.note('alignment.json could not be loaded.', 'warn'));
    return;
  }
  const rows = (al.response || []).filter((x) => x.metric === m.id && isNum(x.value));
  const bySpace = new Map();
  for (const x of rows) {
    if (!bySpace.has(x.space)) bySpace.set(x.space, []);
    bySpace.get(x.space).push(x.value);
  }
  const spaceLabel = (id) => (al.spaces || []).find((s) => s.id === id)?.label || r.label(id);
  const ranked = [...bySpace.entries()].map(([id, xs]) => ({ id, mean: mean(xs), n: xs.length }))
    .sort((a, b) => (m.direction === 'lower' ? a.mean - b.mean : b.mean - a.mean));
  box.append(dsec('Who has it', null, el('p', { class: 'dx-text' },
    `${f.int(bySpace.size)} spaces (embeddings and fused spaces) against the real responses of ${f.int(new Set(rows.map((x) => x.line)).size)} cell lines; ${f.int((al.pairs || []).filter((p) => p.metric === m.id).length)} embedding pairs.`)));
  if (ranked.length) {
    box.append(dsec('Top 5 spaces', 'Mean over the lines of the space vs the real response.',
      el('ol', { class: 'dx-top' }, ranked.slice(0, 5).map((s, i) => {
        const row = el('li', { class: 'dx-top-row' },
          el('span', { class: 'dx-top-rank' }, String(i + 1)),
          el('span', { class: 'dx-top-label' }, r.model(s.id) ? dot(ctx, s.id) : null, spaceLabel(s.id)),
          el('span', { class: 'dx-val' }, el('span', { class: 'dx-val-mean' }, f.metric(m.id, s.mean))));
        if (r.model(s.id)) ctx.ui.bind(row, { type: 'model', id: s.id });
        return row;
      }))));
  }
  // chance per line: one value (TSI, QSI, shared neighbours) or the range over the spaces (CKA, Procrustes,
  // CCA: each space has its own, from shuffles of the genes)
  const chanceOf = (l) => {
    const xs = (al.response || []).filter((x) => x.line === l && x.metric === m.id && isNum(x.chance)).map((x) => x.chance);
    if (!xs.length) return f.metric(m.id, al.chance?.[l]?.[m.id]);
    const lo = f.metric(m.id, Math.min(...xs));
    const hi = f.metric(m.id, Math.max(...xs));
    return lo === hi ? lo : `${lo}–${hi}`;
  };
  const chance = lines.map((l) => [r.lineLabel(l), chanceOf(l), f.int(al.n_genes?.[l])]);
  if (chance.some((c) => c[1] !== f.dash)) box.append(dsec('Chance per line', `Expected value for unrelated geometries: ${al.method?.chance?.[m.id] || 'it depends on the number of genes compared.'}`, table(['Line', 'Chance', 'Genes'], chance)));
}

// =================================================================================================
// cell (one number)
// =================================================================================================

registerDetails('cell', async (box, e, ctx) => {
  const r = ctx.registry;
  const f = ctx.format;
  const line = e.line ?? 'all';
  const { set, metric } = e;
  const model = r.model(set);
  const lines = lineIds(ctx);
  const errors = [];
  const scores = await soft(ctx.data.scores(), errors);
  if (!scores) {
    box.append(ctx.ui.note(errors[0] || 'The scores could not be loaded.', 'warn'));
    return;
  }
  const v = scores.value(set, line, metric);
  const mdef = r.metric(metric);

  // ---- the number ------------------------------------------------------------------------------------
  box.append(headStrip(colourVar(ctx, set),
    el('div', { class: 'dx-head-main' },
      v ? el('div', { class: 'dvalue' }, f.metric(metric, v.mean), isNum(v.sd) ? el('small', {}, `± ${f.metric(metric, v.sd)}`) : null)
        : el('div', { class: 'dvalue dx-muted' }, f.dash),
      el('div', { class: 'dx-head-sub' },
        v ? (v.nSeeds > 1 ? `Mean ± SD over ${f.seeds(v.nSeeds)}` : 'One seed only, so no SD') : 'No value',
        mdef ? ` · ${mdef.direction === 'lower' ? 'lower' : 'higher'} is better` : ''))));

  if (!v) {
    const why = !r.available(set, line) ? `${r.label(set)} was not run on ${r.lineLabel(line)}.`
      : scores.has(set, metric) ? `${r.label(set)} has no ${r.label(metric)} value for ${r.lineLabel(line)}.`
        : `${r.label(set)} has no ${r.label(metric)} values (${mdef?.ceiling === false && set === UPPER_BOUND ? 'Cell Eval 2 defines no data ceiling for this metric' : 'not computed for this model'}).`;
    box.append(ctx.ui.note(why, 'info'));
  } else {
    // ---- seeds, knockdowns, rank ------------------------------------------------------------------------
    const seedChips = v.seeds.map((s) => pill(`seed ${s.seed}: ${f.metric(metric, s.value)}`, '', isNum(s.n) ? `${f.int(s.n)} knockdowns` : null));
    let rankText = null;
    if (model && model.kind !== 'reference') {
      const group = peers(ctx, model).filter((p) => line !== 'all' || !p.lines || p.lines.length === lines.length || p.id === set);
      const ranks = scores.rank(group.map((p) => p.id), metric, line);
      const rank = ranks.get(set);
      if (rank && ranks.size > 1) rankText = `${ordinal(rank)} of ${ranks.size} ${peersLabel(ctx, model)}`;
    }
    const n = v.seeds[0]?.n;
    box.append(kv([
      ['Seeds', el('span', { class: 'dx-pills' }, seedChips)],
      // for all lines n is the sum of the lines' knockdowns (a gene tested in two lines counts twice)
      ['Knockdowns', isNum(n) ? `${f.int(n)}${line === 'all' && v.lines?.length > 1 ? ' (summed over the lines)' : ''}` : null],
      ['Lines', v.lines ? v.lines.map((l) => r.lineLabel(l)) : null],
      ['Rank', rankText],
    ]));

    // ---- against the references --------------------------------------------------------------------------
    const refRows = [];
    for (const ref of [TRAIN_MEAN, BEST_SINGLE, UPPER_BOUND]) {
      if (ref === set || !r.model(ref)) continue;
      const rv = scores.value(ref, line, metric);
      if (!rv) continue;
      const refCell = valueNode(ctx, rv, metric, { compact: true });
      bindCell(ctx, refCell, ref, metric, line);
      const diff = scores.delta(set, ref, metric, line); // paired by split seed (not with the Upper Bound)
      refRows.push([el('span', { class: 'dx-ref-name' }, dot(ctx, ref), r.label(ref)), refCell, diffNode(ctx, metric, diff)]);
    }
    const gap = set !== TRAIN_MEAN && set !== UPPER_BOUND ? scores.gap(set, metric, line, TRAIN_MEAN, UPPER_BOUND) : null;
    if (refRows.length) {
      box.append(dsec('Compared with', 'This result minus the reference, on the split seeds both have (the Upper Bound: its mean over its half-splits). Green = this result is better.',
        table(['Reference', 'Value', 'Difference'], refRows),
        isNum(gap) ? gapBar(ctx, gap, set) : null));
    }

    // ---- notes ------------------------------------------------------------------------------------------
    const notes = [];
    if (v.nSeeds === 1) notes.push(`Only split seed ${v.seeds[0].seed} has this metric for ${r.label(set)}, so there is no SD and the comparison with 3-seed results is less certain.`);
    if (v.missingLines?.length) notes.push(`No value for ${v.missingLines.map((l) => r.lineLabel(l)).join(', ')}: the mean is over ${v.lines.map((l) => r.lineLabel(l)).join(', ')} only.`);
    if (line === 'all' && v.lines && v.lines.length < lines.length && !v.missingLines?.length) notes.push(`Mean over ${v.lines.map((l) => r.lineLabel(l)).join(', ')} only.`);
    if (line === 'all' && v.nSeeds > 0 && v.lines?.length > 1) notes.push('All lines: for each seed the mean over the lines, then mean ± SD over the seeds.');
    const noteBox = el('div', { class: 'dx-notes' }, notes.map((t) => el('p', {}, t)));
    const setNote = scores.note(set);
    if (setNote) noteBox.append(el('p', { class: 'dx-muted' }, setNote));
    if (noteBox.children.length) box.append(section('Notes', noteBox));
    if (line !== 'all') fallbackNote(ctx, noteBox, box, set, line, metric);
  }

  // ---- the four lines ------------------------------------------------------------------------------------
  const linesNode = linesChart(ctx, scores, set, metric, line, lines);
  if (linesNode) box.append(linesNode);

  // ---- links ----------------------------------------------------------------------------------------------
  const kdLine = line !== 'all' ? line : (model?.lines?.[0] || lines[0]);
  const dist = pageWith(ctx, 'distribution');
  const compare = pageWith(ctx, 'compare-models');
  box.append(section('Open',
    el('div', { class: 'dlinks' },
      ctx.ui.entity({ type: 'model', id: set }, r.label(set)),
      ctx.ui.entity({ type: 'metric', id: metric }, r.label(metric)),
      line !== 'all' ? ctx.ui.entity({ type: 'line', line }, r.lineLabel(line)) : null),
    el('div', { class: 'dx-actions' },
      goButton(ctx, 'See the spread over knockdowns', dist, { metric, line: kdLine, highlight: set }),
      set !== TRAIN_MEAN ? goButton(ctx, `Compare per knockdown with ${r.label(TRAIN_MEAN)}`, compare, { a: TRAIN_MEAN, b: set, metric, line: kdLine }) : null)));
}, {
  kicker: 'Result',
  title: (e, ctx) => ctx.registry.label(e.set),
  subtitle: (e, ctx) => `${ctx.registry.label(e.metric)} · ${ctx.registry.lineLabel(e.line ?? 'all')}`,
});

/** "Gap closed" bar between Train Mean (0) and the Upper Bound (1). */
function gapBar(ctx, gap, set) {
  const r = ctx.registry;
  const clamped = Math.max(0, Math.min(1, gap));
  const bar = el('div', { class: 'dx-gap' },
    el('div', { class: 'dx-gap-text' },
      el('span', {}, 'Gap closed between ', el('span', { class: 'dx-tm' }, r.label(TRAIN_MEAN)), ' (0) and the ', el('span', { class: 'dx-ub' }, r.label(UPPER_BOUND)), ' (1)'),
      el('strong', {}, ctx.format.pct(gap, 0))),
    el('div', { class: 'dx-gap-track' }, el('span', { class: 'dx-gap-fill', style: { width: `${clamped * 100}%`, '--dx-colour': colourVar(ctx, set) } })));
  return bar;
}

/** Knockdowns predicted by the Train Mean fallback (no embedding for the gene), from knockdowns/<line>.json. */
async function fallbackNote(ctx, noteBox, box, set, line, metric) {
  const kd = await soft(ctx.data.knockdowns(line));
  if (!kd || !box.isConnected) return;
  const r = ctx.registry;
  const fb = kd.fallback?.[set];
  const n = (kd.genes || []).length;
  const extra = [];
  if (fb && Object.keys(fb).length) {
    const count = Object.keys(fb).length;
    extra.push(el('p', {}, `${ctx.format.int(count)} of ${ctx.format.int(n)} knockdowns have no embedding for their gene and were predicted with the ${r.label(TRAIN_MEAN)} fallback (in at least one seed).`));
  }
  if (Array.isArray(kd.metrics) && !kd.metrics.includes(metric)) {
    extra.push(el('p', { class: 'dx-muted' }, `Per-knockdown values are kept for ${kd.metrics.map((x) => r.label(x)).join(', ')} only, so the per-knockdown views cannot show ${r.label(metric)}.`));
  }
  if (!extra.length) return;
  if (!noteBox.isConnected) {
    // the notes section was not added (nothing else to say): add it now, before the lines chart
    const sec = section('Notes', noteBox);
    const after = box.querySelector('.dx-lines')?.closest('.dsec');
    if (after) after.before(sec);
    else box.append(sec);
  }
  noteBox.append(...extra);
}

/** Small bars: the value on each line, with Train Mean and Upper Bound ticks. */
function linesChart(ctx, scores, set, metric, current, lines) {
  const r = ctx.registry;
  const f = ctx.format;
  const m = r.metric(metric);
  const items = lines.map((line) => ({
    line,
    v: scores.value(set, line, metric),
    tm: set !== TRAIN_MEAN ? scores.value(TRAIN_MEAN, line, metric) : null,
    ub: set !== UPPER_BOUND ? scores.value(UPPER_BOUND, line, metric) : null,
  }));
  if (!items.some((x) => x.v)) return null;
  const values = items.flatMap((x) => [x.v?.mean, x.tm?.mean, x.ub?.mean]).filter(isNum);
  const lowRange = Array.isArray(m?.range) && isNum(m.range[0]) ? m.range[0] : null;
  const base = isNum(m?.chance) ? m.chance : (lowRange ?? Math.min(...values));
  let lo = Math.min(base, ...values);
  let hi = Math.max(base, ...values);
  const pad = (hi - lo) * 0.06 || 0.05;
  lo = lowRange !== null ? Math.max(lowRange, lo - pad) : lo - pad;
  hi += pad;
  const x = (val) => ((val - lo) / (hi - lo)) * 100;
  const rows = items.map(({ line, v, tm, ub }) => {
    const track = el('span', { class: 'dx-lt-track' },
      el('span', { class: 'dx-lt-base', style: { left: `${x(base)}%` } }));
    if (v) {
      const a = x(Math.min(base, v.mean));
      const b = x(Math.max(base, v.mean));
      track.append(el('span', { class: 'dx-lt-bar', style: { left: `${a}%`, width: `${Math.max(0.6, b - a)}%`, '--dx-colour': colourVar(ctx, set) } }));
    }
    if (tm) track.append(el('span', { class: 'dx-lt-tick dx-lt-tick--tm', style: { left: `${x(tm.mean)}%` } }));
    if (ub) track.append(el('span', { class: 'dx-lt-tick dx-lt-tick--ub', style: { left: `${x(ub.mean)}%` } }));
    const row = el('div', { class: ['dx-lt-row', line === current && 'is-current', !v && 'is-empty'] },
      el('span', { class: 'dx-lt-line' }, r.lineLabel(line)),
      track,
      el('span', { class: 'dx-lt-value' }, v ? f.metric(metric, v.mean) : f.dash));
    ctx.ui.bind(row, v && line !== current ? { type: 'cell', set, metric, line } : null, () => ({
      title: `${r.label(set)} · ${r.lineLabel(line)}`,
      subtitle: r.label(metric),
      colour: ctx.colours.model(set),
      rows: [
        ['Value', v ? f.meanSd(v, metric) : 'no value', { strong: true }],
        tm ? [r.label(TRAIN_MEAN), f.meanSd(tm, metric)] : null,
        ub ? [r.label(UPPER_BOUND), f.meanSd(ub, metric)] : null,
      ].filter(Boolean),
      hint: v && line !== current ? 'Click for details' : undefined,
    }));
    return row;
  });
  const legend = el('div', { class: 'dx-lt-legend' },
    el('span', {}, el('span', { class: 'dx-lt-key', style: { '--dx-colour': colourVar(ctx, set) } }), r.short(set)),
    set !== TRAIN_MEAN ? el('span', {}, el('span', { class: 'dx-lt-key dx-lt-key--tick dx-lt-key--tm' }), r.label(TRAIN_MEAN)) : null,
    set !== UPPER_BOUND && items.some((it) => it.ub) ? el('span', {}, el('span', { class: 'dx-lt-key dx-lt-key--tick dx-lt-key--ub' }), r.label(UPPER_BOUND)) : null,
    el('span', { class: 'dx-muted' }, `bars start at ${isNum(m?.chance) ? 'chance' : 'the lowest value'} (${f.metric(metric, base)})`));
  return dsec('Across the cell lines', null, el('div', { class: 'dx-lines' }, rows), legend);
}

// =================================================================================================
// line
// =================================================================================================

registerDetails('line', async (box, e, ctx) => {
  const r = ctx.registry;
  const f = ctx.format;
  const id = e.line ?? e.id;
  const errors = [];
  const [dataset, index] = await Promise.all([soft(ctx.data.dataset(), errors), soft(ctx.data.index())]);
  const d = dataset?.lines?.[id];
  if (!d) {
    box.append(ctx.ui.note(errors[0] || `dataset.json has no numbers for ${r.lineLabel(id)}.`, errors.length ? 'warn' : 'info'));
    return;
  }
  const help = dataset.fields || {};
  if (isNum(d.n_knockdowns)) ctx.details.setTitle(r.lineLabel(id), `CRISPRi screen · ${f.int(d.n_knockdowns)} knockdowns`);

  // ---- four numbers ----------------------------------------------------------------------------------
  const tile = (value, label, key) => {
    const node = el('div', { class: 'dx-tile' }, el('div', { class: 'dx-tile-value' }, f.int(value)), el('div', { class: 'dx-tile-label' }, label));
    if (help[key]) ctx.ui.bind(node, null, { title: label, note: help[key] });
    return node;
  };
  box.append(el('div', { class: 'dx-tiles' },
    tile(d.n_knockdowns, 'knockdowns', 'n_knockdowns'),
    tile(d.n_cells, 'cells', 'n_cells'),
    tile(d.n_control_cells, 'control cells', 'n_control_cells'),
    tile(d.n_panel_genes, 'genes measured', 'n_panel_genes')));

  // ---- the same in words -------------------------------------------------------------------------------
  const cpk = d.cells_per_knockdown || {};
  const para = [];
  para.push(`The prepared ${r.lineLabel(id)} screen has ${f.int(d.n_cells)} cells: the cells of ${f.int(d.n_knockdowns)} knockdowns and ${f.int(d.n_control_cells)} control cells with non-targeting guides. Each knockdown is a test knockdown once per split seed.`);
  if (isNum(cpk.median)) para.push(`A knockdown has between ${f.int(cpk.min)} and ${f.int(cpk.max)} cells (median ${f.int(cpk.median)}).`);
  const ev = d.evaluation;
  if (ev) {
    para.push(`Predictions are scored against a fixed subsample: at most ${f.int(ev.max_cells_per_knockdown)} cells of each knockdown (${f.int(ev.n_cells)} cells in total) and ${f.int(ev.n_control_cells)} control cells.`);
  }
  const panel = d.panel;
  if (panel) {
    para.push(`The ${f.int(d.n_panel_genes)} measured genes (the gene panel) are the ${f.int(panel.n_hvg)} most variable of the screen's ${f.int(panel.n_genes_screen)} genes plus ${f.int(panel.n_targets_added)} knockdown targets that were measured but not among them.`);
  }
  if (isNum(d.n_alignment_genes)) {
    para.push(`The alignment analysis and the UMAP explorer use ${f.int(d.n_alignment_genes)} of the ${f.int(d.n_knockdowns)} knockdowns (${f.pct(d.n_alignment_genes / d.n_knockdowns, 0)}): only knockdowns whose gene has all nine fusion embeddings, so every space contains the same genes.`);
  }
  box.append(section('In plain words', el('div', { class: 'prose prose--sm' }, para.map((t) => el('p', {}, t)))));

  box.append(section('More numbers', kv([
    ['Cells per knockdown', isNum(cpk.median) ? `${f.int(cpk.min)} – ${f.int(cpk.median)} – ${f.int(cpk.max)} (min – median – max)` : null],
    ['Scored cells', ev ? `${f.int(ev.n_cells)} (≤ ${f.int(ev.max_cells_per_knockdown)} per knockdown) + ${f.int(ev.n_control_cells)} control` : null],
    ['Gene panel', panel ? `${f.int(d.n_panel_genes)} = ${f.int(panel.n_hvg)} most variable + ${f.int(panel.n_targets_added)} targets` : f.int(d.n_panel_genes)],
    ['UMAP / alignment set', isNum(d.n_alignment_genes) ? `${f.int(d.n_alignment_genes)} knockdowns` : null],
  ])));

  // ---- overlap with the other lines ----------------------------------------------------------------------
  const overlap = overlapSection(ctx, dataset, index, id);
  if (overlap) box.append(overlap);

  // ---- links -------------------------------------------------------------------------------------------------
  const dataPage = pageWhere(ctx, (b) => b.type === 'data-table' && b.source_data === 'dataset');
  const explorer = pageWith(ctx, 'gene-explorer');
  box.append(el('div', { class: 'dx-actions' },
    dataPage ? goButton(ctx, 'The data page', dataPage, {}) : null,
    goButton(ctx, `Explore ${r.lineLabel(id)} knockdowns`, explorer, { line: id })));
}, {
  kicker: 'Cell line',
  title: (e, ctx) => ctx.registry.lineLabel(e.line ?? e.id),
});

/** How many of the line's knockdowns are also in the other lines (index.json), plus the global overlap. */
function overlapSection(ctx, dataset, index, id) {
  const r = ctx.registry;
  const f = ctx.format;
  const lines = lineIds(ctx);
  const ov = dataset.overlap || {};
  const parts = [];
  if (index?.genes) {
    const mine = Object.entries(index.genes).filter(([, ls]) => Array.isArray(ls) && ls.includes(id));
    if (mine.length) {
      const shared = lines.filter((l) => l !== id).map((l) => {
        const k = mine.filter(([, ls]) => ls.includes(l)).length;
        return [r.lineLabel(l), f.int(k), f.pct(k / mine.length, 0)];
      });
      const only = mine.filter(([, ls]) => ls.length === 1).length;
      const all = mine.filter(([, ls]) => lines.every((l) => ls.includes(l))).length;
      parts.push(el('p', { class: 'dx-text' }, `Of the ${f.int(mine.length)} ${r.lineLabel(id)} knockdowns, ${f.int(all)} are benchmarked in all ${lines.length} lines and ${f.int(only)} only here.`));
      parts.push(table(['Also in', 'Knockdowns', `Share of ${r.lineLabel(id)}`], shared));
    }
  }
  const hist = ov.knockdowns_in_n_lines;
  if (hist && typeof hist === 'object') {
    const entries = Object.entries(hist).sort((a, b) => Number(a[0]) - Number(b[0]));
    const total = entries.reduce((a, [, n]) => a + (isNum(n) ? n : 0), 0);
    const max = Math.max(...entries.map(([, n]) => n || 0), 1);
    parts.push(el('p', { class: 'dx-subhead' }, `All ${lines.length} lines: ${f.int(total)} distinct knockdowns, by the number of lines they are in`));
    parts.push(el('div', { class: 'dx-bars' }, entries.map(([k, n]) => el('div', { class: 'dx-bar-row' },
      el('span', { class: 'dx-bar-label' }, `${k} line${k === '1' ? '' : 's'}`),
      el('span', { class: 'dx-bar-track' }, el('span', { class: 'dx-bar', style: { width: `${(n / max) * 100}%`, '--dx-colour': 'var(--accent)' } })),
      el('span', { class: 'dx-bar-value' }, f.int(n))))));
  }
  if (isNum(ov.panel_genes_shared_all) && isNum(ov.panel_genes_union)) {
    parts.push(el('p', { class: 'dx-text' }, `Gene panels: ${f.int(ov.panel_genes_shared_all)} genes are measured in every line, ${f.int(ov.panel_genes_union)} in at least one.`));
  }
  if (!parts.length) return null;
  return section('Overlap with the other lines', ...parts);
}
