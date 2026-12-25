import { describe, expect, it, vi } from 'vitest'
import { indicePsx } from '../lib/packsPsx'
import { ajustarImagen } from './imagenPsx'
import { sinEnvios } from './nucleo'
import { DETALLE, grupos, TexturasPsx, type SumasPsx, type SitiosPsx } from './texturasPsx'

vi.mock('./dibujoPsx', () => ({}))

/** Una suma cualquiera que cambie con cada punto: aquí no hace falta la de DuckStation */
const suma = (l: number[]): [number, number] => {
  let [a, b] = [l.length, 1]
  for (const v of l) {
    a = (Math.imul(a ^ v, 0x01000193) + 7) >>> 0
    b = (Math.imul(b + v, 0x9e3779b1) ^ (b >>> 13)) >>> 0
  }
  return [a, b]
}
const enTexto = (s: readonly number[]) => s.map((v) => v.toString(16).padStart(8, '0')).join('')

/** La memoria de vídeo, con lo que manda el juego, y un pack cuyos nombres salen de ella */
class Consola {
  readonly vram = new Uint16Array(1024 * 512)
  readonly nombres: string[] = []
  readonly sitios = new Map<number, Uint8Array>()
  t!: TexturasPsx
  vaciados = 0
  tarjeta: SitiosPsx | null = null
  /** Los números que da el índice a cada nombre */
  readonly numero = new Map<string, number>()

  de = (x: number, y: number, w: number, h: number) => suma(Array.from({ length: w * h }, (_, i) => this.vram[(y + Math.floor(i / w)) * 1024 + x + (i % w)]))

  readonly sumas: SumasPsx = {
    espejo: () => this.vram,
    zona: this.de,
    buscador: (g) => (x, y) => {
      const l: number[] = []
      for (let i = 0; i < g.length; ) {
        const [desde, hasta, n] = [g[i] & 0xffff, g[i] >>> 16, g[i + 1]]
        i += 2
        const [alto, bajo] = this.de(x + desde, y, hasta - desde + 1, 1)
        for (let k = 0; k < n; k++, i += 3) if (g[i] === bajo && g[i + 1] === alto) l.push(g[i + 2])
      }
      return l
    },
  }

  escribir(x: number, y: number, w: number, h: number, valor: number): void {
    for (let i = 0; i < h; i++) this.vram.fill(valor, (y + i) * 1024 + x, (y + i) * 1024 + x + w)
  }

  mandar(x: number, y: number, w: number, h: number, valor?: number): void {
    if (valor !== undefined) this.escribir(x, y, w, h, valor)
    const [a, b] = this.de(x, y, w, h)
    this.t.envio(x, y, w, h, a, b)
  }

  abrir(cuantos = 16, maximo = cuantos): TexturasPsx {
    const entradas = this.nombres.map((nombre, i) => ({ nombre, metodo: 0, comprimido: 1, tam: 1, desde: i }))
    const ind = indicePsx(entradas)
    for (let i = 0; i < ind.n; i++) this.numero.set(this.nombres[ind.donde[i]], i)
    const tarjeta = {
      cuantos,
      maximo,
      crecer: () => {
        tarjeta.cuantos *= 2
        return true
      },
      poner: (s: number, d: Uint8Array) => void this.sitios.set(s, d.slice()),
      vaciar: () => void this.vaciados++,
    }
    this.tarjeta = tarjeta
    this.t = new TexturasPsx(ind, this.sumas, tarjeta)
    this.t.todo()
    return this.t
  }

  /** Lo que hace el motor después de un fotograma: cada imagen, de un solo color, su número más 1 */
  servir(): number[] {
    const l: number[] = []
    for (let e = this.t.siguiente(); e !== null; e = this.t.siguiente()) {
      const [, , w, h] = this.caja(e)
      this.t.llega(e, new Uint8Array(w * h * DETALLE * DETALLE * 4).fill(e + 1))
      l.push(e)
    }
    this.t.empezar()
    return l
  }
  private caja = (e: number) => {
    const nombre = [...this.numero].find(([, i]) => i === e)![0]
    const m = /(\d+)-(\d+)-(\d+)x(\d+)(?:-P\d+-\d+)?\.png$/.exec(nombre)!
    return m.slice(1).map(Number)
  }

  /** El color del bloque `k` de una fila en un punto de la textura del bloque; null si manda la del juego */
  punto(fila: number, k: number, x: number, y: number): number | null {
    const s = this.t.tabla[(fila - 1) * 16 + k]
    return s ? this.sitios.get(s - 1)![(y * DETALLE * 64 * DETALLE + x * DETALLE) * 4] : null
  }
}

/** La página de textura de esa columna de 64, con 16 colores, y su paleta en (0, 480) */
const PAGINA = 10
const CLUT = 480 << 6

function conUna(): Consola {
  const c = new Consola()
  c.escribir(640, 0, 16, 64, 0x1234)
  c.escribir(0, 480, 16, 1, 0x7c1f)
  c.nombres.push(`texupload-P4-${enTexto(c.de(640, 0, 16, 64))}-${enTexto(c.de(0, 480, 16, 1))}-16x64-0-0-64x64-P0-15.png`)
  return c
}
const usar = (c: Consola, u0 = 0, v0 = 0, u1 = 63, v1 = 63, clut = CLUT) => c.t.fila(PAGINA, clut, u0, v0, u1, v1)

describe('texturas en HD de PlayStation (v0.104.0)', () => {
  it('un envío del juego que está en el pack: la imagen se pide, y se ve cuando llega', () => {
    const c = conUna()
    c.abrir()
    expect(usar(c)).toBe(0)
    expect(c.t.pedidas.size).toBe(0)
    c.mandar(640, 0, 16, 64)
    expect(usar(c)).toBe(0)
    expect(c.t.esperando).toBe(1)
    expect(c.servir()).toEqual([0])
    expect(usar(c)).toBe(1)
    expect(c.punto(1, 0, 5, 5)).toBe(1)
    // Los demás bloques de la página, los del juego
    expect(usar(c, 64, 0, 127, 63)).toBe(0)
    expect([...c.t.tabla.subarray(1, 16)].every((v) => !v)).toBe(true)
  })

  it('el mismo envío otra vez no cambia nada, salvo si algo ha tapado el anterior (v0.139.0)', () => {
    const c = conUna()
    c.abrir()
    const [a, b] = c.de(640, 0, 16, 64)
    const ya = (x = 640, y = 0, w = 16, h = 64) => c.t.yaEnviado(x, y, w, h, ...(x === 640 ? ([a, b] as const) : c.de(x, y, w, h)))
    // La que está en el pack, pero de la que no se ha visto el envío
    expect(ya()).toBe(false)
    c.mandar(640, 0, 16, 64)
    expect(ya()).toBe(true)
    // Una que no está en el pack, donde no hay nada de él
    expect(ya(700)).toBe(true)
    expect(c.t.quedaEnvio(640, 40, 8, 8)).toBe(true)
    // Tapada en parte: ni la de antes ni la otra
    c.mandar(640, 0, 16, 16, 0x7777)
    expect(ya()).toBe(false)
    c.mandar(640, 0, 16, 64, 0x1234)
    expect(ya()).toBe(true)
    // Con un dibujo encima
    c.t.dibujado(640, 0, 4, 4)
    expect(ya()).toBe(false)
  })

  it('dibuja lo pendiente antes de poner una imagen donde mandaba la textura del juego, si ha llegado después (v0.139.0)', () => {
    const c = conUna()
    c.escribir(656, 0, 16, 16, 0x2222)
    c.nombres.push(`texupload-P4-${enTexto(c.de(656, 0, 16, 16))}-${enTexto(c.de(0, 480, 16, 1))}-16x16-0-0-64x16-P0-15.png`)
    c.abrir()
    c.mandar(640, 0, 16, 64)
    c.mandar(656, 0, 16, 16)
    const dos = (u0: number, v0: number, v1: number) => c.t.fila(PAGINA, CLUT, u0, v0, 127, v1)
    dos(0, 0, 63)
    c.servir()
    dos(0, 0, 63)
    c.t.empezar()
    // Una pieza con los dos bloques: el primero, del pack; en el segundo, otra cosa
    c.mandar(656, 0, 16, 16, 0x3333)
    const fila = dos(0, 0, 63)
    expect([c.punto(fila, 0, 0, 0) !== null, c.punto(fila, 1, 0, 0)]).toEqual([true, null])
    const antes = c.vaciados
    // Llega la del pack con esa pieza por dibujar, y la siguiente lee otras filas del mismo bloque
    c.mandar(656, 0, 16, 16, 0x2222)
    expect(dos(64, 32, 47)).toBe(fila)
    expect(c.punto(fila, 1, 0, 0)).not.toBeNull()
    expect(c.vaciados).toBe(antes + 1)
  })

  it('dice si los bloques de una pieza llevan puntos opacos (v0.139.0)', () => {
    const c = conUna()
    c.abrir()
    c.mandar(640, 0, 16, 64)
    usar(c)
    const e = c.t.siguiente()!
    c.t.llega(e, new Uint8Array(64 * 64 * DETALLE * DETALLE * 4).fill(128))
    c.t.empezar()
    expect([usar(c), c.t.conOpacos]).toEqual([1, false])
    const d = conUna()
    d.abrir()
    d.mandar(640, 0, 16, 64)
    usar(d)
    const imagen = new Uint8Array(64 * 64 * DETALLE * DETALLE * 4).fill(128)
    imagen[imagen.length - 1] = 255
    d.t.llega(d.t.siguiente()!, imagen)
    d.t.empezar()
    expect([usar(d), d.t.conOpacos]).toEqual([1, true])
  })

  it('mientras llega la imagen nueva de un bloque se ve la textura del juego, no la de antes, aunque el de al lado esté (v0.105.0)', () => {
    const c = conUna()
    c.escribir(656, 0, 16, 64, 0x2222)
    c.nombres.push(c.nombres[0].replace(/P4-\w{16}/, `P4-${enTexto(c.de(656, 0, 16, 64))}`))
    c.escribir(640, 0, 16, 64, 0x3333)
    c.nombres.push(c.nombres[0].replace(/P4-\w{16}/, `P4-${enTexto(c.de(640, 0, 16, 64))}`))
    c.abrir()
    const [una, otra, nueva] = c.nombres.map((n) => c.numero.get(n)! + 1)
    c.mandar(640, 0, 16, 64, 0x1234)
    c.mandar(656, 0, 16, 64)
    usar(c, 0, 0, 127, 63)
    c.servir()
    expect(usar(c, 0, 0, 127, 63)).toBe(1)
    expect([c.punto(1, 0, 5, 5), c.punto(1, 1, 5, 5)]).toEqual([una, otra])
    // El fotograma siguiente del personaje: su imagen aún no ha llegado
    c.mandar(640, 0, 16, 64, 0x3333)
    for (let i = 0; i < 2; i++) expect([usar(c, 0, 0, 127, 63), c.punto(1, 0, 5, 5), c.punto(1, 1, 5, 5)]).toEqual([1, null, otra])
    c.servir()
    expect(usar(c, 0, 0, 127, 63)).toBe(1)
    expect([c.punto(1, 0, 5, 5), c.punto(1, 1, 5, 5)]).toEqual([nueva, otra])
  })

  it('volver a una foto quita lo que el juego mandó después, también dos veces a la misma (v0.105.0)', () => {
    const c = conUna()
    c.escribir(640, 0, 16, 64, 0)
    c.abrir()
    usar(c)
    const foto = c.t.sacarFoto()
    for (let i = 0; i < 2; i++) {
      c.mandar(640, 0, 16, 64, 0x1234)
      usar(c)
      c.servir()
      expect(usar(c)).toBe(1)
      c.escribir(640, 0, 16, 64, 0)
      c.t.volverAFoto(foto)
      expect(usar(c)).toBe(0)
    }
  })

  it('otra paleta u otro modo no la usan; la de siempre la vuelve a encontrar', () => {
    const c = conUna()
    c.abrir()
    c.mandar(640, 0, 16, 64)
    usar(c)
    c.servir()
    c.mandar(16, 480, 16, 1, 0x001f)
    expect(usar(c, 0, 0, 63, 63, CLUT | 1)).toBe(0)
    expect(c.t.fila(PAGINA | (1 << 7), CLUT, 0, 0, 31, 63)).toBe(0)
    expect(usar(c)).toBe(1)
    // Los colores de esa paleta cambian
    c.mandar(0, 480, 16, 1, 0x03e0)
    expect(usar(c)).toBe(0)
    c.mandar(0, 480, 16, 1, 0x7c1f)
    expect(usar(c)).toBe(1)
    expect(c.t.puestas).toBe(1)
  })

  it('lo que tapa una parte deja la del juego ahí, y taparla entera la quita', () => {
    const c = conUna()
    c.abrir()
    c.mandar(640, 0, 16, 64)
    usar(c)
    c.servir()
    usar(c)
    // La mitad de abajo, con otra cosa
    c.mandar(640, 32, 16, 32, 0x0000)
    expect(usar(c)).toBe(1)
    expect([c.punto(1, 0, 5, 5), c.punto(1, 0, 5, 40)]).toEqual([1, 0xff])
    expect(c.vaciados).toBeGreaterThan(0)
    c.escribir(640, 0, 16, 32, 0)
    c.t.dibujado(640, 0, 16, 64)
    expect(usar(c)).toBe(0)
    // Dibujar otra vez en la imagen no cambia nada
    c.t.dibujado(0, 0, 320, 240)
    const marcas = c.t.sacarFoto().columnas
    c.t.dibujado(0, 0, 320, 240)
    expect(c.t.sacarFoto().columnas).toEqual(marcas)
  })

  it('por página: solo si ese trozo suma lo mismo, aunque el envío sea otro', () => {
    const c = new Consola()
    c.escribir(640, 0, 64, 256, 0x4321)
    c.escribir(648, 10, 4, 20, 0x5555)
    c.escribir(0, 480, 16, 1, 0x7c1f)
    c.nombres.push(`texpage-P4-${enTexto(c.de(648, 10, 4, 20))}-${enTexto(c.de(2, 480, 5, 1))}-256x256-32-10-16x20-P2-6.png`)
    c.abrir()
    expect(usar(c, 32, 10, 47, 29)).toBe(0)
    c.servir()
    expect(usar(c, 32, 10, 47, 29)).toBe(1)
    expect([c.punto(1, 0, 33, 11), c.punto(1, 0, 31, 11), c.punto(1, 0, 33, 30)]).toEqual([1, 0xff, 0xff])
    c.mandar(648, 10, 4, 1, 0x5556)
    expect(usar(c, 32, 10, 47, 29)).toBe(0)
    c.mandar(648, 10, 4, 1, 0x5555)
    expect(usar(c, 32, 10, 47, 29)).toBe(1)
    // Lo dibujado encima no se ve en la suma, pero ya no es esa textura; ni donde se copia
    c.t.dibujado(650, 12, 1, 1)
    expect(usar(c, 32, 10, 47, 29)).toBe(0)
    for (let i = 0; i < 256; i++) c.vram.copyWithin((256 + i) * 1024 + 640, i * 1024 + 640, i * 1024 + 704)
    c.t.copia(640, 0, 640, 256, 64, 256)
    expect(c.t.fila(PAGINA | 16, CLUT, 32, 10, 47, 29)).toBe(0)
    c.mandar(640, 0, 64, 256)
    expect(usar(c, 32, 10, 47, 29)).toBe(1)
    c.t.copia(640, 0, 640, 256, 64, 256)
    expect(c.t.fila(PAGINA | 16, CLUT, 32, 10, 47, 29)).toBeGreaterThan(0)
  })

  it('el mismo bloque en otra página comparte sitio; sin sitios, se cambia el que lleva más sin usarse', () => {
    const c = conUna()
    c.escribir(640, 0, 16, 64, 0x9999)
    c.nombres.push(c.nombres[0].replace(/P4-\w{16}/, `P4-${enTexto(c.de(640, 0, 16, 64))}`))
    c.abrir(1)
    const una = c.numero.get(c.nombres[0])!
    const otra = c.numero.get(c.nombres[1])!
    c.mandar(640, 0, 16, 64, 0x1234)
    c.mandar(704, 0, 16, 64, 0x1234)
    const en704 = () => c.t.fila(PAGINA + 1, CLUT, 0, 0, 63, 63)
    usar(c)
    en704()
    c.servir()
    expect([usar(c), en704()]).toEqual([1, 2])
    expect(c.t.puestas).toBe(1)
    // Otra textura en ese mismo fotograma no quita el sitio a lo que ya se ha dibujado; en el siguiente, sí
    c.mandar(704, 0, 16, 64, 0x9999)
    expect(en704()).toBe(0)
    expect(c.servir()).toEqual([otra])
    usar(c)
    expect(en704()).toBe(0)
    c.t.empezar()
    expect(en704()).toBe(2)
    expect(c.punto(2, 0, 0, 0)).toBe(otra + 1)
    // Y quien lo tenía, cuando le vuelve a tocar, lo pide otra vez
    c.t.empezar()
    expect(usar(c)).toBe(1)
    expect(c.punto(1, 0, 0, 0)).toBe(una + 1)
  })

  it('empieza con pocos sitios y crece antes de quitar algo que se acaba de ver (v0.108.0)', () => {
    const c = conUna()
    c.escribir(640, 0, 16, 64, 0x9999)
    c.nombres.push(c.nombres[0].replace(/P4-\w{16}/, `P4-${enTexto(c.de(640, 0, 16, 64))}`))
    c.abrir(1, 2)
    const [una, otra] = c.nombres.map((n) => c.numero.get(n)!)
    c.mandar(640, 0, 16, 64, 0x1234)
    c.mandar(704, 0, 16, 64, 0x9999)
    const en704 = () => c.t.fila(PAGINA + 1, CLUT, 0, 0, 63, 63)
    for (let i = 0; i < 2; i++) {
      c.t.empezar()
      usar(c)
      en704()
      c.servir()
    }
    c.t.empezar()
    expect([usar(c), en704()]).toEqual([1, 2])
    expect([c.punto(1, 0, 0, 0), c.punto(2, 0, 0, 0)]).toEqual([una + 1, otra + 1])
    expect(c.tarjeta?.cuantos).toBe(2)
  })

  it('una imagen que no se puede leer no se pide más', () => {
    const c = conUna()
    c.abrir()
    c.mandar(640, 0, 16, 64)
    usar(c)
    c.t.llega(c.t.siguiente()!, null)
    for (let i = 0; i < 3; i++) {
      c.t.empezar()
      expect(usar(c)).toBe(0)
      expect(c.t.esperando).toBe(0)
    }
    expect(c.t.fallidas).toBe(1)
  })

  it('con una foto, vuelve a lo de antes sin componer nada otra vez', () => {
    const c = conUna()
    c.abrir()
    c.mandar(640, 0, 16, 64)
    usar(c)
    c.servir()
    usar(c)
    const foto = c.t.sacarFoto()
    const vram = c.vram.slice()
    c.mandar(640, 0, 16, 64, 0)
    expect(usar(c)).toBe(0)
    c.vram.set(vram)
    c.t.volverAFoto(foto)
    expect(usar(c)).toBe(1)
    expect(c.t.puestas).toBe(1)
  })

  it('tras un estado vuelve lo que sigue en su sitio, y no lo que se tapó o se dibujó encima', () => {
    const c = conUna()
    c.abrir()
    const [alto, bajo] = c.de(640, 0, 16, 64)
    const envio = [640, 16 | (64 << 16), bajo, alto]
    c.t.recuperar(new Uint32Array(envio))
    expect(usar(c)).toBe(0)
    c.servir()
    expect(usar(c)).toBe(1)
    // Tapado entero por una copia
    c.t.todo()
    c.t.recuperar(new Uint32Array([...envio, 640, 16 | (64 << 16), 0, 0]))
    expect(usar(c)).toBe(0)
    // Un punto dibujado encima: la suma ya no es la misma
    c.vram[640] ^= 1
    c.t.todo()
    c.t.recuperar(new Uint32Array(envio))
    expect(usar(c)).toBe(0)
    // Basura
    c.t.recuperar(new Uint32Array([1023, 16 | (64 << 16), 1, 1, 5]))
  })

  it('los grupos de paletas para el núcleo', () => {
    const e = (n: string) => ({ nombre: n, metodo: 0, comprimido: 1, tam: 1, desde: 0 })
    const ind = indicePsx([e('texpage-P4-0000000000000001-0000000200000003-256x256-0-0-64x64-P0-15.png'), e('texpage-P4-0000000000000002-0000000400000005-256x256-0-0-64x64-P0-15.png'), e('texpage-P8-0000000000000003-0000000600000007-256x256-0-0-64x64-P1-200.png')])
    expect([...grupos(ind, 0)]).toEqual([15 << 16, 2, 3, 2, 0, 5, 4, 1])
    expect([...grupos(ind, 1)]).toEqual([1 | (200 << 16), 1, 7, 6, 2])
  })
})

describe('imágenes de un pack', () => {
  const punto = (...p: number[][]) => new Uint8Array(p.flat())
  it('un punto transparente toma el color de al lado', () => {
    expect([...ajustarImagen(punto([9, 9, 9, 0], [1, 1, 1, 128], [2, 2, 2, 255], [3, 3, 3, 10]), 4, 1, 4, 1, false).subarray(0, 4)]).toEqual([1, 1, 1, 0])
  })
  it('a otra medida', () => {
    const doble = ajustarImagen(punto([10, 0, 0, 255], [20, 0, 0, 255]), 2, 1, 4, 2, false)
    expect([0, 4, 8, 12, 16, 28].map((i) => doble[i])).toEqual([10, 10, 20, 20, 10, 20])
    const mitad = ajustarImagen(punto([10, 0, 0, 255], [20, 0, 0, 255], [30, 0, 0, 255], [40, 0, 0, 0]), 4, 1, 2, 1, false)
    expect([...mitad]).toEqual([15, 0, 0, 255, 30, 0, 0, 255])
  })
})

describe('los envíos detrás de un estado de PlayStation', () => {
  it('se separan, y un estado de antes se queda como está', () => {
    const viejo = new Uint8Array(40).fill(7)
    expect(sinEnvios(viejo)).toEqual({ estado: viejo, envios: new Uint32Array(0) })
    const d = new Uint8Array(3 + 8 + 12)
    d.set([1, 2, 3])
    const v = new DataView(d.buffer)
    ;[5, 6, 2, 0x48434850, 0x31564e45].forEach((n, i) => v.setUint32(3 + i * 4, n, true))
    const r = sinEnvios(d)
    expect([...r.estado]).toEqual([1, 2, 3])
    expect([...r.envios]).toEqual([5, 6])
    // Un final estropeado no se toma por bueno
    v.setUint32(11, 9999, true)
    expect(sinEnvios(d).estado).toBe(d)
  })
})
