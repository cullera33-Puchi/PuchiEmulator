/**
 * El pack de texturas en HD de un juego de PlayStation (v0.104.0), en el hilo del motor: abre su .zip, reparte las
 * imágenes que hacen falta entre dos hilos (`texturasPsx.worker.ts`) y se las da a `TexturasPsx`, que las pone.
 */
import type { IndicePsx } from '../lib/packsPsx'
import type { TexturasPsx } from './texturasPsx'

export type OrdenTexturasPsx = { abrir: File; raiz: string; indice: boolean } | { id: number; donde: number; ocupa: number; metodo: number; marcada: boolean; ancho: number; alto: number }
export type RespuestaTexturasPsx = { indice: IndicePsx } | { id: number; datos: ArrayBuffer | null; ms: number; error?: string } | { error: string }

/** En cada hilo a la vez: una preparándose y otra esperando */
const POR_HILO = 2
const MS_INDICE = 20_000

export class PackPsx {
  private readonly hilos: { w: Worker; dentro: number }[]
  private texturas: TexturasPsx | null = null
  private ind: IndicePsx | null = null
  private ms = 0
  private preparadas = 0
  private fallo = ''

  private constructor(hilos: Worker[]) {
    this.hilos = hilos.map((w) => ({ w, dentro: 0 }))
  }

  /** El índice tarda más cuantas más imágenes lleva: con 88.000, menos de un segundo */
  static async abrir(
    fichero: File,
    raiz: string,
    crearHilo: () => Worker = () => new Worker(new URL('./texturasPsx.worker.ts', import.meta.url), { type: 'module' }),
  ): Promise<{ pack: PackPsx; indice: IndicePsx }> {
    const hilos = [crearHilo(), crearHilo()]
    const pack = new PackPsx(hilos)
    try {
      const indice = await new Promise<IndicePsx>((resolver, rechazar) => {
        const tope = setTimeout(() => rechazar(new Error('el pack tarda demasiado en abrirse')), MS_INDICE)
        pack.hilos.forEach((h, i) => {
          h.w.onmessage = (e: MessageEvent<RespuestaTexturasPsx>) => {
            if ('indice' in e.data) {
              clearTimeout(tope)
              resolver(e.data.indice)
            } else if ('id' in e.data) pack.recibir(h, e.data)
            else {
              pack.fallo ||= e.data.error
              rechazar(new Error(e.data.error))
            }
          }
          h.w.onerror = (e) => {
            e.preventDefault()
            pack.fallo ||= e.message || 'el hilo no ha arrancado'
            rechazar(new Error(pack.fallo))
          }
          h.w.postMessage({ abrir: fichero, raiz, indice: i === 0 } satisfies OrdenTexturasPsx)
        })
      })
      pack.ind = indice
      return { pack, indice }
    } catch (e) {
      pack.cerrar()
      throw e
    }
  }

  usar(t: TexturasPsx): void {
    this.texturas = t
  }

  private recibir(h: { dentro: number }, r: { id: number; datos: ArrayBuffer | null; ms: number; error?: string }): void {
    h.dentro--
    this.ms += r.ms
    this.preparadas++
    if (r.error) this.fallo ||= r.error
    this.texturas?.llega(r.id, r.datos && new Uint8Array(r.datos))
    this.pedir()
  }

  /** Después de cada fotograma: lo que ha hecho falta, a los hilos */
  pedir(): void {
    const t = this.texturas
    const ind = this.ind
    if (!t || !ind) return
    while (t.pedidas.size) {
      const h = this.hilos[0].dentro <= this.hilos[1].dentro ? this.hilos[0] : this.hilos[1]
      if (h.dentro >= POR_HILO) return
      const id = t.siguiente()
      if (id === null) return
      h.dentro++
      h.w.postMessage({ id, donde: ind.donde[id], ocupa: ind.ocupa[id], metodo: ind.metodo[id], marcada: (ind.modo[id] & 4) !== 0, ancho: ind.caja[id * 4 + 2], alto: ind.caja[id * 4 + 3] } satisfies OrdenTexturasPsx)
    }
  }

  /** Para «Rendimiento», en el registro */
  medida(): Record<string, number | string> {
    const t = this.texturas
    return {
      hdPuestas: t?.puestas ?? 0,
      hdPendientes: t?.esperando ?? 0,
      hdImagenes: this.preparadas,
      hdMs: this.preparadas ? Math.round(this.ms / this.preparadas) : 0,
      ...(t?.fallidas ? { hdFallidas: t.fallidas } : {}),
      ...(this.fallo ? { hdFallo: this.fallo.slice(0, 80) } : {}),
    }
  }

  cerrar(): void {
    for (const h of this.hilos) h.w.terminate()
    this.texturas = null
  }
}
