// Keeps Pegboard working without internet, and takes files that other apps share to it. build.mjs fills in the list.
const KEEP = 'pegboard-2bdf071e78c9';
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
 "js/files.js",
 "js/icons.js",
 "js/images.js",
 "js/pdfs.js",
 "js/stages.js",
 "js/theme.js",
 "js/tools.js",
 "js/ui.js",
 "manifest.webmanifest",
 "vendor/client-zip.js",
 "vendor/pdf-lib.js",
 "vendor/pdfjs/pdf.min.mjs",
 "vendor/pdfjs/pdf.worker.min.mjs",
 "vendor/qrcode.js"
];

self.addEventListener('install', e => e.waitUntil(caches.open(KEEP).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))));

// A new version takes over the next time Pegboard is opened, never in the middle of someone's work.
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(names => Promise.all(names.filter(n => n.startsWith('pegboard-') && n !== KEEP).map(n => caches.delete(n))))));

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  if (e.request.method === 'POST' && url.pathname.endsWith('/share')) { e.respondWith(receive(e.request)); return; }
  if (e.request.method !== 'GET') return;
  e.respondWith((async () => {
    const kept = await caches.open(KEEP);
    const hit = await kept.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true });
    if (hit) return hit;
    const fresh = await fetch(e.request);
    if (fresh.ok && url.pathname.includes('/vendor/')) kept.put(e.request, fresh.clone());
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
