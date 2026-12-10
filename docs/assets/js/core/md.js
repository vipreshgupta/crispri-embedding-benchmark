/**
 * Markdown (`ctx.md`) for texts (docs/content/*.md, block intros, notes in the YAML files):
 *
 *   ctx.md.render(el, text, {inline})  markdown -> sanitised HTML in el (returns el)
 *   ctx.md.ready(el)                   promise that resolves once the live values in el are filled in
 *   ctx.md.text(text)                  plain text (for tooltips)
 *   ctx.md.tex(el, tex, display)       one KaTeX formula into el
 *   ctx.md.typeset(el)                 KaTeX auto-render on any element ($...$, $$...$$, \(...\), \[...\])
 *
 * Besides GitHub-flavoured markdown it understands
 *   $...$ and $$...$$                  KaTeX maths
 *   {{v:SET:METRIC:LINE}}              live value from scores.json, e.g. {{v:best_single:pds_cosine:all}}
 *                                      -> "0.624 ± 0.004"; LINE = all | a line id. Optional 5th part:
 *                                      :mean | :sd | :seeds | :n (knockdowns) | :pct
 *   {{d:SET:REF:METRIC:LINE}}          live difference SET - REF, paired by split seed, e.g. "+0.021"
 *   {{g:SET:METRIC:LINE}}              live gap closed: (SET - Train Mean) / (Upper Bound - Train Mean) as a
 *                                      percentage, e.g. "33%" (direction-aware; LINE = all uses the lines where
 *                                      all three have values; "n/a" with the reason in the tooltip otherwise)
 *   [[metric:ID]] [[model:ID]] [[line:ID]] [[gene:SYMBOL@LINE]]   hoverable / clickable terms
 *   [[page:SECTION/PAGE|label]]        link to a page (SECTION/PAGE/ANCHOR links to a block)
 * Every term macro also takes |label. Inside a markdown table write \| for the label separator.
 * Values hover to a tooltip and click to the `cell` details; terms open their own details.
 *
 * Safety: marked renders the text, DOMPurify sanitises it, then macros and maths (inserted as empty
 * placeholders) are filled in with DOM calls - no generated HTML string is trusted.
 */
import { el, escapeHtml, sanitize } from './ui.js';
import { buildHash } from './router.js';

const attr = escapeHtml;

const mathBlock = {
  name: 'atlasMathBlock',
  level: 'block',
  start(src) {
    const m = /(^|\n)\$\$/.exec(src);
    return m ? m.index + m[1].length : undefined;
  },
  tokenizer(src) {
    const m = /^\$\$([\s\S]+?)\$\$[^\S\n]*(?:\n|$)/.exec(src);
    if (m) return { type: 'atlasMathBlock', raw: m[0], text: m[1].trim() };
    return undefined;
  },
  renderer(token) {
    return `<div class="math math-display" data-tex="${attr(token.text)}" data-display="1"></div>\n`;
  },
};

const mathInline = {
  name: 'atlasMath',
  level: 'inline',
  start(src) {
    const i = src.indexOf('$');
    return i < 0 ? undefined : i;
  },
  tokenizer(src) {
    let m = /^\$\$([\s\S]+?)\$\$/.exec(src);
    if (m) return { type: 'atlasMath', raw: m[0], text: m[1].trim(), display: true };
    // $x$: no space just inside the dollars, no digit right after the closing one ("$5 and $6")
    m = /^\$(?![\s$])((?:\\.|[^\\$\n])+?)(?<![\s\\])\$(?![0-9])/.exec(src);
    if (m) return { type: 'atlasMath', raw: m[0], text: m[1], display: false };
    return undefined;
  },
  renderer(token) {
    return `<span class="math${token.display ? ' math-display' : ''}" data-tex="${attr(token.text)}" data-display="${token.display ? 1 : 0}"></span>`;
  },
};

const macro = {
  name: 'atlasMacro',
  level: 'inline',
  start(src) {
    const m = /\{\{[vdg]:|\[\[(?:metric|model|gene|line|page):/.exec(src);
    return m ? m.index : undefined;
  },
  tokenizer(src) {
    let m = /^\{\{v:([^:}]+):([^:}]+):([^:}]+)(?::([^:}]+))?\}\}/.exec(src);
    if (m) return { type: 'atlasMacro', raw: m[0], kind: 'v', set: m[1].trim(), metric: m[2].trim(), line: m[3].trim(), fmt: (m[4] || '').trim() };
    m = /^\{\{g:([^:}]+):([^:}]+):([^:}]+)\}\}/.exec(src);
    if (m) return { type: 'atlasMacro', raw: m[0], kind: 'g', set: m[1].trim(), metric: m[2].trim(), line: m[3].trim(), fmt: '' };
    m = /^\{\{d:([^:}]+):([^:}]+):([^:}]+):([^:}]+)\}\}/.exec(src);
    if (m) return { type: 'atlasMacro', raw: m[0], kind: 'd', set: m[1].trim(), ref: m[2].trim(), metric: m[3].trim(), line: m[4].trim() };
    m = /^\[\[(metric|model|gene|line|page):([^\]|\\]+?)(?:\\?\|([^\]]+))?\]\]/.exec(src);
    if (m) return { type: 'atlasMacro', raw: m[0], kind: m[1], ref: m[2].trim(), label: (m[3] || '').trim() };
    return undefined;
  },
  renderer(t) {
    if (t.kind === 'v' || t.kind === 'g') {
      return `<span data-mx="${t.kind}" data-set="${attr(t.set)}" data-metric="${attr(t.metric)}" data-line="${attr(t.line)}" data-fmt="${attr(t.fmt)}"></span>`;
    }
    if (t.kind === 'd') {
      return `<span data-mx="d" data-set="${attr(t.set)}" data-ref="${attr(t.ref)}" data-metric="${attr(t.metric)}" data-line="${attr(t.line)}"></span>`;
    }
    if (t.kind === 'page') {
      const [section, page, anchor] = t.ref.split('/');
      return `<a data-mx="page" data-ref="${attr(t.ref)}" data-label="${attr(t.label)}" href="${attr(buildHash(section, page, {}, anchor))}"></a>`;
    }
    return `<span data-mx="${attr(t.kind)}" data-ref="${attr(t.ref)}" data-label="${attr(t.label)}"></span>`;
  },
};

/** Anchor id from a text ('Gap closed (%)' -> 'gap-closed'); shared with the search's glossary terms. */
export function slugify(text) {
  return String(text ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
}

let parserInstance = null;
function parser() {
  if (!parserInstance) {
    if (!window.marked?.Marked) throw new Error('marked is not loaded');
    parserInstance = new window.marked.Marked({ gfm: true, breaks: false });
    parserInstance.use({ extensions: [mathBlock, mathInline, macro] });
  }
  return parserInstance;
}

export function createMarkdown(ctx) {
  const pending = new WeakMap(); // el -> promise of its value macros

  function renderTex(node, tex, display) {
    if (!window.katex) {
      node.textContent = display ? `$$${tex}$$` : `$${tex}$`;
      return node;
    }
    try {
      window.katex.render(tex, node, { displayMode: display, throwOnError: false, strict: 'ignore', output: 'htmlAndMathml' });
    } catch (err) {
      node.textContent = tex;
      node.classList.add('math-error');
      console.warn('[atlas] KaTeX could not render:', tex, err);
    }
    return node;
  }

  function termMacro(node) {
    const { mx: kind, ref = '', label = '' } = node.dataset;
    const r = ctx.registry;
    let entity;
    let text = label;
    let known = true;
    if (kind === 'model') {
      entity = { type: 'model', id: ref };
      known = Boolean(r.model(ref));
      text = text || r.label(ref);
    } else if (kind === 'metric') {
      entity = { type: 'metric', id: ref };
      known = Boolean(r.metric(ref)) || !r.metrics().length;
      text = text || r.label(ref);
    } else if (kind === 'line') {
      entity = { type: 'line', line: ref };
      known = Boolean(r.line(ref)) || !r.lines().length;
      text = text || r.lineLabel(ref);
    } else {
      const [gene, line] = ref.split('@').map((s) => s.trim());
      entity = { type: 'gene', gene, line: line || r.lines()[0]?.id || null };
      known = Boolean(gene);
      text = text || gene;
    }
    node.className = `mx mx-term mx-${kind}`;
    node.textContent = text;
    if (kind === 'model') node.style.setProperty('--dot', ctx.colours.model(ref));
    if (!known) {
      node.classList.add('mx-bad');
      console.warn(`[atlas] unknown ${kind} "${ref}" in a [[${kind}:...]] macro`);
    }
    ctx.ui.bind(node, entity);
  }

  function pageMacro(node) {
    const ref = node.dataset.ref || '';
    const [section, page, anchor] = ref.split('/');
    const hit = ctx.registry.resolvePage(section, page); // also old addresses of moved pages (site.yaml aliases)
    node.className = 'mx-page';
    node.textContent = node.dataset.label || hit?.page.label || ref;
    node.setAttribute('href', hit ? ctx.router.href(hit.section.id, hit.page.id, {}, anchor) : ctx.router.href(section, page, {}, anchor));
    if (!hit) {
      node.classList.add('mx-bad');
      console.warn(`[atlas] [[page:${ref}]] links to a page that is not in site.yaml`);
      return;
    }
    if (hit.page.summary) ctx.ui.bind(node, null, { title: hit.page.label, subtitle: hit.section.label, note: hit.page.summary });
  }

  async function valueMacro(node) {
    const d = node.dataset;
    const kind = d.mx;
    const { set, metric, ref } = d;
    const line = d.line || 'all';
    const fmt = d.fmt || '';
    const r = ctx.registry;
    node.className = 'mx mx-v';
    node.textContent = '…';

    const unknown = [
      !r.model(set) && `model "${set}"`,
      kind === 'd' && !r.model(ref) && `model "${ref}"`,
      r.metrics().length && !r.metric(metric) && `metric "${metric}"`,
      line !== 'all' && r.lines().length && !r.line(line) && `line "${line}"`,
    ].filter(Boolean);
    if (unknown.length) console.warn(`[atlas] {{${kind}:...}} macro with unknown ${unknown.join(', ')}`);

    let scores = null;
    let problem = null;
    try {
      scores = await ctx.data.scores();
    } catch (err) {
      problem = err.message;
    }
    const v = scores ? scores.value(set, line, metric) : null;
    const f = ctx.format;
    let text;
    let gap = null;
    if (kind === 'g') {
      gap = scores ? scores.gapInfo(set, metric, line) : { value: null, reason: problem };
      text = gap.value === null ? 'n/a' : `${gap.value < 0 ? f.minus : ''}${Math.abs(Math.round(gap.value * 100))}%`;
      if (gap.value !== null && gap.value < 0) node.classList.add('mx-neg');
    } else if (kind === 'd') {
      const delta = scores ? scores.delta(set, ref, metric, line) : null;
      text = delta === null ? 'n/a' : f.signed(delta, f.digits(metric));
    } else if (!v) {
      text = 'n/a';
    } else if (fmt === 'mean') {
      text = f.metric(metric, v.mean);
    } else if (fmt === 'sd') {
      text = f.metric(metric, v.sd);
    } else if (fmt === 'seeds') {
      text = String(v.nSeeds);
    } else if (fmt === 'n') {
      text = f.int(v.seeds[0]?.n);
    } else if (fmt === 'pct') {
      text = f.pct(v.mean);
    } else {
      text = f.meanSd(v, metric);
    }
    node.textContent = text;
    if (text === 'n/a') node.classList.add('mx-missing');

    const entity = { type: 'cell', set, metric, line };
    ctx.ui.bind(node, entity, () => {
      const rows = [];
      if (kind === 'g') {
        const where = line === 'all' ? 'lines used' : 'line';
        if (gap && gap.value !== null) {
          rows.push(['Gap closed', `${f.pct(gap.value, 1)}`, { strong: true }]);
          rows.push([r.label(set), f.metric(metric, gap.s)]);
          rows.push(['Train Mean', f.metric(metric, gap.tm), { swatch: ctx.colours.token('--tm') }]);
          rows.push(['Upper Bound', f.metric(metric, gap.ub), { swatch: ctx.colours.token('--ub') }]);
          rows.push([where === 'line' ? 'Line' : 'Lines used', gap.lines.map((l) => r.lineLabel(l)).join(', ')]);
        }
        return {
          title: r.label(set),
          subtitle: `${r.label(metric)} · gap closed · ${r.lineLabel(line)}`,
          colour: ctx.colours.model(set),
          rows,
          note: gap && gap.value !== null
            ? `How far the model gets from Train Mean (0%) towards the Upper Bound (100%): (model − Train Mean) / (Upper Bound − Train Mean)${line === 'all' ? ', from the means over the lines used' : ''}.${gap.value < 0 ? ' Below 0%: worse than Train Mean.' : ''}`
            : (gap?.reason || 'The gap cannot be measured here.'),
        };
      }
      if (kind === 'd') {
        const b = scores ? scores.value(ref, line, metric) : null;
        rows.push([r.label(set), f.meanSd(v, metric)], [r.label(ref), f.meanSd(b, metric)], ['Difference', text, { strong: true }]);
      } else if (v) {
        rows.push(['Mean ± SD', f.meanSd(v, metric), { strong: true }]);
        rows.push(['Seeds', v.seeds.map((s) => s.seed).join(', ')]);
        if (v.lines) rows.push(['Lines', v.lines.map((l) => r.lineLabel(l)).join(', ')]);
        // for all lines n is the sum of the lines' knockdowns (a gene tested in two lines counts twice)
        if (v.seeds[0]?.n) rows.push([v.lines && v.lines.length > 1 ? 'Knockdowns (summed over lines)' : 'Knockdowns', f.int(v.seeds[0].n)]);
      }
      return {
        title: r.label(set),
        subtitle: `${r.label(metric)} · ${r.lineLabel(line)}`,
        colour: ctx.colours.model(set),
        rows,
        note: v || kind === 'd' ? (line === 'all' && v ? 'Mean over the lines per seed, then mean ± SD over seeds.' : null) : (problem || 'No value for this combination in scores.json.'),
      };
    });
  }

  function hydrate(root) {
    const waits = [];
    for (const node of root.querySelectorAll('[data-tex]')) renderTex(node, node.dataset.tex, node.dataset.display === '1');
    for (const node of root.querySelectorAll('[data-mx]')) {
      try {
        const kind = node.dataset.mx;
        if (kind === 'v' || kind === 'd' || kind === 'g') waits.push(valueMacro(node).catch((err) => console.error('[atlas] value macro failed:', err)));
        else if (kind === 'page') pageMacro(node);
        else termMacro(node);
      } catch (err) {
        console.error('[atlas] macro failed:', err);
        node.textContent = node.dataset.label || node.dataset.ref || '?';
      }
    }
    for (const a of root.querySelectorAll('a[href]')) {
      if (/^https?:\/\//i.test(a.getAttribute('href'))) {
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.classList.add('ext');
      }
    }
    // anchors: headings get an id from their text, list items that start with a bold term "term-<slug>"
    // (the glossary), so the search and [[page:...]] links can jump to them
    for (const h of root.querySelectorAll('h2, h3, h4')) if (!h.id) h.id = slugify(h.textContent);
    for (const li of root.querySelectorAll('li')) {
      const first = li.firstElementChild;
      if (!li.id && first && first.tagName === 'STRONG' && li.firstChild === first) li.id = `term-${slugify(first.textContent)}`;
    }
    for (const table of root.querySelectorAll('table')) {
      if (table.parentElement?.classList.contains('table-wrap')) continue;
      const wrap = el('div', { class: 'table-wrap' });
      table.replaceWith(wrap);
      wrap.append(table);
    }
    return Promise.all(waits);
  }

  function toHtml(text, inline) {
    const src = String(text ?? '');
    try {
      const html = inline ? parser().parseInline(src) : parser().parse(src);
      return window.DOMPurify ? window.DOMPurify.sanitize(html) : escapeHtml(src);
    } catch (err) {
      console.error('[atlas] markdown could not be rendered:', err);
      return `<p>${escapeHtml(src)}</p>`;
    }
  }

  return {
    render(target, text, { inline = false } = {}) {
      target.innerHTML = toHtml(text, inline);
      pending.set(target, hydrate(target));
      return target;
    },

    ready(target) {
      return pending.get(target) || Promise.resolve();
    },

    /** Sanitised HTML string (macros and maths are left as empty placeholders). */
    html(text, { inline = false } = {}) {
      return toHtml(text, inline);
    },

    text(text) {
      if (text === null || text === undefined || text === '') return '';
      const div = document.createElement('div');
      div.innerHTML = toHtml(String(text), true);
      for (const node of div.querySelectorAll('[data-mx]')) {
        const { mx, ref = '', label } = node.dataset;
        const id = mx === 'gene' ? ref.split('@')[0] : ref;
        node.replaceWith(label || (mx === 'line' ? ctx.registry.lineLabel(id) : ctx.registry.label(id || node.dataset.set || '')));
      }
      for (const node of div.querySelectorAll('[data-tex]')) node.replaceWith(node.dataset.tex);
      return div.textContent.replace(/\s+/g, ' ').trim();
    },

    tex(target, tex, display = false) {
      return renderTex(target, String(tex ?? ''), Boolean(display));
    },

    typeset(target) {
      if (typeof window.renderMathInElement !== 'function') return target;
      window.renderMathInElement(target, {
        delimiters: [
          { left: '$$', right: '$$', display: true },
          { left: '\\[', right: '\\]', display: true },
          { left: '$', right: '$', display: false },
          { left: '\\(', right: '\\)', display: false },
        ],
        throwOnError: false,
        strict: 'ignore',
      });
      return target;
    },

    sanitize,
  };
}
