/**
 * Texturas en HD de PlayStation 2 y de GameCube (v0.133.0), en el hilo del motor. El núcleo deja en un buzón
 * (nucleos/hd/PuchiHd.h) los nombres de las texturas que dibuja; aquí se recogen antes de cada fotograma, dos hilos
 * preparan las que lleva el pack (`texturas.worker.ts`) y vuelven al núcleo ya comprimidas para la tarjeta gráfica.
 */
import type { ConsolaPorNombre } from '../lib/packsNombre'

/** El pack que se pone al abrir el juego */
export interface PackPorNombre {
  /** El .zip principal y los que van encima, en orden */
  ficheros: File[]
  consola: ConsolaPorNombre
  serie?: string
  /** Cuántas veces más grandes que las del juego como mucho; 0, sin límite */
  escala: number
}

/** Lo que mandan los hilos: cada nivel, en el formato de `PuchiHd::Formato` */
export interface TexturaLista {
  id: number
  formato: number
  niveles: { w: number; h: number; datos: ArrayBuffer }[]
  /** Con niveles propios (GameCube, v0.134.0): cada uno se ve a la distancia a la que se vería el del juego */
  propios?: boolean
  ms: number
  error?: string
}
export type OrdenBuzon = { packs: File[]; consola: ConsolaPorNombre; serie?: string; escala: number; lee: number; raiz: string; claves: boolean } | { id: number; clave: string; ancho: number }
export type RespuestaBuzon = { listo: true; claves?: string[] } | { listo: false; error: string } | TexturaLista

export interface ModuloConBuzon {
  HEAPU8: Uint8Array
  _puchi_texturas_activa(si: number, maximoMb: number): void
  _puchi_textura_pide(): number
  _puchi_textura_sitio(id: number, nivel: number, w: number, h: number, formato: number): number
  _puchi_textura_sigue(id: number): number
  _puchi_textura_lista(id: number, niveles: number, fallo: number): void
  _puchi_texturas(i: number): number
}

const HILOS = 2
/** Preparándose a la vez en cada hilo: las demás esperan aquí, por si dejan de hacer falta */
const POR_HILO = 2
/** Lo que se copia al núcleo antes de cada fotograma, para que ninguno se alargue */
const BYTES_POR_FOTOGRAMA = 6 * 1024 * 1024
/** Lo que ocupan como mucho en la tarjeta gráfica */
export const MB_TEXTURAS = 160

/** Qué texturas comprimidas lee esta tarjeta gráfica (tx_preparar): 1, ETC2; 2, BC1 y BC3; 4, BC7 */
export function formatosQueLee(gl: { getExtension(n: string): unknown } | null | undefined): number {
  if (!gl) return 0
  return (gl.getExtension('WEBGL_compressed_texture_etc') ? 1 : 0) | (gl.getExtension('WEBGL_compressed_texture_s3tc') ? 2 : 0) | (gl.getExtension('EXT_texture_compression_bptc') ? 4 : 0)
}

export class TexturasBuzon {
  private readonly m: ModuloConBuzon
  private readonly hilos: { hilo: Worker; listo: boolean; dentro: Set<number> }[]
  /** Las que lleva el pack; null hasta que se lee su índice */
  private claves: Set<string> | null = null
  private pedidas: { id: number; nombres: string[]; ancho: number }[] = []
  private espera: { id: number; clave: string; ancho: number }[] = []
  private llegadas: TexturaLista[] = []
  private readonly lee: number
  private roto = false
  private ms = 0
  private preparadas = 0
  private fallo = ''

  constructor(m: ModuloConBuzon, p: PackPorNombre, lee: number, raiz: string, crearHilo: () => Worker = () => new Worker(new URL('./texturas.worker.ts', import.meta.url), { type: 'module' })) {
    this.m = m
    this.lee = lee
    this.hilos = Array.from({ length: HILOS }, (_, i) => {
      const h = { hilo: crearHilo(), listo: false, dentro: new Set<number>() }
      h.hilo.onmessage = (e: MessageEvent<RespuestaBuzon>) => this.recibir(h, e.data)
      h.hilo.onerror = (e) => {
        e.preventDefault()
        this.romper(e.message || 'el hilo no ha arrancado')
      }
      h.hilo.postMessage({ packs: p.ficheros, consola: p.consola, serie: p.serie, escala: p.escala, lee, raiz, claves: i === 0 } satisfies OrdenBuzon)
      return h
    })
    m._puchi_texturas_activa(1, MB_TEXTURAS)
  }

  /** Sin los hilos, el juego sigue con sus texturas */
  private romper(motivo: string): void {
    this.roto = true
    this.fallo ||= motivo
    for (const id of [...this.hilos.flatMap((h) => [...h.dentro]), ...this.espera.map((x) => x.id), ...this.pedidas.map((x) => x.id)]) this.m._puchi_textura_lista(id, 0, 0)
    for (const h of this.hilos) h.dentro.clear()
    this.espera = []
    this.pedidas = []
  }

  private recibir(h: { listo: boolean; dentro: Set<number> }, d: RespuestaBuzon): void {
    if ('listo' in d) {
      if (!d.listo) return this.romper(d.error)
      h.listo = true
      if (d.claves) this.claves = new Set(d.claves)
      return
    }
    h.dentro.delete(d.id)
    this.ms += d.ms
    this.preparadas++
    if (d.error) this.fallo ||= d.error
    this.llegadas.push(d)
  }

  private texto(p: number): string {
    let t = ''
    for (const b = this.m.HEAPU8; b[p]; p++) t += String.fromCharCode(b[p])
    return t
  }

  /** Lo que ha pedido el núcleo: lo que el pack no lleva se le dice en el momento */
  private recoger(): void {
    for (;;) {
      const t = this.texto(this.m._puchi_textura_pide())
      if (!t) break
      const [id, ancho, ...nombres] = t.split('|')
      if (this.roto) this.m._puchi_textura_lista(Number(id), 0, 0)
      else this.pedidas.push({ id: Number(id), nombres, ancho: Number(ancho) })
    }
    if (!this.claves) return
    for (const { id, nombres, ancho } of this.pedidas) {
      const clave = nombres.find((n) => this.claves!.has(n))
      if (clave) this.espera.push({ id, clave, ancho })
      else this.m._puchi_textura_lista(id, 0, 0)
    }
    this.pedidas = []
  }

  /** Antes de cada fotograma: lo que ha llegado, al núcleo, y lo que falta, a los hilos */
  poner(): void {
    let bytes = 0
    while (this.llegadas.length && bytes < BYTES_POR_FOTOGRAMA) {
      const { id, formato, niveles, error, propios } = this.llegadas.shift()!
      let n = 0
      for (const v of niveles) {
        const p = this.m._puchi_textura_sitio(id, n, v.w, v.h, formato)
        if (!p) break
        // La memoria del núcleo puede haber crecido al hacer el sitio: se mira HEAPU8 después
        this.m.HEAPU8.set(new Uint8Array(v.datos), p)
        bytes += v.datos.byteLength
        n++
      }
      this.m._puchi_textura_lista(id, n === niveles.length ? n : 0, error ? 1 : propios ? 2 : 0)
    }
    this.recoger()
    if (this.roto) return
    this.espera = this.espera.filter((p) => this.m._puchi_textura_sigue(p.id) !== 0)
    while (this.espera.length) {
      const libre = this.hilos.filter((h) => h.listo && h.dentro.size < POR_HILO).sort((a, b) => a.dentro.size - b.dentro.size)[0]
      if (!libre) break
      const p = this.espera.shift()!
      libre.dentro.add(p.id)
      libre.hilo.postMessage(p satisfies OrdenBuzon)
    }
  }

  /** Para «Rendimiento», en el registro */
  medida(): Record<string, number | string> {
    const v = (i: number) => Math.round(this.m._puchi_texturas(i))
    return {
      hdPuestas: v(0),
      hdPendientes: v(2),
      hdMb: v(3),
      hdNoLleva: v(8),
      ...(v(1) ? { hdFallidas: v(1) } : {}),
      ...(v(4) ? { hdSoltadas: v(4) } : {}),
      // Preparadas cuando el juego ya no las usaba: se tienen un rato por si vuelven
      ...(v(9) ? { hdGuardadas: v(9) } : {}),
      hdDibujos: v(5),
      hdLee: this.lee,
      hdMs: this.preparadas ? Math.round(this.ms / this.preparadas) : 0,
      ...(this.fallo ? { hdFallo: this.fallo.slice(0, 80) } : {}),
    }
  }

  cerrar(): void {
    for (const h of this.hilos) h.hilo.terminate()
  }
}
