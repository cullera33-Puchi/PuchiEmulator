/**
 * El hilo que lee el disco por adelantado (v0.133.0; `lectorDisco.ts`). No atiende mensajes una vez en marcha: duerme en
 * la memoria compartida hasta que la consola pide algo, con plazo, para que se pueda parar (en Safari, un hilo dormido sin
 * plazo no muere). Con un juego de iCloud sin copiar no duerme nunca: lee y espera sin parar el hilo (v0.219.0).
 */
import { tomarCandado } from './candado'
import { ADELANTE, C, CABECERA, EN_USO, LISTO, LLEGANDO, SITIOS, TROZO, VACIO, type OrdenLector, type RespuestaLector } from './lectorMemoria'

interface Acceso {
  read(b: Uint8Array, o: { at: number }): number
  close(): void
}
export type LeerTrozoDisco = (trozo: number, destino: Uint8Array) => number

/** El sitio para un trozo nuevo: uno vacío o el que lleva más sin usarse, sin quitar los que se van a usar */
export function sitioLibre(c: Int32Array, queridos: number[]): number {
  let mejor = -1
  for (let i = 0; i < SITIOS; i++) {
    const e = Atomics.load(c, C.estado + i)
    if (e === VACIO) return i
    if (e === EN_USO || e === LLEGANDO || queridos.includes(Atomics.load(c, C.trozo + i))) continue
    if (mejor < 0 || Atomics.load(c, C.uso + i) < Atomics.load(c, C.uso + mejor)) mejor = i
  }
  return mejor
}

/** Los que hacen falta ahora: el que se espera, el que se lee y los siguientes */
export function queridos(c: Int32Array): number[] {
  const urgente = Atomics.load(c, C.urgente)
  const visto = Atomics.load(c, C.visto)
  const lista = urgente >= 0 ? [urgente] : []
  // Tras un salto, lo siguiente al que se espera; si no, lo siguiente al último leído
  for (const v of [urgente, visto]) if (v >= 0) for (let i = 0; i <= ADELANTE; i++) if (v + i < c[C.trozos] && !lista.includes(v + i)) lista.push(v + i)
  return lista.slice(0, SITIOS - 2)
}

/** Coge sitio para el que más falta hace. Null si ya están todos */
function apartar(c: Int32Array): { trozo: number; sitio: number } | 'otra vez' | null {
  const lista = queridos(c)
  const falta = lista.find((t) => {
    for (let i = 0; i < SITIOS; i++) if (Atomics.load(c, C.trozo + i) === t && Atomics.load(c, C.estado + i) !== VACIO) return false
    return true
  })
  if (falta === undefined) return null
  const i = sitioLibre(c, lista)
  if (i < 0) return null
  const antes = Atomics.load(c, C.estado + i)
  if (Atomics.compareExchange(c, C.estado + i, antes, LLEGANDO) !== antes) return 'otra vez'
  Atomics.store(c, C.trozo + i, falta)
  return { trozo: falta, sitio: i }
}

/** Ya está en la memoria: lo que ha tardado y a despertar a la consola */
function entregar(c: Int32Array, i: number, bytes: number, t0: number): void {
  Atomics.store(c, C.bytes + i, bytes)
  const ms = Math.round(performance.now() - t0)
  if (ms > Atomics.load(c, C.msLeer)) Atomics.store(c, C.msLeer, ms)
  Atomics.add(c, C.leidos, 1)
  // Recién llegado cuenta como el último que se ha usado: así también se quita cuando nadie lo quiere
  let uso = 0
  for (let k = 0; k < SITIOS; k++) if (k !== i) uso = Math.max(uso, Atomics.load(c, C.uso + k))
  Atomics.store(c, C.uso + i, uso)
  Atomics.store(c, C.estado + i, LISTO)
  Atomics.add(c, C.listo, 1)
  Atomics.notify(c, C.listo)
}

const sitioDe = (memoria: SharedArrayBuffer, i: number) => new Uint8Array(memoria, CABECERA + i * TROZO, TROZO)

/** Lee el que más falta hace. False si ya están todos */
export function leerUno(memoria: SharedArrayBuffer, c: Int32Array, leer: LeerTrozoDisco): boolean {
  const a = apartar(c)
  if (!a || a === 'otra vez') return !!a
  const t0 = performance.now()
  entregar(c, a.sitio, leer(a.trozo, sitioDe(memoria, a.sitio)), t0)
  return true
}

/** Lo mismo sin parar el hilo mientras llega (v0.219.0) */
export async function leerUnoSinParar(memoria: SharedArrayBuffer, c: Int32Array, leer: (trozo: number) => Promise<Uint8Array>): Promise<boolean> {
  const a = apartar(c)
  if (!a || a === 'otra vez') return !!a
  const t0 = performance.now()
  const datos = await leer(a.trozo)
  sitioDe(memoria, a.sitio).set(datos)
  entregar(c, a.sitio, datos.length, t0)
  return true
}

type EsperaSinParar = (c: Int32Array, i: number, v: number, ms: number) => { async: boolean; value: Promise<string> | string }
/** Espera una petición devolviendo el hilo a Safari; sin `Atomics.waitAsync`, mirando cada pocos milisegundos */
export async function esperarPeticion(c: Int32Array, visto: number): Promise<void> {
  const f = (Atomics as unknown as { waitAsync?: EsperaSinParar }).waitAsync
  if (f) await f(c, C.pide, visto, 500).value
  else for (let n = 0; n < 100 && Atomics.load(c, C.pide) === visto; n++) await new Promise((r) => setTimeout(r, 4))
}

/** Abre cada fichero con el acceso síncrono; null si alguno está cogido o no está */
async function abrirAccesos(ruta: string[], nombres: string[]): Promise<Acceso[] | null> {
  const abiertos: Acceso[] = []
  try {
    let carpeta = await navigator.storage.getDirectory()
    for (const r of ruta) carpeta = await carpeta.getDirectoryHandle(r)
    for (const n of nombres) {
      const f = await carpeta.getFileHandle(n)
      abiertos.push(await (f as unknown as { createSyncAccessHandle(): Promise<Acceso> }).createSyncAccessHandle())
    }
    return abiertos
  } catch {
    for (const a of abiertos) a.close()
    return null
  }
}

if (typeof self !== 'undefined' && 'postMessage' in self)
  self.onmessage = async (e: MessageEvent<OrdenLector>) => {
    const { memoria, ruta, ficheros, candado } = e.data
    const mandar = (m: RespuestaLector) => (self as unknown as { postMessage(m: unknown): void }).postMessage(m)
    const c = new Int32Array(memoria, 0, CABECERA / 4)
    try {
      if (candado) tomarCandado(candado)
      const accesos = await abrirAccesos(
        ruta,
        ficheros.map((f) => f.fichero.name),
      )
      // Safari no siempre deja leer en una memoria compartida: se lee en la suya y se copia
      const propia = new Uint8Array(TROZO)
      const donde = (trozo: number) => {
        let k = ficheros.length - 1
        while (k > 0 && ficheros[k].base > trozo) k--
        return { k, at: (trozo - ficheros[k].base) * TROZO }
      }
      mandar({ listo: true, acceso: !!accesos })
      /*
       * Sin el acceso síncrono (un juego de iCloud que no se ha copiado), nada de FileReaderSync ni de dormir con Atomics.wait
       * (v0.219.0). En Safari, un hilo que no vuelve a su bucle se queda con relojes caducados, y la siguiente lectura
       * síncrona puede esperar entonces un segundo entero (WorkerDedicatedRunLoop::runInMode): las paradas de un segundo justo
       */
      if (!accesos) {
        const leer = async (trozo: number) => {
          const { k, at } = donde(trozo)
          return new Uint8Array(await ficheros[k].fichero.slice(at, at + TROZO).arrayBuffer())
        }
        for (;;) {
          const visto = Atomics.load(c, C.pide)
          if (Atomics.load(c, C.cerrar)) break
          if (!(await leerUnoSinParar(memoria, c, leer))) await esperarPeticion(c, visto)
        }
        self.close()
        return
      }
      const leer: LeerTrozoDisco = (trozo, destino) => {
        const { k, at } = donde(trozo)
        const datos = propia.subarray(0, accesos[k].read(propia, { at }))
        destino.set(datos)
        return datos.length
      }
      for (;;) {
        const visto = Atomics.load(c, C.pide)
        if (Atomics.load(c, C.cerrar)) break
        if (!leerUno(memoria, c, leer)) Atomics.wait(c, C.pide, visto, 500)
      }
      for (const a of accesos) a.close()
      self.close()
    } catch (err) {
      Atomics.store(c, C.roto, 1)
      Atomics.add(c, C.listo, 1)
      Atomics.notify(c, C.listo)
      mandar({ listo: false, error: (err as Error)?.message ?? String(err) })
    }
  }
