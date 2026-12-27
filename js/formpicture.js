// Makes a picture that fits a form's rule: exact pixels, exact KB range, and clean white paper behind a signature.
import { Say, clamp } from './ui.js';
import * as images from './images.js';
import { pixels, bounds } from './formrules.js';

const JPG = 'image/jpeg';

// ------------------------------------------------------------ paper and ink

/** The colour of the paper all over a picture, on a coarse grid, so shadows can be divided out. */
function paperOf(px, w, h, cell) {
  const gw = Math.ceil(w / cell), gh = Math.ceil(h / cell), grid = new Float32Array(gw * gh * 3);
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    const seen = [[], [], []], step = Math.max(1, Math.floor(cell / 10));
    for (let y = gy * cell; y < Math.min(h, (gy + 1) * cell); y += step) for (let x = gx * cell; x < Math.min(w, (gx + 1) * cell); x += step) { const i = (y * w + x) * 4; for (let c = 0; c < 3; c++) seen[c].push(px[i + c]); }
    for (let c = 0; c < 3; c++) { seen[c].sort((a, b) => a - b); grid[(gy * gw + gx) * 3 + c] = seen[c][Math.floor(seen[c].length * .85)]; }
  }
  // The brightest nearby cell is paper even where ink fills a whole cell. Then smooth it.
  const around = (from, r, pick) => { const out = new Float32Array(from.length); for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) for (let c = 0; c < 3; c++) { let v = 0, n = 0; for (let j = Math.max(0, y - r); j <= Math.min(gh - 1, y + r); j++) for (let i = Math.max(0, x - r); i <= Math.min(gw - 1, x + r); i++) { const q = from[(j * gw + i) * 3 + c]; v = pick ? Math.max(v, q) : v + q; n++; } out[(y * gw + x) * 3 + c] = pick ? v : v / n; } return out; };
  const smooth = around(around(grid, 2, true), 2, false);
  // One line of the picture at a time: blended down the grid once, then across.
  const line = new Float32Array(gw * 3), out = new Float32Array(w * 3), left = new Int32Array(w), right = new Int32Array(w), part = new Float32Array(w);
  for (let x = 0; x < w; x++) { const f = clamp(x / cell - .5, 0, gw - 1), i = Math.floor(f); left[x] = i * 3; right[x] = Math.min(gw - 1, i + 1) * 3; part[x] = f - i; }
  return y => {
    const f = clamp(y / cell - .5, 0, gh - 1), y0 = Math.floor(f), v = f - y0, up = y0 * gw * 3, down = Math.min(gh - 1, y0 + 1) * gw * 3;
    for (let i = 0; i < line.length; i++) line[i] = smooth[up + i] * (1 - v) + smooth[down + i] * v;
    for (let x = 0, o = 0; x < w; x++) { const a = left[x], b = right[x], u = part[x]; for (let c = 0; c < 3; c++) out[o++] = Math.max(1, line[a + c] * (1 - u) + line[b + c] * u); }
    return out;
  };
}
const cellFor = (w, h) => Math.max(6, Math.round(Math.max(w, h) / 40));

/** Turns shadowed or yellowish paper plain white and keeps the ink, in its own colour. `soft` keeps the greys of a thumb print. */
export function whiten(c, soft = false) {
  const g = c.getContext('2d'), { width: w, height: h } = c, data = g.getImageData(0, 0, w, h), px = data.data, paper = paperOf(px, w, h, cellFor(w, h));
  const [black, white] = soft ? [.12, .9] : [.28, .84], k = 255 / (white - black);
  for (let y = 0, i = 0; y < h; y++) { const at = paper(y); for (let o = 0; o < at.length; i++) for (let c = 0; c < 3; c++, i++, o++) px[i] = (px[i] / at[o] - black) * k; } // the canvas keeps it between 0 and 255
  g.putImageData(data, 0, 0);
}

/** Where the writing is, as parts of the picture, leaving out edges of the paper and stray marks. Null if there's none to be found. */
export function inkBox(photo) {
  const k = Math.min(1, 520 / Math.max(photo.w, photo.h)), c = images.draw(photo.img, [0, 0, photo.w, photo.h], photo.w * k, photo.h * k, '#fff'), { width: w, height: h } = c;
  const px = c.getContext('2d').getImageData(0, 0, w, h).data, paper = paperOf(px, w, h, cellFor(w, h)), ink = new Uint8Array(w * h);
  images.letGo(c);
  for (let y = 0, i = 0; y < h; y++) {
    const at = paper(y);
    for (let o = 0; o < at.length; o += 3, i++) if (at[o + 1] > 70 && px[i * 4] / at[o] + px[i * 4 + 1] / at[o + 1] + px[i * 4 + 2] / at[o + 2] < 2.22) ink[i] = 1; // on something dark, like a table, there's no writing to find
  }
  let box = null, total = 0;
  const marks = [];
  for (let s = 0; s < ink.length; s++) {
    if (ink[s] !== 1) continue;
    const todo = [s];
    let x0 = w, x1 = 0, y0 = h, y1 = 0, n = 0;
    ink[s] = 2;
    while (todo.length) {
      const i = todo.pop(), x = i % w, y = (i - x) / w;
      n++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const a = x + dx, b = y + dy; if (a >= 0 && b >= 0 && a < w && b < h && ink[b * w + a] === 1) { ink[b * w + a] = 2; todo.push(b * w + a); } }
    }
    const edge = x0 <= 1 || y0 <= 1 || x1 >= w - 2 || y1 >= h - 2, ruled = (x1 - x0 > w * .55 && y1 - y0 < h * .025) || (y1 - y0 > h * .55 && x1 - x0 < w * .025);
    if (!edge && !ruled && n >= 12) marks.push({ x0, y0, x1, y1, n });
  }
  const most = Math.max(0, ...marks.map(m => m.n));
  for (const m of marks) if (m.n >= most * .015) { total += m.n; box = box ? { x0: Math.min(box.x0, m.x0), y0: Math.min(box.y0, m.y0), x1: Math.max(box.x1, m.x1), y1: Math.max(box.y1, m.y1) } : { ...m }; }
  if (!box || total < 40) return null;
  const room = Math.max(4, Math.max(box.x1 - box.x0, box.y1 - box.y0) * .06), x = clamp(box.x0 - room, 0, w), y = clamp(box.y0 - room, 0, h);
  return { x: x / w, y: y / h, w: (clamp(box.x1 + 1 + room, 0, w) - x) / w, h: (clamp(box.y1 + 1 + room, 0, h) - y) / h };
}

// ------------------------------------------------------------ the file itself

const startOf = b => b[2] === 0xff && b[3] === 0xe0 && b[6] === 0x4a && b[7] === 0x46; // an ordinary JFIF header

/** Writes the dots an inch into a JPG, for forms that measure in centimetres, and fills it out to a smallest size without touching the picture. */
export function dress(bytes, dpi, least) {
  let out = bytes;
  if (startOf(out)) { out = out.slice(); out.set([1, dpi >> 8, dpi & 255, dpi >> 8, dpi & 255], 13); } else {
    out = new Uint8Array(bytes.length + 18);
    out.set([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 1, dpi >> 8, dpi & 255, dpi >> 8, dpi & 255, 0, 0]);
    out.set(bytes.subarray(2), 20);
  }
  let missing = least - out.length;
  if (missing <= 0) return out;
  const head = 4 + (out[4] << 8 | out[5]), notes = [];
  while (missing > 0) { const n = clamp(missing, 4, 65000), note = new Uint8Array(n).fill(0x20); note.set([0xff, 0xfe, (n - 2) >> 8, (n - 2) & 255]); notes.push(note); missing -= n; }
  const full = new Uint8Array(out.length + notes.reduce((n, a) => n + a.length, 0));
  full.set(out.subarray(0, head));
  let at = head;
  for (const n of notes) { full.set(n, at); at += n.length; }
  full.set(out.subarray(head), at);
  return full;
}

/** The size to make a picture of w by h, and whether white has to be added around it. */
function sizeFor(rule, w, h) {
  const want = pixels(rule);
  if (want) return want;
  if (rule.size !== 'range') { const k = Math.min(1, 2400 / Math.max(w, h)); return [Math.round(w * k), Math.round(h * k)]; }
  const k = clamp(Math.max(w, h), rule.lo, rule.hi) / Math.max(w, h);
  let [a, b] = [Math.round(w * k), Math.round(h * k)];
  if (Math.min(a, b) < rule.lo) { const up = Math.min(rule.lo / Math.min(a, b), rule.hi / Math.max(a, b)); a = Math.round(a * up); b = Math.round(b * up); }
  return [clamp(a, rule.lo, rule.hi), clamp(b, rule.lo, rule.hi)];
}

/** Draws what was cropped at the rule's size. A photo fills it, and anything written fits inside with white around it. */
export function lay(rule, piece) {
  const [w, h] = sizeFor(rule, piece.width, piece.height), all = [0, 0, piece.width, piece.height];
  if (Math.abs(w / h / (piece.width / piece.height) - 1) < .012) return images.draw(piece, all, w, h, '#fff');
  const page = images.canvas(w, h), g = page.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
  if (rule.kind === 'photo') {
    const k = Math.max(w / piece.width, h / piece.height), sw = w / k, sh = h / k, c = images.draw(piece, [(piece.width - sw) / 2, (piece.height - sh) / 2, sw, sh], w, h, '#fff');
    g.drawImage(c, 0, 0); images.letGo(c);
  } else {
    const k = Math.min(w / piece.width, h / piece.height) * .96, c = images.draw(piece, all, piece.width * k, piece.height * k, '#fff');
    g.drawImage(c, Math.round((w - c.width) / 2), Math.round((h - c.height) / 2)); images.letGo(c);
  }
  return page;
}

/** The finished file for a rule, from a cropped picture. */
export async function make(rule, piece) {
  const [lo, hi] = bounds(rule), page = lay(rule, piece), { width: w, height: h } = page, notes = [];
  try {
    if (rule.kind === 'photo' && w > piece.width * 1.15) notes.push(`The part you chose is only ${piece.width} × ${piece.height} pixels, so it may look soft.`);
    if (rule.type === 'png') {
      const blob = await images.encode(page, 'image/png');
      if (blob.size > hi) throw new Say(`${rule.name} can’t be made that small as a PNG. If the form takes JPG too, change its type.`);
      if (blob.size < lo) notes.push('It’s smaller than the form’s lower limit, which a PNG can’t be stretched to.');
      return { blob, w, h, note: notes.join(' ') };
    }
    let made;
    try { made = await images.under(hi === Infinity ? 1e9 : hi - 20, { img: page, w, h }, w, h, { fixed: rule.size !== 'any' }); } catch (e) {
      if (!(e instanceof Say)) throw e;
      throw new Say(`${rule.name} at ${w} × ${h} pixels can’t fit in ${rule.max} KB. Check those numbers against the form.`);
    }
    if (made.blob.size < lo) { const best = await images.encode(page, JPG, 1); if (best.size <= hi - 20 && best.size > made.blob.size) made.blob = best; }
    const bytes = new Uint8Array(await made.blob.arrayBuffer()), full = dress(bytes, rule.dpi || 200, lo);
    if (full.length > bytes.length + 40) notes.push(`Filled out to reach ${rule.min} KB. The picture isn’t affected.`);
    if (hi < Infinity && made.quality < .3) notes.push('That’s a tight limit for this size, so look it over.');
    return { blob: new Blob([full], { type: JPG }), w: made.w, h: made.h, note: notes.join(' ') };
  } finally { images.letGo(page); }
}

/** Reads a finished picture back, so what's reported is what's really in the file. */
export async function facts(blob) {
  const photo = await images.open({ file: blob, name: 'The finished picture' });
  try { return { w: photo.w, h: photo.h, bytes: blob.size, type: blob.type === JPG ? 'jpg' : blob.type.split('/')[1] }; } finally { photo.close(); }
}
