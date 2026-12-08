/**
 * `metric-cards` block: every metric of metrics.yaml as a card, grouped by the question it answers.
 *
 *   - {type: metric-cards, title: All metrics}
 *   options: groups: [identity, pattern]   only these metric groups (default: all, metrics.yaml order)
 *            ids: [pds_cosine, ...]        only these metrics
 *
 * A card shows the label, which direction is better, chance level, badges (VCC metric, Upper Bound available,
 * source: Cell Eval 2 / ours / VCC / embpy), the first paragraph of the definition and the formula (KaTeX).
 * Hover: tooltip; click: the metric's details.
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

/** First paragraph of a markdown text. */
const firstParagraph = (text) => String(text || '').trim().split(/\n\s*\n/)[0] || '';

function card(ctx, m) {
  const { ui, md, format } = ctx;
  const lower = m.direction === 'lower';
  const main = ui.el('button', { type: 'button', class: 'mc-main' },
    ui.el('span', { class: 'mc-title' }, m.label),
    m.short && m.short !== m.label ? ui.el('span', { class: 'mc-group' }, m.short) : null);
  ui.bind(main, { type: 'metric', id: m.id });
  const dir = ui.el('span', { class: ['mt-dir', lower && 'is-lower'], title: lower ? 'Lower is better' : 'Higher is better' },
    lower ? '↓ lower' : '↑ higher');

  const badges = [];
  if (m.vcc) badges.push(ui.el('span', { class: 'bk-badge bk-badge--vcc', title: 'One of the Virtual Cell Challenge (2025) metrics' }, 'VCC'));
  if (m.ceiling) badges.push(ui.el('span', { class: 'bk-badge bk-badge--ub', title: 'Cell Eval 2 defines a data ceiling (Upper Bound) for this metric' }, 'Upper Bound'));
  if (m.source && !(m.vcc && m.source === 'VCC')) badges.push(ui.el('span', { class: 'bk-badge bk-badge--src', title: 'Where the metric comes from' }, m.source));

  const desc = m.definition ? md.render(ui.el('div', { class: 'mc-desc' }), firstParagraph(m.definition)) : null;
  const formula = m.formula ? md.tex(ui.el('div', { class: 'mt-formula' }), m.formula, true) : null;
  const facts = [
    ['Chance', m.chance === null || m.chance === undefined ? 'none fixed' : format.metric(m.id, m.chance)],
    Array.isArray(m.range) ? ['Range', m.range.map((x, i) => (x === null ? (i === 0 ? '−∞' : '∞') : x)).join(' to ')] : null,
  ].filter(Boolean);

  return ui.el('article', { class: 'mc mt-card', style: { '--strip': lower ? 'var(--accent)' : 'var(--good)' }, dataset: { metric: m.id } },
    ui.el('div', { class: 'mc-top' }, main, dir),
    badges.length ? ui.el('div', { class: 'mt-badges' }, badges) : null,
    desc,
    formula,
    ui.el('div', { class: 'mt-facts' }, facts.map(([k, v]) => ui.el('span', {}, `${k} `, ui.el('b', {}, v)))));
}

registerComponent('metric-cards', {
  rerenderOn: [], // colours come from CSS; pins do not matter here

  async render(el, block, ctx) {
    const { ui, registry } = ctx;
    await blocksCss();
    let metrics = registry.metrics(block.ids ? block.ids : undefined);
    if (block.groups) metrics = metrics.filter((m) => [].concat(block.groups).includes(m.group));
    if (!metrics.length) { ui.empty(el, 'No metrics match this block’s filter.'); return; }
    const groups = registry.metricGroups().filter((g) => metrics.some((m) => m.group === g.id));
    // metrics whose group is not listed in metrics.yaml go last
    const orphans = metrics.filter((m) => !groups.some((g) => g.id === m.group));
    if (orphans.length) groups.push({ id: '__other', label: 'Other', question: '' });
    const waits = [];
    for (const g of groups) {
      const list = g.id === '__other' ? orphans : metrics.filter((m) => m.group === g.id);
      const cards = list.map((m) => card(ctx, m));
      for (const c of cards) { const d = c.querySelector('.mc-desc'); if (d) waits.push(ctx.md.ready(d)); }
      el.append(ui.el('section', { class: 'cg-group' },
        ui.el('div', { class: 'cg-head' },
          ui.el('h3', { class: 'cg-title' }, g.label),
          g.question ? ui.el('span', { class: 'cg-sub' }, g.question) : null),
        ui.el('div', { class: 'cg-grid' }, cards)));
    }
    await Promise.all(waits);
  },
});
