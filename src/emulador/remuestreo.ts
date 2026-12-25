/**
 * Remuestreo de audio estéreo de 16 bits (la frecuencia del núcleo) a coma flotante a la frecuencia
 * del iPhone, con un filtro sinc enventanado de 16 coeficientes (v0.12.0).
 *
 * La interpolación lineal que había antes deja pasar imágenes del sonido por encima de la mitad de
 * la frecuencia del núcleo (32 kHz en DS y Super Nintendo): a 48 kHz se oyen como un brillo
 * metálico. El filtro las quita y, en avance rápido, baja el corte para no meter agudos falsos.
 * Conserva la posición y las últimas muestras entre bloques para que no haya saltos. Retraso:
 * 8 muestras de entrada (0,25 ms).
 */
const MEDIO = 8 // coeficientes a cada lado
const TAPS = MEDIO * 2
const FASES = 256 // posiciones fraccionarias precalculadas (se interpola entre dos)

/** Kaiser (beta 8): unos 80 dB de rechazo con 16 coeficientes. */
function bessel0(x: number): number {
  let suma = 1
  let termino = 1
  for (let k = 1; k < 30; k++) {
    termino *= (x / (2 * k)) * (x / (2 * k))
    suma += termino
    if (termino < 1e-12 * suma) break
  }
  return suma
}
const BETA = 8
const NORMA = bessel0(BETA)

/** Tabla de (FASES + 1) filas de TAPS coeficientes, cada fila normalizada a ganancia 1. */
export function tablaFiltro(corte: number): Float32Array {
  const tabla = new Float32Array((FASES + 1) * TAPS)
  for (let p = 0; p <= FASES; p++) {
    const f = p / FASES
    let suma = 0
    for (let j = 0; j < TAPS; j++) {
      // Distancia entre el instante de salida y la muestra j de la ventana
      const u = f + MEDIO - 1 - j
      const x = u / MEDIO
      const ventana = Math.abs(x) >= 1 ? 0 : bessel0(BETA * Math.sqrt(1 - x * x)) / NORMA
      const a = Math.PI * corte * u
      const sinc = a === 0 ? 1 : Math.sin(a) / a
      const c = corte * sinc * ventana
      tabla[p * TAPS + j] = c
      suma += c
    }
    for (let j = 0; j < TAPS; j++) tabla[p * TAPS + j] /= suma
  }
  return tabla
}

/** Corte relativo a la mitad de la frecuencia de entrada: algo por debajo para dejar transición. */
function corteDe(paso: number): number {
  const c = Math.min(1, 1 / paso) * 0.92
  return Math.round(c * 40) / 40 // escalones del 2,5 %: la tabla solo se rehace al cambiar de velocidad
}

export class Remuestreador {
  private posicion = 0 // posición fraccionaria de la siguiente salida dentro del bloque nuevo
  private historiaI = new Float32Array(TAPS)
  private historiaD = new Float32Array(TAPS)
  private corte = 0
  private tabla: Float32Array = new Float32Array(0)
  private bufI = new Float32Array(0)
  private bufD = new Float32Array(0)
  private bloque = new Float32Array(0)

  /**
   * @param entrada muestras intercaladas (izquierda, derecha)
   * @param paso pares de entrada por cada par de salida (frecuencia del núcleo / frecuencia de salida)
   * @param prestado el resultado va en un bloque que se reutiliza en la llamada siguiente (v0.138.0): para quien lo copia
   */
  procesar(entrada: Int16Array, paso: number, prestado = false): Float32Array {
    const pares = entrada.length >> 1
    if (pares === 0 || !(paso > 0)) return new Float32Array(0)
    const corte = corteDe(paso)
    if (corte !== this.corte) {
      this.corte = corte
      this.tabla = tablaFiltro(corte)
    }
    // Bloque de trabajo: las TAPS últimas muestras anteriores y las nuevas
    const largo = TAPS + pares
    if (this.bufI.length < largo) {
      this.bufI = new Float32Array(largo * 2)
      this.bufD = new Float32Array(largo * 2)
    }
    const bi = this.bufI
    const bd = this.bufD
    bi.set(this.historiaI)
    bd.set(this.historiaD)
    for (let i = 0; i < pares; i++) {
      bi[TAPS + i] = entrada[i * 2] / 32768
      bd[TAPS + i] = entrada[i * 2 + 1] / 32768
    }
    // Una salida en t (índice del bloque de trabajo) usa las muestras floor(t) - 7 a floor(t) + 8
    const ultimo = largo - 1 - MEDIO
    let t = TAPS + this.posicion
    const salidaPares = t > ultimo ? 0 : Math.floor((ultimo - t) / paso) + 1
    if (prestado && this.bloque.length < salidaPares * 2) this.bloque = new Float32Array(salidaPares * 4)
    const salida = prestado ? this.bloque.subarray(0, salidaPares * 2) : new Float32Array(salidaPares * 2)
    const tabla = this.tabla
    for (let k = 0; k < salidaPares; k++) {
      const i = Math.floor(t)
      const fase = (t - i) * FASES
      const p = Math.floor(fase)
      const mezcla = fase - p
      const fila0 = p * TAPS
      const fila1 = fila0 + TAPS
      const base = i - MEDIO + 1
      let izq = 0
      let der = 0
      for (let j = 0; j < TAPS; j++) {
        const c0 = tabla[fila0 + j]
        const c = c0 + (tabla[fila1 + j] - c0) * mezcla
        izq += bi[base + j] * c
        der += bd[base + j] * c
      }
      salida[k * 2] = izq
      salida[k * 2 + 1] = der
      t += paso
    }
    this.posicion = t - TAPS - pares
    this.historiaI.set(bi.subarray(largo - TAPS, largo))
    this.historiaD.set(bd.subarray(largo - TAPS, largo))
    return salida
  }

  reiniciar(): void {
    this.posicion = 0
    this.historiaI.fill(0)
    this.historiaD.fill(0)
  }
}

/**
 * Ajuste del ritmo según lo que queda en la cola del altavoz: si se vacía, se generan algo más de
 * muestras; si se llena, algo menos. Como mucho un 1 %, que no se oye: cubre la diferencia entre
 * la consola y la pantalla cuando el juego va sincronizado con ella (ver ritmo.ts).
 */
export function factorRitmo(lleno: number, objetivo: number): number {
  if (objetivo <= 0) return 1
  const desvio = Math.max(-1, Math.min(1, (objetivo - lleno) / objetivo))
  return 1 + desvio * 0.01
}

/**
 * Aviso del procesador de audio, cada 50 ms (`[lleno, cortes, estirado, anadido, valle]`), en pares: lo que le
 * queda en cola, las veces que se ha quedado vacía (v0.49.0), lo que ha sonado estirado y lo que se ha añadido
 * al estirarlo (v0.73.0) y, desde la v0.94.2, el valle: lo menos que habría quedado en cola sin alargar ni
 * acortar el sonido; null si no ha sonado.
 */
export interface AvisoCola {
  lleno: number
  cortes: number
  estirado: number
  anadido: number
  valle: number | null
}

export function leerAviso(d: unknown): AvisoCola {
  if (!Array.isArray(d)) return { lleno: Number(d) || 0, cortes: 0, estirado: 0, anadido: 0, valle: null }
  return { lleno: Number(d[0]) || 0, cortes: Number(d[1]) || 0, estirado: Number(d[2]) || 0, anadido: Number(d[3]) || 0, valle: typeof d[4] === 'number' ? d[4] : null }
}

/**
 * Cola adaptable (v0.94.2). La que se busca se mide justo antes de que llegue cada bloque (el valle): con los
 * 40 ms fijos de «Menos retraso», de media había unos 50, y tras un parón, casi 60. Con las muestras llegando a
 * su hora sobra casi todo: la cola que hace falta es lo que se retrasa su llegada alguna vez. Si aun así no
 * llega, el procesador alarga el sonido un momento en lugar de cortarlo.
 */
const VALLE_MINIMO_MS = 11
/** Por debajo de esto el procesador alarga el sonido (su fundido de 5 ms y un bloque de 128 muestras) */
const FONDO_MS = 9
/** Tras una bajada, la cola se queda grande este tiempo; después encoge poco a poco (ms de cola por segundo) */
const MEMORIA_MS = 12_000
const ENCOGER_MS_SEG = 2
const BAJADA_INICIAL_MS = 10

/**
 * Cola que se busca según cada cuánto llegan las muestras (v0.49.0): con la pantalla a 30 Hz (modo
 * de bajo consumo) llegan cada 33 ms y un refresco perdido son 33 ms más sin muestras; con los 70 ms
 * de siempre se quedaba vacía y sonaba raro. Al menos la base; si no, dos intervalos más un margen:
 * 30 ms con la base de 70 y nada con la de 40 de «Menos retraso» (v0.50.2: el margen es lo que pasa la
 * base de 40 ms; antes, con la PlayStation a 50 Hz, la cola se quedaba en 70 aunque la base fuera menor).
 */
export function objetivoCola(base: number, intervaloMs: number, frecuenciaSalida: number): number {
  if (!(intervaloMs > 0)) return base
  const margenMs = Math.max(0, (base / frecuenciaSalida) * 1000 - 40)
  return Math.max(base, Math.round(((intervaloMs * 2 + margenMs) / 1000) * frecuenciaSalida))
}

/**
 * Control del ritmo del sonido. El procesador de audio avisa de lo que le queda en cola cada 50 ms;
 * entre aviso y aviso se estima restando lo que ya ha sonado por el tiempo pasado (si solo se
 * sumara lo enviado, el tono subiría y bajaría 20 veces por segundo: suena metálico). El factor se
 * suaviza para que tarde en torno a un segundo en cambiar.
 */
export class ControlRitmo {
  /** Con «Menos retraso» (cola de 40 ms), adaptable; con la de 70, la fija de siempre */
  private readonly adaptable: boolean
  /** Valle habitual de la cola (null, aún sin medir) y lo más que ha bajado de él hace poco, en pares */
  private valle: number | null = null
  private bajada = 0
  private enCurso = 0
  private memoriaHasta = 0
  /** Lo añadido al sonido en el último segundo: el juego va lento, y no es la cola lo que falta */
  private anadidoReciente = 0
  private reportado = 0
  private momento = 0
  private enviados = 0
  private factor = 1
  private ultimo = 0
  /** Cada cuánto llegan los bloques, de media (v0.49.0) */
  private intervalo = 0
  /**
   * Cola mínima, en ms (v0.92.0): con la imagen adelantada para la tele, cada botón para el sonido lo que
   * tarda en rehacerse lo adelantado. En PlayStation, unos 30 ms: con la cola de 40 se vaciaba
   */
  minimoMs = 0
  private readonly frecuenciaSalida: number
  private readonly objetivo: number

  constructor(frecuenciaSalida: number, objetivo: number) {
    this.frecuenciaSalida = frecuenciaSalida
    this.objetivo = objetivo
    this.adaptable = objetivo <= frecuenciaSalida * 0.045
    this.reiniciar()
  }

  /** Aviso del procesador: pares que le quedan en cola, recibido en el momento `t` (ms), y lo demás que dice. */
  aviso(lleno: number, t: number, a?: Pick<AvisoCola, 'valle' | 'anadido'>): void {
    if (this.adaptable && a) this.medirValle(a, t)
    this.reportado = lleno
    this.momento = t
    this.enviados = 0
  }

  /** Lo que queda en cola de verdad en el momento `t`, contado y no avisado (v0.138.0, `anilloSonido.ts`) */
  situar(lleno: number, t: number): void {
    this.reportado = lleno
    this.momento = t
    this.enviados = 0
  }

  /** Cuánto baja la cola de su valle habitual: es lo que tiene que sobrar en ella (v0.94.2) */
  private medirValle({ valle, anadido }: Pick<AvisoCola, 'valle' | 'anadido'>, t: number): void {
    const ms = this.frecuenciaSalida / 1000
    this.anadidoReciente = this.anadidoReciente * 0.95 + anadido
    if (valle === null) {
      this.valle = null
      return
    }
    const baja = this.valle === null ? 0 : this.valle - valle
    this.valle = this.valle === null ? valle : this.valle + (valle - this.valle) * 0.2
    // La bajada se toma cuando ya ha pasado, entera
    if (baja > this.enCurso) {
      this.enCurso = baja
      return
    }
    if (baja > this.enCurso / 2) return
    const toda = this.enCurso
    this.enCurso = 0
    // Con el juego lento o tras un parón largo, lo que falta no lo puede poner la cola: agrandarla solo
    // retrasaría lo que viene después
    const cabe = toda <= this.objetivo - FONDO_MS * ms && this.anadidoReciente < 45 * ms
    if (toda >= this.bajada && cabe) {
      this.bajada = toda
      this.memoriaHasta = t + MEMORIA_MS
    } else if (t > this.memoriaHasta) this.bajada = Math.max(0, this.bajada - ENCOGER_MS_SEG * ms * 0.05)
  }

  /** Pares enviados al procesador después del último aviso. */
  enviado(pares: number): void {
    this.enviados += pares
  }

  /** Lo que se estima que queda en cola en el momento `t`. */
  estimado(t: number): number {
    return Math.max(0, this.reportado + this.enviados - ((t - this.momento) / 1000) * this.frecuenciaSalida)
  }

  /** La cola que se busca ahora, en pares (v0.49.0) */
  get objetivoActual(): number {
    return Math.max(this.objetivoValle(), Math.round((Math.min(this.minimoMs, 100) / 1000) * this.frecuenciaSalida))
  }

  private objetivoValle(): number {
    if (!this.adaptable) return objetivoCola(this.objetivo, this.intervalo, this.frecuenciaSalida)
    const ms = this.frecuenciaSalida / 1000
    return Math.round(Math.max(VALLE_MINIMO_MS * ms, FONDO_MS * ms + this.bajada))
  }

  /** Factor de ritmo para el bloque que se va a enviar en `t`, suavizado. */
  siguiente(t: number): number {
    const desde = this.ultimo ? t - this.ultimo : 0
    if (desde > 0 && desde < 100) this.intervalo = this.intervalo ? this.intervalo + (desde - this.intervalo) * 0.05 : desde
    // Tras reiniciar, hasta el primer aviso no se sabe lo que hay en cola: ritmo normal (v0.36.0)
    if (this.momento === 0) {
      this.ultimo = t
      return this.factor
    }
    const dt = this.ultimo ? Math.min(t - this.ultimo, 100) : 0
    this.ultimo = t
    const meta = factorRitmo(this.estimado(t), this.objetivoActual)
    this.factor += (meta - this.factor) * Math.min(1, dt / 1000)
    return this.factor
  }

  reiniciar(): void {
    this.reportado = 0
    this.momento = 0
    this.enviados = 0
    this.factor = 1
    this.ultimo = 0
    this.intervalo = 0
    this.valle = null
    this.enCurso = this.anadidoReciente = 0
    // Para empezar, algo de margen: el juego puede estar cargando. Lo que se sabe de antes se conserva
    this.bajada = Math.max(this.bajada, (BAJADA_INICIAL_MS * this.frecuenciaSalida) / 1000)
    this.memoriaHasta = 0
  }
}

export type Estirado = { estiradoMs: number; anadidoMs: number }

/** Lo estirado en el hilo y en la página, juntos (v0.73.0) */
export function sumarEstirado(a: Estirado, b: Estirado): Estirado {
  return { estiradoMs: a.estiradoMs + b.estiradoMs, anadidoMs: a.anadidoMs + b.anadidoMs }
}

/**
 * Sonido estirado con el tono normal (v0.73.0), para el registro: la parte del tiempo que ha sonado
 * estirado y los ms añadidos por segundo. Solo si lo ha habido
 */
export function medidaEstirado(e: Estirado, segundos: number): { estiradoPct?: number; anadidoMsSeg?: number } {
  if (!(e.estiradoMs > 0) || !(segundos > 0)) return {}
  return { estiradoPct: Math.min(100, Math.round(e.estiradoMs / (segundos * 10))), anadidoMsSeg: Math.round(e.anadidoMs / segundos) }
}
