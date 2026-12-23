// Programas al azar (EeAzar.inc): cada uno se ejecuta en el intérprete y traducido, y se comparan registros y memoria.
// Al primero que no coincide lo reduce y lo enseña. Desde la raíz del repositorio, con Node o con jsc:
//   node nucleos/ps2/banco/azar.cjs <build> <semilla> <cuántos> [cuántos enseñar] [ajustes, «20=1,21=1»]
const esNode = typeof process !== 'undefined' && process.versions && process.versions.node
const args = esNode ? process.argv.slice(2) : [...arguments]
const leer = esNode ? (f) => new Uint8Array(require('fs').readFileSync(f)) : (f) => readFile(f, 'binary')
const di = esNode ? console.log : print
const [dir, s = '1', n = '200', v = '3', aj = '20=1,21=1'] = args
if (esNode) globalThis.crearBanco = require(require('path').resolve(dir + '/banco.js'))
else load(dir + '/banco.js')
;(async () => {
  const M = await crearBanco({ wasmBinary: leer(dir + '/banco.wasm'), print: (t) => { if (!/Registered|import table/.test(t)) di(t) }, printErr: di })
  M._b_ajuste(27, 0)
  for (const p of aj.split(',').filter(Boolean)) { const [k, x] = p.split('='); M._b_ajuste(+k, +x) }
  M.FS.writeFile('/p.iso', leer('tests/fixtures/prueba-ps2.iso'))
  M._b_crear(); M.ccall('b_disco', 'number', ['string'], ['/p.iso'])
  M._b_fotograma()
  M._b_azar(+s, +n, +v)
  M._b_traductor()
})().catch((e) => di('FALLO ' + e + '\n' + e.stack))
