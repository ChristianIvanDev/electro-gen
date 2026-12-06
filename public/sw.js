// Service worker propio (sin dependencias): la app funciona sin conexión tras la primera visita.
// - Página: red primero (siempre la versión publicada más nueva) y caché si no hay red.
// - Archivos con hash (assets/) y muestras: caché primero; nunca cambian de contenido.
// - Lo demás: devuelve la caché y actualiza en segundo plano.
const CACHE = 'electro-gen-v1'

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(['./', './manifest.webmanifest', './favicon.svg', './icon-192.png'])))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

// La página manda las URL que ya cargó antes de que este worker la controlara.
self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') {
    event.waitUntil(self.skipWaiting())
    return
  }
  const urls = event.data && event.data.type === 'cache-urls' ? event.data.urls : null
  if (!Array.isArray(urls)) return
  const own = urls.filter((u) => typeof u === 'string' && new URL(u).origin === self.location.origin)
  event.waitUntil(caches.open(CACHE).then((c) => Promise.all(own.map((u) => c.match(u).then((hit) => hit || c.add(u).catch(() => {}))))))
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone()
          caches.open(CACHE).then((c) => c.put('./', copy))
          return res
        })
        .catch(() => caches.match('./').then((r) => r || Response.error())),
    )
    return
  }

  const immutable = url.pathname.includes('/assets/') || url.pathname.includes('/samples/')
  event.respondWith(
    caches.open(CACHE).then(async (c) => {
      const hit = await c.match(req)
      const fresh = fetch(req)
        .then((res) => {
          if (res.ok) c.put(req, res.clone())
          return res
        })
        .catch(() => hit || Response.error())
      if (hit && immutable) return hit
      if (hit) {
        event.waitUntil(fresh.catch(() => {}))
        return hit
      }
      return fresh
    }),
  )
})
