/**
 * Mega CD (v0.75.0): la BIOS que necesita Genesis Plus GX para abrir un disco.
 *
 * Es obligatoria y va por región: el núcleo lee la región del disco en su cabecera y busca en /sistema
 * bios_CD_U.bin (Estados Unidos), bios_CD_E.bin (Europa) o bios_CD_J.bin (Japón). Si no está la de esa
 * región, el disco no carga. Las BIOS son del usuario y solo se guardan en su iPhone.
 */
import { leerBiosMcd, type Juego } from './almacen'
import { NOMBRE_BIOS_MCD, NOMBRE_REGION_MCD } from './bios'
import type { RegionMcd } from './discos'

export const REGIONES_MCD: RegionMcd[] = ['U', 'E', 'J']

/**
 * El aviso si falta la BIOS que necesita un disco, o null si está. Sin la región del disco (un CHD con un
 * nombre sin región), basta con una cualquiera: el núcleo elige y, si no es la suya, falla al cargar
 */
export function faltaBiosMcd(region: RegionMcd | undefined, presentes: RegionMcd[]): string | null {
  if (region) {
    if (presentes.includes(region)) return null
    return `Este disco es de ${NOMBRE_REGION_MCD[region]} y necesita la BIOS del Mega CD de esa región: añádela en Ajustes, BIOS.`
  }
  if (presentes.length) return null
  return 'Falta la BIOS del Mega CD: añade la de la región del disco en Ajustes, BIOS.'
}

/** Ficheros para /sistema antes de abrir un disco de Mega CD; si falta la BIOS, un error que se puede leer */
export async function ficherosMcd(juego: Juego): Promise<{ nombre: string; datos: ArrayBuffer }[]> {
  const leidas = await Promise.all(REGIONES_MCD.map(async (r) => [r, await leerBiosMcd(r)] as const))
  const presentes = leidas.filter(([, d]) => !!d) as [RegionMcd, ArrayBuffer][]
  const falta = faltaBiosMcd(juego.region, presentes.map(([r]) => r))
  if (falta) throw new Error(falta)
  return presentes.map(([r, datos]) => ({ nombre: NOMBRE_BIOS_MCD[r], datos }))
}

/** El error de carga de un disco de Mega CD sin región conocida, que el núcleo no explica */
export const MCD_NO_CARGA =
  'El disco no ha cargado. Comprueba que tienes en Ajustes, BIOS, la del Mega CD de la región del disco (Estados Unidos, Europa o Japón).'
