/**
 * Details renderers for knockdowns (`gene`) and spaces (`space`) - DEVELOPER.md, "Details entities".
 *
 *   ctx.details.open({type: 'gene', gene: 'SUPT5H', line: 'k562', space: 'string_functional'})
 *   ctx.details.open({type: 'space', line: 'k562', space: 'fused_concat'})
 *
 * gene:  facts (cells, test folds, response strength and its percentile, response group, DepMap effect,
 *        whether it is on the UMAP and if not which embedding it lacks), its 10 nearest genes in the real
 *        response vs a chosen space (shared ones marked), every main model's result for this knockdown
 *        (knockdowns/<line>.json), the same gene in the other cell lines, links to the explorers.
 * space: what the space is, its alignment with the real response in the line (alignment.json, with
 *        chance levels and its rank among the spaces), how the map was made (spaces/<line>.json).
 *
 * The module only registers renderers; list it in components/index.js MODULES ('details-gene').
 */
import { registerDetails, kv, section } from '../core/details.js';
import { el, icon } from '../core/ui.js';

// ---- stylesheet (shared with the UMAP explorer, injected once) ------------------------------------

const CSS_HREF = new URL('../../css/components/scatter-explorer.css', import.meta.url).href;
function ensureCss() {
  if (document.querySelector('link[data-css="scatter-explorer"]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = CSS_HREF;
  link.dataset.css = 'scatter-explorer';
  document.head.append(link);
}

// ---- vocabulary ----------------------------------------------------------------------------------

const FIXED_SPACE_LABELS = {
  response: 'Real response',
  fused_concat: 'Concatenation',
  fused_cca: 'CCA (GCCA)',
  fused_procrustes: 'Procrustes onto STRING',
};

const RESPONSE_TEXT = 'The **real response** of each knockdown: the measured change of its cells against the '
  + 'control cells. This is the reference every other space is compared with.';

/** Metrics of the per-knockdown table (shown when the knockdowns file has them). */
const TABLE_METRICS = ['pds_cosine', 'delta_pearson', 'delta_mse', 'de_wilcoxon_overlap'];
const SORT_METRIC = 'pds_cosine';
/** Compact column headers for the narrow drawer (the full label is in the tooltip). */
const SHORT_HEAD = { pds_cosine: 'pds cos', delta_pearson: 'Δ Pearson', delta_mse: 'Δ MSE', de_wilcoxon_overlap: 'DE overlap' };
const DEFAULT_SPACE = 'string_functional';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
}

function spaceLabel(ctx, id, sp) {
  const entry = sp?.spaces?.find((s) => s.id === id);
  if (FIXED_SPACE_LABELS[id] && entry?.kind !== 'single') return FIXED_SPACE_LABELS[id];
  const m = ctx.registry.model(id);
  if (m) return m.label;
  return entry?.label || FIXED_SPACE_LABELS[id] || id;
}

function prose(ctx, text) {
  const box = el('div', { class: 'prose prose--sm' });
  ctx.md.render(box, text);
  return box;
}

/** First page with a block of `type` as a button that navigates there with `params`. */
function pageButton(ctx, type, params, label) {
  const hit = ctx.registry.findBlock(type);
  if (!hit) return null;
  return ctx.ui.button({
    label,
    icon: 'arrow-right',
    small: true,
    onClick: () => {
      ctx.details.close();
      ctx.router.go(hit.section.id, hit.page.id, params);
    },
  });
}

/** Gene -> index of a spaces file (cached per file). */
const spaceIndex = new WeakMap();
function indexOf(sp, gene) {
  if (!sp) return -1;
  if (!spaceIndex.has(sp)) spaceIndex.set(sp, new Map(sp.genes.map((g, i) => [g, i])));
  const i = spaceIndex.get(sp).get(gene);
  return i === undefined ? -1 : i;
}

/** "s0-f2" -> {seed: 0, fold: 2} */
function parseFold(code) {
  const m = /^s(\d+)-f(\d+)$/.exec(String(code));
  return m ? { seed: Number(m[1]), fold: Number(m[2]) } : null;
}

async function optional(promise) {
  try {
    return await promise;
  } catch {
    return null;
  }
}

/** The nine embeddings the map needs: models with an alignment space of kind single. */
function mapEmbeddings(ctx, sp) {
  const ids = sp ? sp.spaces.filter((s) => s.kind === 'single').map((s) => s.id) : [];
  return ids.length ? ids : ctx.registry.models({ kind: 'single', where: (m) => Boolean(m.alignment_space) }).map((m) => m.id);
}

// ---- gene ----------------------------------------------------------------------------------------

registerDetails('gene', async (box, e, ctx) => {
  ensureCss();
  const r = ctx.registry;
  const gene = String(e.gene || '').trim();
  const idx = await optional(ctx.data.index());
  const linesOfGene = idx?.genes?.[gene] || [];
  const line = e.line || linesOfGene[0] || r.lines()[0]?.id;
  if (!e.line && line) ctx.details.setTitle(gene, r.lineLabel(line));

  const [kd, sp, dataset] = await Promise.all([
    ctx.data.knockdowns(line),
    optional(ctx.data.spaces(line)),
    optional(ctx.data.dataset()),
  ]);
  const ki = kd.indexOf(gene);
  if (ki < 0) {
    box.append(ctx.ui.note(`${gene} is not a knockdown of ${r.lineLabel(line)}.`, 'warn'));
    if (linesOfGene.length) {
      box.append(section('Knocked down in', el('div', { class: 'dlinks' },
        linesOfGene.map((l) => ctx.ui.link({ type: 'gene', gene, line: l, space: e.space }, r.lineLabel(l))))));
    }
    return;
  }
  const si = indexOf(sp, gene);

  // ---- facts ----
  const folds = (kd.folds?.[gene] || []).map(parseFold).filter(Boolean).sort((a, b) => a.seed - b.seed);
  const facts = [
    ['Cells', ctx.format.int(kd.cells?.[ki])],
    ['Test fold', folds.length ? folds.map((f) => `seed ${f.seed}: fold ${f.fold}`).join(' · ') : null],
  ];
  if (si >= 0) {
    const n = sp.genes.length;
    const below = sp.strength.filter((v) => v < sp.strength[si]).length;
    const pct = n > 1 ? Math.round((100 * below) / (n - 1)) : 100;
    const grp = sp.groups.find((g) => g.id === sp.group[si]);
    facts.push(
      ['Response strength', el('span', {}, ctx.format.num(sp.strength[si], 3), el('span', { class: 'sub' }, ` noise removed${isNum(sp.strength_noise?.[si]) ? ` (raw ${ctx.format.num(sp.strength_raw[si], 3)}, noise ${ctx.format.num(sp.strength_noise[si], 3)})` : ''} · ${ordinal(pct)} percentile of ${ctx.format.int(n)}`))],
      ['Response group', grp ? el('span', {}, grp.go_clear ? grp.name : 'No clear GO theme',
        el('span', { class: 'sub' }, ` · group ${grp.id + 1}, ${ctx.format.int(grp.size)} knockdowns`)) : null],
      ['DepMap mean effect', isNum(sp.depmap_mean?.[si]) ? el('span', {}, ctx.format.signed(sp.depmap_mean[si], 3),
        el('span', { class: 'sub' }, sp.depmap_mean[si] < 0 ? ' · cells grow worse without it' : ' · no loss of fitness')) : 'no value'],
      ['On the UMAP', 'yes'],
    );
  } else {
    const missing = mapEmbeddings(ctx, sp).filter((id) => kd.fallback?.[id]?.[gene]);
    facts.push(['On the UMAP', missing.length
      ? `no: no ${missing.map((id) => r.label(id)).join(', ')} embedding`
      : 'no: not in the alignment gene set']);
    facts.push(['Response strength', 'computed for the knockdowns on the UMAP only']);
  }
  box.append(section(null, el('div', { class: 'dg-facts' }, kv(facts))));

  // ---- nearest genes ----
  if (si >= 0) box.append(neighbourSection(ctx, sp, si, line, e.space));

  // ---- results for this knockdown ----
  box.append(resultsSection(ctx, kd, sp, gene, line));

  // ---- links ----
  box.append(section('Open', el('div', { class: 'dlinks' },
    pageButton(ctx, 'gene-explorer', { gene, line }, 'Open in the gene explorer'),
    si >= 0 ? pageButton(ctx, 'scatter-explorer', { gene, line, space: e.space || 'response' }, 'Show in the UMAP explorer') : null,
    ctx.ui.link({ type: 'line', line }, `About ${r.lineLabel(line)}`))));

  // ---- other cell lines (loads three more files: filled in after the rest is shown) ----
  const others = linesOfGene.filter((l) => l !== line && r.line(l));
  if (others.length) {
    const slot = el('div');
    const sec = section('Other cell lines', slot);
    box.insertBefore(sec, box.lastElementChild);
    ctx.ui.loading(slot, 'Loading the other lines…');
    otherLines(ctx, gene, others, e.space, dataset).then((node) => slot.replaceChildren(node))
      .catch((err) => slot.replaceChildren(ctx.ui.note(`The other lines could not be loaded: ${err.message}`, 'warn')));
  }
}, {
  kicker: 'Knockdown',
  title: (e) => e.gene,
  subtitle: (e, ctx) => (e.line ? ctx.registry.lineLabel(e.line) : ''),
});

/** Two lists of 10 nearest genes (real response | chosen space), shared ones highlighted. */
function neighbourSection(ctx, sp, si, line, wanted) {
  const choices = sp.spaces.filter((s) => s.id !== 'response');
  let space = wanted && wanted !== 'response' && choices.some((s) => s.id === wanted) ? wanted
    : choices.some((s) => s.id === DEFAULT_SPACE) ? DEFAULT_SPACE : choices[0]?.id;
  const body = el('div');
  const groupOf = { single: 'Single embeddings', fusion: 'Fused spaces' };
  const picker = ctx.ui.select({
    label: 'Compare the real response with',
    options: choices.map((s) => ({ value: s.id, label: spaceLabel(ctx, s.id, sp), group: groupOf[s.kind] || 'Other' })),
    value: space,
    class: 'dg-sel',
    onChange: (v) => {
      space = v;
      draw();
    },
  });

  function list(ids, other, title, entity) {
    const head = entity ? ctx.ui.link(entity, title) : el('span', {}, title);
    return el('div', {},
      el('div', { class: 'dg-nb-head' }, head),
      el('ol', {}, ids.map((j) => {
        const g = sp.genes[j];
        return el('li', { class: other.has(j) ? 'is-shared' : null },
          ctx.ui.link({ type: 'gene', gene: g, line, space }, g));
      })));
  }

  function draw() {
    const real = sp.neighbours.response[si] || [];
    const mine = sp.neighbours[space]?.[si] || [];
    const realSet = new Set(real);
    const mineSet = new Set(mine);
    const shared = mine.filter((j) => realSet.has(j)).length;
    const label = spaceLabel(ctx, space, sp);
    body.replaceChildren(
      el('div', { class: 'dg-nb' },
        list(real, mineSet, 'Real response', { type: 'space', line, space: 'response' }),
        list(mine, realSet, label, { type: 'space', line, space })),
      el('div', { class: 'dg-nb-sum' }, el('strong', {}, `${shared} of ${sp.k || 10}`), ' shared ',
        el('span', { class: 'mark' }, 'highlighted'), ` · cosine distance, ${sp.k || 10} nearest of ${ctx.format.int(sp.genes.length)} knockdowns`));
  }
  draw();
  return section('Nearest genes', picker, body);
}

/** Main sets of the per-knockdown table: Train Mean, Best single, the nine map embeddings, main fusions, pins. */
function tableSets(ctx, kd, sp) {
  const r = ctx.registry;
  const have = new Set(kd.sets.filter((id) => kd.values?.[id]));
  const ids = ['train_mean', 'best_single', ...mapEmbeddings(ctx, sp),
    ...r.models({ kind: 'fusion', secondary: false, exclude_flags: ['experimental'] }).map((m) => m.id),
    ...(ctx.state.get('pinned') || [])];
  return [...new Set(ids)].filter((id) => have.has(id));
}

function resultsSection(ctx, kd, sp, gene, line) {
  const r = ctx.registry;
  const metrics = TABLE_METRICS.filter((m) => kd.metrics.includes(m));
  const sets = tableSets(ctx, kd, sp);
  const pinned = new Set(ctx.state.get('pinned') || []);
  const maxSeeds = (m) => Math.max(0, ...sets.map((s) => kd.seeds?.[s]?.[m]?.length || 0));
  const tm = Object.fromEntries(metrics.map((m) => [m, kd.value('train_mean', m, gene)]));
  const sortDir = r.metric(SORT_METRIC)?.direction === 'lower' ? 1 : -1;
  const rows = sets.map((id) => ({ id, v: Object.fromEntries(metrics.map((m) => [m, kd.value(id, m, gene)])) }))
    .sort((a, b) => {
      const x = a.v[SORT_METRIC];
      const y = b.v[SORT_METRIC];
      if (!isNum(x)) return isNum(y) ? 1 : 0;
      if (!isNum(y)) return -1;
      return sortDir * (x - y);
    });

  let anyFewer = false;
  let anyFallback = false;
  const thead = el('thead', {}, el('tr', {},
    el('th', {}, 'Model'),
    metrics.map((m) => el('th', { class: 'num' }, ctx.ui.link({ type: 'metric', id: m }, SHORT_HEAD[m] || r.label(m))))));
  const tbody = el('tbody');
  for (const row of rows) {
    const fb = kd.fallback?.[row.id]?.[gene];
    if (fb) anyFallback = true;
    const nameCell = el('td', {}, el('span', { class: 'dg-model' },
      ctx.ui.swatch(ctx.colours.model(row.id), 'dot'),
      ctx.ui.link({ type: 'model', id: row.id }, r.label(row.id)),
      pinned.has(row.id) ? icon('pin', 13) : null,
      fb ? el('span', { class: 'dg-flag', title: `Train Mean fallback in seed ${fb.join(', ')}` }, 'TM') : null));
    const cells = metrics.map((m) => {
      const v = row.v[m];
      const seeds = kd.seeds?.[row.id]?.[m] || [];
      const fewer = isNum(v) && seeds.length < maxSeeds(m);
      if (fewer) anyFewer = true;
      const ref = tm[m];
      const lower = r.metric(m)?.direction === 'lower';
      let cls = 'dg-muted';
      if (isNum(v)) cls = row.id === 'train_mean' || !isNum(ref) || v === ref ? '' : (lower ? v < ref : v > ref) ? 'is-better' : 'is-worse';
      const td = el('td', { class: ['num', cls] }, ctx.format.metric(m, v), fewer ? el('span', { class: 'dg-sup' }, '*') : null);
      const tip = () => {
        const rowsTip = [[r.label(m), ctx.format.metric(m, v)]];
        if (row.id !== 'train_mean' && isNum(v) && isNum(ref)) rowsTip.push(['vs Train Mean', ctx.format.signed(v - ref, r.metric(m)?.digits ?? 3)]);
        rowsTip.push(['Seeds', seeds.length ? seeds.join(', ') : 'none']);
        return {
          title: r.label(row.id),
          subtitle: `${gene} · ${r.lineLabel(line)} · ${lower ? 'lower' : 'higher'} is better`,
          colour: ctx.colours.model(row.id),
          rows: rowsTip,
          note: fb ? `Predicted by the Train Mean fallback in seed ${fb.join(', ')} (no embedding for the gene).` : null,
          hint: `Click for ${r.label(row.id)} on all ${r.lineLabel(line)} knockdowns`,
        };
      };
      ctx.ui.bind(td, { type: 'cell', set: row.id, metric: m, line }, tip);
      return td;
    });
    tbody.append(el('tr', { class: [row.id === 'train_mean' && 'is-ref', pinned.has(row.id) && 'is-pinned'] }, nameCell, cells));
  }
  const table = el('div', { class: 'dg-table-wrap' }, el('table', { class: 'dg-table' }, thead, tbody));
  const foot = el('div', { class: 'dg-foot' },
    el('p', {}, `Mean over the seeds in which the knockdown was tested; sorted by ${r.label(SORT_METRIC)}. Green: better than Train Mean (yellow row), red: worse.`),
    anyFewer ? el('p', {}, el('span', { class: 'dg-sup' }, '*'), ' fewer seeds than other models for this metric (hover for which).') : null,
    anyFallback ? el('p', {}, el('span', { class: 'dg-flag' }, 'TM'), ' the gene lacks this embedding: the prediction is the Train Mean fallback.') : null);
  return section('Results for this knockdown', table, foot);
}

/** Key numbers of the same knockdown in other lines. */
async function otherLines(ctx, gene, lines, space, dataset) {
  const r = ctx.registry;
  const files = await Promise.all(lines.map((l) => optional(ctx.data.knockdowns(l))));
  const metric = SORT_METRIC;
  const sets = ['train_mean', 'best_single'].filter((s) => r.model(s));
  const thead = el('thead', {}, el('tr', {},
    el('th', {}, 'Line'),
    el('th', { class: 'num' }, 'Cells'),
    sets.map((s) => el('th', { class: 'num' }, ctx.ui.link({ type: 'model', id: s }, r.label(s))))));
  const tbody = el('tbody');
  lines.forEach((l, k) => {
    const f = files[k];
    const i = f ? f.indexOf(gene) : -1;
    tbody.append(el('tr', {},
      el('td', {}, ctx.ui.link({ type: 'gene', gene, line: l, space }, r.lineLabel(l))),
      el('td', { class: 'num' }, i >= 0 ? ctx.format.int(f.cells?.[i]) : '—'),
      sets.map((s) => {
        const v = i >= 0 ? f.value(s, metric, gene) : null;
        const td = el('td', { class: ['num', !isNum(v) && 'dg-muted'] }, ctx.format.metric(metric, v));
        ctx.ui.bind(td, { type: 'cell', set: s, metric, line: l }, () => ({
          title: `${gene} in ${r.lineLabel(l)}`,
          subtitle: `${r.label(s)} · ${r.label(metric)}`,
          rows: [[r.label(metric), ctx.format.metric(metric, v)], ['Knockdowns in the line', ctx.format.int(dataset?.lines?.[l]?.n_knockdowns)]],
          hint: 'Click for the line-level result',
        }));
        return td;
      })));
  });
  return el('div', {},
    el('div', { class: 'dg-table-wrap' }, el('table', { class: 'dg-table' }, thead, tbody)),
    el('div', { class: 'dg-foot' }, el('p', {}, `${r.label(metric)} of this knockdown per line (mean over seeds). Click a line to open the knockdown there.`)));
}

// ---- space ---------------------------------------------------------------------------------------

registerDetails('space', async (box, e, ctx) => {
  ensureCss();
  const r = ctx.registry;
  const line = e.line || r.lines()[0]?.id;
  const all = line === 'all';
  const space = e.space || e.id;
  // the map method is the same in every line: for 'all' read it from the first line's file
  const mapLine = all ? (r.lines()[0]?.id) : line;
  const [sp, al] = await Promise.all([optional(ctx.data.spaces(mapLine)), optional(ctx.data.alignment())]);
  const alEntry = al?.spaces?.find((s) => s.id === space);
  const label = alEntry && !r.model(space) ? alEntry.label : spaceLabel(ctx, space, sp);
  ctx.details.setTitle(label, r.lineLabel(line));
  const model = r.model(space);

  // what the space is
  if (space === 'response') {
    box.append(prose(ctx, RESPONSE_TEXT));
    if (al?.method?.response) box.append(prose(ctx, `*How:* ${al.method.response}`));
  } else if (model) {
    box.append(el('div', { class: 'dmeta' }, ctx.ui.swatch(ctx.colours.model(model.id), 'dot'),
      el('span', { class: 'grow' }, model.groupLabel || 'Single embedding'), ctx.ui.link({ type: 'model', id: model.id }, 'Model details')));
    if (model.description) box.append(prose(ctx, model.description));
    if (al?.method?.embeddings) box.append(prose(ctx, `*As compared here:* ${al.method.embeddings}`));
  } else if (al?.method?.fused?.[space]) {
    box.append(prose(ctx, `A fused space made from the nine embeddings without looking at the responses. ${al.method.fused[space]}`));
    if (al.method.fused.fitted_on) box.append(prose(ctx, `*Fitted on:* ${al.method.fused.fitted_on}.`));
  } else {
    box.append(ctx.ui.note(`No description for the space "${space}".`, 'info'));
  }

  // alignment with the real response: every line and their mean, or one line
  if (space !== 'response' && al && all) {
    box.append(allLinesAlignment(ctx, al, space, label));
  } else if (space !== 'response' && al) {
    const rows = al.response.filter((x) => x.line === line);
    const measures = (al.metrics || [...new Set(rows.map((x) => x.metric))]);
    const mine = new Map(rows.filter((x) => x.space === space).map((x) => [x.metric, x]));
    if (mine.size) {
      const chance = al.chance?.[line] || {};
      const tbody = el('tbody');
      for (const m of measures) {
        const x = mine.get(m);
        if (!x) continue;
        const peers = rows.filter((y) => y.metric === m && isNum(y.value));
        const lower = r.metric(m)?.direction === 'lower';
        const rank = 1 + peers.filter((y) => (lower ? y.value < x.value : y.value > x.value)).length;
        const ch = isNum(x.chance) ? x.chance : chance[m]; // the space's own chance level (CKA, Procrustes, CCA)
        const valueCell = el('td', { class: 'num' }, ctx.format.metric(m, x.value));
        ctx.ui.bind(valueCell, { type: 'metric', id: m }, () => ({
          title: `${r.label(m)}: ${label}`,
          subtitle: `vs the real response · ${r.lineLabel(line)}`,
          rows: [['Value', ctx.format.metric(m, x.value)], ['Chance', isNum(ch) ? ctx.format.metric(m, ch) : '—'], ['Rank', `${rank} of ${peers.length} spaces`], ['Genes', ctx.format.int(x.n)]],
          hint: 'Click for the measure',
        }));
        tbody.append(el('tr', {},
          el('td', {}, ctx.ui.link({ type: 'metric', id: m }, r.label(m))),
          valueCell,
          el('td', { class: 'num dg-muted' }, isNum(ch) ? ctx.format.metric(m, ch) : '—'),
          el('td', { class: 'num' }, el('span', { class: 'dg-rank' }, `${rank} / ${peers.length}`))));
      }
      const n = [...mine.values()][0]?.n;
      box.append(section(`Alignment with the real response (${r.lineLabel(line)})`,
        el('div', { class: 'dg-table-wrap' }, el('table', { class: 'dg-table' },
          el('thead', {}, el('tr', {}, el('th', {}, 'Measure'), el('th', { class: 'num' }, 'Value'), el('th', { class: 'num' }, 'Chance'), el('th', { class: 'num' }, 'Rank'))),
          tbody)),
        el('div', { class: 'dg-foot' }, el('p', {}, `On ${ctx.format.int(n)} knockdowns; higher is closer to the real response. Rank among the ${new Set(rows.map((y) => y.space)).size} spaces compared in this line.`))));
    } else {
      box.append(ctx.ui.note(`No alignment values for this space in ${r.lineLabel(line)}.`, 'info'));
    }
  } else if (space === 'response') {
    box.append(ctx.ui.note('This is the reference: the alignment measures compare every other space with it.', 'info'));
  }

  // how the map and the neighbours were made
  if (sp?.method) {
    const m = sp.method;
    const pre = m.preprocess ? Object.entries(m.preprocess).map(([k, v]) => `${k} ${v}`).join(', ') : null;
    box.append(section('Method', kv([
      ['UMAP', m.umap],
      ['Neighbours', m.neighbours],
      ['Preprocessing', pre],
      ['Response groups', m.groups],
      ['Group names', m.group_names],
      ['Knockdowns', all ? Object.entries(al?.n_genes || {}).map(([l, n]) => `${r.lineLabel(l)} ${ctx.format.int(n)}`).join(' · ') : sp.genes ? ctx.format.int(sp.genes.length) : null],
    ])));
  }

  const hit = r.findBlock('scatter-explorer');
  if (hit && sp) {
    box.append(section('Open', el('div', { class: 'dlinks' },
      pageButton(ctx, 'scatter-explorer', { line: mapLine, space }, all ? `Show in the UMAP explorer (${r.lineLabel(mapLine)})` : 'Show in the UMAP explorer'),
      model ? ctx.ui.link({ type: 'model', id: model.id }, `${model.label} details`) : null)));
  }
}, {
  kicker: 'Space',
  title: (e, ctx) => spaceLabel(ctx, e.space || e.id, null),
  subtitle: (e, ctx) => ctx.registry.lineLabel(e.line),
});

/** Alignment of a space with the real response in every line, plus the mean over the lines. */
function allLinesAlignment(ctx, al, space, label) {
  const r = ctx.registry;
  const lines = (al.lines || r.lines().map((l) => l.id)).filter((l) => al.response.some((x) => x.line === l && x.space === space));
  if (!lines.length) return ctx.ui.note('No alignment values for this space.', 'info');
  const value = (l, m) => al.response.find((x) => x.line === l && x.space === space && x.metric === m)?.value;
  const measures = al.metrics || [...new Set(al.response.map((x) => x.metric))];
  const tbody = el('tbody');
  for (const m of measures) {
    const vals = lines.map((l) => value(l, m));
    const ok = vals.filter(isNum);
    if (!ok.length) continue;
    const mean = ok.reduce((a, b) => a + b, 0) / ok.length;
    const cell = (v, l) => {
      const td = el('td', { class: ['num', !isNum(v) && 'dg-muted'] }, ctx.format.metric(m, v));
      const own = l ? al.response.find((x) => x.line === l && x.space === space && x.metric === m)?.chance : null;
      const chance = isNum(own) ? own : (l ? al.chance?.[l]?.[m] : null);
      ctx.ui.bind(td, l ? { type: 'space', line: l, space } : { type: 'metric', id: m }, () => ({
        title: `${r.label(m)}: ${label}`,
        subtitle: l ? `vs the real response · ${r.lineLabel(l)}` : `mean over ${ok.length} lines`,
        rows: [['Value', ctx.format.metric(m, v)], ...(l ? [['Chance', isNum(chance) ? ctx.format.metric(m, chance) : '—'], ['Genes', ctx.format.int(al.n_genes?.[l])]] : [])],
        hint: l ? `Click for this space in ${r.lineLabel(l)}` : 'Click for the measure',
      }));
      return td;
    };
    tbody.append(el('tr', {},
      el('td', {}, ctx.ui.link({ type: 'metric', id: m }, r.label(m))),
      lines.map((l, k) => cell(vals[k], l)),
      cell(mean, null)));
  }
  return section('Alignment with the real response, per line',
    el('div', { class: 'dg-table-wrap' }, el('table', { class: 'dg-table' },
      el('thead', {}, el('tr', {}, el('th', {}, 'Measure'), lines.map((l) => el('th', { class: 'num' }, r.lineLabel(l))), el('th', { class: 'num' }, 'Mean'))),
      tbody)),
    el('div', { class: 'dg-foot' }, el('p', {}, 'Higher is closer to the real response; the mean is over the lines shown. Hover a value for its chance level, click a line value for that line.')));
}
