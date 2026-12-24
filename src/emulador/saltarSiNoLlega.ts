/**
 * GameCube (v0.123.0): si un juego a 60 imágenes por segundo no llega a su velocidad, que Dolphin dibuje una de cada dos, como
 * con «Ahorrar batería». El juego va entonces a su velocidad, con 30 imágenes: antes iba a cámara lenta y con el sonido
 * estirado. Cuando vuelve a sobrar tiempo, todas otra vez.
 *
 * Los tiempos van en partes de lo que dura un campo: 1 es justo lo que hay.
 */
export interface TandaCampos {
  /** Lo que ha tardado la consola en cada campo, con lo que espera al dibujo */
  carga: number
  /** Lo que tardaría dibujándolas todas; solo cuenta mientras se salta */
  cargaEntera: number
  /** Imágenes sin dibujar, por campo: 0,5 en un juego a 60 */
  saltadas: number
  /** A qué velocidad ha ido de verdad: por debajo de 1, el juego va a cámara lenta */
  velocidad: number
}

/** Algo menos de 1: entre campo y campo el hilo también hace algo */
const NO_LLEGA = 0.96
/** O va justo y de verdad no llega: lo que falta se va fuera de la consola */
const JUSTO = 0.8
const VELOCIDAD_LENTA = 0.97
/** Más despacio, con ese tiempo, es que se ha pedido cámara lenta */
const CAMARA_LENTA = 0.6
/** Un parón o una carga del disco no cuentan: varias tandas seguidas, de unos dos segundos */
const TANDAS_LENTAS = 2
const HOLGADO = 0.88
const TANDAS_HOLGADAS = 4
const MAX_HOLGADAS = 256
/** Si al volver a dibujarlas todas no llega en este tiempo, la próxima vez se espera el doble */
const TANDAS_PRUEBA = 6

export class SaltarSiNoLlega {
  activo = false
  private lentas = 0
  private holgadas = 0
  private esperar = TANDAS_HOLGADAS
  private desdeQuitar = Infinity
  /** Desde que se puso, si ha servido de algo: en un juego a 30 imágenes no hay nada que saltar */
  private haSaltado = false

  /** Tras cada tanda; devuelve si hay que saltar */
  tanda(t: TandaCampos): boolean {
    this.desdeQuitar++
    if (!this.activo) {
      const lenta = t.carga > NO_LLEGA || (t.carga > JUSTO && t.velocidad < VELOCIDAD_LENTA && t.velocidad > CAMARA_LENTA)
      this.lentas = lenta ? this.lentas + 1 : 0
      if (this.lentas >= TANDAS_LENTAS) {
        this.activo = true
        this.haSaltado = false
        this.lentas = this.holgadas = 0
        this.esperar = this.desdeQuitar <= TANDAS_PRUEBA ? Math.min(MAX_HOLGADAS, this.esperar * 2) : Math.max(TANDAS_HOLGADAS, this.esperar / 2)
      }
      return this.activo
    }
    // Nada que saltar (una carga, un menú quieto, un juego a 30): se deja puesto, que no cuesta nada, y no cuenta para quitarlo.
    // Si lo puso una carga y después va bien, fuera
    const quieta = t.saltadas < 0.1
    if (quieta && this.haSaltado) return true
    if (!quieta) this.haSaltado = true
    this.holgadas = (quieta ? t.carga : t.cargaEntera) < HOLGADO ? this.holgadas + 1 : 0
    if (this.holgadas >= (quieta ? TANDAS_HOLGADAS : this.esperar)) {
      this.activo = false
      this.desdeQuitar = quieta ? Infinity : 0
    }
    return this.activo
  }
}
