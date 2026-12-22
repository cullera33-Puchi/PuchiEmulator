/**
 * Discos de PSP (v0.88.0): ISO, CSO (la ISO comprimida por bloques), CHD y PBP (los juegos de la tienda de Sony).
 * Se reconocen por el descriptor de volumen («PSP GAME») y dicen su nombre y su código en PARAM.SFO.
 */
import { inflateSync } from 'fflate'
import { nombreDesdeFichero } from './sistemas'

const texto = (b: Uint8Array, desde = 0, largo = b.length - desde) => String.fromCharCode(...b.subarray(desde, desde + largo))

/** Lee `n` sectores de 2048 bytes desde uno dado */
type Lector = (sector: number, n?: number) => Promise<Uint8Array>

/** Lector de una ISO: tal cual */
const lectorIso = (f: File): Lector => async (sector, n = 1) => new Uint8Array(await f.slice(sector * 2048, (sector + n) * 2048).arrayBuffer())

/**
 * Lector de un CSO: cabecera de 24 bytes («CISO», tamaño de la ISO y del bloque), un índice con la posición de
 * cada bloque y los bloques, comprimidos (deflate sin cabecera) o tal cual (el bit alto de su posición)
 */
async function lectorCso(f: File): Promise<Lector | null> {
  const cab = new DataView(await f.slice(0, 24).arrayBuffer())
  if (cab.byteLength < 24) return null
  const total = Number(cab.getBigUint64(8, true))
  const bloque = cab.getUint32(16, true)
  const desplaza = cab.getUint8(21)
  // La GameCube tiene otro formato con la misma marca (CISO, con bloques de 2 MB y sin índice de este tipo)
  if (bloque < 2048 || bloque > 65536 || bloque % 2048 || !total || desplaza > 11) return null
  const leerBloque = async (k: number): Promise<Uint8Array> => {
    const indice = new DataView(await f.slice(24 + k * 4, 24 + k * 4 + 8).arrayBuffer())
    const a = indice.getUint32(0, true)
    const desde = (a & 0x7fffffff) * 2 ** desplaza
    const hasta = (indice.getUint32(4, true) & 0x7fffffff) * 2 ** desplaza
    const datos = new Uint8Array(await f.slice(desde, a & 0x80000000 ? desde + bloque : hasta).arrayBuffer())
    return a & 0x80000000 ? datos : inflateSync(datos, { out: new Uint8Array(bloque) })
  }
  return async (sector, n = 1) => {
    const salida = new Uint8Array(n * 2048)
    for (let i = 0; i < n; i++) {
      const b = await leerBloque(Math.floor(((sector + i) * 2048) / bloque))
      const dentro = ((sector + i) * 2048) % bloque
      salida.set(b.subarray(dentro, dentro + 2048), i * 2048)
    }
    return salida
  }
}

/** Un fichero del disco por su ruta («PSP_GAME/PARAM.SFO»), o null. Como mucho, `maximo` bytes */
async function ficheroDeIso(leer: Lector, ruta: string, maximo = 65536): Promise<Uint8Array | null> {
  const pvd = await leer(16)
  if (texto(pvd, 1, 5) !== 'CD001') return null
  let dv = new DataView(pvd.buffer, pvd.byteOffset, pvd.byteLength)
  let sector = dv.getUint32(158, true)
  let tam = dv.getUint32(166, true)
  const partes = ruta.toUpperCase().split('/')
  for (let k = 0; k < partes.length; k++) {
    const carpeta = await leer(sector, Math.max(1, Math.min(16, Math.ceil(tam / 2048))))
    dv = new DataView(carpeta.buffer, carpeta.byteOffset, carpeta.byteLength)
    let hallado = false
    for (let i = 0; i < carpeta.length; ) {
      const largo = carpeta[i]
      // Los registros no cruzan de un sector al siguiente: el resto del sector va a cero
      if (!largo) {
        i = (Math.floor(i / 2048) + 1) * 2048
        continue
      }
      if (texto(carpeta, i + 33, carpeta[i + 32]).toUpperCase().replace(/;\d+$/, '') === partes[k]) {
        sector = dv.getUint32(i + 2, true)
        tam = dv.getUint32(i + 10, true)
        hallado = true
        break
      }
      i += largo
    }
    if (!hallado) return null
  }
  const n = Math.min(tam, maximo)
  return (await leer(sector, Math.max(1, Math.ceil(n / 2048)))).subarray(0, n)
}

/** Los datos de un PARAM.SFO: textos y números por su nombre */
export function leerSfo(b: Uint8Array): Record<string, string | number> {
  const salida: Record<string, string | number> = {}
  if (b.length < 20 || texto(b, 0, 4) !== '\0PSF') return salida
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const claves = dv.getUint32(8, true)
  const datos = dv.getUint32(12, true)
  const n = Math.min(dv.getUint32(16, true), 256)
  const utf8 = new TextDecoder()
  const hastaCero = (desde: number, maximo: number) => {
    let i = desde
    while (i < b.length && i < desde + maximo && b[i]) i++
    return utf8.decode(b.subarray(desde, i))
  }
  for (let k = 0; k < n; k++) {
    const e = 20 + k * 16
    if (e + 16 > b.length) break
    const clave = hastaCero(claves + dv.getUint16(e, true), 64)
    const tipo = dv.getUint16(e + 2, true)
    const donde = datos + dv.getUint32(e + 12, true)
    if (tipo === 0x404 && donde + 4 <= b.length) salida[clave] = dv.getUint32(donde, true)
    else if (tipo === 0x204 || tipo === 4) salida[clave] = hastaCero(donde, dv.getUint32(e + 4, true))
  }
  return salida
}

export interface InfoPsp {
  titulo?: string
  serie?: string
}

const datosDe = (sfo: Record<string, string | number>): InfoPsp => {
  const titulo = typeof sfo.TITLE === 'string' ? sfo.TITLE.replace(/\s+/g, ' ').trim() : ''
  const serie = typeof sfo.DISC_ID === 'string' ? sfo.DISC_ID.trim().toUpperCase() : ''
  return { ...(titulo ? { titulo } : {}), ...(/^[A-Z]{4}\d{5}$/.test(serie) ? { serie } : {}) }
}

/** Si una ISO o un CSO es de PSP, y lo que dice de sí; null si no lo es */
export async function reconocerDiscoPsp(f: File): Promise<(InfoPsp & { formato: 'iso' | 'cso' }) | null> {
  try {
    const cso = texto(new Uint8Array(await f.slice(0, 4).arrayBuffer())) === 'CISO'
    const leer = cso ? await lectorCso(f) : lectorIso(f)
    if (!leer) return null
    const pvd = await leer(16)
    if (texto(pvd, 1, 5) !== 'CD001' || texto(pvd, 8, 32).trim() !== 'PSP GAME') return null
    const sfo = await ficheroDeIso(leer, 'PSP_GAME/PARAM.SFO').catch(() => null)
    return { formato: cso ? 'cso' : 'iso', ...(sfo ? datosDe(leerSfo(sfo)) : {}) }
  } catch {
    return null
  }
}

/**
 * De qué es un PBP: los clásicos de PlayStation (categoría «ME» en su PARAM.SFO) o un juego de PSP; null si no
 * lo dice. La posición de PARAM.SFO va en el byte 8 y la del siguiente fichero, en el 12
 */
export async function reconocerPbp(f: File): Promise<(InfoPsp & { consola: 'psx' | 'psp' }) | null> {
  try {
    const cab = new DataView(await f.slice(0, 40).arrayBuffer())
    const desde = cab.getUint32(8, true)
    const hasta = cab.getUint32(12, true)
    const sfo = leerSfo(new Uint8Array(await f.slice(desde, Math.min(hasta, desde + 65536)).arrayBuffer()))
    if (typeof sfo.CATEGORY !== 'string') return null
    return { consola: sfo.CATEGORY === 'ME' ? 'psx' : 'psp', ...datosDe(sfo) }
  } catch {
    return null
  }
}

/** El nombre en la biblioteca: el del fichero o, si no dice nada («EBOOT.PBP», «ULES00151.iso»), el del juego */
export function nombreDeDiscoPsp(d: { nombreFichero: string; titulo?: string; serie?: string }): string {
  const nombre = nombreDesdeFichero(d.nombreFichero)
  const generico = /^[a-z]{4}[\s_\-]?\d{5}$/i.test(nombre) || /^(eboot|game|juego|disco|disc|image|imagen|psp|umd)[\s_\-]*\d*$/i.test(nombre)
  return generico && d.titulo ? d.titulo : nombre
}
