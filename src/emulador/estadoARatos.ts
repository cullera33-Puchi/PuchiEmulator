/**
 * Un estado guardado con el juego en marcha (v0.165.0, PlayStation 2; v0.235.0, también GameCube): el núcleo solo copia el momento, que
 * es lo único que tiene que esperar el juego, y lo comprime después a ratos de unos milisegundos. Solo tiene sitio para una copia.
 */
export class EstadoARatos {
  private copiando = false
  private copia: Uint8Array | null | undefined
  private readonly pasos: {
    /** Copia el momento; false si no se puede */
    copiar(): boolean
    /** Comprime durante `ms` como mucho: 1, ya está; 0, falta; otra cosa, no se puede */
    comprimir(ms: number): number
    recoger(): Uint8Array | null
    /** Suelta lo que tenga el núcleo; `aMedias`, sin haber acabado de comprimirlo */
    soltar(aMedias: boolean): void
  }

  constructor(pasos: EstadoARatos['pasos']) {
    this.pasos = pasos
  }

  copiar(): boolean {
    this.acabar()
    if (!this.pasos.copiar()) {
      this.pasos.soltar(true)
      return false
    }
    this.copia = undefined
    this.copiando = true
    return true
  }

  /** El estado entero; undefined si aún falta; null si no se ha podido */
  seguir(ms: number): Uint8Array | null | undefined {
    if (!this.copiando) {
      const hecha = this.copia ?? null
      this.copia = undefined
      return hecha
    }
    const r = this.pasos.comprimir(ms)
    if (r === 0) return undefined
    this.copiando = false
    try {
      return r === 1 ? this.pasos.recoger() : null
    } finally {
      this.pasos.soltar(false)
    }
  }

  /** Antes de otro estado, el que esté a medias se acaba y se guarda aquí, para quien lo esté recogiendo */
  acabar(): void {
    while (this.copiando) this.copia = this.seguir(60_000)
  }

  /** La ya acabada que aún no han recogido, para que otro estado no la pise; y ponerla otra vez */
  sacar(): Uint8Array | null | undefined {
    const c = this.copia
    this.copia = undefined
    return c
  }
  dejar(copia: Uint8Array | null | undefined): void {
    this.copia = copia
  }

  /** La copia que ya no hace falta */
  olvidar(): void {
    if (this.copiando) this.pasos.soltar(true)
    this.copiando = false
    this.copia = undefined
  }
}
