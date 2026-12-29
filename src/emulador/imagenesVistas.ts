/**
 * Las imágenes que ha recibido la página, contadas en una memoria compartida (v0.138.0). El hilo no manda más de dos sin
 * que las haya recibido (v0.43.0), y hasta ahora se lo decía con un mensaje por imagen: 60 despertares por segundo del hilo
 * que lleva el juego. Ahora la página suma en la memoria y el hilo lo mira al empezar cada tanda; solo hace falta un
 * mensaje si el hilo tiene una imagen esperando y lo pide. Hasta que el hilo dice que tiene la memoria, los mensajes de
 * siempre: sin las confirmaciones, solo saldría una imagen por segundo.
 */
const VISTAS = 0
const AVISAR = 1
const LISTO = 2
/** En la misma memoria, a qué hora empieza la tanda siguiente (`horaComun`, v0.174.0): la página lee el mando justo antes */
const BYTE_PROXIMA = 16
const BYTES = 24

/** El lado de la página; null sin memoria compartida (sin aislar) */
export class VistasPagina {
  readonly memoria: SharedArrayBuffer
  private readonly celdas: Int32Array
  private readonly hora: Float64Array

  private constructor(memoria: SharedArrayBuffer) {
    this.memoria = memoria
    this.celdas = new Int32Array(memoria)
    this.hora = new Float64Array(memoria, BYTE_PROXIMA, 1)
  }

  static crear(): VistasPagina | null {
    if (typeof SharedArrayBuffer !== 'function' || typeof Atomics !== 'object') return null
    try {
      return new VistasPagina(new SharedArrayBuffer(BYTES))
    } catch {
      return null
    }
  }

  /** Cuándo empieza la tanda siguiente del hilo; 0 si no se sabe */
  proxima(): number {
    return this.hora[0]
  }

  /** Una imagen más; true si el hilo espera un aviso */
  sumar(): boolean {
    Atomics.add(this.celdas, VISTAS, 1)
    return Atomics.exchange(this.celdas, AVISAR, 0) === 1 || Atomics.load(this.celdas, LISTO) === 0
  }
}

/** El lado del hilo */
export class VistasHilo {
  private readonly celdas: Int32Array
  private readonly hora: Float64Array
  private contadas: number

  constructor(memoria: SharedArrayBuffer) {
    this.celdas = new Int32Array(memoria)
    this.hora = new Float64Array(memoria, BYTE_PROXIMA, 1)
    this.contadas = Atomics.load(this.celdas, VISTAS)
    Atomics.store(this.celdas, LISTO, 1)
  }

  ponerProxima(hora: number): void {
    this.hora[0] = hora
  }

  /** Las recibidas desde la última vez que se preguntó */
  nuevas(): number {
    const v = Atomics.load(this.celdas, VISTAS)
    const n = (v - this.contadas) | 0
    this.contadas = v
    return n
  }

  /** La próxima, con un mensaje. Después hay que volver a mirar `nuevas`: puede haber llegado antes de pedirlo */
  pedirAviso(): void {
    Atomics.store(this.celdas, AVISAR, 1)
  }
}
