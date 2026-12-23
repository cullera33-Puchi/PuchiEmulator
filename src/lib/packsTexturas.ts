/** Poner y quitar el pack de texturas en HD de un juego de PSP (v0.90.0): va en la carpeta de su disco. */
import { modificarJuego, pedirPersistencia, type Juego, type PackGuardado } from './almacen'
import { convertirComprimido, ErrorComprimido, juntarPartes, mirarComprimido, type Comprimido, type VistaComprimido } from './comprimidos'
import { borrarFicherosDelDisco, copiarJuntoAlDisco, ficheroDelDisco } from './discos'
import { reconocerTexturas, type PackTexturas } from './texturasPsp'
import { leerBlob } from './zipFichero'

/** Lo elegido en Archivos: un .zip o, desde la v0.100.0, un .rar o un .7z con todas sus partes */
export type PackElegido = { zip: File; nombre: string; tam: number } | { comprimido: Comprimido; nombre: string; tam: number }

/** Los packs que puede haber entre unos ficheros elegidos, y los ficheros que no lo son */
export function packsElegidos(ficheros: File[]): { packs: PackElegido[]; resto: File[] } {
  const { comprimidos, resto } = juntarPartes(ficheros)
  const zips = resto.filter((f) => /\.zip$/i.test(f.name))
  return {
    packs: [...zips.map((zip) => ({ zip, nombre: zip.name, tam: zip.size })), ...comprimidos.map((c) => ({ comprimido: c, nombre: c.nombre, tam: c.tam }))],
    resto: resto.filter((f) => !zips.includes(f)),
  }
}

/** Qué juegos nombra el pack; null si no lleva texturas de PSP. Un comprimido no se abre entero para saberlo */
export async function mirarPack(p: PackElegido, serie?: string): Promise<Pick<PackTexturas, 'codigos'> | null> {
  if ('zip' in p) return reconocerTexturas(leerBlob(p.zip), p.tam, serie)
  const v: VistaComprimido = await mirarComprimido(p.comprimido)
  return v.esPack ? v : null
}

/** Copia el pack a la carpeta del juego. `noEsPack` si no llevaba texturas de PSP */
export async function ponerPack(j: Juego, p: PackElegido, alProgreso?: (fraccion: number) => void): Promise<Juego> {
  const disco = j.disco
  if (!disco) throw new Error('El juego no tiene disco')
  await pedirPersistencia().catch(() => false)
  // Con otro nombre que el de antes: si la copia falla, el juego sigue con el que tenía
  const fichero = `texturas-${Date.now().toString(36)}.zip`
  let pack: PackTexturas | null
  if ('zip' in p) {
    pack = await reconocerTexturas(leerBlob(p.zip), p.tam, j.serie)
    if (pack) await copiarJuntoAlDisco(disco, p.zip, fichero, alProgreso)
  } else {
    await convertirComprimido(p.comprimido, disco.carpeta, fichero, alProgreso)
    const f = await ficheroDelDisco(disco, fichero)
    pack = await reconocerTexturas(leerBlob(f), f.size, j.serie)
    if (!pack) await borrarFicherosDelDisco(disco.carpeta, [fichero])
  }
  if (!pack) throw new ErrorComprimido(NO_ES_PACK)
  const texturas: PackGuardado = { ...pack, fichero, nombre: p.nombre, tam: (await ficheroDelDisco(disco, fichero)).size }
  await modificarJuego(j.id, (x) => ({ ...x, texturas }))
  if (j.texturas) await borrarFicherosDelDisco(disco.carpeta, [j.texturas.fichero])
  return { ...j, texturas }
}

export const NO_ES_PACK = 'Ese fichero no es un pack de texturas de PSP: tiene que llevar las imágenes y su textures.ini'

export async function quitarPack(j: Juego): Promise<Juego> {
  await modificarJuego(j.id, (x) => ({ ...x, texturas: undefined }))
  if (j.disco && j.texturas) await borrarFicherosDelDisco(j.disco.carpeta, [j.texturas.fichero])
  return { ...j, texturas: undefined }
}
