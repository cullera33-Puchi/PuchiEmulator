// Prueba de PlayStation 2: service worker solo para esta carpeta. Añade las cabeceras COOP y COEP a
// todo lo que sirve, para ver si Safari aísla la página (crossOriginIsolated) aunque GitHub Pages no
// las mande. Un juego portado con ps2-web-recomp no arranca sin ese aislamiento. No guarda nada.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))
self.addEventListener('fetch', (e) => {
  const peticion = e.request
  if (peticion.cache === 'only-if-cached' && peticion.mode !== 'same-origin') return
  e.respondWith(
    fetch(peticion).then((respuesta) => {
      if (respuesta.status === 0) return respuesta
      const cabeceras = new Headers(respuesta.headers)
      cabeceras.set('Cross-Origin-Opener-Policy', 'same-origin')
      cabeceras.set('Cross-Origin-Embedder-Policy', 'require-corp')
      cabeceras.set('Cross-Origin-Resource-Policy', 'same-origin')
      return new Response(respuesta.body, { status: respuesta.status, statusText: respuesta.statusText, headers: cabeceras })
    }),
  )
})
