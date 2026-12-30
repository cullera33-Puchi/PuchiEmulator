/**
 * Ritmo propio (v0.33.0 en Nintendo 64; desde la v0.41.0, todas las consolas con el motor en el hilo):
 * el hilo del motor hace los fotogramas a su ritmo, sin esperar a que se los pida la página. Antes, cada tanda la pedía el refresco
 * de la pantalla (requestAnimationFrame) del hilo principal; con la N64, el iPhone lo bajaba a unas 25
 * veces por segundo con parones, y el juego daba tirones, el sonido se cortaba y los botones llegaban
 * tarde. Aquí:
 * - Los botones y la palanca llegan en cuanto cambian (`entrada`) y valen desde el fotograma siguiente.
 * - El sonido va directo del hilo al procesador de audio por su propio canal (`SonidoHilo`).
 * - Cada imagen nueva se manda a la página como evento; la página solo la enseña.
 *
 * Pulso de la pantalla (v0.41.0): en las consolas que van casi al ritmo de la pantalla (GBA a 59,73
 * imágenes por segundo en una de 60), la página manda en cada refresco cuántos fotogramas tocan
 * (`pulso`), como hacía antes con todo el trabajo. Así cada imagen cae en su refresco y el movimiento
 * es regular; con solo el reloj, cada pocos segundos se repetiría una imagen. El trabajo sigue en el
 * hilo y el pulso es un aviso sin respuesta. Si los pulsos dejan de llegar (la página va cargada), el
 * hilo sigue con su reloj. La N64 y la PlayStation van siempre con el reloj (`relojHilo`).
 */
import { sinSonidoA, vecesDe } from './velocidad'
import type { MedidaAdelanto, Motor, PeticionFotogramas, ResultadoFotogramas } from './motor'
import type { Imagenes } from './pintor'
import { AnilloSonido } from './anilloSonido'
import { DerivaReloj, type CorreccionFase } from './fasePantalla'
import { VistasHilo } from './imagenesVistas'
import { ControlRitmo, leerAviso, Remuestreador, type AvisoCola } from './remuestreo'
import { crearSeguir, type Seguir } from './seguir'
import { ModoFresco, MS_TOMA } from './fresco'
import { Parones } from './parones'
import { ghzDe, Termometro } from './termometro'

/** Botones de ahora: lo que la página manda en cuanto cambia */
export type EntradaRitmo = Omit<PeticionFotogramas, 'n'>

/** Lo que el hilo manda a la página por su cuenta */
export type EventoRitmo =
  /**
   * `cambio`: la imagen del núcleo ha cambiado desde la anterior que se mandó (v0.43.3). `entradaHora`
   * (v0.81.14): en la primera imagen hecha con unos botones nuevos, cuándo los mandó la página. `juego`
   * (v0.81.18): fotogramas del juego hechos desde que se abrió, para el contador de la pantalla
   */
  | { evento: 'imagen'; imagenes: Imagenes; cambio: boolean; entradaHora?: number; juego?: number }
  | { evento: 'fallo'; mensaje: string }
  /** La consola ha cambiado de ritmo (v0.43.0): la página cuenta los pulsos con él */
  | { evento: 'tiempos'; fps: number; frecuencia: number }
  /** Se ha dejado de adelantar la imagen para la tele: los dos núcleos no caben (v0.92.0) */
  | { evento: 'adelantoLento' }
  /** Modo fresco (v0.134.0): se ha puesto o quitado solo; `calor`, cuánto más tarda el procesador del iPhone que en su mejor momento */
  | { evento: 'fresco'; activo: boolean; calor: number; mejor: number; sinEfecto?: boolean }
  /** Con «Ahorrar batería» puesto por el usuario, el juego trabaja lo mismo (v0.166.0) */
  | { evento: 'ahorroNoSirve' }
  /** PlayStation: la imagen en alta resolución salía negra (v0.107.0) */
  | { evento: 'avisoDibujo'; que: 'sinPack' | 'fallido' }

/**
 * Una línea para el registro que manda el núcleo desde el hilo (v0.81.4, el rastro del arranque de la
 * GameCube): la página la anota en cuanto llega, para que quede aunque iOS cierre la página justo después
 */
export interface MensajeRegistro {
  registro: string
  datos?: Record<string, number | string>
  /** Solo por si la app se cierra sola (`cierreGc.ts`), sin ocupar una línea del registro (v0.130.0) */
  soloRastro?: boolean
}

/** La captura de un dibujo de PlayStation que no cuadra (v0.109.0) */
export interface MensajeCaptura {
  captura: Uint8Array
}

/** Medidas para el registro, acumuladas desde la última vez que se pidieron */
export interface MedidaRitmo {
  ms: number
  tandas: number
  /** Veces que el hilo ha despertado antes de la hora de la tanda, sin nada que hacer (v0.138.0) */
  enBalde: number
  fotogramas: number
  imagenes: number
  trabajo: number
  pintar: number
  /** ms mandando las imágenes a la página (v0.152.0): con `pintar` y `entregaPartes`, lo que cuesta enseñar cada una */
  enviar: number
  /** Imágenes que se han mandado detrás del fotograma siguiente, por ir justo de tiempo (v0.199.0), y los ms mandándolas */
  retenidas: number
  enviarRetenidas: number
  maximo: number
  largos: number
  /** Tandas de más de 50 ms: parones que se notan (N64 al preparar gráficos nuevos, v0.40.0) */
  parones: number
  /** Fotogramas que tocaban y no se han hecho porque el motor iba atrasado (el juego se frena) */
  perdidos: number
  /** Tandas hechas al pulso de la pantalla (v0.41.0); el resto, con el reloj del hilo */
  pulsos: number
  /** Tandas con la imagen del núcleo cambiada y con sonido (v0.43.1, para ver si el juego se para) */
  distintas: number
  /** Las que eran la que ya se veía, y no se han pintado ni mandado (v0.206.0) */
  repetidas: number
  conSonido: number
  /** Veces que el pulso de la pantalla no llegó a tiempo y siguió el reloj del hilo (v0.49.0) */
  relevos: number
  /** Pulsos descartados por llegar tarde (v0.49.0) */
  viejos: number
  /** Veces que la cola del sonido se ha quedado vacía y lo que tenía de media, en ms (v0.49.0) */
  cortesSonido: number
  colaMs: number
  /** Por dónde va el sonido (v0.138.0): la memoria compartida o mensajes */
  viaSonido?: 'memoria' | 'mensajes'
  /** Sonido estirado con el tono normal porque el juego va lento, y lo añadido, en ms (v0.73.0) */
  estiradoMs: number
  anadidoMs: number
  /**
   * El mayor hueco entre el final de una tanda y el principio de la siguiente, en ms (v0.51.1). Si es
   * mucho mayor que el ritmo de la consola, el hilo está parado fuera de los fotogramas (con la N64,
   * esperando a la tarjeta gráfica)
   */
  huecoMax: number
  /**
   * Tandas pedidas sin esperar, por ir atrasado, y lo que ha pasado en total desde el final de la anterior, en
   * ms (v0.81.22): lo que el hilo pierde entre fotogramas. `via`: cómo sigue consigo mismo
   */
  seguidas: number
  huecoSeguidas: number
  via?: string
  /** Trabajo de todos los hilos por segundo de juego, el mismo con el iPhone frío y lo caliente que está (v0.134.0) */
  trabajoSeg?: number
  trabajoFrio?: number
  calor?: number
  /** De media (v0.144.0): la velocidad del procesador en GHz, lo que hace en cada ciclo y los millones de ciclos por segundo */
  ghz?: number
  ancho?: number
  mCiclosSeg?: number
  /**
   * Lo que tarda cada tanda fuera del trabajo del motor, en total (v0.95.1): preparar lo que se le pide y mandar la
   * imagen, el sonido y las medidas
   */
  fuera: number
  /** Fotogramas hechos en tandas de uno con el siguiente adelantado, porque el juego va atrasado (v0.70.0) */
  adelantados: number
  /** Fotogramas hechos de uno en uno por ir atrasado (v0.81.10; con adelanto, también en adelantados) */
  deUno: number
  /** Imagen adelantada (v0.83.0): fotogramas, veces que se ha corregido por un botón y veces que no cuadraba */
  tele?: MedidaAdelanto
  /** Cuántas tandas han tardado cuánto y qué ha pasado en las peores (v0.199.0) */
  reparto?: string
  peores?: string
  /** Medidas propias del núcleo (v0.59.3, PlayStation 2: código y gráficos nuevos y qué causa los parones) */
  nucleo?: Record<string, number | string>
}

/** Una tanda que tarda más que esto se nota como un parón */
const MS_PARON = 50

/** Como mucho, fotogramas seguidos para recuperar (por velocidad); lo que pase se pierde */
const MAX_SEGUIDOS = 4

/**
 * Con un núcleo que va sobrado (GBA, 1 ms por fotograma), se recuperan más de golpe, hasta lo que
 * quepa en estos milisegundos y como mucho `MAX_RECUPERAR` (v0.49.0): perder fotogramas frena el juego
 * y deja la cola del sonido vacía, y eso se oye.
 */
const MS_RECUPERAR = 12
const MAX_RECUPERAR = 10

/**
 * Juego atrasado (v0.70.0): si un fotograma tarda más que el de la consola, aunque sea un poco, lo que
 * falta se acumula y las tandas crecen hasta MAX_SEGUIDOS, con una imagen por tanda: Manhunt 2 iba a 40
 * fotogramas por segundo y enseñaba 10 imágenes, y un juego al 93 % acababa igual. Con un núcleo que puede
 * adelantar un fotograma (PlayStation 2 con dos hilos), mientras el juego pierde fotogramas cada tanda es de
 * uno, con su imagen, y el juego va igual de rápido. Atrasado: al perder fotogramas en ATRASO_VECES tandas
 * en MS_ATRASO; deja de estarlo cuando en MS_ATRASO no se pierde ninguno (una pausa suelta no cuenta)
 */
const MS_ATRASO = 2000
const ATRASO_VECES = 3
/**
 * Cada vez que deja de estarlo pierde unos fotogramas en volver a darse cuenta (v0.133.0): si recae antes de MS_RECAE, la
 * calma que se le pide se dobla, hasta MS_CALMA_MAXIMA. Un juego que va justo se queda en el modo que no pierde ninguno
 */
const MS_RECAE = 15_000
const MS_CALMA_MAXIMA = 32_000

/**
 * Retraso que se guarda para recuperarlo, en fotogramas, con un núcleo de tandas de uno con deuda (v0.81.12,
 * GameCube): unos 100 ms. Un parón más largo se salta (el juego va más lento ese rato); lo de dentro se
 * recupera haciendo los fotogramas seguidos, cada uno con su imagen, mientras el coste medio quepa en el paso
 */
export const MAX_DEUDA = 6

/** Una espera más corta que esta la alargaría setTimeout, que tras varios seguidos no baja de 4 ms (v0.81.22) */
const MS_ESPERA_CORTA = 5

/**
 * Las esperas van en milisegundos enteros (setTimeout quita los decimales) y se redondean, así que una tanda cuenta como
 * llegada hasta medio antes (v0.138.0). Sin esto, el hilo despertaba antes de su hora en casi todos los fotogramas, sin nada
 * que hacer, y volvía a esperar: en Safari, otros 4 ms
 */
const MS_ANTES = 0.5

/** Con menos que esto hasta el fotograma siguiente, la imagen se manda detrás de él (v0.199.0) */
const MS_JUSTO = 1

/** Un pulso con más retraso que esto (frente al menor visto) es viejo y se descarta (v0.43.0) */
export const MS_SIN_PULSO = 100

/**
 * Sin pulso en este número de intervalos de pulso, el hilo sigue con su reloj (v0.49.0). Antes esperaba
 * 100 ms y miraba cada 50: entre 100 y 150 ms sin imagen ni sonido (la cola del sonido es de 70 ms) y,
 * al recuperar como mucho 4 fotogramas, el resto se perdía. Con 2,5, un refresco perdido no basta (el
 * siguiente pulso lleva dos fotogramas); dos seguidos, sí.
 */
const PULSOS_DE_ESPERA = 2.5
const MS_ESPERA_MINIMA = 25

/**
 * Fotogramas hechos con el reloj que un pulso puede traer aún (v0.49.0). Si son más, la página no los
 * contó (la pantalla no iba sincronizada o hubo un salto largo) y no se descuentan de los pulsos.
 */
const MAX_DESCONTAR = 3

/**
 * Imágenes mandadas a la página que aún no ha recibido (v0.43.0). Si la página se atasca (al girar el
 * iPhone, por ejemplo), el hilo deja de pintar en lugar de amontonar imágenes en la cola de mensajes:
 * a 60 por segundo, en unos segundos son cientos de megas e iOS cierra la app.
 */
export const MAX_IMAGENES_EN_VUELO = 2

/** Si la página no confirma ninguna imagen en este tiempo, se vuelve a probar con una (v0.43.0) */
const MS_SIN_CONFIRMAR = 1000

/** Hora común a la página y al hilo (cada uno tiene su propio origen de performance.now()) */
export const horaComun = (): number => performance.timeOrigin + performance.now()

/**
 * El sonido del hilo, directo al procesador de audio (`public/procesador-audio.js`): por una memoria compartida
 * (`anilloSonido.ts`, v0.138.0) o, sin ella, con mensajes por el puerto
 */
export class SonidoHilo {
  private readonly ritmo: ControlRitmo
  private readonly remuestreo = new Remuestreador()
  private readonly puerto: MessagePort
  private readonly frecuenciaSalida: number
  private readonly anillo: AnilloSonido | null
  /** Ya va por la memoria compartida */
  private enAnillo = false

  constructor(puerto: MessagePort, frecuenciaSalida: number, objetivo: number, memoria?: SharedArrayBuffer | null) {
    this.puerto = puerto
    this.frecuenciaSalida = frecuenciaSalida
    this.ritmo = new ControlRitmo(frecuenciaSalida, objetivo)
    this.anillo = memoria ? new AnilloSonido(memoria) : null
    // El procesador avisa cada 50 ms de lo que le queda en la cola y de las veces que se ha quedado vacía
    puerto.onmessage = (e) => this.anotar(leerAviso(e.data))
  }

  private readonly anotar = (aviso: AvisoCola): void => {
    this.ritmo.aviso(aviso.lleno, performance.now(), aviso)
    this.cortes += aviso.cortes
    this.sumaCola += aviso.lleno
    this.avisos++
    this.estirado += aviso.estirado
    this.anadido += aviso.anadido
  }

  /** Los avisos que hayan llegado por la memoria compartida. En cada tanda, también sin sonido */
  atender(): void {
    if (!this.anillo || !this.anillo.leerAvisos(this.anotar)) return
    // Lo que queda, contado ahora: el aviso puede ser de hace casi una tanda
    this.ritmo.situar(this.anillo.pendientes, performance.now())
  }

  private cortes = 0
  private sumaCola = 0
  private avisos = 0
  private estirado = 0
  private anadido = 0

  /** Cortes y cola media desde la última vez (v0.49.0), y lo estirado y añadido en ms (v0.73.0) */
  tomarMedida(): { cortes: number; colaMs: number; estiradoMs: number; anadidoMs: number; via: 'memoria' | 'mensajes' } {
    this.atender()
    const ms = (pares: number) => Math.round((pares / this.frecuenciaSalida) * 1000)
    const r = {
      cortes: this.cortes,
      colaMs: this.avisos ? Math.round((this.sumaCola / this.avisos / this.frecuenciaSalida) * 1000) : 0,
      estiradoMs: ms(this.estirado),
      anadidoMs: ms(this.anadido),
      via: this.enAnillo ? ('memoria' as const) : ('mensajes' as const),
    }
    this.cortes = this.sumaCola = this.avisos = this.estirado = this.anadido = 0
    return r
  }

  /** Cola mínima según lo que puede parar el sonido (v0.92.0) */
  ponerMinimo(ms: number): void {
    this.ritmo.minimoMs = ms
  }

  enviar(muestras: Int16Array, frecuencia: number): void {
    if (muestras.length === 0) return
    // El procesador ya tiene la memoria: por el puerto va un último mensaje, detrás de las muestras de antes
    if (!this.enAnillo && this.anillo?.listo) {
      this.puerto.postMessage({ tipo: 'anillo' })
      this.enAnillo = true
    }
    const paso = frecuencia / this.frecuenciaSalida / this.ritmo.siguiente(performance.now())
    const salida = this.remuestreo.procesar(muestras, paso, this.enAnillo)
    if (!salida.length) return
    this.ritmo.enviado(salida.length >> 1)
    if (this.enAnillo) this.anillo!.escribir(salida, this.ritmo.objetivoActual)
    else this.puerto.postMessage({ tipo: 'muestras', muestras: salida, objetivo: this.ritmo.objetivoActual }, [salida.buffer as ArrayBuffer])
  }

  vaciar(): void {
    // Los avisos que quedaran son de lo de antes: leídos después, contarían para lo que empieza ahora
    this.atender()
    this.remuestreo.reiniciar()
    this.ritmo.reiniciar()
    if (this.enAnillo) this.anillo!.vaciar()
    else this.puerto.postMessage({ tipo: 'vaciar' })
  }

  cerrar(): void {
    this.puerto.onmessage = null
    this.puerto.close()
  }
}

const medidaVacia = (): MedidaRitmo => ({ ms: 0, tandas: 0, enBalde: 0, fotogramas: 0, imagenes: 0, trabajo: 0, pintar: 0, enviar: 0, retenidas: 0, enviarRetenidas: 0, maximo: 0, largos: 0, parones: 0, perdidos: 0, pulsos: 0, distintas: 0, repetidas: 0, conSonido: 0, relevos: 0, viejos: 0, cortesSonido: 0, colaMs: 0, estiradoMs: 0, anadidoMs: 0, huecoMax: 0, seguidas: 0, huecoSeguidas: 0, fuera: 0, adelantados: 0, deUno: 0 })

/** Cada cuánto se mide el procesador del iPhone para el modo fresco (v0.134.0): menos de un milisegundo */
const MS_CUENTA = 2000
/** Tomas seguidas de cinco segundos con el ahorro puesto a propósito y el juego trabajando igual, antes de decirlo (v0.166.0) */
const TOMAS_PARA_DECIRLO = 4

export class RitmoPropio {
  private activo = false
  private temporizador: ReturnType<typeof setTimeout> | undefined
  /** Momento de referencia y fotogramas hechos desde él: lo que toca sale de aquí, sin acumular errores */
  private base = 0
  private hechos = 0
  private velocidad = 1
  private limite30 = false
  private ultimaImagen = 0
  private entrada: EntradaRitmo = { mascara: 0, turbo: 0, correr: 0, extra: 0 }
  private sonido: SonidoHilo | null = null
  private medida = medidaVacia()
  /** Tiempo con el bucle en marcha (v0.36.0): las pausas no cuentan en las medidas */
  private msActivos = 0
  private desdeActivo = 0
  /** Último pulso de la pantalla y cuánto más rápido va el juego con él (para el sonido) */
  private ultimoPulso = -Infinity
  private ritmoPulso = 1
  /** Intervalo entre pulsos, de media (v0.49.0): de él sale cuánto se espera antes de seguir con el reloj */
  private intervaloPulso = 1000 / 60
  /** Con pulsos (true) o con el reloj; y fotogramas que el reloj ha hecho desde el último pulso (v0.49.0) */
  private conPulsos = false
  private hechosReloj = 0
  /** Lo que tarda un fotograma, de media reciente (v0.49.0) */
  private coste = 0
  /** Cuándo se han perdido fotogramas con el reloj, en los últimos MS_ATRASO, y si el juego va atrasado (v0.70.0) */
  private perdidasRecientes: number[] = []
  private ultimaPerdida = 0
  /** Cuánto tiene que ir sin perder ninguno para dejar de estar atrasado, y cuándo dejó de estarlo la última vez (v0.133.0) */
  private calma = MS_ATRASO
  private finAtraso = -Infinity
  private atrasado = false
  /** Modo fresco (v0.134.0): lo que mide y decide, cuándo toca la siguiente medida y lo de la toma en curso */
  private termometro: Termometro | null = null
  private readonly fresco = new ModoFresco()
  private frescoAuto = false
  /** Tomas seguidas con el ahorro por calor puesto sin que el núcleo deje de dibujar ninguna imagen (v0.155.0) */
  private sinServir = 0
  private proximaMedida = 0
  private toma = { desde: 0, reloj: Infinity, hechos: 0, hilos: [] as number[] }
  /** Para el registro: trabajo de todos los hilos y la cuenta más corta desde la última medida */
  private trabajos = { hilos: [] as number[], reloj: Infinity, relojes: 0, anchos: 0, medidas: 0 }
  private trabajoTotal = 0
  /**
   * Siguiente tanda sin esperar (v0.70.0; sin pasar por la página desde la v0.81.22, `seguir.ts`): con tandas de
   * un fotograma, los 4 ms que espera al menos setTimeout se notaban en cada uno
   */
  private readonly seguir: Seguir | null
  private tickPendiente = false
  /** La tanda siguiente se ha pedido sin esperar: el hueco hasta ella es tiempo perdido (v0.81.22) */
  private seguida = false
  /** Imágenes mandadas que la página aún no ha confirmado, y cuándo se mandó la última (v0.43.0) */
  private enVuelo = 0
  private ultimaEnviada = 0
  /** El menor retraso visto de un pulso, de la página al hilo (v0.43.0) */
  private menorRetraso = Infinity
  /** La imagen del núcleo ha cambiado desde la última que se mandó (v0.43.3) */
  private cambioPendiente = true
  /** Imagen que ha llegado aparte con dos sin confirmar (v0.81.14): sale cuando la página confirma una */
  private pendienteAparte: Imagenes | null = null
  /**
   * Retraso del mando a la imagen (v0.81.14): la hora de los últimos botones recibidos, la de los que ya ha
   * usado un fotograma y si aún no ha salido ninguna imagen hecha con ellos
   */
  private horaEntrada = 0
  private horaUsada = 0
  private horaSinImagen = false

  private readonly motor: Motor
  private fps: number
  private frecuencia: number
  private readonly emitir: (e: EventoRitmo, transferir: Transferable[]) => void

  constructor(motor: Motor, fps: number, frecuencia: number, emitir: (e: EventoRitmo, transferir: Transferable[]) => void) {
    this.motor = motor
    this.fps = fps > 0 ? fps : 60
    this.frecuencia = frecuencia
    this.emitir = emitir
    this.seguir = crearSeguir(() => {
      if (!this.tickPendiente) return
      this.tickPendiente = false
      this.tick()
    })
  }

  arrancar(entrada: EntradaRitmo, velocidad: number, limite30: boolean): void {
    this.entrada = entrada
    this.velocidad = velocidad
    this.ponerLimite30(limite30)
    this.reiniciarReloj()
    this.deriva.quitar()
    this.sonido?.vaciar()
    if (this.activo) return
    this.turno++
    this.vistas?.nuevas()
    this.enVuelo = 0
    this.menorRetraso = Infinity
    this.activo = true
    this.desdeActivo = performance.now()
    this.tick()
  }

  parar(): void {
    this.soltarRetenida()
    this.turno++
    this.finTanda = 0
    this.seguida = false
    this.pendienteAparte?.imagen.close()
    this.pendienteAparte = null
    this.tickPendiente = false
    if (this.activo) this.msActivos += performance.now() - this.desdeActivo
    this.activo = false
    this.ultimoPulso = -Infinity
    this.conPulsos = false
    this.hechosReloj = 0
    clearTimeout(this.temporizador)
    this.sonido?.vaciar()
  }

  ponerEntrada(entrada: EntradaRitmo): void {
    this.entrada = entrada
    if (entrada.hora) this.horaEntrada = entrada.hora
  }

  ponerVelocidad(v: number): void {
    this.velocidad = v
    // Lo hecho a otra velocidad no se descuenta de los pulsos que vengan (v0.82.1)
    this.hechosReloj = 0
    this.reiniciarReloj()
    this.sonido?.vaciar()
  }

  ponerLimite30(activo: boolean): void {
    this.pedido30 = activo
    this.aplicarLimite30()
  }

  /** «Ahorrar batería» pedido por la página; aparte, el que se pone solo por el calor */
  private pedido30 = false
  private pedidoSinServir = 0

  private aplicarLimite30(): void {
    const activo = this.pedido30 || (this.frescoAuto && this.fresco.activo)
    this.limite30 = activo
    this.motor.ponerAhorro(activo)
  }

  /**
   * Modo fresco (v0.134.0): `auto`, que la app baje sola a la mitad de imágenes con el iPhone caliente. `mejor`, lo menos que ha
   * tardado la cuenta del termómetro en este iPhone, de otras partidas
   */
  ponerFresco(auto: boolean, mejor: number): void {
    this.termometro ??= new Termometro()
    if (mejor > 0 && (!this.fresco.mejor || mejor < this.fresco.mejor)) this.fresco.mejor = mejor
    if (auto === this.frescoAuto) return
    this.frescoAuto = auto
    this.fresco.soltar()
    this.aplicarLimite30()
  }

  /** Lo que ha trabajado cada hilo desde que se abrió el juego, en ms: el de aquí y los del núcleo que lo sepa */
  private hilosAhora(): number[] {
    return this.motor.trabajos?.() ?? [this.trabajoTotal]
  }

  /** Tras cada tanda: la cuenta del termómetro cada dos segundos y, cada cinco, si hay que bajar o subir */
  private mirarFresco(ahora: number): void {
    // Desde la primera tanda, para que la primera medida ya lleve la cifra
    if (!this.trabajos.hilos.length) this.trabajos.hilos = this.hilosAhora()
    if (!this.termometro || ahora < this.proximaMedida) return
    this.proximaMedida = ahora + MS_CUENTA
    const reloj = this.termometro.medir()
    if (reloj > 0) {
      this.toma.reloj = Math.min(this.toma.reloj, reloj)
      this.trabajos.reloj = Math.min(this.trabajos.reloj, reloj)
      this.trabajos.relojes += reloj
      this.trabajos.anchos += this.termometro.medirAncho(reloj)
      this.trabajos.medidas++
    }
    const t = this.toma
    const ms = ahora - t.desde
    if (ms < MS_TOMA) return
    const hilos = this.hilosAhora()
    // La primera, o tras una pausa o un avance rápido, solo sirve de referencia
    if (t.desde && ms < 2 * MS_TOMA && this.velocidad === 1 && t.hilos.length === hilos.length) {
      const ocupacion = Math.max(...hilos.map((v, i) => (v - t.hilos[i]) / ms))
      const antes = this.fresco.activo
      const mejor = this.fresco.mejor
      let activo = this.fresco.toma({ reloj: Number.isFinite(t.reloj) ? t.reloj : 0, ocupacion, velocidad: ((this.totalHechos - t.hechos) / this.fps) * (1000 / ms) })
      // (v0.155.0) Si lleva puesto dos tomas seguidas y el núcleo sigue dibujando todas las imágenes, no sirve: fuera
      let sinEfecto = false
      if (activo && antes && this.frescoAuto && !this.pedido30) {
        const sirve = this.motor.ahorroSirve?.()
        this.sinServir = sirve === false ? this.sinServir + 1 : 0
        if (this.sinServir >= 2) {
          this.fresco.sinEfecto()
          this.sinServir = 0
          activo = false
          sinEfecto = true
        }
      } else if (!activo) this.sinServir = 0
      // (v0.166.0) Puesto a propósito no se quita, pero se dice, una vez
      if (this.pedido30 && this.pedidoSinServir < TOMAS_PARA_DECIRLO) {
        this.pedidoSinServir = this.motor.ahorroSirve?.() === false ? this.pedidoSinServir + 1 : 0
        if (this.pedidoSinServir === TOMAS_PARA_DECIRLO) this.emitir({ evento: 'ahorroNoSirve' }, [])
      }
      if ((activo !== antes && this.frescoAuto) || this.fresco.mejor !== mejor) {
        this.aplicarLimite30()
        this.emitir({ evento: 'fresco', activo: activo && this.frescoAuto, calor: this.fresco.calor(t.reloj), mejor: this.fresco.mejor, ...(sinEfecto ? { sinEfecto } : {}) }, [])
      }
    }
    this.toma = { desde: ahora, reloj: Infinity, hechos: this.totalHechos, hilos }
  }

  /**
   * La cifra para comparar versiones (v0.134.0): ms de trabajo del iPhone por cada segundo de juego, sumando los hilos, y los
   * mismos con el procesador del iPhone en su mejor momento (`trabajoFrio`), que no dependen de lo caliente que esté. Desde la
   * v0.144.0, también en ciclos (`mCiclosSeg`): el iPhone baja la velocidad cuando le sobra, y entonces los milisegundos suben
   * aunque el trabajo sea el mismo
   */
  private medidaTrabajo(ms: number): Pick<MedidaRitmo, 'trabajoSeg' | 'trabajoFrio' | 'calor' | 'ghz' | 'ancho' | 'mCiclosSeg'> {
    const hilos = this.hilosAhora()
    const antes = this.trabajos
    this.trabajos = { hilos, reloj: Infinity, relojes: 0, anchos: 0, medidas: 0 }
    if (antes.hilos.length !== hilos.length || ms < 1000) return {}
    const seg = hilos.reduce((s, v, i) => s + Math.max(0, v - antes.hilos[i]), 0) / (ms / 1000)
    const calor = this.fresco.calor(Number.isFinite(antes.reloj) ? antes.reloj : 0)
    if (!antes.medidas) return { trabajoSeg: Math.round(seg) }
    const ghz = ghzDe(antes.relojes / antes.medidas)
    return {
      trabajoSeg: Math.round(seg),
      trabajoFrio: Math.round(seg / calor),
      calor: Math.round(calor * 100) / 100,
      ghz: Math.round(ghz * 100) / 100,
      ancho: Math.round((antes.anchos / antes.medidas) * 10) / 10,
      mCiclosSeg: Math.round(seg * ghz),
    }
  }

  /**
   * Lo que tiene que pasar entre dos imágenes ahorrando batería. A velocidad normal, bastante menos de 33 ms (v0.122.0): el
   * juego ya puede ir a 30, y con unos milisegundos de adelanto se perdía una imagen entera
   */
  private get msEntreImagenes(): number {
    return this.velocidad > 1 ? 1000 / 30 - 3 : 25
  }

  ponerSonido(sonido: SonidoHilo): void {
    this.sonido?.cerrar()
    this.sonido = sonido
  }

  /** La página ha recibido una imagen (v0.43.0). Con la memoria compartida solo avisa si hay otra esperando (v0.138.0) */
  imagenVista(): void {
    if (this.vistas) this.contarVistas()
    else if (this.enVuelo > 0) this.enVuelo--
    this.soltarPendiente()
  }

  /** Memoria en la que la página cuenta las imágenes que recibe (v0.138.0, `imagenesVistas.ts`): una vuelta menos por imagen */
  ponerVistas(memoria: SharedArrayBuffer): void {
    this.vistas = new VistasHilo(memoria)
  }

  private vistas: VistasHilo | null = null

  private contarVistas(): void {
    if (this.vistas) this.enVuelo = Math.max(0, this.enVuelo - this.vistas.nuevas())
  }

  /**
   * La imagen que se quedó pendiente, si ya se puede mandar. Se mira también en cada fotograma (v0.122.0): ahorrando batería, la
   * última antes de una pantalla quieta no salía nunca, porque nada más la pedía
   */
  private soltarPendiente(): void {
    const p = this.pendienteAparte
    if (!p || !this.activo) return
    this.contarVistas()
    if (this.enVuelo >= MAX_IMAGENES_EN_VUELO) return
    if (this.limite30 && performance.now() - this.ultimaImagen < this.msEntreImagenes) return
    this.pendienteAparte = null
    this.mandar(p)
  }

  /**
   * Imagen que llega aparte (v0.81.14, GameCube con dos hilos): la manda el hilo de dibujo del núcleo en cuanto
   * la presenta, sin esperar al final de la tanda. Con dos sin confirmar (o, ahorrando batería, antes de su
   * hora) se queda la última pendiente. false si el ritmo no corre: se la queda el motor
   */
  imagenAparte(imagenes: Imagenes): boolean {
    if (!this.activo) return false
    const ahora = performance.now()
    this.contarVistas()
    if (this.enVuelo >= MAX_IMAGENES_EN_VUELO && ahora - this.ultimaEnviada > MS_SIN_CONFIRMAR) this.enVuelo = MAX_IMAGENES_EN_VUELO - 1
    if (this.enVuelo >= MAX_IMAGENES_EN_VUELO || (this.limite30 && ahora - this.ultimaImagen < this.msEntreImagenes)) {
      this.pendienteAparte?.imagen.close()
      this.pendienteAparte = imagenes
      this.cambioPendiente = true
      // Si la página ha recibido una justo ahora, no va a avisar: se vuelve a mirar
      this.vistas?.pedirAviso()
      this.soltarPendiente()
      return true
    }
    // La que estuviera pendiente es más vieja que esta (v0.122.0): salía después, y la imagen iba hacia atrás
    this.pendienteAparte?.imagen.close()
    this.pendienteAparte = null
    // Como en la N64: una imagen de WebGL se da por cambiada (no se lee para compararla)
    this.cambioPendiente = true
    this.mandar(imagenes)
    return true
  }

  /**
   * Pulso de la pantalla (v0.41.0): `n` fotogramas, ya multiplicados por la velocidad, y lo rápido que
   * va el juego así frente a la consola (`ritmoReal`, por ejemplo 60 / 59,73), para el sonido.
   * `hora` (`horaComun`, v0.43.0): cuándo lo mandó la página. Si el hilo iba atrasado y los pulsos se
   * han amontonado en la cola, los viejos se descartan (el juego se frena un poco) y manda el reloj; si
   * no, se harían todos seguidos, con los botones y la pausa llegando cada vez más tarde.
   */
  pulso(n: number, ritmoReal: number, hora?: number): void {
    if (!this.activo) return
    if (hora !== undefined) {
      // Retraso del pulso frente al menor visto: así no importa si los relojes de la página y del hilo
      // no coinciden del todo. Los descartados no se cuentan aquí: si faltan, los pone el reloj
      const retraso = horaComun() - hora
      if (retraso < this.menorRetraso) this.menorRetraso = retraso
      if (retraso - this.menorRetraso > MS_SIN_PULSO) {
        this.medida.viejos++
        return
      }
    }
    const ahora = performance.now()
    const desde = ahora - this.ultimoPulso
    if (desde > 4 && desde < MS_SIN_PULSO) this.intervaloPulso += (desde - this.intervaloPulso) * 0.1
    this.ultimoPulso = ahora
    this.ritmoPulso = ritmoReal > 0 ? ritmoReal : 1
    // Lo que el reloj ya ha hecho mientras este pulso no llegaba no se repite (v0.49.0)
    let pendiente = n
    if (this.hechosReloj > 0) {
      const descontar = Math.min(pendiente, this.hechosReloj)
      pendiente -= descontar
      this.hechosReloj -= descontar
      if (this.hechosReloj > MAX_DESCONTAR * vecesDe(this.velocidad)) this.hechosReloj = 0
    }
    // El reloj espera al siguiente pulso; si no llega a tiempo, sigue él desde aquí
    this.conPulsos = true
    this.tickPendiente = false
    clearTimeout(this.temporizador)
    this.temporizador = setTimeout(this.tick, this.espera())
    const maximo = this.maxSeguidos()
    if (pendiente > maximo) this.medida.perdidos += pendiente - maximo
    const toca = Math.min(pendiente, maximo)
    if (toca <= 0) return
    try {
      this.hacer(toca, 1000 / this.fps, true)
    } catch (e) {
      this.activo = false
      clearTimeout(this.temporizador)
      this.emitir({ evento: 'fallo', mensaje: (e as Error)?.message ?? String(e) }, [])
    }
  }

  /** Cuánto se espera un pulso antes de seguir con el reloj (v0.49.0) */
  private espera(): number {
    return Math.min(MS_SIN_PULSO, Math.max(MS_ESPERA_MINIMA, this.intervaloPulso * PULSOS_DE_ESPERA))
  }

  /** Fotogramas seguidos que se pueden hacer para recuperar (v0.49.0) */
  private maxSeguidos(): number {
    if (this.velocidad > 1 || !(this.coste > 0)) return MAX_SEGUIDOS * vecesDe(this.velocidad)
    return Math.max(MAX_SEGUIDOS, Math.min(MAX_RECUPERAR, Math.floor(MS_RECUPERAR / this.coste)))
  }

  /** Tras cargar un estado o reiniciar: el sonido de antes ya no vale y el reloj empieza de nuevo. */
  vaciarSonido(): void {
    this.reiniciarReloj()
    this.sonido?.vaciar()
  }

  /** Lo medido desde la última vez, y empieza otra medida. */
  tomarMedida(): MedidaRitmo {
    const ahora = performance.now()
    const ms = this.msActivos + (this.activo ? ahora - this.desdeActivo : 0)
    const sonido = this.sonido?.tomarMedida()
    const m = {
      ...this.medida,
      ms,
      cortesSonido: sonido?.cortes ?? 0,
      colaMs: sonido?.colaMs ?? 0,
      viaSonido: sonido?.via,
      estiradoMs: sonido?.estiradoMs ?? 0,
      anadidoMs: sonido?.anadidoMs ?? 0,
      via: this.seguir?.via ?? 'temporizador',
      ...this.medidaTrabajo(ms),
      ...this.paronesVistos.tomar(),
      tele: this.motor.medidaAdelanto?.(),
      nucleo: this.motor.medidaNucleo?.(),
    }
    this.medida = medidaVacia()
    this.msActivos = 0
    this.desdeActivo = ahora
    return m
  }

  cerrar(): void {
    this.parar()
    this.sonido?.cerrar()
    this.sonido = null
    this.seguir?.cerrar()
  }

  private reiniciarReloj(): void {
    this.base = performance.now()
    this.hechos = 0
  }

  /** Lo que se corre el reloj para que las imágenes lleguen justo antes de cada refresco (v0.174.0, `fasePantalla.ts`) */
  private readonly deriva = new DerivaReloj()

  ponerFase(c: CorreccionFase): void {
    this.deriva.poner(c)
  }

  /**
   * Tanda en marcha de un núcleo asíncrono (v0.94.0, PS Vita): hasta que acaba no empieza otra. `turno` cambia al
   * parar o arrancar, para que una tanda de antes no siga el bucle de ahora
   */
  private enMarcha = false
  private turno = 0

  private readonly tick = (): void => {
    if (!this.activo || this.enMarcha) return
    const paso = 1000 / this.fps
    const ahora = performance.now()
    // La pantalla marca el ritmo: el reloj solo vigila. Si deja de marcarlo, sigue desde el último pulso
    const espera = this.espera()
    if (ahora - this.ultimoPulso < espera) {
      this.temporizador = setTimeout(this.tick, Math.ceil(this.ultimoPulso + espera - ahora))
      return
    }
    if (this.conPulsos) {
      this.conPulsos = false
      this.base = this.ultimoPulso
      this.hechos = 0
      this.hechosReloj = 0
      this.medida.relevos++
    }
    let toca = Math.floor(((ahora + MS_ANTES - this.base) * this.velocidad) / paso) - this.hechos
    // GameCube (v0.81.12): siempre un fotograma por tanda; el retraso se guarda (hasta MAX_DEUDA) y la
    // siguiente tanda va sin esperar hasta recuperarlo. También con avance rápido (v0.81.15): antes hacía
    // tandas de hasta 8 campos con una imagen, y el juego apenas corría más y se veía a saltos; así va tan
    // rápido como pueda, campo a campo (lo que no llega se salta sin contarlo como perdido)
    const conDeuda = this.motor.unoConDeuda === true
    const unoPorTanda = conDeuda || this.unoPorTanda(ahora)
    const maximo = unoPorTanda ? 1 : this.maxSeguidos()
    let atrasada = false
    if (conDeuda) {
      const maxDeuda = MAX_DEUDA * vecesDe(this.velocidad)
      if (toca > maxDeuda) {
        if (this.velocidad <= 1) this.medida.perdidos += toca - maxDeuda
        this.hechos += toca - maxDeuda
        toca = maxDeuda
      }
      atrasada = toca > 1
      if (toca > 1) toca = 1
    } else if (toca > maximo) {
      // El motor no llega: se salta ese tiempo (el juego va más lento) en lugar de ir a trompicones
      this.medida.perdidos += toca - maximo
      if (this.velocidad === 1) this.perdidasRecientes.push(ahora)
      this.hechos += toca - maximo
      toca = maximo
    }
    if (toca > 0) {
      // Lo que haga el reloj tras un pulso puede venir también en el siguiente: se descuenta
      if (this.ultimoPulso > -Infinity) this.hechosReloj += toca
      if (this.motor.asincrono) {
        void this.hacerAsync(toca, paso, conDeuda ? atrasada : unoPorTanda)
        return
      }
      try {
        this.hacer(toca, paso, false, unoPorTanda && this.motor.puedeAdelantar, conDeuda ? atrasada : unoPorTanda)
      } catch (e) {
        this.activo = false
        this.emitir({ evento: 'fallo', mensaje: (e as Error)?.message ?? String(e) }, [])
        return
      }
    } else {
      this.soltarRetenida()
      this.medida.enBalde++
    }
    this.programar(paso, unoPorTanda)
  }

  /** Deja pedida la tanda siguiente para su hora (redondeada, MS_ANTES) */
  private programar(paso: number, unoPorTanda: boolean): void {
    const siguiente = this.base + ((this.hechos + 1) * paso) / this.velocidad
    const falta = siguiente - performance.now()
    this.seguida = falta <= 0 && unoPorTanda
    this.vistas?.ponerProxima(performance.timeOrigin + siguiente)
    // Con tandas de uno, también las esperas cortas: setTimeout las alarga a 4 ms si viene de otro (v0.81.22)
    if (unoPorTanda && this.seguir && falta < MS_ESPERA_CORTA) {
      this.tickPendiente = true
      this.seguir.pedir(Math.max(0, falta))
    } else this.temporizador = setTimeout(this.tick, Math.max(0, Math.round(falta)))
  }

  /**
   * Tandas de un fotograma con el núcleo adelantando el siguiente (v0.70.0): solo a velocidad normal, con
   * el reloj del hilo, si el núcleo lo admite y el juego va atrasado
   */
  private unoPorTanda(ahora: number): boolean {
    if (this.velocidad !== 1 || !(this.motor.puedeAdelantar || this.motor.unoSiAtrasado)) return false
    const p = this.perdidasRecientes
    if (p.length) this.ultimaPerdida = p[p.length - 1]
    while (p.length && ahora - p[0] > MS_ATRASO) p.shift()
    if (!this.atrasado && p.length >= ATRASO_VECES) {
      this.atrasado = true
      this.calma = ahora - this.finAtraso < MS_RECAE ? Math.min(this.calma * 2, MS_CALMA_MAXIMA) : MS_ATRASO
    } else if (this.atrasado && ahora - this.ultimaPerdida > this.calma) {
      this.atrasado = false
      this.finAtraso = ahora
    }
    return this.atrasado
  }

  /** Cuándo acabó la última tanda (v0.51.1) */
  private finTanda = 0

  private hacer(n: number, paso: number, porPulso: boolean, adelantar = false, deUno = false): void {
    const inicio = performance.now()
    if (this.finTanda && inicio - this.finTanda > this.medida.huecoMax) this.medida.huecoMax = inicio - this.finTanda
    if (this.finTanda && this.seguida) {
      this.medida.seguidas++
      this.medida.huecoSeguidas += inicio - this.finTanda
    }
    this.seguida = false
    if (adelantar) this.medida.adelantados += n
    if (deUno) this.medida.deUno += n
    try {
      this.hacerTanda(n, paso, porPulso, adelantar)
    } finally {
      this.finTanda = performance.now()
    }
  }

  /** Una tanda de un núcleo asíncrono, y la siguiente al acabar */
  private async hacerAsync(n: number, paso: number, deUno: boolean): Promise<void> {
    const turno = this.turno
    this.enMarcha = true
    if (this.finTanda) {
      const hueco = performance.now() - this.finTanda
      if (hueco > this.medida.huecoMax) this.medida.huecoMax = hueco
      if (this.seguida) {
        this.medida.seguidas++
        this.medida.huecoSeguidas += hueco
      }
    }
    this.seguida = false
    if (deUno) this.medida.deUno += n
    try {
      const peticion = this.preparar(n, false, false)
      const r = await this.motor.fotogramasAsync(peticion)
      this.enMarcha = false
      if (!this.activo) {
        r.imagenes?.imagen.close()
        return
      }
      this.repartir(r, n, paso, false)
      this.finTanda = performance.now()
      if (turno === this.turno) this.programar(1000 / this.fps, this.motor.unoConDeuda === true)
      else this.tick()
    } catch (e) {
      this.enMarcha = false
      this.activo = false
      this.emitir({ evento: 'fallo', mensaje: (e as Error)?.message ?? String(e) }, [])
    }
  }

  private hacerTanda(n: number, paso: number, porPulso: boolean, adelantar: boolean): void {
    this.repartir(this.motor.fotogramas(this.preparar(n, porPulso, adelantar)), n, paso, porPulso)
  }

  /** Lo que se le pide al motor para la tanda que empieza ahora */
  private preparar(n: number, porPulso: boolean, adelantar: boolean): PeticionFotogramas {
    // Ahorrar batería: si aún no toca imagen, no se pinta ni se saca del lienzo (v0.36.0). Tampoco si la
    // página no ha recibido las anteriores (v0.43.0); si en un segundo no confirma ninguna, se prueba otra
    const ahora = performance.now()
    this.inicioTanda = ahora
    this.contarVistas()
    if (this.enVuelo >= MAX_IMAGENES_EN_VUELO && ahora - this.ultimaEnviada > MS_SIN_CONFIRMAR) this.enVuelo = MAX_IMAGENES_EN_VUELO - 1
    // Al pulso, la página ya junta los fotogramas cada unos 33 ms con el ahorro: aquí no se vuelve a
    // mirar el tiempo, que con unos milisegundos de retraso del mensaje se saltaba una imagen (v0.43.0)
    // Se cuenta desde el principio de la tanda de la imagen anterior: desde su final, con avance rápido en GameCube la
    // siguiente siempre salía sin imagen (v0.81.15) y, ahorrando batería, un juego a 60 cuyo fotograma tarda más de 8 ms
    // pasaba a enseñar una de cada tres (v0.138.0)
    const desde = this.inicioTandaImagen
    const quiereImagen = this.enVuelo < MAX_IMAGENES_EN_VUELO && (!this.limite30 || porPulso || ahora - desde >= this.msEntreImagenes)
    // Con avance rápido, sin sonido (v0.46.0): acelerado no ayuda y procesarlo calienta el iPhone
    const sinSonido = sinSonidoA(this.velocidad)
    if (this.horaEntrada && this.horaEntrada !== this.horaUsada) {
      this.horaUsada = this.horaEntrada
      this.horaSinImagen = true
    }
    return { n, ...this.entrada, sinImagen: !quiereImagen, sinSonido, adelantar, sinAdelanto: this.velocidad !== 1 }
  }

  /** Cuándo empezó la tanda en marcha */
  private inicioTanda = 0

  /** Manda el sonido y la imagen de una tanda y apunta sus medidas */
  private repartir(r: ResultadoFotogramas, n: number, paso: number, porPulso: boolean): void {
    const sinSonido = sinSonidoA(this.velocidad)
    this.hechos += n
    this.totalHechos += n
    if (!porPulso && this.velocidad === 1) for (let i = 0; i < n; i++) this.base += this.deriva.campo(paso)
    if (r.hechos > 0 && !sinSonido) {
      const c = r.msTrabajo / r.hechos
      this.coste = this.coste ? this.coste * 0.9 + c * 0.1 : c
    }
    if (r.tiempos) {
      const fps = r.tiempos.fps > 0 ? r.tiempos.fps : this.fps
      // Con otro ritmo de la consola, el reloj empieza de nuevo: si no, lo que toca saldría mal (v0.36.0)
      const cambia = fps !== this.fps || (r.tiempos.frecuencia || this.frecuencia) !== this.frecuencia
      if (fps !== this.fps) this.reiniciarReloj()
      this.fps = fps
      this.frecuencia = r.tiempos.frecuencia || this.frecuencia
      if (cambia) this.emitir({ evento: 'tiempos', fps: this.fps, frecuencia: this.frecuencia }, [])
    }
    if (r.adelantoLento) this.emitir({ evento: 'adelantoLento' }, [])
    if (r.avisoDibujo && r.avisoDibujo !== this.avisadoDibujo) {
      this.avisadoDibujo = r.avisoDibujo
      this.emitir({ evento: 'avisoDibujo', que: r.avisoDibujo }, [])
    }
    // Lo que tarda en rehacerse la imagen adelantada, más un fotograma y algo de margen (v0.92.0)
    const parada = this.motor.msCorregir?.() ?? 0
    this.sonido?.atender()
    this.sonido?.ponerMinimo(parada ? parada + 1000 / this.fps + 20 : 0)
    if (!sinSonido) this.sonido?.enviar(r.audio, this.frecuencia * this.velocidad * (porPulso ? this.ritmoPulso : 1))
    const m = this.medida
    m.tandas++
    if (porPulso) m.pulsos++
    if (r.repetida) {
      m.repetidas++
      // El botón no ha cambiado nada de lo que se ve: no hay retraso que medir
      if (!r.imagenes) {
        this.tomarHora()
        // Con el ahorro, la siguiente a su hora, como si esta se hubiera mandado
        this.inicioTandaImagen = this.inicioTanda
      }
    }
    if (r.distinta) {
      m.distintas++
      this.cambioPendiente = true
    }
    if (r.conSonido) m.conSonido++
    m.fotogramas += n
    m.trabajo += r.msTrabajo
    this.trabajoTotal += r.msTrabajo
    m.pintar += r.msPintar
    m.fuera -= r.msTrabajo
    if (r.msTrabajo > m.maximo) m.maximo = r.msTrabajo
    if (r.msTrabajo > paso * 0.8) m.largos++
    if (r.msTrabajo > MS_PARON) m.parones++
    const antes = performance.now()
    this.soltarRetenida()
    if (r.imagenes) {
      this.inicioTandaImagen = this.inicioTanda
      const entradaHora = this.tomarHora()
      if (!porPulso && this.motor.imagenRetenible === true && this.base + ((this.hechos + 1) * paso) / this.velocidad - antes < MS_JUSTO) this.retener(r.imagenes, entradaHora)
      else this.mandar(r.imagenes, entradaHora)
    }
    this.soltarPendiente()
    const fin = performance.now()
    this.paronesVistos.apuntar(fin, fin - this.inicioTanda, () => ({ juego: r.msTrabajo - r.msPintar, pintar: r.msPintar, enviar: fin - antes, causas: { ...(n > 1 ? { fotogramas: n } : {}), ...r.causas } }))
    m.fuera += fin - this.inicioTanda
    this.mirarFresco(fin)
  }

  private avisadoDibujo = ''

  /** Cuándo empezó la tanda que dio la última imagen (v0.81.15) */
  private inicioTandaImagen = 0

  /** Fotogramas del juego hechos desde que se abrió (v0.81.18): van con cada imagen, para el contador */
  private totalHechos = 0

  private readonly paronesVistos = new Parones()

  /**
   * Con el juego justo de tiempo, la imagen se manda detrás del fotograma siguiente (v0.199.0). En Safari, mandarla a la página
   * espera a que la tarjeta gráfica la haya terminado: unos 5 ms por imagen en Super Smash Bros. y en Super Mario 3D Land, con el
   * juego parado mientras tanto. Así la tarjeta dibuja a la vez que el procesador hace el fotograma siguiente
   */
  private retenida: { imagenes: Imagenes; cambio: boolean; entradaHora?: number; juego: number } | null = null

  private retener(imagenes: Imagenes, entradaHora: number | undefined): void {
    this.retenida = { imagenes, cambio: this.cambioPendiente, entradaHora, juego: this.totalHechos }
    this.cambioPendiente = false
  }

  private soltarRetenida(): void {
    const r = this.retenida
    if (!r) return
    this.retenida = null
    this.medida.retenidas++
    this.medida.enviarRetenidas += this.enviarImagen(r.imagenes, r.cambio, r.entradaHora, r.juego)
  }

  /** La hora del botón que ya se nota en esta imagen, si es la primera (v0.81.14) */
  private tomarHora(): number | undefined {
    const hora = this.horaSinImagen ? this.horaUsada : undefined
    this.horaSinImagen = false
    return hora
  }

  private mandar(imagenes: Imagenes, entradaHora = this.tomarHora()): void {
    const cambio = this.cambioPendiente
    this.cambioPendiente = false
    this.medida.enviar += this.enviarImagen(imagenes, cambio, entradaHora, this.totalHechos)
  }

  /** Devuelve lo que ha tardado */
  private enviarImagen(imagenes: Imagenes, cambio: boolean, entradaHora: number | undefined, juego: number): number {
    this.ultimaImagen = performance.now()
    this.ultimaEnviada = this.ultimaImagen
    this.enVuelo++
    this.medida.imagenes++
    const transferir: Transferable[] = [imagenes.imagen]
    if (imagenes.mini) transferir.push(imagenes.mini)
    const antes = performance.now()
    this.emitir({ evento: 'imagen', imagenes, cambio, entradaHora, juego }, transferir)
    return performance.now() - antes
  }
}
