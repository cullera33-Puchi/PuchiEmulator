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
  let datos = bytes
  if (nombresDelZip(bytes)) {
    try {
      const dentro = Object.values(unzipSync(bytes, { filter: (f) => !f.name.endsWith('/') && f.originalSize === TAM_BIOS_SATURN }))
      if (dentro.length !== 1) return 'El ZIP no lleva una BIOS de Saturn (un fichero de 512 KB).'
      datos = dentro[0]
    } catch {
      return 'No se ha podido abrir el ZIP.'
    }
  }
  if (datos.length !== TAM_BIOS_SATURN) return 'Una BIOS de Saturn ocupa 512 KB: este fichero no lo es.'
  if (!contiene(datos, 'SEGA ENTERPRISES', 64 * 1024) && !contiene(datos, 'SEGA SEGASATURN', 64 * 1024)) return 'No parece la BIOS de Saturn.'
  return datos
}
