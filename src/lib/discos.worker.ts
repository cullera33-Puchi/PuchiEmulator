/**
 * Copia de un disco de PlayStation a los ficheros privados de la app (v0.37.0), en un hilo aparte:
 * por trozos de 8 MB, sin tenerlo entero en memoria, y con el SHA-1 de los datos a la vez. Escribe
 * con el acceso síncrono de OPFS (createSyncAccessHandle), que solo existe en los hilos.
 */
import { Crc32 } from './crc32'
import { CARPETA_DISCOS, type FicheroEscrito } from './discos'
import { CARPETA_ROMS } from './romsFichero'
import { abrirJuegoVita } from './juegoVita'
import { finalDePaquete, idDeVita, indiceDePaquete, PAQUETE_VITA, sobraDelJuego, type EntradaPaquete } from './paqueteVita'
import { Sha1 } from './sha1'
import { leerSfo } from './discoPsp'
import { finalDeCapas, leerTraduccion, rehacerTraduccion } from './traduccionVita'

const TROZO = 8 * 1024 * 1024

interface AccesoSincrono {
  read(datos: Uint8Array, opciones: { at: number }): number
  write(datos: Uint8Array, opciones: { at: number }): number
  getSize(): number | Promise<number>
  truncate(tam: number): void | Promise<void>
  flush(): void | Promise<void>
  close(): void | Promise<void>
}

interface Orden {
  orden: 'copiar'
  carpeta: string
  ficheros: { fichero: File; nombre: string }[]
  /** Hojas de texto y, desde la v0.51.5, el .sbi: sin SHA-1 */
  textos: FicheroEscrito[]
  /** Cuántos de `ficheros` son de cada disco (v0.51.9): con varios, también el SHA-1 de cada uno */
  porDisco?: number[]
  /** Sin SHA-1 (v0.90.0): los packs de texturas no lo usan, y es casi todo lo que tarda la copia */
  sinSuma?: boolean
  /** Solo el SHA-1, sin escribir nada (v0.125.0): un juego que se queda en iCloud */
  soloSuma?: boolean
  /** También el CRC-32 de cada fichero (v0.136.0): para hacer con ellos un .zip */
  conCrc?: boolean
}

async function escribir(carpeta: FileSystemDirectoryHandle, nombre: string, trozos: AsyncIterable<Uint8Array>): Promise<void> {
  const fichero = await carpeta.getFileHandle(nombre, { create: true })
  const acceso = (await (fichero as unknown as { createSyncAccessHandle(): Promise<AccesoSincrono> }).createSyncAccessHandle()) as AccesoSincrono
  try {
    // Un fichero que ya estaba (la lista .m3u al añadir un disco, v0.47.0) se escribe desde cero
    await acceso.truncate(0)
    let en = 0
    for await (const t of trozos) {
      let escrito = 0
      while (escrito < t.length) escrito += acceso.write(t.subarray(escrito), { at: en + escrito })
      en += t.length
    }
    await acceso.flush()
  } finally {
    await acceso.close()
  }
}

/** Una ROM a su fichero (v0.82.0), y lo escrito, releído byte a byte: la copia de IndexedDB se borra después */
async function escribirRom(id: string, datos: Uint8Array): Promise<boolean> {
  const carpeta = await (await navigator.storage.getDirectory()).getDirectoryHandle(CARPETA_ROMS, { create: true })
  await escribir(carpeta, id, (async function* () { yield datos })())
  const fichero = await carpeta.getFileHandle(id)
  const acceso = (await (fichero as unknown as { createSyncAccessHandle(): Promise<AccesoSincrono> }).createSyncAccessHandle()) as AccesoSincrono
  let igual = (await acceso.getSize()) === datos.length
  try {
    const t = new Uint8Array(Math.min(TROZO, Math.max(1, datos.length)))
    for (let en = 0; igual && en < datos.length; ) {
      const n = acceso.read(t.subarray(0, Math.min(t.length, datos.length - en)), { at: en })
      igual = n > 0
      for (let i = 0; igual && i < n; i++) igual = t[i] === datos[en + i]
      en += n
    }
  } finally {
    await acceso.close()
  }
  if (!igual) await carpeta.removeEntry(id).catch(() => undefined)
  return igual
}

async function atenderRom(o: { orden: 'rom'; id: string; datos: ArrayBuffer }): Promise<void> {
  let rom = false
  let error: string | undefined
  try {
    rom = await escribirRom(o.id, new Uint8Array(o.datos))
  } catch (err) {
    error = (err as DOMException)?.name ?? String(err)
    await (await (await navigator.storage.getDirectory()).getDirectoryHandle(CARPETA_ROMS)).removeEntry(o.id).catch(() => undefined)
  }
  ;(self as unknown as { postMessage(m: unknown, t: Transferable[]): void }).postMessage({ rom, datos: o.datos, error }, [o.datos])
}

/**
 * Un juego de PS Vita (v0.94.0) a un solo fichero: los suyos, sin comprimir y uno detrás de otro, con el índice al
 * final. El identificador, de `idDeVita`
 */
async function copiarVita(o: { carpeta: string; ficheros: File[]; rutas?: string[] }): Promise<void> {
  try {
    const juego = await abrirJuegoVita(o.ficheros, o.rutas)
    const ficheros = juego.ficheros.filter((f) => !sobraDelJuego(f.ruta))
    const raiz = await (await navigator.storage.getDirectory()).getDirectoryHandle(CARPETA_DISCOS, { create: true })
    const carpeta = await raiz.getDirectoryHandle(o.carpeta, { create: true })
    const fichero = await carpeta.getFileHandle(PAQUETE_VITA, { create: true })
    const acceso = await (fichero as unknown as { createSyncAccessHandle(): Promise<AccesoSincrono> }).createSyncAccessHandle()
    let en = 0
    const anotar = (t: Uint8Array) => {
      let escrito = 0
      while (escrito < t.length) escrito += acceso.write(t.subarray(escrito), { at: en + escrito })
      en += t.length
    }
    const entradas: EntradaPaquete[] = []
    const total = ficheros.reduce((n, f) => n + f.tam, 0)
    try {
      await acceso.truncate(0)
      for (const f of ficheros) {
        const desde = en
        const trozos = []
        for (let d = 0; d < f.tam; d += TROZO) trozos.push({ desde: d, largo: Math.min(TROZO, f.tam - d) })
        if (trozos.length)
          await f.leer(trozos, (t) => {
            anotar(t)
            self.postMessage({ progreso: en, total })
          })
        if (en - desde !== f.tam) throw new Error(`«${f.ruta}» está incompleto en tu copia del juego.`)
        entradas.push({ ruta: f.ruta, desde, tam: f.tam })
      }
      anotar(finalDePaquete(entradas))
      await acceso.flush()
    } finally {
      await acceso.close()
    }
    self.postMessage({ hecho: { sha1: idDeVita(juego), tam: en } })
  } catch (err) {
    const error = err as DOMException
    self.postMessage({ error: error?.name === 'QuotaExceededError' ? 'No cabe en el iPhone: libera espacio y vuelve a intentarlo.' : (error?.message ?? String(err)) })
  }
}

/** La traducción de un juego de PS Vita (v0.185.0): los ficheros que cambian, rehechos con los suyos, en uno solo */
async function traducirVita(o: { carpeta: string; fichero: File; nombre: string }): Promise<void> {
  try {
    const t = await leerTraduccion(o.fichero)
    const raiz = await (await navigator.storage.getDirectory()).getDirectoryHandle(CARPETA_DISCOS)
    const carpeta = await raiz.getDirectoryHandle(o.carpeta)
    const paquete = await (await carpeta.getFileHandle(PAQUETE_VITA)).getFile()
    const entradas = await indiceDePaquete(paquete)
    const sfo = entradas.find((e) => e.ruta.toLowerCase() === 'sce_sys/param.sfo')
    const serie = sfo ? String(leerSfo(new Uint8Array(await paquete.slice(sfo.desde, sfo.desde + sfo.tam).arrayBuffer())).TITLE_ID ?? '') : ''
    const fichero = await carpeta.getFileHandle(o.nombre, { create: true })
    const acceso = await (fichero as unknown as { createSyncAccessHandle(): Promise<AccesoSincrono> }).createSyncAccessHandle()
    let en = 0
    const anotar = (d: Uint8Array) => {
      let escrito = 0
      while (escrito < d.length) {
        const n = acceso.write(d.subarray(escrito), { at: en + escrito })
        if (!(n > 0)) throw new DOMException('Sin espacio', 'QuotaExceededError')
        escrito += n
      }
      en += d.length
    }
    try {
      await acceso.truncate(0)
      let ultimo = 0
      const capas = await rehacerTraduccion(t, paquete, entradas, serie, anotar, (hecho, total) => {
        if (hecho - ultimo >= 50 || hecho === total) self.postMessage({ progreso: (ultimo = hecho), total })
      })
      anotar(finalDeCapas(capas))
      await acceso.flush()
    } finally {
      await acceso.close()
    }
    self.postMessage({ hecho: { nombre: t.nombre, tam: en } })
  } catch (err) {
    const error = err as DOMException
    self.postMessage({ error: error?.name === 'QuotaExceededError' ? 'No cabe en el iPhone: libera espacio y vuelve a intentarlo.' : (error?.message ?? String(err)) })
  }
}

/** Si aquí se pueden escribir ficheros de la app (el WebKit de Linux de las pruebas, no) */
async function sePuede(): Promise<boolean> {
  try {
    await navigator.storage.getDirectory()
    return typeof FileSystemFileHandle === 'function' && 'createSyncAccessHandle' in FileSystemFileHandle.prototype
  } catch {
    return false
  }
}

self.onmessage = async (e: MessageEvent<Orden | { orden: 'vita'; carpeta: string; ficheros: File[]; rutas?: string[] } | { orden: 'traducir'; carpeta: string; fichero: File; nombre: string } | { orden: 'probar' } | { orden: 'rom'; id: string; datos: ArrayBuffer }>) => {
  if (e.data.orden === 'probar') return self.postMessage({ listo: await sePuede() })
  if (e.data.orden === 'rom') return atenderRom(e.data)
  if (e.data.orden === 'vita') return copiarVita(e.data)
  if (e.data.orden === 'traducir') return traducirVita(e.data)
  const o = e.data
  try {
    const raiz = o.soloSuma ? null : await (await navigator.storage.getDirectory()).getDirectoryHandle(CARPETA_DISCOS, { create: true })
    const carpeta = raiz && (await raiz.getDirectoryHandle(o.carpeta, { create: true }))
    const resumen = new Sha1()
    // El SHA-1 de cada disco, a la vez que el de todos (v0.51.9)
    const deDisco = o.porDisco?.map(() => new Sha1()) ?? []
    const discoDe: number[] = []
    o.porDisco?.forEach((n, d) => discoDe.push(...Array<number>(n).fill(d)))
    let hecho = 0
    const crcs: number[] = []
    for (const [k, { fichero, nombre }] of o.ficheros.entries()) {
      const propio = deDisco[discoDe[k]]
      const crc = o.conCrc ? new Crc32() : null
      const trozos = (async function* () {
        for (let desde = 0; desde < fichero.size; desde += TROZO) {
          const t = new Uint8Array(await fichero.slice(desde, desde + TROZO).arrayBuffer())
          if (!o.sinSuma) resumen.actualizar(t)
          propio?.actualizar(t)
          crc?.actualizar(t)
          hecho += t.length
          self.postMessage({ progreso: hecho })
          yield t
        }
      })()
      if (carpeta) await escribir(carpeta, nombre, trozos)
      else for await (const _ of trozos);
      if (crc) crcs.push(crc.resumen())
    }
    if (carpeta) for (const t of o.textos) {
      const contenido = typeof t.contenido === 'string' ? new TextEncoder().encode(t.contenido) : t.contenido
      await escribir(carpeta, t.nombre, (async function* () { yield contenido })())
    }
    self.postMessage({ hecho: { sha1: resumen.resumen(), tam: hecho, ...(deDisco.length ? { porDisco: deDisco.map((r) => r.resumen()) } : {}), ...(o.conCrc ? { crcs } : {}) } })
  } catch (err) {
    const error = err as DOMException
    self.postMessage({ error: error?.name === 'QuotaExceededError' ? 'No cabe en el iPhone: libera espacio y vuelve a intentarlo.' : (error?.message ?? String(err)) })
  }
}
