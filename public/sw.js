// Spartacus como aplicativo (PWA): instala na tela inicial e abre sem rede com a última versão vista.
// Nunca guarda dados do escritório: /api, /config.js e o Supabase passam direto pela rede.
const CACHE = 'spartacus-v1';
const BASE = ['/', '/manifest.webmanifest', '/icone-192.png', '/logo.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(BASE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin || url.pathname.startsWith('/api/') || url.pathname === '/config.js') return;
  // Arquivos com hash no nome (pasta assets) nunca mudam: do cache, se houver
  if (url.pathname.startsWith('/assets/')) {
    e.respondWith(caches.match(req).then((r) => r || fetch(req).then((res) => {
      if (res.ok) { const copia = res.clone(); caches.open(CACHE).then((c) => c.put(req, copia)); }
      return res;
    })));
    return;
  }
  // Páginas: sempre a versão nova da rede; sem rede, a última guardada
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then((res) => {
      if (res.ok) { const copia = res.clone(); caches.open(CACHE).then((c) => c.put('/', copia)); }
      return res;
    }).catch(() => caches.match('/')));
  }
});
