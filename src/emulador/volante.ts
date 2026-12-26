/**
 * El iPhone como volante (v0.160.0, petición del usuario para Gran Turismo 4): se gira el iPhone en el plano de la
 * pantalla y eso mueve la palanca izquierda a los lados. Sale de hacia dónde cae la gravedad vista desde la pantalla,
 * que no se va desviando con el tiempo como el giroscopio solo. En el iPhone, `accelerationIncludingGravity` menos
 * `acceleration` es la gravedad ya filtrada con el giroscopio, así que no hay que suavizarla.
 *
 * Todo va por diferencias de ángulo: da igual que Safari dé la gravedad con el signo cambiado respecto al resto de
 * navegadores, en qué lado del iPhone quede la isla y que la pantalla la gire iOS o la app.
 */

/** Grados a cada lado para el giro completo */
export const GRADOS_VOLANTE = [20, 30, 45] as const
export type GradosVolante = (typeof GRADOS_VOLANTE)[number]

/** Grados alrededor del centro que no giran, para ir recto sin tener que clavarlo */
export const MUERTA_VOLANTE = 1.5
/** Con la pantalla casi mirando al techo la gravedad ya no dice cuánto se ha girado: ahí el volante se va soltando */
const PLANO = 0.12
const DE_PIE = 0.25
/** Girado más de esto y durante este rato, no es una curva: se está sujetando el iPhone de otra forma */
const GRADOS_OTRA_POSTURA = 70
const MS_OTRA_POSTURA = 2000
/** Pasos por lado: menos mensajes al hilo del juego por el temblor de las manos */
const PASOS = 128

export interface Lectura {
  x?: number | null
  y?: number | null
  z?: number | null
}

/** De -180 a 180 */
const vuelta = (g: number) => ((((g + 180) % 360) + 360) % 360) - 180

/** El giro de la palanca (de -1 a 1) con el iPhone girado `grados` (a la derecha, positivo) */
export function giroVolante(grados: number, tope: number): number {
  const g = Math.abs(grados)
  if (g <= MUERTA_VOLANTE) return 0
  return Math.sign(grados) * Math.min(1, (g - MUERTA_VOLANTE) / (tope - MUERTA_VOLANTE))
}

/** La cuenta, sin el sensor: de las lecturas al giro de la palanca */
export class CuentaVolante {
  /** Ángulo de la gravedad en la pantalla cuando se va recto; NaN hasta la primera lectura buena */
  private centro = NaN
  private angulo = NaN
  private desde = -1
  /** Grados girados ahora, a la derecha en positivo */
  grados = 0
  /** De 0 a 1: cuánto cuenta, según lo levantada que está la pantalla */
  fuerza = 0

  leer(conGravedad: Lectura, sinGravedad: Lectura | null | undefined, ahora: number): void {
    const x = (conGravedad.x ?? 0) - (sinGravedad?.x ?? 0)
    const y = (conGravedad.y ?? 0) - (sinGravedad?.y ?? 0)
    const z = (conGravedad.z ?? 0) - (sinGravedad?.z ?? 0)
    const total = Math.hypot(x, y, z)
    if (!(total > 0)) return
    const enPantalla = Math.hypot(x, y) / total
    this.fuerza = Math.max(0, Math.min(1, (enPantalla - PLANO) / (DE_PIE - PLANO)))
    if (!this.fuerza) return
    this.angulo = (Math.atan2(y, x) * 180) / Math.PI
    if (Number.isNaN(this.centro)) this.centro = this.recto()
    this.grados = vuelta(this.angulo - this.centro)
    if (Math.abs(this.grados) < GRADOS_OTRA_POSTURA) this.desde = -1
    else if (this.desde < 0) this.desde = ahora
    else if (ahora - this.desde >= MS_OTRA_POSTURA) {
      this.desde = -1
      this.centro = this.recto()
      this.grados = vuelta(this.angulo - this.centro)
    }
  }

  /** El lado del iPhone que ahora queda más hacia abajo: con él horizontal se va recto */
  private recto(): number {
    return Math.round(this.angulo / 90) * 90
  }

  /** La postura de ahora pasa a ser la de ir recto */
  centrar(): boolean {
    if (Number.isNaN(this.angulo)) return false
    this.centro = this.angulo
    this.grados = 0
    this.desde = -1
    return true
  }

  valor(tope: number): number {
    return Math.round(giroVolante(this.grados, tope) * this.fuerza * PASOS) / PASOS
  }
}

export type PermisoVolante = 'si' | 'no' | 'falta-tocar' | 'sin-sensor'

type ConPermiso = { requestPermission?: () => Promise<string> }

let pidiendo: Promise<PermisoVolante> | null = null

/** Pide leer el movimiento. En Safari hace falta un toque la primera vez que se pide desde que se abrió la app */
export function pedirMovimiento(): Promise<PermisoVolante> {
  // Con la pregunta del iPhone a la vista no se hace otra
  return (pidiendo ??= pedir().finally(() => {
    pidiendo = null
  }))
}

async function pedir(): Promise<PermisoVolante> {
  if (typeof DeviceMotionEvent === 'undefined') return 'sin-sensor'
  const preguntar = (DeviceMotionEvent as unknown as ConPermiso).requestPermission
  if (!preguntar) return 'si'
  try {
    return (await preguntar.call(DeviceMotionEvent)) === 'granted' ? 'si' : 'no'
  } catch {
    return 'falta-tocar'
  }
}

/** Uno para toda la app: el juego lo enciende y la hoja de «Mando» enseña cuánto se ha girado */
export class Volante {
  private readonly cuenta = new CuentaVolante()
  private readonly oyentes = new Set<() => void>()
  private encendido = false
  /** Lecturas recibidas desde que se encendió, y si traen la gravedad filtrada (para el registro) */
  lecturas = 0
  filtrada = false

  encender(): void {
    if (this.encendido) return
    this.encendido = true
    this.lecturas = 0
    this.filtrada = false
    window.addEventListener('devicemotion', this.alMoverse)
  }

  apagar(): void {
    if (!this.encendido) return
    this.encendido = false
    window.removeEventListener('devicemotion', this.alMoverse)
  }

  private readonly alMoverse = (e: DeviceMotionEvent) => {
    if (!e.accelerationIncludingGravity) return
    this.lecturas++
    this.filtrada ||= !!(e.acceleration && (e.acceleration.x || e.acceleration.y || e.acceleration.z))
    this.cuenta.leer(e.accelerationIncludingGravity, e.acceleration, performance.now())
    for (const f of this.oyentes) f()
  }

  /** Avisa con cada lectura; devuelve cómo dejar de hacerlo */
  escuchar(f: () => void): () => void {
    this.oyentes.add(f)
    return () => this.oyentes.delete(f)
  }

  centrar(): boolean {
    const hecho = this.cuenta.centrar()
    for (const f of this.oyentes) f()
    return hecho
  }

  valor(tope: number): number {
    return this.cuenta.valor(tope)
  }

  get grados(): number {
    return this.cuenta.grados
  }
}

export const volante = new Volante()
