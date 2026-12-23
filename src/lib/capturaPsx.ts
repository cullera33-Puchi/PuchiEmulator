/**
 * La captura que hace la app sola cuando el dibujo en alta resolución de PlayStation no cuadra con el de siempre (v0.109.0,
 * src/emulador/capturaDibujo.ts). Lleva texturas del juego: solo está en memoria, hasta que se cierra la app, y solo sale
 * del iPhone si se envían los estados de ese juego
 */
let captura: { id: string; datos: Uint8Array } | null = null
let abierto = ''

/** El juego que está abierto: la captura es suya */
export function juegoDeCaptura(id: string): void {
  abierto = id
}

export function guardarCapturaDibujo(datos: Uint8Array): void {
  if (abierto) captura = { id: abierto, datos }
}

/** La de ese juego, o null */
export const capturaDibujo = (id: string): Uint8Array | null => (captura?.id === id ? captura.datos : null)
