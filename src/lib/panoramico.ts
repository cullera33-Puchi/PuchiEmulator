/**
 * Panorámico (v0.180.0, petición del usuario): la imagen a 16:9 en las consolas de sobremesa con juegos en 3D.
 * - «juego»: el juego ya dibuja en panorámico, porque se le ha dicho en su menú. Lo manda estrechado, como a una tele
 *   de entonces, y la app solo tiene que ensancharlo.
 * - «forzado»: el juego no lo trae; el emulador enseña más escena a los lados. Puede haber
 *   objetos que aparezcan de golpe en los bordes, porque el juego no cuenta con que se vean, y en GameCube los marcadores
 *   salen anchos (GLideN64 y Flycast los dejan como son).
 */
import type { Sistema } from './sistemas'

export type Panoramico = 'no' | 'juego' | 'forzado'

export const ANCHO_PANORAMICO = 16 / 9

/** Consolas con juegos que lo traen. La PSP, la PS Vita y la 3DS ya son anchas, y en 2D solo deformaría la imagen */
const CON_PANORAMICO: readonly Sistema[] = ['gc', 'ps2', 'n64', 'dc', 'psx', 'saturn']
/** Y las que tienen un emulador que sabe enseñar más escena */
const CON_FORZADO: readonly Sistema[] = ['gc', 'n64', 'dc']

export const conPanoramico = (s: Sistema | undefined): boolean => s !== undefined && CON_PANORAMICO.includes(s)
export const conForzado = (s: Sistema | undefined): boolean => s !== undefined && CON_FORZADO.includes(s)

/** Lo que se hace de verdad en una consola: donde no se puede forzar, «forzado» (elegido en general) deja la imagen como está */
export function panoramicoDe(v: Panoramico | string | undefined, s: Sistema | undefined): Panoramico {
  if (!conPanoramico(s)) return 'no'
  if (v === 'juego') return 'juego'
  return v === 'forzado' && conForzado(s) ? 'forzado' : 'no'
}

/** La opción de Dolphin, que se cambia con el juego en marcha */
export const OPCION_PANORAMICO_GC = 'gc-panoramico'

/**
 * Nintendo 64: GLideN64 dibuja la escena más ancha si la imagen lo es («16:9 adjusted»). `medida` es la de 4:3
 * («480x360»). Con 640 x 360 justos, el núcleo baja a la resolución de la consola: dos puntos más
 */
export function opcionesPanoramicoN64(p: Panoramico, medida: string): Record<string, string> {
  if (p !== 'forzado') return {}
  return { 'mupen64plus-aspect': '16:9 adjusted', 'mupen64plus-169screensize': medidaAnchaN64(medida) }
}

export function medidaAnchaN64(medida: string): string {
  const alto = Number(medida.split('x')[1])
  const ancho = Math.round((alto * ANCHO_PANORAMICO) / 2) * 2
  return `${ancho === 640 && alto === 360 ? 642 : ancho}x${alto}`
}

/** Dreamcast: Flycast ensancha él su imagen */
export const opcionesPanoramicoDc = (p: Panoramico): Record<string, string> => (p === 'forzado' ? { reicast_widescreen_hack: 'enabled' } : {})
