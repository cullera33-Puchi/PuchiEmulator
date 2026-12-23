/**
 * Adelantar la imagen (v0.83.0, para jugar en la tele): AirPlay y la propia tele tardan en enseñar lo que
 * manda el iPhone, y ese retraso no se puede quitar desde la app. Lo que sí se puede es enseñar ahora la
 * imagen de dentro de unos fotogramas: cuando llega a la tele, coincide con lo que se está tocando.
 *
 * Va con un segundo núcleo, el espejo, que siempre lleva `fotogramas` de ventaja al de verdad suponiendo que
 * los botones no cambian. Mientras aciertan, cada fotograma del juego cuesta uno más en el espejo. Cuando
 * cambia un botón, lo adelantado no vale: el espejo copia el estado del núcleo de verdad y vuelve a hacer esos
 * fotogramas con los botones nuevos. El núcleo de verdad no carga nunca un estado por esto, así que la
 * partida, los estados y la partida guardada son los de siempre; del espejo solo salen la imagen y el sonido.
 *
 * La PlayStation va con una sola consola (v0.99.1, `AdelantoUnico`): mover dos calentaba el iPhone. Es la misma
 * consola la que va por delante, con fotos para volver al momento de verdad.
 */
import type { Nucleo, NucleoMotor } from './nucleo'

/** Lo que usa el adelanto de un núcleo */
export type NucleoEspejo = Pick<
  NucleoMotor,
  'botones' | 'palanca' | 'palancaDerecha' | 'fotograma' | 'video' | 'audio' | 'guardarEstado' | 'cargarEstado' | 'opcion' | 'ponerMando' | 'ponerTrucos' | 'descargar'
> &
  // Neo Geo (v0.92.0)
  Partial<Pick<Nucleo, 'saltarImagen' | 'completarCopia'>>

/** Las dos palancas (PlayStation con DualShock, v0.92.0): x e y de la izquierda y de la derecha, de -1 a 1 */
export type Palancas = readonly [number, number, number, number]

/** Fotogramas de ventaja como mucho: unos 250 ms a 60 por segundo */
export const MAX_ADELANTO = 15

/** Cada cuántos fotogramas se comprueba que el espejo acertó de verdad */
const COMPROBAR_CADA = 60

/** Pares de muestras en los que se disimula el salto del sonido al corregir (unos 2 ms) */
const PARES_EMPALME = 96

/**
 * Lo que puede tardar una corrección, en fotogramas de la consola (v0.92.0): al tocar un botón se rehacen de
 * golpe todos los adelantados. En PlayStation, con el iPhone a unos 4 ms por fotograma, son unos 30 ms con
 * seis. Si pasa de aquí, se adelanta algo menos: un parón más largo con cada botón se nota más que el retraso
 */
const TOPE_CORRECCION = 2.5
/** Pasos entre un cambio del tope y el siguiente, y los que no cuentan al empezar (el código, sin compilar del todo) */
const PASOS_AJUSTE = 120

/**
 * Las palancas cambian un poco en cada fotograma mientras se mueven (v0.92.0), y corregir cada vez no cabe. Se
 * corrige al empezar a moverla y cuando se queda quieta; si no para, cada tantos fotogramas. Entre medias, lo
 * que se añade ya lleva la palanca nueva: se ve con el retraso de siempre, no mal
 */
const PASOS_ENTRE_PALANCAS = 12
const PASOS_QUIETA = 2

/** Lo que se tiene que mover una palanca para que cuente: por debajo es el temblor del mando */
const MINIMO_PALANCA = 0.04

/**
 * Los dos núcleos tienen que caber en cada fotograma (v0.92.0). Si de media pasan de esta parte de lo que
 * dura, durante estos fotogramas seguidos (unos 4 s), el juego iría lento: la app deja de adelantar y lo dice
 */
const PARTE_MAXIMA = 0.9
const PASOS_LENTOS = 240

/** Una palanca sin su temblor (v0.92.0): la de antes si casi no se ha movido. El centro y los topes, siempre exactos */
export function palancaEstable(antes: readonly [number, number], ahora: readonly [number, number]): [number, number] {
  const eje = (a: number, b: number) => (Math.abs(b - a) < MINIMO_PALANCA && b !== 0 && Math.abs(b) !== 1 ? a : b)
  return [eje(antes[0], ahora[0]), eje(antes[1], ahora[1])]
}

/** Los fotogramas que hay que adelantar para `ms`, según el ritmo de la consola */
export function fotogramasDeAdelanto(ms: number, msFotograma: number): number {
  if (!(ms > 0) || !(msFotograma > 0)) return 0
  return Math.min(MAX_ADELANTO, Math.round(ms / msFotograma))
}

/** Firma de una imagen, con uno de cada 7 puntos */
function firmaDe(n: Pick<NucleoMotor, 'video'>): number {
  const v = n.video()
  if (!v) return 0
  const px = v.datos.length >> 2
  const datos = new Uint32Array(v.datos.buffer, v.datos.byteOffset, px)
  let firma = 2166136261 ^ px
  for (let i = 0; i < px; i += 7) firma = Math.imul(firma ^ datos[i], 16777619)
  return firma
}

/**
 * Lo común a adelantar con dos núcleos o con uno (v0.99.1): cuántos fotogramas caben, cuándo toca corregir por las
 * palancas, si el juego llega a su velocidad y el empalme del sonido
 */
abstract class Base {
  private readonly mando: Pick<NucleoMotor, 'palanca' | 'palancaDerecha' | 'audio'>
  private readonly deMas: number
  protected n: number
  /** Los que se han pedido: `n` puede ser menor si corregir tarda demasiado (v0.92.0) */
  private pedidos: number
  protected valido = false
  /** Última muestra que sonó, para empalmar al corregir */
  private ultimaI = 0
  private ultimaD = 0
  /** Las palancas de ahora, cuántas veces han cambiado y los pasos que llevan quietas (v0.92.0) */
  protected palancas: Palancas = [0, 0, 0, 0]
  protected versionPalancas = 0
  private quietas = PASOS_QUIETA
  /** Lo que se enseña se hizo con una palanca de antes: falta corregirlo */
  protected sucio = false
  protected pasosDesdeCorregir = PASOS_ENTRE_PALANCAS
  /** Lo que tarda de media un fotograma repetido y copiar o recuperar el estado, en ms, y los pasos hasta el próximo ajuste */
  private msFotograma = 0
  private msEstado = 0
  private hastaAjuste = PASOS_AJUSTE
  private readonly tope: number
  private readonly duracion: number
  /** Lo que tarda de media un fotograma con lo adelantado, sin correcciones, y los seguidos que no caben */
  private msPar = 0
  private lentos = 0
  // Medidas para el registro
  correcciones = 0
  desajustes = 0
  msCorrecciones = 0

  /** `mando`: el núcleo que va por delante. `paso`: lo que dura un fotograma de la consola, en ms. `deMas`: los fotogramas que rehace una corrección además de los adelantados */
  constructor(mando: Pick<NucleoMotor, 'palanca' | 'palancaDerecha' | 'audio'>, fotogramas: number, paso: number, deMas: number) {
    this.mando = mando
    this.deMas = deMas
    this.n = this.pedidos = Math.max(1, Math.min(MAX_ADELANTO, fotogramas))
    this.duracion = paso
    this.tope = paso * TOPE_CORRECCION
  }

  /**
   * Lo que ha tardado un fotograma entero, con lo adelantado (v0.92.0). True si la consola no llega a su velocidad:
   * hay que dejar de adelantar. Los que corrigen no cuentan: van aparte
   */
  noLlega(ms: number): boolean {
    if (this.pasosDesdeCorregir === 0) return false
    this.msPar = this.msPar ? this.msPar * 0.95 + ms * 0.05 : ms
    this.lentos = this.msPar > this.duracion * PARTE_MAXIMA ? this.lentos + 1 : 0
    return this.lentos >= PASOS_LENTOS
  }

  get fotogramasPedidos(): number {
    return this.pedidos
  }

  get fotogramas(): number {
    return this.n
  }

  ponerFotogramas(n: number): void {
    const nuevo = Math.max(1, Math.min(MAX_ADELANTO, n))
    if (nuevo === this.pedidos) return
    this.pedidos = nuevo
    // Con lo que se sabe que tarda, directamente lo que cabe
    this.n = this.cuestan(nuevo) > this.tope ? this.losQueCaben() : nuevo
    this.valido = false
  }

  /** Lo que tarda una corrección, de media, en ms */
  get msCorregir(): number {
    return this.cuestan(this.n)
  }

  private cuestan(n: number): number {
    return this.msEstado + (n + this.deMas) * this.msFotograma
  }

  private losQueCaben(): number {
    return Math.max(1, Math.min(this.pedidos, Math.floor((this.tope - this.msEstado) / this.msFotograma) - this.deMas))
  }

  /**
   * Adelanta menos si corregir pasa del tope y, si después sobra, vuelve a subir de uno en uno (v0.92.0). Con
   * margen entre bajar y subir, para que no ande cambiando; cada cambio obliga a corregir otra vez
   */
  protected ajustar(): void {
    if (--this.hastaAjuste > 0 || !this.msFotograma) return
    if (this.cuestan(this.n) > this.tope * 1.15 && this.n > 1) this.n = Math.min(this.n - 1, this.losQueCaben())
    else if (this.n < this.pedidos && this.cuestan(this.n + 1) < this.tope * 0.85) this.n++
    else return
    this.hastaAjuste = PASOS_AJUSTE
    this.valido = false
  }

  /** Las palancas de este fotograma: si han cambiado, van al núcleo que se adelanta */
  protected ponerPalancas(p: Palancas | null): void {
    if (this.quietas < PASOS_QUIETA) this.quietas++
    if (!p || p.every((v, i) => v === this.palancas[i])) return
    this.palancas = p
    this.versionPalancas++
    this.quietas = 0
    this.mando.palanca(p[0], p[1])
    this.mando.palancaDerecha(p[2], p[3])
  }

  /** Si toca corregir por una palanca que se ha movido */
  protected tocaPalanca(): boolean {
    return this.pasosDesdeCorregir >= PASOS_ENTRE_PALANCAS || (this.quietas >= PASOS_QUIETA && this.pasosDesdeCorregir >= 3)
  }

  /** Lo que ha tardado una corrección: las medias se mueven despacio, para que una suelta no cuente mucho */
  protected medir(msEstado: number, msFotogramas: number): void {
    this.msCorrecciones += msEstado + msFotogramas
    // Las primeras salen lentas: el navegador aún no ha terminado de compilar el núcleo nuevo
    if (this.correcciones < 4) return
    const media = (antes: number, v: number) => (antes ? antes * 0.8 + v * 0.2 : v)
    this.msFotograma = media(this.msFotograma, msFotogramas / (this.n + this.deMas))
    this.msEstado = media(this.msEstado, msEstado)
  }

  /**
   * El sonido del último fotograma adelantado. Al corregir, la onda no sigue justo donde iba: el salto se
   * reparte en unos 2 ms, que no se oye (sin ello, un chasquido con cada botón).
   */
  protected sonido(corregido: boolean, dado?: Int16Array): Int16Array {
    let a = dado ?? this.mando.audio()
    if (!a.length) return a
    if (corregido) {
      a = a.slice()
      const saltoI = this.ultimaI - a[0]
      const saltoD = this.ultimaD - a[1]
      const pares = Math.min(PARES_EMPALME, a.length >> 1)
      for (let i = 0; i < pares; i++) {
        const w = 1 - i / pares
        a[i * 2] = Math.max(-32768, Math.min(32767, a[i * 2] + saltoI * w))
        a[i * 2 + 1] = Math.max(-32768, Math.min(32767, a[i * 2 + 1] + saltoD * w))
      }
    }
    this.ultimaI = a[a.length - 2]
    this.ultimaD = a[a.length - 1]
    return a
  }
}

export class Adelanto extends Base {
  readonly espejo: NucleoEspejo
  /** Con qué hizo el espejo los fotogramas que el juego aún no ha hecho, por orden: botones y palancas */
  private supuestos: { botones: number; palancas: number }[] = []
  private cuenta = 0
  /** Comprobación en curso: la firma de la imagen del espejo y los fotogramas que faltan para verla en el juego */
  private espera: { firma: number; faltan: number } | null = null

  /** `paso`: lo que dura un fotograma de la consola, en ms */
  constructor(espejo: NucleoEspejo, fotogramas: number, paso = 1000 / 60) {
    super(espejo, fotogramas, paso, 0)
    this.espejo = espejo
  }

  /** Lo adelantado ya no vale (estado cargado, reinicio, trucos, avance rápido): se copia en el siguiente */
  olvidar(): void {
    this.valido = false
  }

  /**
   * El núcleo de verdad acaba de hacer un fotograma con los botones `enviada`. `previstos(k)` son los que se
   * suponen para dentro de `k` fotogramas (con turbo cambian solos). `palancas`: las del mando, si la consola
   * las usa. Devuelve si el espejo tiene imagen y su sonido; null si no ha podido copiar el estado (sin
   * memoria): se enseña lo del núcleo de verdad.
   */
  paso(
    real: Pick<NucleoMotor, 'guardarEstado' | 'video'>,
    enviada: number,
    previstos: (k: number) => number,
    palancas: Palancas | null = null,
  ): { hayImagen: boolean; audio: Int16Array } | null {
    this.ponerPalancas(palancas)
    this.pasosDesdeCorregir++
    this.ajustar()
    const primero = this.supuestos[0]
    if (this.valido && primero && primero.palancas !== this.versionPalancas) this.sucio = true
    const conBotones = this.valido && this.supuestos.length === this.n && primero?.botones === enviada
    if (this.espera && --this.espera.faltan === 0) {
      // El juego ha llegado al fotograma que el espejo hizo antes: tienen que ser iguales, salvo que justo en
      // este haya cambiado un botón o se haya cargado un estado (v0.86.0; se contaba como un desajuste)
      if (conBotones && !this.sucio && this.espera.firma !== firmaDe(real)) {
        this.desajustes++
        this.valido = false
      }
      this.espera = null
    }
    let hayImagen = false
    if (conBotones && this.valido && (!this.sucio || !this.tocaPalanca())) {
      this.supuestos.shift()
      hayImagen = this.hacer(previstos(this.n))
      return { hayImagen, audio: this.sonido(false) }
    }
    const t0 = performance.now()
    const estado = real.guardarEstado()
    if (!estado || !this.espejo.cargarEstado(estado)) {
      this.valido = false
      return null
    }
    // Lo que no va en el estado: la partida de Neo Geo (v0.92.0)
    this.espejo.completarCopia?.(real as unknown as Nucleo)
    const t1 = performance.now()
    this.correcciones++
    this.valido = false
    this.sucio = false
    this.pasosDesdeCorregir = 0
    this.supuestos = []
    this.espera = null
    let audio = new Int16Array(0)
    for (let k = 1; k <= this.n; k++) {
      // De los repetidos solo se ve el último: los demás, sin dibujar donde el núcleo sabe (Neo Geo, v0.92.0)
      if (this.n > 1 && (k === 1 || k === this.n)) this.espejo.saltarImagen?.(k < this.n)
      if (this.hacer(previstos(k))) hayImagen = true
      // El sonido se lee siempre (si no, se amontona); solo suena el del último fotograma
      audio = this.espejo.audio() as Int16Array<ArrayBuffer>
    }
    this.valido = true
    this.medir(t1 - t0, performance.now() - t1)
    return { hayImagen, audio: this.sonido(true, audio) }
  }

  private hacer(botones: number): boolean {
    this.supuestos.push({ botones, palancas: this.versionPalancas })
    this.espejo.botones(botones)
    const hay = this.espejo.fotograma()
    if (!this.espera && this.valido && ++this.cuenta >= COMPROBAR_CADA) {
      this.cuenta = 0
      this.espera = { firma: firmaDe(this.espejo), faltan: this.n }
    }
    return hay
  }

  descargar(): void {
    this.espejo.descargar()
  }
}

/** Un núcleo que sabe volver a un momento de antes (v0.99.1, PlayStation) */
export type NucleoConFotos = Pick<NucleoMotor, 'botones' | 'palanca' | 'palancaDerecha' | 'fotograma' | 'audio'> & Pick<Nucleo, 'sacarFoto' | 'volverAFoto' | 'soltarFotos' | 'sinVer'>

/**
 * Cada cuántos fotogramas se saca una foto. Son unos 4 MB, más la imagen doble: en todos, una cuarta parte del
 * trabajo. Al corregir hay que rehacer además los que hayan pasado desde la última, dos como mucho
 */
const FOTO_CADA = 3

/**
 * Adelantar la imagen con una sola consola (v0.99.1). La consola va `fotogramas` por delante de lo que ha pasado de
 * verdad. `cola` lleva los fotogramas hechos desde la última foto: los primeros (`pasados`) ya han pasado de verdad y
 * el resto se han supuesto. Si los botones son los que se supusieron, ese fotograma ya está hecho y solo se añade otro
 * al final. Si no, se vuelve a la foto, se repiten los que pasaron y se rehacen los adelantados.
 *
 * Mientras se adelanta, el núcleo no está en el momento de verdad: antes de guardar (la partida, un estado) o de tocar
 * el juego (cargar un estado, trucos, otro disco…) hay que `asentar()`.
 */
export class AdelantoUnico extends Base {
  private readonly nucleo: NucleoConFotos
  /** `foto`: la de justo antes de ese fotograma, o -1. El primero siempre la tiene */
  private cola: { botones: number; version: number; palancas: Palancas; foto: number }[] = []
  private pasados = 0
  private desdeFoto = 0
  private readonly libres = Array.from({ length: Math.ceil(MAX_ADELANTO / FOTO_CADA) + 2 }, (_, i) => i)
  /** No ha habido memoria para una foto: la consola está en el momento de verdad y hay que dejar de adelantar */
  sinMemoria = false

  constructor(nucleo: NucleoConFotos, fotogramas: number, paso = 1000 / 60) {
    super(nucleo, fotogramas, paso, 1)
    this.nucleo = nucleo
  }

  /** Un fotograma del juego con los botones `enviada`; lo demás, como en `Adelanto` */
  paso(enviada: number, previstos: (k: number) => number, palancas: Palancas | null = null): { hayImagen: boolean; audio: Int16Array } {
    this.ponerPalancas(palancas)
    this.pasosDesdeCorregir++
    this.ajustar()
    const siguiente = this.cola[this.pasados]
    if (this.valido && siguiente && siguiente.version !== this.versionPalancas) this.sucio = true
    if (this.valido && this.cola.length - this.pasados === this.n && siguiente.botones === enviada && (!this.sucio || !this.tocaPalanca())) {
      this.pasados++
      const hayImagen = this.adelantar(previstos(this.n))
      this.recortar()
      return { hayImagen, audio: this.sonido(false) }
    }
    const t0 = performance.now()
    this.asentar()
    const t1 = performance.now()
    this.correcciones++
    this.pasosDesdeCorregir = 0
    // Solo se ve el último: los demás, sin preparar la imagen
    this.nucleo.sinVer(true)
    this.nucleo.botones(enviada)
    this.nucleo.fotograma()
    let hayImagen = false
    for (let k = 1; k <= this.n && !this.sinMemoria; k++) {
      // El sonido se lee siempre (si no, se amontona); solo suena el del último fotograma
      this.nucleo.audio()
      if (k === this.n) this.nucleo.sinVer(false)
      hayImagen = this.adelantar(previstos(k))
    }
    this.nucleo.sinVer(false)
    this.valido = !this.sinMemoria
    this.medir(t1 - t0, performance.now() - t1)
    return { hayImagen, audio: this.sonido(true) }
  }

  /** Un fotograma más por delante. Si no cabe su foto, la consola vuelve al momento de verdad */
  private adelantar(botones: number): boolean {
    let foto = -1
    if (!this.cola.length || ++this.desdeFoto >= FOTO_CADA) {
      foto = this.libres[this.libres.length - 1]
      if (!this.nucleo.sacarFoto(foto)) {
        this.asentar()
        this.sinMemoria = true
        return false
      }
      this.libres.pop()
      this.desdeFoto = 0
    }
    this.cola.push({ botones, version: this.versionPalancas, palancas: this.palancas, foto })
    this.nucleo.botones(botones)
    return this.nucleo.fotograma()
  }

  /** Lo que ha pasado antes de una foto que ya es de verdad no hace falta */
  private recortar(): void {
    const primero = this.cola[this.pasados]
    if (!this.pasados || !primero || primero.foto < 0) return
    this.libres.push(this.cola[0].foto)
    this.cola.splice(0, this.pasados)
    this.pasados = 0
  }

  /** Vuelve al momento de verdad: antes de guardar, de cualquier cosa que toque el juego y al dejar de adelantar */
  asentar(): void {
    this.valido = false
    this.sucio = false
    if (!this.cola.length) return
    this.nucleo.volverAFoto(this.cola[0].foto)
    this.nucleo.sinVer(true)
    // Los que pasaron desde la foto, con los botones y las palancas de cada uno
    let puestas = this.palancas
    const poner = (p: Palancas) => {
      if (p === puestas) return
      puestas = p
      this.nucleo.palanca(p[0], p[1])
      this.nucleo.palancaDerecha(p[2], p[3])
    }
    for (const f of this.cola.slice(0, this.pasados)) {
      poner(f.palancas)
      this.nucleo.botones(f.botones)
      this.nucleo.fotograma()
      this.nucleo.audio()
    }
    this.nucleo.sinVer(false)
    poner(this.palancas)
    for (const f of this.cola) if (f.foto >= 0) this.libres.push(f.foto)
    this.cola = []
    this.pasados = 0
  }

  quitar(): void {
    this.asentar()
    this.nucleo.soltarFotos()
  }
}
