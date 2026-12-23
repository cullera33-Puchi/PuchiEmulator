/** Poner y quitar el pack de texturas en HD de un juego de PSP (v0.90.0) o de PlayStation (v0.104.0): va en la carpeta de su disco. */
import { modificarJuego, pedirPersistencia, type Juego, type PackGuardado } from './almacen'
import { convertirComprimido, ErrorComprimido, juntarPartes, mirarComprimido, type Comprimido } from './comprimidos'
import { borrarFicherosDelDisco, borrarPacksAMedias, copiarJuntoAlDisco, ficheroDelDisco } from './discos'
import { tamano } from './formato'
import { packPsx } from './packsPsx'
import { conPantallaEncendida } from './tele'
import { reconocerTexturas, type ConsolaDePack, type PackTexturas, type PackVisto } from './texturasPsp'
import { indiceZip, leerBlob } from './zipFichero'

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

/** De qué consola es el pack y qué juegos nombra; null si no lleva texturas. Un comprimido no se abre entero para saberlo */
export async function mirarPack(p: PackElegido): Promise<PackVisto | null> {
  if ('comprimido' in p) {
    const { consola, codigos } = await mirarComprimido(p.comprimido)
    return consola && { consola, codigos }
  }
  for (const consola of ['psp', 'psx'] as const) {
    const pack = await reconocer(consola, p.zip)
    if (pack) return { consola, codigos: pack.codigos }
  }
  return null
}

/** Qué pack lleva un .zip para esa consola: los de PSP son los de PPSSPP y los de PlayStation, los de DuckStation */
async function reconocer(consola: ConsolaDePack, zip: File, serie?: string): Promise<PackTexturas | null> {
  if (consola === 'psp') return reconocerTexturas(leerBlob(zip), zip.size, serie)
  const entradas = await indiceZip(leerBlob(zip), zip.size)
  return entradas && packPsx(entradas)
}

/** Copia el pack a la carpeta del juego. Falla si no lleva texturas de su consola */
export const ponerPack = (j: Juego, p: PackElegido, alProgreso?: (fraccion: number) => void): Promise<Juego> => conPantallaEncendida(() => copiarPack(j, p, alProgreso))

async function copiarPack(j: Juego, p: PackElegido, alProgreso?: (fraccion: number) => void): Promise<Juego> {
  const disco = j.disco
  const consola = consolaDePack(j.sistema)
  if (!disco || !consola) throw new Error('El juego no admite packs de texturas')
  await pedirPersistencia().catch(() => false)
  await borrarPacksAMedias(disco.carpeta, j.texturas?.fichero)
  // Uno grande tarda minutos en copiarse: si no cabe, mejor decirlo antes de empezar
  const libre = await navigator.storage?.estimate?.().catch(() => undefined)
  if (libre?.quota && libre.quota - (libre.usage ?? 0) < p.tam) throw new ErrorComprimido(`No cabe en el iPhone: hacen falta unos ${tamano(p.tam)} libres, además de lo que ocupa el fichero`)
  // Con otro nombre que el de antes: si la copia falla, el juego sigue con el que tenía
  const fichero = `texturas-${Date.now().toString(36)}.zip`
  let pack: PackTexturas | null
  if ('zip' in p) {
    pack = await reconocer(consola, p.zip, j.serie)
    if (pack) await copiarJuntoAlDisco(disco, p.zip, fichero, alProgreso)
  } else {
    await convertirComprimido(p.comprimido, consola, disco.carpeta, fichero, alProgreso)
    pack = await reconocer(consola, await ficheroDelDisco(disco, fichero), j.serie)
    if (!pack) await borrarFicherosDelDisco(disco.carpeta, [fichero])
  }
  if (!pack) throw new ErrorComprimido(NO_ES_PACK[consola])
  const texturas: PackGuardado = { ...pack, fichero, nombre: p.nombre, tam: (await ficheroDelDisco(disco, fichero)).size }
  await modificarJuego(j.id, (x) => ({ ...x, texturas: { ...texturas, ...(x.texturas?.cambioDibujo ? { cambioDibujo: true } : {}) } }))
  if (j.texturas) await borrarFicherosDelDisco(disco.carpeta, [j.texturas.fichero])
  return { ...j, texturas }
}

/** Las consolas que admiten packs */
export const consolaDePack = (sistema: string): ConsolaDePack | null => (sistema === 'psp' || sistema === 'psx' ? sistema : null)

export const NO_ES_PACK: Record<ConsolaDePack, string> = {
  psp: 'Ese fichero no es un pack de texturas de PSP: tiene que llevar las imágenes y su textures.ini',
  psx: 'Ese fichero no es un pack de texturas de PlayStation: tiene que llevar imágenes con los nombres de DuckStation (texupload o texpage)',
}

export async function quitarPack(j: Juego): Promise<Juego> {
  await modificarJuego(j.id, (x) => ({ ...x, texturas: undefined }))
  if (j.disco && j.texturas) await borrarFicherosDelDisco(j.disco.carpeta, [j.texturas.fichero])
  return { ...j, texturas: undefined }
}
