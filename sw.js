/**
 * Service Worker · Gestão do Condomínio AR24
 *
 * v02.33 · Estratégia: CACHE-FIRST por versão.
 *   → cada versão tem a sua cache (CACHE_VERSION). Os ficheiros da app são servidos da cache,
 *     sem ir à rede em cada abertura (antes: ~100 pedidos ao GitHub por abertura).
 *   → o que não está em cache vai à rede (revalidado) e fica guardado nessa versão.
 *   → versão nova = sw.js novo: instala, assume o controlo e a app recarrega uma vez (app.js);
 *     a cache antiga é apagada. Por isso CACHE_VERSION TEM de mudar em cada versão.
 *   → os dados (Firestore) não passam por aqui: continuam sempre em tempo real.
 */

const CACHE_VERSION = 'ar24-v03.01-t2';
const ASSETS_TO_PRECACHE = [
  './',
  './index.html',
  './manifest.json',
  './styles/main.css',
  './js/app.js',
  './assets/fonts/pjs-400.woff2',
  './assets/fonts/pjs-700.woff2',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/apple-touch-icon.png',
  './assets/favicon-32.png',
  './assets/logo-ar24-azul.png',
  './assets/logo-ar24-branco.png',
  './assets/logo-mark-azul.png'
];

// ─── Install · pré-cache de assets essenciais ───────────────
self.addEventListener('install', (event) => {
  console.log('[SW] install', CACHE_VERSION);
  event.waitUntil(
    caches.open(CACHE_VERSION).then((cache) => {
      // 'reload': vai sempre ao servidor, para não guardar ficheiros de uma versão anterior
      return cache.addAll(ASSETS_TO_PRECACHE.map((u) => new Request(u, { cache: 'reload' }))).catch((err) => {
        // Não bloquear o install se algum asset falhar
        console.warn('[SW] precache parcial:', err);
      });
    })
  );
  self.skipWaiting();
});

// ─── Activate · limpar caches antigos ───────────────────────
self.addEventListener('activate', (event) => {
  console.log('[SW] activate', CACHE_VERSION);
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

// ─── Fetch · cache-first por versão ─────────────────────────
self.addEventListener('fetch', (event) => {
  const req = event.request;
  // Só GET do próprio site (Firebase, EmailJS, etc. ficam de fora)
  if (req.method !== 'GET' || !req.url.startsWith(self.location.origin)) return;
  if (new URL(req.url).pathname.endsWith('/sw.js')) return;

  const navegacao = req.mode === 'navigate';
  const chave = navegacao ? './index.html' : req;   // ?hoje=… e afins usam o mesmo index.html

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_VERSION);
    const guardado = await cache.match(chave, { ignoreSearch: navegacao });
    if (guardado) return guardado;
    try {
      // 'no-cache': o browser confirma com o servidor; nunca mistura ficheiros de versões antigas
      const resp = await fetch(navegacao ? req : new Request(req, { cache: 'no-cache' }));
      if (resp.ok && resp.type === 'basic') cache.put(chave, resp.clone()).catch(() => {});
      return resp;
    } catch (err) {
      // Sem rede: qualquer cópia guardada serve
      const qualquer = await caches.match(chave, { ignoreSearch: true });
      if (qualquer) return qualquer;
      if (navegacao) return new Response('Sem ligação à internet.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
      throw err;
    }
  })());
});
