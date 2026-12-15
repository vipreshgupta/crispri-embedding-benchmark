/**
 * Text blocks of the S1 section (seen knockdown, unseen cell line) and of S2 (unseen knockdown, seen line):
 * every block takes `data` (a file under docs/data/, default s1/scores.json) and fills the numbers of its
 * text from it with the S1 macros of s1-common.js (fillMacros):
 *
 *   {{s1v:UNITS:METRIC:WHAT:SET:FORM}}  value: WHAT = a line id (mean ± SD; FORM "mean" drops the SD) | mean (of the
 *                                       4 lines) | range (over the lines and units, "0.58–0.63") | meanrange (the
 *                                       4-line mean of each unit, then the range over the units) | bestrange (best
 *                                       unit per line, then the range) | perline (mean over the units, per line) |
 *                                       min | max.  SET = any (default) | all4 (S1) | all (S2)
 *   {{s1d:UNITS:REF:METRIC:WHAT:SET}}  difference UNITS − REF: a line id | mean | range ("−0.02 to +0.01") | min |
 *                                       max | worst | maxabs ("at most 0.012" / "less than 0.001") | perline.
 *                                       REF "MODEL__*" pairs each unit with the same embedding, "*__EMB" with
 *                                       the same model.
 *   {{s1n:train|any|all4|excluded:LINE|range}}   knockdown counts of the leave-one-line-out splits (S1)
 *   {{s1n:knockdowns|folds|seeds|fold_fits|cells|eval_cells|genes:LINE|range}}   the same, per line, for S2
 *   {{s1c:passed|failed}}  {{s1c:edge:ridge|ctx|knn}}   the checks of the run (S1 only)
 *   {{s1k:ridge|ctx|knn}}  how often each λ (or k) was chosen
 *   UNITS: unit ids (comma-separated), "@MODEL" for the unit the overview shows, "*" as a wildcard
 *   (MODEL__* = every real embedding of the model; the controls only when named).
 *   [[metric:ID]] and [[line:ID]] open the S1 details of the metric or held-out line.
 *
 *   - type: s1-markdown      a text file under docs/content/ (src), markdown + the macros above
 *     src: s1/summary.md
 *   - type: s1-kpis          big numbers: the 4-line mean, the range over the lines, small bars per line
 *     items: [{label, unit | model, metric, set, compare}]      (model: the overview unit of that model)
 *   - type: s1-findings      key messages as cards, from a YAML file under docs/config/ (src)
 *     src: s1_findings.yaml
 *     ids: [...]             the findings shown (default: all), each {id, title, text, value, link}
 *
 * A macro that names something missing makes the block show an error (so a typo is never published).
 */
import { registerComponent } from '../core/registry.js';
import {
  loadS1, loadCss, fillMacros, s1Terms, isNum, num, signed, meanSd, seedsText, good, methodColour, unitColour, cellEntity,
} from './s1-common.js';

const asArray = (v) => (v === null || v === undefined ? [] : Array.isArray(v) ? v : [v]);

// ---- s1-markdown -------------------------------------------------------------------------------------

registerComponent('s1-markdown', {
  frame: 'plain',
  rerenderOn: [],

  async render(el, block, ctx) {
    let text = block.text;
    if ((text === undefined || text === null) && block.src) {
      text = await ctx.data.text(`content/${String(block.src).replace(/^\/+/, '')}`);
      if (text === null) throw new Error(`s1-markdown: docs/content/${block.src} does not exist.`);
    }
    if (text === undefined || text === null) throw new Error('s1-markdown needs `src` (a file under docs/content/) or `text`.');
    const s1 = await loadS1(ctx, block.data);
    const prose = ctx.ui.el('div', { class: 'prose' });
    el.append(prose);
    ctx.md.render(prose, fillMacros(ctx, s1, text));
    await ctx.md.ready(prose);
    s1Terms(ctx, s1, prose);
  },
});

// ---- s1-kpis ------------------------------------------------------------------------------------------

registerComponent('s1-kpis', {
  rerenderOn: ['theme'],

  async render(root, block, ctx) {
    const [s1] = await Promise.all([loadS1(ctx, block.data), loadCss({ charts: true })]);
    const { el } = ctx.ui;
    const items = asArray(block.items);
    if (!items.length) throw new Error('s1-kpis: the block needs `items` ([{label, unit | model, metric, set}]).');
    const grid = el('div', { class: 'kpi-grid' });
    // one bar scale per metric for the whole block (chance level, else 0, to the largest value of any card),
    // so that the cards can be compared and tiny differences around the chance level stay tiny
    const scales = new Map();
    for (const it of items) {
      const unit = it.unit ? String(it.unit) : s1.overviewUnit(String(it.model || ''));
      const m = s1.metric(String(it.metric || 'pds_cosine'));
      const set = s1.set(it.set) ? it.set : s1.sets[0].id;
      const mv = m && s1.unit(unit) ? s1.mean4(unit, set, m.id) : null;
      if (!mv) continue;
      const base = isNum(m.chance) ? m.chance : 0;
      const sc = scales.get(m.id) || { lo: base, hi: base };
      for (const p of mv.per) {
        sc.lo = Math.min(sc.lo, p.v.mean);
        sc.hi = Math.max(sc.hi, p.v.mean);
      }
      scales.set(m.id, sc);
    }
    for (const it of items) {
      const unit = it.unit ? String(it.unit) : s1.overviewUnit(String(it.model || ''));
      const u = s1.unit(unit);
      const m = s1.metric(String(it.metric || 'pds_cosine'));
      const set = s1.set(it.set) ? it.set : s1.sets[0].id;
      if (!u || !m) throw new Error(`s1-kpis: unknown unit or metric in ${JSON.stringify(it)}`);
      const mv = s1.mean4(unit, set, m.id);
      if (!mv) throw new Error(`s1-kpis: no values for ${unit} · ${m.id} · ${set}`);
      const colour = unitColour(ctx, s1, unit);
      const per = mv.per.map((p) => p.v.mean);
      const card = el('div', { class: 'kpi', style: { '--c': colour } });
      card.append(el('div', { class: 'kpi-label' }, it.label || u.label));
      card.append(el('div', { class: 'kpi-meta' }, `${m.label} · mean of ${s1.lines.length} lines · ${s1.set(set).short} test set`));
      card.append(el('div', { class: 'kpi-value' },
        el('span', { class: 'kpi-num' }, num(ctx, m, mv.mean)),
        el('span', { class: 'kpi-sd' }, `lines ${num(ctx, m, Math.min(...per))}–${num(ctx, m, Math.max(...per))}`)));
      let d = null;
      const cmp = it.compare ? s1.unit(String(it.compare)) : null;
      if (cmp) {
        const cv = s1.mean4(cmp.id, set, m.id);
        d = cv ? mv.mean - cv.mean : null;
        if (isNum(d)) {
          const flat = Math.abs(d) < 10 ** -(m.digits ?? 3) / 2;
          const tone = flat ? 'flat' : good(m, d) > 0 ? 'good' : 'bad';
          card.append(el('div', { class: `kpi-delta kpi-delta--${tone}` }, el('strong', {}, signed(ctx, m, d)), el('span', {}, `vs ${cmp.label}`)));
        }
      }
      // small bars per line, on the block's common scale
      const { lo, hi } = scales.get(m.id);
      const span = hi - lo || 1;
      const mini = el('div', { class: 'kpi-mini', 'aria-label': 'Per held-out line' });
      for (const p of mv.per) {
        const col = el('div', { class: 'kpi-mini-col' });
        const h = 100 * ((p.v.mean - lo) / span); // the value itself (for the errors a shorter bar is better)
        col.append(el('div', { class: 'kpi-mini-bar-wrap' }, el('div', { class: 'kpi-mini-bar', style: { height: `${Math.max(4, h)}%` } })),
          el('div', { class: 'kpi-mini-lab' }, ctx.registry.lineLabel(p.line)));
        ctx.ui.bind(col, cellEntity(ctx, s1, unit, p.line, set, m.id), {
          title: `${u.label} · ${ctx.registry.lineLabel(p.line)}`,
          subtitle: m.label,
          colour,
          rows: [['Mean ± SD', meanSd(ctx, m, p.v), { strong: true }], ['Seeds', seedsText(p.v)], ['Test knockdowns', ctx.format.int(s1.n(set, p.line))]],
        });
        col.addEventListener('click', (e) => e.stopPropagation()); // its own details, not the card's
        mini.append(col);
      }
      card.append(mini);
      ctx.ui.bind(card, cellEntity(ctx, s1, unit, 'mean', set, m.id), () => ({
        title: u.label,
        subtitle: `${m.label} · mean of ${s1.lines.length} lines · ${s1.set(set).short} test set`,
        colour,
        rows: [
          ['Mean of 4 lines', num(ctx, m, mv.mean), { strong: true }],
          ...mv.per.map((p) => [ctx.registry.lineLabel(p.line), meanSd(ctx, m, p.v)]),
          isNum(d) ? [`vs ${cmp.label}`, signed(ctx, m, d)] : null,
        ].filter(Boolean),
        note: 'The mean of the four held-out lines; the SD over the seeds is given per line.',
      }));
      grid.append(card);
    }
    root.append(grid);
  },
});

// ---- s1-findings ----------------------------------------------------------------------------------

registerComponent('s1-findings', {
  rerenderOn: ['theme'],

  async render(el, block, ctx) {
    const { ui } = ctx;
    const src = String(block.src || 's1_findings.yaml').replace(/^\/+/, '').replace(/^config\//, '');
    const [s1, doc] = await Promise.all([loadS1(ctx, block.data), ctx.data.yaml(`config/${src}`), loadCss({ blocks: true })]);
    let list = Array.isArray(doc?.findings) ? doc.findings : [];
    if (block.ids) list = asArray(block.ids).map((id) => list.find((f) => f.id === id)).filter(Boolean);
    if (!list.length) throw new Error(`s1-findings: no findings in config/${src}${block.ids ? ' with these ids' : ''}.`);
    const grid = ui.el('div', { class: 'fc-grid' });
    const waits = [];
    for (const f of list) {
      const text = f.text ? ctx.md.render(ui.el('div', { class: 'fc-text prose prose--sm' }), fillMacros(ctx, s1, String(f.text))) : null;
      if (text) waits.push(ctx.md.ready(text));
      let link = null;
      if (f.link) {
        const [section, page, anchor] = String(f.link).split('/');
        const hit = ctx.registry.resolvePage(section, page);
        if (!hit) throw new Error(`s1-findings: "${f.id}" links to ${f.link}, which is not a page.`);
        link = ui.el('a', { class: 'fc-link', href: ctx.router.href(hit.section.id, hit.page.id, {}, anchor || undefined) }, f.link_label || 'See the evidence', ui.icon('arrow-right', 15));
      }
      grid.append(ui.el('article', { class: 'fc', id: f.id ? `finding-${f.id}` : null },
        ui.el('h3', { class: 'fc-title' }, fillMacros(ctx, s1, f.title || '')),
        f.value ? bigNumber(ctx, s1, f.value) : null,
        text,
        link));
    }
    el.append(grid);
    await Promise.all(waits);
    s1Terms(ctx, s1, grid);
  },
});

/** The big number of a card: a 4-line mean (or one line), hover for the numbers, click for the details. */
function bigNumber(ctx, s1, value) {
  const { ui } = ctx;
  const unit = value.unit ? String(value.unit) : s1.overviewUnit(String(value.model || ''));
  const u = s1.unit(unit);
  const m = s1.metric(String(value.metric || 'pds_cosine'));
  const set = s1.set(value.set) ? value.set : s1.sets[0].id;
  const line = value.line && s1.lines.includes(value.line) ? value.line : 'mean';
  if (!u || !m) throw new Error(`s1-findings: unknown unit or metric in ${JSON.stringify(value)}`);
  const v = line === 'mean' ? s1.mean4(unit, set, m.id) : s1.value(unit, line, set, m.id);
  if (!v) throw new Error(`s1-findings: no value for ${unit} · ${m.id} · ${line} · ${set}`);
  const where = line === 'mean' ? `mean of ${s1.lines.length} lines` : ctx.registry.lineLabel(line);
  const node = ui.el('button', { type: 'button', class: 'fc-num', style: { '--c': methodColour(ctx, u.model) } },
    ui.el('span', { class: 'fc-caption' }, `${m.label} · ${u.label} · ${where}`),
    ui.el('span', { class: 'fc-value' }, num(ctx, m, v.mean),
      line !== 'mean' && isNum(v.sd) && v.n > 1 ? ui.el('small', {}, `± ${num(ctx, m, v.sd)}`) : null));
  ui.bind(node, cellEntity(ctx, s1, unit, line, set, m.id), () => ({
    title: u.label,
    subtitle: `${m.label} · ${where} · ${s1.set(set).short} test set`,
    colour: methodColour(ctx, u.model),
    rows: line === 'mean'
      ? [['Mean of 4 lines', num(ctx, m, v.mean), { strong: true }], ...v.per.map((p) => [ctx.registry.lineLabel(p.line), meanSd(ctx, m, p.v)])]
      : [['Mean ± SD', meanSd(ctx, m, v), { strong: true }], ['Seeds', seedsText(v)]],
  }));
  return node;
}
