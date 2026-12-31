/**
 * El hilo que dibuja (v0.202.0; `glOrdenes.ts`): hace las órdenes de WebGL que apunta el núcleo y manda cada imagen terminada. No
 * atiende mensajes una vez en marcha: duerme en la memoria compartida, siempre con plazo (en Safari, un hilo dormido sin él no muere).
 */
import { tomarCandado } from './candado'
import { BYTES_RESPUESTA, C, CLASES, COMPLETO, DE_WEBGL, ENLAZADO, ESTADOS, EXTENSIONES, FIRMAS_PROPIAS, M, MASCARA, MEDIDAS, orden, PROPIAS, SALTO, TIPOS, type FichaPrograma, type Presentacion } from './glOrdenes'

type Gl = WebGL2RenderingContext & Record<string, (...a: unknown[]) => unknown>

export interface InicioGl {
  control: SharedArrayBuffer
  ordenes: SharedArrayBuffer
  respuesta: SharedArrayBuffer
  ancho: number
  alto: number
  candado: string
}
export type AvisoGl = { listo: true } | { imagen: ImageBitmap; ancho: number; alto: number; base: { ancho: number; alto: number } } | { error: string } | { ficha: FichaPrograma; de: number }

/** Lo que se pregunta al empezar */
const PARAMETROS = [
  0x1f00, 0x1f01, 0x1f02, 0x8b8c, 0x0d33, 0x84e8, 0x8872, 0x8b4c, 0x8b4d, 0x8869, 0x8dfb, 0x8dfd, 0x8dfc, 0x8824, 0x8cdf, 0x8d57, 0x8073, 0x88ff, 0x8a2f, 0x8a30, 0x8a34, 0x8a2b, 0x8a2d, 0x8a2e, 0x8b49, 0x8b4a, 0x80e8,
  0x80e9, 0x84fd, 0x8d6b, 0x9122, 0x9125, 0x8b4b, 0x846d, 0x846e, 0x0d3a, 0x9111, 0x8905, 0x8904, 0x84ff, 0x86a3,
]

/** Lo que se espera a que no quede ningún programa compilándose. Menos que el tope del núcleo, que después pregunta y para el juego */
const MS_COMPILANDO = 1200
/** En cada imagen, sacando fichas */
const MS_FICHAS = 6

/** Las órdenes, en un contexto. Aparte del bucle, para probarlo sin hilo */
export class HiloGl {
  private gl: Gl | null = null
  private readonly objetos: (object | null)[] = [null]
  private readonly numeros = new Map<object, number>()
  private readonly hacer: ((p: number, n: number) => void)[] = []
  private porAcabar: { n: number; p: WebGLProgram }[] = []
  /** Cuántos de ellos, desde el primero, ya están, y desde cuándo se espera a los demás */
  private acabados = 0
  private esperandoDesde = 0
  private paralelo = false
  private readonly c: Int32Array
  private readonly m: Float64Array
  private readonly estados: Uint8Array
  private readonly i: Int32Array
  private readonly f: Float32Array
  private readonly b: Uint8Array
  private readonly r: Uint8Array
  acabado = false

  private readonly lienzo: OffscreenCanvas
  private readonly mandar: (a: AvisoGl, t?: Transferable[]) => void

  constructor(d: Pick<InicioGl, 'control' | 'ordenes' | 'respuesta'>, lienzo: OffscreenCanvas, mandar: (a: AvisoGl, t?: Transferable[]) => void) {
    this.lienzo = lienzo
    this.mandar = mandar
    this.c = new Int32Array(d.control)
    this.m = new Float64Array(d.control, MEDIDAS, 16)
    this.estados = new Uint8Array(d.control, ESTADOS)
    this.i = new Int32Array(d.ordenes)
    this.f = new Float32Array(d.ordenes)
    this.b = new Uint8Array(d.ordenes)
    this.r = new Uint8Array(d.respuesta)
    this.propias()
    for (const [nombre, firma] of DE_WEBGL) this.hacer.push(this.de(nombre, firma))
    // El aviso de un programa va detrás de enlazarlo
    const enlaza = this.hacer[orden('linkProgram')]
    this.hacer[orden('linkProgram')] = (p, n) => {
      enlaza(p, n)
      if (!this.porAcabar.length) this.esperandoDesde = performance.now()
      this.porAcabar.push({ n: this.i[p], p: this.objetos[this.i[p]] as WebGLProgram })
    }
  }

  private de(nombre: string, firma: string): (p: number, n: number) => void {
    const { i, f, objetos } = this
    const uno = (t: string, k: number): ((p: number) => unknown) => (t === 'i' ? (p) => i[p + k] : t === 'f' ? (p) => f[p + k] : (p) => objetos[i[p + k]])
    if (/[sdl]/.test(firma)) {
      // La última es la larga; delante va lo demás, de una palabra
      if (nombre === 'invalidateSubFramebuffer') return (p) => this.llama(nombre, [i[p], this.lista(p + 1), ...i.subarray(p + 2 + i[p + 1], p + 6 + i[p + 1])])
      const fijas = [...firma.slice(0, -1)].map(uno)
      const larga = firma.at(-1)
      const n = fijas.length
      // WebGL pide los datos de `bufferData` antes que para qué son
      if (nombre === 'bufferData') return (p) => this.gl!.bufferData(i[p], this.datos(p + 2) as Uint8Array<ArrayBuffer>, i[p + 1])
      return (p) => this.llama(nombre, [...fijas.map((g) => g(p)), larga === 's' ? this.texto(p + n) : larga === 'l' ? this.lista(p + n) : this.datos(p + n)])
    }
    const [a, b, c, d, e] = [...firma].map(uno)
    const gl = () => this.gl as Record<string, (...x: unknown[]) => unknown>
    switch (firma.length) {
      case 0:
        return () => gl()[nombre]()
      case 1:
        return (p) => gl()[nombre](a(p))
      case 2:
        return (p) => gl()[nombre](a(p), b(p))
      case 3:
        return (p) => gl()[nombre](a(p), b(p), c(p))
      case 4:
        return (p) => gl()[nombre](a(p), b(p), c(p), d(p))
      case 5:
        return (p) => gl()[nombre](a(p), b(p), c(p), d(p), e(p))
      default: {
        const todas = [...firma].map(uno)
        return (p) => gl()[nombre](...todas.map((g) => g(p)))
      }
    }
  }

  private llama(nombre: string, a: unknown[]): unknown {
    return (this.gl as Record<string, (...x: unknown[]) => unknown>)[nombre](...a)
  }

  /** Datos: una palabra con el tipo y los bytes, y detrás los datos. -1, ninguno */
  private datos(p: number): ArrayBufferView | null {
    const v = this.i[p]
    if (v === -1) return null
    const T = TIPOS[v >>> 28]
    return new T(this.i.buffer as unknown as ArrayBuffer, (p + 1) * 4, (v & 0xfffffff) / T.BYTES_PER_ELEMENT) as unknown as ArrayBufferView
  }
  private texto(p: number): string {
    const n = this.i[p]
    // TextDecoder no lee de la memoria compartida
    return new TextDecoder().decode(this.b.slice((p + 1) * 4, (p + 1) * 4 + n))
  }
  private lista(p: number): number[] {
    return Array.from(this.i.subarray(p + 1, p + 1 + this.i[p]))
  }

  private propias(): void {
    const { i } = this
    const F: Record<(typeof PROPIAS)[number], (p: number) => void> = {
      SALTO: () => undefined,
      LIENZO: (p) => {
        if (this.lienzo.width !== i[p]) this.lienzo.width = i[p]
        if (this.lienzo.height !== i[p + 1]) this.lienzo.height = i[p + 1]
      },
      CONTEXTO: (p) => this.contesta(this.contexto(JSON.parse(this.texto(p)) as WebGLContextAttributes)),
      PRESENTA: (p) => this.presenta(i[p], i[p + 1], i[p + 2], i[p + 3]),
      LLAMA: (p) => this.contesta(this.pregunta(JSON.parse(this.texto(p)) as { m: string; a: unknown[] })),
      FICHA: (p) => {
        const o = this.objetos[i[p]] as WebGLProgram
        // El núcleo ya la tiene: que no se le vuelva a mandar (al abrir, con la lista del juego, son cientos)
        this.quita(o)
        Atomics.store(this.estados, i[p], this.gl!.getProgramParameter(o, ENLAZADO) ? 1 : 2)
        this.contesta(this.ficha(o))
      },
      LEE: (p) => {
        const T = i[p + 5] === 0x1406 ? Float32Array : i[p + 5] === 0x1405 ? Uint32Array : i[p + 5] === 0x1404 ? Int32Array : i[p + 5] === 0x1401 || i[p + 5] === 0x1400 ? (i[p + 5] === 0x1401 ? Uint8Array : Int8Array) : Uint16Array
        const d = new T(this.r.buffer as unknown as ArrayBuffer, 0, Math.floor(BYTES_RESPUESTA / T.BYTES_PER_ELEMENT)) as unknown as Uint8Array<ArrayBuffer>
        // Sin que lo que tuviera puesto el núcleo para sus lecturas cambie dónde caen aquí
        const gl = this.gl!
        const antes = [0x0d02, 0x0d03, 0x0d04].map((k) => gl.getParameter(k) as number)
        for (const k of [0x0d02, 0x0d03, 0x0d04]) gl.pixelStorei(k, 0)
        gl.readPixels(i[p], i[p + 1], i[p + 2], i[p + 3], i[p + 4], i[p + 5], d)
        ;[0x0d02, 0x0d03, 0x0d04].forEach((k, x) => gl.pixelStorei(k, antes[x]))
        this.acusa(0)
      },
      LEEBUFER: (p) => {
        this.gl!.getBufferSubData(i[p], i[p + 1], new Uint8Array(this.r.buffer as SharedArrayBuffer, 0, i[p + 2]) as unknown as Uint8Array<ArrayBuffer>)
        this.acusa(0)
      },
      UBICA: (p) => this.pon(i[p], this.gl!.getUniformLocation(this.objetos[i[p + 1]] as WebGLProgram, this.texto(p + 2))),
      CREA: (p) => {
        const clase = CLASES[i[p + 1]]
        if (clase === 'Program') this.estados[i[p]] = 0
        this.pon(i[p], this.llama(`create${clase}`, clase === 'Shader' ? [i[p + 2]] : []) as object)
      },
      FIN: () => {
        this.gl?.getExtension('WEBGL_lose_context')?.loseContext()
        this.acabado = true
      },
      bufferDataTam: (p) => this.gl!.bufferData(i[p], i[p + 1], i[p + 2]),
      texImage2DDesde: (p) => this.llama('texImage2D', [...i.subarray(p, p + 9)]),
      texSubImage2DDesde: (p) => this.llama('texSubImage2D', [...i.subarray(p, p + 9)]),
      texImage3DDesde: (p) => this.llama('texImage3D', [...i.subarray(p, p + 10)]),
      texSubImage3DDesde: (p) => this.llama('texSubImage3D', [...i.subarray(p, p + 11)]),
      readPixelsA: (p) => this.llama('readPixels', [...i.subarray(p, p + 7)]),
      BORRA: (p) => {
        const o = this.objetos[i[p]]
        const clase = CLASES[i[p + 1]]
        if (!o) return
        if (clase === 'Program') this.quita(o)
        this.numeros.delete(o)
        this.objetos[i[p]] = null
        if (clase) this.llama(`delete${clase}`, [o])
      },
    }
    if (FIRMAS_PROPIAS.length !== PROPIAS.length) throw new Error('Órdenes propias sin firma')
    for (const n of PROPIAS) this.hacer.push(F[n])
  }

  private quita(o: object): void {
    this.porAcabar = this.porAcabar.filter((x) => x.p !== o)
    this.acabados = 0
  }

  private pon(n: number, o: object | null): void {
    this.objetos[n] = o
    if (o) this.numeros.set(o, n)
  }

  private contexto(atributos: WebGLContextAttributes): Presentacion | null {
    const gl = this.lienzo.getContext('webgl2', atributos) as Gl | null
    if (!gl) return null
    this.gl = gl
    const extensiones = EXTENSIONES.filter((n) => gl.getExtension(n))
    this.paralelo = extensiones.includes('KHR_parallel_shader_compile')
    const parametros: Record<number, unknown> = {}
    for (const p of PARAMETROS) {
      const v = gl.getParameter(p) as unknown
      parametros[p] = ArrayBuffer.isView(v) ? Array.from(v as unknown as number[]) : v
    }
    while (gl.getError());
    return { extensiones, parametros }
  }

  private pregunta({ m, a }: { m: string; a: unknown[] }): unknown {
    const objeto = (x: unknown) => (x && typeof x === 'object' && 'o' in x ? this.objetos[(x as { o: number }).o] : x)
    const v = this.llama(m, a.map(objeto))
    if (v && typeof v === 'object') {
      const n = this.numeros.get(v)
      if (n !== undefined) return { o: n }
      if (ArrayBuffer.isView(v)) return Array.from(v as unknown as number[])
      if (Array.isArray(v)) return v
      // Los datos de un uniforme o de un atributo, con sus campos en el prototipo
      const { name, size, type, precision, rangeMin, rangeMax } = v as Record<string, unknown>
      return { name, size, type, precision, rangeMin, rangeMax }
    }
    return v
  }

  private ficha(p: WebGLProgram): FichaPrograma {
    const gl = this.gl!
    const n = (q: number) => (gl.getProgramParameter(p, q) as number) || 0
    const uniformes = Array.from({ length: n(0x8b86) }, (_, k) => {
      const u = gl.getActiveUniform(p, k)
      return { nombre: u?.name ?? '', tipo: u?.type ?? 0, n: u?.size ?? 0, esta: !!u && gl.getUniformLocation(p, u.name) !== null, bloque: u ? ((gl.getActiveUniforms(p, [k], 0x8a3a) as number[])[0] ?? -1) : -1 }
    })
    const bloques = Array.from({ length: n(0x8a36) }, (_, k) => ({ nombre: gl.getActiveUniformBlockName(p, k) ?? '', bytes: gl.getActiveUniformBlockParameter(p, k, 0x8a40) as number }))
    const atributos = Array.from({ length: n(0x8b89) }, (_, k) => {
      const u = gl.getActiveAttrib(p, k)
      return { nombre: u?.name ?? '', tipo: u?.type ?? 0, n: u?.size ?? 0, donde: u ? gl.getAttribLocation(p, u.name) : -1 }
    })
    return { uniformes, bloques, atributos }
  }

  /** La respuesta que espera el núcleo, en JSON */
  private contesta(v: unknown): void {
    const t = new TextEncoder().encode(JSON.stringify(v ?? null))
    this.r.set(t)
    this.acusa(t.length)
  }
  private acusa(bytes: number): void {
    this.c[C.largo] = bytes
    Atomics.add(this.c, C.respuesta, 1)
    Atomics.notify(this.c, C.respuesta)
  }

  private presenta(ancho: number, alto: number, bw: number, bh: number): void {
    const antes = performance.now()
    this.revisar()
    if (this.gl!.isContextLost()) Atomics.store(this.c, C.perdido, 1)
    else {
      const imagen = this.lienzo.transferToImageBitmap()
      this.mandar({ imagen, ancho, alto, base: { ancho: bw, alto: bh } }, [imagen])
    }
    const ms = performance.now() - antes
    this.m[M.msEnvio] += ms
    this.m[M.imagenes]++
    Atomics.add(this.c, C.enviadas, 1)
    Atomics.notify(this.c, C.enviadas)
  }

  /**
   * Los programas que ya se han acabado de compilar: preguntarlo no espera. Todo lo demás que se le pide a uno nuevo, en Safari,
   * espera también a los que se estén compilando (paradas de casi medio segundo en Super Smash Bros., v0.203.0): su ficha no se
   * saca hasta que no queda ninguno en marcha, con un plazo
   */
  private revisar(): void {
    if (!this.porAcabar.length || !this.paralelo) return
    const gl = this.gl!
    const t0 = performance.now()
    while (this.acabados < this.porAcabar.length && gl.getProgramParameter(this.porAcabar[this.acabados].p, COMPLETO)) this.acabados++
    if (this.acabados < this.porAcabar.length) {
      if (t0 - this.esperandoDesde < MS_COMPILANDO) return
      // Los que ya están, delante, aunque haya otro que tarda
      const [hechos, resto] = [true, false].map((v) => this.porAcabar.filter(({ p }) => !!gl.getProgramParameter(p, COMPLETO) === v))
      this.porAcabar = [...hechos, ...resto]
      this.acabados = hechos.length
    }
    while (this.acabados > 0 && performance.now() - t0 < MS_FICHAS) {
      const { n, p } = this.porAcabar.shift()!
      this.acabados--
      const bien = gl.getProgramParameter(p, ENLAZADO)
      // Su ficha va sola, antes de que el núcleo sepa que está: así no la tiene que pedir y esperar
      if (bien) this.mandar({ ficha: this.ficha(p), de: n })
      Atomics.store(this.estados, n, bien ? 1 : 2)
    }
    if (!this.acabados) this.esperandoDesde = t0
  }

  /** Lo que haya apuntado, hasta `hasta`. Dice por dónde va */
  tanda(desde: number, hasta: number): number {
    const { i, hacer } = this
    const antes = performance.now()
    let p = desde
    let n = 0
    while (p !== hasta && !this.acabado) {
      const k = p & MASCARA
      const v = i[k]
      hacer[v & 0xff](k + 1, v >>> 8)
      // El salto al principio de la memoria no dice lo que ocupa: es hasta el final
      p = (p + ((v & 0xff) === SALTO ? MASCARA + 1 - k : v >>> 8)) | 0
      // Que el núcleo tenga sitio mientras se dibuja
      if ((++n & 255) === 0) this.leido(p)
    }
    this.leido(p)
    const ms = performance.now() - antes
    this.m[M.msOrdenes] += ms
    this.m[M.ordenes] += n
    this.m[M.vueltas]++
    if (ms > this.m[M.msMayor]) this.m[M.msMayor] = ms
    return p
  }
  private leido(p: number): void {
    Atomics.store(this.c, C.leido, p)
    Atomics.notify(this.c, C.leido)
  }

  bucle(): void {
    const { c } = this
    let p = Atomics.load(c, C.leido)
    let quieto = 0
    while (!this.acabado) {
      const w = Atomics.load(c, C.escrito)
      if (w !== p) {
        p = this.tanda(p, w)
        quieto = 0
        continue
      }
      this.revisar()
      Atomics.store(c, C.dormido, 1)
      // Con programas a medias, se vuelve a mirar pronto; con el juego en pausa, de tarde en tarde
      if (Atomics.wait(c, C.escrito, p, this.porAcabar.length && this.paralelo ? 2 : quieto > 20 ? 1000 : 50) === 'timed-out') quieto++
      Atomics.store(c, C.dormido, 0)
    }
  }
}

// En las pruebas se carga sin ser un hilo
if (typeof document === 'undefined' && typeof self !== 'undefined' && typeof (self as unknown as { importScripts?: unknown }).importScripts === 'function')
  self.onmessage = ({ data }: MessageEvent<InicioGl>) => {
    const mandar = (a: AvisoGl, t: Transferable[] = []) => (self as unknown as Worker).postMessage(a, t)
    try {
      if (data.candado) tomarCandado(data.candado)
      // Sin WebGL 2 en este hilo se dibuja en el del juego, como siempre
      if (!new OffscreenCanvas(1, 1).getContext('webgl2')) throw new Error('Sin WebGL 2 en el hilo de dibujo')
      const hilo = new HiloGl(data, new OffscreenCanvas(data.ancho, data.alto), mandar)
      mandar({ listo: true })
      hilo.bucle()
    } catch (e) {
      mandar({ error: (e as Error)?.message ?? String(e) })
      const c = new Int32Array(data.control)
      Atomics.store(c, C.perdido, 2)
      for (const k of [C.respuesta, C.leido, C.enviadas]) Atomics.notify(c, k)
    }
    self.close()
  }
