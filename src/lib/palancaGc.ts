/**
 * La palanca de la GameCube (v0.95.3): de lo que se mueve en el mando (de -1 a 1) a los números que da el mando de
 * la consola (de 0 a 255, con el centro en 128).
 *
 * Antes, a fondo eran 127 de los 128 posibles, y un mando de la consola no pasa de unos 100: los juegos dan el máximo
 * bastante antes (la biblioteca de Nintendo, en 87), así que la palanca llegaba al tope con dos tercios de su
 * recorrido y la parte de en medio iba más brusca que en la consola.
 */

/** Recorrido de la palanca de la consola: la muesca de su mando, como en Dolphin (79 % y 72 % de 127) */
export const RECORRIDO_GC = 100.8
export const RECORRIDO_C_GC = 91.7

/**
 * Los juegos con su propia calibración. F-Zero GX da el giro máximo con 69 y no hace nada hasta 6: a 127, la palanca
 * llegaba al tope al 55 % de su recorrido. Con esto, su recorrido entero es el del mando y su zona muerta no se nota.
 */
export type CalibradoGc = 'normal' | 'fzero'

export function calibradoGc(serie?: string | null): CalibradoGc {
  return (serie ?? '').slice(0, 3).toUpperCase() === 'GFZ' ? 'fzero' : 'normal'
}

/**
 * La calibración de F-Zero GX, sacada de su código: las ocho puntas de la palanca están en 75 (rectas) y 53
 * (diagonales), que valen 108; quita 8 de zona muerta en cada eje y lo que queda, de 0 a 92, lo pasa a 100.
 */
const FZERO = { recta: 75, diagonal: 53, punta: 108, muerta: 8, total: 100 } as const

const MARGEN_FZERO = 1.02

/** Lo que el juego saca de un par de números de la palanca (sin signo, x >= y), antes de la zona muerta */
function valorFzero(x: number, y: number): [number, number] {
  const { recta, diagonal, punta } = FZERO
  return [punta * ((x - y) / recta + y / diagonal), (punta * y) / diagonal]
}

/** Los números que dan lo que se quiere en el juego: la cuenta de arriba al revés */
function numerosFzero(x: number, y: number): [number, number] {
  const { recta, diagonal, punta } = FZERO
  const b = (y * diagonal) / punta
  return [((x - y) * recta) / punta + b, b]
}

function fzero(ax: number, ay: number): [number, number] {
  const { recta, punta, muerta, total } = FZERO
  const cambiado = ay > ax
  const [m, n] = cambiado ? [ay, ax] : [ax, ay]
  // A fondo, el máximo del juego con un 2 % de margen (los números son enteros y el juego corta los decimales): en
  // una diagonal entera, los dos ejes a tope, como con el mando de la consola
  const radio = (MARGEN_FZERO * total * recta) / punta
  const con = (v: number) => (v <= 0 ? 0 : v >= total ? total + 2 : muerta + 0.5 + (v * (total - muerta)) / total)
  const [u, v] = valorFzero(m * radio, n * radio)
  const [p, q] = numerosFzero(con(u), con(v))
  return cambiado ? [q, p] : [p, q]
}

/**
 * Las dos coordenadas de una palanca de la app (x a la derecha, y hacia abajo) a las de la consola (y hacia arriba).
 * El largo no pasa de 1: en las esquinas, como con la muesca del mando de la consola.
 */
export function palancaGc(x: number, y: number, calibrado: CalibradoGc = 'normal', recorrido = RECORRIDO_GC): [number, number] {
  const largo = Math.hypot(x, y)
  if (!largo) return [128, 128]
  const k = largo > 1 ? 1 / largo : 1
  const ax = Math.abs(x) * k
  const ay = Math.abs(y) * k
  const [p, q] = calibrado === 'fzero' ? fzero(ax, ay) : [ax * recorrido, ay * recorrido]
  return [128 + Math.sign(x) * Math.round(p), 128 - Math.sign(y) * Math.round(q)]
}
