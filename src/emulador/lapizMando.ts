/**
 * La palanca derecha del mando como lápiz de la DS y la 3DS (v0.111.0, petición del usuario con el Kishi). La palanca
 * mueve un cursor por la pantalla táctil y se toca con el gatillo derecho o pulsando la propia palanca. El cursor se va
 * solo a los pocos segundos de no usarlo, y entonces esos dos botones vuelven a hacer lo suyo.
 */
import { MANDO } from './botones'
import type { ZonaTactil } from './pantallasDS'

/** Lo que se ve sin moverlo ni tocar, en ms */
export const MS_CURSOR = 4000
/** Con la palanca a fondo, los lados largos de la pantalla que recorre por segundo */
const VELOCIDAD = 1.15
/** Más fino con la palanca a medias, para apuntar */
const CURVA = 1.7
/** R3, la palanca derecha pulsada, en los botones estándar del mando */
export const PULSAR_DERECHA = 1 << 11
const TOCAN = MANDO.R2 | PULSAR_DERECHA

export interface PuntoLapiz {
  /** En la imagen que se ve, de 0 a 1; con `mini`, en la miniatura */
  x: number
  y: number
  tocando: boolean
  mini: boolean
}

export class LapizMando {
  /** Dónde está, de 0 a 1 en la pantalla táctil como se ve */
  private a = 0.5
  private b = 0.5
  private hasta = -1
  private antes = -1
  /** Botones que ahora son del lápiz: los que se han pulsado con el cursor a la vista, hasta soltarlos */
  tomados = 0
  private pulsados = 0
  private r3DelAtajo = false
  punto: PuntoLapiz | null = null

  /**
   * Los botones que le tocan (v0.195.0): R3 pulsada con Select es del atajo de cambiar de disposición hasta soltarla, aunque
   * se suelte antes Select. Si ya estaba tocando con ella, sigue siendo suya
   */
  sinAtajo(pulsados: number): number {
    if (!(pulsados & MANDO.R3)) this.r3DelAtajo = false
    else if (pulsados & MANDO.SELECT && !(this.tomados & MANDO.R3)) this.r3DelAtajo = true
    return this.r3DelAtajo ? pulsados & ~MANDO.R3 : pulsados
  }

  /** Lee el mando; true si ha cambiado algo (se ha movido, toca, suelta, aparece o se va) */
  leer(zona: ZonaTactil | null, [px, py]: readonly [number, number], pulsados: number, ahora: number): boolean {
    const dt = this.antes < 0 ? 0 : Math.min(50, Math.max(0, ahora - this.antes)) / 1000
    this.antes = ahora
    const nuevos = pulsados & ~this.pulsados
    this.pulsados = pulsados
    if (!zona) return this.quitar()
    const fuerza = Math.min(1, Math.hypot(px, py))
    const visible = ahora < this.hasta
    this.tomados &= pulsados
    if (visible) this.tomados |= nuevos & TOCAN
    if (fuerza > 0 || this.tomados) this.hasta = ahora + MS_CURSOR
    if (fuerza > 0) {
      // En lados largos por segundo, para que vaya igual de rápido en las dos direcciones
      const v = (VELOCIDAD * fuerza ** CURVA * dt) / fuerza
      const largo = Math.max(zona.ancho, zona.alto)
      this.a = Math.min(0.998, Math.max(0.002, this.a + (px * v * largo) / zona.ancho))
      this.b = Math.min(0.998, Math.max(0.002, this.b + (py * v * largo) / zona.alto))
    } else if (ahora >= this.hasta) return this.quitar()
    const p: PuntoLapiz = { x: zona.x + this.a * zona.w, y: zona.y + this.b * zona.h, tocando: this.tomados !== 0, mini: !!zona.mini }
    const q = this.punto
    this.punto = p
    return !q || q.x !== p.x || q.y !== p.y || q.tocando !== p.tocando || q.mini !== p.mini
  }

  /** Al parar el juego o quitarlo: sin cursor y sin tocar. True si lo había */
  quitar(): boolean {
    const habia = this.punto !== null
    this.punto = null
    this.hasta = -1
    this.tomados = 0
    return habia
  }
}
