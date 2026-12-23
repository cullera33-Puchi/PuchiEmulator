/**
 * La imagen en alta resolución de PlayStation no puede ser negra si la del dibujo de siempre, que va por debajo, no lo es
 * (v0.107.0; Xenogears se quedó en negro con el juego en marcha). Con una muestra por segundo de las dos, dice qué hacer:
 * mandar otra vez la memoria de vídeo entera; si sigue, quitar las texturas del pack; y si sigue, volver al dibujo de
 * siempre
 */
export type RemedioDibujo = 'nada' | 'rehacer' | 'sinPack' | 'fallido' | 'vuelve'

/** Con menos puntos claros en el dibujo de siempre (de 192) no se compara: una pantalla casi negra no dice nada */
const MUESTRA_CLAROS = 12
const REHACER = 2
const SIN_PACK = 4
const FALLIDO = 6

export class VigiaDibujo {
  /** Muestras negras seguidas */
  negras = 0
  sinPack = false

  /** `claros` y `vistos`, puntos con algo en el dibujo de siempre y en la imagen que se ve */
  muestra(claros: number, vistos: number, conPack: boolean): RemedioDibujo {
    if (claros < MUESTRA_CLAROS) return 'nada'
    if (vistos) {
      const antes = this.negras
      this.negras = 0
      return antes >= REHACER ? 'vuelve' : 'nada'
    }
    this.negras++
    if (this.negras >= FALLIDO) return 'fallido'
    if (this.negras >= SIN_PACK && conPack && !this.sinPack) {
      this.sinPack = true
      return 'sinPack'
    }
    return this.negras >= REHACER ? 'rehacer' : 'nada'
  }
}

/** Cuántos puntos de una muestra (RGBA) pasan de ese brillo en algún color */
export function puntosClaros(m: Uint8Array, minimo: number): number {
  let n = 0
  for (let i = 0; i < m.length; i += 4) if (Math.max(m[i], m[i + 1], m[i + 2]) > minimo) n++
  return n
}
