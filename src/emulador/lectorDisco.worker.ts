/**
 * El hilo que lee el disco por adelantado (v0.133.0; `lectorDisco.ts`). No atiende mensajes una vez en marcha: duerme en
 * la memoria compartida hasta que la consola pide algo, con plazo, para que se pueda parar (en Safari, un hilo dormido sin
 * plazo no muere).
 */
import { tomarCandado } from './candado'
import { ADELANTE, C, CABECERA, EN_USO, LISTO, LLEGANDO, SITIOS, TROZO, VACIO, type OrdenLector, type RespuestaLector } from './lectorMemoria'

declare class FileReaderSync {
  readAsArrayBuffer(b: Blob): ArrayBuffer
}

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

/** Lee el que más falta hace. False si ya están todos */
export function leerUno(memoria: SharedArrayBuffer, c: Int32Array, leer: LeerTrozoDisco): boolean {
  const lista = queridos(c)
  const falta = lista.find((t) => {
    for (let i = 0; i < SITIOS; i++) if (Atomics.load(c, C.trozo + i) === t && Atomics.load(c, C.estado + i) !== VACIO) return false
    return true
  })
  if (falta === undefined) return false
  const i = sitioLibre(c, lista)
  if (i < 0) return false
  const antes = Atomics.load(c, C.estado + i)
  if (Atomics.compareExchange(c, C.estado + i, antes, LLEGANDO) !== antes) return true
  Atomics.store(c, C.trozo + i, falta)
  const t0 = performance.now()
  Atomics.store(c, C.bytes + i, leer(falta, new Uint8Array(memoria, CABECERA + i * TROZO, TROZO)))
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
  return true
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
      const leer: LeerTrozoDisco = (trozo, destino) => {
        let k = ficheros.length - 1
        while (k > 0 && ficheros[k].base > trozo) k--
        const { fichero, base } = ficheros[k]
        const at = (trozo - base) * TROZO
        const datos = accesos ? propia.subarray(0, accesos[k].read(propia, { at })) : new Uint8Array(new FileReaderSync().readAsArrayBuffer(fichero.slice(at, at + TROZO)))
        destino.set(datos)
        return datos.length
      }
      mandar({ listo: true, acceso: !!accesos })
      for (;;) {
        const visto = Atomics.load(c, C.pide)
        if (Atomics.load(c, C.cerrar)) break
        if (!leerUno(memoria, c, leer)) Atomics.wait(c, C.pide, visto, 500)
      }
      for (const a of accesos ?? []) a.close()
      self.close()
    } catch (err) {
      Atomics.store(c, C.roto, 1)
      Atomics.add(c, C.listo, 1)
      Atomics.notify(c, C.listo)
      mandar({ listo: false, error: (err as Error)?.message ?? String(err) })
    }
  }
