// Small helpers shared by every screen.
import { ICONS } from './icons.js';

export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') Object.assign(el.style, v);
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k === 'cls' ? 'class' : k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter(x => x !== null && x !== undefined && x !== false));
  return el;
}

export function icon(name) {
  const t = document.createElement('template');
  t.innerHTML = `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`; // our own drawings only
  return t.content.firstChild;
}

export const size = b => b < 1000 ? `${b} bytes` : b < 1e6 ? `${Math.round(b / 1000)} KB` : `${(b / 1e6).toFixed(b < 1e7 ? 1 : 0)} MB`;
export const clock = s => { const t = Math.round(s * 10) / 10, m = Math.floor(t / 60); return `${m}:${(t - m * 60).toFixed(t % 1 ? 1 : 0).padStart(t % 1 ? 4 : 2, '0')}`; };
export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const breathe = () => new Promise(r => setTimeout(r)); // lets the screen update during long work

/** A problem the person can act on. The text is shown as it is. */
export class Say extends Error {}

export const explain = e => {
  if (e instanceof Say) return e.message;
  console.error(e);
  if (/memory|allocation|Array buffer|Invalid array length/i.test(e?.message || '')) return 'That’s too big for this phone. Try fewer or smaller files.';
  return 'That didn’t work. The file may be damaged. Try another copy of it.';
};

let timer;
export function toast(text) {
  const t = document.getElementById('toast');
  t.textContent = text;
  t.classList.add('on');
  clearTimeout(timer);
  timer = setTimeout(() => t.classList.remove('on'), Math.max(3500, text.length * 70));
}

/** A panel that slides up from the bottom. Resolves when it closes, with whatever close() was given. */
export function sheet(title, build, { cls = '' } = {}) {
  return new Promise(done => {
    let answer;
    const box = h('dialog', { cls: `sheet ${cls}`, tabindex: '-1', 'aria-label': title });
    const close = value => { answer = value; box.close(); };
    box.append(h('div', { cls: 'sheethead' }, h('h2', {}, title),
      h('button', { cls: 'round', 'aria-label': 'Close', onclick: () => close() }, icon('x'))), ...[build(close, box)].flat());
    box.addEventListener('close', () => { box.remove(); done(answer); });
    let outside = false; // a stroke or a selection that only ends outside the panel shouldn't close it
    box.addEventListener('pointerdown', e => { outside = e.target === box; });
    box.addEventListener('click', e => { if (e.target === box && outside) close(); });
    document.body.append(box);
    box.showModal();
    (box.querySelector('input[type=text], input[type=password]') || box).focus();
  });
}

export function choices(name, list, value, onpick) {
  return h('div', { cls: 'choices' }, list.map(([v, text]) => h('label', {},
    h('input', { type: 'radio', name, value: String(v), checked: v === value, onchange: () => onpick(v) }), h('span', {}, text))));
}

/**
 * Lets the children of a list be dragged into a new order, by touch or mouse.
 * On a touch screen, holding for a moment starts the drag so the page can still scroll. A [data-grip] starts it at once.
 */
export function sortable(list, moved) {
  let from = -1, el = null, wait = 0, start = null, active = false, ghost = null;
  const items = () => [...list.children].filter(c => c.dataset.item !== undefined && !c.classList.contains('ghost'));
  const begin = () => {
    active = true;
    const r = el.getBoundingClientRect();
    ghost = el.cloneNode(true);
    ghost.classList.add('ghost');
    Object.assign(ghost.style, { width: `${r.width}px`, height: `${r.height}px`, left: `${r.left}px`, top: `${r.top}px` });
    list.append(ghost);
    el.classList.add('lifted');
    navigator.vibrate?.(12);
  };
  const end = () => {
    clearTimeout(wait);
    if (active) {
      const to = items().indexOf(el);
      ghost.remove();
      el.classList.remove('lifted');
      // Letting go isn't a tap on the thing that was dragged.
      const swallow = e => { e.stopPropagation(); e.preventDefault(); };
      list.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => list.removeEventListener('click', swallow, { capture: true }), 50);
      if (to !== from) moved(from, to);
    }
    active = false; el = null; ghost = null;
  };
  list.addEventListener('pointerdown', e => {
    if (!e.isPrimary || e.button || el) return;
    const item = e.target.closest('[data-item]'), grip = e.target.closest('[data-grip]');
    if (!item || item.parentNode !== list || (e.target.closest('button') && !grip && !item.matches('button'))) return;
    el = item; from = items().indexOf(item); start = [e.clientX, e.clientY];
    if (grip) { begin(); e.preventDefault(); } else if (e.pointerType !== 'mouse') wait = setTimeout(begin, 300);
  });
  const follow = e => {
    if (!el || !e.isPrimary) return;
    const dx = e.clientX - start[0], dy = e.clientY - start[1];
    if (!active) {
      if (Math.hypot(dx, dy) < 6) return;
      if (e.pointerType !== 'mouse') { clearTimeout(wait); el = null; return; } // they're scrolling
      begin();
    }
    ghost.style.transform = `translate(${dx}px, ${dy}px)`;
    const edge = 90, y = e.clientY;
    if (y < edge) scrollBy(0, (y - edge) / 6); else if (y > innerHeight - edge) scrollBy(0, (y - innerHeight + edge) / 6);
    const over = document.elementsFromPoint(e.clientX, e.clientY).map(x => x.closest?.('[data-item]')).find(x => x && x.parentNode === list && x !== el && x !== ghost);
    if (!over) return;
    const all = items();
    all.indexOf(over) > all.indexOf(el) ? over.after(el) : over.before(el);
  };
  addEventListener('pointermove', follow);
  addEventListener('pointerup', end);
  addEventListener('pointercancel', end);
  list.addEventListener('touchmove', e => { if (active) e.preventDefault(); }, { passive: false });
  list.addEventListener('contextmenu', e => e.preventDefault());
  return () => { removeEventListener('pointermove', follow); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); };
}
