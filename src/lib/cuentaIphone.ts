/**
 * Lo menos que ha tardado en este iPhone la cuenta del termómetro (`src/emulador/termometro.ts`, v0.134.0). Se guarda entre
 * partidas: si un juego se abre con el iPhone ya caliente, hay con qué comparar. Es solo de este aparato y no va en las copias.
 */
const CLAVE = 'puchiemulator-cuenta-1'

export function mejorCuenta(): number {
  const n = Number(localStorage.getItem(CLAVE))
  return Number.isFinite(n) && n > 0 ? n : 0
}

export function guardarMejorCuenta(ms: number): void {
  const antes = mejorCuenta()
  if (!(ms > 0) || (antes && ms >= antes)) return
  try {
    localStorage.setItem(CLAVE, String(ms))
  } catch {
    // Sin sitio: la próxima partida empieza de nuevo
  }
}
