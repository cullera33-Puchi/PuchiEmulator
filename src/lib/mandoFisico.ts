/**
 * Mandos Bluetooth y USB (v0.91.0): qué mando es y qué hace cada botón. Lo que cambia el usuario se guarda por
 * consola (`mandoFisico.repartos`) y, si lo prefiere, solo para un juego (`mandos[juego].reparto`), que manda.
 *
 * Un mando que se engancha al iPhone (el Razer Kishi V3 del usuario) obliga a jugar en horizontal con las dos
 * manos en él: los botones de la pantalla y el menú sobran, y la imagen va sola (`soloImagen`).
 *
 * Botones traseros: Safari solo da a la app los botones estándar, así que los del Kishi llegan como el botón que
 * se les asigne en el propio mando. Lo cómodo es L3 y R3 (pulsar las palancas), que casi ningún juego usa.
 */
import { EN_ORDENADOR } from './ordenador'
import { dosPantallas } from '../emulador/pantallasDS'
import { bit, botonesDeMando, botonesDeMandoGc, ZONA_PALANCA, type AjustePalanca, type NombreBoton } from '../emulador/botones'
import { cambiarAjustes, leerAjustes, type Ajustes } from './ajustes'
import { botonesTurbo, conVolante, ETIQUETAS_SATURN, ETIQUETAS_SEIS, mandoDe } from './mandoJuego'
import { consolaDe, SISTEMAS, type Consola, type Sistema } from './sistemas'

/** Lo que hace la app con un botón, fuera del juego */
export type FuncionMando = 'menu' | 'guardar' | 'cargar' | 'avance' | 'avance-mantener' | 'lenta' | 'correr' | 'pantalla' | 'disposicion' | 'soplar' | 'centrar'
/** Lo que hace un botón del mando: uno de la consola, el mismo con turbo, algo de la app o nada */
export type Destino = NombreBoton | `turbo:${NombreBoton}` | `app:${FuncionMando}` | 'nada'
/** Por botón de la distribución estándar (`MANDO`); los que no están hacen lo de siempre */
export type Reparto = Partial<Record<number, Destino>>
export type SoloImagen = 'auto' | 'si' | 'no'
export type ZonaMuerta = 'auto' | 'pequena' | 'normal' | 'grande'
export type RespuestaPalanca = 'directa' | 'precisa'

export interface ModeloMando {
  /** Se engancha al iPhone, a los dos lados */
  acoplado: boolean
  kishi: boolean
  /** Los nombres de sus botones */
  letras: 'xbox' | 'playstation' | 'nintendo'
  /** La app sabe qué letras lleva (v0.95.0); con uno desconocido se suponen las de Xbox */
  conocido: boolean
  nombre: string
}

const DE_PLAYSTATION = /dualsense|dualshock|playstation|^wireless controller/i
const CON_LETRAS_NINTENDO = /joy-?con|nintendo|switch|^pro controller/i

/** El mando por lo que dice Safari de él: su nombre y «Extended Gamepad» detrás */
export function modeloDe(id: string | undefined): ModeloMando {
  const nombre = (id ?? '').replace(/\s*\(.*$/, '').replace(/\s*(Extended )?Gamepad$/i, '').trim()
  const kishi = /kishi/i.test(nombre)
  return {
    acoplado: kishi || /backbone/i.test(nombre),
    kishi,
    letras: DE_PLAYSTATION.test(nombre) ? 'playstation' : CON_LETRAS_NINTENDO.test(nombre) ? 'nintendo' : 'xbox',
    conocido: kishi || /backbone|xbox/i.test(nombre) || DE_PLAYSTATION.test(nombre) || CON_LETRAS_NINTENDO.test(nombre),
    nombre,
  }
}

/**
 * En los menús de la app, el que acepta es el de abajo (v0.95.0): en los mandos con las letras de Xbox (el Kishi) y en
 * los de PlayStation, como en sus consolas. En los de Nintendo, el de la derecha, que es su A. Con uno que la app no
 * conoce, lo elegido en Ajustes, Mando. En los juegos no cambia nada: eso es `porEtiqueta`
 */
export function aceptaAbajo(fisico: { porEtiqueta?: boolean; modelo?: string } | undefined): boolean {
  if (fisico?.porEtiqueta) return true
  const m = modeloDe(fisico?.modelo)
  // En el ordenador (v0.222.0) son los de Xbox, aunque aún no se haya dicho cuál es
  return (m.conocido || import.meta.env.MODE === 'ordenador') && m.letras !== 'nintendo'
}

/** Consolas donde «por su nombre» cambia los cuatro botones (Ajustes, Mando) */
export const DE_NINTENDO: ReadonlySet<Sistema> = new Set<Sistema>(['gb', 'gbc', 'gba', 'nes', 'snes', 'nds', 'gc', 'n3ds'])

/** Los botones que se pueden cambiar. Select, Start y la cruceta no: con ellos van los atajos y los menús */
export const CAMBIABLES = [0, 1, 2, 3, 4, 5, 6, 7, 10, 11] as const

const NOMBRES: Record<ModeloMando['letras'], string[]> = {
  xbox: ['A, el de abajo', 'B, el de la derecha', 'X, el de la izquierda', 'Y, el de arriba'],
  playstation: ['✕, el de abajo', '○, el de la derecha', '□, el de la izquierda', '△, el de arriba'],
  nintendo: ['B, el de abajo', 'A, el de la derecha', 'Y, el de la izquierda', 'X, el de arriba'],
}
const OTROS: Record<number, string> = { 4: 'L1', 5: 'R1', 6: 'L2, el gatillo', 7: 'R2, el gatillo', 10: 'L3, pulsar la palanca izquierda', 11: 'R3, pulsar la palanca derecha' }

export const nombreFisico = (i: number, m: ModeloMando): string => NOMBRES[m.letras][i] ?? OTROS[i] ?? `Botón ${i}`

export const NOMBRE_FUNCION: Record<FuncionMando, string> = {
  menu: 'Menú del juego',
  guardar: 'Guardado rápido',
  cargar: 'Cargar el guardado rápido',
  avance: 'Avance rápido',
  'avance-mantener': 'Avance rápido mientras lo mantienes',
  lenta: 'Cámara lenta',
  correr: 'Correr',
  pantalla: 'Cambiar la pantalla grande',
  disposicion: 'Cambiar de disposición de pantallas',
  soplar: 'Soplar',
  centrar: 'Centrar el volante',
}

/** Las que solo se juegan en el ordenador, con los dos gatillos y las palancas que se pulsan (v0.225.0) */
const DE_HOY: Sistema[] = ['wiiu', 'x360', 'ps3', 'switch']

/**
 * L1, L2, R1 y R2 por separado en el mando: PlayStation, PlayStation 2, Saturn (Z y C en L1 y R1, L y R en los
 * gatillos) y, desde la v0.91.0, la 3DS (los gatillos son ZL y ZR; antes hacían también de L y R)
 */
export function cuatroHombros(sistema: Sistema): boolean {
  const info = SISTEMAS[sistema]
  return !!info.psx || !!info.ps2 || !!info.saturn || !!info.n3ds || DE_HOY.includes(sistema)
}

/** El juego usa L3 y R3 (las palancas pulsadas): PlayStation con palancas y PlayStation 2 */
export const usaL3 = (sistema: Sistema, palancas: boolean): boolean => !!SISTEMAS[sistema].ps2 || (!!SISTEMAS[sistema].psx && palancas) || DE_HOY.includes(sistema)

interface Contexto {
  jrpg: boolean
  palancas: boolean
  seis: boolean
  /** PlayStation 2: los gatillos, de acelerador y freno (v0.131.0) */
  gatillos?: boolean
}

/**
 * Lo que hacen L3 y R3 donde el juego no los usa: en la DS, soplar y cambiar de pantalla; en la 3DS, cambiar de pantalla; con el mando
 * para juegos de rol, correr; y con el Kishi, avance rápido al mantener y el menú, para sus botones traseros
 */
export function repartoBase(sistema: Sistema, c: Contexto, modelo: ModeloMando): Reparto {
  // Con los gatillos de acelerador y freno, L2 y R2 de la consola van en las palancas pulsadas (los traseros del Kishi)
  if (usaL3(sistema, c.palancas)) return c.gatillos ? { 10: 'L2', 11: 'R2' } : {}
  const r: Reparto = modelo.kishi ? { 10: 'app:avance-mantener', 11: 'app:menu' } : {}
  if (sistema === 'nds') r[10] = 'app:soplar'
  if (dosPantallas(sistema)) r[11] = 'app:pantalla'
  else if (c.jrpg) r[11] = 'app:correr'
  return r
}

/** El reparto que vale en un juego: lo de siempre, lo de la consola y lo del juego */
export function repartoDe(a: Ajustes, juegoId: string | undefined, sistema: Sistema, modelo: ModeloMando): Reparto {
  const m = mandoDe(a.mandos, juegoId ?? '', sistema)
  const validos = new Set<Destino>(destinosDe(sistema, m).flatMap((g) => g.opciones.map(([d]) => d)))
  const r: Reparto = { ...repartoBase(sistema, m, modelo) }
  for (const propio of [a.mandoFisico?.repartos?.[consolaDe(sistema)], juegoId ? a.mandos[juegoId]?.reparto : undefined])
    for (const [i, d] of Object.entries(propio ?? {})) {
      const n = Number(i)
      if (d && validos.has(d) && (CAMBIABLES as readonly number[]).includes(n)) r[n] = d
    }
  // De acelerador y freno (v0.131.0) no se leen como botones: van aparte, por lo apretados que están
  if (m.gatillos) for (const i of GATILLOS) r[i] = 'nada'
  return r
}

/** Los dos gatillos en la distribución estándar, y lo que hacen de acelerador y freno en PlayStation 2 */
export const GATILLOS = [6, 7] as const
export const DE_CONDUCIR: Partial<Record<number, string>> = { 6: '□, frenar', 7: '✕, acelerar' }

/** Nombre de un botón de la consola */
export function nombreEnConsola(sistema: Sistema, b: NombreBoton, seis = false): string {
  const conSignos = sistema === 'wiiu' || sistema === 'switch'
  const fijos: Partial<Record<NombreBoton, string>> = { START: conSignos ? '+' : 'Start', SELECT: conSignos ? '−' : 'Select', C_ARRIBA: 'C arriba', C_ABAJO: 'C abajo', C_IZQUIERDA: 'C izquierda', C_DERECHA: 'C derecha' }
  const info = SISTEMAS[sistema]
  const propio = (seis ? ETIQUETAS_SEIS[b] : info.saturn ? ETIQUETAS_SATURN[b] : undefined) ?? info.etiquetas?.[b as 'A'] ?? fijos[b]
  if (propio) return propio
  if (info.n3ds || sistema === 'wiiu' || sistema === 'switch') return b === 'L2' ? 'ZL' : b === 'R2' ? 'ZR' : b
  if (info.psx || info.ps2 || sistema === 'ps3') return b === 'L' ? 'L1' : b === 'R' ? 'R1' : b
  return b
}

/** Los botones de la consola a los que se puede llevar uno del mando */
function botonesConsola(sistema: Sistema, c: Contexto): NombreBoton[] {
  const info = SISTEMAS[sistema]
  const lista = [...botonesTurbo(sistema, c.seis)]
  if (info.n64) lista.push('C_ARRIBA', 'C_ABAJO', 'C_IZQUIERDA', 'C_DERECHA')
  if (cuatroHombros(sistema)) lista.push('L2', 'R2')
  if (usaL3(sistema, c.palancas)) lista.push('L3', 'R3')
  lista.push('START')
  if (!info.sinSelect || c.seis) lista.push('SELECT')
  return lista
}

export interface GrupoDestinos {
  titulo: string
  opciones: [Destino, string][]
}

const FUNCIONES_ALLI: Partial<Record<Sistema, readonly FuncionMando[]>> = { ps2: ['menu', 'guardar', 'cargar', 'avance', 'avance-mantener', 'lenta'], gc: ['menu', 'guardar', 'cargar', 'avance-mantener'] }

/** Todo lo que puede hacer un botón en esa consola, por grupos */
export function destinosDe(sistema: Sistema, c: Contexto): GrupoDestinos[] {
  const funciones: FuncionMando[] = ['menu', ...(SISTEMAS[sistema].sinEstados ? [] : (['guardar', 'cargar'] as const)), 'avance', 'avance-mantener', 'lenta']
  if (EN_ORDENADOR)
    // Lo que sabe hacer el emulador con un botón suelto (v0.233.0). Lo demás, con Select
    return [
      { titulo: 'Botones de la consola', opciones: botonesConsola(sistema, c).map((b) => [b, nombreEnConsola(sistema, b, c.seis)]) },
      { titulo: 'De la app', opciones: (FUNCIONES_ALLI[sistema] ?? (['menu'] as const)).map((f) => [`app:${f}`, NOMBRE_FUNCION[f]]) },
      { titulo: 'Sin uso', opciones: [['nada', 'Nada']] },
    ]
  if (c.jrpg) funciones.push('correr')
  if (dosPantallas(sistema)) funciones.push('pantalla', 'disposicion')
  if (sistema === 'nds') funciones.push('soplar')
  if (conVolante(sistema, c.palancas)) funciones.push('centrar')
  return [
    { titulo: 'Botones de la consola', opciones: botonesConsola(sistema, c).map((b) => [b, nombreEnConsola(sistema, b, c.seis)]) },
    { titulo: 'Con turbo', opciones: botonesTurbo(sistema, c.seis).map((b) => [`turbo:${b}`, `${nombreEnConsola(sistema, b, c.seis)} con turbo`]) },
    { titulo: 'De la app', opciones: funciones.map((f) => [`app:${f}`, NOMBRE_FUNCION[f]]) },
    { titulo: 'Sin uso', opciones: [['nada', 'Nada']] },
  ]
}

/** El botón de la consola de uno del mando si no se cambia, leyéndolo como en el juego */
function botonDeSiempre(sistema: Sistema, i: number, c: Contexto, porEtiqueta: boolean): NombreBoton | undefined {
  const m = mascaraDeSiempre(sistema, i, c, porEtiqueta)
  return botonesConsola(sistema, c).find((x) => bit(x) === m)
}

/**
 * Qué botones del mando hacen cada cosa en un juego (v0.222.0), para dárselo al emulador del ordenador: los de la consola por su nombre
 * («CRUZ» es la B de libretro en PlayStation, por ejemplo, y eso lo sabe el programa) y las funciones de la app como «app:menu»
 */
export function repartoEntero(a: Ajustes, juegoId: string, sistema: Sistema): Record<string, number[]> {
  const modelo = modeloDe(a.mandoFisico?.modelo)
  const m = mandoDe(a.mandos, juegoId, sistema)
  const r = repartoDe(a, juegoId, sistema, modelo)
  const salida: Record<string, number[]> = {}
  for (const i of [...CAMBIABLES, 8, 9]) {
    const d = r[i] ?? botonDeSiempre(sistema, i, m, !!a.mandoFisico?.porEtiqueta)
    if (!d) continue
    // «Nada» se dice también: el programa pone en su sitio de siempre los botones de los que no sabe nada
    if (d === 'nada') {
      ;(salida['app:nada'] ??= []).push(i)
      continue
    }
    // El turbo lo lleva cada emulador a su manera: de momento, el botón sin él
    const que = d.replace(/^turbo:/, '')
    ;(salida[que] ??= []).push(i)
  }
  return salida
}

function mascaraDeSiempre(sistema: Sistema, i: number, c: Contexto, porEtiqueta: boolean): number {
  const info = SISTEMAS[sistema]
  const mando = { buttons: Array.from({ length: 17 }, (_, k) => ({ pressed: k === i, touched: k === i, value: k === i ? 1 : 0 })), axes: [0, 0, 0, 0] } as unknown as Gamepad
  return info.gc ? botonesDeMandoGc(mando, { porEtiqueta }) : botonesDeMando(mando, info.n64, cuatroHombros(sistema), usaL3(sistema, c.palancas), { porEtiqueta })
}

/** Lo que hace un botón si no se cambia, con su nombre */
export function deSiempre(sistema: Sistema, i: number, c: Contexto, porEtiqueta: boolean): string {
  const m = mascaraDeSiempre(sistema, i, c, porEtiqueta)
  // mGBA hace turbo de A y de B con los otros dos botones
  if (sistema === 'gba' || sistema === 'gb' || sistema === 'gbc') {
    if (m === bit('X')) return 'A con turbo'
    if (m === bit('Y')) return 'B con turbo'
  }
  const b = botonesConsola(sistema, c).find((x) => bit(x) === m)
  return b ? nombreEnConsola(sistema, b, c.seis) : 'Nada'
}

export function textoDestino(sistema: Sistema, d: Destino, c: Contexto): string {
  for (const g of destinosDe(sistema, c)) for (const [v, t] of g.opciones) if (v === d) return t
  return 'Nada'
}

/** La imagen sola, sin botones ni menú, al usar el mando: lo elegido o, en automático, con los que se enganchan */
export function soloImagenCon(modo: SoloImagen | undefined, modelo: ModeloMando): boolean {
  return modo === 'si' || (modo !== 'no' && modelo.acoplado)
}

/** Los mandos conectados que Safari enseña (hace falta pulsar un botón antes) */
export function mandoConectado(): string | undefined {
  try {
    return (navigator.getGamepads?.() ?? []).find(Boolean)?.id
  } catch {
    return undefined
  }
}

let ultimo = ''
/** Con varios conectados, el que se está usando: en el ordenador, el juego se abre con ese (v0.225.0) */
export function anotarUltimoMando(mandos: readonly (Gamepad | null)[]): void {
  const m = mandos.find((m) => m?.buttons.some((b) => b.pressed) || m?.axes.some((a) => Math.abs(a) > 0.5))
  if (m) ultimo = m.id
}
export const ultimoMando = () => ultimo

/** Guarda qué mando se ha conectado, para que sus ajustes valgan la próxima vez antes de pulsar nada */
export function anotarModelo(id = mandoConectado()): void {
  const fisico = leerAjustes().mandoFisico
  if (id && id !== fisico?.modelo) cambiarAjustes({ mandoFisico: { ...fisico, modelo: id.slice(0, 80) } })
}

export type RepartosConsola = Partial<Record<Consola, Reparto>>

/**
 * Zona muerta y curva de las palancas (v0.95.0). Las del Kishi V3 no tienen holgura, y con la zona de siempre se perdían
 * los giros pequeños (F-Zero GX): en automático, 0,07, desde la v0.95.3, 0,04 y, desde la v0.174.0, 0,02:
 * en los registros del usuario, suelta da siempre 0 exacto
 */
export function ajustePalancas(fisico: Pick<Ajustes['mandoFisico'], 'zonaMuerta' | 'respuesta' | 'modelo'> | undefined): AjustePalanca {
  const zona = { pequena: 0.05, normal: ZONA_PALANCA, grande: 0.25, auto: modeloDe(fisico?.modelo).kishi ? 0.02 : ZONA_PALANCA }[fisico?.zonaMuerta ?? 'auto']
  return { zona, curva: fisico?.respuesta === 'precisa' ? 1.6 : 1 }
}

/** Lo que no se cambia, para el esquema del mando (v0.95.0): la cruceta y las palancas en cada consola */
export function loFijo(sistema: Sistema, c: Pick<Contexto, 'palancas'> & { lapiz?: boolean }): { cruceta: string; izquierda: string; derecha: string } {
  const info = SISTEMAS[sistema]
  const cruceta = 'Cruceta'
  if (info.n64) return { cruceta, izquierda: 'Palanca', derecha: 'Botones C' }
  if (info.gc) return { cruceta, izquierda: 'Palanca', derecha: 'Palanca C' }
  if (info.n3ds) return { cruceta, izquierda: 'Palanca', derecha: c.lapiz ? 'Lápiz' : 'Palanca C' }
  if (info.dc || info.psp) return { cruceta, izquierda: 'Palanca', derecha: 'Nada' }
  if (usaL3(sistema, c.palancas) || info.vita) return { cruceta, izquierda: 'Palanca izquierda', derecha: 'Palanca derecha' }
  return { cruceta, izquierda: 'Como la cruceta', derecha: c.lapiz ? 'Lápiz' : 'Nada' }
}
