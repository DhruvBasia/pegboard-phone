// Choosing the part of a photo to keep.
import { h, icon, clamp, choices } from './ui.js';
import * as images from './images.js';
import { stem } from './files.js';

const SHAPES = [['free', 'Any'], ['1', 'Square'], [String(35 / 45), 'Passport 35 × 45'], ['0.75', '3:4'], [String(4 / 3), '4:3'], [String(9 / 16), '9:16'], [String(16 / 9), '16:9']];

/**
 * `shape` holds the crop to one width-to-height, `start` is the part chosen at first, `oval` shows where a face should go,
 * and `changed` is called after each change.
 */
export async function crop({ el, bar, item, shape, start, oval, changed = () => {} }) {
  const photo = await images.open(item);
  const first = !item.cut, s = item.cut ??= { turn: 0, flip: false, shape: 'free', box: { x: 0, y: 0, w: 1, h: 1 } }, held = shape !== undefined;
  const refit = held && (first || s.shape !== String(shape)); // new here, or the shape asked for has changed
  if (held) s.shape = String(shape);
  const wide = () => s.turn % 2 ? photo.h : photo.w, tall = () => s.turn % 2 ? photo.w : photo.h;

  function render(box, most) {
    let w = box.w * wide(), t = box.h * tall();
    const k = Math.min(1, most ? most / Math.max(w, t) : 1, Math.sqrt(images.MOST_PIXELS / (w * t)));
    const c = images.canvas(w * k, t * k), g = c.getContext('2d');
    if (!clear) { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); }
    g.imageSmoothingQuality = 'high';
    g.scale(c.width / w, c.height / t);
    g.translate(-box.x * wide(), -box.y * tall());
    if (s.flip) { g.translate(wide(), 0); g.scale(-1, 1); }
    if (s.turn === 1) g.translate(photo.h, 0); else if (s.turn === 2) g.translate(photo.w, photo.h); else if (s.turn === 3) g.translate(0, photo.w);
    g.rotate(s.turn * Math.PI / 2);
    g.drawImage(photo.img, 0, 0);
    return c;
  }
  const clear = /png|webp/.test(item.file.type) && images.seeThrough(photo);

  const stage = h('div', { cls: 'cropper' }), cut = h('div', { cls: 'keep' }), hole = h('div', { cls: 'hole', tabindex: '0', role: 'group', 'aria-label': 'The part to keep. Drag to move.' }), says = h('p', { cls: 'hint center' });
  for (const c of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) hole.append(h('span', { cls: `grab ${c}`, 'data-side': c }));
  const place = () => {
    const b = s.box;
    for (const x of [hole, cut]) Object.assign(x.style, { left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` });
    says.textContent = `${Math.max(1, Math.round(b.w * wide()))} × ${Math.max(1, Math.round(b.h * tall()))} pixels`;
  };
  // The shape as a ratio of parts of the picture rather than pixels.
  const ratio = () => s.shape === 'free' ? 0 : Number(s.shape) * tall() / wide();
  const fit = () => {
    const r = ratio();
    if (r) { const w = Math.min(1, r), t = w / r; s.box = { x: (1 - w) / 2, y: (1 - t) * (oval ? .3 : .5), w, h: t }; } else s.box = { ...(s.turn || s.flip ? null : start?.(photo)) || { x: 0, y: 0, w: 1, h: 1 } };
    place();
  };
  const paint = () => {
    stage.querySelectorAll('canvas').forEach(c => { images.letGo(c); c.remove(); });
    const c = render({ x: 0, y: 0, w: 1, h: 1 }, 1400);
    stage.prepend(c);
    stage.style.aspectRatio = `${wide()} / ${tall()}`;
    stage.style.maxWidth = `min(100%, calc(var(--tall, 52dvh) * ${wide() / tall()}))`;
    place();
  };
  hole.onpointerdown = e => {
    e.preventDefault();
    hole.setPointerCapture(e.pointerId);
    const side = e.target.dataset.side || '', b = { ...s.box }, R = stage.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY, r = ratio(), least = Math.min(.5, 24 / Math.min(R.width, R.height));
    hole.onpointermove = v => {
      const dx = (v.clientX - x0) / R.width, dy = (v.clientY - y0) / R.height;
      if (!side) { s.box = { ...b, x: clamp(b.x + dx, 0, 1 - b.w), y: clamp(b.y + dy, 0, 1 - b.h) }; place(); return; }
      let l = b.x, t = b.y, rt = b.x + b.w, bt = b.y + b.h;
      if (side.includes('w')) l = clamp(l + dx, 0, rt - least);
      if (side.includes('e')) rt = clamp(rt + dx, l + least, 1);
      if (side.includes('n')) t = clamp(t + dy, 0, bt - least);
      if (side.includes('s')) bt = clamp(bt + dy, t + least, 1);
      if (r) {
        // Keep the shape, held at the opposite side, and never outside the picture.
        const left = side.includes('w'), up = side.includes('n'), middleX = side === 'n' || side === 's', middleY = side === 'e' || side === 'w';
        const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
        const roomW = middleX ? 2 * Math.min(cx, 1 - cx) : left ? b.x + b.w : 1 - b.x, roomH = middleY ? 2 * Math.min(cy, 1 - cy) : up ? b.y + b.h : 1 - b.y;
        let w = middleX ? (bt - t) * r : rt - l;
        w = Math.max(Math.min(w, roomW, roomH * r), least);
        const t2 = w / r;
        l = middleX ? cx - w / 2 : left ? b.x + b.w - w : b.x; t = middleY ? cy - t2 / 2 : up ? b.y + b.h - t2 : b.y;
        rt = l + w; bt = t + t2;
      }
      s.box = { x: l, y: t, w: rt - l, h: bt - t };
      place();
    };
    hole.onpointerup = hole.onpointercancel = () => { if (hole.onpointermove) changed(); hole.onpointermove = null; };
  };
  hole.onkeydown = e => {
    const by = { ArrowLeft: [-.01, 0], ArrowRight: [.01, 0], ArrowUp: [0, -.01], ArrowDown: [0, .01] }[e.key];
    if (by) { e.preventDefault(); s.box.x = clamp(s.box.x + by[0], 0, 1 - s.box.w); s.box.y = clamp(s.box.y + by[1], 0, 1 - s.box.h); place(); changed(); }
  };
  if (oval) hole.append(h('span', { cls: 'oval' }));
  stage.append(h('div', { cls: 'shade' }, cut), hole);
  el.append(stage, says, held ? '' : h('fieldset', { cls: 'field' }, h('legend', {}, 'Shape'), choices('shape', SHAPES, s.shape, v => { s.shape = v; fit(); })));
  const tool = (ic, label, act) => h('button', { cls: 'tool', onclick: act }, icon(ic), h('span', {}, label));
  bar.replaceChildren(h('div', { cls: 'tools' },
    // The chosen part turns with the picture.
    tool('rotate-cw', 'Turn', () => { const b = s.box; s.turn = (s.turn + (s.flip ? 3 : 1)) % 4; s.box = { x: 1 - b.y - b.h, y: b.x, w: b.h, h: b.w }; if (ratio()) fit(); paint(); changed(); }),
    tool('flip-horizontal-2', 'Flip', () => { s.flip = !s.flip; s.box.x = 1 - s.box.x - s.box.w; paint(); changed(); }),
    tool('undo-2', 'Start over', () => { s.turn = 0; s.flip = false; fit(); paint(); changed(); })));
  if (refit) fit();
  paint();
  return {
    /** The chosen part, no larger than `most` pixels a side. */
    piece: most => render(s.box, most),
    collect: () => ({
      cut: async () => {
        const c = render(s.box), blob = await images.encode(c, clear ? 'image/png' : 'image/jpeg', .94), made = { name: `${stem(item.name)} cropped.${clear ? 'png' : 'jpg'}`, blob, w: c.width, h: c.height,
          note: c.width < s.box.w * wide() * .98 ? `Made ${c.width} × ${c.height} pixels, the most this phone can manage.` : '' };
        images.letGo(c);
        return made;
      },
    }),
    close: () => photo.close(),
  };
}
