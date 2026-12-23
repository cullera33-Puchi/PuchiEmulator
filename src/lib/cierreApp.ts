/**
 * Si la app se cierra sola con un juego abierto y a la vista (v0.96.0). Cuando iOS cierra la página, por
 * memoria o por un fallo del motor de Safari, no queda ningún error que recoger: la página vuelve a
 * arrancar. Mientras hay un juego abierto se guarda una marca, que se quita al cerrarlo y al pasar a
 * segundo plano (ahí iOS cierra las apps por su cuenta y no es un fallo). Si al abrir la app sigue, el
 * registro lo dice. La GameCube guarda además su propio rastro (cierreGc.ts).
 */
import { registrar } from './registro'

const CLAVE = 'puchiemulator-juego-abierto'
let datosAbierto: Record<string, unknown> | null = null

function guardar(): void {
  try {
    if (datosAbierto) localStorage.setItem(CLAVE, JSON.stringify({ hora: new Date().toISOString(), datos: datosAbierto }))
    else localStorage.removeItem(CLAVE)
  } catch {
    // sin almacenamiento
  }
}

export function juegoAbierto(datos: Record<string, unknown>): void {
  datosAbierto = datos
  if (document.visibilityState !== 'hidden') guardar()
}

export function juegoCerrado(): void {
  datosAbierto = null
  guardar()
}

/** La app pasa a segundo plano o vuelve, con el juego abierto */
export function cambioDePlano(visible: boolean): void {
  if (!datosAbierto) return
  if (visible) guardar()
  else
    try {
      localStorage.removeItem(CLAVE)
    } catch {
      // sin almacenamiento
    }
}

/** Al abrir la app */
export function revisarCierreApp(): void {
  let guardado: string | null = null
  try {
    guardado = localStorage.getItem(CLAVE)
    localStorage.removeItem(CLAVE)
  } catch {
    return
  }
  if (!guardado) return
  try {
    const { hora, datos } = JSON.parse(guardado) as { hora: string; datos: Record<string, unknown> }
    registrar('aviso', 'La app se cerró sola con un juego abierto', { desde: hora, ...datos })
  } catch {
    // marca estropeada
  }
}
