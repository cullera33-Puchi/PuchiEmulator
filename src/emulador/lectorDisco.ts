/**
 * El disco, leído por adelantado en su propio hilo (v0.133.0).
 *
 * Hasta entonces, el hilo que hacía de consola leía él mismo cada trozo con FileReaderSync. En el iPhone, a ratos, esa
 * lectura tarda un segundo justo: Gran Turismo 4 se paraba cada 20 o 30 s, al acabarse el trozo de 1 MB de la música, y
 * la GameCube, al cargar un circuito. Aquí un hilo aparte (`lectorDisco.worker.ts`) abre los ficheros con el acceso
 * síncrono de OPFS, que no pasa por el proceso de red de Safari, y va siempre dos trozos por delante de lo que se lee.
 *
 * Los dos hilos comparten una memoria: unas cuentas y unos cuantos sitios de 1 MB. Solo lee la consola (un hilo a la vez) y
 * solo escribe el lector. En PlayStation 2 la consola va en un hilo del núcleo, que no puede usar este fichero: la misma
 * lectura está en `nucleos/ps2/pre.js`. Un cambio aquí va también allí.
 */
import { C, CABECERA, EN_USO, LISTO, SITIOS, TAMANO, TROZO, type FicheroLector, type OrdenLector, type RespuestaLector } from './lectorMemoria'

/** Lo que espera la consola a un trozo antes de leerlo ella */
const MS_ESPERA = 4000

/** Coloca los ficheros uno detrás de otro. Devuelve también cuántos trozos son */
export function repartir(ficheros: File[]): { sitios: FicheroLector[]; trozos: number } {
  let base = 0
  const sitios = ficheros.map((fichero) => {
    const s = { fichero, base }
    base += Math.max(1, Math.ceil(fichero.size / TROZO))
    return s
  })
  return { sitios, trozos: base }
}

/** Lo que hace la consola: coger un trozo de la memoria compartida, esperándolo si no ha llegado */
export class LectorDisco {
  readonly memoria: SharedArrayBuffer
  readonly sitios: FicheroLector[]
  /** Con el acceso síncrono, o a través de Safari (`fichero`) si otro hilo lo tiene cogido */
  readonly via: 'acceso' | 'fichero'
  private readonly c: Int32Array
  private readonly hilo: { terminate(): void } | null
  private reloj = 0

  constructor(memoria: SharedArrayBuffer, sitios: FicheroLector[], via: 'acceso' | 'fichero', hilo: { terminate(): void } | null = null) {
    this.memoria = memoria
    this.sitios = sitios
    this.via = via
    this.c = new Int32Array(memoria, 0, CABECERA / 4)
    this.hilo = hilo
  }

  /** El primer trozo de un fichero; -1 si no es del disco */
  baseDe(f: Blob): number {
    return this.sitios.find((s) => s.fichero === f)?.base ?? -1
  }

  private buscar(trozo: number): number {
    const { c } = this
    for (let i = 0; i < SITIOS; i++) if (Atomics.load(c, C.trozo + i) === trozo && Atomics.compareExchange(c, C.estado + i, LISTO, EN_USO) === LISTO) {
      // El lector ha podido cambiarlo entre medias
      if (Atomics.load(c, C.trozo + i) === trozo) return i
      Atomics.store(c, C.estado + i, LISTO)
    }
    return -1
  }

  private pedir(campo: number, trozo: number): void {
    Atomics.store(this.c, campo, trozo)
    Atomics.add(this.c, C.pide, 1)
    Atomics.notify(this.c, C.pide)
  }

  /** Copia `n` bytes desde `pos` del fichero que empieza en `base`. Los que ha podido; -1, que los lea quien llama */
  leer(base: number, pos: number, destino: Uint8Array): number {
    const { c } = this
    const trozo = base + Math.floor(pos / TROZO)
    let i = this.buscar(trozo)
    if (i < 0) {
      const t0 = performance.now()
      let visto = Atomics.load(c, C.listo)
      this.pedir(C.urgente, trozo)
      while ((i = this.buscar(trozo)) < 0) {
        if (Atomics.load(c, C.roto) || performance.now() - t0 > MS_ESPERA) {
          Atomics.add(c, C.propias, 1)
          return -1
        }
        Atomics.wait(c, C.listo, visto, 50)
        visto = Atomics.load(c, C.listo)
      }
      Atomics.store(c, C.urgente, -1)
      Atomics.add(c, C.esperas, 1)
      const ms = Math.round(performance.now() - t0)
      if (ms > Atomics.load(c, C.msEspera)) Atomics.store(c, C.msEspera, ms)
    }
    const desde = pos % TROZO
    const n = Math.max(0, Math.min(destino.length, Atomics.load(c, C.bytes + i) - desde))
    if (n) destino.set(new Uint8Array(this.memoria, CABECERA + i * TROZO + desde, n))
    Atomics.store(c, C.uso + i, ++this.reloj)
    Atomics.store(c, C.estado + i, LISTO)
    if (Atomics.load(c, C.visto) !== trozo) this.pedir(C.visto, trozo)
    return n
  }

  /** Para «Rendimiento». Las peores, desde la última vez */
  medida(): Record<string, number | string> {
    const v = (k: number) => Atomics.load(this.c, k)
    return {
      discoVia: this.via,
      discoTrozos: v(C.leidos),
      discoEsperas: v(C.esperas),
      msDiscoLeer: Atomics.exchange(this.c, C.msLeer, 0),
      msDiscoEspera: Atomics.exchange(this.c, C.msEspera, 0),
      ...(v(C.propias) ? { discoPropias: v(C.propias) } : {}),
    }
  }

  cerrar(): void {
    Atomics.store(this.c, C.cerrar, 1)
    Atomics.add(this.c, C.pide, 1)
    Atomics.notify(this.c, C.pide)
    // Un momento para que suelte los ficheros; si no, los suelta el navegador al acabar el hilo
    setTimeout(() => this.hilo?.terminate(), 300)
  }
}

/** Con la app aislada y en un hilo. Sin él, los discos se leen como siempre */
export async function abrirLector(ficheros: File[], ruta: string[], candado: string, crearHilo: () => Worker = () => new Worker(new URL('./lectorDisco.worker.ts', import.meta.url), { type: 'module' })): Promise<LectorDisco | null> {
  if (typeof SharedArrayBuffer === 'undefined' || (globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated !== true || !ficheros.length) return null
  const { sitios, trozos } = repartir(ficheros)
  let hilo: Worker | null = null
  try {
    const memoria = new SharedArrayBuffer(TAMANO)
    const c = new Int32Array(memoria, 0, CABECERA / 4)
    c[C.urgente] = c[C.visto] = -1
    c[C.trozos] = trozos
    c.fill(-1, C.trozo, C.trozo + SITIOS)
    hilo = crearHilo()
    const h = hilo
    const acceso = await new Promise<boolean>((bien, mal) => {
      const plazo = setTimeout(() => mal(new Error('el lector no contesta')), 5000)
      h.onmessage = (e: MessageEvent<RespuestaLector>) => {
        clearTimeout(plazo)
        if (e.data.listo) bien(e.data.acceso)
        else mal(new Error(e.data.error))
      }
      h.onerror = (e) => {
        e.preventDefault()
        clearTimeout(plazo)
        // Si falla más tarde, la consola deja de esperarlo
        Atomics.store(c, C.roto, 1)
        Atomics.notify(c, C.listo)
        mal(new Error(e.message || 'el lector no ha arrancado'))
      }
      h.postMessage({ memoria, ruta, ficheros: sitios, candado } satisfies OrdenLector)
    })
    return new LectorDisco(memoria, sitios, acceso ? 'acceso' : 'fichero', hilo)
  } catch {
    hilo?.terminate()
    return null
  }
}

interface FlujoWorkerfs {
  node: { contents: Blob; size: number }
}
type LeerWorkerfs = (flujo: FlujoWorkerfs, buffer: Uint8Array, offset: number, length: number, position: number) => number

/** Los núcleos que montan el disco con WORKERFS leen a través de él. Lo que no es del disco (un pack de texturas), como siempre */
export function leerConLector(workerfs: unknown, lector: LectorDisco): void {
  const ops = (workerfs as { stream_ops: { read: LeerWorkerfs } }).stream_ops
  const antes = ops.read
  ops.read = (flujo, buffer, offset, length, position) => {
    const base = lector.baseDe(flujo.node.contents)
    if (base < 0) return antes(flujo, buffer, offset, length, position)
    const total = Math.min(length, Math.max(0, flujo.node.size - position))
    let hecho = 0
    while (hecho < total) {
      const n = lector.leer(base, position + hecho, buffer.subarray(offset + hecho, offset + total))
      if (n < 0) return hecho + antes(flujo, buffer, offset + hecho, total - hecho, position + hecho)
      if (!n) break
      hecho += n
    }
    return hecho
  }
}
