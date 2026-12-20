// Reproductor de «Capturar fotograma» de GameCube (v0.81.9): herramienta de desarrollo. Carga el núcleo de
// Dolphin (public/nucleos/dolphin.js) en Chromium sin pantalla, reproduce la grabación (.dff, la del .zip que
// guarda la app) con el FifoPlayer de Dolphin y deja en la carpeta de salida:
// - imagen.png: la última imagen que se ve;
// - dibujo-<n>.png con --por-dibujo: la imagen con solo los dibujos del 0 al n de cada imagen grabada, para
//   encontrar el que sale mal (cada --paso dibujos; los cambios de estado se hacen todos).
// Uso: node scripts/reproducir_fotograma_gc.mjs <fotograma.zip o .dff> <carpeta de salida>
//      [--campos N] (60 por defecto) [--resolucion 1|2|3] [--dibujos desde,hasta] [--por-dibujo] [--paso N]
// Las grabaciones son de los juegos del usuario (llevan sus texturas): no se suben al repositorio.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { unzipSync } from 'fflate'
import { chromium } from 'playwright'

const [ruta, salida, ...resto] = process.argv.slice(2)
if (!ruta || !salida) {
  console.error('Uso: node scripts/reproducir_fotograma_gc.mjs <fotograma.zip o .dff> <carpeta de salida> [--campos N] [--resolucion R] [--dibujos desde,hasta] [--por-dibujo] [--paso N]')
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
    const datos = readFileSync(join(raiz, url.pathname))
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
await pagina.goto(`http://localhost:${servidor.address().port}/`)
const r = await pagina.evaluate(
  async ({ dff, campos, resolucion, dibujos, porDibujo, paso }) => {
    const { default: crear } = await import('/nucleos/dolphin.js')
    const m = await crear({ locateFile: (f) => `/nucleos/${f}`, print: (t) => console.log(t), printErr: (t) => console.log(t) })
    const lienzo = new OffscreenCanvas(640 * resolucion, 480 * resolucion)
    m.specialHTMLTargets['!lienzo'] = lienzo
    if (m._gc_iniciar(lienzo.width, lienzo.height) !== 0) throw new Error('iniciar: ' + m.UTF8ToString(m._gc_error()))
    m._gc_ajuste(1, resolucion)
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
      for (let n = 0; n < maximo; n += paso) {
        m._gc_fifo(1, 0)
        m._gc_fifo(2, n)
        // Dos vueltas a la grabación: la imagen que se ve es la de la vuelta entera con ese tope
        const b = await correr(Math.max(4, imagenes * 4))
        if (b) salida[`dibujo-${String(n).padStart(4, '0')}`] = await png(b)
      }
    }
    return { imagenes, porImagen, salida }
  },
  { dff: Buffer.from(dff).toString('base64'), campos, resolucion, dibujos, porDibujo, paso },
)
for (const [nombre, datos] of Object.entries(r.salida)) writeFileSync(join(salida, `${nombre}.png`), Buffer.from(datos, 'base64'))
console.log(`Grabación de ${r.imagenes} imágenes, con ${r.porImagen.join(', ')} dibujos. ${Object.keys(r.salida).length} imágenes en ${salida}`)
await navegador.close()
servidor.close()
