/**
 * GameCube: Dolphin en el motor de la app. Como Play!, no es un núcleo de libretro y no pasa por el
 * puente (nucleos/puente.c): su envoltorio propio es nucleos/gc/main.cpp, con funciones `gc_*`. Este
 * adaptador le da al motor lo mismo que `Nucleo` (ver `NucleoMotor`).
 *
 * - Dolphin dibuja con WebGL 2 en su propio lienzo, de 640 x 480 por la resolución interna (x1 a x3), y
 *   estira la imagen a todo el lienzo (4:3): el motor se la lleva con transferToImageBitmap, solo cuando
 *   hay una nueva (`gc_presentadas`).
 * - El disco se monta con WORKERFS en /disco desde los ficheros de la app (OPFS): solo en el hilo del motor.
 * - Cada llamada a `gc_fotograma` es un campo de vídeo (unos 16,7 ms de la consola a 59,94 Hz); la primera
 *   arranca la consola.
 * - La partida es la tarjeta de memoria de la ranura A, en /tarjeta/A.raw.
 * - Los estados los hace Dolphin en memoria entre campos y los deja en un fichero; la app los guarda sin
 *   las páginas vacías (`comprimirEstado`).
 */
import { iguales } from './iguales'
import { leerConLector, type LectorDisco } from './lectorDisco'
import { montarEstado, ponerEstado } from './estadoComprimido'
import { EstadoARatos } from './estadoARatos'
import { zipSync } from 'fflate'
import type { NombreNucleo } from '../lib/sistemas'
import { leerMejora, OPCION_MEJORA } from '../lib/mejora'
import { OPCION_PANORAMICO_GC } from '../lib/panoramico'
import { factorGc, OPCION_RESOLUCION_GC } from '../lib/resolucion'
import type { FicheroSombreadores, ImagenReal, NucleoMotor } from './nucleo'
import { prepararNucleo } from './nucleo'
import { nombreDeHilo } from './candado'
import { formatosQueLee, TexturasBuzon, type ModuloConBuzon, type PackPorNombre } from './texturasBuzon'
import { puedeDosHilos } from './nucleoPlay'
import { SaltarSiNoLlega } from './saltarSiNoLlega'
import { palancaGc, RECORRIDO_C_GC, type CalibradoGc } from '../lib/palancaGc'
import type { InfoTraductor, ModuloConTraductor, Traductor } from './traductorGc'
import { activarTraductor, adoptarTextoDeRam, cargarTraductor, compararDol, dolEnRam, dolReconocible, leerCalientes, leerInvalidos, leerMedidasTr, medidaTraductor, revisarModulos, MEDIDA_TR, MUESTREO_HW, TABLA_CALIENTE, textoCalientes, tramosDistintos, type Tramo } from './traductorGc'
import { crearHiloTraductor, TraductorAparte } from './traductorGcAparte'
import type { AprendidoGc } from './cacheGc'
import type { MensajeAlTraductor, MensajeDelTraductor } from './traductorGc.worker'
import { enviarRegistro } from './registroHilo'

interface SistemaFicheros {
  mkdirTree(ruta: string): void
  mount(tipo: unknown, opciones: { files: File[] }, ruta: string): void
  unmount(ruta: string): void
  writeFile(ruta: string, datos: Uint8Array): void
  readFile(ruta: string): Uint8Array
  unlink(ruta: string): void
  /** Con el contenido, tal y como lo guarda el sistema de ficheros en memoria de Emscripten */
  analyzePath(ruta: string): { exists: boolean; object?: { contents?: unknown; usedBytes?: number } | null }
  readdir(ruta: string): string[]
  filesystems: { WORKERFS?: unknown }
}

interface ModuloDolphin extends ModuloConTraductor {
  ccall(nombre: string, devuelve: 'number', tipos: string[], argumentos: (number | string)[]): number
  UTF8ToString(p: number): string
  specialHTMLTargets: Record<string, unknown>
  FS: SistemaFicheros
  _gc_iniciar(ancho: number, alto: number): number
  _gc_ajuste(clave: number, valor: number): void
  /** Varios discos (v0.175.0) */
  _gc_discos(): number
  _gc_disco_puesto(): number
  _gc_disco_poner(indice: number, ya: number): number
  _gc_disco_dol(indice: number): number
  _gc_fotograma(): number
  _gc_presentadas(): number
  /** Con dos hilos (v0.81.14): lo llama el hilo de dibujo con cada imagen */
  puchiImagen?: (imagen: ImageBitmap, ancho: number, alto: number) => void
  /** El hilo de dibujo se ha quedado sin tarjeta gráfica (v0.106.0) */
  puchiContextoPerdido?: () => void
  /** Un paso del arranque, con lo hecho y el total (v0.98.1) */
  puchiPaso?: (que: string, hechas: number, total: number, hora: number) => void
  _gc_mando(botones: number, sx: number, sy: number, cx: number, cy: number, l: number, r: number): void
  _gc_audio_copiar(destino: number, max: number): number
  _gc_frecuencia(): number
  _gc_hz(): number
  _gc_tarjeta_volcar(): number
  _gc_reiniciar(): number
  _gc_trucos?(texto: number): void
  _gc_revision?(): number
  _gc_error(): number
  _gc_id(): number
  _gc_medida(cual: number): number
  /**
   * Dónde está el procesador de la consola y otros datos para el rastro (v0.81.5): 0 PC, 1 LR, 2 MSR,
   * 3 SRR0, 4 hilo del sistema en marcha, 5 parches del juego aplicados al ejecutable, 6 el juego necesita
   * la MMU. Opcional: los núcleos anteriores no la tienen.
   */
  _gc_cpu?(cual: number): number
  /** Las últimas líneas del registro de Dolphin, para el error al abrir */
  _gc_registro?(): number
  /** Para la consola antes de soltar el lienzo */
  _gc_descargar?(): void
  /** Capturar fotograma (v0.81.9): graba con el FifoRecorder de Dolphin las imágenes pedidas; 0 si empieza */
  _gc_capturar?(imagenes: number): number
  /** 0 mientras se graba, 2 escrita en /captura.dff, 3 fallo */
  _gc_captura_lista?(): number
}

/** Lienzo base: 640 x 480 (4:3); la resolución interna lo multiplica */
const ANCHO = 640
const ALTO = 480
/** Valores de sonido (estéreo intercalado) que se recogen como mucho de una vez: medio segundo a 48 kHz */
const MAX_SONIDO = 48_000
/** Donde deja Dolphin la grabación de «Capturar fotograma» (v0.81.9) */
const RUTA_CAPTURA = '/captura.dff'
/** Imágenes que se graban: la segunda tiene lo que la primera deja copiado de la imagen (efectos) */
const IMAGENES_CAPTURA = 2
const CARPETA_TARJETA = '/tarjeta'
const RUTA_TARJETA = '/tarjeta/A.raw'
/** Un campo que tarda más que esto se cuenta como parón (dos fotogramas de 60 Hz) */
const MS_PARON = 33
/** Más tiempo entre dos campos es una pausa y no cuenta para la velocidad */
const MS_PAUSA = 100
/** El código traducido: se mira si el ejecutable ya está en la memoria cada tantos campos, y hasta cuándo */
const CAMPOS_ENTRE_INTENTOS_TR = 30
/** Si ya se sabe que ese ejecutable cambia al arrancar (v0.138.0): cada pocos, durante los primeros campos */
const CAMPOS_ENTRE_PRIMEROS_TR = 3
const PRIMEROS_CAMPOS_TR = 240
/** Funciones del ejecutable que de una vez se dan por datos para las partidas siguientes, como mucho */
const MAX_TAPADOS_APRENDIDOS = 64
/** Lo más que se espera a lo aprendido otras veces, en campos */
const CAMPOS_ESPERA_APRENDIDO = 30
/**
 * Cada cuántos campos se mira la lista de módulos del juego (v0.81.11): los .rel que carga después del DOL
 * se traducen en cuanto su código lleva una revisión sin cambiar (en F-Zero GX, la carrera)
 */
const CAMPOS_ENTRE_MODULOS = 30
/** Los pasos de cada módulo que se apuntan en el registro; después, solo las cuentas de «Rendimiento» */
const PASOS_DE_MODULO = new Set(['traduciendo módulo', 'módulo traducido', 'módulo de la caché', 'reanudaciones de la vez anterior', 'caché guardada'])
const MAX_PASOS_DE_MODULO = 24
const MAX_INTENTOS_TR = 120
/**
 * A qué intento se anota en el registro que el ejecutable no aparece en la memoria (v0.81.16, unos 4 s), y las veces que se
 * vuelve a buscar en una partida si el juego cambia el código ya traducido (v0.113.0)
 */
const INTENTO_AVISO_DOL = 8
/** Con dos discos (v0.175.0), cuántas veces se pasa a buscar el ejecutable del otro antes de seguir como con uno */
const MAX_CAMBIOS_DE_DOL = 6
const MAX_CAMBIOS_DOL = 12
/** Veces que un truco puede cambiar la misma función antes de dejarla en el intérprete (los hay que la cambian con un botón) */
const MAX_CAMBIOS_TRUCO = 6
const AVISOS_CAMBIO_DOL = 4
/**
 * Si el hilo del traductor no entrega el ejecutable en este tiempo (v0.81.14), se traduce aquí, como antes: que
 * un hilo que no arranca en el iPhone no deje el juego sin traducir
 */
const MS_ESPERA_APARTE = 30_000

/**
 * Rastro del arranque (v0.81.4): en qué campos se anota y qué líneas del registro de Dolphin se copian. Si
 * iOS cierra la página al abrir un juego, el registro dice hasta dónde llegó (cada 10 campos hasta el 60
 * desde la v0.81.5: F-Zero GX se cerraba entre el 30 y el 60)
 */
const CAMPOS_RASTRO = new Set([1, 10, 20, 30, 40, 50, 60, 90, 120, 240, 600])
/**
 * Con el código traducido, desde la primera lectura del disco (v0.81.6): una línea del rastro cada
 * `CADA_RASTRO_CARGA` campos durante `CAMPOS_RASTRO_CARGA`. F-Zero GX y Eternal Darkness cierran la app
 * nada más empezar a cargar, y el rastro de cada 10 o 30 campos no decía qué pasaba justo antes.
 */
const CADA_RASTRO_CARGA = 3
const CAMPOS_RASTRO_CARGA = 90
/**
 * Memoria de Dolphin ampliada al abrir (v0.81.6), en MB por encima de los 256 iniciales (hasta 416). En el iPhone la
 * app se cerraba al empezar la carga con el código traducido, y no se cerraba en las pruebas sin él, que
 * se habían reabierto en el mismo punto (y cargar el punto ya había ampliado la memoria). Así se ve si la
 * causa es ampliarla en mitad de la carga. Lo que no se toca no ocupa memoria en el iPhone.
 */
const MB_AMPLIAR_MEMORIA = 160
const AVISO_DOLPHIN = /warning|invalid|error|unknown|panic|fail|unhandled|exception/i

/**
 * Los últimos avisos del registro de Dolphin (como mucho `max`, sin repetir), sin la hora ni el fichero
 * de Dolphin y sin las líneas que nombran el disco (llevan el nombre del fichero del juego)
 */
export function avisosDolphin(registro: string, max = 3): string[] {
  const r: string[] = []
  for (const linea of registro.split('\n').reverse()) {
    if (!AVISO_DOLPHIN.test(linea) || linea.includes('/disco')) continue
    const texto = linea
      .replace(/^\s*\d+:\d+:\d+\s+\S+:\d+\s+\w\[\w+\]:\s*/, '')
      .replace(/^\[aviso\]\s*/, '')
      .replace(/^Warning:\s*/, '')
      .trim()
      .slice(0, 160)
    if (texto && !r.includes(texto)) r.push(texto)
    if (r.length >= max) break
  }
  return r.reverse()
}

/** Donde Dolphin guarda la lista de combinaciones de sombreadores de cada juego (v0.81.15) */
const CARPETA_CACHE = '/usuario/Cache'
const ES_LISTA_SOMBREADORES = /^[\w-]+\.(uidcache|copias)$/

/** Medida acumulada del núcleo (`gc_medida`) */
const MEDIDA = { msConsola: 0, msGpu: 1, dibujos: 2, sombreadores: 3, discoKb: 4, presentadas: 5, campos: 6, dspCrc: 7, axListas: 8, aiBloques: 9, aiMax: 10, msGpuHilo: 11, msEsperaGpu: 12, dosHilos: 13, listaSombreadores: 14, msListaSombreadores: 15, kbParametros: 16, kbVertices: 17, glOrdenes: 18, sombModo: 23, sombDiferidos: 24, sombListos: 25, sombSaltados: 26, sombPendientes: 27, msSombPedir: 28, msSombConsulta: 29, msSombTerminar: 30, msSombMax: 31, sombFallidos: 32, paletas: 33, texNuevas: 34, copiasReusadas: 35, orden: 36, avisosDibujo: 37, avisosEsperados: 38, lecturasDibujo: 39, glLotes: 40, glDibujos: 41, glFundidos: 42, glSubidas: 43, listaPendientes: 44, alfaSinPoner: 45, kbSubidos: 46, msLotes: 47, msEntrega: 48, carasUnidas: 49, saltadas: 50, copiasSueltas: 51, rematadas: 52, sinAhorro: 53, escala: 57, estrenos: 58, estrenosAplazados: 59, msEstreno: 60, msEstrenoMax: 61, pasadas: 62, despertares: 70, copiasRotas: 72, apartes: 73, pegados: 74, juntados: 78, estrenosEsperados: 85, sombDirectos: 86, msSombDirectos: 87, msSombDirectosMax: 88, cortes: 89, copiasPedidas: 90, panoramico: 91, trucosCodigo: 92 } as const
/**
 * Dos hilos con las órdenes en orden (v0.95.1): lo que tarda la consola en cada orden de dibujo, en dieciseisavos de
 * lo que dice Dolphin (16: lo de siempre). Decide cuándo sabe el juego que el dibujo ha acabado
 */
const RITMO_ORDEN = 16
/** `gc_cpu` */
const CPU = { pc: 0, lr: 1, parches: 5, mmu: 6 } as const

function hex8(v: number): string {
  return (v >>> 0).toString(16).padStart(8, '0')
}

/** Medida de la resolución interna (1 a 3, en cuartos: x1,25 y x1,75 desde la v0.140.0): el lienzo de 640 x 480 multiplicado */
export function medidaLienzoGc(factor: number): { ancho: number; alto: number } {
  const f = Math.max(1, Math.min(3, Math.round(factor * 4) / 4 || 1))
  return { ancho: Math.round(ANCHO * f), alto: Math.round(ALTO * f) }
}

/**
 * Botones de la app (bits de libretro, ver `BOTON` en botones.ts) a los del mando de GameCube (los de
 * Dolphin, `PAD_BUTTON_*`). Z va en L2 de la app; L y R, en sus hombros (la pulsación completa).
 */
const A_GC: [number, number][] = [
  [6, 0x0001], // izquierda
  [7, 0x0002], // derecha
  [5, 0x0004], // abajo
  [4, 0x0008], // arriba
  [12, 0x0010], // Z
  [11, 0x0020], // R
  [10, 0x0040], // L
  [8, 0x0100], // A
  [0, 0x0200], // B
  [9, 0x0400], // X
  [1, 0x0800], // Y
  [3, 0x1000], // Start
]

export function aGc(mascara: number): number {
  let m = 0
  for (const [libretro, gc] of A_GC) if (mascara & (1 << libretro)) m |= gc
  return m
}

/**
 * Gatillo de la consola (0 a 255): lo apretado en el mando (de 0 a 1) o, si el botón está pulsado
 * del todo (en la pantalla o al fondo en el mando), entero.
 */
export function gatilloGc(analogico: number, pulsado: boolean): number {
  if (pulsado) return 255
  return Math.max(0, Math.min(255, Math.round(analogico * 255)))
}

const BIT_L = 1 << 10
const BIT_R = 1 << 11

const redondeo = (x: number, decimales = 1) => Math.round(x * 10 ** decimales) / 10 ** decimales

export class NucleoDolphin implements NucleoMotor {
  readonly nombre: NombreNucleo
  /**
   * Con dos hilos (v0.81.14, núcleo dolphin2h con la app aislada): el dibujo de Dolphin va en su propio hilo, a
   * la vez que el procesador, con su propio lienzo, y manda cada imagen en cuanto la presenta (`imagenAparte`)
   */
  readonly hilos: 1 | 2
  /**
   * Si Dolphin ha arrancado de verdad con dos hilos (tras el primer campo): un juego que Dolphin juega con uno
   * (`CPUThread = False` en sus ajustes) dibuja en este hilo y en su lienzo, como el núcleo de un hilo
   */
  private dosActivo: boolean | null = null
  get imagenAparte(): boolean {
    return this.hilos === 2 && this.dosActivo !== false
  }
  alImagenAparte: ((imagen: ImageBitmap, ancho: number, alto: number) => void) | null = null
  /** Con el juego atrasado, un campo por tanda con su imagen (v0.81.10) */
  readonly unoSiAtrasado = true
  /** Un campo por tanda, recuperando el retraso sin esperar (v0.81.12) */
  readonly unoConDeuda = true
  readonly lienzoGL: OffscreenCanvas
  /** Lo que mide la imagen sin «Mejorar imagen» (v0.126.0) */
  private base = { ancho: ANCHO, alto: ALTO }
  private readonly m: ModuloDolphin
  private readonly sonidoPtr: number
  private mascara = 0
  private palancas: [number, number, number, number] = [128, 128, 128, 128]
  /** Cómo lee el juego la palanca (v0.95.3) */
  private calibrado: CalibradoGc = 'normal'
  private gatilloL = 0
  private gatilloR = 0
  private hz = 60
  private frecuencia = 48_000
  private contextoPerdido = false
  private montado = false
  /** Si el juego tenía partida al abrirlo (para no perderla aunque Dolphin aún no haya escrito la tarjeta) */
  private partidaAlAbrir: Uint8Array | null = null
  /** La lista de sombreadores ya ha ido a «Rendimiento» (v0.81.15) */
  private listaInformada = false
  private alfaAntes = 0
  /** Cuándo empezó el primer campo (v0.98.1) */
  private horaArranque = 0
  /** KB subidos a la tarjeta gráfica y órdenes que van a WebGL, en la medida anterior (v0.81.15 y v0.117.0) */
  private kbAntes = [0, 0, 0]
  private glAntes: number[] = []
  private ahorroAntes: number[] = []
  private motivosAntes: number[] = []
  private repartoAntes: number[] = []
  private partesAntes: number[] = []
  private paletasAntes = 0
  private cortesAntes = 0
  /** Texturas creadas por Dolphin y copias del EFB reinterpretadas o con paleta reutilizadas, en la medida anterior (v0.81.20) */
  private texAntes = [0, 0]
  /** Sombreadores sin parar el juego (v0.81.17): lecturas anteriores de `gc_medida` 24 a 30 y 32 */
  private sombAntes = [0, 0, 0, 0, 0, 0, 0]
  /** Medidas para el registro: lecturas anteriores de `gc_medida` y parones */
  private antes: number[] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
  private ordenAntes: number[] = [0, 0, 0, 0]
  private parones = { sombreadores: 0, disco: 0, otros: 0, msMax: 0, mayor: '' }
  private msCampos = 0
  private camposMedidos = 0
  /** Campos desde que se abrió el juego, para el rastro del arranque */
  private camposTotales = 0
  /** El campo en que el juego leyó el disco por primera vez con el código traducido (0, aún no) */
  private campoCarga = 0
  /**
   * El código del juego traducido a WebAssembly (`traductorGc.ts`): se activa en cuanto el ejecutable está en
   * la memoria de la consola (normalmente, desde el primer campo). Si no se puede, el juego sigue con el
   * intérprete de Dolphin y el registro lo dice (`trError`).
   */
  private traductor: Traductor | null
  private intentosTr = 0
  /** El ejecutable en la memoria, distinto del del disco (v0.81.16): huella del último intento y si se ha anotado */
  private firmaDol = -1
  /** Para volver a traducir si el juego cambia el código ya traducido (v0.113.0), y cuántas veces ha pasado */
  private traductorGuardado: Traductor | null = null
  private cambiosDol = 0
  /** Las funciones que han cambiado, y las que se dejan fuera por cambiar más de una vez */
  private readonly cambiosEn = new Map<number, number>()
  private tapadosDol: Tramo[] = []
  /** Lo mismo con lo que cambian los trucos (v0.181.0): se olvida al cambiar la lista */
  private trucosCodigo = 0
  private readonly cambiosTruco = new Map<number, number>()
  private dolDelDisco: Uint8Array | null = null
  private avisoDol = false
  private textoDiferencia = ''
  private infoTr: InfoTraductor | null = null
  private errorTr = ''
  private trInformado = false
  private sinModulos = false
  /** Los módulos no se traducen porque la app se cerró la vez anterior al traducir uno (para el registro) */
  private modulosPorCierre = false
  private antesTr: number[] = []
  /**
   * La traducción en su propio hilo (v0.81.14): el ejecutable, los módulos y las continuaciones se traducen
   * sin parar el juego, y lo traducido se guarda en el iPhone para la vez siguiente. Sin ella (`gc-tr-aparte`
   * a «no» o sin hilos dentro del hilo), como antes, en este hilo.
   */
  private aparte: TraductorAparte | null = null
  private trAparte = true
  /** El campo de la revisión siguiente de los módulos con la traducción aparte */
  private revisionAparte = 0
  /** El traductor y desde cuándo se espera al hilo, por si hay que traducir aquí */
  private traductorAparte: Traductor | null = null
  private desdeAparte = 0
  private hiloRoto = false
  private raiz = ''
  /**
   * El hilo del traductor, que va cargando mientras arranca el juego, y lo que se aprendió de ese juego otras veces
   * (v0.138.0): los trozos de código que carga por su cuenta y las funciones del ejecutable que en la memoria son otra cosa
   */
  private hiloListo: Worker | null = null
  private juegoTr = ''
  private conocidoTr: AprendidoGc | null = null
  private tapadosDeDatos: Tramo[] = []
  private tapadosNuevos = false
  /** El ejecutable se busca cada pocos campos */
  private deprisaTr = false

  private constructor(m: ModuloDolphin, lienzo: OffscreenCanvas, traductor: Traductor | null, errorTr: string, hilos: 1 | 2) {
    this.m = m
    this.hilos = hilos
    this.nombre = hilos === 2 ? 'dolphin2h' : 'dolphin'
    // El hilo de dibujo manda cada imagen a este hilo con Module.puchiImagen (WebGL.cpp del parche)
    m.puchiImagen = (imagen, ancho, alto) => {
      if (this.alImagenAparte) this.alImagenAparte(imagen, ancho, alto)
      else imagen.close()
    }
    m.puchiContextoPerdido = this.alPerderContexto
    this.lienzoGL = lienzo
    this.traductor = traductor
    this.traductorGuardado = traductor
    this.errorTr = errorTr
    this.sonidoPtr = m._malloc(MAX_SONIDO * 2)
    if (!this.sonidoPtr) throw new Error('No hay memoria para abrir el juego.')
    lienzo.addEventListener('webglcontextlost', this.alPerderContexto)
  }

  /**
   * Carga Dolphin. Opciones: `gc-resolucion` (1, 1.5, 2 o 3: la resolución interna, que decide la medida del
   * lienzo), `gc-traductor` («no» para jugar con el intérprete de Dolphin, sin el código traducido),
   * `gc-modulos` («no»: el ejecutable traducido, pero no los módulos que carga el juego; la página lo pide
   * si la app se cerró la vez anterior mientras se traducía uno) y `gc-medir` («si» para las medidas finas
   * del núcleo).
   */
  static async cargar(opciones: Record<string, string> = {}): Promise<NucleoDolphin> {
    // Antes de cargar nada: sin el hilo aparte no podría leer el disco
    if (!('FileReaderSync' in globalThis)) throw new Error('La GameCube solo funciona con la emulación en un hilo aparte (Ajustes, Acerca de).')
    if (typeof OffscreenCanvas === 'undefined') throw new Error('Este aparato no puede dibujar la GameCube (sin OffscreenCanvas).')
    const prueba = new OffscreenCanvas(1, 1).getContext('webgl2')
    if (!prueba) throw new Error('Este aparato no puede dibujar la GameCube (sin WebGL 2 en el hilo del juego; hace falta una versión más reciente de iOS).')
    // Solo era para saber si hay WebGL 2: se suelta en seguida (Safari limita los contextos abiertos)
    prueba.getExtension('WEBGL_lose_context')?.loseContext()
    const raiz = `${import.meta.env.BASE_URL}nucleos/`
    const libre = opciones['gc-hilos'] === 'libre'
    const enOrden = libre || opciones['gc-hilos'] === 'orden'
    const hilos: 1 | 2 = (enOrden || opciones['gc-hilos'] === 'si') && puedeDosHilos() ? 2 : 1
    const { crear, modulo } = await prepararNucleo(hilos === 2 ? 'dolphin2h' : 'dolphin')
    let fallo: (e: unknown) => void = () => undefined
    const fallado = new Promise<never>((_, rechazar) => (fallo = rechazar))
    const creado = crear({
      locateFile: (ruta) => `${raiz}${ruta}`,
      ...(hilos === 2 ? nombreDeHilo() : {}),
      print: () => undefined,
      printErr: () => undefined,
      instantiateWasm: (imports, exito) => {
        WebAssembly.instantiate(modulo, imports).then((instancia) => exito(instancia, modulo), fallo)
        return {}
      },
    })
    const m = (await Promise.race([creado, fallado])) as unknown as ModuloDolphin
    // Memoria ampliada desde el principio: se pide a trozos hasta llegar y se suelta, y Dolphin la usa
    // después sin ampliarla (al abrir, casi todo lo inicial está libre: un solo trozo cabría dentro)
    const objetivo = (256 + MB_AMPLIAR_MEMORIA) * 1048576
    const trozos: number[] = []
    while (m.wasmMemory.buffer.byteLength < objetivo && trozos.length < 32) {
      const p = m._malloc(32 * 1048576)
      if (!p) break
      trozos.push(p)
    }
    for (const p of trozos) m._free(p)
    const factor = Number(factorGc(opciones[OPCION_RESOLUCION_GC]))
    const { ancho, alto } = medidaLienzoGc(factor)
    const lienzo = new OffscreenCanvas(ancho, alto)
    m.specialHTMLTargets['!lienzo'] = lienzo
    if (m._gc_iniciar(ancho, alto) !== 0) throw new Error(`Dolphin no puede dibujar: ${m.UTF8ToString(m._gc_error())}`)
    // Antes de arrancar el disco
    m._gc_ajuste(1, Math.max(1, Math.min(3, Math.ceil(factor))))
    // Con decimales, en centésimas; la 1 deja la entera de encima para los ajustes de Dolphin
    m._gc_ajuste(9, Math.round(Math.max(1, Math.min(3, factor)) * 100))
    m._gc_ajuste(2, opciones['gc-medir'] === 'si' ? 1 : 0)
    // Con dos hilos (v0.81.14): el hilo de dibujo se crea al arrancar la consola, en el primer campo
    if (hilos === 2) m._gc_ajuste(6, 1)
    // Y con las órdenes en orden, en los juegos que sin eso fallan (F-Zero GX, v0.95.1): manda sobre los ajustes
    // de Dolphin para el juego
    if (hilos === 2 && enOrden) m._gc_ajuste(11, RITMO_ORDEN)
    // Y sin esperar al dibujo, que va como mucho una imagen por detrás (v0.95.2)
    if (hilos === 2 && libre) m._gc_ajuste(12, 1)
    // El campo acaba en la copia de la imagen (v0.174.0): menos retraso del mando en F-Zero GX
    if (opciones['gc-corte'] === 'si') m._gc_ajuste(46, 1)
    // Panorámico forzado (v0.180.0): la escena, con un tercio más de ancho
    if (opciones[OPCION_PANORAMICO_GC] === 'si') m._gc_ajuste(47, 1)
    // Sombreadores sin parar el juego (v0.81.17)
    m._gc_ajuste(8, opciones['gc-sombreadores'] === 'no' ? 0 : 1)
    let traductor: Traductor | null = null
    let errorTr = ''
    if (opciones['gc-traductor'] !== 'no') {
      try {
        traductor = await cargarTraductor(raiz)
      } catch (e) {
        errorTr = `no se ha podido cargar el traductor (${e instanceof Error ? e.message : String(e)})`
      }
    }
    const n = new NucleoDolphin(m, lienzo, traductor, errorTr, hilos)
    n.base = { ancho, alto }
    // Pasos del arranque dentro del primer campo (v0.98.1): el motor de dibujo y cómo va la lista de gráficos
    m.puchiPaso = (que, a, b, hora) => n.pasoArranque(que, a, b, hora)
    if (opciones['gc-palanca'] === 'fzero') n.calibrado = 'fzero'
    n.libre = libre
    n.saltarSolo = opciones['gc-imagenes'] === 'todas' ? null : new SaltarSiNoLlega()
    n.sinModulos = opciones['gc-modulos'] === 'no'
    n.modulosPorCierre = n.sinModulos
    n.trAparte = opciones['gc-tr-aparte'] !== 'no' && typeof Worker !== 'undefined'
    // Para las pruebas: un hilo del traductor que falla al arrancar (la vuelta a traducir aquí)
    n.hiloRoto = opciones['gc-tr-aparte'] === 'roto'
    n.raiz = raiz
    if (traductor && n.trAparte && !n.hiloRoto) n.precargarHilo()
    return n
  }

  private precargarHilo(): void {
    try {
      const h = crearHiloTraductor(this.raiz)
      h.onmessage = (e: MessageEvent<MensajeDelTraductor>) => {
        if (e.data.tipo === 'conocido') this.conocidoTr = e.data
      }
      // Si falla antes de usarlo, se crea otro como siempre (y sin que el error llegue al hilo del juego)
      h.onerror = (e) => {
        e.preventDefault()
        h.terminate()
        if (this.hiloListo === h) this.hiloListo = null
      }
      this.hiloListo = h
    } catch {
      this.hiloListo = null
    }
  }

  /** Pide lo aprendido del juego la primera vez; falso mientras no llega */
  private aprendidoListo(): boolean {
    if (!this.hiloListo || this.conocidoTr) return true
    if (!this.juegoTr) {
      this.juegoTr = this.m.UTF8ToString(this.m._gc_id()).replace(/[^A-Za-z0-9]/g, '')
      if (!this.juegoTr) return true
      this.hiloListo.postMessage({ tipo: 'precargar', raiz: this.raiz, juego: this.juegoTr } satisfies MensajeAlTraductor)
    }
    return this.camposTotales > CAMPOS_ESPERA_APRENDIDO
  }

  /** El dibujo aparte, en orden y sin esperarlo (v0.95.2): para «Rendimiento» */
  private libre = false

  private readonly alPerderContexto = () => {
    this.contextoPerdido = true
  }

  /** El error del núcleo o, si no dice nada, la última línea de su registro */
  private error(): string {
    const e = this.m.UTF8ToString(this.m._gc_error())
    if (e) return e
    const registro = this.m._gc_registro ? this.m.UTF8ToString(this.m._gc_registro()) : ''
    return registro.trim().split('\n').pop() ?? ''
  }

  cargarJuego(): boolean {
    throw new Error('La GameCube solo abre discos.')
  }

  ponerLector(l: LectorDisco): void {
    const w = this.m.FS?.filesystems.WORKERFS
    if (w) leerConLector(w, l)
  }

  /** Monta el disco y Dolphin lo comprueba (sin arrancarlo: eso lo hace el primer fotograma). */
  cargarDisco(ficheros: File[], principal: string): boolean {
    const fs = this.m.FS
    if (!fs?.filesystems.WORKERFS) throw new Error('Este núcleo no puede abrir discos.')
    if (!('FileReaderSync' in globalThis)) throw new Error('La GameCube solo funciona con la emulación en un hilo aparte (Ajustes, Acerca de).')
    fs.mkdirTree('/disco')
    fs.mount(fs.filesystems.WORKERFS, { files: ficheros }, '/disco')
    this.montado = true
    const r = this.m.ccall('gc_arrancar', 'number', ['string'], [`/disco/${principal}`])
    if (r !== 0) throw new Error(`Dolphin no ha podido abrir el disco: ${this.error() || `error ${r}`}`)
    return true
  }

  get imagenGL(): boolean {
    return !this.imagenAparte
  }

  /** Un campo de vídeo; true si Dolphin ha dibujado una imagen nueva en el lienzo. */
  fotograma(): boolean {
    if (this.contextoPerdido) throw new Error('El iPhone ha retirado la tarjeta gráfica al juego. Vuelve a abrirlo para seguir donde lo dejaste.')
    this.m._gc_mando(this.mascara, ...this.palancas, this.gatilloL, this.gatilloR)
    const sombreadores = this.m._gc_medida(MEDIDA.sombreadores)
    const disco = this.m._gc_medida(MEDIDA.discoKb)
    const antes = this.paraElParon()
    // El primer campo arranca la consola
    const primero = this.camposTotales === 0
    if (primero) {
      this.horaArranque = Date.now()
      this.rastro('consola')
    }
    this.buzon?.poner()
    const t = performance.now()
    if (this.m._gc_fotograma() !== 0) throw new Error(this.error() || 'Dolphin se ha parado')
    const ms = performance.now() - t
    this.msCampos += ms
    this.camposMedidos++
    ++this.camposTotales
    if (this.saltarSolo) this.vigilarVelocidad(ms)
    if (this.hilos === 2 && this.dosActivo === null) this.dosActivo = this.m._gc_medida(MEDIDA.dosHilos) === 1
    if (this.infoTr && this.campoCarga === 0 && this.m._gc_medida(MEDIDA.discoKb) > 0) this.campoCarga = this.camposTotales
    const enCarga = this.campoCarga > 0 && this.camposTotales - this.campoCarga <= CAMPOS_RASTRO_CARGA && (this.camposTotales - this.campoCarga) % CADA_RASTRO_CARGA === 0
    if (CAMPOS_RASTRO.has(this.camposTotales) || enCarga) this.rastro(CAMPOS_RASTRO.has(this.camposTotales) ? 'campo' : 'carga', { msCampo: Math.round(ms) })
    // El primero no es un parón: lo que tarda va en «Juego abierto»
    if (ms > MS_PARON && !primero) {
      // Por qué ha tardado: un efecto gráfico nuevo (su programa de WebGL), el disco u otra cosa
      if (this.m._gc_medida(MEDIDA.sombreadores) !== sombreadores) this.parones.sombreadores++
      else if (this.m._gc_medida(MEDIDA.discoKb) !== disco) this.parones.disco++
      else this.parones.otros++
      if (ms > this.parones.msMax) {
        this.parones.msMax = ms
        // De dónde sale el más largo (v0.105.0): espera al hilo de dibujo, bloques que ha hecho Dolphin sin traducir, disco y
        // dónde ha acabado el procesador de la consola. Desde la v0.171.0, también los ms de los estrenos y de los sombreadores
        // propios de Dolphin
        const [espera, gpu, bloques, estrenos, propios] = this.paraElParon().map((v, i) => Math.round(v - antes[i]))
        const kb = Math.round(this.m._gc_medida(MEDIDA.discoKb) - disco)
        this.parones.mayor = `campo ${this.camposTotales}, espera ${espera}, dibujo ${gpu}, estrenos ${estrenos}, propios ${propios}, bloques ${bloques}, disco ${kb}${this.m._gc_cpu ? `, pc ${hex8(this.m._gc_cpu(CPU.pc))}` : ''}`
      }
    }
    if (this.traductor) this.probarTraductor()
    else if (this.aparte) this.seguirAparte()
    else if (this.infoTr && this.camposTotales % CAMPOS_ENTRE_MODULOS === 0) this.revisarModulos()
    // Con dos hilos, la imagen no está en este lienzo: llega aparte (alImagenAparte)
    return this.m._gc_presentadas() > 0 && !this.imagenAparte
  }

  private paraElParon(): number[] {
    return [this.m._gc_medida(MEDIDA.msEsperaGpu), this.m._gc_medida(MEDIDA.msGpu), this.infoTr ? this.m._gc_tr_medida(MEDIDA_TR.bloquesInt) : 0, this.m._gc_medida(MEDIDA.msEstreno), this.m._gc_medida(MEDIDA.msSombDirectos)]
  }

  /** Activa el código traducido cuando el ejecutable del disco ya está en la memoria de la consola */
  private probarTraductor(): void {
    const traductor = this.traductor
    if (!traductor) return
    if (!this.aprendidoListo()) return
    // Las que en otras partidas estaban en una página de datos, fuera desde el principio
    if (this.conocidoTr?.tapados.length && !this.tapadosDeDatos.length) {
      this.tapadosDeDatos = this.conocidoTr.tapados
      this.tapadosDol.push(...this.tapadosDeDatos)
      this.deprisaTr = true
    }
    // Comparar el ejecutable (más de 1 MB) en cada campo sería trabajo de más
    if (this.intentosTr++ % (this.deprisaTr && this.intentosTr < PRIMEROS_CAMPOS_TR ? CAMPOS_ENTRE_PRIMEROS_TR : CAMPOS_ENTRE_INTENTOS_TR) !== 0) return
    const talCual = dolEnRam(this.m)
    if (talCual && this.tapadosDol.length) this.adoptar()
    if (!talCual && !this.dolCambiadoPorElJuego()) {
      if (this.intentosTr > CAMPOS_ENTRE_INTENTOS_TR * INTENTO_AVISO_DOL && this.otroDol()) return
      if (this.intentosTr > CAMPOS_ENTRE_INTENTOS_TR * MAX_INTENTOS_TR) {
        this.traductor = null
        this.errorTr = this.m._gc_dol_tam() < 0x100 ? 'el disco no tiene ejecutable que traducir' : `el ejecutable no aparece en la memoria${this.textoDiferencia}`
        this.hiloListo?.terminate()
        this.hiloListo = null
      }
      return
    }
    this.traductor = null
    // Con la MMU (la piden unos pocos juegos en sus ajustes de Dolphin), el código traducido, que va
    // directo a la RAM, no vale: ese juego sigue con Dolphin
    if (this.m._gc_cpu?.(CPU.mmu)) {
      this.errorTr = 'el juego necesita la MMU de la consola'
      this.hiloListo?.terminate()
      this.hiloListo = null
      this.rastro('sin traducir', { trError: this.errorTr })
      return
    }
    this.rastro('traduciendo', { dolKb: Math.round(this.m._gc_dol_tam() / 1024), aparte: this.trAparte ? 1 : 0 })
    if (this.trAparte) {
      try {
        // Hasta que llegue lo traducido, el juego sigue con el intérprete de Dolphin
        const roto = this.hiloRoto ? () => new Worker(URL.createObjectURL(new Blob(['throw new Error("hilo roto (prueba)")'], { type: 'text/javascript' }))) : undefined
        this.aparte = TraductorAparte.iniciar(this.m, traductor, { raiz: this.raiz, sinModulos: this.sinModulos, crearHilo: roto ?? (this.hiloListo ? () => this.hiloListo! : undefined), juego: this.juegoTr, conocido: this.conocidoTr, tapados: this.tapadosNuevos ? this.tapadosDeDatos : undefined, alAviso: (paso, datos) => this.rastro(paso, datos) })
        this.hiloListo = null
        this.traductorAparte = traductor
        this.desdeAparte = performance.now()
        return
      } catch (e) {
        // Sin hilo para el traductor: como antes, aquí
        this.aparte = null
        this.hiloListo?.terminate()
        this.hiloListo = null
        this.rastro('traductor sin hilo', { trError: e instanceof Error ? e.message : String(e) })
      }
    }
    this.traducirAqui(traductor)
  }

  /**
   * Un juego que cambia algo de su propio código al arrancar (v0.81.16; Mario Power Tennis nunca aparecía tal
   * cual y se quedaba sin traducir): si es poco y no cambia en dos intentos seguidos, se traduce lo que hay en
   * la memoria, que es lo que hace Dolphin. Si después lo vuelve a cambiar, TraducidoComprobar lo ve y todo
   * vuelve a Dolphin, como siempre. El registro dice qué no coincide.
   */
  private dolCambiadoPorElJuego(): boolean {
    const c = compararDol(this.m)
    if (!c || !c.codigo) return false
    const datos = { trPalabras: c.distintas, trPalabrasTexto: c.bytes >> 2, trCeros: c.ceros, trSecciones: c.secciones, trPrimera: c.primera.toString(16), trCodigoKb: c.codigo >> 10, trIgualKb: c.iguales >> 10, trTapadas: c.tapadas }
    this.textoDiferencia = ` (${c.distintas} de ${c.bytes >> 2} palabras distintas, la primera en ${datos.trPrimera})`
    if (!dolReconocible(c)) {
      // Muy distinto: aún no está cargado u otro ejecutable. Se anota una vez, a los pocos segundos
      if (!this.avisoDol && this.intentosTr > CAMPOS_ENTRE_INTENTOS_TR * INTENTO_AVISO_DOL) {
        this.avisoDol = true
        this.rastro('ejecutable sin encontrar', datos)
      }
      this.firmaDol = -1
      return false
    }
    if (c.firma !== this.firmaDol) {
      this.firmaDol = c.firma
      return false
    }
    this.adoptar()
    if (this.cambiosDol <= AVISOS_CAMBIO_DOL) this.rastro('ejecutable cambiado por el juego', datos)
    return true
  }

  /** Pone en la copia del ejecutable lo que hay en la memoria. La del disco se guarda: si el juego cambia algo, se parte de ella */
  private adoptar(): void {
    const p = this.m._gc_dol() >>> 0
    this.dolDelDisco ??= this.m.HEAPU8.slice(p, p + this.m._gc_dol_tam())
    adoptarTextoDeRam(this.m, this.tapadosDol)
  }

  /** Traduce el ejecutable en este hilo, con el juego parado mientras dura (como hasta la v0.81.13) */
  private traducirAqui(traductor: Traductor): void {
    try {
      this.infoTr = activarTraductor(this.m, traductor)
      this.antesTr = leerMedidasTr(this.m)
      const i = this.infoTr
      this.rastro('traducido', { trFunciones: i.funciones, trKbModulo: i.kbModulo, trMsTraducir: i.msTotal, trMsCompilar: i.msCompilar, ...(this.modulosPorCierre ? { trModulos: 'no (la app se cerró al traducir uno)' } : {}) })
    } catch (e) {
      this.errorTr = e instanceof Error ? e.message : String(e)
      this.rastro('sin traducir', { trError: this.errorTr })
    }
  }

  /** Con la traducción aparte: recoge el ejecutable traducido cuando llega y revisa los módulos */
  private seguirAparte(): void {
    const a = this.aparte
    if (!a) return
    if (a.distintas.length || (this.infoTr && !this.m._gc_tr_activo())) {
      this.codigoCambiado(a)
      return
    }
    if (!this.infoTr) {
      if (a.info) {
        this.traductorAparte = null
        this.infoTr = a.info
        this.antesTr = leerMedidasTr(this.m)
        // La primera revisión de los módulos, al momento: al seguir una partida, el del juego ya está cargado y,
        // si está en la caché, se pone en seguida
        this.revisionAparte = this.camposTotales
      } else if (a.error || performance.now() - this.desdeAparte > MS_ESPERA_APARTE) {
        // El hilo ha fallado o no contesta: se traduce aquí
        const motivo = a.error || 'el hilo del traductor no ha contestado'
        const traductor = this.traductorAparte
        a.cerrar()
        this.aparte = null
        this.traductorAparte = null
        this.rastro('traductor sin hilo', { trError: motivo })
        if (traductor) this.traducirAqui(traductor)
        return
      }
      if (!this.infoTr) return
    }
    if (this.sinModulos || this.camposTotales < this.revisionAparte) return
    this.revisionAparte = this.camposTotales + CAMPOS_ENTRE_MODULOS
    try {
      const c = a.revisar((mod) =>
        this.rastro('traduciendo módulo', { trModulo: mod.id, trModuloKb: Math.round(mod.textos.reduce((s, t) => s + t.tam, 0) / 1024), juego: this.m.UTF8ToString(this.m._gc_id()), aparte: 1 }),
      )
      if (c.quitados.length) this.rastro('módulo quitado', { trQuitados: c.quitados.join(',') })
    } catch (e) {
      this.sinModulos = true
      this.rastro('módulo sin traducir', { trError: e instanceof Error ? e.message : String(e) })
    }
  }

  /**
   * El juego ha cambiado código que ya estaba traducido y Dolphin lo ha apagado (TraducidoComprobar), o algo de lo traducido
   * no está así en la memoria (`distintas`). Se vuelve a traducir el ejecutable como está ahora (v0.113.0); antes, el resto de
   * la partida iba con el intérprete. Lo que cambia por segunda vez no es código que se pueda traducir: sin ello
   */
  private codigoCambiado(a: TraductorAparte): void {
    const distintas = a.distintas
    const dir = this.m._gc_tr_medida(MEDIDA_TR.cambioDir) >>> 0
    a.cerrar()
    this.aparte = null
    this.traductorAparte = null
    // Lo que cambia un truco no es que el juego no pare de cambiar: ni cuenta ni se queda en el intérprete a la segunda
    const trucos = this.m._gc_medida(MEDIDA.trucosCodigo)
    const deTruco = trucos > this.trucosCodigo
    this.trucosCodigo = trucos
    if (!deTruco) this.cambiosDol++
    // Lo que ni cogiéndolo de la memoria queda igual está en una página de datos: fuera a la primera
    if (distintas.length) this.adoptar()
    const datos = new Set(tramosDistintos(this.m, distintas))
    for (const t of distintas.length ? distintas : a.funcionesEn(dir)) {
      const cuenta = deTruco ? this.cambiosTruco : this.cambiosEn
      const veces = (cuenta.get(t.dir) ?? 0) + 1
      cuenta.set(t.dir, veces)
      if (veces > (deTruco ? MAX_CAMBIOS_TRUCO : 1) || datos.has(t)) this.tapadosDol.push(t)
    }
    // Si son muchas, el juego estaba a medias de algo: solo para esta partida
    if (datos.size && datos.size <= MAX_TAPADOS_APRENDIDOS) {
      this.tapadosDeDatos = [...this.tapadosDeDatos, ...datos]
      this.tapadosNuevos = true
    }
    // Se vuelve a buscar el ejecutable desde la copia del disco: el juego puede haberse reiniciado o venir de un estado
    if (this.dolDelDisco) this.m.HEAPU8.set(this.dolDelDisco, this.m._gc_dol() >>> 0)
    const sigue = this.cambiosDol <= MAX_CAMBIOS_DOL && !!this.traductorGuardado
    if (this.cambiosDol <= AVISOS_CAMBIO_DOL || !sigue)
      this.rastro('el juego ha cambiado su código', { trCambio: hex8(distintas[0]?.dir ?? dir), trDistintas: distintas.length, trVeces: this.cambiosDol, trTapadas: this.tapadosDol.length })
    this.infoTr = null
    if (!sigue) {
      this.errorTr = 'el juego no deja de cambiar su código'
      return
    }
    this.traductor = this.traductorGuardado
    // Unos campos después, por si aún lo está cambiando (si solo sobraban funciones, en seguida, v0.138.0)
    this.intentosTr = 1
    this.deprisaTr = datos.size > 0
    if (this.trAparte && !this.hiloRoto) {
      this.precargarHilo()
      if (this.juegoTr) this.hiloListo?.postMessage({ tipo: 'precargar', raiz: this.raiz, juego: this.juegoTr } satisfies MensajeAlTraductor)
    }
    this.firmaDol = -1
    this.avisoDol = false
  }

  /** Traduce los módulos nuevos del juego y quita los que ya no están (v0.81.11) */
  private revisarModulos(): void {
    if (this.sinModulos) return
    try {
      // Justo antes de traducir uno: si la app se cierra ahí, la página lo sabrá al volver (cierreGc.ts)
      const c = revisarModulos(this.m, (mod) =>
        this.rastro('traduciendo módulo', { trModulo: mod.id, trModuloKb: Math.round(mod.textos.reduce((a, t) => a + t.tam, 0) / 1024), juego: this.m.UTF8ToString(this.m._gc_id()) }),
      )
      if (c.traducido) {
        const t = c.traducido
        this.rastro('módulo traducido', { trModulo: t.id, trModuloKb: t.kbTexto, trModuloFunciones: t.funciones, trModuloKbWasm: t.kbModulo, trModuloMs: t.msTraducir, trModuloMsCompilar: t.msCompilar })
      }
      if (c.quitados.length) this.rastro('módulo quitado', { trQuitados: c.quitados.join(',') })
      if (c.error) this.rastro('módulo sin traducir', { trError: c.error })
    } catch (e) {
      // Algo inesperado al leer la lista: el juego sigue con lo que ya está traducido
      this.sinModulos = true
      this.rastro('módulo sin traducir', { trError: e instanceof Error ? e.message : String(e) })
    }
  }

  /**
   * Un paso dentro del primer campo, que dura lo que tarda en arrancar la consola (v0.98.1). El hilo está ocupado y el
   * núcleo, a medias: la línea sale al momento y sin preguntarle nada
   */
  private pasoArranque(que: string, hechas: number, total: number, hora: number): void {
    enviarRegistro('Arranque de GameCube', { paso: que, ...(total ? { listaListas: hechas, listaSombreadores: total } : hechas ? { instrucciones: hechas } : {}), ms: Math.round(hora - this.horaArranque) })
  }

  /**
   * Una línea del rastro del arranque (v0.81.4): lo acumulado desde que se abrió el juego, sin tocar las
   * medidas de «Rendimiento», y los últimos avisos de Dolphin
   */
  private pasosDeModulo = 0
  private rastro(paso: string, extra: Record<string, number | string> = {}): void {
    try {
      const m = this.m
      const datos: Record<string, number | string> = {
        paso,
        campos: m._gc_medida(MEDIDA.campos),
        memMb: Math.round(m.wasmMemory.buffer.byteLength / 1048576),
        imagenes: m._gc_medida(MEDIDA.presentadas),
        dibujos: m._gc_medida(MEDIDA.dibujos),
        sombreadores: m._gc_medida(MEDIDA.sombreadores),
        discoKb: Math.round(m._gc_medida(MEDIDA.discoKb)),
        ...extra,
      }
      // La lista de sombreadores de la vez anterior, preparada al arrancar (v0.81.15)
      const lista = m._gc_medida(MEDIDA.listaSombreadores)
      if (lista > 0) {
        datos.listaSombreadores = lista
        datos.msListaSombreadores = Math.round(m._gc_medida(MEDIDA.msListaSombreadores))
        // Las que siguen de fondo (v0.98.1)
        const faltan = m._gc_medida(MEDIDA.listaPendientes)
        if (faltan > 0) datos.listaPendientes = faltan
      }
      const copias = m._gc_medida(MEDIDA.copiasPedidas)
      if (copias > 0) datos.copiasPedidas = copias
      if (m._gc_cpu) {
        // Dónde está la consola (v0.81.5): si el juego se queda o se cierra, en qué parte de su código
        datos.pc = hex8(m._gc_cpu(CPU.pc))
        datos.lr = hex8(m._gc_cpu(CPU.lr))
        const parches = m._gc_cpu(CPU.parches)
        if (parches) datos.parches = parches
      }
      if (this.infoTr) {
        // Lo acumulado desde que se activó el código traducido
        const t = medidaTraductor(leerMedidasTr(m), [], 1)
        for (const k of ['trPct', 'trEntradas', 'trNoSoportadas', 'trBloquesDolphin', 'trPausas', 'trContinuaciones', 'trEsperas', 'trLecturasHw', 'trEscriturasHw', 'trInvalidadas', 'trCambio'])
          if (t[k] !== undefined) datos[k] = t[k]
      }
      const avisos = m._gc_registro ? avisosDolphin(m.UTF8ToString(m._gc_registro())) : []
      avisos.forEach((a, i) => (datos[`dolphin${i + 1}`] = a))
      // Con decenas de módulos (Twilight Princess), sus pasos llenaban el registro (v0.130.0)
      const deModulo = PASOS_DE_MODULO.has(paso) && ++this.pasosDeModulo > MAX_PASOS_DE_MODULO
      enviarRegistro('Arranque de GameCube', datos, deModulo)
    } catch {
      // El rastro no puede parar el juego
    }
  }

  get fps(): number {
    return this.hz
  }

  get frecuenciaAudio(): number {
    return this.frecuencia
  }

  avCambiado(): boolean {
    const hz = this.m._gc_hz() || 60
    const frecuencia = this.m._gc_frecuencia() || 48_000
    if (hz === this.hz && frecuencia === this.frecuencia) return false
    this.hz = hz
    this.frecuencia = frecuencia
    return true
  }

  botones(mascara: number): void {
    this.mascara = aGc(mascara)
    // L y R pulsados del todo (en la pantalla o al fondo en el mando): gatillo entero
    this.ultimaMascara = mascara
    this.actualizarGatillos()
    this.m._gc_mando(this.mascara, ...this.palancas, this.gatilloL, this.gatilloR)
  }

  private ultimaMascara = 0
  private analogicoL = 0
  private analogicoR = 0

  private actualizarGatillos(): void {
    this.gatilloL = gatilloGc(this.analogicoL, !!(this.ultimaMascara & BIT_L))
    this.gatilloR = gatilloGc(this.analogicoR, !!(this.ultimaMascara & BIT_R))
  }

  /** La consola, sin lo que espera al dibujo, y con dos hilos el dibujo (v0.134.0) */
  trabajos(): number[] {
    const m = (i: number) => this.m._gc_medida(i) || 0
    return this.imagenAparte ? [m(MEDIDA.msConsola) - m(MEDIDA.msEsperaGpu), m(MEDIDA.msGpuHilo)] : [m(MEDIDA.msConsola)]
  }

  /** Ahorrar batería (v0.122.0): en un juego a 60 imágenes por segundo, Dolphin dibuja una de cada dos */
  ponerAhorro(activo: boolean): void {
    this.ahorroPedido = activo
    this.aplicarAhorro()
  }

  private ahorroPedido = false
  private sirveAntes = { saltadas: 0, campos: 0 }

  /**
   * Si el ahorro está quitando dibujo (v0.155.0): de los campos hechos desde la última pregunta, en cuántos no se ha dibujado
   * la imagen. Beyond Good & Evil no borra la pantalla entre una imagen y la siguiente y no se puede saltar ninguna: con el
   * ahorro puesto, el trabajo de dos campos iba seguido cada 33 ms y el juego bajaba de 56 a 54 imágenes por segundo
   */
  ahorroSirve(): boolean | undefined {
    const saltadas = this.m._gc_medida(MEDIDA.saltadas)
    const campos = this.m._gc_medida(MEDIDA.campos)
    const d = { saltadas: saltadas - this.sirveAntes.saltadas, campos: campos - this.sirveAntes.campos }
    this.sirveAntes = { saltadas, campos }
    if (!this.ahorroPedido || d.campos < 120) return undefined
    return d.saltadas * 5 >= d.campos
  }
  /** Lo mismo, si el juego no llega a su velocidad (v0.123.0) */
  private saltarSolo: SaltarSiNoLlega | null = null
  private tandaCampos = { campos: 0, ms: 0, reloj: 0, antes: [0, 0, 0, 0] }
  private finCampo = 0

  private aplicarAhorro(): void {
    this.m._gc_ajuste(18, this.ahorroPedido || this.saltarSolo?.activo ? 1 : 0)
  }

  private vigilarVelocidad(ms: number): void {
    const t = this.tandaCampos
    t.ms += ms
    // El tiempo de verdad, sin las pausas
    const fin = performance.now()
    t.reloj += Math.min(fin - this.finCampo, ms + MS_PAUSA)
    this.finCampo = fin
    if (++t.campos < 2 * this.hz) return
    const ahora = [MEDIDA.msEsperaGpu, MEDIDA.msGpu, MEDIDA.msGpuHilo, MEDIDA.saltadas].map((i) => this.m._gc_medida(i) || 0)
    const [espera, gpu, gpuHilo, saltadas] = ahora.map((v, k) => (v - t.antes[k]) / t.campos)
    const campo = 1000 / this.hz
    const tardado = t.ms / t.campos
    // Dibujándolas todas, tantas veces más dibujo como imágenes dibujadas faltan: 2 si se salta la mitad. Con dos hilos va a la
    // vez que el procesador, que lo espera; con uno, detrás
    const mas = 1 / (1 - Math.min(saltadas, 0.6))
    const entero = this.imagenAparte ? Math.max(tardado + espera * (mas - 1), gpuHilo * mas) : tardado + gpu * (mas - 1)
    const velocidad = (t.campos * campo) / t.reloj
    const primera = !t.antes[1]
    this.tandaCampos = { campos: 0, ms: 0, reloj: 0, antes: ahora }
    // La primera lleva el arranque
    if (primera || this.ahorroPedido) return
    const antes = this.saltarSolo!.activo
    if (this.saltarSolo!.tanda({ carga: tardado / campo, cargaEntera: entero / campo, saltadas, velocidad }) !== antes) this.aplicarAhorro()
  }

  /** Gatillos analógicos de un mando físico, de 0 a 1 */
  gatillos(l: number, r: number): void {
    this.analogicoL = l
    this.analogicoR = r
    this.actualizarGatillos()
  }

  palanca(x: number, y: number): void {
    const p = palancaGc(x, y, this.calibrado)
    this.palancas[0] = p[0]
    this.palancas[1] = p[1]
  }

  /** La palanca C */
  palancaDerecha(x: number, y: number): void {
    const p = palancaGc(x, y, this.calibrado, RECORRIDO_C_GC)
    this.palancas[2] = p[0]
    this.palancas[3] = p[1]
  }

  video(): null {
    return null
  }

  /** Sonido de lo que va de campo, estéreo intercalado. Vista sobre la memoria del núcleo. */
  audio(): Int16Array {
    const n = this.m._gc_audio_copiar(this.sonidoPtr, MAX_SONIDO)
    return new Int16Array(this.m.HEAPU8.buffer, this.sonidoPtr, n)
  }

  /**
   * La tarjeta de memoria, o null si el juego aún no ha guardado nada. Sin partida al abrir, Dolphin crea
   * una tarjeta recién formateada: mientras siga igual no es una partida (si no, todos los juegos tendrían
   * una de 2 MB sin haber guardado).
   */
  leerPartida(): { datos: Uint8Array } | null {
    let tarjeta: Uint8Array | null = null
    try {
      if (this.m._gc_tarjeta_volcar() > 0) tarjeta = this.verTarjeta()
    } catch {
      /* sin tarjeta todavía */
    }
    // Antes de que Dolphin abra la tarjeta, la que había
    if (!tarjeta) return this.partidaAlAbrir ? { datos: this.partidaAlAbrir } : null
    // La misma que la vez anterior (v0.138.0): se devuelve aquella, que el motor ya ha visto (`partidaVista`), sin copiarla
    if (this.tarjetaLeida && iguales(tarjeta, this.tarjetaLeida)) return { datos: this.tarjetaLeida }
    if (!this.partidaAlAbrir) {
      this.tarjetaNueva ??= tarjeta.slice()
      if (iguales(tarjeta, this.tarjetaNueva)) return null
      // Ya hay algo guardado: desde aquí, la tarjeta es la partida
      this.partidaAlAbrir = tarjeta.slice()
    }
    this.tarjetaLeida = tarjeta.slice()
    return { datos: this.tarjetaLeida }
  }

  private tarjetaLeida: Uint8Array | null = null

  /** La tarjeta en el sistema de ficheros del módulo, sin copiarla si se puede: son 2 MB y se mira cada segundo */
  private verTarjeta(): Uint8Array | null {
    const { exists, object } = this.m.FS.analyzePath(RUTA_TARJETA)
    if (!exists) return null
    if (object?.contents instanceof Uint8Array && object.usedBytes) return object.contents.subarray(0, object.usedBytes)
    return this.m.FS.readFile(RUTA_TARJETA)
  }

  /** La tarjeta recién creada por Dolphin, cuando el juego no tenía partida */
  private tarjetaNueva: Uint8Array | null = null

  /** Deja la tarjeta guardada donde la busca Dolphin. Después de comprobar el disco y antes del primer fotograma. */
  escribirPartida(datos: Uint8Array): void {
    this.m.FS.mkdirTree(CARPETA_TARJETA)
    this.m.FS.writeFile(RUTA_TARJETA, datos)
    this.partidaAlAbrir = datos.slice()
  }

  private borrar(ruta: string): void {
    try {
      this.m.FS.unlink(ruta)
    } catch {
      /* sin el fichero, nada */
    }
  }

  /** Los estados van por la memoria del núcleo (v0.235.0). El texto de más pone al día la vista, que puede haber crecido en el otro hilo */
  private memoriaEstado(que: number, n = 0): number {
    return this.m.ccall('gc_estado_memoria', 'number', ['number', 'number', 'string'], [que, n, 'x']) >>> 0
  }
  private trozo(p: number, n: number): Uint8Array {
    return this.m.HEAPU8.subarray(p, p + n)
  }
  /** Son 92 MB: lo de «Deshacer» no va a ratos, que a la vez que el estado que se carga serían el doble y esa memoria ya no vuelve */
  private readonly aRatos = new EstadoARatos({
    copiar: () => this.memoriaEstado(0) === 0,
    comprimir: (ms) => this.memoriaEstado(1, ms),
    recoger: () => montarEstado(this.memoriaEstado(2), this.trozo(this.memoriaEstado(4), this.memoriaEstado(5)), this.trozo(this.memoriaEstado(6), this.memoriaEstado(3))),
    soltar: () => this.memoriaEstado(7),
  })

  copiarEstado(): boolean {
    return this.aRatos.copiar()
  }
  seguirEstado(ms: number): Uint8Array | null | undefined {
    return this.aRatos.seguir(ms)
  }

  guardarEstado(): Uint8Array | null {
    this.aRatos.acabar()
    const otra = this.aRatos.sacar()
    try {
      return this.aRatos.copiar() ? (this.aRatos.seguir(60_000) ?? null) : null
    } finally {
      this.aRatos.dejar(otra)
    }
  }

  cargarEstado(datos: Uint8Array): boolean {
    this.aRatos.acabar()
    try {
      const puesto = ponerEstado(datos, (tam) => {
        const p = this.memoriaEstado(8, tam)
        return p ? this.trozo(p, tam) : null
      })
      if (!puesto || this.m.ccall('gc_estado_cargar', 'number', ['string'], ['']) !== 0) return false
      // El código que había cargado el juego puede ser otro (v0.113.0): fuera antes de seguir, sin esperar a la revisión
      if (this.infoTr && !this.sinModulos) this.aparte?.revisar()
      return true
    } finally {
      this.memoriaEstado(7)
    }
  }

  reiniciar(): void {
    if (this.m._gc_reiniciar() !== 0) throw new Error(this.error() || 'Dolphin no ha podido reiniciar')
  }

  /**
   * Capturar fotograma (v0.81.9): el grabador de Dolphin (FifoRecorder) guarda lo que la consola manda a la
   * tarjeta gráfica en dos imágenes, con los registros y la memoria que usa. Se reproduce fuera con el
   * FifoPlayer de Dolphin para ver los fallos de dibujo. Lleva las texturas del juego: solo para el chat
   */
  pedirCaptura(): boolean {
    return this.m._gc_capturar?.(IMAGENES_CAPTURA) === 0
  }

  /** La grabación en un .zip comprimido (`captura.dff`), cuando está escrita; null mientras no lo está */
  recogerCaptura(): Uint8Array | null {
    const r = this.m._gc_captura_lista?.() ?? 3
    if (r === 0) return null
    if (r !== 2) throw new Error(`No se ha podido capturar el fotograma: ${this.error()}`)
    const dff = this.m.FS.readFile(RUTA_CAPTURA)
    this.borrar(RUTA_CAPTURA)
    return zipSync({ [`captura-${this.idDisco()}.dff`]: [dff, { level: 6 }] })
  }

  /** El código del disco («GFZE01») */
  idDisco(): string {
    return this.m.UTF8ToString(this.m._gc_id())
  }

  /**
   * Medidas para el registro, por campo desde la última vez: lo que tarda la consola (`msConsola`, todo lo
   * de dentro), la tarjeta gráfica (`msGpu`) y el resto (`msCpu`), dibujos, sombreadores nuevos, KB leídos
   * del disco, imágenes por campo y los parones (campos de más de 33 ms) según su causa.
   */
  medida(): Record<string, number | string> {
    const ahora = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((i) => (i === MEDIDA.aiMax ? 0 : this.m._gc_medida(i)))
    const d = ahora.map((v, i) => v - (this.antes[i] ?? 0))
    this.antes = ahora
    const f = Math.max(1, d[MEDIDA.campos])
    // Con dos hilos (v0.81.14): msGpu es lo que trabaja el hilo de dibujo, a la vez que el procesador;
    // msEsperaGpu, lo que el procesador lo espera (dentro de msConsola), y msCpu, el resto de msConsola
    const dos = this.imagenAparte
    const msGpu = dos ? d[MEDIDA.msGpuHilo] : d[MEDIDA.msGpu]
    const msNoCpu = dos ? d[MEDIDA.msEsperaGpu] + d[MEDIDA.msGpu] : d[MEDIDA.msGpu]
    const r: Record<string, number | string> = {
      ...this.buzon?.medida(),
      campos: d[MEDIDA.campos],
      msConsola: redondeo(d[MEDIDA.msConsola] / f),
      msCpu: redondeo(Math.max(0, d[MEDIDA.msConsola] - msNoCpu) / f),
      msGpu: redondeo(msGpu / f),
      dibujos: Math.round(d[MEDIDA.dibujos] / f),
      sombreadores: d[MEDIDA.sombreadores],
      discoKb: Math.round(d[MEDIDA.discoKb]),
      imagenesPorCampo: redondeo(d[MEDIDA.presentadas] / f, 2),
      msCampo: this.camposMedidos ? redondeo(this.msCampos / this.camposMedidos) : 0,
      paronSombreadores: this.parones.sombreadores,
      paronDisco: this.parones.disco,
      paronOtros: this.parones.otros,
      msParonMax: Math.round(this.parones.msMax),
      ...(this.parones.mayor ? { paronMax: this.parones.mayor } : {}),
      // Memoria de Dolphin (v0.81.2): iOS cierra la app si la página pide demasiada
      memMb: Math.round(this.m.wasmMemory.buffer.byteLength / 1048576),
      // Sonido (v0.81.8): el microcódigo del DSP (CRC), las listas de AX por campo, los bloques del DMA de
      // sonido por campo (unos 133 a 60 campos) y el mayor valor que llevaban (0 es silencio)
      dspUcode: ahora[MEDIDA.dspCrc] ? (ahora[MEDIDA.dspCrc] >>> 0).toString(16).padStart(8, '0') : '-',
      axListas: redondeo(d[MEDIDA.axListas] / f, 2),
      aiBloques: redondeo(d[MEDIDA.aiBloques] / f, 1),
      aiMax: this.m._gc_medida(MEDIDA.aiMax),
    }
    // Lo subido a la tarjeta gráfica por campo (v0.81.15): parámetros de los sombreadores y vértices
    const kb = [this.m._gc_medida(MEDIDA.kbParametros), this.m._gc_medida(MEDIDA.kbVertices), this.m._gc_medida(MEDIDA.glOrdenes)]
    r.kbParametros = Math.round((kb[0] - this.kbAntes[0]) / f)
    r.kbVertices = Math.round((kb[1] - this.kbAntes[1]) / f)
    // Y las órdenes que van a WebGL en total (v0.117.0): en Safari, cada una cuesta
    r.glOrdenes = Math.round((kb[2] - this.kbAntes[2]) / f)
    this.kbAntes = kb
    // Órdenes de dibujo por lotes (v0.95.3): los lotes que se mandan a WebGL, los dibujos que llevan, los que se han juntado
    // con el anterior y las subidas de vértices, índices y parámetros (antes, tres por dibujo), por campo. Y las veces
    // que solo cambiaba la cara que se descarta, que ya no parten el dibujo (v0.117.0). glPasadas, los cambios de destino
    // (v0.138.0): en el iPhone, cada uno carga y guarda la imagen entera
    const gl = [MEDIDA.glLotes, MEDIDA.glDibujos, MEDIDA.glFundidos, MEDIDA.glSubidas, MEDIDA.carasUnidas, MEDIDA.pasadas, MEDIDA.apartes, MEDIDA.pegados, MEDIDA.juntados].map((i) => this.m._gc_medida(i))
    const [glLotes, glDibujos, glFundidos, glSubidas, glCaras, glPasadas, glApartes, glPegados, glJuntados] = gl.map((v, i) => redondeo((v - (this.glAntes[i] ?? 0)) / f, i === 7 ? 3 : 1))
    this.glAntes = gl
    Object.assign(r, { glLotes, glDibujos, glFundidos, glSubidas, glCaras, glPasadas })
    // Trozos dibujados en una imagen pequeña y los que ha habido que llevar a la grande (v0.141.0; en F-Zero GX, los retratos)
    if (glApartes) Object.assign(r, { glApartes, glPegados })
    // Dibujos que se han unido con otro que no era el anterior, porque nada de lo de en medio los toca (v0.144.0)
    if (glJuntados) r.glJuntados = glJuntados
    // Ahorrando batería (v0.122.0): imágenes sin dibujar por campo (0,5 en un juego a 60) copias sueltas de esas imágenes y las dibujadas después,
    // porque el juego se ha parado en ellas
    const ahorro = [MEDIDA.saltadas, MEDIDA.copiasSueltas, MEDIDA.rematadas].map((i) => this.m._gc_medida(i))
    const [saltadas, sueltas, rematadas] = ahorro.map((v, i) => v - (this.ahorroAntes[i] ?? 0))
    this.ahorroAntes = ahorro
    if (saltadas) Object.assign(r, { imagenesSinDibujar: redondeo(saltadas / f, 2), ...(sueltas ? { copiasSueltas: sueltas } : {}), ...(rematadas ? { rematadas } : {}) })
    if (this.saltarSolo?.activo) r.menosImagenes = 1
    // Por qué se han dibujado las demás: copias nuevas, no va a 60, una consulta del juego u otra cosa
    const motivos = [0, 1, 2, 3].map((k) => this.m._gc_medida(MEDIDA.sinAhorro + k) || 0)
    if (motivos.some((v, i) => v !== (this.motivosAntes[i] ?? 0))) r.ahorroNo = motivos.map((v, i) => v - (this.motivosAntes[i] ?? 0)).join('/')
    this.motivosAntes = motivos
    // En qué se va el hilo de dibujo (v0.114.0): los KB que suben de verdad, en medidas redondas, y los ms de dar las
    // órdenes a WebGL y de entregar la imagen; el resto es de Dolphin
    const reparto = [MEDIDA.kbSubidos, MEDIDA.msLotes, MEDIDA.msEntrega].map((i) => this.m._gc_medida(i))
    const [kbSubidos, msLotes, msEntrega] = reparto.map((v, i) => redondeo((v - (this.repartoAntes[i] ?? 0)) / f, i ? 2 : 0))
    this.repartoAntes = reparto
    Object.assign(r, { kbSubidos, msLotes, ...(msEntrega ? { msEntrega } : {}) })
    // La entrega por partes (v0.151.0), en ms por imagen medida (una de cada 32): hasta que el proceso de la tarjeta
    // gráfica da las órdenes pendientes, hasta que la tarjeta acaba de dibujar (leyendo un punto, v0.152.0), llevarse la
    // imagen y mandarla al motor. Con un hilo lo mide el motor
    const partes = [79, 80, 81, 82, 83, 84].map((i) => this.m._gc_medida(i) || 0)
    const medidas = partes[3] - (this.partesAntes[3] ?? 0)
    if (medidas > 0) r.entregaPartes = [0, 1, 2, 5].map((i) => redondeo((partes[i] - (this.partesAntes[i] ?? 0)) / medidas, 2)).join('/')
    if (partes[4] > (this.partesAntes[4] ?? 0)) r.erroresGl = partes[4] - (this.partesAntes[4] ?? 0)
    this.partesAntes = partes
    // Cambios de mezcla con un alfa constante que WebGL no puede escribir (v0.113.0): si un juego los usa y se ve mal
    const alfa = this.m._gc_medida(MEDIDA.alfaSinPoner)
    if (alfa > this.alfaAntes) r.alfaSinPoner = alfa - this.alfaAntes
    this.alfaAntes = alfa
    // Texturas rotas quitadas al cargar un estado de antes de la v0.138.0 (la sombra de F-Zero GX)
    const rotas = this.m._gc_medida(MEDIDA.copiasRotas)
    if (rotas) r.copiasRotas = rotas
    // Copias del EFB leídas como texturas con paleta, por campo (v0.81.19; el mapa de Twilight Princess)
    // Campos que han acabado en la copia de la imagen (v0.174.0): casi todos, en los juegos que lo llevan
    const cortes = this.m._gc_medida(MEDIDA.cortes)
    if (cortes > this.cortesAntes) r.cortes = redondeo((cortes - this.cortesAntes) / f, 2)
    this.cortesAntes = cortes
    // Si el juego dibuja en panorámico (v0.180.0)
    if (this.m._gc_medida(MEDIDA.panoramico) > 0) r.panoramico = 1
    const paletas = this.m._gc_medida(MEDIDA.paletas)
    if (paletas > this.paletasAntes) r.paletas = redondeo((paletas - this.paletasAntes) / f, 1)
    this.paletasAntes = paletas
    // Texturas que Dolphin ha tenido que crear y copias del EFB reinterpretadas o con paleta reutilizadas, por
    // campo (v0.81.20; con el turbo de F-Zero GX, Dolphin reinterpretaba una copia en 12 texturas nuevas por campo)
    const tex = [this.m._gc_medida(MEDIDA.texNuevas), this.m._gc_medida(MEDIDA.copiasReusadas)]
    r.texNuevas = redondeo((tex[0] - this.texAntes[0]) / f, 1)
    if (tex[1] > this.texAntes[1]) r.copiasReusadas = redondeo((tex[1] - this.texAntes[1]) / f, 1)
    this.texAntes = tex
    // Sombreadores sin parar el juego (v0.81.17): el modo (1 sin KHR_parallel_shader_compile, 2 con ella) y, en
    // la tanda, los pedidos, los ya preparados, los dibujos saltados, los pendientes ahora, lo que se ha tardado
    // en pedirlos, en preguntar si estaban y en prepararlos, y lo más en una imagen
    const modo = this.m._gc_medida(MEDIDA.sombModo)
    if (modo) {
      const s = [MEDIDA.sombDiferidos, MEDIDA.sombListos, MEDIDA.sombSaltados, MEDIDA.msSombPedir, MEDIDA.msSombConsulta, MEDIDA.msSombTerminar, MEDIDA.sombFallidos, MEDIDA.estrenos, MEDIDA.estrenosAplazados, MEDIDA.msEstreno, MEDIDA.estrenosEsperados, MEDIDA.sombDirectos, MEDIDA.msSombDirectos].map((i) => this.m._gc_medida(i))
      const ds = s.map((v, i) => v - (this.sombAntes[i] ?? 0))
      this.sombAntes = s
      r.sombSinEsperar = modo
      r.sombPedidos = ds[0]
      r.sombListos = ds[1]
      r.sombSaltados = ds[2]
      r.sombPendientes = this.m._gc_medida(MEDIDA.sombPendientes)
      r.msSombPedir = redondeo(ds[3])
      r.msSombConsulta = redondeo(ds[4])
      r.msSombPreparar = redondeo(ds[5])
      r.msSombMax = redondeo(this.m._gc_medida(MEDIDA.msSombMax))
      if (ds[6]) r.sombFallidos = ds[6]
      // El primer dibujo con cada combinación nueva (v0.135.0): cuántos, los que esperaron a la imagen siguiente y lo que han costado
      const msEstrenoMax = this.m._gc_medida(MEDIDA.msEstrenoMax)
      if (ds[7]) Object.assign(r, { sombEstrenos: ds[7], sombAplazados: ds[8], msSombEstreno: redondeo(ds[9]), msSombEstrenoMax: redondeo(msEstrenoMax) })
      // Los que esperaron a que no quedara ninguno compilándose, y los propios de Dolphin, que sí paran el juego (v0.171.0)
      if (ds[10]) r.sombEsperados = ds[10]
      const msDirectosMax = this.m._gc_medida(MEDIDA.msSombDirectosMax)
      if (ds[11]) Object.assign(r, { sombDirectos: ds[11], msSombDirectos: redondeo(ds[12]), msSombDirectosMax: redondeo(msDirectosMax) })
    }
    // De la lista de la vez anterior, las que aún se preparan de fondo (v0.98.1)
    const faltan = this.m._gc_medida(MEDIDA.listaPendientes)
    if (faltan > 0) r.listaPendientes = faltan
    if (!this.listaInformada && d[MEDIDA.campos] > 0) {
      // Una vez: la lista de sombreadores de la vez anterior y lo que tardó en prepararla al arrancar
      this.listaInformada = true
      // Lo que ofrece la tarjeta gráfica y aún no se usa (v0.113.0): mezcla de dos fuentes, profundidad de 0 a 1 y EFB por bloques
      if (!this.imagenAparte) {
        const hay = (this.lienzoGL.getContext('webgl2') as WebGL2RenderingContext | null)?.getSupportedExtensions() ?? []
        r.extGl = ['WEBGL_blend_func_extended', 'EXT_clip_control', 'EXT_depth_clamp', 'KHR_parallel_shader_compile'].filter((x) => hay.includes(x)).join(' ') || 'ninguna'
      }
      const lista = this.m._gc_medida(MEDIDA.listaSombreadores)
      if (lista > 0) {
        r.listaSombreadores = lista
        r.msListaSombreadores = Math.round(this.m._gc_medida(MEDIDA.msListaSombreadores))
      }
    }
    if (dos) {
      r.hilos = 2
      r.msEsperaGpu = redondeo(d[MEDIDA.msEsperaGpu] / f)
      r.dosHilosActivo = this.m._gc_medida(MEDIDA.dosHilos)
      // En orden (v0.95.1): los avisos de «dibujado» por campo, los que han esperado al hilo de dibujo y las
      // veces que el juego ha leído lo dibujado (cada una para al procesador). Y las que se ha despertado al dibujo (v0.138.0)
      if (this.m._gc_medida(MEDIDA.orden)) {
        const o = [this.m._gc_medida(MEDIDA.avisosDibujo), this.m._gc_medida(MEDIDA.avisosEsperados), this.m._gc_medida(MEDIDA.lecturasDibujo), this.m._gc_medida(MEDIDA.despertares)]
        const [avisos, esperados, lecturas, despertares] = o.map((v, i) => redondeo((v - (this.ordenAntes[i] ?? 0)) / f, 2))
        this.ordenAntes = o
        Object.assign(r, { orden: this.libre ? 'libre' : 'espera', avisosDibujo: avisos, avisosEsperados: esperados, lecturasDibujo: lecturas, despertares })
      }
    }
    // Accesos a direcciones que no existen (v0.81.22)
    Object.assign(r, leerInvalidos(this.m, d[MEDIDA.campos]))
    // El código traducido: lo que hizo al activarse (una vez) y, desde entonces, cuánto trabajo hace
    if (!this.trInformado && this.infoTr) {
      const i = this.infoTr
      Object.assign(r, { trFunciones: i.funciones, trInstrucciones: i.instrucciones, trNoTraducibles: i.noSoportadas, trEsperasCodigo: i.esperas, trKbModulo: i.kbModulo, trMsTraducir: i.msTotal, trMsCompilar: i.msCompilar })
      this.trInformado = true
    } else if (!this.trInformado && this.errorTr) {
      r.trError = this.errorTr
      this.trInformado = true
    }
    if (this.infoTr) {
      const ahora = leerMedidasTr(this.m)
      Object.assign(r, medidaTraductor(ahora, this.antesTr, d[MEDIDA.campos]))
      this.antesTr = ahora
      // Los módulos del juego traducidos (v0.81.11): cuántos hay ahora y lo acumulado
      const e = this.m.puchiTraductor?.estado
      if (e && (e.medidas.traducidos || e.medidas.fallidos)) {
        Object.assign(r, { trModulos: e.modulos.length, trModulosTraducidos: e.medidas.traducidos, trModulosFunciones: e.medidas.funciones, trModulosKbWasm: e.medidas.kbModulo, trModulosMs: Math.round(e.medidas.msTraducir) })
        if (e.medidas.quitados) r.trModulosQuitados = e.medidas.quitados
        if (e.medidas.fallidos) r.trModulosFallidos = e.medidas.fallidos
      }
      // Lo que cuestan las continuaciones y qué hace aún Dolphin (v0.81.12)
      if (e && e.medidas.msContinuaciones) {
        r.trMsContinuaciones = Math.round(e.medidas.msContinuaciones)
        r.trContinuacionMaxMs = redondeo(e.medidas.maxContinuacion, 1)
        e.medidas.msContinuaciones = 0
        e.medidas.maxContinuacion = 0
      }
      // Funciones traducidas enteras al pausarse a mitad (v0.81.13): cuántas y con cuántas entradas
      if (e && e.medidas.reanudaciones) {
        r.trReanudaciones = e.medidas.reanudaciones
        r.trEntradasReanudacion = e.medidas.entradasReanudacion
        e.medidas.reanudaciones = 0
        e.medidas.entradasReanudacion = 0
      }
      // Con la traducción aparte, sus medidas (módulos, caché y continuaciones pedidas al otro hilo)
      if (this.aparte) Object.assign(r, this.aparte.tomarMedidas())
      const dolphin = leerCalientes(this.m, TABLA_CALIENTE.dolphin, 8)
      if (dolphin.length) r.trDolphinCaliente = textoCalientes(dolphin, true, d[MEDIDA.campos])
      const err2 = leerCalientes(this.m, TABLA_CALIENTE.noSoportadas, 5)
      if (err2.length) r.trNoSoportadasCaliente = textoCalientes(err2, false, d[MEDIDA.campos])
      const err3 = leerCalientes(this.m, TABLA_CALIENTE.sinTraducir, 5)
      if (err3.length) r.trSinTraducirCaliente = textoCalientes(err3, false, d[MEDIDA.campos])
      // Lo que aún llega al hardware de Dolphin desde el código traducido (v0.81.13)
      const hwL = leerCalientes(this.m, TABLA_CALIENTE.hwLecturas, 4).map((x) => ({ ...x, n: x.n * MUESTREO_HW }))
      if (hwL.length) r.trHwLecturaCaliente = textoCalientes(hwL, false, d[MEDIDA.campos])
      const hwE = leerCalientes(this.m, TABLA_CALIENTE.hwEscrituras, 4).map((x) => ({ ...x, n: x.n * MUESTREO_HW }))
      if (hwE.length) r.trHwEscrituraCaliente = textoCalientes(hwE, false, d[MEDIDA.campos])
    }
    this.parones = { sombreadores: 0, disco: 0, otros: 0, msMax: 0, mayor: '' }
    this.msCampos = 0
    this.camposMedidos = 0
    return r
  }

  /** El pack de texturas en HD (v0.133.0), antes de arrancar el disco */
  ponerTexturas(p: PackPorNombre): void {
    const m = this.m as unknown as ModuloConBuzon
    if (!m._puchi_texturas_activa) return
    // En un lienzo aparte: Dolphin aún no ha pedido el suyo, y el primero que lo pide decide sus opciones
    const gl = new OffscreenCanvas(1, 1).getContext('webgl2')
    const lee = formatosQueLee(gl)
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
    this.buzon = new TexturasBuzon(m, p, lee, new URL(`${import.meta.env.BASE_URL}nucleos/`, self.location.href).href)
  }
  private buzon?: TexturasBuzon

  descargar(): void {
    this.buzon?.cerrar()
    this.buzon = undefined
    this.lienzoGL.removeEventListener('webglcontextlost', this.alPerderContexto)
    this.aparte?.cerrar()
    this.aparte = null
    this.hiloListo?.terminate()
    this.hiloListo = null
    // Primero se para la consola (suelta lo suyo con la tarjeta gráfica todavía puesta) y después el lienzo
    try {
      // Con dos hilos no se para por dentro (esperaría al hilo de dibujo): se termina el hilo del motor entero,
      // como siempre con la GameCube, y la partida ya está guardada antes
      if (!this.imagenAparte) this.m._gc_descargar?.()
    } catch {
      /* ya parada o rota: nada */
    }
    try {
      // Con dos hilos, este lienzo no tiene contexto (pedirlo lo crearía); el del hilo de dibujo se va con el hilo
      if (!this.imagenAparte) (this.lienzoGL.getContext('webgl2') as WebGL2RenderingContext | null)?.getExtension('WEBGL_lose_context')?.loseContext()
    } catch {
      /* sin contexto, nada */
    }
    if (this.montado) {
      try {
        this.m.FS.unmount('/disco')
      } catch {
        /* nada */
      }
    }
    this.m._free(this.sonidoPtr)
  }

  // Lo que la GameCube no tiene (o aún no): un solo disco, sin opciones de libretro ni trucos
  escribirSistema(): void {}

  /**
   * Lista de combinaciones de sombreadores del juego (v0.81.15): Dolphin apunta cada una nueva en
   * /usuario/Cache/<código del juego>.uidcache; la app la guarda por juego y la deja ahí antes de
   * arrancar, y Dolphin las prepara todas al arrancar en lugar de en mitad de la partida (los parones). Desde la v0.179.0,
   * también las clases de copia de la imagen que usa el juego (.copias)
   */
  leerSombreadores(): FicheroSombreadores[] {
    const fs = this.m.FS
    if (!fs?.analyzePath(CARPETA_CACHE).exists) return []
    const lista: FicheroSombreadores[] = []
    for (const nombre of fs.readdir(CARPETA_CACHE)) {
      if (!ES_LISTA_SOMBREADORES.test(nombre)) continue
      try {
        const datos = fs.readFile(`${CARPETA_CACHE}/${nombre}`)
        // Solo la cabecera (8 bytes; en las copias, 4): nada que guardar todavía
        if (datos.length > (nombre.endsWith('.copias') ? 4 : 8)) lista.push({ nombre, datos: datos.slice() })
      } catch {
        /* sin el fichero, nada */
      }
    }
    return lista
  }

  escribirSombreadores(lista: FicheroSombreadores[]): void {
    const fs = this.m.FS
    if (!lista.length) return
    fs.mkdirTree(CARPETA_CACHE)
    for (const f of lista) if (ES_LISTA_SOMBREADORES.test(f.nombre)) fs.writeFile(`${CARPETA_CACHE}/${f.nombre}`, f.datos)
  }
  /** «Mejorar imagen» (v0.126.0) y la resolución (v0.129.0) se cambian con el juego en marcha */
  opcion(clave: string, valor: string): void {
    if (clave === OPCION_RESOLUCION_GC) {
      const factor = Number(factorGc(valor))
      this.base = medidaLienzoGc(factor)
      return this.m._gc_ajuste(9, Math.round(factor * 100))
    }
    if (clave === OPCION_PANORAMICO_GC) return this.m._gc_ajuste(47, valor === 'si' ? 1 : 0)
    if (clave !== OPCION_MEJORA) return
    const { modo, ancho, alto } = leerMejora(valor)
    this.m._gc_ajuste(20, ancho)
    this.m._gc_ajuste(21, alto)
    this.m._gc_ajuste(19, modo)
    this.mejora = modo
  }
  private mejora = 0

  /** Cómo se está dibujando (v0.129.0) */
  imagenReal(): ImagenReal {
    return { escala: this.m._gc_medida(MEDIDA.escala) || this.base.ancho / ANCHO, mejora: this.mejora }
  }

  medidaBase(): { ancho: number; alto: number } {
    return this.base
  }
  ponerMando(): void {}
  puntero(): void {}
  /**
   * La lista entera, un programa por línea (v0.181.0). Un truco que cambia código del juego hace que se traduzca otra vez, y esos
   * cambios los ha pedido el usuario: no cuentan para dar una función por datos ni para dejar de traducir
   */
  ponerTrucos(codigos: string[]): number {
    if (!this.m._gc_trucos) return 0
    // Con ccall iría en la pila, y una lista de trucos puede no caber
    const texto = new TextEncoder().encode(codigos.map((c) => c.replace(/^#/, '')).join('\n'))
    const p = this.m._malloc(texto.length + 1)
    if (!p) return 0
    // El otro hilo puede haber ampliado la memoria: un texto de más pone al día la vista
    this.m.ccall('gc_revision', 'number', ['string'], ['x'])
    this.m.HEAPU8.set(texto, p)
    this.m.HEAPU8[p + texto.length] = 0
    this.m._gc_trucos(p)
    this.m._free(p)
    // Lo que se había dejado en el intérprete por un truco, a traducirse otra vez
    this.tapadosDol = this.tapadosDol.filter((t) => (this.cambiosTruco.get(t.dir) ?? 0) <= MAX_CAMBIOS_TRUCO)
    this.cambiosTruco.clear()
    return codigos.length
  }

  /** La revisión del disco, para los trucos que son de una sola: «r2» */
  sumaDisco(): string {
    return this.m._gc_revision ? `r${this.m._gc_revision()}` : ''
  }

  /** Los discos del juego (v0.175.0). El puesto puede haber cambiado solo: Dolphin pone el otro cuando el juego lo pide */
  discos(): { total: number; actual: number } {
    const total = this.m._gc_discos()
    return total > 1 ? { total, actual: this.m._gc_disco_puesto() } : { total: 0, actual: 0 }
  }

  /** Pone un disco como en la consola, abriendo la tapa, o al momento (`ya`), antes de cargar un estado de ese disco */
  cambiarDisco(indice: number, ya = false): boolean {
    return this.m._gc_disco_poner(indice, ya ? 1 : 0) === 1
  }

  /** De qué disco es el ejecutable que se busca en la memoria (v0.175.0) y cuántas veces se ha pasado al otro */
  private discoDelDol = 0
  private cambiosDeDol = 0

  /** Un juego que carga el ejecutable del otro disco al cambiar (v0.175.0): si el que se busca no aparece, el del otro */
  private otroDol(): boolean {
    const { total, actual } = this.discos()
    const otro = actual === this.discoDelDol ? 0 : actual
    if (total < 2 || otro === this.discoDelDol || this.cambiosDeDol >= MAX_CAMBIOS_DE_DOL || !this.m._gc_disco_dol(otro)) return false
    this.cambiosDeDol++
    this.discoDelDol = otro
    this.dolDelDisco = null
    this.firmaDol = -1
    this.avisoDol = false
    this.intentosTr = 1
    this.rastro('ejecutable del otro disco', { disco: otro + 1 })
    return true
  }
}
