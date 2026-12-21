/**
 * Contador de imágenes por segundo en la pantalla de juego (v0.81.18, PlayStation 2 y GameCube): con las
 * cuentas de la sesión, que no se ponen a cero, da lo del último segundo. Se mide cada medio segundo.
 */

export interface LecturaFps {
  /** Imágenes que se ven por segundo */
  fps: number
  /** Velocidad del juego frente a la consola, en %: los fotogramas que avanza el juego por segundo */
  juego: number
}

interface Muestra {
  t: number
  imagenes: number
  juego: number
}

export class MedidorFps {
  private muestras: Muestra[] = []
  private readonly ventanaMs: number

  constructor(ventanaMs = 1000) {
    this.ventanaMs = ventanaMs
  }

  /** Añade una muestra y da lo de la última ventana, o null si aún no hay bastante tiempo medido */
  medir(t: number, imagenes: number, juego: number, consolaHz: number): LecturaFps | null {
    const ultima = this.muestras[this.muestras.length - 1]
    // Juego reabierto en el mismo punto (otro hilo): las cuentas vuelven a empezar
    if (ultima && (imagenes < ultima.imagenes || juego < ultima.juego || t <= ultima.t)) this.muestras = []
    this.muestras.push({ t, imagenes, juego })
    // Se queda la muestra más nueva que tenga al menos la ventana de antigüedad
    while (this.muestras.length > 2 && t - this.muestras[1].t >= this.ventanaMs) this.muestras.shift()
    const primera = this.muestras[0]
    const ms = t - primera.t
    if (ms < this.ventanaMs * 0.4) return null
    const fps = ((imagenes - primera.imagenes) * 1000) / ms
    const juegoSeg = ((juego - primera.juego) * 1000) / ms
    return { fps, juego: consolaHz > 0 ? (juegoSeg / consolaHz) * 100 : 0 }
  }

  /** Con el juego en pausa: lo de antes no vale para la siguiente medida */
  reiniciar(): void {
    this.muestras = []
  }
}
