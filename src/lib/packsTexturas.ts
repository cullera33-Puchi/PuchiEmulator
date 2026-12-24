/**
 * Poner y quitar el pack de texturas en HD de un juego: PSP (v0.90.0), PlayStation (v0.104.0), PlayStation 2 y GameCube
 * (v0.133.0). Va en la carpeta de su disco.
 */
import { ficherosDelPack, modificarJuego, pedirPersistencia, type Juego, type PackGuardado } from './almacen'
import { convertirComprimido, ErrorComprimido, juntarPartes, mirarComprimido, type Comprimido } from './comprimidos'
import { borrarFicherosDelDisco, borrarPacksAMedias, copiarJuntoAlDisco, ficheroDelDisco } from './discos'
import { tamano } from './formato'
import { packPorNombre } from './packsNombre'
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

/** Las que ya ponen texturas. Falta la GameCube: sus packs se reconocen, pero su núcleo todavía no los usa */
const CON_PACK: ConsolaDePack[] = ['psp', 'psx', 'ps2']

/** De qué consola es el pack y qué juegos nombra; null si no lleva texturas. Un comprimido no se abre entero para saberlo */
export async function mirarPack(p: PackElegido): Promise<PackVisto | null> {
  if ('comprimido' in p) {
    const { consola, codigos } = await mirarComprimido(p.comprimido)
    return consola && CON_PACK.includes(consola) ? { consola, codigos } : null
  }
  for (const consola of CON_PACK) {
    const pack = await reconocer(consola, p.zip)
    if (pack) return { consola, codigos: pack.codigos }
  }
  return null
}

/** Qué pack lleva un .zip para esa consola: PSP, los de PPSSPP; PlayStation, los de DuckStation; PlayStation 2, los de PCSX2; GameCube, los de Dolphin */
async function reconocer(consola: ConsolaDePack, zip: File, serie?: string): Promise<PackTexturas | null> {
  if (consola === 'psp') return reconocerTexturas(leerBlob(zip), zip.size, serie)
  const entradas = await indiceZip(leerBlob(zip), zip.size)
  return entradas && (consola === 'psx' ? packPsx(entradas) : packPorNombre(consola, entradas))
}

/** En estas consolas un pack puede ir en varios ficheros: el principal y sus actualizaciones, que van encima (v0.133.0) */
export const admiteParches = (sistema: string): boolean => sistema === 'ps2' || sistema === 'gc'

/** De varios elegidos a la vez, el principal, que es el más grande, y los demás por su nombre: «3.0.1» antes que «3.0.2» */
export function ordenarPacks<P extends { nombre: string; tam: number }>(packs: P[]): P[] {
  const principal = packs.reduce((a, b) => (b.tam > a.tam ? b : a))
  return [principal, ...packs.filter((p) => p !== principal).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { numeric: true, sensitivity: 'base' }))]
}

/** Copia el pack a la carpeta del juego; `encima`, además del que tiene. Falla si no lleva texturas de su consola */
export const ponerPack = (j: Juego, p: PackElegido | PackElegido[], alProgreso?: (fraccion: number) => void, encima = false): Promise<Juego> =>
  conPantallaEncendida(() => copiarPacks(j, Array.isArray(p) ? p : [p], alProgreso, encima && !!j.texturas))

async function copiarPacks(j: Juego, elegidos: PackElegido[], alProgreso: ((fraccion: number) => void) | undefined, encima: boolean): Promise<Juego> {
  const disco = j.disco
  const consola = consolaDePack(j.sistema)
  if (!disco || !consola) throw new Error('El juego no admite packs de texturas')
  await pedirPersistencia().catch(() => false)
  await borrarPacksAMedias(disco.carpeta, ficherosDelPack(j.texturas))
  // Uno grande tarda minutos en copiarse: si no cabe, mejor decirlo antes de empezar
  const total = elegidos.reduce((s, p) => s + p.tam, 0)
  const libre = await navigator.storage?.estimate?.().catch(() => undefined)
  if (libre?.quota && libre.quota - (libre.usage ?? 0) < total) throw new ErrorComprimido(`No cabe en el iPhone: hacen falta unos ${tamano(total)} libres, además de lo que ocupa el fichero`)
  const packs = encima ? [...elegidos].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { numeric: true })) : ordenarPacks(elegidos)
  const puestos: { fichero: string; nombre: string; tam: number; pack: PackTexturas }[] = []
  let hecho = 0
  try {
    for (const [i, p] of packs.entries()) {
      // Con otro nombre que el de antes: si la copia falla, el juego sigue con el que tenía
      const fichero = `texturas-${Date.now().toString(36)}${i ? `_${i}` : ''}.zip`
      const avance = (x: number) => alProgreso?.(total ? (hecho + x * p.tam) / total : x)
      let pack: PackTexturas | null
      if ('zip' in p) {
        pack = await reconocer(consola, p.zip, j.serie)
        if (pack) await copiarJuntoAlDisco(disco, p.zip, fichero, avance)
      } else {
        await convertirComprimido(p.comprimido, consola, disco.carpeta, fichero, avance)
        pack = await reconocer(consola, await ficheroDelDisco(disco, fichero), j.serie)
        if (!pack) await borrarFicherosDelDisco(disco.carpeta, [fichero])
      }
      if (!pack) throw new ErrorComprimido(packs.length > 1 ? `«${p.nombre}»: ${NO_ES_PACK[consola].charAt(0).toLowerCase()}${NO_ES_PACK[consola].slice(1)}` : NO_ES_PACK[consola])
      puestos.push({ fichero, nombre: p.nombre, tam: (await ficheroDelDisco(disco, fichero)).size, pack })
      hecho += p.tam
    }
  } catch (e) {
    await borrarFicherosDelDisco(disco.carpeta, puestos.map((p) => p.fichero))
    throw e
  }
  const antes = encima ? j.texturas! : undefined
  const [primero, ...resto] = puestos
  const parches = [...(antes?.parches ?? []), ...(antes ? puestos : resto).map(({ fichero, nombre }) => ({ fichero, nombre }))]
  const texturas: PackGuardado = {
    ...(antes ?? { ...primero.pack, fichero: primero.fichero, nombre: primero.nombre, tam: 0, imagenes: 0 }),
    codigos: [...new Set([...(antes?.codigos ?? []), ...puestos.flatMap((p) => p.pack.codigos)])],
    tam: (antes?.tam ?? 0) + puestos.reduce((s, p) => s + p.tam, 0),
    ...(parches.length ? { parches } : {}),
  }
  texturas.imagenes = parches.length ? await imagenesDeTodos(consola, disco, texturas) : primero.pack.imagenes
  await modificarJuego(j.id, (x) => ({ ...x, texturas: { ...texturas, ...(x.texturas?.cambioDibujo ? { cambioDibujo: true } : {}) } }))
  if (j.texturas && !antes) await borrarFicherosDelDisco(disco.carpeta, ficherosDelPack(j.texturas))
  return { ...j, texturas }
}

/** Cuántas texturas distintas hay entre el principal y los que van encima */
async function imagenesDeTodos(consola: ConsolaDePack, disco: NonNullable<Juego['disco']>, t: PackGuardado): Promise<number> {
  if (consola === 'psp' || consola === 'psx') return t.imagenes
  const entradas: { nombre: string }[] = []
  for (const n of ficherosDelPack(t)) {
    const f = await ficheroDelDisco(disco, n)
    for (const e of (await indiceZip(leerBlob(f), f.size)) ?? []) entradas.push(e)
  }
  return packPorNombre(consola, entradas)?.imagenes ?? t.imagenes
}

/** Las consolas que admiten packs */
export const consolaDePack = (sistema: string): ConsolaDePack | null => CON_PACK.find((c) => c === sistema) ?? null

/** Cómo se llama cada consola y de qué emulador son sus packs */
export const PACKS_DE: Record<ConsolaDePack, { consola: string; emulador: string }> = {
  psp: { consola: 'PSP', emulador: 'PPSSPP' },
  psx: { consola: 'PlayStation', emulador: 'DuckStation' },
  ps2: { consola: 'PlayStation 2', emulador: 'PCSX2' },
  gc: { consola: 'GameCube', emulador: 'Dolphin' },
}

export const NO_ES_PACK: Record<ConsolaDePack, string> = {
  psp: 'Ese fichero no es un pack de texturas de PSP: tiene que llevar las imágenes y su textures.ini',
  psx: 'Ese fichero no es un pack de texturas de PlayStation: tiene que llevar imágenes con los nombres de DuckStation (texupload o texpage)',
  ps2: 'Ese fichero no es un pack de texturas de PlayStation 2: tiene que llevar imágenes .png o .dds con los nombres de PCSX2',
  gc: 'Ese fichero no es un pack de texturas de GameCube: tiene que llevar imágenes .png o .dds con los nombres de Dolphin (tex1_…)',
}

export async function quitarPack(j: Juego): Promise<Juego> {
  await modificarJuego(j.id, (x) => ({ ...x, texturas: undefined }))
  if (j.disco && j.texturas) await borrarFicherosDelDisco(j.disco.carpeta, ficherosDelPack(j.texturas))
  return { ...j, texturas: undefined }
}
