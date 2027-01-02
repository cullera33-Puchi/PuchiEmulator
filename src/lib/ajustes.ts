/**
 * Preferencias del usuario. Son comodidades de este iPhone, así que van en localStorage; si no
 * está disponible, la app funciona con los valores por defecto.
 */
import type { ImagenOrdenador } from './ordenador'
import type { RepartosConsola, RespuestaPalanca, SoloImagen, ZonaMuerta } from './mandoFisico'
import type { DibujoDePsx, DibujoN64, EscalaPsx, Resolucion3ds, ResolucionDc, ResolucionGc, ResolucionPs2, ResolucionN64, ResolucionPsp, ResolucionPsx, Segunda3ds } from './resolucion'
import type { TexturasPsp } from './texturasPsp'
import type { MejoraImagen } from './mejora'
import type { Panoramico } from './panoramico'
import { useSyncExternalStore } from 'react'
import type { Sistema } from './sistemas'
import type { IdTema, PaletaGb } from './temas'
import type { MandoGuardado } from './mandoJuego'
import type { OrdenBiblioteca } from './biblioteca'
import type { Pantallas3ds, PantallasDS } from '../emulador/pantallasDS'

/** Imágenes que hace un juego de PlayStation 2 (v0.110.0) */
export type ImagenesPs2 = 'auto' | 'todas' | 'mitad'

export interface Ajustes {
  /** La imagen de cada juego en el programa de Windows (v0.222.0) */
  imagenOrdenador?: Record<string, ImagenOrdenador>
  sonido: boolean
  /** Suena aunque el interruptor de silencio del iPhone esté activado */
  sonarEnSilencio: boolean
  /** «Menos retraso» del sonido (v0.50.2): cola de unos 40 ms en lugar de 70 */
  sonidoRapido: boolean
  /**
   * Estirar el sonido si el juego va lento (v0.73.0): con el juego por debajo de su velocidad, el sonido
   * se estira sin cambiar el tono en lugar de sonar a trozos. Para todos los juegos
   */
  estirarSonido: boolean
  /** Píxeles nítidos (true) o imagen suavizada */
  nitido: boolean
  /** Colores como en la pantalla de la consola (corrección de color de mGBA en GBA y Color) */
  coloresConsola: boolean
  /** Opacidad de los botones en horizontal, de 0,2 a 1 */
  opacidadMando: number
  tema: 'auto' | 'claro' | 'oscuro'
  /** Vibración breve al pulsar los botones del mando */
  vibracion: boolean
  /** Modo noche en el juego (v0.16.0): imagen y botones más oscuros y cálidos, sin vibración */
  modoNoche: boolean
  intensidadNoche: IntensidadNoche
  /** Contador de imágenes por segundo en la esquina de la imagen, en PlayStation 2 y GameCube (v0.81.18) */
  contadorFps: boolean
  /** La letra de la app, al tamaño elegido en el iPhone (v0.86.0) */
  letraIphone: boolean
  /** Pausar y guardar tras estos minutos sin tocar nada (0: nunca), v0.19.0 */
  pausaSinTocar: 0 | 3 | 5 | 10
  /** Girar el juego un cuarto de vuelta con el iPhone en vertical, para jugar tumbado de lado con el bloqueo de orientación puesto (v0.22.0) */
  girarPantalla: 'no' | 'izquierda' | 'derecha'
  /** Volumen de los juegos, de 0 a 1 (v0.22.0) */
  volumen: number
  /** Hoja de bienvenida ya vista */
  bienvenidaVista: boolean
  /** Tema de la pantalla de juego por consola («auto»: el de esa consola) */
  temas: Partial<Record<Sistema, IdTema | 'auto'>>
  /** Colores de la pantalla en los juegos de Game Boy sin color */
  paletaGb: PaletaGb
  /** Tamaño de los botones del mando: 0,8, 1, 1,15 o 1,3 */
  escalaMando: number
  /** Distribución del mando en vertical */
  modoMando: 'dos-manos' | 'una-mano'
  /** Mano del modo una mano */
  mano: 'derecha' | 'izquierda'
  /** Buscar y poner la carátula al añadir un juego, si el nombre coincide con seguridad */
  caratulasAuto: boolean
  /** Pantalla del juego lo más grande posible: sin margen ni marco */
  pantallaGrande: boolean
  /** Panorámico (v0.180.0): la imagen a 16:9 en las consolas de sobremesa en 3D (src/lib/panoramico.ts) */
  panoramico: Panoramico
  /** Imagen de Super Nintendo: como en la televisión (4:3) o píxel exacto (8:7) */
  snesAspecto: 'tv' | 'pixel'
  /**
   * Resolución con la que dibuja la Nintendo 64: desde la v0.50.0, un factor sobre la de la consola
   * (320 x 240) de x1 a x3; antes, «alta» (x2) o «normal» (x1). Al volver a abrir el juego (`resolucion.ts`)
   */
  resolucionN64: ResolucionN64
  /** Resolución de PlayStation (v0.50.0): la de la consola o el doble en 3D. Al volver a abrir el juego */
  resolucionPsx: ResolucionPsx
  /** Dibujo de PlayStation (v0.103.0): el de siempre, por software, o con la tarjeta gráfica, y su escala */
  dibujoPsx: DibujoDePsx
  escalaPsx: EscalaPsx
  /** Con un pack puesto en el juego (v0.104.0), si se ven sus texturas; hace falta el dibujo «grafica» */
  texturasPsx: boolean
  /** Resolución interna de GameCube: x1 (640 x 480, la de la consola), x2 o x3. Al volver a abrir el juego */
  resolucionGc: ResolucionGc
  /** PlayStation 2 (v0.127.0): resolución con la que dibuja, de x1 a x2 */
  resolucionPs2: ResolucionPs2
  /** PlayStation 2 y GameCube (v0.126.0): bordes suaves y escalado con FSR (src/lib/mejora.ts) */
  mejoraImagen: MejoraImagen
  /** Dreamcast (v0.87.0): resolución con la que dibuja, x1, x1,5 o x2 */
  resolucionDc: ResolucionDc
  /** PSP (v0.88.0): resolución con la que dibuja, x1, x2 o x3 */
  resolucionPsp: ResolucionPsp
  /** PSP (v0.90.0): el pack de texturas en HD de los juegos que lo tienen */
  texturasPsp: TexturasPsp
  /** Las de PlayStation 2 y GameCube (v0.133.0), con el pack de cada juego */
  texturasHd: TexturasPsp
  /** Nintendo 3DS (v0.89.0): resolución con la que dibuja, de x1 a x3 */
  resolucion3ds: Resolucion3ds
  /** Nintendo 3DS (v0.189.0): la de la pantalla que no es la principal; «igual», la misma */
  segunda3ds: Segunda3ds
  /** Nintendo 3DS (v0.198.0): dibujar también la imagen del ojo derecho, que no se ve; solo por si un juego falla sin ella */
  dosOjos3ds: boolean
  /**
   * Nintendo 3DS (v0.202.0): el dibujo en su propio hilo, para que el juego no espere a la tarjeta gráfica. Al volver a abrir. Activado
   * desde la v0.203.0: en el iPhone del usuario, Super Smash Bros. pasa de unos 15 ms por imagen a unos 6
   */
  hiloDibujo3ds: boolean
  /** v0.203.0: sin esta marca, el general guardado (apagado en la v0.202.0) se pasa una vez a activado; lo de cada juego se respeta */
  migradoHilo3ds?: boolean
  /** Nintendo 3DS (v0.89.0): cómo se colocan sus dos pantallas; en cada consola, lo suyo */
  pantallas3ds: Pantallas3ds
  /**
   * GameCube (v0.81.0): el código del juego traducido a WebAssembly hace de procesador; sin él, el intérprete
   * de Dolphin, mucho más lento. Al volver a abrir el juego
   */
  traductorGc: boolean
  /** PS Vita (v0.94.0): el código del juego traducido a WebAssembly; sin él, el intérprete. Al volver a abrir el juego */
  traductorVita: boolean
  /**
   * GameCube con dos hilos (v0.81.14): el dibujo de Dolphin en su propio hilo, a la vez que el procesador. Solo con
   * la app aislada (como la PS2). Al volver a abrir el juego
   */
  dosHilosGc: boolean
  /**
   * GameCube (v0.95.1): el dibujo en otro hilo en los juegos que Dolphin juega solo con uno, como F-Zero GX. Sin
   * elegir, activado solo en los comprobados (`dibujoAparteGc` en discoGc.ts). Al volver a abrir el juego
   */
  dibujoAparteGc?: boolean
  /**
   * GameCube (v0.81.17): los sombreadores nuevos se compilan sin parar el juego; mientras, lo que los necesita no
   * se dibuja (unas imágenes). Sin ello, el juego espera a la tarjeta gráfica. Al volver a abrir el juego
   */
  sombreadoresGc: boolean
  /**
   * GameCube (v0.123.0): si un juego a 60 imágenes por segundo no llega a su velocidad, la app dibuja una de cada dos
   * (src/emulador/saltarSiNoLlega.ts). Sin ello, va a cámara lenta. Al volver a abrir el juego
   */
  imagenesGc: boolean
  /** Dibujo de Nintendo 64 (v0.51.1): rápido (sin la emulación del framebuffer) o completo. Al volver a abrir el juego */
  dibujoN64: DibujoN64
  /**
   * PlayStation 2 (v0.59.4, traídos de la página de prueba): redondear hacia cero como la consola en el
   * código del procesador; también en la geometría (microprogramas de las unidades vectoriales, apagado);
   * y saltarse las llamadas a WebGL que repiten lo que ya está puesto. Al volver a abrir el juego
   */
  redondeoPs2: boolean
  redondeoVuPs2: boolean
  filtroGlPs2: boolean
  /**
   * PlayStation 2 con dos hilos (v0.60.0): el procesador de la consola y el dibujo a la vez. Necesita la app
   * aislada (el service worker pone las cabeceras); sin ella, un hilo. Al volver a abrir el juego
   */
  dosHilosPs2: boolean
  /**
   * PlayStation 2 (v0.60.0): copiar a la memoria de la consola lo dibujado que un juego usa después como
   * textura sin que Play! lo reconozca (sombras, reflejos, efectos). Al volver a abrir el juego
   */
  dibujadoPs2: boolean
  /**
   * PlayStation 2 (v0.62.0): juntar en un solo módulo el código del procesador que más se usa, para que pase
   * de un trozo a otro sin volver al bucle de Play!. Al volver a abrir el juego
   */
  lotesPs2: boolean
  /**
   * PlayStation 2 (v0.96.0): traducir el código del juego a WebAssembly con el traductor propio
   * (nucleos/ps2/ee). Sin él, lo traduce Play!, bloque a bloque. Al volver a abrir el juego
   */
  traductorPs2: boolean
  /**
   * PlayStation (v0.99.0): traducir el código del juego a WebAssembly con el traductor propio (nucleos/psx). Sin él,
   * lo hace el intérprete de PCSX, instrucción a instrucción. Al volver a abrir el juego
   */
  traductorPsx: boolean
  /**
   * Nintendo 64 (v0.143.0): traducir el código del juego a WebAssembly con el traductor propio (nucleos/n64). Sin él, lo
   * hace el intérprete, instrucción a instrucción. También con el juego en marcha
   */
  traductorN64: boolean
  /** Nintendo DS (v0.158.0): lo mismo con el código del procesador principal (nucleos/nds). También con el juego en marcha */
  traductorNds: boolean
  /**
   * PlayStation 2 (v0.97.0): traducir los microprogramas de la geometría (la VU1) con el traductor propio
   * (nucleos/ps2/ee/VuTraductor.cpp). Sin él, los traduce Play!. Al volver a abrir el juego
   */
  traductorVuPs2: boolean
  /**
   * PlayStation 2 (v0.110.0): imágenes que hace el juego. «auto», ninguna de más y, si no llega a su velocidad y no espera
   * a la pantalla, menos (src/emulador/pasoImagenes.ts); «todas»; o «mitad», también en los que esperan. Al volver a abrir el juego
   */
  imagenesPs2: ImagenesPs2
  /**
   * PlayStation 2 (v0.69.0): dar por pasado el resto de la porción del IOP cuando un hilo pregunta la hora sin
   * parar (Manhunt 2). Al volver a abrir el juego
   */
  esperasIopPs2: boolean
  /**
   * PlayStation 2 (v0.72.0): traducir en línea las llamadas a funciones minúsculas del EE (las de borrar o copiar
   * unos bytes), sin saltar a otro bloque. Al volver a abrir el juego
   */
  enLineaPs2: boolean
  /**
   * PlayStation 2 (v0.73.0): dar por pasado el resto de la porción del EE en las esperas repartidas en dos bloques,
   * que Play! no reconoce (Manhunt 2). Al volver a abrir el juego. Sustituye a los dos ajustes en pruebas de la
   * v0.69.0 (código del IOP en lotes y saltos entre lotes), que cerraban la app y se han quitado
   */
  esperasEePs2: boolean
  /**
   * v0.51.6: el dibujo rápido deja de ser el de por defecto (en algunos juegos no se ve nada o el núcleo
   * falla). Sin esta marca, lo guardado se pasa una vez a «completo»
   */
  migradoDibujo?: boolean
  /**
   * v0.51.7: la resolución de N64 por defecto pasa de x2 a x1,5 (con todos los efectos, x2 no llega a 60
   * imágenes por segundo en el iPhone del usuario y x1,5 sí). Sin esta marca, la general guardada (x2 o
   * «alta») se pasa una vez a x1,5; la elegida en cada juego se respeta
   */
  migradoResolucion?: boolean
  /**
   * Mando Bluetooth (v0.50.0): en las consolas de Nintendo, los botones por su nombre (A el de abajo,
   * como en Xbox) o por su sitio (A el de la derecha, como en Nintendo); botones reasignados para mandos
   * que iOS no reconoce del todo (`tabla`, ver `LecturaMando`); y ocultar los de la pantalla al usarlo
   */
  /**
   * Mando Bluetooth (v0.50.0). `tapa` y `limiteTapa` (v0.52.0): mando que se engancha abajo del iPhone en
   * vertical y tapa la pantalla (GameSir Pocket Taco), y dónde empieza, en fracción del alto (`src/lib/tapa.ts`)
   */
  mandoFisico: {
    porEtiqueta: boolean
    tabla?: number[]
    ocultarBotones: boolean
    tapa?: boolean
    limiteTapa?: number
    /** El último mando conectado (v0.91.0), como lo llama Safari: sus ajustes valen antes de pulsar nada */
    modelo?: string
    /** Solo la imagen al usar el mando (v0.91.0): en automático, con los que se enganchan al iPhone */
    soloImagen?: SoloImagen
    /** Qué hace cada botón, por consola (v0.91.0) */
    repartos?: RepartosConsola
    /** La vista de consola en horizontal (v0.95.0, `vistaMando.ts`); sin decir nada, sí */
    vista?: boolean
    /** Zona muerta de las palancas (v0.95.0): en automático, pequeña con el Kishi y la de siempre con el resto */
    zonaMuerta?: ZonaMuerta
    /** Cómo responden las palancas (v0.95.0): «precisa» da más recorrido a los movimientos pequeños */
    respuesta?: RespuestaPalanca
  }
  /**
   * Efecto retro (v0.205.0): la imagen como en su época, tele de tubo o rejilla de una portátil según la consola (retro.ts).
   * Hasta la v0.204.0, cuatro filtros (`filtro`) con tres intensidades
   */
  retro: boolean
  /** Emulación en un hilo aparte (v0.31.0). Solo para descartar problemas: desactivada, va en el principal */
  emulacionEnHilo: boolean
  /** 30 imágenes por segundo (v0.28.0): el juego va a su velocidad, pero se dibuja la mitad de veces */
  limite30: boolean
  /** «Ahorrar batería» en automático (v0.134.0, PlayStation 2 y GameCube): la mitad de imágenes solo si el iPhone se calienta */
  ahorroCalor: boolean
  /** Ahorrar batería en todos los juegos (v0.42.0), aunque tengan su propio ajuste */
  ahorroTodos: boolean
  /** Pantallas de Nintendo DS (v0.17.0): apiladas, libro (táctil a la derecha o a la izquierda) o grande y pequeña */
  pantallasDS: PantallasDS
  /** Tamaño de la miniatura en «grande y pequeña» (v0.20.0) */
  tamanoMiniDS: 'pequena' | 'mediana' | 'grande'
  /** Mando de cada juego (modo JRPG y ajustes propios de pantalla y botones), por identificador del juego */
  mandos: Record<string, MandoGuardado>
  /** Orden de la biblioteca (`ORDENES`) y, desde la v0.178.0, su sentido y cómo se ven los juegos, en todas las consolas */
  ordenBiblioteca: OrdenBiblioteca
  ordenInverso: boolean
  vistaBiblioteca: 'cuadricula' | 'lista'
  /** Horas que juega al día, para el plan de cada año (v0.207.0): de lunes a viernes y los fines de semana */
  ritmoPlan: { semana: number; finde: number; aLaVez: number }
  /** El último año en el que se ha seguido con los ratos sueltos del anterior (v0.233.0): no se vuelve a ofrecer */
  ratosSeguidos?: number
  /**
   * Rebobinar (v0.37.3): desactivado por decisión del usuario, que no lo usa. El código sigue; sin
   * esto, no sale el botón, no se guardan estados cada 10 fotogramas ni arranca su hilo. No tiene
   * opción en pantalla: se activaría poniéndolo a true.
   */
  rebobinado: boolean
  /**
   * Jugar en la tele (v0.83.0, `tele.ts`): solo la imagen con el mando Bluetooth, la imagen adelantada estos
   * milisegundos para compensar lo que tarda AirPlay y el sonido retrasado, si hace falta. Para todos los juegos
   */
  tele: { activo: boolean; imagenMs: number; sonidoMs: number }
  /** BIOS de PlayStation del usuario (v0.37.0): su nombre y tamaño; los datos van en IndexedDB */
  biosPsx?: { nombre: string; tam: number }
  /** BIOS de Neo Geo del usuario (v0.53.0, obligatoria): su nombre y tamaño; los datos van en IndexedDB */
  biosNeoGeo?: { nombre: string; tam: number }
  /** BIOS de Saturn del usuario (v0.54.0, opcional): su nombre y tamaño; los datos van en IndexedDB */
  biosSaturn?: { nombre: string; tam: number }
  /** BIOS de Dreamcast del usuario (v0.87.0, opcional): su nombre y tamaño; los datos van en IndexedDB */
  biosDc?: { nombre: string; tam: number }
  /** BIOS del Mega CD del usuario (v0.75.0, obligatorias): una por región, con su nombre y tamaño; los datos van en IndexedDB */
  biosMcd?: Partial<Record<'U' | 'E' | 'J', { nombre: string; tam: number }>>
  /** Última copia de partidas guardada fuera del iPhone (compartida o descargada) */
  ultimaCopia?: number
  /** La última iba sin los estados (v0.137.0): ese día todavía se ofrece la de todo */
  copiaSinEstados?: boolean
  /** Ofrecer una vez al día la copia de todas las partidas (v0.137.0); sin ponerlo, sí */
  copiaDiaria?: boolean
  /** La última vez que se ofreció */
  copiaOfrecida?: number
  /** Al jugar a un juego de iCloud, copiarlo a la app (v0.136.0); si no, se lee de su fichero */
  copiarDeNube?: boolean
  /** «Más tarde» en el aviso de la copia: no se vuelve a avisar hasta esta fecha */
  copiaAplazada?: number
}

export type IntensidadNoche = 'suave' | 'media' | 'fuerte'

/**
 * Color con el que se multiplica la pantalla del juego en el modo noche: oscurece (como un brillo
 * por debajo del mínimo del iPhone) y quita azul (más cálido) a la vez, con una sola capa.
 */
export const COLOR_NOCHE: Record<IntensidadNoche, string> = {
  suave: 'rgb(191 161 128)',
  media: 'rgb(140 107 77)',
  fuerte: 'rgb(97 68 46)',
}

/** Vibrar al pulsar: si está activado y no es de noche (para no molestar a quien duerme al lado). */
export function vibracionActiva(a: Ajustes = actuales): boolean {
  return a.vibracion && !a.modoNoche
}

export const POR_DEFECTO: Ajustes = {
  sonido: true,
  sonarEnSilencio: false,
  sonidoRapido: true,
  estirarSonido: true,
  nitido: true,
  coloresConsola: true,
  opacidadMando: 0.6,
  tema: 'auto',
  vibracion: true,
  modoNoche: false,
  intensidadNoche: 'media',
  contadorFps: false,
  letraIphone: true,
  pausaSinTocar: 10,
  girarPantalla: 'no',
  volumen: 1,
  bienvenidaVista: false,
  temas: {},
  paletaGb: 'auto',
  escalaMando: 1,
  modoMando: 'dos-manos',
  mano: 'derecha',
  caratulasAuto: true,
  pantallaGrande: true,
  panoramico: 'no',
  snesAspecto: 'tv',
  resolucionN64: '1.5',
  migradoResolucion: true,
  resolucionPsx: '1',
  dibujoPsx: 'procesador',
  escalaPsx: '2',
  texturasPsx: true,
  resolucionGc: '1',
  resolucionPs2: '1',
  mejoraImagen: 'no',
  resolucionDc: '1',
  resolucionPsp: '2',
  texturasPsp: 'ajustadas',
  texturasHd: 'ajustadas',
  resolucion3ds: '2',
  segunda3ds: 'igual',
  dosOjos3ds: false,
  hiloDibujo3ds: true,
  migradoHilo3ds: true,
  pantallas3ds: 'apiladas',
  traductorGc: true,
  traductorVita: true,
  dosHilosGc: false,
  sombreadoresGc: true,
  imagenesGc: true,
  dibujoN64: 'completo',
  migradoDibujo: true,
  redondeoPs2: true,
  redondeoVuPs2: false,
  filtroGlPs2: true,
  dosHilosPs2: true,
  dibujadoPs2: true,
  lotesPs2: true,
  traductorPs2: true,
  traductorPsx: true,
  traductorN64: true,
  traductorNds: true,
  traductorVuPs2: true,
  imagenesPs2: 'auto',
  esperasIopPs2: true,
  enLineaPs2: true,
  esperasEePs2: true,
  mandoFisico: { porEtiqueta: false, ocultarBotones: true },
  retro: false,
  limite30: false,
  ahorroCalor: true,
  ahorroTodos: false,
  emulacionEnHilo: true,
  pantallasDS: 'apiladas',
  tamanoMiniDS: 'mediana',
  mandos: {},
  ordenBiblioteca: 'reciente',
  ordenInverso: false,
  vistaBiblioteca: 'cuadricula',
  ritmoPlan: { semana: 1, finde: 2, aLaVez: 2 },
  rebobinado: false,
  tele: { activo: false, imagenMs: 0, sonidoMs: 0 },
}

const CLAVE = 'puchiemulator-ajustes'
let actuales: Ajustes = cargar()
const oyentes = new Set<() => void>()

/** Lo guardado con una versión anterior, como se lee ahora. También los ajustes que vienen de una copia (v0.214.0) */
function migrar(leidos: Partial<Ajustes>): void {
  // v0.51.6: lo guardado con el dibujo rápido por defecto (v0.51.1 a v0.51.5) vuelve a «completo»
  if (!leidos.migradoDibujo) Object.assign(leidos, { dibujoN64: 'completo', migradoDibujo: true })
  // v0.51.7: la resolución general de N64 de antes (x2 o «alta») pasa a x1,5
  if (!leidos.migradoResolucion) {
    if (leidos.resolucionN64 === undefined || leidos.resolucionN64 === '2' || leidos.resolucionN64 === 'alta') leidos.resolucionN64 = '1.5'
    leidos.migradoResolucion = true
  }
  if (!leidos.migradoHilo3ds) Object.assign(leidos, { hiloDibujo3ds: true, migradoHilo3ds: true })
  for (const x of [leidos, ...Object.values(leidos.mandos ?? {})]) if (x && typeof x === 'object') deFiltroARetro(x as Record<string, unknown>)
}

function cargar(): Ajustes {
  try {
    const t = localStorage.getItem(CLAVE)
    if (t) {
      const leidos = JSON.parse(t) as Partial<Ajustes>
      migrar(leidos)
      return { ...POR_DEFECTO, ...leidos }
    }
  } catch {
    // sin almacenamiento
  }
  return { ...POR_DEFECTO }
}

/** v0.205.0: los cuatro filtros de imagen, en el interruptor «Efecto retro»; vale para lo general y para lo de cada juego */
function deFiltroARetro(x: Record<string, unknown>): void {
  if (typeof x.filtro === 'string') x.retro ??= x.filtro !== 'ninguno'
  delete x.filtro
  delete x.intensidadFiltro
}

export function leerAjustes(): Ajustes {
  return actuales
}

export function cambiarAjustes(cambio: Partial<Ajustes>): void {
  actuales = { ...actuales, ...cambio }
  try {
    localStorage.setItem(CLAVE, JSON.stringify(actuales))
  } catch {
    // sin almacenamiento: vale para esta sesión
  }
  oyentes.forEach((f) => f())
}

/** Lo que es de este iPhone y no va en una copia: las BIOS que tiene guardadas y cuándo se hicieron sus copias */
const DE_ESTE_IPHONE: readonly (keyof Ajustes)[] = ['biosPsx', 'biosNeoGeo', 'biosSaturn', 'biosDc', 'biosMcd', 'ultimaCopia', 'copiaSinEstados', 'copiaOfrecida', 'copiaAplazada', 'bienvenidaVista']

/** Los ajustes para la copia completa (v0.192.0), también los de cada juego */
export function ajustesParaCopia(): Partial<Ajustes> {
  return Object.fromEntries(Object.entries(actuales).filter(([k]) => !DE_ESTE_IPHONE.includes(k as keyof Ajustes))) as Partial<Ajustes>
}

/**
 * Pone los de una copia: los que la app conoce y son de su tipo. Los de cada juego se suman a los que hay. Devuelve los de
 * antes, para deshacer.
 */
export function ponerAjustesDeCopia(copia: Partial<Ajustes>): Ajustes {
  const antes = actuales
  copia = structuredClone(copia)
  if (typeof copia.mandos !== 'object') delete copia.mandos
  migrar(copia)
  const valen = Object.entries(copia).filter(([k, v]) => {
    if (DE_ESTE_IPHONE.includes(k as keyof Ajustes) || v === null || v === undefined) return false
    const suyo = POR_DEFECTO[k as keyof Ajustes]
    return suyo === undefined ? k === 'dibujoAparteGc' || k === 'copiaDiaria' || k === 'copiarDeNube' : typeof v === typeof suyo && Array.isArray(v) === Array.isArray(suyo)
  })
  const nuevos = Object.fromEntries(valen) as Partial<Ajustes>
  cambiarAjustes({ ...nuevos, ...(nuevos.mandos ? { mandos: { ...antes.mandos, ...nuevos.mandos } } : {}) })
  return antes
}

/** Deja los ajustes exactamente como estaban */
export function volverAjustes(antes: Ajustes): void {
  actuales = {} as Ajustes
  cambiarAjustes(antes)
}

export function useAjustes(): Ajustes {
  return useSyncExternalStore(
    (f) => {
      oyentes.add(f)
      return () => oyentes.delete(f)
    },
    () => actuales,
  )
}

export function aplicarTema(tema = actuales.tema): void {
  // En el ordenador, siempre en negro (v0.223.0): una tele OLED apaga esos puntos
  const ordenador = import.meta.env.MODE === 'ordenador'
  if (ordenador) document.documentElement.dataset.ordenador = ''
  let oscuro = tema === 'oscuro' || ordenador
  if (tema === 'auto' && !ordenador) {
    try {
      oscuro = matchMedia('(prefers-color-scheme: dark)').matches
    } catch {
      oscuro = false
    }
  }
  document.documentElement.dataset.theme = oscuro ? 'dark' : 'light'
  // La barra de estado y el fondo de Safari siguen al tema elegido (guía 2.1)
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', oscuro ? '#000000' : '#F2F2F7'))
}
