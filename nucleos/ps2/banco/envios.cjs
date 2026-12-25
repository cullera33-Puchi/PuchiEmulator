// Lo que un juego manda por DMA al dibujo, grabado y repetido sin el resto de la consola (envios.inc). Lo grabado es del juego:
// se queda en la carpeta temporal.
//   node envios.cjs graba <build> <estado> <salida.env> [calentar] [campos] [aprendido]
//   node envios.cjs suma <build> <fichero.env> [ajustes]            lo que deja: tiene que dar lo mismo con otro núcleo o ajuste
//   node|jsc envios.cjs mide <build> <fichero.env> [ajustes] [vueltas] [canal]   ms por campo de cada parte
const esNode = typeof process !== 'undefined' && process.versions && process.versions.node
const [modo, dir, ...resto] = esNode ? process.argv.slice(2) : [...arguments]
const di = esNode ? console.log : print
const leer = esNode ? (f) => new Uint8Array(require('fs').readFileSync(f)) : (f) => readFile(f, 'binary')
const ahora = esNode ? () => performance.now() : () => preciseTime() * 1000
const marca = (n) => { try { readFile('/marca' + n) } catch (e) {} }
if (esNode) globalThis.crearBanco = require(require('path').resolve(dir + '/banco.js'))
else load(dir + '/banco.js')
;(async () => {
  const M = await crearBanco({ wasmBinary: leer(dir + '/banco.wasm'), print: (t) => { if (!/Registered|import table/.test(t)) di(t) }, printErr: () => {} })
  M._b_ajuste(27, 0)
  const pon = (a) => { for (const p of (a || '').split(',')) if (p) { const [k, v] = p.split('='); M._b_ajuste(+k, +v) } }
  if (modo === 'graba') {
    const [estado, salida, calentar = 60, campos = 4, sab] = resto
    pon('20=1,28=1,33=1')
    if (sab) { const d = leer(sab), p = M._malloc(d.length); M.HEAPU8.set(d, p); M._b_aprende(p, d.length) }
    M.FS.writeFile('/p.iso', leer(__dirname + '/../../../tests/fixtures/prueba-ps2.iso'))
    M._b_crear(); M.ccall('b_disco', 'number', ['string'], ['/p.iso'])
    for (let i = 0; i < 3; i++) M._b_fotograma()
    M.FS.writeFile('/e.sta', leer(estado)); M.ccall('b_estado', 'number', ['string'], ['/e.sta'])
    for (let i = 0; i < +calentar; i++) M._b_fotograma()
    M._b_graba_envios(1)
    for (let i = 0; i < +campos; i++) { M._b_fotograma(); M._b_envio_campo() }
    M._b_graba_envios(0)
    const t = [0, 1, 2].map((k) => M._b_envios_tam(k, -1)), cab = Buffer.alloc(16)
    t.forEach((x, i) => cab.writeUInt32LE(x, i * 4)); cab.writeUInt32LE(+campos, 12)
    require('fs').writeFileSync(salida, Buffer.concat([cab, ...t.map((x, k) => { const p = M._b_envios(k); return Buffer.from(M.HEAPU8.slice(p, p + x)) })]))
    di(salida, t[0] / 28 / campos, 'envíos y', Math.round(t[1] / 1024 / campos), 'KB por campo;', [2, 4, 8, 15].map((c) => M._b_repite_envios(c, 1, 0)).join(' '), 'distintos')
    return
  }
  const [fichero, ajustes = '', vueltas = 200, canal = 0, pausa = 0.3] = resto
  M._b_crear(); pon(ajustes)
  const d = leer(fichero), cab = new Uint32Array(d.slice(0, 16).buffer)
  for (let k = 0, o = 16; k < 3; o += cab[k++]) { M._b_envios_tam(k, cab[k]); M.HEAPU8.set(d.subarray(o, o + cab[k]), M._b_envios(k)) }
  if (modo === 'suma') return di(fichero.replace(/.*\//, ''), [1, 2, 4, 8, 15].map((c) => (M._b_repite_envios(c, 1, 97) >>> 0).toString(16)).join(' '))
  //Las cuatro partes, varias veces: la mediana
  const campos = cab[3], res = []
  for (const c of +canal ? [+canal] : [2, 4, 8]) {
    //Dos tandas y dos pausas, para que el compilador acabe
    for (let k = 0; k < 2; k++) {
      for (let i = 0; i < Math.min(15, +vueltas); i++) M._b_repite_envios(c, 1, 0)
      if (typeof sleepSeconds === 'function') sleepSeconds(+pausa)
    }
    const t = []
    for (let i = 0; i < +vueltas / 10; i++) { const a = ahora(); M._b_repite_envios(c, 10 / campos, 0); t.push((ahora() - a) / (Math.floor(10 / campos) * campos)) }
    marca('A' + c); M._b_repite_envios(c, 1, 0); marca('B' + c)
    res.push({ 2: 'VIF1', 4: 'GIF', 8: 'XGKICK' }[c] + ' ' + t.sort((a, b) => a - b)[Math.floor(t.length / 2)].toFixed(3))
  }
  di(fichero.replace(/.*\//, ''), ajustes, res.join(' '), 'ms por campo')
})().catch((e) => { di('FALLO ' + e + '\n' + e.stack); if (esNode) process.exit(1) })
