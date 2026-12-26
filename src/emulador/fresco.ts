/**
 * Modo fresco (v0.134.0, petición del usuario): con «Ahorrar batería» en «Automático», la app baja sola a la mitad de imágenes
 * cuando el iPhone se está calentando, y al rato vuelve a probar con todas. Nunca en los juegos que lo tienen en «Nunca»
 * (F-Zero GX, de fábrica).
 *
 * Dos señales, cada cinco segundos: el procesador del iPhone va más despacio que otras veces (`Termometro`) mientras el juego le
 * da mucho trabajo, o el juego no llega a su velocidad. Con poco trabajo, el iPhone baja la velocidad por su cuenta para
 * gastar menos: eso no es calor.
 */
export interface TomaFresco {
  /** Lo que ha tardado la cuenta del termómetro, la más corta de estos cinco segundos; 0, sin medir */
  reloj: number
  /** Parte del tiempo que ha trabajado el hilo más cargado, de 0 a 1 */
  ocupacion: number
  /** A qué velocidad ha ido el juego: 1, la suya */
  velocidad: number
}

export const MS_TOMA = 5000
const CALIENTE = 1.15
const OCUPADO = 0.6
/** Casi sin margen, basta con que el procesador se haya frenado un poco */
const CALIENTE_JUSTO = 1.12
const MUY_OCUPADO = 0.85
const LENTO = 0.96
/** Más despacio no es que no llegue: está parado, cargando o en cámara lenta */
const PARADO = 0.6
/** Tomas seguidas para ponerlo: 20 segundos */
const TOMAS = 4
/** Lo que está puesto antes de volver a probar: 3 minutos, y el doble cada vez que al quitarlo se vuelve a calentar */
const TOMAS_PUESTO = 36
const TOMAS_PUESTO_MAXIMO = 144
/** Si vuelve a hacer falta antes de dos minutos, es que seguía caliente */
const TOMAS_RECAE = 24
/** Si con él puesto el juego trabaja lo mismo, no se vuelve a probar en diez minutos, y cada vez el doble (v0.155.0) */
const TOMAS_SIN_EFECTO = 120
const TOMAS_SIN_EFECTO_MAXIMO = 960

export class ModoFresco {
  activo = false
  /** Lo menos que ha tardado nunca la cuenta en este iPhone */
  mejor: number
  private seguidas = 0
  private puesto = 0
  private esperar = TOMAS_PUESTO
  private desdeQuitar = Infinity
  private bloqueo = 0
  private siguienteBloqueo = TOMAS_SIN_EFECTO

  constructor(mejor = 0) {
    this.mejor = mejor
  }

  /**
   * Con él puesto, el juego trabaja lo mismo (v0.155.0): el núcleo no puede dejar de dibujar ninguna imagen, y hacer dos
   * campos seguidos cada 33 ms solo lo empeora. Fuera, y no se vuelve a probar en un buen rato
   */
  sinEfecto(): void {
    this.activo = false
    this.seguidas = 0
    this.bloqueo = this.siguienteBloqueo
    this.siguienteBloqueo = Math.min(TOMAS_SIN_EFECTO_MAXIMO, this.siguienteBloqueo * 2)
  }

  /** Se quita sin más: el usuario lo ha cambiado */
  soltar(): void {
    this.activo = false
    this.seguidas = 0
  }

  /** Cuánto más tarda que en su mejor momento: 1, igual */
  calor(reloj: number): number {
    return reloj > 0 && this.mejor > 0 ? reloj / this.mejor : 1
  }

  /** Tras cada toma; devuelve si tiene que estar puesto */
  toma(t: TomaFresco): boolean {
    if (t.reloj > 0 && (!this.mejor || t.reloj < this.mejor)) this.mejor = t.reloj
    if (this.activo) {
      if (++this.puesto >= this.esperar) {
        this.activo = false
        this.seguidas = this.desdeQuitar = 0
      }
      return this.activo
    }
    this.desdeQuitar++
    if (this.bloqueo > 0) {
      this.bloqueo--
      return false
    }
    const calor = this.calor(t.reloj)
    const caliente = (calor > CALIENTE && t.ocupacion > OCUPADO) || (calor > CALIENTE_JUSTO && t.ocupacion > MUY_OCUPADO)
    const noLlega = t.velocidad < LENTO && t.velocidad > PARADO && t.ocupacion > MUY_OCUPADO
    this.seguidas = caliente || noLlega ? this.seguidas + 1 : 0
    if (this.seguidas >= TOMAS) {
      this.esperar = this.desdeQuitar <= TOMAS_RECAE ? Math.min(TOMAS_PUESTO_MAXIMO, this.esperar * 2) : TOMAS_PUESTO
      this.activo = true
      this.puesto = 0
    }
    return this.activo
  }
}
