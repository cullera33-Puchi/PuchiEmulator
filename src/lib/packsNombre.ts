/**
 * Packs de texturas en HD de PlayStation 2, los de PCSX2, y de GameCube, los de Dolphin (v0.133.0, petición del usuario para
 * Gran Turismo 4 y F-Zero GX). No llevan fichero de ajustes: el nombre de cada imagen dice a qué textura del juego
 * sustituye, por la suma de su contenido. El núcleo calcula el nombre de cada textura (nucleos/ps2/gs/PuchiHdPs2.inc y el
 * parche de Dolphin) y aquí se busca. Como va por el contenido, un pack sirve para todas las versiones de un juego.
 */

export type ConsolaPorNombre = 'ps2' | 'gc'

const IMAGEN = /\.(png|dds)$/i
/** Copias de los Mac, carpetas ocultas y las texturas que saca el propio PCSX2 sin cambiar */
const SOBRA = /(^|\/)(__MACOSX|\.[^/]*|dumps)(\/|$)/i
/** Contenido, paleta, zona y formato. La zona puede ir como medida o, en los packs antiguos, con sus cuatro lados */
const PS2 = /^([0-9a-f]{6,16})(?:-([0-9a-f]{1,16}))?(?:-r(\d{1,4}x\d{1,4}|[0-9a-f]{1,16}))?-([0-9a-f]{8})$/i
/** Medida, contenido, paleta y formato; «$» vale por cualquiera */
const GC = /^tex1_(\d+)x(\d+)(_m)?_([0-9a-f]{16}|\$)(?:_([0-9a-f]{16}|\$))?_(\d+)(?:_arb)?$/i

/** Un nivel suelto de una textura con niveles propios («_arb»): los de lejos no son la de cerca más pequeña, sino otro dibujo */
const NIVEL_PROPIO = /_arb_mip\d+\.(png|dds)$/i

const sinCeros = (hex: string): string => hex.toLowerCase().replace(/^0+(?=.)/, '')
const nombreDe = (ruta: string): string => ruta.slice(ruta.lastIndexOf('/') + 1).replace(IMAGEN, '')

function zona(r: string): string {
  if (r.includes('x')) return r
  // Desde y hasta de cada eje, en 16 bits cada uno: x en la mitad baja e y en la alta
  const h = r.toLowerCase().padStart(16, '0')
  const n = (i: number) => parseInt(h.slice(i, i + 4), 16)
  return `${n(8) - n(12)}x${n(0) - n(4)}`
}

/**
 * El nombre de una textura como lo pide el núcleo; null si no lo es. Los niveles sueltos («_mip1») no cuentan: la app hace
 * los suyos, salvo en las de niveles propios de GameCube (`indicePorNombre`)
 */
export function claveDe(consola: ConsolaPorNombre, ruta: string): string | null {
  if (!IMAGEN.test(ruta) || SOBRA.test(ruta)) return null
  const n = nombreDe(ruta)
  if (consola === 'gc') {
    const m = GC.exec(n)
    if (!m || (m[4] === '$' && (!m[5] || m[5] === '$'))) return null
    return n.toLowerCase().replace(/_arb$/, '')
  }
  const m = PS2.exec(n)
  if (!m) return null
  // El bit 14 no dice nada de la textura
  const bits = ((parseInt(m[4], 16) & ~0x4000) >>> 0).toString(16).padStart(8, '0')
  return `${sinCeros(m[1])}${m[2] ? `-${sinCeros(m[2])}` : ''}${m[3] ? `-r${zona(m[3])}` : ''}-${bits}`
}

const CODIGO: Record<ConsolaPorNombre, RegExp> = {
  // «SCES-51719», «SCES_517.19» o «SCES51719», al principio del nombre de una carpeta
  ps2: /(?:^|\/)(S[A-Z]{3})[-_]?(\d{3})\.?(\d{2})(?![0-9])[^/]*(?=\/)/gi,
  // El del disco, de seis letras y números, o las tres primeras, que valen para todas las regiones
  gc: /(?:^|\/)([GD][A-Z0-9]{2}(?:[A-Z][A-Z0-9]{2})?)(?=\/)/g,
}

/** Los códigos de juego que hay en las carpetas de una ruta */
export const codigosDeRuta = (consola: ConsolaPorNombre, ruta: string): string[] => [...ruta.matchAll(CODIGO[consola])].map((m) => m.slice(1).join('').toUpperCase())

/** Lo que hace falta de un pack al pasarlo de .rar o .7z a .zip */
export const deTexturasPorNombre = (consola: ConsolaPorNombre, ruta: string): boolean => claveDe(consola, ruta) !== null || (consola === 'gc' && NIVEL_PROPIO.test(ruta) && !SOBRA.test(ruta))

/** Qué pack de esa consola lleva un .zip, por sus nombres; null si ninguno */
export function packPorNombre(consola: ConsolaPorNombre, entradas: { nombre: string }[]): { carpeta: string; imagenes: number; codigos: string[] } | null {
  const claves = new Set<string>()
  const codigos = new Set<string>()
  for (const { nombre } of entradas) {
    const c = claveDe(consola, nombre)
    if (!c) continue
    claves.add(c)
    for (const x of codigosDeRuta(consola, nombre)) codigos.add(x)
  }
  return claves.size ? { carpeta: '', imagenes: claves.size, codigos: [...codigos] } : null
}

/** Dónde está una textura del pack. `mips`, sus niveles propios, del primero reducido en adelante (v0.134.0) */
export interface SitioTextura<E> {
  pack: number
  entrada: E
  mips?: E[]
}

/**
 * Dónde está cada textura. `packs`, el principal y los que van encima, en orden: la última que llega manda. Dentro de uno, si
 * hay varias carpetas de juego, la de este disco. Las de GameCube con niveles propios («_arb»: las zonas de curación de
 * F-Zero GX cambian de color con la distancia) llevan los suyos, y sin ellos se queda la del juego
 */
export function indicePorNombre<E extends { nombre: string }>(consola: ConsolaPorNombre, packs: E[][], serie = ''): Map<string, SitioTextura<E>> {
  const indice = new Map<string, SitioTextura<E>>()
  const suyo = serie.toUpperCase()
  packs.forEach((entradas, pack) => {
    const deEste = new Set<string>()
    const sinExtension = (ruta: string) => ruta.replace(IMAGEN, '').toLowerCase()
    const propios = new Map(consola === 'gc' ? entradas.filter((e) => NIVEL_PROPIO.test(e.nombre)).map((e) => [sinExtension(e.nombre), e]) : [])
    for (const entrada of entradas) {
      const clave = claveDe(consola, entrada.nombre)
      if (!clave) continue
      let mips: E[] | undefined
      if (consola === 'gc' && /_arb$/.test(sinExtension(entrada.nombre))) {
        mips = []
        for (let e; (e = propios.get(`${sinExtension(entrada.nombre)}_mip${mips.length + 1}`)); ) mips.push(e)
        if (!mips.length) continue
      }
      const propia = !!suyo && codigosDeRuta(consola, entrada.nombre).some((c) => suyo.startsWith(c))
      const antes = indice.get(clave)
      if (antes?.pack === pack && !(propia && !deEste.has(clave))) continue
      if (propia) deEste.add(clave)
      indice.set(clave, { pack, entrada, ...(mips ? { mips } : {}) })
    }
  })
  return indice
}
