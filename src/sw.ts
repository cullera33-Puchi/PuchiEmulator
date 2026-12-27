/// <reference lib="webworker" />
/**
 * Service worker de la app (v0.60.0; hasta entonces lo generaba vite-plugin-pwa con `generateSW`). Hace lo
 * mismo que aquel (toda la app guardada en el iPhone para jugar sin conexión, la página de inicio para
 * cualquier dirección salvo novedades.json y la versión nueva solo cuando se toca «Actualizar») y, además,
 * aísla la app: añade a todo lo que sirve las cabeceras COOP y COEP, que GitHub Pages no manda. Con la app
 * aislada, el navegador da memoria compartida entre hilos (SharedArrayBuffer), y la PlayStation 2 puede
 * hacer el dibujo en un hilo y el resto de la consola en otro. Lo mismo que hacía la página de prueba de PS2
 * (v0.56.0 a v0.59.3), que en el iPhone del usuario funcionó.
 *
 * Los datos (juegos, discos, partidas, estados y ajustes) no se tocan: van con la dirección de la app, que
 * no cambia.
 */
import { addPlugins, cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: (string | { url: string; revision: string | null })[] }

/** La misma respuesta con las cabeceras que aíslan la app */
function aislar(respuesta: Response): Response {
  // Sin cuerpo que copiar (opaca o de error de red): tal cual
  if (!respuesta || respuesta.status === 0 || respuesta.type === 'opaque' || respuesta.type === 'opaqueredirect') return respuesta
  const cabeceras = new Headers(respuesta.headers)
  cabeceras.set('Cross-Origin-Opener-Policy', 'same-origin')
  cabeceras.set('Cross-Origin-Embedder-Policy', 'require-corp')
  cabeceras.set('Cross-Origin-Resource-Policy', 'same-origin')
  // Una respuesta sin cuerpo por su código (304 de una revalidación, 204…) no admite cuerpo: con él, Safari
  // da error y la petición falla (v0.80.1: uno de cada dos hilos de la prueba de GameCube)
  const sinCuerpo = [101, 103, 204, 205, 304].includes(respuesta.status)
  return new Response(sinCuerpo ? null : respuesta.body, { status: respuesta.status, statusText: respuesta.statusText, headers: cabeceras })
}

// Lo guardado en el iPhone (la app entera, núcleos incluidos), con las cabeceras
addPlugins([{ handlerWillRespond: async ({ response }) => aislar(response) }])
precacheAndRoute(self.__WB_MANIFEST)
cleanupOutdatedCaches()
// Cualquier dirección de la app abre la página de inicio guardada (salvo las novedades y la página de prueba
// de GameCube, public/pruebas, que van a la red)
registerRoute(new NavigationRoute(createHandlerBoundToURL('index.html'), { denylist: [/novedades\.json$/, /\/pruebas\//, /\/windows\//] }))
// Lo demás del mismo sitio (novedades, índices de carátulas y de trucos), de la red y con las cabeceras; lo
// de otros sitios (las carátulas y los trucos de libretro) no pasa por aquí
registerRoute(
  ({ url }) => url.origin === self.location.origin,
  async ({ request }) => aislar(await fetch(request)),
)

// La versión nueva espera a que se toque «Actualizar» (nunca corta una partida)
self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'SKIP_WAITING') void self.skipWaiting()
})
