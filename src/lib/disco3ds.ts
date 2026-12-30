/**
 * Juegos de Nintendo 3DS (v0.89.0): cartuchos (.3ds y .cci), programas sueltos (.cxi y .app), paquetes de la tienda
 * (.cia), lo mismo comprimido por Azahar (.zcci y .zcxi) y programas de la comunidad (.3dsx). Azahar no abre los .cia:
 * hay que instalarlos. Aquí se saca de ellos el programa principal, que es un .cxi entero dentro del fichero.
 *
 * Solo valen los juegos ya descifrados: la app no lleva las claves de la consola ni las pide.
 */
import { nombreDesdeFichero } from './sistemas'

/** Extensiones de los juegos de 3DS que admite la app */
export const EXTENSIONES_3DS = ['3ds', 'cci', 'cxi', 'app', 'cia', '3dsx', 'zcci', 'zcxi', 'z3dsx', 'zcia']

export type Formato3ds = 'cci' | 'cxi' | '3dsx' | 'zcci' | 'zcxi' | 'z3dsx'

export interface Juego3ds {
  /** La extensión con la que se guarda, que es la que mira el núcleo */
  formato: Formato3ds
  /** Lo que se copia: el fichero tal cual o, de un .cia, el programa que lleva dentro */
  datos: File
  titulo?: string
  /** Código del producto («CTR-P-AXXP») */
  serie?: string
  /** Hecho solo para la New 3DS (más procesador y memoria): el núcleo se abre como esa consola */
  new3ds?: true
}

const texto = (b: Uint8Array, desde = 0, largo = b.length - desde) => String.fromCharCode(...b.subarray(desde, desde + largo))
const leer = async (f: Blob, desde: number, n: number) => new Uint8Array(await f.slice(desde, desde + n).arrayBuffer())
const vista = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength)
const alinear = (n: number, a = 64) => Math.ceil(n / a) * a

const INCOMPLETO = 'está incompleto: vuelve a copiarlo'
const CIFRADO = 'está cifrado y la app no lleva las claves de la consola. Descífralo antes en tu 3DS con GodMode9 (botón A sobre el fichero, «Decrypt file»)'

/** Nombre del juego en su ficha (SMDH), en español o, si no está, en inglés o en japonés */
export function tituloDeFicha(b: Uint8Array): string | undefined {
  if (b.length < 0x2008 || texto(b, 0, 4) !== 'SMDH') return undefined
  const utf16 = new TextDecoder('utf-16le')
  // Un bloque de 0x200 por idioma: el nombre corto (0x80 bytes), el largo y la editora. 5, español; 1, inglés
  for (const idioma of [5, 1, 0]) {
    const desde = 8 + idioma * 0x200
    const t = utf16.decode(b.subarray(desde, desde + 0x80)).split('\0')[0].replace(/\s+/g, ' ').trim()
    if (t) return t
  }
  return undefined
}

/** Un programa (NCCH) dentro de `f` a partir de `desde`: si está descifrado y lo que dice de sí */
async function programa(f: Blob, desde: number): Promise<{ vale: boolean; marcado: boolean; titulo?: string; serie?: string; new3ds?: true } | null> {
  const c = await leer(f, desde, 0x200)
  if (c.length < 0x200 || texto(c, 0x100, 4) !== 'NCCH') return null
  const serie = texto(c, 0x150, 16).split('\0')[0].trim()
  const marcado = (c[0x18f] & 4) !== 0
  // La cabecera del ExeFS: hasta diez ficheros, con su nombre (8 bytes), su posición y su tamaño
  const unidad = 0x200 * 2 ** c[0x18e]
  const exefs = desde + vista(c).getUint32(0x1a0, true) * unidad
  const e = await leer(f, exefs, 0x200)
  let titulo: string | undefined
  // Los hechos solo para la New 3DS llevan «KTR» en el código o la marca 0x1000 en su ficha
  let nueva = serie.startsWith('KTR-')
  let legible = false
  if (e.length === 0x200) {
    for (let i = 0; i < 10; i++) {
      const nombre = texto(e, i * 16, 8).replace(/\0+$/, '')
      if (nombre === '.code' || nombre === 'icon') legible = true
      if (nombre !== 'icon') continue
      const ficha = await leer(f, exefs + 0x200 + vista(e).getUint32(i * 16 + 8, true), 0x2040)
      titulo = tituloDeFicha(ficha)
      if (titulo && ficha.length >= 0x202c && vista(ficha).getUint32(0x2028, true) & 0x1000) nueva = true
    }
  }
  return { vale: marcado || legible, marcado, ...(titulo ? { titulo } : {}), ...(/^[A-Z0-9-]{4,16}$/.test(serie) ? { serie } : {}), ...(nueva ? { new3ds: true as const } : {}) }
}

/**
 * El fichero con la marca de «sin cifrar» puesta (en el byte 0x18F del programa). Algunas copias descifradas la
 * dejan sin poner y Azahar las da por cifradas. No lee el fichero: lo monta con sus trozos
 */
async function conMarca(f: Blob, programaEn: number, nombre: string): Promise<File> {
  const en = programaEn + 0x18f
  const byte = (await leer(f, en, 1))[0]
  return new File([f.slice(0, en), new Uint8Array([byte | 4]), f.slice(en + 1)], nombre)
}

/** Dónde está el programa principal de un .cia y qué es, o el motivo por el que no se abre */
async function dentroDelCia(f: File): Promise<{ desde: number; tam: number } | { motivo: string } | null> {
  const c = await leer(f, 0, 0x2020)
  if (c.length < 0x2020) return null
  const v = vista(c)
  if (v.getUint32(0, true) !== 0x2020) return null
  const tmdEn = alinear(0x2020) + alinear(v.getUint32(8, true)) + alinear(v.getUint32(12, true))
  const tamTmd = v.getUint32(16, true)
  if (tamTmd > 1024 * 1024 || tmdEn + tamTmd > f.size) return null
  const tmd = await leer(f, tmdEn, tamTmd)
  const t = vista(tmd)
  // La firma ocupa según su tipo; detrás va la cabecera, con el título (0x4C) y la lista de contenidos
  const firma = ({ 0x10003: 0x240, 0x10004: 0x140, 0x10005: 0x80 } as Record<number, number>)[tmd.length > 4 ? t.getUint32(0) : 0]
  const lista = (firma ?? 0) + 0xc4 + 64 * 0x24
  if (!firma || tmd.length < lista + 0x30) return null
  const clase = t.getUint32(firma + 0x4c)
  if (clase === 0x0004000e) return { motivo: 'es una actualización, no un juego, y la app aún no las instala' }
  if (clase === 0x0004008c) return { motivo: 'es un contenido adicional, no un juego, y la app aún no los instala' }
  if (clase >>> 15 === 0x00048000 >>> 15) return { motivo: 'es un programa de Nintendo DSi, no de 3DS' }
  const desde = tmdEn + alinear(tamTmd)
  // Algunos programas descifran el paquete y dejan la marca puesta: manda lo que hay dentro (v0.90.0)
  if (t.getUint16(lista + 6) & 1 && texto(await leer(f, desde, 0x104), 0x100, 4) !== 'NCCH') return { motivo: CIFRADO }
  return { desde, tam: Number(t.getBigUint64(lista + 8)) }
}

/** Si un fichero es un juego de 3DS: lo que hay que copiar, el motivo por el que no se abre o null si no lo es */
export async function reconocer3ds(f: File): Promise<Juego3ds | { motivo: string } | null> {
  try {
    const c = await leer(f, 0, 0x200)
    if (c.length < 0x40) return null
    const inicio = texto(c, 0, 4)
    if (inicio === '3DSX') return { formato: '3dsx', datos: f }
    if (inicio === 'Z3DS') {
      const dentro = texto(c, 4, 4)
      const formato = ({ NCSD: 'zcci', NCCH: 'zcxi', '3DSX': 'z3dsx' } as Record<string, Formato3ds>)[dentro]
      return formato ? { formato, datos: f } : { motivo: 'es un paquete comprimido (.zcia). Descomprímelo antes en Azahar, en un ordenador' }
    }
    let formato: Formato3ds = 'cxi'
    let desde = 0
    let datos: File = f
    if (texto(c, 0x100, 4) === 'NCSD') {
      formato = 'cci'
      desde = vista(c).getUint32(0x120, true) * 0x200
      // Las copias recortadas quitan el relleno del final, no el programa (v0.94.1)
      if (desde + vista(c).getUint32(0x124, true) * 0x200 > f.size) return { motivo: INCOMPLETO }
    } else if (texto(c, 0x100, 4) !== 'NCCH') {
      const cia = await dentroDelCia(f)
      if (!cia || 'motivo' in cia) return cia
      if (cia.desde + cia.tam > f.size) return { motivo: INCOMPLETO }
      datos = new File([f.slice(cia.desde, cia.desde + cia.tam)], f.name)
    }
    const p = await programa(datos, desde)
    // Con todo cifrado, ni siquiera se lee la cabecera del programa
    if (!p) return { motivo: CIFRADO }
    if (!p.vale) return { motivo: CIFRADO }
    return { formato, datos: p.marcado ? datos : await conMarca(datos, desde, f.name), ...(p.titulo ? { titulo: p.titulo } : {}), ...(p.serie ? { serie: p.serie } : {}), ...(p.new3ds ? { new3ds: true as const } : {}) }
  } catch {
    return null
  }
}

/** Lo que se dice de un fichero que no se reconoce */
export const NO_ES_3DS = 'no es un juego de Nintendo 3DS (.3ds, .cci, .cxi, .app o .cia) o está dañado'

/** El nombre en la biblioteca: el del fichero o, si no dice nada («00000000.app», «CTR-P-AXXP.3ds»), el del juego */
export function nombreDeJuego3ds(d: { nombreFichero: string; titulo?: string }): string {
  const nombre = nombreDesdeFichero(d.nombreFichero)
  const generico = /^[0-9a-f]{8,16}(?:[\s_\-.].*)?$/i.test(nombre) || /^(ctr|ktr)-[a-z0-9]-[a-z0-9]{4}/i.test(nombre) || /^(game|juego|content|contenido|3ds|rom)[\s_\-]*\d*$/i.test(nombre)
  return generico && d.titulo ? d.titulo : nombre
}
