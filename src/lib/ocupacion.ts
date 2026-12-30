/**
 * Lo que ocupa cada juego en el iPhone (v0.38.0, Ajustes, Almacenamiento): el juego (la ROM o el
 * disco), sus estados guardados y su partida, de más a menos.
 */
import { pesoDeMas, type Juego } from './almacen'
import type { SesionJuego } from './estadisticas'
import type { Sistema } from './sistemas'

export interface OcupacionJuego {
  juego: Juego
  /** La ROM o el disco */
  bytesJuego: number
  /** El pack de texturas en HD (PSP, v0.90.0) */
  bytesTexturas: number
  /** La traducción (PS Vita, v0.185.0) */
  bytesTraduccion: number
  estados: number
  bytesEstados: number
  bytesPartida: number
  total: number
}

export function ocupacionPorJuego(juegos: Juego[], guardado: Map<string, { estados: number; bytesEstados: number; partida: number }>): OcupacionJuego[] {
  return juegos
    .map((juego) => {
      const g = guardado.get(juego.id) ?? { estados: 0, bytesEstados: 0, partida: 0 }
      // Un juego que está en iCloud (v0.125.0) no ocupa nada aquí, salvo lo suyo guardado
      const bytesJuego = juego.enNube ? 0 : juego.tam
      return {
        juego,
        bytesJuego,
        bytesTexturas: juego.texturas?.tam ?? 0,
        bytesTraduccion: juego.traduccion?.tam ?? 0,
        estados: g.estados,
        bytesEstados: g.bytesEstados,
        bytesPartida: g.partida,
        total: bytesJuego + pesoDeMas(juego) + g.bytesEstados + g.partida,
      }
    })
    .sort((a, b) => b.total - a.total || a.juego.nombre.localeCompare(b.juego.nombre, 'es'))
}

/** Un juego que ya no está en la biblioteca y lo que se conserva de él (v0.82.0) */
export interface JuegoQuitado {
  id: string
  /** El de su última partida, si se jugó (las estadísticas lo guardan) */
  nombre?: string
  sistema?: Sistema
  estados: number
  hayPartida: boolean
  bytes: number
}

/** Estados y partidas de juegos que ya no están en la biblioteca (se conservan al quitarlos), de más a menos */
export function guardadoSinJuego(
  juegos: Pick<Juego, 'id'>[],
  guardado: Map<string, { estados: number; bytesEstados: number; partida: number }>,
  sesiones: Pick<SesionJuego, 'juegoId' | 'nombre' | 'sistema' | 'inicio'>[] = [],
): JuegoQuitado[] {
  const ids = new Set(juegos.map((j) => j.id))
  const ultima = new Map<string, (typeof sesiones)[number]>()
  for (const s of sesiones) if ((ultima.get(s.juegoId)?.inicio ?? -1) < s.inicio) ultima.set(s.juegoId, s)
  return [...guardado]
    .filter(([id]) => !ids.has(id))
    .map(([id, g]) => ({ id, nombre: ultima.get(id)?.nombre, sistema: ultima.get(id)?.sistema, estados: g.estados, hayPartida: g.partida > 0, bytes: g.bytesEstados + g.partida }))
    .sort((a, b) => b.bytes - a.bytes)
}

/** Lo que pesan todos los ficheros de una carpeta de la app (discos, ROMs, código traducido) */
async function pesoDeCarpeta(c: FileSystemDirectoryHandle): Promise<number> {
  let total = 0
  for await (const [, h] of (c as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) {
    if (h.kind === 'directory') total += await pesoDeCarpeta(h as FileSystemDirectoryHandle)
    else total += (await (h as FileSystemFileHandle).getFile().catch(() => null))?.size ?? 0
  }
  return total
}

/** Lo que pesa la app descargada (la caché del service worker) */
async function pesoDeLaApp(): Promise<number> {
  let total = 0
  for (const n of await caches.keys()) {
    const c = await caches.open(n)
    for (const p of await c.keys()) total += (await (await c.match(p))?.blob())?.size ?? 0
  }
  return total
}

/**
 * Cuánto se puede liberar (v0.82.0): lo que el iPhone dice que ocupa la app menos lo que pesa de verdad lo que
 * tiene guardado (`enBase`: partidas, estados, carátulas, copias). Lo demás son huecos de lo ya borrado.
 */
export async function calcularSobrante(usado: number, enBase: number): Promise<number> {
  let ficheros = 0
  let app = 0
  try {
    const raiz = await navigator.storage.getDirectory()
    ficheros = await pesoDeCarpeta(raiz)
  } catch {
    // sin ficheros propios
  }
  try {
    app = await pesoDeLaApp()
  } catch {
    // sin caché
  }
  return Math.max(0, usado - (enBase + ficheros + app))
}
