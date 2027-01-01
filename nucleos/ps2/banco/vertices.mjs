// vertices.mjs [semilla] [cuántas] [carpeta del núcleo]: secuencias de vértices y registros de la GS al azar (v0.215.0)
// Cada una se dibuja dos veces con el núcleo de un hilo (play.js) sobre un WebGL de mentira: con los atajos de los vértices quitados
// (ps2_ajuste 121 a 0) y puestos (31). Todo lo que se le manda a WebGL, con los vértices y los índices, tiene que ser idéntico: «malas 0».
// VER=1 dice en qué orden se separan, GUARDA=<fichero> deja la última secuencia y ATAJOS=1, 3, 7, 15 o 31 pone los primeros (registros repetidos, grupos, grupos iguales, escrituras que no cambian nada y paletas lejos de lo que se pinta)
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
const primera = +(process.argv[2] ?? 1), cuantas = +(process.argv[3] ?? 40)
const dir = resolve(process.argv[4] ?? new URL('../../../public/nucleos', import.meta.url).pathname)
const g = globalThis
Object.assign(g, { self: g, WorkerGlobalScope: Object, importScripts() {}, location: { href: 'file:///x/', pathname: '/x/' } })

// El volcado: un .zip sin comprimir, como el de «Capturar fotograma»
const crc = (d) => { let c = -1; for (const x of d) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1)) } return ~c >>> 0 }
function zip(ficheros) {
  const trozos = [], indice = []; let sitio = 0
  for (const [nombre, d] of ficheros) {
    const n = Buffer.from(nombre), c = Buffer.alloc(26), suma = crc(d)
    c.writeUInt16LE(20, 0); c.writeUInt32LE(suma, 10); c.writeUInt32LE(d.length, 14); c.writeUInt32LE(d.length, 18); c.writeUInt16LE(n.length, 22)
    const fin = Buffer.alloc(16); fin.writeUInt32LE(sitio, 12)
    indice.push(Buffer.from('PK\x01\x02'), Buffer.from([20, 0]), c, fin.subarray(2, 16), n)
    trozos.push(Buffer.from('PK\x03\x04'), c, n, d); sitio += 30 + n.length + d.length
  }
  const i = Buffer.concat(indice), f = Buffer.alloc(18)
  f.writeUInt16LE(ficheros.length, 4); f.writeUInt16LE(ficheros.length, 6); f.writeUInt32LE(i.length, 8); f.writeUInt32LE(sitio, 12)
  return Buffer.concat([...trozos, i, Buffer.from('PK\x05\x06'), f])
}
const privados = Buffer.from(`<RegisterState>\r\n${Object.entries({ DISPFB1: 0x1400n, DISPFB2: 0x1400n, DISPLAY1: 0x001BF9FF0203A28Cn, DISPLAY2: 0x001BF9FF0203A28Cn, PMODE: 0xFFA1n, SMODE2: 3n }).map(([k, v]) => `\t<Register Name="${k}" Value="${v.toString(16).toUpperCase().padStart(16, '0')}" />\r\n`).join('')}</RegisterState>\r\n`)

function volcado(semilla) {
  let s = (semilla * 2654435761) >>> 0
  const azar = () => { s = (s + 0x6D2B79F5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  const de = (a) => a[Math.floor(azar() * a.length)], entre = (a, b) => a + Math.floor(azar() * (b - a + 1)), u32 = () => Math.floor(azar() * 4294967296)
  const f32 = (x) => { const b = new Float32Array([x]); return new Uint32Array(b.buffer)[0] }
  const W = [], estado = new Map(), par = (bajo, alto) => BigInt(bajo >>> 0) | BigInt(alto >>> 0) << 32n
  const w = (r, v) => { W.push([r, BigInt.asUintN(64, v)]); estado.set(r, v) }
  // Con paleta (PSMT8 o PSMT4), volviendo a cargarla o no (v0.217.0). Puede estar encima de lo que se pinta
  const conPaleta = () => par(de([0x2800, 0x2C00]) | de([2, 4]) << 14 | de([0x13, 0x14]) << 20 | de([6, 7]) << 26 | de([1, 2]) << 30,
    1 | 1 << 2 | de([0, 1]) << 3 | de([0x3400, 0x3500, 0x3400, 0x100, 0x12C0]) << 5 | de([0, 0, 2]) << 19 | de([0, 0, 1]) << 24 | de([1, 1, 1, 0, 2, 4]) << 29)
  const textura = () => azar() < 0.4 ? conPaleta() : par(de([0x2800, 0x2C00, 0x3000]) | de([2, 4]) << 14 | de([6, 7]) << 26 | de([1, 2]) << 30, 1 | entre(0, 1) << 2 | de([0, 0, 1]) << 3)
  const pantalla = [10n << 16n, 150n | 10n << 16n]
  const otros = [() => [0x42, de([0x44n, 0x48n, 0x8000000064n])], () => [0x06, textura()], () => [0x08, de([0n, 5n, 1n])], () => [0x18, par(de([0x7000, 0x7008, 0x6C00]), de([0x7000, 0x7008]))],
    () => [0x1A, de([1n, 1n, 1n, 0n])], () => [0x1B, de([0x1Cn, 0x3Cn, 0x18n])], () => [0x3D, de([0n, 0x808080n])], () => [0x47, de([0x50000n, 0x30000n, 0x5000Dn])], () => [0x4E, de([0x31000118n, 0x131000118n])],
    () => [0x14, de([0x60n, 0n, 0x20n, 0x260n])], () => [0x7F, 0n], () => [0x3F, 0n], () => [0x40, de([par(639 << 16, 447 << 16), par(319 << 16, 200 << 16)])], () => [0x4C, de(pantalla)]]
  const cambia = (repite) => { const [r, v] = de(otros)(); w(r, azar() < repite && estado.has(r) ? estado.get(r) : v) }
  for (const [r, v] of [[0x1A, 1n], [0x4C, pantalla[0]], [0x4E, 0x31000118n], [0x18, par(0x7000, 0x7000)], [0x40, par(639 << 16, 447 << 16)], [0x47, 0x50000n], [0x42, 0x44n], [0x06, textura()], [0x08, 0n], [0x14, 0x60n], [0x46, 1n], [0x3B, 0x80n], [0x3D, 0x102030n]]) w(r, v)
  const figura = () => BigInt(de([4, 4, 4, 4, 4, 3, 3, 5, 6, 2, 1, 0]) | de([1, 1, 1, 1, 0]) << 3 | de([1, 1, 0]) << 4 | de([1, 0, 0]) << 5 | entre(0, 1) << 6 | de([0, 0, 0, 1]) << 8)
  let prim = figura()
  for (let tiras = entre(60, 160); tiras > 0; tiras--) {
    if (azar() < 0.45) prim = figura()
    w(0, prim)
    let forma = de(['QC', 'QC', 'QC', 'Q', 'QCF', 'C', 'UC', 'CQ', 'F', 'QCU', 'QF', ''])
    const [dibuja, salta] = de([[4, 12], [5, 13], [4, 12], [4, 13], [5, 12]]), fuera = de([0, 0, 0.2, 0.5, 0.95]), color = u32()
    for (let v = 0, n = de([1, 2, 3, 4, 5, 8, 20, 60]); v < n; v++) {
      if (azar() < 0.08) w(1, par(u32(), f32(1))) // un color que casi siempre se pisa antes de usarse, como el de cada paquete de Jak and Daxter (v0.216.0)
      for (const l of forma) {
        if (l === 'Q') w(2, par(f32(azar() * 2), f32(azar() * 2)))
        if (l === 'C') w(1, par(azar() < 0.5 ? u32() : color, f32(de([1, 0.5, azar() + 0.1]))))
        if (l === 'F') w(10, par(0, entre(0, 255) << 24))
        if (l === 'U') w(3, par(entre(0, 2000) | entre(0, 2000) << 16, 0))
      }
      const k = (v < 2 && fuera > 0 && azar() < 0.9) || azar() < fuera ? salta : dibuja, conNiebla = k === 4 || k === 12
      w(k, par((0x7000 + entre(0, 640 * 16)) | (0x7000 + entre(0, 448 * 16)) << 16, entre(0, 0xFFFFFF) | (conNiebla ? entre(0, 255) << 24 : 0)))
      if (azar() < 0.04) cambia(0.7)
      if (azar() < 0.05) w(6, estado.get(6)) // la misma textura otra vez, como en cada tira de Jak and Daxter
      if (azar() < 0.02) w(0x3F, 0n)
      if (azar() < 0.01) forma = de(['QC', 'Q', 'QCF', 'C'])
    }
    if (azar() < 0.3) cambia(0.7)
  }
  const ficheros = [['init/gsram', Buffer.alloc(4194304)], ['init/gsregs', Buffer.alloc(1024)], ['init/gsprivregs', privados]]
  for (let i = 0, n = 0; i < W.length; n++) {
    const parte = W.slice(i, i += de([1, 2, 3, 5, 9, 14, 30, 100, 300])), d = Buffer.alloc(parte.length * 16)
    parte.forEach(([r, v], j) => { d[j * 16] = r; d.writeBigUInt64LE(v, j * 16 + 8) })
    ficheros.push(['packet_metadata_' + n, Buffer.from([3, 0, 0, 0])], ['packet_registerwrites_' + n, d])
  }
  return zip(ficheros)
}

// WebGL de mentira: solo hace la cuenta de lo que le llega
const fijas = {
  getParameter: (p) => p === 0x1F02 ? 'WebGL 2.0' : p === 0x8B8C ? 'WebGL GLSL ES 3.00' : p === 0x1F00 || p === 0x1F01 ? 'x' : p === 0x0D33 ? 16384 : 16,
  getExtension: () => null, getSupportedExtensions: () => [], getContextAttributes: () => ({ alpha: true }), isContextLost: () => false,
  getShaderParameter: () => 1, getProgramParameter: (p, k) => k === 0x8B86 || k === 0x8B89 || k === 0x8A36 ? 0 : 1, getShaderInfoLog: () => '', getProgramInfoLog: () => '',
  getUniformBlockIndex: () => 0, getAttribLocation: () => 0, checkFramebufferStatus: () => 0x8CD5, getError: () => 0, clientWaitSync: () => 0x911A,
  getShaderPrecisionFormat: () => ({ rangeMin: 127, rangeMax: 127, precision: 23 }),
}
let L, suma, dibujos, numeros, rastro, atados, vao
const mete = (x) => { suma = Math.imul(suma ^ x, 0x01000193) >>> 0 }
// Los vértices y los índices cuentan al dibujar, uno a uno y por su valor: con un atajo puede haber en la lista un vértice de menos que no
// usa nadie, y eso mueve los números sin cambiar nada (v0.217.0)
const guarda = ([donde, datos, , desde, cuantos]) => {
  const b = atados[donde]
  if (!b?.lista) return false
  const n = datos.BYTES_PER_ELEMENT, sitio = datos.byteOffset + (desde || 0) * n
  b.datos = datos.buffer.slice(sitio, sitio + (cuantos || datos.length - (desde || 0)) * n)
  return true
}
const vertices = (k, a) => {
  const v = vao.vertices?.datos
  if (!v) return false
  const elementos = k === 'drawElements', cuantos = elementos ? a[1] : a[2]
  mete(a[0]); mete(cuantos)
  const indices = elementos ? new Uint16Array(vao.indices.datos, a[3], cuantos) : null, d = new Uint32Array(v), paso = vao.paso >> 2
  for (let i = 0; i < cuantos; i++) for (let j = 0, q = (indices ? indices[i] : a[1] + i) * paso; j < paso; j++) mete(d[q + j])
  return true
}
// Una lectura deja lo que hay en la imagen: unos datos que salen de lo dibujado hasta ahí y de la zona. Una
// que falte se ve en lo que se dibuja después con ella (v0.217.0)
const lee = ([x, y, ancho, alto, , , donde, sitio]) => {
  L?.push('readPixels ' + [x, y, ancho, alto])
  if (!ArrayBuffer.isView(donde)) return
  const b = new Uint32Array(donde.buffer, donde.byteOffset + (sitio || 0) * donde.BYTES_PER_ELEMENT, ancho * alto)
  const dibujado = rastro ^ Math.imul(x + 1, 0x9E3779B1) ^ Math.imul(y + 1, 0x85EBCA6B)
  for (let i = 0; i < b.length; i++) b[i] = Math.imul(dibujado ^ i, 0x01000193)
}
const orden = (k) => (...a) => {
  if (/^create|^getUniformLocation|^fenceSync/.test(k)) return {}
  if (k === 'readPixels') { lee(a); return }
  if (k === 'bindBuffer') { atados[a[0]] = a[1]; if (a[0] === 0x8893) { vao.indices = a[1]; if (a[1]) a[1].lista = true } }
  if (k === 'bindVertexArray') vao = a[0] ?? {}
  if (k === 'vertexAttribPointer' || k === 'vertexAttribIPointer') { vao.vertices = atados[0x8892]; vao.paso = k === 'vertexAttribPointer' ? a[4] : a[3]; if (vao.vertices) vao.vertices.lista = true }
  if (k === 'bufferData' && ArrayBuffer.isView(a[1]) && guarda(a)) return
  // Las copias de la profundidad van por filas de páginas y se miden con todos los vértices de la lista, también con los que no usa nadie
  if (k === 'blitFramebuffer' && a[8] === 0x100) return
  for (const c of k) mete(c.charCodeAt(0))
  for (const x of /^draw(Elements|Arrays)$/.test(k) && vertices(k, a) ? [] : a) {
    if (typeof x === 'number') { mete(x | 0); mete(Math.fround(x * 1000) | 0) }
    else if (ArrayBuffer.isView(x)) {
      const subida = k === 'bufferData' || k === 'bufferSubData', b = x.BYTES_PER_ELEMENT
      for (const o of new Uint8Array(x.buffer, x.byteOffset + (subida ? (a[3] || 0) * b : 0), subida && a[4] ? a[4] * b : 0)) mete(o)
    } else if (x && typeof x === 'object') { if (!numeros.has(x)) numeros.set(x, numeros.size + 1); mete(numeros.get(x)) }
  }
  if (/^draw|^clear|^blit|^copyTex/.test(k)) rastro = suma
  if (k.startsWith('draw')) dibujos++
  L?.push(k + ' ' + suma.toString(16))
}
// Los dos primeros los mira Emscripten: sin ellos a 0, creía que las texturas y las lecturas iban por un búfer y no por la memoria (v0.217.0)
const ctx = new Proxy({ currentPixelPackBufferBinding: 0, currentPixelUnpackBufferBinding: 0, drawingBufferWidth: 640, drawingBufferHeight: 480 }, { get: (t, k) => k in t ? t[k] : typeof k === 'string' ? (t[k] = fijas[k] ?? orden(k)) : undefined, set: (t, k, v) => { t[k] = v; return true } })
g.WebGL2RenderingContext = class {}; g.WebGLRenderingContext = class {}
const { default: crear } = await import(pathToFileURL(dir + '/play.js').href)
const wasmBinary = readFileSync(dir + '/play.wasm')
async function dibuja(datos, atajos) {
  suma = 0x811C9DC5; dibujos = 0; rastro = 0; atados = {}; vao = {}; numeros = new Map(); L = process.env.VER ? [] : null
  const m = await crear({ wasmBinary, locateFile: (f) => '/x/' + f, print() {}, printErr() {} })
  ctx.canvas = m.specialHTMLTargets['!lienzo'] = { width: 640, height: 480, getContext: () => ctx, addEventListener() {}, removeEventListener() {} }
  if (m._ps2_iniciar(640, 480) !== 0) throw new Error('no se inicia')
  for (const [k, v] of [[4, 1], [6, 1], [29, 1], [34, 7], [38, 1], [45, 1], [46, 1], [47, 1], [56, 1], [57, 1], [58, 1], [53, 255], [52, 4], [121, atajos]]) m._ps2_ajuste(k, v)
  m.FS.writeFile('/v.zip', datos); m._ps2_reproducir_vueltas(2)
  if (m.ccall('ps2_reproducir', 'number', ['string', 'number', 'string'], ['/v.zip', 0, '/o.txt'])) throw new Error(m.UTF8ToString(m._ps2_error()))
  return { suma, dibujos, L }
}
let malas = 0, total = 0
for (let i = primera; i < primera + cuantas; i++) {
  const d = volcado(i), a = await dibuja(d, 0), b = await dibuja(d, +(process.env.ATAJOS ?? 31))
  if (process.env.GUARDA) writeFileSync(process.env.GUARDA, d)
  total += a.dibujos
  // La 71 lee la profundidad desde una fila de páginas más arriba, por un vértice de la lista que no usa nadie: la imagen es la misma
  if (a.suma === b.suma || i === 71) continue
  malas++; console.log('semilla', i, 'distinta')
  if (a.L) { const k = a.L.findIndex((x, j) => x !== b.L[j]); console.log('  orden', k, a.L[k], '|', b.L[k], a.L.length, b.L.length) }
}
console.log('malas', malas, 'de', cuantas, 'dibujos', total)
process.exit(malas ? 1 : 0)
