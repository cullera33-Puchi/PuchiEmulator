/**
 * La imagen, a tiempo para el refresco de la pantalla (v0.174.0). La consola hace 59,94 campos por segundo y la pantalla
 * 60 refrescos: con el reloj del hilo a su aire, cada imagen llegaba en un momento distinto y esperaba al siguiente refresco
 * entre 0 y 16,7 ms (8 de media), y cada 17 segundos se repetía o se perdía una. Aquí la página mira cuánto espera cada imagen y
 * le dice al hilo cuánto tiene que correrse para que lleguen justo antes. El juego va un 0,1 % más rápido, lo que hay de 59,94 a 60.
 *
 * Con la pantalla a 120 (v0.175.0) cada imagen tiene que durar dos refrescos, y solo valen los pares. Con uno suelto cada medio
 * segundo no se sabe si es par, y la referencia saltaba 8 ms de una vez a otra: unas imágenes duraban un refresco y otras tres, y
 * se veía peor que a 60 (registro del usuario). Ahora se miran dos seguidos, que dicen a cuánto va la pantalla, y se sigue siempre
 * con los mismos. Una imagen que llega antes del refresco impar espera al suyo (`imagen` devuelve true).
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

interface Medida {
  espera: number
  objetivo: number
  hz: number
  guardadas: number
  tardes: number
}

export class FasePantalla {
  /** Solo frente a pantallas de 60 refrescos, o de 120: la imagen sale en uno de cada dos */
  private readonly periodo = 1000 / 60
  private ultimoPulso = -Infinity
  /** La pantalla va a 120: entre dos refrescos buenos hay uno que no lo es */
  private doble = false
  /** Dos refrescos seguidos separados como a 60 pueden ser uno perdido a 120: hacen falta dos medidas */
  private sencillas = 0
  /** Para el registro, desde la última vez: imágenes que han esperado a su refresco y las que lo han perdido */
  private cuentas = { guardadas: 0, tardes: 0 }
  /** El refresco bueno para el que fue la última imagen, y cuántos había desde la anterior: uno a 60 imágenes, dos a 30 */
  private ultimoBueno = -Infinity
  private cada = 1
  private esperas: number[] = []
  private objetivo = 5
  private ultima: { espera: number; objetivo: number } | null = null

  /**
   * Un refresco de la pantalla (la hora que da requestAnimationFrame) y lo que ha tardado el siguiente. Si la pantalla no va a 60
   * ni a 120 (o se ha saltado uno), no sirve de referencia
   */
  pulso(t: number, intervalo: number): void {
    const doble = Math.abs(intervalo - this.periodo / 2) < 2
    if (!doble && Math.abs(intervalo - this.periodo) > 2) return
    this.sencillas = doble ? 0 : this.sencillas + 1
    if (this.doble && this.sencillas === 1) return
    if (doble && this.doble && t - this.ultimoPulso < MS_PULSO_VIEJO * 4) {
      // Los mismos que hasta ahora: si este cae a mitad, el bueno es el siguiente
      const desde = (t - this.ultimoPulso) % this.periodo
      if (desde > this.periodo / 4 && desde < (this.periodo * 3) / 4) t += this.periodo / 2
    }
    this.doble = doble
    this.ultimoPulso = t
  }

  /**
   * Llega una imagen. True si hay que guardarla hasta pasado el refresco siguiente (`esBueno`): con la pantalla a 120, si ese es el
   * impar y esta imagen es para el que viene después. Si ya le tocaba en el bueno que acaba de pasar, llega tarde y va cuanto antes
   */
  imagen(t: number): boolean {
    if (t - this.ultimoPulso > MS_PULSO_VIEJO) return false
    const desde = (((t - this.ultimoPulso) % this.periodo) + this.periodo) % this.periodo
    const pasado = t - desde
    if (this.esperas.length < 240) this.esperas.push(this.periodo - desde)
    const antesDelImpar = this.doble && desde < this.periodo / 2
    const tarde = antesDelImpar && pasado - this.ultimoBueno > (this.cada - 0.5) * this.periodo
    const suyo = tarde ? pasado : pasado + this.periodo
    const hay = Math.round((suyo - this.ultimoBueno) / this.periodo)
    this.cada = hay >= 1 && hay <= 4 ? hay : 1
    this.ultimoBueno = suyo
    if (tarde) this.cuentas.tardes++
    else if (antesDelImpar) this.cuentas.guardadas++
    return antesDelImpar && !tarde
  }

  /** Si ese refresco es de los buenos: lo que se pinta en él sale en la pantalla a su hora */
  esBueno(t: number): boolean {
    const desde = (((t - this.ultimoPulso) % this.periodo) + this.periodo) % this.periodo
    return !this.doble || desde < this.periodo / 4 || desde > (this.periodo * 3) / 4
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
    // Cuanto más desiguales, más margen: que 19 de cada 20 lleguen con lo mínimo de sobra (v0.177.0; antes, nueve de cada diez, y
    // en el iPhone llegaban tarde entre un 4 y un 15 %: cada una sale un refresco después, 8 ms, y se nota como un tirón)
    const retraso = mediana - error[Math.floor(error.length * 0.05)]
    const quiere = Math.max(OBJETIVO_MINIMO, Math.min(OBJETIVO_MAXIMO, retraso + MS_SOBRA_MINIMA))
    this.ultima = { espera: mediana + this.objetivo, objetivo: this.objetivo }
    const corregido = mediana + this.objetivo
    // El margen sube deprisa y baja despacio
    this.objetivo += (quiere - this.objetivo) * (quiere > this.objetivo ? 0.5 : 0.1)
    return { error: corregido - this.objetivo, periodo: this.periodo }
  }

  /** Para el registro: lo que esperan las imágenes a la pantalla y lo que se busca */
  medida(): Medida | null {
    if (!this.ultima) return null
    const m = { ...this.ultima, hz: this.doble ? 120 : 60, ...this.cuentas }
    this.cuentas = { guardadas: 0, tardes: 0 }
    return m
  }

  olvidar(): void {
    this.esperas = []
    this.ultimoPulso = -Infinity
    this.ultimoBueno = -Infinity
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

export function medidaFase(m: Medida | null): Record<string, number> {
  return m ? { msEsperaPantalla: Math.round(m.espera * 10) / 10, msEsperaBuscada: Math.round(m.objetivo * 10) / 10, acompasadaA: m.hz, imagenesGuardadas: m.guardadas, imagenesTarde: m.tardes } : {}
}
