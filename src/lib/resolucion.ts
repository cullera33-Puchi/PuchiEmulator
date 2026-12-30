/**
 * Resolución interna de Nintendo 64 y PlayStation (v0.50.0, petición del usuario).
 *
 * - Nintendo 64: GLideN64 dibuja con la tarjeta gráfica a la medida que se le pide (acepta cualquier
 *   «ancho x alto»); la de la consola es 320 x 240. Hasta la v0.49 había «normal» (x1) y «alta» (x2,
 *   la de por defecto); se siguen leyendo.
 * - PlayStation: el dibujo de PCSX ReARMed (psx_gpu) solo sabe dibujar al doble (`neon_enhancement`), y
 *   solo lo hace en las escenas en 3D a la resolución normal de la consola: el 2D y los juegos que ya
 *   van a 480 líneas se quedan igual. Es por software: cuesta en el procesador, no en la tarjeta gráfica.
 *   Los escalones de x1,25 a x1,75 (v0.51.8, petición del usuario) dibujan a x2 y el hilo reduce la
 *   imagen antes de mandarla a la pantalla (`reduccionPsx`).
 */
import type { TexturasPsp } from './texturasPsp'
import { corteGc, hilosGc } from './discoGc'
import { OPCION_PANORAMICO_GC, opcionesPanoramicoDc, panoramicoDe, type Panoramico } from './panoramico'
import { calibradoGc } from './palancaGc'

export const FACTORES_N64 = ['1', '1.25', '1.5', '1.75', '2', '3'] as const
export type FactorN64 = (typeof FACTORES_N64)[number]
/** Lo que se guarda: un factor o, de antes de la v0.50.0, «alta» (x2) y «normal» (x1) */
export type ResolucionN64 = FactorN64 | 'alta' | 'normal'

export const FACTORES_PSX = ['1', '1.25', '1.5', '1.75', '2'] as const
export type ResolucionPsx = (typeof FACTORES_PSX)[number]

/** El factor de lo guardado (lo que no se reconoce, x2, el de por defecto) */
export function factorN64(v: ResolucionN64 | string | undefined): FactorN64 {
  if (v === 'normal') return '1'
  if (v === 'alta') return '2'
  // Sin dato, x1,5 desde la v0.51.7 (antes, x2)
  if (v === undefined) return '1.5'
  return (FACTORES_N64 as readonly string[]).includes(v) ? (v as FactorN64) : '1.5'
}

/** «ancho x alto» con el que dibuja la N64, para la opción del núcleo y el lienzo */
export function medidaN64(v: ResolucionN64 | string | undefined): string {
  const f = Number(factorN64(v))
  return `${Math.round(320 * f)}x${Math.round(240 * f)}`
}

/** El factor de PlayStation de lo guardado (lo que no se reconoce, x1, el de por defecto) */
export function factorPsx(v: ResolucionPsx | string | undefined): ResolucionPsx {
  return (FACTORES_PSX as readonly string[]).includes(v ?? '') ? (v as ResolucionPsx) : '1'
}

/**
 * Dibujo de PlayStation (v0.103.0): «procesador», el de siempre, o «grafica», repetido con WebGL 2 a más resolución
 * (`dibujoPsx.ts`). El juego sigue viendo el de siempre, a x1
 */
export type DibujoDePsx = 'procesador' | 'grafica'
export const ESCALAS_PSX = ['1', '2', '3', '4'] as const
export type EscalaPsx = (typeof ESCALAS_PSX)[number]

/** La escala del dibujo con la tarjeta gráfica (lo que no se reconoce, x2) */
export function escalaPsx(v: EscalaPsx | string | undefined): EscalaPsx {
  return (ESCALAS_PSX as readonly string[]).includes(v ?? '') ? (v as EscalaPsx) : '2'
}

/** No es una opción de PCSX: la lee `Nucleo.cargar` para crear el dibujo */
export const OPCION_ESCALA_PSX = 'psx-escala'

interface AjustesPsx {
  dibujoPsx?: DibujoDePsx | string
  escalaPsx?: EscalaPsx | string
  resolucionPsx?: ResolucionPsx | string
}
const conGrafica = (c: AjustesPsx) => c.dibujoPsx === 'grafica'

/** Opciones del núcleo para la resolución. Por software, de x1,25 en adelante dibuja al doble; con la tarjeta gráfica, a x1 */
export function opcionesPsx(c: AjustesPsx): Record<string, string> {
  if (conGrafica(c)) return { pcsx_rearmed_neon_enhancement_enable: 'disabled', [OPCION_ESCALA_PSX]: escalaPsx(c.escalaPsx) }
  return { pcsx_rearmed_neon_enhancement_enable: factorPsx(c.resolucionPsx) === '1' ? 'disabled' : 'enabled' }
}

/** Para saber si hay que reabrir el juego y para el registro: «grafica-x3» o «x1,5» */
export const clavePsx = (c: AjustesPsx): string => (conGrafica(c) ? `grafica-${etiquetaFactor(escalaPsx(c.escalaPsx))}` : etiquetaFactor(factorPsx(c.resolucionPsx)))

/**
 * Cuánto reduce el hilo la imagen doble de PlayStation antes de mandarla a la pantalla (v0.51.8): 1 con
 * x1 y x2; con x1,5, 0,75 (640 x 480 queda en 480 x 360). En el iPhone, lo que
 * frenaba x2 no era dibujar (unos 4 ms por fotograma) sino llevar a la pantalla una imagen de 640 x 480:
 * unas 21 imágenes por segundo de las 30 del juego, igual que la N64 a esa medida, y 60 a 480 x 360.
 */
export function reduccionPsx(v: ResolucionPsx | string | undefined): number {
  const f = Number(factorPsx(v))
  return f > 1 && f < 2 ? f / 2 : 1
}

/** La medida con la tarjeta gráfica, para Ajustes */
export function medidaEscalaPsx(v: EscalaPsx | string | undefined): string {
  const f = Number(escalaPsx(v))
  return f === 1 ? '320 x 240, la de la consola' : `${320 * f} x ${240 * f}, también en los juegos en 2D`
}

/** La medida de la imagen de PlayStation, para Ajustes */
export function medidaPsx(v: ResolucionPsx | string | undefined): string {
  const f = Number(factorPsx(v))
  if (f === 1) return '320 x 240, la de la consola'
  return `${Math.round(320 * f)} x ${Math.round(240 * f)} en 3D${f < 2 ? ' (dibujada a x2 y reducida)' : ''}`
}

/**
 * Dibujo de Nintendo 64 (v0.51.1): «rápido» sin la emulación del framebuffer de GLideN64 (cada
 * fotograma se dibujaba en una imagen intermedia y se copiaba a la pantalla; en el Safari del iPhone
 * cada orden de WebGL pasa por otro proceso, y eso dejaba la página a unos 20 refrescos y el juego a
 * 15 imágenes por segundo) o «completo», con todos los efectos (menús de pausa con el juego de fondo,
 * fotos dentro del juego, algunas transiciones). Al volver a abrir el juego.
 */
export type DibujoN64 = 'rapido' | 'completo'
export function opcionesDibujoN64(v: DibujoN64 | string | undefined): Record<string, string> {
  // Con todos los efectos no se manda nada: el núcleo emula el framebuffer por defecto, y así la memoria
  // del núcleo queda como antes (con la opción puesta, la imagen que la ROM de prueba pinta con el
  // procesador se quedaba parada tras cargar un estado; el juego seguía)
  return v === 'rapido' ? { 'mupen64plus-EnableFBEmulation': 'False' } : {}
}

/**
 * Nintendo 64 (v0.143.0): el código del juego, traducido a WebAssembly con el traductor propio (nucleos/n64/Traductor.cpp)
 * o instrucción a instrucción en el intérprete. También con el juego en marcha
 */
export const OPCION_TRADUCTOR_N64 = 'n64-traductor'
/** Nintendo DS (v0.158.0): lo mismo con el procesador principal, el ARM9 (nucleos/nds/PuchiArm9.cpp). También en marcha */
export const OPCION_TRADUCTOR_NDS = 'nds-traductor'

/** «x1,25» para la pantalla */
export const etiquetaFactor = (f: string) => `x${f.replace('.', ',')}`

/**
 * GameCube: Dolphin dibuja con la tarjeta gráfica a la resolución interna elegida (x1, la de la consola,
 * 640 x 480; x1,5, x2 y x3) y estira la imagen a todo su lienzo, a 4:3. Por defecto x1: en el iPhone, cada
 * orden de WebGL pasa por otro proceso y el dibujo es lo que más pesa. x1,5 (v0.81.19, petición del usuario:
 * x2 a veces pesa demasiado) lo dibuja Dolphin a esa medida, 960 x 720, sin reducir una imagen mayor. x1,25 y x1,75,
 * desde la v0.140.0, como en PlayStation 2 (petición del usuario).
 */
export const FACTORES_GC = ['1', '1.25', '1.5', '1.75', '2', '3'] as const
export type ResolucionGc = (typeof FACTORES_GC)[number]

/** El factor de GameCube de lo guardado (lo que no se reconoce, x1, el de por defecto) */
export function factorGc(v: ResolucionGc | string | undefined): ResolucionGc {
  return (FACTORES_GC as readonly string[]).includes(v ?? '') ? (v as ResolucionGc) : '1'
}

/**
 * PlayStation 2 (v0.127.0, petición del usuario): la GS de Play! dibuja a la resolución elegida, de x1 (la de la
 * consola, unos 640 x 448) a x2. Mejoran los bordes y las figuras en 3D; las texturas y los vídeos son los mismos.
 * Por defecto x1: a x2, la tarjeta gráfica pinta cuatro veces más puntos
 */
export const FACTORES_PS2 = ['1', '1.25', '1.5', '1.75', '2'] as const
/** La opción del núcleo, que se puede cambiar con el juego en marcha (v0.129.0) */
export const OPCION_RESOLUCION_PS2 = 'play-resolucion'
export type ResolucionPs2 = (typeof FACTORES_PS2)[number]

/** El factor de PlayStation 2 de lo guardado (lo que no se reconoce, x1, el de por defecto) */
/** En cuartos de la resolución de la consola, como lo quiere el núcleo: 4 es x1 y 8, x2 */
export const cuartosPs2 = (v: string | undefined): number => Math.round(Number(factorPs2(v)) * 4)

export function factorPs2(v: ResolucionPs2 | string | undefined): ResolucionPs2 {
  return (FACTORES_PS2 as readonly string[]).includes(v ?? '') ? (v as ResolucionPs2) : '1'
}

/** La medida de la imagen de PlayStation 2, para Ajustes (los juegos europeos, 512 líneas) */
export function medidaPs2(v: ResolucionPs2 | string | undefined): string {
  const f = Number(factorPs2(v))
  return f === 1 ? '640 x 448, la de la consola' : `${640 * f} x ${448 * f}`
}

/**
 * Opciones del adaptador de Dolphin (`NucleoDolphin.cargar`): la resolución, el código traducido, los dos hilos,
 * los sombreadores sin parar el juego (v0.81.17), menos imágenes si el juego no llega (v0.123.0) y cómo lee el juego la palanca (`calibradoGc`, v0.95.3). Los hilos
 * y la palanca dependen del juego, por su código (`hilosGc`)
 */
/** La opción del núcleo de GameCube, que también se cambia en marcha (v0.129.0) */
export const OPCION_RESOLUCION_GC = 'gc-resolucion'
export function opcionesGc(c: { resolucionGc?: ResolucionGc | string; traductorGc?: boolean; dosHilosGc?: boolean; dibujoAparteGc?: boolean; sombreadoresGc?: boolean; imagenesGc?: boolean; panoramico?: Panoramico | string }, serie?: string | null): Record<string, string> {
  return {
    [OPCION_RESOLUCION_GC]: factorGc(c.resolucionGc),
    'gc-traductor': c.traductorGc === false ? 'no' : 'si',
    'gc-hilos': hilosGc(serie, c),
    'gc-sombreadores': c.sombreadoresGc === false ? 'no' : 'si',
    'gc-imagenes': c.imagenesGc === false ? 'todas' : 'auto',
    'gc-palanca': calibradoGc(serie),
    'gc-corte': corteGc(serie) ? 'si' : 'no',
    [OPCION_PANORAMICO_GC]: panoramicoDe(c.panoramico, 'gc') === 'forzado' ? 'si' : 'no',
  }
}

/**
 * Dreamcast (v0.87.0): Flycast dibuja a la resolución elegida (x1, la de la consola, 640 x 480; x1,5 y x2), que es
 * la de su lienzo. Por defecto x1, como en GameCube
 */
export const FACTORES_DC = ['1', '1.5', '2'] as const
export type ResolucionDc = (typeof FACTORES_DC)[number]

export function factorDc(v: ResolucionDc | string | undefined): ResolucionDc {
  return (FACTORES_DC as readonly string[]).includes(v ?? '') ? (v as ResolucionDc) : '1'
}

/** La medida de la imagen de Dreamcast («960x720»), como la pide Flycast */
export function medidaDc(v: ResolucionDc | string | undefined): string {
  const f = Number(factorDc(v))
  return `${640 * f}x${480 * f}`
}

/** Opciones de Flycast que dependen de los ajustes: la resolución y la BIOS (la del usuario, si la ha añadido) */
export function opcionesDc(c: { resolucionDc?: ResolucionDc | string; panoramico?: Panoramico | string }, conBios: boolean): Record<string, string> {
  return { reicast_internal_resolution: medidaDc(c.resolucionDc), reicast_hle_bios: conBios ? 'disabled' : 'enabled', ...opcionesPanoramicoDc(panoramicoDe(c.panoramico, 'dc')) }
}

/**
 * PSP (v0.88.0): PPSSPP dibuja a un múltiplo de la pantalla de la consola (480 x 272). Por defecto x2: a x1,
 * en la pantalla del iPhone, la imagen queda muy basta. x1,25, x1,5 y x1,75 desde la v0.177.0, como en PlayStation 2
 * (petición del usuario)
 */
export const FACTORES_PSP = ['1', '1.25', '1.5', '1.75', '2', '3'] as const
/** La opción del núcleo, que se puede cambiar con el juego en marcha (v0.177.0) */
export const OPCION_RESOLUCION_PSP = 'ppsspp_internal_resolution'
export type ResolucionPsp = (typeof FACTORES_PSP)[number]

export function factorPsp(v: ResolucionPsp | string | undefined): ResolucionPsp {
  return (FACTORES_PSP as readonly string[]).includes(v ?? '') ? (v as ResolucionPsp) : '2'
}

/** La medida de la imagen de PSP («960x544»), como la pide PPSSPP */
export function medidaPsp(v: ResolucionPsp | string | undefined): string {
  const f = Number(factorPsp(v))
  return `${480 * f}x${272 * f}`
}

export const opcionesPsp = (c: { resolucionPsp?: ResolucionPsp | string; texturasPsp?: TexturasPsp }, conPack = false): Record<string, string> => ({
  [OPCION_RESOLUCION_PSP]: medidaPsp(c.resolucionPsp),
  // El pack de texturas en HD del juego (v0.90.0), si lo tiene
  ...(conPack && c.texturasPsp !== 'no' ? { ppsspp_texture_replacement: 'enabled' } : {}),
})

/** La medida de la imagen de GameCube, para Ajustes */
export function medidaGc(v: ResolucionGc | string | undefined): string {
  const f = Number(factorGc(v))
  return f === 1 ? '640 x 480, la de la consola' : `${640 * f} x ${480 * f}`
}

/**
 * Nintendo 3DS (v0.89.0): Azahar dibuja a un múltiplo de las pantallas de la consola (400 x 240 la de arriba y
 * 320 x 240 la táctil). Por defecto x2, como la PSP: a x1 la imagen queda muy basta en la pantalla del iPhone. x1,25, x1,5 y
 * x1,75 desde la v0.188.0 (petición del usuario; en el núcleo, `PuchiEscala`)
 */
export const FACTORES_3DS = ['1', '1.25', '1.5', '1.75', '2', '3'] as const
/** La opción del núcleo, que se puede cambiar con el juego en marcha */
export const OPCION_RESOLUCION_3DS = 'citra_resolution_factor'
export type Resolucion3ds = (typeof FACTORES_3DS)[number]

export function factor3ds(v: Resolucion3ds | string | undefined): Resolucion3ds {
  return (FACTORES_3DS as readonly string[]).includes(v ?? '') ? (v as Resolucion3ds) : '2'
}

/** La medida de la pantalla de arriba («800x480») */
export function medida3ds(v: Resolucion3ds | string | undefined): string {
  const f = Number(factor3ds(v))
  return `${400 * f}x${240 * f}`
}

/**
 * La de la segunda pantalla (v0.189.0, petición del usuario): la que no es la principal, que suele llevar textos y casi no
 * cambia. «igual», la misma que la principal
 */
export const FACTORES_SEGUNDA_3DS = ['igual', '1', '1.25', '1.5', '1.75', '2'] as const
export type Segunda3ds = (typeof FACTORES_SEGUNDA_3DS)[number]
export const OPCION_SEGUNDA_3DS = 'citra_puchi_segunda'
export function segunda3ds(v: Segunda3ds | string | undefined): Segunda3ds {
  return (FACTORES_SEGUNDA_3DS as readonly string[]).includes(v ?? '') ? (v as Segunda3ds) : 'igual'
}
/** Como lo pide el núcleo: «0», la misma */
export const valorSegunda3ds = (v: Segunda3ds | string | undefined): string => (segunda3ds(v) === 'igual' ? '0' : segunda3ds(v))

/**
 * El efecto 3D de la consola dibuja la escena dos veces, una por ojo, y muchos juegos lo hacen aunque esté apagado. La app solo
 * enseña la del izquierdo: desde la v0.198.0, la otra no se dibuja
 */
export const OPCION_OJO_3DS = 'citra_puchi_ojo_derecho'
export const valorOjo3ds = (dos: boolean | undefined): string => (dos ? 'enabled' : 'disabled')

/** El dibujo en otro hilo (v0.202.0, `glAparte.ts`): no llega al núcleo, lo lee la app al abrirlo */
export const OPCION_HILO_DIBUJO = 'puchi-hilo-dibujo'

export const opciones3ds = (c: { resolucion3ds?: Resolucion3ds | string; segunda3ds?: Segunda3ds | string; dosOjos3ds?: boolean; hiloDibujo3ds?: boolean }): Record<string, string> => ({
  [OPCION_RESOLUCION_3DS]: factor3ds(c.resolucion3ds),
  [OPCION_SEGUNDA_3DS]: valorSegunda3ds(c.segunda3ds),
  [OPCION_OJO_3DS]: valorOjo3ds(c.dosOjos3ds),
  ...(c.hiloDibujo3ds ? { [OPCION_HILO_DIBUJO]: 'si' } : {}),
})
