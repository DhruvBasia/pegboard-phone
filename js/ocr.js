// Reading text from scans and photos, with Tesseract. It downloads once, about 8 MB, and then stays on the phone.
import { Say, breathe } from './ui.js';
import * as images from './images.js';
import * as pdfs from './pdfs.js';
import { pageText } from './pdfmore.js';

const here = path => new URL(`../vendor/tesseract/${path}`, import.meta.url).href;
let kept = null, heard = () => {};

/** The reader for a language. Kept while the app is open, as starting it is the slow part. */
async function reader(lang) {
  if (kept?.lang === lang) return kept.worker;
  const old = kept;
  kept = null;
  await old?.worker.then(w => w.terminate()).catch(() => {});
  const start = (async () => {
    const { default: T } = await import('../vendor/tesseract/tesseract.js');
    const w = await T.createWorker(lang.split('+'), 1, {
      workerPath: here('worker.js'), corePath: here('core'), langPath: here('data').replace(/\/$/, ''), workerBlobURL: false, cacheMethod: 'none', // the service worker keeps the files
      logger: m => heard(m), errorHandler: e => console.warn(e),
    });
    await w.setParameters({ thresholding_method: '2', preserve_interword_spaces: '1' }); // copes with shadows on a photographed page
    return w;
  })();
  kept = { lang, worker: start };
  try { return await start; } catch (e) {
    console.error(e);
    kept = null;
    throw new Say('The text reader couldn’t be downloaded. It needs the internet the first time you use it. Check your connection and try again.');
  }
}

export async function read(items, { lang, output }, progress) {
  progress(0, 'Getting the text reader ready');
  heard = m => { if (/loading|initializ/.test(m.status)) progress(.02 + (m.progress || 0) * .05, 'Getting the text reader ready'); };
  const worker = await reader(lang), made = [];
  let seen = false;
  for (const [n, item] of items.entries()) {
    const count = item.kind === 'pdf' ? (await pdfs.view(item)).numPages : 1, texts = [], layers = [];
    for (let i = 0; i < count; i++) {
      const label = items.length > 1 ? `File ${n + 1} of ${items.length}${count > 1 ? `, page ${i + 1}` : ''}` : count > 1 ? `Page ${i + 1} of ${count}` : 'Reading', at = (n + i / count) / items.length, step = 1 / items.length / count;
      progress(at, label);
      heard = m => { if (m.status === 'recognizing text') progress(at + step * (m.progress || 0), label); };
      const have = item.kind === 'pdf' ? await pageText(item, i) : '';
      if (have.length > 40) { texts.push(have); seen = true; continue; } // this page already has real text
      const c = await picture(item, i);
      try {
        const { data } = await worker.recognize(c, { pdfTitle: 'Pegboard', pdfTextOnly: true }, { text: true, pdf: output === 'pdf' });
        texts.push(data.text.trim());
        if (data.text.trim()) { seen = true; if (data.pdf) layers.push({ page: i, bytes: new Uint8Array(data.pdf) }); }
      } finally { images.letGo(c); }
      await breathe();
    }
    const text = texts.filter(Boolean).join('\n\n');
    if (output === 'pdf') made.push({ item, text, blob: layers.length || item.kind === 'image' ? await pdfs.addText(item, layers) : item.file.slice(0, item.file.size, 'application/pdf'), note: layers.length ? '' : item.kind === 'pdf' && text ? 'Its text could already be selected, so nothing was changed.' : '' });
    else made.push({ item, text, blob: new Blob([text], { type: 'text/plain' }) });
  }
  if (!seen) throw new Say('No text was found. Use a sharp, well-lit photo taken straight from above, and check the language.');
  return made;
}

async function picture(item, index) {
  if (item.kind === 'pdf') { const s = await pdfs.shape(item, index); return pdfs.render(item, index, { width: Math.min(2400, Math.max(1200, s.w / 72 * 220)) }); }
  const photo = await images.open(item);
  try {
    // Small text reads best when the page is about this many pixels across.
    const k = Math.min(3, Math.max(photo.w, photo.h) > 3000 ? 3000 / Math.max(photo.w, photo.h) : Math.max(photo.w, photo.h) < 1500 ? 1500 / Math.max(photo.w, photo.h) : 1);
    return images.draw(photo.img, [0, 0, photo.w, photo.h], photo.w * k, photo.h * k, '#fff');
  } finally { photo.close(); }
}
