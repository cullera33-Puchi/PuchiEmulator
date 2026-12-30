/**
 * La nota de un juego del diario (v0.153.0) y qué estados entran en él. Aparte de `diario.ts` para que lo use también la
 * copia de partidas sin traerse la biblioteca.
 */
import type { EntradaDiario, EstadoJuego } from './almacen'

/**
 * La nota se enseña y se pone de 0 a 100, como la de Metacritic (v0.196.0, petición del usuario; antes, de 0 a 10 de cuarto en
 * cuarto). Por dentro sigue de 0 a 10: así las copias de partidas de antes y las de ahora dicen lo mismo y no
 * hay que tocar lo guardado. Todo lo que la enseñe pasa por `puntos`; todo lo que la guarde, por `ajustarNota`.
 */
export const NOTA_MAXIMA = 10
export const PUNTOS_MAXIMOS = 100

export function ajustarNota(n: number): number {
  if (!Number.isFinite(n)) return 0
  // Con dos decimales: un 8,25 de los de antes se queda como está y se enseña como 83
  return Math.round(Math.min(NOTA_MAXIMA, Math.max(0, n)) * 100) / 100
}

/** Una nota guardada (de 0 a 10), de 0 a 100: 8,25 es 83 */
export const puntos = (n: number): number => Math.round(Number((n * 10).toFixed(4)))
/** Y al revés, para guardarla */
export const dePuntos = (p: number): number => ajustarNota(p / 10)

/** «85» */
export const textoNota = (n: number): string => String(puntos(ajustarNota(n)))

export type Final = EntradaDiario['estado']
export const esFinal = (e: EstadoJuego | undefined): e is Final => e === 'terminado' || e === 'abandonado'
