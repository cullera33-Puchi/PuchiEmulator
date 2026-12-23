/**
 * Hilo de las texturas en HD de PlayStation (v0.104.0): lee el índice del .zip del pack y prepara sus imágenes, a
 * `DETALLE` veces el trozo que sustituyen. Así el juego no se para mientras.
 */
import { indicePsx } from '../lib/packsPsx'
import { indiceZip, leerBlob, leerDeZip, type LeerTrozo } from '../lib/zipFichero'
import type { OrdenTexturasPsx, RespuestaTexturasPsx } from './packPsx'
import { ajustarImagen } from './imagenPsx'
import { DETALLE } from './texturasPsx'

/** El de los packs de PSP (nucleos/psp/texturas.cpp): el navegador no da el alfa exacto de un PNG */
interface ModuloTexturas {
  HEAPU8: Uint8Array
  _tx_sitio(n: number): number
  _tx_soltar(p: number): void
  _tx_decodificar(p: number, n: number, ancho: number, escala: number): number
  _tx_ancho(i: number): number
  _tx_alto(i: number): number
  _tx_datos(i: number): number
}

const mandar = (m: RespuestaTexturasPsx, t: Transferable[] = []) => (self as unknown as { postMessage(m: unknown, t: Transferable[]): void }).postMessage(m, t)

let modulo: ModuloTexturas
let leer: LeerTrozo

async function decodificar(datos: Uint8Array): Promise<{ w: number; h: number; d: Uint8Array }> {
  if (datos[0] !== 0x89) {
    // JPEG o WebP: el navegador
    const im = await createImageBitmap(new Blob([datos as BlobPart]), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
    const g = new OffscreenCanvas(im.width, im.height).getContext('2d')!
    g.drawImage(im, 0, 0)
    return { w: im.width, h: im.height, d: new Uint8Array(g.getImageData(0, 0, im.width, im.height).data.buffer) }
  }
  const p = modulo._tx_sitio(datos.length)
  if (!p) throw new Error('sin memoria')
  try {
    modulo.HEAPU8.set(datos, p)
    if (!modulo._tx_decodificar(p, datos.length, 0, 0)) throw new Error('imagen dañada')
    const [w, h, d] = [modulo._tx_ancho(0), modulo._tx_alto(0), modulo._tx_datos(0)]
    return { w, h, d: modulo.HEAPU8.slice(d, d + w * h * 4) }
  } finally {
    modulo._tx_soltar(p)
  }
}

/** Tiene algo que se vea: ni transparente ni negra entera */
const conColor = (d: Uint8Array) => {
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] && Math.max(d[i], d[i + 1], d[i + 2]) > 8) return true
  return false
}

async function preparar(o: Exclude<OrdenTexturasPsx, { abrir: File }>): Promise<void> {
  const t0 = performance.now()
  try {
    const fichero = await leerDeZip(leer, { nombre: '', metodo: o.metodo, comprimido: o.ocupa, tam: 0, desde: o.donde })
    const { w, h, d } = await decodificar(fichero)
    const datos = ajustarImagen(d, w, h, o.ancho * DETALLE, o.alto * DETALLE, o.marcada)
    mandar({ id: o.id, datos: datos.buffer as ArrayBuffer, ms: performance.now() - t0, vacia: !conColor(datos) }, [datos.buffer as ArrayBuffer])
  } catch (e) {
    mandar({ id: o.id, datos: null, ms: performance.now() - t0, error: (e as Error)?.message ?? String(e) })
  }
}

let cola: Promise<unknown> = Promise.resolve()

self.onmessage = (e: MessageEvent<OrdenTexturasPsx>) => {
  const o = e.data
  if ('abrir' in o) {
    cola = (async () => {
      leer = leerBlob(o.abrir)
      const { default: crear } = (await import(/* @vite-ignore */ `${o.raiz}texturas.js`)) as { default: (x: object) => Promise<ModuloTexturas> }
      modulo = await crear({ locateFile: (f: string) => `${o.raiz}${f}` })
      if (!o.indice) return
      const entradas = await indiceZip(leer, o.abrir.size)
      if (!entradas) throw new Error('el .zip no se puede leer')
      const indice = indicePsx(entradas)
      if (!indice.n) throw new Error('el pack no lleva texturas de PlayStation')
      mandar({ indice }, Object.values(indice).flatMap((v) => (typeof v === 'number' ? [] : [v.buffer as ArrayBuffer])))
    })().catch((err) => mandar({ error: (err as Error)?.message ?? String(err) }))
    return
  }
  cola = cola.then(() => preparar(o))
}
