/**
 * El filtro de imagen que se pinta (v0.54.2 y v0.55.0), a partir del elegido en Pantalla.
 *
 * «Consola» es la rejilla de la pantalla LCD en las portátiles y las líneas de la tele en las de
 * sobremesa. Antes, solo la Super Nintendo llevaba líneas: la Saturn, la PlayStation, la Mega Drive, la
 * N64 o la Neo Geo salían con la rejilla de una portátil.
 *
 * Las líneas y la rejilla van por píxel del juego (`--px` y `--py`). Si un píxel del juego ocupa menos de
 * `MIN_PIXEL` puntos de pantalla (juegos de 640 de ancho en Saturn y PlayStation), ese dibujo ya no se ve
 * como rejilla o como líneas sino como rayas y muaré: la rejilla pasa a líneas si las filas son altas y, si
 * tampoco, se quita. La tele retro se queda con sus puntos de color y sus bordes, y sin líneas.
 */
import type { Ajustes } from './ajustes'
import type { Sistema } from './sistemas'

export type FiltroPintado = 'ninguno' | 'lcd' | 'tv' | 'retro'

/** Consolas portátiles: su pantalla es una LCD */
const PORTATILES: readonly Sistema[] = ['gb', 'gbc', 'gba', 'gg', 'nds', 'n3ds', 'psp', 'vita']

/** Puntos de pantalla que necesita un píxel del juego para que las líneas o la rejilla se vean bien */
export const MIN_PIXEL = 1.2

export function filtroPintado(elegido: Ajustes['filtro'], sistema: Sistema, px: number, py: number): { filtro: FiltroPintado; lineas: boolean } {
  const filtro: FiltroPintado = elegido === 'consola' ? (PORTATILES.includes(sistema) ? 'lcd' : 'tv') : elegido
  // Antes de medir la imagen, lo elegido
  if (!(px > 0) || !(py > 0)) return { filtro, lineas: filtro !== 'ninguno' }
  const filas = py >= MIN_PIXEL
  if (filtro === 'retro') return { filtro, lineas: filas }
  if (filtro === 'lcd' && px >= MIN_PIXEL && filas) return { filtro, lineas: true }
  if (filtro === 'ninguno' || !filas) return { filtro: 'ninguno', lineas: false }
  return { filtro: 'tv', lineas: true }
}
