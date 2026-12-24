/**
 * Juegos que se juegan desde su fichero, sin copiarlos (v0.136.0): el usuario lo elige en Archivos (iCloud Drive) y la
 * app lo lee de ahí mientras siga abierta. Nada de esto se guarda en la ficha del juego: al volver a abrir la app se
 * elige otra vez.
 */
import { leerRomGuardada, modificarJuego, type Juego } from './almacen'
import { ficherosDelDisco, type Disco } from './discos'
import { leerRom } from './sistemas'

interface Prestado {
  /** Los de disco y PS Vita: cómo se monta */
  disco?: Disco
  /** Los ficheros que lee el emulador o, en un cartucho, el elegido */
  ficheros: File[]
}

const prestados = new Map<string, Prestado>()

/** La carpeta de la app de un juego que está en iCloud: solo lo que aprende el traductor, nunca el juego */
export const carpetaPrestada = (id: string): string => `nube-${id}`

export const prestar = (id: string, p: Prestado): void => void prestados.set(id, p)
/** El juego vuelve a la app o se quita de la biblioteca: su fichero de Archivos ya no hace falta */
export const devolver = (id: string): void => void prestados.delete(id)

/** Los ficheros con los que se juega sin copiarlos; undefined si el juego está en la app */
export const ficherosPrestados = (id: string): File[] | undefined => (prestados.get(id)?.disco ? prestados.get(id)!.ficheros : undefined)

/** Un fichero del disco con el que se juega, esté en la app o prestado */
export async function ficheroDelJuego(id: string, d: Disco, nombre: string): Promise<File> {
  const prestado = ficherosPrestados(id)?.find((f) => f.name === nombre)
  return prestado ?? (await ficherosDelDisco({ ...d, ficheros: [nombre] }))[0]
}

/** La ficha con el disco prestado, para abrirlo; no se guarda nunca así */
export function conPrestado(j: Juego): Juego {
  const disco = j.enNube && prestados.get(j.id)?.disco
  return disco ? { ...j, disco } : j
}

/** El disco que queda puesto, para volver a abrirlo con él, también después de cerrar la app */
export async function anotarDiscoPrestado(id: string, actual: number): Promise<void> {
  const p = prestados.get(id)
  if (p?.disco) p.disco = { ...p.disco, actual }
  await modificarJuego(id, (j) => (j.enNube?.forma ? { ...j, enNube: { ...j.enNube, forma: { ...j.enNube.forma, disco: { ...j.enNube.forma.disco, actual } } } } : j))
}

/**
 * Si se puede jugar sin volver a elegir el fichero. El iPhone puede quitar el que dio a la app: se lee un poco de cada
 * uno, y si alguno ya no está, se olvida
 */
export async function siguePrestado(id: string): Promise<boolean> {
  const p = prestados.get(id)
  if (!p) return false
  try {
    for (const f of p.ficheros) if (f.size && !(await f.slice(f.size - 1).arrayBuffer()).byteLength) throw new Error('vacío')
    return true
  } catch {
    prestados.delete(id)
    return false
  }
}

/** La ROM de un cartucho, guardada en la app o prestada */
export async function romDeJuego(id: string): Promise<ArrayBuffer | undefined> {
  const p = prestados.get(id)
  if (!p || p.disco) return leerRomGuardada(id)
  const rom = leerRom(new Uint8Array(await p.ficheros[0].arrayBuffer()), p.ficheros[0].name)
  return rom ? (rom.bytes.slice().buffer as ArrayBuffer) : undefined
}
