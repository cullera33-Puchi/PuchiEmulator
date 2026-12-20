/**
 * GameCube: si la app se cierra sola con un juego abierto (v0.81.6). Cuando iOS cierra la página (por
 * memoria o por un fallo del motor de Safari), no queda error que recoger: la página vuelve a arrancar.
 * Cada línea del rastro del arranque se guarda aquí; al cerrar el juego se quita. Si al abrir la app sigue
 * ahí, el registro dice dónde estaba el juego la última vez que se supo de él.
 */
import { registrar } from './registro'

const CLAVE = 'puchiemulator-gc-rastro'

/** La última línea del rastro del arranque de GameCube, con la hora */
export function anotarRastroGc(datos: unknown): void {
  try {
    localStorage.setItem(CLAVE, JSON.stringify({ hora: new Date().toISOString(), datos }))
  } catch {
    // sin almacenamiento
  }
}

/** El juego se ha cerrado bien */
export function olvidarRastroGc(): void {
  try {
    localStorage.removeItem(CLAVE)
  } catch {
    // sin almacenamiento
  }
}

/** Al abrir la app: si quedó un rastro, la app se cerró con la GameCube abierta (o iOS la quitó en segundo plano) */
export function revisarCierreGc(): void {
  let guardado: string | null = null
  try {
    guardado = localStorage.getItem(CLAVE)
  } catch {
    return
  }
  if (!guardado) return
  olvidarRastroGc()
  try {
    const { hora, datos } = JSON.parse(guardado) as { hora: string; datos: unknown }
    registrar('aviso', 'La app se cerró con la GameCube abierta', { ultimoRastro: hora, ...(datos as object) })
  } catch {
    // marca estropeada
  }
}
