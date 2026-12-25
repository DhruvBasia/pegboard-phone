// PDF work. pdf-lib writes PDFs, pdf.js draws them. Both load on first use so the app opens quickly.
import { Say, h, sheet, breathe } from './ui.js';
import * as images from './images.js';

const here = path => new URL(`../vendor/${path}`, import.meta.url).href;
let maker, viewer;
export const writing = () => maker ??= import('../vendor/pdf-lib.js');
const drawing = () => viewer ??= import('../vendor/pdfjs/pdf.min.mjs').then(m => { m.GlobalWorkerOptions.workerSrc = here('pdfjs/pdf.worker.min.mjs'); return m; });

const bad = name => new Say(`${name} couldn’t be opened. It may be damaged, or not really a PDF.`);

function askPassword(name, wrong) {
  return sheet('This PDF has a password', close => {
    const input = h('input', { type: 'password', autocomplete: 'off', 'aria-label': 'Password' });
    return h('form', { cls: 'stack', onsubmit: e => { e.preventDefault(); if (input.value) close(input.value); } },
      h('p', {}, wrong ? 'That password didn’t work. Try again.' : `Type the password for ${name}. The file you make won’t have one.`),
      input, h('button', { cls: 'go big' }, 'Open it'));
  });
}

/** The PDF ready for drawing, asking for its password if it has one. */
export function view(item) {
  return item.view ??= (async () => {
    const lib = await drawing();
    for (let wrong = false; ;) {
      const task = lib.getDocument({
        data: new Uint8Array(await item.file.arrayBuffer()), password: item.password,
        cMapUrl: here('pdfjs/cmaps/'), standardFontDataUrl: here('pdfjs/standard_fonts/'), wasmUrl: here('pdfjs/wasm/'), iccUrl: here('pdfjs/iccs/'),
        canvasMaxAreaInBytes: images.MOST_PIXELS * 4,
      });
      try { const doc = await task.promise; item.pages = doc.numPages; return doc; } catch (e) {
        task.destroy();
        if (e?.name !== 'PasswordException') { console.error(e); throw bad(item.name); }
        const word = await askPassword(item.name, wrong);
        if (!word) throw new Say(`${item.name} needs its password.`);
        item.password = word;
        wrong = true;
      }
    }
  })().catch(e => { item.view = null; throw e; });
}

export function close(item) {
  item.view?.then(d => d.loadingTask.destroy()).catch(() => {});
  item.thumbs?.forEach(u => u && URL.revokeObjectURL(u));
  if (item.thumb) URL.revokeObjectURL(item.thumb);
  item.view = item.thumbs = item.thumb = null;
}

/** The PDF ready for changing. */
export async function edit(item) {
  const { PDFDocument } = await writing();
  await view(item); // checks the password, and that it opens at all
  let doc;
  try { doc = await PDFDocument.load(await item.file.arrayBuffer(), { password: item.password ?? '', updateMetadata: false }); doc.getPages(); } catch (e) {
    console.error(e);
    throw new Say(`${item.name} can be read but not changed. It may be damaged or use an unusual kind of protection.`);
  }
  return doc;
}

export async function fresh() {
  const { PDFDocument } = await writing();
  const doc = await PDFDocument.create();
  doc.setProducer('Pegboard');
  doc.setCreator('Pegboard');
  return doc;
}

export const finish = async doc => new Blob([await doc.save({ updateFieldAppearances: false, addDefaultPage: false })], { type: 'application/pdf' });

/** Draws a page onto a canvas `width` pixels wide, or at a `scale`. */
export async function render(item, index, { width, scale, turn = 0 }) {
  const doc = await view(item), page = await doc.getPage(index + 1);
  const plain = page.getViewport({ scale: 1, rotation: (page.rotate + turn) % 360 });
  let k = scale || width / plain.width;
  k *= Math.min(1, Math.sqrt(images.MOST_PIXELS / (plain.width * plain.height * k * k)));
  const port = page.getViewport({ scale: k, rotation: (page.rotate + turn) % 360 }), c = images.canvas(Math.floor(port.width), Math.floor(port.height));
  await page.render({ canvas: c, viewport: port, background: '#fff' }).promise;
  page.cleanup();
  return c;
}

let line = Promise.resolve();
/** A small picture of a page. One at a time, so a long PDF doesn't swamp the phone. */
export function thumb(item, index) {
  item.thumbs ??= [];
  if (item.thumbs[index]) return Promise.resolve(item.thumbs[index]);
  const mine = line.then(async () => {
    if (item.gone) return '';
    const c = await render(item, index, { width: 240 }), blob = await images.encode(c, 'image/jpeg', .8);
    images.letGo(c);
    return (item.thumbs ??= [])[index] = URL.createObjectURL(blob);
  });
  line = mine.catch(() => {});
  return mine;
}

export async function shape(item, index) {
  const page = await (await view(item)).getPage(index + 1), v = page.getViewport({ scale: 1 });
  return { w: v.width, h: v.height };
}

// ------------------------------------------------------------ moving pages between PDFs

const look = (doc, x) => x === undefined ? undefined : doc.context.lookup(x);

/** Where a link inside the PDF leads: the page's place and the rest of the target. */
function targets(lib, doc) {
  const { PDFName, PDFArray, PDFDict, PDFString, PDFHexString } = lib;
  const places = new Map(doc.getPages().map((p, i) => [p.ref.toString(), i])), named = new Map();
  const key = x => x instanceof PDFName ? x.decodeText() : x instanceof PDFString || x instanceof PDFHexString ? x.asString() : null;
  const walk = (node, depth) => {
    if (!(node instanceof PDFDict) || depth > 30) return;
    const names = look(doc, node.get(PDFName.of('Names'))), kids = look(doc, node.get(PDFName.of('Kids')));
    if (names instanceof PDFArray) for (let i = 0; i + 1 < names.size(); i += 2) named.set(key(names.lookup(i)), names.get(i + 1));
    if (kids instanceof PDFArray) for (let i = 0; i < kids.size(); i++) walk(kids.lookup(i), depth + 1);
  };
  const names = look(doc, doc.catalog.get(PDFName.of('Names'))), old = look(doc, doc.catalog.get(PDFName.of('Dests')));
  if (names instanceof PDFDict) walk(look(doc, names.get(PDFName.of('Dests'))), 0);
  if (old instanceof PDFDict) for (const [k, v] of old.entries()) named.set(k.decodeText(), v);
  return dest => {
    let d = look(doc, dest);
    if (key(d) !== null && d !== undefined) d = look(doc, named.get(key(d)));
    if (d instanceof PDFDict) d = look(doc, d.get(PDFName.of('D')));
    if (!(d instanceof PDFArray) || !d.size()) return null;
    const page = places.get(d.get(0).toString());
    return page === undefined ? null : { page, rest: d.asArray().slice(1).map(x => look(doc, x)) };
  };
}

/** Prints a form field's current look onto the page, since fields don't survive being moved to another PDF. */
function printField(lib, doc, page, note) {
  const { PDFName, PDFDict, PDFArray, PDFNumber, PDFRawStream, PDFStream } = lib, N = PDFName.of;
  const flags = look(doc, note.get(N('F')));
  if (flags instanceof PDFNumber && flags.asNumber() & 2) return; // hidden
  const looks = look(doc, note.get(N('AP')));
  let ref = looks instanceof PDFDict ? looks.get(N('N')) : null, art = ref && look(doc, ref);
  if (art instanceof PDFDict && !(art instanceof PDFStream)) {
    const state = look(doc, note.get(N('AS')));
    ref = state ? art.get(state) : null;
    art = ref && look(doc, ref);
  }
  if (!(art instanceof PDFRawStream || art instanceof PDFStream) || !art.dict) return;
  const nums = (x, d) => x instanceof PDFArray && x.size() === d.length ? x.asArray().map(v => look(doc, v).asNumber()) : d;
  const box = nums(look(doc, art.dict.get(N('BBox'))), [0, 0, 0, 0]), m = nums(look(doc, art.dict.get(N('Matrix'))), [1, 0, 0, 1, 0, 0]);
  const r = nums(look(doc, note.get(N('Rect'))), [0, 0, 0, 0]);
  const xs = [], ys = [];
  for (const x of [box[0], box[2]]) for (const y of [box[1], box[3]]) { xs.push(m[0] * x + m[2] * y + m[4]); ys.push(m[1] * x + m[3] * y + m[5]); }
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  if (x1 - x0 < .01 || y1 - y0 < .01) return;
  const left = Math.min(r[0], r[2]), low = Math.min(r[1], r[3]), sx = Math.abs(r[2] - r[0]) / (x1 - x0), sy = Math.abs(r[3] - r[1]) / (y1 - y0);
  if (!ref.objectNumber) ref = doc.context.register(art);
  art.dict.set(N('Type'), N('XObject'));
  art.dict.set(N('Subtype'), N('Form'));
  const name = page.node.newXObject('Field', ref);
  page.pushOperators(lib.pushGraphicsState(), lib.concatTransformationMatrix(sx, 0, 0, sy, left - x0 * sx, low - y0 * sy), lib.drawObject(name), lib.popGraphicsState());
}

/** Gets pages ready to leave their PDF, and lists the links between them. Changes the original, so do it once. */
async function loosen(doc, order) {
  const lib = await writing(), { PDFName, PDFArray, PDFDict } = lib, N = PDFName.of;
  const pages = doc.getPages(), find = targets(lib, doc), links = [];
  for (const i of new Set(order)) {
    const page = pages[i], notes = look(doc, page.node.get(N('Annots')));
    page.node.delete(N('B'));
    page.node.delete(N('StructParents'));
    page.node.delete(N('AA'));
    if (!(notes instanceof PDFArray)) continue;
    const keep = [];
    for (const ref of notes.asArray()) {
      const note = look(doc, ref);
      if (!(note instanceof PDFDict)) continue;
      const kind = look(doc, note.get(N('Subtype')))?.toString();
      if (kind === '/Widget') { try { printField(lib, doc, page, note); } catch (e) { console.warn(e); } continue; }
      note.delete(N('P'));
      note.delete(N('AA'));
      const act = look(doc, note.get(N('A')));
      const go = act instanceof PDFDict && look(doc, act.get(N('S')))?.toString() === '/GoTo';
      const dest = note.get(N('Dest')) ?? (go ? act.get(N('D')) : undefined);
      if (kind === '/Link' && dest !== undefined) {
        const to = find(dest), rect = look(doc, note.get(N('Rect')));
        if (to && rect instanceof PDFArray) links.push({ from: i, to: to.page, rest: to.rest, rect: rect.asArray().map(v => look(doc, v).asNumber()) });
        continue;
      }
      keep.push(ref);
    }
    page.node.set(N('Annots'), doc.context.obj(keep));
  }
  return links;
}

/**
 * Copies loosened pages into another PDF. Only what those pages show goes along, so a page that was left out can't be
 * recovered from the new file. Links between copied pages keep working.
 */
async function copyInto(out, doc, order, links) {
  const N = (await writing()).PDFName.of;
  const copies = await out.copyPages(doc, order), first = new Map();
  copies.forEach((p, k) => { out.addPage(p); if (!first.has(order[k])) first.set(order[k], p); });
  copies.forEach((p, k) => {
    for (const l of links) {
      const to = first.get(l.to);
      if (l.from !== order[k] || !to) continue;
      const note = out.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: l.rect, Border: [0, 0, 0] });
      note.set(N('Dest'), out.context.obj([to.ref, ...(l.rest.length ? l.rest.map(x => x ?? null) : [N('Fit')])]));
      p.node.addAnnot(out.context.register(note));
    }
  });
  return copies;
}

/** Page numbers typed as "1-3, 5", as places counted from 0. */
export function parsePages(text, count) {
  const all = [];
  if (!text.trim()) return [...Array(count).keys()];
  for (const part of text.split(/[,;\s]+/).filter(Boolean)) {
    const m = /^(\d+)(?:[-–](\d+)?)?$/.exec(part);
    if (!m) throw new Say(`“${part}” isn’t a page number. Type pages like 1-3, 5.`);
    const a = Number(m[1]), b = m[2] ? Number(m[2]) : /[-–]$/.test(part) ? count : a;
    if (a < 1 || b < 1 || a > count || b > count) throw new Say(`This PDF has ${count} page${count === 1 ? '' : 's'}, so “${part}” won’t work.`);
    for (let i = a; a <= b ? i <= b : i >= b; a <= b ? i++ : i--) all.push(i - 1);
  }
  return all;
}

const PAPERS = { a4: [595.28, 841.89], letter: [612, 792] };
const MARGINS = { none: 0, small: 28, large: 57 };

async function addPhoto(out, item, { paper, margin }) {
  const photo = await images.open(item);
  try {
    let art, bytes = new Uint8Array(await item.file.arrayBuffer());
    const facts = images.jpegFacts(bytes);
    // An ordinary JPG goes in untouched, so it loses nothing. Anything else is redrawn first.
    if (facts && !facts.turned && facts.colours === 3 && facts.exact && facts.profile !== 'other') try { art = await out.embedJpg(facts.bytes); } catch { /* redraw it */ }
    if (!art) {
      const [w, h2] = images.within(photo.w, photo.h), c = images.draw(photo.img, [0, 0, photo.w, photo.h], w, h2, '#fff');
      const crisp = /png|gif|bmp/.test(item.file.type) && w * h2 < 4e6;
      const blob = await images.encode(c, crisp ? 'image/png' : 'image/jpeg', .93);
      images.letGo(c);
      bytes = new Uint8Array(await blob.arrayBuffer());
      art = crisp ? await out.embedPng(bytes) : await out.embedJpg(bytes);
    }
    const edge = MARGINS[margin] || 0, wide = photo.w > photo.h;
    let size = PAPERS[paper];
    if (size) { if (wide) size = [size[1], size[0]]; } else {
      const k = Math.min(.75, 14000 / Math.max(photo.w, photo.h)); // 96 dots an inch, inside the PDF size limit
      size = [Math.max(3, photo.w * k) + edge * 2, Math.max(3, photo.h * k) + edge * 2];
    }
    const k = Math.min((size[0] - edge * 2) / photo.w, (size[1] - edge * 2) / photo.h), w = photo.w * k, h2 = photo.h * k;
    out.addPage(size).drawImage(art, { x: (size[0] - w) / 2, y: (size[1] - h2) / 2, width: w, height: h2 });
  } finally { photo.close(); }
}

export async function merge(items, progress) {
  const out = await fresh();
  for (const [i, item] of items.entries()) {
    progress(i / items.length, `Adding ${item.name}`);
    if (item.kind === 'pdf') { const doc = await edit(item); const all = doc.getPageIndices(); await copyInto(out, doc, all, await loosen(doc, all)); } else await addPhoto(out, item, { paper: 'a4', margin: 'small' });
    await breathe();
  }
  progress(1, 'Saving');
  return finish(out);
}

export async function fromPhotos(items, options, progress) {
  const out = await fresh();
  for (const [i, item] of items.entries()) { progress(i / items.length, `Adding photo ${i + 1} of ${items.length}`); await addPhoto(out, item, options); await breathe(); }
  progress(1, 'Saving');
  return finish(out);
}

/** One new PDF for each list of pages. */
export async function pick(item, lists, progress) {
  const made = [], doc = await edit(item), links = await loosen(doc, lists.flat());
  for (const [i, order] of lists.entries()) {
    progress(i / lists.length, lists.length > 1 ? `Making file ${i + 1} of ${lists.length}` : 'Making the PDF');
    const out = await fresh();
    await copyInto(out, doc, order, links);
    made.push(await finish(out));
    await breathe();
  }
  return made;
}

/** Saves pages in a new order. `pages` is [{ index, turn }]. */
export async function arrange(item, pages, progress) {
  progress(0, 'Making the PDF');
  const { PDFName, PDFNumber, degrees } = await writing(), N = PDFName.of;
  let doc = await edit(item);
  const all = doc.getPages();
  if (pages.length === all.length) {
    // Nothing was taken out, so bookmarks and forms can stay exactly as they are.
    for (const p of all) for (const key of ['Resources', 'MediaBox', 'CropBox', 'Rotate']) {
      const v = p.node.get(N(key)) ?? p.node.getInheritableAttribute(N(key));
      if (v !== undefined) p.node.set(N(key), v);
    }
    const root = doc.catalog.get(N('Pages')), tree = doc.context.lookup(root);
    for (const { index, turn } of pages) { all[index].node.set(N('Parent'), root); if (turn) all[index].setRotation(degrees((all[index].getRotation().angle + turn + 360) % 360)); }
    tree.set(N('Kids'), doc.context.obj(pages.map(p => all[p.index].ref)));
    tree.set(N('Count'), PDFNumber.of(pages.length));
    for (const key of ['Resources', 'MediaBox', 'CropBox', 'Rotate']) tree.delete(N(key));
    return finish(doc);
  }
  const order = pages.map(p => p.index), out = await fresh(), copies = await copyInto(out, doc, order, await loosen(doc, order));
  copies.forEach((p, i) => { if (pages[i].turn) p.setRotation(degrees((p.getRotation().angle + pages[i].turn + 360) % 360)); });
  return finish(out);
}

// ------------------------------------------------------------ adding things to pages

/** Works in the page as it's seen: turned upright, measured from its top left corner. */
function seen(page) {
  const box = page.getCropBox(), turn = ((Math.round(page.getRotation().angle / 90) * 90) % 360 + 360) % 360, side = turn % 180 !== 0;
  const w = side ? box.height : box.width, h2 = side ? box.width : box.height;
  const at = (x, y) => turn === 90 ? [box.x + y, box.y + x] : turn === 180 ? [box.x + box.width - x, box.y + y]
    : turn === 270 ? [box.x + box.width - y, box.y + box.height - x] : [box.x + x, box.y + box.height - y];
  return { w, h: h2, turn, at };
}

/** Puts a picture on a page with its middle at (cx, cy), leaning `lean` degrees to the left. */
function stamp(lib, page, art, cx, cy, w, h2, lean = 0, opacity = 1) {
  const s = seen(page), angle = (s.turn + lean) * Math.PI / 180, [x, y] = s.at(cx, cy);
  page[art instanceof lib.PDFEmbeddedPage ? 'drawPage' : 'drawImage'](art, {
    x: x - (w / 2 * Math.cos(angle) - h2 / 2 * Math.sin(angle)), y: y - (w / 2 * Math.sin(angle) + h2 / 2 * Math.cos(angle)),
    width: w, height: h2, rotate: lib.degrees(s.turn + lean), opacity,
  });
}

/** Words drawn as a picture, so any language works and it looks the same everywhere. */
export async function words(text, { color = '#16181d', weight = 500, height = 160 } = {}) {
  const font = `${weight} ${height * .72}px Geist, system-ui, sans-serif`;
  await document.fonts.load(font, text).catch(() => {});
  let g = images.canvas(1, 1).getContext('2d');
  g.font = font;
  const wide = g.measureText(text).width, k = Math.min(1, 3800 / wide), c = images.canvas(Math.ceil((wide + height * .16) * k), height * k);
  g = c.getContext('2d');
  g.scale(k, k);
  g.font = font; g.fillStyle = color; g.textBaseline = 'middle';
  g.fillText(text, height * .08, height * .53);
  const blob = await images.encode(c, 'image/png'), ratio = c.width / c.height;
  images.letGo(c);
  return { blob, ratio };
}

const bytesOf = async blob => new Uint8Array(await blob.arrayBuffer());

/** `marks` is [{ page, blob, x, y, w, ratio }], all as parts of the page as it's seen. */
export async function sign(item, marks, progress) {
  progress(0, 'Making the PDF');
  const lib = await writing(), doc = await edit(item), arts = new Map();
  for (const m of marks) {
    if (!arts.has(m.blob)) arts.set(m.blob, await doc.embedPng(await bytesOf(m.blob)));
    const page = doc.getPage(m.page), s = seen(page), w = m.w * s.w, h2 = w / m.ratio;
    stamp(lib, page, arts.get(m.blob), m.x * s.w + w / 2, m.y * s.h + h2 / 2, w, h2);
  }
  return finish(doc);
}

export async function watermark(item, { text, angle, strength, color }, progress) {
  progress(0, `Marking ${item.name}`);
  const lib = await writing(), doc = await edit(item), mark = await words(text, { color, weight: 700, height: 220 }), art = await doc.embedPng(await bytesOf(mark.blob));
  for (const page of doc.getPages()) {
    const s = seen(page), lean = angle === 'diagonal' ? Math.atan2(s.h, s.w) : 0;
    // As large as fits, but never taller than a fifth of the page.
    const most = Math.min(s.w / (Math.cos(lean) + Math.sin(lean) / mark.ratio), s.h / (Math.sin(lean) + Math.cos(lean) / mark.ratio)) * .86;
    const h2 = Math.min(most / mark.ratio, s.h * .2);
    stamp(lib, page, art, s.w / 2, s.h / 2, h2 * mark.ratio, h2, lean * 180 / Math.PI, strength / 100);
  }
  return finish(doc);
}

export async function number(item, { position, style, first, pages }, progress) {
  progress(0, 'Adding numbers');
  const lib = await writing(), doc = await edit(item), font = await doc.embedFont(lib.StandardFonts.Helvetica);
  const chosen = [...new Set(parsePages(pages, doc.getPageCount()))].sort((a, b) => a - b), last = first + chosen.length - 1;
  for (const [i, index] of chosen.entries()) {
    const page = doc.getPage(index), s = seen(page), n = first + i, text = style === 'page' ? `Page ${n}` : style === 'of' ? `${n} of ${last}` : `${n}`;
    const big = Math.max(8, Math.min(s.w, s.h) / 54), wide = font.widthOfTextAtSize(text, big), edge = Math.min(s.w, s.h) * .055;
    const x = position.endsWith('left') ? edge : position.endsWith('right') ? s.w - edge - wide : (s.w - wide) / 2, y = position.startsWith('top') ? edge + big * .72 : s.h - edge;
    const [px, py] = s.at(x, y);
    page.drawText(text, { x: px, y: py, size: big, font, rotate: lib.degrees(s.turn), color: lib.rgb(.2, .22, .26) });
  }
  return finish(doc);
}

/** Lays text that can't be seen over pages, so a scan can be searched and copied from. */
export async function addText(item, layers) {
  const lib = await writing();
  let doc;
  if (item.kind === 'pdf') doc = await edit(item); else { doc = await fresh(); await addPhoto(doc, item, { paper: 'fit', margin: 'none' }); }
  for (const l of layers) {
    const [art] = await doc.embedPdf(l.bytes), page = doc.getPage(l.page), s = seen(page);
    stamp(lib, page, art, s.w / 2, s.h / 2, s.w, s.h);
  }
  return finish(doc);
}

export async function toPictures(item, { format, dpi, pages }, progress) {
  const doc = await view(item), chosen = [...new Set(parsePages(pages, doc.numPages))], made = [];
  for (const [i, index] of chosen.entries()) {
    progress(i / chosen.length, `Page ${i + 1} of ${chosen.length}`);
    const c = await render(item, index, { scale: Number(dpi) / 72 });
    made.push({ page: index + 1, blob: await images.encode(c, format === 'png' ? 'image/png' : 'image/jpeg', .92) });
    images.letGo(c);
  }
  return { made, count: doc.numPages };
}
