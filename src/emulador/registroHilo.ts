import type { MensajeRegistro } from './ritmoPropio'

/** Una línea para el registro de la app, desde el hilo del motor. En el hilo principal no hace nada */
export function enviarRegistro(registro: string, datos: Record<string, number | string>): void {
  if (typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope === 'undefined') return
  try {
    const mensaje: MensajeRegistro = { registro, datos }
    ;(globalThis as unknown as Worker).postMessage(mensaje)
  } catch {
    // Sin página que lo reciba
  }
}
