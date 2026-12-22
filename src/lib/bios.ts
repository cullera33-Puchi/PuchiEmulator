/**
 * BIOS de PlayStation del usuario (v0.37.0, opcional). Sin ella, el núcleo usa su BIOS libre, con la
 * que funcionan casi todos los juegos. La BIOS se guarda solo en el iPhone (nunca en el repositorio,
 * en la app publicada ni en las copias de partidas) y se deja en /sistema del núcleo antes de abrir
 * cada juego, con uno de los nombres que busca PCSX ReARMed.
 */

import { unzipSync } from 'fflate'
import { esBiosNeoGeo, nombresDelZip } from './sistemas'

/** Nombres que busca el núcleo, en su orden (frontend/libretro.c) */
export const BIOS_CONOCIDAS = ['scph5500', 'scph5501', 'scph5502', 'psxonpsp660', 'scph101', 'scph7001', 'scph1001']

/** Una BIOS de PlayStation ocupa 512 KB */
export const TAM_BIOS_PSX = 512 * 1024

/** Nombre con el que se deja en /sistema: el suyo si el núcleo lo conoce y, si no, uno de la lista. */
export function nombreBiosPsx(original?: string): string {
  const base = (original ?? '').split(/[\\/]/).pop()!.toLowerCase().replace(/\.bin$/, '')
  return `${BIOS_CONOCIDAS.includes(base) ? base : 'scph5501'}.bin`
}

/** Por qué no vale un fichero como BIOS, o null si vale */
export function problemaBiosPsx(tam: number): string | null {
  return tam === TAM_BIOS_PSX ? null : 'Una BIOS de PlayStation ocupa 512 KB: este fichero no lo es.'
}

/**
 * BIOS de Neo Geo (v0.53.0, obligatoria): el neogeo.zip de FinalBurn Neo o de MAME, entero. Por qué no
 * vale un fichero, o null si vale
 */
export function problemaBiosNeoGeo(bytes: Uint8Array): string | null {
  const nombres = nombresDelZip(bytes)
  return nombres && esBiosNeoGeo(nombres) ? null : 'No es la BIOS de Neo Geo: elige el neogeo.zip (el de FinalBurn Neo o el de MAME).'
}

/** Una BIOS de Saturn ocupa 512 KB */
export const TAM_BIOS_SATURN = 512 * 1024

/** Nombre con el que se deja en /sistema: el primero que busca Yabause */
export const NOMBRE_BIOS_SATURN = 'saturn_bios.bin'

function contiene(datos: Uint8Array, texto: string, hasta: number): boolean {
  const t = Array.from(texto, (c) => c.charCodeAt(0))
  const fin = Math.min(datos.length, hasta) - t.length
  for (let i = 0; i <= fin; i++) {
    let j = 0
    while (j < t.length && datos[i + j] === t[j]) j++
    if (j === t.length) return true
  }
  return false
}

/**
 * BIOS de Saturn del usuario (v0.54.0, opcional): el fichero de 512 KB o un ZIP que lo lleve dentro.
 * Devuelve la BIOS o, si no vale, por qué. Lleva el aviso de copyright de Sega en sus primeros KB; la de
 * PlayStation, que ocupa lo mismo, no.
 */
export function validarBiosSaturn(bytes: Uint8Array): Uint8Array | string {
  return validarDentroDeZip(bytes, TAM_BIOS_SATURN, 'El ZIP no lleva una BIOS de Saturn (un fichero de 512 KB).', (datos) => {
    if (datos.length !== TAM_BIOS_SATURN) return 'Una BIOS de Saturn ocupa 512 KB: este fichero no lo es.'
    if (!contiene(datos, 'SEGA ENTERPRISES', 64 * 1024) && !contiene(datos, 'SEGA SEGASATURN', 64 * 1024)) return 'No parece la BIOS de Saturn.'
    return null
  })
}

/** El fichero o el único de su tamaño dentro de un ZIP, si `problema` no le pone pegas */
function validarDentroDeZip(bytes: Uint8Array, tam: number, sinFichero: string, problema: (datos: Uint8Array) => string | null): Uint8Array | string {
  let datos = bytes
  if (nombresDelZip(bytes)) {
    try {
      const dentro = Object.values(unzipSync(bytes, { filter: (f) => !f.name.endsWith('/') && f.originalSize === tam }))
      if (dentro.length !== 1) return sinFichero
      datos = dentro[0]
    } catch {
      return 'No se ha podido abrir el ZIP.'
    }
  }
  return problema(datos) ?? datos
}

/** Una BIOS de Dreamcast ocupa 2 MB (v0.87.0) */
export const TAM_BIOS_DC = 2 * 1024 * 1024

/** Nombre con el que se deja en /sistema: el que busca Flycast */
export const NOMBRE_BIOS_DC = 'dc/dc_boot.bin'

/**
 * BIOS de Dreamcast del usuario (v0.87.0, opcional): el dc_boot.bin de 2 MB o un ZIP que lo lleve. Lleva el nombre de
 * Sega en sus primeros KB
 */
export function validarBiosDc(bytes: Uint8Array): Uint8Array | string {
  return validarDentroDeZip(bytes, TAM_BIOS_DC, 'El ZIP no lleva una BIOS de Dreamcast (un fichero de 2 MB).', (datos) => {
    if (datos.length !== TAM_BIOS_DC) return 'Una BIOS de Dreamcast ocupa 2 MB: este fichero no lo es.'
    if (!contiene(datos, 'SEGA', 64 * 1024)) return 'No parece la BIOS de Dreamcast.'
    return null
  })
}

/** Una BIOS del Mega CD ocupa 128 KB (v0.75.0) */
export const TAM_BIOS_MCD = 128 * 1024

/** Nombre con el que se deja en /sistema la de cada región: los que busca Genesis Plus GX */
export const NOMBRE_BIOS_MCD: Record<'U' | 'E' | 'J', string> = { U: 'bios_CD_U.bin', E: 'bios_CD_E.bin', J: 'bios_CD_J.bin' }

/** Nombre de cada región para la pantalla */
export const NOMBRE_REGION_MCD: Record<'U' | 'E' | 'J', string> = { U: 'Estados Unidos', E: 'Europa', J: 'Japón' }

/**
 * Si unos datos parecen la BIOS del Mega CD (v0.75.0): 128 KB con la cabecera de los cartuchos de Mega
 * Drive («SEGA» en 0x100) y el tipo de ROM de arranque («BR» en 0x180), que es como la reconoce el núcleo
 */
export function esBiosMcd(datos: Uint8Array): boolean {
  const texto = (desde: number, n: number) => String.fromCharCode(...datos.subarray(desde, desde + n))
  return datos.length === TAM_BIOS_MCD && texto(0x100, 4) === 'SEGA' && texto(0x180, 2) === 'BR'
}

/**
 * BIOS del Mega CD del usuario (v0.75.0, obligatoria): el fichero de 128 KB o un ZIP que lo lleve. El
 * núcleo no mira lo que lleva: solo se comprueba el tamaño y la cabecera de los cartuchos de Mega Drive
 */
export function validarBiosMcd(bytes: Uint8Array): Uint8Array | string {
  return validarDentroDeZip(bytes, TAM_BIOS_MCD, 'El ZIP no lleva una BIOS del Mega CD (un fichero de 128 KB).', (datos) => {
    if (datos.length !== TAM_BIOS_MCD) return 'Una BIOS del Mega CD ocupa 128 KB: este fichero no lo es.'
    if (String.fromCharCode(...datos.subarray(0x100, 0x104)) !== 'SEGA') return 'No parece la BIOS del Mega CD.'
    return null
  })
}
