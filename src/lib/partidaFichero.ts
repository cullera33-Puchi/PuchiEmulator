/**
 * La partida de un juego como fichero (v0.38.0): exportarla para otro emulador o importar la de otro.
 * Es la memoria del cartucho (o la tarjeta de memoria de PlayStation) tal cual, sin cabeceras: el
 * formato de RetroArch y de la mayoría de emuladores (.sav en las portátiles de Nintendo, .srm en el
 * resto). En GameCube, la tarjeta de memoria como la guarda Dolphin (.raw, 2 MB) y en Dreamcast, la tarjeta
 * (VMU) como la guarda Flycast (.bin, 128 KB). En PlayStation 2, PSP, Nintendo 3DS y PS Vita, la partida es una
 * carpeta entera: va en un bloque propio de la app (.partida, v0.94.1; antes, .srm), que otros emuladores no leen.
 */
import type { Juego } from './almacen'
import type { Sistema } from './sistemas'
import { esTarjetaCarpeta } from '../emulador/tarjetaCarpeta'

const SAV: Sistema[] = ['gb', 'gbc', 'gba', 'nds']
const EN_CARPETA: Sistema[] = ['ps2', 'psp', 'n3ds', 'vita']

/** Si la partida de la consola es una carpeta, empaquetada en el formato de la app */
export const partidaEnCarpeta = (sistema: Sistema): boolean => EN_CARPETA.includes(sistema)

export function extensionPartida(sistema: Sistema): 'sav' | 'srm' | 'raw' | 'bin' | 'partida' {
  if (partidaEnCarpeta(sistema)) return 'partida'
  if (sistema === 'dc') return 'bin'
  if (sistema === 'gc') return 'raw'
  return SAV.includes(sistema) ? 'sav' : 'srm'
}

/** Nombre del fichero: el del juego, sin caracteres que Archivos no admite */
export function nombreFicheroPartida(j: Pick<Juego, 'nombre' | 'sistema'>): string {
  const base = j.nombre.replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim() || 'partida'
  return `${base}.${extensionPartida(j.sistema)}`
}

/** Tope de tamaño de una partida (la mayor de un cartucho, la de N64, ocupa 290 KB; la de GameCube, 2 MB) */
export const TAM_MAXIMO_PARTIDA = 4 * 1024 * 1024
/** Una carpeta entera ocupa más: diez ranuras de PSP con su imagen pasan de 5 MB */
export const TAM_MAXIMO_CARPETA = 128 * 1024 * 1024

/** Por qué no vale un fichero como partida, o null si vale. `inicio`, sus primeros bytes */
export function problemaPartida(tam: number, sistema?: Sistema, inicio?: Uint8Array): string | null {
  if (tam === 0) return 'El fichero está vacío.'
  const carpeta = !!sistema && partidaEnCarpeta(sistema)
  if (tam > (carpeta ? TAM_MAXIMO_CARPETA : TAM_MAXIMO_PARTIDA)) return 'Es demasiado grande para ser una partida guardada.'
  // Cualquier otro fichero se aceptaba, y el juego arrancaba sin partida (v0.94.1)
  if (carpeta && inicio && !esTarjetaCarpeta(inicio)) return 'No es una partida exportada desde esta app: en esta consola, solo se pueden importar esas.'
  return null
}

/** Aviso si el tamaño no coincide con el de la partida que ya tiene el juego (puede ser de otro juego) */
export function avisoTamano(tam: number, actual?: number, sistema?: Sistema): string | null {
  // La de una carpeta cambia de tamaño cada vez que se guarda
  if (!actual || actual === tam || (sistema && partidaEnCarpeta(sistema))) return null
  return `Ocupa ${tam.toLocaleString('es-ES')} bytes y la partida actual del juego, ${actual.toLocaleString('es-ES')}: puede ser de otro juego o de otro emulador.`
}
