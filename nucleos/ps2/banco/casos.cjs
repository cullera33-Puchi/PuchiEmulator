// Casos sueltos del EE, cada uno de un fallo que hubo (revisión de la v0.106.0), con Play! y con el traductor propio.
// Desde la raíz del repositorio, con el banco compilado:
//   node nucleos/ps2/banco/casos.cjs .nucleos/banco_ee [caso]
const fs = require('fs')
const path = require('path')
const [dir, solo] = process.argv.slice(2)
const crear = require(path.resolve(dir + '/banco.js'))
const binario = fs.readFileSync(dir + '/banco.wasm')

// ---- Ensamblador mínimo ----
const R = (op, rs, rt, rd, sa, f) => ((op << 26) | (rs << 21) | (rt << 16) | (rd << 11) | (sa << 6) | f) >>> 0
const I = (op, rs, rt, imm) => ((op << 26) | (rs << 21) | (rt << 16) | (imm & 0xffff)) >>> 0
const NOP = 0, SYSCALL = 12, SYNC = 15, EI = 0x42000038, DI = 0x42000039
const addiu = (t, s, i) => I(9, s, t, i), andi = (t, s, i) => I(12, s, t, i), lui = (t, i) => I(15, 0, t, i)
const li = (t, v) => [lui(t, v >>> 16), I(13, t, t, v & 0xffff)]
const lw = (t, i, s) => I(35, s, t, i), sw = (t, i, s) => I(43, s, t, i)
const jr = (s) => R(0, s, 0, 0, 0, 8), jal = (a) => ((3 << 26) | (a >>> 2)) >>> 0, j = (a) => ((2 << 26) | (a >>> 2)) >>> 0
const fpu = (f, d, s, t) => R(17, 16, t, s, d, f)
const beq = (s, t, e) => (rel) => I(4, s, t, rel(e)), bne = (s, t, e) => (rel) => I(5, s, t, rel(e))
// ['etiqueta:', instrucción, bne(4, 0, 'etiqueta'), ...]
const monta = (L) => {
  const out = [], et = {}
  for (const x of L.flat()) if (typeof x === 'string') et[x.slice(0, -1)] = out.length; else out.push(x)
  return out.map((x, i) => (typeof x === 'function' ? x((e) => et[e] - i - 1) : x))
}

const B = 0x200000 // el programa
async function consola(ajustes, nombre) {
  const salida = []
  const M = await crear({ wasmBinary: binario, print: (x) => salida.push(x), printErr: () => {} })
  M._b_ajuste(27, 0)
  for (const [k, v] of ajustes) M._b_ajuste(k, v)
  const iso = Buffer.from(fs.readFileSync('tests/fixtures/prueba-ps2.iso'))
  // Con el nombre de otro ejecutable, Play! le aplica lo que dice GameConfig.xml para ese juego
  if (nombre) for (let i = iso.indexOf('SLUS_000.01'); i >= 0; i = iso.indexOf('SLUS_000.01', i + 1)) iso.write(nombre, i, 'latin1')
  M.FS.writeFile('/p.iso', iso)
  M._b_crear()
  M.ccall('b_disco', 'number', ['string'], ['/p.iso'])
  M._b_fotograma()
  const S = M._b_ee() >> 2
  return {
    M, S,
    pon: (d, cod) => cod.forEach((w, i) => { M.HEAPU32[(M._b_ram() + d + i * 4) >> 2] = w }),
    lee: (d) => M.HEAPU32[(M._b_ram() + d) >> 2],
    g: (r) => M.HEAPU32[S + 4 + r * 4],
    f: (r) => M.HEAPU32[S + 176 + r],
    ponF: (r, v) => { M.HEAPU32[S + 176 + r] = v },
    salta: (d) => { M.HEAPU32[S] = d; M.HEAPU32[S + 1] = 1; M.HEAPU32[S + 2] = 0 },
    // Bloques que se han vuelto a preparar o a traducir
    quitadas: () => { salida.length = 0; M._b_traductor(); return +(salida.join(' ').match(/(\d+) bloques/)?.[1] ?? 0) + +(salida.join(' ').match(/(\d+) invalidadas/)?.[1] ?? 0) },
    cpu: (veces) => { for (let i = 0; i < veces; i++) M._b_cpu(4800) },
  }
}

const CASOS = {
  // GameConfig.xml pide sumas exactas en dos bloques de Kingdom Hearts II: el módulo no valía y el juego se paraba
  async 'suma exacta'(a) {
    const c = await consola(a, 'SLUS_210.05')
    c.pon(B, [j(0x1d8154), NOP])
    c.pon(0x1d8154, [fpu(0, 1, 2, 3), fpu(1, 4, 2, 3), 0x10000001, NOP, 0x1000ffff, NOP])
    c.M._b_vaciar()
    c.salta(B)
    c.ponF(2, 0x3f800000)
    c.ponF(3, 0x40000000)
    c.cpu(1)
    return c.f(1) === 0x40400000 && c.f(4) === 0xbf800000 ? '' : `1 + 2 = ${c.f(1).toString(16)}, 1 - 2 = ${c.f(4).toString(16)}`
  },
  // Esperar la vertical con un contador de tiempo: al reconocerse la espera, el procesador suelta su porción
  async 'espera del hardware'(a) {
    const c = await consola(a)
    c.pon(B, monta([li(4, 0x1000f000), addiu(8, 0, 0), lui(9, 0x7fff), 'otra:', lw(2, 0, 4), andi(2, 2, 0x8000), bne(2, 0, 'fuera'), NOP, addiu(8, 8, 1), bne(8, 9, 'otra'), NOP, 'fuera:', beq(0, 0, 'fuera'), addiu(8, 8, 1)]))
    c.M._b_vaciar()
    c.salta(B)
    c.cpu(3000)
    const antes = c.g(8)
    c.cpu(1000)
    const vueltas = (c.g(8) - antes) / 1000
    return vueltas <= 2 ? '' : `${vueltas} vueltas por porción`
  },
  // Las interrupciones abiertas solo un momento dentro de un bucle: se atienden al acabar el bloque del `ei`
  async 'ei y di'(a) {
    const c = await consola(a)
    const H = 0x201000, F = 0x202000
    c.pon(H, monta([li(8, F), lw(9, 0, 8), addiu(9, 9, 1), sw(9, 0, 8), jr(31), addiu(2, 0, 0)]))
    c.pon(B, monta([
      addiu(4, 0, 2), li(5, H), addiu(6, 0, 0), addiu(7, 0, 0), addiu(3, 0, 0x10), SYSCALL, // AddIntcHandler
      addiu(4, 0, 2), addiu(3, 0, 0x14), SYSCALL, // EnableIntc
      li(17, F), addiu(16, 0, 0), addiu(19, 0, 0), beq(0, 0, 'otra'), NOP,
      'otra:', EI, bne(16, 0, 'fuera'), NOP, DI, SYNC, Array(200).fill(NOP), lw(2, 0, 17), beq(2, 19, 'otra'), NOP,
      addiu(19, 2, 0), beq(0, 0, 'otra'), NOP, 'fuera:', beq(0, 0, 'fuera'), NOP]))
    c.pon(F, [0])
    c.M._b_vaciar()
    // Hasta que el programa del disco esté en marcha, con las interrupciones abiertas
    for (let k = 0; k < 200000; k++) {
      const pc = c.M.HEAPU32[c.S], estado = c.M.HEAPU32[c.S + 141 + 12]
      if (pc >= 0x100000 && pc < 0x200000 && !(estado & 2) && (estado & 0x10001) === 0x10001) break
      if (k % 64 === 63) c.M._b_fotograma(); else c.M._b_cpu(16)
    }
    c.salta(B)
    for (let i = 0; i < 9; i++) c.M._b_fotograma()
    return c.lee(F) >= 8 ? '' : `${c.lee(F)} interrupciones en 9 fotogramas`
  },
  async 'TLBR y TLBWI'(a) {
    const c = await consola(a)
    c.pon(B, [0x42000001, 0x42000002, 0x10000001, NOP, 0x1000ffff, NOP])
    c.M._b_vaciar()
    c.salta(B)
    c.cpu(1)
    return c.M.HEAPU32[c.S] >= B + 16 ? '' : `pc ${c.M.HEAPU32[c.S].toString(16)}`
  },
  // Una variable pegada al final de una función no tira su código al escribirse
  async 'variable pegada'(a) {
    const c = await consola(a)
    const FN = 0x200100
    c.pon(FN, [addiu(9, 9, 1), addiu(10, 10, 1), addiu(11, 11, 1), addiu(12, 12, 1), addiu(13, 13, 1), jr(31), NOP])
    c.pon(B, monta([li(4, FN + 28), addiu(8, 0, 0), 'otra:', addiu(16, 0, 100), 'dentro:', jal(FN), addiu(16, 16, -1), bne(16, 0, 'dentro'), NOP, addiu(8, 8, 1), sw(8, 0, 4), beq(0, 0, 'otra'), NOP]))
    c.M._b_vaciar()
    c.salta(B)
    c.cpu(1000)
    const quitadas = c.quitadas()
    return quitadas < 20 ? '' : `${quitadas} bloques preparados o regiones quitadas`
  },
  // Una espera de dos bloques deja de serlo si el juego reescribe el segundo
  async 'espera reescrita'(a) {
    const c = await consola(a)
    const F = 0x202000, N = 0x200100
    c.pon(N, monta(['otra:', lw(2, 0, 4), bne(2, 0, 'fuera'), NOP, Array(7).fill(NOP), beq(0, 0, 'otra'), NOP, 'fuera:', beq(0, 0, 'fuera'), NOP]))
    c.pon(F, [0, addiu(8, 8, 1)])
    c.pon(B, monta([li(5, F), li(6, N + 28), lw(7, 4, 5), sw(7, 0, 6), li(4, F), addiu(8, 0, 0), j(N), NOP]))
    c.M._b_vaciar()
    c.M.HEAPU32[c.S + 4 + 16] = F
    c.salta(N)
    c.cpu(300)
    c.salta(B)
    c.cpu(300)
    return c.g(8) / 300 > 300 ? '' : `${c.g(8) / 300} vueltas por porción`
  },
  // 8 / raíz(-4) = 4 y 0 / raíz(0) = el mayor número, interpretado y en una región
  async 'raíz inversa'(a) {
    const c = await consola(a)
    c.pon(B, monta([lui(9, 1), 'otra:', fpu(0x16, 1, 2, 3), fpu(0x16, 4, 5, 5), addiu(9, 9, -1), bne(9, 0, 'otra'), NOP, 'fuera:', beq(0, 0, 'fuera'), NOP]))
    c.M._b_vaciar()
    for (const veces of [1, 100]) {
      c.salta(B)
      c.ponF(1, 0)
      c.ponF(2, 0x41000000)
      c.ponF(3, 0xc0800000)
      c.ponF(5, 0)
      c.cpu(veces)
      if (c.f(1) !== 0x40800000 || c.f(4) !== 0x7f7fffff) return `8 / raíz(-4) = ${c.f(1).toString(16)}, 0 / raíz(0) = ${c.f(4).toString(16)}`
    }
    return ''
  },
}

;(async () => {
  let mal = 0
  for (const [nombre, caso] of Object.entries(CASOS)) {
    if (solo && solo !== nombre) continue
    for (const [quien, a] of [['Play!', [[20, 0]]], ['traductor', [[20, 1]]]]) {
      const r = await caso(a).catch((e) => `error: ${String(e).slice(0, 160)}`)
      if (r) mal++
      console.log(r ? 'MAL ' : 'bien', nombre, `(${quien})`, r)
    }
  }
  console.log(mal ? `MAL ${mal}` : 'BIEN')
  process.exit(mal ? 1 : 0)
})()
