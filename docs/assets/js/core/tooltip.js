/**
 * The site's one tooltip (`ctx.tooltip`). It follows the pointer and never leaves the viewport.
 *
 *   ctx.tooltip.show(event, content)   event: a mouse/pointer event (pointer position), a focus or
 *                                      keyboard event or an element (placed under the element)
 *   ctx.tooltip.move(event)            follow the pointer
 *   ctx.tooltip.hide()
 *
 * content: an HTML string (sanitised), a DOM node, or an object
 *   {title, subtitle, colour, rows: [[key, value, {swatch, strong}?], ...], note, hint}
 * Values that are numbers (or look like numbers) are set in the monospace font.
 */
import { el, sanitize } from './ui.js';

const OFFSET = 14;   // px between the pointer and the tooltip
const MARGIN = 10;   // px kept free at the viewport edges
const NUMERIC = /^[\s+\-−±.,%0-9()e]+$/i;

export function createTooltip() {
  let node = null;
  let visible = false;

  function ensure() {
    if (!node) {
      node = el('div', { class: 'tooltip', role: 'tooltip', 'aria-hidden': 'true' });
      document.body.append(node);
    }
    return node;
  }

  function renderValue(v) {
    if (v instanceof Node) return v;
    if (v === null || v === undefined || v === '') return '—';
    return String(v);
  }

  function fill(content) {
    const tip = ensure();
    if (content instanceof Node) {
      tip.replaceChildren(content);
      return;
    }
    if (typeof content === 'string' || typeof content === 'number') {
      tip.innerHTML = sanitize(String(content));
      return;
    }
    const c = content || {};
    const parts = [];
    if (c.title !== undefined && c.title !== null) {
      parts.push(el('div', { class: 'tip-title' },
        c.colour ? el('span', { class: 'swatch swatch--dot', style: { '--swatch': c.colour } }) : null,
        el('span', {}, String(c.title))));
    }
    if (c.subtitle) parts.push(el('div', { class: 'tip-sub' }, String(c.subtitle)));
    const rows = (c.rows || []).filter(Boolean).map((r) => (Array.isArray(r) ? r : [r.label ?? r.key, r.value, r]));
    if (rows.length) {
      parts.push(el('div', { class: 'tip-rows' }, rows.map(([k, v, opt = {}]) => {
        const value = renderValue(v);
        const numeric = typeof v === 'number' || (typeof value === 'string' && NUMERIC.test(value));
        return [
          el('span', { class: 'tip-k' }, opt.swatch ? el('span', { class: 'swatch', style: { '--swatch': opt.swatch } }) : null, String(k ?? '')),
          el('span', { class: ['tip-v', numeric && 'num', opt.strong && 'strong'] }, typeof v === 'number' ? String(v) : value),
        ];
      })));
    }
    if (c.note) parts.push(el('div', { class: 'tip-note' }, c.note instanceof Node ? c.note : String(c.note)));
    if (c.hint) parts.push(el('div', { class: 'tip-hint' }, String(c.hint)));
    tip.replaceChildren(...parts);
  }

  function anchorOf(target) {
    if (!target) return null;
    if (typeof target.clientX === 'number' && (target.clientX !== 0 || target.clientY !== 0) && !(target instanceof FocusEvent)) {
      return { x: target.clientX, y: target.clientY, pointer: true };
    }
    const elOrEvent = target instanceof Element ? target : target.currentTarget || target.target;
    if (elOrEvent && typeof elOrEvent.getBoundingClientRect === 'function') {
      const r = elOrEvent.getBoundingClientRect();
      return { x: r.left + Math.min(r.width / 2, 24), y: r.bottom, pointer: false, top: r.top };
    }
    if (typeof target.x === 'number' && typeof target.y === 'number') return { x: target.x, y: target.y, pointer: true };
    return null;
  }

  function place(target) {
    const tip = ensure();
    const a = anchorOf(target);
    if (!a) return;
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const w = tip.offsetWidth;
    const h = tip.offsetHeight;
    let left = a.pointer ? a.x + OFFSET : a.x - 8;
    let top = a.pointer ? a.y + OFFSET : a.y + 8;
    if (left + w + MARGIN > vw) left = a.pointer ? a.x - OFFSET - w : vw - w - MARGIN;
    if (left < MARGIN) left = MARGIN;
    if (top + h + MARGIN > vh) top = a.pointer ? a.y - OFFSET - h : (a.top ?? a.y) - 8 - h;
    if (top < MARGIN) top = MARGIN;
    tip.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  }

  function show(event, content) {
    if (content === null || content === undefined) return;
    fill(content);
    visible = true;
    place(event);
    ensure().classList.add('is-on');
  }

  function move(event) {
    if (visible) place(event);
  }

  function hide() {
    if (!visible) return;
    visible = false;
    node?.classList.remove('is-on');
  }

  // anything scrolling, a press or leaving the window hides it
  window.addEventListener('scroll', hide, { passive: true, capture: true });
  window.addEventListener('pointerdown', hide, { capture: true });
  window.addEventListener('blur', hide);

  return { show, move, hide, isVisible: () => visible };
}
