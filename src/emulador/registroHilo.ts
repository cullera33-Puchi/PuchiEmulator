import type { MensajeCaptura, MensajeRegistro } from './ritmoPropio'

/** Una línea para el registro de la app, desde el hilo del motor. En el hilo principal no hace nada */
export function enviarRegistro(registro: string, datos: Record<string, number | string>, soloRastro = false): void {
  if (typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope === 'undefined') return
  try {
    const mensaje: MensajeRegistro = { registro, datos, ...(soloRastro ? { soloRastro } : {}) }
    ;(globalThis as unknown as Worker).postMessage(mensaje)
  } catch {
    // Sin página que lo reciba
  }
}

/** La captura de un dibujo de PlayStation que no cuadra (v0.109.0): la página la guarda para «Enviar los estados de este juego» */
export function enviarCaptura(captura: Uint8Array): void {
  if (typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope === 'undefined') return
  try {
    const mensaje: MensajeCaptura = { captura }
    ;(globalThis as unknown as Worker).postMessage(mensaje, [captura.buffer as ArrayBuffer])
  } catch {
    // Sin página que la reciba
  }
}
