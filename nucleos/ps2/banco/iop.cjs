// Compara el intérprete del IOP (nucleos/ps2/ee/IopInterprete.cpp) con el código de Play!, con bloques al azar.
//   node nucleos/ps2/banco/iop.cjs .nucleos/banco_ee [semilla] [bloques] [instrucciones por bloque]
//   node nucleos/ps2/banco/iop.cjs .nucleos/banco_ee [semilla] [programas] programas
const [dir, semilla = '1', n = '3000', largo = '24'] = process.argv.slice(2)
const leer = (f) => require('fs').readFileSync(f)
require(require('path').resolve(dir + '/banco.js'))({ wasmBinary: leer(dir + '/banco.wasm'), print: (t) => { if (!/Registered|import table/.test(t)) console.log(t) } }).then((M) => {
  M.FS.writeFile('/p.iso', leer('tests/fixtures/prueba-ps2.iso'))
  M._b_crear(); M.ccall('b_disco', 'number', ['string'], ['/p.iso'])
  try {
    // «programas»: los de varias funciones, con las regiones del traductor propio, y muchas que se calientan a la vez (v0.138.0)
    if (largo === 'programas') process.exit(M._b_iop_cola() + M._b_azar_iop_programas(+semilla, +n) ? 1 : 0)
    process.exit(M._b_azar_iop(+semilla, +n, +largo) ? 1 : 0)
  } catch (e) {
    const p = M._b_azar_iop_bloque() >> 2
    console.log(String(e).slice(0, 200), '\n', Array.from(M.HEAPU32.subarray(p + 1, p + 1 + M.HEAPU32[p]), (x) => x.toString(16).padStart(8, '0')).join(' '))
    process.exit(2)
  }
})
