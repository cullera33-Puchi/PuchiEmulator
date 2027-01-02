/**
 * El motor de una partida (v0.31.0): el núcleo, los fotogramas, los botones de cada fotograma (turbo y
 * correr fijo), el sonido, los estados para rebobinar y el dibujo. No usa nada que no haya en un hilo
 * aparte (ni la página, ni localStorage, ni IndexedDB): normalmente va en `motor.worker.ts`, y en el
 * hilo principal si el hilo no arranca. Lo demás (el ritmo, los botones de la pantalla, el sonido, el
 * guardado y el registro) lo lleva `Sesion` en el hilo principal.
 */
import { iguales } from './iguales'
import { ImagenRepetida, MS_REPETIR } from './imagenRepetida'
import { Adelanto, AdelantoUnico, palancaEstable, type NucleoConFotos, type Palancas } from './adelanto'
import type { Disco } from '../lib/discos'
import { CARPETA_DISCOS, ficheroDelDisco, ficherosDelDisco, listaDeDiscos } from '../lib/discos'
import { candadoPuesto } from './candado'
import { abrirLector, type LectorDisco } from './lectorDisco'
import { FICHERO_CODIGO_3DS, guardarAprendido, leerAprendido } from '../lib/aprendido'
import type { PackTexturas } from '../lib/texturasPsp'
import type { NombreNucleo } from '../lib/sistemas'
import { mascaraConCorrer, mascaraConTurbo } from './mascaras'
import { NO_ABRE, Nucleo, type FicheroSombreadores, type ImagenReal, type NucleoMotor } from './nucleo'
import { NucleoPlay } from './nucleoPlay'
import { NucleoVita } from './nucleoVita'
import { NucleoDolphin } from './nucleoDolphin'
import { aNucleo, type PantallasDS, type PrincipalDS } from './pantallasDS'
import { sitioCodigo } from './sitioCodigo'
import { elegirPintor, Pintor2D, type Disposicion, type Imagenes, type Pintor, type PreferenciaPintor, type TipoPintor } from './pintor'

/** Firma corta de la lista de sombreadores, para saber si ha cambiado sin guardarla entera */
function firmaSombreadores(lista: Uint8Array[]): string {
  let h = 0
  let n = 0
  for (const d of lista) {
    n += d.length
    for (let i = 0; i < d.length; i++) h = (Math.imul(h, 31) + d[i]) | 0
  }
  return `${n}:${h}`
}

/** Cada cuántos fotogramas se guarda un estado para rebobinar (unos 6 por segundo) */
const FOTOGRAMAS_POR_ESTADO = 10
/** Lo que se comprime de un estado cada vez, sin que se note en el juego (v0.165.0) */
const MS_RATO_ESTADO = 3

export interface ConfigMotor {
  nucleo: NombreNucleo
  opciones: Record<string, string>
  /** La ROM, para los cartuchos */
  rom?: ArrayBuffer
  /** El disco en los ficheros de la app, para la PlayStation (v0.37.0): el motor lo abre él mismo */
  disco?: Disco
  /** Los ficheros del disco cuando se juega desde Archivos, sin copiarlos a la app (v0.136.0) */
  prestados?: File[]
  /**
   * Texturas en HD (v0.90.0): el .zip del pack, en la carpeta del disco, y hasta cuánto se agrandan. En PlayStation 2 y
   * GameCube (v0.133.0), también los que van encima y el código del juego
   */
  texturas?: { fichero: string; parches?: string[]; pack: PackTexturas; escala: number; serie?: string }
  /** PS Vita (v0.185.0): el fichero de la traducción puesta, en la carpeta del disco */
  traduccion?: string
  /** Tipo de mando del puerto 1, si no es el normal (PlayStation con palancas: DualShock, v0.38.0) */
  mando?: number
  /** Ficheros para /sistema antes de cargar (la BIOS de PlayStation del usuario, v0.37.0) */
  sistema?: { nombre: string; datos: ArrayBuffer }[]
  extension: string
  /** Nombre del fichero del juego (Neo Geo, v0.53.0: el núcleo reconoce el juego por el del ZIP) */
  fichero?: string
  /** Lista de sombreadores de la Nintendo 64 que se preparan al abrir (v0.40.0) */
  sombreadores?: { nombre: string; datos: ArrayBuffer }[]
  partida?: { datos: ArrayBuffer; rtc?: ArrayBuffer }
  /** Estado donde se dejó, si se sigue desde ahí */
  estadoAuto?: ArrayBuffer
  /** PlayStation 2 (v0.115.0): sin lo aprendido del código la vez anterior, porque esa vez la app se cerró al abrir */
  sinAprendido?: boolean
  conRebobinado: boolean
  disposicion: Disposicion
  pintor: PreferenciaPintor
  /** PlayStation de x1,25 a x1,75 (v0.51.8): la imagen doble se reduce en el hilo a esta fracción */
  reduccion?: number
}

/**
 * Lo que hace falta para abrir el segundo núcleo que adelanta la imagen (v0.92.0; antes, solo la ROM). La
 * PlayStation no lo usa (v0.99.1): adelanta con una sola consola
 */
export interface MaterialAdelanto {
  rom?: ArrayBuffer
  /** Ficheros para /sistema: la BIOS de Neo Geo, con el juego original de las versiones */
  sistema?: { nombre: string; datos: ArrayBuffer }[]
}

/**
 * Los fotogramas que quedan puestos, si falta el material y, al abrir el segundo núcleo, la memoria que ocupa. En
 * PlayStation (v0.99.1), `unaConsola` al empezar: no hay segundo núcleo
 */
export interface ResultadoAdelanto {
  fotogramas: number
  unaConsola?: boolean
  necesitaRom?: boolean
  memMb?: number
}

export interface InfoMotor {
  fps: number
  frecuencia: number
  /** Partida tal como queda tras cargar (para saber después si ha cambiado) */
  partida: { datos: Uint8Array; rtc?: Uint8Array } | null
  tiempos: { nucleo: number; juego: number; estado: number }
  pintor: TipoPintor
  /** Lo que tardaba cada pintor al elegirlo, en ms por imagen */
  pintorMs?: Record<TipoPintor, number>
  imagenes: Imagenes | null
  /** Se ha cargado el estado donde se dejó */
  autoCargado: boolean
  /** Hilos del núcleo (v0.60.0): 2 con el de PlayStation 2 de dos hilos; al cerrar el juego se termina el hilo del motor */
  hilos?: number
}

export interface PeticionFotogramas {
  n: number
  mascara: number
  turbo: number
  correr: number
  extra: number
  /** Palanca analógica (Nintendo 64), de -1 a 1 en cada eje */
  palanca?: [number, number]
  /** Palanca derecha (PlayStation con DualShock, v0.38.0; la palanca C en GameCube) */
  palancaDer?: [number, number]
  /** Gatillos analógicos de un mando físico, de 0 a 1 (GameCube: L y R) */
  gatillos?: [number, number]
  /** No hace falta imagen (ahorrar batería con el ritmo propio): no se pinta (v0.36.0) */
  sinImagen?: boolean
  /** Sin sonido (avance rápido, v0.46.0): el del núcleo se descarta sin copiarlo */
  sinSonido?: boolean
  /** Con el juego atrasado, dejar pedido el fotograma siguiente si el núcleo lo admite (v0.70.0) */
  adelantar?: boolean
  /** Sin adelantar la imagen (v0.83.0): con avance rápido o cámara lenta, los milisegundos no serían esos */
  sinAdelanto?: boolean
  /**
   * Cuándo mandó la página estos botones (`horaComun`, v0.81.14): para medir el retraso del mando a la imagen.
   * Solo viaja con la entrada del ritmo propio
   */
  hora?: number
}

export interface ResultadoFotogramas {
  hechos: number
  /** Sonido de todos los fotogramas, estéreo intercalado */
  audio: Int16Array
  imagenes: Imagenes | null
  rebobinado: { estado: Uint8Array; botones: number }[]
  /** Lo que ha tardado todo (fotogramas y dibujo) y solo el dibujo, en ms */
  msTrabajo: number
  msPintar: number
  /** Si el núcleo ha cambiado de ritmo o de frecuencia de sonido */
  tiempos?: { fps: number; frecuencia: number }
  /**
   * Para el registro (v0.43.1): si la imagen del núcleo ha cambiado respecto a la anterior y si ha
   * sonado algo. Con el juego parado de verdad, la imagen no cambia aunque se hagan fotogramas
   */
  distinta?: boolean
  /** La imagen es la que ya se ve: ni se ha pintado ni se manda (v0.206.0) */
  repetida?: boolean
  conSonido?: boolean
  /** Se acaba de dejar de adelantar la imagen porque los dos núcleos no caben (v0.92.0) */
  adelantoLento?: boolean
  /** Lo que ha hecho el núcleo en la tanda (v0.199.0, `parones.ts`) */
  causas?: Record<string, number>
  /** PlayStation: la imagen en alta resolución salía negra y la del juego no (v0.107.0) */
  avisoDibujo?: 'sinPack' | 'fallido'
}

/**
 * Lo adelantado, para el registro (v0.83.0). Desde la v0.92.0, los fotogramas pedidos si se adelanta menos, y
 * lo que tarda de media rehacerlos al tocar un botón
 */
export type MedidaAdelanto = { adelanto: number; unaConsola?: true; adelantoPedido?: number; correcciones: number; msCorregir?: number; desajustes: number } | { adelanto: 'fallo' | 'lento' }

/**
 * Con varios discos en una lista .m3u (v0.38.0), el disco con el que se arranca: el que estaba puesto
 * la última vez, si no es el primero. Su fichero, el de la lista (v0.47.0; antes, «discoN.cue»…).
 */
export function discoInicial(d: Disco): { indice: number; fichero: string } | undefined {
  if (!d.actual || !d.principal.endsWith('.m3u')) return undefined
  const fichero = listaDeDiscos(d)[d.actual]
  return fichero ? { indice: d.actual, fichero } : undefined
}

export class Motor {
  private readonly nucleo: NucleoMotor
  private pintor: Pintor
  private disposicion: Disposicion
  private readonly reduccion: number
  private readonly conRebobinado: boolean
  private fotogramaTurbo = 0
  private huecoCorrer = 0
  private basePrevia = 0
  private contadorFotogramas = 0
  private ultimaPartida: Uint8Array | null = null
  /** La última lectura del núcleo, para no volver a compararla si es la misma (v0.89.0) */
  private partidaVista: Uint8Array | null = null
  private antesDeCargar: Uint8Array | null = null
  private ultimosSombreadores = ''
  private audio = new Int16Array(8192)
  /** Nintendo 64: hay un fotograma nuevo en el lienzo de WebGL que aún no se ha enseñado */
  private glNuevo = false
  /** Hay una imagen nueva del núcleo que aún no se ha pintado (v0.43.0) */
  private imagenPendiente = false
  /**
   * GameCube con dos hilos (v0.81.14): la imagen llega aparte, cuando el hilo de dibujo la presenta. Mientras
   * corre el ritmo propio va a `alImagenAparte`; si no, se queda la última aquí (la saca `pintar`) o la recibe
   * quien la espera (tras cargar un estado)
   */
  private aparte: Imagenes | null = null
  private esperaAparte: ((i: Imagenes | null) => void) | null = null
  alImagenAparte: ((i: Imagenes) => boolean) | null = null
  /**
   * Adelantar la imagen para jugar en la tele (v0.83.0, `adelanto.ts`): el segundo núcleo, que va unos
   * fotogramas por delante. `imagenDelEspejo`: lo que hay que pintar es suyo y no del núcleo de verdad
   */
  private adelanto: Adelanto | null = null
  /** Lo mismo con una sola consola (v0.99.1, PlayStation): el núcleo va por delante y vuelve atrás él mismo */
  private unico: AdelantoUnico | null = null
  private imagenDelEspejo = false
  private descargado = false
  /** Con lo que se abrió y lo que ha cambiado después, para que el espejo sea igual (v0.83.0) */
  private readonly espejoDe: { nucleo: NombreNucleo; extension: string; fichero?: string; opciones: Record<string, string>; mando?: number; trucos: string[] }
  /** Las palancas sin el temblor del mando, mientras se adelanta la imagen (v0.92.0) */
  private palancas: Palancas = [0, 0, 0, 0]

  private constructor(nucleo: NucleoMotor, pintor: Pintor, c: ConfigMotor) {
    this.espejoDe = { nucleo: c.nucleo, extension: c.extension, fichero: c.fichero, opciones: { ...c.opciones }, mando: c.mando, trucos: [] }
    this.nucleo = nucleo
    this.pintor = pintor
    this.disposicion = c.disposicion
    this.reduccion = c.reduccion ?? 1
    this.conRebobinado = c.conRebobinado
    if (nucleo.imagenAparte) nucleo.alImagenAparte = (imagen, ancho, alto) => this.llegaAparte({ imagen, ancho, alto, base: nucleo.medidaBase?.() })
  }

  private llegaAparte(i: Imagenes): void {
    const espera = this.esperaAparte
    if (espera) {
      this.esperaAparte = null
      espera(i)
      return
    }
    if (this.alImagenAparte?.(i)) return
    this.aparte?.imagen.close()
    this.aparte = i
  }

  /** Si la imagen llega aparte (v0.81.14) */
  get imagenAparte(): boolean {
    return this.nucleo.imagenAparte === true
  }

  /**
   * La siguiente imagen que llegue aparte, como mucho en `ms` (v0.81.14): tras cargar un estado, la que la
   * página enseña con el juego parado. Si ya ha llegado una, esa
   */
  esperarImagenAparte(ms: number): Promise<Imagenes | null> {
    if (this.aparte) {
      const i = this.aparte
      this.aparte = null
      return Promise.resolve(i)
    }
    this.esperaAparte?.(null)
    return new Promise((resolver) => {
      const plazo = setTimeout(() => {
        if (this.esperaAparte !== fin) return
        this.esperaAparte = null
        resolver(null)
      }, ms)
      const fin = (i: Imagenes | null) => {
        clearTimeout(plazo)
        resolver(i)
      }
      this.esperaAparte = fin
    })
  }

  static async crear(c: ConfigMotor): Promise<{ motor: Motor; info: InfoMotor }> {
    let t = performance.now()
    const tiempos = { nucleo: 0, juego: 0, estado: 0 }
    const paso = (k: keyof typeof tiempos) => {
      const ahora = performance.now()
      tiempos[k] = Math.round(ahora - t)
      t = ahora
    }
    // PlayStation 2 (v0.59.0): Play!, con su adaptador; GameCube, Dolphin con el suyo; el resto, núcleos de libretro
    const sitio = sitioCodigo()
    if (sitio) sitio.activo = c.nucleo !== 'play'
    const nucleo: NucleoMotor =
      c.nucleo === 'play' ? await NucleoPlay.cargar(c.opciones) : c.nucleo === 'dolphin' ? await NucleoDolphin.cargar(c.opciones) : c.nucleo === 'vita' ? await NucleoVita.cargar(c.opciones) : await Nucleo.cargar(c.nucleo, c.opciones)
    paso('nucleo')
    // Si algo falla a partir de aquí, el núcleo no se queda en memoria (v0.43.0): la página vuelve a
    // intentarlo enseguida con otro y se juntaban dos
    const abierto: { lector: LectorDisco | null } = { lector: null }
    try {
      return await Motor.abrirEn(nucleo, c, tiempos, paso, abierto)
    } catch (e) {
      nucleo.descargar()
      abierto.lector?.cerrar()
      throw e
    }
  }

  private static async abrirEn(
    nucleo: NucleoMotor,
    c: ConfigMotor,
    tiempos: { nucleo: number; juego: number; estado: number },
    paso: (k: 'nucleo' | 'juego' | 'estado') => void,
    abierto: { lector: LectorDisco | null },
  ): Promise<{ motor: Motor; info: InfoMotor }> {
    const partida = c.partida ? { datos: new Uint8Array(c.partida.datos), rtc: c.partida.rtc ? new Uint8Array(c.partida.rtc) : undefined } : undefined
    for (const f of c.sistema ?? []) nucleo.escribirSistema(f.nombre, new Uint8Array(f.datos))
    if (c.sombreadores) nucleo.escribirSombreadores(c.sombreadores.map((f) => ({ nombre: f.nombre, datos: new Uint8Array(f.datos) })))
    const conAprendido = c.disco && nucleo instanceof NucleoPlay ? nucleo : null
    if (conAprendido && !c.sinAprendido) {
      const datos = await leerAprendido(c.disco!)
      if (datos) conAprendido.ponerAprendido(datos)
    }
    const inicial = c.disco ? discoInicial(c.disco) : undefined
    if (c.texturas && c.disco && nucleo instanceof Nucleo) {
      // Sin el pack (borrado o dañado), el juego se abre igual con sus texturas
      const fichero = await ficheroDelDisco(c.disco, c.texturas.fichero).catch(() => null)
      if (fichero) await nucleo.ponerTexturas({ ...c.texturas, fichero })
    }
    if (c.texturas && c.disco && (nucleo instanceof NucleoPlay || nucleo instanceof NucleoDolphin)) {
      const { fichero, parches = [], escala, serie } = c.texturas
      const ficheros = await Promise.all([fichero, ...parches].map((n) => ficheroDelDisco(c.disco!, n).catch(() => null)))
      const hay = ficheros.filter((f) => f !== null)
      if (hay.length) nucleo.ponerTexturas({ ficheros: hay, consola: nucleo instanceof NucleoPlay ? 'ps2' : 'gc', serie, escala })
    }
    // Sin ella (borrada o dañada), el juego se abre en su idioma
    if (c.traduccion && c.disco && nucleo instanceof NucleoVita) nucleo.traduccion = await ficheroDelDisco(c.disco, c.traduccion).catch(() => null)
    const ficheros = c.disco ? (c.prestados ?? (await ficherosDelDisco(c.disco))) : []
    // El disco, leído por adelantado en su propio hilo (v0.133.0). La PS Vita lee el suyo a su manera
    abierto.lector = c.disco && nucleo.ponerLector ? await abrirLector(ficheros, [CARPETA_DISCOS, c.disco.carpeta], candadoPuesto()) : null
    if (abierto.lector) nucleo.ponerLector!(abierto.lector)
    const cargado = c.disco ? await nucleo.cargarDisco(ficheros, c.disco.principal, inicial, partida) : !!c.rom && nucleo.cargarJuego(new Uint8Array(c.rom), c.extension, partida, c.fichero)
    if (!cargado) {
      const porQue = nucleo.errorArranque?.()
      throw new Error(porQue ? `El juego no ha arrancado: ${porQue}` : NO_ABRE)
    }
    // Nintendo 3DS (v0.202.0): el código ya traducido, que se compila aparte mientras arranca
    if (c.disco && c.nucleo === 'azahar' && nucleo instanceof Nucleo && !c.sinAprendido) {
      const datos = await leerAprendido(c.disco, FICHERO_CODIGO_3DS)
      if (datos) nucleo.ponerCodigo(datos)
    }
    if (partida) nucleo.escribirPartida(partida.datos, partida.rtc)
    // Varios discos en un PBP (v0.38.0): sin lista .m3u, el disco se cambia después de cargar
    if (c.disco?.actual && !inicial) nucleo.cambiarDisco(c.disco.actual)
    if (c.mando) nucleo.ponerMando(c.mando)
    // El primer fotograma aplica la partida guardada; después se puede cargar el estado
    if (nucleo.fotogramaAsync) await nucleo.fotogramaAsync()
    else nucleo.fotograma()
    // La PSP arranca el juego en ese primer fotograma y dice si no ha podido (v0.88.1)
    const porQue = nucleo.errorArranque?.()
    if (porQue) throw new Error(`El juego no ha arrancado: ${porQue}`)
    await nucleo.prepararSombreadores?.()
    // Nintendo 64 dibuja en su propio lienzo: el pintor no se usa y no se gasta otro contexto de WebGL
    const { pintor, ms: pintorMs } = nucleo.lienzoGL ? { pintor: new Pintor2D(), ms: undefined } : elegirPintor(c.pintor, nucleo.video(), c.reduccion)
    const motor = new Motor(nucleo, pintor, c)
    motor.disco = c.disco
    motor.lector = abierto.lector
    motor.glNuevo = true
    paso('juego')
    let autoCargado = false
    if (c.estadoAuto) {
      // La GameCube arranca siempre con el primer disco: el del estado se pone ahora (v0.175.0)
      if (inicial && nucleo instanceof NucleoDolphin) nucleo.cambiarDisco(inicial.indice, true)
      // Si el núcleo no lo acepta, puede quedar a medio cargar (melonDS lo carga por partes): mejor no
      // seguir con él. La página abre otra vez con la partida guardada (v0.43.0)
      if (!nucleo.cargarEstado(new Uint8Array(c.estadoAuto))) throw new Error('No se ha podido cargar el punto donde se dejó.')
      autoCargado = true
    }
    paso('estado')
    motor.ultimaPartida = nucleo.leerPartida()?.datos ?? null
    motor.ultimosSombreadores = firmaSombreadores(c.sombreadores?.map((f) => new Uint8Array(f.datos)) ?? [])
    return {
      motor,
      info: {
        fps: nucleo.fps,
        frecuencia: nucleo.frecuenciaAudio,
        // Una copia: el original se compara después y, si viajara al hilo principal, se quedaría vacío (v0.43.0)
        partida: motor.ultimaPartida ? { datos: motor.ultimaPartida.slice() } : null,
        tiempos,
        pintor: motor.tipoPintor,
        pintorMs,
        imagenes: motor.pintar(),
        autoCargado,
        hilos: nucleo.hilos ?? 1,
      },
    }
  }

  /** Fotogramas por segundo y frecuencia del sonido del núcleo, ahora */
  get fps(): number {
    return this.nucleo.fps
  }

  get frecuencia(): number {
    return this.nucleo.frecuenciaAudio
  }

  /** El núcleo puede adelantar un fotograma (v0.70.0, PlayStation 2 con dos hilos) */
  get puedeAdelantar(): boolean {
    return this.nucleo.puedeAdelantar === true
  }

  /** Con el juego atrasado, tandas de un fotograma con su imagen (v0.70.0 con adelanto; v0.81.10 sin él) */
  get unoSiAtrasado(): boolean {
    return this.nucleo.puedeAdelantar === true || this.nucleo.unoSiAtrasado === true
  }

  /** Lo que ha trabajado cada hilo (v0.134.0) */
  trabajos(): number[] | undefined {
    return this.nucleo.trabajos?.()
  }

  /** Ahorrar batería en los núcleos que saben no dibujar lo que no se enseña (v0.122.0) */
  ponerAhorro(activo: boolean): void {
    this.nucleo.ponerAhorro?.(activo)
  }

  /** Si con el ahorro puesto el núcleo está dejando de dibujar imágenes (v0.155.0); undefined, si no lo sabe */
  ahorroSirve(): boolean | undefined {
    return this.nucleo.ahorroSirve?.()
  }

  /** Siempre un fotograma por tanda, recuperando el retraso sin esperar (v0.81.12, GameCube) */
  get unoConDeuda(): boolean {
    return this.nucleo.unoConDeuda === true
  }

  /** La imagen sale de la tarjeta gráfica en este hilo: mandarla espera a que esté dibujada (v0.199.0) */
  get imagenRetenible(): boolean {
    return this.nucleo.imagenAparte !== true && !!this.nucleo.lienzoGL
  }

  get tipoPintor(): TipoPintor {
    return this.nucleo.lienzoGL ? 'webgl' : this.pintor.tipo
  }

  /** Un fotograma del núcleo; true si hay imagen nueva. */
  private fotograma(): boolean {
    const hay = this.nucleo.fotograma()
    if (hay) this.glNuevo = true
    return hay
  }

  /**
   * Pinta el último fotograma del núcleo. Si la tarjeta gráfica falla, se sigue con el 2D. En Nintendo
   * 64 la imagen ya está dibujada en el lienzo del núcleo: se entrega tal cual, una vez por fotograma.
   */
  /**
   * Si la imagen del núcleo es otra que la última vez (v0.43.1), punto por punto desde la v0.206.0: antes, uno de cada 5.
   */
  private imagenCambiada(): boolean {
    const v = this.video() ?? this.nucleo.videoDebajo?.()
    if (v && !this.repetida.cambia(v)) return false
    this.version++
    return !v || v.datos.length > 0
  }
  private readonly repetida = new ImagenRepetida()
  /** Cuántas imágenes distintas ha hecho el núcleo, cuál de ellas es la última que se ha pintado (-1: no se sabe) y cuándo */
  private version = 0
  private pintada = -1
  private horaPintada = 0

  /** La imagen que toca enseñar ya está en la pantalla (v0.206.0, ver imagenRepetida.ts) */
  private yaPintada(): boolean {
    return this.version === this.pintada && !this.nucleo.lienzoGL && !this.nucleo.imagenAparte && performance.now() - this.horaPintada < MS_REPETIR
  }

  /** La imagen que se enseña: la del espejo si va por delante (v0.83.0) o la del núcleo */
  private video() {
    return (this.imagenDelEspejo ? this.adelanto?.espejo : undefined)?.video() ?? this.nucleo.video()
  }

  /**
   * La entrega por partes, una imagen de cada 32 (v0.151.0): pedir el error espera a que el proceso de la tarjeta gráfica
   * haya dado todas las órdenes pendientes, y `finish`, a que la tarjeta haya dibujado; lo que queda es llevarse la
   * imagen. Sin esto solo se ve la suma, y no se sabe si pesa el número de órdenes o lo que se dibuja
   */
  private entrega = { imagenes: 0, medidas: 0, errores: 0, ms: [0, 0, 0] }
  private lienzoVisto: OffscreenCanvas | null = null
  private punto = new Uint8Array(4)

  /**
   * Lee un punto de la imagen recién dibujada, que espera a que la tarjeta gráfica la haya terminado (v0.152.0: `finish`
   * no espera en Safari, vuelve en 0,01 ms). Deja el contexto como estaba, para quien lleva la cuenta de su estado.
   */
  private esperarTarjeta(gl: WebGL2RenderingContext): void {
    const lectura = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING)
    const paquete = gl.getParameter(gl.PIXEL_PACK_BUFFER_BINDING)
    if (lectura) gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null)
    if (paquete) gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, this.punto)
    if (paquete) gl.bindBuffer(gl.PIXEL_PACK_BUFFER, paquete)
    if (lectura) gl.bindFramebuffer(gl.READ_FRAMEBUFFER, lectura)
  }

  private llevarse(lienzo: OffscreenCanvas): ImageBitmap {
    const e = this.entrega
    // Solo en un lienzo del que ya ha salido una imagen: así es seguro que el núcleo ha creado su contexto, y pedirlo aquí
    // no lo crea con otras opciones (el primero las fija). No se guarda: el lienzo de un núcleo puede cambiar en plena partida
    const gl = ++e.imagenes & 31 || this.lienzoVisto !== lienzo ? null : lienzo.getContext('webgl2')
    if (!gl) {
      const imagen = lienzo.transferToImageBitmap()
      this.lienzoVisto = lienzo
      return imagen
    }
    const antes = performance.now()
    if (gl.getError()) e.errores++
    const ordenes = performance.now()
    this.esperarTarjeta(gl)
    const tarjeta = performance.now()
    const imagen = lienzo.transferToImageBitmap()
    e.ms[0] += ordenes - antes
    e.ms[1] += tarjeta - ordenes
    e.ms[2] += performance.now() - tarjeta
    e.medidas++
    return imagen
  }

  private pintar(): Imagenes | null {
    // Quien pinta fuera de una tanda (un estado, otra disposición) puede enseñar otra cosa: la siguiente se pinta siempre
    this.pintada = -1
    if (this.nucleo.imagenAparte) {
      const i = this.aparte
      this.aparte = null
      return i
    }
    const gl = this.nucleo.lienzoGL
    if (gl) {
      if (!this.glNuevo || !this.nucleo.imagenGL) return null
      this.glNuevo = false
      this.nucleo.imagenVista?.()
      const debajo = this.nucleo.imagenDebajo?.()
      if (debajo) return { imagen: debajo, ancho: debajo.width, alto: debajo.height }
      try {
        return { imagen: this.llevarse(gl), ancho: gl.width, alto: gl.height, base: this.nucleo.medidaBase?.() }
      } catch {
        // El iPhone se acaba de llevar la tarjeta gráfica (v0.108.0): el fotograma siguiente sigue con otra o lo dice
        return null
      }
    }
    const v = this.video()
    if (!v) return null
    try {
      return this.pintor.pintar(v.datos, v.ancho, v.alto, this.disposicion, this.reduccion)
    } catch {
      if (this.pintor.tipo === '2d') throw new Error('No se puede pintar la imagen')
      this.pintor = new Pintor2D()
      return this.pintor.pintar(v.datos, v.ancho, v.alto, this.disposicion, this.reduccion)
    }
  }

  /** Ejecuta `n` fotogramas con los botones de ahora y pinta el último. */
  /** Medidas propias del núcleo para el registro (v0.59.3, PlayStation 2) */
  medidaNucleo(): Record<string, number | string> | undefined {
    const e = this.entrega
    const partes = e.medidas ? { entregaPartes: e.ms.map((v) => Math.round((100 * v) / e.medidas) / 100).join('/'), ...(e.errores ? { erroresGl: e.errores } : {}) } : {}
    this.entrega = { imagenes: e.imagenes, medidas: 0, errores: 0, ms: [0, 0, 0] }
    const propia = this.nucleo.medida?.()
    const m = propia || e.medidas ? { ...propia, ...partes } : undefined
    const sitio = sitioCodigo()?.medida()
    if (!this.lector && !(sitio && Object.keys(sitio).length)) return m
    return { ...m, ...this.lector?.medida(), ...sitio }
  }

  fotogramas(p: PeticionFotogramas): ResultadoFotogramas {
    const t0 = performance.now()
    // Correr fijo: al tocar el botón que está fijo, se suelta unos fotogramas para que el juego lo note
    if (p.correr && p.mascara & p.correr && !(this.basePrevia & p.correr)) this.huecoCorrer = 3
    this.basePrevia = p.mascara
    let adelanto = p.sinAdelanto ? null : this.adelanto
    let unico = p.sinAdelanto ? null : this.unico
    if (!unico) this.unico?.asentar()
    // Con la imagen adelantada, las palancas van sin el temblor del mando (v0.92.0): si no, nunca coincidirían
    // con las que se supusieron. Las mismas en los dos núcleos
    const izq = p.palanca && (adelanto || unico) ? palancaEstable([this.palancas[0], this.palancas[1]], p.palanca) : p.palanca
    const der = p.palancaDer && (adelanto || unico) ? palancaEstable([this.palancas[2], this.palancas[3]], p.palancaDer) : p.palancaDer
    if (izq) this.nucleo.palanca(izq[0], izq[1])
    if (der) this.nucleo.palancaDerecha(der[0], der[1])
    this.palancas = [...(izq ?? [0, 0]), ...(der ?? [0, 0])] as unknown as Palancas
    if (p.gatillos) this.nucleo.gatillos?.(p.gatillos[0], p.gatillos[1])
    if (this.nucleo.puedeAdelantar) this.nucleo.adelantar = p.adelantar === true
    let hayImagen = false
    let muestras = 0
    const rebobinado: ResultadoFotogramas['rebobinado'] = []
    if (!adelanto) {
      this.adelanto?.olvidar()
      this.imagenDelEspejo = false
    }
    let adelantoLento = false
    for (let i = 0; i < p.n; i++) {
      const alEmpezar = adelanto || unico ? performance.now() : 0
      const enviada = mascaraConCorrer(mascaraConTurbo(p.mascara, p.turbo, this.fotogramaTurbo++), p.correr, this.huecoCorrer > 0) | p.extra
      if (this.huecoCorrer > 0) this.huecoCorrer--
      // Los botones que vendrán, si no se toca nada: el turbo sigue su cuenta
      const turbo = this.fotogramaTurbo
      const hueco = this.huecoCorrer
      const previstos = (k: number) => mascaraConCorrer(mascaraConTurbo(p.mascara, p.turbo, turbo + k - 1), p.correr, hueco >= k) | p.extra
      if (unico) {
        // Una sola consola (v0.99.1): el fotograma lo hace ella, que va por delante. Un fallo es del juego, no de la imagen
        const r = unico.paso(enviada, previstos, izq || der ? this.palancas : null)
        let sonido = r.audio
        let hay = r.hayImagen
        const lento = !unico.sinMemoria && unico.noLlega(performance.now() - alEmpezar) && !this.adelantoSinLimite
        if (unico.sinMemoria || lento) {
          sonido = sonido.slice()
          this.adelantoFallido = unico.sinMemoria
          this.quitarAdelanto()
          hay = true
          unico = null
          if (lento) adelantoLento = this.adelantoNoLlega = true
        }
        if (hay) hayImagen = this.glNuevo = true
        if (!p.sinSonido) muestras = this.juntarSonido(sonido, muestras)
        continue
      }
      this.nucleo.botones(enviada)
      // De la tanda solo se enseña el último (v0.157.0); tras una tanda de varios, la siguiente será igual
      this.nucleo.saltarDibujo?.(i < p.n - 1, i < p.n - 2 || (i === p.n - 1 && p.n > 1))
      let hay = this.fotograma()
      // El sonido del núcleo se lee siempre (si no, se amontona); sin sonido, no se copia
      let a = this.nucleo.audio()
      if (adelanto) {
        let r: ReturnType<Adelanto['paso']> = null
        try {
          r = adelanto.paso(this.nucleo, enviada, previstos, izq || der ? this.palancas : null)
        } catch {
          // Si falla el espejo, el juego sigue con su núcleo, sin adelantar
          this.quitarAdelanto()
          this.adelantoFallido = true
          adelanto = null
        }
        this.imagenDelEspejo = r !== null
        if (r) {
          // Lo que se ve es del espejo: una imagen nueva solo del núcleo de verdad no se vuelve a pintar (v0.92.0)
          hay = r.hayImagen
          a = r.audio
          if (adelanto?.noLlega(performance.now() - alEmpezar) && !this.adelantoSinLimite) {
            // El sonido y la imagen son del espejo, que se va: los últimos se copian antes
            a = a.slice()
            this.quitarAdelanto()
            hay = true
            adelanto = null
            adelantoLento = this.adelantoNoLlega = true
          }
        }
      }
      if (hay) hayImagen = true
      if (!p.sinSonido) muestras = this.juntarSonido(a, muestras)
      if (this.conRebobinado && ++this.contadorFotogramas % FOTOGRAMAS_POR_ESTADO === 0) {
        const estado = this.nucleo.guardarEstado()
        if (estado) rebobinado.push({ estado, botones: enviada })
      }
    }
    return { ...this.acabar(p, t0, hayImagen, muestras), rebobinado, ...(adelantoLento ? { adelantoLento } : {}) }
  }

  /** El núcleo hace los fotogramas en una promesa (v0.94.0, PS Vita) */
  get asincrono(): boolean {
    return this.nucleo.fotogramaAsync !== undefined
  }

  /** `fotogramas` para un núcleo asíncrono: sin rebobinado ni imagen adelantada, que no admite */
  async fotogramasAsync(p: PeticionFotogramas): Promise<ResultadoFotogramas> {
    const t0 = performance.now()
    if (p.correr && p.mascara & p.correr && !(this.basePrevia & p.correr)) this.huecoCorrer = 3
    this.basePrevia = p.mascara
    if (p.palanca) this.nucleo.palanca(p.palanca[0], p.palanca[1])
    if (p.palancaDer) this.nucleo.palancaDerecha(p.palancaDer[0], p.palancaDer[1])
    let hayImagen = false
    let muestras = 0
    for (let i = 0; i < p.n; i++) {
      this.nucleo.botones(mascaraConCorrer(mascaraConTurbo(p.mascara, p.turbo, this.fotogramaTurbo++), p.correr, this.huecoCorrer > 0) | p.extra)
      if (this.huecoCorrer > 0) this.huecoCorrer--
      if (await this.nucleo.fotogramaAsync!()) this.glNuevo = hayImagen = true
      const a = this.nucleo.audio()
      if (!p.sinSonido) muestras = this.juntarSonido(a, muestras)
    }
    return { ...this.acabar(p, t0, hayImagen, muestras), rebobinado: [] }
  }

  /** Suma el sonido de un fotograma al de la tanda; devuelve cuánto hay */
  private juntarSonido(a: Int16Array, muestras: number): number {
    if (muestras + a.length > this.audio.length) {
      const mayor = new Int16Array(Math.max(this.audio.length * 2, muestras + a.length))
      mayor.set(this.audio.subarray(0, muestras))
      this.audio = mayor
    }
    this.audio.set(a, muestras)
    return muestras + a.length
  }

  /** Pinta la imagen de la tanda y junta lo que se devuelve de ella */
  private acabar(p: PeticionFotogramas, t0: number, hayImagen: boolean, muestras: number): Omit<ResultadoFotogramas, 'rebobinado' | 'adelantoLento'> {
    const t1 = performance.now()
    // Sin imagen pedida (ahorro de batería, o la página aún no ha recibido las anteriores), la imagen nueva
    // se queda pendiente para la próxima vez (v0.43.0; en N64, glNuevo): si el juego no cambia después,
    // la última que se ve sería la de antes y la pantalla parecería parada
    if (hayImagen) this.imagenPendiente = true
    const distinta = hayImagen ? this.imagenCambiada() : false
    const repetida = this.imagenPendiente && !p.sinImagen && this.yaPintada()
    const imagenes = this.imagenPendiente && !p.sinImagen && !repetida ? this.pintar() : null
    if (imagenes || repetida) this.imagenPendiente = false
    if (imagenes) {
      this.pintada = this.version
      this.horaPintada = performance.now()
    }
    let conSonido = false
    for (let i = 0; i < muestras; i += 16) {
      if (this.audio[i] > 64 || this.audio[i] < -64) {
        conSonido = true
        break
      }
    }
    const t2 = performance.now()
    const cambio = this.nucleo.avCambiado()
    return {
      hechos: p.n,
      audio: this.audio.slice(0, muestras),
      imagenes,
      msTrabajo: t2 - t0,
      msPintar: t2 - t1,
      distinta,
      ...(repetida || (hayImagen && this.nucleo.repetida === true) ? { repetida: true } : {}),
      conSonido,
      tiempos: cambio ? { fps: this.nucleo.fps, frecuencia: this.nucleo.frecuenciaAudio } : undefined,
      ...(this.nucleo.causas ? { causas: this.nucleo.causas() } : {}),
      ...(this.nucleo.avisoDibujo ? { avisoDibujo: this.nucleo.avisoDibujo } : {}),
    }
  }

  /** La lista de sombreadores de la Nintendo 64, si ha cambiado desde la última vez (v0.40.0) */
  sombreadoresSiCambian(): FicheroSombreadores[] | null {
    const lista = this.nucleo.leerSombreadores()
    if (!lista.length) return null
    const firma = firmaSombreadores(lista.map((f) => f.datos))
    if (firma === this.ultimosSombreadores) return null
    this.ultimosSombreadores = firma
    return lista
  }

  /**
   * La partida del juego, si ha cambiado desde la última vez que se pidió. `depaso` (v0.133.0): la comprobación de cada
   * segundo, que si el procesador de la consola está ocupado se deja para la siguiente en lugar de esperarlo
   */
  partidaSiCambia(depaso = false): { datos: Uint8Array; rtc?: Uint8Array } | null {
    let actual = this.nucleo.leerPartida(depaso)
    // Con una sola consola por delante (v0.99.1), un cambio puede ser de algo que aún no ha pasado: se mira en el
    // momento de verdad
    if (this.unico && actual && !this.igualQueAntes(actual.datos)) {
      this.unico.asentar()
      actual = this.nucleo.leerPartida()
    }
    if (!actual) return null
    // La misma lectura que la última vez: el núcleo no ha visto cambios (v0.89.0)
    if (actual.datos === this.partidaVista) return null
    this.partidaVista = actual.datos
    if (this.igualQueAntes(actual.datos)) return null
    this.ultimaPartida = actual.datos.slice()
    return actual
  }

  private igualQueAntes(datos: Uint8Array): boolean {
    return !!this.ultimaPartida && iguales(this.ultimaPartida, datos)
  }

  async guardarEstado(pocoAPoco = false): Promise<{ datos: Uint8Array; captura?: ArrayBuffer } | null> {
    this.unico?.asentar()
    // Si no puede ir a ratos, el momento se toma aquí mismo, sin esperar a nada
    const aRatos = pocoAPoco ? this.estadoPocoAPoco() : null
    const poco = aRatos && (await aRatos)
    if (this.descargado) return null
    const datos = poco ?? this.nucleo.guardarEstado()
    if (!datos) return null
    // Como mucho un segundo: el estado no espera a esto
    await Promise.race([this.guardarLoAprendido(), new Promise((r) => setTimeout(r, 1000))])
    const v = this.nucleo.video()
    const captura = v ? await this.pintor.captura(v.datos, v.ancho, v.alto, this.disposicion) : undefined
    return { datos, captura }
  }

  /**
   * El estado sin parar el juego (v0.165.0, PlayStation 2): el núcleo copia el momento y aquí se comprime a ratos de unos
   * milisegundos, entre fotograma y fotograma. Null si no se puede, y entonces se guarda de una vez
   */
  private estadoPocoAPoco(): Promise<Uint8Array | null> | null {
    if (!this.nucleo.copiarEstado) return null
    // El momento es este: esperando a otro guardado a medias (el punto de control), se guardaría uno posterior. Con él, de una vez;
    // lo de «Deshacer» se acaba antes (v0.235.0)
    if (this.guardadosAMedias) return null
    if (this.antesARatos) this.antesDeCargar = this.tomarAntes()
    if (!this.nucleo.copiarEstado()) return null
    this.guardadosAMedias++
    return this.recogerARatos(() => true).finally(() => this.guardadosAMedias--)
  }
  /** Sin contar la copia de «Deshacer» */
  private guardadosAMedias = 0

  /** La copia que acaba de hacer el núcleo, comprimida a ratos entre fotograma y fotograma */
  private async recogerARatos(sigue: () => boolean): Promise<Uint8Array | null> {
    for (;;) {
      await new Promise((r) => setTimeout(r, 0))
      if (this.descargado || !sigue() || !this.nucleo.seguirEstado) return null
      const datos = this.nucleo.seguirEstado(MS_RATO_ESTADO)
      if (datos !== undefined) return datos
    }
  }

  /**
   * PlayStation 2 (v0.115.0): lo que el traductor ha aprendido del código, con cada estado (también el de salir) y
   * como mucho cada 20 s. Se espera a que esté escrito: después de guardar, el hilo se puede terminar.
   */
  private async guardarLoAprendido(): Promise<void> {
    const n = this.nucleo
    if (!this.disco || performance.now() - this.ultimoAprendido < 20_000) return
    // Nintendo 3DS (v0.202.0): el código ya traducido, si hay bastante nuevo
    const nombre = n instanceof NucleoPlay ? undefined : FICHERO_CODIGO_3DS
    const datos = n instanceof NucleoPlay ? n.leerAprendido() : n instanceof Nucleo ? n.leerCodigo() : null
    if (datos && (await guardarAprendido(this.disco, datos, nombre))) this.ultimoAprendido = performance.now()
  }
  private ultimoAprendido = -Infinity
  private disco: Disco | undefined
  /** El hilo que lee el disco (v0.133.0) */
  private lector: LectorDisco | null = null

  /** `ms`: lo que ha parado el juego la copia de «Deshacer» y lo que ha tardado el estado (v0.235.0) */
  cargarEstado(datos: Uint8Array): { ok: boolean; imagenes: Imagenes | null; ms?: [number, number] } {
    const t0 = performance.now()
    this.olvidarAdelanto()
    // PlayStation 2 (v0.235.0): solo se copia el momento, y se comprime a ratos con el juego ya en marcha. Con un guardado a
    // medias, de una vez, porque el núcleo solo tiene sitio para una copia
    this.olvidarAntes()
    const aRatos = !this.guardadosAMedias && !!this.nucleo.deshacerARatos && !!this.nucleo.copiarEstado?.()
    this.antesDeCargar = aRatos ? null : this.nucleo.guardarEstado()
    const t1 = performance.now()
    const ok = this.nucleo.cargarEstado(datos)
    const ms: [number, number] = [Math.round(t1 - t0), Math.round(performance.now() - t1)]
    if (aRatos) this.acabarAntesARatos()
    // Si no se ha podido cargar, puede quedar a medias: se vuelve a como estaba (v0.43.0)
    if (!ok) {
      const antes = this.tomarAntes()
      // Sin poder volver, lo que queda no es la partida de nadie: que no se guarde nada más (v0.235.0)
      if (antes ? !this.nucleo.cargarEstado(antes) : aRatos) throw new Error('El estado no se ha podido cargar ni volver al de antes')
    }
    sitioCodigo()?.alCargar()
    return { ok, imagenes: this.imagenTrasCargar(), ms }
  }

  /** La copia de «Deshacer» que se está comprimiendo; `vale` a false, ya no hace falta */
  private antesARatos: { vale: boolean } | null = null

  /** Comprime lo de «Deshacer» entre fotograma y fotograma */
  private acabarAntesARatos(): void {
    const este = (this.antesARatos = { vale: true })
    const hecho = (datos: Uint8Array | null) => {
      if (this.antesARatos !== este) return
      this.antesARatos = null
      this.antesDeCargar = datos
    }
    void this.recogerARatos(() => este.vale).then(hecho, () => hecho(null))
  }

  /** Lo de antes de cargar, entero ya: si se estaba comprimiendo, se acaba ahora */
  private tomarAntes(): Uint8Array | null {
    const a = this.antesARatos
    const datos = a ? (this.nucleo.seguirEstado?.(60_000) ?? null) : this.antesDeCargar
    if (a) a.vale = false
    this.antesARatos = this.antesDeCargar = null
    return datos
  }

  private olvidarAntes(): void {
    if (this.antesARatos) {
      this.antesARatos.vale = false
      this.nucleo.soltarCopia?.()
      this.antesARatos = null
    }
    this.antesDeCargar = null
  }

  /**
   * Imagen del estado recién cargado. En Nintendo 64 la imagen no está en la memoria del núcleo: hay
   * que hacer un fotograma para que la dibuje (v0.36.0; si no, con el juego en pausa, se seguía viendo
   * la de antes).
   */
  private imagenTrasCargar(): Imagenes | null {
    // La que haya llegado del otro hilo es de antes de cargar
    this.aparte?.imagen.close()
    this.aparte = null
    if (this.nucleo.lienzoGL) this.fotograma()
    return this.pintar()
  }

  /** Vuelve al momento de antes de la última carga de un estado. */
  deshacerCarga(): { ok: boolean; imagenes: Imagenes | null } {
    this.olvidarAdelanto()
    const antes = this.tomarAntes()
    if (!antes) return { ok: false, imagenes: null }
    const ok = this.nucleo.cargarEstado(antes)
    sitioCodigo()?.alCargar()
    return { ok, imagenes: this.imagenTrasCargar() }
  }

  /** Código del disco que ha cargado el núcleo (PlayStation, v0.51.0) */
  sumaDisco(): string {
    return this.nucleo.sumaDisco?.() ?? ''
  }

  idDisco(): string {
    return this.nucleo.idDisco()
  }

  /** Discos del juego (v0.38.0) */
  discos(): { total: number; actual: number } {
    return this.nucleo.discos()
  }

  ponerTrucos(codigos: string[]): number {
    this.espejoDe.trucos = codigos
    this.adelanto?.espejo.ponerTrucos(codigos)
    this.olvidarAdelanto()
    return this.nucleo.ponerTrucos(codigos)
  }

  /** `ya` (GameCube, v0.175.0): sin abrir la tapa, porque detrás se carga un estado de ese disco */
  cambiarDisco(indice: number, ya = false): boolean {
    this.unico?.asentar()
    return this.nucleo.cambiarDisco(indice, ya)
  }

  /** Tipo de mando en marcha (PlayStation: DualShock al activar las palancas, v0.38.0) */
  ponerMando(tipo: number): void {
    this.espejoDe.mando = tipo
    this.adelanto?.espejo.ponerMando(tipo)
    this.olvidarAdelanto()
    this.nucleo.ponerMando(tipo)
  }

  /** Capturar fotograma (v0.61.0, PlayStation 2): false si el núcleo no sabe */
  capturarFotograma(): boolean {
    return this.nucleo.pedirCaptura?.() ?? false
  }

  recogerCaptura(): Uint8Array | null {
    return this.nucleo.recogerCaptura?.() ?? null
  }

  /** Rebobinar: carga un estado anterior y hace un fotograma con los botones de entonces. */
  irA(estado: Uint8Array, botones: number): Imagenes | null {
    this.olvidarAdelanto()
    this.nucleo.cargarEstado(estado)
    this.nucleo.botones(botones)
    this.fotograma()
    return this.pintar()
  }

  ponerDisposicion(d: Disposicion): Imagenes | null {
    this.disposicion = d
    return this.pintar()
  }

  /** Toque en la imagen que se ve, de 0 a 1 (o null al soltar). Fuera de la táctil, no toca. */
  puntero(x: number | null, y: number, pantallas: PantallasDS, principal: PrincipalDS): void {
    if (x === null) return this.nucleo.puntero(null)
    // PS Vita: la imagen es la pantalla táctil entera
    if (this.nucleo.nombre === 'vita') return this.nucleo.puntero(x, y)
    const p = aNucleo(pantallas, principal, x, y)
    this.nucleo.puntero(p ? p[0] : null, p ? p[1] : 0)
  }

  opcion(clave: string, valor: string): void {
    this.espejoDe.opciones[clave] = valor
    this.adelanto?.espejo.opcion(clave, valor)
    this.unico?.asentar()
    this.nucleo.opcion(clave, valor)
  }

  imagenReal(): ImagenReal | null {
    return this.nucleo.imagenReal?.() ?? null
  }

  reiniciar(): void {
    this.olvidarAdelanto()
    this.nucleo.reiniciar()
  }

  /** Antes de tocar el juego: lo adelantado ya no vale y, con una sola consola, vuelve al momento de verdad */
  private olvidarAdelanto(): void {
    this.adelanto?.olvidar()
    this.unico?.asentar()
    this.imagenDelEspejo = false
  }

  /**
   * Adelantar la imagen `n` fotogramas (v0.83.0); 0, quitarlo y soltar el espejo. La ROM y la BIOS hacen falta
   * solo la primera vez (`necesitaRom`). Devuelve los fotogramas que quedan puestos. La PlayStation no abre otro
   * núcleo (v0.99.1). `sinLimite`, para las pruebas: adelantar aunque el ordenador no llegue a la velocidad del juego
   */
  async ponerAdelanto(n: number, material?: MaterialAdelanto, sinLimite = false): Promise<ResultadoAdelanto> {
    if (n <= 0) {
      this.quitarAdelanto()
      return { fotogramas: 0 }
    }
    if (this.nucleo.conFotos) {
      const nuevo = !this.unico
      this.unico ??= new AdelantoUnico(this.nucleo as NucleoConFotos, n, 1000 / (this.nucleo.fps || 60))
      this.unico.ponerFotogramas(n)
      if (nuevo) this.adelantoNoLlega = this.adelantoFallido = false
      this.adelantoSinLimite = sinLimite
      return { fotogramas: this.unico.fotogramas, ...(nuevo ? { unaConsola: true, memMb: this.nucleo.memoriaMb } : {}) }
    }
    if (this.adelanto) {
      this.adelanto.ponerFotogramas(n)
      return { fotogramas: this.adelanto.fotogramas }
    }
    if (!material) return { fotogramas: 0, necesitaRom: true }
    const de = this.espejoDe
    const { rom } = material
    const espejo = await Nucleo.cargar(de.nucleo, de.opciones)
    try {
      // La partida de ahora, para que el juego arranque igual; después manda el estado que copia el espejo
      const partida = this.nucleo.leerPartida() ?? undefined
      for (const f of material.sistema ?? []) espejo.escribirSistema(f.nombre, new Uint8Array(f.datos))
      if (this.descargado || !rom || !espejo.cargarJuego(new Uint8Array(rom), de.extension, partida, de.fichero)) throw new Error(NO_ABRE)
      if (partida) espejo.escribirPartida(partida.datos, partida.rtc)
      if (de.mando) espejo.ponerMando(de.mando)
      espejo.fotograma()
      if (de.trucos.length) espejo.ponerTrucos(de.trucos)
    } catch (e) {
      espejo.descargar()
      throw e
    }
    this.quitarAdelanto()
    this.adelanto = new Adelanto(espejo, n, 1000 / (this.nucleo.fps || 60))
    this.adelantoNoLlega = false
    this.adelantoSinLimite = sinLimite
    return { fotogramas: this.adelanto.fotogramas, memMb: espejo.memoriaMb }
  }

  private quitarAdelanto(): void {
    const a = this.adelanto
    this.imagenDelEspejo = false
    this.adelanto = null
    const unico = this.unico
    this.unico = null
    // Al cerrar el juego no hace falta volver: el núcleo se va entero
    if (!this.descargado) unico?.quitar()
    try {
      a?.descargar()
    } catch {
      // un núcleo que ha fallado puede no poder cerrarse: se suelta igual
    }
  }

  /** El espejo ha fallado en esta partida (para el registro) */
  private adelantoFallido = false
  /** Se ha dejado de adelantar porque los dos núcleos no caben en cada fotograma (v0.92.0) */
  private adelantoNoLlega = false
  private adelantoSinLimite = false

  /** Lo que tarda en rehacerse lo adelantado al tocar un botón, para la cola del sonido (v0.92.0); 0, sin adelantar */
  msCorregir(): number {
    return (this.adelanto ?? this.unico)?.msCorregir ?? 0
  }


  /** Lo adelantado desde la última medida, para el registro (v0.83.0) */
  medidaAdelanto(): MedidaAdelanto | undefined {
    const a = this.adelanto ?? this.unico
    if (!a) return this.adelantoFallido ? { adelanto: 'fallo' } : this.adelantoNoLlega ? { adelanto: 'lento' } : undefined
    const r: MedidaAdelanto = {
      adelanto: a.fotogramas,
      ...(this.unico ? { unaConsola: true as const } : {}),
      ...(a.fotogramasPedidos !== a.fotogramas ? { adelantoPedido: a.fotogramasPedidos } : {}),
      correcciones: a.correcciones,
      ...(a.correcciones ? { msCorregir: Math.round((10 * a.msCorrecciones) / a.correcciones) / 10 } : {}),
      desajustes: a.desajustes,
    }
    a.correcciones = a.desajustes = a.msCorrecciones = 0
    return r
  }

  descargar(): void {
    this.descargado = true
    this.quitarAdelanto()
    this.alImagenAparte = null
    this.esperaAparte?.(null)
    this.esperaAparte = null
    this.aparte?.imagen.close()
    this.aparte = null
    this.pintor.soltar()
    this.nucleo.descargar()
    this.lector?.cerrar()
    this.lector = null
  }
}
