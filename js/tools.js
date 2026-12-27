// Every tool: what it takes, what it asks, and what it does.
import { Say, breathe } from './ui.js';
import { stem } from './files.js';
import * as pdfs from './pdfs.js';
import * as images from './images.js';
import * as more from './pdfmore.js';
import * as video from './video.js';

const choice = (key, label, list, value = list[0][0], extra = {}) => ({ type: 'choice', key, label, list, value, ...extra });
const field = (type, key, label, value = '', extra = {}) => ({ type, key, label, value, ...extra });
const whole = (text, what, lo, hi) => {
  const n = Number(String(text).trim());
  if (!Number.isFinite(n) || n < lo || n > hi || String(text).trim() === '') throw new Say(`${what} should be a number from ${lo} to ${hi}.`);
  return n;
};
const JPG = 'image/jpeg';
const pdf = (name, blob) => [{ name, blob }];

/** Runs the same photo job on each picture. A bad one is reported without losing the rest. */
async function eachPhoto(items, progress, job) {
  const made = [], missed = [];
  for (const [i, item] of items.entries()) {
    progress(i / items.length, items.length > 1 ? `Photo ${i + 1} of ${items.length}` : 'Working on the photo');
    await breathe();
    let photo;
    try {
      photo = await images.open(item);
      made.push({ was: item.file.size, ...await job(photo, item) });
    } catch (e) {
      if (items.length === 1 || !(e instanceof Say)) throw e;
      missed.push(e.message);
    } finally { photo?.close(); }
  }
  if (!made.length) throw new Say(missed[0]);
  made.missed = missed;
  return made;
}

/** The same for whole files. Several of them can go in, and one bad one doesn't stop the rest. */
async function eachFile(items, job) {
  const made = [], missed = [];
  for (const item of items) {
    try { made.push(...[await job(item)].flat()); } catch (e) { if (items.length === 1 || !(e instanceof Say)) throw e; missed.push(e.message); }
    await breathe();
  }
  if (!made.length) throw new Say(missed[0]);
  made.missed = missed;
  return made;
}

export const GROUPS = [['form', 'Online forms'], ['pdf', 'PDF'], ['image', 'Photos'], ['video', 'Video']];

export const TOOLS = [
  { id: 'form-kit', group: 'form', name: 'Form Kit', brief: 'Photo, signature and documents to a form’s exact rules', icon: 'clipboard-check', accepts: [] },

  { id: 'sign', group: 'pdf', name: 'Sign a PDF', brief: 'Draw your signature with a finger', icon: 'signature', accepts: ['pdf'], stage: 'sign', action: 'Save signed PDF',
    desc: 'Draw your signature with a finger and place it. You can add text and the date too.',
    run: async ([item], v, progress, { marks }) => {
      if (!marks.length) throw new Say('Add a signature or some text first.');
      return pdf(`${stem(item.name)} signed.pdf`, await pdfs.sign(item, marks, progress));
    } },
  { id: 'photos-to-pdf', group: 'pdf', name: 'Photos to PDF', brief: 'One PDF, in the order you set', icon: 'file-image', accepts: ['image'], multi: true, order: true, action: 'Make PDF',
    desc: 'Turn photos into one PDF, in the order you set.',
    options: [
      choice('paper', 'Page size', [['a4', 'A4'], ['letter', 'Letter'], ['fit', 'Same as photo']]),
      choice('margin', 'Margin', [['none', 'None'], ['small', 'Small'], ['large', 'Large']], 'small'),
    ],
    run: async (items, v, progress) => pdf(`${items.length === 1 ? stem(items[0].name) : 'Photos'}.pdf`, await pdfs.fromPhotos(items, v, progress)) },
  { id: 'merge', group: 'pdf', name: 'Merge', icon: 'combine', accepts: ['pdf', 'image'], multi: true, order: true, least: 2, action: 'Merge',
    desc: 'Join PDFs and photos into one PDF, in the order you set.',
    run: async (items, v, progress) => pdf(`${stem(items[0].name)} merged.pdf`, await pdfs.merge(items, progress)) },
  { id: 'split', group: 'pdf', name: 'Split', icon: 'square-split-vertical', accepts: ['pdf'], stage: 'pick', action: 'Split',
    desc: 'Take pages out of a PDF and save them separately.',
    options: [
      choice('mode', 'Make', [['pick', 'One PDF of pages I tap'], ['each', 'A PDF for every page'], ['every', 'A PDF for every few pages']]),
      field('number', 'every', 'Pages in each file', 2, { when: ['mode', 'every'] }),
    ],
    run: async ([item], v, progress, { picked }) => {
      const n = item.pages, base = stem(item.name);
      let lists;
      if (v.mode === 'pick') { if (!picked.length) throw new Say('Tap the pages you want first.'); lists = [picked]; } else {
        const step = v.mode === 'each' ? 1 : Math.round(whole(v.every, 'Pages in each file', 1, 9999));
        lists = Array.from({ length: Math.ceil(n / step) }, (_, i) => Array.from({ length: Math.min(step, n - i * step) }, (_x, k) => i * step + k));
      }
      const name = l => l.length === 1 ? `page ${l[0] + 1}` : v.mode === 'pick' ? 'pages' : `pages ${l[0] + 1}-${l.at(-1) + 1}`;
      return (await pdfs.pick(item, lists, progress)).map((blob, i) => ({ name: `${base} ${name(lists[i])}.pdf`, blob }));
    } },
  { id: 'arrange', group: 'pdf', name: 'Reorder and rotate', short: 'Reorder', icon: 'layout-grid', accepts: ['pdf'], stage: 'arrange', action: 'Save new PDF',
    desc: 'Hold a page and drag it to move it. Tap one to turn it or take it out.',
    run: async ([item], v, progress, { pages }) => {
      if (!pages.length) throw new Say('Keep at least one page.');
      return pdf(`${stem(item.name)} arranged.pdf`, await pdfs.arrange(item, pages, progress));
    } },
  { id: 'pdf-to-photos', group: 'pdf', name: 'PDF to JPG', icon: 'images', accepts: ['pdf'], action: 'Save as pictures',
    desc: 'Save each page as a picture.',
    options: [
      choice('format', 'Type', [['jpg', 'JPG'], ['png', 'PNG']]),
      choice('dpi', 'Quality', [['100', 'Small'], ['200', 'Good'], ['300', 'Print']], '200'),
      field('text', 'pages', 'Pages', '', { placeholder: 'All pages', hint: 'Leave empty for all, or type 1-3, 5.' }),
    ],
    run: async ([item], v, progress) => {
      const { made, count } = await pdfs.toPictures(item, v, progress);
      return made.map(m => ({ name: `${stem(item.name)}${count > 1 ? ` page ${String(m.page).padStart(String(count).length, '0')}` : ''}.${v.format}`, blob: m.blob }));
    } },
  { id: 'compress-pdf', group: 'pdf', name: 'Compress a PDF', short: 'Compress', icon: 'file-archive', accepts: ['pdf'], multi: true, action: 'Compress',
    desc: 'Make a PDF smaller, or small enough for a form’s KB limit.',
    options: [
      choice('mode', 'How small', [['balanced', 'Smaller'], ['strong', 'Much smaller'], ['limit', 'Under a set size']]),
      choice('limit', 'Largest size', [[100, '100 KB'], [200, '200 KB'], [500, '500 KB'], [1000, '1 MB'], ['own', 'Other']], 200, { when: ['mode', 'limit'] }),
      field('number', 'own', 'Largest size in KB', 300, { when: ['mode', 'limit'], also: ['limit', 'own'] }),
    ],
    run: (items, v, progress) => {
      const limit = 1000 * (v.mode !== 'limit' ? 0 : v.limit === 'own' ? whole(v.own, 'The size in KB', 5, 100000) : v.limit);
      return eachFile(items, async item => ({ name: `${stem(item.name)} compressed.pdf`, ...await more.compress(item, { mode: v.mode, limit }, progress) }));
    } },
  { id: 'read', group: 'pdf', name: 'Read text from scans', short: 'Read scans', icon: 'scan-text', accepts: ['pdf', 'image'], multi: true, action: 'Read text',
    desc: 'Pull printed text out of scans and photos, in English and Hindi. The first time, it downloads a reader of about 8 MB.',
    options: [
      choice('lang', 'Language on the page', [['eng', 'English'], ['eng+hin', 'Hindi and English']]),
      choice('output', 'Save as', [['text', 'Text'], ['pdf', 'PDF you can search']]),
    ],
    run: async (items, v, progress) => {
      const { read } = await import('./ocr.js');
      return (await read(items, v, progress)).map(r => ({ name: `${stem(r.item.name)} ${v.output === 'pdf' ? 'searchable.pdf' : 'text.txt'}`, blob: r.blob, text: r.text, note: r.note }));
    } },
  { id: 'pdf-to-text', group: 'pdf', name: 'PDF to text', icon: 'file-text', accepts: ['pdf'], action: 'Get the text',
    desc: 'Take all the text out of a PDF, to copy or save.',
    run: async ([item], v, progress) => { const text = await more.text(item, progress); return [{ name: `${stem(item.name)}.txt`, blob: new Blob([text], { type: 'text/plain' }), text }]; } },
  { id: 'pull-pictures', group: 'pdf', name: 'Pull out pictures', short: 'Get pictures', icon: 'image-down', accepts: ['pdf'], action: 'Get the pictures',
    desc: 'Save the pictures inside a PDF at their original quality.',
    run: async ([item], v, progress) => {
      const made = await more.pictures(item, progress);
      return made.map((m, i) => ({ name: `${stem(item.name)} picture${made.length > 1 ? ` ${String(i + 1).padStart(String(made.length).length, '0')}` : ''}.${m.ext}`, blob: m.blob, w: m.w, h: m.h }));
    } },
  { id: 'protect', group: 'pdf', name: 'Add a password', short: 'Lock', icon: 'lock', accepts: ['pdf'], multi: true, action: 'Lock PDF',
    desc: 'Make a PDF ask for a password. Keep it somewhere safe, as it can’t be recovered.',
    options: [field('secret', 'password', 'Password')],
    run: (items, v, progress) => {
      if (!v.password) throw new Say('Type a password first.');
      return eachFile(items, async item => ({ name: `${stem(item.name)} locked.pdf`, blob: await more.protect(item, v.password, progress), sealed: true }));
    } },
  { id: 'unlock', group: 'pdf', name: 'Remove a password', short: 'Unlock', icon: 'lock-open', accepts: ['pdf'], multi: true, action: 'Unlock PDF',
    desc: 'Take the password off a PDF you can already open.',
    run: (items, v, progress) => eachFile(items, async item => ({ name: `${stem(item.name)} unlocked.pdf`, blob: await more.unlock(item, progress) })) },
  { id: 'watermark', group: 'pdf', name: 'Watermark', icon: 'stamp', accepts: ['pdf'], multi: true, action: 'Add watermark',
    desc: 'Print words across every page.',
    options: [
      field('text', 'text', 'Words', '', { placeholder: 'Confidential' }),
      choice('angle', 'Direction', [['diagonal', 'Diagonal'], ['straight', 'Straight']]),
      choice('strength', 'Strength', [[12, 'Faint'], [22, 'Medium'], [45, 'Strong']], 22),
      choice('color', 'Colour', [['#6b7180', 'Grey'], ['#c4282d', 'Red'], ['#0b5fae', 'Blue']]),
    ],
    run: async (items, v, progress) => {
      if (!v.text.trim()) throw new Say('Type the words for the watermark first.');
      const made = [];
      for (const item of items) { made.push({ name: `${stem(item.name)} watermarked.pdf`, blob: await pdfs.watermark(item, { ...v, text: v.text.trim() }, progress) }); await breathe(); }
      return made;
    } },
  { id: 'number', group: 'pdf', name: 'Page numbers', icon: 'hash', accepts: ['pdf'], action: 'Add numbers',
    desc: 'Print a number on each page.',
    options: [
      choice('position', 'Where', [['bottom-center', 'Bottom middle'], ['bottom-right', 'Bottom right'], ['bottom-left', 'Bottom left'], ['top-center', 'Top middle'], ['top-right', 'Top right'], ['top-left', 'Top left']]),
      choice('style', 'Style', [['plain', '1'], ['page', 'Page 1'], ['of', '1 of 9']]),
      field('number', 'first', 'Start from', 1),
      field('text', 'pages', 'Pages to number', '', { placeholder: 'All pages', hint: 'For example 2-10, to skip a cover.' }),
    ],
    run: async ([item], v, progress) => {
      const first = Math.round(whole(v.first, 'The first number', 0, 99999));
      return pdf(`${stem(item.name)} numbered.pdf`, await pdfs.number(item, { ...v, first }, progress));
    } },

  { id: 'compress', group: 'image', name: 'Compress to a KB size', short: 'Compress', brief: 'Small enough for any online form', icon: 'shrink', accepts: ['image'], multi: true, action: 'Compress',
    desc: 'Make photos small enough for a form or an email.',
    options: [
      choice('limit', 'Largest size', [[20, '20 KB'], [50, '50 KB'], [100, '100 KB'], [200, '200 KB'], [500, '500 KB'], ['own', 'Other']], 50),
      field('number', 'own', 'Largest size in KB', 300, { when: ['limit', 'own'] }),
    ],
    run: async (items, v, progress) => {
      const limit = 1000 * (v.limit === 'own' ? whole(v.own, 'The size in KB', 3, 100000) : v.limit); // counts 1 KB as 1000, so stricter sites accept it too
      return eachPhoto(items, progress, async (photo, item) => {
        const name = `${stem(item.name)} compressed.jpg`;
        if (item.file.size <= limit) {
          const facts = images.jpegFacts(new Uint8Array(await item.file.arrayBuffer()));
          if (facts && !facts.turned) return { name, blob: new Blob([facts.bytes], { type: JPG }), w: photo.w, h: photo.h, note: 'Already small enough, so its quality is unchanged.' };
        }
        const [w, h] = images.within(photo.w, photo.h), made = await images.under(limit, photo, w, h);
        const smaller = made.w < photo.w * .98;
        return { name, ...made, note: smaller ? `Now ${made.w} × ${made.h} pixels instead of ${photo.w} × ${photo.h}, to fit the limit.` : '' };
      });
    } },
  { id: 'resize', group: 'image', name: 'Resize', icon: 'scaling', accepts: ['image'], multi: true, action: 'Resize',
    desc: 'Set the exact size in pixels, and a KB limit if a form asks for one.',
    options: [
      choice('mode', 'Resize by', [['exact', 'Pixels'], ['percent', 'Percent']]),
      field('number', 'width', 'Width in pixels', '', { when: ['mode', 'exact'], placeholder: 'Automatic', half: true }),
      field('number', 'height', 'Height in pixels', '', { when: ['mode', 'exact'], placeholder: 'Automatic', half: true }),
      choice('fit', 'If the shape differs', [['crop', 'Cut the edges'], ['pad', 'Add white edges'], ['stretch', 'Stretch']], 'crop', { when: ['mode', 'exact'] }),
      field('number', 'percent', 'Percent', 50, { when: ['mode', 'percent'] }),
      field('number', 'limit', 'Largest size in KB', '', { placeholder: 'No limit' }),
    ],
    run: async (items, v, progress) => {
      const w0 = v.mode === 'exact' && String(v.width).trim() ? Math.round(whole(v.width, 'The width', 1, 12000)) : 0;
      const h0 = v.mode === 'exact' && String(v.height).trim() ? Math.round(whole(v.height, 'The height', 1, 12000)) : 0;
      if (v.mode === 'exact' && !w0 && !h0) throw new Say('Type a width, a height or both.');
      const part = v.mode === 'percent' ? whole(v.percent, 'Percent', 1, 400) / 100 : 0;
      const limit = String(v.limit).trim() ? whole(v.limit, 'The size in KB', 3, 100000) * 1000 : 0;
      return eachPhoto(items, progress, async (photo, item) => {
        let w = part ? photo.w * part : w0 || photo.w * h0 / photo.h, h = part ? photo.h * part : h0 || photo.h * w0 / photo.w;
        w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
        if (w * h > images.MOST_PIXELS) throw new Say(`${w} × ${h} pixels is too big for this phone. Choose a smaller size.`);
        let from = [0, 0, photo.w, photo.h], to = null;
        if (w0 && h0 && v.fit !== 'stretch') {
          const k = v.fit === 'crop' ? Math.max(w / photo.w, h / photo.h) : Math.min(w / photo.w, h / photo.h);
          if (v.fit === 'crop') from = [(photo.w - w / k) / 2, (photo.h - h / k) / 2, w / k, h / k];
          else to = [Math.max(1, Math.round(photo.w * k)), Math.max(1, Math.round(photo.h * k))];
        }
        const clear = !limit && !to && /png|webp/.test(item.file.type) && images.seeThrough(photo);
        let c = images.draw(photo.img, from, ...(to || [w, h]), clear ? undefined : '#fff');
        if (to) {
          const page = images.canvas(w, h), g = page.getContext('2d');
          g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
          g.drawImage(c, Math.round((w - to[0]) / 2), Math.round((h - to[1]) / 2));
          images.letGo(c);
          c = page;
        }
        const base = `${stem(item.name)} ${w}x${h}`;
        const made = clear ? { name: `${base}.png`, blob: await images.encode(c, 'image/png') }
          : { name: `${base}.jpg`, blob: limit ? (await images.under(limit, { img: c, w, h }, w, h, { fixed: true })).blob : await images.encode(c, JPG, .92) };
        images.letGo(c);
        return { ...made, w, h, note: w > photo.w * 1.05 ? 'This is bigger than the original, so it may look soft.' : '' };
      });
    } },
  { id: 'crop', group: 'image', name: 'Crop and rotate', short: 'Crop', icon: 'crop', accepts: ['image'], stage: 'crop', action: 'Save photo',
    desc: 'Cut a photo to shape, turn it or flip it.',
    run: async ([item], v, progress, { cut }) => {
      progress(0, 'Saving');
      return [await cut()];
    } },
  { id: 'convert', group: 'image', name: 'Convert', icon: 'arrow-left-right', accepts: ['image'], multi: true, action: 'Convert',
    desc: 'Change photos to JPG, PNG or WebP. Location and camera details are left out.',
    options: [choice('format', 'Turn into', [['jpg', 'JPG'], ['png', 'PNG'], ['webp', 'WebP']])],
    run: async (items, v, progress) => {
      if (v.format === 'webp' && !await images.canSaveWebp()) throw new Say('This browser can open WebP but not save it. Choose JPG or PNG.');
      return eachPhoto(items, progress, async (photo, item) => {
        const [w, h] = images.within(photo.w, photo.h), c = images.draw(photo.img, [0, 0, photo.w, photo.h], w, h, v.format === 'jpg' ? '#fff' : undefined);
        const blob = await images.encode(c, v.format === 'jpg' ? JPG : `image/${v.format}`, .92);
        images.letGo(c);
        return { name: `${stem(item.name)}.${v.format}`, blob, w, h, note: w < photo.w ? `Made ${w} × ${h} pixels, the most this phone can manage.` : '' };
      });
    } },
  { id: 'qr', group: 'image', name: 'Make a QR code', short: 'QR code', icon: 'qr-code', accepts: [], stage: 'qr', action: 'Save QR code',
    desc: 'Turn a link or any text into a code that never expires.',
    options: [
      field('area', 'text', 'Link or text', '', { placeholder: 'https://' }),
      choice('format', 'Save as', [['png', 'PNG picture'], ['svg', 'SVG for print']]),
    ],
    run: async (_items, v, progress, { code }) => [await code(v.format)] },

  { id: 'trim', group: 'video', name: 'Trim a video', brief: 'Keep just the part you want', icon: 'scissors', accepts: ['video'], stage: 'trim', action: 'Save clip',
    desc: 'Keep just the part of a video you want. Best with short videos.',
    options: [choice('cut', 'Cut', [['exact', 'At the exact moment'], ['fast', 'Fast, full quality']])],
    run: async ([item], v, progress, { from, to }) => [await video.trim(item, { from, to, cut: v.cut }, progress)] },
  { id: 'mute', group: 'video', name: 'Remove sound', icon: 'volume-x', accepts: ['video'], action: 'Remove sound',
    desc: 'Make a silent copy of a video at the same quality.',
    run: async ([item], v, progress) => [await video.mute(item, progress)] },
  { id: 'audio', group: 'video', name: 'Save audio', icon: 'music', accepts: ['video'], action: 'Save audio',
    desc: 'Take the sound out of a video.',
    options: [choice('format', 'Save as', [['mp3', 'MP3'], ['m4a', 'M4A'], ['wav', 'WAV']])],
    run: async ([item], v, progress) => [await video.audio(item, v.format, progress)] },
];
