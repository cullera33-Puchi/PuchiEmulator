/**
 * La nota de un juego del diario (v0.153.0) y qué estados entran en él. Aparte de `diario.ts` para que lo use también la
 * copia de partidas sin traerse la biblioteca.
 */
import type { EntradaDiario, EstadoJuego } from './almacen'

/** La nota va de 0 a 10, de 0,25 en 0,25 (decisión del usuario) */
export const PASO_NOTA = 0.25
export const NOTA_MAXIMA = 10

export function ajustarNota(n: number): number {
  if (!Number.isFinite(n)) return 0
  return Math.min(NOTA_MAXIMA, Math.max(0, Math.round(n / PASO_NOTA) * PASO_NOTA))
}

/** «8», «8,5» o «8,25»: con coma y sin ceros de más */
export function textoNota(n: number): string {
  return String(ajustarNota(n)).replace('.', ',')
}

export type Final = EntradaDiario['estado']
export const esFinal = (e: EstadoJuego | undefined): e is Final => e === 'terminado' || e === 'abandonado'
