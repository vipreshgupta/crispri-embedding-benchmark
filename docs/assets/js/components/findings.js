/**
 * `findings` block: the key findings as cards.
 *
 *   - {type: findings, title: Key findings, src: findings.yaml}
 *   src: a file under docs/config/ (default findings.yaml, which main.js already loaded into ctx.config)
 *   optional: ids: [partly-predictable, ...]   only these findings, in this order
 *
 * Each finding (findings.yaml): {id, title, text (markdown with live macros), value: {set, metric, line},
 * link: "section/page", anchor: "block-anchor"}. The card shows the title, then what the number is (metric ·
 * model · line), the value as a big number (mean ± SD over seeds from scores.json), the text and a "See the
 * evidence" link. `anchor` makes the link jump to one block of the page: a block anchor of the `link` page
 * (its `id`, else its slugged title) or a full "section/page/block". Old page addresses (site.yaml `aliases`)
 * are followed. Hover the number: tooltip; click: the result's details.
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

async function loadFindings(ctx, block) {
  const src = String(block.src || 'findings.yaml').replace(/^\/+/, '').replace(/^config\//, '');
  if (src === 'findings.yaml' && ctx.config.findings && Object.keys(ctx.config.findings).length) return ctx.config.findings;
  return ctx.data.yaml(`config/${src}`);
}

/** The big number of a card (a button: hover tooltip, click cell details). */
function bigNumber(ctx, scores, value) {
  const { ui, format, registry } = ctx;
  const line = value.line || 'all';
  const v = scores && value.set && value.metric ? scores.value(value.set, line, value.metric) : null;
  const caption = `${registry.label(value.metric)} · ${registry.label(value.set)} · ${line === 'all' ? 'mean of 4 lines' : registry.lineLabel(line)}`;
  const node = ui.el('button', { type: 'button', class: 'fc-num' },
    ui.el('span', { class: 'fc-caption' }, caption),
    ui.el('span', { class: 'fc-value' }, v ? [format.metric(value.metric, v.mean), v.sd === null ? null : ui.el('small', {}, `± ${format.metric(value.metric, v.sd)}`)] : format.dash));
  const entity = { type: 'cell', set: value.set, metric: value.metric, line };
  ui.bind(node, entity, () => ({
    title: registry.label(value.set),
    subtitle: `${registry.label(value.metric)} · ${registry.lineLabel(line)}`,
    colour: ctx.colours.model(value.set),
    rows: v ? [
      ['Mean ± SD', format.meanSd(v, value.metric), { strong: true }],
      ['Seeds', String(v.nSeeds)],
    ] : [],
    note: v ? null : 'No value in scores.json for this combination.',
  }));
  return node;
}

/** Address of a finding's evidence: `link` (section/page[/anchor]) and `anchor` (block anchor or section/page/block). */
function evidenceHref(ctx, f) {
  let [section, page, anchor] = String(f.link || '').split('/').map((x) => x || null);
  if (f.anchor) {
    const parts = String(f.anchor).replace(/^#?\/?/, '').split('/').filter(Boolean);
    if (parts.length >= 3) [section, page, anchor] = parts;
    else anchor = parts[parts.length - 1] || anchor;
  }
  if (!section || !page) return null;
  const hit = ctx.registry.resolvePage(section, page);
  if (!hit) console.warn(`[atlas] findings.yaml: "${f.id}" links to ${section}/${page}, which is not a page`);
  return hit ? ctx.router.href(hit.section.id, hit.page.id, {}, anchor) : ctx.router.href(section, page, {}, anchor);
}

registerComponent('findings', {
  rerenderOn: [], // colours come from CSS

  async render(el, block, ctx) {
    const { ui } = ctx;
    const [, doc] = await Promise.all([blocksCss(), loadFindings(ctx, block)]);
    let list = Array.isArray(doc?.findings) ? doc.findings : Array.isArray(doc) ? doc : [];
    if (block.ids) list = [].concat(block.ids).map((id) => list.find((f) => f.id === id)).filter(Boolean);
    if (!list.length) { ui.empty(el, 'No findings yet.'); return; }
    let scores = null;
    try { scores = await ctx.data.scores(); } catch (err) { el.append(ui.note(`Live numbers unavailable: ${err.message}`, 'warn')); }

    const waits = [];
    const grid = ui.el('div', { class: 'fc-grid' });
    for (const f of list) {
      const text = f.text ? ctx.md.render(ui.el('div', { class: 'fc-text prose prose--sm' }), String(f.text)) : null;
      if (text) waits.push(ctx.md.ready(text));
      let link = null;
      const href = evidenceHref(ctx, f);
      if (href) link = ui.el('a', { class: 'fc-link', href }, 'See the evidence', ui.icon('arrow-right', 15));
      grid.append(ui.el('article', { class: 'fc', id: f.id ? `finding-${f.id}` : null },
        ui.el('h3', { class: 'fc-title' }, f.title || ''),
        f.value ? bigNumber(ctx, scores, f.value) : null,
        text,
        link));
    }
    el.append(grid);
    await Promise.all(waits);
  },
});
