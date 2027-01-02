/**
 * Envoltorio de un núcleo compilado a WebAssembly (public/nucleos/<nombre>.js y .wasm), con las
 * funciones del puente de nucleos/puente.c.
 */
import { iguales } from './iguales'
import { leerConLector, type LectorDisco } from './lectorDisco'
import { comprimirEstado, descomprimirEstado } from './estadoComprimido'
import { EstadoARatos } from './estadoARatos'
import { desempaquetarTarjeta, empaquetarTarjeta, entradasDeCarpeta, firmaDeCarpeta, TarjetaVacia } from './tarjetaCarpeta'
import { DibujoPsx, MUESTRA } from './dibujoPsx'
import { candadoPuesto } from './candado'
import { HiloDibujo } from './glAparte'
import { ImagenRepetida } from './imagenRepetida'
import { enviarCaptura, enviarRegistro } from './registroHilo'
import { diferencia, enLetras, esNegra, luz, reducir, VigiaDibujo, type RemedioDibujo } from './vigiaDibujo'
import { comprimirCaptura } from './capturaDibujo'
import { PackPsx } from './packPsx'
import type { SumasPsx } from './texturasPsx'
import { conPie3ds, OPCION_NEW3DS, sinPie3ds } from '../lib/consola3ds'
import { OPCION_ESCALA_PSX, OPCION_HILO_DIBUJO, OPCION_TRADUCTOR_N64, OPCION_TRADUCTOR_NDS } from '../lib/resolucion'
import { leerMejora, OPCION_MEJORA } from '../lib/mejora'
import { romsetNeoGeo, type NombreNucleo } from '../lib/sistemas'
import { TexturasHd, type ModuloConTexturas, type TexturasDelJuego } from './texturasHd'

interface Modulo extends ModuloConTexturas {
  HEAPU8: Uint8Array
  _malloc(n: number): number
  _free(p: number): void
  stringToNewUTF8(s: string): number
  _pf_iniciar(): void
  _pf_cargar(datos: number, tam: number, extension: number): number
  _pf_descargar(): void
  _pf_reiniciar(): void
  _pf_botones(mascara: number): void
  _pf_fotograma(): number
  _pf_video(): number
  _pf_video_ancho(): number
  _pf_video_alto(): number
  _pf_audio(): number
  _pf_audio_muestras(): number
  _pf_fps(): number
  _pf_frecuencia(): number
  _pf_base_ancho(): number
  _pf_base_alto(): number
  _pf_proporcion(): number
  _pf_av_cambiado(): number
  _pf_memoria(id: number): number
  _pf_memoria_tam(id: number): number
  _pf_estado_tam(): number
  _pf_guardar_estado(destino: number, tam: number): number
  _pf_cargar_estado(origen: number, tam: number): number
  _pf_opcion(clave: number, valor: number): void
  _pf_puntero(x: number, y: number, pulsado: number): void
  // Desde la v0.32.0 (núcleos anteriores sin ellas)
  _pf_analogico?(lado: number, x: number, y: number): void
  /** Gatillos analógicos (Dreamcast, v0.87.0), de 0 a 0x7FFF */
  _pf_gatillos?(l: number, r: number): void
  /** Medidas, ajustes y código del juego de los núcleos con traductor propio (Dreamcast, v0.87.0; PSP, v0.88.0) */
  _puchi_medida?(i: number): number
  _puchi_ajuste?(i: number, v: number): void
  /** Nintendo 64 (v0.143.0): el traductor propio y los sombreadores de la vez anterior */
  _puchi_tr_ajuste?(i: number, v: number): void
  /** «Mejorar imagen» en el puente (v0.154.0, Nintendo 64): el modo y la medida en la pantalla, y cómo se ha hecho la última imagen */
  _pf_mejora?(modo: number, ancho: number, alto: number): void
  _pf_mejora_dato?(cual: number): number
  _puchi_tr_medida?(i: number): number
  _puchi_n64_sombreadores?(i: number): number
  _puchi_id?(): number
  _puchi_error?(): number
  /** Nintendo 3DS (v0.89.0): guardar la lista de sombreadores, medidas del dibujo y avisos del emulador */
  _puchi_guardar_sombreadores?(): void
  /** Nintendo 3DS: un estado a ratos (`EstadoARatos`) */
  _puchi_estado?(que: number, n: number): number
  _puchi_gl?(i: number): number
  _puchi_ahorrar?(si: number): void
  _puchi_avisos?(): number
  _puchi_lecturas?(): number
  /** El código ya traducido (v0.202.0): 0, lo prepara y dice cuánto ocupa (0, nada nuevo); 1, dónde está; 2, lo suelta */
  _puchi_codigo?(que: number): number
  _puchi_codigo_poner?(datos: number, n: number): number
  getExceptionMessage?(e: unknown): string[]
  _pf_imagen_gl?(): number
  _pf_resultado?(): number
  // Desde la v0.37.0 (PlayStation): cargar por la ruta, sin copiar el juego a la memoria
  _pf_cargar_ruta?(ruta: number): number
  // Desde la v0.38.0 (PlayStation): discos y tipo de mando
  _pf_discos?(): number
  _pf_disco_actual?(): number
  _pf_cambiar_disco?(indice: number): number
  _pf_disco_inicial?(indice: number, ruta: number): number
  _pf_mando?(tipo: number): void
  // Adelantar la imagen para la tele: fotogramas sin dibujar (Neo Geo, v0.92.0) y las fotos de PlayStation (v0.99.1)
  _pf_saltar?(si: number): void
  _puchi_foto_sacar?(i: number): number
  _puchi_foto_volver?(i: number): number
  _puchi_fotos_soltar?(): void
  _puchi_sin_ver?(si: number): void
  /** Lo que recibe la tarjeta gráfica de la PlayStation, para dibujarlo con WebGL (v0.103.0, nucleos/psx/Hd.h) */
  _puchi_hd_pon?(si: number): void
  _puchi_hd_datos(): number
  _puchi_hd_largo(): number
  _puchi_hd_perdido(): number
  _puchi_hd_vaciar(): void
  // Para los packs de texturas (v0.104.0)
  _puchi_hd_espejo?(): number
  _puchi_hd_envios(): number
  _puchi_hd_envios_poner(n: number): number
  _puchi_hd_hueco(): number
  _puchi_hd_zona(x: number, y: number, w: number, h: number): void
  _puchi_hd_paleta(t: number, n: number, x: number, y: number): number
  _pf_trucos_vaciar?(): void
  // Desde la v0.51.0 (PlayStation): el código del disco («SLES02965»)
  _pf_id_disco?(): number
  _pf_truco?(indice: number, codigo: number): number
  specialHTMLTargets?: Record<string, unknown>
  /** Nintendo 64 (v0.32.1): el error original de un fallo dentro del núcleo, con su pila */
  errorOriginal?: unknown
  FS?: {
    mkdirTree(ruta: string): void
    writeFile(ruta: string, datos: Uint8Array): void
    readFile(ruta: string): Uint8Array
    analyzePath(ruta: string): { exists: boolean }
    readdir(ruta: string): string[]
    stat(ruta: string): { mode: number; size?: number; mtime?: Date | number }
    isDir(modo: number): boolean
    unlink(ruta: string): void
    mount(tipo: unknown, opciones: { files?: File[]; blobs?: { name: string; data: Blob }[] }, ruta: string): void
    filesystems: { WORKERFS?: unknown }
  }
}

type Fabrica = (opciones: {
  locateFile: (ruta: string) => string
  print?: (t: string) => void
  printErr?: (t: string) => void
  instantiateWasm?: (imports: WebAssembly.Imports, exito: (instancia: WebAssembly.Instance, modulo: WebAssembly.Module) => void) => object
}) => Promise<Modulo>

const raizNucleos = () => `${import.meta.env.BASE_URL}nucleos/`

/**
 * Núcleos ya descargados y compilados (v0.28.0). Compilar el WebAssembly es lo que más tarda al abrir
 * un juego: se hace una vez por núcleo y se reutiliza en las siguientes aperturas. `prepararNucleo`
 * lo adelanta al abrir la app con el de la consola que más se juega.
 */
const listos = new Set<NombreNucleo>()
const preparados = new Map<NombreNucleo, Promise<{ crear: Fabrica; modulo: WebAssembly.Module }>>()

/** Núcleos compilados que se guardan a la vez (v0.30.0): cada uno ocupa varios megas en memoria */
const MAX_PREPARADOS = 2

export function prepararNucleo(nombre: NombreNucleo): Promise<{ crear: Fabrica; modulo: WebAssembly.Module }> {
  let p = preparados.get(nombre)
  if (p) {
    // El último usado pasa al final: se descarta antes el que lleva más tiempo sin usarse
    preparados.delete(nombre)
    preparados.set(nombre, p)
  } else {
    const raiz = raizNucleos()
    p = (async () => {
      const [{ default: crear }, modulo] = await Promise.all([
        import(/* @vite-ignore */ `${raiz}${nombre}.js`) as Promise<{ default: Fabrica }>,
        (async () => {
          const respuesta = fetch(`${raiz}${nombre}.wasm`)
          try {
            return await WebAssembly.compileStreaming(respuesta)
          } catch {
            // Sin compilación en streaming (o sin el tipo application/wasm): se compila entero
            return WebAssembly.compile(await (await fetch(`${raiz}${nombre}.wasm`)).arrayBuffer())
          }
        })(),
      ])
      return { crear, modulo }
    })()
    // Si falla (por ejemplo, sin conexión y sin caché), se vuelve a intentar la próxima vez
    p.then(
      () => listos.add(nombre),
      () => preparados.delete(nombre),
    )
    preparados.set(nombre, p)
    for (const viejo of preparados.keys()) {
      if (preparados.size <= MAX_PREPARADOS) break
      preparados.delete(viejo)
      listos.delete(viejo)
    }
  }
  return p
}

/** Si el núcleo ya está compilado: para saber en el registro si la apertura se lo ha ahorrado. */
export const nucleoPreparado = (nombre: NombreNucleo) => listos.has(nombre)

const MEMORIA_PARTIDA = 0
const MEMORIA_RELOJ = 1


/**
 * Núcleos que guardan la partida en un fichero en lugar de en memoria (melonDS): la app lo deja ahí
 * antes de arrancar y lo lee después. El nombre sale de la ruta que el puente da al juego.
 */
/**
 * Donde GLideN64 deja la lista de sombreadores (Nintendo 64): su carpeta de caché, que en libretro cuelga
 * de la carpeta del sistema
 */
const CARPETA_SOMBREADORES = '/sistema/Mupen64plus/shaders'
/** Y la de Azahar (Nintendo 3DS, v0.89.0), que la escribe cuando se le pide (`puchi_guardar_sombreadores`) */
const CARPETA_SOMBREADORES_3DS = '/sistema/sombreadores'
/** La de PPSSPP (PSP, v0.177.0), también cuando se le pide */
const CARPETA_SOMBREADORES_PSP = '/sistema/PSP/SYSTEM/CACHE'
const CARPETAS_SOMBREADORES: Partial<Record<NombreNucleo, string>> = { azahar: CARPETA_SOMBREADORES_3DS, ppsspp: CARPETA_SOMBREADORES_PSP }

/**
 * Lo que usa el motor de un núcleo (v0.59.0): `Nucleo`, el de los núcleos de libretro, o `NucleoPlay`, el
 * adaptador de Play! para la PlayStation 2, que no pasa por el puente
 */
export type NucleoMotor = Pick<
  Nucleo,
  | 'nombre'
  | 'lienzoGL'
  | 'imagenGL'
  | 'fps'
  | 'frecuenciaAudio'
  | 'cargarJuego'
  | 'fotograma'
  | 'avCambiado'
  | 'botones'
  | 'palanca'
  | 'palancaDerecha'
  | 'video'
  | 'audio'
  | 'leerPartida'
  | 'escribirPartida'
  | 'guardarEstado'
  | 'cargarEstado'
  | 'reiniciar'
  | 'descargar'
  | 'escribirSistema'
  | 'escribirSombreadores'
  | 'leerSombreadores'
  | 'opcion'
  | 'ponerMando'
  | 'puntero'
  | 'ponerTrucos'
  | 'idDisco'
  | 'discos'
  | 'cambiarDisco'
> &
  // PlayStation (v0.99.1)
  Partial<Pick<Nucleo, 'avisoDibujo' | 'imagenDebajo' | 'videoDebajo' | 'imagenVista' | 'repetida' | 'memoriaMb' | 'conFotos' | 'sacarFoto' | 'volverAFoto' | 'soltarFotos' | 'sinVer'>> & {
  /** Una promesa en la PS Vita (v0.94.0) */
  cargarDisco(...datos: Parameters<Nucleo['cargarDisco']>): boolean | Promise<boolean>
  /** Un estado sin parar el juego (v0.165.0): copia el momento; false si no se puede. Se recoge con `seguirEstado` */
  copiarEstado?(): boolean
  /** Lo comprime durante unos `ms`: undefined si falta, null si no se ha podido */
  seguirEstado?(ms: number): Uint8Array | null | undefined
  /** Deja la copia que esté a medias (v0.235.0) */
  soltarCopia?(): void
  /** Al cargar un estado, lo de «Deshacer» también se comprime a ratos (v0.235.0) */
  readonly deshacerARatos?: boolean
  /** El disco, leído por adelantado en su propio hilo (v0.133.0). Antes de cargarlo */
  ponerLector?(l: LectorDisco): void
  /** Lo que ha trabajado cada hilo desde que se abrió el juego, en ms (v0.134.0); sin ello, lo que tarda cada tanda */
  trabajos?(): number[] | undefined
  /** Medidas propias del núcleo para el registro, desde la última vez (v0.59.3, PlayStation 2) */
  medida?(): Record<string, number | string>
  /** La suma del ejecutable del disco, en hexadecimal (PlayStation 2, v0.181.0), o su revisión (GameCube) */
  sumaDisco?(): string
  /** Por qué no ha arrancado el juego, tras el primer fotograma (PSP, v0.88.1), o '' */
  errorArranque?(): string
  /**
   * Un fotograma que acaba más tarde (v0.94.0, PS Vita): los hilos de la consola se turnan con las pilas de JSPI,
   * así que el fotograma es una promesa. Con esto, el motor usa `fotogramasAsync` y nunca `fotograma`
   */
  fotogramaAsync?(): Promise<boolean>
  /** Los sombreadores de la vez anterior, después del primer fotograma: los pide y espera un poco (PlayStation 2, v0.147.0) */
  prepararSombreadores?(): Promise<void>
  /** Gatillos analógicos de un mando físico, de 0 a 1 (GameCube: L y R) */
  gatillos?(l: number, r: number): void
  /** Hilos del núcleo (v0.60.0): 2 con Play! de dos hilos y con Dolphin de dos hilos (v0.81.14) */
  readonly hilos?: number
  /**
   * La imagen llega aparte (v0.81.14, GameCube con dos hilos): la manda el hilo de dibujo del núcleo en cuanto
   * la presenta, y el motor no la saca del lienzo después de cada fotograma. El motor pone `alImagenAparte`
   */
  readonly imagenAparte?: boolean
  alImagenAparte?: ((imagen: ImageBitmap, ancho: number, alto: number) => void) | null
  /**
   * Capturar fotograma (v0.61.0, PlayStation 2): pide el volcado de lo que recibe la GS en un fotograma, que
   * estará listo dos fotogramas después; recogerlo devuelve null mientras no lo esté
   */
  pedirCaptura?(): boolean
  recogerCaptura?(): Uint8Array | null
  /**
   * Adelantar un fotograma (v0.70.0, PlayStation 2 con dos hilos): con el juego atrasado, al volver de cada
   * fotograma el núcleo deja pedido el siguiente, para que el procesador no se pare mientras el motor entrega
   * la imagen. `puedeAdelantar` dice si el núcleo lo admite
   */
  readonly puedeAdelantar?: boolean
  adelantar?: boolean
  /**
   * Tandas de un fotograma con el juego atrasado, aunque no pueda adelantar (v0.81.10, GameCube): con la
   * consola a unos 17 ms por campo, el reloj juntaba hasta 4 campos por tanda con una sola imagen y F-Zero GX
   * enseñaba de 15 a 20 imágenes por segundo con el juego a 50
   */
  readonly unoSiAtrasado?: boolean
  /**
   * Siempre un fotograma por tanda, con el retraso guardado y recuperado sin esperar (v0.81.12, GameCube):
   * con F-Zero GX a 14,4 ms por campo de media y 16,7 de margen, los campos lentos sueltos hacían perder el
   * tiempo que los rápidos podían devolver (el juego a 53 campos por segundo y el sonido estirado)
   */
  readonly unoConDeuda?: boolean
  /** Lo que ha hecho el núcleo desde la última vez, para saber qué ha pasado en una tanda lenta (v0.199.0, `parones.ts`) */
  causas?(): Record<string, number>
  /**
   * Ahorrar batería (v0.122.0, GameCube): el núcleo deja de dibujar las imágenes que no se van a enseñar. Sin esto, el
   * ahorro solo evita llevarlas a la pantalla
   */
  ponerAhorro?(activo: boolean): void
  /**
   * Si el ahorro le está quitando trabajo al núcleo (v0.155.0): false, si con él puesto sigue dibujando casi todas las imágenes
   * (un juego que no borra la pantalla entre una y otra, como Beyond Good & Evil); undefined, si aún no se sabe o el núcleo
   * no lo dice. Cuenta desde la vez anterior que se preguntó
   */
  ahorroSirve?(): boolean | undefined
  /**
   * Antes de cada fotograma de una tanda (v0.157.0, Nintendo DS): si ese y el siguiente no se van a ver, el núcleo no los
   * dibuja. El juego queda igual; lo que se enseña después, también
   */
  saltarDibujo?(este: boolean, siguiente: boolean): void
  /** Lo que mide la imagen del juego (v0.126.0): con «Mejorar imagen», el lienzo mide lo que la pantalla */
  medidaBase?(): { ancho: number; alto: number } | undefined
  /** Cómo se está dibujando de verdad (v0.129.0), para decírselo a quien cambia la resolución o la mejora */
  imagenReal?(): ImagenReal | null
}

/** La última imagen enseñada: a cuántas veces la resolución de la consola, el modo de «Mejorar imagen» y lo que mide */
export interface ImagenReal {
  escala: number
  mejora: number
}

export interface FicheroSombreadores {
  nombre: string
  datos: Uint8Array
}

const PARTIDA_EN_FICHERO: Partial<Record<NombreNucleo, string>> = { melonds: '/sistema/juego.sav', flycast: '/sistema/dc/vmu_save_A1.bin' }

/**
 * Partidas en una carpeta con ficheros (PSP, v0.88.0, y 3DS, v0.89.0): los datos guardados de la tarjeta de memoria,
 * que van a la app en un bloque (`empaquetarTarjeta`)
 */
const PARTIDA_EN_CARPETA: Partial<Record<NombreNucleo, string>> = { ppsspp: '/sistema/PSP/SAVEDATA', azahar: '/sistema/Azahar/sdmc' }
/**
 * Nintendo 3DS (v0.89.0): la configuración de la consola que crea Azahar la primera vez, con su número de consola al
 * azar. Va con la partida (en «consola/»), porque algunos juegos no aceptan una partida de otra consola
 */
const CONSOLA_3DS = '/sistema/Azahar/nand/data'
const PREFIJO_CONSOLA = 'consola/'

/** Núcleos con estados de decenas de megas, casi todo ceros: se guardan sin las páginas vacías */
const ESTADO_COMPRIMIDO: NombreNucleo[] = ['flycast', 'ppsspp']

/** Error cuando el núcleo no carga el juego (el Mega CD lo explica aparte, v0.75.0) */
export const NO_ABRE = 'El núcleo no ha podido abrir el juego.'

/** Opciones fijas de cada núcleo. */
export const OPCIONES: Record<NombreNucleo, Record<string, string>> = {
  // PlayStation 2 (v0.59.0): Play! no tiene opciones de libretro
  play: {},
  play2h: {},
  // GameCube: Dolphin tampoco (sus ajustes van con `gc_ajuste`, ver `opcionesGc`)
  dolphin: {},
  dolphin2h: {},
  // PS Vita (v0.94.0): Vita3K no tiene opciones de libretro
  vita: {},
  mgba: {
    mgba_sgb_borders: 'OFF',
    mgba_skip_bios: 'ON',
    mgba_use_bios: 'OFF',
    mgba_gb_model: 'Autodetect',
    mgba_idle_optimization: 'Remove Known',
    mgba_frameskip: 'disabled',
    // Filtro de agudos, como el altavoz de la consola: sin él, el sonido de GBA es chillón
    mgba_audio_low_pass_filter: 'enabled',
    mgba_audio_low_pass_range: '60',
  },
  snes9x: {
    snes9x_region: 'auto',
    snes9x_overscan: 'enabled',
  },
  melonds: {
    melonds_console_mode: 'DS',
    melonds_boot_directly: 'enabled',
    melonds_threaded_renderer: 'disabled',
    melonds_touch_mode: 'Touch',
    melonds_screen_layout: 'Top/Bottom',
    melonds_screen_gap: '0',
    // Sonido: interpolación cúbica y 16 bits (por defecto, sin interpolar y a 10 bits: suena áspero)
    melonds_audio_interpolation: 'Cubic',
    melonds_audio_bitrate: '16-bit',
    // Sin firmware, melonDS crea uno con este idioma: los juegos multilingües salen en español
    melonds_language: 'Spanish',
  },
  // NES (v0.23.0): sonido de más calidad; el resto, como viene (paleta y bordes de la tele)
  fceumm: {
    fceumm_sndquality: 'High',
  },
  // Mega Drive, Master System y Game Gear (v0.24.0): la consola y la región, según el juego
  genesis: {
    genesis_plus_gx_system_hw: 'auto',
    genesis_plus_gx_region_detect: 'auto',
    // Mega CD (v0.75.0): cartucho de memoria de 64 KB, que va con la memoria interna en la partida
    // (parche nucleos/genesis_mcd.patch). Con el de 4 MB de por defecto, la partida pesaría 4 MB
    genesis_plus_gx_cart_size: '512k',
  },
  // Nintendo 64 (v0.32.0): GLideN64 con WebGL 2, el RSP de alto nivel y el intérprete con caché (en
  // WebAssembly no hay recompilador), todo en un hilo
  n64: {
    'mupen64plus-rdp-plugin': 'gliden64',
    'mupen64plus-rsp-plugin': 'hle',
    'mupen64plus-cpucore': 'cached_interpreter',
    'mupen64plus-ThreadedRenderer': 'False',
    'mupen64plus-43screensize': '640x480',
    'mupen64plus-aspect': '4:3',
    // v0.40.0: la lista de sombreadores se guarda por juego y se preparan todos al abrir (parche en
    // nucleos/n64_webgl.patch: la escribe en cuanto sale uno nuevo)
    'mupen64plus-EnableShadersStorage': 'True',
    'mupen64plus-pak1': 'memory',
    // v0.32.1: sin copiar la imagen ni la profundidad a la memoria de la consola. La copia de la imagen
    // lee de la tarjeta gráfica con glMapBufferRange, que WebGL no tiene (copiaba memoria cualquiera), y
    // la de profundidad dibuja cada triángulo otra vez en el procesador. Algunos efectos se pierden
    // (fotos hechas dentro del juego, destellos que deberían taparse detrás de las paredes)
    'mupen64plus-EnableCopyColorToRDRAM': 'Off',
    'mupen64plus-EnableCopyDepthToRDRAM': 'Off',
    // v0.33.0: sin la zona muerta del núcleo (un 15 %): la palanca táctil ya lleva la suya, más pequeña
    'mupen64plus-astick-deadzone': '0',
  },
  // PlayStation (v0.37.0): BIOS del usuario si la ha añadido (en /sistema) o, si no, la libre del
  // núcleo; sin logotipo de la BIOS al arrancar ni saltos de imágenes (el ritmo lo lleva la app)
  psx: {
    pcsx_rearmed_bios: 'auto',
    pcsx_rearmed_show_bios_bootlogo: 'disabled',
    pcsx_rearmed_region: 'auto',
    pcsx_rearmed_frameskip_type: 'disabled',
    pcsx_rearmed_memcard1: 'libretro',
  },
  // Neo Geo (v0.53.0): la BIOS de la consola de casa (AES, decisión del usuario), la tarjeta de memoria
  // de cada juego (la app la guarda con la partida, nucleos/fbneo_partida.patch) y sin la carpeta de
  // romsets modificados, que solo usan las pruebas
  fbneo: {
    'fbneo-neogeo-mode': 'AES_EUR',
    'fbneo-memcard-mode': 'per-game',
    'fbneo-allow-patched-romsets': 'disabled',
    'fbneo-hiscores': 'disabled',
    'fbneo-frameskip-type': 'disabled',
    // A 60 Hz en lugar de los 59,19 de la Neo Geo: así va al pulso de la pantalla, con el movimiento
    // regular (a 59,19 la diferencia pasa del 1,2 % y el juego iría por tiempo, con algún tirón). El
    // juego va un 1,4 % más rápido, que no se nota
    'fbneo-force-60hz': 'enabled',
  },
  // Saturn (v0.54.0): la BIOS del usuario si la ha añadido (saturn_bios.bin en /sistema) o, si no, la
  // emulada del núcleo; sin saltos de imágenes (el ritmo lo lleva la app) y sin cartucho de ampliación
  yabause: {
    yabause_frameskip: 'disabled',
    yabause_force_hle_bios: 'disabled',
    yabause_addon_cartridge: 'none',
  },
  // Dreamcast (v0.87.0): un hilo, con el dibujo en el mismo; un fotograma por cada barrido de la pantalla, que
  // el ritmo lo lleva la app; en español; por VGA (imagen progresiva; Flycast pasa a la tele en los juegos que
  // no lo admiten) y con la BIOS imitada de Flycast si el usuario no ha añadido la suya (`opcionesDc`)
  flycast: {
    reicast_threaded_rendering: 'disabled',
    reicast_vblank_pacing: 'enabled',
    reicast_hle_bios: 'enabled',
    reicast_internal_resolution: '640x480',
    reicast_cable_type: 'VGA',
    reicast_language: 'Spanish',
    reicast_analog_stick_deadzone: '0%',
    reicast_trigger_deadzone: '0%',
  },
  // PSP (v0.88.0): el código intermedio de PPSSPP, traducido a WebAssembly (nucleos/psp/IRWasm.cpp); la imagen
  // entera, de 480 x 272 (con el recorte a 16:9 exacto salía una línea negra); en español y sin saltos de imágenes
  ppsspp: {
    ppsspp_cpu_core: 'IR JIT',
    ppsspp_internal_resolution: '960x544',
    ppsspp_cropto16x9: 'disabled',
    ppsspp_language: 'Spanish',
    ppsspp_frameskip: 'Off',
    ppsspp_auto_frameskip: 'disabled',
    ppsspp_analog_is_circular: 'disabled',
  },
  // Nintendo 3DS (v0.89.0): Azahar con su intérprete y el traductor propio a WebAssembly (nucleos/n3ds), el dibujo en
  // WebGL 2 y la consola normal (la New 3DS, solo en los juegos hechos para ella: `opciones3ds`). La lista de
  // sombreadores es la de la app; en español; en «grande y pequeña», la pequeña a algo menos de la mitad
  azahar: {
    citra_graphics_api: 'OpenGL',
    citra_use_cpu_jit: 'disabled',
    citra_use_fastinterp: 'enabled',
    citra_use_shader_jit: 'disabled',
    citra_use_disk_shader_cache: 'disabled',
    citra_is_new_3ds: 'Old 3DS',
    citra_language_value: 'Spanish',
    citra_resolution_factor: '2',
    citra_layout_option: 'default',
    citra_swap_screen: 'Top',
    citra_large_screen_proportion: '2.25',
    citra_analog_function: 'c_stick',
    citra_analog_deadzone: '0',
    citra_enable_mouse_touchscreen: 'disabled',
  },
}

/** Núcleos que dibujan ellos mismos con WebGL 2 (v0.32.0): la imagen está en su lienzo */
const CON_WEBGL: Partial<Record<NombreNucleo, { ancho: number; alto: number }>> = { n64: { ancho: 640, alto: 480 }, flycast: { ancho: 640, alto: 480 }, ppsspp: { ancho: 960, alto: 544 }, azahar: { ancho: 800, alto: 960 } }
/** Para los avisos */
const CONSOLA_WEBGL: Partial<Record<NombreNucleo, string>> = { n64: 'la Nintendo 64', flycast: 'la Dreamcast', ppsspp: 'la PSP', azahar: 'la Nintendo 3DS' }

/** Bits de los botones C de Nintendo 64 (ver `BOTON` en botones.ts): van a la palanca derecha */
const C_ARRIBA = 1 << 16
const C_ABAJO = 1 << 17
const C_IZQUIERDA = 1 << 18
const C_DERECHA = 1 << 19
const PALANCA_MAX = 0x7fff

/**
 * Dreamcast (v0.87.0): L y R de la app son los gatillos de la consola, que Flycast lee en L2 y R2 de libretro
 * (L y R son botones que el mando de la Dreamcast no tiene)
 */
export function aDreamcast(mascara: number): number {
  const L = 1 << 10
  const R = 1 << 11
  return (mascara & ~(L | R)) | (mascara & L ? 1 << 12 : 0) | (mascara & R ? 1 << 13 : 0)
}

/**
 * Nintendo 3DS (v0.89.0): sin L3 ni R3, que en Azahar cambian las pantallas de sitio y tocan la táctil. L2 y R2 son ZL
 * y ZR, que solo tiene la New 3DS
 */
export const a3ds = (mascara: number): number => mascara & 0x3fff


/** Lo que dan `puchi_medida` de Flycast (nucleos/flycast.patch, puchi_base.cpp) y la de PPSSPP (nucleos/psp/IRWasm.cpp), en orden */
const MEDIDAS_DC = ['regiones', 'vivas', 'bloques', 'instrucciones', 'invalidadas', 'modulos', 'kb', 'msTraducir', 'entradas', 'interpretados', 'tramos', 'vaciados', 'escenas', 'msDibujo', 'msSonido', 'msCpu'] as const
const MEDIDAS_PSP = ['regiones', 'vivas', 'bloques', 'instrucciones', 'invalidadas', 'modulos', 'kb', 'msTraducir', 'entradas', 'interpretados', 'vaciados', 'msListas', 'msWebgl', 'msSombreadores', 'sombreadores', 'glDibujos', 'glFundidos', 'sinPintar', 'listaSombreadores', 'msLista', 'listaPendientes', 'sombSaltados'] as const
/** Nintendo 64 (v0.118.0): el dibujo en lotes (nucleos/n64/PuchiGlN64.cpp) y las imágenes repetidas que no se vuelven a pintar (v0.139.0) */
const MEDIDAS_N64 = ['glDibujos', 'glFundidos', 'glLotes', 'glOrdenes', 'glSubidas', 'glKb', 'msLotes', 'sinPintar'] as const
/** PlayStation (v0.99.0): las del traductor propio (nucleos/psx/Traductor.cpp) */
const MEDIDAS_PSX = ['regiones', 'vivas', 'invalidadas', 'fallidas', 'instrucciones', 'kb', 'msTraducir', 'msModulos', 'entradas', 'interpretados'] as const
/** Nintendo DS (v0.157.0, nucleos/melonds_dibujo.patch): `ciclos9`, los que trabaja el ARM9; los ms, de los fotogramas `medidos` (el 3D, de todos) */
const MEDIDAS_NDS = [
  'instr9', 'instr7', 'ms2D', 'ms3D', 'medidos', 'sinVer', 'fotogramas', 'ciclos9',
  // El traductor del ARM9 (v0.158.0, nucleos/nds/PuchiArm9.cpp)
  'vivas', 'regiones', 'instrucciones', 'kb', 'msTraducir', 'entradas', 'ciclosTr', 'lentas', 'invalidadas', 'vaciados', 'rechazados', 'pasos', 'aMedias', 'ciclosMedias',
] as const
/** Ciclos del ARM9 en un fotograma: 263 líneas de 355 puntos, a 12 ciclos por punto */
const CICLOS_NDS = 263 * 355 * 12
declare const __VERSION_NUCLEO_3DS__: string
/** Dieciséis letras: el núcleo que hizo el código guardado (v0.202.0) */
const VERSION_3DS = typeof __VERSION_NUCLEO_3DS__ === 'string' ? __VERSION_NUCLEO_3DS__ : 'sin-version-3ds.'
/** Nintendo 3DS (v0.89.0): las del traductor (nucleos/n3ds/puchi_wasm.cpp) y las del dibujo (`puchi_gl`, puchi_webgl.inc) */
const MEDIDAS_3DS = ['regiones', 'vivas', 'bloques', 'instrucciones', 'invalidadas', 'modulos', 'kb', 'msTraducir', 'entradas', 'interpretados', 'vaciados', 'pasos', 'vectores', 'rechazados', 'mTraducido', 'mInterprete', 'salidas', 'rehechas', 'vueltas', 'deAntes', 'deAntesUsadas'] as const
const CAUSAS_3DS = ['msTraducir', 'regiones', 'vueltas', 'invalidadas', 'vaciados', 'mTraducido', 'mInterprete'] as const
const CAUSAS_GL_3DS = ['programas', 'msSombreadores', 'lecturas', 'msLecturas', 'dibujos', 'kbVertices', 'copias', 'borrados'] as const
const MEDIDAS_GL_3DS = ['dibujos', 'triangulos', 'kbVertices', 'programas', 'lecturas', 'tablas', 'copias', 'sinAcelerar', 'mallas', 'repetidas', 'msDibujo', 'msSombreadores', 'msLecturas', 'saltados', 'fallidos', 'sinEsperar', 'lista', 'msLista', 'pendientes', 'campo', 'sinPintar', 'compartidas', 'msSombMax', 'medidos', 'msResto', 'msProcesador', 'msTraduciendo', 'msSistema', 'msGrafica', 'msPantalla', 'msSonido', 'borrados', 'borradosJuntos', 'saltadas', 'dibujosSaltados', 'rehechas', 'ojos', 'vecesReloj', 'recolocadas'] as const

/**
 * Neo Geo (v0.53.0): FinalBurn Neo lleva Select del mando de la consola de casa en L3 (el Select de
 * libretro es la moneda de la recreativa). Select de la app pulsa los dos: sirve en los dos modos
 */
export function aNeoGeo(mascara: number): number {
  const SELECT = 1 << 2
  const L3 = 1 << 14
  return mascara & SELECT ? mascara | L3 : mascara
}

/**
 * Botones de la app a los del núcleo de Nintendo 64: su A es la B de libretro y su B, la Y. Los botones
 * C ya han ido a la palanca derecha y no pasan.
 */
export function aN64(mascara: number): number {
  const A = 1 << 8
  const B = 1 << 0
  const Y = 1 << 1
  const resto = mascara & 0xffff & ~(A | B | Y)
  return resto | (mascara & A ? B : 0) | (mascara & B ? Y : 0)
}

/**
 * Funciones del núcleo donde ha fallado, de la más interna a la de fuera, a partir de la pila del error
 * original (v0.32.1). Solo nombres de funciones del núcleo: nada del juego. Admite el formato de Safari
 * («nombre@…wasm…» o «wasm-function[nombre]») y el de Chrome («at n64.wasm.nombre (…)»).
 */
export function funcionesDelFallo(pila: string, maximo = 10): string[] {
  const nombres: string[] = []
  for (const linea of pila.split('\n')) {
    if (!/wasm/.test(linea)) continue
    // Por orden: Chrome, nombre delante de la @ (Safari) y, si no hay nombre, el número de la función
    const m = /\.wasm\.([^\s(]+)/.exec(linea) ?? /^\s*([^@\s]+)@/.exec(linea) ?? /wasm-function\[([^\]]+)\]/.exec(linea)
    if (!m) continue
    const nombre = m[1].replace(/\(.*$/, '').slice(0, 60)
    if (nombres[nombres.length - 1] !== nombre) nombres.push(nombre)
    if (nombres.length >= maximo) break
  }
  return nombres
}

/** Lo que hace el núcleo de PlayStation para las texturas en HD (v0.104.0, nucleos/psx/Hd.c); null si es uno anterior */
function sumasPsx(m: Modulo): SumasPsx | null {
  if (!m._puchi_hd_espejo) return null
  // La memoria del núcleo puede crecer, y las vistas de antes dejan de valer
  let buffer: ArrayBufferLike | null = null
  let espejo: Uint16Array = new Uint16Array()
  let hueco: Uint32Array = new Uint32Array()
  const alDia = () => {
    if (m.HEAPU8.buffer === buffer) return
    buffer = m.HEAPU8.buffer
    espejo = new Uint16Array(buffer, m._puchi_hd_espejo!(), 1024 * 512)
    hueco = new Uint32Array(buffer, m._puchi_hd_hueco(), 1024)
  }
  return {
    espejo: () => {
      alDia()
      return espejo
    },
    zona: (x, y, w, h) => {
      m._puchi_hd_zona(x, y, w, h)
      alDia()
      return [hueco[1], hueco[0]]
    },
    buscador: (grupos) => {
      const p = m._malloc(grupos.byteLength)
      if (!p) return () => []
      new Uint32Array(m.HEAPU8.buffer, p, grupos.length).set(grupos)
      return (x, y) => {
        const n = m._puchi_hd_paleta(p, grupos.length, x, y)
        alDia()
        return Array.from(hueco.subarray(0, Math.min(n, 1024)))
      }
    },
  }
}

/** Los que lleva la captura de un dibujo que no cuadra: el juego alterna dos imágenes, así que dos de cada (v0.109.0) */
const FOTOGRAMAS_CAPTURA = 4

/**
 * El final de un estado de PlayStation (v0.104.0): lo que el juego ha mandado a la memoria de vídeo, para que las texturas
 * de un pack vuelvan al cargarlo. Sus palabras, cuántas son y esta marca
 */
const MARCA_ENVIOS = [0x48434850, 0x31564e45]

function conEnvios(estado: Uint8Array, envios: Uint32Array): Uint8Array {
  const s = new Uint8Array(estado.length + envios.byteLength + 12)
  s.set(estado)
  s.set(new Uint8Array(new Uint32Array([...envios, envios.length, ...MARCA_ENVIOS]).buffer), estado.length)
  return s
}

/** El estado como lo entiende el núcleo y sus envíos: ninguno en los de antes */
export function sinEnvios(d: Uint8Array): { estado: Uint8Array; envios: Uint32Array } {
  const v = new DataView(d.buffer, d.byteOffset, d.byteLength)
  const f = d.length
  if (f < 12 || v.getUint32(f - 8, true) !== MARCA_ENVIOS[0] || v.getUint32(f - 4, true) !== MARCA_ENVIOS[1]) return { estado: d, envios: new Uint32Array(0) }
  const n = v.getUint32(f - 12, true)
  const desde = f - 12 - n * 4
  if (desde < 0) return { estado: d, envios: new Uint32Array(0) }
  return { estado: d.subarray(0, desde), envios: new Uint32Array(d.slice(desde, f - 12).buffer) }
}

export class Nucleo {
  private readonly m: Modulo
  readonly nombre: NombreNucleo
  /** Lienzo donde dibuja el núcleo con WebGL (Nintendo 64); null en los demás */
  get lienzoGL(): OffscreenCanvas | null {
    return this.dibujo?.lienzo ?? this.lienzoNucleo
  }
  private readonly lienzoNucleo: OffscreenCanvas | null
  /**
   * PlayStation dibujada con WebGL 2 (v0.103.0): repite, a más resolución, lo que el núcleo dibuja por software. Su
   * lienzo es `lienzoGL`
   */
  private dibujo: DibujoPsx | null
  /** El núcleo apunta lo que se dibuja: desde el primer fotograma y otra vez tras cargar un estado o reiniciar */
  private apuntando = false

  private constructor(m: Modulo, nombre: NombreNucleo, lienzoGL: OffscreenCanvas | null, dibujo: DibujoPsx | null = null) {
    this.m = m
    this.nombre = nombre
    this.lienzoNucleo = dibujo ? null : lienzoGL
    this.dibujo = dibujo
  }

  /**
   * Resultado de la última llamada al puente. En Nintendo 64, el núcleo va en corrutinas (fibras de
   * Asyncify) y lo que devuelve una función que cambia de corrutina por el camino no es fiable.
   */
  private resultado(devuelto: number): number {
    return this.m._pf_resultado ? this.m._pf_resultado() : devuelto
  }

  /** Una excepción de C++ no trae texto: se lo pide al núcleo (v0.88.1) */
  private mensajeDe(e: unknown): string | null {
    if (typeof WebAssembly.Exception !== 'function' || !(e instanceof WebAssembly.Exception)) return null
    try {
      return this.m.getExceptionMessage?.(e).filter(Boolean).join(': ') || 'Excepción del núcleo'
    } catch {
      return 'Excepción del núcleo'
    }
  }

  /** Por qué no ha arrancado el juego, si el núcleo lo dice (PSP, v0.88.1), o '' */
  errorArranque(): string {
    return this.textoDe(this.m._puchi_error?.(), 400)
  }

  /** Llama al núcleo; si falla, el error lleva las funciones donde ha ocurrido (v0.32.1). */
  private llamar<T>(f: () => T): T {
    try {
      return f()
    } catch (e) {
      // El error de dentro de las fibras rara vez pasa por donde se guarda el original: si no lo hay,
      // las funciones salen de la pila del propio error (v0.36.0)
      const original = this.m.errorOriginal as { stack?: string } | undefined
      this.m.errorOriginal = undefined
      const pila = original?.stack ?? (e as { stack?: string } | undefined)?.stack
      const funciones = pila ? funcionesDelFallo(pila) : []
      const mensaje = this.mensajeDe(e)
      if (!funciones.length) throw mensaje ? new Error(mensaje) : e
      throw new Error(`${mensaje ?? (e as Error)?.message ?? String(e)} | en: ${funciones.join(' < ')}`)
    }
  }

  static async cargar(nombre: NombreNucleo, extra: Record<string, string> = {}): Promise<Nucleo> {
    const raiz = raizNucleos()
    const { crear, modulo } = await prepararNucleo(nombre)
    let fallo: (e: unknown) => void = () => undefined
    const fallado = new Promise<never>((_, rechazar) => (fallo = rechazar))
    const creado = crear({
      locateFile: (ruta) => `${raiz}${ruta}`,
      print: () => undefined,
      printErr: (t) => console.warn(t),
      // Con el módulo ya compilado, solo queda crear la instancia (memoria propia para cada juego)
      instantiateWasm: (imports, exito) => {
        WebAssembly.instantiate(modulo, imports).then((instancia) => exito(instancia, modulo), fallo)
        return {}
      },
    })
    // Si la instancia falla, Emscripten no se entera: sin esto, la carga se quedaría esperando
    const m = await Promise.race([creado, fallado])
    // El núcleo de Nintendo 64 dibuja con WebGL 2 en este lienzo (el puente lo busca como «!lienzo»)
    const gl = CON_WEBGL[nombre]
    let lienzoGL: OffscreenCanvas | null = null
    let hilo: HiloDibujo | null = null
    if (gl) {
      if (typeof OffscreenCanvas === 'undefined' || !m.specialHTMLTargets) throw new Error(`Este aparato no puede dibujar ${CONSOLA_WEBGL[nombre]} (sin OffscreenCanvas).`)
      // Antes de cargar (v0.36.0): sin WebGL 2 en el lienzo, el núcleo fallaba al descargar con un error sin explicación
      if (!new OffscreenCanvas(1, 1).getContext('webgl2')) throw new Error(`Este aparato no puede dibujar ${CONSOLA_WEBGL[nombre]} (sin WebGL 2 en el hilo del juego; hace falta una versión más reciente de iOS).`)
      // A la medida con la que va a dibujar el núcleo (v0.34.0: se puede elegir 320 x 240). La 3DS lo cambia ella
      // misma según la disposición de las pantallas (v0.89.0)
      const opciones: Record<string, string> = { ...OPCIONES[nombre], ...extra }
      const medida = /^(\d+)x(\d+)$/.exec(opciones['mupen64plus-169screensize'] ?? opciones['mupen64plus-43screensize'] ?? opciones.reicast_internal_resolution ?? opciones.ppsspp_internal_resolution ?? '')
      const [ancho, alto] = [medida ? Number(medida[1]) : gl.ancho, medida ? Number(medida[2]) : gl.alto]
      // El dibujo en otro hilo (v0.202.0): el núcleo toma por suyo un lienzo que solo apunta. Si no arranca, en este como siempre
      if (extra[OPCION_HILO_DIBUJO] === 'si') hilo = await HiloDibujo.crear(ancho, alto, candadoPuesto())
      lienzoGL = hilo ? (hilo.lienzo as unknown as OffscreenCanvas) : new OffscreenCanvas(ancho, alto)
      m.specialHTMLTargets['!lienzo'] = lienzoGL
    }
    // PlayStation con la tarjeta gráfica (v0.103.0). Sin WebGL 2, se queda el dibujo de siempre
    let dibujo: DibujoPsx | null = null
    if (nombre === 'psx' && extra[OPCION_ESCALA_PSX] && m._puchi_hd_pon && typeof OffscreenCanvas !== 'undefined') {
      try {
        dibujo = new DibujoPsx(Number(extra[OPCION_ESCALA_PSX]), undefined, sumasPsx(m))
      } catch (e) {
        console.warn(`PlayStation, sin dibujo con la tarjeta gráfica: ${(e as Error)?.message ?? e}`)
      }
    }
    const n = new Nucleo(m, nombre, lienzoGL, dibujo)
    n.ponerHilo(hilo)
    // Las opciones de la app, antes de iniciar el núcleo (v0.40.0): el puente guarda 64 y al iniciar el
    // núcleo apunta las suyas por defecto. La N64 declara 85 y la PlayStation 76: con las de la app
    // después, las que no estaban ya en la lista se perdían sin aviso (la de los sombreadores de la N64)
    for (const [k, v] of Object.entries({ ...OPCIONES[nombre], ...extra })) if (k !== OPCION_ESCALA_PSX && k !== OPCION_HILO_DIBUJO) n.opcion(k, v)
    m._pf_iniciar()
    // Si el iPhone se lleva la tarjeta gráfica (memoria, segundo plano), el núcleo seguiría dibujando en
    // un contexto muerto y la pantalla se quedaría en negro sin aviso: el siguiente fotograma falla con
    // su explicación y la sesión se para (v0.36.0)
    lienzoGL?.addEventListener('webglcontextlost', n.alPerderContexto)
    // En PlayStation no hace falta parar: la imagen se rehace con otra (v0.108.0)
    dibujo?.lienzo.addEventListener('webglcontextlost', n.alPerderTarjeta)
    return n
  }

  private traduce = true
  private texto(s: string): number {
    return this.m.stringToNewUTF8(s)
  }

  opcion(clave: string, valor: string): void {
    if (clave === OPCION_NEW3DS) {
      this.new3dsElegida = valor === 'si'
      return
    }
    // Nintendo 64 (v0.143.0) y Nintendo DS (v0.158.0): traducir el código del juego, también en marcha. Al abrir se manda dos veces: solo si cambia,
    // porque el núcleo olvida lo que ya había traducido
    if (clave === OPCION_TRADUCTOR_N64 || clave === OPCION_TRADUCTOR_NDS) {
      const si = valor !== 'no'
      if (si !== this.traduce) (clave === OPCION_TRADUCTOR_N64 ? this.m._puchi_tr_ajuste : this.m._puchi_ajuste)?.(0, si ? 1 : 0)
      this.traduce = si
      return
    }
    // «Mejorar imagen» (Nintendo 64, v0.154.0, PSP, v0.177.0, y Nintendo 3DS, v0.188.0), con el juego en marcha: lo hace el puente con la imagen ya dibujada
    if (clave === OPCION_MEJORA) {
      const { modo, ancho, alto } = leerMejora(valor)
      this.m._pf_mejora?.(modo, ancho, alto)
      return
    }
    const k = this.texto(clave)
    const v = this.texto(valor)
    this.m._pf_opcion(k, v)
    this.m._free(k)
    this.m._free(v)
  }

  /**
   * El dibujo va en otro hilo (v0.202.0, Nintendo 3DS; `glAparte.ts`): cada imagen llega aparte en cuanto está, como la de la
   * GameCube con dos hilos
   */
  private hilo: HiloDibujo | null = null
  private ponerHilo(h: HiloDibujo | null): void {
    this.hilo = h
    if (h) h.alImagen = (imagen, ancho, alto) => (this.alImagenAparte ? this.alImagenAparte(imagen, ancho, alto) : imagen.close())
  }
  get imagenAparte(): boolean {
    return !!this.hilo
  }
  alImagenAparte: ((imagen: ImageBitmap, ancho: number, alto: number) => void) | null = null
  private hiloAntes = { msOrdenes: 0, msEnvio: 0, ordenes: 0, imagenes: 0, respuestas: 0, msRespuestas: 0, msImagenes: 0 }

  /** Lo del otro hilo, para el registro: por imagen, lo que tarda en dibujarla y en mandarla; y lo que el juego le ha esperado */
  private medidaHilo(campos: number): Record<string, number | string> {
    const h = this.hilo
    if (!h) return {}
    const { msMayor, ...m } = h.medidas()
    const ahora = { ...m, respuestas: h.esperas.respuestas, msRespuestas: h.esperas.msRespuestas, msImagenes: h.esperas.msImagenes }
    const antes = this.hiloAntes
    this.hiloAntes = ahora
    const n = Math.max(1, ahora.imagenes - antes.imagenes)
    const r = (v: number) => Math.round(v * 100) / 100
    const quien = [...h.esperas.quien].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${k} ${v}`).join(', ')
    h.esperas.quien.clear()
    return {
      hilos: 2,
      msHilo: r((ahora.msOrdenes - antes.msOrdenes) / n),
      msEnvioHilo: r((ahora.msEnvio - antes.msEnvio) / n),
      msHiloMax: Math.round(msMayor),
      glOrdenes: Math.round((ahora.ordenes - antes.ordenes) / n),
      msEsperaHilo: r((ahora.msImagenes - antes.msImagenes) / campos),
      preguntas: ahora.respuestas - antes.respuestas,
      msPreguntas: Math.round(ahora.msRespuestas - antes.msRespuestas),
      ...(quien ? { preguntan: quien } : {}),
    }
  }

  /** Con «Mejorar imagen», el lienzo mide lo que la pantalla y la imagen del juego, lo que dice el puente (v0.154.0) */
  medidaBase(): { ancho: number; alto: number } | undefined {
    const ancho = this.m._pf_mejora_dato?.(1) ?? 0
    const alto = this.m._pf_mejora_dato?.(2) ?? 0
    return ancho > 0 && alto > 0 ? { ancho, alto } : undefined
  }

  /** Cómo se ha hecho la última imagen: las veces sobre la de la consola (Nintendo 64, PSP y 3DS) y el modo de la mejora que se ha usado */
  imagenReal(): ImagenReal | null {
    const base = this.medidaBase()
    if (!base || !this.m._pf_mejora_dato) return null
    // 3DS: la medida depende de cómo van las pantallas. Una encima de otra son 480 líneas; en las demás, 240
    if (this.nombre === 'azahar') return { escala: Math.round((base.alto / (base.ancho < base.alto ? 480 : 240)) * 4) / 4, mejora: this.m._pf_mejora_dato(0) }
    return { escala: base.ancho / (this.nombre === 'ppsspp' ? 480 : 320), mejora: this.m._pf_mejora_dato(0) }
  }

  /** Carga el juego. La partida se pasa aquí porque algunos núcleos la leen de un fichero al cargar. */
  cargarJuego(rom: Uint8Array, extension: string, partida?: { datos: Uint8Array; rtc?: Uint8Array }, nombreFichero?: string): boolean {
    // Neo Geo (v0.53.0): FinalBurn Neo reconoce el juego por el nombre del ZIP y lo lee por su ruta. El
    // núcleo copia las ROMs a su memoria al cargar: después el ZIP se borra, para no tenerlo dos veces
    if (this.nombre === 'fbneo' && this.m.FS) {
      const ruta = `/juegos/${romsetNeoGeo(nombreFichero ?? 'juego.zip')}.zip`
      this.m.FS.mkdirTree('/juegos')
      this.m.FS.writeFile(ruta, rom)
      const r = this.texto(ruta)
      const ok = this.llamar(() => this.resultado(this.m._pf_cargar_ruta!(r))) === 1
      this.m._free(r)
      // También el del juego original de las versiones (en /sistema): solo se lee al cargar. La BIOS se
      // queda: el núcleo la vuelve a leer si cambia de BIOS
      const sueltos = [ruta, ...this.m.FS.readdir('/sistema').filter((n) => n.endsWith('.zip') && n !== 'neogeo.zip').map((n) => `/sistema/${n}`)]
      for (const f of sueltos) {
        try {
          this.m.FS.unlink(f)
        } catch {
          /* sin el fichero, nada */
        }
      }
      return ok
    }
    const fichero = PARTIDA_EN_FICHERO[this.nombre]
    if (fichero && this.m.FS) {
      this.m.FS.mkdirTree(fichero.slice(0, fichero.lastIndexOf('/')))
      if (partida) this.m.FS.writeFile(fichero, partida.datos)
    }
    const p = this.m._malloc(rom.byteLength)
    // Sin memoria, malloc devuelve 0 y la ROM se escribiría encima del propio núcleo (v0.43.0)
    if (!p) throw new Error('No hay memoria para abrir el juego.')
    this.m.HEAPU8.set(rom, p)
    const ext = this.texto(extension)
    // El puente conserva la ROM hasta descargar (melonDS la relee al reiniciar); con N64 la libera al
    // cargar, porque el núcleo ya tiene la suya (v0.36.0)
    const ok = this.llamar(() => this.resultado(this.m._pf_cargar(p, rom.byteLength, ext))) === 1
    this.m._free(ext)
    return ok
  }

  ponerLector(l: LectorDisco): void {
    const w = this.m.FS?.filesystems.WORKERFS
    if (w) leerConLector(w, l)
  }

  /**
   * Carga un disco (PlayStation, v0.37.0) sin copiarlo a la memoria: los ficheros se montan en /disco
   * con WORKERFS, que los lee por trozos con FileReaderSync cuando el núcleo los pide. Solo en el hilo
   * del motor: en el hilo principal no hay lectura síncrona de ficheros.
   */
  cargarDisco(ficheros: File[], principal: string, inicial?: { indice: number; fichero: string }, partida?: { datos: Uint8Array }): boolean {
    const fs = this.m.FS
    if (!fs?.filesystems.WORKERFS || !this.m._pf_cargar_ruta) throw new Error('Este núcleo no puede abrir discos.')
    if (!('FileReaderSync' in globalThis)) throw new Error('Los juegos en disco solo funcionan con la emulación en un hilo aparte (Ajustes, Acerca de).')
    fs.mkdirTree('/disco')
    fs.mount(fs.filesystems.WORKERFS, { files: ficheros }, '/disco')
    // Dreamcast (v0.87.0): la tarjeta de memoria (VMU), en su fichero antes de cargar
    const tarjeta = PARTIDA_EN_FICHERO[this.nombre]
    if (tarjeta) {
      fs.mkdirTree(tarjeta.slice(0, tarjeta.lastIndexOf('/')))
      if (partida) fs.writeFile(tarjeta, partida.datos)
      this.tarjetaPuesta = !!partida
      this.tarjetaNueva = undefined
    }
    // PSP (v0.88.0): los datos guardados, en su carpeta antes de cargar
    const carpeta = PARTIDA_EN_CARPETA[this.nombre]
    if (carpeta) {
      fs.mkdirTree(carpeta)
      this.tarjetaPuesta = !!partida
      for (const e of partida ? desempaquetarTarjeta(partida.datos) : []) {
        const ruta = this.nombre === 'azahar' && e.ruta.startsWith(PREFIJO_CONSOLA) ? `${CONSOLA_3DS}/${e.ruta.slice(PREFIJO_CONSOLA.length)}` : `${carpeta}/${e.ruta}`
        if (e.datos) {
          fs.mkdirTree(ruta.slice(0, ruta.lastIndexOf('/')))
          fs.writeFile(ruta, e.datos)
        } else fs.mkdirTree(ruta)
      }
    }
    // Varios discos (v0.38.0): el núcleo arranca con el que estaba puesto (se elige antes de cargar)
    if (inicial && this.m._pf_disco_inicial) {
      const r = this.texto(`/disco/${inicial.fichero}`)
      this.m._pf_disco_inicial(inicial.indice, r)
      this.m._free(r)
    }
    const ruta = this.texto(`/disco/${principal}`)
    const ok = this.llamar(() => this.resultado(this.m._pf_cargar_ruta!(ruta))) === 1
    this.m._free(ruta)
    if (tarjeta && !partida && ok && fs.analyzePath(tarjeta).exists) this.tarjetaNueva = fs.readFile(tarjeta).slice()
    return ok
  }

  /**
   * El pack de texturas en HD del juego (PSP, v0.90.0), antes de cargarlo: el .zip se monta en /texturas, sin
   * copiarlo, con lo que la app sabe de él, y sus imágenes se preparan en otro hilo.
   */
  async ponerTexturas(t: TexturasDelJuego): Promise<void> {
    if (this.dibujo) {
      // PlayStation (v0.104.0): hay que saber qué lleva antes de que el juego mande sus texturas
      let pack: PackPsx | undefined
      try {
        pack = await PackPsx.abrir(t.fichero, new URL(raizNucleos(), self.location.href).href)
        const { dibujo } = this
        pack.usar((indice) => dibujo.ponerPack(indice))
        this.packPsx = pack
      } catch (e) {
        // El juego se abre igual, con sus texturas; el motivo va en el registro
        pack?.cerrar()
        this.falloPack = (e as Error)?.message ?? String(e)
      }
      return
    }
    const fs = this.m.FS
    if (!fs?.filesystems.WORKERFS || !this.m._puchi_texturas) return
    fs.mkdirTree('/texturas')
    const pack = new Blob([`${t.pack.codigos.join(' ')}\n${t.pack.carpeta}`])
    fs.mount(fs.filesystems.WORKERFS, { blobs: [{ name: 'textures.zip', data: t.fichero }, { name: 'pack.txt', data: pack }] }, '/texturas')
    this.texturas = new TexturasHd(this.m, t, new URL(raizNucleos(), self.location.href).href)
  }

  /** Código del disco que ha cargado el núcleo (PlayStation, v0.51.0), o '' */
  idDisco(): string {
    // Dreamcast (v0.87.0): el código del producto de la cabecera del disco; PSP (v0.88.0), el de PARAM.SFO
    const p = this.nombre === 'flycast' || this.nombre === 'ppsspp' ? this.m._puchi_id?.() : this.m._pf_id_disco?.()
    if (!p) return ''
    let t = ''
    for (let i = p; i < p + 15 && this.m.HEAPU8[i]; i++) t += String.fromCharCode(this.m.HEAPU8[i])
    return t.trim()
  }

  /** Discos del juego (v0.38.0): cuántos y cuál está puesto (desde 0); 0 si el núcleo no tiene */
  discos(): { total: number; actual: number } {
    return { total: this.m._pf_discos?.() ?? 0, actual: this.m._pf_disco_actual?.() ?? 0 }
  }

  /** Cambia de disco: lo expulsa, elige el otro y lo mete */
  cambiarDisco(indice: number, _ya?: boolean): boolean {
    return this.m._pf_cambiar_disco?.(indice) === 1
  }

  /**
   * Trucos (v0.48.0): vacía la lista del núcleo y pone estos códigos, uno por llamada. Devuelve
   * cuántos ha aceptado el puente (un núcleo anterior sin trucos, ninguno).
   */
  ponerTrucos(codigos: string[]): number {
    if (!this.m._pf_trucos_vaciar || !this.m._pf_truco) return 0
    this.m._pf_trucos_vaciar()
    let puestos = 0
    codigos.forEach((c, i) => {
      const t = this.texto(c)
      if (this.m._pf_truco!(i, t)) puestos++
      this.m._free(t)
    })
    return puestos
  }

  /** Tipo de mando del puerto 1 (v0.38.0): RETRO_DEVICE_JOYPAD o una subclase, como el DualShock */
  ponerMando(tipo: number): void {
    this.m._pf_mando?.(tipo)
  }

  /**
   * Lista de los sombreadores de GLideN64 (Nintendo 64, v0.40.0): el núcleo la escribe en cuanto prepara
   * uno nuevo y, si está al cargar el juego, los prepara todos al abrir y no en mitad de la partida
   */
  leerSombreadores(): FicheroSombreadores[] {
    const fs = this.m.FS
    this.m._puchi_guardar_sombreadores?.()
    const carpeta = CARPETAS_SOMBREADORES[this.nombre] ?? CARPETA_SOMBREADORES
    if (!fs?.analyzePath(carpeta).exists) return []
    const lista: FicheroSombreadores[] = []
    for (const nombre of fs.readdir(carpeta)) {
      if (!/\.(keys|glshadercache)$/.test(nombre) && nombre !== 'lista.bin') continue
      try {
        lista.push({ nombre, datos: fs.readFile(`${carpeta}/${nombre}`).slice() })
      } catch {
        /* sin el fichero, nada */
      }
    }
    return lista
  }

  /**
   * Nintendo 3DS (v0.202.0): lo que se tradujo la vez anterior. Se compila mientras el juego sigue, y cada trozo solo se usa si la
   * memoria tiene el mismo código. Después de cargar el juego
   */
  ponerCodigo(datos: Uint8Array): number {
    const f = this.m._puchi_codigo_poner
    if (!f || new TextDecoder().decode(datos.subarray(0, VERSION_3DS.length)) !== VERSION_3DS) return 0
    const suyos = datos.subarray(VERSION_3DS.length)
    const p = this.m._malloc(suyos.length)
    if (!p) return 0
    this.m.HEAPU8.set(suyos, p)
    const n = f(p, suyos.length)
    this.m._free(p)
    return n
  }

  /** Lo traducido, para la próxima vez. Null si no hay bastante nuevo */
  leerCodigo(): Uint8Array | null {
    const f = this.m._puchi_codigo
    const n = f?.(0) ?? 0
    if (!f || !n) return null
    const p = f(1) >>> 0
    const datos = new Uint8Array(VERSION_3DS.length + n)
    datos.set(new TextEncoder().encode(VERSION_3DS))
    datos.set(this.m.HEAPU8.subarray(p, p + n), VERSION_3DS.length)
    f(2)
    return datos
  }

  escribirSombreadores(lista: FicheroSombreadores[]): void {
    const fs = this.m.FS
    if (!fs || !lista.length) return
    const carpeta = CARPETAS_SOMBREADORES[this.nombre] ?? CARPETA_SOMBREADORES
    fs.mkdirTree(carpeta)
    for (const f of lista) if (/^[\w.-]+\.(keys|bin|glshadercache)$/.test(f.nombre)) fs.writeFile(`${carpeta}/${f.nombre}`, f.datos)
  }

  /** Deja un fichero en /sistema, donde el núcleo busca la BIOS (PlayStation, v0.37.0) */
  escribirSistema(nombre: string, datos: Uint8Array): void {
    if (!this.m.FS) return
    // Con carpeta dentro (Neo Geo en las pruebas, v0.53.0: fbneo/patched/neogeo.zip)
    const ruta = `/sistema/${nombre}`
    this.m.FS.mkdirTree(ruta.slice(0, ruta.lastIndexOf('/')))
    this.m.FS.writeFile(ruta, datos)
  }

  /** El iPhone se ha llevado el contexto de WebGL */
  private contextoPerdido = false
  private readonly alPerderContexto = () => {
    this.contextoPerdido = true
  }

  descargar(): void {
    this.texturas?.cerrar()
    this.texturas = undefined
    this.packPsx?.cerrar()
    this.packPsx = undefined
    this.lienzoGL?.removeEventListener('webglcontextlost', this.alPerderContexto)
    this.lienzoGL?.removeEventListener('webglcontextlost', this.alPerderTarjeta)
    try {
      this.m._pf_descargar()
    } catch (e) {
      // Tras un fallo a medias, el núcleo puede fallar también al cerrarse (v0.88.1): el módulo se descarta igual, y
      // este segundo error no puede tapar el primero ni impedir abrir otro juego
      console.warn(`El núcleo ha fallado al cerrarse: ${this.mensajeDe(e) ?? (e as Error)?.message ?? String(e)}`)
    }
    // Con el contexto perdido, Safari no suelta las texturas de la alta resolución: antes, una a una (v0.115.0)
    try {
      this.dibujo?.cerrar()
    } catch {
      /* ya sin tarjeta gráfica */
    }
    // Lo que el juego tiene en la tarjeta gráfica se suelta ya (v0.94.1; antes, solo si el cierre fallaba): si se
    // deja al recolector de Safari, dos juegos grandes seguidos pueden coincidir en memoria
    this.lienzoGL?.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext()
    this.hilo?.cerrar()
  }

  reiniciar(): void {
    this.apuntando = false
    this.llamar(() => this.m._pf_reiniciar())
  }

  botones(mascara: number): void {
    const c = mascara & (C_ARRIBA | C_ABAJO | C_IZQUIERDA | C_DERECHA)
    // Solo cuando cambian: al soltarlos, la palanca vuelve al centro
    if (this.m._pf_analogico && c !== this.cAntes) {
      // Botones C de Nintendo 64: la palanca derecha, a tope hacia cada lado
      const x = mascara & C_IZQUIERDA ? -PALANCA_MAX : mascara & C_DERECHA ? PALANCA_MAX : 0
      const y = mascara & C_ARRIBA ? -PALANCA_MAX : mascara & C_ABAJO ? PALANCA_MAX : 0
      this.m._pf_analogico(1, x, y)
      this.cAntes = c
    }
    this.m._pf_botones(this.nombre === 'n64' ? aN64(mascara) : this.nombre === 'fbneo' ? aNeoGeo(mascara) : this.nombre === 'flycast' ? aDreamcast(mascara) : this.nombre === 'azahar' ? a3ds(mascara) : mascara)
  }

  /** Lo que ocupa el núcleo en memoria, en MB */
  get memoriaMb(): number {
    return Math.round(this.m.HEAPU8.length / 1048576)
  }

  /**
   * Fotogramas sin dibujar (Neo Geo, v0.92.0): el juego y el sonido se hacen enteros y la imagen se queda como
   * estaba. Para los que se repiten al adelantar la imagen. En los demás núcleos no hace nada
   */
  saltarImagen(si: boolean): void {
    this.m._pf_saltar?.(si ? 1 : 0)
  }

  /** Nintendo DS (v0.157.0): ni este fotograma ni, quizá, el siguiente se van a ver (nucleos/melonds_dibujo.patch) */
  saltarDibujo(este: boolean, siguiente: boolean): void {
    if (this.nombre === 'melonds') this.m._pf_saltar?.((este ? 1 : 0) | (siguiente ? 2 : 0))
  }

  /**
   * Tras copiar el estado de otro núcleo igual (v0.92.0), lo que no va en él: la partida de Neo Geo. Si el
   * espejo escribiera en la suya algo que al final no pasó, se quedaría distinta para siempre
   */
  completarCopia(de: Nucleo): void {
    if (this.nombre !== de.nombre || this.nombre !== 'fbneo') return
    const mia = this.memoria(MEMORIA_PARTIDA)
    const suya = de.memoria(MEMORIA_PARTIDA)
    if (mia && suya && mia.length === suya.length) mia.set(suya)
  }

  /**
   * Fotos (v0.99.1, PlayStation; nucleos/psx/Foto.h): copia exacta de la consola en un momento, con la tarjeta de
   * memoria y la imagen doble, que se queda en la memoria del núcleo. Con ellas, una sola consola adelanta la imagen
   * para la tele y vuelve atrás cuando se toca un botón (`AdelantoUnico`). No es un estado: cargar uno le dice al juego
   * que la tarjeta es nueva y corta la voz del disco
   */
  get conFotos(): boolean {
    return this.m._puchi_foto_sacar !== undefined
  }

  /** False si no hay memoria */
  sacarFoto(i: number): boolean {
    this.sinRepetirHasta = this.hechos + 60
    if (this.llamar(() => this.m._puchi_foto_sacar!(i)) !== 1) return false
    try {
      this.dibujo?.sacarFoto(i)
    } catch {
      // Sin sitio en la tarjeta gráfica (v0.105.0): se deja de adelantar, como sin memoria; antes se paraba el juego
      this.dibujo?.soltarFotos()
      return false
    }
    return true
  }

  volverAFoto(i: number): void {
    if (this.llamar(() => this.m._puchi_foto_volver!(i)) !== 1) throw new Error('No se ha podido volver al momento del juego')
    // Sin la foto de la imagen (se han soltado o es otra tarjeta gráfica), la memoria de vídeo entera (v0.108.0)
    if (this.dibujo?.volverAFoto(i) === false) this.apuntando = false
  }

  soltarFotos(): void {
    this.m._puchi_fotos_soltar?.()
    this.dibujo?.soltarFotos()
  }

  /** Los fotogramas siguientes no se ven: el núcleo no prepara la imagen, solo dibuja */
  sinVer(si: boolean): void {
    this.oculto = si
    this.m._puchi_sin_ver?.(si ? 1 : 0)
  }

  private cAntes = 0
  /** Dreamcast (v0.87.0): si el juego ya tenía tarjeta guardada; una recién formateada no cuenta */
  private tarjetaPuesta = false
  private readonly vacia = new TarjetaVacia()
  /** Texturas en HD de PSP (v0.90.0) */
  private texturas?: TexturasHd
  /** Las de PlayStation (v0.104.0) */
  private packPsx?: PackPsx
  private falloPack = ''
  /** Partidas en carpeta (v0.89.0): lo último leído y cómo estaban sus ficheros */
  private partidaLeida: { firma: string; cuando: number; datos: { datos: Uint8Array } | null } | undefined
  private tarjetaNueva: Uint8Array | undefined
  /** Dreamcast (v0.87.0): lo apretados que están los gatillos de un mando físico */
  private gatilloL = 0
  private gatilloR = 0

  /** Gatillos analógicos de un mando físico (Dreamcast, v0.87.0), de 0 a 1; a 0 manda el botón */
  gatillos(l: number, r: number): void {
    if (l === this.gatilloL && r === this.gatilloR) return
    this.gatilloL = l
    this.gatilloR = r
    this.m._pf_gatillos?.(Math.round(l * 0x7fff), Math.round(r * 0x7fff))
  }

  /** Medidas del núcleo para el registro (Dreamcast, v0.87.0, PSP, v0.88.0, y PlayStation, v0.99.0): por fotograma, desde la última vez */
  medida(): Record<string, number | string> {
    const f = this.m._puchi_medida
    if (!f) return {}
    if (this.nombre === 'azahar') return this.medida3ds(f)
    const nombres: readonly string[] = this.nombre === 'psx' ? MEDIDAS_PSX : this.nombre === 'ppsspp' ? MEDIDAS_PSP : this.nombre === 'n64' ? MEDIDAS_N64 : this.nombre === 'melonds' ? MEDIDAS_NDS : MEDIDAS_DC
    const v = nombres.map((_, i) => f(i))
    const antes = this.medidaAntes
    this.medidaAntes = { v, n: this.hechos }
    const n = Math.max(1, this.hechos - (antes?.n ?? 0))
    const total = (k: string) => v[nombres.indexOf(k)]
    const d = (k: string) => total(k) - (antes?.v[nombres.indexOf(k)] ?? 0)
    const r = (x: number) => Math.round(x * 100) / 100
    // PlayStation (v0.99.0): por fotograma, las entradas en lo traducido y los bloques que hace el intérprete
    if (this.nombre === 'psx') {
      return {
        trEntradas: Math.round(d('entradas') / n),
        trInterpretados: Math.round(d('interpretados') / n),
        trNuevas: d('regiones'),
        trInvalidadas: d('invalidadas'),
        trMs: Math.round(d('msTraducir')),
        trRegiones: total('vivas'),
        trKb: Math.round(total('kb')),
        ...this.medidaDibujo(n),
        memMb: Math.round(this.m.HEAPU8.length / 1048576),
      }
    }
    // Nintendo DS (v0.157.0): por fotograma, las instrucciones de cada procesador y lo que tarda el dibujo; `arm9Pct`, lo
    // ocupado que tiene el juego el procesador principal
    if (this.nombre === 'melonds') {
      const f = Math.max(1, d('fotogramas'))
      return {
        instr9: Math.round(d('instr9') / f),
        instr7: Math.round(d('instr7') / f),
        arm9Pct: Math.round((100 * d('ciclos9')) / f / CICLOS_NDS),
        ms2D: r(d('ms2D') / Math.max(1, d('medidos'))),
        ms3D: r(d('ms3D') / Math.max(1, f - d('sinVer'))),
        sinVer: d('sinVer'),
        // El traductor del ARM9 (v0.158.0). instr9 son desde entonces las que sigue haciendo el intérprete
        trPct: Math.round((1000 * d('ciclosTr')) / Math.max(1, d('ciclos9'))) / 10,
        trMediasPct: Math.round((1000 * d('ciclosMedias')) / Math.max(1, d('ciclos9'))) / 10,
        trEntradas: Math.round((d('entradas') + d('aMedias')) / f),
        trLentas: Math.round(d('lentas') / f),
        trNuevas: d('regiones'),
        trMs: Math.round(d('msTraducir')),
        trInvalidadas: d('invalidadas'),
        trVaciados: d('vaciados'),
        trRechazados: d('rechazados'),
        trRegiones: total('vivas'),
        trKb: Math.round(total('kb')),
        memMb: Math.round(this.m.HEAPU8.length / 1048576),
      }
    }
    // Nintendo 64 (v0.118.0): por fotograma, el dibujo de GLideN64 en lotes (nucleos/n64/PuchiGlN64.h)
    if (this.nombre === 'n64') {
      return {
        ...Object.fromEntries((['glDibujos', 'glFundidos', 'glLotes', 'glOrdenes', 'glSubidas', 'glKb'] as const).map((k) => [k, Math.round((d(k) / n) * 10) / 10])),
        msLotes: r(d('msLotes') / n),
        sinPintar: d('sinPintar'),
        ...this.medidaN64(n),
        memMb: Math.round(this.m.HEAPU8.length / 1048576),
      }
    }
    return {
      ...(this.nombre === 'ppsspp'
        ? // PSP: las órdenes de dibujo del juego, lo que va a WebGL y, de ello, los sombreadores nuevos. El resto del
          // fotograma (`msFotograma`) es el procesador de la consola y el sonido. Desde la v0.120.0, los dibujos del
          // juego, los que se han unido al anterior y las imágenes repetidas que no se han vuelto a pintar. Y la primera vez, los
          // sombreadores de la vez anterior preparados al abrir, lo que se ha esperado y los que quedaban (v0.177.0)
          { glDibujos: Math.round(d('glDibujos') / n), glFundidos: Math.round(d('glFundidos') / n), sinPintar: d('sinPintar'), msListas: r(d('msListas') / n), msWebgl: r(d('msWebgl') / n), sombreadores: d('sombreadores'), msSombreadores: Math.round(d('msSombreadores')), ...(d('sombSaltados') ? { sombSaltados: d('sombSaltados') } : {}), ...(antes ? {} : { listaSombreadores: total('listaSombreadores'), msLista: Math.round(total('msLista')), listaPendientes: total('listaPendientes') }) }
        : { msProcesador: r((d('msCpu') - d('msDibujo') - d('msSonido') - d('msTraducir')) / n), msDibujo: r(d('msDibujo') / n), msSonido: r(d('msSonido') / n), escenas: r(d('escenas') / n) }),
      entradas: Math.round(d('entradas') / n),
      interpretados: Math.round(d('interpretados') / n),
      regionesNuevas: d('regiones'),
      invalidadas: d('invalidadas'),
      msTraducir: Math.round(d('msTraducir')),
      regiones: total('vivas'),
      kbCodigo: total('kb'),
      vaciados: d('vaciados'),
      memMb: Math.round(this.m.HEAPU8.length / 1048576),
      ...this.texturas?.medida(),
    }
  }

  /**
   * Nintendo 64 (v0.143.0). El traductor (nucleos/n64/Traductor.cpp): por campo, las entradas en lo traducido y las que lo
   * dejan a medias para el intérprete; desde la última vez, los ms de traducir y las regiones nuevas y quitadas; y lo que hay.
   * Los sombreadores de la vez anterior (Combiner.cpp): cuántos, los que faltaban al empezar, los ms de espera y los que el
   * juego ha pedido sin estar en la lista
   */
  private medidaN64(n: number): Record<string, number> {
    const f = this.m._puchi_tr_medida
    const s = this.m._puchi_n64_sombreadores
    const r: Record<string, number> = {}
    if (f) {
      const v = Array.from({ length: 12 }, (_, i) => f(i))
      const antes = this.trAntes
      this.trAntes = v
      const d = (i: number) => v[i] - (antes[i] ?? 0)
      Object.assign(r, { trEntradas: Math.round(d(8) / n), trAMedias: Math.round(d(9) / n), trMs: Math.round(d(0)), trNuevas: d(2), trReusadas: d(3), trQuitadas: d(7), trRegiones: v[6], trKb: v[10], ...(v[11] ? { trFallos: v[11] } : {}) })
    }
    if (s?.(0)) Object.assign(r, { sombLista: s(0), sombFaltaban: s(2), msSombAbrir: Math.round(s(3)), sombDespues: s(4), sombSinEsperar: s(6) })
    if (s) r.sombNuevos = s(5)
    return r
  }
  private trAntes: number[] = []

  /** PlayStation con la tarjeta gráfica (v0.103.0), por fotograma: ms de repetir el dibujo, órdenes a WebGL y piezas */
  private medidaDibujo(n: number): Record<string, number | string> {
    const d = this.dibujo
    if (!d) return {}
    const antes = this.dibujoAntes
    this.dibujoAntes = [this.msDibujar, d.dibujos, d.piezas]
    const [ms, dibujos, piezas] = this.dibujoAntes.map((v, i) => (v - antes[i]) / n)
    return { glMs: Math.round(ms * 100) / 100, glDibujos: Math.round(dibujos), glPiezas: Math.round(piezas), glEscala: d.escala, ...(this.packPsx ? { hdMb: d.mbPack } : {}), ...(this.ultimaLuz ? { glLuz: this.ultimaLuz } : {}), ...(this.vecesDebajo ? { glDebajo: this.vecesDebajo } : {}), ...(this.paletasMalas ? { glPaletas: this.paletasMalas } : {}), ...this.packPsx?.medida(), ...(this.falloPack ? { hdFallo: this.falloPack.slice(0, 80) } : {}) }
  }
  private dibujoAntes = [0, 0, 0]

  /**
   * Nintendo 3DS (v0.89.0). Por fotograma: lo que tarda el dibujo, los triángulos y los dibujos; desde la última vez:
   * lo traducido, los sombreadores nuevos y lo que se ha saltado mientras se preparaban. Y los avisos de Azahar que
   * no habían salido (funciones de la consola que no imita, errores del juego)
   */
  /**
   * Ahorrar batería (v0.198.0, Nintendo 3DS): en los juegos a 60 imágenes por segundo, el núcleo dibuja una de cada dos
   * (`PuchiAhorro`, nucleos/n3ds/src/video_core/puchi_ahorro.h). En los demás núcleos de libretro, el ahorro solo evita llevarlas a la pantalla
   */
  ponerAhorro(activo: boolean): void {
    this.ahorroPedido = activo
    this.m._puchi_ahorrar?.(activo ? 1 : 0)
  }
  private ahorroPedido = false
  private sirveAntes = { saltadas: 0, campos: 0 }

  ahorroSirve(): boolean | undefined {
    if (!this.m._puchi_ahorrar || !this.m._puchi_gl) return undefined
    const [saltadas, campos] = (['saltadas', 'campo'] as const).map((k) => this.m._puchi_gl!(MEDIDAS_GL_3DS.indexOf(k)))
    const d = { saltadas: saltadas - this.sirveAntes.saltadas, campos: campos - this.sirveAntes.campos }
    this.sirveAntes = { saltadas, campos }
    if (!this.ahorroPedido || d.campos < 120) return undefined
    return d.saltadas * 5 >= d.campos
  }

  /**
   * Nintendo 3DS, como la GameCube (v0.199.0): con unos 13 ms de media de los 16,7 que hay, un fotograma lento suelto hacía dos en
   * la tanda siguiente con una sola imagen, y Super Smash Bros. enseñaba 46 por segundo con el juego a 59
   */
  get unoConDeuda(): boolean {
    return this.nombre === 'azahar'
  }

  private causasAntes: number[] = []

  /**
   * Nintendo 3DS (v0.199.0): lo que ha hecho el núcleo desde la última vez. `mCiclos`, millones de ciclos de la consola: si suben, es
   * el juego el que pide más
   */
  causas(): Record<string, number> {
    const f = this.m._puchi_medida
    const gl = this.m._puchi_gl
    if (this.nombre !== 'azahar' || !f || !gl) return {}
    const v = [...CAUSAS_3DS.map((k) => f(MEDIDAS_3DS.indexOf(k))), ...CAUSAS_GL_3DS.map((k) => gl(MEDIDAS_GL_3DS.indexOf(k)))]
    const antes = this.causasAntes
    this.causasAntes = v
    return Object.fromEntries([...CAUSAS_3DS, ...CAUSAS_GL_3DS].map((k, i) => [k, v[i] - (antes[i] ?? v[i])]))
  }

  private medida3ds(f: (i: number) => number): Record<string, number | string> {
    const gl = this.m._puchi_gl
    const nombres: readonly string[] = [...MEDIDAS_3DS, ...(gl ? MEDIDAS_GL_3DS.map((n) => `gl_${n}`) : [])]
    const v = [...MEDIDAS_3DS.map((_, i) => f(i)), ...(gl ? MEDIDAS_GL_3DS.map((_, i) => gl(i)) : [])]
    const antes = this.medidaAntes
    this.medidaAntes = { v, n: this.hechos }
    const n = Math.max(1, this.hechos - (antes?.n ?? 0))
    const total = (k: string) => v[nombres.indexOf(k)] ?? 0
    const d = (k: string) => total(k) - (antes?.v[nombres.indexOf(k)] ?? 0)
    const r = (x: number) => Math.round(x * 100) / 100
    const avisos = this.textoDe(this.m._puchi_avisos?.(), 1500)
    const leidas = this.textoDe(this.m._puchi_lecturas?.(), 300)
    return {
      ...this.medidaHilo(n),
      // En qué se va cada fotograma (v0.190.0, nucleos/n3ds/src/common/puchi_reloj.h): se mide uno de cada 17. El código del juego,
      // las llamadas al sistema de la consola, las órdenes de dibujo, juntar las pantallas, el sonido y lo demás
      ...Object.fromEntries((['msProcesador', 'msSistema', 'msGrafica', 'msPantalla', 'msSonido', 'msResto', 'msTraduciendo'] as const).map((k) => [k, r(d(`gl_${k}`) / Math.max(1, d('gl_medidos')))])),
      // Millones de ciclos de la consola por fotograma: con `msProcesador`, lo que cuesta cada uno
      mCiclos: r((d('mTraducido') + d('mInterprete')) / n),
      // Lo que hace el código traducido de todo lo que ejecuta el procesador
      trPct: Math.round((1000 * d('mTraducido')) / Math.max(1e-6, d('mTraducido') + d('mInterprete'))) / 10,
      // Borrados con su propia pasada y los que van en la del dibujo
      borrados: Math.round((10 * d('gl_borrados')) / n) / 10,
      borradosJuntos: Math.round((10 * d('gl_borradosJuntos')) / n) / 10,
      // Imágenes repetidas que no se han vuelto a pintar (v0.188.0): los juegos a 30 o 20
      sinPintar: d('gl_sinPintar'),
      // Con el ahorro (v0.198.0), las imágenes que se quedan sin dibujar, por fotograma, y las que al final han hecho falta
      ...(d('gl_saltadas') ? { imagenesSinDibujar: r(d('gl_saltadas') / n), imagenesRehechas: d('gl_rehechas') } : {}),
      // Dibujos del ojo derecho que ya no se hacen, por fotograma (v0.198.0)
      ...(d('gl_ojos') ? { ojoDerecho: Math.round(d('gl_ojos') / n) } : {}),
      dibujos: Math.round(d('gl_dibujos') / n),
      triangulos: Math.round(d('gl_triangulos') / n),
      msLecturas: r(d('gl_msLecturas') / n),
      // Imágenes que el juego pide de vuelta, y cuáles (v0.200.0): cada una espera a la tarjeta gráfica
      ...(d('gl_lecturas') ? { lecturas: d('gl_lecturas'), leidas } : {}),
      // Y las que ya no esperan (v0.221.0): la memoria de una imagen mirada con otro ancho o formato
      ...(d('gl_recolocadas') ? { recolocadas: d('gl_recolocadas') } : {}),
      sinAcelerar: Math.round(d('gl_sinAcelerar') / n),
      sombreadores: d('gl_programas'),
      msSombreadores: Math.round(d('gl_msSombreadores')),
      // La parada más larga por ellos (v0.189.0)
      msSombMax: Math.round(total('gl_msSombMax')),
      // Dibujos en imágenes que van a las dos pantallas: no pueden llevar cada una su resolución
      ...(d('gl_compartidas') ? { compartidas: Math.round(d('gl_compartidas') / n) } : {}),
      saltados: d('gl_saltados'),
      fallidos: d('gl_fallidos'),
      sinEsperar: total('gl_sinEsperar'),
      deLaLista: total('gl_lista'),
      msLista: Math.round(total('gl_msLista')),
      entradas: Math.round(d('entradas') / n),
      interpretados: Math.round(d('interpretados') / n),
      regionesNuevas: d('regiones'),
      // Accesos que no iban a la memoria corriente y ha hecho el intérprete, y regiones rehechas por ellos (v0.190.0)
      salidas: Math.round(d('salidas') / n),
      rehechas: d('rehechas'),
      invalidadas: d('invalidadas'),
      // Las que han vuelto de la reserva sin traducirse (v0.199.0)
      recuperadas: d('vueltas'),
      // Lo traducido la vez anterior (v0.202.0): lo que se ha puesto al abrir y lo que ha servido
      ...(total('deAntes') ? { deAntes: total('deAntes'), deAntesUsadas: total('deAntesUsadas') } : {}),
      // Veces que se pregunta la hora en cada fotograma medido: lo que cuesta medir
      vecesReloj: Math.round(d('gl_vecesReloj') / Math.max(1, d('gl_medidos'))),
      msTraducir: Math.round(d('msTraducir')),
      regiones: total('vivas'),
      kbCodigo: total('kb'),
      vaciados: d('vaciados'),
      memMb: Math.round(this.m.HEAPU8.length / 1048576),
      ...(avisos ? { avisos } : {}),
    }
  }

  /** Un texto del núcleo, terminado en cero */
  private textoDe(p: number | undefined, maximo: number): string {
    if (!p) return ''
    let fin = p
    while (fin < p + maximo && this.m.HEAPU8[fin]) fin++
    return new TextDecoder().decode(this.m.HEAPU8.slice(p, fin)).trim()
  }

  private medidaAntes: { v: number[]; n: number } | undefined
  private hechos = 0

  /** Palanca izquierda (Nintendo 64), de -1 a 1 en cada eje; y hacia abajo es positivo. */
  palanca(x: number, y: number): void {
    const a = (v: number) => Math.max(-PALANCA_MAX, Math.min(PALANCA_MAX, Math.round(v * PALANCA_MAX)))
    this.m._pf_analogico?.(0, a(x), a(y))
  }

  /** Palanca derecha (PlayStation con DualShock, v0.38.0), de -1 a 1 en cada eje. */
  palancaDerecha(x: number, y: number): void {
    const a = (v: number) => Math.max(-PALANCA_MAX, Math.min(PALANCA_MAX, Math.round(v * PALANCA_MAX)))
    this.m._pf_analogico?.(1, a(x), a(y))
  }

  /** La imagen del último fotograma está en `lienzoGL` y no en la memoria del núcleo. */
  get imagenGL(): boolean {
    // Mientras no cuadre, o sin tarjeta gráfica, la del dibujo de siempre (v0.109.0)
    return this.dibujo ? this.vigia.debajo || (this.dibujo.nueva && !this.dibujo.perdida) : !!this.lienzoGL && this.m._pf_imagen_gl?.() === 1
  }

  /** Toque en la imagen (Nintendo DS): x e y de 0 a 1 sobre todo el fotograma, o null al soltar. */
  puntero(x: number | null, y = 0): void {
    if (x === null) {
      this.m._pf_puntero(0, 0, 0)
      return
    }
    const a = (v: number) => Math.max(-0x8000, Math.min(0x7fff, Math.round(v * 0x10000 - 0x8000)))
    this.m._pf_puntero(a(x), a(y), 1)
  }

  /** Ejecuta un fotograma; true si hay imagen nueva. */
  fotograma(): boolean {
    this.texturas?.poner()
    if (this.contextoPerdido) throw new Error('El iPhone ha retirado la tarjeta gráfica al juego. Vuelve a abrirlo para seguir donde lo dejaste.')
    this.hechos++
    if (this.dibujo) this.mirarTarjeta(this.dibujo)
    if (this.dibujo && !this.apuntando) {
      this.m._puchi_hd_pon!(1)
      this.apuntando = true
    }
    const hay = this.llamar(() => this.resultado(this.m._pf_fotograma())) === 1
    if (this.dibujo) this.dibujarSinParar(this.dibujo)
    if (this.hilo && hay && this.m._pf_imagen_gl?.() === 1) {
      const { width, height } = this.hilo.lienzo
      this.hilo.presenta(width, height, this.medidaBase() ?? { ancho: width, alto: height })
    }
    return hay
  }

  /**
   * El dibujo en alta resolución va encima del de siempre: si falla, el juego no se para (v0.112.0). Con la tarjeta gráfica
   * retirada a mitad del fotograma, `mirarTarjeta` sigue con otra en el siguiente; si no, el dibujo de siempre
   */
  private dibujarSinParar(d: DibujoPsx): void {
    try {
      this.dibujar(d)
    } catch (e) {
      this.captura = null
      this.apuntando = false
      this.m._puchi_hd_vaciar()
      if (d.perdida || this.avisoDibujo === 'fallido') return
      enviarRegistro('PlayStation: fallo al dibujar en alta resolución', { motivo: ((e as Error)?.message ?? String(e)).slice(0, 120) })
      this.vigia.debajo = true
      this.avisoDibujo = 'fallido'
    }
  }

  /** Lo que el núcleo ha apuntado en este fotograma, a la tarjeta gráfica (v0.103.0) */
  private dibujar(d: DibujoPsx): void {
    const t0 = performance.now()
    const p = this.m._puchi_hd_datos()
    const ordenes = new Uint32Array(this.m.HEAPU8.buffer, p, this.m._puchi_hd_largo())
    if (this.captura && !d.capturable) this.captura = null
    if (this.captura) this.capturarAntes(d, ordenes)
    const sinVer = d.nueva
    d.nueva = false
    d.repetida = false
    // En el modo tele no: hay fotogramas que no preparan su imagen, y las fotos cambian lo dibujado
    const v = this.captura || this.hechos < this.sinRepetirHasta ? null : this.videoDebajo()
    if (!v) d.sinRepetir()
    d.leer(ordenes, !!v && !this.repeticion.cambia(v))
    this.repetida = d.repetida && !d.nueva
    const esta = d.nueva
    d.nueva ||= sinVer
    if (esta) this.presentadas++
    // Si algo no ha cabido, el fotograma siguiente empieza con la memoria de vídeo entera
    if (this.m._puchi_hd_perdido()) {
      this.apuntando = false
      d.soltarFotos()
    }
    this.m._puchi_hd_vaciar()
    if (this.captura) this.capturarDespues(d)
    else this.vigilar(d, esta)
    this.packPsx?.pedir()
    this.msDibujar += performance.now() - t0
  }
  private msDibujar = 0
  /** La imagen de este fotograma es la que ya se ve, y no se ha vuelto a dibujar (v0.206.0) */
  repetida = false
  private readonly repeticion = new ImagenRepetida()
  private sinRepetirHasta = 0

  /** El iPhone se ha llevado la tarjeta gráfica (memoria, segundo plano), lo haya avisado o no: se sigue con otra (v0.108.0) */
  private mirarTarjeta(d: DibujoPsx): void {
    if (this.avisoDibujo === 'fallido' || (!this.tarjetaPerdida && !d.perdida) || this.hechos < this.otroIntento) return
    const remedio = this.vigia.perdida(!!this.packPsx, performance.now())
    enviarRegistro('PlayStation: el iPhone ha retirado la tarjeta gráfica', { remedio, avisado: this.tarjetaPerdida ? 1 : 0, ...this.packPsx?.medida() })
    this.remediar(d, remedio, true)
  }
  private tarjetaPerdida = false
  /** Sin otra tarjeta gráfica todavía (al volver de segundo plano puede tardar): hasta qué fotograma se espera */
  private otroIntento = 0
  private readonly alPerderTarjeta = () => {
    this.tarjetaPerdida = true
  }

  private remediar(d: DibujoPsx, remedio: RemedioDibujo, perdida: boolean): void {
    if (remedio === 'fallido') {
      this.avisoDibujo = 'fallido'
      return
    }
    if (remedio === 'sinPack') this.cerrarPack()
    if (remedio === 'tarjeta' || perdida) this.otraTarjeta(d)
    else if (remedio === 'sinPack') d.quitarPack()
    // Las fotos del modo tele llevan la misma imagen mala
    this.dibujo?.soltarFotos()
    this.apuntando = false
  }

  private cerrarPack(): void {
    this.packPsx?.cerrar()
    this.packPsx = undefined
  }

  /** Empieza a dibujar en otra tarjeta gráfica, con las texturas que ya estaban preparadas */
  private otraTarjeta(d: DibujoPsx): void {
    d.lienzo.removeEventListener('webglcontextlost', this.alPerderTarjeta)
    // Antes se suelta la que había: las dos a la vez pueden no caber
    d.cerrar()
    this.tarjetaPerdida = false
    this.muestraPedida = null
    try {
      const otro = new DibujoPsx(d.escala, undefined, sumasPsx(this.m))
      otro.dibujos = d.dibujos
      otro.piezas = d.piezas
      otro.lienzo.addEventListener('webglcontextlost', this.alPerderTarjeta)
      this.dibujo = otro
      try {
        // Con la mitad de sitio: puede haber sido por la memoria
        this.packPsx?.usar((indice) => otro.ponerPack(indice, 16))
      } catch (e) {
        this.falloPack = (e as Error)?.message ?? String(e)
        this.cerrarPack()
        otro.quitarPack()
        this.avisoDibujo = 'sinPack'
      }
    } catch (e) {
      enviarRegistro('PlayStation: sin otra tarjeta gráfica', { motivo: ((e as Error)?.message ?? String(e)).slice(0, 120) })
      // La que había sigue perdida: `mirarTarjeta` lo vuelve a probar, y a la quinta seguida se queda el dibujo de siempre
      this.tarjetaPerdida = true
      this.otroIntento = this.hechos + 45
    }
  }

  /** Muestras de la imagen y de la del dibujo de siempre, para ver si cuadran (v0.107.0, ver vigiaDibujo.ts) */
  private vigilar(d: DibujoPsx, esta: boolean): void {
    const p = this.muestraPedida
    const v = this.vigia
    if (d.sustos !== this.sustos) {
      this.sustos = d.sustos
      v.atenta()
    }
    if (!p) {
      if (this.oculto || !esta || this.avisoDibujo === 'fallido' || this.hechos - this.ultimaMuestra < v.cada) return
      // El juego alterna dos imágenes: cada vez, una distinta de la anterior
      if (!((this.presentadas - this.presentadaMuestra) & 1)) return
      const video = this.videoDebajo()
      if (!video) return
      this.ultimaMuestra = this.hechos
      this.presentadaMuestra = this.presentadas
      this.muestraPedida = { software: reducir(video.datos, video.ancho, video.alto, MUESTRA[0], MUESTRA[1]), hechos: this.hechos, cuando: performance.now() }
      d.pedirMuestra()
      return
    }
    // Preguntar hace esperar al hilo, y nunca está en el siguiente fotograma (v0.139.0)
    if ((this.hechos - p.hechos) % 3) return
    const m = d.muestra()
    const muda = !m && this.hechos - p.hechos > 120 && performance.now() - p.cuando > 1500
    if (!m && !muda) return
    this.muestraPedida = null
    if (muda) d.olvidarMuestra()
    const r = m && { luz: luz(p.software), vista: luz(m), diferencia: diferencia(p.software, m) }
    this.ultimaLuz = r ? `${Math.round(r.luz)} ${Math.round(r.vista)} ${r.diferencia.toFixed(2)}` : 'sin respuesta'
    // Una paleta mala no se nota en la imagen entera, y sí en un personaje: la memoria de vídeo, otra vez (v0.112.0)
    if (m && d.paletaMala) {
      if (this.paletasMalas++ < 8) enviarRegistro('PlayStation: colores que no cuadran en la tarjeta gráfica', { ...d.paletaMala })
      this.apuntando = false
      // Las fotos del modo tele la llevan igual de mal: al corregir un botón volvería (v0.115.0)
      d.soltarFotos()
    }
    const antes = v.debajo
    const remedio = v.muestra(r, !!this.packPsx)
    if (v.debajo && !antes) {
      enviarRegistro('PlayStation: se enseña la imagen normal', {
        muestra: this.ultimaLuz,
        // Las tres primeras veces, las dos imágenes en letras
        ...(this.vecesDebajo++ < 3 && m ? { normal: enLetras(p.software, MUESTRA[0]), alta: enLetras(m, MUESTRA[0]) } : {}),
        texturas: this.packPsx?.enUso() ?? '',
      })
      if (!this.capturado) this.empezarCaptura(d, true)
    }
    if (remedio === 'nada') return
    if (remedio === 'vuelve') {
      enviarRegistro('PlayStation: la imagen en alta resolución vuelve a verse', { tarjetas: v.tarjetas, ...(v.sinPack ? { sinPack: 1 } : {}) })
      if (v.sinPack) this.avisoDibujo = 'sinPack'
      return
    }
    enviarRegistro('PlayStation: la imagen en alta resolución no cuadra', {
      remedio,
      que: !r ? 'sin respuesta' : esNegra(r) ? 'negra' : 'distinta',
      malas: v.malas,
      muestra: this.ultimaLuz,
      ...d.diagnostico(),
      ...this.packPsx?.medida(),
      texturas: this.packPsx?.enUso() ?? '',
    })
    this.remediar(d, remedio, false)
  }
  private readonly vigia = new VigiaDibujo()
  /** La muestra que se ha pedido a la tarjeta gráfica y la del dibujo de siempre de ese mismo fotograma */
  private muestraPedida: { software: Uint8Array; hechos: number; cuando: number } | null = null
  private ultimaMuestra = 0
  private sustos = 0
  /** Imágenes que ha enseñado el juego, y cuál fue la última que se miró */
  private presentadas = 0
  private presentadaMuestra = 0
  private vecesDebajo = 0
  private paletasMalas = 0
  /** Fotogramas que no se van a ver (el modo tele, al corregir): el núcleo no prepara su imagen */
  private oculto = false
  /** De la última muestra, para el registro: luz media del dibujo de siempre y de la imagen, y su diferencia */
  private ultimaLuz = ''
  /** Para la página: se han quitado las texturas del pack porque la dejaban en negro, o no se ve de ninguna manera */
  avisoDibujo: '' | 'sinPack' | 'fallido' = ''

  /**
   * La imagen del dibujo de siempre, mientras la de alta resolución no cuadre (v0.109.0). A la medida de la otra, para que
   * la pantalla no cambie de tamaño
   */
  imagenDebajo(): ImageBitmap | null {
    if (!this.dibujo || !this.vigia.debajo) return null
    const v = this.videoDebajo()
    if (!v) return null
    const k = Math.max(1, Math.min(this.dibujo.escala, Math.floor(1280 / v.ancho)))
    this.lienzoDebajo ??= [new OffscreenCanvas(1, 1), new OffscreenCanvas(1, 1)]
    const [justo, grande] = this.lienzoDebajo
    if (justo.width !== v.ancho || justo.height !== v.alto) [justo.width, justo.height] = [v.ancho, v.alto]
    justo.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(v.datos), v.ancho, v.alto), 0, 0)
    if (grande.width !== v.ancho * k || grande.height !== v.alto * k) [grande.width, grande.height] = [v.ancho * k, v.alto * k]
    const g = grande.getContext('2d', { alpha: false })!
    g.imageSmoothingEnabled = false
    g.drawImage(justo, 0, 0, grande.width, grande.height)
    return grande.transferToImageBitmap()
  }
  private lienzoDebajo: [OffscreenCanvas, OffscreenCanvas] | null = null

  // ---- Captura de un dibujo que no cuadra (v0.109.0) ----

  /** Lo de antes, y lo que llega y lo que sale en unos fotogramas. `sola`, la ha empezado la app */
  private captura: { sola: boolean; quedan: number; datos: Record<string, unknown>; trozos: Record<string, Uint8Array> } | null = null
  private capturado = false
  private capturaLista: Uint8Array | null = null

  private empezarCaptura(d: DibujoPsx, sola: boolean): boolean {
    if (this.captura || !d.capturable) return false
    this.captura = { sola, quedan: FOTOGRAMAS_CAPTURA, datos: { fotogramas: [] }, trozos: {} }
    if (sola) this.capturado = true
    return true
  }

  /** Antes de dibujar un fotograma: cómo está todo (solo el primero) y lo que ha apuntado el núcleo */
  private capturarAntes(d: DibujoPsx, ordenes: Uint32Array): void {
    const c = this.captura!
    if (c.quedan === FOTOGRAMAS_CAPTURA) {
      const v = d.volcar()
      Object.assign(c.datos, v.datos)
      Object.assign(c.trozos, v.trozos)
    }
    c.trozos[`ordenes-${FOTOGRAMAS_CAPTURA - c.quedan}`] = new Uint8Array(ordenes.slice().buffer)
  }

  /** Y después: las dos imágenes */
  private capturarDespues(d: DibujoPsx): void {
    const c = this.captura!
    const k = FOTOGRAMAS_CAPTURA - c.quedan
    const v = this.videoDebajo()
    const l = d.leerLienzo()
    if (v) c.trozos[`normal-${k}`] = v.datos.slice()
    c.trozos[`alta-${k}`] = l.d
    ;(c.datos.fotogramas as unknown[]).push({ nueva: d.nueva, normal: v && [v.ancho, v.alto], alta: [l.w, l.h] })
    if (--c.quedan) return
    this.captura = null
    void comprimirCaptura(c.datos, c.trozos).then(
      (datos) => {
        if (c.sola) enviarCaptura(datos)
        else this.capturaLista = datos
      },
      () => undefined,
    )
  }

  /** «Capturar fotograma» en PlayStation con el dibujo en alta resolución (v0.109.0) */
  pedirCaptura(): boolean {
    this.capturaLista = null
    return !!this.dibujo && this.empezarCaptura(this.dibujo, false)
  }

  recogerCaptura(): Uint8Array | null {
    const c = this.capturaLista
    this.capturaLista = null
    return c
  }

  /** La imagen del lienzo ya se ha llevado a la pantalla: hasta la siguiente no hay otra */
  imagenVista(): void {
    if (this.dibujo) this.dibujo.nueva = false
  }

  get fps(): number {
    return this.m._pf_fps()
  }

  get frecuenciaAudio(): number {
    return this.m._pf_frecuencia()
  }

  get proporcion(): number {
    const p = this.m._pf_proporcion()
    return p > 0 ? p : this.m._pf_base_ancho() / this.m._pf_base_alto()
  }

  avCambiado(): boolean {
    return this.m._pf_av_cambiado() === 1
  }

  /** Fotograma en RGBA. Es una vista sobre la memoria del núcleo: se copia antes del siguiente. */
  video(): { datos: Uint8Array; ancho: number; alto: number } | null {
    return this.lienzoGL ? null : this.videoDebajo()
  }

  /**
   * La imagen que ha hecho el núcleo por software, o null. Con el dibujo en alta resolución de PlayStation no es la que se
   * ve, pero dice si el juego está parado
   */
  videoDebajo(): { datos: Uint8Array; ancho: number; alto: number } | null {
    if (this.lienzoGL && !this.dibujo) return null
    const ancho = this.m._pf_video_ancho()
    const alto = this.m._pf_video_alto()
    const p = this.m._pf_video()
    if (!p || !ancho || !alto) return null
    return { datos: this.m.HEAPU8.subarray(p, p + ancho * alto * 4), ancho, alto }
  }

  /** Muestras del último fotograma, estéreo intercaladas. Vista sobre la memoria del núcleo. */
  audio(): Int16Array {
    const n = this.m._pf_audio_muestras()
    const p = this.m._pf_audio()
    return new Int16Array(this.m.HEAPU8.buffer, p, n * 2)
  }

  private memoria(id: number): Uint8Array | null {
    const tam = this.m._pf_memoria_tam(id)
    const p = this.m._pf_memoria(id)
    if (!p || !tam) return null
    return this.m.HEAPU8.subarray(p, p + tam)
  }

  /** Copia de la partida guardada (y del reloj del cartucho, si lo tiene). */
  /** `depaso` (v0.133.0) solo lo mira la PlayStation 2: aquí leer la partida no hace esperar a nadie */
  leerPartida(_depaso?: boolean): { datos: Uint8Array; rtc?: Uint8Array } | null {
    const carpeta = PARTIDA_EN_CARPETA[this.nombre]
    if (carpeta) {
      try {
        if (!this.m.FS?.analyzePath(carpeta).exists) return null
        // Sin releer los ficheros si ninguno ha cambiado (v0.89.0: en 3DS pueden ser varios megas y se mira cada segundo)
        const firma = firmaDeCarpeta(this.m.FS, carpeta)
        if (this.partidaLeida && firma.texto === this.partidaLeida.firma && firma.ultimo + 20 < this.partidaLeida.cuando) return this.partidaLeida.datos
        const cuando = Date.now()
        // Con todo borrado desde el propio juego, una tarjeta vacía también es la partida
        const entradas = entradasDeCarpeta(this.m.FS, carpeta)
        if (this.vacia.reciente(entradas, this.tarjetaPuesta, cuando)) return null
        // 3DS: la configuración de la consola va detrás de lo guardado, si hay algo guardado
        const guardado = this.nombre === 'azahar' && (this.tarjetaPuesta || entradas.some((e) => e.datos)) && this.m.FS.analyzePath(CONSOLA_3DS).exists
        const consola = guardado ? entradasDeCarpeta(this.m.FS, CONSOLA_3DS).map((e) => ({ ...e, ruta: PREFIJO_CONSOLA + e.ruta })) : []
        const datos = empaquetarTarjeta([...entradas, ...consola], this.tarjetaPuesta)
        if (datos) this.tarjetaPuesta = true
        const partida = datos ? { datos } : null
        this.partidaLeida = { firma: firma.texto, cuando, datos: partida }
        return partida
      } catch {
        return null
      }
    }
    const fichero = PARTIDA_EN_FICHERO[this.nombre]
    if (fichero) {
      try {
        if (!this.m.FS?.analyzePath(fichero).exists) return null
        const datos = this.m.FS.readFile(fichero).slice()
        // Una tarjeta de Dreamcast recién formateada no es una partida hasta que el juego escribe en ella: la
        // primera lectura (al segundo de empezar) es la de recién formateada
        if (this.nombre === 'flycast' && !this.tarjetaPuesta) {
          this.tarjetaNueva ??= datos
          if (iguales(datos, this.tarjetaNueva)) return null
          this.tarjetaPuesta = true
        }
        return { datos }
      } catch {
        return null
      }
    }
    const datos = this.memoria(MEMORIA_PARTIDA)
    if (!datos) return null
    const rtc = this.memoria(MEMORIA_RELOJ)
    return { datos: datos.slice(), rtc: rtc?.slice() }
  }

  /** Escribe la partida guardada. Hay que llamarlo después de cargar el juego y antes del primer fotograma. */
  escribirPartida(datos: Uint8Array, rtc?: Uint8Array): void {
    if (PARTIDA_EN_FICHERO[this.nombre] || PARTIDA_EN_CARPETA[this.nombre]) return // ya se dejó en su sitio al cargar
    const destino = this.memoria(MEMORIA_PARTIDA)
    if (destino) destino.set(datos.subarray(0, destino.length))
    const reloj = this.memoria(MEMORIA_RELOJ)
    if (reloj && rtc) reloj.set(rtc.subarray(0, reloj.length))
  }

  /** Nintendo 3DS abierta como New 3DS porque lo ha elegido el usuario (v0.220.0) */
  private new3dsElegida = false

  guardarEstado(): Uint8Array | null {
    const tam = this.m._pf_estado_tam()
    if (!tam) return null
    const p = this.m._malloc(tam)
    // Sin memoria (el iPhone la limita), malloc devuelve 0: el estado se escribiría encima de los datos
    // del núcleo y el siguiente fotograma fallaría («Out of bounds memory access», DS). Mejor no guardar (v0.43.0)
    if (!p) return null
    try {
      if (this.llamar(() => this.resultado(this.m._pf_guardar_estado(p, tam))) !== 1) return null
      // Dreamcast (v0.87.0) y PSP (v0.88.0): unos 40 MB, casi todo ceros en muchos momentos
      if (ESTADO_COMPRIMIDO.includes(this.nombre)) return comprimirEstado(this.m.HEAPU8.subarray(p, p + tam))
      const estado = this.m.HEAPU8.subarray(p, p + tam)
      if (this.new3dsElegida) return conPie3ds(estado)
      return this.nombre === 'psx' ? conEnvios(estado, this.enviosPsx()) : estado.slice()
    } finally {
      this.m._free(p)
    }
  }

  /**
   * Nintendo 3DS (v0.235.0): un estado con el juego en marcha, que comprimirlo lo paraba. Las demás consolas no lo necesitan:
   * `copiarEstado` dice que no y se guarda de una vez
   */
  private readonly aRatos = new EstadoARatos({
    copiar: () => this.m._puchi_estado?.(0, 0) === 0,
    comprimir: (ms) => this.m._puchi_estado!(1, ms),
    recoger: () => {
      const n = this.m._puchi_estado!(2, 0)
      const p = this.m._puchi_estado!(3, 0) >>> 0
      const estado = this.m.HEAPU8.subarray(p, p + n)
      return this.new3dsElegida ? conPie3ds(estado) : estado.slice()
    },
    soltar: () => this.m._puchi_estado?.(4, 0),
  })
  get deshacerARatos(): boolean {
    return !!this.m._puchi_estado
  }
  copiarEstado(): boolean {
    return !!this.m._puchi_estado && this.aRatos.copiar()
  }
  seguirEstado(ms: number): Uint8Array | null | undefined {
    return this.aRatos.seguir(ms)
  }
  soltarCopia(): void {
    this.aRatos.olvidar()
  }

  /** Lo que el juego ha mandado a la memoria de vídeo de la PlayStation, o dejarlo como estaba al guardar un estado */
  private enviosPsx(d?: Uint32Array): Uint32Array {
    const p = this.m._puchi_hd_envios_poner(d ? d.length : -1)
    const lista = new Uint32Array(this.m.HEAPU8.buffer, p, this.m._puchi_hd_envios())
    if (d) lista.set(d.subarray(0, lista.length))
    return lista
  }

  cargarEstado(comprimido: Uint8Array): boolean {
    let datos = ESTADO_COMPRIMIDO.includes(this.nombre) ? descomprimirEstado(comprimido) : comprimido
    // El de la otra consola no vale (v0.220.0): tiene otra memoria
    if (datos && this.nombre === 'azahar') datos = sinPie3ds(datos, this.new3dsElegida)
    if (!datos) return false
    if (this.nombre === 'psx') {
      const { estado, envios } = sinEnvios(datos)
      datos = estado
      this.enviosPsx(envios)
    }
    const p = this.m._malloc(datos.byteLength)
    if (!p) return false
    try {
      this.m.HEAPU8.set(datos, p)
      this.apuntando = false
      return this.llamar(() => this.resultado(this.m._pf_cargar_estado(p, datos.byteLength))) === 1
    } finally {
      this.m._free(p)
    }
  }
}
