/**
 * Partidas que el núcleo guarda como carpetas con ficheros: las tarjetas de memoria de PlayStation 2 (Play!) y,
 * desde la v0.88.0, los datos guardados de la PSP (PPSSPP). Van a la app en un solo bloque de bytes.
 */
export interface EntradaTarjeta {
  ruta: string
  /** Sin datos, una carpeta */
  datos?: Uint8Array
}

interface Ficheros {
  readdir(ruta: string): string[]
  stat(ruta: string): { mode: number }
  isDir(modo: number): boolean
  readFile(ruta: string): Uint8Array
}

/** Lo que hay dentro de una carpeta, con las rutas a partir de `relativa` */
export function entradasDeCarpeta(fs: Ficheros, carpeta: string, relativa = ''): EntradaTarjeta[] {
  const entradas: EntradaTarjeta[] = []
  for (const nombre of fs.readdir(carpeta).sort()) {
    if (nombre === '.' || nombre === '..') continue
    const ruta = `${carpeta}/${nombre}`
    const rel = relativa ? `${relativa}/${nombre}` : nombre
    if (fs.isDir(fs.stat(ruta).mode)) entradas.push({ ruta: rel }, ...entradasDeCarpeta(fs, ruta, rel))
    else entradas.push({ ruta: rel, datos: fs.readFile(ruta) })
  }
  return entradas
}

/**
 * Cómo están los ficheros de una carpeta, sin leerlos (v0.89.0): su ruta, su tamaño y cuándo se escribieron por última
 * vez. `ultimo` es la hora de la escritura más reciente: lo leído en ese mismo momento podría no estar completo
 */
export function firmaDeCarpeta(fs: Pick<Ficheros, 'readdir' | 'isDir'> & { stat(ruta: string): { mode: number; size?: number; mtime?: Date | number } }, carpeta: string): { texto: string; ultimo: number } {
  let texto = ''
  let ultimo = 0
  const ver = (c: string) => {
    for (const nombre of fs.readdir(c)) {
      if (nombre === '.' || nombre === '..') continue
      const ruta = `${c}/${nombre}`
      const s = fs.stat(ruta)
      const hora = Number(s.mtime ?? 0)
      if (hora > ultimo) ultimo = hora
      if (fs.isDir(s.mode)) {
        texto += `${ruta}/\n`
        ver(ruta)
      } else texto += `${ruta} ${s.size} ${hora}\n`
    }
  }
  ver(carpeta)
  return { texto, ultimo }
}

const MAGIA = [0x50, 0x32, 0x4d, 0x43] // «P2MC»
const DIRECTORIO = 1
const FICHERO = 2

/**
 * Las tarjetas de memoria (carpetas mc0 y mc1 de Play!) en un solo bloque: «P2MC», versión y, por cada
 * carpeta o fichero, su tipo, su ruta y, los ficheros, sus datos. Null si no hay nada guardado, salvo con
 * `aunqueVacia` (v0.59.5): el juego tenía partida y se han borrado sus datos desde el propio juego.
 */
export function empaquetarTarjeta(entradas: EntradaTarjeta[], aunqueVacia = false): Uint8Array | null {
  if (!entradas.some((e) => e.datos) && !aunqueVacia) return null
  const texto = new TextEncoder()
  const partes = entradas.map((e) => ({ ruta: texto.encode(e.ruta), datos: e.datos }))
  const tam = 8 + partes.reduce((s, p) => s + 1 + 2 + p.ruta.length + (p.datos ? 4 + p.datos.length : 0), 0)
  const salida = new Uint8Array(tam)
  const dv = new DataView(salida.buffer)
  salida.set(MAGIA, 0)
  dv.setUint32(4, 1, true)
  let i = 8
  for (const p of partes) {
    salida[i++] = p.datos ? FICHERO : DIRECTORIO
    dv.setUint16(i, p.ruta.length, true)
    i += 2
    salida.set(p.ruta, i)
    i += p.ruta.length
    if (p.datos) {
      dv.setUint32(i, p.datos.length, true)
      i += 4
      salida.set(p.datos, i)
      i += p.datos.length
    }
  }
  return salida
}

/** Lo que tiene que seguir vacía una tarjeta que tenía partida para darla por borrada desde el juego */
export const MS_TARJETA_VACIA = 5000

/**
 * PSP, 3DS y PS Vita (v0.94.1): al borrar la única partida, la carpeta se queda sin nada, y antes no se guardaba el
 * cambio (al reabrir, volvía). Un juego puede vaciarla un momento al guardar encima, y ese instante no es la partida.
 */
export class TarjetaVacia {
  private desde: number | null = null

  /** Acaba de quedarse vacía: aún no se puede dar por borrada */
  reciente(entradas: EntradaTarjeta[], conPartida: boolean, ahora = Date.now()): boolean {
    if (!conPartida || entradas.some((e) => e.datos)) {
      this.desde = null
      return false
    }
    this.desde ??= ahora
    return ahora - this.desde < MS_TARJETA_VACIA
  }
}

/** Si unos datos son el bloque de una carpeta de partidas (`empaquetarTarjeta`) */
export const esTarjetaCarpeta = (datos: Uint8Array): boolean => datos.length >= 8 && MAGIA.every((b, k) => datos[k] === b)

export function desempaquetarTarjeta(datos: Uint8Array): EntradaTarjeta[] {
  if (!esTarjetaCarpeta(datos)) return []
  const dv = new DataView(datos.buffer, datos.byteOffset, datos.byteLength)
  const texto = new TextDecoder()
  const entradas: EntradaTarjeta[] = []
  let i = 8
  while (i + 3 <= datos.length) {
    const tipo = datos[i++]
    const largo = dv.getUint16(i, true)
    i += 2
    if (i + largo > datos.length) break
    const ruta = texto.decode(datos.subarray(i, i + largo))
    i += largo
    // Nada fuera de la carpeta de las tarjetas
    if (!ruta || ruta.startsWith('/') || ruta.split('/').includes('..')) break
    if (tipo === FICHERO) {
      if (i + 4 > datos.length) break
      const n = dv.getUint32(i, true)
      i += 4
      if (i + n > datos.length) break
      entradas.push({ ruta, datos: datos.slice(i, i + n) })
      i += n
    } else entradas.push({ ruta })
  }
  return entradas
}
