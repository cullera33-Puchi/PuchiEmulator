/**
 * PlayStation 2 (v0.59.0, en pruebas): Play! en el motor de la app. Play! no es un núcleo de libretro y
 * no pasa por el puente (nucleos/puente.c): su envoltorio propio es nucleos/ps2/main.cpp, con funciones
 * `ps2_*`. Este adaptador le da al motor lo mismo que `Nucleo` (ver `NucleoMotor`).
 *
 * - La GS dibuja con WebGL 2 en su propio lienzo (como la Nintendo 64): el motor se lleva la imagen con
 *   transferToImageBitmap, solo cuando Play! ha dibujado una nueva (`ps2_presentadas`).
 * - El disco se lee por su ruta desde los ficheros de la app (OPFS) con FileReaderSync: solo en el hilo
 *   del motor.
 * - La partida son las tarjetas de memoria, que Play! guarda como carpetas (mc0 y mc1, en su carpeta de
 *   siempre, `ps2_carpeta_tarjetas`): se empaquetan en un solo bloque de bytes (`empaquetarTarjeta`) para
 *   guardarlas como la partida del juego.
 * - Los estados los escribe y lee Play! en su sistema de ficheros.
 */
import { type LectorDisco } from './lectorDisco'
import { decimalesEnteros } from './decimalesPs2'
import { PasoImagenes, seAdapta } from './pasoImagenes'
import type { NombreNucleo } from '../lib/sistemas'
import { leerMejora, OPCION_MEJORA } from '../lib/mejora'
import { cuartosPs2, OPCION_RESOLUCION_PS2 } from '../lib/resolucion'
import type { FicheroSombreadores, ImagenReal, NucleoMotor } from './nucleo'
import { prepararNucleo } from './nucleo'
import { nombreDeHilo } from './candado'
import { formatosQueLee, TexturasBuzon, type ModuloConBuzon, type PackPorNombre } from './texturasBuzon'
import { desempaquetarTarjeta, empaquetarTarjeta, entradasDeCarpeta, firmaDeCarpeta, TarjetaVacia, type EntradaTarjeta } from './tarjetaCarpeta'

export { desempaquetarTarjeta, empaquetarTarjeta }

interface SistemaFicheros {
  mkdirTree(ruta: string): void
  writeFile(ruta: string, datos: Uint8Array): void
  readFile(ruta: string): Uint8Array
  readdir(ruta: string): string[]
  unlink(ruta: string): void
  analyzePath(ruta: string): { exists: boolean }
  stat(ruta: string): { mode: number; size?: number; mtime?: Date | number }
  isDir(modo: number): boolean
}

interface ModuloPlay {
  HEAPU8: Uint8Array
  _malloc(n: number): number
  _free(p: number): void
  ccall(nombre: string, devuelve: 'number', tipos: string[], argumentos: (number | string)[]): number
  UTF8ToString(p: number): string
  specialHTMLTargets: Record<string, unknown>
  FS: SistemaFicheros
  /** `lector` (v0.133.0): la memoria del hilo que lee por adelantado y dónde empieza cada fichero */
  puchiDiscos(discos: Record<string, File>, lector?: { memoria: SharedArrayBuffer; bases: Record<string, number> }): void
  _ps2_iniciar(ancho: number, alto: number): number
  /** Con dos hilos, maxMs es lo que espera como mucho a que el procesador termine el fotograma */
  _ps2_fotograma(maxMs: number, adelantar: number): number
  _ps2_reiniciar(): number
  /** Lo aprendido del código del juego (v0.115.0): ponerlo antes de arrancar; 0, dónde está; 1, cuántos bytes */
  _ps2_aprende?(datos: number, bytes: number): void
  /** Los sombreadores de la vez anterior y los usados (v0.147.0) */
  _ps2_sombreadores?(datos: number, cuantos: number): number
  _ps2_sombreadores_usados?(cual: number): number
  _ps2_aprendido?(cual: number): number
  _ps2_mando(mascara: number, lx: number, ly: number, rx: number, ry: number): void
  /** Lo apretados que van ✕ y □ (v0.131.0), de 1 a 255; 0, el botón normal, del todo */
  _ps2_presion?(equis: number, cuadrado: number): void
  _ps2_trucos?(texto: number): void
  _ps2_suma?(): number
  /** El programa del disco, como «SCES_517.19;1» */
  _ps2_ejecutable?(): number
  _ps2_audio_copiar(destino: number, max: number): number
  _ps2_ejecutados(): number
  /** Lotes de código (v0.62.0): 0, lotes hechos; 1, bloques en lotes; 2, microsegundos que han costado */
  _ps2_lotes?(cual: number): number
  /** Microsegundos de cada parte del fotograma (v0.62.1): 0, código del EE; 1, resto del EE; 2, IOP; 3, sonido */
  _ps2_partes?(cual: number): number
  _ps2_caliente?(cual: number): number
  /** El bloque del IOP que más se repite (v0.65.0), como _ps2_caliente */
  _ps2_caliente_iop?(cual: number): number
  /**
   * VU1 e IOP (v0.65.0), en total desde que arranca: 0, bloques de la VU1; 1, bloques del IOP; 2, ciclos de la
   * VU1; 3, microprogramas; 4, microsegundos en XGKICK; 5, bloques de la VU1 traducidos; 6, 1 si va sin banderas
   */
  _ps2_vu1_iop?(cual: number): number
  /** Traductor propio del procesador principal (v0.96.0), desde el arranque: ver nucleos/ps2/main.cpp */
  _ps2_traductor?(cual: number): number
  _ps2_llamadas?(cual: number): number
  _ps2_frecuencia(): number
  _ps2_hz(): number
  _ps2_presentadas(): number
  _ps2_estado_resultado(): number
  _ps2_estado_memoria(que: number, n: number): number
  _ps2_error(): number
  _ps2_carpeta_tarjetas(): number
  _ps2_ms_gs(): number
  // Lo que tardan las órdenes de WebGL de cada lote, sumado (v0.152.0; lo pone puchi_gs_lote)
  puchiMsGl?: number
  _ps2_dibujos(): number
  _ps2_ciclos(cual: number): number
  _ps2_ms_vu1(): number
  _ps2_disco_kb(): number
  _ps2_ajuste(clave: number, valor: number): void
  /** Bloques de código traducidos y microsegundos que han costado, desde el arranque (v0.60.0) */
  _ps2_bloques(): number
  _ps2_us_bloques(): number
  /** Solo con dos hilos (v0.60.0) */
  _ps2_esperar_arranque?(maxMs: number): number
  _ps2_esperar_estado?(maxMs: number): number
  /** Que el hilo del procesador termine (v0.204.0): 1 si ha terminado */
  _ps2_salir?(maxMs: number): number
  _ps2_ms_procesador?(): number
  _ps2_pasos?(cual: number): number
  /** Capturar fotograma (v0.61.0): pedir el volcado de la GS; 0 mientras se hace, 1 escrito en /volcado.zip, 2 fallo */
  _ps2_capturar?(): number
  _ps2_captura_lista?(): number
  /** Con dos hilos (v0.60.0): espera a que el procesador acabe el fotograma que lleve a medias. 1 si está quieto */
  _ps2_esperar_quieto?(maxMs: number): number
  /**
   * Lo dibujado usado como textura (v0.60.0), desde el arranque: 0, texturas en páginas dibujadas; 1, copias
   * a la memoria; 2, µs de esas copias; 3 y 4 (v0.60.1), de esas texturas, las del mismo formato que lo
   * dibujado y las de otro; 5, la última vista (formatos y anchos de la textura y del framebuffer)
   */
  _ps2_dibujado?(cual: number): number
  _ps2_avisos?(cual: number): number
}

/** Un fotograma que tarda más que esto se cuenta como parón (dos fotogramas de 60 Hz) */
const MS_PARON = 33
/** Donde Play! deja el volcado de «Capturar fotograma» (v0.61.0) */
const RUTA_VOLCADO = '/volcado.zip'
/**
 * Copiar lo dibujado a la memoria (v0.60.0; desde la v0.60.1, según el ritmo): se apaga si por su culpa el
 * juego no llega a su velocidad. En una tanda de VENTANA_DIBUJADO fotogramas (unos 2 s), es «lenta» si los
 * fotogramas tardan de media más del 95 % de lo que da la consola (20 ms a 50 Hz), sin la copia no lo
 * harían y la copia cuesta al menos MINIMO_MS_DIBUJADO. Con dos hilos el dibujo va a la vez que el
 * procesador, así que la copia cuenta entera aunque en parte no frene: es prudente
 */
const MINIMO_MS_DIBUJADO = 1
const VENTANA_DIBUJADO = 120
/** Tandas lentas seguidas para apagarla: un pico suelto (gráficos de una zona nueva) no cuenta */
const VENTANAS_LENTAS = 3
/** Lo que no se mira al abrir el juego (la carga, con el código y los gráficos nuevos): unos 10 s */
const SEGUNDOS_SIN_VIGILAR = 10

/**
 * Medidas para el registro (v0.59.3): qué hace Play! en los fotogramas que tardan. Cada bloque de código
 * del juego que Play! traduce es un módulo de WebAssembly nuevo, y cada efecto gráfico nuevo, un programa
 * de WebGL que hay que preparar; los dos pueden tardar y salen al llegar a una zona nueva del juego.
 */
interface CuentasPlay {
  fotogramas: number
  ms: number
  programas: number
  msProgramas: number
  discoKb: number
  paronCodigo: number
  paronGraficos: number
  paronDisco: number
  paronOtros: number
  msParonMax: number
  /** Ciclos del EE, en total y en espera. Se suman en cada fotograma: en el núcleo son de 32 bits y a 295 MHz se dan la vuelta en 15 s */
  ee: number
  eeLibre: number
  /** Veces que el núcleo ha dado sonido y cuántos valores (v0.61.0): Play! lo da por bloques */
  entregasSonido: number
  valoresSonido: number
}

const cuentasVacias = (): CuentasPlay => ({
  fotogramas: 0,
  ms: 0,
  programas: 0,
  msProgramas: 0,
  discoKb: 0,
  paronCodigo: 0,
  paronGraficos: 0,
  paronDisco: 0,
  paronOtros: 0,
  msParonMax: 0,
  ee: 0,
  eeLibre: 0,
  entregasSonido: 0,
  valoresSonido: 0,
})

const redondeo = (x: number, decimales = 1) => Math.round(x * 10 ** decimales) / 10 ** decimales

/**
 * Dos hilos (v0.60.0): hace falta memoria compartida entre hilos, que el navegador solo da con la página
 * aislada (cabeceras COOP y COEP, que pone el service worker de la app)
 */
export function puedeDosHilos(): boolean {
  return typeof SharedArrayBuffer !== 'undefined' && (globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated === true
}

/** Lienzo donde dibuja la GS: 640 x 480, y Play! encaja dentro la imagen de la consola */
const ANCHO = 640
/** La lista de sombreadores de cada juego (v0.147.0): cuántos se guardan y cuánto se les espera al abrir */
const LISTA_SOMBREADORES = 'ps2-sombreadores'
const MAX_SOMBREADORES = 256
const MS_SOMBREADORES = 3000
/** Los usados en esta sesión y, detrás, los de antes que no han salido: 8 bytes cada uno, con la versión delante */
export function juntarSombreadores(usados: Uint8Array, previos: Uint8Array, version: number): Uint8Array {
  const vistos = new Set<string>(), sale: Uint8Array[] = []
  for (const lista of [usados, previos])
    for (let i = 0; i + 8 <= lista.length && sale.length < MAX_SOMBREADORES; i += 8) {
      const uno = lista.subarray(i, i + 8), clave = uno.join()
      if (vistos.has(clave)) continue
      vistos.add(clave)
      sale.push(uno)
    }
  const datos = new Uint8Array(8 + sale.length * 8)
  new DataView(datos.buffer).setUint32(0, version, true)
  sale.forEach((uno, i) => datos.set(uno, 8 + i * 8))
  return datos
}
const ALTO = 480
/** Valores de sonido (estéreo intercalado) que se recogen como mucho por fotograma */
const MAX_SONIDO = 96_000
/** Lo que se espera a que el procesador termine al cerrar el juego: acaba el fotograma que tenga a medias */
const MS_SALIR = 1500
/** Lo que mide cada trozo de un estado en la memoria del núcleo (SalidaEstado en main.cpp) */
const TROZO_ESTADO = 1 << 20
/** Las dos tarjetas, dentro de la carpeta de Play! */
const TARJETAS = ['mc0', 'mc1']

/**
 * Botones de la app (bits de libretro, ver `BOTON` en botones.ts) a los de Play! (`PS2::CControllerInfo`:
 * del bit 4, arriba, al 19, R3). En la app, X es triángulo, A círculo, B equis e Y cuadrado.
 */
const A_PS2: [number, number][] = [
  [0, 13], // B: equis
  [1, 10], // Y: cuadrado
  [2, 8], // Select
  [3, 9], // Start
  [4, 4], // arriba
  [5, 5], // abajo
  [6, 6], // izquierda
  [7, 7], // derecha
  [8, 12], // A: círculo
  [9, 11], // X: triángulo
  [10, 14], // L: L1
  [11, 17], // R: R1
  [12, 15], // L2
  [13, 18], // R2
  [14, 16], // L3
  [15, 19], // R3
]

export function aPs2(mascara: number): number {
  let m = 0
  for (const [libretro, ps2] of A_PS2) if (mascara & (1 << libretro)) m |= 1 << ps2
  return m
}

/** Eje de la app (de -1 a 1; hacia abajo y a la derecha, positivo) al de la consola (de 0 a 255) */
export function ejePs2(v: number): number {
  return Math.max(0, Math.min(255, Math.round(128 + v * 127)))
}

/** Lo que cuentan `ps2_dibujado` 36 a 43, en ese orden */
const TRUCOS_GS = ['barajas', 'alfaCambios', 'puntosMemoria', 'paletasDibujadas', 'columnas', 'rellenos', 'curvas', 'pasosZ', 'mitades', 'columnasPasadas', 'conNiveles', 'mediasLineas', 'cuentasAlfa', 'tiras', 'tandasJuntas', 'paletasSitio', 'sinMirar', 'sinBuscar', 'nivelesJuego', 'verticesSaltados', 'nivelesDibujados', 'parejas', 'subidasDirectas', 'zonasLetra'] as const
/** Los últimos (v0.138.0, v0.145.0, v0.150.0, v0.152.0, v0.155.0, v0.156.0, v0.162.0 y v0.170.0: de 66 a 75) no van seguidos de los demás en ps2_dibujado */
const cualTruco = (i: number) => (i < 8 ? 36 + i : i < 12 ? 52 + i : 54 + i)

const EQUIS = 1 << 13
const CUADRADO = 1 << 10

/**
 * Gatillos como acelerador y freno (v0.131.0): lo apretado que va un gatillo (de 0 a 1), como la presión de un botón del
 * DualShock 2 (de 1 a 255; 0, suelto). Con un poco de margen al principio, para que tener el dedo apoyado no acelere, y
 * al final, para llegar siempre al tope
 */
export function presionPs2(v: number, tope = 255): number {
  const k = (v - MARGEN_GATILLO) / (0.95 - MARGEN_GATILLO)
  return k <= 0 ? 0 : Math.max(1, Math.round(Math.min(1, k) * tope))
}
const MARGEN_GATILLO = 0.06

/**
 * La presión con la que un juego ya va a fondo, si no es 255. Gran Turismo 4 (medido con su indicador del acelerador): 4 es
 * un 15 %, 16 un 43 %, 32 un 75 % y 48 el tope. Con toda la escala, el gatillo iría a fondo en la quinta parte del recorrido
 */
const GT4 = /^(SCES51719|SCUS(97328|97436|97563|90682)|SCPS(17001|19252)|SCAJ(30006|30007|30008)|SCKA(30001|30004))$/
const TOPES: [RegExp, number][] = [[GT4, 48]]
const codigoDe = (ejecutable: string) => ejecutable.toUpperCase().replace(/;.*$/, '').replace(/[^A-Z0-9]/g, '')
export function topePresion(ejecutable: string): number {
  return TOPES.find(([r]) => r.test(codigoDe(ejecutable)))?.[1] ?? 255
}

/**
 * El volante de los juegos que no hacen nada en la primera parte de la palanca (v0.133.0), con cuánto (de 0 a 127).
 * Gran Turismo 4, medido con el ángulo que guarda: nada entre 90 y 165, y desde ahí, en línea recta hasta el final; de la
 * palanca del mando se perdía casi un tercio. Con esto gira desde el principio, con el mismo giro máximo; la curva deja
 * los giros fuertes casi como estaban y más recorrido para los finos.
 */
const VOLANTES: [RegExp, number][] = [[GT4, 37.5]]
export function volantePs2(ejecutable: string): number {
  return VOLANTES.find(([r]) => r.test(codigoDe(ejecutable)))?.[1] ?? 0
}
/** El código del disco sin adornos, como «SLUS00001» por «SLUS_000.01;1»; vacío si el programa se llama de otra forma */
export const seriePs2 = (ejecutable: string): string => /^[A-Z]{4}\d{5}$/.exec(codigoDe(ejecutable))?.[0] ?? ''

const CURVA_VOLANTE = 1.3
export function ejeVolante(v: number, muerta: number): number {
  if (!muerta || !v) return ejePs2(v)
  const f = Math.pow(Math.min(1, Math.abs(v)), CURVA_VOLANTE)
  return Math.max(0, Math.min(255, Math.round(127.5 + Math.sign(v) * (muerta + f * (127.5 - muerta)))))
}

export class NucleoPlay implements NucleoMotor {
  readonly nombre: NombreNucleo
  /**
   * Hilos de Play! (v0.60.0): 1, todo en el del motor; 2, el procesador de la consola en un hilo de
   * Emscripten y la GS en el del motor, a la vez (núcleo play2h, con la app aislada)
   */
  readonly hilos: 1 | 2
  readonly lienzoGL: OffscreenCanvas
  private readonly m: ModuloPlay
  private readonly sonidoPtr: number
  private mascara = 0
  private ejes: [number, number, number, number] = [128, 128, 128, 128]
  private hz = 60
  private frecuencia = 44_100
  private contextoPerdido = false
  /**
   * Carpeta de Play! con las tarjetas de memoria (mc0 y mc1). Play! la da al crear la consola, al arrancar
   * el disco (v0.59.5: hasta entonces se pedía antes, llegaba vacía y las partidas guardadas dentro del
   * juego no pasaban a la app)
   */
  private carpeta = ''
  /** Si el juego tenía partida al abrirlo: entonces una tarjeta sin datos también se guarda */
  private conPartida = false
  private readonly vacia = new TarjetaVacia()
  /** Medidas para el registro (v0.59.3) */
  private cuentas = cuentasVacias()
  private vu1Antes = 0
  private bloquesAntes = 0
  private usBloquesAntes = 0
  private ejecutadosAntes = 0
  private entradasLoteAntes = 0
  private lotesAntes = 0
  private partesAntes = [0, 0, 0, 0, 0, 0, 0]
  private vu1IopAntes = [0, 0, 0, 0, 0, 0]
  private descargasAntes = 0
  private profundidadesAntes = 0
  private profundidadesLeidasAntes = 0
  private alfaDestinoAntes = 0
  private desplazadasAntes = 0
  private copiasPropiasAntes = 0
  private ventanasAntes = 0
  private deMasAntes = 0
  private ventanasUsadasAntes = 0
  private repasosAntes = 0
  private crecidasAntes = 0
  /**
   * Trucos de memoria de los juegos hechos en la tarjeta gráfica (v0.131.0): bytes cambiados de sitio, cambios del alfa a tal
   * cual, puntos escritos en la memoria, paletas dibujadas, columnas de otra imagen, imágenes borradas con la profundidad,
   * curvas de color y profundidades copiadas
   */
  private trucosAntes = TRUCOS_GS.map(() => 0)
  private borradasAntes = 0
  private usLotesAntes = 0
  private lotesIopAntes = 0
  private usLotesIopAntes = 0
  /** El traductor propio (v0.96.0) y sus cuentas en la última medida */
  private traductor = false
  private traductorAntes: number[] = []
  /** El traductor propio de la VU1 (v0.97.0) y sus cuentas en la última medida */
  private traductorVu = false
  private traductorVuAntes: number[] = []
  /**
   * Copiar lo dibujado a la memoria (v0.60.0): lo que cuesta y lo que tarda cada fotograma, para apagarlo
   * si por su culpa el juego no llega a su velocidad (ver VENTANA_DIBUJADO)
   */
  private dibujadoActivo = false
  private dibujadoApagado = false
  private ventanasLentas = 0
  private usDibujadoVentana = 0
  private msVentana = 0
  private fotogramasVentana = 0
  private fotogramasVigilados = 0
  private usDibujadoAntes = 0
  private texDibujadasAntes = 0
  private lecturasAntes = 0
  private usLecturasMedida = 0
  private dibMismoAntes = 0
  private dibOtroAntes = 0

  private constructor(m: ModuloPlay, lienzo: OffscreenCanvas, hilos: 1 | 2) {
    this.m = m
    this.hilos = hilos
    this.nombre = hilos === 2 ? 'play2h' : 'play'
    this.lienzoGL = lienzo
    this.sonidoPtr = m._malloc(MAX_SONIDO * 2)
    if (!this.sonidoPtr) throw new Error('No hay memoria para abrir el juego.')
    lienzo.addEventListener('webglcontextlost', this.alPerderContexto)
    this.contarCodigoYGraficos()
  }

  /** Cuentas del dibujo en lotes en la última medida (v0.98.0) */
  private lotesGlAntes = [0, 0, 0, 0, 0, 0, 0, 0]
  private avisosAntes = [0, 0]
  /** Texturas que el juego ha vuelto a subir en la última medida (v0.114.0): iguales, vistas y nuevas */
  private texturasAntes = [0, 0, 0]

  /**
   * Cuenta los programas de WebGL que prepara Play!, con lo que tardan (en el propio contexto de la GS). Los
   * bloques de código traducidos los cuenta el núcleo (v0.60.0: con dos hilos se traducen en el otro hilo;
   * hasta entonces se envolvía WebAssembly.Module en el hilo del motor).
   */
  private contarCodigoYGraficos(): void {
    const gl = this.lienzoGL.getContext('webgl2') as WebGL2RenderingContext | null
    if (!gl) return
    // En el propio contexto: se va con él al descargar el juego
    const link = gl.linkProgram
    const compilar = gl.compileShader
    gl.linkProgram = (programa: WebGLProgram) => {
      const t = performance.now()
      link.call(gl, programa)
      const c = this.cuentas
      c.msProgramas += performance.now() - t
      c.programas++
    }
    gl.compileShader = (sombreador: WebGLShader) => {
      const t = performance.now()
      compilar.call(gl, sombreador)
      this.cuentas.msProgramas += performance.now() - t
    }
  }

  /**
   * El traductor propio (v0.96.0): qué parte del código va traducida, lo que se traduce de nuevo (y lo que
   * cuesta) y lo que queda en el intérprete.
   */
  private medidaTraductor(f: number): Record<string, number> {
    const l = this.m._ps2_traductor
    if (!this.traductor || !l) return {}
    const ahora = Array.from({ length: 22 }, (_, i) => l(i < 12 ? i : 9 + i))
    // Al reiniciar la consola, las cuentas empiezan de cero
    const antes = ahora[8] >= (this.traductorAntes[8] ?? 0) ? this.traductorAntes : []
    const d = (i: number) => ahora[i] - (antes[i] ?? 0)
    this.traductorAntes = ahora
    const total = d(7) + d(8)
    return {
      trPct: total ? redondeo((100 * d(8)) / total) : 0,
      trNuevas: d(0),
      trModulos: d(12),
      // Lo que ya se sabía de otra vez (v0.115.0): bloques reconocidos y regiones hechas al cargar un estado
      trSabidos: ahora[13],
      trAdelantadas: ahora[14],
      trMs: Math.round(d(5)),
      trMsModulos: Math.round(d(6)),
      trRegiones: ahora[1],
      trQuitadas: d(2),
      // De las quitadas, las que han vuelto tal cual (v0.133.0), y las veces que a Safari no le quedaba sitio para más código
      trVueltas: d(17),
      // y, de esas, las que ni soltando lo viejo lo ha habido (v0.230.0)
      ...(ahora[18] ? { trSinSitio: ahora[18], trSigueSinSitio: l(35) } : {}),
      // Veces que ha salido del código traducido por un acceso a memoria fuera de lo normal, y regiones rehechas (v0.135.0)
      trSalidas: d(19),
      trRehechas: d(20),
      // Bucles de copia y relleno de memoria del juego que se hacen de 16 en 16 bytes o más (v0.136.0)
      trCopias: ahora[21],
      trKb: Math.round(ahora[4]),
      trInterpretadas: Math.round(d(7) / f),
      trEntradas: Math.round(d(9) / f),
      trDePlay: Math.round(d(10) / f),
      // Porciones del procesador hechas sin salir del código traducido (v0.116.0)
      trPorciones: Math.round(d(15) / f),
    }
  }

  /**
   * El traductor propio de la VU1 (v0.97.0): microprogramas traducidos y lo que cuesta, los que hace por fotograma
   * y los que se quedan en Play!, y las salidas a destinos de saltos por registro que aún no conocía.
   */
  private medidaTraductorVu(f: number): Record<string, number> {
    const l = this.m._ps2_traductor
    if (!this.traductorVu || !l) return {}
    const ahora = Array.from({ length: 7 }, (_, i) => l(12 + i))
    ahora.push(l(31), l(34))
    const d = (i: number) => ahora[i] - (this.traductorVuAntes[i] ?? 0)
    const medida = {
      vuNuevos: d(0),
      vuMs: Math.round(d(4)),
      vuKb: Math.round(ahora[3]),
      vuPropios: Math.round(d(1) / f),
      vuDePlay: Math.round(d(2) / f),
      // De la VU0, la del procesador principal (v0.148.0)
      vu0Propios: Math.round(d(7) / f),
      vuSaltos: Math.round(d(6) / f),
      // KB del más grande (v0.163.0): de 98 para arriba, Safari lo deja en su nivel lento. Y cuántos ni recortados caben
      vuMayor: Math.round(l(33) / 1024),
      ...(l(32) ? { vuGrandes: l(32) } : {}),
      // Pasos por fotograma entre los trozos de un programa partido porque no cabía (v0.165.0)
      ...(ahora[8] ? { vuPasos: Math.round(d(8) / f) } : {}),
      // Del IOP (v0.102.0): bloques compilados desde que se abrió el juego; el resto se interpreta
      iopCompilados: l(20),
      // Y por regiones (v0.138.0): módulos creados desde que se abrió el juego, regiones que valen, KB y ms de traducir
      iopModulos: l(70),
      iopRegiones: l(71),
      iopKb: Math.round(l(72)),
      iopMs: Math.round(l(73)),
    }
    this.traductorVuAntes = ahora
    return medida
  }

  /** Llamadas al sistema de la consola desde la última medida, por fotograma (v0.64.0). */
  private llamadasSistema(f: number): Record<string, string | number> {
    const l = this.m._ps2_llamadas
    if (!l) return {}
    const total = l(0) >>> 0
    return {
      llamadas: Math.round(total / f),
      llamadaMasUsada: '0x' + (l(1) >>> 0).toString(16),
      vecesMasUsada: Math.round((l(2) >>> 0) / f),
      llamadasSeguidas: Math.round((l(3) >>> 0) / f),
      // Porciones del IOP dadas por pasadas en una espera que pregunta la hora (v0.69.0)
      esperasIop: Math.round((l(4) >>> 0) / f),
    }
  }

  /**
   * El bloque que más se ha repetido desde la última medida, y vacía la muestra: del EE (v0.63.0) o, con
   * `prefijo` «iop», del IOP (v0.65.0)
   */
  private bloqueCaliente(prefijo = ''): Record<string, string | number> {
    const c = prefijo ? this.m._ps2_caliente_iop : this.m._ps2_caliente
    if (!c) return {}
    const dir = c(0) >>> 0
    if (!dir) return {}
    const hex = (v: number) => (v >>> 0).toString(16).padStart(8, '0')
    const codigo = [2, 3, 4, 5, 6, 7, 8, 9].map((i) => hex(c(i))).join(' ')
    const parte = Math.round(c(1) / 10)
    c(10)
    const nombre = (n: string) => (prefijo ? prefijo + n[0].toUpperCase() + n.slice(1) : n)
    return { [nombre('calienteDir')]: hex(dir), [nombre('calientePct')]: parte, [nombre('calienteCodigo')]: codigo }
  }

  /**
   * La VU1 y el IOP por fotograma (v0.65.0): bloques que ejecuta cada uno; de la VU1, sus ciclos, los
   * microprogramas, el tiempo de XGKICK (lo que manda a la GS), los bloques traducidos y si va sin banderas.
   * Con los ms de la VU1 dicen si el coste es su código, sus saltos o el envío a la GS
   */
  private vu1Iop(f: number): Record<string, number> {
    const v = this.m._ps2_vu1_iop
    if (!v) return {}
    const ahora = [0, 1, 2, 3, 4, 5].map((i) => v(i) >>> 0)
    const d = ahora.map((x, i) => (x - this.vu1IopAntes[i]) >>> 0)
    this.vu1IopAntes = ahora
    return {
      vu1Bloques: Math.round(d[0] / f),
      vu1Ciclos: Math.round(d[2] / f),
      vu1Programas: Math.round(d[3] / f),
      msXgKick: redondeo(d[4] / 1000 / f),
      vu1Traducidos: d[5],
      vu1SinBanderas: v(6),
      iopBloques: Math.round(d[1] / f),
    }
  }

  /** Medidas desde la última vez, para «Rendimiento» en el registro (v0.59.3). */
  medida(): Record<string, number | string> {
    const c = this.cuentas
    this.cuentas = cuentasVacias()
    const f = Math.max(c.fotogramas, 1)
    const ee = c.ee + (this.m._ps2_ciclos(0) >>> 0)
    const eeLibre = c.eeLibre + (this.m._ps2_ciclos(1) >>> 0)
    this.m._ps2_ciclos(2)
    this.m._ps2_ciclos(3)
    const vu1 = this.m._ps2_ms_vu1()
    const lotesGl = [19, 20, 21, 22, 23, 46, 47, 65].map((i) => (this.m._ps2_dibujado?.(i) ?? 0) >>> 0)
    const porFotogramaGl = lotesGl.map((v, i) => redondeo(((v - this.lotesGlAntes[i]) >>> 0) / f))
    this.lotesGlAntes = lotesGl
    // Envíos del procesador al hilo del dibujo y veces que ese hilo se ha dormido, por fotograma (v0.137.0)
    const avisos = [0, 2].map((i) => (this.m._ps2_avisos?.(i) ?? 0) >>> 0)
    const porFotogramaAvisos = avisos.map((v, i) => redondeo(((v - this.avisosAntes[i]) >>> 0) / f))
    this.avisosAntes = avisos
    // Texturas por su contenido (v0.114.0): vueltas a subir iguales, ya vistas y nuevas
    const texturas = [24, 25, 26].map((i) => (this.m._ps2_dibujado?.(i) ?? 0) >>> 0)
    const texNuevas = texturas.map((v, i) => (v - this.texturasAntes[i]) >>> 0)
    this.texturasAntes = texturas
    const msVu1 = vu1 - this.vu1Antes
    const msGl = this.m.puchiMsGl ?? 0
    this.m.puchiMsGl = 0
    this.vu1Antes = vu1
    const bloques = this.m._ps2_bloques() >>> 0
    const usBloques = this.m._ps2_us_bloques() >>> 0
    const nuevos = (bloques - this.bloquesAntes) >>> 0
    const usNuevos = (usBloques - this.usBloquesAntes) >>> 0
    this.bloquesAntes = bloques
    this.usBloquesAntes = usBloques
    const lotes = this.m._ps2_lotes?.(0) ?? 0
    const usLotes = (this.m._ps2_lotes?.(2) ?? 0) >>> 0
    const nuevosLotes = lotes - this.lotesAntes
    // Lo que cuesta hacer los lotes: los del EE y, desde la v0.67.0, los del IOP
    const usLotesIop = (this.m._ps2_lotes?.(5) ?? 0) >>> 0
    const msLotes = Math.round((((usLotes - this.usLotesAntes) >>> 0) + ((usLotesIop - this.usLotesIopAntes) >>> 0)) / 1000)
    const lotesIop = this.m._ps2_lotes?.(3) ?? 0
    const nuevosLotesIop = lotesIop - this.lotesIopAntes
    this.lotesAntes = lotes
    this.usLotesAntes = usLotes
    this.lotesIopAntes = lotesIop
    this.usLotesIopAntes = usLotesIop
    const partes = [0, 1, 2, 3, 4, 5, 6].map((i) => (this.m._ps2_partes?.(i) ?? 0) >>> 0)
    const dPartes = partes.map((p, i) => ((p - this.partesAntes[i]) >>> 0) / 1000 / f)
    this.partesAntes = partes
    const ejecutados = this.m._ps2_ejecutados() >>> 0
    const nEjecutados = (ejecutados - this.ejecutadosAntes) >>> 0
    this.ejecutadosAntes = ejecutados
    const entradasLote = (this.m._ps2_lotes?.(7) ?? 0) >>> 0
    const nEntradasLote = (entradasLote - this.entradasLoteAntes) >>> 0
    this.entradasLoteAntes = entradasLote
    return {
      hilos: this.hilos,
      ...this.buzon?.medida(),
      // Código del juego traducido por Play! y efectos gráficos preparados, con lo que han tardado
      bloques: nuevos,
      msBloques: Math.round(usNuevos / 1000),
      programas: c.programas,
      msProgramas: Math.round(c.msProgramas),
      // Por fotograma: el dibujo (GS), la geometría (VU1) y cuántos dibujos; el procesador ocupado
      msGs: redondeo(this.m._ps2_ms_gs() / f),
      // De eso, lo que se va en mandar las órdenes a WebGL (v0.152.0): el resto es preparar los dibujos
      msGl: redondeo(msGl / f),
      msVu1: redondeo(msVu1 / f),
      dibujos: Math.round(this.m._ps2_dibujos() / f),
      eeOcupado: ee ? Math.round((100 * Math.max(ee - eeLibre, 0)) / ee) : 0,
      // Bloques de código que ejecuta el procesador por fotograma y ciclos de la consola por bloque (v0.61.0):
      // con bloques cortos, el salto de uno a otro pesa más que el propio código. Solo con el traductor de Play!
      ...(this.traductor
        ? {}
        : { bloquesFotograma: Math.round(nEjecutados / f), ciclosBloque: nEjecutados ? Math.round(Math.max(ee - eeLibre, 0) / nEjecutados) : 0 }),
      // Dónde se va el tiempo del procesador (v0.62.1), en ms por fotograma: el código del EE, el resto del EE
      // (unidades vectoriales, DMA, temporizadores), el IOP y el sonido
      msEe: redondeo(dPartes[0]),
      msEeResto: redondeo(dPartes[1]),
      msIop: redondeo(dPartes[2]),
      msSpu: redondeo(dPartes[3]),
      // Dentro del resto del EE (v0.63.0): la VU0, la VU1 y las transferencias (DMA, VIF, GIF, IPU, SIF y
      // temporizadores)
      msVu0: redondeo(dPartes[4]),
      msVu1Ee: redondeo(dPartes[5]),
      msDma: redondeo(dPartes[6]),
      ...(porFotogramaAvisos[0] ? { gsEnvios: porFotogramaAvisos[0], gsDormidas: porFotogramaAvisos[1] } : {}),
      // El bloque de código que más se repite (v0.63.0): dirección, su parte en % y sus primeras instrucciones,
      // para ver si es un bucle de espera que Play! no reconoce
      ...this.bloqueCaliente(),
      ...this.bloqueCaliente('iop'),
      ...this.vu1Iop(f),
      // Llamadas al sistema por fotograma (v0.64.0): todas, la más usada (número) y sus veces, y las que se han
      // seguido sin volver al bucle de Play!
      ...this.llamadasSistema(f),
      ...this.medidaTraductor(f),
      ...this.medidaTraductorVu(f),
      // Memoria del núcleo (v0.96.0): sin contar el código traducido, que es del navegador
      memMb: Math.round(this.m.HEAPU8.length / 1048576),
      ...this.medidaSombreadores(),
      // Lotes (v0.62.0): los hechos en esta medida, los bloques que hay en lotes y lo que han costado
      lotes: nuevosLotes,
      bloquesLotes: this.m._ps2_lotes?.(1) ?? 0,
      // Los del IOP (v0.67.0): el procesador del sonido y del disco
      lotesIop: nuevosLotesIop,
      bloquesLotesIop: this.m._ps2_lotes?.(4) ?? 0,
      msLotes,
      // Llamadas a funciones minúsculas traducidas en línea desde que se abrió el juego (v0.72.0)
      enLinea: this.m._ps2_lotes?.(6) ?? 0,
      // v0.73.0: de los bloques por fotograma, los que ya estaban en un lote (si son pocos, el código que más se
      // usa se ha quedado suelto); candidatos que no han entrado por el tope (vuelven a intentarlo), bloques que
      // han entrado en algún lote y esperas de dos bloques encontradas, desde que se abrió el juego
      entradasLote: Math.round(nEntradasLote / f),
      perdidosLotes: this.m._ps2_lotes?.(8) ?? 0,
      construidosLotes: this.m._ps2_lotes?.(10) ?? 0,
      esperasDos: this.m._ps2_lotes?.(9) ?? 0,
      ...this.medidaEsperas(f),
      discoKb: c.discoKb,
      // El dibujo en lotes (v0.98.0), por fotograma: vaciados de la cola, dibujos que pide el juego, los unidos al
      // anterior, búferes y texturas que se suben y órdenes que llegan a WebGL
      ...(lotesGl[1] ? { glLotes: porFotogramaGl[0], glDibujos: porFotogramaGl[1], glFundidos: porFotogramaGl[2], glSubidas: porFotogramaGl[3], glOrdenes: porFotogramaGl[4], glCapas: porFotogramaGl[5], glPasadas: porFotogramaGl[6], ...(porFotogramaGl[7] ? { glMontones: porFotogramaGl[7] } : {}) } : {}),
      // Texturas que el juego ha vuelto a subir (v0.114.0): iguales a la que había en ese sitio, ya vistas en otro
      // momento y nuevas, que son las únicas que llegan a la tarjeta gráfica; cuántas hay guardadas y lo que ocupan
      ...(texNuevas.some((v) => v > 0) ? { texIguales: texNuevas[0], texVistas: texNuevas[1], texSubidas: texNuevas[2], texGuardadas: this.m._ps2_dibujado?.(27) ?? 0, texKb: this.m._ps2_dibujado?.(28) ?? 0, texPintadas: this.m._ps2_dibujado?.(44) ?? 0 } : {}),
      // Fotogramas de más de 33 ms y qué ha pasado en ellos: código nuevo, gráficos nuevos, lectura del
      // disco u otra cosa (un fotograma con mucho que dibujar)
      paronCodigo: c.paronCodigo,
      paronGraficos: c.paronGraficos,
      paronDisco: c.paronDisco,
      paronOtros: c.paronOtros,
      msParonMax: Math.round(c.msParonMax),
      // Sonido que trae cada entrega del núcleo, en ms (v0.61.0): unos 20; con 100, la cola se vaciaba entre
      // entrega y entrega (cortes y sonido metálico en Half-Life)
      msSonido: c.entregasSonido ? Math.round((c.valoresSonido / 2 / this.frecuencia / c.entregasSonido) * 1000) : 0,
      // Lo dibujado usado como textura (v0.60.0): texturas que caen en lo dibujado (por fotograma), copias a
      // la memoria y lo que han costado (ms por fotograma), y si se ha apagado por lento
      ...this.medidaDibujado(f),
      // Con dos hilos (v0.60.0): lo que tarda el procesador de la consola en cada fotograma (la GS va a la vez)
      ...this.medidaImagenes(f),
      ...(this.hilos === 2 ? { msProcesador: redondeo((this.m._ps2_ms_procesador?.() ?? 0) / f) } : {}),
    }
  }

  /**
   * Carga Play!. Las opciones (v0.59.4) son los ajustes de emulación del juego: `play-redondeo` y
   * `play-redondeo-vu` («si» o «no», el redondeo hacia cero en el código del procesador y en el de las
   * unidades vectoriales) y `play-filtro-gl` (el dibujo en lotes, sin las llamadas a WebGL repetidas). Play! los lee al
   * arrancar el disco. Con `play-hilos` (v0.60.0) y la app aislada (SharedArrayBuffer), el núcleo de dos
   * hilos; si no, el de uno.
   */
  static async cargar(opciones: Record<string, string> = {}): Promise<NucleoPlay> {
    // Antes de cargar nada: sin el hilo aparte no podría leer el disco, y el núcleo de dos hilos dejaría
    // su memoria y sus hilos en la página para siempre (v0.60.0)
    if (!('FileReaderSync' in globalThis)) throw new Error('La PlayStation 2 solo funciona con la emulación en un hilo aparte (Ajustes, Acerca de).')
    if (typeof OffscreenCanvas === 'undefined') throw new Error('Este aparato no puede dibujar la PlayStation 2 (sin OffscreenCanvas).')
    const prueba = new OffscreenCanvas(1, 1).getContext('webgl2')
    if (!prueba) throw new Error('Este aparato no puede dibujar la PlayStation 2 (sin WebGL 2 en el hilo del juego; hace falta una versión más reciente de iOS).')
    // Solo era para saber si hay WebGL 2: se suelta en seguida (Safari limita los contextos abiertos)
    prueba.getExtension('WEBGL_lose_context')?.loseContext()
    const raiz = `${import.meta.env.BASE_URL}nucleos/`
    const hilos: 1 | 2 = opciones['play-hilos'] === 'si' && puedeDosHilos() ? 2 : 1
    const { crear, modulo } = await prepararNucleo(hilos === 2 ? 'play2h' : 'play')
    let fallo: (e: unknown) => void = () => undefined
    const fallado = new Promise<never>((_, rechazar) => (fallo = rechazar))
    const creado = crear({
      locateFile: (ruta) => `${raiz}${ruta}`,
      ...(hilos === 2 ? nombreDeHilo() : {}),
      // Play! escribe mucho: nada a la consola
      print: () => undefined,
      printErr: () => undefined,
      instantiateWasm: (imports, exito) => {
        WebAssembly.instantiate(modulo, imports).then((instancia) => exito(instancia, modulo), fallo)
        return {}
      },
    })
    const m = (await Promise.race([creado, fallado])) as unknown as ModuloPlay
    const lienzo = new OffscreenCanvas(ANCHO, ALTO)
    m.specialHTMLTargets['!lienzo'] = lienzo
    if (m._ps2_iniciar(ANCHO, ALTO) !== 0) throw new Error(`Play! no puede dibujar: ${m.UTF8ToString(m._ps2_error())}`)
    // El dibujo en lotes (v0.98.0), antes de la primera llamada a WebGL de Play!
    m._ps2_ajuste(29, opciones['play-filtro-gl'] === 'no' ? 0 : 1)
    // Y las texturas por su contenido (v0.114.0): la que el juego vuelve a subir y ya se ha visto no se sube otra vez
    m._ps2_ajuste(38, opciones['play-filtro-gl'] === 'no' ? 0 : 1)
    // Las imágenes, con las filas que usa el juego, y los reflejos con prueba de alfa de destino, sin copiar la imagen (v0.121.0)
    m._ps2_ajuste(46, opciones['play-filtro-gl'] === 'no' ? 0 : 1)
    m._ps2_ajuste(47, opciones['play-filtro-gl'] === 'no' ? 0 : 1)
    // La resolución con la que dibuja la GS, en cuartos (v0.127.0)
    m._ps2_ajuste(52, cuartosPs2(opciones[OPCION_RESOLUCION_PS2]))
    m._ps2_ajuste(2, opciones['play-redondeo'] === 'no' ? 0 : 1)
    m._ps2_ajuste(3, opciones['play-redondeo-vu'] === 'si' ? 1 : 0)
    const dibujado = opciones['play-dibujado'] !== 'no'
    m._ps2_ajuste(4, dibujado ? 1 : 0)
    // Juntar el código más usado (v0.62.0), antes de arrancar: lo traducido antes no se junta
    m._ps2_ajuste(5, opciones['play-lotes'] === 'no' ? 0 : 1)
    // Traductor propio del procesador principal (v0.96.0): con él, los lotes y las funciones en línea de Play! no se usan
    const traductor = opciones['play-traductor'] !== 'no' && typeof m._ps2_traductor === 'function'
    m._ps2_ajuste(20, traductor ? 1 : 0)
    // Y el de los microprogramas de la geometría, la VU1 (v0.97.0)
    const traductorVu = opciones['play-traductor-vu'] !== 'no' && typeof m._ps2_traductor === 'function'
    m._ps2_ajuste(28, traductorVu ? 1 : 0)
    // Lotes del IOP y tabla común de los lotes, siempre apagados: los dos cerraban la app en el iPhone (v0.67.0,
    // y en pruebas de la v0.69.0 a la v0.72.0). Saltar las esperas del IOP que preguntan la hora (Manhunt 2)
    m._ps2_ajuste(7, 0)
    m._ps2_ajuste(8, 0)
    m._ps2_ajuste(11, opciones['play-esperas-iop'] === 'no' ? 0 : 1)
    m._ps2_ajuste(12, opciones['play-en-linea'] === 'no' ? 0 : 1)
    // Esperas del EE repartidas en dos bloques (v0.73.0)
    m._ps2_ajuste(13, opciones['play-esperas-ee'] === 'no' ? 0 : 1)
    // Y las que no cambian nada (v0.155.0): bucles de varios bloques que solo esperan a una interrupción, como el de Burnout 3
    m._ps2_ajuste(108, opciones['play-esperas-ee'] === 'no' ? 0 : 1)
    // Imágenes que no se ven (v0.110.0): la mitad a propósito o, si el juego no espera a la pantalla, ninguna de más
    const imagenes = opciones['play-imagenes'] ?? 'auto'
    m._ps2_ajuste(33, imagenes === 'mitad' ? 256 + 2 : 0)
    const n = new NucleoPlay(m, lienzo, hilos)
    n.pasoAuto = imagenes !== 'mitad' && typeof m._ps2_pasos === 'function' ? new PasoImagenes(imagenes === 'todas' ? 1 : 3) : null
    n.dibujadoActivo = dibujado
    n.traductor = traductor
    n.traductorVu = traductorVu
    return n
  }

  private readonly alPerderContexto = () => {
    this.contextoPerdido = true
  }

  private error(): string {
    return this.m.UTF8ToString(this.m._ps2_error())
  }

  cargarJuego(): boolean {
    throw new Error('La PlayStation 2 solo abre discos.')
  }

  private lector: LectorDisco | null = null
  ponerLector(l: LectorDisco): void {
    this.lector = l
  }

  /** Arranca el disco. Play! lo lee por trozos, del hilo que lee por adelantado o con FileReaderSync: solo en el hilo del motor. */
  cargarDisco(ficheros: File[], principal: string): boolean {
    if (!('FileReaderSync' in globalThis)) throw new Error('La PlayStation 2 solo funciona con la emulación en un hilo aparte (Ajustes, Acerca de).')
    const discos: Record<string, File> = {}
    for (const f of ficheros) discos[f.name] = f
    const l = this.lector
    this.m.puchiDiscos(discos, l ? { memoria: l.memoria, bases: Object.fromEntries(l.sitios.map((s) => [s.fichero.name, s.base])) } : undefined)
    if (this.m.ccall('ps2_arrancar', 'number', ['string'], [`/puchi/${principal}`]) !== 0) throw new Error(`Play! no ha podido arrancar el disco: ${this.error()}`)
    // Con dos hilos (v0.60.0), el procesador crea la máquina en su hilo: se espera atendiendo la GS
    if (this.hilos === 2) {
      // Menos que lo que espera la página (60 s): si no, el error sería «el hilo no contesta»
      const e = this.m._ps2_esperar_arranque?.(50_000) ?? 2
      if (e !== 1) throw new Error(e === 0 ? 'Play! no ha arrancado a tiempo.' : `Play! no ha podido arrancar el disco: ${this.error()}`)
    }
    const programa = this.m._ps2_ejecutable?.()
    const ejecutable = programa ? this.m.UTF8ToString(programa) : ''
    this.topePresion = topePresion(ejecutable)
    this.volante = volantePs2(ejecutable)
    this.serie = seriePs2(ejecutable)
    if (this.pasoAuto && seAdapta(this.serie)) this.pasoAuto.adaptable = true
    // Antes del primer fotograma: lo ya traducido no se vuelve a traducir
    if (decimalesEnteros(this.serie)) this.m._ps2_ajuste(113, 1)
    // El pack de texturas, cuando ya se sabe qué versión del juego es: puede traer una carpeta para cada una
    if (this.pack) this.buzon = new TexturasBuzon(this.m as unknown as ModuloConBuzon, { ...this.pack, serie: this.serie || this.pack.serie }, formatosQueLee(this.lienzoGL.getContext('webgl2') as WebGL2RenderingContext | null), new URL(`${import.meta.env.BASE_URL}nucleos/`, self.location.href).href)
    this.carpeta = this.m.UTF8ToString(this.m._ps2_carpeta_tarjetas())
    // Sin ella, las partidas del juego se perderían al cerrarlo: mejor no abrirlo
    if (!this.carpeta) throw new Error('Play! no dice dónde guarda las tarjetas de memoria.')
    this.hz = this.m._ps2_hz() || 60
    this.frecuencia = this.m._ps2_frecuencia() || 44_100
    return true
  }

  get imagenGL(): boolean {
    return true
  }

  /** Con dos hilos, el procesador puede llevar un fotograma pedido por adelantado (v0.70.0) */
  get puedeAdelantar(): boolean {
    return this.hilos === 2
  }

  adelantar = false

  /** Un fotograma de la consola; true si Play! ha dibujado una imagen nueva en el lienzo. */
  fotograma(): boolean {
    if (this.contextoPerdido) throw new Error('El iPhone ha retirado la tarjeta gráfica al juego. Vuelve a abrirlo para seguir donde lo dejaste.')
    const c = this.cuentas
    const bloques = this.m._ps2_bloques()
    const programas = c.programas
    this.buzon?.poner()
    const t = performance.now()
    // Con dos hilos, espera como mucho dos fotogramas de la consola a que el procesador acabe uno
    if (this.m._ps2_fotograma(this.hilos === 2 ? 2000 / this.hz : 0, this.adelantar ? 1 : 0) !== 0) throw new Error(this.error() || 'Play! se ha parado')
    const ms = performance.now() - t
    // Con un hilo, Play! lee el disco dentro del fotograma
    const kb = this.m._ps2_disco_kb()
    c.fotogramas++
    c.ms += ms
    c.discoKb += kb
    c.ee += this.m._ps2_ciclos(0) >>> 0
    c.eeLibre += this.m._ps2_ciclos(1) >>> 0
    if (this.dibujadoActivo) this.vigilarDibujado(ms)
    if (this.pasoAuto) this.vigilarImagenes(ms)
    if (ms > MS_PARON) {
      if (this.m._ps2_bloques() !== bloques) c.paronCodigo++
      else if (c.programas > programas) c.paronGraficos++
      else if (kb > 0) c.paronDisco++
      else c.paronOtros++
      if (ms > c.msParonMax) c.msParonMax = ms
    }
    return this.m._ps2_presentadas() > 0
  }

  private medidaDibujado(f: number): Record<string, number | string> {
    const tex = (this.m._ps2_dibujado?.(0) ?? 0) >>> 0
    const lecturas = (this.m._ps2_dibujado?.(1) ?? 0) >>> 0
    // Las que la app se ahorra porque lo que se pide ya está en la memoria (v0.146.0)
    const deMas = (this.m._ps2_dibujado?.(64) ?? 0) >>> 0
    const us = (this.m._ps2_dibujado?.(2) ?? 0) >>> 0
    const mismo = (this.m._ps2_dibujado?.(3) ?? 0) >>> 0
    const otro = (this.m._ps2_dibujado?.(4) ?? 0) >>> 0
    // La última textura vista en lo dibujado: formato por 100 más el ancho en bloques de 64, de la textura y
    // del framebuffer (1904 es PSMT8 de 256 de ancho; 2, PSMCT32 de 128)
    const ejemplo = (this.m._ps2_dibujado?.(5) ?? 0) >>> 0
    // Lecturas de la memoria de la GS por el procesador (v0.64.0), con lo dibujado copiado antes
    const descargas = (this.m._ps2_dibujado?.(6) ?? 0) >>> 0
    // Profundidad subida por el procesador y cargada en el búfer de profundidad (v0.68.0, Shin Megami Tensei)
    const profundidades = (this.m._ps2_dibujado?.(7) ?? 0) >>> 0
    // Dibujos con prueba de alfa de destino, hechos con una copia de la imagen (v0.68.0, sombras de Shin Megami Tensei)
    const alfaDestino = (this.m._ps2_dibujado?.(8) ?? 0) >>> 0
    // Imágenes enseñadas desde otro búfer más arriba en la memoria, que da la vuelta al final, y dibujos que leen su
    // propia imagen, con una copia (v0.76.0, Beyond Good & Evil). La pantalla: FBP, ancho, formato, alto, filas desplazadas y DBY (v0.77.0)
    const desplazadas = (this.m._ps2_dibujado?.(9) ?? 0) >>> 0
    const copiasPropias = (this.m._ps2_dibujado?.(10) ?? 0) >>> 0
    // Trozos de lo dibujado usados como textura, sin pasar por el procesador: copias y veces (v0.119.0)
    const ventanas = (this.m._ps2_dibujado?.(29) ?? 0) >>> 0
    const ventanasUsadas = (this.m._ps2_dibujado?.(30) ?? 0) >>> 0
    // Dibujos con prueba de alfa de destino hechos sin copiar la imagen, e imágenes que han tenido que crecer (v0.121.0)
    const crecidas = (this.m._ps2_dibujado?.(31) ?? 0) >>> 0
    const trucos = TRUCOS_GS.map((_, i) => (this.m._ps2_dibujado?.(cualTruco(i)) ?? 0) >>> 0)
    const repasos = (this.m._ps2_dibujado?.(32) ?? 0) >>> 0
    const pantalla = [11, 12, 13, 14, 15, 17].map((i) => (this.m._ps2_dibujado?.(i) ?? 0) >>> 0)
    // Borrados de la profundidad pintando un color en ella con mezcla o sombreado (v0.76.0, Beyond Good & Evil)
    const borradas = (this.m._ps2_dibujado?.(16) ?? 0) >>> 0
    // Profundidad dibujada copiada a la memoria de la GS porque el juego la lee (v0.78.0, Tales of the Abyss)
    const leidas = (this.m._ps2_dibujado?.(18) ?? 0) >>> 0
    const r = {
      texDibujadas: redondeo(((tex - this.texDibujadasAntes) >>> 0) / f),
      lecturas: (lecturas - this.lecturasAntes) >>> 0,
      ...(deMas !== this.deMasAntes ? { lecturasDeMas: (deMas - this.deMasAntes) >>> 0 } : {}),
      msLecturas: redondeo(((us - this.usLecturasMedida) >>> 0) / 1000 / f),
      ...(tex !== this.texDibujadasAntes
        ? {
            dibMismoFormato: (mismo - this.dibMismoAntes) >>> 0,
            dibOtroFormato: (otro - this.dibOtroAntes) >>> 0,
            dibTextura: (ejemplo >>> 24) * 100 + ((ejemplo >>> 8) & 0xff),
            dibFramebuffer: ((ejemplo >>> 16) & 0xff) * 100 + (ejemplo & 0xff),
          }
        : {}),
      ...(this.dibujadoApagado ? { dibujadoApagado: 1 } : {}),
      ...(descargas !== this.descargasAntes ? { descargas: (descargas - this.descargasAntes) >>> 0 } : {}),
      ...(profundidades !== this.profundidadesAntes ? { profundidades: (profundidades - this.profundidadesAntes) >>> 0 } : {}),
      ...(alfaDestino !== this.alfaDestinoAntes ? { alfaDestino: (alfaDestino - this.alfaDestinoAntes) >>> 0 } : {}),
      ...(repasos !== this.repasosAntes ? { repasos: (repasos - this.repasosAntes) >>> 0 } : {}),
      ...(crecidas !== this.crecidasAntes ? { crecidas: (crecidas - this.crecidasAntes) >>> 0 } : {}),
      ...Object.fromEntries(TRUCOS_GS.map((nombre, i) => [nombre, (trucos[i] - this.trucosAntes[i]) >>> 0] as const).filter(([, n]) => n > 0)),
      ...(desplazadas !== this.desplazadasAntes ? { pantallaDesplazada: (desplazadas - this.desplazadasAntes) >>> 0 } : {}),
      ...(copiasPropias !== this.copiasPropiasAntes ? { copiasPropias: (copiasPropias - this.copiasPropiasAntes) >>> 0 } : {}),
      ...(ventanasUsadas !== this.ventanasUsadasAntes
        ? { ventanas: (ventanas - this.ventanasAntes) >>> 0, ventanasUsadas: (ventanasUsadas - this.ventanasUsadasAntes) >>> 0 }
        : {}),
      ...(borradas !== this.borradasAntes ? { profundidadBorrada: (borradas - this.borradasAntes) >>> 0 } : {}),
      ...(leidas !== this.profundidadesLeidasAntes ? { profundidadLeida: (leidas - this.profundidadesLeidasAntes) >>> 0 } : {}),
      ...(this.m._ps2_dibujado ? { pantalla: pantalla.join(',') } : {}),
    }
    this.borradasAntes = borradas
    this.profundidadesLeidasAntes = leidas
    this.desplazadasAntes = desplazadas
    this.copiasPropiasAntes = copiasPropias
    this.ventanasAntes = ventanas
    this.deMasAntes = deMas
    this.ventanasUsadasAntes = ventanasUsadas
    this.alfaDestinoAntes = alfaDestino
    this.repasosAntes = repasos
    this.crecidasAntes = crecidas
    this.trucosAntes = trucos
    this.descargasAntes = descargas
    this.profundidadesAntes = profundidades
    this.dibMismoAntes = mismo
    this.dibOtroAntes = otro
    this.texDibujadasAntes = tex
    this.lecturasAntes = lecturas
    this.usLecturasMedida = us
    return r
  }

  /**
   * Si por copiar lo dibujado el juego no llega a su velocidad VENTANAS_LENTAS tandas seguidas, se apaga
   * hasta que se vuelva a abrir el juego: mejor algún fallo de dibujo que un juego a tirones (v0.60.0). En
   * la v0.60.0 bastaba con que costara 4 ms por fotograma, y en Kingdom Hearts se apagaba durante la carga
   */
  private vigilarDibujado(ms: number): void {
    const us = (this.m._ps2_dibujado?.(2) ?? 0) >>> 0
    const usFotograma = (us - this.usDibujadoAntes) >>> 0
    this.usDibujadoAntes = us
    if (++this.fotogramasVigilados <= SEGUNDOS_SIN_VIGILAR * this.hz) return
    this.usDibujadoVentana += usFotograma
    this.msVentana += ms
    if (++this.fotogramasVentana < VENTANA_DIBUJADO) return
    const presupuesto = (0.95 * 1000) / this.hz
    const msMedia = this.msVentana / this.fotogramasVentana
    const msCopia = this.usDibujadoVentana / this.fotogramasVentana / 1000
    const lenta = msMedia > presupuesto && msMedia - msCopia <= presupuesto && msCopia >= MINIMO_MS_DIBUJADO
    this.ventanasLentas = lenta ? this.ventanasLentas + 1 : 0
    if (this.ventanasLentas >= VENTANAS_LENTAS) {
      this.m._ps2_ajuste(4, 0)
      this.dibujadoActivo = false
      this.dibujadoApagado = true
    }
    this.usDibujadoVentana = 0
    this.msVentana = 0
    this.fotogramasVentana = 0
  }

  /** Cuántas pantallas dura cada imagen, según lo que se tarda (v0.110.0, pasoImagenes.ts) */
  private pasoAuto: PasoImagenes | null = null
  private tandaImagenes = { campos: 0, ms: 0, antes: [0, 0, 0, 0] }
  private imagenesAntes = [0, 0]

  private vigilarImagenes(ms: number): void {
    const t = this.tandaImagenes
    t.ms += ms
    if (++t.campos < 2 * this.hz) return
    const ahora = [0, 1, 2, 3].map((k) => this.m._ps2_pasos!(k))
    const [imagenes, repetidas, procesador, gs] = ahora.map((v, k) => v - t.antes[k])
    // Con dos hilos, el que más trabaja; con uno, todo va en el fotograma
    const carga = ((this.hilos === 2 ? Math.max(procesador, gs) : t.ms) / t.campos) * (this.hz / 1000)
    this.tandaImagenes = { campos: 0, ms: 0, antes: ahora }
    const antes = this.pasoAuto!.paso
    const paso = this.pasoAuto!.tanda({ imagenes, repetidas, carga })
    if (paso !== antes) this.m._ps2_ajuste(33, paso)
  }

  /** Con dos hilos, el procesador de la consola y la GS (v0.134.0) */
  trabajos(): number[] | undefined {
    return this.hilos === 2 && this.m._ps2_pasos ? [this.m._ps2_pasos(2), this.m._ps2_pasos(3)] : undefined
  }

  /** «Ahorrar batería» (v0.122.0): los juegos que no esperan a la pantalla dejan de hacer las imágenes que no se enseñan */
  ponerAhorro(activo: boolean): void {
    const p = this.pasoAuto
    if (!p) return
    const antes = p.paso
    if (p.ahorrar(activo) !== antes) this.m._ps2_ajuste(33, p.paso)
  }

  /**
   * El ahorro automático por el calor (v0.165.0): si el juego espera a la pantalla y no se le puede frenar, dibuja todas las
   * imágenes aunque se enseñe la mitad, y pierde fluidez sin trabajar menos
   */
  ahorroSirve(): boolean | undefined {
    const p = this.pasoAuto
    return p ? p.suelto || p.adaptable : undefined
  }

  /** Para el registro: imágenes por segundo que hace el juego (las de la consola), las de más y lo que dura cada una */
  private medidaImagenes(f: number): Record<string, number> {
    if (!this.m._ps2_pasos) return {}
    const ahora = [0, 1].map((k) => this.m._ps2_pasos!(k))
    const [i, r] = ahora.map((v, k) => v - this.imagenesAntes[k])
    this.imagenesAntes = ahora
    return { imagenesJuego: redondeo((i / f) * this.hz), ...(r ? { imagenesDeMas: r } : {}), ...(this.pasoAuto?.paso ? { pasoImagen: this.pasoAuto.paso & 0xff } : {}) }
  }

  get fps(): number {
    return this.hz
  }

  get frecuenciaAudio(): number {
    return this.frecuencia
  }

  avCambiado(): boolean {
    const hz = this.m._ps2_hz() || 60
    const frecuencia = this.m._ps2_frecuencia() || 44_100
    if (hz === this.hz && frecuencia === this.frecuencia) return false
    this.hz = hz
    this.frecuencia = frecuencia
    return true
  }

  botones(mascara: number): void {
    const botones = aPs2(mascara)
    const [equis, cuadrado] = this.presion
    this.mascara = botones | (equis ? EQUIS : 0) | (cuadrado ? CUADRADO : 0)
    // Con el botón pulsado, del todo, aunque el gatillo vaya a medias
    this.m._ps2_presion?.(botones & EQUIS ? 0 : equis, botones & CUADRADO ? 0 : cuadrado)
    this.m._ps2_mando(this.mascara, ...this.ejes)
  }

  /** Los gatillos como acelerador (el derecho, ✕) y freno (el izquierdo, □), si el juego los lleva así (v0.131.0) */
  private presion: [equis: number, cuadrado: number] = [0, 0]
  private topePresion = 255
  /** Lo que no hace nada en la palanca izquierda, a los lados (`volantePs2`) */
  private volante = 0
  gatillos(l: number, r: number): void {
    this.presion = [presionPs2(r, this.topePresion), presionPs2(l, this.topePresion)]
  }

  palanca(x: number, y: number): void {
    this.ejes[0] = ejeVolante(x, this.volante)
    this.ejes[1] = ejePs2(y)
  }

  palancaDerecha(x: number, y: number): void {
    this.ejes[2] = ejePs2(x)
    this.ejes[3] = ejePs2(y)
  }

  video(): null {
    return null
  }

  /** Sonido de lo que va de fotograma, estéreo intercalado. Vista sobre la memoria del núcleo. */
  audio(): Int16Array {
    const n = this.m._ps2_audio_copiar(this.sonidoPtr, MAX_SONIDO)
    if (n) {
      this.cuentas.entregasSonido++
      this.cuentas.valoresSonido += n
    }
    return new Int16Array(this.m.HEAPU8.buffer, this.sonidoPtr, n)
  }

  /**
   * Capturar fotograma (v0.61.0): Play! guarda en un volcado la memoria y los registros de la GS al empezar
   * el siguiente fotograma y todo lo que recibe hasta el otro (`ps2_capturar`). Sirve para reproducir aquí
   * un fotograma que se dibuja mal en el juego del usuario
   */
  pedirCaptura(): boolean {
    return this.m._ps2_capturar?.() === 0
  }

  /** El volcado, cuando está escrito (lo lee y lo borra); null mientras no lo está */
  recogerCaptura(): Uint8Array | null {
    const r = this.m._ps2_captura_lista?.() ?? 2
    if (r === 0) return null
    if (r !== 1) throw new Error(`No se ha podido capturar el fotograma: ${this.error()}`)
    const datos = this.m.FS.readFile(RUTA_VOLCADO)
    this.borrar(RUTA_VOLCADO)
    return datos
  }

  /** Las tarjetas de memoria en un bloque, o null si el juego aún no ha guardado nada. */
  leerPartida(depaso = false): { datos: Uint8Array } | null {
    if (!this.carpeta) return null
    // En la comprobación de cada segundo (v0.138.0), si ningún fichero ha cambiado desde la última lectura entera no hay nada
    // que leer ni a quién esperar: la espera dejaba sin adelanto al procesador una vez por segundo
    const leida = this.partidaLeida
    if (depaso && leida) {
      const firma = this.firmaTarjetas()
      if (firma && firma.texto === leida.firma && firma.ultimo + 20 < leida.cuando) return leida.datos
    }
    // Con dos hilos, el procesador puede ir a mitad de un fotograma escribiendo en la tarjeta (sus llamadas
    // al sistema de ficheros pasan por este hilo de una en una): primero se deja que acabe (v0.60.0)
    // En la comprobación de cada segundo (v0.133.0), si va para largo se mira en la siguiente: la espera paraba el dibujo
    // hasta medio segundo
    if (this.hilos === 2 && this.m._ps2_esperar_quieto?.(depaso ? 60 : 500) === 0 && depaso) return null
    const fs = this.m.FS
    const firma = this.firmaTarjetas()
    const cuando = Date.now()
    const entradas: EntradaTarjeta[] = []
    try {
      for (const t of TARJETAS) {
        const ruta = `${this.carpeta}/${t}`
        if (!fs.analyzePath(ruta).exists) continue
        entradas.push({ ruta: t }, ...entradasDeCarpeta(fs, ruta, t))
      }
    } catch {
      return null
    }
    // El juego puede borrar su partida un momento para escribir la nueva: eso no es la partida (v0.106.0)
    if (this.vacia.reciente(entradas, this.conPartida)) return null
    // Sin las carpetas de las tarjetas (Play! las crea al arrancar) no hay nada que leer: no es una tarjeta borrada
    const datos = empaquetarTarjeta(entradas, this.conPartida && entradas.length > 0)
    const partida = datos ? { datos } : null
    this.partidaLeida = firma ? { firma: firma.texto, cuando, datos: partida } : null
    return partida
  }

  /** Lo último leído entero de las tarjetas, y cómo estaban sus ficheros */
  private partidaLeida: { firma: string; cuando: number; datos: { datos: Uint8Array } | null } | null = null

  /** Los ficheros de las tarjetas con su tamaño y su hora, sin leerlos; null si aún no están las carpetas */
  private firmaTarjetas(): { texto: string; ultimo: number } | null {
    const fs = this.m.FS
    let texto = ''
    let ultimo = 0
    try {
      for (const t of TARJETAS) {
        if (!fs.analyzePath(`${this.carpeta}/${t}`).exists) return null
        const f = firmaDeCarpeta(fs, `${this.carpeta}/${t}`)
        texto += `${t}\n${f.texto}`
        ultimo = Math.max(ultimo, f.ultimo)
      }
    } catch {
      return null
    }
    return { texto, ultimo }
  }

  /** Deja las tarjetas de memoria guardadas en la carpeta de Play!. Después de arrancar el disco y antes del primer fotograma. */
  escribirPartida(datos: Uint8Array): void {
    if (!this.carpeta) throw new Error('Las tarjetas de memoria van después de arrancar el disco.')
    this.conPartida = true
    const fs = this.m.FS
    for (const e of desempaquetarTarjeta(datos)) {
      // Solo dentro de mc0 y mc1
      if (!TARJETAS.includes(e.ruta.split('/')[0])) continue
      const ruta = `${this.carpeta}/${e.ruta}`
      if (e.datos) {
        fs.mkdirTree(ruta.slice(0, ruta.lastIndexOf('/')))
        fs.writeFile(ruta, e.datos)
      } else fs.mkdirTree(ruta)
    }
  }

  private borrar(ruta: string): void {
    try {
      this.m.FS.unlink(ruta)
    } catch {
      /* sin el fichero, nada */
    }
  }

  /**
   * Resultado de la petición de estado: con un hilo ya está hecha; con dos (v0.60.0), la hace el procesador
   * entre fotogramas y aquí se espera atendiendo la GS y los ficheros que escribe o lee
   */
  private resultadoEstado(): number {
    if (this.hilos === 1) return this.m._ps2_estado_resultado()
    const r = this.m._ps2_esperar_estado?.(30_000) ?? 3
    // Sin acabar a tiempo, el procesador sigue con el fichero del estado y no acepta otra petición: mejor
    // parar el juego (como un fallo, sin tocar la partida guardada) que seguir con él a medias (v0.60.0)
    if (r === 3) throw new Error('Play! no ha terminado el estado a tiempo.')
    return r
  }

  /**
   * Los estados van por la memoria del núcleo, sin fichero (v0.165.0): con dos hilos, cada trozo de un fichero lo escribía
   * este por encargo del procesador. El texto de más pone al día la vista de la memoria, que puede haber crecido en el otro
   */
  private memoriaEstado(que: number, n = 0): number {
    return this.m.ccall('ps2_estado_memoria', 'number', ['number', 'number', 'string'], [que, n, 'x']) >>> 0
  }

  /**
   * Un estado sin parar el juego (v0.165.0): el procesador solo copia el momento, y lo comprime después quien llame a
   * `seguirEstado`. Comprimido de una vez, el juego perdía unas siete imágenes en cada guardado rápido
   */
  copiarEstado(): boolean {
    this.acabarCopia()
    if (this.m.ccall('ps2_estado_pedir', 'number', ['number', 'string'], [5, '']) !== 0) return false
    if (this.resultadoEstado() !== 0) {
      this.memoriaEstado(6)
      return false
    }
    this.copia = undefined
    this.copiando = true
    return true
  }

  seguirEstado(ms: number): Uint8Array | null | undefined {
    if (!this.copiando) {
      const hecha = this.copia ?? null
      this.copia = undefined
      return hecha
    }
    const r = this.memoriaEstado(5, ms)
    if (r === 0) return undefined
    this.copiando = false
    const datos = r === 1 ? this.recogerEstado() : null
    this.memoriaEstado(2)
    return datos
  }

  /** Los dos caminos usan la misma memoria del núcleo: antes de otro estado, el que esté a medias se acaba y se guarda aquí */
  private acabarCopia(): void {
    if (this.copiando) this.copia = this.seguirEstado(60_000)
  }
  private copiando = false
  private copia: Uint8Array | null | undefined

  guardarEstado(): Uint8Array | null {
    this.acabarCopia()
    if (this.m.ccall('ps2_estado_pedir', 'number', ['number', 'string'], [1, '']) !== 0) return null
    const bien = this.resultadoEstado() === 0
    try {
      return bien ? this.recogerEstado() : null
    } finally {
      this.memoriaEstado(2)
    }
  }

  private recogerEstado(): Uint8Array | null {
    const total = this.memoriaEstado(0)
    if (!total) return null
    const datos = new Uint8Array(total)
    for (let n = 0, donde = 0; donde < total; n++) {
      const p = this.memoriaEstado(1, n)
      if (!p) return null
      const cuantos = Math.min(TROZO_ESTADO, total - donde)
      datos.set(this.m.HEAPU8.subarray(p, p + cuantos), donde)
      donde += cuantos
    }
    return datos
  }

  cargarEstado(datos: Uint8Array): boolean {
    const p = this.memoriaEstado(3, datos.length)
    if (!p) return false
    try {
      this.m.HEAPU8.set(datos, p)
      if (this.m.ccall('ps2_estado_pedir', 'number', ['number', 'string'], [2, '']) !== 0) return false
      return this.resultadoEstado() === 0
    } finally {
      this.memoriaEstado(4)
    }
  }

  /** Lo aprendido la vez anterior del código de este juego (v0.115.0). Antes de cargar el disco */
  ponerAprendido(datos: Uint8Array): void {
    if (!this.traductor || !this.m._ps2_aprende) return
    const p = this.m._malloc(datos.length)
    if (!p) return
    this.m.HEAPU8.set(datos, p)
    this.m._ps2_aprende(p, datos.length)
    this.m._free(p)
  }

  /** Lo que se sabe ya del código del juego, para guardarlo; null si no hay nada */
  leerAprendido(): Uint8Array | null {
    if (!this.traductor || !this.m._ps2_aprendido) return null
    if (this.m.ccall('ps2_estado_pedir', 'number', ['number', 'string'], [4, '']) !== 0 || this.resultadoEstado() !== 0) return null
    const p = this.m._ps2_aprendido(0) >>> 0
    const n = this.m._ps2_aprendido(1)
    return n > 12 ? this.m.HEAPU8.slice(p, p + n) : null
  }

  reiniciar(): void {
    if (this.m._ps2_reiniciar() !== 0) throw new Error(this.error() || 'Play! no ha podido reiniciar')
  }

  /** El pack de texturas en HD (v0.133.0), antes de arrancar el disco */
  ponerTexturas(p: PackPorNombre): void {
    if (!(this.m as unknown as ModuloConBuzon)._puchi_texturas_activa) return
    // Las texturas se reconocen por su contenido (PuchiTexturas), también sin el dibujo en lotes
    this.m._ps2_ajuste(38, 1)
    this.pack = p
  }
  private pack?: PackPorNombre
  private buzon?: TexturasBuzon
  /** El código del disco, como «SLUS00001» */
  private serie = ''

  descargar(): void {
    // Antes que nada, que el procesador de la consola termine él solo (v0.204.0): en el iPhone, su hilo se quedaba a veces
    // vivo después de cerrar el del motor, con toda la memoria del juego
    try {
      if (this.hilos === 2) this.m._ps2_salir?.(MS_SALIR)
    } catch {
      /* se termina el hilo del motor igualmente */
    }
    this.buzon?.cerrar()
    this.buzon = undefined
    this.lienzoGL.removeEventListener('webglcontextlost', this.alPerderContexto)
    // Play! no se puede cerrar por dentro: se suelta su tarjeta gráfica y el disco, y el módulo entero
    // se va con la memoria del hilo cuando no queda nada que lo use
    try {
      ;(this.lienzoGL.getContext('webgl2') as WebGL2RenderingContext | null)?.getExtension('WEBGL_lose_context')?.loseContext()
    } catch {
      /* sin contexto, nada */
    }
    try {
      this.m.puchiDiscos({})
    } catch {
      /* nada */
    }
    this.m._free(this.sonidoPtr)
  }

  /**
   * Los sombreadores del juego (v0.147.0): la lista de los que ha usado, 8 bytes cada uno, detrás de la versión de sus bits.
   * El iPhone se para cada vez que el juego estrena uno; con la lista de la vez anterior se preparan al abrir
   */
  escribirSombreadores(lista: FicheroSombreadores[]): void {
    const datos = lista.find((f) => f.nombre === LISTA_SOMBREADORES)?.datos
    if (!datos || datos.length < 16 || !this.m._ps2_sombreadores_usados) return
    const v = new DataView(datos.buffer, datos.byteOffset, datos.length)
    if (v.getUint32(0, true) !== this.m._ps2_sombreadores_usados(2)) return
    this.sombPrevios = datos.slice(8, 8 + Math.floor((datos.length - 8) / 8) * 8)
  }
  leerSombreadores(): FicheroSombreadores[] {
    const usados = this.m._ps2_sombreadores_usados
    const n = usados?.(1) ?? 0
    if (!usados || !n) return []
    const desde = usados(0)
    const datos = juntarSombreadores(this.m.HEAPU8.slice(desde, desde + n * 8), this.sombPrevios, usados(2))
    return [{ nombre: LISTA_SOMBREADORES, datos }]
  }
  /**
   * De los de la vez anterior: los pedidos, los usados, los usados antes de acabar, lo que se esperó al abrir y los que
   * faltaban al empezar a jugar. Y todos los que ha usado el juego en esta sesión
   */
  private esperasAntes = 0

  /**
   * Esperas que no cambian nada (v0.155.0, `nucleos/ps2/ee/EeEspera.h`): porciones del procesador por fotograma que se han
   * dado por pasadas sin ejecutar el bucle, y dónde estaba la última. Burnout 3 espera así al final de su lista de dibujo
   */
  private medidaEsperas(f: number): { esperasPuras?: number; esperaPuraDir?: string } {
    const ahora = this.m._ps2_lotes?.(12) ?? 0
    const nuevas = (ahora - this.esperasAntes) >>> 0
    this.esperasAntes = ahora
    if (!nuevas) return {}
    return { esperasPuras: Math.round(nuevas / f), esperaPuraDir: ((this.m._ps2_lotes?.(14) ?? 0) >>> 0).toString(16) }
  }

  private medidaSombreadores(): Record<string, number> {
    const u = this.m._ps2_sombreadores_usados
    if (!u) return {}
    const previos: Record<string, number> = this.sombPrevios.length ? { sombPedidos: u(3), sombPrevios: u(4), sombSinAcabar: u(5), msSombAbrir: this.msSombreadores, sombPendientes: this.sombPendientes } : {}
    return { sombUsados: u(1), ...previos }
  }
  /** Pide los de la vez anterior y espera a que estén, tres segundos como mucho; el resto se prepara mientras se juega */
  async prepararSombreadores(): Promise<void> {
    const pedir = this.m._ps2_sombreadores
    const n = this.sombPrevios.length / 8
    if (!pedir || !n) return
    const inicio = performance.now()
    const p = this.m._malloc(n * 8)
    this.m.HEAPU8.set(this.sombPrevios, p)
    let faltan = pedir(p, n)
    this.m._free(p)
    while (faltan && performance.now() - inicio < MS_SOMBREADORES) {
      await new Promise((r) => setTimeout(r, 4))
      faltan = pedir(0, 0)
    }
    this.msSombreadores = Math.round(performance.now() - inicio)
    this.sombPendientes = faltan
  }

  // Lo que la PlayStation 2 no tiene (o aún no): un solo disco, sin opciones de libretro ni trucos
  escribirSistema(): void {}
  /** «Mejorar imagen» (v0.126.0) y la resolución (v0.129.0) se cambian con el juego en marcha */
  opcion(clave: string, valor: string): void {
    if (clave === OPCION_RESOLUCION_PS2) return this.m._ps2_ajuste(52, cuartosPs2(valor))
    if (clave !== OPCION_MEJORA) return
    const { modo, ancho, alto } = leerMejora(valor)
    this.mejora = modo
    this.m._ps2_ajuste(49, ancho)
    this.m._ps2_ajuste(50, alto)
    this.m._ps2_ajuste(48, modo)
  }

  /** Cómo se está dibujando la última imagen enseñada: lo que dice el núcleo, no lo que se le ha pedido (v0.129.0) */
  imagenReal(): ImagenReal {
    return { escala: (this.m._ps2_dibujado?.(35) ?? 0) / 4, mejora: this.mejora }
  }
  private mejora = 0
  private sombPrevios = new Uint8Array(0)
  private msSombreadores = 0
  private sombPendientes = 0

  medidaBase(): { ancho: number; alto: number } {
    return { ancho: this.m._ps2_dibujado?.(33) || this.lienzoGL.width, alto: this.m._ps2_dibujado?.(34) || this.lienzoGL.height }
  }
  ponerMando(): void {}
  puntero(): void {}
  /** La lista entera, un programa por línea (v0.181.0): la coge el hilo del procesador antes de su siguiente fotograma */
  ponerTrucos(codigos: string[]): number {
    if (!this.m._ps2_trucos) return 0
    // Con ccall iría en la pila, y una lista de trucos puede no caber
    const texto = new TextEncoder().encode(codigos.map((c) => c.replace(/^#/, '')).join('\n'))
    const p = this.m._malloc(texto.length + 1)
    if (!p) return 0
    // El otro hilo puede haber ampliado la memoria: un texto de más pone al día la vista (como en memoriaEstado)
    this.m.ccall('ps2_suma', 'number', ['string'], ['x'])
    this.m.HEAPU8.set(texto, p)
    this.m.HEAPU8[p + texto.length] = 0
    this.m._ps2_trucos(p)
    this.m._free(p)
    return codigos.length
  }
  /** La suma del ejecutable del disco, en hexadecimal: así nombra PCSX2 cada versión de un juego */
  sumaDisco(): string {
    const n = (this.m._ps2_suma?.() ?? 0) >>> 0
    return n ? n.toString(16).toUpperCase().padStart(8, '0') : ''
  }
  idDisco(): string {
    return this.serie
  }
  discos(): { total: number; actual: number } {
    return { total: 0, actual: 0 }
  }
  cambiarDisco(): boolean {
    return false
  }
}
