/**
 * Cómo se reparte lo que tarda cada tanda y qué pasa en las peores (v0.199.0), para «Rendimiento». Las medias de medio minuto no
 * dicen nada de un juego que va bien y rasca de vez en cuando: Super Smash Bros. salía a 8,4 ms por fotograma, con la mitad del
 * tiempo libre, y se notaba a saltos.
 */

/** Hasta dónde llega cada grupo, en ms; el último, lo que pase */
const GRUPOS = [8, 12, 16, 20, 25, 33, 50, 100] as const

/** Una tanda que pasa de aquí se apunta con lo que ha pasado en ella */
const MS_LENTA = 20

/** Las peores que van al registro */
const PEORES = 6

export interface Lenta {
  /** Segundos desde que empezó la medida */
  seg: number
  ms: number
  /** En qué: el juego, sacar la imagen y mandarla */
  juego: number
  pintar: number
  enviar: number
  /** Lo que ha hecho el núcleo en ella, por su nombre */
  causas?: Readonly<Record<string, number>>
}

export class Parones {
  private grupos = new Array<number>(GRUPOS.length + 1).fill(0)
  private lentas: Lenta[] = []
  private desde = 0

  apuntar(ahora: number, ms: number, datos: () => Omit<Lenta, 'seg' | 'ms'>): void {
    this.desde ||= ahora - ms
    let g = GRUPOS.findIndex((x) => ms < x)
    if (g < 0) g = GRUPOS.length
    this.grupos[g]++
    if (ms < MS_LENTA) return
    if (this.lentas.length === PEORES) {
      const menor = this.lentas.reduce((m, x, i) => (x.ms < this.lentas[m].ms ? i : m), 0)
      if (this.lentas[menor].ms >= ms) return
      this.lentas.splice(menor, 1)
    }
    this.lentas.push({ seg: (ahora - this.desde) / 1000, ms, ...datos() })
  }

  /** Lo apuntado desde la última vez, en texto, y empieza de nuevo */
  tomar(): { reparto?: string; peores?: string } {
    const total = this.grupos.reduce((a, b) => a + b, 0)
    const r = total ? { reparto: textoReparto(this.grupos), ...(this.lentas.length ? { peores: this.lentas.map(textoLenta).join(' | ') } : {}) } : {}
    this.grupos = new Array<number>(GRUPOS.length + 1).fill(0)
    this.lentas = []
    this.desde = 0
    return r
  }
}

/** «<8: 120, <12: 300, >100: 2»: cuántas tandas han tardado eso */
function textoReparto(grupos: readonly number[]): string {
  return grupos
    .map((n, i) => (n ? `${i < GRUPOS.length ? `<${GRUPOS[i]}` : `>${GRUPOS[GRUPOS.length - 1]}`}: ${n}` : ''))
    .filter(Boolean)
    .join(', ')
}

const corto = (x: number): number => Math.round(x * (Math.abs(x) < 10 ? 10 : 1)) / (Math.abs(x) < 10 ? 10 : 1)

/** «a los 12,3 s, 371 ms: juego 340, pintar 2, enviar 29, traducir 40» */
function textoLenta(l: Lenta): string {
  const causas = Object.entries(l.causas ?? {}).filter(([, v]) => corto(v) !== 0)
  const partes = [['juego', l.juego] as const, ['pintar', l.pintar] as const, ['enviar', l.enviar] as const, ...causas]
  return `${corto(l.seg)} s, ${corto(l.ms)} ms: ${partes.map(([k, v]) => `${k} ${corto(v)}`).join(', ')}`
}
