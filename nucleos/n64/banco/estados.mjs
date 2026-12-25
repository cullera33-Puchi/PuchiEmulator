// node nucleos/n64/banco/estados.mjs <rom> [campos] [cada] [núcleo A] [núcleo B]: el intérprete seguido (PuchiInterprete.h)
// frente al de siempre (v0.139.0). Los estados guardados (registros y RAM) tienen que ser iguales. Sin núcleos, el de la
// app, con puchi_n64_ajuste(1, 0) y sin él. Sin tarjeta gráfica: WebGL de mentira, que solo cuenta. Las ROMs, de azar.py,
// carga.sh o tests/fixtures: nada de juegos.
import fs from 'node:fs'
const APP = new URL('../../../public/nucleos', import.meta.url).pathname
const [rom, campos = '40', cada = '2', A = APP, B] = process.argv.slice(2)
const g = globalThis
g.window = g.self = g
g.location ??= { href: 'http://x/', pathname: '/' }
g.document ??= { currentScript: null, addEventListener() {}, querySelector: () => null, getElementById: () => null }
g.addEventListener ??= () => {}

// ---- WebGL de mentira ----
class WebGL2RenderingContext {}
g.WebGL2RenderingContext = WebGL2RenderingContext
for (const k of ['RenderingContext', 'Renderbuffer', 'Texture', 'Framebuffer', 'Buffer', 'Program', 'Sampler', 'VertexArrayObject']) g['WebGL' + k] = class {}
g.HTMLCanvasElement ??= class {}
const P = WebGL2RenderingContext.prototype
const nombres = 'activeTexture attachShader beginQuery bindAttribLocation bindBuffer bindBufferBase bindFramebuffer bindRenderbuffer bindSampler bindTexture bindVertexArray blendColor blendEquation blendEquationSeparate blendFunc blendFuncSeparate blitFramebuffer bufferData bufferSubData clear clearBufferfi clearBufferfv clearColor clearDepth clearStencil colorMask compileShader copyTexImage2D copyTexSubImage2D cullFace deleteBuffer deleteFramebuffer deleteProgram deleteRenderbuffer deleteShader deleteSync deleteTexture deleteVertexArray depthFunc depthMask depthRange detachShader disable disableVertexAttribArray drawArrays drawBuffers drawElements enable enableVertexAttribArray endQuery finish flush framebufferRenderbuffer framebufferTexture2D frontFace generateMipmap invalidateFramebuffer lineWidth linkProgram pixelStorei polygonOffset readBuffer readPixels renderbufferStorage renderbufferStorageMultisample scissor stencilFunc stencilMask stencilOp texImage2D texImage3D texParameterf texParameteri texStorage2D texSubImage2D texSubImage3D uniform1f uniform1fv uniform1i uniform1iv uniform2f uniform2fv uniform2i uniform2iv uniform3f uniform3fv uniform4f uniform4fv uniform4i uniform4iv uniformMatrix4fv useProgram vertexAttrib1f vertexAttrib4f vertexAttrib4fv vertexAttribPointer vertexAttribIPointer viewport getBufferSubData'
for (const n of nombres.split(' ')) P[n] = () => {}
for (const n of ['Buffer', 'Framebuffer', 'Renderbuffer', 'Texture', 'VertexArray', 'Query', 'Sampler']) P['create' + n] = () => ({})
Object.assign(P, {
  createShader: (t) => ({ t, f: '' }), createProgram: () => ({ s: [], u: null }), shaderSource: (s, f) => { s.f = f }, attachShader: (p, s) => { p.s.push(s) },
  linkProgram(p) {
    const v = new Map()
    for (const s of p.s) for (const m of s.f.matchAll(/^\s*uniform\s+(?:lowp\s+|mediump\s+|highp\s+)?(\w+)\s+(\w+)(?:\[(\d+)\])?/gm)) v.set(m[2], { name: m[3] ? m[2] + '[0]' : m[2], size: +(m[3] || 1), type: 0x1404 })
    p.u = [...v.values()]
  },
  getProgramParameter: (p, q) => (q === 0x8b86 ? p.u.length : q === 0x8b87 ? 32 : q === 0x8b84 ? 0 : true),
  getShaderParameter: () => true, getActiveUniform: (p, i) => p.u[i], getUniformLocation: (p, n) => ({ n }), getAttribLocation: () => 0, getProgramInfoLog: () => '', getShaderInfoLog: () => '',
  getShaderPrecisionFormat: () => ({ rangeMin: 127, rangeMax: 127, precision: 23 }), getError: () => 0, checkFramebufferStatus: () => 0x8cd5, getExtension: () => null, getSupportedExtensions: () => [],
  isContextLost: () => false, getFramebufferAttachmentParameter: () => 0, getContextAttributes: () => ({}), fenceSync: () => ({}), clientWaitSync: () => 0x911a, drawingBufferWidth: 640, drawingBufferHeight: 480,
  getParameter: (q) => ({ 0x1f02: 'WebGL 2.0', 0x8b8c: 'WebGL GLSL ES 3.00', 0x1f00: 'mentira', 0x1f01: 'mentira', 0x0d33: 4096, 0x8872: 16, 0x8b4d: 16, 0x8869: 16, 0x0ba2: [0, 0, 640, 480], 0x0c10: [0, 0, 640, 480] })[q] ?? 0,
})
g.OffscreenCanvas = class {
  constructor(w, h) { this.width = w; this.height = h; this.c = null }
  getContext() { return (this.c ??= Object.assign(Object.create(P), { canvas: this })) }
  addEventListener() {}
  removeEventListener() {}
}

const OPCIONES = { 'mupen64plus-rdp-plugin': 'gliden64', 'mupen64plus-rsp-plugin': 'hle', 'mupen64plus-cpucore': 'cached_interpreter', 'mupen64plus-ThreadedRenderer': 'False', 'mupen64plus-43screensize': '640x480', 'mupen64plus-aspect': '4:3', 'mupen64plus-EnableShadersStorage': 'True', 'mupen64plus-pak1': 'memory', 'mupen64plus-EnableCopyColorToRDRAM': 'Off', 'mupen64plus-EnableCopyDepthToRDRAM': 'Off', 'mupen64plus-astick-deadzone': '0' }
async function abrir(carpeta, siempre) {
  const wasm = fs.readFileSync(carpeta + '/n64.wasm')
  const m = await (await import(carpeta + '/n64.js')).default({
    print() {}, printErr() {}, locateFile: (r) => carpeta + '/' + r,
    instantiateWasm(imp, ok) { const mod = new WebAssembly.Module(wasm); ok(new WebAssembly.Instance(mod, imp), mod); return {} },
  })
  m.specialHTMLTargets['!lienzo'] = new OffscreenCanvas(640, 480)
  for (const [k, v] of Object.entries(OPCIONES)) m._pf_opcion(m.stringToNewUTF8(k), m.stringToNewUTF8(v))
  if (siempre) m._puchi_n64_ajuste(1, 0)
  // El traductor (v0.143.0): CALOR y PACIENCIA, cuándo se traduce; CALOR=0, sin él. TOPE, solo las primeras regiones
  const { CALOR, PACIENCIA = '300' } = process.env
  if (CALOR === '0') m._puchi_tr_ajuste?.(0, 0)
  else if (CALOR) { m._puchi_tr_ajuste(1, +CALOR); m._puchi_tr_ajuste(2, +PACIENCIA); if (process.env.TOPE) m._puchi_tr_ajuste(4, +process.env.TOPE) }
  m._pf_iniciar()
  const r = fs.readFileSync(rom), p = m._malloc(r.length)
  m.HEAPU8.set(r, p)
  m._pf_cargar(p, r.length, m.stringToNewUTF8('z64'))
  if (m._pf_resultado() !== 1) throw new Error('no carga')
  return {
    m,
    imagenes: 0,
    campo(b) { m._pf_botones(b); m._pf_fotograma(); const r = m._pf_resultado(); if (r === 1) this.imagenes++; return r },
    estado() {
      const t = m._pf_estado_tam(), p = m._malloc(t)
      m._pf_guardar_estado(p, t)
      if (m._pf_resultado() !== 1) throw new Error('no guarda')
      const e = Buffer.from(m.HEAPU8.slice(p, p + t))
      m._free(p)
      return e
    },
    cargar(e) {
      const p = m._malloc(e.length)
      m.HEAPU8.set(e, p)
      m._pf_cargar_estado(p, e.length)
      const r = m._pf_resultado()
      m._free(p)
      if (r !== 1) throw new Error('no carga el estado')
    },
  }
}

// La cola de sucesos del estado (1.024 bytes) lleva basura de la pila detrás de su final
function limpia(e) {
  let q = 16788288
  const fin = q + 1024
  while (q < fin && e.readUInt32LE(q) !== 0xffffffff) q += 8
  return e.fill(0, q + 4, fin)
}
const a = await abrir(A, !B), b = await abrir(B ?? A)
// ESTADO=fichero: los dos siguen desde ese estado tras tres campos
if (process.env.ESTADO) {
  const e = fs.readFileSync(process.env.ESTADO)
  for (let i = 0; i < 3; i++) { a.campo(0); b.campo(0) }
  a.cargar(e)
  b.cargar(e)
}
const FPU = 0x1bc + 0x800000 + 0x2000 + 64 + 24 + 0x800000 + 4 + 400
const QUE = ['ms', 'módulos', 'regiones', 'reusadas', 'KB', 'instrucciones', 'vivas', 'quitadas', 'entradas', 'a medias', 'KB vivos', 'fallos']
let iguales = 0, distintos = 0
for (let i = 1; i <= +campos; i++) {
  const botones = i % 40 > 30 ? 256 : 0
  // ALTERNA=1: quita y pone el traductor con el juego en marcha
  if (process.env.ALTERNA && i % 7 === 0) b.m._puchi_tr_ajuste(0, (i / 7) & 1 ? 0 : 1)
  a.campo(botones)
  b.campo(botones)
  // Con CARGAR=1, a la mitad los dos siguen desde el estado del primero (los programas de azar.py no lo admiten)
  if (process.env.CARGAR && i === +campos >> 1) { const e = a.estado(); a.cargar(e); b.cargar(e) }
  if (i % +cada) continue
  const x = limpia(a.estado()), y = limpia(b.estado())
  // El signo de un resultado que no es un número depende del orden en que el compilador ponga los dos datos: no cuenta
  for (let n = 0; n < 32; n++) {
    const d = FPU + n * 8
    if (x.readBigUInt64LE(d) !== y.readBigUInt64LE(d) && Number.isNaN(x.readDoubleLE(d)) && Number.isNaN(y.readDoubleLE(d))) y.writeBigUInt64LE(x.readBigUInt64LE(d), d)
  }
  if (x.equals(y)) { iguales++; continue }
  if (!distintos++) {
    let k = 0
    while (x[k] === y[k]) k++
    console.log('campo', i, 'primera diferencia en', k, x.subarray(k & ~7, (k & ~7) + 8).toString('hex'), y.subarray(k & ~7, (k & ~7) + 8).toString('hex'))
    // Dónde está cada cosa en el estado
    const R = 0x1bc + 0x800000 + 0x2000 + 64 + 24 + 0x800000 + 4
    const nombres = [...Array(32).keys()].map((n) => ['r' + n, R + n * 8, 8]).concat([...Array(32).keys()].map((n) => ['cop0.' + n, R + 256 + n * 4, 4]), [['lo', R + 384, 8], ['hi', R + 392, 8]], [...Array(32).keys()].map((n) => ['f' + n, R + 400 + n * 8, 8]), [['fcr0', R + 656, 4], ['fcr31', R + 660, 4], ['pc', R + 664 + 32 * 52, 4]])
    const lee = (z, [, d, t]) => (t === 8 ? z.readBigUInt64LE(d) : z.readUInt32LE(d)).toString(16)
    for (const n of nombres) if (lee(x, n) !== lee(y, n)) console.log(' ', n[0], lee(x, n), lee(y, n))
    let ram = 0
    for (let d = 0x1bc; d < 0x1bc + 0x800000; d += 4) if (x.readUInt32LE(d) !== y.readUInt32LE(d) && ram++ < 6) console.log('  ram', (d - 0x1bc).toString(16), x.readUInt32LE(d).toString(16), y.readUInt32LE(d).toString(16))
    console.log('  palabras de la RAM distintas', ram)
    if (process.env.PARA) break
  }
}
if (process.env.PORQUE) b.m._puchi_tr_diag_di()
if (b.m._puchi_tr_medida) console.log(QUE.map((n, i) => n + ' ' + Math.round(b.m._puchi_tr_medida(i))).join(', '))
// Guardar y cargar un estado hacen un campo por dentro, y esa imagen no la ve nadie: la del campo siguiente tiene que salir
// aunque sea la misma (si no, con el menú abierto o el juego quieto se sigue viendo la de antes)
let sinImagen = 0
if (b.imagenes) for (let k = 0; k < 12; k++) {
  for (let i = 0; i < 7 + (k % 3); i++) b.campo(0)
  const e = b.estado()
  if (b.campo(0) !== 1) sinImagen++
  for (let i = 0; i < k % 4; i++) b.campo(0)
  b.cargar(e)
  if (b.campo(0) !== 1) sinImagen++
}
if (sinImagen) { console.log('sin imagen tras guardar o cargar:', sinImagen, 'de 24'); distintos++ }
console.log(distintos ? 'MAL' : 'BIEN', rom.split('/').pop(), 'iguales', iguales, 'distintos', distintos)
process.exit(distintos ? 1 : 0)
