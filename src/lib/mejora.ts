/**
 * «Mejorar imagen» (v0.126.0): suavizar los dientes de sierra y escalar la imagen a los puntos de la pantalla con FSR 1,
 * en PlayStation 2 y GameCube. Los filtros van dentro del núcleo, en su tarjeta gráfica (`nucleos/mejora/mejora.js`);
 * aquí, lo que se elige y cómo se le dice al núcleo, que lo cambia con el juego en marcha.
 */
import type { Sistema } from './sistemas'

/** «no», la imagen tal cual; «bordes», suavizada; «nitida», además escalada a la pantalla y afilada */
export type MejoraImagen = 'no' | 'bordes' | 'nitida'

/** Consolas cuyo núcleo lleva los filtros */
const CON_MEJORA: readonly Sistema[] = ['ps2', 'gc']
export const conMejora = (s: Sistema | undefined): boolean => s !== undefined && CON_MEJORA.includes(s)

export const OPCION_MEJORA = 'mejora-imagen'

/** La imagen más grande que se pide: por encima no se ve y cuesta igual que se vea */
const TOPE = 2560

const MODOS: readonly MejoraImagen[] = ['no', 'bordes', 'nitida']

/** Lo que se le dice al núcleo: «modo,ancho,alto», con la medida de la imagen en puntos de la pantalla */
export function valorMejora(m: MejoraImagen | undefined, ancho: number, alto: number): string {
  const modo = Math.max(0, MODOS.indexOf(m ?? 'no'))
  const f = Math.min(1, TOPE / Math.max(ancho, alto, 1))
  return [modo, Math.round(ancho * f), Math.round(alto * f)].join(',')
}

export function leerMejora(valor: string): { modo: number; ancho: number; alto: number } {
  const [modo, ancho, alto] = valor.split(',').map(Number)
  // Sin saber cuánto mide en la pantalla no se puede escalar: solo los bordes
  const medida = ancho > 0 && alto > 0
  return { modo: modo === 2 && !medida ? 1 : modo === 1 || modo === 2 ? modo : 0, ancho: medida ? ancho : 0, alto: medida ? alto : 0 }
}
