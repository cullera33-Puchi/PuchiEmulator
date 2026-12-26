// node|jsc ahorro.mjs -- <núcleo> <rom>: ms por fotograma dibujándolos todos y uno de cada dos (v0.157.0)
const { m } = await import('./banco.mjs')
const ahora = typeof preciseTime === 'function' ? () => preciseTime() * 1000 : () => performance.now()
const mide = (k) => {
  let mejor = Infinity
  for (let v = 0; v < 4; v++) {
    const a = ahora()
    for (let f = 0; f < 200; f++) {
      m._pf_saltar(k === 1 ? 0 : f & 1 ? 2 : 1)
      m._pf_fotograma()
    }
    mejor = Math.min(mejor, (ahora() - a) / 200)
  }
  return mejor.toFixed(2)
}
;(typeof print === 'function' ? print : console.log)('todos', mide(1), 'uno de cada dos', mide(2))
