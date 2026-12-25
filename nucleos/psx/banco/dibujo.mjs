/*
 * Banco de pruebas del dibujo de PlayStation en alta resolución (src/emulador/dibujoPsx.ts): órdenes al azar que dibujan
 * el núcleo, por software, y `DibujoPsx` a x1, en Chromium. Escribe, por casos, la diferencia media de la imagen (de 0
 * a 31) y los puntos que se separan más de 2 y más de 6. Los rectángulos, las copias y los rellenos tienen que dar casi 0;
 * en los polígonos cambian los puntos de los bordes, y con texturas de ruido, bastantes más. Al tocar el dibujo, comparar
 * con lo que daba antes.
 *
 *   PUCHI_PSX_DIAG=1 SALIDA=/tmp/psx-diag nucleos/compilar.sh psx
 *   node nucleos/psx/banco/dibujo.mjs /tmp/psx-diag [semilla] [piezas por caso]
 *
 * Con CONTRA=/tmp/antes/src/emulador/dibujoPsx.ts (y ESCALA, 2 si no se dice), además, los puntos de las dos memorias de
 * vídeo que no son idénticos con esa otra versión: un cambio que solo ahorra trabajo tiene que dar 0 en todo (v0.139.0).
 */
import { copyFileSync, mkdtempSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
import { rolldown } from 'rolldown'

globalThis.self ??= globalThis
globalThis.WorkerGlobalScope ??= class {}
globalThis.location ??= { href: 'http://x/' }
const [carpeta, sem = '1', N = '40'] = process.argv.slice(2)
if (!carpeta) throw new Error('Falta la carpeta del núcleo compilado con PUCHI_PSX_DIAG=1')
const raiz = resolve(import.meta.dirname, '../../..')
const tmp = mkdtempSync(join(tmpdir(), 'psx-dibujo-'))
copyFileSync(join(carpeta, 'psx.js'), join(tmp, 'psx.mjs'))
const { default: crear } = await import(pathToFileURL(join(tmp, 'psx.mjs')).href)
const m = await crear({ wasmBinary: readFileSync(join(carpeta, 'psx.wasm')), print: () => {}, printErr: () => {} })
if (!m._az_gp0) throw new Error('El núcleo no lleva el banco de pruebas: compílalo con PUCHI_PSX_DIAG=1')
m._pf_iniciar()
m.FS.mkdirTree('/sistema')
m.FS.mkdirTree('/disco')
for (const f of ['prueba-psx.bin', 'prueba-psx.cue']) m.FS.writeFile(`/disco/${f}`, readFileSync(join(raiz, 'tests/fixtures', f)))
if (m._pf_cargar_ruta(m.stringToNewUTF8('/disco/prueba-psx.cue')) !== 1) throw new Error('El núcleo no carga el disco de prueba')
for (let i = 0; i < 5; i++) m._pf_fotograma()

let x = (+sem * 2654435761) >>> 0
const r = (n) => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x % n }
const mem = m._malloc(4 << 20)
const gp0 = (a) => { m.HEAPU32.set(a, mem >> 2); m._az_gp0(mem, a.length) }
const xy = (x, y) => ((x & 0xffff) | (y << 16)) >>> 0
m._az_gp1(0x00000000); m._az_gp1(0x03000000); m._az_gp1(0x05000000); m._az_gp1(0x06c60260); m._az_gp1(0x07040010); m._az_gp1(0x08000001)
const leer = () => { const p = m._puchi_hd_datos() >> 2, l = m._puchi_hd_largo(); const v = m.HEAPU32.slice(p, p + l); m._puchi_hd_vaciar(); return v }
const envio = (px, py, w, h, g) => { const a = new Uint32Array(3 + (w * h + 1 >> 1)); a[0] = 0xa0000000; a[1] = xy(px, py); a[2] = xy(w, h); const u = new Uint16Array(a.buffer, 12); for (let i = 0; i < w * h; i++) u[i] = g(i % w, i / w | 0); gp0(a) }
const color = () => (r(256) | r(256) << 8 | r(256) << 16)
const claro = () => (64 + r(160) | 64 + r(160) << 8 | 64 + r(160) << 16)
// Texturas en 512..1023 x 0..255 (páginas 8 a 15) y paletas en 480..511
const texturas = () => {
  envio(512, 0, 512, 256, (x, y) => (r(16) ? ((x >> 2) * 7 + (y >> 2) * 13) * 0x1111 ^ (y >> 3) : r(65536)) & 0xffff)
  envio(0, 480, 256, 16, () => (r(8) ? r(65536) : 0))
}
const punto = () => [r(400) - 40, r(300) - 30]
const cerca = ([a, b], t) => [a + r(t * 2) - t, b + r(t * 2) - t]
const pagina = (modo, mezcla) => 8 + r(modo === 2 ? 5 : 8) | mezcla << 5 | modo << 7
const paleta = () => r(modoP === 1 ? 1 : 16) | (480 + r(16)) << 6
let modoP = 0
const poli = (c, n, t) => {
  const tex = c & 4, g = c & 16, a = [], modo = modoP = r(3), pag = pagina(modo, r(4)), cl = paleta()
  const v = [punto()]; for (let i = 1; i < n; i++) v.push(cerca(v[0], t))
  if (n === 4 && r(3) === 0) { const [q, w] = [1 + r(t), 1 + r(t)]; v[1] = [v[0][0] + q, v[0][1]]; v[2] = [v[0][0], v[0][1] + w]; v[3] = [v[0][0] + q, v[0][1] + w] }
  const u0 = r(200), v0 = r(200), du = 1 + r(55), dv = 1 + r(55)
  for (let i = 0; i < n; i++) {
    if (!i || g) a.push(((i ? 0 : c << 24) | (tex ? claro() : color())) >>> 0)
    a.push(xy(...v[i]))
    if (tex) a.push(((u0 + (i & 1 ? du : 0)) | (v0 + (i & 2 ? dv : 0)) << 8 | (i === 0 ? cl << 16 : i === 1 ? pag << 16 : 0)) >>> 0)
  }
  return a
}
const rect = (c) => {
  const modo = modoP = r(3), a = [(0xe1000000 | pagina(modo, r(4))) >>> 0, ((c << 24) | (c & 4 ? claro() : color())) >>> 0, xy(...punto())]
  if (c & 4) a.push((r(256) | r(256) << 8 | paleta() << 16) >>> 0)
  if (!(c >> 3 & 3)) a.push(xy(1 + r(90), 1 + r(90)))
  return a
}
const lin = (c) => {
  const v = [punto()], n = c & 8 ? 2 + r(4) : 2, a = [((c << 24) | color()) >>> 0, xy(...v[0])]
  for (let i = 1; i < n; i++) { v.push(cerca(v[i - 1], 60)); if (c & 16) a.push(color()); a.push(xy(...v[i])) }
  if (c & 8) a.push(0x55555555)
  return a
}
const nada = [0xe2000000]
const casos = {
  'triángulos lisos': () => poli(0x20, 3, 60), 'triángulos con color': () => poli(0x30, 3, 60), 'cuadriláteros lisos': () => poli(0x28, 4, 60),
  'mezclas lisas': () => [(0xe1000000 | r(4) << 5) >>> 0, ...poli(0x22 | r(2) << 3 | r(2) << 4, 4, 60).slice(0, 99)],
  'textura tal cual': () => poli(0x2d, 4, 60), 'textura con luz': () => poli(0x24, 3, 60), 'textura con color': () => poli(0x3c, 4, 60), 'textura con mezcla': () => poli(0x2e | r(2), 4, 60),
  'rectángulos lisos': () => rect(0x60), 'rectángulos con mezcla': () => rect(0x62), 'dibujos': () => rect(0x65), 'dibujos con luz': () => rect(0x64), 'dibujos con mezcla': () => rect(0x66 | r(2)), 'dibujos de 8 y 16': () => rect(0x74 | r(2) << 3 | r(4)),
  'líneas': () => lin(0x40), 'líneas con color': () => lin(0x50), 'líneas seguidas': () => lin(0x48 | r(2) << 4), 'líneas con mezcla': () => lin(0x42),
  'ventana de textura': () => [(0xe2000000 | (31 << r(5) & 31) | (31 << r(5) & 31) << 5 | r(32) << 10 | r(32) << 15) >>> 0, ...(r(2) ? poli(0x2d, 4, 60) : rect(0x65)), ...nada],
  'rellenos y copias': () => r(2) ? [(0x02000000 | color()) >>> 0, xy(r(300), r(200)), xy(1 + r(90), 1 + r(90))] : [0x80000000, xy(r(200), r(150)), xy(r(200), r(150)), xy(1 + r(90), 1 + r(60))],
  'dibujar en una textura': () => r(2) ? [0xe3000000 | 512, (0xe4000000 | 1023 | 255 << 10) >>> 0, 0xe5000000 | 512, ...poli(0x20, 3, 60), 0xe3000000, (0xe4000000 | 319 | 239 << 10) >>> 0, 0xe5000000] : rect(0x65),
  'puntos protegidos': () => [(0xe6000000 | r(4)) >>> 0, ...(r(2) ? poli(0x28 | r(2) << 1, 4, 60) : r(2) ? rect(0x60) : rect(0x65)), 0xe6000000],
  // Una pieza que lee la misma zona en la que dibuja, sin compartir puntos pero sí cuadros de 16 (v0.105.0)
  'pantalla sobre sí misma': () => { const w = 1 + r(70), h = 1 + r(70), x = r(320 - 2 * w), y = r(240 - h), al = r(2); const a = [(0xe1000000 | 2 << 7) >>> 0, 0x65000000, xy(al ? x : x + w, y), ((al ? x + w : x) & 255 | y << 8) >>> 0, xy(w, h)]; return (al ? x + w : x) + w <= 256 ? a : rect(0x65) },
  'copias y rellenos con vuelta': () => { const [a, b, w, h] = [r(1024), r(512), 1 + r(200), 1 + r(120)]; return r(3) === 0 ? [(0x02000000 | color()) >>> 0, xy(900 + r(124), 440 + r(72)), xy(1 + r(300), 1 + r(200))] : r(2) ? [0x80000000, xy(a, b), xy(r(260), r(200)), xy(w, h)] : [0x80000000, xy(r(200), r(200)), xy(950 + r(74), 440 + r(72)), xy(w, h)] },
  'todo a la vez': () => { const k = Object.keys(casos); return casos[k[r(k.length - 1)]]() },
}
// Las mezclas lisas van con los datos justos de cada orden
casos['mezclas lisas'] = () => { const c = 0x22 | r(2) << 3 | r(2) << 4; return [(0xe1000000 | r(4) << 5) >>> 0, ...poli(c, c & 8 ? 4 : 3, 60)] }
casos['textura con luz'] = () => { const c = 0x24 | r(2) << 3; return poli(c, c & 8 ? 4 : 3, 60) }

const partes = []
for (const [nombre, g] of Object.entries(casos)) {
  gp0([0xe1000000, 0xe2000000, 0xe3000000, (0xe4000000 | 319 | 239 << 10) >>> 0, 0xe5000000, 0xe6000000])
  texturas()
  envio(0, 0, 320, 240, (x, y) => ((x >> 4) + (y >> 4)) * 0x0421 & 0x7fff)
  m._puchi_hd_pon(1)
  for (let i = 0; i < +N; i++) gp0(g())
  const l = leer(), v = m._az_vram() >> 1
  partes.push({ nombre, l: Buffer.from(l.buffer), vram: Buffer.from(new Uint16Array(m.HEAPU8.buffer, v * 2, 1024 * 512).slice().buffer) })
}

const { CONTRA, ESCALA = '2' } = process.env
await (await rolldown({ input: join(raiz, 'src/emulador/dibujoPsx.ts') })).write({ file: join(tmp, 'dibujo.js'), format: 'esm' })
if (CONTRA) await (await rolldown({ input: resolve(CONTRA) })).write({ file: join(tmp, 'contra.js'), format: 'esm' })
const servidor = createServer((q, r) => {
  const [, que, i] = q.url.split('/')
  r.setHeader('content-type', !que ? 'text/html' : que.endsWith('.js') ? 'text/javascript' : 'application/octet-stream')
  r.end(!que ? '<body>' : que.endsWith('.js') ? readFileSync(join(tmp, que)) : partes[i][que])
}).listen(0)
const navegador = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const hoja = await navegador.newPage()
await hoja.goto(`http://localhost:${servidor.address().port}/`)
const lineas = await hoja.evaluate(async ([nombres, escala]) => {
  const { DibujoPsx } = await import('/dibujo.js')
  const d = new DibujoPsx(1)
  const dos = escala ? [new DibujoPsx(escala), new (await import('/contra.js')).DibujoPsx(escala)] : []
  // Lo de verdad de cada cuadro de 16 x 16: 1, lo de `fb`
  const memoria = (d) => {
    const { fb, vram, estado } = d.volcar().trozos
    const [a, b] = [new Uint32Array(fb.buffer), new Uint16Array(vram.buffer)]
    return Uint32Array.from(a, (v, k) => (estado[(k >> 14) * 64 + ((k & 1023) >> 4)] === 1 ? v : b[k]))
  }
  const sale = []
  for (const [i, nombre] of nombres.entries()) {
    const [l, v] = await Promise.all(['l', 'vram'].map(async (q) => (await fetch(`/${q}/${i}`)).arrayBuffer()))
    d.leer(new Uint32Array(l))
    const ref = new Uint16Array(v)
    d.alzar(0, 0, 320, 240)
    const { gl } = d
    // Lo que se pone por fuera, `DibujoPsx` no lo sabe (v0.139.0)
    d.olvidar()
    const b = new Uint8Array(320 * 240 * 4)
    gl.bindFramebuffer(gl.FRAMEBUFFER, d.fboFb)
    gl.readPixels(0, 0, 320, 240, gl.RGBA, gl.UNSIGNED_BYTE, b)
    for (const o of dos) o.leer(new Uint32Array(l))
    const [m, n] = dos.map(memoria)
    const contra = m ? `  distintos de la otra versión: ${m.reduce((s, v, k) => s + +(v !== n[k]), 0)}` : ''
    let [suma, mas2, seis] = [0, 0, 0]
    for (let k = 0; k < 320 * 240; k++) {
      const w = ref[Math.floor(k / 320) * 1024 + (k % 320)]
      const z = Math.max(...[w & 31, (w >> 5) & 31, (w >> 10) & 31].map((t, j) => Math.abs(t - Math.round((b[k * 4 + j] * 31) / 255))))
      suma += z
      if (z > 2) mas2++
      if (z > 6) seis++
    }
    sale.push(`${nombre.padEnd(30)} media ${(suma / 76800).toFixed(3)}  más de 2: ${(mas2 / 768).toFixed(2)} %  más de 6: ${(seis / 768).toFixed(2)} %${gl.getError() ? '  ERROR DE WEBGL' : ''}${contra}`)
  }
  return sale
}, [partes.map((p) => p.nombre), CONTRA ? +ESCALA : 0])
console.log(lineas.join('\n'))
await navegador.close()
servidor.close()
