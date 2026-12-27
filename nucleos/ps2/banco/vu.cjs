// Banco del traductor de la VU1 (v0.97.0), con Node o con jsc y desde la raíz del repositorio:
//   node nucleos/ps2/banco/vu.cjs <build> azar <semilla> <cuántos> [cuántos enseñar]
//     Microprogramas al azar, con Play! y con el traductor propio: registros, memoria, tuberías y envíos a la GS. El
//     que no coincide se reduce al mínimo y se escribe con sus palabras (dirección, instrucción de abajo y de arriba)
//   node nucleos/ps2/banco/vu.cjs <build> azar0 <semilla> <cuántos> [cuántos enseñar]
//     Lo mismo con la VU0, la del procesador principal (v0.148.0)
//   node nucleos/ps2/banco/vu.cjs <build> cortes
//     Las sumas que quitan los decimales, que la consola corta y Play! redondea (v0.138.0). Tiene que dar «BIEN»
//   node nucleos/ps2/banco/vu.cjs <build> <captura> [compara|mide|todo] [vueltas]
//     Los microprogramas grabados con «Capturar fotograma» (su fichero puchi_vu1), que son del juego del usuario y no
//     van al repositorio. La grabación no lleva TOP ni ITOP: se buscan la primera vez y se guardan junto a ella
const esNode = typeof process !== 'undefined' && process.versions && process.versions.node
const args = esNode ? process.argv.slice(2) : [...arguments]
const leer = esNode ? (f) => new Uint8Array(require('fs').readFileSync(f)) : (f) => readFile(f, 'binary')
const di = esNode ? console.log : print
const [dir, que, a = '1', b = '200', c = '3'] = args
if (esNode) globalThis.crearBanco = require(require('path').resolve(dir + '/banco.js'))
else load(dir + '/banco.js')
let callado = false
const abre = async () => {
  const M = await crearBanco({ wasmBinary: leer(dir + '/banco.wasm'), print: (t) => { if (!callado && !/Registered|import table/.test(t)) di(t) }, printErr: di })
  M.FS.writeFile('/p.iso', leer('tests/fixtures/prueba-ps2.iso'))
  M._b_crear(); M.ccall('b_disco', 'number', ['string'], ['/p.iso'])
  return M
}
;(async () => {
  let M = await abre()
  if (que === 'cortes') { M._vu_cortes(); return }
  if (que === 'azar' || que === 'azar0') {
    const malos = [], rotos = [], hechos = () => M._vu_hechos()
    let propios = 0
    callado = true
    for (let s = +a; s < +a + +b; s++) {
      // Play! no sabe traducir algunas combinaciones (módulo que no valida): se empieza con otro
      try { const antes = hechos(); if (M._vu_azar(s, 1, 0, que === 'azar' ? 1 : 0)) malos.push(s); if (hechos() > antes) propios++ } catch { rotos.push(s); M = await abre() }
    }
    callado = false
    di(`${b} programas, ${propios} hechos por el traductor propio, ${malos.length} distintos, ${rotos.length} que Play! no traduce`, malos.slice(0, 20).join(' '))
    for (const s of malos.slice(0, +c)) M._vu_azar(s, 1, 1, que === 'azar' ? 1 : 0)
    return
  }
  const d = leer(que), p = M._malloc(d.length), fTop = que + '.top'
  M.HEAPU8.set(d, p)
  const n = M._vu_carga(p, d.length)
  let tops = null
  try { tops = String.fromCharCode(...leer(fTop)) } catch { /* la primera vez */ }
  if (tops) tops.split(' ').forEach((v, i) => M._vu_top(i, +v))
  else {
    M._vu_tops()
    if (esNode) require('fs').writeFileSync(fTop, Array.from({ length: n }, (_, i) => M._vu_top(i, -1)).join(' '))
  }
  // VU_MAXIMO=30000: los programas se recortan como si no cupieran en el nivel rápido de Safari (v0.163.0)
  if (esNode && process.env.VU_MAXIMO) M._vu_maximo(+process.env.VU_MAXIMO)
  if (a !== 'mide') M._vu_compara(6)
  if (a !== 'compara') {
    const veces = +b || 40, base = M._vu_mide(2, 40), suyo = M._vu_mide(0, veces) - base, propio = M._vu_mide(1, veces) - base
    di(`  Play!, ${suyo.toFixed(2)} ms; propio, ${propio.toFixed(2)} ms; ${(suyo / propio).toFixed(2)} veces`)
  }
})().catch((e) => di('FALLO ' + e + '\n' + e.stack))
