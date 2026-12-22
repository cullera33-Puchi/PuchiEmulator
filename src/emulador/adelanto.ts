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
 */
import type { NucleoMotor } from './nucleo'

/** Lo que usa el adelanto de un núcleo */
export type NucleoEspejo = Pick<NucleoMotor, 'botones' | 'fotograma' | 'video' | 'audio' | 'guardarEstado' | 'cargarEstado' | 'opcion' | 'ponerMando' | 'ponerTrucos' | 'descargar'>

/** Fotogramas de ventaja como mucho: unos 250 ms a 60 por segundo */
export const MAX_ADELANTO = 15

/** Cada cuántos fotogramas se comprueba que el espejo acertó de verdad */
const COMPROBAR_CADA = 60

/** Pares de muestras en los que se disimula el salto del sonido al corregir (unos 2 ms) */
const PARES_EMPALME = 96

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

export class Adelanto {
  readonly espejo: NucleoEspejo
  private n: number
  /** Los botones con los que el espejo hizo los fotogramas que el juego aún no ha hecho, por orden */
  private supuestos: number[] = []
  private valido = false
  private cuenta = 0
  /** Comprobación en curso: la firma de la imagen del espejo y los fotogramas que faltan para verla en el juego */
  private espera: { firma: number; faltan: number } | null = null
  /** Última muestra que sonó, para empalmar al corregir */
  private ultimaI = 0
  private ultimaD = 0
  // Medidas para el registro
  correcciones = 0
  desajustes = 0

  constructor(espejo: NucleoEspejo, fotogramas: number) {
    this.espejo = espejo
    this.n = Math.max(1, Math.min(MAX_ADELANTO, fotogramas))
  }

  get fotogramas(): number {
    return this.n
  }

  ponerFotogramas(n: number): void {
    const nuevo = Math.max(1, Math.min(MAX_ADELANTO, n))
    if (nuevo === this.n) return
    this.n = nuevo
    this.olvidar()
  }

  /** Lo adelantado ya no vale (estado cargado, reinicio, trucos, avance rápido): se copia en el siguiente */
  olvidar(): void {
    this.valido = false
  }

  /**
   * El núcleo de verdad acaba de hacer un fotograma con los botones `enviada`. `previstos(k)` son los que se
   * suponen para dentro de `k` fotogramas (con turbo cambian solos). Devuelve si el espejo tiene imagen y su
   * sonido; null si no ha podido copiar el estado (sin memoria): se enseña lo del núcleo de verdad.
   */
  paso(real: Pick<NucleoMotor, 'guardarEstado' | 'video'>, enviada: number, previstos: (k: number) => number): { hayImagen: boolean; audio: Int16Array } | null {
    if (this.espera && --this.espera.faltan === 0) {
      // El juego ha llegado al fotograma que el espejo hizo antes: tienen que ser iguales, salvo que justo en
      // este haya cambiado un botón o se haya cargado un estado (v0.86.0; se contaba como un desajuste)
      if (this.valido && this.supuestos[0] === enviada && this.espera.firma !== firmaDe(real)) {
        this.desajustes++
        this.valido = false
      }
      this.espera = null
    }
    let hayImagen = false
    if (this.valido && this.supuestos.length === this.n && this.supuestos[0] === enviada) {
      this.supuestos.shift()
      hayImagen = this.hacer(previstos(this.n))
      return { hayImagen, audio: this.sonido(false) }
    }
    const estado = real.guardarEstado()
    if (!estado || !this.espejo.cargarEstado(estado)) {
      this.valido = false
      return null
    }
    this.correcciones++
    this.valido = false
    this.supuestos = []
    this.espera = null
    let audio = new Int16Array(0)
    for (let k = 1; k <= this.n; k++) {
      if (this.hacer(previstos(k))) hayImagen = true
      // El sonido se lee siempre (si no, se amontona); solo suena el del último fotograma
      audio = this.espejo.audio() as Int16Array<ArrayBuffer>
    }
    this.valido = true
    return { hayImagen, audio: this.sonido(true, audio) }
  }

  private hacer(botones: number): boolean {
    this.supuestos.push(botones)
    this.espejo.botones(botones)
    const hay = this.espejo.fotograma()
    if (!this.espera && this.valido && ++this.cuenta >= COMPROBAR_CADA) {
      this.cuenta = 0
      this.espera = { firma: firmaDe(this.espejo), faltan: this.n }
    }
    return hay
  }

  /**
   * El sonido del último fotograma del espejo. Al corregir, la onda no sigue justo donde iba: el salto se
   * reparte en unos 2 ms, que no se oye (sin ello, un chasquido con cada botón).
   */
  private sonido(corregido: boolean, dado?: Int16Array): Int16Array {
    let a = dado ?? this.espejo.audio()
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

  descargar(): void {
    this.espejo.descargar()
  }
}
