/**
 * Cuántas pantallas tiene que durar cada imagen de un juego de PlayStation 2 (v0.110.0). Algunos no esperan a la pantalla:
 * miden el tiempo que pasa y dibujan tan rápido como pueden. Los Simpson: Hit & Run hacía dos imágenes por pantalla, la
 * mitad para nada. A esos se les puede pedir menos imágenes sin que vayan más despacio, y es lo que les falta para llegar
 * a su velocidad en el iPhone.
 *
 * Con 0 no se toca al juego, y así empiezan todos. Si durante unos segundos hace muchas imágenes de más en la misma
 * pantalla, no la espera: con 1 deja de hacerlas y, si aun así el iPhone no llega, 2 (25 o 30 imágenes por segundo) y,
 * como mucho, 3. A los que sí la esperan no se les toca nunca, aunque no lleguen.
 *
 * Con «Ahorrar batería» (v0.122.0) solo se enseñan 25 o 30 por segundo: las demás tampoco se hacen, 2 como poco.
 *
 * Hay juegos que esperan a la pantalla pero cuentan las que pasan, y no van más despacio con la mitad de imágenes (v0.166.0,
 * `seAdapta`): con el ahorro también se les frena, y todo su trabajo baja a la mitad, no solo el dibujo. Desde fuera no se
 * distinguen de los que avanzan un paso fijo en cada imagen, que irían a cámara lenta: solo los comprobados con sus guardados
 */
export interface TandaImagenes {
  /** Imágenes que ha enseñado el juego, y las que ha hecho de más en la misma pantalla */
  imagenes: number
  repetidas: number
  /** Parte de cada pantalla que ha estado ocupado el hilo que más trabaja: 1, entera */
  carga: number
}

/** Con más, no llega: hay que contar con los ratos cargados */
const LLENO = 0.88
/** Con esto no hay duda; por debajo, dos tandas seguidas: un parón suelto (al girar el iPhone) no cuenta (v0.113.0) */
const DESBORDADO = 1.25
/** Lo que se calcula que ocuparía con una imagen más a menudo, para volver a hacerlas */
const HOLGADO = 0.8
const TANDAS_HOLGADAS = 4
const MAX_HOLGADAS = 32
/**
 * Parte del trabajo que no depende de las imágenes: el juego, el sonido. En Los Simpson, en el iPhone, hacer una por pantalla
 * ocupaba el 56 % y una cada dos el 41 %; contando con que costaba el doble, se quedaba a la mitad con tiempo de sobra (v0.113.0)
 */
const FIJO = 0.4
/** Si al volver a hacerlas no se llega en este tiempo, la próxima vez se espera el doble */
const TANDAS_PRUEBA = 6
/** Imágenes de más, por imagen, con las que se sabe que no espera a la pantalla. Una suelta puede ser de un cambio de escena */
const REPETIDAS = 0.2
const TANDAS_REPETIDAS = 3

/** Los que cuentan el tiempo que pasa: su código de disco, en cada región */
const SE_ADAPTAN = new Set([
  // Jak and Daxter: The Precursor Legacy (Europa y Estados Unidos)
  'SCES50361',
  'SCUS97124',
  // X-Men Origins: Wolverine (Europa y Estados Unidos; v0.168.0)
  'SLES55494',
  'SLES55495',
  'SLUS21880',
])
export const seAdapta = (serie: string): boolean => SE_ADAPTAN.has(serie)

/** Con esto de más, el núcleo frena también las imágenes que llegan justo al empezar la pantalla (PuchiImagen) */
const TODAS = 256

export class PasoImagenes {
  paso = 0
  /** El juego no espera a la pantalla */
  suelto = false
  /** La espera, pero cuenta las que pasan (`seAdapta`) */
  adaptable = false
  private repetidas = 0
  private holgadas = 0
  private llenas = 0
  private esperar = TANDAS_HOLGADAS
  private desdeSubir = Infinity
  private maximo: number
  private minimo = 1

  /** Con un máximo de 1 se hacen todas las que se ven */
  constructor(maximo = 3) {
    this.maximo = maximo
  }

  /** «Ahorrar batería»: una imagen cada dos pantallas como mucho. Devuelve el paso que toca */
  ahorrar(activo: boolean): number {
    this.minimo = activo ? 2 : 1
    if (this.adaptable && !this.suelto) this.paso = activo ? TODAS + 2 : 0
    // Al quitarlo, las tandas siguientes vuelven a la de antes si el iPhone llega; con «Todas», ya
    if (this.suelto) this.paso = Math.max(this.minimo, activo ? this.paso : Math.min(this.paso, this.maximo))
    return this.paso
  }

  /** Tras cada tanda de unos dos segundos; devuelve el paso que toca */
  tanda(t: TandaImagenes): number {
    if (!this.suelto) {
      this.repetidas = t.imagenes >= 10 && t.repetidas / t.imagenes > REPETIDAS ? this.repetidas + 1 : 0
      this.suelto = this.repetidas >= TANDAS_REPETIDAS
      if (!this.suelto) return this.paso
      return (this.paso = this.minimo)
    }
    this.desdeSubir++
    if (t.carga > LLENO) {
      this.holgadas = 0
      if (++this.llenas < 2 && t.carga < DESBORDADO) return this.paso
      this.llenas = 0
      if (this.paso < this.maximo) {
        this.paso++
        if (this.desdeSubir <= TANDAS_PRUEBA) this.esperar = Math.min(MAX_HOLGADAS, this.esperar * 2)
        this.desdeSubir = Infinity
      }
      return this.paso
    }
    this.llenas = 0
    if (this.paso > this.minimo && t.carga * (FIJO + ((1 - FIJO) * this.paso) / (this.paso - 1)) < HOLGADO) {
      if (++this.holgadas >= this.esperar) {
        this.holgadas = 0
        this.paso--
        this.desdeSubir = 0
      }
    } else this.holgadas = 0
    // Un buen rato sin problemas: se vuelve a probar pronto
    if (this.desdeSubir > MAX_HOLGADAS && this.desdeSubir !== Infinity) {
      this.esperar = TANDAS_HOLGADAS
      this.desdeSubir = Infinity
    }
    return this.paso
  }
}
