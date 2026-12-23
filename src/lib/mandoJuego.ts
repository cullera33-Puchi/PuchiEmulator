/**
 * Mando para juegos de rol (JRPG), activado por juego (v0.13.0, petición del usuario: «solo para
 * JRPG, no para todos los juegos»). A grande donde descansa el pulgar, B y el botón de menú del
 * juego a su alrededor, y «correr fijo»: un toque deja pulsado B o Y (configurable) y otro lo suelta.
 * En PlayStation (v0.74.0, petición del usuario), los cuatro botones en su sitio del mando de la consola,
 * con el de aceptar más grande (✕ por defecto, u ○) y «correr» con ○, ✕ o □.
 */
import { cambiarAjustes, leerAjustes, type Ajustes } from './ajustes'
import { admiteSeis, SISTEMAS, type Sistema } from './sistemas'
import { clavePsx, factorDc, factorN64, factorPsp, opcionesGc } from './resolucion'
import { bit, type NombreBoton } from '../emulador/botones'
import type { PrincipalDS } from '../emulador/pantallasDS'
import type { DisposicionPiezas, Orientacion } from './disposicionMando'
import type { Reparto } from './mandoFisico'

export type BotonMenu = 'X' | 'Y' | 'START' | 'SELECT'
export type BotonCorrer = 'A' | 'B' | 'Y'
/** El botón grande, el de aceptar: A en todas las consolas; en PlayStation, ✕ (B) u ○ (A) */
export type BotonAceptar = 'A' | 'B'

export interface MandoJuego {
  jrpg: boolean
  /** El botón que abre el menú en ese juego (X en Final Fantasy o Chrono Trigger; Start en GBA) */
  menu: BotonMenu
  /** El botón que se mantiene pulsado para correr */
  correr: BotonCorrer
  /**
   * PlayStation (v0.74.0): el botón de aceptar, el grande. ✕ en la mayoría de los juegos europeos y
   * americanos; ○ en los japoneses y en algunos otros. En las demás consolas, siempre A.
   */
  aceptar: BotonAceptar
  /** Cruceta con diagonales (8) o sin ellas (4), para los juegos que se mueven por casillas */
  direcciones: 8 | 4
  /** PlayStation (v0.38.0): las dos palancas analógicas del DualShock en la pantalla */
  palancas: boolean
  /** Mega Drive (v0.52.2): mando de seis botones (X, Y y Z encima de A, B y C, y Mode) */
  seis: boolean
  /** Neo Geo (v0.82.1): palanca de recreativa en lugar de la cruceta */
  arcade: boolean
}

/**
 * Ajustes de pantalla y botones que se guardan por juego (v0.13.3, petición del usuario). Los de
 * Ajustes son los de por defecto para los juegos que no tienen los suyos.
 */
/** Apartado «Pantalla» (v0.18.0): imagen, por juego. */
export const CLAVES_PANTALLA = ['pantallaGrande', 'nitido', 'coloresConsola', 'snesAspecto', 'resolucionN64', 'resolucionPsx', 'dibujoPsx', 'escalaPsx', 'texturasPsx', 'traductorPsx', 'resolucionGc', 'resolucionDc', 'resolucionPsp', 'texturasPsp', 'resolucion3ds', 'pantallas3ds', 'traductorGc', 'traductorVita', 'dosHilosGc', 'dibujoAparteGc', 'sombreadoresGc', 'dibujoN64', 'redondeoPs2', 'redondeoVuPs2', 'filtroGlPs2', 'dosHilosPs2', 'dibujadoPs2', 'lotesPs2', 'traductorPs2', 'traductorVuPs2', 'imagenesPs2', 'esperasIopPs2', 'enLineaPs2', 'esperasEePs2', 'pantallasDS', 'tamanoMiniDS', 'filtro', 'intensidadFiltro', 'limite30'] as const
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
  /** Qué hace cada botón del mando Bluetooth o USB, solo en este juego (v0.91.0) */
  reparto?: Reparto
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
 * Lo que el núcleo solo lee al abrir el juego (v0.51.2): resolución de N64, PlayStation y GameCube y
 * dibujo de N64. Si cambia con el juego abierto, se reabre en el mismo punto al cerrar el menú. `serie`: el
 * código del disco de GameCube, que decide sus hilos.
 */
export function claveImagen(a: Ajustes, juegoId: string, sistema: Sistema, serie?: string | null): string {
  const c = controlesDe(a, juegoId)
  // Por el factor (v0.51.8): con «normal» o «alta» guardados de antes, tocar la opción ya marcada
  // reabría el juego a la misma resolución
  if (sistema === 'n64') return `${factorN64(c.resolucionN64)}|${c.dibujoN64 === 'rapido' ? 'rapido' : 'completo'}`
  if (sistema === 'psx') return `${clavePsx(c)}|${c.traductorPsx === false ? 'interprete' : 'traductor'}${c.dibujoPsx === 'grafica' && c.texturasPsx === false ? '|sin-hd' : ''}`
  if (sistema === 'gc') return Object.values(opcionesGc(c, serie)).join('|')
  if (sistema === 'dc') return factorDc(c.resolucionDc)
  if (sistema === 'psp') return `${factorPsp(c.resolucionPsp)}|${c.texturasPsp}`
  // PlayStation 2 (v0.59.4): Play! solo los lee al arrancar el disco
  if (sistema === 'ps2') return Object.values(opcionesPs2(c)).join('|')
  return ''
}

/**
 * Ajustes de emulación de PlayStation 2 (v0.59.4) para el núcleo. La geometría solo se redondea si también
 * se redondea el código del procesador.
 */
export function opcionesPs2(c: Pick<ControlesMando, 'redondeoPs2' | 'redondeoVuPs2' | 'filtroGlPs2' | 'dosHilosPs2' | 'dibujadoPs2' | 'lotesPs2' | 'traductorPs2' | 'traductorVuPs2' | 'imagenesPs2' | 'esperasIopPs2' | 'enLineaPs2' | 'esperasEePs2'>): Record<string, string> {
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
    // El código del procesador, traducido por la app y no por Play! (v0.96.0)
    'play-traductor': c.traductorPs2 === false ? 'no' : 'si',
    // Los microprogramas de la geometría (la VU1), también traducidos por la app (v0.97.0)
    'play-traductor-vu': c.traductorVuPs2 === false ? 'no' : 'si',
    // Imágenes que hace el juego (v0.110.0)
    'play-imagenes': c.imagenesPs2 ?? 'auto',
    // Saltar las esperas del IOP que preguntan la hora sin parar (v0.69.0)
    'play-esperas-iop': c.esperasIopPs2 === false ? 'no' : 'si',
    // Funciones minúsculas del EE en línea (v0.72.0)
    'play-en-linea': c.enLineaPs2 === false ? 'no' : 'si',
    // Esperas del EE repartidas en dos bloques (v0.73.0). Los lotes del IOP y la tabla común (en pruebas desde
    // la v0.69.0) se quitaron: los dos cerraban la app
    'play-esperas-ee': c.esperasEePs2 === false ? 'no' : 'si',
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

export const NOMBRE_BOTON: Record<BotonMenu | BotonCorrer, string> = { X: 'X', Y: 'Y', START: 'Start', SELECT: 'Select', A: 'A', B: 'B' }

/** Lo que pone en un botón de esa consola: su símbolo o letra (○, ✕, △ y □ en PlayStation) o el de libretro. */
export function nombreBoton(sistema: Sistema, b: BotonMenu | BotonCorrer): string {
  return b === 'SELECT' || b === 'START' ? NOMBRE_BOTON[b] : (SISTEMAS[sistema].etiquetas?.[b] ?? NOMBRE_BOTON[b])
}

/** Botones que pueden hacer de menú en cada consola. */
export function menusDe(sistema: Sistema): BotonMenu[] {
  const info = SISTEMAS[sistema]
  const todos: BotonMenu[] = info.cuatroBotones ? ['X', 'Y', 'START', 'SELECT'] : info.tresBotones ? ['Y', 'START'] : ['START', 'SELECT']
  return info.sinSelect ? todos.filter((b) => b !== 'SELECT') : todos
}

/** Consolas con los cuatro botones de la PlayStation y mando para juegos de rol: PlayStation y PSP (v0.88.0) */
export const conSimbolos = (sistema: Sistema) => !!SISTEMAS[sistema].psx || !!SISTEMAS[sistema].psp

/** Botones con los que se puede correr: Y solo si la consola lo tiene; en PlayStation y PSP, ○, ✕ o □. */
export function correrDe(sistema: Sistema): BotonCorrer[] {
  if (conSimbolos(sistema)) return ['A', 'B', 'Y']
  return SISTEMAS[sistema].cuatroBotones ? ['B', 'Y'] : ['B']
}

/** Botones que pueden ir grandes, como el de aceptar: solo PlayStation y PSP eligen entre ✕ y ○. */
export function aceptarDe(sistema: Sistema): BotonAceptar[] {
  return conSimbolos(sistema) ? ['B', 'A'] : ['A']
}

/** El otro de ✕ y ○: con ✕ para aceptar, se corre con ○ (el de cancelar), y al revés. */
export const otroAceptar = (b: BotonAceptar): BotonAceptar => (b === 'A' ? 'B' : 'A')

export function mandoPorDefecto(sistema: Sistema): MandoJuego {
  // PlayStation (v0.74.0): ✕ para aceptar y ○ para correr, como en la mayoría de los juegos europeos
  const aceptar: BotonAceptar = conSimbolos(sistema) ? 'B' : 'A'
  return { jrpg: false, menu: SISTEMAS[sistema].cuatroBotones ? 'X' : 'START', correr: otroAceptar(aceptar), aceptar, direcciones: 8, palancas: false, seis: false, arcade: false }
}

/** El mando de un juego, con lo que no valga para su consola cambiado por lo de por defecto. */
export function mandoDe(mandos: Ajustes['mandos'], juegoId: string, sistema: Sistema): MandoJuego {
  const base = mandoPorDefecto(sistema)
  const guardado = mandos[juegoId] ?? {}
  return {
    // Nintendo 64 no tiene mando para juegos de rol: su disposición es fija (tampoco Neo Geo ni, por
    // ahora, Saturn, PlayStation 2, GameCube, Dreamcast y PS Vita)
    jrpg: SISTEMAS[sistema].n64 || SISTEMAS[sistema].neogeo || SISTEMAS[sistema].saturn || SISTEMAS[sistema].ps2 || SISTEMAS[sistema].gc || SISTEMAS[sistema].dc || SISTEMAS[sistema].vita ? false : (guardado.jrpg ?? base.jrpg),
    menu: guardado.menu && menusDe(sistema).includes(guardado.menu) ? guardado.menu : base.menu,
    correr: correrGuardado(guardado, sistema) ?? base.correr,
    aceptar: guardado.aceptar && aceptarDe(sistema).includes(guardado.aceptar) ? guardado.aceptar : base.aceptar,
    direcciones: guardado.direcciones === 4 ? 4 : 8,
    palancas: (!!SISTEMAS[sistema].psx && !!guardado.palancas) || !!SISTEMAS[sistema].ps2 || !!SISTEMAS[sistema].gc || !!SISTEMAS[sistema].dc || !!SISTEMAS[sistema].psp || !!SISTEMAS[sistema].n3ds || !!SISTEMAS[sistema].vita,
    seis: admiteSeis(sistema) && !!guardado.seis,
    arcade: !!SISTEMAS[sistema].neogeo && !!guardado.arcade,
  }
}

/**
 * El botón de correr guardado, si vale para la consola. En PlayStation, lo guardado antes de la v0.74.0
 * (sin `aceptar`) era con ○ grande y «correr» con ✕ (B) por defecto: ese B pasa al de ahora, ○, que es el
 * de cancelar con ✕ grande. □ (Y), si se eligió, se respeta.
 */
function correrGuardado(guardado: Partial<MandoJuego>, sistema: Sistema): BotonCorrer | undefined {
  const c = guardado.correr
  if (!c || !correrDe(sistema).includes(c)) return undefined
  if (SISTEMAS[sistema].psx && !guardado.aceptar && c === 'B') return undefined
  return c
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
  // GameCube: A, B, X, Y, Z (L2 de la app) y L y R al fondo
  if (info.gc) return ['A', 'B', 'X', 'Y', 'Z', 'L', 'R']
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


