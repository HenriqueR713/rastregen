// Service Worker: cache dos arquivos estáticos + funcionamento offline com os dados já salvos.
// NÃO faz atualização de rastreio em segundo plano (isso exigiria Push + servidor com assinaturas).
const CACHE = 'rastreador-v2';
const STATIC = ['./', 'index.html', 'manifest.json', 'css/style.css', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
  'js/app.js', 'js/api.js', 'js/carriers.js', 'js/delay.js', 'js/fx.js', 'js/map.js', 'js/notify.js', 'js/storage.js', 'js/util.js'];

self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(STATIC)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });

self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET') return;
  if (url.pathname.startsWith('/api/')) { // nunca cacheia API; offline devolve erro claro
    e.respondWith(fetch(req).catch(() => new Response(JSON.stringify({ error: { code: 'offline', message: 'Sem conexão.' } }), { status: 503, headers: { 'Content-Type': 'application/json' } })));
    return;
  }
  if (url.origin !== location.origin && !/unpkg\.com|fonts\.(googleapis|gstatic)\.com|tile\.openstreetmap\.org/.test(url.host)) return;
  e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => {
    if (res.ok || res.type === 'opaque') { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
    return res;
  }).catch(() => req.mode === 'navigate' ? caches.match('index.html') : Response.error())));
});