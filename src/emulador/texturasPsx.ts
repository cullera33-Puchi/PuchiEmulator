/**
 * Texturas en HD de PlayStation (v0.104.0): qué imagen de un pack de DuckStation va en cada textura del juego. Lo usa
 * `DibujoPsx`; aquí no hay WebGL.
 *
 * Una página de texturas (256 x 256 puntos) con una paleta es una `Pagina`, y se parte en 16 bloques de 64 x 64. Cada
 * bloque que lleva alguna imagen se compone a `DETALLE` veces su tamaño, con la textura del juego donde el pack no llega,
 * y se guarda en un sitio de la tarjeta gráfica. Los bloques iguales comparten sitio aunque cambien de página: un
 * personaje animado vuelve a los suyos.
 */
import type { IndicePsx } from '../lib/packsPsx'

/** Puntos de la imagen por cada punto de la textura: el aumento más habitual de los packs */
export const DETALLE = 4
const LADO = 64 * DETALLE
export const BYTES_BLOQUE = LADO * LADO * 4
/** Páginas a la vez: van en 8 bits de cada vértice, con el 0 para «sin texturas en HD» */
export const PAGINAS = 255
/** Lo que se compone en un fotograma, para que ninguno se alargue: 6 MB */
const BLOQUES_POR_FOTOGRAMA = 24
/** Imágenes preparadas que se guardan, por si un bloque se vuelve a componer */
const BYTES_IMAGENES = 96 * 1024 * 1024
const PALETAS = 1024
/** Cuadros de 16 x 16 por fila de la memoria de vídeo */
const CUADROS = 64
/** Fotogramas en los que un bloque puede volver a hacer falta (al salir de un menú, por ejemplo) */
const RECIENTE = 600

type Caja = readonly [number, number, number, number]

/** Lo que hace el núcleo (nucleos/psx/Hd.c) */
export interface SumasPsx {
  /** La memoria de vídeo sin lo dibujado, 1024 x 512 */
  espejo(): Uint16Array
  /** La suma de un trozo: [alta, baja] */
  zona(x: number, y: number, w: number, h: number): readonly [number, number]
  /** Prepara unos grupos de entradas (ver `grupos`) y devuelve cómo buscar en ellos la paleta de esa posición */
  buscador(grupos: Uint32Array): (x: number, y: number) => number[]
}

/** Dónde se dejan los bloques: la tarjeta gráfica */
export interface SitiosPsx {
  /** Los que hay ahora: empiezan pocos y crecen cuando hacen falta, porque cada uno son 256 KB (v0.108.0) */
  cuantos: number
  maximo: number
  /** Hace sitio para más, sin perder lo que hay. False si no puede */
  crecer(): boolean
  poner(sitio: number, datos: Uint8Array): void
  /** Lo que está por dibujar tiene que salir antes de cambiar la tabla */
  vaciar(): void
}

/** Un envío del juego que está en el pack, o lo que queda de él: `trozos`, en la memoria de vídeo (x0, y0, x1, y1) */
interface Envio {
  x: number
  y: number
  w: number
  h: number
  alto: number
  bajo: number
  a: number
  b: number
  trozos: readonly Caja[]
}

/** Una imagen puesta en una página: `caja`, en puntos de la página; `x` e `y`, dónde cae el principio de la imagen */
interface Puesta {
  e: number
  x: number
  y: number
  caja: Caja
}

const POR_MIRAR = 0
const NADA = 1
const PUESTO = 2

interface Pagina {
  clave: number
  modo: number
  px: number
  py: number
  cx: number
  cy: number
  /** Hasta qué columna de 64 llega su paleta */
  ultimo: number
  /** Las marcas de sus columnas y de la fila de su paleta cuando se miró */
  marcas: number[]
  puestas: Puesta[]
  /** Su fila de la tabla, o -1 */
  fila: number
  fotograma: number
  bloques: Uint8Array
  /** En qué fotograma se intentó poner por última vez */
  probado: Uint32Array
  sitio: Int32Array
  turno: Uint32Array
  firma: string[]
  /** La suma de su paleta entera, para la firma de los bloques a medias */
  paleta: string
}

export interface FotoTexturas {
  envios: Envio[]
  columnas: Uint32Array
  filas: Uint32Array
  dibujados: Uint8Array
}

const corta = (a: Caja, b: Caja): Caja => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]
const vacia = (c: Caja) => c[2] <= c[0] || c[3] <= c[1]

/** Los grupos de las entradas de página por colores de la paleta, como los lee `puchi_hd_paleta` */
export function grupos(ind: IndicePsx, modo: number): Uint32Array {
  const por = new Map<number, number[]>()
  for (let i = ind.envios; i < ind.n; i++) {
    if ((ind.modo[i] & 3) !== modo) continue
    const k = ind.desde[i] | (ind.hasta[i] << 16)
    const l = por.get(k)
    if (l) l.push(i)
    else por.set(k, [i])
  }
  const sale: number[] = []
  for (const [k, l] of por) {
    sale.push(k, l.length)
    for (const i of l) sale.push(ind.paletaBajo[i], ind.paletaAlto[i], i)
  }
  return new Uint32Array(sale)
}

export class TexturasPsx {
  /** De cada página (fila) y cada uno de sus 16 bloques, su sitio más 1; 0, la textura del juego */
  readonly tabla = new Uint16Array(16 * PAGINAS)
  tablaCambiada = false
  /** La siguiente imagen que hay que preparar; quien la pide llama a `llega` */
  readonly pedidas = new Map<number, number>()

  private readonly ind: IndicePsx
  private readonly sumas: SumasPsx
  private readonly sitios: SitiosPsx
  private envios: Envio[] = []
  /**
   * Marcas que cambian con lo que hay: de cada columna de 64 en las dos filas de páginas y, para las paletas, de cada 64
   * puntos de cada fila. Más finas, porque la memoria de la imagen se borra en cada fotograma y suele estar al lado
   */
  private columnas = new Uint32Array(32)
  private filas = new Uint32Array(16 * 512)
  private marca = 1
  /** Cuadros de 16 x 16 con algún envío del pack */
  private readonly conEnvio = new Uint8Array(CUADROS * 32)
  /** Cuadros con algo dibujado: lo que hay de verdad no está en `espejo`, y ahí no vale ninguna imagen del pack */
  private readonly dibujados = new Uint8Array(CUADROS * 32)
  private readonly paginas = new Map<number, Pagina>()
  private ultima: Pagina | null = null
  private readonly filaDe: (Pagina | null)[] = Array.from({ length: PAGINAS }, () => null)
  private fotograma = 1
  /** De cada sitio: qué bloque tiene, cuándo se usó y cuántas veces ha cambiado */
  private readonly firmaDe: string[]
  private readonly usado: Uint32Array
  private readonly turnos: Uint32Array
  private readonly porFirma = new Map<string, number>()
  /** Con algún punto opaco. Una pieza que resta y no los lleva se dibuja de una vez (v0.139.0) */
  private readonly opacos: Uint8Array
  /** Lo mismo de los bloques que usa la última pieza que ha pasado por `fila` */
  conOpacos = false
  private aguja = 0
  private compuestos = 0
  /** null, la imagen no se ha podido leer */
  private readonly imagenes = new Map<number, Uint8Array | null>()
  private bytes = 0
  private readonly enCamino = new Set<number>()
  private readonly buscadores: (((x: number, y: number) => number[]) | null)[]
  private readonly deDirectos: number[] = []
  private readonly paletas = new Map<string, number[]>()
  private readonly zonas = new Map<number, { marcas: string; alto: number; bajo: number }>()
  private readonly bloque = new Uint8Array(BYTES_BLOQUE)
  /** Para el registro */
  puestas = 0
  fallidas = 0

  constructor(ind: IndicePsx, sumas: SumasPsx, sitios: SitiosPsx) {
    this.ind = ind
    this.sumas = sumas
    this.sitios = sitios
    this.firmaDe = Array.from({ length: sitios.maximo }, () => '')
    this.usado = new Uint32Array(sitios.maximo)
    this.turnos = new Uint32Array(sitios.maximo)
    this.opacos = new Uint8Array(sitios.maximo)
    this.buscadores = [0, 1].map((modo) => {
      const g = grupos(ind, modo)
      return g.length ? sumas.buscador(g) : null
    })
    for (let i = ind.envios; i < ind.n; i++) if ((ind.modo[i] & 3) === 2) this.deDirectos.push(i)
  }

  // ---- La memoria de vídeo ----

  /** Al empezar cada fotograma */
  empezar(): void {
    this.fotograma++
    this.compuestos = 0
    // Lo que se pidió y ya no se ve, fuera
    for (const [e, f] of this.pedidas) if (this.fotograma - f > 120) this.pedidas.delete(e)
  }

  /** La memoria de vídeo entera ha cambiado de golpe */
  todo(): void {
    this.envios = []
    this.conEnvio.fill(0)
    this.dibujados.fill(0)
    for (let i = 0; i < 32; i++) this.columnas[i] = ++this.marca
    this.filas.fill(this.marca)
  }

  /** El juego manda algo, con su suma */
  envio(x: number, y: number, w: number, h: number, alto: number, bajo: number): void {
    this.cambia(x, y, w, h)
    if (y + h > 512) return
    const [a, b] = this.buscar(alto, bajo)
    if (a === b) return
    const n = { x, y, w, h, alto, bajo, a, b, trozos: [[x, y, x + w, y + h] as const] }
    this.envios.push(n)
    this.senalar(n)
  }

  /** El mismo envío otra vez, sin que nadie haya tocado el anterior: todo sigue igual (v0.139.0) */
  yaEnviado(x: number, y: number, w: number, h: number, alto: number, bajo: number): boolean {
    if (this.hay(this.dibujados, x, y, w, h)) return false
    const [a, b] = this.buscar(alto, bajo)
    if (!this.hay(this.conEnvio, x, y, w, h)) return a === b
    return a !== b && this.envios.some((n) => n.x === x && n.y === y && n.w === w && n.h === h && n.alto === alto && n.bajo === bajo && n.trozos.length === 1 && n.trozos[0].every((v, i) => v === [x, y, x + w, y + h][i]))
  }

  /** Queda algo del pack en los cuadros de esa zona */
  quedaEnvio(x: number, y: number, w: number, h: number): boolean {
    return this.hay(this.conEnvio, x, y, w, h)
  }

  /** Esa zona tiene otra cosa: un envío, un relleno o una copia */
  cambia(x: number, y: number, w: number, h: number): void {
    this.marcar(x, y, w, h)
    // En los cuadros tapados enteros ya no hay nada dibujado
    const [a, b] = [(x + 15) >> 4, (x + w) >> 4]
    if (a < b) for (let cy = (y + 15) >> 4; cy < (y + h) >> 4; cy++) this.dibujados.fill(0, cy * CUADROS + a, cy * CUADROS + b)
    this.quitar(x, y, w, h)
  }

  copia(sx: number, sy: number, x: number, y: number, w: number, h: number): void {
    const dibujo = this.hay(this.dibujados, sx, sy, w, h)
    this.cambia(x, y, w, h)
    if (dibujo) this.dibujado(x, y, w, h)
  }

  private marcar(x: number, y: number, w: number, h: number): void {
    const x1 = Math.min(1023, x + w - 1)
    const y1 = Math.min(511, y + h - 1)
    this.marca++
    for (let f = y >> 8; f <= y1 >> 8; f++) for (let c = x >> 6; c <= x1 >> 6; c++) this.columnas[f * 16 + c] = this.marca
    for (let f = y; f <= y1; f++) this.filas.fill(this.marca, f * 16 + (x >> 6), f * 16 + (x1 >> 6) + 1)
  }

  /** El juego dibuja en esa zona. Casi siempre es la imagen, que ya está señalada */
  dibujado(x: number, y: number, w: number, h: number): void {
    const cx1 = Math.min(CUADROS - 1, (x + w - 1) >> 4)
    const y1 = Math.min(511, y + h - 1)
    let nuevo = false
    for (let cy = y >> 4; cy <= y1 >> 4; cy++)
      for (let cx = x >> 4; cx <= cx1; cx++) {
        const k = cy * CUADROS + cx
        if (this.dibujados[k]) continue
        this.dibujados[k] = 1
        nuevo = true
      }
    if (nuevo) this.marcar(x, y, w, h)
    if (this.hay(this.conEnvio, x, y, w, h)) {
      if (!nuevo) this.marcar(x, y, w, h)
      this.quitar(x, y, w, h)
    }
  }

  private hay(cuadros: Uint8Array, x: number, y: number, w: number, h: number): boolean {
    const x1 = Math.min(CUADROS - 1, (x + w - 1) >> 4)
    const y1 = Math.min(31, (y + h - 1) >> 4)
    for (let cy = y >> 4; cy <= y1; cy++) for (let cx = x >> 4; cx <= x1; cx++) if (cuadros[cy * CUADROS + cx]) return true
    return false
  }

  private senalar(n: Envio): void {
    for (const [x0, y0, x1, y1] of n.trozos) for (let cy = y0 >> 4; cy <= (y1 - 1) >> 4; cy++) this.conEnvio.fill(1, cy * CUADROS + (x0 >> 4), cy * CUADROS + ((x1 - 1) >> 4) + 1)
  }

  private quitar(x: number, y: number, w: number, h: number): void {
    if (!this.hay(this.conEnvio, x, y, w, h)) return
    const q: Caja = [x, y, x + w, y + h]
    let cambia = false
    const quedan: Envio[] = []
    for (const n of this.envios) {
      if (n.trozos.every((t) => vacia(corta(t, q)))) {
        quedan.push(n)
        continue
      }
      cambia = true
      const trozos: Caja[] = []
      for (const t of n.trozos) {
        const c = corta(t, q)
        if (vacia(c)) {
          trozos.push(t)
          continue
        }
        for (const p of [[t[0], t[1], t[2], c[1]], [t[0], c[3], t[2], t[3]], [t[0], c[1], c[0], c[3]], [c[2], c[1], t[2], c[3]]] as const) if (!vacia(p)) trozos.push(p)
      }
      // Uno muy partido casi no enseña nada: se da por perdido
      if (trozos.length && trozos.length <= 32) quedan.push({ ...n, trozos })
    }
    if (!cambia) return
    this.envios = quedan
    this.conEnvio.fill(0)
    for (const n of quedan) this.senalar(n)
  }

  /** Entradas de envío con esa suma: [desde, hasta) */
  private buscar(alto: number, bajo: number): [number, number] {
    const { alto: A, bajo: B, envios } = this.ind
    let i = 0
    let j = envios
    while (i < j) {
      const m = (i + j) >> 1
      if (A[m] < alto || (A[m] === alto && B[m] < bajo)) i = m + 1
      else j = m
    }
    let k = i
    while (k < envios && A[k] === alto && B[k] === bajo) k++
    return [i, k]
  }

  // ---- Páginas ----

  private marcasDe(p: Pagina): number[] {
    const l: number[] = []
    for (let c = 0; c < 1 << p.modo; c++) l.push(this.columnas[p.py / 16 + (((p.px >> 6) + c) & 15)])
    if (p.modo < 2) for (let c = p.cx >> 6; c <= p.ultimo; c++) l.push(this.filas[p.cy * 16 + c])
    return l
  }

  /**
   * La fila de la tabla más 1 para una pieza que usa esos puntos de una página (los registros de la PlayStation:
   * `textura`, página y modo; `clut`, dónde está la paleta), o 0 si ahí manda la textura del juego
   */
  fila(textura: number, clut: number, u0: number, v0: number, u1: number, v1: number): number {
    const modo = Math.min(2, (textura >> 7) & 3)
    const clave = (textura & 31) | (modo << 5) | (modo < 2 ? (clut & 0x7fff) << 7 : 0)
    let p = this.ultima
    if (!p || p.clave !== clave) {
      p = this.paginas.get(clave) ?? this.nueva(clave, textura, modo, clut)
      this.ultima = p
    }
    if (!this.alDia(p)) this.mirar(p)
    if (!p.puestas.length) return 0
    p.fotograma = this.fotograma
    let alguno = false
    this.conOpacos = false
    for (let by = v0 >> 6; by <= v1 >> 6; by++)
      for (let bx = u0 >> 6; bx <= u1 >> 6; bx++) {
        const k = by * 4 + bx
        let e = p.bloques[k]
        if (e === NADA) continue
        if (e === PUESTO && this.turnos[p.sitio[k]] !== p.turno[k]) e = POR_MIRAR
        if (e !== PUESTO) {
          // Con sus imágenes en camino, una vez por fotograma. Mientras, la textura del juego (v0.105.0): la fila seguía
          // llevando a lo de antes si otro bloque de la misma pieza sí estaba
          const listo = p.probado[k] !== this.fotograma && this.componer(p, k)
          p.probado[k] = this.fotograma
          if (!listo) {
            this.apuntar(p, k, 0)
            continue
          }
        }
        this.usado[p.sitio[k]] = this.fotograma
        if (this.opacos[p.sitio[k]]) this.conOpacos = true
        alguno = true
      }
    return alguno ? p.fila + 1 : 0
  }

  private alDia(p: Pagina): boolean {
    const m = p.marcas
    if (!m.length) return false
    const f = p.py / 16
    const c = p.px >> 6
    const n = 1 << p.modo
    for (let i = 0; i < n; i++) if (this.columnas[f + ((c + i) & 15)] !== m[i]) return false
    if (p.modo < 2) for (let c = p.cx >> 6; c <= p.ultimo; c++) if (this.filas[p.cy * 16 + c] !== m[n + c - (p.cx >> 6)]) return false
    return true
  }

  private nueva(clave: number, textura: number, modo: number, clut: number): Pagina {
    if (this.paginas.size > 4000) for (const [k, p] of this.paginas) if (this.fotograma - p.fotograma > 600) this.olvidar(k, p)
    const p: Pagina = {
      clave,
      modo,
      px: (textura & 15) * 64,
      py: ((textura >> 4) & 1) * 256,
      cx: (clut & 63) * 16,
      cy: (clut >> 6) & 511,
      ultimo: Math.min(1023, (clut & 63) * 16 + (modo ? 255 : 15)) >> 6,
      marcas: [],
      puestas: [],
      fila: -1,
      fotograma: this.fotograma,
      bloques: new Uint8Array(16),
      probado: new Uint32Array(16),
      sitio: new Int32Array(16),
      turno: new Uint32Array(16),
      firma: Array.from({ length: 16 }, () => ''),
      paleta: '',
    }
    this.paginas.set(clave, p)
    return p
  }

  private olvidar(k: number, p: Pagina): void {
    if (p.fila >= 0) this.filaDe[p.fila] = null
    this.paginas.delete(k)
  }

  /** Qué imágenes van en la página con lo que hay ahora en la memoria de vídeo */
  private mirar(p: Pagina): void {
    p.marcas = this.marcasDe(p)
    p.puestas = []
    const { ind } = this
    const s = 2 - p.modo
    const ancho = 64 << p.modo
    const pagina: Caja = [p.px, p.py, p.px + ancho, p.py + 256]
    const paletas = new Map<number, boolean>()
    const esSuPaleta = (i: number) => {
      if (p.modo === 2) return true
      let si = paletas.get(i)
      if (si === undefined) paletas.set(i, (si = this.mismaPaleta(p, i)))
      return si
    }
    for (const n of this.envios) {
      if (n.x >= pagina[2] || n.x + n.w <= pagina[0] || n.y >= pagina[3] || n.y + n.h <= pagina[1]) continue
      for (let i = n.a; i < n.b; i++) {
        if ((ind.modo[i] & 3) !== p.modo || !esSuPaleta(i)) continue
        const [dx, dy, w, h] = ind.caja.subarray(i * 4, i * 4 + 4)
        const x = ((n.x - p.px) << s) + dx
        const y = n.y - p.py + dy
        for (const t of n.trozos) {
          const c = corta(t, pagina)
          if (vacia(c)) continue
          const caja = corta([(c[0] - p.px) << s, c[1] - p.py, (c[2] - p.px) << s, c[3] - p.py], [x, y, x + w, y + h])
          if (!vacia(caja)) p.puestas.push({ e: i, x, y, caja })
        }
      }
    }
    p.paleta = p.modo < 2 ? this.zona(p.cx, p.cy, Math.min(p.modo ? 256 : 16, 1024 - p.cx), 1).join('-') : ''
    for (const i of this.dePagina(p)) {
      const [x, y, w, h] = ind.caja.subarray(i * 4, i * 4 + 4)
      const vx = p.px + (x >> s)
      const vw = (x + w >> s) - (x >> s)
      if (vw <= 0 || vx + vw > 1024 || y + h > 256 || this.hay(this.dibujados, vx, p.py + y, vw, h)) continue
      const [alto, bajo] = this.zona(vx, p.py + y, vw, h)
      if (alto === ind.alto[i] && bajo === ind.bajo[i]) p.puestas.push({ e: i, x, y, caja: [x, y, x + w, y + h] })
    }
    p.bloques.fill(p.puestas.length ? POR_MIRAR : NADA)
    p.probado.fill(0)
  }

  /** Las entradas de página con la paleta de esta: son las mismas mientras no cambien sus colores */
  private dePagina(p: Pagina): number[] {
    if (p.modo === 2) return this.deDirectos
    const b = this.buscadores[p.modo]
    if (!b) return []
    const k = `${p.modo}|${p.paleta}`
    let l = this.paletas.get(k)
    if (!l) {
      if (this.paletas.size >= PALETAS) this.paletas.clear()
      this.paletas.set(k, (l = b(p.cx, p.cy)))
    }
    return l
  }

  private mismaPaleta(p: Pagina, i: number): boolean {
    const { ind } = this
    const [desde, hasta] = [ind.desde[i], ind.hasta[i]]
    if (p.cx + hasta >= 1024) return false
    const es = ([a, b]: readonly [number, number]) => a === ind.paletaAlto[i] && b === ind.paletaBajo[i]
    // Las versiones antiguas de DuckStation sumaban los mismos colores contados desde el primero
    return es(this.zona(p.cx + desde, p.cy, hasta - desde + 1, 1)) || (desde > 0 && es(this.zona(p.cx, p.cy, hasta - desde + 1, 1)))
  }

  /** La suma de un trozo, guardada mientras nadie escriba en sus columnas o en su fila */
  private zona(x: number, y: number, w: number, h: number): readonly [number, number] {
    const k = x + y * 1024 + w * 524288 + h * 1073741824
    let marcas = ''
    if (h === 1) for (let c = x >> 6; c <= (x + w - 1) >> 6; c++) marcas += `${this.filas[y * 16 + c]},`
    else for (let f = y >> 8; f <= (y + h - 1) >> 8; f++) for (let c = x >> 6; c <= (x + w - 1) >> 6; c++) marcas += `${this.columnas[f * 16 + c]},`
    const z = this.zonas.get(k)
    if (z?.marcas === marcas) return [z.alto, z.bajo]
    if (this.zonas.size > 20_000) this.zonas.clear()
    const [alto, bajo] = this.sumas.zona(x, y, w, h)
    this.zonas.set(k, { marcas, alto, bajo })
    return [alto, bajo]
  }

  // ---- Bloques ----

  /** Deja un bloque en su sitio. False si no lleva imágenes, si aún no han llegado o si no hay sitio */
  private componer(p: Pagina, k: number): boolean {
    const [bx, by] = [(k & 3) * 64, (k >> 2) * 64]
    const b: Caja = [bx, by, bx + 64, by + 64]
    let entero = false
    const l: Puesta[] = []
    for (const q of p.puestas) {
      const caja = corta(q.caja, b)
      // La que no se puede leer no cuenta
      if (vacia(caja) || this.imagenes.get(q.e) === null) continue
      // La que tapa todo el bloque deja las de debajo sin nada que enseñar
      if (caja[0] === b[0] && caja[1] === b[1] && caja[2] === b[2] && caja[3] === b[3]) {
        l.length = 0
        entero = true
      }
      l.push({ ...q, caja })
    }
    if (!l.length) {
      p.bloques[k] = NADA
      this.apuntar(p, k, 0)
      return false
    }
    let firma = l.map((q) => `${q.e}@${q.x - bx},${q.y - by}${entero && l.length === 1 ? '' : `:${q.caja[0] - bx},${q.caja[1] - by},${q.caja[2] - bx},${q.caja[3] - by}`}`).join(' ')
    // Con parte de la textura del juego a la vista, también cuenta lo que hay debajo
    if (!entero) {
      const s = 2 - p.modo
      const x = p.px + (bx >> s)
      if (x + (64 >> s) > 1024) return false
      if (this.hay(this.dibujados, x, p.py + by, 64 >> s, 64)) {
        p.bloques[k] = NADA
        this.apuntar(p, k, 0)
        return false
      }
      firma += ` ${p.modo} ${this.zona(x, p.py + by, 64 >> s, 64).join('-')} ${p.paleta}`
    }
    let sitio = this.porFirma.get(firma)
    if (sitio === undefined) {
      // Solo hacen falta las imágenes si nadie ha compuesto antes ese mismo bloque
      let falta = false
      for (const { e } of l) {
        if (this.imagenes.has(e)) continue
        falta = true
        if (!this.enCamino.has(e)) this.pedidas.set(e, this.fotograma)
      }
      if (falta) return false
      if (this.compuestos >= BLOQUES_POR_FOTOGRAMA) return false
      const libre = this.sitioLibre()
      if (libre < 0) return false
      sitio = libre
      this.compuestos++
      if (!entero) this.original(p, bx, by)
      for (const q of l) this.pegar(q, bx, by)
      this.porFirma.delete(this.firmaDe[sitio])
      this.firmaDe[sitio] = firma
      this.porFirma.set(firma, sitio)
      this.turnos[sitio]++
      this.opacos[sitio] = new Uint32Array(this.bloque.buffer, this.bloque.byteOffset, BYTES_BLOQUE / 4).some((v) => v >>> 24 > 190) ? 1 : 0
      this.sitios.poner(sitio, this.bloque)
      this.puestas++
    }
    // Una imagen que se usa pasa a ser la última que se olvida
    for (const q of l) this.usar(q.e)
    if (!this.conFila(p)) return false
    p.bloques[k] = PUESTO
    p.sitio[k] = sitio
    p.turno[k] = this.turnos[sitio]
    this.apuntar(p, k, sitio + 1)
    return true
  }

  /** La marca que había la última vez que se dibujó lo pendiente por un cambio en la tabla (v0.139.0) */
  private marcaDibujada = 0

  private apuntar(p: Pagina, k: number, valor: number): void {
    if (p.fila < 0) return
    const i = p.fila * 16 + k
    if (this.tabla[i] === valor) return
    // Lo que está por dibujar puede usar lo de antes: la imagen que había o, si el juego ha mandado algo después, su textura
    if (this.tabla[i] || this.marca !== this.marcaDibujada) {
      this.sitios.vaciar()
      this.marcaDibujada = this.marca
    }
    this.tabla[i] = valor
    this.tablaCambiada = true
  }

  /** La página, con fila en la tabla: si no quedan, la que lleva más sin usarse */
  private conFila(p: Pagina): boolean {
    if (p.fila >= 0) return true
    let f = this.filaDe.indexOf(null)
    if (f < 0) {
      let vieja: Pagina | null = null
      for (const q of this.filaDe) if (q!.fotograma < this.fotograma && (!vieja || q!.fotograma < vieja.fotograma)) vieja = q
      if (!vieja) return false
      f = vieja.fila
      vieja.fila = -1
      vieja.bloques.fill(POR_MIRAR)
    }
    this.filaDe[f] = p
    p.fila = f
    // De quien la tuviera antes, nada
    if (this.tabla.subarray(f * 16, f * 16 + 16).some((v) => v)) {
      this.sitios.vaciar()
      this.tabla.fill(0, f * 16, f * 16 + 16)
      this.tablaCambiada = true
    }
    return true
  }

  /** Un sitio que no se use en este fotograma: ni en lo dibujado ni en lo que está por dibujar */
  private sitioLibre(): number {
    const n = this.sitios.cuantos
    let mejor = -1
    for (let i = 0; i < n; i++) {
      const s = (this.aguja + i) % n
      if (!this.usado[s]) {
        mejor = s
        break
      }
      if (this.usado[s] < this.fotograma && (mejor < 0 || this.usado[s] < this.usado[mejor])) mejor = s
    }
    // Antes de quitar algo que se acaba de ver, más sitio
    if ((mejor < 0 || (this.usado[mejor] && this.fotograma - this.usado[mejor] < RECIENTE)) && n < this.sitios.maximo && this.sitios.crecer()) mejor = n
    if (mejor >= 0) {
      this.aguja = (mejor + 1) % this.sitios.cuantos
      this.usado[mejor] = this.fotograma
    }
    return mejor
  }

  /** La textura del juego, ampliada sin suavizar */
  private original(p: Pagina, bx: number, by: number): void {
    const v = this.sumas.espejo()
    const s = 2 - p.modo
    const d = new Uint32Array(this.bloque.buffer)
    for (let y = 0; y < 64; y++) {
      const fila = (p.py + by + y) * 1024
      const f0 = y * DETALLE * LADO
      for (let x = 0; x < 64; x++) {
        const t = bx + x
        let w = v[fila + ((p.px + (t >> s)) & 1023)]
        if (p.modo < 2) {
          const i = p.modo ? (w >> ((t & 1) * 8)) & 255 : (w >> ((t & 3) * 4)) & 15
          w = v[p.cy * 1024 + ((p.cx + i) & 1023)]
        }
        const [r, g, b] = [w & 31, (w >> 5) & 31, (w >> 10) & 31]
        const c = w ? ((r << 3) | (r >> 2) | (((g << 3) | (g >> 2)) << 8) | (((b << 3) | (b >> 2)) << 16) | ((w & 0x8000 ? 128 : 255) << 24)) >>> 0 : 0
        d.fill(c, f0 + x * DETALLE, f0 + x * DETALLE + DETALLE)
      }
      for (let j = 1; j < DETALLE; j++) d.copyWithin(f0 + j * LADO, f0, f0 + LADO)
    }
  }

  private pegar(q: Puesta, bx: number, by: number): void {
    const im = this.imagenes.get(q.e)!
    const w = this.ind.caja[q.e * 4 + 2] * DETALLE
    const [x0, y0, x1, y1] = q.caja
    const n = (x1 - x0) * DETALLE * 4
    for (let j = 0; j < (y1 - y0) * DETALLE; j++) {
      const de = (((y0 - q.y) * DETALLE + j) * w + (x0 - q.x) * DETALLE) * 4
      this.bloque.set(im.subarray(de, de + n), (((y0 - by) * DETALLE + j) * LADO + (x0 - bx) * DETALLE) * 4)
    }
  }

  // ---- Imágenes ----

  /** La que más falta hace: la última que se ha visto. null si no hay ninguna */
  siguiente(): number | null {
    let mejor = -1
    let f = -1
    for (const [e, cuando] of this.pedidas) if (cuando > f) [mejor, f] = [e, cuando]
    if (mejor < 0) return null
    this.pedidas.delete(mejor)
    this.enCamino.add(mejor)
    return mejor
  }

  /** Pedida a un hilo que ha fallado: se vuelve a pedir */
  devolver(e: number): void {
    if (this.enCamino.delete(e)) this.pedidas.set(e, this.fotograma)
  }

  /** Una imagen preparada, de `DETALLE` veces el trozo que sustituye, en RGBA; null si no se ha podido leer */
  llega(e: number, datos: Uint8Array | null): void {
    this.enCamino.delete(e)
    if (!datos) this.fallidas++
    this.imagenes.set(e, datos)
    this.bytes += datos?.length ?? 0
    for (const [k, im] of this.imagenes) {
      if (this.bytes <= BYTES_IMAGENES || k === e) break
      // Las que no se han podido leer no ocupan, y no hay que volver a pedirlas
      if (!im) continue
      this.bytes -= im.length
      this.imagenes.delete(k)
    }
  }

  /** Con otra tarjeta gráfica (v0.108.0): las imágenes que ya estaban preparadas o en camino siguen valiendo */
  heredar(de: TexturasPsx): void {
    for (const [e, im] of de.imagenes) this.imagenes.set(e, im)
    this.bytes = de.bytes
    for (const e of de.enCamino) this.enCamino.add(e)
    this.puestas = de.puestas
    this.fallidas = de.fallidas
  }

  /** Las imágenes de lo que se ha dibujado en este fotograma, por la suma de su nombre: para el registro (v0.108.0) */
  enUso(max: number): string[] {
    const l = new Set<string>()
    const { ind } = this
    for (const p of this.filaDe)
      if (p?.fotograma === this.fotograma)
        for (const { e } of p.puestas) {
          if (l.size >= max) return [...l]
          l.add(`${e < ind.envios ? 'e' : 'p'}${ind.modo[e] & 4 ? 'S' : ''}${['4', '8', '16'][ind.modo[e] & 3]}-${ind.alto[e].toString(16).padStart(8, '0')}${ind.bajo[e].toString(16).padStart(8, '0')}`)
        }
    return [...l]
  }

  /**
   * Para la captura (v0.109.0): los envíos, las páginas que se han usado en el último fotograma, sus imágenes y sus
   * bloques como están en la tarjeta gráfica (`leer`)
   */
  volcar(leer: (sitio: number) => Uint8Array): { datos: Record<string, unknown>; trozos: Record<string, Uint8Array> } {
    const { ind } = this
    const trozos: Record<string, Uint8Array> = { dibujados: this.dibujados.slice() }
    const entradas = new Set<number>()
    for (const n of this.envios) for (let i = n.a; i < n.b; i++) entradas.add(i)
    let bytes = 0
    const paginas = []
    for (const p of this.filaDe) {
      if (!p || this.fotograma - p.fotograma > 1) continue
      paginas.push({ clave: p.clave, fila: p.fila, puestas: p.puestas, bloques: [...p.bloques], sitios: [...p.sitio], valen: [...p.sitio].map((s, k) => (this.turnos[s] === p.turno[k] ? 1 : 0)), tabla: [...this.tabla.subarray(p.fila * 16, p.fila * 16 + 16)] })
      for (const { e } of p.puestas) {
        entradas.add(e)
        const im = this.imagenes.get(e)
        if (!im || trozos[`imagen-${e}`] || bytes > 24e6) continue
        bytes += im.length
        trozos[`imagen-${e}`] = im
      }
      p.bloques.forEach((b, k) => {
        if (b !== PUESTO || trozos[`sitio-${p.sitio[k]}`] || bytes > 24e6) return
        bytes += BYTES_BLOQUE
        trozos[`sitio-${p.sitio[k]}`] = leer(p.sitio[k])
      })
    }
    const sitios = Object.keys(trozos).flatMap((k) => (k.startsWith('sitio-') ? [[Number(k.slice(6)), this.firmaDe[Number(k.slice(6))]]] : []))
    return {
      datos: {
        envios: this.envios,
        paginas,
        sitios,
        cuantos: this.sitios.cuantos,
        entradas: [...entradas].slice(0, 20_000).map((i) => [i, ind.alto[i], ind.bajo[i], ind.paletaAlto[i], ind.paletaBajo[i], ind.modo[i], ind.desde[i], ind.hasta[i], ...ind.caja.subarray(i * 4, i * 4 + 4), this.imagenes.has(i) ? 1 : 0]),
      },
      trozos,
    }
  }

  private usar(e: number): void {
    const im = this.imagenes.get(e)
    if (im === undefined) return
    this.imagenes.delete(e)
    this.imagenes.set(e, im)
  }

  get esperando(): number {
    return this.pedidas.size + this.enCamino.size
  }

  // ---- Fotos del modo tele y estados ----

  sacarFoto(): FotoTexturas {
    // Copia de la lista (v0.105.0): `envio` añade a la misma, y la foto se quedaba con lo que el juego mandaba después
    return { envios: this.envios.slice(), columnas: this.columnas.slice(), filas: this.filas.slice(), dibujados: this.dibujados.slice() }
  }

  /** Las marcas no se repiten nunca: con las de antes, las páginas que no han cambiado siguen valiendo */
  volverAFoto(f: FotoTexturas): void {
    this.envios = f.envios.slice()
    this.columnas.set(f.columnas)
    this.filas.set(f.filas)
    this.dibujados.set(f.dibujados)
    this.conEnvio.fill(0)
    for (const n of this.envios) this.senalar(n)
  }

  /**
   * Después de `todo`: lo que el juego había mandado, según la lista que lleva el núcleo (nucleos/psx/Hd.c). Sin esto, tras
   * cargar un estado, las texturas en HD no volverían hasta que el juego las mandara otra vez. De cada envío, sitio,
   * medidas y suma (baja y alta); con la suma a 0, algo que tapa
   */
  recuperar(d: Uint32Array): void {
    for (let i = 0; i + 4 <= d.length; i += 4) {
      const [x, y, w, h] = [d[i] & 0xffff, d[i] >>> 16, d[i + 1] & 0xffff, d[i + 1] >>> 16]
      if (!w || !h || x + w > 1024 || y + h > 512) continue
      if (d[i + 2] || d[i + 3]) this.envio(x, y, w, h, d[i + 3], d[i + 2])
      else this.cambia(x, y, w, h)
    }
    // Lo dibujado encima no está en la lista: el que ya no suma lo mismo, fuera
    const siguen = this.envios.filter((n) => {
      const [t] = n.trozos
      if (n.trozos.length > 1 || t[2] - t[0] !== n.w || t[3] - t[1] !== n.h) return true
      const [alto, bajo] = this.sumas.zona(n.x, n.y, n.w, n.h)
      return alto === n.alto && bajo === n.bajo
    })
    if (siguen.length === this.envios.length) return
    this.envios = siguen
    this.conEnvio.fill(0)
    for (const n of siguen) this.senalar(n)
  }
}
