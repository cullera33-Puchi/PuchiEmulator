/**
 * Traducción de un juego de PS Vita (v0.185.0): un fichero con las diferencias entre los ficheros del juego y los
 * traducidos. No lleva nada del juego. La app rehace los que cambian a partir de la copia del usuario y los deja en su
 * propio fichero, al lado del juego, que no se toca: quitarla es borrar ese fichero.
 *
 * El fichero: gzip de «PUCHTRAD», la versión, el largo de la cabecera, la cabecera en JSON y las órdenes de cada pieza,
 * seguidas. Una pieza va en un sitio del fichero nuevo y sale de un trozo del original, a veces comprimido.
 */
import { Crc32 } from './crc32'
import type { EntradaPaquete } from './paqueteVita'

const MAGIA = 'PUCHTRAD'
const VERSION = 1
/** Nada legítimo se acerca: evita que un fichero estropeado pida toda la memoria */
const MAXIMO_PIEZA = 64 * 1048576

/** [sitio en el fichero nuevo, desde y largo en el original, lo que ocupa suelto si va comprimido, tamaño, crc32, bytes de órdenes] */
type Pieza = [en: number, desde: number, largo: number, suelto: number, tam: number, crc: number, ordenes: number]

export interface FicheroTraducido {
  ruta: string
  /** Lo que ocupa en la copia del usuario y lo que ocupará */
  antes: number
  tam: number
  piezas: Pieza[]
}

export interface Traduccion {
  serie: string
  idioma: string
  nombre: string
  ficheros: FicheroTraducido[]
  ordenes: Uint8Array
}

/** Dónde queda cada trozo cambiado: [sitio en el fichero nuevo, sitio en el de la traducción, largo] */
export interface CapaFichero {
  ruta: string
  antes: number
  tam: number
  trozos: [number, number, number][]
}

export const MENSAJE_NO_ES = 'Ese fichero no es una traducción para la app.'
const OTRA_COPIA = 'Esta traducción es para otra versión del juego: no coincide con los datos de tu copia.'

const esObjeto = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null

/** Si un fichero puede ser una traducción, por su nombre: dentro va comprimido */
export const pareceTraduccion = (nombre: string) => /\.puchitrad$/i.test(nombre)

export async function leerTraduccion(f: Blob): Promise<Traduccion> {
  let datos: Uint8Array
  try {
    datos = new Uint8Array(await new Response(f.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
  } catch {
    throw new Error(MENSAJE_NO_ES)
  }
  const texto = (a: number, b: number) => new TextDecoder().decode(datos.subarray(a, b))
  if (datos.length < 16 || texto(0, 8) !== MAGIA) throw new Error(MENSAJE_NO_ES)
  const v = new DataView(datos.buffer, datos.byteOffset)
  if (v.getUint32(8, true) !== VERSION) throw new Error('Esta traducción necesita una versión más nueva de la app.')
  const fin = 16 + v.getUint32(12, true)
  let c: unknown
  try {
    c = JSON.parse(texto(16, fin))
  } catch {
    throw new Error('El fichero de la traducción está incompleto.')
  }
  if (!esObjeto(c) || typeof c.serie !== 'string' || typeof c.nombre !== 'string' || !Array.isArray(c.ficheros)) throw new Error(MENSAJE_NO_ES)
  // Un fichero mal hecho se dice con sus palabras, y uno que no cambia nada no es una traducción (v0.195.0)
  const vale = (x: unknown): x is FicheroTraducido => esObjeto(x) && typeof x.ruta === 'string' && Number.isSafeInteger(x.antes) && Number.isSafeInteger(x.tam) && Array.isArray(x.piezas) && x.piezas.every(Array.isArray)
  if (!c.ficheros.length || !c.ficheros.every(vale)) throw new Error(MENSAJE_NO_ES)
  const ficheros = c.ficheros as FicheroTraducido[]
  let total = 0
  for (const x of ficheros) {
    let en = 0
    for (const p of x.piezas) {
      if (p.length !== 7 || !p.every((n) => Number.isSafeInteger(n) && n >= 0) || p[0] < en || p[0] + p[4] > x.tam || p[1] + p[2] > x.antes || Math.max(p[2], p[3], p[4]) > MAXIMO_PIEZA) throw new Error(MENSAJE_NO_ES)
      en = p[0] + p[4]
      total += p[6]
    }
  }
  if (datos.length - fin !== total) throw new Error('El fichero de la traducción está incompleto.')
  return { serie: c.serie, idioma: typeof c.idioma === 'string' ? c.idioma : '', nombre: c.nombre, ficheros, ordenes: datos.subarray(fin) }
}

/** Un fichero comprimido con CRILAYLA (los paquetes .cpk), que se lee de atrás adelante; los 256 primeros van aparte */
export function descomprimirCri(d: Uint8Array): Uint8Array {
  const v = new DataView(d.buffer, d.byteOffset, d.byteLength)
  if (d.length < 16 || new TextDecoder().decode(d.subarray(0, 8)) !== 'CRILAYLA') throw new Error(OTRA_COPIA)
  const suelto = v.getUint32(8, true)
  const largo = v.getUint32(12, true)
  if (suelto > MAXIMO_PIEZA || 16 + largo + 256 > d.length) throw new Error(OTRA_COPIA)
  const s = new Uint8Array(256 + suelto)
  s.set(d.subarray(16 + largo, 16 + largo + 256))
  let en = 16 + largo - 1
  let bits = 0
  let quedan = 0
  const saca = (n: number) => {
    let r = 0
    while (n) {
      if (!quedan) {
        if (en < 16) throw new Error(OTRA_COPIA)
        bits = d[en--]
        quedan = 8
      }
      const t = Math.min(n, quedan)
      r = (r << t) | ((bits >> (quedan - t)) & ((1 << t) - 1))
      quedan -= t
      n -= t
    }
    return r
  }
  const PASOS = [2, 3, 5]
  for (let o = s.length - 1; o >= 256; ) {
    if (!saca(1)) {
      s[o--] = saca(8)
      continue
    }
    const atras = saca(13) + 3
    let n = 3
    let i = 0
    for (; i < 3; i++) {
      const t = saca(PASOS[i])
      n += t
      if (t !== (1 << PASOS[i]) - 1) break
    }
    if (i === 3) {
      let t: number
      do n += t = saca(8)
      while (t === 255)
    }
    if (o + atras >= s.length) throw new Error(OTRA_COPIA)
    for (; n > 0 && o >= 256; n--, o--) s[o] = s[o + atras]
  }
  return s
}

/** Aplica las órdenes de una pieza: «pon estos bytes» y «copia estos del original», por turnos */
export function aplicarOrdenes(original: Uint8Array, ordenes: Uint8Array, tam: number): Uint8Array {
  const s = new Uint8Array(tam)
  let i = 0
  let o = 0
  let fin = 0
  const numero = () => {
    let v = 0
    let por = 1
    for (;;) {
      if (i >= ordenes.length) throw new Error('El fichero de la traducción está incompleto.')
      const x = ordenes[i++]
      v += (x & 127) * por
      por *= 128
      if (x < 128) return v
    }
  }
  while (i < ordenes.length) {
    const n = numero()
    if (o + n > tam || i + n > ordenes.length) throw new Error('El fichero de la traducción está incompleto.')
    s.set(ordenes.subarray(i, i + n), o)
    i += n
    o += n
    if (i >= ordenes.length) break
    const copia = numero()
    const salto = numero()
    fin += salto % 2 ? -(salto + 1) / 2 : salto / 2
    if (fin < 0 || fin + copia > original.length || o + copia > tam) throw new Error(OTRA_COPIA)
    s.set(original.subarray(fin, fin + copia), o)
    fin += copia
    o += copia
  }
  return s
}

const crc = (d: Uint8Array) => {
  const c = new Crc32()
  c.actualizar(d)
  return c.resumen() >>> 0
}

/**
 * Rehace los ficheros traducidos con la copia del usuario y los va dando para escribirlos seguidos. Cada pieza se
 * comprueba: con otra versión del juego falla antes de dejar nada a medias en uso
 */
export async function rehacerTraduccion(t: Traduccion, paquete: Blob, entradas: readonly EntradaPaquete[], serie: string, escribir: (d: Uint8Array) => void, alProgreso?: (hecho: number, total: number) => void): Promise<CapaFichero[]> {
  if (t.serie !== serie) throw new Error(`Esta traducción es para otro juego (${t.serie}).`)
  const total = t.ficheros.reduce((n, f) => n + f.piezas.length, 0)
  const capas: CapaFichero[] = []
  let orden = 0
  let escrito = 0
  let hechas = 0
  for (const f of t.ficheros) {
    const e = entradas.find((x) => x.ruta.toLowerCase() === f.ruta.toLowerCase())
    if (!e || e.tam !== f.antes) throw new Error(OTRA_COPIA)
    const trozos: CapaFichero['trozos'] = []
    for (const [en, desde, largo, suelto, tam, suma, ordenes] of f.piezas) {
      const bruto = new Uint8Array(await paquete.slice(e.desde + desde, e.desde + desde + largo).arrayBuffer())
      const original = suelto ? descomprimirCri(bruto) : bruto
      if (suelto && original.length !== suelto) throw new Error(OTRA_COPIA)
      const nuevo = aplicarOrdenes(original, t.ordenes.subarray(orden, orden + ordenes), tam)
      if (crc(nuevo) !== suma) throw new Error(OTRA_COPIA)
      orden += ordenes
      // Lo que va detrás del final del original no deja huecos: todo queda en un solo trozo
      const u = trozos.at(-1)
      const hueco = u ? en - (u[0] + u[2]) : -1
      if (u && hueco >= 0 && hueco < 4096 && u[0] >= f.antes) {
        if (hueco) escribir(new Uint8Array(hueco))
        escrito += hueco
        u[2] += hueco + tam
      } else trozos.push([en, escrito, tam])
      escribir(nuevo)
      escrito += tam
      alProgreso?.(++hechas, total)
    }
    capas.push({ ruta: e.ruta, antes: f.antes, tam: f.tam, trozos })
  }
  return capas
}

/**
 * Un fichero del juego con sus trozos cambiados encima. Tiene de un Blob lo que usa el núcleo: `size` y `slice`. Donde
 * no hay nada (el relleno entre el final del original y lo nuevo) son ceros
 */
export class FicheroConCapa {
  readonly size: number
  private partes: { desde: number; hasta: number; de: Blob | null; en: number }[] = []

  constructor(original: Blob, traduccion: Blob, capa: CapaFichero) {
    this.size = capa.tam
    const relleno = (a: number, b: number) => {
      const corte = Math.min(b, original.size)
      if (a < corte) this.partes.push({ desde: a, hasta: corte, de: original, en: a })
      if (Math.max(a, original.size) < b) this.partes.push({ desde: Math.max(a, original.size), hasta: b, de: null, en: 0 })
    }
    let p = 0
    for (const [en, desde, largo] of capa.trozos) {
      relleno(p, en)
      this.partes.push({ desde: en, hasta: en + largo, de: traduccion, en: desde })
      p = en + largo
    }
    relleno(p, capa.tam)
  }

  slice(desde = 0, hasta = this.size): Blob {
    const a = Math.max(0, desde)
    const b = Math.min(hasta, this.size)
    const trozos: BlobPart[] = []
    // Casi todas las lecturas caen dentro de una parte: se devuelve su trozo, sin juntar nada
    for (const p of this.partes) {
      if (p.hasta <= a) continue
      if (p.desde >= b) break
      const x = Math.max(a, p.desde)
      const y = Math.min(b, p.hasta)
      trozos.push(p.de ? p.de.slice(p.en + x - p.desde, p.en + y - p.desde) : new Uint8Array(y - x))
    }
    return trozos.length === 1 && trozos[0] instanceof Blob ? trozos[0] : new Blob(trozos)
  }
}

/** El fichero de la traducción ya rehecha: los trozos seguidos, las capas en JSON, su largo y la marca */
export function finalDeCapas(capas: readonly CapaFichero[]): Uint8Array {
  const j = new TextEncoder().encode(JSON.stringify(capas))
  const s = new Uint8Array(j.length + 12)
  s.set(j)
  new DataView(s.buffer).setUint32(j.length, j.length, true)
  s.set(new TextEncoder().encode(MAGIA), j.length + 4)
  return s
}

export async function capasDeFichero(f: Blob): Promise<CapaFichero[]> {
  const mal = () => new Error('La traducción está incompleta: quítala y vuelve a añadirla.')
  if (f.size < 12) throw mal()
  const final = new Uint8Array(await f.slice(f.size - 12).arrayBuffer())
  const largo = new DataView(final.buffer).getUint32(0, true)
  if (new TextDecoder().decode(final.subarray(4)) !== MAGIA || largo > f.size - 12) throw mal()
  return JSON.parse(await f.slice(f.size - 12 - largo, f.size - 12).text()) as CapaFichero[]
}
