/**
 * `markdown` block: a text section of a page.
 *
 *   - {type: markdown, src: overview/summary.md}    file under docs/content/
 *   - {type: markdown, text: "Some **markdown**"}    inline text
 *   optional: title, intro, howto, source (the usual block keys)
 *
 * Texts may use the live macros and maths of core/md.js ({{v:SET:METRIC:LINE}}, [[model:ID]], $x$ ...).
 * A file that does not exist yet shows a friendly "text coming soon" note instead of an error.
 */
import { registerComponent } from '../core/registry.js';

registerComponent('markdown', {
  frame: 'plain',   // text reads like an article, without card chrome
  rerenderOn: [],   // colours come from CSS, so theme and pins need no redraw

  async render(el, block, ctx) {
    let text = block.text;
    if ((text === undefined || text === null) && block.src) {
      const path = `content/${String(block.src).replace(/^\/+/, '')}`;
      text = await ctx.data.text(path);
      if (text === null) {
        el.append(ctx.ui.note([
          ctx.ui.el('strong', {}, 'Text coming soon.'),
          ctx.ui.el('small', {}, 'This part of the page is still being written.'),
        ], 'soon'));
        return;
      }
    }
    if (text === undefined || text === null) {
      throw new Error('This markdown block needs `src` (a file under docs/content/) or `text`.');
    }
    const prose = ctx.ui.el('div', { class: 'prose' });
    el.append(prose);
    ctx.md.render(prose, String(text));
    await ctx.md.ready(prose); // live values filled in before the block counts as rendered
  },
});
