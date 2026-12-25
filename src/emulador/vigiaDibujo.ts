/**
 * La imagen en alta resolución de PlayStation tiene que parecerse a la del dibujo de siempre, que va por debajo (v0.107.0;
 * Xenogears se quedó en negro con el juego en marcha). Con una muestra de las dos cada poco, dice cuál se enseña y qué se
 * intenta para arreglarla: mandar otra vez la memoria de vídeo entera; empezar con otra tarjeta gráfica; quitar las
 * texturas del pack; y, si se queda en negro con todo eso, volver al dibujo de siempre.
 *
 * Desde la v0.109.0, mientras no cuadran se enseña la de siempre (`debajo`), que es la que ve el juego: antes, el fallo y
 * cada intento de arreglarlo se veían, y en el menú de Xenogears la pantalla saltaba cada pocos segundos
 */
export type RemedioDibujo = 'nada' | 'rehacer' | 'tarjeta' | 'sinPack' | 'fallido' | 'vuelve'

/** Una pantalla casi negra (de media, de 0 a 255) no dice nada */
const LUZ_MINIMA = 3
/** Con menos de esta parte de la luz de la otra, la imagen está en negro */
const NEGRA = 0.12
/** Lo que se diferencian dos imágenes (0, iguales; 1, nada que ver). Con un pack que respeta los colores no pasa de 0,2 */
const DISTINTA = 0.4
/** De las últimas cuatro muestras, las malas con las que se enseña la de siempre */
const MALAS_DE_CUATRO = 2
/** Muestras buenas seguidas para volver a enseñarla. Si vuelve a fallar pronto, cada vez más */
const BUENAS = 6
const MAX_BUENAS = 96
const PRONTO = 60
/** Muestras buenas seguidas (unos diez segundos) para mirar una vez por segundo y no cuatro (v0.139.0) */
const TRANQUILA = 40
const REHACER = 2
const TARJETA = 3
const SIN_PACK = 5
const FALLIDO = 7
/** Tarjetas nuevas en una partida antes de dudar del pack */
const MAX_TARJETAS = 2
/** Pérdidas seguidas (menos de dos minutos entre una y otra) antes de volver al dibujo de siempre */
const MAX_PERDIDAS = 5
const MS_SEGUIDAS = 120_000

/** Lo que se sabe de una muestra: la luz media del dibujo de siempre y la de la imagen, y cuánto se diferencian */
export interface MuestraDibujo {
  luz: number
  vista: number
  diferencia: number
}

/** En negro (o casi) con el dibujo de siempre a la vista */
export const esNegra = (m: MuestraDibujo) => m.vista < m.luz * NEGRA

export class VigiaDibujo {
  /** Se enseña la imagen del dibujo de siempre */
  debajo = false
  /** Muestras malas desde que empezó a ir mal; las que solo son distintas cuentan la mitad */
  malas = 0
  sinPack = false
  tarjetas = 0
  /** Ha habido alguna buena: hasta entonces, una distinta puede ser que este aparato no sepa sacar la muestra */
  private buena = false
  /** Ha llegado alguna: hasta entonces, que no lleguen puede ser cosa del navegador y no de la imagen */
  private contesta = false
  private puesto = 0
  /** Las últimas muestras: un bit cada una, 1 si es mala */
  private ultimas = 0
  private buenas = 0
  private hacenFalta = BUENAS
  /** Muestras desde que se volvió a enseñar la imagen */
  private desdeQueVolvio = Infinity
  private recienPuesto = false

  /** Fotogramas, por lo menos, entre una muestra y otra. Después de cada intento, tiempo para que haga efecto */
  get cada(): number {
    if (this.recienPuesto) return 45
    return this.debajo || this.ultimas & 15 ? 7 : this.calma >= TRANQUILA ? 60 : 15
  }
  /** Muestras buenas desde la última mala o desde que el juego hizo algo de lo que suele fallar */
  private calma = 0

  /** El juego copia dentro de la memoria de vídeo o se ha mandado entera: a mirar otra vez a menudo (v0.139.0) */
  atenta(): void {
    this.calma = 0
  }

  /** `m`, null si la tarjeta gráfica no contesta */
  muestra(m: MuestraDibujo | null, conPack: boolean): RemedioDibujo {
    this.recienPuesto = false
    let mala = true
    let peso = 1
    if (m) {
      this.contesta = true
      if (m.luz < LUZ_MINIMA) return 'nada'
      const distinta = m.diferencia > DISTINTA
      const negra = esNegra(m)
      this.buena ||= !negra && !distinta
      mala = negra || (distinta && this.buena)
      if (!negra) peso = 0.5
    } else if (!this.contesta) return 'nada'
    this.ultimas = ((this.ultimas << 1) | (mala ? 1 : 0)) & 255
    this.desdeQueVolvio++
    this.calma = mala ? 0 : this.calma + 1
    if (!mala) {
      this.buenas++
      if (this.debajo ? this.buenas < this.hacenFalta : this.ultimas & 15) return 'nada'
      const antes = this.puesto || this.debajo
      if (this.debajo) this.desdeQueVolvio = 0
      this.debajo = false
      this.malas = this.puesto = 0
      return antes ? 'vuelve' : 'nada'
    }
    this.buenas = 0
    this.malas += peso
    // Negra del todo, a la primera; distinta, si se repite
    if (!this.debajo && (peso === 1 || cuantas(this.ultimas & 15) >= MALAS_DE_CUATRO)) {
      this.debajo = true
      this.hacenFalta = this.desdeQueVolvio < PRONTO ? Math.min(MAX_BUENAS, this.hacenFalta * 2) : BUENAS
    }
    if (peso === 1) return this.remedio(conPack)
    // Solo distinta: sin llegar a quitar nada, porque puede ser cosa del pack y no se está viendo
    this.malas = Math.min(this.malas, SIN_PACK - 0.5)
    return this.tarjetas < MAX_TARJETAS || this.puesto < REHACER ? this.remedio(false) : 'nada'
  }

  /**
   * El iPhone se ha llevado la tarjeta gráfica: hay que empezar con otra sin esperar a más muestras. Al volver de segundo
   * plano puede pasar muchas veces en una partida; seguidas, es que no puede con lo que hay
   */
  perdida(conPack: boolean, ahora: number): RemedioDibujo {
    this.seguidas = ahora - this.ultimaPerdida > MS_SEGUIDAS ? 1 : this.seguidas + 1
    this.ultimaPerdida = ahora
    this.malas = this.buenas = 0
    this.puesto = REHACER - 1
    this.debajo = true
    this.hacenFalta = 2
    if (this.seguidas > MAX_PERDIDAS) return 'fallido'
    if (this.seguidas <= MAX_TARJETAS || !conPack || this.sinPack) return 'tarjeta'
    this.sinPack = true
    return 'sinPack'
  }
  private seguidas = 0
  private ultimaPerdida = -Infinity

  /** Cada remedio, una vez; si no basta, el siguiente */
  private remedio(conPack: boolean): RemedioDibujo {
    const { malas, puesto } = this
    const pasa = (n: number) => malas >= n && puesto < n
    if (pasa(FALLIDO)) return this.poner(FALLIDO, 'fallido')
    const pack = conPack && !this.sinPack
    if (pasa(SIN_PACK) || (pasa(TARJETA) && this.tarjetas >= MAX_TARJETAS)) {
      if (!pack) return pasa(SIN_PACK) ? this.poner(SIN_PACK, 'rehacer') : this.poner(TARJETA, 'rehacer')
      this.sinPack = true
      return this.poner(SIN_PACK, 'sinPack')
    }
    if (pasa(TARJETA)) {
      this.tarjetas++
      return this.poner(TARJETA, 'tarjeta')
    }
    return pasa(REHACER) ? this.poner(REHACER, 'rehacer') : 'nada'
  }

  private poner(n: number, r: RemedioDibujo): RemedioDibujo {
    this.puesto = n
    this.recienPuesto = true
    return r
  }
}

const cuantas = (v: number) => (v & 1) + ((v >> 1) & 1) + ((v >> 2) & 1) + ((v >> 3) & 1)

/** La luz media de una muestra (RGBA): la de cada punto es la de su color más claro */
export function luz(m: Uint8Array): number {
  let n = 0
  for (let i = 0; i < m.length; i += 4) n += Math.max(m[i], m[i + 1], m[i + 2])
  return n / (m.length / 4 || 1)
}

/** Cuánto se diferencian dos muestras (RGBA): 0, iguales; 1, una es negra o no tienen nada que ver */
export function diferencia(a: Uint8Array, b: Uint8Array): number {
  let [luzA, luzB, d] = [0, 0, 0]
  for (let i = 0; i < a.length; i += 4) {
    luzA += Math.max(a[i], a[i + 1], a[i + 2])
    luzB += Math.max(b[i], b[i + 1], b[i + 2])
    d += Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]))
  }
  return d / Math.max(luzA, luzB, 1)
}

/** La media de cada una de las `columnas` x `filas` partes de una imagen (RGBA), con la primera fila abajo */
export function reducir(datos: Uint8Array, ancho: number, alto: number, columnas: number, filas: number): Uint8Array {
  const sale = new Uint8Array(columnas * filas * 4)
  // En las grandes, uno de cada dos puntos
  const paso = ancho * alto > 100_000 ? 2 : 1
  for (let j = 0; j < filas; j++) {
    const [y0, y1] = [Math.floor(((filas - 1 - j) * alto) / filas), Math.floor(((filas - j) * alto) / filas)]
    for (let i = 0; i < columnas; i++) {
      const [x0, x1] = [Math.floor((i * ancho) / columnas), Math.floor(((i + 1) * ancho) / columnas)]
      let [r, g, b, n] = [0, 0, 0, 0]
      for (let y = y0; y < y1; y += paso)
        for (let x = x0, p = (y * ancho + x0) * 4; x < x1; x += paso, p += paso * 4) {
          r += datos[p]
          g += datos[p + 1]
          b += datos[p + 2]
          n++
        }
      if (!n) continue
      const o = (j * columnas + i) * 4
      sale[o] = Math.round(r / n)
      sale[o + 1] = Math.round(g / n)
      sale[o + 2] = Math.round(b / n)
      sale[o + 3] = 255
    }
  }
  return sale
}

/** Una muestra en letras, para el registro: una por parte, de la 0 (negro) a la v (blanco), desde arriba */
export function enLetras(m: Uint8Array, columnas: number): string {
  const filas = m.length / 4 / columnas
  let s = ''
  for (let j = filas - 1; j >= 0; j--) for (let i = 0; i < columnas; i++) s += (Math.max(m[(j * columnas + i) * 4], m[(j * columnas + i) * 4 + 1], m[(j * columnas + i) * 4 + 2]) >> 3).toString(32)
  return s
}
