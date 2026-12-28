// Reproductor de «Capturar fotograma» (v0.61.0, PlayStation 2): herramienta de desarrollo. Carga el núcleo
// de un hilo (public/nucleos/play.js) en Chromium sin pantalla, reproduce el volcado con la GS de Play! y deja
// en la carpeta de salida:
// - ordenes.txt: cada escritura de registro (R orden registro valor), subida de imagen (I) y dibujo (K);
// - fb-<base>-<ancho>-<formato>.png: cada zona en la que se ha dibujado (FRAME_1 y FRAME_2 vistos), tal
//   como queda en la memoria de la GS al acabar (con lo dibujado copiado a ella).
// Uso: node scripts/reproducir_fotograma.mjs <volcado.zip> <carpeta de salida> [--hasta N] [--sin-copiar]
//      [--sin-lotes]: cada dibujo por separado, sin los lotes de la v0.98.0 (tiene que salir igual)
//      [--sin-atajos]: los vértices por el camino de Play! y no por el de la v0.111.0 (tiene que salir igual)
//      [--sin-texturas]: las texturas por su dirección y no por su contenido, como antes de la v0.114.0 (tiene que salir igual)
//      [--sin-ventanas]: los trozos de lo dibujado usados como textura, por la memoria, como antes de la v0.119.0 (tiene que salir igual)
//      [--alto-entero]: las imágenes, siempre de 1024 filas, como antes de la v0.121.0 (tiene que salir igual)
//      [--sin-repaso]: los reflejos con prueba de alfa de destino, con una copia de la imagen, como antes de la v0.121.0 (tiene que salir igual)
//      [--sin-pintar]: las texturas con paleta, siempre con la paleta en el sombreador, como antes de la v0.135.0 (tiene que salir
//      casi igual, con --vueltas 6: se pintan a la tercera imagen)
//      [--sin-capas]: las capas de cada trozo, justo detrás de él, como antes de la v0.135.0 (tiene que salir igual)
//      [--sin-cuenta]: las sombras que cuentan en el alfa de la propia imagen (Jak and Daxter), leyendo una copia, como antes
//      [--sin-tiras]: las tiras que leen la imagen pequeña que acaban de pintar (Jak and Daxter), una a una, como antes
//      de la v0.150.0 (sale mal: la silueta entera de cada volumen de sombra)
//      [--antes otro.zip]: dibuja antes ese volcado y deja sus imágenes, como al pasar de una carrera a un menú (v0.170.0)
//      [--ajuste clave=valor]: cualquier otro ps2_ajuste
//      [--sin-pareja]: los brillos que miran el alfa que ha dejado el dibujo anterior (NBA Street Vol. 2), con una copia de la
//      imagen, como antes de la v0.170.0 (tiene que salir igual)
//      [--sin-niveles-juego]: los niveles de detalle, siempre hechos a partir de la textura entera, como antes de la v0.155.0
//      (en Jak and Daxter, la hierba lejana sale blanca)
//      [--sin-niveles-dibujados]: una textura que dibuja el propio juego, siempre la entera, como antes de la v0.162.0 (en Jak
//      and Daxter, el mar lejano sale con motas)
//      [--sin-fallo-nulo]: con la prueba de alfa de solo color, los puntos transparentes escriben la profundidad, como antes de
//      la v0.155.0 (en Jak and Daxter, el marco del menú tapa el texto)
//      [--sin-mitades]: sin las páginas que se borran a medias como color y a medias como profundidad (v0.138.0)
//      [--sin-mitad-color]: sin la mitad de la profundidad que se borra como color (v0.167.0; en X-Men Origins, media pantalla)
//      [--sin-columnas]: sin pasar lo dibujado entre una imagen y la suelta que es una de sus columnas (v0.138.0)
//      [--baraja N]: lo de la v0.131.0 por separado (ajuste 53 de main.cpp): 1, bytes entre imágenes; 2 y 4, el alfa entero; 8,
//      los rectángulos con los puntos de la consola; 16, las paletas dibujadas; 32, las imágenes entrelazadas; 64, la curva de color; 128, la profundidad de un sitio a otro. Por defecto, todo
//      [--vueltas N]: repite la captura N veces seguidas y saca la última: lo que el juego arrastra de una imagen a la siguiente
//      (el brillo) deja de ser lo que traía la captura (v0.131.0)
//      [--escala N]: a más resolución, en cuartos (5, x1,25; 8, x2; v0.127.0). La memoria de la consola tiene que salir casi igual
//      [--sin-recorte]: con los límites de recorte de textura truncados, como Play! antes de la v0.63.0
//      [--textura tbp,tbw,cbp,ancho,alto]: además, una textura de 8 bits con su paleta (tbp y cbp en bloques de
//      256 bytes, como en TEX0; en hexadecimal con 0x), con la paleta y en gris (el índice)
//      [--zona base,ancho,formato,filas]: además, una zona cualquiera (base en páginas; 0, 32 bits; 2, 16; 0x31, profundidad),
//      en color y con su alfa en gris
// NUCLEOS=<carpeta> usa los núcleos de esa carpeta y no los de la app, para comparar dos versiones.
// Los volcados son de los juegos del usuario: no se suben al repositorio.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { chromium } from 'playwright'

const [ruta, salida, ...resto] = process.argv.slice(2)
if (!ruta || !salida) {
  console.error('Uso: node scripts/reproducir_fotograma.mjs <volcado.zip> <carpeta de salida> [--hasta N] [--sin-copiar]')
  process.exit(1)
}
const hasta = resto.includes('--hasta') ? Number(resto[resto.indexOf('--hasta') + 1]) : -1
const copiar = !resto.includes('--sin-copiar')
const recorteExacto = !resto.includes('--sin-recorte')
const lotes = !resto.includes('--sin-lotes')
const atajos = !resto.includes('--sin-atajos')
const porContenido = !resto.includes('--sin-texturas')
const ventanas = !resto.includes('--sin-ventanas')
const filasJustas = !resto.includes('--alto-entero')
const repaso = !resto.includes('--sin-repaso')
const pintar = !resto.includes('--sin-pintar')
const capas = !resto.includes('--sin-capas')
const cuenta = !resto.includes('--sin-cuenta')
const tiras = !resto.includes('--sin-tiras')
const nivelesJuego = !resto.includes('--sin-niveles-juego')
const nivelesDibujados = !resto.includes('--sin-niveles-dibujados')
const ajustes = resto.flatMap((a, i) => (a === '--ajuste' ? [resto[i + 1].split('=').map(Number)] : []))
const pareja = !resto.includes('--sin-pareja')
const falloNulo = !resto.includes('--sin-fallo-nulo')
const mitades = (resto.includes('--sin-mitades') ? 0 : 1) | (resto.includes('--sin-columnas') ? 0 : 2) | (resto.includes('--sin-mitad-color') ? 0 : 4)
const baraja = resto.includes('--baraja') ? Number(resto[resto.indexOf('--baraja') + 1]) : 255
const vueltas = resto.includes('--vueltas') ? Number(resto[resto.indexOf('--vueltas') + 1]) : 1
const escala = resto.includes('--escala') ? Number(resto[resto.indexOf('--escala') + 1]) : 4
const antes = resto.includes('--antes') ? readFileSync(resto[resto.indexOf('--antes') + 1]).toString('base64') : null
const zonasDeMas = resto.flatMap((a, i) => (a === '--zona' ? [resto[i + 1].split(',').map(Number)] : []))
const texturas = resto.flatMap((a, i) => (a === '--textura' ? [resto[i + 1].split(',').map(Number)] : []))
mkdirSync(salida, { recursive: true })

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..', 'public')
const tipos = { '.js': 'text/javascript', '.wasm': 'application/wasm', '.html': 'text/html' }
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
const puerto = servidor.address().port

const navegador = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const pagina = await navegador.newPage()
pagina.on('console', (m) => console.log('[página]', m.text()))
await pagina.goto(`http://localhost:${puerto}/`)
const volcado = readFileSync(ruta).toString('base64')
const r = await pagina.evaluate(
  async ({ volcado, hasta, copiar, recorteExacto, lotes, atajos, porContenido, ventanas, filasJustas, repaso, pintar, capas, cuenta, tiras, pareja, nivelesJuego, nivelesDibujados, falloNulo, mitades, baraja, vueltas, escala, texturas, zonasDeMas, antes, ajustes }) => {
    const { default: crear } = await import('/nucleos/play.js')
    const m = await crear({ locateFile: (f) => `/nucleos/${f.replace('play2.wasm', 'play.wasm')}`, print: () => {}, printErr: () => {} })
    m.specialHTMLTargets['!lienzo'] = new OffscreenCanvas(640, 480)
    if (m._ps2_iniciar(640, 480) !== 0) throw new Error('sin WebGL 2')
    m._ps2_ajuste(4, copiar ? 1 : 0)
    m._ps2_ajuste(6, recorteExacto ? 1 : 0)
    m._ps2_ajuste(29, lotes ? 1 : 0)
    m._ps2_ajuste(34, atajos ? 7 : 3)
    m._ps2_ajuste(38, porContenido ? 1 : 0)
    m._ps2_ajuste(45, ventanas ? 1 : 0)
    m._ps2_ajuste(46, filasJustas ? 1 : 0)
    m._ps2_ajuste(47, repaso ? 1 : 0)
    m._ps2_ajuste(56, pintar ? 1 : 0)
    m._ps2_ajuste(57, pintar ? 1 : 0)
    m._ps2_ajuste(58, capas ? 1 : 0)
    m._ps2_ajuste(104, cuenta ? 1 : 0)
  m._ps2_ajuste(105, tiras ? 1 : 0)
    m._ps2_ajuste(115, pareja ? 1 : 0)
    for (const [k, v] of ajustes) m._ps2_ajuste(k, v)
    m._ps2_ajuste(100, (nivelesJuego ? 15 : 7) | (nivelesDibujados ? 16 : 0))
    m._ps2_ajuste(107, falloNulo ? 1 : 0)
    m._ps2_ajuste(96, mitades)
    m._ps2_ajuste(53, baraja)
    m._ps2_ajuste(52, escala)
    m._ps2_reproducir_vueltas?.(vueltas)
    m.FS.writeFile('/volcado.zip', Uint8Array.from(atob(volcado), (c) => c.charCodeAt(0)))
    if (antes) {
      m.FS.writeFile('/antes.zip', Uint8Array.from(atob(antes), (c) => c.charCodeAt(0)))
      m.ccall('ps2_reproducir_antes', null, ['string'], ['/antes.zip'])
    }
    const t0 = performance.now()
    const e = m.ccall('ps2_reproducir', 'number', ['string', 'number', 'string'], ['/volcado.zip', hasta, '/ordenes.txt'])
    if (e !== 0) throw new Error(m.UTF8ToString(m._ps2_error()))
    const ms = performance.now() - t0
    const ordenes = m.FS.readFile('/ordenes.txt', { encoding: 'utf8' })
    const traza = m.FS.readFile('/traza.txt', { encoding: 'utf8' })
    // Las zonas en las que se dibuja: FRAME_1 (4C) y FRAME_2 (4D), con el recorte (40 y 41) para el alto
    const zonas = new Map()
    const recorte = { 0x40: 448, 0x41: 448 }
    for (const linea of ordenes.split('\n')) {
      const [tipo, , reg, valor] = linea.split(' ')
      if (tipo !== 'R') continue
      const n = parseInt(reg, 16)
      const v = BigInt('0x' + valor)
      if (n === 0x40 || n === 0x41) recorte[n] = Number((v >> 48n) & 0x7ffn) + 1
      if (n === 0x4c || n === 0x4d) {
        const fbp = Number(v & 0x1ffn)
        const fbw = Number((v >> 16n) & 0x3fn)
        const psm = Number((v >> 24n) & 0x3fn)
        const alto = recorte[n === 0x4c ? 0x40 : 0x41]
        const clave = `${fbp}-${fbw}-${psm}`
        zonas.set(clave, { fbp, fbw, psm, alto: Math.max(alto, zonas.get(clave)?.alto ?? 0) })
      }
    }
    const imagenes = {}
    for (const [clave, z] of zonas) {
      const ancho = Math.max(z.fbw, 1) * 64
      const alto = Math.min(Math.max(z.alto, 1), 1024)
      const ptr = m._malloc(ancho * alto * 4)
      m._ps2_leer_zona(z.fbp * 8192, Math.max(z.fbw, 1), z.psm, ancho, alto, ptr)
      const px = new Uint8ClampedArray(m.HEAPU8.buffer, ptr, ancho * alto * 4).slice()
      m._free(ptr)
      const lienzo = new OffscreenCanvas(ancho, alto)
      lienzo.getContext('2d').putImageData(new ImageData(px, ancho, alto), 0, 0)
      const blob = await lienzo.convertToBlob({ type: 'image/png' })
      const b = new Uint8Array(await blob.arrayBuffer())
      let s = ''
      for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000))
      imagenes[clave] = btoa(s)
    }
    for (const [fbp, fbw, psm, alto] of zonasDeMas) {
      const ancho = fbw * 64
      const ptr = m._malloc(ancho * alto * 4)
      m._ps2_leer_zona(fbp * 8192, fbw, psm | 0x100, ancho, alto, ptr)
      const px = new Uint8ClampedArray(m.HEAPU8.buffer, ptr, ancho * alto * 4).slice()
      m._free(ptr)
      for (const alfa of [0, 1]) {
        const ver = px.slice()
        for (let i = 0; i < ver.length; i += 4) {
          if (alfa) ver[i] = ver[i + 1] = ver[i + 2] = px[i + 3]
          ver[i + 3] = 255
        }
        const lienzo = new OffscreenCanvas(ancho, alto)
        lienzo.getContext('2d').putImageData(new ImageData(ver, ancho, alto), 0, 0)
        const b = new Uint8Array(await (await lienzo.convertToBlob({ type: 'image/png' })).arrayBuffer())
        let s = ''
        for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000))
        imagenes[`zona-${fbp.toString(16)}-${fbw}-${psm}${alfa ? '-alfa' : ''}`] = btoa(s)
      }
    }
    for (const [tbp, tbw, cbp, ancho, alto] of texturas) {
      for (const gris of [0, 1]) {
        const ptr = m._malloc(ancho * alto * 4)
        m._ps2_leer_textura8(tbp * 256, tbw, cbp * 256, ancho, alto, gris, ptr)
        const px = new Uint8ClampedArray(m.HEAPU8.buffer, ptr, ancho * alto * 4).slice()
        m._free(ptr)
        const lienzo = new OffscreenCanvas(ancho, alto)
        lienzo.getContext('2d').putImageData(new ImageData(px, ancho, alto), 0, 0)
        const b = new Uint8Array(await (await lienzo.convertToBlob({ type: 'image/png' })).arrayBuffer())
        let s = ''
        for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000))
        imagenes[`tex-${tbp.toString(16)}-${cbp.toString(16)}${gris ? '-indice' : ''}`] = btoa(s)
      }
    }
    return { ordenes, traza, imagenes, ms, ordenesGl: m._ps2_dibujado(23) / vueltas, pasadas: m._ps2_dibujado(47) / vueltas, copias: m._ps2_dibujado(10) / vueltas, cuentas: m._ps2_dibujado(66) / vueltas, tiras: m._ps2_dibujado(67) / vueltas, parejas: m._ps2_dibujado(75) / vueltas, copiasDestino: m._ps2_dibujado(8) / vueltas, dibujos: ordenes.split('\n').filter((l) => l.startsWith('K')).length }
  },
  { volcado, hasta, copiar, recorteExacto, lotes, atajos, porContenido, ventanas, filasJustas, repaso, pintar, capas, cuenta, tiras, pareja, nivelesJuego, nivelesDibujados, falloNulo, mitades, baraja, vueltas, escala, texturas, zonasDeMas, antes, ajustes },
)
writeFileSync(join(salida, 'ordenes.txt'), r.ordenes)
writeFileSync(join(salida, 'traza.txt'), r.traza)
for (const [clave, png] of Object.entries(r.imagenes)) writeFileSync(join(salida, `fb-${clave}.png`), Buffer.from(png, 'base64'))
console.log(`Reproducido en ${Math.round(r.ms)} ms: ${r.dibujos} dibujos, ${Math.round(r.ordenesGl)} órdenes a WebGL por vuelta, ${Math.round(r.pasadas * 10) / 10} pasadas, ${Math.round(r.copias * 10) / 10} copias propias, ${Math.round(r.cuentas * 10) / 10} cuentas, ${Math.round(r.tiras * 10) / 10} tiras, ${Math.round(r.parejas * 10) / 10} parejas, ${Math.round(r.copiasDestino * 10) / 10} copias de destino, ${Object.keys(r.imagenes).length} zonas (${Object.keys(r.imagenes).join(', ')})`)
await navegador.close()
servidor.close()
