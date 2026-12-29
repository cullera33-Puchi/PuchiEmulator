/**
 * La imagen, a tiempo para el refresco de la pantalla (v0.174.0). La consola hace 59,94 campos por segundo y la pantalla
 * 60 refrescos: con el reloj del hilo a su aire, cada imagen llegaba en un momento distinto y esperaba al siguiente refresco
 * entre 0 y 16,7 ms (8 de media), y cada 17 segundos se repetía o se perdía una. Aquí la página mira cuánto espera cada imagen y
 * le dice al hilo cuánto tiene que correrse para que lleguen justo antes. El juego va un 0,1 % más rápido, lo que hay de 59,94 a 60.
 */

/** Lo que tiene que sobrar entre la imagen y el refresco: lo justo para que las que se retrasan un poco también lleguen */
const MS_SOBRA_MINIMA = 1.5
const OBJETIVO_MINIMO = 3
const OBJETIVO_MAXIMO = 8
const IMAGENES_MINIMAS = 12
const MS_PULSO_VIEJO = 1500

export interface CorreccionFase {
  /** Cuánto más tarde (o más pronto, en negativo) deben llegar las imágenes, en ms */
  error: number
  /** Un refresco de la pantalla, en ms */
  periodo: number
}

export class FasePantalla {
  /** GameCube solo corrige frente a pantallas de 60 refrescos (o 120: la imagen sale en uno de cada dos) */
  private readonly periodo = 1000 / 60
  private ultimoPulso = -Infinity
  private esperas: number[] = []
  private objetivo = 5
  private ultima: { espera: number; objetivo: number } | null = null


  /** Un refresco de la pantalla (la hora que da requestAnimationFrame) */
  pulso(t: number): void {
    this.ultimoPulso = t
  }

  /** Una imagen puesta en la pantalla: cuánto falta para el siguiente refresco */
  imagen(t: number): void {
    if (t - this.ultimoPulso > MS_PULSO_VIEJO || this.esperas.length >= 240) return
    const desde = (t - this.ultimoPulso) % this.periodo
    this.esperas.push(this.periodo - (desde < 0 ? desde + this.periodo : desde))
  }

  /** Lo que hay que corregir según las últimas imágenes, y empieza otra cuenta; null si aún no se sabe */
  corregir(): CorreccionFase | null {
    if (this.esperas.length < IMAGENES_MINIMAS) return null
    // Una imagen que llega justo tarde espera casi un refresco entero: se mira alrededor de lo que se busca
    const medio = this.periodo / 2
    const error = this.esperas.map((e) => {
      const d = e - this.objetivo
      return d > medio ? d - this.periodo : d <= -medio ? d + this.periodo : d
    })
    error.sort((a, b) => a - b)
    this.esperas = []
    const mediana = error[error.length >> 1]
    // Cuanto más desiguales, más margen: que nueve de cada diez lleguen con lo mínimo de sobra
    const retraso = mediana - error[Math.floor(error.length * 0.1)]
    const quiere = Math.max(OBJETIVO_MINIMO, Math.min(OBJETIVO_MAXIMO, retraso + MS_SOBRA_MINIMA))
    this.ultima = { espera: mediana + this.objetivo, objetivo: this.objetivo }
    const corregido = mediana + this.objetivo
    this.objetivo += (quiere - this.objetivo) * 0.3
    return { error: corregido - this.objetivo, periodo: this.periodo }
  }

  /** Para el registro: lo que esperan las imágenes a la pantalla y lo que se busca */
  medida(): { espera: number; objetivo: number } | null {
    return this.ultima
  }

  olvidar(): void {
    this.esperas = []
    this.ultimoPulso = -Infinity
  }
}

/** Lo que se corre el reloj en cada campo como mucho, en ms: un 0,4 %, que no se oye */
const PASO_MAXIMO = 0.065

/** El lado del hilo: reparte la corrección entre los campos siguientes */
export class DerivaReloj {
  private pendiente = 0
  private periodo = 0

  poner(c: CorreccionFase): void {
    this.pendiente = c.error
    this.periodo = c.periodo
  }

  quitar(): void {
    this.pendiente = 0
    this.periodo = 0
  }

  /** Lo que hay que sumar al reloj tras un campo de `paso` ms */
  campo(paso: number): number {
    if (!this.periodo) return 0
    const deriva = this.periodo - paso
    // Solo si la consola va casi al ritmo de la pantalla (no los juegos europeos a 50)
    if (Math.abs(deriva) > paso * 0.004) return 0
    const parte = Math.max(-PASO_MAXIMO, Math.min(PASO_MAXIMO, this.pendiente))
    this.pendiente -= parte
    return deriva + parte
  }
}

/**
 * Lo que falta para leer el mando otra vez: a la hora buena de cada fotograma y a la mitad (dos por fotograma, como antes cada 8 ms).
 * La hora buena puede ser de una tanda que ya ha empezado: se cuenta la siguiente
 */
export function esperaLectura(ahora: number, buena: number, paso: number): number {
  const medio = paso / 2
  const falta = (((buena - ahora) % medio) + medio) % medio
  // Lo que falte muy poco ya se ha leído ahora; Safari no baja de 4 ms entre temporizadores seguidos
  return falta < 2 ? falta + medio : falta
}

export function medidaFase(m: { espera: number; objetivo: number } | null): Record<string, number> {
  return m ? { msEsperaPantalla: Math.round(m.espera * 10) / 10, msEsperaBuscada: Math.round(m.objetivo * 10) / 10 } : {}
}
