// node arm9.mjs <núcleo> <rom> [fotogramas] [cada]: con y sin el traductor del ARM9, la consola (el estado entero), la imagen y el
// sonido tienen que ser iguales en todos los fotogramas. AJUSTES=1=5,2=8 cambia los del traductor;
// ESTADOS=5 carga cada 5 fotogramas el estado de 3 antes; CAMBIA=4 quita y pone el traductor cada 4
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
const [,, carpeta, rom, fotogramas = '200', cada = '1', modo] = process.argv
if (!modo) {
  // El segundo guarda los estados del primero para decir dónde está la primera diferencia
  const r = ['0', '1'].map((x) => spawnSync('node', [process.argv[1], carpeta, rom, fotogramas, cada, x], { encoding: 'utf8', maxBuffer: 1 << 28 }))
  if (r.some((x) => x.status)) { console.log(r.map((x) => x.stdout.slice(-300) + x.stderr.slice(-1500)).join('\n')); process.exit(1) }
  const [a, b] = r.map((x) => JSON.parse(x.stdout.trim().split('\n').pop()))
  const malo = a.h.findIndex((x, i) => x !== b.h[i])
  console.log(rom.split('/').pop(), malo < 0 ? 'BIEN' : 'MAL en el fotograma ' + a.f[malo], b.medidas)
  if (malo >= 0) {
    const [p, q] = ['0', '1'].map((x) => { const s = spawnSync('node', [process.argv[1], carpeta, rom, String(a.f[malo] + 1), 'estado', x], { maxBuffer: 1 << 28 }); return s.stdout })
    let n = 0
    for (let i = 0; i + 3 < p.length && n < 24; i += 4) if (p.readUInt32LE(i) !== q.readUInt32LE(i)) { console.log('  ' + i.toString(16), p.readUInt32LE(i).toString(16), q.readUInt32LE(i).toString(16)); n++ }
    process.exit(1)
  }
} else {
  process.argv = [process.argv[0], process.argv[1], carpeta, rom, '0', '0', '1']
  const { m } = await import('./banco.mjs')
  m.puchiModuloMalo = (b) => import('node:fs').then((f) => f.writeFileSync('malo.wasm', b))
  m._puchi_ajuste(0, +modo)
  for (const x of (process.env.AJUSTES ?? '').split(',').filter(Boolean)) m._puchi_ajuste(...x.split('=').map(Number))
  const sha = (b) => crypto.createHash('sha1').update(b).digest('hex').slice(0, 10)
  const t = m._pf_estado_tam(), p = m._malloc(t)
  const estado = () => { m.HEAPU8.fill(0, p, p + t); m._pf_guardar_estado(p, t); return Buffer.from(m.HEAPU8.buffer, p, t) }
  const h = [], f = [], E = +process.env.ESTADOS || 0, C = +process.env.CAMBIA || 0, e = E ? m._malloc(t) : 0
  for (let i = 0; i < +fotogramas; i++) {
    if (C && +modo && i % C === 0) m._puchi_ajuste(0, (i / C) % 2)
    m._pf_fotograma()
    if (E && i % E === E - 4) m._pf_guardar_estado(e, t)
    if (E && i % E === E - 1 && i >= E) m._pf_cargar_estado(e, t)
    if (cada === 'estado' || i % +cada) continue
    const c = crypto.createHash('sha1').update(estado()).update(Buffer.from(m.HEAPU8.buffer, m._pf_audio(), m._pf_audio_muestras() * 4))
    c.update(Buffer.from(m.HEAPU8.buffer, m._pf_video(), m._pf_video_ancho() * m._pf_video_alto() * 4))
    h.push(c.digest('hex').slice(0, 10)); f.push(i)
  }
  if (cada === 'estado') process.stdout.write(estado())
  else {
    const x = (i) => m._puchi_medida(i + 8)
    const g = m._puchi_medida(7)
    console.log(JSON.stringify({ h, f, medidas: `traducido ${(100 * x(6) / g).toFixed(1)} %, interpretadas/fotograma ${Math.round(m._puchi_medida(0) / +fotogramas)}, entradas/f ${Math.round(x(5) / +fotogramas)} y ${Math.round(x(12) / +fotogramas)} a medias (${(100 * x(13) / g).toFixed(1)} %), accesos lentos/f ${Math.round(x(7) / +fotogramas)} pasos ${x(11)}, regiones ${x(0)}/${x(1)} instr ${x(2)} ${x(3).toFixed(0)} KB ${x(4).toFixed(0)} ms, invalidadas ${x(8)} vaciados ${x(9)} rechazados ${x(10)}` }))
  }
}
