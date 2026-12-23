/**
 * Packs de texturas en HD de PlayStation (v0.101.0, petición del usuario para Xenogears), con los nombres que usa
 * DuckStation: cada imagen dice en su nombre la suma del envío de la textura a la memoria de vídeo, la de su paleta,
 * el tamaño del envío y qué trozo sustituye. Desde la v0.104.0 se ponen en el juego (src/emulador/texturasPsx.ts).
 */
import type { EntradaZip } from './zipFichero'

/** Lo que dice el nombre de una imagen */
export interface TexturaPsx {
  /** `envio`: lo que el juego manda de una vez; `pagina`: una página entera de texturas; `imagen`: un fondo, sin paleta */
  de: 'envio' | 'pagina' | 'imagen'
  /** P4, P8 o C16 (4, 8 o 16 bits por punto), con STP delante si también se dibuja semitransparente */
  modo: string
  suma: string
  paleta?: string
  /** Tamaño del envío y trozo que sustituye, en puntos de la textura */
  ancho: number
  alto: number
  x: number
  y: number
  w: number
  h: number
  /** Colores de la paleta que usa */
  desde?: number
  hasta?: number
}

const NOMBRE = /^(texupload|texpage)-(STP4|STP8|STC16|P4|P8|C16)-([0-9A-F]{16})(?:-([0-9A-F]{16}))?-(\d+)x(\d+)-(\d+)-(\d+)-(\d+)x(\d+)(?:-P(\d+)-(\d+))?$/i
const FONDO = /^vram-write-([0-9A-F]{32})$/i
const IMAGEN = /\.(png|jpe?g|webp|dds)$/i
const DE_MAC = /(^|\/)(__MACOSX|\.[^/]*)(\/|$)/

const partir = (ruta: string) => {
  const i = ruta.lastIndexOf('/') + 1
  return { carpeta: ruta.slice(0, i), fichero: ruta.slice(i) }
}

/** null si el nombre no es de una textura de DuckStation */
export function texturaPsx(ruta: string): TexturaPsx | null {
  const { fichero } = partir(ruta)
  if (!IMAGEN.test(fichero)) return null
  const n = fichero.replace(IMAGEN, '')
  const f = FONDO.exec(n)
  if (f) return { de: 'imagen', modo: 'C16', suma: f[1].toUpperCase(), ancho: 0, alto: 0, x: 0, y: 0, w: 0, h: 0 }
  const m = NOMBRE.exec(n)
  if (!m) return null
  const directo = /C16$/i.test(m[2])
  if (directo === !!m[4]) return null
  const [ancho, alto, x, y, w, h] = m.slice(5, 11).map(Number)
  return {
    de: m[1].toLowerCase() === 'texpage' ? 'pagina' : 'envio',
    modo: m[2].toUpperCase(),
    suma: m[3].toUpperCase(),
    ...(m[4] ? { paleta: m[4].toUpperCase() } : {}),
    ancho,
    alto,
    x,
    y,
    w,
    h,
    ...(m[11] ? { desde: Number(m[11]), hasta: Number(m[12]) } : {}),
  }
}

/** Lo que hace falta de un pack de PlayStation al pasarlo de .rar o .7z a .zip */
export const deTexturasPsx = (ruta: string): boolean => !DE_MAC.test(ruta) && (texturaPsx(ruta) !== null || /(^|\/)config\.ya?ml$/i.test(ruta))

/** Los colores de la paleta, dentro de ella y en orden (v0.105.0): un nombre con el rango al revés cerraba el juego */
const paletaBuena = (t: TexturaPsx): boolean => t.desde === undefined || (t.desde <= t.hasta! && t.desde <= (t.modo.endsWith('P4') ? 15 : 255))

/** Las que la app sabe poner: las de envío y las de página, en PNG, JPEG o WebP */
const seUsa = (ruta: string, t: TexturaPsx | null): t is TexturaPsx => !!t && t.de !== 'imagen' && t.w > 0 && t.h > 0 && paletaBuena(t) && t.x + t.w <= 4096 && t.y + t.h <= 512 && !/\.dds$/i.test(ruta) && !DE_MAC.test(ruta)

/** Qué pack de PlayStation lleva un .zip, por sus nombres; null si no lleva ninguna textura que se pueda poner */
export function packPsx(entradas: Pick<EntradaZip, 'nombre'>[]): { carpeta: string; imagenes: number; codigos: string[] } | null {
  const codigos = new Set<string>()
  let imagenes = 0
  let carpeta = ''
  for (const { nombre } of entradas) {
    if (!seUsa(nombre, texturaPsx(nombre))) continue
    if (!imagenes++) carpeta = partir(nombre).carpeta
    const m = /\b(S[A-Z]{3})[-_]?(\d{3})\.?(\d{2})\b/i.exec(partir(nombre).carpeta)
    if (m) codigos.add(`${m[1]}${m[2]}${m[3]}`.toUpperCase())
  }
  return imagenes ? { carpeta, imagenes, codigos: [...codigos] } : null
}

/**
 * El índice de un pack, para buscar rápido por suma. En columnas, porque un pack grande pasa de 80.000 imágenes y va de
 * un hilo a otro. Las de envío (las primeras `envios`), por orden de su suma; las de página, detrás
 */
export interface IndicePsx {
  n: number
  envios: number
  alto: Uint32Array
  bajo: Uint32Array
  /** La de la paleta */
  paletaAlto: Uint32Array
  paletaBajo: Uint32Array
  /** 0, 4 bits; 1, 8 bits; 2, 16 bits. Más 4 si lleva puntos semitransparentes */
  modo: Uint8Array
  /** Colores de la paleta que entran en su suma */
  desde: Uint8Array
  hasta: Uint8Array
  /** Trozo que sustituye, en puntos de la textura: x, y, ancho, alto */
  caja: Uint16Array
  /** Dónde está en el .zip */
  donde: Float64Array
  ocupa: Uint32Array
  metodo: Uint8Array
}

export function indicePsx(entradas: EntradaZip[]): IndicePsx {
  const vistas = new Set<string>()
  const l: { t: TexturaPsx; e: EntradaZip; a: number; b: number }[] = []
  for (const e of entradas) {
    const t = texturaPsx(e.nombre)
    if (!seUsa(e.nombre, t)) continue
    // La misma en dos carpetas (los discos de un juego): con una basta
    const fichero = partir(e.nombre).fichero.toLowerCase()
    if (vistas.has(fichero)) continue
    vistas.add(fichero)
    l.push({ t, e, a: parseInt(t.suma.slice(0, 8), 16), b: parseInt(t.suma.slice(8), 16) })
  }
  const pagina = (x: { t: TexturaPsx }) => (x.t.de === 'pagina' ? 1 : 0)
  l.sort((x, y) => pagina(x) - pagina(y) || x.a - y.a || x.b - y.b)
  const n = l.length
  const r: IndicePsx = {
    n,
    envios: l.filter((x) => !pagina(x)).length,
    alto: new Uint32Array(n),
    bajo: new Uint32Array(n),
    paletaAlto: new Uint32Array(n),
    paletaBajo: new Uint32Array(n),
    modo: new Uint8Array(n),
    desde: new Uint8Array(n),
    hasta: new Uint8Array(n),
    caja: new Uint16Array(n * 4),
    donde: new Float64Array(n),
    ocupa: new Uint32Array(n),
    metodo: new Uint8Array(n),
  }
  l.forEach(({ t, e, a, b }, i) => {
    const modo = t.modo.endsWith('P4') ? 0 : t.modo.endsWith('P8') ? 1 : 2
    r.alto[i] = a
    r.bajo[i] = b
    if (t.paleta) {
      r.paletaAlto[i] = parseInt(t.paleta.slice(0, 8), 16)
      r.paletaBajo[i] = parseInt(t.paleta.slice(8), 16)
    }
    r.modo[i] = modo | (t.modo.startsWith('ST') ? 4 : 0)
    r.desde[i] = t.desde ?? 0
    r.hasta[i] = Math.min(t.hasta ?? 255, modo ? 255 : 15)
    r.caja.set([t.x, t.y, t.w, t.h], i * 4)
    r.donde[i] = e.desde
    r.ocupa[i] = e.comprimido
    r.metodo[i] = e.metodo
  })
  return r
}
