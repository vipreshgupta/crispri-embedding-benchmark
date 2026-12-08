/**
 * `model-cards` block: one card per models.yaml entry, grouped by model group.
 *
 *   - {type: model-cards, title: Single embeddings, kinds: [single]}
 *   options: kinds (or kind), groups, flags (required flags), exclude_flags, include / exclude (ids),
 *            metrics: [pds_cosine, delta_pearson]   the two headline numbers (4-line mean ± SD over seeds)
 *
 * A card shows the group colour strip, label, group, one-line description, source, dimensions and variants,
 * two headline numbers and a pin button. Hover: tooltip; click the card: model details; click a number:
 * that result's details. Models flagged `secondary` are collapsed under "Show all".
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

const DEFAULT_METRICS = ['pds_cosine', 'delta_pearson'];

/** The models of the block (site.yaml filter keys, as Registry.models understands them). */
function selectModels(ctx, block) {
  const spec = {};
  for (const key of ['kinds', 'kind', 'groups', 'group', 'flags', 'exclude_flags', 'include', 'exclude', 'technique', 'head']) {
    if (block[key] !== undefined) spec[key] = block[key];
  }
  if (!Object.keys(spec).length) return ctx.registry.models();
  return ctx.registry.models(spec);
}

/** One headline number (button): metric label + "0.624 ± 0.004"; hover = tooltip, click = cell details. */
function headline(ctx, scores, model, metric) {
  const { ui, format, registry } = ctx;
  const v = scores ? scores.overall(model.id, metric) : null;
  const node = ui.el('button', { type: 'button', class: ['mc-num', !v && 'is-na'] },
    ui.el('small', {}, registry.label(metric)),
    ui.el('strong', {}, v ? [format.metric(metric, v.mean), v.sd === null ? null : ui.el('span', {}, ` ± ${format.metric(metric, v.sd)}`)] : 'no value'));
  const entity = { type: 'cell', set: model.id, metric, line: 'all' };
  ui.bind(node, v ? entity : null, () => (v ? {
    title: model.label,
    subtitle: `${registry.label(metric)} · mean of ${v.lines?.length ?? '?'} lines`,
    colour: ctx.colours.model(model.id),
    rows: [
      ['Mean ± SD', format.meanSd(v, metric), { strong: true }],
      ['Seeds', String(v.nSeeds)],
      ['Lines', (v.lines || []).map((l) => registry.lineLabel(l)).join(', ')],
    ],
  } : { title: model.label, subtitle: registry.label(metric), note: scores?.note(model.id) || 'No value for this model and metric.' }));
  return node;
}

function card(ctx, scores, model, metrics) {
  const { ui, md } = ctx;
  const colour = ctx.colours.model(model.id);
  const main = ui.el('button', { type: 'button', class: 'mc-main' },
    ui.el('span', { class: 'mc-title' }, model.label),
    ui.el('span', { class: 'mc-group' }, model.groupLabel || model.kind));
  ui.bind(main, { type: 'model', id: model.id });
  const desc = model.description ? md.render(ui.el('p', { class: 'mc-desc' }), String(model.description), { inline: true }) : null;
  const meta = [
    model.source ? ['Source', model.source] : null,
    model.dims ? ['Dims', ctx.format.int(Number(model.dims)) === '—' ? model.dims : ctx.format.int(Number(model.dims))] : null,
    model.variants ? ['Variants', model.variants] : null,
    model.lines ? ['Lines', model.lines.map((l) => ctx.registry.lineLabel(l)).join(', ')] : null,
  ].filter(Boolean);
  return ui.el('article', { class: 'mc', style: { '--strip': colour }, dataset: { model: model.id } },
    ui.el('div', { class: 'mc-top' }, main, ui.issueBadge ? ui.issueBadge(model.id) : null, ui.pinButton(model.id)),
    desc,
    meta.length ? ui.el('div', { class: 'mc-meta' }, meta.map(([k, v]) => ui.el('span', {}, ui.el('b', {}, k), ' ', String(v)))) : null,
    ui.el('div', { class: 'mc-nums' }, metrics.map((m) => headline(ctx, scores, model, m))));
}

/** Cards of a list of models, grouped by model group (models.yaml group order). */
function grouped(ctx, scores, models, metrics) {
  const { ui, registry } = ctx;
  const order = registry.groups().map((g) => g.id);
  const groups = [...new Set(models.map((m) => m.group))].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  return groups.map((gid) => {
    const list = models.filter((m) => m.group === gid);
    const g = registry.group(gid);
    return ui.el('section', { class: 'cg-group' },
      groups.length > 1 || g ? ui.el('div', { class: 'cg-head' },
        ui.el('h3', { class: 'cg-title', style: { '--strip': ctx.colours.group(gid) } }, ui.el('i'), g?.label || gid),
        ui.el('span', { class: 'cg-sub' }, `${list.length} ${list.length === 1 ? 'model' : 'models'}`)) : null,
      ui.el('div', { class: 'cg-grid' }, list.map((m) => card(ctx, scores, m, metrics))));
  });
}

function markPinned(el, ctx) {
  const pinned = new Set(ctx.state.get('pinned') || []);
  for (const c of el.querySelectorAll('.mc[data-model]')) c.classList.toggle('is-pinned', pinned.has(c.dataset.model));
}

registerComponent('model-cards', {
  rerenderOn: ['theme'],

  async render(el, block, ctx) {
    const { ui } = ctx;
    await blocksCss();
    const models = selectModels(ctx, block);
    if (!models.length) { ui.empty(el, 'No models match this block’s filter.'); return; }
    let scores = null;
    try { scores = await ctx.data.scores(); } catch (err) { el.append(ui.note(`Headline numbers unavailable: ${err.message}`, 'warn')); }
    const metrics = (block.metrics || DEFAULT_METRICS).filter((m) => ctx.registry.metric(m));

    const main = models.filter((m) => !m.flags.includes('secondary'));
    const secondary = models.filter((m) => m.flags.includes('secondary'));
    el.append(...grouped(ctx, scores, main.length ? main : secondary, metrics));
    if (main.length && secondary.length) {
      const more = ui.el('div', { class: 'mc-more', hidden: !ctx.blockState.showAll });
      let built = false;
      const build = () => { if (!built) { more.append(...grouped(ctx, scores, secondary, metrics)); built = true; markPinned(el, ctx); } };
      const btn = ui.button({
        label: ctx.blockState.showAll ? 'Hide the other runs' : `Show all (${secondary.length} more runs: other heads and variants)`,
        icon: 'chevron-down',
        small: true,
        onClick: () => {
          ctx.blockState.showAll = !ctx.blockState.showAll;
          if (ctx.blockState.showAll) build();
          more.hidden = !ctx.blockState.showAll;
          btn.querySelector('.btn-label').textContent = ctx.blockState.showAll ? 'Hide the other runs' : `Show all (${secondary.length} more runs: other heads and variants)`;
          btn.setAttribute('aria-expanded', String(ctx.blockState.showAll));
        },
      });
      btn.setAttribute('aria-expanded', String(Boolean(ctx.blockState.showAll)));
      if (ctx.blockState.showAll) build();
      el.append(ui.el('div', { class: 'mc-more-head', style: { marginTop: '18px' } }, btn), more);
    }
    el.append(ui.el('p', { class: 'bk-note' }, `Numbers: mean of the four cell lines, ± SD over the split seeds (${metrics.map((m) => ctx.registry.label(m)).join(' and ')}). Click a card for everything about the model, a number for its details.`));
    markPinned(el, ctx);
  },

  update(el, block, ctx) {
    markPinned(el, ctx);
  },
});
