// Photo work: opening, resizing, and saving to an exact size.
import { Say, clamp } from './ui.js';
import { IOS } from './files.js';

// iPhones give up on canvases bigger than this. Other phones manage more.
export const MOST_PIXELS = IOS ? 16777216 : 50e6;

export const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) });
export const letGo = c => { c.width = c.height = 0; }; // Safari keeps the memory until this is done

/** Opens a photo the right way up. Call close() when done with it. */
export async function open(item) {
  const url = URL.createObjectURL(item.file), img = new Image();
  img.src = url;
  try { await img.decode(); } catch {
    URL.revokeObjectURL(url);
    if (/\.hei[cf]$/i.test(item.name) || /hei[cf]/.test(item.file.type)) throw new Say(`This browser can’t open HEIC photos like ${item.name}. Share it from the iPhone as “Most Compatible”, or open it on the iPhone itself.`);
    throw new Say(`${item.name} couldn’t be opened. It may be damaged, or a kind of picture this phone can’t read.`);
  }
  if (!img.naturalWidth) { URL.revokeObjectURL(url); throw new Say(`${item.name} has no size of its own, so it can’t be used here.`); }
  return { img, w: img.naturalWidth, h: img.naturalHeight, close: () => { URL.revokeObjectURL(url); img.src = ''; } };
}

/** Draws part of a picture at a new size. Big reductions go in halves, which keeps fine detail clean. */
export function draw(src, [sx, sy, sw, sh], w, h, background) {
  w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
  let from = src, step = [sx, sy, sw, sh];
  while (step[2] > w * 2 && step[3] > h * 2) {
    const fit = Math.min(1, Math.sqrt(MOST_PIXELS / (step[2] * step[3] / 4)));
    const half = canvas(step[2] / 2 * fit, step[3] / 2 * fit), g = half.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(from, ...step, 0, 0, half.width, half.height);
    if (from !== src) letGo(from);
    from = half; step = [0, 0, half.width, half.height];
  }
  const out = canvas(w, h), g = out.getContext('2d');
  if (background) { g.fillStyle = background; g.fillRect(0, 0, w, h); }
  g.imageSmoothingQuality = 'high';
  g.drawImage(from, ...step, 0, 0, w, h);
  if (from !== src) letGo(from);
  return out;
}

export const encode = (c, type, quality) => new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Say('That’s too big for this phone. Try a smaller size.')), type, quality));

let webp;
/** Safari can open WebP but not save it. */
export const canSaveWebp = () => webp ??= encode(canvas(1, 1), 'image/webp').then(b => b.type === 'image/webp', () => false);

/** The largest size this phone can draw, keeping the shape. */
export function within(w, h) {
  const k = Math.min(1, Math.sqrt(MOST_PIXELS / (w * h)));
  return [Math.floor(w * k), Math.floor(h * k)];
}

/**
 * The best JPG that fits under a limit. Lowers quality first, then the size in pixels if that's allowed.
 * Aims as close to the limit as it can, since some forms also set a smallest size.
 */
export async function under(limit, photo, w, h, { fixed = false } = {}) {
  let scale = 1;
  const base = draw(photo.img, [0, 0, photo.w, photo.h], w, h, '#fff'); // reading a big photo is the slow part, so it's done once
  try { for (let round = 0; round < 14; round++) {
    const c = round ? draw(base, [0, 0, base.width, base.height], w * scale, h * scale) : base;
    try {
      const low = await encode(c, 'image/jpeg', fixed ? .05 : .5);
      if (low.size <= limit) {
        const top = await encode(c, 'image/jpeg', .95);
        if (top.size <= limit) return { blob: top, w: c.width, h: c.height, quality: .95 };
        let a = fixed ? .05 : .5, b = .95, best = low;
        for (let i = 0; i < 7; i++) {
          const mid = (a + b) / 2, t = await encode(c, 'image/jpeg', mid);
          if (t.size <= limit) { a = mid; best = t; } else b = mid;
        }
        return { blob: best, w: c.width, h: c.height, quality: a };
      }
      if (fixed) break;
      scale *= clamp(Math.sqrt(limit / low.size) * .98, .25, .93);
      if (w * scale < 8 || h * scale < 8) break;
    } finally { if (c !== base) letGo(c); }
  } } finally { letGo(base); }
  throw new Say(fixed ? `A photo of ${w} × ${h} pixels can’t be made that small. Raise the KB limit or lower the size in pixels.` : 'A photo can’t be made that small. Raise the KB limit.');
}

/** Reads what matters from a JPG, and gives back a copy without location and camera details. */
export function jpegFacts(bytes) {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), keep = [bytes.subarray(0, 2)];
  let at = 2, turned = false, colours = 0, profile = '', exact = true;
  while (at + 4 <= bytes.length) {
    if (bytes[at] !== 0xff) return null;
    const mark = bytes[at + 1];
    if (mark === 0xff) { at++; continue; }
    if (mark === 0xda) { keep.push(bytes.subarray(at)); return { turned, colours, profile, exact, bytes: join(keep) }; }
    const end = at + 2 + view.getUint16(at + 2), part = bytes.subarray(at, end);
    const text = String.fromCharCode(...part.subarray(4, 4 + Math.min(1200, part.length - 4)));
    let drop = mark === 0xed || mark === 0xfe;
    if (mark === 0xe1) { drop = true; if (text.startsWith('Exif')) turned = orientation(part) !== 1; }
    if (mark === 0xe2 && text.startsWith('ICC_PROFILE')) profile = /s\0?R\0?G\0?B/.test(text) ? 'srgb' : 'other';
    if (mark === 0xe2 && text.startsWith('MPF')) drop = true; // points at extra pictures after the main one
    if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark)) { colours = part[9]; exact = mark !== 0xc3 && part[4] === 8; }
    if (!drop) keep.push(part);
    at = end;
  }
  return null;
}

function orientation(part) {
  try {
    const v = new DataView(part.buffer, part.byteOffset + 10, part.length - 10), little = v.getUint16(0) === 0x4949;
    const start = v.getUint32(4, little), n = v.getUint16(start, little);
    for (let i = 0; i < n; i++) if (v.getUint16(start + 2 + i * 12, little) === 0x112) return v.getUint16(start + 10 + i * 12, little);
  } catch { /* no usable details */ }
  return 1;
}

const join = parts => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };

/** Whether any part of a picture is see-through, checked on a small copy. */
export function seeThrough(photo) {
  const k = Math.min(1, 200 / Math.max(photo.w, photo.h)), c = draw(photo.img, [0, 0, photo.w, photo.h], photo.w * k, photo.h * k);
  const px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  letGo(c);
  for (let i = 3; i < px.length; i += 4) if (px[i] < 250) return true;
  return false;
}

export async function thumb(item, side = 240) {
  const photo = await open(item);
  try {
    const k = Math.min(1, side / Math.min(photo.w, photo.h)), c = draw(photo.img, [0, 0, photo.w, photo.h], photo.w * k, photo.h * k, '#fff');
    item.w = photo.w; item.h = photo.h;
    const blob = await encode(c, 'image/jpeg', .8);
    letGo(c);
    return URL.createObjectURL(blob);
  } finally { photo.close(); }
}
