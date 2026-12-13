/**
 * Lo que dejó en el iPhone la página de prueba de PlayStation 2 (v0.56.0 a v0.59.3), quitada en la v0.59.4
 * (v0.60.0): su service worker, registrado solo para su carpeta, y sus ficheros privados (los estados de
 * la prueba y, si la prueba de espacio se cortó a medias, un fichero de hasta 4,5 GB). Se quita una vez;
 * los discos de la app (carpeta «discos») no se tocan.
 */
import { registrar } from './registro'

const CLAVE = 'puchiemulator-restos-prueba-ps2'
const FICHEROS = ['ps2-estados', 'prueba-ps2-espacio.bin']

export async function limpiarRestosPruebaPs2(): Promise<void> {
  try {
    if (localStorage.getItem(CLAVE)) return
  } catch {
    return
  }
  const quitados: string[] = []
  try {
    for (const r of (await navigator.serviceWorker?.getRegistrations?.()) ?? []) {
      if (new URL(r.scope).pathname.endsWith('/pruebas/ps2/') && (await r.unregister())) quitados.push('service worker')
    }
  } catch {
    // sin service worker
  }
  try {
    const raiz = await navigator.storage?.getDirectory?.()
    for (const nombre of raiz ? FICHEROS : []) {
      try {
        await raiz!.removeEntry(nombre, { recursive: true })
        quitados.push(nombre)
      } catch {
        // no estaba
      }
    }
  } catch {
    // sin ficheros privados
  }
  try {
    localStorage.setItem(CLAVE, '1')
  } catch {
    // se intentará otra vez
  }
  if (quitados.length) registrar('info', 'Restos de la prueba de PS2 quitados', { quitados })
}
