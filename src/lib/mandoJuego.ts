/**
 * Mando para juegos de rol (JRPG), activado por juego (v0.13.0, petición del usuario: «solo para
 * JRPG, no para todos los juegos»). A grande donde descansa el pulgar, B y el botón de menú del
 * juego a su alrededor, y «correr fijo»: un toque deja pulsado B o Y (configurable) y otro lo suelta.
 * En PlayStation (v0.74.0, petición del usuario), los cuatro botones en su sitio del mando de la consola,
 * con el de aceptar más grande (✕ por defecto, u ○) y «correr» con ○, ✕ o □. La Dreamcast (v0.111.0), igual,
 * con sus letras; en la Saturn, que tiene seis botones, A o C grande y el resto alrededor.
 */
import { cambiarAjustes, leerAjustes, type Ajustes } from './ajustes'
import { admiteSeis, SISTEMAS, type Sistema } from './sistemas'
import { OPCION_PANORAMICO_GC, panoramicoDe } from './panoramico'
import { clavePsx, factorDc, factorN64, factorPs2, OPCION_RESOLUCION_GC, OPCION_RESOLUCION_PS2, opcionesGc } from './resolucion'
import { bit, type NombreBoton } from '../emulador/botones'
import type { PasoPantallas, PrincipalDS } from '../emulador/pantallasDS'
import type { ClaveDisposicion, DisposicionPiezas } from './disposicionMando'
import type { Reparto } from './mandoFisico'
import { GRADOS_VOLANTE, type GradosVolante } from '../emulador/volante'

/** L, en la Saturn: su Z */
export type BotonMenu = 'X' | 'Y' | 'L' | 'START' | 'SELECT'
export type BotonCorrer = 'A' | 'B' | 'X' | 'Y' | 'L'
/**
 * El botón grande, el de aceptar: A en todas las consolas; en PlayStation, ✕ (B) u ○ (A); en Dreamcast, su A (B) o su
 * B (A); en Saturn, su A (B) o su C (R)
 */
export type BotonAceptar = 'A' | 'B' | 'R'

export interface MandoJuego {
  jrpg: boolean
  /** El botón que abre el menú en ese juego (X en Final Fantasy o Chrono Trigger; Start en GBA) */
  menu: BotonMenu
  /** El botón que se mantiene pulsado para correr */
  correr: BotonCorrer
  /**
   * PlayStation (v0.74.0): el botón de aceptar, el grande. ✕ en la mayoría de los juegos europeos y
   * americanos; ○ en los japoneses y en algunos otros. También en PSP, Dreamcast y Saturn. En las demás
   * consolas, siempre A.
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
  /** DS y 3DS (v0.111.0): la palanca derecha de un mando mueve el lápiz por la pantalla táctil */
  lapiz: boolean
  /**
   * PlayStation 2 (v0.131.0): los gatillos de un mando hacen de acelerador (✕, el derecho) y freno (□, el izquierdo) por
   * lo apretados que van, como los botones con presión del DualShock 2. L2 y R2 pasan a L3 y R3
   */
  gatillos: boolean
  /** El iPhone como volante (v0.160.0): girarlo mueve la palanca izquierda a los lados */
  volante: boolean
  /** Grados a cada lado para el giro completo */
  gradosVolante: GradosVolante
  /** Con el volante y en horizontal, acelerador y freno grandes, uno para cada pulgar (v0.160.0, petición del usuario) */
  conducir: boolean
  /** Qué botón de la consola es cada pedal */
  acelerar: NombreBoton
  frenar: NombreBoton
}

/**
 * Ajustes de pantalla y botones que se guardan por juego (v0.13.3, petición del usuario). Los de
 * Ajustes son los de por defecto para los juegos que no tienen los suyos.
 */
/** Apartado «Pantalla» (v0.18.0): imagen, por juego. */
export const CLAVES_PANTALLA = ['pantallaGrande', 'nitido', 'coloresConsola', 'panoramico', 'snesAspecto', 'resolucionN64', 'resolucionPsx', 'dibujoPsx', 'escalaPsx', 'texturasPsx', 'traductorPsx', 'traductorN64', 'traductorNds', 'resolucionGc', 'resolucionPs2', 'mejoraImagen', 'resolucionDc', 'resolucionPsp', 'texturasPsp', 'texturasHd', 'resolucion3ds', 'segunda3ds', 'dosOjos3ds', 'hiloDibujo3ds', 'pantallas3ds', 'traductorGc', 'traductorVita', 'dosHilosGc', 'dibujoAparteGc', 'sombreadoresGc', 'imagenesGc', 'dibujoN64', 'redondeoPs2', 'redondeoVuPs2', 'filtroGlPs2', 'dosHilosPs2', 'dibujadoPs2', 'lotesPs2', 'traductorPs2', 'traductorVuPs2', 'imagenesPs2', 'esperasIopPs2', 'enLineaPs2', 'esperasEePs2', 'pantallasDS', 'tamanoMiniDS', 'filtro', 'intensidadFiltro', 'limite30', 'ahorroCalor'] as const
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
  /** DS y 3DS: entre qué disposiciones pasa el botón (v0.187.0); sin elegir, las de `pasosDe` */
  pasosPantallas?: PasoPantallas[]
  miniDS?: { x: number; y: number }
  /** Botones con turbo en este juego (v0.19.0) */
  turbo?: NombreBoton[]
  /** Qué hace cada botón del mando Bluetooth o USB, solo en este juego (v0.91.0) */
  reparto?: Reparto
  /** Botones movidos por el usuario, por orientación (v0.20.0) */
  disposicion?: Partial<Record<ClaveDisposicion, DisposicionPiezas>>
}

/** Los de carreras: ahí cada imagen cuenta, así que el ahorro automático viene quitado (v0.134.0, petición del usuario) */
const DE_CARRERAS = /f-?\s?zero|gran turismo|burnout|need for speed|ridge racer|wipeout|mario kart|midnight club|outrun|\brally\b|test drive|forza|formula (one|1)|\bf1\b|\bgrand prix\b|motogp|tourist trophy/i

/** Si el juego baja solo a la mitad de imágenes cuando el iPhone se calienta (v0.134.0) */
export function ahorroCalorDe(a: Ajustes, juego: { id: string; nombre: string }): boolean {
  return a.mandos[juego.id]?.ahorroCalor ?? (a.ahorroCalor && !DE_CARRERAS.test(juego.nombre))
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
  // El panorámico forzado (v0.180.0): GLideN64 y Flycast lo leen al abrir; Dolphin, también en marcha
  const ancho = panoramicoDe(c.panoramico, sistema) === 'forzado' ? '|ancho' : ''
  // Por el factor (v0.51.8): con «normal» o «alta» guardados de antes, tocar la opción ya marcada
  // reabría el juego a la misma resolución
  if (sistema === 'n64') return `${factorN64(c.resolucionN64)}|${c.dibujoN64 === 'rapido' ? 'rapido' : 'completo'}${ancho}`
  if (sistema === 'psx') return `${clavePsx(c)}|${c.traductorPsx === false ? 'interprete' : 'traductor'}${c.dibujoPsx === 'grafica' && c.texturasPsx === false ? '|sin-hd' : ''}`
  // La resolución de GameCube y la de PlayStation 2 se cambian en marcha (v0.129.0)
  if (sistema === 'gc') {
    const { [OPCION_RESOLUCION_GC]: _r, [OPCION_PANORAMICO_GC]: _p, ...resto } = opcionesGc(c, serie)
    return `${Object.values(resto).join('|')}|${c.texturasHd}`
  }
  if (sistema === 'dc') return factorDc(c.resolucionDc) + ancho
  // El hilo de dibujo se elige al abrir (v0.202.0); lo demás de la 3DS, en marcha
  if (sistema === 'n3ds') return c.hiloDibujo3ds ? 'hilo' : ''
  // La resolución de la PSP, también en marcha (v0.177.0)
  if (sistema === 'psp') return c.texturasPsp
  // PlayStation 2 (v0.59.4): Play! solo los lee al arrancar el disco
  if (sistema === 'ps2') {
    const { [OPCION_RESOLUCION_PS2]: _r, ...resto } = opcionesPs2(c)
    return `${Object.values(resto).join('|')}|${c.texturasHd}`
  }
  return ''
}

/**
 * Ajustes de emulación de PlayStation 2 (v0.59.4) para el núcleo. La geometría solo se redondea si también
 * se redondea el código del procesador.
 */
export function opcionesPs2(c: Partial<Pick<ControlesMando, 'resolucionPs2'>> & Pick<ControlesMando, 'redondeoPs2' | 'redondeoVuPs2' | 'filtroGlPs2' | 'dosHilosPs2' | 'dibujadoPs2' | 'lotesPs2' | 'traductorPs2' | 'traductorVuPs2' | 'imagenesPs2' | 'esperasIopPs2' | 'enLineaPs2' | 'esperasEePs2'>): Record<string, string> {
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
    // La resolución con la que dibuja (v0.127.0)
    [OPCION_RESOLUCION_PS2]: factorPs2(c.resolucionPs2),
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

export const NOMBRE_BOTON: Record<BotonMenu | BotonCorrer | BotonAceptar, string> = { X: 'X', Y: 'Y', L: 'L', R: 'R', START: 'Start', SELECT: 'Select', A: 'A', B: 'B' }

/** Lo que pone en un botón de esa consola: su símbolo o letra (○, ✕, △ y □ en PlayStation) o el de libretro. */
export function nombreBoton(sistema: Sistema, b: BotonMenu | BotonCorrer | BotonAceptar): string {
  if (b === 'SELECT' || b === 'START') return NOMBRE_BOTON[b]
  return (SISTEMAS[sistema].saturn ? ETIQUETAS_SATURN[b] : SISTEMAS[sistema].etiquetas?.[b as 'A']) ?? NOMBRE_BOTON[b]
}

/** Botones que pueden hacer de menú en cada consola. */
export function menusDe(sistema: Sistema): BotonMenu[] {
  const info = SISTEMAS[sistema]
  // X, Y y Z de la Saturn, en su orden
  if (info.saturn) return ['Y', 'X', 'L', 'START']
  const todos: BotonMenu[] = info.cuatroBotones ? ['X', 'Y', 'START', 'SELECT'] : info.tresBotones ? ['Y', 'START'] : ['START', 'SELECT']
  return info.sinSelect ? todos.filter((b) => b !== 'SELECT') : todos
}

/** Consolas con los cuatro botones de la PlayStation y mando para juegos de rol: PlayStation y PSP (v0.88.0) */
export const conSimbolos = (sistema: Sistema) => !!SISTEMAS[sistema].psx || !!SISTEMAS[sistema].psp

/** Consolas donde se acepta con el botón de abajo (✕ en PlayStation, A en Dreamcast) y se cancela con el de la derecha */
const aceptaAbajo = (sistema: Sistema) => conSimbolos(sistema) || !!SISTEMAS[sistema].dc

/** Consolas con pantalla táctil donde la palanca derecha de un mando puede hacer de lápiz (v0.111.0) */
export const conLapiz = (sistema: Sistema): sistema is 'nds' | 'n3ds' => sistema === 'nds' || sistema === 'n3ds'

/** Consolas con mando para juegos de rol; en las demás, la disposición es fija */
export function admiteJrpg(sistema: Sistema): boolean {
  const s = SISTEMAS[sistema]
  return !(s.n64 || s.neogeo || s.ps2 || s.gc || s.vita)
}

/** Botones con los que se puede correr: Y solo si la consola lo tiene; en PlayStation y PSP, ○, ✕ o □. */
export function correrDe(sistema: Sistema): BotonCorrer[] {
  if (aceptaAbajo(sistema)) return ['A', 'B', 'Y']
  // Saturn: B, el de cancelar, o X, Y y Z
  if (SISTEMAS[sistema].saturn) return ['A', 'Y', 'X', 'L']
  return SISTEMAS[sistema].cuatroBotones ? ['B', 'Y'] : ['B']
}

/** Botones que pueden ir grandes, como el de aceptar: PlayStation y PSP eligen entre ✕ y ○, Dreamcast entre A y B, y Saturn entre A y C. */
export function aceptarDe(sistema: Sistema): BotonAceptar[] {
  if (SISTEMAS[sistema].saturn) return ['B', 'R']
  return aceptaAbajo(sistema) ? ['B', 'A'] : ['A']
}

/** El otro de ✕ y ○: con ✕ para aceptar, se corre con ○ (el de cancelar), y al revés. En la Saturn, siempre su B. */
export const otroAceptar = (b: BotonAceptar): 'A' | 'B' => (b === 'A' ? 'B' : 'A')

export function mandoPorDefecto(sistema: Sistema): MandoJuego {
  // PlayStation (v0.74.0): ✕ para aceptar y ○ para correr, como en la mayoría de los juegos europeos
  const aceptar = aceptarDe(sistema)[0]
  return { jrpg: false, menu: SISTEMAS[sistema].cuatroBotones || SISTEMAS[sistema].saturn ? 'X' : 'START', correr: otroAceptar(aceptar), aceptar, direcciones: 8, palancas: false, seis: false, arcade: false, lapiz: conLapiz(sistema), gatillos: false, volante: false, gradosVolante: 30, conducir: true, ...pedalesDe(sistema) }
}

/** El mando de un juego, con lo que no valga para su consola cambiado por lo de por defecto. */
export function mandoDe(mandos: Ajustes['mandos'], juegoId: string, sistema: Sistema): MandoJuego {
  const base = mandoPorDefecto(sistema)
  const guardado = mandos[juegoId] ?? {}
  const palancas = (!!SISTEMAS[sistema].psx && !!guardado.palancas) || !!SISTEMAS[sistema].ps2 || !!SISTEMAS[sistema].gc || !!SISTEMAS[sistema].dc || !!SISTEMAS[sistema].psp || !!SISTEMAS[sistema].n3ds || !!SISTEMAS[sistema].vita
  const volante = conVolante(sistema, palancas) && !!guardado.volante
  return {
    jrpg: admiteJrpg(sistema) && (guardado.jrpg ?? base.jrpg),
    menu: guardado.menu && menusDe(sistema).includes(guardado.menu) ? guardado.menu : base.menu,
    correr: correrGuardado(guardado, sistema) ?? base.correr,
    aceptar: guardado.aceptar && aceptarDe(sistema).includes(guardado.aceptar) ? guardado.aceptar : base.aceptar,
    direcciones: guardado.direcciones === 4 ? 4 : 8,
    palancas,
    seis: admiteSeis(sistema) && !!guardado.seis,
    arcade: !!SISTEMAS[sistema].neogeo && !!guardado.arcade,
    lapiz: conLapiz(sistema) && guardado.lapiz !== false,
    // Con el iPhone como volante, los gatillos ya son el acelerador y el freno si no se ha dicho otra cosa (v0.161.0)
    gatillos: !!SISTEMAS[sistema].ps2 && (guardado.gatillos ?? volante),
    volante,
    gradosVolante: GRADOS_VOLANTE.find((g) => g === guardado.gradosVolante) ?? base.gradosVolante,
    conducir: guardado.conducir !== false,
    acelerar: botonesPedal(sistema).find((b) => b === guardado.acelerar) ?? base.acelerar,
    frenar: botonesPedal(sistema).find((b) => b === guardado.frenar) ?? base.frenar,
  }
}

/** Con lo que aceleran y frenan casi todos los juegos de coches de cada consola */
function pedalesDe(sistema: Sistema): { acelerar: NombreBoton; frenar: NombreBoton } {
  if (SISTEMAS[sistema].dc) return { acelerar: 'R', frenar: 'L' }
  return conSimbolos(sistema) || SISTEMAS[sistema].vita || SISTEMAS[sistema].ps2 ? { acelerar: 'B', frenar: 'Y' } : { acelerar: 'A', frenar: 'B' }
}

/** Los botones de la derecha del mando */
export function botonesCara(sistema: Sistema): NombreBoton[] {
  return SISTEMAS[sistema].n64 ? ['A', 'B', 'C_ARRIBA', 'C_IZQUIERDA', 'C_DERECHA', 'C_ABAJO'] : ['X', 'A', 'B', 'Y']
}

/** Los que pueden ir en un pedal: los de la derecha del mando y los que tenga arriba */
export function botonesPedal(sistema: Sistema): NombreBoton[] {
  const s = SISTEMAS[sistema]
  const arriba: NombreBoton[] = s.n64 ? ['Z', 'R'] : s.gc ? ['L', 'R', 'Z'] : s.psx || s.ps2 ? ['L', 'R', 'L2', 'R2'] : ['L', 'R']
  return [...botonesCara(sistema), ...arriba]
}

/** Se puede conducir girando el iPhone: en los juegos con palanca analógica (en PlayStation, con las suyas activadas) */
export const conVolante = (sistema: Sistema, palancas: boolean): boolean => !!SISTEMAS[sistema].n64 || palancas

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

/**
 * X e Y que siguen a la vista en el modo JRPG (los que no hacen de menú), más pequeños. En la Saturn, también Z (L) y
 * el que no se usa para aceptar de A y C (B y R).
 */
export function extrasJrpg(sistema: Sistema, menu: BotonMenu, aceptar: BotonAceptar = 'A'): ('X' | 'Y' | 'L' | 'B' | 'R')[] {
  if (SISTEMAS[sistema].saturn) return [aceptar === 'R' ? 'B' : 'R', ...(['Y', 'X', 'L'] as const).filter((b) => b !== menu)]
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


