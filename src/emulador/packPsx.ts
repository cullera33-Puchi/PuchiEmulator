/**
 * El pack de texturas en HD de un juego de PlayStation (v0.104.0), en el hilo del motor: abre su .zip, reparte las
 * imágenes que hacen falta entre dos hilos (`texturasPsx.worker.ts`) y se las da a `TexturasPsx`, que las pone.
 */
import type { IndicePsx } from '../lib/packsPsx'
import type { TexturasPsx } from './texturasPsx'

export type OrdenTexturasPsx = { abrir: File; raiz: string; indice: boolean } | { id: number; donde: number; ocupa: number; metodo: number; marcada: boolean; ancho: number; alto: number }
export type RespuestaTexturasPsx = { indice: IndicePsx } | { id: number; datos: ArrayBuffer | null; ms: number; error?: string; vacia?: boolean } | { error: string }

/** En cada hilo a la vez: una preparándose y otra esperando */
const POR_HILO = 2
const MS_INDICE = 20_000

export class PackPsx {
  /** `ids`, lo que está preparando; `caido`, ya no contesta o no sabe leer imágenes */
  private readonly hilos: { w: Worker; ids: Set<number>; caido: boolean }[]
  private texturas: TexturasPsx | null = null
  private ind: IndicePsx | null = null
  private ms = 0
  private preparadas = 0
  /** Imágenes del pack transparentes o negras enteras (v0.108.0) */
  private vacias = 0
  private fallo = ''

  private constructor(hilos: Worker[]) {
    this.hilos = hilos.map((w) => ({ w, ids: new Set<number>(), caido: false }))
  }

  /** El índice tarda más cuantas más imágenes lleva: con 88.000, menos de un segundo */
  static async abrir(
    fichero: File,
    raiz: string,
    crearHilo: () => Worker = () => new Worker(new URL('./texturasPsx.worker.ts', import.meta.url), { type: 'module' }),
  ): Promise<PackPsx> {
    const hilos = [crearHilo(), crearHilo()]
    const pack = new PackPsx(hilos)
    try {
      pack.ind = await new Promise<IndicePsx>((resolver, rechazar) => {
        const tope = setTimeout(() => rechazar(new Error('el pack tarda demasiado en abrirse')), MS_INDICE)
        pack.hilos.forEach((h, i) => {
          h.w.onmessage = (e: MessageEvent<RespuestaTexturasPsx>) => {
            if ('indice' in e.data) {
              clearTimeout(tope)
              resolver(e.data.indice)
            } else if ('id' in e.data) pack.recibir(h, e.data)
            else {
              pack.caer(h, e.data.error)
              rechazar(new Error(e.data.error))
            }
          }
          h.w.onerror = (e) => {
            e.preventDefault()
            pack.caer(h, e.message || 'el hilo no ha arrancado')
            rechazar(new Error(pack.fallo))
          }
          h.w.postMessage({ abrir: fichero, raiz, indice: i === 0 } satisfies OrdenTexturasPsx)
        })
      })
      return pack
    } catch (e) {
      pack.cerrar()
      throw e
    }
  }

  /** Donde se ponen las texturas. Si ya había otro sitio (otra tarjeta gráfica, v0.108.0), con lo que tenía preparado */
  usar(poner: (indice: IndicePsx) => TexturasPsx): void {
    const t = poner(this.ind!)
    if (this.texturas) t.heredar(this.texturas)
    this.texturas = t
  }

  /** Las imágenes que se están viendo, para el registro cuando algo sale mal */
  enUso(max = 12): string {
    return this.texturas?.enUso(max).join(' ') ?? ''
  }

  /** Un hilo que falla con el pack ya abierto (v0.105.0): lo suyo, al otro. Antes seguía recibiendo la mitad, que no salía nunca */
  private caer(h: { ids: Set<number>; caido: boolean }, error: string): void {
    this.fallo ||= error
    h.caido = true
    for (const id of h.ids) this.texturas?.devolver(id)
    h.ids.clear()
    this.pedir()
  }

  private recibir(h: { ids: Set<number>; caido: boolean }, r: { id: number; datos: ArrayBuffer | null; ms: number; error?: string; vacia?: boolean }): void {
    if (h.caido || !h.ids.delete(r.id)) return
    this.ms += r.ms
    this.preparadas++
    if (r.error) this.fallo ||= r.error
    if (r.vacia) this.vacias++
    this.texturas?.llega(r.id, r.datos && new Uint8Array(r.datos))
    this.pedir()
  }

  /** Después de cada fotograma: lo que ha hecho falta, a los hilos */
  pedir(): void {
    const t = this.texturas
    const ind = this.ind
    if (!t || !ind) return
    while (t.pedidas.size) {
      const h = this.hilos.filter((x) => !x.caido).sort((a, b) => a.ids.size - b.ids.size)[0]
      if (!h || h.ids.size >= POR_HILO) return
      const id = t.siguiente()
      if (id === null) return
      h.ids.add(id)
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
      ...(this.vacias ? { hdVacias: this.vacias } : {}),
      ...(this.fallo ? { hdFallo: this.fallo.slice(0, 80) } : {}),
    }
  }

  cerrar(): void {
    for (const h of this.hilos) h.w.terminate()
    this.texturas = null
  }
}
