// Sigue ejecutando una captura de «Capturar fotograma» descomprimida (memoria y registros del EE y del IOP), para medir
// el traductor con el código de un juego y comparar el resultado (hash de la memoria) con el de Play!. Se lanza desde la
// raíz del repositorio, con Node o con jsc (el motor de Safari). Las capturas son de los juegos del usuario: nunca van
// al repositorio.
//   node nucleos/ps2/banco/captura.cjs <build> <carpeta de la captura> [fotogramas] [ajustes] [repeticiones]
//   ajustes: «20=0,5=1» Play! con sus lotes; «20=1,21=3,13=0,12=0» el traductor propio, igual que Play! bit a bit
const esNode = typeof process !== 'undefined' && process.versions && process.versions.node
const args = esNode ? process.argv.slice(2) : [...arguments]
const ahora = esNode ? () => performance.now() : () => preciseTime() * 1000
const leer = esNode ? (f) => new Uint8Array(require('fs').readFileSync(f)) : (f) => readFile(f, 'binary')
const di = esNode ? console.log : print
const [dir, cap, fot = '60', aj = '5=1', rep = '0'] = args
if (esNode) globalThis.crearBanco = require(require('path').resolve(dir + '/banco.js'))
else load(dir + '/banco.js')
;(async () => {
  const M = await crearBanco({ wasmBinary: leer(dir + '/banco.wasm'), print: (t) => { if (!/Registered|import table/.test(t)) di(t) }, printErr: di })
  globalThis.MM = M
  M._b_ajuste(27, 0)
  for (const p of aj.split(',').filter(Boolean)) { const [k, v] = p.split('='); M._b_ajuste(+k, +v) }
  M.FS.writeFile('/p.iso', leer('tests/fixtures/prueba-ps2.iso'))
  M._b_crear(); M.ccall('b_disco', 'number', ['string'], ['/p.iso'])
  M._b_fotograma()
  const datos = ['puchi_ee_ram', 'puchi_iop_ram', 'puchi_ee_estado', 'puchi_iop_estado'].map((f) => leer(cap + '/' + f))
  const micro = (() => { try { const d = leer(cap + '/puchi_vu1'); const v = new Uint32Array(d.buffer.slice(d.byteOffset, d.byteOffset + 16)); if (v[0] !== 0x50315556 || !v[2]) return null; const o = 16 + v[3] + 16384; return d.subarray(o, o + 16384) } catch { return null } })()
  let primera = true
  const restaurar = () => {
    M.HEAPU8.set(datos[0], M._b_ram()); M.HEAPU8.set(datos[1].subarray(0, M._b_iop_ram_tam()), M._b_iop_ram())
    M.HEAPU8.set(datos[2], M._b_ee()); M.HEAPU8.set(datos[3], M._b_iop())
    M.HEAPU32[(M._b_ee() + 8) >> 2] = 0; M.HEAPU32[(M._b_iop() + 8) >> 2] = 0
    if (primera) {
      M._b_vaciar()
      const u = (a) => M.HEAPU32[(M._b_ram() + a) >> 2]
      let mi = 0xC, md = 0
      const li = [], ld = []
      for (let i = 0; i < 64; i++) { const a = 0xA000 + i * 24; if (u(a) === 1) { mi |= 1 << u(a + 8); li.push(u(a + 8)) } }
      for (let i = 0; i < 64; i++) { const a = 0xC000 + i * 24; if (u(a) === 1) { md |= 1 << u(a + 8); ld.push(u(a + 8)) } }
      M._b_registro_hw(0x1000F010, mi)
      M._b_registro_hw(0x1000E010, md << 16)
      M._b_registro_hw(0x1000E000, 1)
      if (micro) for (let i = 0; i < 16384; i += 4) M._b_registro_hw(0x11008000 + i, micro[i] | micro[i + 1] << 8 | micro[i + 2] << 16 | micro[i + 3] << 24)
      primera = false
    }
  }
  const REP = +rep
  if (REP) {
    // Repite los primeros fotogramas de la captura: mide el código real del juego ya traducido
    const L = []
    let hash
    const Q = Math.max(1, Math.floor(REP / 4)), ver = /20=1/.test(aj)
    for (let r = 0; r < REP; r++) {
      if (ver && r === REP - Q) { M._b_traductor(); M._b_quien(0, 1) }
      restaurar()
      const p = M._b_partes(0), c = M._b_ciclos(), b = M._b_medida(0), v = M._b_vu1(0), vc = M._b_vu1(2)
      for (let i = 0; i < +fot; i++) if (M._b_fotograma()) return
      L.push([(M._b_partes(0) - p) / 1000, M._b_ciclos() - c, M._b_medida(0) - b, M._b_vu1(0) - v, M._b_vu1(2) - vc])
    }
    let x = 0; const H = M.HEAPU32, a = M._b_ram() >> 2
    for (let i = 0; i < 8388608; i++) x = (Math.imul(x, 31) + H[a + i]) | 0
    const m = L.slice(-Math.max(1, Math.floor(REP / 4))), med = (k) => m.map((v) => v[k]).sort((a, b) => a - b)[m.length >> 1]
    if (ver) { M._b_traductor(); M._b_quien(globalThis.TOP || 14, Q) }
    di(cap.split('/').pop().padEnd(6), 'ee', med(0).toFixed(2), 'ms', (med(1) / 1e6).toFixed(2), 'Mciclos', (med(0) * 1e6 / med(1)).toFixed(2), 'ns/ciclo; vu1', (m.reduce((a, v) => a + v[3], 0) / m.length).toFixed(1), 'ms', (med(4) / 1e6).toFixed(2), 'Mc; vueltas', med(2), 'primera', L[0][0].toFixed(0), 'ms; hash', (x >>> 0).toString(16))
    return
  }
  restaurar()
  const t0 = ahora(); let p0 = M._b_partes(0)
  for (let i = 0; i < +fot; i++) {
    if (M._b_fotograma()) return
    if (i % 20 === 19) { const p = M._b_partes(0); di('f', i + 1, 'pc', M.HEAPU32[M._b_ee() >> 2].toString(16), 'ee', ((p - p0) / 20000).toFixed(2), 'ms/f bloques', M._b_medida(0)); p0 = p }
  }
  M._b_muestras(12)
})().catch((e) => { di('FALLO ' + e + '\n' + e.stack); const M = globalThis.MM; if (!M) return; for (const [n, p] of [['iop', M._b_iop()], ['ee', M._b_ee()]]) { const h = M.HEAPU32.subarray(p >> 2, (p >> 2) + 140); di(n, 'npc', h[0].toString(16), 'dj', h[1].toString(16), 'exc', h[2].toString(16), Array.from(h.subarray(4, 4 + 128)).map((x) => x.toString(16)).join(' ')) } })
