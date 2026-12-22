/**
 * Texturas en HD de PSP (v0.90.0), en el hilo del motor: recoge las que pide el núcleo (nucleos/psp/PuchiTexturas.inc),
 * las manda preparar a su hilo (`texturas.worker.ts`) y las deja en la memoria del núcleo entre fotograma y fotograma.
 */
import type { PackTexturas } from '../lib/texturasPsp'

/** El pack que se pone al abrir el juego */
export interface TexturasDelJuego {
  fichero: File
  pack: PackTexturas
  /** Cuántas veces más grandes que las originales como mucho; 0, sin límite */
  escala: number
}

export type MensajeATexturas = { abrir: File; carpeta: string; escala: number; raiz: string } | { id: number; nombres: string[]; ancho: number }

export type MensajeDeTexturas =
  | { listo: boolean; error?: string }
  | { id: number; niveles: { w: number; h: number; datos: ArrayBuffer }[]; ms: number; error?: string }

export interface ModuloConTexturas {
  HEAPU8: Uint8Array
  puchiTexturas?: { pedir(id: number, nombres: string, ancho: number, alto: number): boolean }
  _puchi_textura_sitio?(id: number, nivel: number, w: number, h: number): number
  _puchi_textura_sigue?(id: number): number
  _puchi_textura_lista?(id: number, niveles: number): void
  _puchi_texturas?(i: number): number
}

/** Preparándose a la vez en el hilo: las demás esperan aquí, por si dejan de hacer falta */
const A_LA_VEZ = 3
/** Lo que se copia al núcleo antes de cada fotograma, para que ninguno se alargue */
const BYTES_POR_FOTOGRAMA = 8 * 1024 * 1024

export class TexturasHd {
  private readonly m: ModuloConTexturas
  private readonly hilo: Worker
  private espera: { id: number; nombres: string[]; ancho: number }[] = []
  private llegadas: { id: number; niveles: { w: number; h: number; datos: ArrayBuffer }[] }[] = []
  private readonly enHilo = new Set<number>()
  private roto = false
  private ms = 0
  private preparadas = 0
  /** El primer fallo, para el registro */
  private fallo = ''

  constructor(
    m: ModuloConTexturas,
    t: TexturasDelJuego,
    raiz: string,
    crearHilo: () => Worker = () => new Worker(new URL('./texturas.worker.ts', import.meta.url), { type: 'module' }),
  ) {
    this.m = m
    this.hilo = crearHilo()
    this.hilo.onmessage = (e: MessageEvent<MensajeDeTexturas>) => this.recibir(e.data)
    this.hilo.onerror = (e) => {
      e.preventDefault()
      this.romper(e.message || 'el hilo no ha arrancado')
    }
    this.hilo.postMessage({ abrir: t.fichero, carpeta: t.pack.carpeta, escala: t.escala, raiz } satisfies MensajeATexturas)
    m.puchiTexturas = { pedir: (id, nombres, ancho) => this.pedir(id, nombres, ancho) }
  }

  /** Sin hilo, las que falten y las siguientes se quedan como las del juego: prepararlas aquí lo pararía a cada una */
  private romper(motivo: string): void {
    this.roto = true
    this.fallo ||= motivo
    for (const id of [...this.enHilo, ...this.espera.map((p) => p.id)]) this.m._puchi_textura_lista?.(id, 0)
    this.enHilo.clear()
    this.espera = []
  }

  private pedir(id: number, nombres: string, ancho: number): boolean {
    this.espera.push({ id, nombres: nombres.split('|').filter(Boolean), ancho })
    if (!this.roto) this.mandar()
    return true
  }

  private mandar(): void {
    while (this.enHilo.size < A_LA_VEZ && this.espera.length) {
      const p = this.espera.shift()!
      this.enHilo.add(p.id)
      this.hilo.postMessage(p satisfies MensajeATexturas)
    }
  }

  private recibir(d: MensajeDeTexturas): void {
    if ('listo' in d) {
      if (!d.listo) this.romper(d.error ?? 'el pack no se puede leer')
      return
    }
    this.enHilo.delete(d.id)
    this.ms += d.ms
    this.preparadas++
    if (d.error) this.fallo ||= d.error
    this.llegadas.push(d)
  }

  /** Antes de cada fotograma: lo que ha llegado, al núcleo */
  poner(): void {
    if (this.roto && this.espera.length) this.romper(this.fallo)
    let bytes = 0
    while (this.llegadas.length && bytes < BYTES_POR_FOTOGRAMA) {
      const { id, niveles } = this.llegadas.shift()!
      let n = 0
      for (const v of niveles) {
        const p = this.m._puchi_textura_sitio?.(id, n, v.w, v.h) ?? 0
        if (!p) break
        // La memoria del núcleo puede haber crecido al hacer el sitio: se mira HEAPU8 después
        this.m.HEAPU8.set(new Uint8Array(v.datos), p)
        bytes += v.datos.byteLength
        n++
      }
      this.m._puchi_textura_lista?.(id, n)
    }
    this.espera = this.espera.filter((p) => this.m._puchi_textura_sigue?.(p.id) !== 0)
    if (!this.roto) this.mandar()
  }

  /** Para «Rendimiento», en el registro */
  medida(): Record<string, number | string> {
    const v = (i: number) => Math.round(this.m._puchi_texturas?.(i) ?? 0)
    return {
      hdPuestas: v(0),
      hdPendientes: v(2),
      hdMb: v(3),
      ...(v(1) ? { hdFallidas: v(1) } : {}),
      ...(v(4) ? { hdSoltadas: v(4) } : {}),
      hdSustituciones: v(5),
      ...(v(6) ? { hdOtraVersion: 1 } : {}),
      hdMs: this.preparadas ? Math.round(this.ms / this.preparadas) : 0,
      ...(this.fallo ? { hdFallo: this.fallo.slice(0, 80) } : {}),
    }
  }

  cerrar(): void {
    this.hilo.terminate()
    this.m.puchiTexturas = undefined
  }
}
