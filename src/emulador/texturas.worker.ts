/**
 * Hilo de las texturas en HD (v0.90.0): las lee del .zip del pack y las prepara con el módulo
 * `public/nucleos/texturas.wasm` (nucleos/hd/texturas.cpp). Así el juego no se para mientras. Las de PSP salen en RGBA; las
 * de PlayStation 2 y GameCube (v0.133.0), con todos sus niveles y comprimidas como las lee la tarjeta gráfica.
 */
import { indicePorNombre, type SitioTextura } from '../lib/packsNombre'
import { indiceZip, leerBlob, leerDeZip, type EntradaZip, type LeerTrozo } from '../lib/zipFichero'
import type { OrdenBuzon, RespuestaBuzon } from './texturasBuzon'
import type { MensajeATexturas, MensajeDeTexturas } from './texturasHd'

interface ModuloTexturas {
  HEAPU8: Uint8Array
  _tx_sitio(n: number): number
  _tx_soltar(p: number): void
  _tx_decodificar(p: number, n: number, ancho: number, escala: number): number
  /** `lleno`: el alfa entero de la consola. `lee`: lo que lee la tarjeta gráfica (formatosQueLee) */
  _tx_preparar(p: number, n: number, ancho: number, escala: number, lleno: number, lee: number): number
  _tx_formato(): number
  _tx_bytes(i: number): number
  _tx_ancho(i: number): number
  _tx_alto(i: number): number
  _tx_datos(i: number): number
  _tx_motivo(): number
}

const mandar = (m: MensajeDeTexturas | RespuestaBuzon, t: Transferable[] = []) => (self as unknown as { postMessage(m: unknown, t: Transferable[]): void }).postMessage(m, t)

let modulo: ModuloTexturas
let leer: LeerTrozo
let carpeta = ''
let escala = 0
const porNombre = new Map<string, EntradaZip>()
const sinMayusculas = new Map<string, EntradaZip>()

/** El fichero de una textura: con el nombre exacto y, si no, sin mirar mayúsculas (el Windows de quien hizo el pack no las distingue) */
function buscar(nombre: string): EntradaZip {
  const n = `${carpeta}${nombre}`.replaceAll('\\', '/').replaceAll('/./', '/').replaceAll('//', '/')
  const e = porNombre.get(n) ?? sinMayusculas.get(n.toLowerCase())
  if (!e) throw new Error('no está en el pack')
  return e
}

/** Los packs de PlayStation 2 y GameCube, por el nombre de cada textura */
let porClave: Map<string, SitioTextura<EntradaZip>> | null = null
let lectores: LeerTrozo[] = []
let lleno = 255
let lee = 0
/** El de la última preparada (PuchiHd::Formato) */
let formato = 0

function decodificar(datos: Uint8Array, ancho: number, queLee = lee): { w: number; h: number; datos: ArrayBuffer }[] {
  const m = modulo
  const p = m._tx_sitio(datos.length)
  if (!p) throw new Error('sin memoria')
  m.HEAPU8.set(datos, p)
  try {
    const n = porClave ? m._tx_preparar(p, datos.length, ancho, escala, lleno, queLee) : m._tx_decodificar(p, datos.length, ancho, escala)
    if (!n) {
      let t = ''
      for (let i = m._tx_motivo(); m.HEAPU8[i]; i++) t += String.fromCharCode(m.HEAPU8[i])
      throw new Error(t || 'no se entiende')
    }
    formato = porClave ? m._tx_formato() : 0
    return Array.from({ length: n }, (_, i) => {
      const [w, h, d] = [m._tx_ancho(i), m._tx_alto(i), m._tx_datos(i)]
      return { w, h, datos: m.HEAPU8.slice(d, d + m._tx_bytes(i)).buffer }
    })
  } finally {
    m._tx_soltar(p)
  }
}

async function preparar(id: number, nombres: string[], ancho: number): Promise<void> {
  const t0 = performance.now()
  try {
    // Un fichero con sus niveles dentro, o un fichero por nivel
    let niveles = decodificar(await leerDeZip(leer, buscar(nombres[0])), ancho)
    for (let i = 1; i < nombres.length && niveles.length === i; i++) {
      const mitad = (n: number) => Math.max(1, n >> i)
      const [siguiente] = decodificar(await leerDeZip(leer, buscar(nombres[i])), mitad(ancho))
      if (siguiente.w !== mitad(niveles[0].w) || siguiente.h !== mitad(niveles[0].h)) break
      niveles = [...niveles, siguiente]
    }
    mandar({ id, niveles, ms: performance.now() - t0 }, niveles.map((n) => n.datos))
  } catch (e) {
    mandar({ id, niveles: [], ms: performance.now() - t0, error: `${nombres[0].split('.').pop()}: ${(e as Error)?.message ?? e}` })
  }
}

async function prepararPorNombre(id: number, clave: string, ancho: number): Promise<void> {
  const t0 = performance.now()
  try {
    const { pack, entrada, mips } = porClave!.get(clave)!
    // Con niveles propios, sin comprimir: cada fichero podría pedir un formato distinto, y la textura solo tiene uno
    let niveles = decodificar(await leerDeZip(lectores[pack], entrada), ancho, mips ? 0 : lee)
    for (const [i, e] of (mips ?? []).entries()) {
      const mitad = (n: number) => Math.max(1, n >> (i + 1))
      const suyos = decodificar(await leerDeZip(lectores[pack], e), mitad(ancho), 0)
      if (suyos[0].w !== mitad(niveles[0].w) || suyos[0].h !== mitad(niveles[0].h)) throw new Error('un nivel no mide lo que toca')
      // Desde el suyo en adelante, por si no están todos
      niveles = [...niveles.slice(0, i + 1), ...suyos]
    }
    mandar({ id, formato, niveles, ms: performance.now() - t0, ...(mips ? { propios: true } : {}) }, niveles.map((n) => n.datos))
  } catch (e) {
    mandar({ id, formato: 0, niveles: [], ms: performance.now() - t0, error: `${porClave?.get(clave)?.entrada.nombre.split('.').pop()}: ${(e as Error)?.message ?? e}` })
  }
}

async function cargarModulo(raiz: string): Promise<void> {
  const { default: crear } = (await import(/* @vite-ignore */ `${raiz}texturas.js`)) as { default: (o: object) => Promise<ModuloTexturas> }
  modulo = await crear({ locateFile: (f: string) => `${raiz}${f}` })
}

let cola: Promise<unknown> = Promise.resolve()

self.onmessage = (e: MessageEvent<MensajeATexturas | OrdenBuzon>) => {
  const d = e.data
  if ('packs' in d) {
    cola = (async () => {
      ;({ escala, lee } = d)
      lleno = d.consola === 'ps2' ? 128 : 255
      lectores = d.packs.map(leerBlob)
      const indices = await Promise.all(d.packs.map((f, i) => indiceZip(lectores[i], f.size)))
      if (indices.some((x) => !x)) throw new Error('el .zip no se puede leer')
      porClave = indicePorNombre(d.consola, indices as EntradaZip[][], d.serie)
      await cargarModulo(d.raiz)
      mandar({ listo: true, ...(d.claves ? { claves: [...porClave.keys()] } : {}) })
    })().catch((err) => mandar({ listo: false, error: (err as Error)?.message ?? String(err) }))
    return
  }
  if ('clave' in d) {
    cola = cola.then(() => prepararPorNombre(d.id, d.clave, d.ancho))
    return
  }
  if ('abrir' in d) {
    cola = (async () => {
      ;({ carpeta, escala } = d)
      leer = leerBlob(d.abrir)
      const indice = await indiceZip(leer, d.abrir.size)
      if (!indice) throw new Error('el .zip no se puede leer')
      for (const x of indice) {
        porNombre.set(x.nombre, x)
        sinMayusculas.set(x.nombre.toLowerCase(), x)
      }
      await cargarModulo(d.raiz)
      mandar({ listo: true })
    })().catch((err) => mandar({ listo: false, error: (err as Error)?.message ?? String(err) }))
    return
  }
  cola = cola.then(() => preparar(d.id, d.nombres, d.ancho))
}
