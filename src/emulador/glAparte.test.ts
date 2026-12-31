import { describe, expect, it, vi } from 'vitest'
import { HiloDibujo } from './glAparte'
import { HiloGl, type AvisoGl } from './glAparte.worker'
import { BYTES_CONTROL, BYTES_RESPUESTA, bytesImagen, C, CLASES, DE_WEBGL, FIRMAS_PROPIAS, orden, PALABRAS, PROPIAS } from './glOrdenes'

/** Un WebGL de mentira que apunta lo que le piden, con los objetos por su orden */
function falso() {
  const visto: string[] = []
  let n = 0
  let completo = false
  /** Los que ya están, por su número */
  const hechos = new Set<number>()
  const uniformes = ['color', 'luces[0]', 'Bloque.a']
  const nombre = (x: unknown): unknown =>
    x && typeof x === 'object' && 'yo' in x ? `#${(x as { yo: number }).yo}` : ArrayBuffer.isView(x) ? `${x.constructor.name}(${x.byteLength > 999 ? `${x.byteLength}…${(x as Uint8Array).at(-1)}` : Array.from(x as unknown as number[]).join(' ')})` : Array.isArray(x) ? `[${x.join(' ')}]` : typeof x === 'number' ? Math.fround(x) : x
  const base: Record<string, unknown> = {
    getExtension: (e: string) => (e === 'WEBGL_lose_context' ? { loseContext: () => visto.push('pierde') } : e.startsWith('KHR') ? {} : null),
    getError: () => 0,
    isContextLost: () => false,
    getParameter: (p: number) => (p === 0x0d33 ? 4096 : p === 0x0d3a ? new Int32Array([1, 2]) : p === 0x8069 ? base.puesta : null),
    getProgramParameter: (o: unknown, q: number) => (q === 0x91b1 ? completo || hechos.has((o as { yo: number }).yo) : q === 0x8b82 ? true : q === 0x8b86 ? uniformes.length : q === 0x8a36 || q === 0x8b89 ? 1 : 0),
    getActiveUniform: (_: unknown, k: number) => ({ name: uniformes[k], size: k === 1 ? 4 : 1, type: 5126 }),
    getUniformLocation: (_: unknown, u: string) => (u === 'Bloque.a' ? null : { yo: `u:${u}` }),
    getActiveUniforms: (_: unknown, l: number[]) => l.map((k) => (k === 2 ? 0 : -1)),
    getActiveUniformBlockName: () => 'Bloque',
    getActiveUniformBlockParameter: () => 64,
    getActiveAttrib: () => ({ name: 'pos', size: 1, type: 5126 }),
    getAttribLocation: () => 3,
    readPixels: (x: number, y: number, w: number, h: number, _f: number, _t: number, d: Uint8Array) => {
      for (let k = 0; k < w * h * 4; k++) d[k] = (x + y * 7 + k) & 255
    },
  }
  for (const c of CLASES) {
    base[`create${c}`] = (...a: unknown[]) => {
      const o = { yo: ++n }
      visto.push(`create${c}(${a.join()})=#${n}`)
      return o
    }
    base[`delete${c}`] = (o: unknown) => visto.push(`delete${c}(${nombre(o)})`)
  }
  for (const [k] of DE_WEBGL)
    base[k] = (...a: unknown[]) => {
      if (k === 'bindTexture') base.puesta = a[1]
      visto.push(`${k}(${a.map(nombre).join(', ')})`)
    }
  return { gl: base, visto, hechos, acabar: () => (completo = true) }
}

function abrir(antesDeContestar = 0) {
  const f = falso()
  const memoria = { control: new SharedArrayBuffer(BYTES_CONTROL), ordenes: new SharedArrayBuffer(PALABRAS * 4), respuesta: new SharedArrayBuffer(BYTES_RESPUESTA) }
  const avisos: AvisoGl[] = []
  const lienzo = { width: 1, height: 1, getContext: () => f.gl, transferToImageBitmap: () => ({ width: lienzo.width }) }
  const hilo = new HiloGl(memoria, lienzo as unknown as OffscreenCanvas, (a) => avisos.push(a))
  const c = new Int32Array(memoria.control)
  let p = 0
  const turno = () => {
    if (antesDeContestar-- > 0) return
    p = hilo.tanda(p, Atomics.load(c, C.escrito))
  }
  const d = new HiloDibujo(memoria, 400, 480, null, turno)
  const gl = d.lienzo.getContext('webgl2') as WebGL2RenderingContext
  return { ...f, d, gl, avisos, lienzo, turno: () => (d.avisa(), turno()) }
}

describe('el dibujo en otro hilo (v0.202.0)', () => {
  it('cada orden tiene su número, y caben en un byte', () => {
    expect(FIRMAS_PROPIAS.length).toBe(PROPIAS.length)
    const n = [...PROPIAS, ...DE_WEBGL.map(([k]) => k)].map(orden)
    expect(new Set(n).size).toBe(n.length)
    expect(Math.max(...n)).toBeLessThan(256)
    expect(() => orden('noExiste')).toThrow()
  })

  it('llegan las mismas órdenes, en el mismo orden y con los mismos datos', () => {
    const { gl, visto, turno } = abrir()
    const t = gl.createTexture()
    const b = gl.createBuffer()
    gl.bindTexture(3553, t)
    gl.bindTexture(3553, null)
    gl.clearColor(0.25, 0.5, 1, 0)
    gl.colorMask(true, false, true, true)
    gl.bindBuffer(34962, b)
    // Como las llama Emscripten: una vista de toda la memoria, desde dónde y cuánto
    const m = new Uint8Array([9, 9, 1, 2, 3, 4, 5, 9])
    gl.bufferData(34962, m, 35044, 2, 5)
    gl.bufferData(34962, 100, 35044)
    gl.bufferSubData(34962, 8, m, 3, 2)
    gl.uniform4fv({ n: 0 } as unknown as WebGLUniformLocation, new Float32Array([0, 1, 2, 3, 4, 5]), 1, 4)
    gl.pixelStorei(3317, 1)
    gl.texSubImage2D(3553, 0, 1, 2, 3, 1, 6407, 5121, new Uint8Array(20).map((_, k) => k), 4)
    gl.texImage2D(3553, 0, 6408, 4, 4, 0, 6408, 5121, null)
    gl.drawBuffers([36064, 0])
    gl.invalidateFramebuffer(36160, [36064, 36096])
    gl.stencilMask(0xffffffff)
    gl.clearBufferfv(6144, 0, new Float32Array([7, 0, 0.5, 0, 1]), 1)
    gl.deleteTexture(t)
    const s = gl.createShader(35633)!
    gl.shaderSource(s, 'áé')
    turno()
    expect(visto).toEqual([
      'createTexture()=#1', 'createBuffer()=#2', 'bindTexture(3553, #1)', 'bindTexture(3553, )', 'clearColor(0.25, 0.5, 1, 0)', 'colorMask(1, 0, 1, 1)', 'bindBuffer(34962, #2)',
      'bufferData(34962, Uint8Array(1 2 3 4 5), 35044)', 'bufferData(34962, 100, 35044)', 'bufferSubData(34962, 8, Uint8Array(2 3))', 'uniform4fv(, Float32Array(1 2 3 4))', 'pixelStorei(3317, 1)',
      'texSubImage2D(3553, 0, 1, 2, 3, 1, 6407, 5121, Uint8Array(4 5 6 7 8 9 10 11 12))', 'texImage2D(3553, 0, 6408, 4, 4, 0, 6408, 5121, )', 'drawBuffers([36064 0])', 'invalidateFramebuffer(36160, [36064 36096])',
      'stencilMask(-1)', 'clearBufferfv(6144, 0, Float32Array(0 0.5 0 1))', 'deleteTexture(#1)', 'createShader(35633)=#3', 'shaderSource(#3, áé)',
    ])
  })

  it('la memoria da la vuelta sin perder nada', () => {
    const { gl, visto, turno, d } = abrir()
    visto.length = 0
    const grande = new Uint8Array(3_000_001)
    for (let k = 0; k < 30; k++) {
      grande[3_000_000] = k
      gl.bufferData(34962, grande.subarray(3_000_000 - k), 35044)
      gl.bufferSubData(34962, k, grande)
      if (visto.length > 5) visto.splice(0, visto.length - 3)
    }
    turno()
    expect(d.esperas.sitio).toBeGreaterThan(3)
    expect(visto.at(-2)).toMatch(/^bufferData\(34962, Uint8Array\((0 ){29}29\), 35044\)$/)
    expect(visto.at(-1)).toBe('bufferSubData(34962, 29, Uint8Array(3000001…29))')
  })

  it('un programa se pregunta sin esperar, y su ficha, una sola vez', () => {
    const { gl, d, acabar, turno, avisos } = abrir()
    const p = gl.createProgram()!
    gl.linkProgram(p)
    const antes = d.esperas.respuestas
    expect(gl.getProgramParameter(p, 0x91b1)).toBe(false)
    acabar()
    d.presenta(10, 20, { ancho: 5, alto: 10 })
    turno()
    expect(gl.getProgramParameter(p, 0x91b1)).toBe(true)
    expect(gl.getProgramParameter(p, 0x8b82)).toBe(true)
    expect(d.esperas.respuestas).toBe(antes)
    expect(avisos.at(-1)).toMatchObject({ ancho: 10, alto: 20, base: { ancho: 5, alto: 10 } })
    expect(gl.getProgramParameter(p, 0x8b86)).toBe(3)
    expect(gl.getActiveUniform(p, 1)).toEqual({ name: 'luces[0]', size: 4, type: 5126 })
    expect(gl.getUniformLocation(p, 'luces[2]')).toBeTruthy()
    expect(gl.getUniformLocation(p, 'luces')).toBeTruthy()
    expect(gl.getUniformLocation(p, 'Bloque.a')).toBeNull()
    expect(gl.getUniformLocation(p, 'nada')).toBeNull()
    expect(gl.getUniformBlockIndex(p, 'Bloque')).toBe(0)
    expect(gl.getAttribLocation(p, 'pos')).toBe(3)
    expect(d.esperas.respuestas).toBe(antes + 1)
  })

  it('de un programa nuevo no se pregunta nada más mientras haya otro compilándose, con un plazo (v0.203.0)', () => {
    let hora = 1000
    const reloj = vi.spyOn(performance, 'now').mockImplementation(() => hora)
    const { gl, d, hechos, turno, avisos } = abrir()
    const [a, b] = [gl.createProgram()!, gl.createProgram()!]
    for (const p of [a, b]) gl.linkProgram(p)
    const imagen = () => {
      d.presenta(10, 20, { ancho: 5, alto: 10 })
      turno()
    }
    const esta = (p: WebGLProgram) => gl.getProgramParameter(p, 0x91b1)
    const fichas = () => avisos.filter((x) => 'ficha' in x).length
    hechos.add(1)
    imagen()
    expect([esta(a), esta(b), fichas()]).toEqual([false, false, 0])
    // El segundo tarda demasiado: el primero sale ya
    hora += 2000
    imagen()
    expect([esta(a), esta(b), fichas()]).toEqual([true, false, 1])
    // Uno nuevo listo detrás del que sigue a medias: también sale, cuando se acaba el plazo
    const c = gl.createProgram()!
    gl.linkProgram(c)
    hechos.add(3)
    imagen()
    expect([esta(b), esta(c), fichas()]).toEqual([false, false, 1])
    hora += 2000
    imagen()
    expect([esta(b), esta(c), fichas()]).toEqual([false, true, 2])
    hechos.add(2)
    imagen()
    expect([esta(b), fichas()]).toEqual([true, 3])
    // Lo que el núcleo ya ha pedido por su cuenta no se le vuelve a mandar
    const e = gl.createProgram()!
    gl.linkProgram(e)
    expect(gl.getProgramParameter(e, 0x8b86)).toBe(3)
    hechos.add(4)
    imagen()
    expect([esta(e), fichas()]).toEqual([true, 3])
    reloj.mockRestore()
  })

  it('si iOS congela la app a mitad de una espera, al volver sigue; si el hilo no contesta nunca, lo dice (v0.214.0)', () => {
    let hora = 0
    const reloj = vi.spyOn(performance, 'now').mockImplementation(() => (hora += 20_000))
    expect(abrir(3).gl.getParameter(0x0d33)).toBe(4096)
    expect(() => abrir(1e9)).toThrow('no contesta')
    reloj.mockRestore()
  })

  it('lee una imagen por franjas, y sabe qué hay puesto', () => {
    const { gl } = abrir()
    expect(gl.getParameter(0x0d33)).toBe(4096)
    expect(Array.from(gl.getParameter(0x0d3a) as Int32Array)).toEqual([1, 2])
    const t = gl.createTexture()
    gl.bindTexture(3553, t)
    expect(gl.getParameter(0x8069)).toBe(t)
    const w = 1000
    const h = 1200
    const v = new Uint8Array(w * h * 4 + 8)
    gl.readPixels(1, 2, w, h, 6408, 5121, v, 8)
    const franja = Math.floor(BYTES_RESPUESTA / (w * 4))
    expect(v[8]).toBe((1 + 2 * 7) & 255)
    expect(v[8 + franja * w * 4]).toBe((1 + (2 + franja) * 7) & 255)
    expect(v.at(-1)).toBe((1 + (2 + franja * 2) * 7 + (h - franja * 2) * w * 4 - 1) & 255)
  })

  it('los bytes de una imagen, con filas sueltas y alineadas', () => {
    const e = { alineado: 4, ancho: 0, alto: 0, saltaPuntos: 0, saltaFilas: 0, saltaCapas: 0 }
    expect(bytesImagen(e, 3, 2, 1, 6407, 5121)).toBe(12 + 9)
    expect(bytesImagen({ ...e, ancho: 8, saltaPuntos: 1, saltaFilas: 1 }, 3, 2, 1, 6408, 5121)).toBe(32 * 2 + 16)
    expect(bytesImagen(e, 4, 4, 1, 6407, 0x8363)).toBe(32)
    expect(bytesImagen(e, 2, 2, 3, 34041, 34042)).toBe(48)
    expect(bytesImagen(e, 0, 2, 1, 6408, 5121)).toBe(0)
  })
})
