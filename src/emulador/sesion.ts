/**
 * Una partida en marcha: imagen, sonido, botones y guardado automático.
 *
 * - Desde la v0.31.0, el núcleo, los fotogramas y el dibujo van en el motor (`motor.ts`), en un hilo
 *   aparte si se puede (`conexion.ts`). Aquí, en el hilo principal, se queda el ritmo de la pantalla,
 *   los botones, el tiempo jugado, el sonido, el rebobinado y el guardado. Cada imagen vuelve del
 *   motor ya pintada y se dibuja en el lienzo en 2D (desde la v0.43.3; antes, `bitmaprenderer`).
 * - El ritmo va por tiempo, no por fotogramas de la pantalla: el iPhone puede refrescar a 60 o a
 *   120 Hz, o a 30 en modo de bajo consumo, y el juego tiene que ir siempre a su velocidad. Si el
 *   motor aún no ha terminado lo anterior, los fotogramas que tocan se suman al siguiente envío.
 * - La partida guardada del juego se escribe en el iPhone en cuanto cambia (se comprueba cada
 *   segundo), al pausar y al salir.
 * - Al salir o al pasar la app a segundo plano se guarda un estado «auto» para seguir donde se dejó.
 */
import { partidasQuietas } from '../lib/partidasQuietas'
import { juegoDeCaptura } from '../lib/capturaPsx'
import { sinSonidoA, vecesDe } from './velocidad'
import { guardarEstado, guardarPartida, guardarSesionJuego, guardarSombreadores, leerEstado, leerPartida, leerSombreadores, modificarJuego, type Estado, type Juego, type Ranura, type Truco } from '../lib/almacen'
import { discoDelEstado, listaDeDiscos } from '../lib/discos'
import { anotarDiscoPrestado, ficherosPrestados, romDeJuego } from '../lib/prestados'
import { ficherosNeoGeo } from '../lib/neogeo'
import type { PackTexturas } from '../lib/texturasPsp'
import { envios } from '../lib/trucos'
import { registrar } from '../lib/registro'
import { admiteAdelanto, admiteSeis, SISTEMAS } from '../lib/sistemas'
import { conMejora } from '../lib/mejora'
import { fotogramasDeAdelanto } from './adelanto'
import type { ImagenReal } from './nucleo'
import { altavoz } from './audio'
import { AtajosMando, bit, botonesDeMando, botonesDeMandoGc, gatillosDeMando, MANDO, palancaDeMando, pulsadosMando, type AtajoMando, type LecturaMando, type MandoLeido, type NombreBoton } from './botones'
import { ajustePalancas, cuatroHombros, DE_NINTENDO, type FuncionMando, type Reparto } from '../lib/mandoFisico'
import { esperaLectura, FasePantalla, medidaFase } from './fasePantalla'
import { horaComun, type EntradaRitmo, type EventoRitmo } from './ritmoPropio'
import { Historial } from './historial'
import { contarRefrescos, limitarRecuperacion, planRitmo, Refresco } from './ritmo'
import { medidaEstirado, sumarEstirado } from './remuestreo'
import { tocaPausar } from '../lib/sueno'
import { leerAjustes } from '../lib/ajustes'
import { dosPantallas, opcionesPantallas3ds, type Pantallas3ds, type PantallasDS, type PrincipalDS, type ZonaTactil } from './pantallasDS'
import { LapizMando, type PuntoLapiz } from './lapizMando'
import { abrirMotor, type ConexionMotor } from './conexion'
import { guardarMejorCuenta, mejorCuenta } from '../lib/cuentaIphone'
import type { MaterialAdelanto } from './motor'
import type { Imagenes, PreferenciaPintor, TipoPintor } from './pintor'

const MAX_FOTOGRAMAS_SEGUIDOS = 4
/** Tipos de mando de libretro: el normal y el DualShock de PCSX ReARMed (subclase 1 del analógico) */
export const MANDO_NORMAL = 1
export const MANDO_DUALSHOCK = (2 << 8) | 5
/** Mega Drive (v0.52.2): el mando de seis botones de Genesis Plus GX (subclase 1 del mando normal) */
export const MANDO_SEIS = (2 << 8) | 1

/** Al rebobinar, un estado cada 50 ms: va unas tres veces más rápido que el juego */
const MS_POR_ESTADO_ATRAS = 50
/** El juego parece parado con la imagen sin cambiar este tiempo y estos botones pulsados (v0.43.3) */
export const MS_PARADO = 15_000
export const TOQUES_PARADO = 10
/**
 * Al seguir donde se dejó (v0.113.0): si en 8 s de juego la imagen no cambia, con 3 botones pulsados, ese punto ya estaba
 * parado. Burnout se quedó así guardado con una versión que lo colgaba, y la app volvía a él cada vez
 */
export const MS_PUNTO_PARADO = 8000
export const TOQUES_PUNTO_PARADO = 3
/** Sin tocar ningún botón durante este tiempo, el reloj de tiempo jugado se para */
export const INACTIVIDAD_MS = 10 * 60_000
/** Cada cuánto se guarda el tiempo jugado mientras se juega */
const GUARDAR_TIEMPO_MS = 30_000
/** Intentos seguidos de escribir la partida que tienen que fallar para avisar (v0.94.1); se reintenta cada segundo */
const FALLOS_PARA_AVISAR = 5

export interface OpcionesSesion {
  juego: Juego
  /** La ROM de un cartucho; los discos (PlayStation) los abre el motor desde los ficheros de la app */
  rom?: ArrayBuffer
  /** Tipo de mando del puerto 1, si no es el normal (PlayStation con palancas: DualShock, v0.38.0) */
  mando?: number
  /** Ficheros para el núcleo antes de cargar (la BIOS de PlayStation del usuario, v0.37.0) */
  sistema?: { nombre: string; datos: ArrayBuffer }[]
  /** PlayStation de x1,25 a x1,75 (v0.51.8): la imagen doble se reduce en el hilo a esta fracción */
  reduccion?: number
  /** PSP (v0.90.0): el pack de texturas en HD del juego y cuánto se agrandan como mucho */
  texturas?: { fichero: string; parches?: string[]; pack: PackTexturas; escala: number; serie?: string }
  /** Al reabrir con otra imagen (v0.51.8): el tiempo sigue en la misma partida de las estadísticas */
  continuar?: TiempoSesion
  lienzo: HTMLCanvasElement
  /** Seguir desde el estado «auto» si existe */
  reanudar: boolean
  /**
   * Estado con el que abrir, en lugar del «auto» (v0.51.2): al reabrir el juego con otra resolución o
   * dibujo, el momento exacto en que estaba
   */
  estadoInicial?: ArrayBuffer
  /** Opciones del núcleo que dependen de los ajustes (por ejemplo, la paleta de Game Boy) */
  opciones?: Record<string, string>
  /** Disposición de las pantallas de DS al abrir */
  pantallas?: PantallasDS
  principal?: PrincipalDS
  alCambiarTamano?: (ancho: number, alto: number) => void
  alGuardar?: () => void
  /** La partida del juego no se puede escribir en el iPhone (v0.94.1): varios intentos seguidos */
  alFallarPartida?: () => void
  /** Se ha pausado (y guardado) por llevar un rato sin tocar nada */
  alInactividad?: () => void
  /** El núcleo ha fallado: la sesión se para y ya no guarda nada (para no estropear la partida) */
  alFallar?: (mensaje: string) => void
  /** El punto donde se dejó no avanza (v0.113.0): es mejor empezar desde el principio */
  alPuntoParado?: () => void
  /** Se ha dejado de adelantar la imagen para la tele: el juego no llegaba a su velocidad (v0.92.0) */
  alDejarDeAdelantar?: () => void
  /** El juego ha bajado solo a la mitad de imágenes por el calor, o ha vuelto a todas (v0.134.0) */
  alCambiarFresco?: (activo: boolean) => void
  /** Con «Ahorrar batería» puesto, el juego trabaja lo mismo (v0.166.0) */
  alNoServirAhorro?: () => void
  /** La imagen en alta resolución de PlayStation salía negra y la del juego no (v0.107.0): sin las texturas del pack ya se ve, o no se ve */
  alAvisarDibujo?: (que: 'sinPack' | 'fallido') => void
  /** Mando físico (v0.50.0): atajos, palancas pulsadas (L3 y R3, donde el juego no las usa) y uso */
  alMando?: (e: EventoMando) => void
  /** El cursor del lápiz del mando (v0.111.0): dónde está y si toca, o null si no se ve */
  alLapiz?: (p: PuntoLapiz | null) => void
}

/** La partida de las estadísticas en curso: su registro, cuándo empezó y lo jugado (v0.51.8) */
export interface TiempoSesion {
  id?: number
  inicio: number
  ms: number
}

/** Lo que el mando físico pide a la pantalla del juego (v0.50.0) */
/** Con el iPhone como volante, desde cuánto manda la palanca de un mando (v0.161.0) */
const MANDA_LA_PALANCA = 0.25

export type EventoMando = { tipo: 'atajo'; atajo: AtajoMando } | { tipo: 'funcion'; funcion: FuncionMando; pulsado: boolean } | { tipo: 'uso' }

/**
 * Marca de «cargando el punto donde se dejó». Se pone antes de cargarlo y se quita a los 3 s de juego
 * (o con 120 imágenes) o al cerrar bien. Si el punto está estropeado y tumba la página (no hay error que
 * recoger), o el núcleo falla en esos primeros segundos, la marca sigue ahí en la siguiente apertura y
 * el juego se abre sin ese punto.
 */
const CLAVE_CARGA_AUTO = 'puchiemulator-cargando-auto'

/** Pruebas (v0.92.0): adelantar la imagen aunque el ordenador no llegue a la velocidad de la consola */
function adelantoSinLimite(): boolean {
  try {
    return localStorage.getItem('puchiemulator-tele-sin-limite') === '1'
  } catch {
    return false
  }
}

export function cargaAutoFallida(juegoId: string): boolean {
  try {
    return localStorage.getItem(CLAVE_CARGA_AUTO) === juegoId
  } catch {
    return false
  }
}

/**
 * Quita la marca de este juego (v0.51.8): el fallo no venía del punto donde se dejó (el dibujo rápido de
 * N64 hace fallar al núcleo en algunos juegos), y saltárselo haría que el siguiente cierre lo pisara.
 */
export function olvidarCargaAuto(juegoId: string): void {
  if (cargaAutoFallida(juegoId)) marcarCargaAuto(null)
}

function marcarCargaAuto(juegoId: string | null): void {
  try {
    if (juegoId) localStorage.setItem(CLAVE_CARGA_AUTO, juegoId)
    else localStorage.removeItem(CLAVE_CARGA_AUTO)
  } catch {
    // sin almacenamiento
  }
}

/** Contexto para enseñar las imágenes del motor: sin copiarlas si se puede; si no, en 2D. */
/**
 * La imagen que se ve, en PNG, para la miniatura de un estado guardado. En PlayStation 2 y GameCube (`tele`), a 640 x 480:
 * su lienzo no tiene la proporción con la que se ve y, con «Mejorar imagen», mide lo que la pantalla (v0.126.0). En
 * Nintendo 64 (v0.154.0), solo si el lienzo es más grande que eso: con la mejora o a x3. En PSP (v0.177.0), igual, a 640 x 363:
 * `alto` es el de la miniatura, y 0 deja la imagen a la medida del lienzo
 */
function capturaDelLienzo(lienzo: HTMLCanvasElement, alto: number): Promise<ArrayBuffer | undefined> {
  return new Promise((resolver) => {
    try {
      let de = lienzo
      if (alto) {
        de = document.createElement('canvas')
        de.width = 640
        de.height = alto
        const c = de.getContext('2d', { alpha: false })
        if (c) {
          c.imageSmoothingQuality = 'high'
          c.drawImage(lienzo, 0, 0, 640, alto)
        } else de = lienzo
      }
      de.toBlob((b) => (b ? b.arrayBuffer().then(resolver, () => resolver(undefined)) : resolver(undefined)), 'image/png')
    } catch {
      resolver(undefined)
    }
  })
}

/**
 * Contexto para enseñar las imágenes del motor. En 2D desde la v0.43.3: `bitmaprenderer` las enseñaba
 * sin copiarlas, pero es una vía poco usada en Safari y la principal sospecha de la imagen que se quedaba
 * parada en el iPhone con el juego en marcha. Copiar una imagen de 256 x 224 cuesta muy poco.
 * «Imagen sin copiar» (v0.138.0) volvía a la de antes para medir; se quitó en la v0.178.0, sin uso. Solo si el lienzo no da
 * un contexto 2D se usa la otra, y el registro dice cuál va (`pantallaVia`).
 */
function contextoDe(lienzo: HTMLCanvasElement): ImageBitmapRenderingContext | CanvasRenderingContext2D | null {
  const c = lienzo.getContext('2d', { alpha: false })
  if (c) c.imageSmoothingEnabled = false
  return c ?? lienzo.getContext('bitmaprenderer')
}

function ensenar(c: ImageBitmapRenderingContext | CanvasRenderingContext2D, imagen: ImageBitmap): void {
  if ('transferFromImageBitmap' in c) return c.transferFromImageBitmap(imagen)
  // A la medida del lienzo: la miniatura de la DS es de 256 x 192 y la imagen, la misma
  c.drawImage(imagen, 0, 0, c.canvas.width, c.canvas.height)
  imagen.close()
}

/** Los datos de un estado como ArrayBuffer: llegan del hilo con su propio búfer y no hace falta copiarlos (16 MB en N64) */
function buferDe(d: Uint8Array): ArrayBuffer {
  return d.byteOffset === 0 && d.byteLength === d.buffer.byteLength ? (d.buffer as ArrayBuffer) : (d.slice().buffer as ArrayBuffer)
}

/** Pintor: el más rápido en este aparato; «puchiemulator-pintor» en localStorage fuerza uno (para medir) */
function pintorElegido(): PreferenciaPintor {
  try {
    const v = localStorage.getItem('puchiemulator-pintor')
    return v === '2d' || v === 'webgl' ? v : 'auto'
  } catch {
    return 'auto'
  }
}

/** Consolas que guardan un estado con el juego en marcha (`EstadoARatos`) */
const A_RATOS: string[] = ['ps2', 'gc', 'n3ds']
/** Cada cuánto se guarda el punto donde se dejó mientras se juega: si algo falla, se pierde poco. */
export const MS_PUNTO_CONTROL = 5 * 60_000
/** Las pruebas de navegador no esperan cinco minutos (v0.235.0) */
function msPuntoControl(): number {
  try {
    return Number(localStorage.getItem('puchiemulator-punto-control')) || MS_PUNTO_CONTROL
  } catch {
    return MS_PUNTO_CONTROL
  }
}

/**
 * Cada cuánto da una vuelta la página con el reloj en el hilo (v0.138.0): con un mando, medio refresco, que es lo que tarda el
 * iPhone en ponerlo al día (antes, en cada refresco y a la mitad); sin él, los toques llegan solos y basta con llevar el tiempo
 */
const MS_VUELTA_MANDO = 8
const MS_VUELTA = 100
/** Si el hilo dice cuándo empieza su próxima tanda, el mando se lee estos ms antes, y otra vez a la mitad (v0.174.0) */
const MS_LEER_ANTES = 3
/** Cada cuánto se corrige el reloj del hilo para que las imágenes lleguen a tiempo a la pantalla (GameCube, v0.174.0) */
const MS_FASE = 500
const MS_VUELTA_SIN_SONIDO = 16
/** Refrescos que se miran al empezar para saber a cuántos va la pantalla (lo que pide `Refresco` para dos medidas) */
const REFRESCOS_MEDIDOS = 46

/**
 * El cierre de la partida anterior (v0.36.0): guardar el estado de una N64 lleva un rato y, si se
 * abría otro juego mientras, el cierre de la anterior soltaba el hilo y el sonido del nuevo. La
 * siguiente apertura espera a que termine.
 */
let cierreEnCurso: Promise<void> = Promise.resolve()

/** Al cerrar, cuándo se da el hilo por lento (menos que los 8 s que espera el juego siguiente) y cuándo por colgado (v0.220.0) */
const MS_CIERRE_LENTO = 6000
const MS_CIERRE_MAXIMO = 20_000
/** Cuando acabe de cerrarse el último juego (v0.136.0): su partida y su punto de control ya están guardados */
export const cierreDelJuego = (): Promise<void> => cierreEnCurso

export class Sesion {
  readonly altavoz = altavoz
  private motor!: ConexionMotor
  /** Donde se enseña la imagen: en 2D (v0.43.3) o, si se fuerza para probar, sin copiarla (`bitmaprenderer`) */
  private contexto!: ImageBitmapRenderingContext | CanvasRenderingContext2D
  private corriendo = false
  private peticion = 0
  private ultimo = 0
  private acumulado = 0
  /** Lo que tarda un fotograma en el motor (con el dibujo), media reciente en ms (v0.24.1) */
  private costeFotograma = 0
  private paso = 1000 / 60
  private frecuencia = 32768
  private botonesTactil = 0
  private botonesTeclado = 0
  /** Palancas de la pantalla (Nintendo 64, v0.32.0; PlayStation, la izquierda y la derecha, v0.38.0), de -1 a 1 */
  private palancaTactil: [[number, number], [number, number]] = [
    [0, 0],
    [0, 0],
  ]
  /** PlayStation con las palancas activadas (mando DualShock, v0.38.0) */
  private palancasPsx = false
  /** Mega Drive con el mando de seis botones (v0.52.2) */
  private seisBotones = false
  private readonly n64: boolean
  /** GameCube: dos palancas (la principal y la C) y gatillos analógicos con un mando físico */
  private readonly gc: boolean
  /** Dreamcast (v0.87.0): una palanca y gatillos analógicos con un mando físico */
  private readonly dc: boolean
  /** PlayStation 2 (v0.131.0): los gatillos como acelerador y freno, si se elige en el juego */
  private readonly ps2: boolean
  private gatillosPs2 = false
  /** Los núcleos que apuntan sus sombreadores para prepararlos al abrir la próxima vez */
  private readonly conLista: boolean
  /**
   * Ritmo propio (v0.33.0 en Nintendo 64; desde la v0.41.0, todas las consolas con el motor en el hilo
   * y sin rebobinar): el hilo hace los fotogramas y manda las imágenes; aquí solo se le pasan los
   * botones en cuanto cambian y, si la consola va casi al ritmo de la pantalla, el pulso de cada refresco
   */
  private propio = false
  /** Al pulso de la pantalla (v0.41.0): todas salvo las de `relojHilo` (N64 y PlayStation) */
  private conPulso = false
  /** Pulso acumulado con «Ahorrar batería»: se manda cada unos 33 ms */
  private pulsoPendiente = 0
  private dtPulso = 0
  /** Última entrada mandada al hilo, para no repetirla; o hay que mandarla de todas formas, al seguir */
  private readonly entradaEnviada = new Float64Array(10)
  private reenviarEntrada = false
  /** Canal del sonido directo del hilo al procesador, si ya lo hay (su número, para soltar solo el suyo) */
  private canalSonido: number | null = null
  /** Última posición de la palanca vista (para contarla como actividad) */
  private ultimaPalanca = 0
  /** Imágenes que han llegado del hilo (para dar por buena la carga del estado «auto») */
  private imagenesPropias = 0
  // Correr fijo (modo JRPG) y turbo: los aplica el motor en cada fotograma
  private correr = 0
  private turbo = 0
  /**
   * 30 imágenes por segundo (v0.28.0): solo se trabaja y se dibuja cuando han pasado unos 33 ms, por
   * tiempo y con los refrescos contados en todas las llamadas (v0.30.0).
   */
  private limite30 = false
  /** Lo que ha pedido el usuario (para este juego o para todos) y si la pantalla va a 30 o menos */
  private limiteUsuario = false
  private origenLimite: 'juego' | 'todos' = 'juego'
  private pantallaLenta = false
  /** Tiempo con avance rápido: en la medida en curso y en toda la partida (v0.42.0) */
  private msAvance = 0
  private msAvanceTotal = 0
  private dtPendiente = 0
  /** Fotogramas que tocan en modo sincronizado y aún no se han hecho (con el límite, de varias llamadas) */
  private debidos = 0
  /** Fotogramas que tocaban mientras el motor estaba ocupado: van en el siguiente envío (v0.31.0) */
  private porHacer = 0
  /** Hay una petición de fotogramas en el motor */
  private enVuelo = false
  /** Duración del ciclo de trabajo: un refresco (o los que lleve el plan) o, con el límite, unos 33 ms */
  private refrescoEfectivo = 0
  // Botones que pone la app y no el mando: soplar y la tapa de DS (v0.20.0)
  private extra = 0
  // Pantallas de DS (v0.17.0): disposición, cuál va grande y la miniatura
  private pantallas: PantallasDS = 'apiladas'
  private principal: PrincipalDS = 'abajo'
  private mini: ImageBitmapRenderingContext | CanvasRenderingContext2D | null = null
  private tamano = { ancho: 0, alto: 0 }
  /** Lo que mide la imagen del juego, que con «Mejorar imagen» no es la del lienzo (v0.126.0) */
  private base = { ancho: 0, alto: 0 }
  // El núcleo ha fallado (memoria corrupta): desde ese momento no se guarda nada suyo
  private roto = false
  private cargaAutoPendiente = false
  /** Se sigue donde se dejó y la imagen aún no ha cambiado (v0.113.0) */
  private puntoSinAvanzar = false
  // Punto de control: el estado «auto» se guarda también cada 5 minutos de juego (v0.14.0)
  private msDesdeControl = 0
  private readonly msControl = msPuntoControl()
  private fotogramasJugados = 0
  private temporizadorGuardado = 0
  /** Ficheros con la lista de sombreadores de la vez anterior al abrir (N64, para el registro) */
  sombreadoresAlAbrir = 0
  private guardando: Promise<void> = Promise.resolve()
  private cerrada = false
  private velocidad = 1
  private rebobinando = false
  private acumuladoAtras = 0
  private readonly historial = new Historial()
  /** Hay una petición de estado anterior en marcha (rebobinar va al ritmo al que responde el hilo) */
  private pidiendoAnterior = false
  private readonly refresco = new Refresco()
  private refrescos = 0
  /** Lo que sobra al contar los refrescos (v0.52.2, `contarRefrescos`) */
  private arrastreRefrescos = 0
  // Medidas de rendimiento: se acumulan aunque se abra el menú (antes se perdían en cada pausa)
  private medida = { tiempo: 0, refrescos: 0, envios: 0, imagenes: 0, fotogramas: 0, trabajo: 0, pintar: 0, maximo: 0, largos: 0, modo: '', mostradas: 0, entradas: 0, cambiosTamano: 0, sinPulso: 0, pagina: 0 }
  /** Tiempo jugado en esta sesión (sin pausas ni inactividad) */
  private msJugados = 0
  private inicioSesion = 0
  private ultimaActividad = 0
  private ultimaMascara = 0
  private idSesion: number | undefined
  /** Lo jugado en la misma partida antes de reabrir con otra imagen (v0.51.8), solo para las estadísticas */
  private msAntes = 0
  private ultimoGuardadoTiempo = 0
  private guardandoTiempo: Promise<void> = Promise.resolve()

  private readonly o: OpcionesSesion

  /** Lo que ha tardado cada paso de la apertura, en ms (v0.28.0), para el registro */
  tiempos = { nucleo: 0, juego: 0, estado: 0 }
  /** Dónde va el motor y con qué se pinta (v0.31.0), para el registro */
  enHilo = false
  pintor: TipoPintor = '2d'
  pintorMs: Record<TipoPintor, number> | undefined
  motivoLocal: string | undefined
  /** Hilos del núcleo (v0.60.0, PlayStation 2): 2 con el procesador de la consola aparte */
  hilosNucleo = 1

  private constructor(o: OpcionesSesion) {
    this.o = o
    this.n64 = !!SISTEMAS[o.juego.sistema].n64
    this.gc = !!SISTEMAS[o.juego.sistema].gc
    this.dc = !!SISTEMAS[o.juego.sistema].dc
    this.ps2 = !!SISTEMAS[o.juego.sistema].ps2
    this.conLista = this.n64 || this.ps2 || this.gc || !!SISTEMAS[o.juego.sistema].n3ds || !!SISTEMAS[o.juego.sistema].psp || !!SISTEMAS[o.juego.sistema].vita
    if (this.gc) this.msMedidaCorta = 3000
    // PlayStation 2 (v0.59.0): DualShock 2, con las dos palancas siempre. GameCube, también las dos: la
    // principal y la C. Dreamcast y PSP, la suya
    this.palancasPsx = (!!SISTEMAS[o.juego.sistema].psx && o.mando === MANDO_DUALSHOCK) || !!SISTEMAS[o.juego.sistema].ps2 || this.gc || this.dc || !!SISTEMAS[o.juego.sistema].psp || !!SISTEMAS[o.juego.sistema].n3ds || !!SISTEMAS[o.juego.sistema].vita
    this.seisBotones = admiteSeis(o.juego.sistema) && o.mando === MANDO_SEIS
    this.pantallas = o.pantallas ?? 'apiladas'
    this.principal = o.principal ?? 'abajo'
    if (o.continuar) {
      this.idSesion = o.continuar.id
      this.inicioSesion = o.continuar.inicio
      this.msAntes = o.continuar.ms
    }
  }

  static async iniciar(o: OpcionesSesion): Promise<Sesion> {
    // Como mucho 8 s: si el cierre anterior se queda colgado, el juego se abre igual
    await Promise.race([cierreEnCurso, new Promise((r) => setTimeout(r, 8000))])
    // Las partidas que estén llegando del ordenador, enteras
    await partidasQuietas()
    const s = new Sesion(o)
    try {
      await s.preparar()
    } catch (e) {
      // Si la apertura falla, no quedan sueltos el hilo del rebobinado, el motor ni el temporizador (v0.30.0)
      window.clearInterval(s.temporizadorGuardado)
      s.historial.cerrar()
      void s.motor?.descargar().catch(() => undefined)
      throw e
    }
    return s
  }

  get juego(): Juego {
    return this.o.juego
  }

  private async preparar(): Promise<void> {
    const { juego, lienzo } = this.o
    juegoDeCaptura(juego.id)
    // La ROM va al hilo sin copiarse (v0.43.0) y aquí se queda vacía: si se vuelve a abrir (por ejemplo,
    // sin el punto donde se dejó), se lee otra vez
    const releerRom = () => romDeJuego(juego.id)
    const rom = this.o.rom && this.o.rom.byteLength === 0 ? await releerRom() : this.o.rom
    this.o.rom = undefined
    const info = SISTEMAS[juego.sistema]
    const contexto = contextoDe(lienzo)
    if (!contexto) throw new Error('Sin lienzo para la imagen.')
    this.contexto = contexto
    const partida = await leerPartida(juego.id)
    // Nintendo 64: la lista de sombreadores de la vez anterior, para prepararlos al abrir (v0.40.0)
    // y GameCube (v0.81.15): la lista de combinaciones de Dolphin
    const sombreadores = info.n64 || info.ps2 || juego.sistema === 'gc' || info.n3ds || info.psp || info.vita ? await leerSombreadores(juego.id).catch(() => undefined) : undefined
    this.sombreadoresAlAbrir = sombreadores?.length ?? 0
    const estadoAuto = this.o.estadoInicial ? { datos: this.o.estadoInicial } : this.o.reanudar ? await leerEstado(juego.id, 'auto') : undefined
    this.o.estadoInicial = undefined
    // El disco del punto donde se dejó, por si después se puso otro sin guardarlo (v0.175.0)
    const lista = juego.disco ? listaDeDiscos(juego.disco) : []
    const suyo = estadoAuto && 'disco' in estadoAuto && estadoAuto.disco ? lista.indexOf(estadoAuto.disco) : -1
    if (juego.disco && suyo >= 0 && suyo !== (juego.disco.actual ?? 0)) this.o.juego = { ...juego, disco: { ...juego.disco, actual: suyo } }
    const sinAprendido = cargaAutoFallida(juego.id)
    if (estadoAuto && this.o.reanudar) marcarCargaAuto(juego.id)
    else if (cargaAutoFallida(juego.id)) marcarCargaAuto(null)
    // Rebobinar, desactivado salvo que se active en los ajustes (v0.37.3)
    const conRebobinado = info.rebobinado && leerAjustes().rebobinado
    const { conexion, info: m, motivoLocal } = await abrirMotor(
      {
        nucleo: info.nucleo,
        opciones: this.o.opciones ?? {},
        rom,
        disco: this.o.juego.disco,
        prestados: juego.disco && ficherosPrestados(juego.id),
        texturas: this.o.texturas,
        traduccion: juego.traduccion?.puesta ? juego.traduccion.fichero : undefined,
        mando: this.o.mando,
        sistema: this.o.sistema,
        extension: info.extension,
        fichero: juego.nombreFichero,
        sombreadores,
        partida: partida ? { datos: partida.datos, rtc: partida.rtc } : undefined,
        estadoAuto: estadoAuto?.datos,
        ...(sinAprendido ? { sinAprendido } : {}),
        conRebobinado,
        disposicion: { pantallas: this.pantallas, principal: this.principal, conMini: false },
        pintor: pintorElegido(),
        reduccion: this.o.reduccion,
      },
      leerAjustes().emulacionEnHilo !== false,
      releerRom,
    )
    this.motor = conexion
    this.enHilo = conexion.enHilo
    this.pintor = m.pintor
    this.pintorMs = m.pintorMs
    this.hilosNucleo = m.hilos ?? 1
    this.motivoLocal = motivoLocal
    this.tiempos = m.tiempos
    this.cargaAutoPendiente = m.autoCargado
    this.puntoSinAvanzar = m.autoCargado
    this.ponerTiempos(m.fps, m.frecuencia)
    this.mostrar(m.imagenes)
    await this.mirarDisco()
    // Ritmo propio (v0.33.0 en N64; v0.37.0, PlayStation; v0.41.0, todas): el hilo lleva el ritmo. Rebobinar
    // necesita que la página pida cada tanda (guarda los estados al volver): con él, como antes
    this.propio = !conRebobinado && !!conexion.ritmo
    this.conPulso = this.propio && !info.relojHilo
    conexion.ritmo?.alEvento(this.propio ? this.alEventoRitmo : null)
    let segundos = 0
    this.temporizadorGuardado = window.setInterval(() => {
      void this.guardarPartidaSiCambia(true)
      if (this.conLista && ++segundos % 10 === 0) void this.guardarSombreadoresSiCambian()
    }, 1000)
  }

  private ponerTiempos(fps: number, frecuencia: number): void {
    this.paso = 1000 / (fps > 0 ? fps : 60)
    this.frecuencia = frecuencia || 32768
  }

  /** Enseña lo que ha pintado el motor; las imágenes que no se usan se sueltan. */
  private mostrar(imagenes: Imagenes | null): void {
    if (!imagenes) return
    if (this.cerrada) {
      imagenes.imagen.close()
      imagenes.mini?.close()
      return
    }
    const lienzo = this.o.lienzo
    this.medida.mostradas++
    this.cuentaImagenes++
    this.imagenesVistas++
    if (this.tamano.ancho !== imagenes.ancho || this.tamano.alto !== imagenes.alto) {
      this.medida.cambiosTamano++
      this.tamano = { ancho: imagenes.ancho, alto: imagenes.alto }
      lienzo.width = imagenes.ancho
      lienzo.height = imagenes.alto
      // Cambiar el tamaño del lienzo deja el 2D como nuevo
      if ('imageSmoothingEnabled' in this.contexto) this.contexto.imageSmoothingEnabled = false
    }
    const base = imagenes.base ?? imagenes
    if (this.base.ancho !== base.ancho || this.base.alto !== base.alto) {
      this.base = { ancho: base.ancho, alto: base.alto }
      this.o.alCambiarTamano?.(base.ancho, base.alto)
    }
    ensenar(this.contexto, imagenes.imagen)
    if (imagenes.mini) {
      if (this.mini) ensenar(this.mini, imagenes.mini)
      else imagenes.mini.close()
    }
  }

  /** La imagen que ha llegado antes de su refresco, con la pantalla a 120 (v0.175.0) */
  private guardada: Imagenes | null = null
  private peticionGuardada = 0

  /** La imagen del hilo, para que cada una dure lo mismo en la pantalla (`fasePantalla.ts`) */
  private mostrarASuHora(imagenes: Imagenes): void {
    const antes = this.guardada
    this.guardada = null
    antes?.imagen.close()
    antes?.mini?.close()
    if (!this.acompasada || !this.fase.imagen(performance.now())) {
      cancelAnimationFrame(this.peticionGuardada)
      this.mostrar(imagenes)
      return
    }
    this.guardada = imagenes
    // Lo que se pinta en un refresco sale en él: se espera al bueno, que es el siguiente o el de después
    const mirar = (t: number) => {
      if (this.fase.esBueno(t)) this.soltarGuardada()
      else this.peticionGuardada = requestAnimationFrame(mirar)
    }
    cancelAnimationFrame(this.peticionGuardada)
    this.peticionGuardada = requestAnimationFrame(mirar)
  }

  private soltarGuardada(): void {
    cancelAnimationFrame(this.peticionGuardada)
    const i = this.guardada
    this.guardada = null
    this.mostrar(i)
  }

  /** Arranca o reanuda. Llamar dentro de un toque para que suene. */
  async jugar(sonido: boolean, sonarEnSilencio: boolean): Promise<void> {
    // Tampoco mientras se cierra (v0.43.2): el cierre guarda antes de darse por cerrada, y un toque en
    // «Seguir» en ese rato dejaba el bucle en marcha mandando pulsos al juego siguiente
    if (this.cerrada || this.roto || this.cierre) return
    this.altavoz.silenciar(!sonido)
    this.altavoz.ponerMenosRetraso(leerAjustes().sonidoRapido !== false)
    this.altavoz.ponerEstirar(leerAjustes().estirarSonido !== false)
    void this.altavoz.activar(sonarEnSilencio)
    if (this.corriendo) return
    this.corriendo = true
    this.arranques++
    // Lo que siga pulsado en el mando al seguir (la A que cerró el menú) no llega al juego hasta soltarlo,
    // botón a botón (v0.51.8); los atajos empiezan de nuevo
    this.bloquearAlLeer = true
    this.mandoAntes = 0
    // Si sigue después de tomar el estado para reabrir, ese estado ya no es el de ahora
    this.estadoTomado = null
    this.atajos.reiniciar()
    // La pantalla lenta se vuelve a medir desde ahora: con lo de antes del menú, el ahorro automático
    // saltaba en el primer refresco (v0.51.8)
    this.cambioLentaDesde = 0
    this.ultimaActividad = Date.now()
    this.inicioSesion ||= Date.now()
    this.ultimo = performance.now()
    this.acumulado = 0
    this.dtPendiente = 0
    this.debidos = 0
    this.porHacer = 0
    if (this.propio) {
      this.leerMandos()
      this.reenviarEntrada = true
      this.motor.ritmo?.arrancar(this.entrada(), this.velocidad, this.limite30)
    }
    if (this.conReloj) {
      window.addEventListener('gamepadconnected', this.vuelta)
      this.medirPantalla()
      this.vuelta()
    } else this.peticion = requestAnimationFrame(this.bucle)
  }

  /** Imagen nueva o fallo que manda el hilo en el ritmo propio. */
  private readonly alEventoRitmo = (e: EventoRitmo): void => {
    const inicio = performance.now()
    this.recibirEvento(e)
    this.medida.pagina += performance.now() - inicio
    // Safari retrasa los temporizadores en el modo de bajo consumo: el mando se mira también aquí si hace rato que no
    if (this.conReloj && this.conMando && this.corriendo && inicio - this.ultimo > MS_VUELTA_MANDO * 1.5) this.vuelta()
  }

  private recibirEvento(e: EventoRitmo): void {
    if (e.evento === 'fallo') {
      this.fallar(new Error(e.mensaje))
      return
    }
    if (e.evento === 'tiempos') {
      this.ponerTiempos(e.fps, e.frecuencia)
      return
    }
    if (e.evento === 'adelantoLento') {
      this.dejarDeAdelantar()
      return
    }
    if (e.evento === 'fresco') {
      guardarMejorCuenta(e.mejor)
      if (e.activo === this.fresco) return
      this.fresco = e.activo
      registrar('info', 'Ahorro por el calor del iPhone', { activo: e.activo, calor: Math.round(e.calor * 100) / 100, ...(e.sinEfecto ? { sinEfecto: true } : {}) })
      this.o.alCambiarFresco?.(e.activo)
      return
    }
    if (e.evento === 'ahorroNoSirve') {
      registrar('info', 'El ahorro de batería no baja el trabajo de este juego')
      this.o.alNoServirAhorro?.()
      return
    }
    if (e.evento === 'avisoDibujo') {
      this.avisarDibujo(e.que)
      return
    }
    if (!this.corriendo || this.roto) {
      e.imagenes.imagen.close()
      e.imagenes.mini?.close()
      return
    }
    if (e.cambio) this.imagenCambiada()
    if (e.juego !== undefined) this.cuentaJuego = e.juego
    this.mostrarASuHora(e.imagenes)
    // Retraso del mando a la imagen (v0.81.14): de mandar unos botones nuevos a enseñar la primera imagen
    // hecha con ellos (lo que añade la app; el juego suma el suyo, que no se ve desde fuera)
    if (e.entradaHora) {
      const ms = horaComun() - e.entradaHora
      if (ms >= 0 && ms < 1000 && this.retrasosMando.length < 512) this.retrasosMando.push(ms)
    }
    if (this.cargaAutoPendiente && ++this.imagenesPropias >= 120) {
      this.cargaAutoPendiente = false
      marcarCargaAuto(null)
    }
  }

  /** Botones de ahora para el hilo: los de la pantalla, el teclado y los mandos, y la palanca. */
  private entrada(): EntradaRitmo {
    return {
      mascara: this.botonesTactil | this.botonesTeclado | this.botonesFisicos,
      turbo: this.turbo | this.turboMando,
      correr: this.correr,
      extra: this.extra,
      palanca: this.n64 || this.palancasPsx ? this.palanca(0) : undefined,
      palancaDer: this.palancaDer(),
      gatillos: this.gc || this.dc || this.ps2 ? this.gatillos() : undefined,
    }
  }

  /**
   * Ritmo propio: manda los botones al hilo si han cambiado (al tocar, y en cada vuelta por los mandos, que entonces ya
   * están leídos)
   */
  private enviarEntrada(leidos = false): void {
    if (!this.propio || !this.corriendo) return
    if (!leidos && this.conMando) this.leerMandos()
    const e = this.entrada()
    let cambia = this.reenviarEntrada
    this.reenviarEntrada = false
    const anotar = (i: number, valor: number | undefined) => {
      const v = valor || 0
      if (this.entradaEnviada[i] === v) return
      this.entradaEnviada[i] = v
      cambia = true
    }
    anotar(0, e.mascara)
    anotar(1, e.turbo)
    anotar(2, e.correr)
    anotar(3, e.extra)
    for (let i = 0; i < 2; i++) {
      anotar(4 + i, e.palanca?.[i])
      anotar(6 + i, e.palancaDer?.[i])
      anotar(8 + i, e.gatillos?.[i])
    }
    if (!cambia) return
    this.medida.entradas++
    e.hora = horaComun()
    this.motor.ritmo?.entrada(e)
  }

  /** Retrasos del mando a la imagen desde la última medida, en ms (v0.81.14) */
  private retrasosMando: number[] = []

  /** La mediana y el percentil 90 de los retrasos del mando a la imagen, y empieza otra medida */
  private tomarRetrasosMando(): Record<string, number> {
    const r = this.retrasosMando.sort((a, b) => a - b)
    this.retrasosMando = []
    if (!r.length) return {}
    return { msMandoImagen: Math.round(r[r.length >> 1]), msMandoImagenP90: Math.round(r[Math.floor(r.length * 0.9)]), cambiosMando: r.length }
  }

  /** El hilo hace los fotogramas a su ritmo (v0.33.0, Nintendo 64; v0.41.0, todas) */
  get ritmoPropio(): boolean {
    return this.propio
  }

  /** Con ritmo propio, al pulso de la pantalla cuando la consola va casi a su ritmo (v0.41.0) */
  get alPulso(): boolean {
    return this.conPulso
  }

  get enMarcha(): boolean {
    return this.corriendo
  }

  /** Imágenes enseñadas y fotogramas del juego desde que se abrió, sin ponerse a cero (v0.81.18) */
  private cuentaImagenes = 0
  private cuentaJuego = 0

  /**
   * Para el contador de la pantalla (v0.81.18): las dos cuentas y el ritmo de la consola. Con ritmo
   * propio, los fotogramas del juego llegan con cada imagen
   */
  get cuentas(): { imagenes: number; juego: number; consolaHz: number } {
    return { imagenes: this.cuentaImagenes, juego: this.cuentaJuego, consolaHz: 1000 / this.paso }
  }

  pausar(): void {
    if (!this.corriendo) return
    this.corriendo = false
    this.pararBucle()
    if (this.propio) this.motor.ritmo?.parar()
    this.altavoz.pausar()
    // El lápiz del mando se levanta y su cursor se quita (v0.111.0)
    const lapiz = this.lapiz.punto
    if (this.lapiz.quitar()) this.moverLapiz(lapiz)
    // Soplar de la DS con L3: al parar se suelta (v0.51.8). Si se soltaba con el menú abierto, la suelta
    // se perdía y el juego seguía oyendo soplar
    // Desde la v0.91.0, con cualquier botón que haga algo de la app (también el avance rápido al mantener)
    for (const [i, funcion] of this.funciones) {
      if (!(this.mandoAntes & (1 << i))) continue
      this.mandoAntes &= ~(1 << i)
      this.avisarMando({ tipo: 'funcion', funcion, pulsado: false })
    }
    void this.guardarTiempo()
  }

  /**
   * Imágenes enseñadas desde que se abrió (v0.51.3): con el dibujo rápido de N64, algunos juegos no
   * entregan ninguna y la pantalla se queda en negro
   */
  imagenesVistas = 0

  /** Tiempo jugado en esta sesión, en ms. */
  get tiempoJugado(): number {
    return this.msJugados
  }

  private anotarToques(mascara: number): void {
    if (mascara === this.ultimaMascara) return
    // Cada botón que se pulsa con la imagen sin cambiar cuenta para ver si el juego se ha parado (v0.43.3)
    if (mascara & ~this.ultimaMascara) this.toquesSinCambio++
    this.ultimaMascara = mascara
    this.ultimaActividad = Date.now()
  }

  /** Cuenta el tiempo jugado; true si ha pausado el juego por no tocar nada. */
  private contarTiempo(dt: number, mascara: number): boolean {
    const ahora = Date.now()
    this.anotarToques(mascara)
    // Con el juego abierto pero sin tocarlo un buen rato (por ejemplo, el iPhone en la mesa), no cuenta
    if (ahora - this.ultimaActividad < INACTIVIDAD_MS) this.msJugados += dt
    // El punto donde se dejó ha cargado y el juego lleva 3 s en marcha (v0.51.4): la marca de «cargando» se
    // quita aunque no lleguen imágenes. Con la N64 en negro no se quitaba y la vez siguiente se saltaba el
    // punto donde se dejó
    if (this.cargaAutoPendiente && this.msJugados >= 3000) {
      this.cargaAutoPendiente = false
      marcarCargaAuto(null)
    }
    if (this.puntoSinAvanzar) {
      // Las primeras imágenes son las del propio estado; pasados 2 s, el juego ya se mueve solo
      if (this.msUltimoCambio > 2000) this.puntoSinAvanzar = false
      else if (this.msJugados - this.msUltimoCambio > MS_PUNTO_PARADO && this.toquesSinCambio >= TOQUES_PUNTO_PARADO) {
        this.puntoSinAvanzar = false
        registrar('aviso', 'El punto donde se dejó no avanza', { sistema: this.o.juego.sistema, toques: this.toquesSinCambio })
        this.o.alPuntoParado?.()
      }
    }
    if (ahora - this.ultimoGuardadoTiempo > GUARDAR_TIEMPO_MS) void this.guardarTiempo()
    // Te has dormido con el juego en marcha: se pausa y se guarda (v0.19.0)
    if (tocaPausar(leerAjustes().pausaSinTocar, this.ultimaActividad, ahora)) {
      registrar('info', 'Pausa por no tocar', { minutos: leerAjustes().pausaSinTocar })
      this.pausar()
      void this.guardarTodo()
      this.o.alInactividad?.()
      return true
    }
    return false
  }

  /** La partida de las estadísticas en curso, para seguirla al reabrir con otra imagen (v0.51.8) */
  get tiempoSesion(): TiempoSesion {
    return { id: this.idSesion, inicio: this.inicioSesion || Date.now(), ms: Math.round(this.msAntes + this.msJugados) }
  }

  /** Guarda (o actualiza) la sesión de juego con el tiempo jugado hasta ahora. */
  guardarTiempo(): Promise<void> {
    if (this.msJugados < 1000 || !this.inicioSesion) return this.guardandoTiempo
    this.ultimoGuardadoTiempo = Date.now()
    const { juego } = this.o
    this.guardandoTiempo = this.guardandoTiempo
      .then(async () => {
        this.idSesion = await guardarSesionJuego({
          id: this.idSesion,
          juegoId: juego.id,
          nombre: juego.nombre,
          sistema: juego.sistema,
          inicio: this.inicioSesion,
          fin: Date.now(),
          ms: Math.round(this.msAntes + this.msJugados),
        })
      })
      .catch((e) => registrar('error', 'No se pudo guardar el tiempo jugado', (e as Error)?.message))
    return this.guardandoTiempo
  }

  /** Desde cuándo la pantalla parece haber cambiado de ritmo, para el ahorro automático (v0.51.3) */
  private cambioLentaDesde = 0

  private bucle = (ahora: number) => {
    if (!this.corriendo || this.cerrada) return
    this.peticion = requestAnimationFrame(this.bucle)
    const inicio = performance.now()
    try {
      this.avanzar(ahora)
    } catch (e) {
      this.fallar(e)
    }
    this.medida.pagina += performance.now() - inicio
  }

  /**
   * Con el reloj en el hilo (PlayStation, PlayStation 2, GameCube…), la página no marca el ritmo: solo lee el mando y lleva el
   * tiempo jugado, el punto de control y las medidas. Desde la v0.138.0, con un temporizador y no en cada refresco de la
   * pantalla: por cada refresco pedido, Safari vuelve a componer la página y se lo manda al sistema aunque no haya cambiado
   * nada, 60 veces por segundo con un juego que enseña 15 o 30 imágenes
   */
  private get conReloj(): boolean {
    return this.propio && !this.conPulso
  }

  private relojVuelta: number | undefined

  private readonly vuelta = (): void => {
    clearTimeout(this.relojVuelta)
    if (!this.corriendo || this.cerrada || !this.conReloj) return
    const inicio = performance.now()
    try {
      this.avanzar(inicio)
    } catch (e) {
      this.fallar(e)
    }
    // Hasta que Safari deja sonar, más a menudo: el sonido va al hilo en cuanto se puede
    const espera = this.conMando ? this.esperaMando() : this.canalSonido === null ? MS_VUELTA_SIN_SONIDO : MS_VUELTA
    if (this.corriendo) this.relojVuelta = window.setTimeout(this.vuelta, espera)
    this.medida.pagina += performance.now() - inicio
  }

  /** Lo que falta para volver a leer el mando: justo antes de que el hilo empiece un fotograma, o a la mitad (v0.174.0) */
  private esperaMando(): number {
    const proxima = this.velocidad === 1 ? (this.motor.ritmo?.proxima() ?? 0) : 0
    return proxima ? esperaLectura(horaComun(), proxima - MS_LEER_ANTES, this.paso) : MS_VUELTA_MANDO
  }

  private readonly fase = new FasePantalla()
  private msDesdeFase = 0

  /**
   * Las imágenes acompasadas con la pantalla: con el reloj en el hilo, a velocidad normal y con la consola a 60. GameCube desde la
   * v0.174.0 y todas desde la v0.175.0. Los juegos europeos, a 50, no encajan en 60 ni en 120
   */
  private get acompasada(): boolean {
    return this.conReloj && this.velocidad === 1 && !this.limite30 && Math.abs(this.paso * 60 - 1000) < 4
  }
  private peticionFase = 0

  /** Cada medio segundo, un refresco de la pantalla para saber cuándo son y la corrección para el hilo (v0.174.0) */
  private mirarFase(dt: number): void {
    if (!this.acompasada) return
    this.msDesdeFase += dt
    if (this.msDesdeFase < MS_FASE) return
    this.msDesdeFase = 0
    const c = this.fase.corregir()
    if (c) this.motor.ritmo?.fase(c)
    cancelAnimationFrame(this.peticionFase)
    // Dos seguidos (v0.175.0): lo que hay entre ellos dice si la pantalla va a 60 o a 120
    this.peticionFase = requestAnimationFrame((a) => (this.peticionFase = requestAnimationFrame((b) => this.fase.pulso(a, b - a))))
  }

  private pararBucle(): void {
    this.soltarGuardada()
    cancelAnimationFrame(this.peticion)
    cancelAnimationFrame(this.peticionFase)
    this.fase.olvidar()
    clearTimeout(this.relojVuelta)
    window.removeEventListener('gamepadconnected', this.vuelta)
  }

  /** Los refrescos por segundo de la pantalla, para el registro: menos de un segundo al empezar (v0.138.0) */
  private medirPantalla(): void {
    let quedan = REFRESCOS_MEDIDOS
    let antes = 0
    const medir = (ahora: number) => {
      if (!this.corriendo) return
      if (antes) this.refresco.medir(ahora - antes)
      antes = ahora
      if (--quedan > 0) this.peticion = requestAnimationFrame(medir)
    }
    this.peticion = requestAnimationFrame(medir)
  }

  private avanzar(ahora: number): void {
    // Tras un parón largo (la app en segundo plano) no se intenta recuperar el tiempo perdido
    const dtPantalla = Math.min(ahora - this.ultimo, 250)
    this.ultimo = ahora
    this.leerMandos()
    if (!this.conReloj) this.medirRefresco(ahora, dtPantalla)
    if (this.velocidad > 1) {
      this.msAvance += dtPantalla
      this.msAvanceTotal += dtPantalla
    }
    const mascara = this.botonesTactil | this.botonesTeclado | this.botonesFisicos
    // La palanca de un mando físico (N64) también cuenta como actividad (v0.36.0)
    if (this.n64 || this.palancasPsx) {
      const [px, py] = this.palanca(0)
      const [qx, qy] = this.palancasPsx ? this.palanca(1) : [0, 0]
      const octavos = (v: number) => Math.round(v * 8) + 8
      const firma = octavos(px) | (octavos(py) << 5) | (octavos(qx) << 10) | (octavos(qy) << 15)
      if (firma !== this.ultimaPalanca) {
        this.ultimaPalanca = firma
        if (px || py || qx || qy) this.ultimaActividad = Date.now()
      }
    }
    // Si se acaba de pausar por no tocar, no se hace nada más en este refresco (v0.30.0)
    if (this.contarTiempo(dtPantalla, mascara | (this.rebobinando ? 1 << 30 : 0) | (this.velocidad > 1 ? 1 << 29 : 0))) return
    if (this.propio) {
      this.avanzarPropio(dtPantalla)
      return
    }
    if (this.rebobinando) {
      this.irAtras(dtPantalla)
      return
    }
    // Cuántos fotogramas tocan: fijo si la consola va casi al ritmo de la pantalla (movimiento regular),
    // o por tiempo si no. Los refrescos se cuentan en todas las llamadas
    const plan = planRitmo(1000 / this.paso, this.refresco.ms)
    const sincronizado = plan.modo === 'sincronizado' && dtPantalla < this.refresco.ms * 4.5 && !this.refresco.atrasado && this.velocidad >= 1
    if (sincronizado) {
      this.acumulado = 0
      // Si se ha perdido algún refresco, se cuentan también: el juego no se frena
      const antes = Math.floor(this.refrescos / plan.cadaRefrescos)
      this.refrescos += this.contarRefrescos(dtPantalla)
      this.debidos += (Math.floor(this.refrescos / plan.cadaRefrescos) - antes) * plan.porRefresco
    } else {
      this.debidos = 0
      this.arrastreRefrescos = 0
    }
    // Con el límite de 30 imágenes por segundo, se trabaja cuando han pasado unos 33 ms (con medio
    // refresco de margen) y se hacen los fotogramas de todo ese tiempo: el juego va a su velocidad
    this.dtPendiente += dtPantalla
    const objetivo = this.limite30 && this.refresco.ms > 0 && this.refresco.ms < 1000 / 30 - 2 ? 1000 / 30 : 0
    if (objetivo && this.dtPendiente < objetivo - this.refresco.ms / 2) return
    const dt = Math.min(this.dtPendiente, 250)
    this.dtPendiente = 0
    const ciclo = Math.max(objetivo, this.refresco.ms * (sincronizado ? plan.cadaRefrescos : 1))
    this.refrescoEfectivo = ciclo

    let toca: number
    let normal: number
    // Lo rápido que va el juego de verdad: en sincronía con la pantalla, un poco más o menos que la
    // consola (por ejemplo, 60 Hz frente a 59,73 en GBA); el sonido se ajusta a eso desde el principio
    let ritmoReal = 1
    if (sincronizado) {
      normal = this.debidos > 0 ? Math.max(1, Math.round((ciclo / this.refresco.ms) * (plan.porRefresco / plan.cadaRefrescos))) : 0
      toca = Math.min(this.debidos, MAX_FOTOGRAMAS_SEGUIDOS) * this.velocidad
      this.debidos = 0
      ritmoReal = ((1000 / this.refresco.ms) * plan.porRefresco) / plan.cadaRefrescos / (1000 / this.paso)
    } else {
      this.acumulado += dt * this.velocidad
      const tope = MAX_FOTOGRAMAS_SEGUIDOS * vecesDe(this.velocidad)
      toca = Math.min(Math.floor(this.acumulado / this.paso), tope)
      this.acumulado = toca === tope ? 0 : this.acumulado - toca * this.paso
      normal = Math.ceil(ciclo / this.paso)
    }

    this.msDesdeControl += dt
    if (this.msDesdeControl >= this.msControl) {
      this.msDesdeControl = 0
      void this.guardarEstado('auto', true).then(
        (ok) => ok && registrar('info', 'Punto de control'),
        // Con uno a medias al salir, vale el que guarda el cierre (v0.235.0)
        (e) => this.cierre || registrar('error', 'No se pudo guardar el punto de control', (e as Error)?.message),
      )
    }

    // Si el motor sigue con lo anterior, lo que toca se suma al siguiente envío
    this.porHacer = Math.min(this.porHacer + toca, MAX_FOTOGRAMAS_SEGUIDOS * vecesDe(this.velocidad) * 2)
    this.medida.tiempo += dt
    this.medida.refrescos++
    this.medida.modo = plan.modo
    if (this.medida.tiempo >= (this.medidaCorta ? this.msMedidaCorta : 30_000)) this.anotarRendimiento()
    if (this.enVuelo || this.porHacer === 0) return
    let n = Math.min(this.porHacer, MAX_FOTOGRAMAS_SEGUIDOS * vecesDe(this.velocidad))
    // No recuperar de golpe más de lo que cabe en un ciclo (v0.24.1)
    if (this.velocidad === 1) {
      const limitado = limitarRecuperacion(n, normal, this.costeFotograma, ciclo)
      if (!sincronizado && limitado < n) this.acumulado = Math.min(this.acumulado + (n - limitado) * this.paso, this.paso)
      n = limitado
    }
    this.porHacer = 0
    this.enviar(n, mascara, this.frecuencia * this.velocidad * ritmoReal)
  }

  /** Lo que tarda cada refresco de la pantalla y, si va lenta, el ahorro automático */
  private medirRefresco(ahora: number, dtPantalla: number): void {
    this.refresco.medir(dtPantalla)
    // Ahorro automático (v0.42.0): la pantalla a 32 refrescos o menos (modo de bajo consumo); se quita
    // al volver a 45 o más. Con margen (v0.42.3): con 40 se encendía y apagaba cada segundo en la DS,
    // con la pantalla del iPhone entre 40 y 80
    const hz = this.refresco.ms ? 1000 / this.refresco.ms : 60
    // Solo cuando la pantalla va de verdad a unos 30 Hz (v0.51.1): con la N64, la página se quedaba a 15
    // o 22 refrescos por la tarjeta gráfica y el ahorro se encendía y apagaba sin ser el modo de bajo consumo
    // N64 y PlayStation, nunca (v0.51.7): con ellas la pantalla baja por el trabajo de la tarjeta gráfica
    // y no por el modo de bajo consumo, y el ahorro dejaba la N64 a 22 imágenes por segundo durante 20
    // minutos (sin él, 28 a 30)
    const lenta = SISTEMAS[this.o.juego.sistema].relojHilo ? false : this.pantallaLenta ? hz < 45 : hz >= 27 && hz <= 32
    // Solo si dura (v0.51.3): al reabrir PlayStation a x2, la medida bajaba a 30 un momento y el ahorro
    // se encendía y apagaba cada segundo. Tres segundos seguidos para encenderlo y uno para apagarlo
    if (lenta === this.pantallaLenta) this.cambioLentaDesde = 0
    else if (!this.cambioLentaDesde) this.cambioLentaDesde = ahora
    if (lenta !== this.pantallaLenta && ahora - this.cambioLentaDesde >= (lenta ? 3000 : 1000)) {
      this.cambioLentaDesde = 0
      this.pantallaLenta = lenta
      registrar('info', 'Ahorro automático', { activo: lenta, pantallaHz: Math.round(1000 / (this.refresco.ms || 1000 / 60)) })
      this.aplicarLimite()
    }
  }

  /**
   * Ritmo propio: la página solo lleva lo de alrededor (los mandos físicos, el sonido
   * directo en cuanto Safari lo deja sonar, el punto de control y las medidas); los fotogramas los hace
   * el hilo a su ritmo.
   */
  private avanzarPropio(dt: number): void {
    this.enviarEntrada(true)
    this.mirarFase(dt)
    if (this.conPulso) this.mandarPulso(dt)
    if (this.canalSonido === null && this.altavoz.activo) {
      const canal = this.altavoz.canalParaHilo()
      if (canal) {
        this.motor.ritmo?.sonido(canal.puerto, canal.frecuencia, canal.objetivo, canal.memoria)
        this.canalSonido = canal.id
      }
    }
    this.msDesdeControl += dt
    if (this.msDesdeControl >= this.msControl) {
      this.msDesdeControl = 0
      void this.guardarEstado('auto', true).then(
        (ok) => ok && registrar('info', 'Punto de control'),
        // Con uno a medias al salir, vale el que guarda el cierre (v0.235.0)
        (e) => this.cierre || registrar('error', 'No se pudo guardar el punto de control', (e as Error)?.message),
      )
    }
    this.medida.tiempo += dt
    this.medida.refrescos++
    this.medida.modo = 'propio'
    if (this.medida.tiempo >= (this.medidaCorta ? this.msMedidaCorta : 30_000)) this.anotarRendimiento()
  }

  /**
   * Pulso de la pantalla (v0.41.0): si la consola va casi a su ritmo, los fotogramas que tocan en este
   * refresco, contados como en el ritmo de la pantalla (`planRitmo`); si no, el hilo sigue con su reloj.
   * Con «Ahorrar batería», se juntan y se mandan cada unos 33 ms.
   */
  private mandarPulso(dt: number): void {
    const plan = planRitmo(1000 / this.paso, this.refresco.ms)
    // Sin pulso también si la pantalla acaba de subir de frecuencia y la medida aún no lo sabe (v0.43.2):
    // el hilo sigue con su reloj hasta que se ponga al día
    // En cámara lenta tampoco (v0.82.1): los fotogramas no caen en los refrescos, los reparte el reloj
    if (plan.modo !== 'sincronizado' || dt >= this.refresco.ms * 4.5 || this.refresco.atrasado || this.velocidad < 1) {
      this.pulsoPendiente = 0
      this.dtPulso = 0
      this.arrastreRefrescos = 0
      this.medida.sinPulso++
      return
    }
    const antes = Math.floor(this.refrescos / plan.cadaRefrescos)
    this.refrescos += this.contarRefrescos(dt)
    this.pulsoPendiente += (Math.floor(this.refrescos / plan.cadaRefrescos) - antes) * plan.porRefresco
    this.dtPulso += dt
    const objetivo = this.limite30 && this.refresco.ms > 0 && this.refresco.ms < 1000 / 30 - 2 ? 1000 / 30 : 0
    if (objetivo && this.dtPulso < objetivo - this.refresco.ms / 2) return
    this.dtPulso = 0
    if (this.pulsoPendiente <= 0) return
    const ritmoReal = ((1000 / this.refresco.ms) * plan.porRefresco) / plan.cadaRefrescos / (1000 / this.paso)
    this.motor.ritmo?.pulso(this.pulsoPendiente * this.velocidad, ritmoReal)
    this.pulsoPendiente = 0
  }

  /** Refrescos que han pasado desde el anterior, con lo que sobra de los de antes (v0.52.2) */
  private contarRefrescos(dt: number): number {
    const r = contarRefrescos(dt, this.refresco.ms, this.arrastreRefrescos)
    this.arrastreRefrescos = r.arrastre
    return r.n
  }

  /** Pide `n` fotogramas al motor y, al volver, enseña la imagen, suena y guarda lo de rebobinar. */
  private enviar(n: number, mascara: number, frecuenciaSonido: number): void {
    this.enVuelo = true
    this.motor.fotogramas({ n, mascara, turbo: this.turbo | this.turboMando, correr: this.correr, extra: this.extra, sinSonido: sinSonidoA(this.velocidad), sinAdelanto: this.velocidad !== 1, palanca: this.n64 || this.palancasPsx ? this.palanca(0) : undefined, palancaDer: this.palancaDer(), gatillos: this.gc || this.dc || this.ps2 ? this.gatillos() : undefined }).then(
      (r) => {
        this.enVuelo = false
        if (this.cerrada || this.roto) {
          r.imagenes?.imagen.close()
          r.imagenes?.mini?.close()
          return
        }
        if (r.distinta) this.imagenCambiada()
        this.mostrar(r.imagenes)
        // Si ya se ha pausado, el sonido de esos fotogramas no se pone en la cola
        if (this.corriendo && !this.rebobinando && !sinSonidoA(this.velocidad)) this.altavoz.enviar(r.audio, frecuenciaSonido)
        for (const e of r.rebobinado) this.historial.guardar(e.estado, e.botones)
        if (r.tiempos) this.ponerTiempos(r.tiempos.fps, r.tiempos.frecuencia)
        if (r.adelantoLento) this.dejarDeAdelantar()
        if (r.avisoDibujo) this.avisarDibujo(r.avisoDibujo)
        if (r.hechos > 0 && this.velocidad === 1) {
          const coste = r.msTrabajo / r.hechos
          this.costeFotograma = this.costeFotograma ? this.costeFotograma * 0.9 + coste * 0.1 : coste
        }
        if (this.cargaAutoPendiente && (this.fotogramasJugados += r.hechos) >= 120) {
          this.cargaAutoPendiente = false
          marcarCargaAuto(null)
        }
        const m = this.medida
        m.envios++
        m.fotogramas += r.hechos
        this.cuentaJuego += r.hechos
        m.trabajo += r.msTrabajo
        m.pintar += r.msPintar
        if (r.imagenes) m.imagenes++
        if (r.msTrabajo > m.maximo) m.maximo = r.msTrabajo
        if (r.msTrabajo > (this.refrescoEfectivo || 1000 / 60) * 0.8) m.largos++
      },
      (e) => {
        this.enVuelo = false
        this.fallar(e)
      },
    )
  }

  /** Anota ya la medida de rendimiento en curso, si hay algo (para enviar el registro desde el menú) */
  /**
   * Capturar fotograma (v0.61.0, PlayStation 2): pide el volcado de la GS y espera a que Play! lo escriba
   * (dos fotogramas, con el juego en marcha); como mucho 15 s. null si no se ha podido
   */
  async capturarFotograma(): Promise<Uint8Array | null> {
    if (!(await this.motor.capturarFotograma())) return null
    const fin = performance.now() + 15_000
    while (performance.now() < fin) {
      await new Promise((r) => setTimeout(r, 100))
      const datos = await this.motor.recogerCaptura()
      if (datos) return datos
    }
    return null
  }

  async medirAhora(): Promise<void> {
    if (this.medida.tiempo < 1000) return
    if (!this.propio) {
      this.anotarRendimiento()
      return
    }
    await this.anotarRendimientoPropio()
  }

  /**
   * La primera medida tras abrir el juego o cargar un estado, a los 10 s y no a los 30 (v0.43.1): si se
   * congela poco después, suele cerrarse antes de los 30 s y a veces a la fuerza, sin la medida del cierre
   */
  private medidaCorta = true
  /**
   * GameCube (v0.81.2): la primera medida tras abrir, a los 3 s. Dolphin usa mucha memoria y, si iOS
   * cierra la app al poco de abrir, la medida dice cuánta (`memMb`) y si el código se llegó a traducir
   */
  private msMedidaCorta = 10_000

  private anotarRendimiento(): void {
    const m = this.medida
    if (m.refrescos === 0) return
    this.medidaCorta = false
    this.msMedidaCorta = 10_000
    if (this.propio) {
      this.anotarRendimientoPropio()
      return
    }
    const presupuesto = this.refresco.ms || 1000 / 60
    registrar('info', 'Rendimiento', {
      sistema: this.o.juego.sistema,
      pantallaHz: Math.round(1000 / presupuesto),
      limite30: this.limite30,
      ahorro: this.ahorro,
      avanceSeg: Math.round(this.msAvance / 1000),
      // Solo en cámara lenta (v0.82.1): el juego va más despacio porque se ha pedido
      ...(this.velocidad < 1 ? { lento: this.velocidad } : {}),
      hilo: this.enHilo,
      pintor: this.pintor,
      consolaHz: Math.round(100_000 / this.paso) / 100,
      ritmo: m.modo,
      segundos: Math.round(m.tiempo / 1000),
      // Lo que tarda cada envío al motor (fotogramas y dibujo) y solo el dibujo
      mediaMs: m.envios ? Math.round((m.trabajo / m.envios) * 10) / 10 : 0,
      pintarMs: m.envios ? Math.round((m.pintar / m.envios) * 100) / 100 : 0,
      maxMs: Math.round(m.maximo * 10) / 10,
      largos: m.largos,
      refrescos: m.refrescos,
      // Imágenes que se ven y fotogramas que avanza el juego, por segundo (v0.24.1)
      imagenesSeg: Math.round((m.imagenes / m.tiempo) * 10_000) / 10,
      juegoSeg: Math.round((m.fotogramas / m.tiempo) * 10_000) / 10,
      // Veces que la cola del sonido se quedó vacía (v0.49.0)
      cortesSonido: this.tomarCortes(),
      ...medidaEstirado(this.altavoz.tomarEstirado(), m.tiempo / 1000),
    })
    this.medida = { tiempo: 0, refrescos: 0, envios: 0, imagenes: 0, fotogramas: 0, trabajo: 0, pintar: 0, maximo: 0, largos: 0, modo: '', mostradas: 0, entradas: 0, cambiosTamano: 0, sinPulso: 0, pagina: 0 }
    this.msAvance = 0
  }

  /** Cortes del sonido que ha visto el altavoz de la página desde la última medida (v0.49.0) */
  private tomarCortes(): number {
    const c = this.altavoz.cortes
    this.altavoz.cortes = 0
    return c
  }

  /** Rendimiento del ritmo propio: lo mide el hilo; aquí, los refrescos de la página. */
  private anotarRendimientoPropio(): Promise<void> {
    const m = this.medida
    this.medida = { tiempo: 0, refrescos: 0, envios: 0, imagenes: 0, fotogramas: 0, trabajo: 0, pintar: 0, maximo: 0, largos: 0, modo: '', mostradas: 0, entradas: 0, cambiosTamano: 0, sinPulso: 0, pagina: 0 }
    const avance = this.msAvance
    this.msAvance = 0
    const ritmo = this.motor.ritmo
    if (!ritmo) return Promise.resolve()
    const presupuesto = this.refresco.ms || 1000 / 60
    return ritmo.medida().then(
      (h) => {
        const seg = h.ms / 1000 || 1
        registrar('info', 'Rendimiento', {
          sistema: this.o.juego.sistema,
          ritmo: 'propio',
          pantallaHz: Math.round(1000 / presupuesto),
          limite30: this.limite30,
          ahorro: this.ahorro,
          avanceSeg: Math.round(avance / 1000),
          ...(this.velocidad < 1 ? { lento: this.velocidad } : {}),
          hilo: this.enHilo,
          pintor: this.pintor,
          consolaHz: Math.round(100_000 / this.paso) / 100,
          segundos: Math.round(seg),
          // Lo que tarda cada tanda de fotogramas en el hilo y solo el dibujo
          mediaMs: h.tandas ? Math.round((h.trabajo / h.tandas) * 10) / 10 : 0,
          msFotograma: h.fotogramas ? Math.round((h.trabajo / h.fotogramas) * 10) / 10 : 0,
          pintarMs: h.tandas ? Math.round((h.pintar / h.tandas) * 100) / 100 : 0,
          enviarMs: h.imagenes > h.retenidas ? Math.round((h.enviar / (h.imagenes - h.retenidas)) * 100) / 100 : 0,
          // Las que se mandan detrás del fotograma siguiente, por ir justo, y lo que cuesta entonces cada una (v0.199.0)
          ...(h.retenidas ? { retenidas: h.retenidas, enviarRetenidasMs: Math.round((h.enviarRetenidas / h.retenidas) * 100) / 100 } : {}),
          maxMs: Math.round(h.maximo * 10) / 10,
          largos: h.largos,
          parones: h.parones,
          ...(h.reparto ? { reparto: h.reparto } : {}),
          ...(h.peores ? { peores: h.peores } : {}),
          // Fotogramas que tocaban y no se hicieron (el juego se frena)
          perdidos: h.perdidos,
          // Tandas al pulso de la pantalla; el resto, con el reloj del hilo (v0.41.0)
          pulsos: h.pulsos,
          tandas: h.tandas,
          enBalde: h.enBalde,
          refrescos: m.refrescos,
          // Con el reloj en el hilo (v0.138.0), las vueltas de la página, que ya no van con los refrescos
          [this.conReloj ? 'vueltasSeg' : 'refrescosSeg']: Math.round((m.refrescos / (m.tiempo / 1000 || 1)) * 10) / 10,
          // Lo que trabaja la página por segundo, y por dónde llegan la imagen a la pantalla y el sonido al altavoz (v0.138.0)
          paginaMsSeg: Math.round((m.pagina / (m.tiempo / 1000 || 1)) * 10) / 10,
          pantallaVia: this.contexto instanceof CanvasRenderingContext2D ? '2d' : 'bitmap',
          sonidoVia: h.viaSonido,
          imagenesSeg: Math.round((h.imagenes / seg) * 10) / 10,
          juegoSeg: Math.round((h.fotogramas / seg) * 10) / 10,
          // Para ver qué se para si el juego se congela (v0.43.1): tandas con la imagen del núcleo
          // distinta y con sonido (en el hilo), y en la página las imágenes enseñadas, los cambios de
          // botones mandados al hilo, los cambios de tamaño de la imagen y el tamaño de ahora
          distintasSeg: Math.round((h.distintas / seg) * 10) / 10,
          ...(h.repetidas ? { repetidasSeg: Math.round((h.repetidas / seg) * 10) / 10 } : {}),
          sonidoSeg: Math.round((h.conSonido / seg) * 10) / 10,
          mostradasSeg: Math.round((m.mostradas / (m.tiempo / 1000 || 1)) * 10) / 10,
          // v0.49.0: refrescos de la página sin pulso (la pantalla no iba sincronizada o hubo un salto),
          // pulsos descartados por viejos, veces que siguió el reloj del hilo, cortes de sonido y cola media
          sinPulso: m.sinPulso,
          viejos: h.viejos,
          relevos: h.relevos,
          // El mayor hueco del hilo entre tandas (v0.51.1)
          huecoMax: Math.round(h.huecoMax),
          // Lo que pierde el hilo entre fotogramas cuando va atrasado, de media (v0.81.22)
          ...(h.seguidas ? { seguidas: h.seguidas, huecoMs: Math.round((100 * h.huecoSeguidas) / h.seguidas) / 100, seguir: h.via } : {}),
          // Lo de cada tanda que no es el motor: mandar la imagen, el sonido y las medidas (v0.95.1)
          fueraMs: h.tandas ? Math.round((100 * h.fuera) / h.tandas) / 100 : 0,
          // Fotogramas en tandas de uno con el siguiente adelantado, por ir atrasado (v0.70.0, PS2)
          ...(h.adelantados ? { adelantados: h.adelantados } : {}),
          ...(h.deUno && h.deUno !== h.adelantados ? { deUno: h.deUno } : {}),
          // Para comparar versiones (v0.134.0): ms de trabajo por segundo entre todos los hilos, los mismos con el iPhone frío
          // y cuánto más tarda ahora su procesador que en su mejor momento
          ...(h.trabajoSeg !== undefined ? { trabajoSeg: h.trabajoSeg } : {}),
          ...(h.calor !== undefined ? { trabajoFrio: h.trabajoFrio, calor: h.calor, ghz: h.ghz, ancho: h.ancho, mCiclosSeg: h.mCiclosSeg } : {}),
          cortesSonido: h.cortesSonido + this.tomarCortes(),
          colaMs: h.colaMs,
          ...medidaEstirado(sumarEstirado(h, this.altavoz.tomarEstirado()), seg),
          entradas: m.entradas,
          ...this.tomarRetrasosMando(),
          ...this.tomarReposo(),
          // Lo que espera cada imagen al refresco de la pantalla y lo que se busca, en ms (v0.174.0)
          ...medidaFase(this.fase.medida()),
          // Imagen adelantada para la tele (v0.83.0)
          ...(h.tele ?? {}),
          cambiosTamano: m.cambiosTamano,
          tamano: `${this.tamano.ancho}x${this.tamano.alto}`,
          // PlayStation 2 (v0.59.3): código y gráficos nuevos, dibujo, geometría y qué causa los parones
          ...(h.nucleo ? { detalle: h.nucleo } : {}),
        })
      },
      () => undefined,
    )
  }

  private irAtras(dt: number): void {
    this.acumuladoAtras += dt
    if (this.pidiendoAnterior || this.acumuladoAtras < MS_POR_ESTADO_ATRAS) return
    this.acumuladoAtras = Math.min(this.acumuladoAtras - MS_POR_ESTADO_ATRAS, MS_POR_ESTADO_ATRAS)
    this.pidiendoAnterior = true
    void this.historial
      .anterior()
      .then(async (anterior) => {
        if (!anterior || !this.rebobinando || this.cerrada) return
        // Un fotograma con los botones de entonces para tener la imagen de ese momento
        this.mostrar(await this.motor.irA(anterior.estado, anterior.botones))
      })
      .catch((e) => this.fallar(e))
      .finally(() => {
        this.pidiendoAnterior = false
      })
  }

  /** Rebobinar mientras se mantiene pulsado. */
  rebobinar(activo: boolean): void {
    if (activo === this.rebobinando) return
    this.rebobinando = activo
    this.acumuladoAtras = MS_POR_ESTADO_ATRAS
    this.acumulado = 0
    this.porHacer = 0
    this.altavoz.vaciar()
  }

  /** Avance rápido (2 o 4) o cámara lenta (0,5 o 0,25, v0.82.1); 1, la normal. */
  ponerVelocidad(v: number): void {
    this.velocidad = v
    if (this.propio) this.motor.ritmo?.velocidad(v)
    this.aplicarLimite()
    this.acumulado = 0
    this.dtPendiente = 0
    this.debidos = 0
    this.porHacer = 0
    this.altavoz.vaciar()
  }

  /** Una palanca (0, la izquierda; 1, la derecha): la de la pantalla o, si está suelta, la de un mando físico. */
  private palanca(lado: 0 | 1 = 0): [number, number] {
    const t = this.palancaTactil[lado]
    if (t[0] || t[1]) return t
    if (this.mandos.length) {
      const ajuste = ajustePalancas(leerAjustes().mandoFisico)
      for (const mando of this.mandos) {
        const p = palancaDeMando(mando, lado, ajuste)
        // Con el volante hay que moverla de verdad: la palanca que no vuelve justo al centro lo soltaría a ratos (v0.161.0)
        if (!lado && this.giro !== null && Math.hypot(p[0], p[1]) < MANDA_LA_PALANCA) continue
        if (p[0] || p[1]) return p
      }
    }
    // El iPhone como volante (v0.160.0): con la palanca suelta. Si se mueve, manda ella
    return lado ? [0, 0] : [this.giro ?? 0, 0]
  }

  /**
   * GameCube: lo apretados que están los gatillos de los mandos físicos (de 0 a 1, el que más), en pasos de
   * 1/32 para no mandar al hilo cada temblor del gatillo. Los de la pantalla son botones (L y R enteros).
   * En PlayStation 2 (v0.131.0), el acelerador y el freno, en pasos de 1/64; sin elegirlo, a cero.
   */
  private gatillos(): [number, number] {
    if (this.ps2 && !this.gatillosPs2) return [0, 0]
    // Los gatillos de acelerar y frenar van como «Nada» en el reparto, y aquí sí cuentan
    const repartidos = this.ps2 ? 0 : this.repartidos
    // En GameCube, todos los pasos del gatillo de la consola (v0.174.0): F-Zero GX derrapa según lo apretado
    const pasos = this.gc ? 255 : this.ps2 ? 64 : 32
    let l = 0
    let r = 0
    if (this.mandos.length) {
      const tabla = leerAjustes().mandoFisico?.tabla
      for (const mando of this.mandos) {
        // Mientras se mantiene un atajo (Select con un gatillo), el gatillo tampoco llega apretado (v0.94.1)
        const [a, b] = gatillosDeMando(mando, { tabla, ignorar: this.bloqueados | repartidos | (this.reteniendo ? MANDO.L2 | MANDO.R2 : 0) })
        l = Math.max(l, a)
        r = Math.max(r, b)
      }
    }
    return [Math.round(l * pasos) / pasos, Math.round(r * pasos) / pasos]
  }

  /** Palanca de la pantalla, de -1 a 1 en cada eje (la derecha, solo PlayStation con palancas). */
  ponerPalanca(x: number, y: number, lado: 0 | 1 = 0): void {
    this.palancaTactil[lado] = [x, y]
    // Soltarla (también al pasar a segundo plano) no cuenta como tocar
    if (x || y) this.ultimaActividad = Date.now()
    this.enviarEntrada()
  }

  /** Lo girado que va el iPhone como volante, de -1 a 1 (v0.160.0); null, sin volante */
  private giro: number | null = null

  ponerVolante(giro: number | null): void {
    if (giro === this.giro) return
    this.giro = giro
    this.enviarEntrada()
  }

  /** Hay un mando físico conectado */
  private conMando = false

  /** Los mandos en esta vuelta y sus botones para el juego */
  private mandos: MandoLeido[] = []
  private botonesFisicos = 0

  /**
   * Lee los mandos físicos, una vez por vuelta (v0.138.0). En Safari, cada `buttons` y cada `axes` hace una lista nueva con todos
   * los botones, y `getGamepads` los pone todos al día: se leían de nuevo en cada uso, unas 6.000 listas por segundo
   */
  private leerMandos(): void {
    const mandos: MandoLeido[] = []
    try {
      for (const mando of navigator.getGamepads?.() ?? []) if (mando) mandos.push({ axes: mando.axes, buttons: mando.buttons })
    } catch {
      // sin mandos
    }
    this.mandos = mandos
    this.conMando = mandos.length > 0
    if (mandos.length) this.anotarReposo(mandos[0])
    this.botonesFisicos = this.botonesMandos()
  }

  /**
   * Dónde se queda la palanca izquierda al soltarla, para el registro (v0.95.3): con eso se sabe cuánta zona muerta
   * necesita ese mando. Solo cuentan las lecturas iguales a la anterior: la palanca quieta y no de paso
   */
  private reposo: number[] = []
  private reposoX = NaN
  private reposoY = NaN

  private anotarReposo(mando: MandoLeido): void {
    const x = mando.axes[0] ?? 0
    const y = mando.axes[1] ?? 0
    if (x === this.reposoX && y === this.reposoY && this.reposo.length < 4000) {
      const largo = Math.hypot(x, y)
      if (largo < 0.2) this.reposo.push(largo)
    }
    this.reposoX = x
    this.reposoY = y
  }

  private tomarReposo(): Record<string, number> {
    const r = this.reposo.sort((a, b) => a - b)
    this.reposo = []
    if (r.length < 30) return {}
    const mil = (v: number) => Math.round(v * 1000) / 1000
    return { palancaReposo: mil(r[r.length >> 1]), palancaReposoP95: mil(r[Math.floor(r.length * 0.95)]) }
  }

  /** Lo pulsado en el mando la vez anterior (botones estándar, `pulsadosMando`, sin lo bloqueado) */
  private mandoAntes = 0
  /** Atajos con Select (v0.50.0; guardar y cargar al soltar, y Select retenido, desde la v0.51.8) */
  private readonly atajos = new AtajosMando()
  /**
   * Al seguir, lo que siga pulsado en el mando no llega al juego hasta soltarlo (v0.50.0). Botón a botón
   * desde la v0.51.8: antes no llegaba nada del mando hasta soltarlo todo (con la cruceta mantenida, A y
   * B no respondían).
   */
  private bloquearAlLeer = false
  private bloqueados = 0
  /** Hay un atajo mantenido: sus botones no llegan al juego */
  private reteniendo = false

  private botonesMandos(): number {
    const { mandos } = this
    let pulsados = 0
    // Cómo se lee el mando (Ajustes, Mando): botones reasignados y, en las de Nintendo, por su nombre
    const fisico = leerAjustes().mandoFisico
    const lectura: LecturaMando = { tabla: fisico?.tabla, porEtiqueta: !!fisico?.porEtiqueta && DE_NINTENDO.has(this.o.juego.sistema) }
    for (const mando of mandos) pulsados |= pulsadosMando(mando, fisico?.tabla)
    if (this.bloquearAlLeer) {
      this.bloquearAlLeer = false
      this.bloqueados = pulsados
    }
    this.bloqueados &= pulsados
    // El lápiz de la DS y la 3DS (v0.111.0) se queda con el gatillo derecho y la palanca pulsada mientras se ve
    const sueltos = pulsados & ~this.bloqueados
    const libres = sueltos & ~this.leerLapiz(this.lapiz.sinAtajo(sueltos))
    // Lo que el usuario ha cambiado (v0.91.0) no se lee como siempre
    lectura.ignorar = this.bloqueados | this.repartidos | this.lapiz.tomados
    let m = this.leerReparto(libres)
    const cuatro = cuatroHombros(this.o.juego.sistema)
    for (const mando of mandos)
      m |= this.gc ? botonesDeMandoGc(mando, lectura) : botonesDeMando(mando, this.n64, cuatro, this.palancasPsx, lectura)
    const antes = this.mandoAntes
    if (libres !== antes) {
      this.mandoAntes = libres
      if (libres && !antes) this.avisarMando({ tipo: 'uso' })
      // Lo que hace la app con un botón (v0.91.0; antes, solo las palancas pulsadas). Con Select, es un atajo
      for (const [i, funcion] of this.funciones) {
        const b = 1 << i
        if (!((libres ^ antes) & b)) continue
        const pulsado = !!(libres & b)
        if (pulsado && libres & MANDO.SELECT) continue
        this.avisarMando({ tipo: 'funcion', funcion, pulsado })
      }
    }
    // Atajos (v0.50.0): Select con Start, L, R o el gatillo derecho. Mientras se mantienen, esos botones
    // no llegan al juego
    const a = this.atajos.leer(libres, performance.now(), dosPantallas(this.o.juego.sistema))
    for (const atajo of a.atajos) {
      registrar('info', 'Atajo del mando', { atajo })
      this.avisarMando({ tipo: 'atajo', atajo })
    }
    this.reteniendo = a.retener
    if (a.retener) {
      m = this.sinAtajo(m)
      // Los hombros cambiados por otro botón, tampoco; ni la palanca pulsada, que en la DS y la 3DS es de un atajo (v0.195.0)
      for (const [i, mascara] of this.botonesReparto) if (((i >= 4 && i <= 7) || (i === 11 && dosPantallas(this.o.juego.sistema))) && libres & (1 << i)) m &= ~mascara
    }
    if (a.retenerSelect) m &= ~bit('SELECT')
    if (a.toqueSelect) m |= bit('SELECT')
    return m
  }

  /** La palanca derecha como lápiz de la DS y la 3DS (v0.111.0) */
  private readonly lapiz = new LapizMando()
  private zonaLapiz: ZonaTactil | null = null

  /** Dónde está la pantalla táctil, para el lápiz del mando; null si no se ve o si está desactivado */
  ponerLapiz(activo: boolean, zona: ZonaTactil | null): void {
    this.zonaLapiz = activo ? zona : null
  }

  /** La palanca derecha para el juego: en la 3DS, la palanca C, si no hace de lápiz */
  private palancaDer(): [number, number] | undefined {
    if (!this.palancasPsx) return undefined
    // Sin la pantalla táctil a la vista («Solo una» con la de arriba) no hay lápiz: es la palanca C (v0.115.0)
    return this.zonaLapiz ? [0, 0] : this.palanca(1)
  }

  /** Mueve el cursor y toca con él; devuelve los botones que se queda */
  private leerLapiz(libres: number): number {
    if (!this.zonaLapiz && !this.lapiz.punto) return 0
    const antes = this.lapiz.punto
    if (this.lapiz.leer(this.zonaLapiz, this.palanca(1), this.corriendo ? libres : 0, performance.now())) this.moverLapiz(antes)
    return this.lapiz.tomados
  }

  private moverLapiz(antes: PuntoLapiz | null): void {
    const p = this.lapiz.punto
    if (p) {
      this.ultimaActividad = Date.now()
      if (!antes) this.avisarMando({ tipo: 'uso' })
    }
    if (p?.tocando) void this.motor?.puntero(p.x, p.y, p.mini ? 'una' : this.pantallas, p.mini ? 'abajo' : this.principal).catch(() => undefined)
    else if (antes?.tocando) void this.motor?.puntero(null, 0, this.pantallas, this.principal).catch(() => undefined)
    this.o.alLapiz?.(p)
  }

  /** Qué hace cada botón cambiado (v0.91.0): los de la consola, con turbo o sin él, y los de la app */
  private repartidos = 0
  private botonesReparto: [indice: number, mascara: number, turbo: boolean][] = []
  private funciones: [indice: number, funcion: FuncionMando][] = []
  private turboMando = 0

  ponerReparto(reparto: Reparto): void {
    this.repartidos = 0
    this.botonesReparto = []
    this.funciones = []
    for (const [clave, d] of Object.entries(reparto)) {
      if (!d) continue
      const i = Number(clave)
      this.repartidos |= 1 << i
      if (d.startsWith('app:')) this.funciones.push([i, d.slice(4) as FuncionMando])
      else if (d.startsWith('turbo:')) this.botonesReparto.push([i, bit(d.slice(6) as NombreBoton), true])
      else if (d !== 'nada') this.botonesReparto.push([i, bit(d as NombreBoton), false])
    }
  }

  /** PlayStation 2: los gatillos como acelerador y freno (v0.131.0) */
  ponerGatillosPs2(activo: boolean): void {
    this.gatillosPs2 = activo
  }

  private leerReparto(libres: number): number {
    let m = 0
    this.turboMando = 0
    for (const [i, mascara, turbo] of this.botonesReparto) {
      if (!(libres & (1 << i))) continue
      m |= mascara
      if (turbo) this.turboMando |= mascara
    }
    return m
  }

  /** Lo que pide el mando a la pantalla del juego; si algo falla ahí, no se toma por un fallo del núcleo (v0.51.8) */
  private avisarMando(e: EventoMando): void {
    try {
      this.o.alMando?.(e)
    } catch (error) {
      registrar('error', 'Mando: fallo al atender un botón', { tipo: e.tipo, mensaje: (error as Error)?.message })
    }
  }

  /** Los botones de los atajos, fuera de lo que llega al juego */
  private sinAtajo(m: number): number {
    return m & ~(bit('SELECT') | bit('START') | bit('L') | bit('R') | bit('R2') | bit('L2'))
  }

  /**
   * Disposición de las pantallas de DS: cómo se colocan, cuál va grande (en «grande») y el lienzo de
   * la miniatura. Se vuelve a pintar en el momento, aunque el juego esté en pausa.
   */
  ponerPantallas(pantallas: PantallasDS, principal: PrincipalDS, mini: HTMLCanvasElement | null): void {
    this.pantallas = pantallas
    this.principal = principal
    this.mini = mini ? contextoDe(mini) : null
    if (!this.motor || this.cerrada) return
    this.motor.ponerDisposicion({ pantallas, principal, conMini: !!this.mini }).then(
      (imagenes) => this.mostrar(imagenes),
      (e) => this.fallar(e),
    )
  }

  /**
   * Nintendo 3DS (v0.89.0): las pantallas las coloca el núcleo, con sus opciones, y él mismo lleva los toques a la
   * táctil. Con el juego en marcha se ve en el fotograma siguiente
   */
  ponerPantallas3ds(d: Pantallas3ds, principal: PrincipalDS): void {
    for (const [k, v] of Object.entries(opcionesPantallas3ds(d, principal))) this.opcion(k, v)
  }

  /** Toque en la imagen que se ve, de 0 a 1 (o null al soltar). Fuera de la táctil, no toca. */
  ponerPuntero(x: number | null, y = 0): void {
    // El lápiz también cuenta como actividad (en Hotel Dusk casi no se tocan botones)
    this.ultimaActividad = Date.now()
    void this.motor?.puntero(x, y, this.pantallas, this.principal).catch(() => undefined)
  }

  /** DS: soplar al micrófono (mientras se mantiene) o tener la tapa cerrada. */
  ponerExtra(boton: 'SOPLAR' | 'TAPA', activo: boolean): void {
    const b = bit(boton)
    this.extra = activo ? this.extra | b : this.extra & ~b
    this.ultimaActividad = Date.now()
    this.enviarEntrada()
  }

  /**
   * 30 imágenes por segundo (v0.28.0), por juego; desde la v0.42.0, también para todos los juegos desde
   * Ajustes (`origen` «todos»). Menos dibujo y menos refrescos de pantalla
   */
  ponerLimite30(activo: boolean, origen: 'juego' | 'todos' = 'juego'): void {
    this.limiteUsuario = activo
    this.origenLimite = origen
    this.aplicarLimite()
  }

  /**
   * El límite que vale: el del usuario o el automático (v0.42.0). Con la pantalla a 30 refrescos o
   * menos (el iPhone con el modo de bajo consumo, o caliente), dibujar más imágenes es trabajo que no
   * se ve
   */
  private aplicarLimite(): void {
    // Con avance rápido, también (v0.46.0): a esa velocidad no se notan las imágenes de más
    const activo = this.limiteUsuario || this.pantallaLenta || this.velocidad > 1
    if (activo === this.limite30) return
    this.limite30 = activo
    this.dtPendiente = 0
    if (this.propio) this.motor.ritmo?.limite30(activo)
  }

  /** Qué ahorro de batería hay para el registro (v0.42.0) */
  private get ahorro(): 'juego' | 'todos' | 'auto' | 'calor' | 'no' {
    return this.limiteUsuario ? this.origenLimite : this.pantallaLenta ? 'auto' : this.fresco ? 'calor' : 'no'
  }

  /** El hilo del motor ha bajado solo a la mitad de imágenes (v0.134.0) */
  private fresco = false

  /** Modo fresco (v0.134.0): solo con el motor en su hilo, que es quien mide lo que trabaja */
  ponerFresco(auto: boolean): void {
    if (!this.propio) return
    if (!auto && this.fresco) {
      this.fresco = false
      this.o.alCambiarFresco?.(false)
    }
    this.motor.ritmo?.fresco(auto, mejorCuenta())
  }

  /** Segundos de juego con avance rápido en esta partida (v0.42.0) */
  get segundosAvance(): number {
    return Math.round(this.msAvanceTotal / 1000)
  }

  /** Turbo: máscara de los botones con turbo (0, ninguno). */
  ponerTurbo(mascara: number): void {
    this.turbo = mascara
    this.enviarEntrada()
  }

  /** Correr fijo: máscara del botón que queda pulsado (0, ninguno). */
  ponerCorrer(mascara: number): void {
    this.correr = mascara
    this.enviarEntrada()
  }

  ponerBotonesTactil(mascara: number): void {
    this.botonesTactil = mascara
    this.anotarYa()
    this.enviarEntrada()
  }

  ponerBotonesTeclado(mascara: number): void {
    this.botonesTeclado = mascara
    this.anotarYa()
    this.enviarEntrada()
  }

  /** Con el reloj en el hilo y sin mando, la vuelta va cada 100 ms y un toque corto cabe entre dos (v0.138.0) */
  private anotarYa(): void {
    if (this.conReloj && this.corriendo) this.anotarToques((this.ultimaMascara & (3 << 29)) | this.botonesTactil | this.botonesTeclado | this.botonesFisicos)
  }

  /**
   * Partida que el motor ya ha dado por entregada y no se ha podido escribir (v0.94.1: sin espacio, o iOS corta
   * IndexedDB al pasar a segundo plano). Antes se perdía: el motor no la volvía a dar hasta que el juego guardara otra vez
   */
  private sinEscribir: { datos: Uint8Array; rtc?: Uint8Array } | null = null
  /** Escrituras seguidas de la partida que han fallado */
  private fallosPartida = 0

  /** Guarda la partida del juego si ha cambiado desde la última vez, o si la última no se pudo escribir. */
  guardarPartidaSiCambia(depaso = false): Promise<void> {
    // Con el núcleo caído ya no se le pide nada, pero lo que quedara de antes sin escribir se sigue intentando
    if (this.cerrada || !this.motor || (this.roto && !this.sinEscribir)) return this.guardando
    const id = this.o.juego.id
    this.guardando = this.guardando
      .then(async () => {
        if (this.cerrada) return
        const nueva = this.roto ? null : await this.motor.partidaSiCambia(depaso)
        // Si el núcleo ha fallado mientras tanto, lo que traiga no se guarda
        if (nueva && !this.roto) this.sinEscribir = nueva
        const actual = this.sinEscribir
        if (!actual) return
        await guardarPartida({ id, datos: actual.datos.slice().buffer, rtc: actual.rtc?.slice().buffer, fecha: Date.now() })
        this.sinEscribir = null
        this.fallosPartida = 0
        this.o.alGuardar?.()
      })
      .catch((e) => {
        const veces = ++this.fallosPartida
        // Se reintenta cada segundo: al registro, la primera vez y después una de cada 30
        if (veces === 1 || veces % 30 === 0) registrar('error', 'No se pudo guardar la partida', { mensaje: (e as Error)?.message, veces })
        // Un fallo suelto (al pasar a segundo plano) se arregla solo al volver; varios seguidos, el usuario tiene que saberlo
        if (veces === FALLOS_PARA_AVISAR) this.o.alFallarPartida?.()
      })
    return this.guardando
  }

  /**
   * Nintendo 64 (v0.40.0), GameCube (v0.81.15), PlayStation 2 (v0.147.0), PSP (v0.177.0) y PS Vita (v0.184.0): la lista de sombreadores que ha ido preparando el
   * núcleo, por juego, para prepararlos todos al abrir la próxima vez en lugar de en mitad de la partida
   * (los parones)
   */
  guardarSombreadoresSiCambian(): Promise<void> {
    if (!this.conLista || this.cerrada || this.roto || !this.motor) return this.guardando
    const id = this.o.juego.id
    this.guardando = this.guardando
      .then(async () => {
        if (this.cerrada || this.roto) return
        const lista = await this.motor.sombreadoresSiCambian()
        if (!lista || this.roto) return
        await guardarSombreadores(id, lista.map((f) => ({ nombre: f.nombre, datos: f.datos.slice().buffer as ArrayBuffer })))
      })
      .catch((e) => registrar('aviso', 'No se pudo guardar la lista de sombreadores', (e as Error)?.message))
    return this.guardando
  }

  /**
   * El juego parece parado (v0.43.3): la imagen no cambia desde hace 15 segundos aunque se han pulsado
   * botones al menos 10 veces (v0.44.1; antes 8 y 6, y un juego de DS en un menú se dio por parado). Entonces no se guarda el punto donde se dejó: si se guardara, la próxima
   * vez se seguiría desde un juego parado. Se queda el anterior; la partida del juego se guarda igual.
   */
  get pareceParado(): boolean {
    return Date.now() - this.ultimoCambioImagen > MS_PARADO && this.toquesSinCambio >= TOQUES_PARADO
  }

  /** No se ha guardado el punto donde se dejó porque el juego parecía parado */
  autoDescartado = false

  private imagenCambiada(): void {
    this.ultimoCambioImagen = Date.now()
    this.msUltimoCambio = this.msJugados
    this.toquesSinCambio = 0
  }

  private ultimoCambioImagen = Date.now()
  /** Lo mismo, en tiempo de juego */
  private msUltimoCambio = 0
  private toquesSinCambio = 0

  guardarEstado(ranura: Ranura, jugando = false): Promise<boolean> {
    const guardado = this.guardarEstadoAhora(ranura, jugando)
    if (ranura !== 'auto') this.guardadoEnCurso = guardado.catch(() => false)
    return guardado
  }

  /** El último guardado que ha pedido el usuario: cargar y cerrar esperan a que esté escrito (v0.165.0) */
  private guardadoEnCurso: Promise<unknown> = Promise.resolve()

  /** Los puntos donde se dejó, por orden: uno hecho a ratos puede acabar después de otro más nuevo, y entonces no vale (v0.235.0) */
  private autoPedido = 0
  private autoEscrito = 0
  private escribiendoAuto: Promise<unknown> = Promise.resolve()

  /**
   * El punto donde se dejó, de uno en uno: uno comprimido a ratos puede llegar tarde, o repetirse por falta de sitio, y no puede
   * quedar encima de otro más nuevo (v0.235.0)
   */
  private escribirAuto(turno: number, estado: Omit<Estado, 'clave'>): Promise<boolean> {
    const escribir = async () => {
      if (turno < this.autoEscrito) return true
      await guardarEstado(estado)
      this.autoEscrito = turno
      return true
    }
    const r = this.escribiendoAuto.then(escribir)
    this.escribiendoAuto = r.catch(() => undefined)
    return r
  }

  private async guardarEstadoAhora(ranura: Ranura, jugando: boolean): Promise<boolean> {
    if (this.roto || this.cerrada || !this.motor) return false
    // PS Vita (v0.94.0): no se puede guardar el momento; solo la partida del juego
    if (SISTEMAS[this.o.juego.sistema].sinEstados) return false
    if (ranura === 'auto' && this.pareceParado) {
      if (!this.autoDescartado) {
        registrar('aviso', 'Punto donde se dejó sin guardar: el juego parecía parado', {
          sistema: this.o.juego.sistema,
          segundosSinCambio: Math.round((Date.now() - this.ultimoCambioImagen) / 1000),
          toques: this.toquesSinCambio,
        })
      }
      this.autoDescartado = true
      return false
    }
    // Al cerrar para reabrir con otra imagen, el estado que ya se tomó (v0.51.9). Si ya no está (pasado al
    // hilo de la sesión nueva), se pide al núcleo como siempre
    const turno = ranura === 'auto' ? ++this.autoPedido : 0
    const tomado = turno ? this.estadoTomado : null
    if (tomado?.byteLength) {
      const disco = this.discoPuesto
      return this.escribirAuto(turno, { id: this.o.juego.id, ranura, datos: tomado, fecha: Date.now(), ...(disco ? { disco } : {}) })
    }
    // PlayStation 2 (v0.165.0): el juego sigue mientras se comprime, así que la imagen se toma antes
    // El punto de control, también: paraba el juego unos 200 ms cada cinco minutos (v0.235.0)
    const pocoAPoco = A_RATOS.includes(this.o.juego.sistema) && (ranura !== 'auto' || jugando)
    const imagen = pocoAPoco && ranura !== 'auto' ? capturaDelLienzo(this.o.lienzo, this.altoMiniatura()) : undefined
    // A ratos, el disco es el de ahora: mientras se comprime, el juego o una carga pueden poner otro
    if (pocoAPoco) await this.mirarDisco()
    const discoAlPedirlo = this.discoPuesto
    const r = await this.motor.guardarEstado(pocoAPoco)
    if (!r || this.roto) return false
    // Nintendo 64: el motor no tiene la imagen (la dibuja el núcleo), se toma la que se ve. No en el
    // estado «auto», que no se enseña: al pasar a segundo plano, iOS da poco tiempo (v0.36.0)
    const captura = r.captura ?? (ranura === 'auto' ? undefined : await (imagen ?? capturaDelLienzo(this.o.lienzo, this.altoMiniatura())))
    const datos = buferDe(r.datos)
    // PlayStation con varios discos (v0.47.0): el disco puesto va con el estado
    if (!pocoAPoco) await this.mirarDisco()
    const disco = pocoAPoco ? discoAlPedirlo : this.discoPuesto
    const estado = { id: this.o.juego.id, ranura, datos, fecha: Date.now(), captura, ...(disco ? { disco } : {}) }
    return turno ? this.escribirAuto(turno, estado) : guardarEstado(estado).then(() => true)
  }

  /**
   * El estado del juego en este momento, sin guardarlo (v0.51.2): para reabrirlo con otra resolución o
   * dibujo y seguir en el mismo punto. Vale aunque el juego parezca parado.
   */
  async estadoActual(): Promise<ArrayBuffer | null> {
    if (this.roto || this.cerrada || this.cierre || !this.motor) return null
    const arranques = this.arranques
    const r = await this.motor.guardarEstado().catch(() => null)
    if (!r || this.roto) return null
    await this.mirarDisco()
    // Ha llegado tarde y el juego ya ha seguido (v0.220.0): guardado como el punto donde se dejó, lo llevaría atrás
    if (arranques !== this.arranques) return null
    // El cierre lo guarda como el punto donde se dejó, sin volver a pedirlo al núcleo (v0.51.9: eran dos
    // veces 16 MB en N64, y así es exactamente el mismo punto con que se reabre)
    this.estadoTomado = buferDe(r.datos)
    return this.estadoTomado
  }

  /**
   * El momento en que está el juego, sin guardarlo en la app (v0.125.0, «Enviar los estados de este juego»):
   * vale también, y sobre todo, con un juego que se ha quedado parado, del que no se guarda el punto donde
   * se dejó. Null si el núcleo ha fallado o la consola no guarda estados.
   */
  async momento(): Promise<Omit<Estado, 'clave'> | null> {
    if (this.roto || this.cerrada || this.cierre || !this.motor || SISTEMAS[this.o.juego.sistema].sinEstados) return null
    const r = await this.motor.guardarEstado().catch(() => null)
    if (!r || this.roto) return null
    await this.mirarDisco()
    const disco = this.discoPuesto
    const captura = r.captura ?? (await capturaDelLienzo(this.o.lienzo, this.altoMiniatura()))
    return { id: this.o.juego.id, ranura: 'auto', datos: buferDe(r.datos), fecha: Date.now(), captura, ...(disco ? { disco } : {}) }
  }

  /** Veces que el juego se ha puesto en marcha */
  private arranques = 0

  /** El estado tomado para reabrir con otra imagen, que guarda el cierre como «auto» (v0.51.9) */
  private estadoTomado: ArrayBuffer | null = null

  async cargarEstado(ranura: Ranura): Promise<boolean> {
    if (this.roto || this.cerrada || this.cierre || !this.motor) return false
    await this.guardadoEnCurso
    const estado = await leerEstado(this.o.juego.id, ranura)
    if (!estado) return false
    // El disco del estado se pone antes de cargarlo (v0.47.0); con «Deshacer», vuelve el de antes
    await this.mirarDisco()
    const d = this.o.juego.disco
    const lista = d ? listaDeDiscos(d) : []
    const antes = d?.actual ?? 0
    // Los de antes de juntar los discos, del disco que ya tenía el juego (v0.51.8)
    const fichero = d ? discoDelEstado(d, estado.disco) : undefined
    const delEstado = fichero ? lista.indexOf(fichero) : -1
    this.discoAntesDeCargar = undefined
    if (lista.length > 1 && delEstado >= 0 && delEstado !== antes) {
      if (await this.cambiarDisco(delEstado, true)) this.discoAntesDeCargar = antes
    }
    const r = await this.motor.cargarEstado(new Uint8Array(estado.datos)).catch((e) => this.fallar(e))
    if (!r) return false
    if (!r.ok && this.discoAntesDeCargar !== undefined) {
      await this.cambiarDisco(this.discoAntesDeCargar, true)
      this.discoAntesDeCargar = undefined
    }
    // El motor ya ha vuelto a como estaba (v0.43.0)
    if (!r.ok) registrar('aviso', 'El núcleo no ha aceptado el estado', { sistema: this.o.juego.sistema, ranura })
    else {
      this.imagenCambiada()
      registrar('info', 'Estado cargado', { sistema: this.o.juego.sistema, ranura, kb: Math.round(estado.datos.byteLength / 1024), ...(r.ms ? { msCopia: r.ms[0], msCargar: r.ms[1] } : {}) })
      // Lo que se mida hasta ahora va a su línea, y la siguiente sale a los 10 s
      if (this.medida.tiempo >= 5000) this.anotarRendimiento()
      this.medidaCorta = true
    }
    this.altavoz.vaciar()
    if (this.propio) this.motor.ritmo?.vaciarSonido()
    this.porHacer = 0
    this.mostrar(r.imagenes)
    return r.ok
  }

  /** Vuelve al momento de antes de la última carga de un estado. */
  async deshacerCarga(): Promise<boolean> {
    // El aviso con «Deshacer» puede seguir en pantalla después de salir del juego (v0.43.2)
    if (this.roto || this.cerrada || this.cierre || !this.motor) return false
    const antes = this.discoAntesDeCargar
    // En GameCube, el disco va antes que su estado, que trae lo que la unidad tenía a medias (v0.175.0)
    const primero = this.o.juego.sistema === 'gc'
    if (primero && antes !== undefined) await this.cambiarDisco(antes, true)
    const r = await this.motor.deshacerCarga()
    if (r.ok && !primero && antes !== undefined) await this.cambiarDisco(antes, true)
    this.discoAntesDeCargar = undefined
    this.altavoz.vaciar()
    if (this.propio) this.motor.ritmo?.vaciarSonido()
    this.porHacer = 0
    this.mostrar(r.imagenes)
    return r.ok
  }

  /** Lo último que se ha pedido adelantar, en ms, y la petición en marcha (v0.83.0) */
  private msAdelanto = 0
  private poniendoAdelanto: Promise<number> | null = null

  /**
   * Adelantar la imagen `ms` milisegundos para jugar en la tele (v0.83.0); 0, quitarlo. Devuelve los
   * fotogramas que quedan puestos. Si se cambia varias veces seguidas (el deslizador), solo vale la última.
   */
  ponerAdelanto(ms: number): Promise<number> {
    this.msAdelanto = admiteAdelanto(this.o.juego.sistema) ? Math.max(0, ms) : 0
    this.poniendoAdelanto ??= this.aplicarAdelanto().finally(() => (this.poniendoAdelanto = null))
    return this.poniendoAdelanto
  }

  /** PlayStation: la imagen en alta resolución salía negra (v0.107.0). Cada cosa, una vez por sesión */
  private avisarDibujo(que: 'sinPack' | 'fallido'): void {
    if (this.cerrada || this.roto || this.avisadoDibujo === que) return
    this.avisadoDibujo = que
    this.o.alAvisarDibujo?.(que)
  }
  private avisadoDibujo = ''

  /** El motor ha dejado de adelantar porque este juego no iba a su velocidad con los dos núcleos (v0.92.0) */
  private dejarDeAdelantar(): void {
    if (this.cerrada || this.roto) return
    registrar('aviso', 'Imagen sin adelantar: el juego no llegaba a su velocidad', { sistema: this.o.juego.sistema, ms: this.msAdelanto })
    this.o.alDejarDeAdelantar?.()
  }

  /**
   * Lo que hace falta para abrir el segundo núcleo (v0.92.0): la ROM y la BIOS, leídas otra vez (las del juego
   * se fueron con el hilo). La PlayStation no lo necesita: adelanta con una sola consola (v0.99.1)
   */
  private async materialAdelanto(): Promise<MaterialAdelanto | null> {
    const { juego } = this.o
    const [rom, sistema] = await Promise.all([romDeJuego(juego.id), juego.sistema === 'neogeo' ? ficherosNeoGeo(juego) : undefined])
    return rom ? { rom, sistema } : null
  }

  private async aplicarAdelanto(): Promise<number> {
    for (;;) {
      if (!this.motor || this.cerrada || this.roto || this.cierre) return 0
      const ms = this.msAdelanto
      const n = fotogramasDeAdelanto(ms, this.paso)
      try {
        const sinLimite = adelantoSinLimite()
        let r = await this.motor.ponerAdelanto(n, undefined, sinLimite)
        if (r.unaConsola) registrar('info', 'Imagen adelantada para la tele', { sistema: this.o.juego.sistema, ms, fotogramas: r.fotogramas, unaConsola: true, memMb: r.memMb })
        if (r.necesitaRom) {
          const material = await this.materialAdelanto()
          if (!material || this.cerrada || this.cierre) return 0
          const t0 = performance.now()
          r = await this.motor.ponerAdelanto(n, material, sinLimite)
          registrar('info', 'Imagen adelantada para la tele', { sistema: this.o.juego.sistema, ms, fotogramas: r.fotogramas, memMb: r.memMb, msAbrir: Math.round(performance.now() - t0) })
        }
        if (ms === this.msAdelanto) return r.fotogramas
      } catch (e) {
        if (this.cerrada || this.cierre) return 0
        registrar('aviso', 'No se pudo adelantar la imagen', { sistema: this.o.juego.sistema, mensaje: (e as Error)?.message })
        return 0
      }
    }
  }

  /** Cambia una opción del núcleo con el juego en marcha. */
  opcion(clave: string, valor: string): void {
    void this.motor?.opcion(clave, valor).catch((e) => registrar('aviso', 'No se pudo cambiar una opción del núcleo', (e as Error)?.message))
  }

  /** El alto de la miniatura de un estado (`capturaDelLienzo`) */
  private altoMiniatura(): number {
    const s = this.o.juego.sistema
    if (!conMejora(s) || ((s === 'n64' || s === 'psp') && this.o.lienzo.width <= 640)) return 0
    return s === 'psp' ? 363 : 480
  }

  /** Cómo se está dibujando la imagen de verdad (v0.129.0), según el núcleo; null si no lo dice */
  async imagenReal(): Promise<ImagenReal | null> {
    return (await this.motor?.imagenReal().catch(() => null)) ?? null
  }

  reiniciar(): void {
    this.porHacer = 0
    this.motor
      .reiniciar()
      // Los trucos siguen puestos después de reiniciar (algún núcleo los quita)
      .then(() => (this.codigosTrucos.length ? this.motor.ponerTrucos(this.codigosTrucos) : 0))
      .catch((e) => this.fallar(e))
    this.altavoz.vaciar()
    if (this.propio) this.motor.ritmo?.vaciarSonido()
  }

  /** Error dentro del núcleo: se para, se anota y no se vuelve a guardar nada de esta sesión. */
  private fallar(e: unknown): void {
    if (this.roto || this.cerrada) return
    this.roto = true
    this.corriendo = false
    this.pararBucle()
    if (this.propio) this.motor?.ritmo?.parar()
    clearInterval(this.temporizadorGuardado)
    this.altavoz.pausar()
    const mensaje = (e as Error)?.message ?? String(e)
    // Si falla en los primeros segundos después de seguir donde se dejó, la próxima vez se abre sin ese
    // punto (v0.43.0): si el fallo viene de él, se repetiría cada vez. Solo entonces (v0.51.8): un fallo
    // posterior, o al reabrir con otra imagen, no tiene que ver con el punto, y saltárselo hacía que el
    // siguiente cierre lo pisara con lo jugado desde la partida guardada
    if (this.cargaAutoPendiente && this.o.reanudar) marcarCargaAuto(this.o.juego.id)
    registrar('error', 'El emulador ha fallado; no se guarda nada después del fallo', { sistema: this.o.juego.sistema, hilo: this.enHilo, mensaje })
    this.o.alFallar?.(mensaje)
  }

  get fallida(): boolean {
    return this.roto
  }

  /**
   * Mando de seis botones de Mega Drive en marcha (v0.52.2). Sin él, el núcleo elige según el cartucho
   * (seis botones si la cabecera dice que lo admite, tres si no).
   */
  async ponerSeisBotones(activo: boolean): Promise<void> {
    if (!this.motor || this.cerrada || activo === this.seisBotones || !admiteSeis(this.o.juego.sistema)) return
    this.seisBotones = activo
    await this.motor.ponerMando(activo ? MANDO_SEIS : MANDO_NORMAL)
    registrar('info', 'Mando de seis botones', { activo })
  }

  /** Activa o quita las palancas de PlayStation en marcha (v0.38.0): el mando pasa a DualShock o vuelve al normal. */
  async ponerPalancasPsx(activas: boolean): Promise<void> {
    if (!this.motor || this.cerrada || activas === this.palancasPsx) return
    this.palancasPsx = activas
    this.palancaTactil = [
      [0, 0],
      [0, 0],
    ]
    await this.motor.ponerMando(activas ? MANDO_DUALSHOCK : MANDO_NORMAL)
    this.enviarEntrada()
    registrar('info', 'Palancas de PlayStation', { activas })
  }

  /** Los trucos puestos, para volver a ponerlos al reiniciar (v0.48.0) */
  private codigosTrucos: string[] = []

  /**
   * Trucos (v0.48.0): manda al núcleo los activos (la lista se vacía y se pone entera). Devuelve los
   * que no caben en esta consola, que no se ponen.
   */
  async ponerTrucos(trucos: Truco[]): Promise<{ puestos: number; fuera: Truco[] }> {
    if (!this.motor || this.cerrada || this.roto) return { puestos: 0, fuera: [] }
    const { codigos, fuera } = envios(trucos, this.o.juego.sistema)
    const puestos = await this.motor.ponerTrucos(codigos)
    this.codigosTrucos = codigos
    registrar('info', 'Trucos puestos', { sistema: this.o.juego.sistema, activos: trucos.filter((t) => t.activo).length, envios: codigos.length, aceptados: puestos, fuera: fuera.length })
    return { puestos, fuera }
  }

  /** El disco que había antes de cargar un estado de otro disco, para «Deshacer» (v0.47.0) */
  private discoAntesDeCargar: number | undefined

  /** El fichero del disco puesto, con varios discos (PlayStation, v0.47.0) */
  private get discoPuesto(): string | undefined {
    const d = this.o.juego.disco
    if (!d) return undefined
    const lista = listaDeDiscos(d)
    return lista.length > 1 ? lista[d.actual ?? 0] : undefined
  }

  /** El número del disco de un estado («Disco 2»), si el juego tiene varios (v0.47.0) */
  numeroDelDisco(fichero?: string): number | null {
    const d = this.o.juego.disco
    if (!d) return null
    const lista = listaDeDiscos(d)
    const del = discoDelEstado(d, fichero)
    const i = del ? lista.indexOf(del) : -1
    return lista.length > 1 && i >= 0 ? i + 1 : null
  }

  /** Código del disco (PlayStation, v0.51.0): la versión exacta del juego, para sus trucos */
  async sumaDisco(): Promise<string> {
    if (!this.motor || this.cerrada || this.roto) return ''
    return this.motor.sumaDisco().catch(() => '')
  }

  async idDisco(): Promise<string> {
    if (!this.motor || this.cerrada) return ''
    return this.motor.idDisco().catch(() => '')
  }

  /** Discos del juego (PlayStation, v0.38.0): cuántos y cuál está puesto */
  async discos(): Promise<{ total: number; actual: number }> {
    if (!this.motor || this.cerrada) return { total: 0, actual: 0 }
    await this.mirarDisco()
    return this.motor.discos()
  }

  /**
   * GameCube (v0.175.0): Dolphin pone el otro disco cuando el juego lo pide, y arranca siempre con el primero. Se apunta el
   * que está puesto antes de guardar o de cargar un estado
   */
  private async mirarDisco(): Promise<void> {
    const d = this.o.juego.disco
    if (this.o.juego.sistema !== 'gc' || !d || !this.motor || listaDeDiscos(d).length < 2) return
    const { total, actual } = await this.motor.discos().catch(() => ({ total: 0, actual: 0 }))
    if (total < 2 || actual === (d.actual ?? 0)) return
    await this.apuntarDisco(actual)
    registrar('info', 'Disco puesto por el juego', { disco: actual + 1 })
  }

  /**
   * Cambia de disco, cuando el juego lo pide. Se recuerda en el juego: al volver a abrirlo (también
   * para seguir donde se dejó) se pone ese disco antes de arrancar.
   */
  async cambiarDisco(indice: number, ya = false): Promise<boolean> {
    if (!this.motor || this.cerrada || this.roto) return false
    const ok = await this.motor.cambiarDisco(indice, ya)
    if (ok) await this.apuntarDisco(indice)
    registrar(ok ? 'info' : 'aviso', ok ? 'Disco cambiado' : 'No se pudo cambiar de disco', { disco: indice + 1 })
    return ok
  }

  private async apuntarDisco(indice: number): Promise<void> {
    const disco = this.o.juego.disco
    if (disco) {
      this.o.juego = { ...this.o.juego, disco: { ...disco, actual: indice } }
      // Sobre la ficha de ahora (v0.43.2): la de esta sesión se leyó antes de apuntar «jugado hoy», y
      // guardarla tal cual deshacía la última vez jugado y el paso de «pendiente» a «jugando»
      const ficha = await modificarJuego(this.o.juego.id, (j) => (j.disco ? { ...j, disco: { ...j.disco, actual: indice } } : j))
      if (!ficha?.disco) await anotarDiscoPrestado(this.o.juego.id, indice)
    }
  }

  /** Al pasar a segundo plano: partida y estado «auto» al iPhone. */
  async guardarTodo(): Promise<void> {
    if (this.cerrada) return
    await Promise.all([this.guardarPartidaSiCambia(), this.guardarSombreadoresSiCambian(), this.guardarEstado('auto').catch(() => false), this.guardadoEnCurso, this.guardarTiempo()])
  }

  cerrar(): Promise<void> {
    if (!this.cierre) {
      this.cierre = this.cerrarAhora()
      cierreEnCurso = this.cierre.catch(() => undefined)
    }
    return this.cierre
  }

  /** El cierre, una sola vez aunque se pida varias */
  private cierre: Promise<void> | null = null

  private async cerrarAhora(): Promise<void> {
    if (this.cerrada) return
    this.pausar()
    // Lo que quede de la última medida, si es una partida corta
    if (this.medida.tiempo >= 5000) this.anotarRendimiento()
    // Con el núcleo colgado, lo que se le pide no llega nunca (v0.220.0): el hilo se quedaba vivo con toda su memoria, y el juego
    // siguiente lo reutilizaba o se abría con dos consolas a la vez
    const desechar = setTimeout(() => this.motor?.desechar?.(), MS_CIERRE_LENTO)
    const guardado = await Promise.race([this.guardarTodo().then(() => true), new Promise<false>((r) => setTimeout(() => r(false), MS_CIERRE_MAXIMO))])
    clearTimeout(desechar)
    // Última oportunidad de una partida que no se ha podido escribir (v0.94.1)
    for (let i = 0; guardado && i < 3 && this.sinEscribir; i++) {
      await new Promise((r) => setTimeout(r, 400))
      await this.guardarPartidaSiCambia()
    }
    if (this.sinEscribir) this.o.alFallarPartida?.()
    if (this.cargaAutoPendiente && !this.roto) marcarCargaAuto(null)
    this.cerrada = true
    clearInterval(this.temporizadorGuardado)
    this.historial.cerrar()
    if (this.canalSonido !== null) this.altavoz.soltarCanalHilo(this.canalSonido)
    if (!guardado && this.motor?.terminar) this.motor.terminar()
    else await this.motor?.descargar().catch(() => undefined)
  }
}
