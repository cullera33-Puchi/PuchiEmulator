// Reproductor de «Capturar fotograma» de GameCube (v0.81.9): herramienta de desarrollo. Carga el núcleo de
// Dolphin (public/nucleos/dolphin.js) en Chromium sin pantalla, reproduce la grabación (.dff, la del .zip que
// guarda la app) con el FifoPlayer de Dolphin y deja en la carpeta de salida:
// - imagen.png: la última imagen que se ve;
// - dibujo-<n>.png con --por-dibujo: la imagen con solo los dibujos del 0 al n de cada imagen grabada, para
//   encontrar el que sale mal (cada --paso dibujos; los cambios de estado se hacen todos).
// Uso: node scripts/reproducir_fotograma_gc.mjs <fotograma.zip o .dff> <carpeta de salida>
//      [--campos N] (60 por defecto) [--resolucion 1|1.25|1.5|1.75|2|3] [--dibujos desde,hasta] [--por-dibujo] [--paso N] [--desde N]
//      [--software]: con el dibujo por software de Dolphin, su referencia de la GPU. Si con él sale bien y
//      con el de siempre (OpenGL sobre WebGL 2) no, el fallo está en el dibujo; si sale igual, en los datos
//      que manda el juego (el procesador emulado o el código traducido)
//      [--desde N]: con --por-dibujo, empieza en el dibujo N
//      [--alfa 0|1]: alfa de destino sin mezcla de dos fuentes (Puchi::g_alfa_destino; 1 por defecto)
// Variables de entorno: NUCLEOS=<carpeta> sirve /nucleos/ desde esa carpeta (un núcleo recién compilado sin
// tocar public/nucleos); VER=1 enseña la consola de la página (avisos de WebGL); DIAG_GL=1 anota el estado de
// WebGL de los primeros dibujos (profundidad, mezcla, programa), los dibujos que WebGL rechazaría por leer la
// textura en la que dibujan y el código de cada programa; SALTAR_PROG=3,4 (con DIAG_GL) no hace los dibujos
// de esos programas, para ver qué pinta cada uno.
// Las grabaciones son de los juegos del usuario (llevan sus texturas): no se suben al repositorio.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { unzipSync } from 'fflate'
import { chromium } from 'playwright'

const [ruta, salida, ...resto] = process.argv.slice(2)
if (!ruta || !salida) {
  console.error('Uso: node scripts/reproducir_fotograma_gc.mjs <fotograma.zip o .dff> <carpeta de salida> [--campos N] [--resolucion R] [--dibujos desde,hasta] [--por-dibujo] [--paso N] [--desde N] [--software] [--alfa N]')
  process.exit(1)
}
const opcion = (n, d) => (resto.includes(n) ? resto[resto.indexOf(n) + 1] : d)
const campos = Number(opcion('--campos', 60))
const resolucion = Number(opcion('--resolucion', 1))
const dibujos = opcion('--dibujos', '')
  .split(',')
  .filter(Boolean)
  .map(Number)
const porDibujo = resto.includes('--por-dibujo')
const paso = Number(opcion('--paso', 1))
const desde = Number(opcion('--desde', 0))
const software = resto.includes('--software')
const alfa = Number(opcion('--alfa', -1))
mkdirSync(salida, { recursive: true })

let dff = new Uint8Array(readFileSync(ruta))
if (ruta.endsWith('.zip')) {
  const dentro = unzipSync(dff)
  const nombre = Object.keys(dentro).find((n) => n.endsWith('.dff'))
  if (!nombre) throw new Error('El .zip no lleva ninguna grabación .dff')
  dff = dentro[nombre]
}

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..', 'public')
const tipos = { '.js': 'text/javascript', '.wasm': 'application/wasm' }
const servidor = createServer((req, res) => {
  const url = new URL(req.url, 'http://x')
  if (url.pathname === '/') {
    res.writeHead(200, { 'content-type': 'text/html' })
    res.end('<!doctype html><title>reproductor</title>')
    return
  }
  try {
    const datos =
      process.env.NUCLEOS && url.pathname.startsWith('/nucleos/')
        ? readFileSync(join(process.env.NUCLEOS, url.pathname.slice('/nucleos/'.length)))
        : readFileSync(join(raiz, url.pathname))
    res.writeHead(200, { 'content-type': tipos[url.pathname.slice(url.pathname.lastIndexOf('.'))] ?? 'application/octet-stream' })
    res.end(datos)
  } catch {
    res.writeHead(404)
    res.end()
  }
})
await new Promise((r) => servidor.listen(0, r))

const navegador = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const pagina = await navegador.newPage()
pagina.on('console', (m) => process.env.VER && console.log('[página]', m.text()))
if (process.env.DIAG_GL)
  await pagina.addInitScript((saltar) => {
    globalThis.__saltar = saltar
    // Diagnóstico: busca los dibujos que WebGL rechaza porque una textura que lee el programa es también
    // donde se dibuja («feedback loop»). Anota los primeros con la unidad, el sampler y el adjunto.
    const P = WebGL2RenderingContext.prototype
    let n = 0
    const vistos = []
    globalThis.__diag = vistos
    const comprobar = (gl) => {
      if (n++ > 3000 || vistos.length > 40) return
      const fb = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING)
      if (!fb) return
      const adj = {}
      for (const [nombre, a] of [['color', gl.COLOR_ATTACHMENT0], ['prof', gl.DEPTH_ATTACHMENT], ['profest', gl.DEPTH_STENCIL_ATTACHMENT]]) {
        const o = gl.getFramebufferAttachmentParameter(gl.DRAW_FRAMEBUFFER, a, gl.FRAMEBUFFER_ATTACHMENT_OBJECT_NAME)
        if (o) adj[nombre] = o
      }
      const prog = gl.getParameter(gl.CURRENT_PROGRAM)
      if (!prog) return
      const activa = gl.getParameter(gl.ACTIVE_TEXTURE)
      const cuantos = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS)
      for (let i = 0; i < cuantos; i++) {
        const u = gl.getActiveUniform(prog, i)
        const tipo = { [gl.SAMPLER_2D]: gl.TEXTURE_BINDING_2D, [gl.SAMPLER_2D_ARRAY]: gl.TEXTURE_BINDING_2D_ARRAY, [gl.SAMPLER_3D]: gl.TEXTURE_BINDING_3D }[u.type]
        if (!tipo) continue
        const base = u.name.replace(/\[0\]$/, '')
        for (let k = 0; k < u.size; k++) {
          const nom = u.size > 1 ? `${base}[${k}]` : u.name
          const unidad = gl.getUniform(prog, gl.getUniformLocation(prog, nom))
          gl.activeTexture(gl.TEXTURE0 + unidad)
          const t = gl.getParameter(tipo)
          for (const [nombre, o] of Object.entries(adj))
            if (t && t === o) vistos.push({ dibujo: n, sampler: nom, unidad, adjunto: nombre, tamano: u.size })
        }
      }
      gl.activeTexture(activa)
    }
    // DIAG_GL=estado: estado de profundidad de cada dibujo (los 1.300 primeros)
    const progs = new Map()
    const estados = []
    globalThis.__estados = estados
    const anotar = (gl, f, a) => {
      if (estados.length > 1300) return
      const prog = gl.getParameter(gl.CURRENT_PROGRAM)
      if (!progs.has(prog)) {
        const sh = gl.getAttachedShaders(prog) || []
        const fuente = sh.map((x) => gl.getShaderSource(x)).join('\n')
        progs.set(prog, { id: progs.size, fragDepth: /gl_FragDepth\s*=/.test(fuente), fuente })
      }
      const p = progs.get(prog)
      const fb = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING)
      estados.push([
        estados.length, f, a[1], p.id, p.fragDepth ? 'FD' : '', gl.getParameter(gl.DEPTH_TEST) ? 'T' : '-',
        gl.getParameter(gl.DEPTH_FUNC).toString(16), gl.getParameter(gl.DEPTH_WRITEMASK) ? 'W' : '-',
        Array.from(gl.getParameter(gl.DEPTH_RANGE)).join('..'), Array.from(gl.getParameter(gl.VIEWPORT)).join(','),
        fb ? 'fb' : 'pant', gl.getParameter(gl.BLEND) ? 'B' : '-', Array.from(gl.getParameter(gl.COLOR_WRITEMASK)).map(Number).join(''),
        [gl.BLEND_SRC_RGB, gl.BLEND_DST_RGB, gl.BLEND_SRC_ALPHA, gl.BLEND_DST_ALPHA, gl.BLEND_EQUATION_RGB].map((x) => gl.getParameter(x).toString(16)).join('/'),
      ].join(' '))
    }
    globalThis.__fuente = (id) => [...progs.values()].find((p) => p.id === id)?.fuente
    const limpiar = P.clear
    P.clear = function (mascara) {
      if (estados.length <= 1300)
        estados.push(`CLEAR ${mascara.toString(16)} prof=${this.getParameter(this.DEPTH_CLEAR_VALUE)} tijera=${this.getParameter(this.SCISSOR_TEST) ? Array.from(this.getParameter(this.SCISSOR_BOX)).join(',') : 'no'} mascaraProf=${this.getParameter(this.DEPTH_WRITEMASK)}`)
      return limpiar.call(this, mascara)
    }
    for (const f of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']) {
      const orig = P[f]
      const saltar = new Set((globalThis.__saltar || '').split(',').filter(Boolean).map(Number))
      P[f] = function (...a) {
        comprobar(this)
        anotar(this, f, a)
        const prog = this.getParameter(this.CURRENT_PROGRAM)
        if (saltar.has(progs.get(prog)?.id)) return
        return orig.apply(this, a)
      }
    }
  }, process.env.SALTAR_PROG || '')
await pagina.goto(`http://localhost:${servidor.address().port}/`)
const r = await pagina.evaluate(
  async ({ dff, campos, resolucion, dibujos, porDibujo, paso, desde, software, alfa }) => {
    const { default: crear } = await import('/nucleos/dolphin.js')
    const m = await crear({ locateFile: (f) => `/nucleos/${f}`, print: (t) => console.log(t), printErr: (t) => console.log(t) })
    const lienzo = new OffscreenCanvas(Math.round(640 * resolucion), Math.round(480 * resolucion))
    m.specialHTMLTargets['!lienzo'] = lienzo
    if (m._gc_iniciar(lienzo.width, lienzo.height) !== 0) throw new Error('iniciar: ' + m.UTF8ToString(m._gc_error()))
    m._gc_ajuste(1, Math.ceil(resolucion))
    m._gc_ajuste(9, Math.round(resolucion * 100))
    if (software) m._gc_ajuste(4, 1)
    if (alfa >= 0) m._gc_ajuste(5, alfa)
    m.FS.writeFile('/captura.dff', Uint8Array.from(atob(dff), (c) => c.charCodeAt(0)))
    if (m.ccall('gc_arrancar', 'number', ['string'], ['/captura.dff']) !== 0) throw new Error('arrancar: ' + m.UTF8ToString(m._gc_error()))
    if (m._gc_fotograma() !== 0) throw new Error('primer campo: ' + m.UTF8ToString(m._gc_error()))
    const imagenes = m._gc_fifo(6, 0)
    const porImagen = Array.from({ length: imagenes }, (_, i) => m._gc_fifo(5, i))
    const png = async (bitmap) => {
      const c = new OffscreenCanvas(bitmap.width, bitmap.height)
      c.getContext('2d').drawImage(bitmap, 0, 0)
      const b = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer())
      let s = ''
      for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000))
      return btoa(s)
    }
    // Hace campos y devuelve la última imagen que se ha visto
    const correr = async (n) => {
      let ultima = null
      for (let i = 0; i < n; i++) {
        if (m._gc_fotograma() !== 0) throw new Error('campo: ' + m.UTF8ToString(m._gc_error()))
        if (m._gc_presentadas()) ultima = lienzo.transferToImageBitmap()
      }
      return ultima
    }
    const salida = {}
    if (dibujos.length === 2) {
      m._gc_fifo(1, dibujos[0])
      m._gc_fifo(2, dibujos[1])
    }
    const ultima = await correr(campos)
    if (ultima) salida['imagen'] = await png(ultima)
    if (porDibujo) {
      const maximo = Math.max(...porImagen)
      for (let n = desde; n < maximo; n += paso) {
        m._gc_fifo(1, 0)
        m._gc_fifo(2, n)
        // Dos vueltas a la grabación: la imagen que se ve es la de la vuelta entera con ese tope
        const b = await correr(Math.max(4, imagenes * 4))
        if (b) salida[`dibujo-${String(n).padStart(4, '0')}`] = await png(b)
      }
    }
    if (globalThis.__diag) console.log('DIAG ' + JSON.stringify(globalThis.__diag))
    if (globalThis.__estados) console.log('ESTADOS\n' + globalThis.__estados.join('\n'))
    if (globalThis.__fuente) for (let i = 0; globalThis.__fuente(i); i++) console.log(`FUENTE ${i}\n` + globalThis.__fuente(i))
    return { imagenes, porImagen, salida }
  },
  { dff: Buffer.from(dff).toString('base64'), campos, resolucion, dibujos, porDibujo, paso, desde, software, alfa },
)
for (const [nombre, datos] of Object.entries(r.salida)) writeFileSync(join(salida, `${nombre}.png`), Buffer.from(datos, 'base64'))
console.log(`Grabación de ${r.imagenes} imágenes, con ${r.porImagen.join(', ')} dibujos. ${Object.keys(r.salida).length} imágenes en ${salida}`)
await navegador.close()
servidor.close()
