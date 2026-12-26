// node|jsc: banco.mjs -- <carpeta del núcleo> <rom.nds> <fotogramas de calor> <fotogramas medidos> [repeticiones]
const esNode = typeof process !== 'undefined' && !!process.versions?.node
const g = globalThis
const args = esNode ? process.argv.slice(2) : [...g.arguments]
const [carpeta, rom, calor = '300', medir = '300', veces = '3'] = args
let leer
if (esNode) { const fs = await import('node:fs'); leer = (f) => new Uint8Array(fs.readFileSync(f)) }
else leer = (f) => new Uint8Array(readFile(f, 'binary'))
const di = esNode ? console.log : print
g.window = g.self = g
g.location ??= { href: 'http://x/', pathname: '/' }
g.document ??= { currentScript: null, addEventListener() {}, querySelector: () => null, getElementById: () => null }
g.addEventListener ??= () => {}
g.performance ??= { now: () => preciseTime() * 1000 }
g.setTimeout ??= (f) => f(); g.clearTimeout ??= () => {}
g.console ??= { log() {}, warn() {}, error() {} }
g.URL ??= class { constructor(a) { this.href = a } }
g.crypto ??= { getRandomValues: (a) => a }
if (typeof TextDecoder === 'undefined') g.TextDecoder = class { decode(b) { let s = ''; for (const c of b ?? []) s += String.fromCharCode(c); return s } }
const ahora = esNode ? () => performance.now() : () => preciseTime() * 1000
const wasm = leer(carpeta + '/melonds.wasm')
const crear = (await import(carpeta + '/melonds.js')).default
export const m = await crear({
  print(t) { if (esNode && process.env.VER) di(t) }, printErr(t) { if (esNode && process.env.VER) di(t) }, locateFile: (r) => carpeta + '/' + r,
  instantiateWasm(imp, ok) { const mod = new WebAssembly.Module(wasm); ok(new WebAssembly.Instance(mod, imp), mod); return {} },
})
const cad = (s) => m.stringToNewUTF8(s)
for (const [k, v] of Object.entries({
  melonds_console_mode: 'DS', melonds_boot_directly: 'enabled', melonds_threaded_renderer: 'disabled', melonds_touch_mode: 'Touch',
  melonds_screen_layout: 'Top/Bottom', melonds_screen_gap: '0', melonds_audio_interpolation: 'Cubic', melonds_audio_bitrate: '16-bit', melonds_language: 'Spanish',
})) m._pf_opcion(cad(k), cad(v))
try { m.FS.mkdir('/sistema') } catch {}
m._pf_iniciar()
const r = leer(rom), p = m._malloc(r.length)
m.HEAPU8.set(r, p)
if (!m._pf_cargar(p, r.length, cad('nds'))) throw new Error('no carga')
export const u32 = (dir) => m.HEAPU32[(m._pf_memoria(2) + (dir & 0x3fffff)) >> 2] // RAM principal, si el núcleo la da
for (let i = 0; i < +calor; i++) m._pf_fotograma()
const t = []
for (let v = 0; v < +veces; v++) { const a = ahora(); for (let i = 0; i < +medir; i++) m._pf_fotograma(); t.push((ahora() - a) / +medir) }
if (+medir) di(rom.split('/').pop(), esNode ? 'node' : 'jsc', 'ms/fotograma', t.map((x) => x.toFixed(3)).join(' '), 'mejor', Math.min(...t).toFixed(3))
if (esNode && process.env.CUENTAS) { const b = +process.env.CUENTAS; const base = m._pf_memoria(2); if (base) di('contadores', [...m.HEAPU32.subarray((base + (b & 0x3fffff)) >> 2, ((base + (b & 0x3fffff)) >> 2) + 16)].join(' ')) }
if (esNode && process.env.IMAGEN) {
  const w = m._pf_video_ancho(), h = m._pf_video_alto(), q = m._pf_video(); const o = Buffer.alloc(w * h * 3)
  for (let i = 0; i < w * h; i++) for (let c = 0; c < 3; c++) o[i * 3 + c] = m.HEAPU8[q + i * 4 + c]
  ;(await import('node:fs')).writeFileSync(process.env.IMAGEN, Buffer.concat([Buffer.from(`P6 ${w} ${h} 255\n`), o]))
}
