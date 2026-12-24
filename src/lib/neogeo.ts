/**
 * Neo Geo (v0.53.0): lo que necesita FinalBurn Neo para abrir un juego, aparte del ZIP del juego.
 *
 * - La BIOS del usuario (neogeo.zip), obligatoria: la de la consola no se puede llevar en la app.
 * - En las versiones de otro juego (clones), el ZIP del original, que el núcleo lee también.
 *
 * En las pruebas de navegador (CLAVE_PRUEBAS en localStorage), la BIOS y el juego de prueba propios van
 * además a la carpeta de romsets modificados (fbneo/patched), donde el núcleo no mira su contenido, solo
 * los nombres y los tamaños de sus ficheros.
 */
import { leerBiosNeoGeo, leerRomGuardada, type Juego } from './almacen'
import { juegoNeoGeo, listaNeoGeo } from './biblioteca'
import { romDeJuego } from './prestados'
import { romsetNeoGeo } from './sistemas'

export const CLAVE_PRUEBAS_NEOGEO = 'puchiemulator-neogeo-pruebas'

export const SIN_BIOS_NEOGEO = 'Falta la BIOS de Neo Geo: añade tu neogeo.zip en Ajustes, BIOS, o con «+» en la biblioteca.'

export function pruebasNeoGeo(): boolean {
  try {
    return localStorage.getItem(CLAVE_PRUEBAS_NEOGEO) === '1'
  } catch {
    return false
  }
}

/** Ficheros para /sistema antes de abrir un juego de Neo Geo; si falta algo, un error que se puede leer */
export async function ficherosNeoGeo(juego: Juego): Promise<{ nombre: string; datos: ArrayBuffer }[]> {
  const bios = await leerBiosNeoGeo()
  if (!bios) throw new Error(SIN_BIOS_NEOGEO)
  const ficheros = [{ nombre: 'neogeo.zip', datos: bios }]
  const romset = romsetNeoGeo(juego.nombreFichero)
  const padre = (await listaNeoGeo())[romset]?.[1]
  if (padre) {
    const original = await juegoNeoGeo(padre)
    const datos = original ? await leerRomGuardada(original.id) : undefined
    if (!datos) throw new Error(`Este juego es una versión de otro y necesita también el original (${padre}.zip): añádelo a Neo Geo.`)
    ficheros.push({ nombre: `${padre}.zip`, datos })
  }
  if (pruebasNeoGeo()) {
    const datos = await romDeJuego(juego.id)
    ficheros.push({ nombre: 'fbneo/patched/neogeo.zip', datos: bios })
    if (datos) ficheros.push({ nombre: `fbneo/patched/${romset}.zip`, datos })
  }
  return ficheros
}
