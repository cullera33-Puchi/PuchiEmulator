/**
 * Packs de texturas en HD de PSP (v0.90.0, petición del usuario para Persona 3 Portable): un .zip como los de PPSSPP,
 * con las imágenes y un «textures.ini» que dice a qué textura del juego sustituye cada una. Va con el juego, en su
 * carpeta de OPFS, y el núcleo lo lee de ahí sin descomprimirlo.
 */
import type { ConsolaPorNombre } from './packsNombre'
import { indiceZip, leerDeZip, type LeerTrozo } from './zipFichero'

/** Cómo se cargan: `ajustadas` reduce las que tienen más detalle del que se ve con la resolución elegida */
export type TexturasPsp = 'no' | 'ajustadas' | 'completas'

export interface PackTexturas {
  /** Carpeta del .zip con las texturas, con su barra final («» si están en la raíz) */
  carpeta: string
  imagenes: number
  /** Códigos de juego que nombra el pack */
  codigos: string[]
}

const IMAGEN = /\.(png|dds|ktx2|zim)$/i
const INI = 'textures.ini'
/** Un código de juego de PSP: ULUS10512, ULES01523, NPEZ00001… */
const CODIGO = /\b([UN][A-Z]{3}\d{5})\b/g
/** Nombre de una textura suelta: 24 cifras (dirección, colores y contenido), con su nivel o sin él */
const CON_HASH = /^[0-9a-f]{24}(_\d+)?\.(png|dds|ktx2|zim)$/i

/** Los Mac añaden una copia con datos suyos de cada fichero, y hay carpetas ocultas */
const DE_MAC = /(^|\/)(__MACOSX|\.[^/]*)(\/|$)/
const sinCarpeta = (n: string) => n.slice(n.lastIndexOf('/') + 1)

/** Lo que hace falta de un pack: las imágenes y sus .ini */
export const deTexturas = (nombre: string): boolean => (IMAGEN.test(nombre) || /\.ini$/i.test(nombre)) && !DE_MAC.test(nombre)
export const esIniDeTexturas = (nombre: string): boolean => sinCarpeta(nombre).toLowerCase() === INI
/** Un fichero que solo llevan los packs: su textures.ini o una imagen con el código de la textura en el nombre */
export const nombraTexturas = (nombre: string): boolean => esIniDeTexturas(nombre) || CON_HASH.test(sinCarpeta(nombre))
export const codigosDe = (texto: string): string[] => [...new Set([...texto.toUpperCase().matchAll(CODIGO)].map((m) => m[1]))]

export type ConsolaDePack = 'psp' | 'psx' | ConsolaPorNombre

/** Lo que se sabe de un pack antes de ponerlo */
export interface PackVisto {
  consola: ConsolaDePack
  codigos: string[]
}

/** Mira un .zip y dice qué pack de texturas de PSP lleva; null si no lleva ninguno */
export async function reconocerTexturas(leer: LeerTrozo, tam: number, serie?: string): Promise<PackTexturas | null> {
  const todas = await indiceZip(leer, tam)
  if (!todas) return null
  const entradas = todas.filter((e) => !DE_MAC.test(e.nombre))
  const imagenes = entradas.filter((e) => IMAGEN.test(e.nombre))
  if (!imagenes.length) return null
  const carpetaDe = (n: string) => n.slice(0, n.lastIndexOf('/') + 1)
  const inis = entradas.filter((e) => esIniDeTexturas(e.nombre))
  // La carpeta con el código del juego y, si no, la de menos profundidad
  const orden = (c: string) => (serie && c.toUpperCase().includes(serie) ? 0 : 1000) + c.split('/').length
  let carpeta: string | undefined
  let texto = ''
  if (inis.length) {
    const ini = inis.sort((a, b) => orden(carpetaDe(a.nombre)) - orden(carpetaDe(b.nombre)))[0]
    carpeta = carpetaDe(ini.nombre)
    texto = new TextDecoder().decode(await leerDeZip(leer, ini))
  } else {
    // Sin el fichero de ajustes, valen las que llevan el código de la textura en el nombre, todas en una carpeta
    const carpetas = [...new Set(imagenes.filter((e) => CON_HASH.test(sinCarpeta(e.nombre))).map((e) => carpetaDe(e.nombre)))]
    carpeta = carpetas.sort((a, b) => orden(a) - orden(b))[0]
  }
  if (carpeta === undefined) return null
  const dentro = imagenes.filter((e) => e.nombre.startsWith(carpeta))
  if (!dentro.length) return null
  return { carpeta, imagenes: dentro.length, codigos: codigosDe(`${carpeta} ${texto}`) }
}

/** El pack nombra juegos y ninguno es este: las direcciones de memoria no coincidirán (otra región) */
export const deOtraVersion = (pack: Pick<PackTexturas, 'codigos'>, serie?: string): boolean => !!serie && pack.codigos.length > 0 && !pack.codigos.some((c) => mismoJuego(c, serie))

/** En PlayStation, cada disco de un juego lleva su código (SLUS-00664 y SLUS-00669) y el pack nombra uno */
const mismoJuego = (a: string, b: string): boolean => a === b || (/^S[A-Z]{3}\d{5}$/.test(a) && a.slice(0, 4) === b.slice(0, 4) && Math.abs(Number(a.slice(4)) - Number(b.slice(4))) <= 10)

/**
 * Cuántas veces más grande que la original puede ser una textura: con la resolución x2, más de tres veces no se nota
 * y ocupa mucho. Sin límite si se piden completas.
 */
export const escalaMaxima = (modo: TexturasPsp, factor: number): number => (modo === 'completas' ? 0 : Math.max(2, factor + 1))

/** Los juegos de su consola a los que puede ir un pack: el que nombra o, si no nombra ninguno, todos */
export function juegosParaElPack<J extends { sistema: string; serie?: string; disco?: unknown }>(juegos: J[], pack: PackVisto): J[] {
  const suyos = juegos.filter((j) => j.sistema === pack.consola && j.disco)
  // En GameCube el pack puede decir solo las tres primeras letras, iguales en todas las regiones (v0.133.0)
  if (pack.consola === 'gc') {
    const deEste = suyos.filter((j) => j.serie && pack.codigos.some((c) => c.slice(0, 3) === j.serie!.slice(0, 3)))
    return deEste.length ? deEste : suyos
  }
  // Uno de PlayStation que no se ha abierto aún no dice su código: no se descarta, pero tampoco se da por el suyo
  const nombrados = suyos.filter((j) => j.serie && pack.codigos.some((c) => mismoJuego(c, j.serie!)))
  return nombrados.length ? nombrados : suyos
}
