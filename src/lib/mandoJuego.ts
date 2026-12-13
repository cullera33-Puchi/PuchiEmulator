/**
 * Mando para juegos de rol (JRPG), activado por juego (v0.13.0, petición del usuario: «solo para
 * JRPG, no para todos los juegos»). A grande donde descansa el pulgar, B y el botón de menú del
 * juego a su alrededor, y «correr fijo»: un toque deja pulsado B o Y (configurable) y otro lo suelta.
 */
import { cambiarAjustes, leerAjustes, type Ajustes } from './ajustes'
import { SISTEMAS, type Sistema } from './sistemas'
import { factorN64, factorPsx } from './resolucion'
import { bit, type NombreBoton } from '../emulador/botones'
import type { PrincipalDS } from '../emulador/pantallasDS'
import type { DisposicionPiezas, Orientacion } from './disposicionMando'

export type BotonMenu = 'X' | 'Y' | 'START' | 'SELECT'
export type BotonCorrer = 'B' | 'Y'

export interface MandoJuego {
  jrpg: boolean
  /** El botón que abre el menú en ese juego (X en Final Fantasy o Chrono Trigger; Start en GBA) */
  menu: BotonMenu
  /** El botón que se mantiene pulsado para correr */
  correr: BotonCorrer
  /** Cruceta con diagonales (8) o sin ellas (4), para los juegos que se mueven por casillas */
  direcciones: 8 | 4
  /** PlayStation (v0.38.0): las dos palancas analógicas del DualShock en la pantalla */
  palancas: boolean
  /** Mega Drive (v0.52.2): mando de seis botones (X, Y y Z encima de A, B y C, y Mode) */
  seis: boolean
}

/**
 * Ajustes de pantalla y botones que se guardan por juego (v0.13.3, petición del usuario). Los de
 * Ajustes son los de por defecto para los juegos que no tienen los suyos.
 */
/** Apartado «Pantalla» (v0.18.0): imagen, por juego. */
export const CLAVES_PANTALLA = ['pantallaGrande', 'nitido', 'coloresConsola', 'snesAspecto', 'resolucionN64', 'resolucionPsx', 'dibujoN64', 'redondeoPs2', 'redondeoVuPs2', 'filtroGlPs2', 'dosHilosPs2', 'dibujadoPs2', 'lotesPs2', 'esperasIopPs2', 'enLineaPs2', 'lotesIopPs2', 'tablaComunPs2', 'pantallasDS', 'tamanoMiniDS', 'filtro', 'intensidadFiltro', 'limite30'] as const
/** Apartado «Mando»: botones, por juego. */
export const CLAVES_MANDO = ['escalaMando', 'modoMando', 'mano', 'opacidadMando'] as const
export const CLAVES_CONTROL = [...CLAVES_PANTALLA, ...CLAVES_MANDO] as const
export type ClaveControl = (typeof CLAVES_CONTROL)[number]
export type ControlesMando = Pick<Ajustes, ClaveControl>

/**
 * Lo que se guarda de cada juego: el modo JRPG, los ajustes propios de pantalla y botones y, en DS
 * con «grande y pequeña», cuál va grande y dónde está la miniatura (fracción de la pantalla).
 */
export type MandoGuardado = Partial<MandoJuego & ControlesMando> & {
  principalDS?: PrincipalDS
  miniDS?: { x: number; y: number }
  /** Botones con turbo en este juego (v0.19.0) */
  turbo?: NombreBoton[]
  /** Botones movidos por el usuario, por orientación (v0.20.0) */
  disposicion?: Partial<Record<Orientacion, DisposicionPiezas>>
}

/** Pantalla y botones de un juego: los suyos o, si no tiene, los generales. */
export function controlesDe(a: Ajustes, juegoId: string): ControlesMando {
  const propios = a.mandos[juegoId] ?? {}
  const r = {} as Record<ClaveControl, unknown>
  for (const k of CLAVES_CONTROL) r[k] = propios[k] ?? a[k]
  return r as ControlesMando
}

/**
 * Lo que el núcleo solo lee al abrir el juego (v0.51.2): resolución de N64 y PlayStation y dibujo de
 * N64. Si cambia con el juego abierto, se reabre en el mismo punto al cerrar el menú.
 */
export function claveImagen(a: Ajustes, juegoId: string, sistema: Sistema): string {
  const c = controlesDe(a, juegoId)
  // Por el factor (v0.51.8): con «normal» o «alta» guardados de antes, tocar la opción ya marcada
  // reabría el juego a la misma resolución
  if (sistema === 'n64') return `${factorN64(c.resolucionN64)}|${c.dibujoN64 === 'rapido' ? 'rapido' : 'completo'}`
  if (sistema === 'psx') return factorPsx(c.resolucionPsx)
  // PlayStation 2 (v0.59.4): Play! solo los lee al arrancar el disco
  if (sistema === 'ps2') return Object.values(opcionesPs2(c)).join('|')
  return ''
}

/**
 * Ajustes de emulación de PlayStation 2 (v0.59.4) para el núcleo. La geometría solo se redondea si también
 * se redondea el código del procesador.
 */
export function opcionesPs2(c: Pick<ControlesMando, 'redondeoPs2' | 'redondeoVuPs2' | 'filtroGlPs2' | 'dosHilosPs2' | 'dibujadoPs2' | 'lotesPs2' | 'esperasIopPs2' | 'enLineaPs2' | 'lotesIopPs2' | 'tablaComunPs2'>): Record<string, string> {
  return {
    // Dos hilos (v0.60.0): si la app no está aislada, el núcleo abre con uno
    'play-hilos': c.dosHilosPs2 === false ? 'no' : 'si',
    'play-redondeo': c.redondeoPs2 === false ? 'no' : 'si',
    'play-redondeo-vu': c.redondeoPs2 !== false && c.redondeoVuPs2 === true ? 'si' : 'no',
    'play-filtro-gl': c.filtroGlPs2 === false ? 'no' : 'si',
    // Lo dibujado usado como textura, a la memoria de la consola (v0.60.0)
    'play-dibujado': c.dibujadoPs2 === false ? 'no' : 'si',
    // El código del procesador que más se usa, junto en un módulo (v0.62.0)
    'play-lotes': c.lotesPs2 === false ? 'no' : 'si',
    // Saltar las esperas del IOP que preguntan la hora sin parar (v0.69.0)
    'play-esperas-iop': c.esperasIopPs2 === false ? 'no' : 'si',
    // Funciones minúsculas del EE en línea (v0.72.0)
    'play-en-linea': c.enLineaPs2 === false ? 'no' : 'si',
    // En pruebas (v0.69.0): lo que cerraba Safari con la v0.67.0, apagado
    'play-lotes-iop': c.lotesIopPs2 === true ? 'si' : 'no',
    'play-tabla-comun': c.tablaComunPs2 === true ? 'si' : 'no',
  }
}

/** El juego tiene algún ajuste propio de esas claves (por defecto, de pantalla o de botones). */
export function tieneControlesPropios(a: Ajustes, juegoId: string, claves: readonly ClaveControl[] = CLAVES_CONTROL): boolean {
  const propios = a.mandos[juegoId] ?? {}
  return claves.some((k) => propios[k] !== undefined)
}

/** Guarda un cambio solo para ese juego. */
export function cambiarMandoJuego(juegoId: string, cambio: MandoGuardado): void {
  const mandos = leerAjustes().mandos
  cambiarAjustes({ mandos: { ...mandos, [juegoId]: { ...mandos[juegoId], ...cambio } } })
}

/** Quita los ajustes propios del juego de esas claves (conserva el modo JRPG y lo demás). */
export function usarControlesGenerales(juegoId: string, claves: readonly ClaveControl[] = CLAVES_CONTROL): void {
  const mandos = leerAjustes().mandos
  const propio: MandoGuardado = { ...mandos[juegoId] }
  for (const k of claves) delete propio[k]
  cambiarAjustes({ mandos: { ...mandos, [juegoId]: propio } })
}

export const NOMBRE_BOTON: Record<BotonMenu | BotonCorrer, string> = { X: 'X', Y: 'Y', START: 'Start', SELECT: 'Select', B: 'B' }

/** Botones que pueden hacer de menú en cada consola. */
export function menusDe(sistema: Sistema): BotonMenu[] {
  const info = SISTEMAS[sistema]
  const todos: BotonMenu[] = info.cuatroBotones ? ['X', 'Y', 'START', 'SELECT'] : info.tresBotones ? ['Y', 'START'] : ['START', 'SELECT']
  return info.sinSelect ? todos.filter((b) => b !== 'SELECT') : todos
}

/** Botones con los que se puede correr: Y solo si la consola lo tiene. */
export function correrDe(sistema: Sistema): BotonCorrer[] {
  return SISTEMAS[sistema].cuatroBotones ? ['B', 'Y'] : ['B']
}

export function mandoPorDefecto(sistema: Sistema): MandoJuego {
  return { jrpg: false, menu: SISTEMAS[sistema].cuatroBotones ? 'X' : 'START', correr: 'B', direcciones: 8, palancas: false, seis: false }
}

/** El mando de un juego, con lo que no valga para su consola cambiado por lo de por defecto. */
export function mandoDe(mandos: Ajustes['mandos'], juegoId: string, sistema: Sistema): MandoJuego {
  const base = mandoPorDefecto(sistema)
  const guardado = mandos[juegoId] ?? {}
  return {
    // Nintendo 64 no tiene mando para juegos de rol: su disposición es fija (tampoco Neo Geo ni, por
    // ahora, Saturn)
    jrpg: SISTEMAS[sistema].n64 || SISTEMAS[sistema].neogeo || SISTEMAS[sistema].saturn || SISTEMAS[sistema].ps2 ? false : (guardado.jrpg ?? base.jrpg),
    menu: guardado.menu && menusDe(sistema).includes(guardado.menu) ? guardado.menu : base.menu,
    correr: guardado.correr && correrDe(sistema).includes(guardado.correr) ? guardado.correr : base.correr,
    direcciones: guardado.direcciones === 4 ? 4 : 8,
    palancas: (!!SISTEMAS[sistema].psx && !!guardado.palancas) || !!SISTEMAS[sistema].ps2,
    seis: sistema === 'md' && !!guardado.seis,
  }
}

/** X e Y que siguen a la vista en el modo JRPG (los que no hacen de menú), más pequeños. */
export function extrasJrpg(sistema: Sistema, menu: BotonMenu): ('X' | 'Y')[] {
  // Mega Drive: su A (la Y de libretro) se queda a la vista si no hace de menú
  if (SISTEMAS[sistema].tresBotones) return menu === 'Y' ? [] : ['Y']
  if (!SISTEMAS[sistema].cuatroBotones) return []
  return (['X', 'Y'] as const).filter((b) => b !== menu)
}

// Correr fijo y turbo: en src/emulador/mascaras.ts desde la v0.31.0, para el hilo del motor
export { FOTOGRAMAS_TURBO, mascaraConCorrer, mascaraConTurbo } from '../emulador/mascaras'

export const bitCorrer = (b: BotonCorrer) => bit(b)

/**
 * Mando de seis botones de Mega Drive (v0.52.2): Genesis Plus GX lee X, Y y Z en L, X y R de libretro,
 * y Mode en Select. A, B y C siguen donde estaban (Y, B y A de libretro, `etiquetas` de la consola).
 */
export const ETIQUETAS_SEIS: Partial<Record<NombreBoton, string>> = { Y: 'A', B: 'B', A: 'C', L: 'X', X: 'Y', R: 'Z', SELECT: 'Mode' }

/**
 * Saturn (v0.54.0): nombre en la consola de cada botón de libretro (Yabause lee A, B y C en B, A y R; X,
 * Y y Z en Y, X y L, y L y R en L2 y R2)
 */
export const ETIQUETAS_SATURN: Partial<Record<NombreBoton, string>> = { B: 'A', A: 'B', R: 'C', Y: 'X', X: 'Y', L: 'Z', L2: 'L', R2: 'R' }

/** Botones a los que se puede poner turbo en cada consola (con `seis`, también X, Y y Z de Mega Drive). */
export function botonesTurbo(sistema: Sistema, seis = false): NombreBoton[] {
  const info = SISTEMAS[sistema]
  if (info.n64) return ['A', 'B', 'Z', 'L', 'R']
  // Neo Geo (v0.53.0): A, B, C y D, que son B, A, Y y X de libretro
  if (info.neogeo) return ['B', 'A', 'Y', 'X']
  // Saturn (v0.54.0): A, B, C, X, Y y Z
  if (info.saturn) return ['B', 'A', 'R', 'Y', 'X', 'L']
  if (info.tresBotones && seis) return ['Y', 'B', 'A', 'L', 'X', 'R']
  return [
    ...(info.tresBotones ? (['Y'] as NombreBoton[]) : []),
    ...(['A', 'B'] as NombreBoton[]),
    ...(info.cuatroBotones ? (['X', 'Y'] as NombreBoton[]) : []),
    ...(info.hombros ? (['L', 'R'] as NombreBoton[]) : []),
  ]
}

/** Máscara de los botones con turbo de un juego (solo los que tiene su consola). */
export function mascaraTurbo(mandos: Ajustes['mandos'], juegoId: string, sistema: Sistema): number {
  const validos = botonesTurbo(sistema, mandoDe(mandos, juegoId, sistema).seis)
  return (mandos[juegoId]?.turbo ?? []).filter((b) => validos.includes(b)).reduce((m, b) => m | bit(b), 0)
}


