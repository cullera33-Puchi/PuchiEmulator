/**
 * Cuántas pantallas tiene que durar cada imagen de un juego de PlayStation 2 (v0.110.0). Algunos no esperan a la pantalla:
 * miden el tiempo que pasa y dibujan tan rápido como pueden. Los Simpson: Hit & Run hacía dos imágenes por pantalla, la
 * mitad para nada. A esos se les puede pedir menos imágenes sin que vayan más despacio, y es lo que les falta para llegar
 * a su velocidad en el iPhone.
 *
 * Con 0 no se toca al juego, y así empiezan todos. Si durante unos segundos hace muchas imágenes de más en la misma
 * pantalla, no la espera: con 1 deja de hacerlas y, si aun así el iPhone no llega, 2 (25 o 30 imágenes por segundo) y,
 * como mucho, 3. A los que sí la esperan no se les toca nunca, aunque no lleguen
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
/** Lo que se calcula que ocuparía con una imagen más a menudo, para volver a hacerlas */
const HOLGADO = 0.7
const TANDAS_HOLGADAS = 4
/** Imágenes de más, por imagen, con las que se sabe que no espera a la pantalla. Una suelta puede ser de un cambio de escena */
const REPETIDAS = 0.2
const TANDAS_REPETIDAS = 3

export class PasoImagenes {
  paso = 0
  /** El juego no espera a la pantalla */
  suelto = false
  private repetidas = 0
  private holgadas = 0
  private maximo: number

  /** Con un máximo de 1 se hacen todas las que se ven */
  constructor(maximo = 3) {
    this.maximo = maximo
  }

  /** Tras cada tanda de unos dos segundos; devuelve el paso que toca */
  tanda(t: TandaImagenes): number {
    if (!this.suelto) {
      this.repetidas = t.imagenes >= 10 && t.repetidas / t.imagenes > REPETIDAS ? this.repetidas + 1 : 0
      this.suelto = this.repetidas >= TANDAS_REPETIDAS
      if (!this.suelto) return this.paso
      return (this.paso = 1)
    }
    if (t.carga > LLENO) {
      this.holgadas = 0
      if (this.paso < this.maximo) this.paso++
    } else if (this.paso > 1 && (t.carga * this.paso) / (this.paso - 1) < HOLGADO) {
      if (++this.holgadas >= TANDAS_HOLGADAS) {
        this.holgadas = 0
        this.paso--
      }
    } else this.holgadas = 0
    return this.paso
  }
}
