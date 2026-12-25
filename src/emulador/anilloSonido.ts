/**
 * El sonido del hilo del motor al procesador de audio por una memoria compartida (v0.138.0), sin mensajes.
 *
 * En Safari, un mensaje entre dos hilos por un MessagePort no va directo: pasa cuatro veces por el hilo de la página y dos
 * por el proceso de red (`WorkerMessagePortChannelProvider` y `WebMessagePortChannelProvider` de WebKit). Eran unos 60
 * por segundo con las muestras y 20 con los avisos de la cola. Con la app aislada, las muestras van a un anillo que el
 * procesador recoge en cada bloque, y los avisos vuelven por la misma memoria: no despiertan a nadie.
 *
 * El orden se conserva: hasta que el procesador dice que tiene la memoria (`listo`), todo va por el puerto; el hilo manda
 * entonces por él un último mensaje («anillo»), y el procesador no lee la memoria hasta recibirlo. Sin memoria compartida, o
 * si el procesador no la recibe, los mensajes de siempre.
 *
 * El otro lado está en `public/procesador-audio.js`, que no puede importar nada: los números de las casillas son los mismos.
 */
import type { AvisoCola } from './remuestreo'

/** Casillas de control, enteros de 32 bits */
export const CASILLA = {
  /** El procesador tiene la memoria */
  listo: 0,
  /** Pares escritos desde el principio, y desde cuál vale lo escrito (al vaciar, lo de antes no suena) */
  escrito: 1,
  desde: 2,
  vaciados: 3,
  /** La cola que se busca, en pares */
  objetivo: 4,
  /** Pares que el procesador ha recogido y, de lo escrito, hasta dónde ha sonado */
  leido: 5,
  sonado: 6,
  /** Avisos dados: cada uno en su sitio, desde `avisos + 1` */
  avisos: 7,
  primerAviso: 8,
} as const

/** Avisos que se guardan (uno cada 50 ms) y enteros de cada uno */
export const AVISOS = 16
export const POR_AVISO = 5
/** En un aviso, el valle de quien no ha sonado */
export const SIN_VALLE = -0x80000000
/** Pares que caben: potencia de dos, un tercio de segundo a 48 kHz */
export const PARES = 16384
const BYTES_CONTROL = 384
const BYTES = BYTES_CONTROL + PARES * 2 * 4

/** La memoria para un canal, o null si la página no puede compartirla (sin aislar) */
export function memoriaSonido(): SharedArrayBuffer | null {
  if (typeof SharedArrayBuffer !== 'function' || typeof Atomics !== 'object') return null
  try {
    return new SharedArrayBuffer(BYTES)
  } catch {
    return null
  }
}

/** El lado del hilo del motor */
export class AnilloSonido {
  private readonly control: Int32Array
  private readonly muestras: Float32Array
  private escrito = 0
  /** Lo primero que puede no haberse recogido: lo leído, o lo escrito al vaciar */
  private desde = 0
  /** Hasta dónde ha sonado o se ha vaciado: lo vaciado ya no va a sonar, aunque el procesador aún no lo sepa */
  private hecho = 0
  private avisos = 0
  private readonly totales = [0, 0, 0]

  constructor(memoria: SharedArrayBuffer) {
    this.control = new Int32Array(memoria, 0, BYTES_CONTROL / 4)
    this.muestras = new Float32Array(memoria, BYTES_CONTROL, PARES * 2)
  }

  get listo(): boolean {
    return Atomics.load(this.control, CASILLA.listo) === 1
  }

  /** Muestras estéreo intercaladas y la cola que se busca */
  escribir(bloque: Float32Array, objetivo: number): void {
    const pares = Math.min(bloque.length >> 1, PARES)
    if (!pares) return
    const leido = Atomics.load(this.control, CASILLA.leido)
    if (((leido - this.desde) | 0) > 0) this.desde = leido
    // Lleno: el iPhone ha parado el sonido (una llamada, o aún sin el primer toque). Lo viejo ya no vale
    if (((this.escrito - this.desde) | 0) + pares > PARES) this.vaciar()
    const inicio = this.escrito & (PARES - 1)
    const hastaElFinal = Math.min(pares, PARES - inicio)
    this.muestras.set(bloque.subarray(0, hastaElFinal * 2), inicio * 2)
    if (hastaElFinal < pares) this.muestras.set(bloque.subarray(hastaElFinal * 2, pares * 2), 0)
    this.escrito = (this.escrito + pares) | 0
    Atomics.store(this.control, CASILLA.objetivo, Math.round(objetivo))
    Atomics.store(this.control, CASILLA.escrito, this.escrito)
  }

  /** Lo que haya sin sonar se descarta (una pausa, cargar un estado) */
  vaciar(): void {
    this.desde = this.hecho = this.escrito
    Atomics.store(this.control, CASILLA.desde, this.escrito)
    Atomics.add(this.control, CASILLA.vaciados, 1)
  }

  /** Lo que queda por sonar ahora mismo, en pares: en la cola del procesador y sin recoger */
  get pendientes(): number {
    const sonado = Atomics.load(this.control, CASILLA.sonado)
    if (((sonado - this.hecho) | 0) > 0) this.hecho = sonado
    return Math.max(0, (this.escrito - this.hecho) | 0)
  }

  /** Los avisos nuevos, en orden; devuelve cuántos. Las cuentas van desde el principio: aunque se salte alguno, no se pierden */
  leerAvisos(alAviso: (a: AvisoCola) => void): number {
    const c = this.control
    const hasta = Atomics.load(c, CASILLA.avisos)
    const nuevos = Math.min((hasta - this.avisos) | 0, AVISOS - 1)
    this.avisos = hasta
    for (let i = nuevos; i > 0; i--) {
      const p = CASILLA.primerAviso + ((hasta - i) & (AVISOS - 1)) * POR_AVISO
      const diferencia = (k: number) => {
        const total = Atomics.load(c, p + 1 + k)
        const d = (total - this.totales[k]) | 0
        this.totales[k] = total
        return d
      }
      const valle = Atomics.load(c, p + 4)
      alAviso({ lleno: Atomics.load(c, p), cortes: diferencia(0), estirado: diferencia(1), anadido: diferencia(2), valle: valle === SIN_VALLE ? null : valle })
    }
    return Math.max(0, nuevos)
  }
}
