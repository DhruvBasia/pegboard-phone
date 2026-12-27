// Drawing a signature with a finger or a mouse.
import { h, choices } from './ui.js';
import * as images from './images.js';

export const INK = [['#16181d', 'Black'], ['#1746a2', 'Blue']];

export function pad(close) {
  const board = h('canvas', { cls: 'pad', 'aria-label': 'Draw your signature here' }), strokes = [];
  const kept = (() => { try { return JSON.parse(localStorage.getItem('signature')); } catch { return null; } })();
  let color = INK[0][0], now = null;
  const line = (g, s) => {
    g.beginPath();
    g.moveTo(...s[0]);
    if (s.length === 1) g.lineTo(s[0][0] + .1, s[0][1]);
    for (let i = 1; i < s.length - 1; i++) g.quadraticCurveTo(...s[i], (s[i][0] + s[i + 1][0]) / 2, (s[i][1] + s[i + 1][1]) / 2);
    if (s.length > 1) g.lineTo(...s.at(-1));
    g.stroke();
  };
  const paint = (c, k, dx = 0, dy = 0) => {
    const g = c.getContext('2d');
    g.setTransform(k, 0, 0, k, -dx * k, -dy * k);
    Object.assign(g, { strokeStyle: color, lineWidth: 2.8, lineCap: 'round', lineJoin: 'round' });
    strokes.forEach(s => line(g, s));
  };
  const redraw = () => { const k = devicePixelRatio || 1; board.width = board.clientWidth * k; board.height = board.clientHeight * k; paint(board, k); };
  const spot = e => { const r = board.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  board.onpointerdown = e => { e.preventDefault(); board.setPointerCapture(e.pointerId); now = [spot(e)]; strokes.push(now); redraw(); done.disabled = false; };
  board.onpointermove = e => { if (!now) return; const more = e.getCoalescedEvents?.() || []; for (const p of more.length ? more : [e]) now.push(spot(p)); redraw(); };
  board.onpointerup = board.onpointercancel = () => { now = null; };
  const remember = h('input', { type: 'checkbox', checked: Boolean(kept) });
  const finish = async () => {
    const all = strokes.flat(), x = Math.min(...all.map(p => p[0])) - 4, y = Math.min(...all.map(p => p[1])) - 4;
    const w = Math.max(...all.map(p => p[0])) + 4 - x, t = Math.max(...all.map(p => p[1])) + 4 - y, k = Math.min(6, 2000 / w), c = images.canvas(w * k, t * k);
    paint(c, k, x, y);
    const blob = await images.encode(c, 'image/png');
    try {
      if (remember.checked) localStorage.setItem('signature', JSON.stringify({ url: c.toDataURL('image/png'), ratio: c.width / c.height })); else localStorage.removeItem('signature');
    } catch { /* no room, or not allowed: it just isn't remembered */ }
    close({ blob, ratio: c.width / c.height });
  };
  const done = h('button', { cls: 'go big', disabled: true, onclick: finish }, 'Use this signature');
  requestAnimationFrame(redraw);
  return h('div', { cls: 'stack' },
    kept && h('button', { cls: 'kept', onclick: () => close({ blob: new Blob([Uint8Array.from(atob(kept.url.split(',')[1]), c => c.charCodeAt(0))], { type: 'image/png' }), ratio: kept.ratio }) }, h('img', { src: kept.url, alt: '' }), 'Use my saved signature'),
    board,
    h('div', { cls: 'row between' }, choices('ink', INK, color, v => { color = v; redraw(); }), h('button', { onclick: () => { strokes.length = 0; redraw(); done.disabled = true; } }, 'Clear')),
    h('label', { cls: 'check' }, remember, h('span', {}, 'Remember it on this phone')), done);
}
