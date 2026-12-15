/**
 * Shared helpers of the S1 blocks (seen knockdown, unseen cell line): s1-heatmap.js, s1-tables.js,
 * s1-text.js and s1-umap.js import this file. It is not a block type itself (not in MODULES).
 *
 *   loadS1(ctx, src)             docs/data/<src> as an index (below), read once; src defaults to
 *                                s1/scores.json. The S2 pages pass s2/scores.json: the file has the same
 *                                shape, so every block below works on either scenario.
 *   loadCss({matrix, blocks, charts})   s1.css plus the shared stylesheets the S1 blocks reuse
 *   methodColour(ctx, model)     colour of a method (light-theme value, mixed with white 0.14 in the dark theme)
 *   cellEntity / unitEntity / lineEntity / metricEntity   details-drawer entities (type html, built on open)
 *   fillMacros(ctx, s1, text)    replaces the {{s1v|s1d|s1n|s1c|s1k:...}} macros of a text by numbers
 *   s1Terms(ctx, s1, root)       [[metric:...]] / [[line:...]] terms of an S1 text open the S1 details
 *
 * Index: s1.lines, s1.metrics, s1.models, s1.embeddings, s1.sets, s1.units (as in the file);
 *   s1.unit(id), s1.metric(id), s1.model(id), s1.emb(id), s1.set(id), s1.split(line), s1.n(set, line);
 *   s1.references               the units a heatmap shows as reference rows (not coloured)
 *   s1.value(unit, line, set, metric) -> {mean, sd, n} | null   (mean and SD over the seeds of one line)
 *   s1.mean4(unit, set, metric) -> {mean, per: [{line, v}]} | null   (mean of the four line means)
 *   s1.choice(unit, line) -> the setting the unit chose for that held-out line, or null
 * Every number comes from the file; nothing is hard-coded here.
 */
import { kv, section } from '../core/details.js';

// ---- stylesheets ----------------------------------------------------------------------------------

function linkSheet(selector, href, mark) {
  let link = document.querySelector(selector);
  if (!link) {
    link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = new URL(href, import.meta.url).href;
    mark(link);
    link.ready = new Promise((resolve) => {
      link.addEventListener('load', () => resolve());
      link.addEventListener('error', () => {
        console.warn(`[atlas] ${href} could not be loaded; the S1 blocks are drawn without its styles.`);
        resolve();
      });
    });
    document.head.append(link);
  }
  return link.ready || Promise.resolve();
}

/** The stylesheets of the S1 blocks; the shared ones are added only once for the whole site. */
export function loadCss({ matrix = false, blocks = false, charts = false } = {}) {
  const waits = [];
  if (matrix) waits.push(linkSheet('link[data-component-css="benchmark-matrix"]', '../../css/components/benchmark-matrix.css', (l) => { l.dataset.componentCss = 'benchmark-matrix'; }));
  if (blocks) waits.push(linkSheet('link[data-blocks-css]', '../../css/components/blocks.css', (l) => { l.dataset.blocksCss = ''; }));
  if (charts) waits.push(linkSheet('link[data-chart-css]', '../../css/components/charts.css', (l) => { l.dataset.chartCss = ''; }));
  waits.push(linkSheet('link[data-component-css="s1"]', '../../css/components/s1.css', (l) => { l.dataset.componentCss = 's1'; }));
  return Promise.all(waits);
}

// ---- data index ---------------------------------------------------------------------------------------

const INDEX = new WeakMap();

export async function loadS1(ctx, src = 's1/scores.json') {
  const raw = await ctx.data.json(src);
  let s1 = INDEX.get(raw);
  if (!s1) {
    s1 = buildIndex(raw);
    INDEX.set(raw, s1);
  }
  return s1;
}

function buildIndex(raw) {
  const byId = (list) => new Map((list || []).map((x) => [x.id, x]));
  const units = byId(raw.units);
  const metrics = byId(raw.metrics);
  const models = byId(raw.models);
  const embs = byId(raw.embeddings);
  const sets = byId(raw.sets);
  const f = Object.fromEntries(raw.row_fields.map((k, i) => [k, i]));
  const values = new Map();
  for (const r of raw.rows) {
    const key = `${raw.units[r[f.unit]].id}|${raw.lines[r[f.line]]}|${raw.sets[r[f.set]].id}|${raw.metrics[r[f.metric]].id}`;
    values.set(key, { mean: r[f.mean], sd: r[f.sd], n: r[f.n_seeds] });
  }
  const choices = new Map();
  for (const family of ['ridge', 'ctx', 'knn']) {
    for (const c of raw.choices?.[family] || []) choices.set(`${c.unit}|${c.line}`, { ...c, family });
  }
  const splits = new Map((raw.splits || []).map((s) => [s.line, s]));
  const overview = new Map((raw.overview || []).map((id) => [units.get(id)?.model, id]));

  const s1 = {
    raw,
    // which scenario the file holds: 's1' (unseen cell line) or 's2' (unseen knockdown)
    scenario: raw.scenario || 's1',
    // the reference rows a heatmap shows under the models (file: `references`; S1 defaults)
    references: (raw.references || ['train_mean', 'copy']).filter((id) => units.has(id)),
    lines: raw.lines,
    metrics: raw.metrics,
    models: raw.models,
    embeddings: raw.embeddings,
    sets: raw.sets,
    units: raw.units,
    unit: (id) => units.get(id) || null,
    metric: (id) => metrics.get(id) || null,
    model: (id) => models.get(id) || null,
    emb: (id) => embs.get(id) || null,
    set: (id) => sets.get(id) || null,
    split: (line) => splits.get(line) || null,
    n: (set, line) => sets.get(set)?.n?.[line] ?? null,
    choice: (unit, line) => choices.get(`${unit}|${line}`) || null,
    overviewUnit: (model) => overview.get(model) || null,
    unitOf: (model, emb) => (emb ? `${model}__${emb}` : model),
    value(unit, line, set, metric) {
      return values.get(`${unit}|${line}|${set}|${metric}`) || null;
    },
    mean4(unit, set, metric) {
      const per = raw.lines.map((line) => ({ line, v: s1.value(unit, line, set, metric) }));
      if (per.some((p) => !p.v)) return null;
      return { mean: per.reduce((a, p) => a + p.v.mean, 0) / per.length, per };
    },
  };
  return s1;
}

// ---- small helpers -------------------------------------------------------------------------------------

/** 'S1' or 'S2', for the kicker of a details entity. */
export const sc = (s1) => (s1.scenario || 's1').toUpperCase();

export const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
export const clamp01 = (x) => Math.min(1, Math.max(0, x));
export const escape = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** "goodness": larger is always better. */
export const good = (m, v) => (m.direction === 'lower' ? -v : v);
export const betterText = (m) => (m.direction === 'lower' ? 'lower is better' : 'higher is better');
export const arrow = (m) => (m.direction === 'lower' ? '↓' : '↑');

export function num(ctx, m, v) {
  return ctx.format.num(v, m?.digits ?? 3);
}

export function signed(ctx, m, d) {
  return ctx.format.signed(d, m?.digits ?? 3);
}

export function meanSd(ctx, m, v) {
  if (!v) return ctx.format.dash;
  return isNum(v.sd) && v.n > 1 ? `${num(ctx, m, v.mean)} ± ${num(ctx, m, v.sd)}` : num(ctx, m, v.mean);
}

/** "+0.012 (better)" / "−0.012 (worse)" / "+0.000 (same)". */
export function versus(ctx, m, d) {
  if (!isNum(d)) return ctx.format.dash;
  const digits = m?.digits ?? 3;
  if (Number(d.toFixed(digits)) === 0) return `${ctx.format.signed(d, digits)} (same)`;
  return `${ctx.format.signed(d, digits)} (${good(m, d) > 0 ? 'better' : 'worse'})`;
}

export function seedsText(v) {
  if (!v) return '—';
  return v.n === 1 ? 'seed 0 only (the DE tests are slow)' : `${v.n} seeds (0, 1, 2)`;
}

export const lineLabel = (ctx, line) => (line === 'mean' ? 'mean of 4 lines' : ctx.registry.lineLabel(line));

const SUP = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };

/** Ridge λ as text: 0.1, 1, 10, or 10⁻⁵ for the small ones. */
export function lambdaText(a) {
  if (!isNum(a)) return '—';
  if (a >= 0.01) return String(Number(a.toPrecision(6)));
  const e = Math.round(Math.log10(a));
  const mant = a / 10 ** e;
  const pow = `10${String(e).split('').map((c) => SUP[c] ?? c).join('')}`;
  return Math.abs(mant - 1) < 1e-9 ? pow : `${Number(mant.toPrecision(3))}×${pow}`;
}

// ---- method colours ------------------------------------------------------------------------------------

/** One colour per method (the same as the S1 presentation); the donor lines use the cross-line mean's. */
const METHOD_HEX = {
  train_mean: '#8C949E',
  ctx: '#B08D57',
  emb: '#2A78D6',
  emb_ctx: '#8E7CF0',
  knn: '#16A27A',
  copy: '#E0A100',
  copy_line: '#E0A100',
  // S2: one embedding is blue as in S1; the fusions take the colour of their head (kNN green, learned
  // head violet), the mean-trained variants a lighter step of the same hue; the ceiling is the gold of S1.
  single: '#2A78D6',
  fusion_knn: '#16A27A',
  fusion_mean_knn: '#5FBFA3',
  fusion_head: '#8E7CF0',
  fusion_mean_head: '#B5A8F5',
  ctrl_concat_knn: '#16A27A',
  ctrl_attention_linear: '#8E7CF0',
  best_single: '#B08D57',
  upper_bound: '#E0A100',
};

export function methodColour(ctx, model) {
  const hex = METHOD_HEX[model];
  if (!hex) return ctx.colours.token('--muted');
  return ctx.colours.isDark() ? ctx.colours.mix(hex, '#ffffff', 0.14) : hex;
}

export const unitColour = (ctx, s1, unit) => methodColour(ctx, s1.unit(unit)?.model);

/** The colour of the measured data in the UMAPs (neutral, theme-aware). */
export const measuredColour = (ctx) => ctx.colours.token('--text-2');

// ---- settings chosen by the inner cross-validation ------------------------------------------------------

/** Plain description of the setting a unit chose for a held-out line (or null when it has none). */
export function choiceText(s1, unit, line) {
  const c = s1.choice(unit, line);
  if (!c) return null;
  if (c.family === 'knn') return `k = ${c.k}, ${c.post}`;
  return `λ = ${lambdaText(c.alpha)}`;
}

export function edgeText(s1, c) {
  if (!c || !c.at_grid_edge) return null;
  if (c.family === 'knn') return `the largest k of the grid (${s1.raw.grids.k.join(', ')})`;
  const grid = s1.raw.grids.alpha;
  return c.alpha <= Math.min(...grid) ? 'the smallest λ of the grid' : 'the largest λ of the grid';
}

export function choiceRows(ctx, s1, unit, line) {
  const c = s1.choice(unit, line);
  if (!c) return [];
  const rows = [];
  if (c.family === 'knn') {
    rows.push(['Neighbours k', `${c.k}${c.at_grid_edge ? ' (largest in the grid)' : ''}`]);
    rows.push(['Embedding post-processing', c.post]);
  } else {
    rows.push(['Ridge λ', `${lambdaText(c.alpha)}${c.at_grid_edge ? ` (${edgeText(s1, c)})` : ''}`]);
  }
  if (isNum(c.n_fallback) && c.n_fallback > 0) {
    rows.push(['Without the embedding', `${ctx.format.int(c.n_fallback)} test knockdowns (predicted by the training average)`]);
  }
  if (Array.isArray(c.context_explained_variance)) {
    rows.push(['Control expression', `${c.context_explained_variance.length} numbers per line (PCA of the training lines' control means: ${c.context_explained_variance.map((x) => ctx.format.pct(x, 0)).join(' + ')} of the variance)`]);
  }
  return rows;
}

// ---- details-drawer entities (type html; the content is built when the drawer opens) ------------------

/**
 * An html entity whose `node` is built on first use. `key` keeps two entities with the same title apart
 * (the drawer compares entities by their JSON).
 */
export function lazyEntity(fields, build) {
  let node = null;
  return {
    type: 'html',
    ...fields,
    get node() {
      if (!node) node = build();
      return node;
    },
  };
}

function prose(ctx, text) {
  const box = ctx.ui.el('div', { class: 'prose prose--sm' });
  ctx.md.render(box, String(text || ''));
  return box;
}

/** Small table: one row per metric, a column per test set (values of one unit in one line or the mean). */
function metricsTable(ctx, s1, unit, line) {
  const { el } = ctx.ui;
  const table = el('table', { class: 's1t s1t--compact' },
    el('thead', {}, el('tr', {}, el('th', {}, 'Metric'), s1.sets.map((s) => el('th', { class: 'num' }, s.short)))));
  const body = el('tbody');
  for (const m of s1.metrics) {
    body.append(el('tr', {},
      el('td', {}, m.label, ' ', el('span', { class: 's1t-muted' }, arrow(m))),
      s1.sets.map((s) => {
        const v = line === 'mean' ? s1.mean4(unit, s.id, m.id) : s1.value(unit, line, s.id, m.id);
        return el('td', { class: 'num' }, v ? (line === 'mean' ? num(ctx, m, v.mean) : meanSd(ctx, m, v)) : ctx.format.dash);
      })));
  }
  table.append(body);
  return el('div', { class: 's1t-scroll' }, table);
}

function aboutUnit(ctx, s1, unit) {
  const u = s1.unit(unit);
  const model = s1.model(u?.model);
  const emb = u?.embedding ? s1.emb(u.embedding) : null; // null for the donor lines (their "embedding" is the line)
  const parts = [];
  if (model?.description) parts.push(prose(ctx, `**${model.label}.** ${model.description}`));
  if (emb?.description) parts.push(prose(ctx, `**${emb.label}${emb.control ? ' (a control)' : ''}.** ${emb.description}`));
  return parts;
}

function cellDetails(ctx, s1, unit, line, set, metric) {
  const { el } = ctx.ui;
  const u = s1.unit(unit);
  const m = s1.metric(metric);
  const st = s1.set(set);
  const box = el('div', { class: 's1-details' });
  const rows = [];
  if (line === 'mean') {
    const mv = s1.mean4(unit, set, metric);
    rows.push(['Mean of the 4 lines', mv ? num(ctx, m, mv.mean) : ctx.format.dash]);
    for (const l of s1.lines) {
      const v = s1.value(unit, l, set, metric);
      rows.push([ctx.registry.lineLabel(l), meanSd(ctx, m, v)]);
    }
  } else {
    const v = s1.value(unit, line, set, metric);
    rows.push(['Mean ± SD', meanSd(ctx, m, v)]);
    rows.push(['Seeds', seedsText(v)]);
    rows.push(['Test knockdowns', ctx.format.int(s1.n(set, line))]);
  }
  rows.push(['Test set', st?.label]);
  rows.push(['Better', betterText(m)]);
  rows.push(['Source', m.source]);
  box.append(kv(rows));

  // differences to the references and, for the extended models, to ridge with the same embedding
  const pick = (other) => (line === 'mean' ? s1.mean4(other, set, metric)?.mean : s1.value(other, line, set, metric)?.mean);
  const mine = pick(unit);
  const cmp = [];
  if (isNum(mine)) {
    if (unit !== 'train_mean') cmp.push(['vs training average', versus(ctx, m, mine - pick('train_mean'))]);
    if (unit !== 'copy') cmp.push(['vs cross-line mean', versus(ctx, m, mine - pick('copy'))]);
    const emb = u?.embedding ? s1.emb(u.embedding) : null;
    if (emb && u.model !== 'emb') cmp.push([`vs Ridge · ${emb.label}`, versus(ctx, m, mine - pick(s1.unitOf('emb', u.embedding)))]);
  }
  if (cmp.length) box.append(section('Compared with', kv(cmp)));

  // the setting(s) chosen
  if (line !== 'mean') {
    const c = choiceRows(ctx, s1, unit, line);
    if (c.length) box.append(section(`Setting chosen for ${ctx.registry.lineLabel(line)}`, kv(c), el('p', { class: 's1t-note' }, s1.raw.method.selection)));
  } else if (s1.lines.some((l) => s1.choice(unit, l))) {
    box.append(section('Settings chosen', kv(s1.lines.map((l) => [ctx.registry.lineLabel(l), choiceText(s1, unit, l) || ctx.format.dash]))));
  }
  box.append(section(line === 'mean' ? 'Every metric, mean of 4 lines' : `Every metric in ${ctx.registry.lineLabel(line)}`, metricsTable(ctx, s1, unit, line)));
  const about = aboutUnit(ctx, s1, unit);
  if (about.length) box.append(section('About', ...about));
  box.append(section(m.label, prose(ctx, `**${m.question}** ${m.definition || ''}`)));
  return box;
}

export function cellEntity(ctx, s1, unit, line, set, metric) {
  const u = s1.unit(unit);
  const m = s1.metric(metric);
  return lazyEntity({
    kicker: `${sc(s1)} result`,
    title: u?.label ?? unit,
    subtitle: `${m?.label ?? metric} · ${lineLabel(ctx, line)} · ${s1.set(set)?.short ?? set} test set`,
    key: `${s1.scenario}|cell|${unit}|${line}|${set}|${metric}`,
  }, () => cellDetails(ctx, s1, unit, line, set, metric));
}

export function unitEntity(ctx, s1, unit) {
  const u = s1.unit(unit);
  return lazyEntity({
    kicker: `${sc(s1)} method`,
    title: u?.label ?? unit,
    subtitle: s1.model(u?.model)?.label ?? '',
    key: `${s1.scenario}|unit|${unit}`,
  }, () => {
    const { el } = ctx.ui;
    const box = el('div', { class: 's1-details' }, ...aboutUnit(ctx, s1, unit));
    if (s1.lines.some((l) => s1.choice(unit, l))) {
      const rows = s1.lines.map((l) => {
        const c = s1.choice(unit, l);
        const fb = c && c.n_fallback ? ` · ${ctx.format.int(c.n_fallback)} without the embedding` : '';
        return [ctx.registry.lineLabel(l), c ? `${choiceText(s1, unit, l)}${c.at_grid_edge ? ' (grid edge)' : ''}${fb}` : ctx.format.dash];
      });
      box.append(section('Settings chosen per held-out line', kv(rows), el('p', { class: 's1t-note' }, s1.raw.method.selection)));
    }
    box.append(section('Every metric, mean of 4 lines', metricsTable(ctx, s1, unit, 'mean')));
    return box;
  });
}

/** How a cell line is held out, in words: S1 leaves the whole line out, S2 leaves knockdowns of it out. */
export const lineKicker = (s1) => (s1.scenario === 's2' ? 'Cell line' : 'Held-out cell line');
const lineSubtitle = (s1, line) => (s1.scenario === 's2'
  ? `${s1.split(line)?.folds ?? ''} folds over its knockdowns`.trim()
  : 'Leave one line out');

/** The two numbers a line's tooltip shows beside the values (per scenario; "—" when the file has none). */
export function lineRows(ctx, s1, line) {
  const sp = s1.split(line);
  if (!sp) return [];
  if (s1.scenario === 's2') {
    return [['Knockdowns', ctx.format.int(sp.n_knockdowns)], ['Outer folds', ctx.format.int(sp.folds)]];
  }
  return [[`Test knockdowns (${s1.set('any')?.short ?? 'any'})`, ctx.format.int(sp.n_test_any)],
    [`Test knockdowns (${s1.set('all4')?.short ?? 'all 4'})`, ctx.format.int(sp.n_test_all4)]];
}

export function lineEntity(ctx, s1, line) {
  return lazyEntity({
    kicker: lineKicker(s1),
    title: ctx.registry.lineLabel(line),
    subtitle: lineSubtitle(s1, line),
    key: `${s1.scenario}|line|${line}`,
  }, () => {
    const { el } = ctx.ui;
    const sp = s1.split(line);
    const box = el('div', { class: 's1-details' });
    if (!sp) return box;
    if (s1.scenario === 's2') {
      box.append(prose(ctx, `The ${ctx.format.int(sp.n_knockdowns)} knockdowns of ${ctx.registry.lineLabel(line)} are split into ${ctx.format.int(sp.folds)} folds. Each fold is predicted by a model trained on the knockdowns of the other folds — of this same line, which the model therefore knows.`));
      box.append(kv([
        ['Knockdowns', `${ctx.format.int(sp.n_knockdowns)} (each predicted in the fold that holds it out)`],
        ['Outer folds', ctx.format.int(sp.folds)],
        ['Cells', ctx.format.int(sp.n_cells)],
        ['Control cells', `${ctx.format.int(sp.n_control_cells)} (the cells the predictions are drawn from)`],
        ['Cells scored against', ctx.format.int(sp.n_eval_cells)],
        ['Genes measured', ctx.format.int(sp.n_panel_genes)],
      ]));
      box.append(section('Choice of the settings', el('p', { class: 's1t-note' }, s1.raw.method.selection)));
      return box;
    }
    const train = s1.lines.filter((l) => l !== line).map((l) => ctx.registry.lineLabel(l)).join(', ');
    box.append(prose(ctx, `Every model is trained on the knockdowns of ${train} and predicts the knockdowns of ${ctx.registry.lineLabel(line)}, a line it has never seen.`));
    box.append(kv([
      ['Training knockdowns', `${ctx.format.int(sp.n_train)} (knockdown × training line)`],
      [`Test: ${s1.set('any')?.short}`, `${ctx.format.int(sp.n_test_any)} knockdowns`],
      [`Test: ${s1.set('all4')?.short}`, `${ctx.format.int(sp.n_test_all4)} knockdowns`],
      ['Left out', `${ctx.format.int(sp.n_excluded)} knockdowns (never measured in a training line)`],
    ]));
    const t = el('table', { class: 's1t s1t--compact' },
      el('thead', {}, el('tr', {}, el('th', {}, 'Left-out training line'), el('th', { class: 'num' }, 'Fit on'), el('th', { class: 'num' }, 'Scored on'))),
      el('tbody', {}, sp.inner.map((f) => el('tr', {},
        el('td', {}, ctx.registry.lineLabel(f.validation)),
        el('td', { class: 'num' }, ctx.format.int(f.n_fit)),
        el('td', { class: 'num' }, ctx.format.int(f.n_validation))))));
    box.append(section('Inner cross-validation (choice of the settings)', el('div', { class: 's1t-scroll' }, t), el('p', { class: 's1t-note' }, s1.raw.method.selection)));
    return box;
  });
}

export function metricEntity(ctx, s1, metric) {
  const m = s1.metric(metric);
  return lazyEntity({
    kicker: 'Metric',
    title: m?.label ?? metric,
    subtitle: `${m?.source ?? ''} · ${m ? betterText(m) : ''}`,
    key: `${s1.scenario}|metric|${metric}`,
  }, () => {
    const { el } = ctx.ui;
    const box = el('div', { class: 's1-details' });
    box.append(prose(ctx, `**${m.question}** ${m.definition || ''}`));
    box.append(kv([
      ['Better', m.direction === 'lower' ? 'lower' : 'higher'],
      ['Chance', isNum(m.chance) ? num(ctx, m, m.chance) : 'no fixed value'],
      ['Source', m.source === 'VCC' ? 'Virtual Cell Challenge metric (computed with Cell Eval 2)' : 'Cell Eval 2'],
    ]));
    return box;
  });
}

// ---- text macros ------------------------------------------------------------------------------------------

/**
 * Units named in a macro: comma-separated unit ids; "@MODEL" = the unit the overview shows for that model;
 * a "*" matches any part of an id (MODEL__* = every embedding of the model; the controls are left out unless
 * the embedding is named).
 */
function macroUnits(s1, spec) {
  const out = [];
  for (const part of String(spec).split(',').map((x) => x.trim()).filter(Boolean)) {
    if (part.startsWith('@')) {
      const id = s1.overviewUnit(part.slice(1));
      if (!id) throw new Error(`S1 text: no overview unit for the model "${part.slice(1)}"`);
      out.push(id);
    } else if (part.includes('*')) {
      const re = new RegExp(`^${part.split('*').map((x) => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^,]*')}$`);
      const embWild = part.includes('__') ? part.split('__')[1].includes('*') : true;
      const hits = s1.units.filter((u) => re.test(u.id) && !(embWild && u.embedding && s1.emb(u.embedding)?.control)).map((u) => u.id);
      if (!hits.length) throw new Error(`S1 text: "${part}" matches no unit`);
      out.push(...hits);
    } else {
      if (!s1.unit(part)) throw new Error(`S1 text: unknown unit "${part}"`);
      out.push(part);
    }
  }
  return out;
}

function macroMetric(s1, id) {
  const m = s1.metric(id);
  if (!m) throw new Error(`S1 text: unknown metric "${id}"`);
  return m;
}

function macroValues(s1, units, metric, set, lines) {
  const vals = [];
  for (const u of units) {
    for (const l of lines) {
      const v = s1.value(u, l, set, metric);
      if (!v) throw new Error(`S1 text: no value for ${u} · ${l} · ${set} · ${metric}`);
      vals.push({ unit: u, line: l, v: v.mean });
    }
  }
  return vals;
}

const range = (ctx, m, xs, sign = false) => {
  const lo = Math.min(...xs);
  const hi = Math.max(...xs);
  const f = (x) => (sign ? signed(ctx, m, x) : num(ctx, m, x));
  if (f(lo) === f(hi)) return f(lo);
  return sign ? `${f(lo)} to ${f(hi)}` : `${f(lo)}–${f(hi)}`;
};

function macroValue(ctx, s1, [units, metric, what = 'range', set = 'any', form = '']) {
  const m = macroMetric(s1, metric);
  const us = macroUnits(s1, units);
  if (s1.lines.includes(what)) {
    if (us.length > 1) return range(ctx, m, macroValues(s1, us, metric, set, [what]).map((x) => x.v));
    const v = s1.value(us[0], what, set, metric);
    if (!v) throw new Error(`S1 text: no value for ${us[0]} · ${what} · ${set} · ${metric}`);
    return form === 'mean' ? num(ctx, m, v.mean) : meanSd(ctx, m, v);
  }
  if (what === 'perline') {
    // mean over the units in each line: "K562 0.63, RPE1 0.59, ..."
    return s1.lines.map((l) => {
      const xs = macroValues(s1, us, metric, set, [l]).map((x) => x.v);
      return `${ctx.registry.lineLabel(l)} ${num(ctx, m, xs.reduce((a, b) => a + b, 0) / xs.length)}`;
    }).join(', ');
  }
  if (what === 'mean') {
    if (us.length !== 1) throw new Error('S1 text: "mean" takes one unit');
    const v = s1.mean4(us[0], set, metric);
    if (!v) throw new Error(`S1 text: no 4-line mean for ${us[0]} · ${set} · ${metric}`);
    return num(ctx, m, v.mean);
  }
  if (what === 'range') return range(ctx, m, macroValues(s1, us, metric, set, s1.lines).map((x) => x.v));
  if (what === 'meanrange') {
    // the 4-line mean of each unit, then the range over the units (not over the single lines)
    const xs = us.map((u) => {
      const v = s1.mean4(u, set, metric);
      if (!v) throw new Error(`S1 text: no 4-line mean for ${u} · ${set} · ${metric}`);
      return v.mean;
    });
    return range(ctx, m, xs);
  }
  if (what === 'bestrange') {
    // the best of the units in each line, then the range over the lines
    const best = s1.lines.map((l) => {
      const xs = macroValues(s1, us, metric, set, [l]).map((x) => x.v);
      return m.direction === 'lower' ? Math.min(...xs) : Math.max(...xs);
    });
    return range(ctx, m, best);
  }
  if (what === 'min' || what === 'max') {
    const xs = macroValues(s1, us, metric, set, s1.lines).map((x) => x.v);
    return num(ctx, m, what === 'min' ? Math.min(...xs) : Math.max(...xs));
  }
  throw new Error(`S1 text: unknown value form "${what}"`);
}

function macroDiff(ctx, s1, [units, ref, metric, what = 'range', set = 'any']) {
  const m = macroMetric(s1, metric);
  const us = macroUnits(s1, units);
  const refOf = (u) => {
    if (!ref.includes('*')) return ref;
    const unit = s1.unit(u);
    if (ref.startsWith('*__')) return `${unit.model}${ref.slice(1)}`; // same model, other embedding
    if (!unit?.embedding) throw new Error(`S1 text: "${u}" has no embedding to pair with "${ref}"`);
    return ref.replace('*', unit.embedding); // same embedding, other model
  };
  const lines = s1.lines.includes(what) ? [what] : s1.lines;
  if (what === 'perline') {
    // mean difference over the units in each line: "K562 +0.006, RPE1 −0.014, ..."
    return s1.lines.map((l) => {
      const xs = us.map((u) => {
        const a = s1.value(u, l, set, metric);
        const b = s1.value(refOf(u), l, set, metric);
        if (!a || !b) throw new Error(`S1 text: no value for ${u} or ${refOf(u)} · ${l} · ${set} · ${metric}`);
        return a.mean - b.mean;
      });
      return `${ctx.registry.lineLabel(l)} ${signed(ctx, m, xs.reduce((a, b) => a + b, 0) / xs.length)}`;
    }).join(', ');
  }
  const ds = [];
  for (const u of us) {
    const r = refOf(u);
    if (!s1.unit(r)) throw new Error(`S1 text: unknown unit "${r}"`);
    for (const l of lines) {
      const a = s1.value(u, l, set, metric);
      const b = s1.value(r, l, set, metric);
      if (!a || !b) throw new Error(`S1 text: no value for ${u} or ${r} · ${l} · ${set} · ${metric}`);
      ds.push(a.mean - b.mean);
    }
  }
  if (s1.lines.includes(what)) return us.length > 1 ? range(ctx, m, ds, true) : signed(ctx, m, ds[0]);
  if (what === 'mean') {
    if (us.length !== 1) throw new Error('S1 text: "mean" takes one unit');
    return signed(ctx, m, ds.reduce((a, b) => a + b, 0) / ds.length);
  }
  if (what === 'range') return range(ctx, m, ds, true);
  if (what === 'min') return signed(ctx, m, Math.min(...ds));
  if (what === 'max') return signed(ctx, m, Math.max(...ds));
  if (what === 'maxabs') {
    // "at most 0.012", or "less than 0.001" when the largest difference rounds to zero
    const x = Math.max(...ds.map(Math.abs));
    const digits = m.digits ?? 3;
    return Number(x.toFixed(digits)) === 0 ? `less than ${num(ctx, m, 10 ** -digits)}` : `at most ${num(ctx, m, x)}`;
  }
  if (what === 'worst') return signed(ctx, m, m.direction === 'lower' ? Math.max(...ds) : Math.min(...ds));
  throw new Error(`S1 text: unknown difference form "${what}"`);
}

function macroCount(ctx, s1, [what, line = 'range']) {
  const pick = {
    train: (sp) => sp.n_train,            // S1 splits
    any: (sp) => sp.n_test_any,
    all4: (sp) => sp.n_test_all4,
    excluded: (sp) => sp.n_excluded,
    knockdowns: (sp) => sp.n_knockdowns,  // S2 splits
    folds: (sp) => sp.folds,
    seeds: (sp) => sp.seeds,
    fold_fits: (sp) => sp.fold_fits,
    cells: (sp) => sp.n_cells,
    eval_cells: (sp) => sp.n_eval_cells,
    genes: (sp) => sp.n_panel_genes,
  }[what];
  if (!pick) throw new Error(`S1 text: unknown count "${what}"`);
  const xs = (line === 'range' ? s1.lines : [line]).map((l) => {
    const sp = s1.split(l);
    if (!sp) throw new Error(`S1 text: no split for "${l}"`);
    return pick(sp);
  });
  const lo = Math.min(...xs);
  const hi = Math.max(...xs);
  return lo === hi ? ctx.format.int(lo) : `${ctx.format.int(lo)}–${ctx.format.int(hi)}`;
}

function macroCheck(ctx, s1, [what, family]) {
  const c = s1.raw.checks;
  if (what === 'passed') return ctx.format.int(c.automatic.passed);
  if (what === 'failed') return ctx.format.int(c.automatic.failed);
  if (what === 'edge') {
    const g = c.grid_edge[family];
    if (!g) throw new Error(`S1 text: no grid-edge count for "${family}"`);
    return `${g.edge} of ${g.of}`;
  }
  throw new Error(`S1 text: unknown check "${what}"`);
}

/** How often each value was chosen: "0.1 (26), 1 (19), 0.01 (3)" for ridge λ, the same for kNN k. */
function macroChoices(ctx, s1, [family]) {
  const list = s1.raw.choices[family];
  if (!list) throw new Error(`S1 text: no choices "${family}"`);
  const key = family === 'knn' ? 'k' : 'alpha';
  const counts = new Map();
  for (const c of list) counts.set(c[key], (counts.get(c[key]) || 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .map(([v, n]) => `${family === 'knn' ? v : lambdaText(v)} (${n}×)`).join(', ');
}

const MACRO = /\{\{(s1[a-z])\s*:([^}]+)\}\}/g;

/**
 * The [[metric:...]] and [[line:...]] terms of an S1 text open the S1 details (the S1 definition of the metric,
 * the leave-one-line-out split of the line) instead of the site-wide ones, which describe the other setting.
 * Call after ctx.md.ready(root). A fresh copy of each term drops the listeners md.js attached.
 */
export function s1Terms(ctx, s1, root) {
  for (const node of root.querySelectorAll('.mx-metric[data-ref], .mx-line[data-ref]')) {
    const ref = node.dataset.ref;
    const isMetric = node.classList.contains('mx-metric');
    const m = isMetric ? s1.metric(ref) : null;
    if (isMetric ? !m : !s1.lines.includes(ref)) continue;
    const fresh = node.cloneNode(true);
    node.replaceWith(fresh);
    if (isMetric) {
      ctx.ui.bind(fresh, metricEntity(ctx, s1, ref), {
        title: m.label,
        subtitle: `${m.source === 'VCC' ? 'VCC' : 'Cell Eval'} · ${betterText(m)}`,
        note: m.question,
      });
    } else {
      ctx.ui.bind(fresh, lineEntity(ctx, s1, ref), {
        title: ctx.registry.lineLabel(ref),
        subtitle: lineKicker(s1),
        rows: lineRows(ctx, s1, ref),
      });
    }
  }
}

/** Replace the S1 macros of a text by numbers from scores.json (plain text; markdown is rendered after). */
export function fillMacros(ctx, s1, text) {
  return String(text ?? '').replace(MACRO, (all, kind, args) => {
    const a = args.split(':').map((x) => x.trim());
    if (kind === 's1v') return macroValue(ctx, s1, a);
    if (kind === 's1d') return macroDiff(ctx, s1, a);
    if (kind === 's1n') return macroCount(ctx, s1, a);
    if (kind === 's1c') return macroCheck(ctx, s1, a);
    if (kind === 's1k') return macroChoices(ctx, s1, a);
    throw new Error(`S1 text: unknown macro ${all}`);
  });
}
