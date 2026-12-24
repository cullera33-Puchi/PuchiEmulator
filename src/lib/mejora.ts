/**
 * «Mejorar imagen» (v0.126.0): suavizar los dientes de sierra y escalar la imagen a los puntos de la pantalla con FSR 1,
 * en PlayStation 2 y GameCube. Los filtros van dentro del núcleo, en su tarjeta gráfica (`nucleos/mejora/mejora.js`);
 * aquí, lo que se elige y cómo se le dice al núcleo, que lo cambia con el juego en marcha.
 */
import { clavePsx } from './resolucion'
import type { Sistema } from './sistemas'

/** «no», la imagen tal cual; «bordes», suavizada; «nitida», además escalada a la pantalla y afilada */
export type MejoraImagen = 'no' | 'bordes' | 'nitida'

/** Consolas cuyo núcleo lleva los filtros */
const CON_MEJORA: readonly Sistema[] = ['ps2', 'gc']
export const conMejora = (s: Sistema | undefined): boolean => s !== undefined && CON_MEJORA.includes(s)

/**
 * Cómo se amplía la imagen a la pantalla (v0.127.0, decisión del usuario: que no haya que pensar en ello). «Píxeles
 * nítidos» repite cada punto del juego: va bien con lo dibujado punto a punto y en 3D marca los dientes de sierra.
 * - Consolas de 3D: siempre suavizada, sin la opción.
 * - Nintendo DS, PlayStation y Saturn, que tienen de todo: la opción, mientras sus puntos sean los de la consola.
 * - Las demás, de 2D: la opción, como siempre.
 */
const EN_3D: readonly Sistema[] = ['n64', 'gc', 'ps2', 'psp', 'dc', 'n3ds', 'vita']
export function siempreSuave(s: Sistema | undefined, c: { dibujoPsx?: string; escalaPsx?: string; resolucionPsx?: string }): boolean {
  if (s === undefined) return false
  // PlayStation a más resolución: sus puntos ya no son los de la consola
  if (s === 'psx') return !['x1', 'grafica-x1'].includes(clavePsx(c))
  return EN_3D.includes(s)
}

export const OPCION_MEJORA = 'mejora-imagen'

/** Lo que se dice al cambiar la resolución o la mejora (v0.129.0), con lo que dibuja el núcleo de verdad */
export function textoImagenReal(r: { escala: number; mejora: number }): string {
  const como = r.mejora === 2 ? ', con FSR' : r.mejora === 1 ? ', con los bordes suaves' : ''
  return `Imagen a x${String(r.escala).replace('.', ',')}${como}`
}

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
