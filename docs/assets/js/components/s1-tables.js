/**
 * `s1-table` block: the tables of the S1 section (seen knockdown, unseen cell line).
 *
 *   - type: s1-table
 *     kind: ridge        ridge λ chosen per held-out line: rows = embeddings, column groups = the three ridge
 *                        models × the four lines (the λ of "control expression only" under the table)
 *     kind: knn          kNN k and embedding post-processing chosen per held-out line
 *     kind: donors       copying one donor line instead of the cross-line mean (the 638 knockdowns measured in
 *                        all four lines); metric picker
 *     kind: splits       the leave-one-line-out splits: training knockdowns, test sets, inner folds
 *     kind: lines        (S2) one row per cell line: its knockdowns, folds, cells and genes
 *     kind: folds        (S2) what the outer folds chose: head, its parameter and the preprocessing
 *     kind: verify       (S2) the automatic checks of the run, per cell line
 *     kind: checks       the automatic checks, the settings at the grid edge and the independent re-check
 *     kind: validation   how the predictions drawn on the UMAP page were checked (docs/data/s1/umap_<line>.json)
 *     kind: models       the methods, kind: embeddings   the embeddings, kind: grids   the settings searched
 *
 * Numbers come only from docs/data/s1/ (build/sources/s1.py, s1_umap.py). Hover a cell for its numbers;
 * click for the details. Wide tables scroll sideways inside the block (the first column stays put).
 */
import { registerComponent } from '../core/registry.js';
import { kv, section } from '../core/details.js';
import {
  loadS1, loadCss, isNum, lambdaText, choiceRows, num, meanSd, seedsText, methodColour, cellEntity, lineEntity,
  lazyEntity, unitColour, lineRows, unitEntity, sc,
} from './s1-common.js';

const KINDS = ['ridge', 'knn', 'donors', 'splits', 'checks', 'validation', 'models', 'embeddings', 'grids',
  'lines', 'folds', 'verify'];

registerComponent('s1-table', {
  rerenderOn: ['theme'],

  async render(el, block, ctx) {
    const kind = String(block.kind || '');
    if (!KINDS.includes(kind)) throw new Error(`s1-table: kind must be one of ${KINDS.join(', ')}.`);
    ctx.ui.loading(el, 'Loading…');
    const [s1] = await Promise.all([loadS1(ctx, block.data), loadCss({ matrix: true })]);
    const wrap = ctx.ui.el('div', { class: 's1t-wrap' });
    const draw = BUILD[kind];
    await draw(wrap, block, ctx, s1);
    el.replaceChildren(wrap);
  },
});

// ---- helpers ------------------------------------------------------------------------------------------

/** A table that scrolls sideways inside the block. `grid`: natural width (numbers); else it fits the block. */
function table(ctx, head, rows, grid = false) {
  const { el } = ctx.ui;
  return el('div', { class: 's1t-scroll' }, el('table', { class: ['s1t', grid ? null : 's1t--fit'] }, el('thead', {}, head), el('tbody', {}, rows)));
}

function choiceEntity(ctx, s1, unit, line) {
  return lazyEntity({
    kicker: 'Chosen setting',
    title: s1.unit(unit)?.label ?? unit,
    subtitle: `Held-out line ${ctx.registry.lineLabel(line)}`,
    key: `s1|choice|${unit}|${line}`,
  }, () => {
    const { el } = ctx.ui;
    const c = s1.choice(unit, line);
    const g = s1.raw.grids;
    const grid = c?.family === 'knn'
      ? [['k searched', g.k.join(', ')], ['Post-processing searched', g.post.map((p) => p.label).join(' · ')]]
      : [['λ searched', g.alpha.map(lambdaText).join(', ')]];
    return el('div', { class: 's1-details' }, kv(choiceRows(ctx, s1, unit, line)),
      section('Grid', kv(grid)), section('How it was chosen', el('p', {}, s1.raw.method.selection)));
  });
}

const textEntity = (title, kicker, text, key) => lazyEntity({ kicker, title, key }, () => {
  const p = document.createElement('div');
  p.className = 'prose prose--sm';
  p.textContent = text;
  return p;
});

/** The order of the embedding rows: the real embeddings, then the controls (as in scores.json). */
const embRows = (s1) => [...s1.embeddings.filter((e) => !e.control), ...s1.embeddings.filter((e) => e.control)];

// ---- kinds ----------------------------------------------------------------------------------------------

const BUILD = {
  ridge(wrap, block, ctx, s1) {
    const { el } = ctx.ui;
    const models = ['emb', 'emb_ctx'].filter((m) => s1.model(m));
    const lines = s1.lines;
    const head = [
      el('tr', { class: 's1t-groups' }, el('th', { class: 's1t-first' }), models.map((m) => el('th', { colspan: String(lines.length), class: 's1t-gstart' },
        el('span', { class: 'bm-dot', style: { '--dot': methodColour(ctx, m), display: 'inline-block', marginRight: '6px' } }), s1.model(m).label))),
      el('tr', {}, el('th', { class: 's1t-first' }, 'Embedding'), models.map(() => lines.map((l, i) => el('th', { class: ['num', i === 0 && 's1t-gstart'] }, ctx.registry.lineLabel(l))))),
    ];
    const rows = [];
    let sepDone = false;
    for (const e of embRows(s1)) {
      if (e.control && !sepDone) {
        rows.push(el('tr', { class: 's1t-sep' }, el('td', { colspan: String(1 + models.length * lines.length) }, 'Controls')));
        sepDone = true;
      }
      rows.push(el('tr', {}, el('td', { class: 's1t-first' }, e.label),
        models.map((m) => lines.map((l, i) => {
          const unit = s1.unitOf(m, e.id);
          const c = s1.choice(unit, l);
          const td = el('td', { class: ['num', i === 0 && 's1t-gstart', c?.at_grid_edge && 's1t-edge'] }, c ? lambdaText(c.alpha) : '—');
          if (c) {
            ctx.ui.bind(td, choiceEntity(ctx, s1, unit, l), () => ({
              title: s1.unit(unit).label,
              subtitle: `${ctx.registry.lineLabel(l)} · chosen λ`,
              colour: methodColour(ctx, m),
              rows: choiceRows(ctx, s1, unit, l),
            }));
          }
          return td;
        }))));
    }
    wrap.append(table(ctx, head, rows, true));
    const ctxChoices = lines.map((l) => [l, s1.choice('ctx', l)]).filter(([, c]) => c);
    const edge = s1.raw.checks.grid_edge;
    wrap.append(el('p', { class: 's1t-note' },
      ctxChoices.length ? `${s1.unit('ctx').label} (no embedding): ${ctxChoices.map(([l, c]) => `${ctx.registry.lineLabel(l)} λ = ${lambdaText(c.alpha)}`).join(', ')}. ` : '',
      el('span', { class: 's1t-edge' }, 'Orange'), ` = the smallest λ of the grid (without control expression ${edge.ridge.edge} of ${edge.ridge.of} choices; with it ${edge.ctx.edge} of ${edge.ctx.of}). ${s1.raw.checks.flat_edges}`));
  },

  knn(wrap, block, ctx, s1) {
    const { el } = ctx.ui;
    const lines = s1.lines;
    const head = el('tr', {}, el('th', { class: 's1t-first' }, 'Embedding'), lines.map((l) => el('th', {}, ctx.registry.lineLabel(l))));
    const rows = [];
    let sepDone = false;
    for (const e of embRows(s1)) {
      if (e.control && !sepDone) {
        rows.push(el('tr', { class: 's1t-sep' }, el('td', { colspan: String(1 + lines.length) }, 'Controls')));
        sepDone = true;
      }
      const unit = s1.unitOf('knn', e.id);
      rows.push(el('tr', {}, el('td', { class: 's1t-first' }, e.label), lines.map((l) => {
        const c = s1.choice(unit, l);
        const td = el('td', { class: 's1t-knn' }, c ? [el('span', { class: c.at_grid_edge ? 's1t-edge' : null }, `k = ${c.k}`), el('span', { class: 's1t-sub' }, c.post)] : '—');
        if (c) {
          ctx.ui.bind(td, choiceEntity(ctx, s1, unit, l), () => ({
            title: s1.unit(unit).label,
            subtitle: `${ctx.registry.lineLabel(l)} · chosen setting`,
            colour: methodColour(ctx, 'knn'),
            rows: choiceRows(ctx, s1, unit, l),
          }));
        }
        return td;
      })));
    }
    wrap.append(table(ctx, head, rows));
    const edge = s1.raw.checks.grid_edge.knn;
    wrap.append(el('p', { class: 's1t-note' }, el('span', { class: 's1t-edge' }, 'Orange'),
      ` = the largest k of the grid (${edge.edge} of ${edge.of} choices): the kNN then averages many neighbours and moves towards the training average. Post-processing of the embedding before the neighbour search, chosen with k.`));
  },

  donors(wrap, block, ctx, s1) {
    const { ui } = ctx;
    const { el } = ui;
    const bs = ctx.blockState;
    if (!bs.metric || !s1.metric(bs.metric)) bs.metric = s1.metric(block.metric) ? block.metric : s1.metrics[0].id;
    const set = 'all4';
    const host = el('div');
    const draw = () => {
      const m = s1.metric(bs.metric);
      const lines = s1.lines;
      const refs = ['copy', 'train_mean'].filter((u) => s1.unit(u));
      const head = el('tr', {}, el('th', { class: 's1t-first' }, 'Held-out line'),
        lines.map((l) => el('th', { class: 'num' }, `from ${ctx.registry.lineLabel(l)}`)),
        refs.map((u, i) => el('th', { class: ['num', i === 0 && 's1t-gstart'] }, s1.unit(u).label)));
      const rows = lines.map((held) => {
        const donors = lines.filter((d) => d !== held && s1.unit(`copy_${d}`));
        const vals = donors.map((d) => s1.value(`copy_${d}`, held, set, m.id)?.mean).filter(isNum);
        const best = vals.length ? (m.direction === 'lower' ? Math.min(...vals) : Math.max(...vals)) : null;
        const cellFor = (unit, ref) => {
          const v = s1.value(unit, held, set, m.id);
          const td = el('td', { class: ['num', ref === 0 && 's1t-gstart'] }, v ? num(ctx, m, v.mean) : '—');
          if (!v) return td;
          if (unit.startsWith('copy_') && v.mean === best) td.style.fontWeight = '700';
          ui.bind(td, cellEntity(ctx, s1, unit, held, set, m.id), () => ({
            title: s1.unit(unit).label,
            subtitle: `${m.label} · ${ctx.registry.lineLabel(held)} · ${s1.set(set).short} test set`,
            colour: unitColour(ctx, s1, unit),
            rows: [['Mean ± SD', meanSd(ctx, m, v), { strong: true }], ['Seeds', seedsText(v)], ['Test knockdowns', ctx.format.int(s1.n(set, held))]],
          }));
          return td;
        };
        return el('tr', {}, el('td', { class: 's1t-first' }, ctx.registry.lineLabel(held)),
          lines.map((d) => (d === held ? el('td', { class: 'num s1t-muted' }, '—') : cellFor(`copy_${d}`, null))),
          refs.map((u, i) => cellFor(u, i)));
      });
      host.replaceChildren(table(ctx, head, rows, true),
        el('p', { class: 's1t-note' }, `Each cell: the held-out line's ${s1.n(set, s1.lines[0])} knockdowns that were measured in all four lines, predicted by the measured change of one other line. Bold = the best single donor of the row. ${m.label}: ${m.direction === 'lower' ? 'lower' : 'higher'} is better.`));
    };
    wrap.append(el('div', { class: 's1t-controls' }, ui.select({
      label: 'Metric', title: 'Metric shown',
      options: s1.metrics.map((x) => ({ value: x.id, label: `${x.label} (${x.source})` })),
      value: bs.metric,
      onChange: (v) => { bs.metric = v; draw(); },
    })), host);
    draw();
  },

  splits(wrap, block, ctx, s1) {
    const { el } = ctx.ui;
    const head = el('tr', {}, el('th', { class: 's1t-first' }, 'Held-out line'), el('th', { class: 'num' }, 'Training knockdowns'),
      el('th', { class: 'num' }, `Test: ${s1.set('any').short}`), el('th', { class: 'num' }, `Test: ${s1.set('all4').short}`),
      el('th', { class: 'num' }, 'Left out'), el('th', {}, 'Inner folds: fit on / scored on'));
    const rows = s1.lines.map((l) => {
      const sp = s1.split(l);
      const first = el('td', { class: 's1t-first' }, ctx.registry.lineLabel(l));
      ctx.ui.bind(first, lineEntity(ctx, s1, l), { title: ctx.registry.lineLabel(l), subtitle: 'Held-out line', note: `Trained on the other three lines; ${ctx.format.int(sp.n_test_any)} test knockdowns.` });
      const tip = (title, note) => ({ title: `${ctx.registry.lineLabel(l)} · ${title}`, note });
      const c = (v, title, note) => ctx.ui.bind(el('td', { class: 'num' }, ctx.format.int(v)), null, tip(title, note));
      return el('tr', {}, first,
        c(sp.n_train, 'training knockdowns', 'Knockdown × training line: each knockdown counts once per training line that measured it.'),
        c(sp.n_test_any, s1.set('any').label, s1.set('any').description),
        c(sp.n_test_all4, s1.set('all4').label, s1.set('all4').description),
        c(sp.n_excluded, 'left out', 'Knockdowns of the held-out line that no training line measured: nothing to learn from, so they are not scored.'),
        el('td', { class: 's1t-wrap-text' }, sp.inner.map((f) => `${ctx.registry.lineLabel(f.validation)} ${ctx.format.int(f.n_fit)} / ${ctx.format.int(f.n_validation)}`).join(' · ')));
    });
    wrap.append(table(ctx, head, rows),
      el('p', { class: 's1t-note' }, 'Inner folds: each training line is left out once; the settings are fitted on the other two training lines and scored on the left-out one. The held-out line is never used for a choice.'));
  },

  // ---- S2 -------------------------------------------------------------------------------------------

  /** One row per cell line: what it contributes to S2 (its knockdowns, folds, cells and genes). */
  lines(wrap, block, ctx, s1) {
    const { el } = ctx.ui;
    const cols = [
      ['Knockdowns', (sp) => sp.n_knockdowns, 'Every knockdown of the line is predicted once per split seed, in the fold that holds it out.'],
      ['Outer folds', (sp) => sp.folds, 'The knockdowns are split into this many folds; each is predicted by a model trained on the others.'],
      ['Split seeds', (sp) => sp.seeds, 'The split is drawn again with each seed; the values on this tab are the mean over the seeds.'],
      ['Cells', (sp) => sp.n_cells, 'All cells of the prepared screen: the cells of the benchmarked knockdowns plus the control cells.'],
      ['Control cells', (sp) => sp.n_control_cells, 'Cells with a non-targeting guide. A prediction is made of cells drawn from these.'],
      ['Cells scored against', (sp) => sp.n_eval_cells, 'The measured cells the predicted cells are compared with.'],
      ['Genes measured', (sp) => sp.n_panel_genes, 'The gene panel of the line: the most variable genes plus the knockdown targets measured in the screen.'],
    ];
    const head = el('tr', {}, el('th', { class: 's1t-first' }, 'Cell line'),
      cols.map(([label]) => el('th', { class: 'num' }, label)));
    const rows = s1.lines.map((l) => {
      const sp = s1.split(l) || {};
      const first = el('td', { class: 's1t-first' }, ctx.registry.lineLabel(l));
      ctx.ui.bind(first, lineEntity(ctx, s1, l), { title: ctx.registry.lineLabel(l), subtitle: 'Cell line', rows: lineRows(ctx, s1, l) });
      return el('tr', {}, first, cols.map(([label, pick, note]) => ctx.ui.bind(
        el('td', { class: 'num' }, ctx.format.int(pick(sp))), null,
        { title: `${ctx.registry.lineLabel(l)} · ${label.toLowerCase()}`, note })));
    });
    wrap.append(table(ctx, head, rows, true), el('p', { class: 's1t-note' },
      'Every line is run on its own: a model never sees another line here. The four columns of the tables on this tab are four separate runs of the same benchmark.'));
  },

  /** What the outer folds chose, per method and cell line (S2: head and its parameter, or the fusion setting). */
  folds(wrap, block, ctx, s1) {
    const { el } = ctx.ui;
    const list = s1.raw.choices?.folds || [];
    if (!list.length) throw new Error('s1-table: the data file has no per-fold choices.');
    const by = new Map(list.map((c) => [`${c.unit}|${c.line}`, c]));
    const units = [...new Set(list.map((c) => c.unit))].filter((u) => s1.unit(u))
      .sort((a, b) => s1.units.findIndex((u) => u.id === a) - s1.units.findIndex((u) => u.id === b));
    const only = block.models ? (Array.isArray(block.models) ? block.models : [block.models]) : null;
    const shown = only ? units.filter((u) => only.includes(s1.unit(u).model)) : units;
    const head = el('tr', {}, el('th', { class: 's1t-first' }, 'Method'),
      s1.lines.map((l) => el('th', {}, ctx.registry.lineLabel(l))));
    const text = (c) => {
      if (!c) return ctx.format.dash;
      const kind = c.heads.length ? c.heads.map((h) => (h === 'knn' ? 'kNN' : h)).join(' / ') : null;
      const range = c.param_min === null || c.param_min === undefined ? null
        : c.param_min === c.param_max ? `${c.param_min}` : `${c.param_min}–${c.param_max}`;
      return [kind, range].filter(Boolean).join(' ') || (c.candidates[0] ?? ctx.format.dash);
    };
    const rows = shown.map((u) => el('tr', {},
      (() => {
        const first = el('td', { class: 's1t-first' },
          el('span', { class: 'bm-dot', style: { '--dot': unitColour(ctx, s1, u), display: 'inline-block', marginRight: '7px' } }),
          s1.unit(u).label);
        ctx.ui.bind(first, unitEntity(ctx, s1, u), { title: s1.unit(u).label, colour: unitColour(ctx, s1, u) });
        return first;
      })(),
      s1.lines.map((l) => {
        const c = by.get(`${u}|${l}`);
        const td = el('td', {}, text(c));
        if (c) {
          ctx.ui.bind(td, null, {
            title: s1.unit(u).label,
            subtitle: `${ctx.registry.lineLabel(l)} · ${ctx.format.int(c.n_folds)} fold fits`,
            colour: unitColour(ctx, s1, u),
            rows: [
              ['Fold fits', `${ctx.format.int(c.n_folds)} (${c.seeds.length} seeds × ${ctx.format.int(s1.split(l)?.folds)} folds)`],
              ['Head', c.heads.length ? c.heads.map((h) => (h === 'knn' ? 'kNN' : h)).join(', ') : `fixed by the method (${s1.model(s1.unit(u).model)?.label ?? ''})`],
              ['Parameter', c.param_min === null || c.param_min === undefined ? ctx.format.dash
                : c.param_min === c.param_max ? `${c.param_min} in every fold` : `${c.param_min} to ${c.param_max}`],
              ...(c.posts.length ? [['Preprocessing', c.posts.join(' · ')]] : []),
              ...(c.candidates.length ? [['Fusion setting', c.candidates.join(' · ')]] : []),
              ...(c.n_views ? [['Embeddings fused', ctx.format.int(c.n_views)]] : []),
            ],
          });
        }
        return td;
      })));
    wrap.append(table(ctx, head, rows), el('p', { class: 's1t-note' },
      'One cell per method and line: the head the folds chose and the range of its parameter over the fold fits. Where the method fixes the head, the cell shows the parameter alone. Hover a cell for the preprocessing and the fusion setting. ',
      s1.raw.method.selection));
  },

  /** The automatic checks of the S2 run, per cell line. */
  verify(wrap, block, ctx, s1) {
    const { el } = ctx.ui;
    const c = s1.raw.checks;
    if (!c?.rows) throw new Error('s1-table: the data file has no checks of this shape.');
    const head = el('tr', {}, el('th', { class: 's1t-first' }, 'Check'),
      s1.lines.map((l) => el('th', { class: 'num' }, ctx.registry.lineLabel(l))),
      el('th', { class: 'num' }, 'All four'));
    const rows = c.rows.map((r) => {
      const first = el('td', { class: ['s1t-first', 's1t-wrap-text'] }, r.is_check ? el('span', { class: 's1t-ok' }, '✓ ') : null, r.what);
      ctx.ui.bind(first, textEntity(r.is_check ? 'Check' : 'Count', r.is_check ? 'S2 check' : 'S2 count', r.what, `s2|check|${r.id}`),
        { title: r.is_check ? 'Check' : 'Count', note: r.what });
      return el('tr', {}, first,
        s1.lines.map((l) => el('td', { class: 'num' }, ctx.format.int(r.by_line[l]))),
        el('td', { class: 'num' }, ctx.format.int(s1.lines.reduce((a, l) => a + (r.by_line[l] || 0), 0))));
    });
    wrap.append(table(ctx, head, rows), el('p', { class: 's1t-note' },
      `${ctx.format.int(c.failed)} of the comparisons disagree. ${c.note}`));
  },

  checks(wrap, block, ctx, s1) {
    const { el } = ctx.ui;
    const c = s1.raw.checks;
    const fam = { ridge: 'Ridge λ (without control expression)', ctx: 'Ridge λ with control expression', knn: 'kNN k' };
    const head = el('tr', {}, el('th', { class: 's1t-first' }, 'Check'), el('th', {}, 'What was checked'), el('th', {}, 'Result'));
    const row = (name, what, result, ok, entity) => {
      const first = el('td', { class: 's1t-first' }, name);
      ctx.ui.bind(first, entity, { title: name, note: what });
      return el('tr', {}, first, el('td', { class: 's1t-wrap-text' }, what),
        el('td', { class: 's1t-wrap-text' }, ok === true ? el('span', { class: 's1t-ok' }, '✓ ') : ok === false ? el('span', { class: 's1t-bad' }, '✗ ') : null, result));
    };
    const rows = [
      el('tr', { class: 's1t-sep' }, el('td', { colspan: '3' }, 'Every run')),
      row('Automatic checks', c.automatic.what, `${c.automatic.passed} passed, ${c.automatic.failed} failed`, c.automatic.failed === 0,
        textEntity('Automatic checks', 'S1 checks', `${c.automatic.passed} checks passed and ${c.automatic.failed} failed: ${c.automatic.what}.`, 's1|check|auto')),
      el('tr', { class: 's1t-sep' }, el('td', { colspan: '3' }, 'Settings at the edge of the grid')),
      ...Object.entries(c.grid_edge).map(([k, g]) => {
        const vals = Object.entries(g.values || {}).map(([v, n]) => `${k === 'knn' ? `k ${v}` : `λ ${lambdaText(Number(v))}`} (${n}×)`).join(', ');
        const by = Object.entries(g.by_model || {}).map(([mdl, n]) => `${s1.model(mdl)?.label ?? mdl} ${n}`).join(', ');
        const result = g.edge ? `${g.edge} of ${g.of} at the edge: ${vals}${by ? ` (${by})` : ''}` : `none of ${g.of}`;
        const what = k === 'knn' ? 'Is the chosen k the largest of the grid?' : 'Is the chosen λ the smallest or largest of the grid?';
        return row(fam[k] || k, what, result, null, textEntity(fam[k] || k, 'S1 checks', `${result}. ${k === 'knn' ? '' : c.flat_edges}`, `s1|check|edge|${k}`));
      }),
      el('tr', { class: 's1t-sep' }, el('td', { colspan: '3' }, 'Independent re-check (12 Dec)')),
      ...c.recheck.map((r) => row(`${r.id}. ${r.check}`, r.what, r.result, true, textEntity(r.check, 'Independent re-check', `${r.what} ${r.result}`, `s1|check|re|${r.id}`))),
    ];
    wrap.append(table(ctx, head, rows), el('p', { class: 's1t-note' }, c.flat_edges));
  },

  async validation(wrap, block, ctx, s1) {
    const { el } = ctx.ui;
    const files = await Promise.all(s1.lines.map((l) => ctx.data.json(`s1/umap_${l}.json`)));
    const label = (u) => s1.unit(u)?.label ?? u;
    const kindOf = (check) => (/run's predictions/.test(check) ? 'Recomputed vs the predictions saved by the run'
      : /smoke unit/.test(check) ? 'Recomputed vs a separate small run with its own λ'
        : /choice table/.test(check) ? "Training size, fallbacks and control-expression PCA vs the run's records" : check);
    // one row per prediction and kind of check, one column per held-out line ("–": no such check for that line)
    const byKey = new Map();
    files.forEach((f) => {
      for (const v of f.validation || []) {
        const key = `${v.unit}|${kindOf(v.check)}`;
        if (!byKey.has(key)) byKey.set(key, { unit: v.unit, kind: kindOf(v.check), by: {} });
        byKey.get(key).by[v.line] = v;
      }
    });
    const head = el('tr', {}, el('th', { class: 's1t-first' }, 'Prediction'), el('th', {}, 'Compared'),
      ...s1.lines.map((l) => el('th', {}, ctx.registry.lineLabel(l))));
    const cell = (r, line) => {
      const v = r.by[line];
      if (!v) return el('td', { class: 's1t-muted' }, '–');
      let content;
      let text;
      if (v.status) {
        content = el('span', { class: 's1t-muted' }, 'not compared');
        text = 'Not compared: the predictions saved by the run for this line are not on the computer that built the maps.';
      } else if (isNum(v.max_abs_diff)) {
        content = [el('span', { class: v.ok ? 's1t-ok' : 's1t-bad' }, v.ok ? '✓ ' : '✗ '), v.max_abs_diff === 0 ? 'identical' : `≤ ${v.max_abs_diff.toExponential(1)}`];
        text = `Largest difference ${v.max_abs_diff === 0 ? '0' : v.max_abs_diff.toExponential(1)} over ${ctx.format.int(v.n_knockdowns)} knockdowns × ${ctx.format.int(v.n_genes)} genes: ${v.ok ? 'passed' : 'failed'}.`;
      } else {
        content = [el('span', { class: v.ok ? 's1t-ok' : 's1t-bad' }, v.ok ? '✓ ' : '✗ '), v.ok ? 'the same' : 'different'];
        text = `${v.ok ? 'Passed' : 'Failed'}.${v.details_equal ? ` Compared: ${Object.keys(v.details_equal).join(', ').replace(/_/g, ' ')}.` : ''}`;
      }
      const td = el('td', {}, content);
      ctx.ui.bind(td, textEntity(`${label(r.unit)} · ${ctx.registry.lineLabel(line)}`, 'UMAP check', `${r.kind}. ${text}`, `s1|val|${line}|${r.unit}|${r.kind}`),
        { title: label(r.unit), subtitle: ctx.registry.lineLabel(line), note: `${r.kind}. ${text}` });
      return td;
    };
    // the measured references first (cross-line mean, training average, the donors in line order), then the models,
    // then the checks against the small separate runs
    const kindRank = (k) => (/saved by the run/.test(k) ? 0 : /run's records/.test(k) ? 1 : 2);
    const refs = ['copy', 'train_mean', ...s1.lines.map((l) => `copy_${l}`)];
    const unitRank = (u) => (refs.includes(u) ? refs.indexOf(u) : refs.length);
    const ordered = [...byKey.values()].map((r, i) => ({ r, i }))
      .sort((a, b) => kindRank(a.r.kind) - kindRank(b.r.kind) || unitRank(a.r.unit) - unitRank(b.r.unit) || a.i - b.i)
      .map((x) => x.r);
    const rows = ordered.map((r) => el('tr', {},
      el('td', { class: 's1t-first' }, label(r.unit)),
      el('td', { class: 's1t-wrap-text' }, r.kind),
      ...s1.lines.map((l) => cell(r, l))));
    const notCompared = [...byKey.values()].some((r) => Object.values(r.by).some((v) => v.status));
    const notes = [notCompared ? '"Not compared": the predictions the run saved for that line are not on the computer that built the maps. Their training sizes, fallbacks and control-expression PCA match the run\'s records in every line.' : '',
      files[0]?.method?.predictions || ''].filter(Boolean);
    wrap.append(table(ctx, head, rows), ...notes.map((t) => el('p', { class: 's1t-note' }, t)));
  },

  models(wrap, block, ctx, s1) {
    const { el } = ctx.ui;
    const head = el('tr', {}, el('th', { class: 's1t-first' }, 'Method'), el('th', {}, 'Role'), el('th', {}, 'What it does'));
    const role = { baseline: 'baseline', model: 'model', reference: 'reference' };
    const rows = s1.models.map((m) => {
      const first = el('td', { class: 's1t-first' }, el('span', { class: 'bm-dot', style: { '--dot': methodColour(ctx, m.id), display: 'inline-block', marginRight: '7px' } }), m.label);
      ctx.ui.bind(first, textEntity(m.label, `${sc(s1)} method`, m.description, `${s1.scenario}|model|${m.id}`), { title: m.label, colour: methodColour(ctx, m.id), note: m.description });
      return el('tr', {}, first, el('td', {}, role[m.kind] || m.kind), el('td', { class: 's1t-wrap-text' }, m.description));
    });
    wrap.append(table(ctx, head, rows));
  },

  embeddings(wrap, block, ctx, s1) {
    const { el } = ctx.ui;
    const head = el('tr', {}, el('th', { class: 's1t-first' }, 'Embedding'), el('th', {}, 'Built from'));
    const rows = embRows(s1).map((e) => {
      const first = el('td', { class: 's1t-first' }, e.label, e.control ? el('span', { class: 's1-tag-control', style: { marginLeft: '8px' } }, 'control') : null);
      ctx.ui.bind(first, textEntity(e.label, e.control ? 'Control embedding' : 'Embedding', e.description, `${s1.scenario}|emb|${e.id}`), { title: e.label, note: e.description });
      return el('tr', {}, first, el('td', { class: 's1t-wrap-text' }, e.description));
    });
    wrap.append(table(ctx, head, rows));
  },

  grids(wrap, block, ctx, s1) {
    const { el } = ctx.ui;
    const g = s1.raw.grids;
    const pre = g.preprocess || {};
    const items = [
      ['Ridge λ', g.alpha.map(lambdaText).join(', '), 'The strength of the ridge penalty; one λ per model, embedding and held-out line.'],
      ['kNN k', g.k.join(', '), 'How many nearest training knockdowns (in the embedding) are averaged.'],
      ['kNN post-processing', g.post.map((p) => p.label).join(' · '), 'How the embedding is transformed before the neighbour search; chosen together with k.'],
      ['Embedding preprocessing (ridge)', `${pre.scale === 'zscore' ? 'z-score' : pre.scale}${pre.pca ? `, then PCA to ${pre.pca} components` : ''}`, 'Fitted on the training knockdowns only.'],
      ['Choice', s1.raw.method.selection, ''],
      ['Values', s1.raw.method.values, ''],
    ];
    const head = el('tr', {}, el('th', { class: 's1t-first' }, 'Setting'), el('th', {}, 'Values'));
    const rows = items.map(([name, values, note]) => {
      const first = el('td', { class: 's1t-first' }, name);
      ctx.ui.bind(first, textEntity(name, 'S1 setting', `${values}${note ? `. ${note}` : ''}`, `s1|grid|${name}`), { title: name, note: note || values });
      return el('tr', {}, first, el('td', { class: 's1t-wrap-text' }, values));
    });
    wrap.append(table(ctx, head, rows));
  },
};

