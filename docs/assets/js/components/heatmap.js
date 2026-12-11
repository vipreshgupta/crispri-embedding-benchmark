/**
 * `heatmap` block: alignment of the embedding spaces, as tables of coloured, labelled cells.
 *
 *   - type: heatmap
 *     source_data: alignment-response       spaces (rows) × measures × lines (columns), from alignment.json
 *     measures: [mutual_knn, tsi, qsi]      which measures, in this order (default: all in the file)
 *
 *   - type: heatmap
 *     source_data: alignment-pairs          embedding × embedding (lower triangle) for one measure at a time
 *     measures: [mutual_knn, tsi, ...]      the measures offered by the picker (the first is shown first)
 *     measure: tsi                          optional: the measure shown first
 *
 * Colour: one sequential blue for the whole block (the --seq-* tokens). Each measure is scaled on its own,
 * from its chance level (surface colour) to the best value of that measure in the block (strongest blue);
 * every measure header states the chance level and the range of the values shown. In the pair matrix a
 * cell runs from the pair's shuffled-gene null to 1 (identical geometry). Values below chance stay at the
 * surface colour and are set in italics.
 *
 * Hover any cell for its numbers (the cell is shown enlarged and its row and column are highlighted, via
 * ctx.zoom.table), click for details: a response cell opens the `space` details of that
 * line (the 4-line mean of a single embedding opens the model); row labels open the model (or the fused
 * space); a pair cell opens the two embeddings with their numbers.
 */
import { registerComponent } from '../core/registry.js';

// ---- shared stylesheet of this group of blocks (added once) ------------------------------------
const CSS_HREF = new URL('../../css/components/blocks.css', import.meta.url).href;
function blocksCss() {
  let link = document.querySelector('link[data-blocks-css]');
  if (!link) {
    link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = CSS_HREF;
    link.dataset.blocksCss = '';
    link.ready = new Promise((resolve) => { link.onload = resolve; link.onerror = resolve; });
    document.head.append(link);
  }
  return link.ready || Promise.resolve();
}

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const clamp01 = (x) => Math.max(0, Math.min(1, x));

/**
 * Number with the metric's digits; very small non-zero numbers (chance levels such as 0.0002) keep two
 * significant digits instead of rounding to 0.000.
 */
function fmt(ctx, metric, v) {
  if (!isNum(v)) return ctx.format.dash;
  const digits = ctx.format.digits(metric);
  if (v !== 0 && Math.abs(v) < 0.5 * 10 ** -digits) return ctx.format.num(v, Math.min(6, 1 - Math.floor(Math.log10(Math.abs(v)))));
  return ctx.format.metric(metric, v);
}

/** Text of a range of chance levels: one value, or "a–b" when the lines differ. */
function chanceText(ctx, metric, values) {
  const xs = values.filter(isNum);
  if (!xs.length) return 'none';
  const lo = Math.min(...xs);
  const hi = Math.max(...xs);
  const a = fmt(ctx, metric, lo);
  const b = fmt(ctx, metric, hi);
  return a === b ? a : `${a}–${b}`;
}

/** Background and text colour of a cell at position t (0 = chance, 1 = best) on the block's scale. */
function paint(ctx, node, t) {
  const bg = ctx.colours.sequential(clamp01(t));
  node.style.background = bg;
  node.style.color = ctx.colours.textOn(bg);
}

/** Legend: the single colour ramp and what its ends mean. */
function legend(ctx, low, high) {
  const stops = [0, 0.25, 0.5, 0.75, 1].map((t) => ctx.colours.sequential(t)).join(', ');
  return ctx.ui.el('div', { class: 'hm-legend' },
    ctx.ui.el('span', {}, low),
    ctx.ui.el('span', { class: 'hm-legend-bar', style: { background: `linear-gradient(90deg, ${stops})` }, 'aria-hidden': 'true' }),
    ctx.ui.el('span', {}, high),
    ctx.ui.el('span', { style: { marginLeft: '10px' } }, ctx.ui.el('span', { class: 'na hatch' }), ' no value'));
}

/** Model of an alignment space id (the model whose alignment_space it is), or null for fused spaces. */
function modelOfSpace(ctx, spaceId) {
  return ctx.registry.models().find((m) => m.alignment_space === spaceId) || ctx.registry.model(spaceId) || null;
}

/** Fused spaces are coloured like the fusion group of the same technique (concat, gcca, procrustes). */
const FUSED_TECHNIQUE = { fused_concat: 'concat', fused_cca: 'gcca', fused_procrustes: 'procrustes' };

function spaceColour(ctx, space) {
  const model = modelOfSpace(ctx, space.id);
  if (model) return ctx.colours.model(model.id);
  const tech = FUSED_TECHNIQUE[space.id] || String(space.id).replace(/^fused_/, '');
  const fusion = ctx.registry.models({ kinds: ['fusion'] }).find((m) => m.technique === tech);
  return fusion ? ctx.colours.group(fusion.group) : ctx.colours.token('--muted');
}

/** Rows of the response heatmap: single spaces grouped by their models.yaml group, then the fused ones. */
function rowGroups(ctx, spaces) {
  const singles = spaces.filter((s) => s.kind !== 'fusion');
  const fused = spaces.filter((s) => s.kind === 'fusion');
  const groups = [];
  const byGroup = new Map();
  for (const s of singles) {
    const model = modelOfSpace(ctx, s.id);
    const gid = model?.group || 'other';
    if (!byGroup.has(gid)) byGroup.set(gid, []);
    byGroup.get(gid).push({ ...s, model });
  }
  // models.yaml group order first, then any group not listed there
  const order = ctx.registry.groups().map((g) => g.id);
  const ids = [...byGroup.keys()].sort((a, b) => {
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
  });
  for (const gid of ids) {
    groups.push({ id: gid, label: ctx.registry.group(gid)?.label || gid, colour: ctx.colours.group(gid), rows: byGroup.get(gid) });
  }
  if (fused.length) {
    groups.push({ id: 'fused', label: 'Fused spaces (the nine embeddings combined)', colour: ctx.colours.token('--muted'), rows: fused.map((s) => ({ ...s, model: null })) });
  }
  return groups;
}

/** Entity opened by a row label: the model of a single space, else the space itself over all lines. */
function rowEntity(row) {
  return row.model ? { type: 'model', id: row.model.id } : { type: 'space', line: 'all', space: row.id };
}

/** Mark rows whose model is pinned. */
function markPinned(root, ctx) {
  const pinned = new Set(ctx.state.get('pinned') || []);
  for (const tr of root.querySelectorAll('tr[data-model]')) tr.classList.toggle('is-pinned', pinned.has(tr.dataset.model));
  for (const th of root.querySelectorAll('th[data-model]')) th.classList.toggle('is-pinned', pinned.has(th.dataset.model));
}

// ================================================================================================
// spaces × measures × lines
// ================================================================================================

async function renderResponse(el, block, ctx) {
  const { ui, registry } = ctx;
  const a = await ctx.data.alignment();
  const available = a.metrics || [...new Set((a.response || []).map((r) => r.metric))];
  const measures = (block.measures || available).filter((m) => available.includes(m));
  if (!measures.length) throw new Error(`None of the measures ${JSON.stringify(block.measures)} is in alignment.json (it has ${available.join(', ')}).`);
  const lineIds = a.lines || registry.lines().map((l) => l.id);
  const lines = registry.lines().filter((l) => lineIds.includes(l.id));
  const spaces = a.spaces || [...new Set(a.response.map((r) => r.space))].map((id) => ({ id, label: registry.label(id), kind: id.startsWith('fused_') ? 'fusion' : 'single' }));
  const spaceLabel = (id) => (modelOfSpace(ctx, id) ? registry.label(modelOfSpace(ctx, id).id) : spaces.find((s) => s.id === id)?.label || registry.label(id));

  // value lookup and the 4-line mean of each space and measure
  const values = new Map();
  for (const r of a.response || []) values.set(`${r.space}|${r.metric}|${r.line}`, r);
  const value = (space, metric, line) => {
    if (line === 'all') {
      const xs = lines.map((l) => values.get(`${space}|${metric}|${l.id}`)?.value).filter(isNum);
      return xs.length ? { value: mean(xs), nLines: xs.length } : null;
    }
    return values.get(`${space}|${metric}|${line}`) || null;
  };
  // chance level of a space in a line (its own row's chance: CKA, Procrustes and CCA depend on the space),
  // else the line's (TSI, QSI, shared neighbours), else metrics.yaml; 'all' = mean over the lines
  const chance = (metric, line, space) => {
    if (line === 'all') return mean(lines.map((l) => chance(metric, l.id, space)).filter(isNum));
    const own = space ? values.get(`${space}|${metric}|${line}`)?.chance : null;
    if (isNum(own)) return own;
    const c = a.chance?.[line]?.[metric];
    return isNum(c) ? c : registry.metric(metric)?.chance ?? null;
  };
  const columns = [{ id: 'all', label: 'Mean (4 lines)', short: 'Mean' }, ...lines.map((l) => ({ id: l.id, label: l.label, short: l.label }))];

  // per measure: chance levels, range on the page and the best value (direction from metrics.yaml)
  const scales = new Map();
  for (const m of measures) {
    const lower = registry.metric(m)?.direction === 'lower';
    const all = [];
    for (const s of spaces) for (const c of columns) { const v = value(s.id, m, c.id)?.value; if (isNum(v)) all.push(v); }
    scales.set(m, {
      lower,
      min: all.length ? Math.min(...all) : null,
      max: all.length ? Math.max(...all) : null,
      best: all.length ? (lower ? Math.min(...all) : Math.max(...all)) : null,
      chances: spaces.flatMap((sp) => lines.map((l) => chance(m, l.id, sp.id))),
    });
  }
  const position = (m, v, line, space) => {
    const s = scales.get(m);
    const c = chance(m, line, space);
    if (!isNum(v) || !isNum(s.best)) return 0;
    const from = isNum(c) ? c : (s.lower ? s.max : s.min);
    if (s.best === from) return 0;
    return (v - from) / (s.best - from);
  };
  // rank of a space among all spaces in one column (1 = best)
  const rank = (m, line, v) => {
    const s = scales.get(m);
    const xs = spaces.map((sp) => value(sp.id, m, line)?.value).filter(isNum);
    return { rank: 1 + xs.filter((x) => (s.lower ? x < v : x > v)).length, of: xs.length };
  };

  const groups = rowGroups(ctx, spaces);

  // ---- toolbar: the colour legend ------------------------------------------------------------
  el.append(ui.toolbar(legend(ctx, 'chance', 'best value of the measure on this page')));

  // ---- table ---------------------------------------------------------------------------------
  const table = ui.el('table', { class: 'hm-table', 'aria-label': block.title || 'Alignment heatmap' });
  const head1 = ui.el('tr', {}, ui.el('th', { class: 'hm-corner', rowspan: 2, scope: 'col' }, 'Space'));
  const head2 = ui.el('tr');
  for (const m of measures) {
    const s = scales.get(m);
    const name = ui.el('span', { class: 'hm-measure-name' }, registry.label(m));
    ui.bind(name, { type: 'metric', id: m }, () => ({
      ...ui.describe({ type: 'metric', id: m }),
      rows: [
        ['Better', s.lower ? 'lower' : 'higher'],
        ['Chance', chanceText(ctx, m, s.chances)],
        ['Range on this page', `${fmt(ctx, m, s.min)} – ${fmt(ctx, m, s.max)}`],
      ],
      note: a.method?.measures?.[m] || ui.describe({ type: 'metric', id: m })?.note,
    }));
    head1.append(ui.el('th', { class: 'hm-measure', colspan: columns.length, scope: 'colgroup' },
      name,
      ui.el('span', { class: 'hm-measure-scale' }, `chance ${chanceText(ctx, m, s.chances)} · range on page ${fmt(ctx, m, s.min)}–${fmt(ctx, m, s.max)}`)));
    columns.forEach((c, i) => {
      const th = ui.el('th', { class: ['hm-col', i === 0 && 'is-first', c.id === 'all' && 'is-mean'], scope: 'col', dataset: { zc: `${m}|${c.id}` } });
      const label = ui.el('span', {}, c.short);
      if (c.id === 'all') {
        ui.bind(label, null, { title: 'Mean of the four lines', subtitle: registry.label(m), note: 'Plain mean of the line values; the frame marks this column.' });
      } else {
        ui.bind(label, { type: 'line', line: c.id }, () => ({ title: c.label, subtitle: 'Cell line', rows: [['Genes compared', a.n_genes?.[c.id] ? ctx.format.int(a.n_genes[c.id]) : null], ['Chance', chanceText(ctx, m, spaces.map((sp) => chance(m, c.id, sp.id)))]] }));
      }
      th.append(label);
      head2.append(th);
    });
  }
  table.append(ui.el('thead', {}, head1, head2));

  const tbody = ui.el('tbody');
  const totalCols = 1 + measures.length * columns.length;
  for (const g of groups) {
    tbody.append(ui.el('tr', { class: 'hm-group' },
      ui.el('th', { colspan: totalCols, scope: 'colgroup' }, ui.el('span', { style: { '--strip': g.colour } }, ui.el('i'), g.label))));
    for (const row of g.rows) {
      const colour = spaceColour(ctx, row);
      const tr = ui.el('tr', { dataset: { model: row.model?.id ?? null, space: row.id } });
      const labelText = spaceLabel(row.id);
      const inner = ui.el('div', { class: 'hm-rowhead-in', style: { '--strip': colour } },
        ui.el('span', { class: 'hm-strip' }),
        ui.el('span', { class: 'hm-rowhead-label' }, labelText),
        ui.el('span', { class: 'hm-pin-mark', title: 'Pinned' }, ui.icon('pin', 13)));
      ui.bind(inner, rowEntity(row), row.model ? null : () => ({
        title: labelText,
        subtitle: 'Fused space',
        colour,
        note: a.method?.fused?.[row.id] || '',
      }));
      tr.append(ui.el('th', { class: 'hm-rowhead', scope: 'row' }, inner));

      for (const m of measures) {
        columns.forEach((c, i) => {
          const v = value(row.id, m, c.id);
          const td = ui.el('td', { class: ['hm-cell', i === 0 && 'is-first', c.id === 'all' && 'is-mean'], dataset: { zc: `${m}|${c.id}` } });
          if (!v || !isNum(v.value)) {
            td.classList.add('is-na', 'hatch');
            td.textContent = '';
            ui.bind(td, null, { title: labelText, subtitle: `${registry.label(m)} · ${c.label}`, note: 'No value for this space and line in alignment.json.' });
          } else {
            const t = position(m, v.value, c.id, row.id);
            paint(ctx, td, t);
            if (t <= 0) td.classList.add('is-below');
            td.textContent = fmt(ctx, m, v.value);
            const ch = chance(m, c.id, row.id);
            const entity = c.id === 'all' && row.model ? { type: 'model', id: row.model.id } : { type: 'space', line: c.id, space: row.id };
            ui.bind(td, entity, () => {
              const r = rank(m, c.id, v.value);
              const ratio = isNum(ch) && ch > 0 && registry.metric(m)?.direction !== 'lower' ? v.value / ch : null;
              return {
                title: labelText,
                subtitle: `${registry.label(m)} · ${c.id === 'all' ? `mean of ${v.nLines} lines` : c.label}`,
                colour,
                rows: [
                  [registry.label(m), fmt(ctx, m, v.value), { strong: true }],
                  [c.id === 'all' ? 'Chance (mean)' : 'Chance', fmt(ctx, m, ch)],
                  ratio && ratio > 1.05 && ch < 0.1 ? ['Times chance', `${ctx.format.num(ratio, 1)}×`] : null,
                  ['Rank', `${r.rank} of ${r.of}`],
                  isNum(v.n) ? ['Genes compared', ctx.format.int(v.n)] : null,
                ],
                note: t <= 0 ? 'At or below chance.' : null,
                hint: c.id === 'all' && row.model ? 'Click for the embedding' : 'Click for details',
              };
            });
          }
          tr.append(td);
        });
      }
      tbody.append(tr);
    }
  }
  table.append(tbody);
  const wrap = ui.el('div', { class: 'bk-scroll hm-wrap' }, table);
  el.append(wrap);
  ctx.zoom.table(table, { cells: 'td.hm-cell' }); // hover: enlarged cell, row and column highlighted
  el.append(ui.el('p', { class: 'bk-note' },
    `Rows: ${spaces.length} spaces (${spaces.filter((s) => s.kind !== 'fusion').length} single embeddings, ${spaces.filter((s) => s.kind === 'fusion').length} fused). `
    + 'Each measure has its own scale: the surface colour is chance, the strongest blue the best value of that measure in this table. '
    + 'Italic values are at or below chance. Scroll sideways for more measures.'));

  // the second header row sits under the first one when the header sticks
  requestAnimationFrame(() => {
    const h = head1.getBoundingClientRect().height;
    if (h) table.style.setProperty('--hm-head1', `${Math.round(h)}px`);
  });
  markPinned(el, ctx);
}

// ================================================================================================
// embedding × embedding
// ================================================================================================

async function renderPairs(el, block, ctx) {
  const { ui, registry } = ctx;
  const a = await ctx.data.alignment();
  const pairs = a.pairs || [];
  const available = a.metrics || [...new Set(pairs.map((p) => p.metric))];
  const measures = (block.measures || available).filter((m) => pairs.some((p) => p.metric === m));
  if (!measures.length) throw new Error('alignment.json has no embedding-vs-embedding pairs for the requested measures.');
  const ids = a.pair_spaces || [...new Set(pairs.flatMap((p) => [p.a, p.b]))];
  const labelOf = (id) => (modelOfSpace(ctx, id) ? registry.label(modelOfSpace(ctx, id).id) : registry.label(id));
  const shortOf = (id) => (modelOfSpace(ctx, id) ? registry.short(modelOfSpace(ctx, id).id) : registry.label(id));

  const state = ctx.blockState;
  if (!measures.includes(state.measure)) state.measure = measures.includes(block.measure) ? block.measure : measures[0];

  const desc = ui.el('p', { class: 'hm-pairs-desc' });
  const holder = ui.el('div');
  const picker = ui.select({
    label: 'Measure',
    options: measures.map((m) => ({ value: m, label: registry.label(m) })),
    value: state.measure,
    onChange: (v) => { state.measure = v; draw(); },
  });
  const legendHolder = ui.el('div');
  el.append(ui.toolbar(picker, legendHolder), desc, holder);

  function draw() {
    const m = state.measure;
    const lookup = new Map();
    for (const p of pairs) if (p.metric === m) { lookup.set(`${p.a}|${p.b}`, p); lookup.set(`${p.b}|${p.a}`, p); }
    const list = pairs.filter((p) => p.metric === m && isNum(p.value));
    const lo = list.length ? Math.min(...list.map((p) => p.value)) : null;
    const hi = list.length ? Math.max(...list.map((p) => p.value)) : null;
    const nulls = list.map((p) => p.null).filter(isNum);
    desc.replaceChildren(
      ui.el('strong', {}, registry.label(m)), ': ',
      String(a.method?.measures?.[m] || ctx.md.text(registry.metric(m)?.definition || '')).replace(/^[^:]{1,40}:\s*/, ''),
      ui.el('span', { class: 'hm-stats' }, `shuffled null ${chanceText(ctx, m, nulls)} · range on page ${fmt(ctx, m, lo)}–${fmt(ctx, m, hi)} · ${list.length} pairs`));
    legendHolder.replaceChildren(legend(ctx, 'shuffled null', '1 (same geometry)'));

    const table = ui.el('table', { class: 'hm-table hm-pairs', 'aria-label': `${registry.label(m)}, embedding vs embedding` });
    const head = ui.el('tr', {}, ui.el('th', { class: 'hm-corner', scope: 'col' }, `${registry.label(m)} · ${a.n_pairs ? `${ctx.format.int(a.n_pairs)} genes` : ''}`));
    ids.forEach((id) => {
      const model = modelOfSpace(ctx, id);
      const span = ui.el('span', {}, shortOf(id));
      if (model) ui.bind(span, { type: 'model', id: model.id });
      head.append(ui.el('th', { class: 'hm-colhead-v', scope: 'col', dataset: { model: model?.id ?? null, zc: id } }, span));
    });
    table.append(ui.el('thead', {}, head));
    const body = ui.el('tbody');
    ids.forEach((rid, i) => {
      const rmodel = modelOfSpace(ctx, rid);
      const colour = rmodel ? ctx.colours.model(rmodel.id) : ctx.colours.token('--muted');
      const inner = ui.el('div', { class: 'hm-rowhead-in', style: { '--strip': colour } },
        ui.el('span', { class: 'hm-strip' }),
        ui.el('span', { class: 'hm-rowhead-label' }, labelOf(rid)),
        ui.el('span', { class: 'hm-pin-mark', title: 'Pinned' }, ui.icon('pin', 13)));
      if (rmodel) ui.bind(inner, { type: 'model', id: rmodel.id });
      const tr = ui.el('tr', { dataset: { model: rmodel?.id ?? null } }, ui.el('th', { class: 'hm-rowhead', scope: 'row' }, inner));
      ids.forEach((cid, j) => {
        const td = ui.el('td', { class: 'hm-cell', dataset: { zc: cid } });
        if (j > i) {
          td.classList.add('is-empty');
        } else if (j === i) {
          td.classList.add('is-diag');
          td.textContent = '1';
          ui.bind(td, null, { title: labelOf(rid), subtitle: 'compared with itself', note: 'A space compared with itself scores 1 on every measure.' });
        } else {
          const p = lookup.get(`${rid}|${cid}`);
          if (!p || !isNum(p.value)) {
            td.classList.add('is-na', 'hatch');
            ui.bind(td, null, { title: `${labelOf(rid)} vs ${labelOf(cid)}`, subtitle: registry.label(m), note: 'No value for this pair.' });
          } else {
            const from = isNum(p.null) ? p.null : 0;
            const t = (p.value - from) / (1 - from);
            paint(ctx, td, t);
            if (t <= 0) td.classList.add('is-below');
            td.textContent = fmt(ctx, m, p.value);
            const ranked = list.filter((q) => q.value > p.value).length + 1;
            const tip = () => ({
              title: `${labelOf(rid)} vs ${labelOf(cid)}`,
              subtitle: `${registry.label(m)} · ${a.n_pairs ? `${ctx.format.int(a.n_pairs)} genes` : 'embedding vs embedding'}`,
              rows: [
                [registry.label(m), fmt(ctx, m, p.value), { strong: true }],
                ['Shuffled null', fmt(ctx, m, p.null)],
                ['Rank among pairs', `${ranked} of ${list.length}`],
              ],
              note: t <= 0 ? 'At or below the shuffled null.' : null,
              hint: 'Click for details',
            });
            ui.bind(td, null, tip);
            // a pair has two models: open a small panel with both and the numbers
            td.tabIndex = 0;
            td.setAttribute('role', 'button');
            td.classList.add('is-interactive');
            const open = () => {
              ctx.tooltip.hide();
              const box = ui.el('div', {},
                ctx.details.section(null, ctx.details.kv([
                  [registry.label(m), fmt(ctx, m, p.value)],
                  ['Shuffled null', fmt(ctx, m, p.null)],
                  ['Rank among pairs', `${ranked} of ${list.length}`],
                  ['Genes compared', a.n_pairs ? ctx.format.int(a.n_pairs) : null],
                ])),
                ctx.details.section('What it measures', ui.el('p', { class: 'prose prose--sm' }, a.method?.measures?.[m] || '')),
                ctx.details.section('Null', ui.el('p', { class: 'prose prose--sm' }, a.method?.pairs_null || '')),
                ctx.details.section('Open', ui.el('div', { class: 'dlinks' },
                  rmodel ? ui.link({ type: 'model', id: rmodel.id }) : null,
                  modelOfSpace(ctx, cid) ? ui.link({ type: 'model', id: modelOfSpace(ctx, cid).id }) : null,
                  ui.link({ type: 'metric', id: m }))));
              ctx.details.open({ type: 'html', kicker: 'Embedding vs embedding', title: `${labelOf(rid)} vs ${labelOf(cid)}`, subtitle: registry.label(m), node: box });
            };
            td.addEventListener('click', open);
            td.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
          }
        }
        tr.append(td);
      });
      body.append(tr);
    });
    table.append(body);
    ctx.zoom.table(table, { cells: 'td.hm-cell:not(.is-diag)' });
    holder.replaceChildren(ui.el('div', { class: 'bk-scroll hm-wrap' }, table),
      ui.el('p', { class: 'bk-note' }, 'Lower triangle: each pair once. Colour from the shuffled-gene null (surface) to 1 (strongest blue); italic values are at or below the null.'));
    markPinned(holder, ctx);
  }
  draw();
}

registerComponent('heatmap', {
  async render(el, block, ctx) {
    await blocksCss();
    const kind = block.source_data || 'alignment-response';
    if (kind === 'alignment-response') return renderResponse(el, block, ctx);
    if (kind === 'alignment-pairs') return renderPairs(el, block, ctx);
    throw new Error(`heatmap: unknown source_data "${kind}" (use alignment-response or alignment-pairs).`);
  },
  // pins only change the row highlight
  update(el, block, ctx) {
    markPinned(el, ctx);
  },
});
