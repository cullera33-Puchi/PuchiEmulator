/**
 * La imagen en alta resolución de PlayStation tiene que parecerse a la del dibujo de siempre, que va por debajo (v0.107.0;
 * Xenogears se quedó en negro con el juego en marcha). Con una muestra de las dos cada poco, dice qué hacer si no: mandar
 * otra vez la memoria de vídeo entera; empezar con otra tarjeta gráfica; quitar las texturas del pack; y, si nada vale,
 * volver al dibujo de siempre.
 *
 * Desde la v0.108.0 no mira solo el negro: también una imagen que se queda vieja (la pantalla enseñaba el final de un
 * fundido con el juego ya en otra cosa) y una tarjeta gráfica que ya no contesta
 */
export type RemedioDibujo = 'nada' | 'rehacer' | 'tarjeta' | 'sinPack' | 'fallido' | 'vuelve'

/** Con menos puntos claros en el dibujo de siempre (de 192) no se compara: una pantalla casi negra no dice nada */
const MUESTRA_CLAROS = 12
/** Lo que se diferencian dos imágenes (0, iguales; 1, nada que ver). Sin fallos no pasa de 0,2 */
const DISTINTA = 0.6
const REHACER = 2
const TARJETA = 3
const SIN_PACK = 5
const FALLIDO = 7
/** Tarjetas nuevas en una partida antes de dudar del pack */
const MAX_TARJETAS = 2
/** Pérdidas seguidas (menos de dos minutos entre una y otra) antes de volver al dibujo de siempre */
const MAX_PERDIDAS = 5
const MS_SEGUIDAS = 120_000

/** Lo que se sabe de una muestra: puntos claros en el dibujo de siempre y en la imagen, y cuánto se diferencian */
export interface MuestraDibujo {
  claros: number
  vistos: number
  diferencia: number
}

export class VigiaDibujo {
  /** Muestras malas seguidas; las que solo son distintas cuentan la mitad */
  malas = 0
  sinPack = false
  tarjetas = 0
  /** Ha habido alguna buena: hasta entonces, una distinta puede ser que este aparato no sepa sacar la muestra */
  private buena = false
  /** Ha llegado alguna: hasta entonces, que no lleguen puede ser cosa del navegador y no de la imagen */
  private contesta = false
  private puesto = 0

  /** Fotogramas entre una muestra y otra: seguidas al empezar a ir mal y, con otra tarjeta gráfica, dándole tiempo */
  get cada(): number {
    return !this.malas ? 60 : this.malas < TARJETA ? 12 : 45
  }

  /** `m`, null si la tarjeta gráfica no contesta */
  muestra(m: MuestraDibujo | null, conPack: boolean): RemedioDibujo {
    if (m) {
      this.contesta = true
      if (m.claros < MUESTRA_CLAROS) return 'nada'
      const distinta = m.diferencia > DISTINTA
      if (m.vistos && (!distinta || !this.buena)) {
        this.buena ||= !distinta
        const antes = this.puesto
        this.malas = this.puesto = 0
        return antes ? 'vuelve' : 'nada'
      }
      if (m.vistos) {
        // Solo distinta: despacio, y sin llegar a quitar nada. Puede ser un dibujo muy fino que no cae igual en las dos
        this.malas = Math.min(this.malas + 0.5, SIN_PACK - 0.5)
        return this.tarjetas < MAX_TARJETAS || this.puesto < REHACER ? this.remedio(false) : 'nada'
      }
      this.malas++
    } else if (this.contesta) this.malas++
    else return 'nada'
    return this.remedio(conPack)
  }

  /**
   * El iPhone se ha llevado la tarjeta gráfica: hay que empezar con otra sin esperar a más muestras. Al volver de segundo
   * plano puede pasar muchas veces en una partida; seguidas, es que no puede con lo que hay
   */
  perdida(conPack: boolean, ahora: number): RemedioDibujo {
    this.seguidas = ahora - this.ultimaPerdida > MS_SEGUIDAS ? 1 : this.seguidas + 1
    this.ultimaPerdida = ahora
    this.malas = 0
    this.puesto = REHACER - 1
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
    return r
  }
}

/** Cuántos puntos de una muestra (RGBA) pasan de ese brillo en algún color */
export function puntosClaros(m: Uint8Array, minimo: number): number {
  let n = 0
  for (let i = 0; i < m.length; i += 4) if (Math.max(m[i], m[i + 1], m[i + 2]) > minimo) n++
  return n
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
