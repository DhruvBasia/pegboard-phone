// Getting files in from the phone and back out to it.
import { toast } from './ui.js';

let count = 0;
export const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export function kindOf(file) {
  const ext = file.name.split('.').pop().toLowerCase();
  if (file.type === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (file.type.startsWith('image/') || /^(jpe?g|jfif|png|webp|heic|heif|avif|gif|bmp|tiff?)$/.test(ext)) return 'image';
  if (file.type.startsWith('video/') || /^(mp4|mov|m4v|webm|mkv|3gp)$/.test(ext)) return 'video';
  return '';
}

export const wrap = file => ({ id: ++count, file, name: file.name, kind: kindOf(file) });
export const stem = name => name.replace(/\.[^.]+$/, '') || 'file';

/** Opens the phone's own chooser. Has to be called straight from a tap. */
export function choose(kinds, multiple) {
  return new Promise(done => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = multiple;
    input.accept = [kinds.includes('image') && 'image/*', kinds.includes('pdf') && 'application/pdf,.pdf', kinds.includes('video') && 'video/*'].filter(Boolean).join(',');
    input.className = 'offscreen';
    input.tabIndex = -1;
    input.onchange = () => { done([...input.files]); input.remove(); };
    input.oncancel = () => { done([]); input.remove(); };
    document.body.append(input); // Safari ignores a chooser that isn't on the page
    input.click();
  });
}

const asFiles = made => made.map(m => new File([m.blob], m.name, { type: m.blob.type }));

export function canShare(made) {
  try { return Boolean(navigator.canShare?.({ files: asFiles(made) })); } catch { return false; }
}

export async function share(made) {
  try { await navigator.share({ files: asFiles(made) }); } catch (e) {
    if (e.name !== 'AbortError') toast('Your phone couldn’t share that. Use Download instead.');
  }
}

export async function download(made, zipName = 'Pegboard files.zip') {
  let one = made[0];
  if (made.length > 1) {
    const { downloadZip } = await import('../vendor/client-zip.js');
    one = { name: zipName, blob: await downloadZip(made.map(m => ({ name: m.name, input: m.blob, lastModified: new Date() }))).blob() };
  }
  const url = URL.createObjectURL(one.blob), a = document.createElement('a');
  a.href = url;
  a.download = one.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/** Two results never share a name, or a zip or a save would drop one of them. */
export function uniqueNames(made) {
  const seen = new Set();
  for (const m of made) {
    const [, base, ext] = /^(.*?)(\.[^.]+)?$/.exec(m.name);
    for (let n = 2; seen.has(m.name.toLowerCase()); n++) m.name = `${base} (${n})${ext || ''}`;
    seen.add(m.name.toLowerCase());
  }
  return made;
}

/** Files another app shared to Pegboard (Android). The service worker leaves them here. */
export async function takeShared() {
  if (!('caches' in window)) return [];
  const cache = await caches.open('shared');
  const files = [];
  for (const key of await cache.keys()) {
    const r = await cache.match(key);
    files.push(new File([await r.blob()], decodeURIComponent(r.headers.get('X-Name') || 'file'), { type: r.headers.get('Content-Type') || '' }));
    await cache.delete(key);
  }
  return files;
}
