/** Mientras se ponen partidas que llegan de otro aparato, abrir un juego espera (v0.225.0): si no, leería la de antes y la guardaría encima */
let poniendo: Promise<unknown> = Promise.resolve()

export const partidasQuietas = (): Promise<unknown> => poniendo
export function poniendoPartidas<T>(hacer: () => Promise<T>): Promise<T> {
  const r = hacer()
  poniendo = r.catch(() => undefined)
  return r
}
