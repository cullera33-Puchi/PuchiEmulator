/**
 * El WebGL que ve un núcleo cuando el dibujo va en otro hilo (v0.202.0; `glOrdenes.ts`): un lienzo y un contexto que solo apuntan
 * las órdenes en una memoria compartida. No hace falta cambiar el núcleo, que lo usa como si fuera el de verdad. Necesita la app
 * aislada (SharedArrayBuffer).
 *
 * Lo que devuelve algo se resuelve aquí si se puede: los objetos son números, los límites se preguntan una vez y de cada programa se
 * pide su ficha entera. Lo demás (leer una imagen, preguntar por el estado) para el juego hasta que el otro hilo contesta.
 */
import type { AvisoGl, InicioGl } from './glAparte.worker'
import {
  BYTES_CONTROL,
  BYTES_RESPUESTA,
  bytesImagen,
  bytesPunto,
  C,
  CLASES,
  COMPLETO,
  DE_WEBGL,
  type Empaquetado,
  ENLAZADO,
  ESTADOS,
  type FichaPrograma,
  FIRMAS_PROPIAS,
  M,
  MASCARA,
  MEDIDAS,
  orden,
  PALABRAS,
  type Presentacion,
  PROPIAS,
  TIPOS,
} from './glOrdenes'

/** Lo que se espera a que el hilo arranque; si no, se dibuja en el del juego como siempre */
const MS_ARRANCAR = 4000
/**
 * Esperas de 100 ms seguidas sin que se mueva nada: el hilo ha muerto. No se mira el reloj (v0.214.0): si iOS congela la app a
 * mitad de una espera, al volver habría pasado de sobra. Hasta la primera imagen, más: si el iPhone tiene que compilar otra vez
 * todos los sombreadores del juego, la primera pregunta los espera a todos
 */
const VUELTAS_RESPUESTA = 150
const VUELTAS_AL_ABRIR = 550
/** Imágenes apuntadas que el otro hilo no ha mandado: con más, el juego espera */
const IMAGENES_POR_DELANTE = 2

interface Objeto {
  n: number
  clase: number
  ficha?: FichaPrograma
  /** Se ha preguntado y sí */
  enlazado?: boolean
  /** Los atributos y uniformes ya preguntados */
  ubicados?: Map<string, Objeto | null>
}

const clase = (n: (typeof CLASES)[number]) => CLASES.indexOf(n)

export class HiloDibujo {
  private readonly c: Int32Array
  private readonly m: Float64Array
  private readonly estados: Uint8Array
  private readonly i: Int32Array
  private readonly f: Float32Array
  private readonly b: Uint8Array
  private readonly r: Uint8Array
  /** Palabras escritas en total (dando la vuelta a los 32 bits), y las que ya ha hecho el otro */
  private p = 0
  private leido = 0
  private sinAvisar = 0
  private libres: number[] = []
  private siguiente = 1
  private imagenes = 0
  readonly lienzo: LienzoAparte
  alImagen: ((imagen: ImageBitmap, ancho: number, alto: number, base: { ancho: number; alto: number }) => void) | null = null
  fallo: string | null = null
  /** Las que han llegado solas, por el número de su programa */
  readonly fichas = new Map<number, FichaPrograma>()
  /** Para el registro: las veces que el juego ha esperado al otro hilo, y cuánto */
  readonly esperas = { respuestas: 0, msRespuestas: 0, sitio: 0, imagenes: 0, msImagenes: 0, quien: new Map<string, number>() }

  private readonly hilo: { terminate(): void } | null
  private readonly turno: (() => void) | null

  /** `turno`, en las pruebas y sin hilo: quien hace las órdenes cuando toca */
  constructor(memoria: Pick<InicioGl, 'control' | 'ordenes' | 'respuesta'>, ancho: number, alto: number, hilo: { terminate(): void } | null = null, turno: (() => void) | null = null) {
    this.hilo = hilo
    this.turno = turno
    this.c = new Int32Array(memoria.control)
    this.m = new Float64Array(memoria.control, MEDIDAS, 16)
    this.estados = new Uint8Array(memoria.control, ESTADOS)
    this.i = new Int32Array(memoria.ordenes)
    this.f = new Float32Array(memoria.ordenes)
    this.b = new Uint8Array(memoria.ordenes)
    this.r = new Uint8Array(memoria.respuesta)
    this.lienzo = new LienzoAparte(this, ancho, alto)
  }

  static async crear(ancho: number, alto: number, candado = '', crearHilo: () => Worker = () => new Worker(new URL('./glAparte.worker.ts', import.meta.url), { type: 'module' })): Promise<HiloDibujo | null> {
    if (typeof SharedArrayBuffer === 'undefined' || !(globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated) return null
    let w: Worker | null = null
    try {
      const hilo = (w = crearHilo())
      const memoria = { control: new SharedArrayBuffer(BYTES_CONTROL), ordenes: new SharedArrayBuffer(PALABRAS * 4), respuesta: new SharedArrayBuffer(BYTES_RESPUESTA) }
      const d = new HiloDibujo(memoria, ancho, alto, hilo)
      await new Promise<void>((bien, mal) => {
        const plazo = setTimeout(() => mal(new Error('El hilo de dibujo no arranca')), MS_ARRANCAR)
        hilo.onerror = (e) => {
          e.preventDefault?.()
          d.fallo = e.message || 'El hilo de dibujo ha fallado'
          mal(new Error(d.fallo))
        }
        hilo.onmessage = ({ data }: MessageEvent<AvisoGl>) => {
          if ('listo' in data) {
            clearTimeout(plazo)
            bien()
          } else if ('error' in data) {
            d.fallo = data.error
            mal(new Error(data.error))
          } else if ('ficha' in data) d.fichas.set(data.de, data.ficha)
          else if (d.alImagen) d.alImagen(data.imagen, data.ancho, data.alto, data.base)
          else data.imagen.close()
        }
        hilo.postMessage({ ...memoria, ancho, alto, candado } satisfies InicioGl)
      })
      return d
    } catch (e) {
      w?.terminate()
      console.warn(`Sin hilo de dibujo: ${(e as Error)?.message ?? e}`)
      return null
    }
  }

  /** Sitio para una orden de `n` palabras seguidas, con la suya. Lo de antes ya está entero: si hay bastante, se avisa */
  private sitio(cual: number, n: number): number {
    if (++this.sinAvisar > 128) this.avisa()
    if (n > PALABRAS >> 1) throw new Error('Una orden de dibujo demasiado grande')
    let k = this.p & MASCARA
    if (k + n > PALABRAS) {
      this.hueco(PALABRAS - k)
      this.i[k] = 0
      this.p = (this.p + PALABRAS - k) | 0
      k = 0
    }
    this.hueco(n)
    this.i[k] = cual | (n << 8)
    this.p = (this.p + n) | 0
    return k + 1
  }

  private hueco(n: number): void {
    if (((this.p + n - this.leido) | 0) <= PALABRAS) return
    this.leido = Atomics.load(this.c, C.leido)
    if (((this.p + n - this.leido) | 0) <= PALABRAS) return
    this.esperas.sitio++
    this.avisa()
    this.espera(C.leido, () => ((this.p + n - (this.leido = Atomics.load(this.c, C.leido))) | 0) <= PALABRAS)
  }

  /** Lo apuntado hasta aquí se puede hacer */
  avisa(): void {
    this.sinAvisar = 0
    Atomics.store(this.c, C.escrito, this.p)
    if (Atomics.load(this.c, C.dormido)) Atomics.notify(this.c, C.escrito)
  }

  private espera(sitio: number, ya: () => boolean): void {
    for (let quieto = 0; ; ) {
      const v = Atomics.load(this.c, sitio)
      if (ya()) return
      // El motivo llega como mensaje, y con este hilo dormido no se puede leer
      if (this.fallo || Atomics.load(this.c, C.perdido) === 2) throw new Error(this.fallo ?? 'El hilo de dibujo ha fallado')
      if (quieto > (this.imagenes ? VUELTAS_RESPUESTA : VUELTAS_AL_ABRIR)) throw new Error('El hilo de dibujo no contesta')
      if (this.turno) {
        this.turno()
        quieto++
      } else if (Atomics.wait(this.c, sitio, v, 100) === 'timed-out') quieto++
    }
  }

  /** Apunta una orden que contesta y espera. Los bytes de la respuesta quedan al principio de `r` */
  private pide(quien: string, apunta: () => void): number {
    const antes = performance.now()
    const v = Atomics.load(this.c, C.respuesta)
    apunta()
    this.avisa()
    this.espera(C.respuesta, () => Atomics.load(this.c, C.respuesta) !== v)
    this.esperas.respuestas++
    this.esperas.msRespuestas += performance.now() - antes
    this.esperas.quien.set(quien, (this.esperas.quien.get(quien) ?? 0) + 1)
    return this.c[C.largo]
  }
  private pideJson(quien: string, apunta: () => void): unknown {
    const n = this.pide(quien, apunta)
    return JSON.parse(new TextDecoder().decode(this.r.slice(0, n)))
  }

  /* ---- Apuntar ---- */

  /** Una orden solo de palabras: enteros, números con decimales y objetos */
  fija(nombre: string, firma: string): (...a: never[]) => void {
    const cual = orden(nombre)
    const { i, f } = this
    const n = firma.length + 1
    const pon = (k: number, t: string, v: unknown): void => {
      if (t === 'f') f[k] = v as number
      else i[k] = typeof v === 'object' ? (v === null ? 0 : (v as Objeto).n) : (v as number)
    }
    const [a, b, c, d, e] = firma
    let hace: (...x: unknown[]) => void
    // Con sus argumentos a la vista, y no en una lista: son miles por imagen
    switch (firma.length) {
      case 0:
        hace = () => void this.sitio(cual, n)
        break
      case 1:
        hace = (v) => pon(this.sitio(cual, n), a, v)
        break
      case 2:
        hace = (v, w) => {
          const k = this.sitio(cual, n)
          pon(k, a, v)
          pon(k + 1, b, w)
        }
        break
      case 3:
        hace = (v, w, x) => {
          const k = this.sitio(cual, n)
          pon(k, a, v)
          pon(k + 1, b, w)
          pon(k + 2, c, x)
        }
        break
      case 4:
        hace = (v, w, x, y) => {
          const k = this.sitio(cual, n)
          pon(k, a, v)
          pon(k + 1, b, w)
          pon(k + 2, c, x)
          pon(k + 3, d, y)
        }
        break
      case 5:
        hace = (v, w, x, y, z) => {
          const k = this.sitio(cual, n)
          pon(k, a, v)
          pon(k + 1, b, w)
          pon(k + 2, c, x)
          pon(k + 3, d, y)
          pon(k + 4, e, z)
        }
        break
      default:
        hace = (...v) => {
          const k = this.sitio(cual, n)
          for (let j = 0; j < firma.length; j++) pon(k + j, firma[j], v[j])
        }
    }
    return hace
  }

  /** Una orden con datos detrás: `bytes` desde `desde` (en bytes) de esa vista */
  conDatos(cual: number, firma: string, a: unknown[], v: ArrayBufferView | null, desde = 0, bytes = v ? v.byteLength - desde : 0): void {
    const n = firma.length
    if (v && desde + bytes > v.byteLength) bytes = Math.max(0, v.byteLength - desde)
    const k = this.sitio(cual, n + 2 + ((bytes + 3) >> 2))
    for (let j = 0; j < n; j++) {
      const x = a[j]
      if (firma[j] === 'f') this.f[k + j] = x as number
      else this.i[k + j] = typeof x === 'object' ? (x === null ? 0 : (x as Objeto).n) : (x as number)
    }
    if (!v) {
      this.i[k + n] = -1
      return
    }
    const tipo = TIPOS.findIndex((T) => v instanceof T)
    this.i[k + n] = (Math.max(0, tipo) << 28) | bytes
    this.b.set(new Uint8Array(v.buffer, v.byteOffset + desde, bytes), (k + n + 1) * 4)
  }

  conTexto(cual: number, a: number[], t: string): void {
    const d = new TextEncoder().encode(t)
    const k = this.sitio(cual, a.length + 2 + ((d.length + 3) >> 2))
    for (let j = 0; j < a.length; j++) this.i[k + j] = a[j]
    this.i[k + a.length] = d.length
    this.b.set(d, (k + a.length + 1) * 4)
  }

  conLista(cual: number, delante: number[], l: ArrayLike<number>, detras: number[] = []): void {
    const k = this.sitio(cual, delante.length + 2 + l.length + detras.length)
    let j = k
    for (const x of delante) this.i[j++] = x
    this.i[j++] = l.length
    for (let x = 0; x < l.length; x++) this.i[j++] = l[x]
    for (const x of detras) this.i[j++] = x
  }

  crea(cual: number, tipo = 0): Objeto {
    const n = this.libres.pop() ?? this.siguiente++
    const k = this.sitio(orden('CREA'), 4)
    this.i[k] = n
    this.i[k + 1] = cual
    this.i[k + 2] = tipo
    return { n, clase: cual }
  }

  borra(o: Objeto | null): void {
    if (!o) return
    for (const u of o.ubicados?.values() ?? []) if (u) this.borra(u)
    const k = this.sitio(orden('BORRA'), 3)
    this.i[k] = o.n
    this.i[k + 1] = o.clase
    // Los de los programas no se repiten: su estado llega cuando llega
    if (o.clase === clase('Program')) this.fichas.delete(o.n)
    else this.libres.push(o.n)
    o.n = 0
  }

  /* ---- Preguntar ---- */

  contexto(atributos: unknown): Presentacion | null {
    return this.pideJson('contexto', () => this.conTexto(orden('CONTEXTO'), [], JSON.stringify(atributos ?? {}))) as Presentacion | null
  }

  pregunta(metodo: string, a: unknown[], objetos: Map<number, Objeto>): unknown {
    const llano = a.map((x) => (x && typeof x === 'object' && 'n' in x ? { o: (x as Objeto).n } : x))
    const v = this.pideJson(metodo, () => this.conTexto(orden('LLAMA'), [], JSON.stringify({ m: metodo, a: llano })))
    return v && typeof v === 'object' && 'o' in v ? (objetos.get((v as { o: number }).o) ?? null) : v
  }

  /** 0, sin acabar; 1, listo; 2, no enlaza */
  estado(p: Objeto): number {
    return Atomics.load(this.estados, p.n)
  }

  ficha(p: Objeto): FichaPrograma {
    return (p.ficha ??= this.fichas.get(p.n) ?? this.pideJson('ficha', () => {
      this.i[this.sitio(orden('FICHA'), 2)] = p.n
    }) as FichaPrograma)
  }

  uniforme(p: Objeto, nombre: string): Objeto | null {
    const ya = (p.ubicados ??= new Map()).get(nombre)
    if (ya !== undefined) return ya
    // «luces[3]» es de «luces[0]»
    const base = nombre.replace(/\[\d+\]$/, '')
    const u = this.ficha(p).uniformes.find((x) => x.esta && (x.nombre === nombre || x.nombre.replace(/\[0\]$/, '') === base))
    let o: Objeto | null = null
    if (u) {
      o = { n: this.libres.pop() ?? this.siguiente++, clase: -1 }
      this.conTexto(orden('UBICA'), [o.n, p.n], nombre)
    }
    p.ubicados.set(nombre, o)
    return o
  }

  lee(x: number, y: number, w: number, h: number, formato: number, tipo: number, destino: ArrayBufferView, desde: number, e: Empaquetado): void {
    const fila = Math.ceil((w * bytesPunto(formato, tipo)) / e.alineado) * e.alineado
    const paso = e.ancho ? Math.ceil((e.ancho * bytesPunto(formato, tipo)) / e.alineado) * e.alineado : fila
    const util = w * bytesPunto(formato, tipo)
    const d = new Uint8Array(destino.buffer, destino.byteOffset, destino.byteLength)
    let k = desde + e.saltaFilas * paso + e.saltaPuntos * bytesPunto(formato, tipo)
    const franja = Math.max(1, Math.floor(BYTES_RESPUESTA / fila))
    for (let j = 0; j < h; j += franja) {
      const estas = Math.min(franja, h - j)
      this.pide('readPixels', () => {
        const q = this.sitio(orden('LEE'), 7)
        ;[x, y + j, w, estas, formato, tipo].forEach((v, z) => (this.i[q + z] = v))
      })
      for (let z = 0; z < estas; z++, k += paso) d.set(this.r.subarray(z * fila, z * fila + util).slice(), k)
    }
  }

  leeBufer(cual: number, desde: number, destino: ArrayBufferView, en: number, bytes: number): void {
    const d = new Uint8Array(destino.buffer, destino.byteOffset, destino.byteLength)
    for (let j = 0; j < bytes; j += BYTES_RESPUESTA) {
      const n = Math.min(BYTES_RESPUESTA, bytes - j)
      this.pide('getBufferSubData', () => {
        const q = this.sitio(orden('LEEBUFER'), 4)
        this.i[q] = cual
        this.i[q + 1] = desde + j
        this.i[q + 2] = n
      })
      d.set(this.r.slice(0, n), en + j)
    }
  }

  /* ---- La imagen ---- */

  medida(ancho: number, alto: number): void {
    const k = this.sitio(orden('LIENZO'), 3)
    this.i[k] = ancho
    this.i[k + 1] = alto
  }

  /** La imagen está terminada: el otro hilo la manda. Con dos por delante, se espera a que salga una */
  presenta(ancho: number, alto: number, base: { ancho: number; alto: number }): void {
    if (Atomics.load(this.c, C.perdido) === 1) throw new Error('El iPhone ha retirado la tarjeta gráfica')
    const k = this.sitio(orden('PRESENTA'), 5)
    this.i[k] = ancho
    this.i[k + 1] = alto
    this.i[k + 2] = base.ancho
    this.i[k + 3] = base.alto
    this.imagenes++
    this.avisa()
    if (((this.imagenes - Atomics.load(this.c, C.enviadas)) | 0) <= IMAGENES_POR_DELANTE) return
    const antes = performance.now()
    this.espera(C.enviadas, () => ((this.imagenes - Atomics.load(this.c, C.enviadas)) | 0) <= IMAGENES_POR_DELANTE)
    this.esperas.imagenes++
    this.esperas.msImagenes += performance.now() - antes
  }

  /** Lo que ha hecho el otro hilo desde el principio */
  medidas(): { msOrdenes: number; msEnvio: number; ordenes: number; imagenes: number; msMayor: number } {
    const v = (k: number) => this.m[k]
    const msMayor = v(M.msMayor)
    this.m[M.msMayor] = 0
    return { msOrdenes: v(M.msOrdenes), msEnvio: v(M.msEnvio), ordenes: v(M.ordenes), imagenes: v(M.imagenes), msMayor }
  }

  cerrar(): void {
    this.alImagen = null
    try {
      this.sitio(orden('FIN'), 1)
      this.avisa()
      Atomics.notify(this.c, C.escrito)
    } catch {
      this.hilo?.terminate()
    }
    // Si no se cierra él solo
    if (this.hilo) setTimeout(() => this.hilo?.terminate(), 1000)
  }
}

/** Lo que el núcleo toma por su lienzo */
export class LienzoAparte {
  private gl: object | null = null
  private pedido = false
  private readonly d: HiloDibujo
  private w: number
  private h: number
  constructor(d: HiloDibujo, w: number, h: number) {
    this.d = d
    this.w = w
    this.h = h
  }
  get width(): number {
    return this.w
  }
  set width(v: number) {
    this.w = v
    this.d.medida(this.w, this.h)
  }
  get height(): number {
    return this.h
  }
  set height(v: number) {
    this.h = v
    this.d.medida(this.w, this.h)
  }
  getContext(tipo: string, atributos?: unknown): object | null {
    if (tipo !== 'webgl2') return null
    if (!this.pedido) {
      this.pedido = true
      const p = this.d.contexto(atributos)
      this.gl = p ? contextoAparte(this.d, this, p) : null
    }
    return this.gl
  }
  addEventListener(): void {}
  removeEventListener(): void {}
}

/** El contexto: cada función de WebGL 2 que usan los núcleos */
function contextoAparte(d: HiloDibujo, canvas: LienzoAparte, p: Presentacion): object {
  const objetos = new Map<number, Objeto>()
  const saca: Empaquetado = { alineado: 4, ancho: 0, alto: 0, saltaPuntos: 0, saltaFilas: 0, saltaCapas: 0 }
  const mete: Empaquetado = { ...saca }
  const g: Record<string, unknown> = { canvas }
  for (const [nombre, firma] of DE_WEBGL) if (!/[sdl]/.test(firma)) g[nombre] = d.fija(nombre, firma)

  for (const [k, c] of CLASES.entries()) {
    g[`create${c}`] = (tipo?: number) => {
      const o = d.crea(k, tipo)
      objetos.set(o.n, o)
      return o
    }
    g[`delete${c}`] = (o: Objeto | null) => {
      if (!o?.n) return
      objetos.delete(o.n)
      d.borra(o)
    }
    g[`is${c}`] = (o: Objeto | null) => !!o?.n
  }

  // Con una vista y desde dónde: así las llama Emscripten. Los desplazamientos van en elementos de esa vista
  const tam = (v: ArrayBufferView) => (v as unknown as { BYTES_PER_ELEMENT?: number }).BYTES_PER_ELEMENT ?? 1
  const deDatos = (nombre: string, firma: string) => {
    const cual = orden(nombre)
    const n = firma.length - 1
    return (...a: unknown[]) => {
      const v = a[n] as ArrayBufferView | number[]
      const vista = ArrayBuffer.isView(v) ? v : /iv$/.test(nombre) ? new Int32Array(v) : new Float32Array(v)
      const desde = ((a[n + 1] as number) || 0) * tam(vista)
      const largo = (a[n + 2] as number) || 0
      d.conDatos(cual, firma.slice(0, -1), a, vista, desde, largo ? largo * tam(vista) : undefined)
    }
  }
  for (const [nombre, firma] of DE_WEBGL) if (/^(uniform.*v|clearBuffer.*v)$/.test(nombre)) g[nombre] = deDatos(nombre, firma)
  // Estas no dicen cuánto: cuatro, o lo que haga falta
  for (const nombre of ['clearBufferfv', 'clearBufferiv', 'clearBufferuiv']) {
    const cual = orden(nombre)
    g[nombre] = (b: number, i: number, v: ArrayBufferView, desde = 0) => d.conDatos(cual, 'ii', [b, i], v, desde * tam(v), (b === 0x1801 || b === 0x1802 ? 1 : 4) * 4)
  }

  const FIRMA_TAM = FIRMAS_PROPIAS[PROPIAS.indexOf('bufferDataTam')]
  const soloTam = d.fija('bufferDataTam', FIRMA_TAM) as (...a: unknown[]) => void
  const datosBufer = orden('bufferData')
  g.bufferData = (donde: number, v: number | ArrayBufferView | null, uso: number, desde = 0, largo = 0) => {
    if (v === null || typeof v === 'number') return soloTam(donde, v ?? 0, uso)
    const vista = ArrayBuffer.isView(v) ? v : new Uint8Array(v as ArrayBuffer)
    d.conDatos(datosBufer, 'ii', [donde, uso], vista, desde * tam(vista), largo ? largo * tam(vista) : undefined)
  }
  const trozoBufer = orden('bufferSubData')
  g.bufferSubData = (donde: number, en: number, v: ArrayBufferView, desde = 0, largo = 0) => d.conDatos(trozoBufer, 'ii', [donde, en], v, desde * tam(v), largo ? largo * tam(v) : undefined)

  const imagen = (nombre: 'texImage2D' | 'texSubImage2D' | 'texImage3D' | 'texSubImage3D') => {
    const cual = orden(nombre)
    const tres = nombre.endsWith('3D')
    const trozo = nombre.startsWith('texSub')
    const n = (tres ? 9 : 8) + (tres && trozo ? 1 : 0)
    const firma = 'i'.repeat(n)
    // (destino, nivel, formato interno, w, h, (capas), borde, formato, tipo) o (destino, nivel, x, y, (z), w, h, (capas), formato, tipo)
    const W = trozo ? (tres ? 5 : 4) : 3
    const desdeBufer = d.fija(`${nombre}Desde`, `${firma}i`) as (...a: unknown[]) => void
    return (...a: unknown[]) => {
      const v = a[n]
      if (typeof v === 'number') return desdeBufer(...a)
      if (!v) return d.conDatos(cual, firma, a, null)
      const vista = v as ArrayBufferView
      const bytes = bytesImagen(mete, a[W] as number, a[W + 1] as number, tres ? (a[W + 2] as number) : 1, a[n - 2] as number, a[n - 1] as number)
      d.conDatos(cual, firma, a, vista, ((a[n + 1] as number) || 0) * tam(vista), bytes)
    }
  }
  for (const n of ['texImage2D', 'texSubImage2D', 'texImage3D', 'texSubImage3D'] as const) g[n] = imagen(n)
  for (const [nombre, n] of [['compressedTexImage2D', 6], ['compressedTexSubImage2D', 7]] as const) {
    const cual = orden(nombre)
    g[nombre] = (...a: unknown[]) => {
      const vista = a[n] as ArrayBufferView
      if (typeof vista === 'number') throw new Error('Textura comprimida desde un búfer: sin hacer')
      d.conDatos(cual, 'i'.repeat(n), a, vista, ((a[n + 1] as number) || 0) * tam(vista), (a[n + 2] as number) || undefined)
    }
  }

  const pixelStorei = g.pixelStorei as (k: number, v: number) => void
  g.pixelStorei = (k: number, v: number) => {
    const de: Record<number, [Empaquetado, keyof Empaquetado]> = {
      0x0cf5: [mete, 'alineado'], 0x0cf2: [mete, 'ancho'], 0x806e: [mete, 'alto'], 0x0cf4: [mete, 'saltaPuntos'], 0x0cf3: [mete, 'saltaFilas'], 0x806d: [mete, 'saltaCapas'],
      0x0d05: [saca, 'alineado'], 0x0d02: [saca, 'ancho'], 0x0d04: [saca, 'saltaPuntos'], 0x0d03: [saca, 'saltaFilas'],
    }
    const q = de[k]
    if (q) q[0][q[1]] = v
    pixelStorei(k, v)
  }

  g.shaderSource = (s: Objeto, t: string) => d.conTexto(orden('shaderSource'), [s.n], t)
  g.bindAttribLocation = (q: Objeto, donde: number, nombre: string) => d.conTexto(orden('bindAttribLocation'), [q.n, donde], nombre)
  g.drawBuffers = (l: number[]) => d.conLista(orden('drawBuffers'), [], l)
  g.invalidateFramebuffer = (donde: number, l: number[]) => d.conLista(orden('invalidateFramebuffer'), [donde], l)
  g.invalidateSubFramebuffer = (donde: number, l: number[], ...r: number[]) => d.conLista(orden('invalidateSubFramebuffer'), [donde], l, r)
  const enlaza = g.linkProgram as (q: Objeto) => void
  g.linkProgram = (q: Objeto) => {
    q.ficha = undefined
    q.enlazado = false
    d.fichas.delete(q.n)
    enlaza(q)
  }

  const leeA = d.fija('readPixelsA', 'iiiiiii') as (...a: unknown[]) => void
  g.readPixels = (x: number, y: number, w: number, h: number, f: number, t: number, v: ArrayBufferView | number, desde = 0) => {
    if (typeof v === 'number') return leeA(x, y, w, h, f, t, v)
    d.lee(x, y, w, h, f, t, v, desde * tam(v), saca)
  }
  g.getBufferSubData = (cual: number, desde: number, v: ArrayBufferView, en = 0, largo = 0) => d.leeBufer(cual, desde, v, en * tam(v), largo ? largo * tam(v) : v.byteLength - en * tam(v))

  // Nada que esperar: el otro hilo las hace en su orden
  g.fenceSync = () => ({ n: 0, clase: -1 })
  g.clientWaitSync = () => 0x911a
  g.waitSync = () => undefined
  g.deleteSync = () => undefined
  g.isSync = () => true
  g.getSyncParameter = () => 0x9119
  g.getError = () => 0
  g.isContextLost = () => false
  g.checkFramebufferStatus = (donde: number) => d.pregunta('checkFramebufferStatus', [donde], objetos)

  const extensiones = new Map(p.extensiones.map((n) => [n, n === 'WEBGL_lose_context' ? { loseContext: () => undefined, restoreContext: () => undefined } : {}]))
  g.getSupportedExtensions = () => [...extensiones.keys()]
  g.getExtension = (n: string) => extensiones.get(n) ?? null
  g.getContextAttributes = () => ({ alpha: false, antialias: false, depth: false, stencil: false })
  g.getParameter = (k: number) => {
    if (k in p.parametros) {
      const v = p.parametros[k]
      return Array.isArray(v) ? new Int32Array(v) : v
    }
    return d.pregunta('getParameter', [k], objetos)
  }
  g.getProgramParameter = (q: Objeto, k: number) => {
    if (k === COMPLETO) return d.estado(q) !== 0
    if (k === ENLAZADO && d.estado(q)) return d.estado(q) === 1
    if (k === ENLAZADO && q.enlazado) return true
    if (k === 0x8b86) return d.ficha(q).uniformes.length
    if (k === 0x8a36) return d.ficha(q).bloques.length
    if (k === 0x8b89) return d.ficha(q).atributos.length
    // El único que espera de verdad: si está enlazado, cuando aún no ha acabado
    const v = d.pregunta('getProgramParameter', [q, k], objetos)
    if (k === ENLAZADO) q.enlazado = v === true
    return v
  }
  g.getActiveUniform = (q: Objeto, k: number) => {
    const u = d.ficha(q).uniformes[k]
    return u ? { name: u.nombre, size: u.n, type: u.tipo } : null
  }
  g.getActiveAttrib = (q: Objeto, k: number) => {
    const u = d.ficha(q).atributos[k]
    return u ? { name: u.nombre, size: u.n, type: u.tipo } : null
  }
  g.getActiveUniforms = (q: Objeto, l: number[], que: number) => (que === 0x8a3a ? l.map((k) => d.ficha(q).uniformes[k]?.bloque ?? -1) : d.pregunta('getActiveUniforms', [q, [...l], que], objetos))
  g.getActiveUniformBlockName = (q: Objeto, k: number) => d.ficha(q).bloques[k]?.nombre ?? null
  g.getActiveUniformBlockParameter = (q: Objeto, k: number, que: number) => (que === 0x8a40 ? d.ficha(q).bloques[k]?.bytes : d.pregunta('getActiveUniformBlockParameter', [q, k, que], objetos))
  g.getUniformBlockIndex = (q: Objeto, nombre: string) => {
    const k = d.ficha(q).bloques.findIndex((x) => x.nombre === nombre)
    return k < 0 ? 0xffffffff : k
  }
  g.getAttribLocation = (q: Objeto, nombre: string) => d.ficha(q).atributos.find((x) => x.nombre === nombre)?.donde ?? -1
  g.getUniformLocation = (q: Objeto, nombre: string) => d.uniforme(q, nombre)
  // Un sombreador que no compila se sabe al enlazar su programa, que es lo que mira el núcleo después: preguntarlo antes pararía el
  // juego hasta que el otro hilo lo tuviera compilado
  g.getShaderParameter = (s: Objeto, k: number) => (k === 0x8b81 ? true : d.pregunta('getShaderParameter', [s, k], objetos))
  g.getShaderInfoLog = () => ''
  g.getProgramInfoLog = (q: Objeto) => (d.estado(q) === 1 || q.enlazado ? '' : d.pregunta('getProgramInfoLog', [q], objetos))
  // Lo que casi nunca se pregunta va tal cual
  for (const n of ['getShaderPrecisionFormat', 'getInternalformatParameter', 'getFramebufferAttachmentParameter', 'getTexParameter', 'getBufferParameter', 'getIndexedParameter', 'getSamplerParameter', 'getVertexAttrib', 'isEnabled', 'getRenderbufferParameter'])
    g[n] = (...a: unknown[]) => d.pregunta(n, a, objetos)
  return g
}

