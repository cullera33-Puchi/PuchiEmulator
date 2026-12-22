/**
 * Hilo de las texturas en HD de PSP (v0.90.0): las lee del .zip del pack, las descomprime con el módulo
 * `public/nucleos/texturas.wasm` (nucleos/psp/texturas.cpp) y las manda en RGBA. Así el juego no se para mientras.
 */
import { indiceZip, leerBlob, leerDeZip, type EntradaZip, type LeerTrozo } from '../lib/zipFichero'
import type { MensajeATexturas, MensajeDeTexturas } from './texturasHd'

interface ModuloTexturas {
  HEAPU8: Uint8Array
  _tx_sitio(n: number): number
  _tx_soltar(p: number): void
  _tx_decodificar(p: number, n: number, ancho: number, escala: number): number
  _tx_ancho(i: number): number
  _tx_alto(i: number): number
  _tx_datos(i: number): number
  _tx_motivo(): number
}

const mandar = (m: MensajeDeTexturas, t: Transferable[] = []) => (self as unknown as { postMessage(m: unknown, t: Transferable[]): void }).postMessage(m, t)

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

function decodificar(datos: Uint8Array, ancho: number): { w: number; h: number; datos: ArrayBuffer }[] {
  const m = modulo
  const p = m._tx_sitio(datos.length)
  if (!p) throw new Error('sin memoria')
  m.HEAPU8.set(datos, p)
  try {
    const n = m._tx_decodificar(p, datos.length, ancho, escala)
    if (!n) {
      let t = ''
      for (let i = m._tx_motivo(); m.HEAPU8[i]; i++) t += String.fromCharCode(m.HEAPU8[i])
      throw new Error(t || 'no se entiende')
    }
    return Array.from({ length: n }, (_, i) => {
      const [w, h, d] = [m._tx_ancho(i), m._tx_alto(i), m._tx_datos(i)]
      return { w, h, datos: m.HEAPU8.slice(d, d + w * h * 4).buffer }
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

let cola: Promise<unknown> = Promise.resolve()

self.onmessage = (e: MessageEvent<MensajeATexturas>) => {
  const d = e.data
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
      const { default: crear } = (await import(/* @vite-ignore */ `${d.raiz}texturas.js`)) as { default: (o: object) => Promise<ModuloTexturas> }
      modulo = await crear({ locateFile: (f: string) => `${d.raiz}${f}` })
      mandar({ listo: true })
    })().catch((err) => mandar({ listo: false, error: (err as Error)?.message ?? String(err) }))
    return
  }
  cola = cola.then(() => preparar(d.id, d.nombres, d.ancho))
}
