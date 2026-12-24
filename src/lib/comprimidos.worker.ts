/**
 * Hilo de los .rar y .7z (v0.100.0): los lee del fichero elegido por trozos, con libarchive, y escribe un .zip sin comprimir
 * en los ficheros privados de la app. De un pack solo entran sus imágenes y sus .ini.
 */
import type { OrdenComprimidos, RespuestaComprimidos } from './comprimidos'
import { CARPETA_DISCOS } from './discos'
import { codigosDeRuta, deTexturasPorNombre } from './packsNombre'
import { deTexturasPsx, packPsx } from './packsPsx'
import { codigosDe, deTexturas, esIniDeTexturas, nombraTexturas, type ConsolaDePack } from './texturasPsp'
import { EscritorZip } from './zipFichero'

interface ModuloComprimidos {
  HEAPU8: Uint8Array
  UTF8ToString(p: number): string
  _pc_parte(i: number, tam: number): void
  _pc_abrir(partes: number): number
  _pc_siguiente(): number
  _pc_nombre(): number
  _pc_tam(): number
  _pc_es_fichero(): number
  _pc_cifrado(): number
  _pc_trozo(): number
  _pc_datos(): number
  _pc_crc(): number
  _pc_error(): number
}

interface AccesoSincrono {
  write(datos: Uint8Array, opciones: { at: number }): number
  truncate(tam: number): void | Promise<void>
  flush(): void | Promise<void>
  close(): void | Promise<void>
}

/** Lectura al momento, que solo existe en los hilos: libarchive pide los trozos sin poder esperar */
declare class FileReaderSync {
  readAsArrayBuffer(b: Blob): ArrayBuffer
}

/** Ninguna imagen de un pack ocupa tanto: lo que pase de aquí se salta */
const MAXIMO = 256 * 1024 * 1024
/** Mirando un pack ya reconocido, lo que se sigue buscando el código de su juego */
const MS_BUSCANDO = 4000

const mandar = (r: RespuestaComprimidos) => self.postMessage(r)
let m: ModuloComprimidos
let leidos = 0

async function abrir(o: OrdenComprimidos): Promise<void> {
  const { default: crear } = (await import(/* @vite-ignore */ `${o.raiz}comprimidos.js`)) as { default: (x: object) => Promise<ModuloComprimidos> }
  const lector = new FileReaderSync()
  m = await crear({
    locateFile: (f: string) => `${o.raiz}${f}`,
    pcLeer: (f: number, desde: number, p: number, n: number) => {
      const t = new Uint8Array(lector.readAsArrayBuffer(o.partes[f].slice(desde, desde + n)))
      m.HEAPU8.set(t, p)
      leidos += t.length
      return t.length
    },
  })
  o.partes.forEach((f, i) => m._pc_parte(i, f.size))
  if (m._pc_abrir(o.partes.length)) fallar()
}

function fallar(): never {
  const texto = m.UTF8ToString(m._pc_error())
  if (m._pc_cifrado() || /encrypt|passphrase/i.test(texto)) throw new Error('El fichero lleva contraseña: descomprímelo antes y vuelve a comprimirlo sin ella')
  if (/memory/i.test(texto)) throw new Error('El fichero necesita demasiada memoria para descomprimirse en el iPhone')
  if (/unrecognized|unknown codec|unsupported|not supported/i.test(texto) || !texto || texto === 'error desconocido') throw new Error(`El fichero no se puede abrir: no es un .rar o un .7z conocido, o le falta una parte (${texto})`)
  throw new Error(`El fichero está dañado o le falta una parte (${texto})`)
}

/** El fichero siguiente, con su ruta; null al acabar */
function siguiente(): string | null {
  for (;;) {
    const r = m._pc_siguiente()
    if (r < 0) fallar()
    if (!r) return null
    if (m._pc_es_fichero()) return m.UTF8ToString(m._pc_nombre()).replaceAll('\\', '/')
  }
}

function contenido(): Uint8Array {
  const datos = new Uint8Array(m._pc_tam())
  let en = 0
  for (;;) {
    const n = m._pc_trozo()
    if (n < 0) fallar()
    if (!n) break
    const p = m._pc_datos() >>> 0
    if (en + n > datos.length) throw new Error('El fichero está dañado')
    datos.set(m.HEAPU8.subarray(p, p + n), en)
    en += n
  }
  // Sin la parte que sigue, libarchive acaba el fichero antes de tiempo y no lo dice
  if (en !== datos.length) throw new Error('Falta una parte del fichero: elige todas a la vez')
  return datos
}

function mirar(): void {
  const codigos = new Set<string>()
  let esPack = false
  let limite = Infinity
  for (let n = siguiente(); n !== null; n = siguiente()) {
    // Los de PlayStation dicen el código en la carpeta de cada imagen (v0.104.0)
    const psx = packPsx([{ nombre: n }])
    if (psx) return mandar({ vista: { consola: 'psx', codigos: psx.codigos } })
    // PlayStation 2 y GameCube (v0.133.0): por el nombre de cada imagen, con el código en su carpeta
    for (const consola of ['ps2', 'gc'] as const) if (deTexturasPorNombre(consola, n)) return mandar({ vista: { consola, codigos: codigosDeRuta(consola, n) } })
    if (!deTexturas(n)) continue
    const ini = esIniDeTexturas(n)
    for (const c of codigosDe(`${n} ${ini && m._pc_tam() < 1 << 24 ? new TextDecoder().decode(contenido()) : ''}`)) codigos.add(c)
    if (!esPack && nombraTexturas(n)) {
      esPack = true
      limite = performance.now() + MS_BUSCANDO
    }
    if (esPack && (codigos.size || performance.now() > limite)) break
  }
  mandar({ vista: { consola: esPack ? 'psp' : null, codigos: [...codigos] } })
}

async function convertir(consola: ConsolaDePack, carpeta: string, nombre: string, total: number): Promise<void> {
  const deEstaConsola = (n: string) => (consola === 'psx' ? deTexturasPsx(n) : consola === 'psp' ? deTexturas(n) : deTexturasPorNombre(consola, n))
  const raiz = await (await navigator.storage.getDirectory()).getDirectoryHandle(CARPETA_DISCOS, { create: true })
  const fichero = await (await raiz.getDirectoryHandle(carpeta)).getFileHandle(nombre, { create: true })
  const acceso = await (fichero as unknown as { createSyncAccessHandle(): Promise<AccesoSincrono> }).createSyncAccessHandle()
  let ficheros = 0
  let zip: EscritorZip
  try {
    await acceso.truncate(0)
    zip = new EscritorZip((t, en) => {
      for (let i = 0; i < t.length; ) i += acceso.write(t.subarray(i), { at: en + i })
    })
    let dicho = 0
    for (let n = siguiente(); n !== null; n = siguiente()) {
      if (deEstaConsola(n) && m._pc_tam() <= MAXIMO) {
        const datos = contenido()
        zip.anadir(n, datos, m._pc_crc() >>> 0)
        ficheros++
      }
      const f = Math.min(0.99, leidos / total)
      if (f >= dicho + 0.01) mandar({ progreso: (dicho = f) })
    }
    zip.acabar()
    await acceso.flush()
  } finally {
    await acceso.close()
  }
  mandar({ hecho: { ficheros, tam: zip.tam } })
}

self.onmessage = async (e: MessageEvent<OrdenComprimidos>) => {
  const o = e.data
  try {
    await abrir(o)
    const total = o.partes.reduce((s, f) => s + f.size, 0)
    if (o.orden === 'mirar') mirar()
    else await convertir(o.consola, o.carpeta, o.fichero, total)
  } catch (err) {
    const x = err as DOMException
    mandar({ error: x?.name === 'QuotaExceededError' ? 'No cabe en el iPhone: libera espacio y vuelve a intentarlo.' : (x?.message ?? String(err)) })
  }
}
