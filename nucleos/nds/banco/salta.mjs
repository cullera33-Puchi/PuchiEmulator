// node salta.mjs <núcleo> <rom>: con y sin fotogramas saltados, la consola y las imágenes que se enseñan tienen que ser iguales
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
const [,, carpeta, rom, modo] = process.argv
if (!modo) {
  const r = [0, 2, 3].map((k) => spawnSync('node', [process.argv[1], carpeta, rom, String(k + 1)], { encoding: 'utf8' })).map((x) => x.stdout.trim().split('\n').pop() || x.stderr)
  const [a, ...b] = r.map((x) => JSON.parse(x))
  for (const x of b) { const malos = x.im.filter(([f, h]) => a.im.find((y) => y[0] === f)[1] !== h).map((y) => y[0]); console.log(rom.split('/').pop(), 'uno de cada', x.k, 'imagenes', x.im.length, 'distintas', malos.length, malos.slice(0, 5).join(','), 'memoria', x.ram === a.ram ? 'igual' : 'DISTINTA', 'estado', x.est === a.est ? 'igual' : 'distinto', 'sonido', x.son === a.son ? 'igual' : 'DISTINTO', 'saltados', x.sal) }
} else {
  const k = +modo - 1 || 1
  process.argv = [process.argv[0], process.argv[1], carpeta, rom, '0', '0', '1']
  const { m } = await import('./banco.mjs')
  const sha = (b) => crypto.createHash('sha1').update(b).digest('hex').slice(0, 12)
  const im = [], son = crypto.createHash('sha1')
  for (let f = 0; f < 240; f++) {
    const i = f % k, n = k
    m._pf_saltar((i < n - 1 ? 1 : 0) | (n > 1 && (i + 1) % n !== n - 1 ? 2 : 0))
    m._pf_fotograma()
    const na = m._pf_audio_muestras(); son.update(Buffer.from(m.HEAPU8.buffer, m._pf_audio(), na * 4))
    if (i === n - 1) im.push([f, sha(Buffer.from(m.HEAPU8.buffer, m._pf_video(), m._pf_video_ancho() * m._pf_video_alto() * 4))])
  }
  const t = m._pf_estado_tam(), p = m._malloc(t); m.HEAPU8.fill(0, p, p + t); m._pf_guardar_estado(p, t)
  console.log(JSON.stringify({ k, im, est: sha(Buffer.from(m.HEAPU8.buffer, p, t)), ram: sha(Buffer.from(m.HEAPU8.buffer, m._pf_memoria(2), 0x400000)), son: son.digest('hex').slice(0, 12), sal: m._puchi_medida(5) }))
}
