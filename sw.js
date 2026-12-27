// Keeps Pegboard working without internet, and takes files that other apps share to it. build.mjs fills in the list.
const KEEP = 'pegboard-96907cab14e6';
const FILES = [
 "./",
 "app.css",
 "fonts/geist-latin-ext-wght-normal.woff2",
 "fonts/geist-latin-wght-normal.woff2",
 "icons/apple-180.png",
 "icons/icon-192.png",
 "icons/icon-512.png",
 "icons/icon.svg",
 "icons/mask-512.png",
 "js/app.js",
 "js/crop.js",
 "js/files.js",
 "js/formkit.js",
 "js/formpicture.js",
 "js/formrules.js",
 "js/icons.js",
 "js/images.js",
 "js/ocr.js",
 "js/pad.js",
 "js/pdfmore.js",
 "js/pdfs.js",
 "js/stages.js",
 "js/theme.js",
 "js/tools.js",
 "js/ui.js",
 "js/video.js",
 "manifest.webmanifest",
 "vendor/client-zip.js",
 "vendor/pdf-lib.js",
 "vendor/pdfjs/pdf.min.mjs",
 "vendor/pdfjs/pdf.worker.min.mjs",
 "vendor/qrcode.js"
];
// Big parts that only some tools need. Kept once used, and kept through updates, so nobody downloads them twice.
const LIBRARY = 'library-235aed978cf8';

self.addEventListener('install', e => e.waitUntil(caches.open(KEEP).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))));

// A new version waits until the page says nobody is in the middle of anything, or until Pegboard is next opened.
self.addEventListener('message', e => { if (e.data === 'take over') self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(names => Promise.all(names.filter(n => (n.startsWith('pegboard-') && n !== KEEP) || (n.startsWith('library-') && n !== LIBRARY)).map(n => caches.delete(n))))));

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  if (e.request.method === 'POST' && url.pathname.endsWith('/share')) { e.respondWith(receive(e.request)); return; }
  if (e.request.method !== 'GET') return;
  e.respondWith((async () => {
    const kept = await caches.open(KEEP);
    const hit = await kept.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true }) || await (await caches.open(LIBRARY)).match(e.request, { ignoreSearch: true });
    if (hit) return hit;
    const fresh = await fetch(e.request);
    if (fresh.status === 200 && url.pathname.includes('/vendor/')) { const copy = fresh.clone(); e.waitUntil(caches.open(LIBRARY).then(c => c.put(e.request, copy)).catch(() => {})); }
    return fresh;
  })());
});

async function receive(request) {
  try {
    const cache = await caches.open('shared');
    for (const key of await cache.keys()) await cache.delete(key);
    const files = (await request.formData()).getAll('files').filter(f => f instanceof File);
    for (const [i, f] of files.entries()) {
      await cache.put(`shared/${i}`, new Response(f, { headers: { 'Content-Type': f.type || 'application/octet-stream', 'X-Name': encodeURIComponent(f.name) } }));
    }
  } catch { /* the app opens without them */ }
  return Response.redirect('./#/shared', 303);
}
