// More PDF work: making them smaller, passwords, and taking out text and pictures.
import { Say, breathe, size } from './ui.js';
import * as images from './images.js';
import { writing, edit, fresh, finish, view, render, close, merge } from './pdfs.js';
import { bounds } from './formrules.js';
import { wrap } from './files.js';

const asItem = (blob, name = 'part.pdf') => ({ file: blob, name });

/** Every picture stored in a PDF, with the longest side of the largest page that shows it, in points. */
async function stored(doc) {
  const { PDFName, PDFDict, PDFArray, PDFRawStream, PDFNumber, PDFRef } = await writing(), N = PDFName.of, look = x => x === undefined ? undefined : doc.context.lookup(x);
  const shown = new Map(), helpers = new Set(), num = (d, k) => { const v = look(d.get(N(k))); return v instanceof PDFNumber ? v.asNumber() : 0; };
  let most = 0;
  const walk = (resources, side, seen) => {
    const things = resources instanceof PDFDict && look(resources.get(N('XObject')));
    if (!(things instanceof PDFDict)) return;
    for (const [, ref] of things.entries()) {
      const x = look(ref);
      if (!(ref instanceof PDFRef) || !(x instanceof PDFRawStream)) continue;
      const kind = look(x.dict.get(N('Subtype')))?.toString();
      if (kind === '/Image') shown.set(ref.toString(), Math.max(shown.get(ref.toString()) || 0, side));
      else if (kind === '/Form' && !seen.has(ref.toString())) walk(look(x.dict.get(N('Resources'))), side, new Set(seen).add(ref.toString()));
    }
  };
  for (const page of doc.getPages()) {
    const s = page.getSize(), side = Math.max(s.width, s.height);
    most = Math.max(most, side);
    walk(look(page.node.getInheritableAttribute(N('Resources'))), side, new Set());
  }
  const list = [];
  for (const [ref, x] of doc.context.enumerateIndirectObjects()) {
    if (!(x instanceof PDFRawStream) || look(x.dict.get(N('Subtype')))?.toString() !== '/Image') continue;
    for (const k of ['SMask', 'Mask']) { const m = x.dict.get(N(k)); if (m instanceof PDFRef) helpers.add(m.toString()); }
    const f = look(x.dict.get(N('Filter'))), filters = f instanceof PDFArray ? f.asArray().map(v => look(v).toString()) : f ? [f.toString()] : [];
    const soft = look(x.dict.get(N('SMask')));
    list.push({
      ref, x, w: num(x.dict, 'Width'), h: num(x.dict, 'Height'), bits: num(x.dict, 'BitsPerComponent') || (filters.at(-1) === '/JPXDecode' ? 8 : 1), filters, bytes: x.contents.length,
      stencil: look(x.dict.get(N('ImageMask')))?.toString() === 'true', keyed: look(x.dict.get(N('Mask'))) instanceof PDFArray, soft: Boolean(soft), matte: Boolean(soft?.dict?.get(N('Matte'))),
      side: shown.get(ref.toString()) || most,
    });
  }
  return list.filter(p => !helpers.has(p.ref.toString()) && !p.stencil && p.w && p.h);
}

/** Draws stored pictures, whatever their format, by putting each on a page of its own and showing that. */
async function drawn(doc, list, sizeOf, use) {
  const lib = await writing(), { PDFName, PDFRawStream, PDFObjectCopier } = lib, N = PDFName.of;
  for (let i = 0; i < list.length;) {
    const some = [];
    let pixels = 0;
    while (i < list.length && some.length < 8 && (!some.length || pixels < 12e6)) { some.push(list[i]); pixels += list[i].w * list[i].h; i++; }
    const part = await fresh(), copier = PDFObjectCopier.for(doc.context, part.context);
    for (const p of some) {
      const dict = p.x.dict.clone(doc.context);
      for (const k of ['SMask', 'Mask', 'Metadata', 'OC', 'Alternates']) dict.delete(N(k));
      const [w, h] = sizeOf(p), page = part.addPage([w, h]), name = page.node.newXObject('P', part.context.register(copier.copy(PDFRawStream.of(dict, p.x.contents))));
      page.pushOperators(lib.pushGraphicsState(), lib.concatTransformationMatrix(w, 0, 0, h, 0, 0), lib.drawObject(name), lib.popGraphicsState());
    }
    const item = asItem(await finish(part));
    try {
      for (const [k, p] of some.entries()) { const c = await render(item, k, { scale: 1 }); try { await use(p, c); } finally { images.letGo(c); } }
    } finally { close(item); }
    await breathe();
  }
}

/** Drops everything nothing points to any more, and packs streams that were left loose. */
async function tidy(doc) {
  const { PDFRef, PDFDict, PDFArray, PDFStream, PDFRawStream, PDFName } = await writing(), seen = new Set(), t = doc.context.trailerInfo, todo = [t.Root, t.Info, t.ID];
  while (todo.length) {
    const x = todo.pop();
    if (x instanceof PDFRef) { const k = x.toString(); if (!seen.has(k)) { seen.add(k); todo.push(doc.context.lookup(x)); } } else if (x instanceof PDFDict) todo.push(...x.values());
    else if (x instanceof PDFArray) todo.push(...x.asArray());
    else if (x instanceof PDFStream) todo.push(x.dict);
  }
  for (const [ref, x] of doc.context.enumerateIndirectObjects()) {
    if (!seen.has(ref.toString())) doc.context.delete(ref);
    else if (x instanceof PDFRawStream && !x.dict.get(PDFName.of('Filter')) && x.contents.length > 200) {
      const packed = doc.context.flateStream(x.contents);
      for (const [k, v] of x.dict.entries()) if (!['/Length', '/Filter', '/DecodeParms'].includes(k.toString())) packed.dict.set(k, v);
      doc.context.assign(ref, packed);
    }
  }
}

const target = (p, dpi) => { const k = Math.min(1, p.side / 72 * dpi / Math.max(p.w, p.h)); return [Math.max(1, Math.round(p.w * k)), Math.max(1, Math.round(p.h * k))]; };
const worth = p => p.bits >= 8 && !p.keyed && !p.matte && p.bytes > 6000;

async function shrink(item, dpi, quality, progress) {
  const doc = await edit(item), { PDFName, PDFRawStream } = await writing(), N = PDFName.of;
  await tidy(doc);
  const list = (await stored(doc)).filter(worth);
  let n = 0;
  await drawn(doc, list, p => target(p, dpi), async (p, c) => {
    progress(n++ / list.length);
    const bytes = new Uint8Array(await (await images.encode(c, 'image/jpeg', quality)).arrayBuffer());
    if (bytes.length > p.bytes * .92) return; // it was packed better already
    const dict = p.x.dict.clone(doc.context);
    for (const k of ['DecodeParms', 'Decode', 'Length', 'Intent']) dict.delete(N(k));
    for (const [k, v] of Object.entries({ Filter: N('DCTDecode'), ColorSpace: N('DeviceRGB'), BitsPerComponent: 8, Width: c.width, Height: c.height })) dict.set(N(k), typeof v === 'number' ? doc.context.obj(v) : v);
    doc.context.assign(p.ref, PDFRawStream.of(dict, bytes));
  });
  await tidy(doc); // colour profiles nothing uses now
  return finish(doc);
}

/** The last resort for a hard limit: every page becomes one picture. */
async function flatten(item, limit, progress) {
  const count = (await view(item)).numPages, room = limit - 900 - count * 260;
  let least = Infinity;
  for (const [dpi, quality] of [[150, .6], [120, .5], [96, .45], [80, .4], [66, .32], [54, .25]]) {
    const out = await fresh();
    let total = 0, full = true;
    for (let i = 0; i < count; i++) {
      progress(i / count);
      const c = await render(item, i, { scale: dpi / 72 }), bytes = new Uint8Array(await (await images.encode(c, 'image/jpeg', quality)).arrayBuffer()), w = c.width / dpi * 72, h = c.height / dpi * 72;
      images.letGo(c);
      total += bytes.length;
      if (total > room * 1.02 && total / (i + 1) * count > room * 1.15) { full = false; least = Math.min(least, total / (i + 1) * count); break; }
      out.addPage([w, h]).drawImage(await out.embedJpg(bytes), { x: 0, y: 0, width: w, height: h });
    }
    if (!full) continue;
    const blob = await finish(out);
    if (blob.size <= limit) return blob;
    least = Math.min(least, blob.size);
  }
  throw new Say(`This PDF can’t get that small and stay readable. About ${size(Math.ceil(least / 10000) * 10000)} is the least. Raise the limit, or split it first.`);
}

export async function compress(item, { mode, limit }, progress) {
  const was = item.file.size, open = !item.password;
  await view(item);
  if (mode !== 'limit') {
    const blob = await shrink(item, ...(mode === 'strong' ? [96, .5] : [150, .72]), p => progress(p, `Shrinking ${item.name}`));
    if (blob.size > was * .97) throw new Say(`${item.name} is already about as small as it can be${mode === 'strong' ? '. To go further, choose “Under a set size”' : ''}.`);
    return { blob, was };
  }
  if (was <= limit && open) return { blob: item.file.slice(0, was, 'application/pdf'), was, note: 'Already small enough, so nothing was changed.' };
  const doc = await edit(item), all = await stored(doc), list = all.filter(worth), rest = Math.max(0, was - list.reduce((n, p) => n + p.bytes, 0));
  // Start from the best quality that has a chance, so a big PDF isn't worked through six times.
  const steps = [[200, .8, .2], [150, .7, .14], [120, .6, .11], [100, .5, .09], [80, .42, .075], [65, .35, .065]];
  if (rest * .75 < limit) {
    const guess = ([dpi, , bytes]) => list.reduce((n, p) => { const [w, h] = target(p, dpi); return n + Math.min(p.bytes, w * h * bytes); }, rest * .8);
    let first = steps.findIndex(s => guess(s) <= limit * 1.25);
    if (first < 0) first = steps.length - 1;
    for (const [dpi, quality] of steps.slice(first)) {
      const blob = await shrink(item, dpi, quality, p => progress(p, 'Shrinking the pictures inside'));
      if (blob.size <= limit) return { blob, was, note: list.length && dpi < 100 ? 'That’s a tight limit for this PDF, so look it over: the pictures may be rough.' : '' };
    }
  }
  return { blob: await flatten(item, limit, p => progress(p, 'Making the pages smaller')), was, note: 'To fit the limit, its pages are now pictures, so the text can’t be selected. Look them over, as they may be rough.' };
}

/** Adds an unused part to a PDF so it reaches a form's smallest size. Its pages stay the same. */
export async function fill(item, least) {
  const doc = await edit(item), { PDFRawStream } = await writing();
  doc.context.register(PDFRawStream.of(doc.context.obj({}), new Uint8Array(Math.max(1, Math.ceil(least - item.file.size + 200))).fill(32)));
  let blob = await finish(doc);
  if (blob.size < least) { doc.context.register(PDFRawStream.of(doc.context.obj({}), new Uint8Array(Math.ceil(least - blob.size + 100)).fill(32))); blob = await finish(doc); }
  return blob;
}

/** One PDF from a mix of PDFs and photos, between a form's smallest and largest size. */
export async function document(rule, files, progress) {
  let item = files[0], made = null, note = '';
  if (files.length > 1 || item.kind !== 'pdf') item = made = wrap(new File([await merge(files, (part, text) => progress(text))], `${rule.name}.pdf`, { type: 'application/pdf' }));
  try {
    const pages = (await view(item)).numPages, [least, most] = bounds(rule, pages);
    let blob = item.file;
    if (most < Infinity) ({ blob, note } = await compress(item, { mode: 'limit', limit: most }, (part, text) => progress(text))); else if (item.password) blob = await finish(await edit(item));
    if (/nothing was changed/.test(note)) note = '';
    if (blob.size < least) {
      const small = wrap(new File([blob], `${rule.name}.pdf`, { type: 'application/pdf' }));
      try { blob = await fill(small, least); } finally { close(small); }
      note = `Filled out to reach ${rule.min} KB. Its pages aren’t affected.`;
    }
    return { blob, pages, note };
  } finally { if (made) close(made); }
}

/** A small picture of a PDF's first page. */
export async function face(blob) {
  const item = asItem(blob);
  try { const c = await render(item, 0, { width: 160 }), b = await images.encode(c, 'image/jpeg', .8); images.letGo(c); return URL.createObjectURL(b); } finally { close(item); }
}

// ------------------------------------------------------------ passwords

export async function protect(item, password, progress) {
  progress(0, `Locking ${item.name}`);
  const doc = await edit(item), { PDFHeader } = await writing();
  await tidy(doc);
  doc.context.header = PDFHeader.forVersion(1, 7);
  doc.encrypt({ userPassword: password, ownerPassword: password, permissions: { printing: 'highResolution', modifying: true, copying: true, annotating: true, fillingForms: true, contentAccessibility: true, documentAssembly: true } });
  return finish(doc);
}

export async function unlock(item, progress) {
  progress(0, `Unlocking ${item.name}`);
  const { PDFDocument } = await writing();
  await view(item);
  const locked = await PDFDocument.load(await item.file.arrayBuffer(), { updateMetadata: false }).then(() => false, e => /encrypt/i.test(e?.message || ''));
  if (!locked) throw new Say(`${item.name} doesn’t have a password.`);
  return finish(await edit(item));
}

// ------------------------------------------------------------ taking things out

export async function pageText(item, index) {
  const page = await (await view(item)).getPage(index + 1), { items } = await page.getTextContent();
  let out = '';
  for (const i of items) { out += i.str ?? ''; if (i.hasEOL) out += '\n'; }
  page.cleanup();
  return out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

export async function text(item, progress) {
  const count = (await view(item)).numPages, pages = [];
  for (let i = 0; i < count; i++) { progress(i / count, count > 1 ? `Page ${i + 1} of ${count}` : 'Reading the text'); pages.push(await pageText(item, i)); }
  const all = pages.join('\n\n').trim();
  if (!all) throw new Say(`${item.name} has no text inside, only pictures of it. Use “Read text from scans” instead.`);
  return all;
}

export async function pictures(item, progress) {
  progress(0, 'Looking for pictures');
  const doc = await edit(item);
  await tidy(doc);
  const list = (await stored(doc)).filter(p => p.w >= 24 && p.h >= 24), made = new Map(), redraw = [];
  if (!list.length) throw new Say(`${item.name} has no pictures inside. To save whole pages as pictures, use “PDF to JPG”.`);
  for (const p of list) {
    const facts = p.filters.length === 1 && p.filters[0] === '/DCTDecode' && !p.soft && !p.keyed && images.jpegFacts(p.x.contents);
    if (facts && [1, 3].includes(facts.colours)) made.set(p, { blob: new Blob([facts.bytes], { type: 'image/jpeg' }), w: p.w, h: p.h, ext: 'jpg' }); else redraw.push(p);
  }
  let n = 0;
  const [most] = [images.MOST_PIXELS];
  await drawn(doc, redraw, p => { const k = Math.min(1, Math.sqrt(most / (p.w * p.h))); return [Math.round(p.w * k), Math.round(p.h * k)]; }, async (p, c) => {
    progress(n++ / redraw.length, `Picture ${n} of ${redraw.length}`);
    made.set(p, { blob: await images.encode(c, 'image/png'), w: c.width, h: c.height, ext: 'png' });
  });
  return list.map(p => made.get(p)).filter(Boolean);
}
