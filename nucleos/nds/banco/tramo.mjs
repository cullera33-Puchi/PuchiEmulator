// node tramo.mjs <núcleo con PUCHI_DIAG> <rom> [fotogramas]: el primer tramo del ARM9 que acaba distinto con el traductor
import { spawnSync } from 'node:child_process'
const [,, carpeta, rom, fotogramas = '8', modo, desde, n] = process.argv
if (!modo) {
  const pide = (d, k) => ['0', '1'].map((x) => { const b = spawnSync('node', [process.argv[1], carpeta, rom, fotogramas, x, String(d), String(k)], { maxBuffer: 1 << 28 }).stdout; return new Uint32Array(b.buffer, b.byteOffset & ~3, b.length >> 2) })
  const POR = 100000
  for (let d = 0; d < 1e6; d += POR) {
    const [a, b] = pide(d, POR)
    let i = 0
    while (i < a.length && a[i] === b[i]) i++
    if (i === a.length) { if (!a[(POR - 1) * 20 + 17]) break; continue }
    const t = Math.floor(i / 20), h = (x) => x.toString(16).padStart(8, '0')
    for (const [n, k] of [['antes', t - 1], ['bien', t], ['mal', t]]) { const s = (n === 'mal' ? b : a).subarray(k * 20, k * 20 + 20); console.log(n.padEnd(6), 'tramo', d + k, 't', s[0], 'cpsr', h(s[1]), 'r0-r15', [...s.subarray(2, 18)].map(h).join(' ')) }
    // Los pasos del tramo: con el traductor hay menos, y cada uno tiene que coincidir con el del intérprete en ese instante
    const [x, y] = pide(d + t, 'pasos'), en = new Map()
    for (let i = 0; i < x.length && x[i]; i += 20) en.set(x[i] + ':' + x[i + 17], x.subarray(i + 1, i + 19).join())
    let ult = ''
    for (let i = 0; i < y.length && y[i]; i += 20) {
      const s = [...y.subarray(i + 1, i + 19)], e = en.get(y[i] + ':' + y[i + 17]), txt = `t ${y[i]} cpsr ${h(s[0])} ${s.slice(1).map(h).join(' ')}`
      if (e !== s.join()) { console.log('último bien  ', ult, '\nprimero mal  ', txt, '\nintérprete   ', e ? e.split(',').map((v) => h(+v)).join(' ') : 'no pasa por ahí'); break }
      ult = txt
    }
    process.exit(1)
  }
  console.log('todos iguales')
} else {
  process.argv = [process.argv[0], process.argv[1], carpeta, rom, '0', '0', '1']
  const { m } = await import('./banco.mjs')
  m._puchi_ajuste(0, +modo)
  for (const x of (process.env.AJUSTES ?? '').split(',').filter(Boolean)) m._puchi_ajuste(...x.split('=').map(Number))
  const p = n === 'pasos' ? m._puchi_pasos(+desde) : m._puchi_rastro(+desde, +n)
  for (let i = 0; i < +fotogramas; i++) m._pf_fotograma()
  const s = Buffer.from(m.HEAPU8.buffer, p, (n === 'pasos' ? 2000 : +n) * 80)
  let q = 0; while (q < s.length) q += (await import('node:fs')).writeSync(1, s, q)
}
