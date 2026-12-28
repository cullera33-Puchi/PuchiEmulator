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
// La VU0: VCALLMS, CFC2 y CTC2, y sus microprogramas, por parejas [abajo, arriba]
const vcallms = (d) => (0x4a000038 | ((d >>> 3) << 6)) >>> 0, cfc2 = (t, d) => R(18, 2, t, d, 0, 0), ctc2 = (t, d) => R(18, 6, t, d, 0, 0)
const VNOP = 0x8000033c, VARRIBA = 0x2ff, VFIN = 0x400002ff
const isumau = (t, s, i) => ((8 << 25) | (t << 16) | (s << 11) | ((i & 0x7800) << 10) | (i & 0x7ff)) >>> 0, irestau = (t, s, i) => ((9 << 25) | (t << 16) | (s << 11) | ((i & 0x7800) << 10) | (i & 0x7ff)) >>> 0
const ibne = (t, s, i) => ((0x29 << 25) | (t << 16) | (s << 11) | (i & 0x7ff)) >>> 0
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
    // Cuántas veces se ha entrado en una región desde la última vez
    entradas: () => { salida.length = 0; M._b_traductor(); return +(salida.join(' ').match(/regiones (\d+), Play/)?.[1] ?? 0) },
    // Instrucciones hechas en código traducido, y si el caso las necesita
    traducidas: () => { salida.length = 0; M._b_traductor(); return +(salida.join(' ').match(/interpretadas, (\d+) en regiones/)?.[1] ?? 0) },
    // Un microprograma de la VU0, escrito como lo haría el juego
    micro: (d, parejas) => parejas.flat().forEach((w, i) => M._b_registro_hw(0x11000000 + d + i * 4, w | 0)),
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
  // Un microprograma de la VU0 dentro de una función: se hace y se sigue, sin deshacer las llamadas (v0.112.0)
  async 'microprograma'(a) {
    const c = await consola(a), F = 0x200100, G = 0x200140
    c.micro(0, [[isumau(1, 1, 1), VFIN], [VNOP, VARRIBA]])
    c.pon(G, [vcallms(0), cfc2(2, 1), jr(31), NOP])
    c.pon(F, [addiu(29, 29, -16), sw(31, 0, 29), jal(G), NOP, addiu(17, 2, 0), lw(31, 0, 29), jr(31), addiu(29, 29, 16)])
    c.pon(B, monta([li(29, 0x21f000), ctc2(0, 1), addiu(16, 0, 0), lui(18, 0x7fff), 'otra:', jal(F), addiu(16, 16, 1), andi(19, 16, 0xffff), bne(19, 17, 'mal'), NOP, bne(16, 18, 'otra'), NOP, 'mal:', beq(0, 0, 'mal'), NOP]))
    c.M._b_vaciar()
    c.salta(B)
    c.cpu(2000)
    const antes = c.g(16)
    c.entradas()
    c.cpu(2000)
    const vueltas = c.g(16) - antes, entradas = c.entradas()
    if (vueltas < 1000 || ((c.g(16) - c.g(17) + 1) & 0xffff) > 2) return `${c.g(16)} vueltas y ${c.g(17)} microprogramas`
    return a[0][1] && entradas > vueltas / 4 ? `${entradas} entradas para ${vueltas} vueltas` : ''
  },
  // Uno que no cabe en una porción (más de 500.000 ciclos): el EE espera a que acabe
  async 'microprograma largo'(a) {
    const c = await consola(a)
    c.micro(0, [[isumau(2, 0, 4), VARRIBA], [isumau(3, 0, 26000), VARRIBA], [irestau(3, 3, 1), VARRIBA], [VNOP, VARRIBA], [ibne(3, 0, -3), VARRIBA], [VNOP, VARRIBA], [irestau(2, 2, 1), VARRIBA], [VNOP, VARRIBA], [ibne(2, 0, -8), VARRIBA], [VNOP, VARRIBA], [isumau(1, 1, 1), VFIN], [VNOP, VARRIBA]])
    c.pon(B, monta([ctc2(0, 1), addiu(16, 0, 0), addiu(17, 0, 300), 'otra:', vcallms(4096 - 16), vcallms(0), cfc2(2, 1), addiu(16, 16, 1), bne(16, 2, 'mal'), sw(16, 0x100, 4), bne(16, 17, 'otra'), NOP, 'fin:', beq(0, 0, 'fin'), NOP, 'mal:', addiu(5, 0, 1), sw(5, 0x104, 4), beq(0, 0, 'mal'), NOP]))
    c.micro(4096 - 16, [[VNOP, VFIN], [VNOP, VARRIBA]])
    c.pon(0x210100, [0, 0])
    c.M._b_vaciar()
    c.M.HEAPU32[c.S + 4 + 16] = 0x210000
    c.salta(B)
    for (let i = 0; i < 12; i++) c.M._b_fotograma()
    const n = c.lee(0x210100)
    return n === 300 && !c.lee(0x210104) ? '' : `${n} veces, aviso ${c.lee(0x210104)}`
  },
  // Dos bucles, uno dentro de otro, con un puntero copiado con addu y cero que vuelve al de fuera con 64 bits: lo que
  // el de dentro da por sabido de sus bases tiene que valer en la última pasada (v0.119.0)
  async 'puntero copiado'(a) {
    const c = await consola(a), D = 0x400000, N = D + 0x100
    const F = 0x200100
    c.pon(D, [0, 0, N, 0, D, 0, D, 0])
    c.pon(N, [0, 7, 0, 0])
    const addu = (d, s, t) => R(0, s, t, d, 0, 0x21), ld = (t, i, s) => I(55, s, t, i)
    c.pon(F, monta([lw(4, 24, 20), beq(0, 0, 'fuera'), addiu(13, 0, 4),
      'fuera:', sw(9, 0, 4), addu(5, 4, 0), sw(9, 12, 4), lw(4, 8, 4), sw(10, 0, 4), sw(10, 12, 4), addiu(12, 0, 3),
      'dentro:', sw(11, 0, 5), lw(6, 4, 4), addiu(12, 12, -1), bne(12, 0, 'dentro'), NOP,
      addiu(7, 0, 7), bne(6, 7, 'mal'), lw(8, 0, 4), bne(8, 10, 'mal'), lw(8, 0, 5), bne(8, 11, 'mal'), addiu(16, 16, 1), addiu(13, 13, -1), ld(4, 16, 20), bne(13, 0, 'fuera'), NOP, jr(31), NOP,
      'mal:', addiu(17, 0, 1), beq(0, 0, 'mal'), NOP]))
    c.pon(B, monta([li(20, D), addiu(16, 0, 0), addiu(17, 0, 0), addiu(9, 0, 0x111), addiu(10, 0, 0x222), addiu(11, 0, 0x333), 'otra:', jal(F), NOP, beq(0, 0, 'otra'), NOP]))
    c.M._b_vaciar()
    c.salta(B)
    c.cpu(3000)
    return c.g(17) || c.g(16) < 1000 ? `${c.g(16)} vueltas, aviso ${c.g(17)}: ${c.lee(D).toString(16)} y ${c.lee(N).toString(16)}` : ''
  },
  // El juego cambia una función por otra y la vuelve a poner, como al cargar otra parte: lo traducido de cada una vuelve, y
  // con una sola instrucción distinta, no (v0.133.0)
  async 'código que vuelve'(a) {
    const c = await consola(a)
    const FN = 0x202000
    const cuerpo = (n) => [addiu(8, 8, n), addiu(9, 9, 1), addiu(10, 9, 2), addiu(11, 9, 3), addiu(12, 9, 4), addiu(13, 9, 5), addiu(14, 9, 6), addiu(15, 9, 7), addiu(24, 9, 8), addiu(25, 9, 9), jr(31), NOP]
    c.pon(B, monta([addiu(8, 0, 0), addiu(9, 0, 0), 'otra:', jal(FN), NOP, beq(0, 0, 'otra'), NOP]))
    c.pon(FN, cuerpo(1))
    c.M._b_vaciar()
    c.salta(B)
    c.cpu(2000)
    const antes = c.M._b_tr(19)
    for (const n of [2, 1, 3, 2, 1, 3, 1]) {
      c.pon(FN, cuerpo(n))
      c.M._b_limpia(FN, FN + 0x100)
      c.salta(B)
      c.cpu(2000)
      if (!c.g(9) || c.g(8) !== c.g(9) * n) return `con ${n}: ${c.g(8)} en ${c.g(9)} vueltas`
    }
    const vueltas = c.M._b_tr(19) - antes
    return a.some(([k, v]) => k === 20 && v) && vueltas < 4 ? `solo ${vueltas} han vuelto` : ''
  },
  // Llamadas al sistema que siguen en el mismo hilo y otras que cambian a otro: cada señal despierta al de más prioridad
  async 'dos hilos'(a) {
    const c = await consola(a), D = 0x210000, H = 0x201000, SEM = D + 0x40, HILO = D + 0x60, PILA = 0x220000
    const llama = (n) => [addiu(3, 0, n), SYSCALL]
    const SENAL = 0x200200, ESPERA = 0x200220, QUIEN = 0x200240
    c.pon(SENAL, [llama(0x42), jr(31), NOP].flat())
    c.pon(ESPERA, [llama(0x44), jr(31), NOP].flat())
    c.pon(QUIEN, [llama(0x2f), jr(31), NOP].flat())
    c.pon(SEM, [0, 0x7fff, 0, 0, 0, 0])
    c.pon(HILO, [0, H, PILA, 0x1000, 0, 1, 1, 0, 0])
    c.pon(D, [0, 0, 0, 0, 99])
    for (let i = 0; i < 10; i++) c.M._b_fotograma()
    c.pon(H, monta([li(20, D), addiu(18, 0, 0), 'otra:', lw(4, 0, 20), jal(ESPERA), NOP, addiu(18, 18, 1), sw(18, 4, 20), beq(0, 0, 'otra'), NOP]))
    c.pon(B, monta([li(9, 0x10001), R(16, 4, 9, 12, 0, 0), EI, NOP, addiu(4, 0, 0), li(5, 0x230000), addiu(6, 0, 0x1000), li(7, D + 0x80), addiu(8, 0, 0), llama(0x3c), addiu(29, 2, 0), addiu(4, 0, 1), addiu(5, 0, 10), llama(0x29), li(20, D), addiu(4, 20, 0x40), llama(0x40), sw(2, 0, 20), addiu(4, 20, 0x60), llama(0x20), addiu(4, 2, 0), addiu(5, 0, 0), llama(0x22), sw(2, 16, 20), addiu(18, 0, 0), jal(QUIEN), NOP, addiu(19, 2, 0),
      'otra:', lw(4, 0, 20), jal(SENAL), NOP, addiu(18, 18, 1), sw(18, 8, 20), jal(QUIEN), NOP, beq(2, 19, 'otra'), NOP, addiu(5, 0, 1), sw(5, 12, 20), 'mal:', beq(0, 0, 'mal'), NOP]))
    c.M._b_vaciar()
    c.salta(B)
    for (let i = 0; i < 6; i++) c.M._b_fotograma()
    const [otro, este, mal] = [c.lee(D + 4), c.lee(D + 8), c.lee(D + 12)]
    return este > 1000 && Math.abs(otro - este) < 2 && !mal ? '' : `${este} señales, ${otro} despertares, aviso ${mal}`
  },
  // Un acceso que siempre ha ido a la RAM y, con la región ya traducida, va a la memoria rápida, a una página con código o
  // al hardware: la región sale y el intérprete lo hace (v0.135.0). En la primera instrucción de una función, en el hueco
  // de un salto, en el de un bucle y sin alinear, cruzando de una página a otra
  async 'accesos que cambian de sitio'(a) {
    const c = await consola([...a, [36, 1]]), D = 0x210000, U = 0x212ff0, FN = 0x202000
    const sitios = [D + 0x100, 0x70000100, B + 0x800, 0x10008010]
    const srl = (d, t, n) => R(0, 0, t, d, n, 2), sll = (d, t, n) => R(0, 0, t, d, n, 0), addu = (d, s, t) => R(0, s, t, d, 0, 33), or = (d, s, t) => R(0, s, t, d, 0, 37)
    const lbu = (t, i, s) => I(36, s, t, i), lwl = (t, i, s) => I(34, s, t, i), lwr = (t, i, s) => I(38, s, t, i)
    c.pon(D, sitios)
    c.pon(D + 0x100, [0])
    c.pon(B + 0x800, [0])
    for (let i = 0; i < 32; i++) c.pon(U - 16 + i * 4, [Math.imul(i + 1, 0x9e3779b1) >>> 0])
    c.pon(FN, [lw(2, 0, 4), addiu(2, 2, 16), sw(2, 0, 4), addiu(9, 0, 0), addiu(18, 18, 1), jr(31), lw(3, 0, 4)])
    c.pon(B, monta([li(20, D), li(21, U), addiu(16, 0, 0), addiu(17, 0, 0), addiu(18, 0, 0), li(9, 0x70000000), sw(0, 0x100, 9), li(9, 0x10008000), sw(0, 0x10, 9),
      'otra:', srl(8, 16, 10), andi(8, 8, 3), sll(8, 8, 2), addu(8, 8, 20), lw(4, 0, 8), jal(FN), addiu(16, 16, 1), bne(2, 3, 'mal'), NOP,
      // dos veces más, con la escritura en el hueco del bucle
      addiu(7, 0, 2), 'vez:', lw(5, 0, 4), addiu(5, 5, 16), addiu(7, 7, -1), bne(7, 0, 'vez'), sw(5, 0, 4),
      // y una palabra sin alinear, de dos formas
      andi(8, 16, 31), addu(8, 8, 21), lwr(10, 0, 8), lwl(10, 3, 8), lbu(11, 0, 8), lbu(12, 1, 8), lbu(13, 2, 8), lbu(14, 3, 8), sll(12, 12, 8), sll(13, 13, 16), sll(14, 14, 24), or(11, 11, 12), or(11, 11, 13), or(11, 11, 14), beq(10, 11, 'otra'), NOP,
      'mal:', addiu(17, 0, 1), beq(0, 0, 'mal'), NOP]))
    c.M._b_vaciar()
    c.salta(B)
    c.cpu(1500)
    const vueltas = c.g(16)
    // Lo que ha sumado cada sitio de la RAM: tres veces 16 por vuelta, por turnos de 1.024
    const veces = [0, 0, 0, 0]
    for (let i = 0; i < vueltas; i++) veces[(i >> 10) & 3]++
    const casi = (x, k) => Math.abs(x - veces[k] * 48) <= 48
    const fallos = c.M._b_tr(24), rehechas = c.M._b_tr(25)
    if (c.g(17) || vueltas < 9000 || !casi(c.lee(sitios[0]), 0) || !casi(c.lee(sitios[2]), 2) || Math.abs(c.g(18) - vueltas) > 1) return `${vueltas} vueltas, aviso ${c.g(17)}, ${c.g(18)} llamadas, ${c.lee(sitios[0])} y ${c.lee(sitios[2])} con ${veces}; ${fallos} salidas, ${rehechas} rehechas`
    if (process.env.VER) console.log(`  ${vueltas} vueltas, ${fallos} salidas, ${rehechas} rehechas`)
    return a.some(([k, v]) => k === 20 && v) && (!fallos || !rehechas || fallos > 2000) ? `${fallos} salidas y ${rehechas} rehechas en ${vueltas} vueltas` : ''
  },
  // Copias y rellenos elemento a elemento, que el traductor hace 16 bytes de golpe (v0.136.0): el memcpy byte a byte de Los
  // Simpson: Hit & Run, el mismo pisándose a sí mismo, hacia atrás y dos rellenos, por varias páginas y una de ellas con código
  async copias(a) {
    const c = await consola(a)
    const lbu = (t, i, s) => I(36, s, t, i), sb = (t, i, s) => I(40, s, t, i), sq = (t, i, s) => I(31, s, t, i)
    const D = 0x400000, F = 0x502800, E = 0x500003, G = 0x520000, N = 9001
    c.pon(F, [addiu(18, 18, 1), jr(31), NOP]) // la copia pasa por su página, sin tocarla
    const bucle = (n, nombre) => [li(6, n), addiu(6, 6, -1), addiu(7, 0, -1), nombre + ':', lbu(2, 0, 5), addiu(6, 6, -1), addiu(5, 5, 1), sb(2, 0, 4), NOP, bne(6, 7, nombre), addiu(4, 4, 1)].flat()
    c.pon(B, monta([addiu(16, 0, 0), addiu(18, 0, 0),
      'otra:', li(4, E), li(5, D + 5), bucle(N, 'a'),
      li(4, F + 0x40), li(5, D), bucle(N, 'b'),
      // Pisándose: el primer byte se repite hasta el final
      li(4, G + 1), li(5, G), bucle(500, 'c'),
      // Hacia atrás
      li(4, G + 0x1000 + 999), li(5, D + 999), addiu(6, 0, 1000), 'd:', addiu(6, 6, -1), lbu(2, 0, 5), sb(2, 0, 4), addiu(5, 5, -1), I(7, 6, 0, 0xfffb), addiu(4, 4, -1),
      // Dos rellenos: de cuatro en cuatro y de 16 en 16
      li(4, G + 0x2004), li(8, 0x01020304), addiu(6, 0, 700), 'e:', sw(8, 0, 4), addiu(6, 6, -1), bne(6, 0, 'e'), addiu(4, 4, 4),
      li(4, G + 0x3000), li(9, G + 0x5000), 'f:', sq(8, 0, 4), addiu(4, 4, 16), bne(4, 9, 'f'), NOP,
      jal(F), NOP, addiu(16, 16, 1), beq(0, 0, 'otra'), NOP]))
    const M = c.M, ram = M._b_ram()
    for (let i = 0; i < 0x4000; i++) M.HEAPU8[ram + D + i] = (i * 7 + (i >> 8)) & 255
    M.HEAPU8[ram + G] = 0x5a
    M._b_vaciar()
    c.salta(B)
    const antes = process.hrtime.bigint()
    for (let k = 0; k < 40; k++) {
      c.cpu(500)
      // Se estropea algo de lo copiado: la vuelta siguiente lo vuelve a poner
      M.HEAPU8[ram + E + 1000 + k * 100] ^= 255
      if (k === 20) c.g(16)
    }
    c.cpu(1500)
    const ms = Number(process.hrtime.bigint() - antes) / 1e6
    if (process.env.VER) console.log(`  ${c.g(16)} vueltas en ${ms.toFixed(0)} ms`)
    const m = M.HEAPU8, malos = []
    const mira = (nombre, d, n, f) => { for (let i = 0; i < n; i++) if (m[ram + d + i] !== f(i)) { malos.push(`${nombre} en ${i}: ${m[ram + d + i]} y no ${f(i)}`); return } }
    mira('copia', E, N, (i) => m[ram + D + 5 + i])
    mira('copia junto a código', F + 0x40, N, (i) => m[ram + D + i])
    mira('copia pisada', G, 501, () => 0x5a)
    mira('hacia atrás', G + 0x1000, 1000, (i) => m[ram + D + i])
    mira('relleno', G + 0x2004, 2800, (i) => 4 - (i & 3))
    mira('fuera del relleno', G + 0x2004 + 2800, 16, () => 0)
    mira('relleno de 16', G + 0x3000, 0x2000, (i) => (i & 15) < 4 ? 4 - (i & 3) : (i & 15) < 8 ? 0 : m[c.S * 4 + (4 + 8 * 4 + 2) * 4 + (i & 7)])
    if (c.g(16) < 20 || Math.abs(c.g(18) - c.g(16)) > 1) malos.push(`${c.g(16)} vueltas y ${c.g(18)} llamadas`)
    return malos.join('; ')
  },
  // Llamadas de una función a otra de su mismo módulo, sin pasar por la tabla, y por registro a la que ha ido siempre
  // (v0.136.0): el juego reescribe una de las llamadas mientras quien la llama sigue igual, cambia el destino de la otra y
  // hay una recursiva
  async 'llamadas directas'(a) {
    const c = await consola(a), F = 0x210000, G = 0x211000, H = 0x212000, K = 0x213000, R1 = 0x214000, T = 0x300000, N = 60000
    const jalr = (s) => R(0, s, 0, 31, 0, 9), relleno = (r) => Array(60).fill(addiu(r, r, 1)), addu = (d, s, t) => R(0, s, t, d, 0, 0x21)
    c.pon(F, [...relleno(9), addiu(18, 18, 1), jr(31), NOP])
    c.pon(G, [...relleno(10), addiu(19, 19, 1), jr(31), NOP])
    c.pon(H, [...relleno(11), addiu(19, 19, 7), jr(31), NOP])
    c.pon(K, [addiu(19, 19, 100), jr(31), addiu(12, 12, 1)]) // corta: va en línea
    // Recursiva: r4 vueltas
    c.pon(R1, monta([addiu(29, 29, -16), sw(31, 0, 29), relleno(13), addiu(20, 20, 1), addiu(4, 4, -1), I(6, 4, 0, 3), NOP, jal(R1), NOP, lw(31, 0, 29), jr(31), addiu(29, 29, 16)]))
    c.pon(T, [G, H, G, K, K, G, H, K])
    c.pon(B, monta([li(29, 0x380000), li(17, N), li(23, T), addiu(16, 0, 0), addiu(18, 0, 0), addiu(19, 0, 0), addiu(20, 0, 0), addiu(21, 0, 0), addiu(22, 1, 0), li(22, G), addiu(24, 0, 1),
      'otra:', jal(F), NOP, addu(21, 21, 24), jalr(22), NOP, addiu(4, 0, 3), jal(R1), NOP,
      addiu(16, 16, 1), andi(2, 16, 4095), bne(2, 0, 'sigue'), NOP,
      // Cada 4.096 vueltas: F suma otra cosa y la llamada por registro va a otra función
      R(0, 0, 16, 2, 12, 2), andi(24, 2, 7), addiu(24, 24, 1), lui(3, 0x2652), addu(3, 3, 24), li(5, F + 240), sw(3, 0, 5),
      andi(2, 2, 7), R(0, 0, 2, 2, 2, 0), addu(2, 2, 23), lw(22, 0, 2),
      'sigue:', bne(16, 17, 'otra'), NOP, 'fin:', beq(0, 0, 'fin'), NOP]))
    c.M._b_vaciar()
    c.M._b_cuenta_llamadas?.(2)
    c.salta(B)
    for (let k = 0; k < 60 && c.g(16) !== N; k++) c.cpu(500)
    let suma = 0, porRegistro = 0
    const valor = [1, 7, 1, 100, 100, 1, 7, 100]
    for (let i = 0; i < N; i++) {
      suma += i < 4096 ? 1 : ((i >> 12) & 7) + 1
      porRegistro += i < 4096 ? 1 : valor[(i >> 12) & 7]
    }
    const directas = c.M._b_cuenta_llamadas?.(1) ?? 0
    if (process.env.VER) console.log(`  ${c.M._b_cuenta_llamadas?.(0)} por la tabla y ${directas} directas`)
    if (c.g(16) !== N || c.g(18) !== suma || c.g(21) !== suma || c.g(19) !== porRegistro || c.g(20) !== N * 3) return `${c.g(16)} vueltas; ${c.g(18)} y ${c.g(21)}, no ${suma}; ${c.g(19)}, no ${porRegistro}; ${c.g(20)}, no ${N * 3}`
    return a.some(([k, v]) => k === 20 && v) && directas < N ? `solo ${directas} llamadas directas` : ''
  },
  // Una tabla de 40 casos dentro de un bucle, como la música de Gran Turismo 4 (v0.138.0): los casos van apareciendo poco a
  // poco y la región se rehace con ellos; cada tanto cambia el orden en que salen. Al final, el código de un caso se reescribe
  async 'tabla de casos'(a) {
    const c = await consola(a), N = 60000, CASOS = 40, TABLA = 0x300000, D = 0x210000
    const addu = (d, s, t) => R(0, s, t, d, 0, 0x21), sll = (d, t, n) => R(0, 0, t, d, n, 0)
    const caso = (i) => D + i * 32, vuelta = B + 0x400
    for (let i = 0; i < CASOS; i++) c.pon(caso(i), [addiu(19, 19, i * 3 + 1), addiu(20, 20, 1), j(vuelta), addiu(21, 0, i)])
    c.pon(TABLA, [...Array(CASOS)].map((_, i) => caso(i)))
    c.pon(vuelta, [NOP])
    const cod = monta([li(17, N), li(22, TABLA), addiu(16, 0, 0), addiu(19, 0, 0), addiu(20, 0, 0),
      'otra:', // caso = (vuelta * 7 + vuelta / 512) y, hasta la mitad, solo los que caben en vuelta / 256
      sll(2, 16, 3), R(0, 2, 16, 2, 0, 0x23), R(0, 0, 16, 3, 9, 2), addu(2, 2, 3), R(0, 0, 16, 4, 8, 2), addiu(4, 4, 2), I(11, 4, 5, CASOS), R(0, 0, 5, 0, 0, 0),
      bne(5, 0, 'pocos'), NOP, addiu(4, 0, CASOS), 'pocos:', R(0, 2, 4, 0, 0, 27), R(0, 0, 0, 2, 0, 16),
      sll(2, 2, 2), addu(2, 2, 22), lw(3, 0, 2), jr(3), NOP])
    const otra = B + 4 * 7
    c.pon(B, cod)
    c.pon(vuelta, [addiu(16, 16, 1), R(0, 16, 17, 2, 0, 0x2b), I(4, 2, 0, 3), NOP, j(otra), NOP, 0x1000ffff, NOP])
    c.M._b_vaciar()
    c.salta(B)
    let suma = 0
    for (let i = 0; i < N; i++) { const t = (i >> 8) + 2; suma += ((i * 7 + (i >> 9)) % (t < CASOS ? t : CASOS)) * 3 + 1 }
    for (let k = 0; k < 40 && c.g(16) !== N; k++) c.cpu(500)
    if (c.g(16) !== N || c.g(20) !== N || c.g(19) !== suma) return `${c.g(16)} vueltas, ${c.g(20)} casos, suma ${c.g(19)} y no ${suma}`
    // Con todos conocidos, ya no se sale por ellos. Y con el código de uno cambiado, vale el nuevo
    c.salta(B)
    c.cpu(200)
    c.pon(caso(7), [addiu(19, 19, 5000)])
    c.M._b_limpia(caso(7), caso(7) + 4)
    c.salta(B)
    c.entradas()
    for (let k = 0; k < 40 && c.g(16) !== N; k++) c.cpu(500)
    const entradas = c.entradas()
    if (c.g(16) !== N || c.g(20) !== N) return `segunda vez: ${c.g(16)} vueltas, ${c.g(20)} casos`
    let otraSuma = 0
    for (let i = 0; i < N; i++) { const t = (i >> 8) + 2, x = (i * 7 + (i >> 9)) % (t < CASOS ? t : CASOS); otraSuma += x === 7 ? 5000 : x * 3 + 1 }
    if (c.g(19) !== otraSuma) return `segunda vez: suma ${c.g(19)} y no ${otraSuma}`
    if (process.env.VER) console.log(`  ${entradas} entradas`)
    return a.some(([k, v]) => k === 20 && v) && !a.some(([k, v]) => k === 77 && v === 6) && entradas > N / 2 ? `${entradas} entradas a regiones` : ''
  },
  // Un microprograma de la VU0 en el hueco del `jr ra` con el que acaba una función (v0.138.0), uno corto y otro que sigue
  // en marcha cuando el juego lee su resultado, dentro de un bucle con más llamadas
  async 'microprograma en el hueco'(a) {
    const c = await consola(a), F = 0x210000, G = 0x210040, H = 0x210080, N = 5000
    const SUBE = 512, LARGO = 1024
    c.micro(0, [[isumau(1, 1, 1), VARRIBA], [VNOP, VFIN], [VNOP, VARRIBA]])
    c.micro(SUBE, [[isumau(2, 2, 3), VARRIBA], [VNOP, VFIN], [VNOP, VARRIBA]])
    c.micro(LARGO, [[isumau(3, 0, 200), VARRIBA], [irestau(3, 3, 1), VARRIBA], [VNOP, VARRIBA], [ibne(3, 0, -3), VARRIBA], [VNOP, VARRIBA], [isumau(4, 4, 1), VFIN], [VNOP, VARRIBA]])
    c.pon(F, [addiu(18, 18, 1), jr(31), vcallms(0)])
    c.pon(G, [addiu(18, 18, 1), j(H), vcallms(SUBE)])
    c.pon(H, [addiu(18, 18, 1), jr(31), NOP])
    const L = 0x2100c0
    c.pon(L, [jr(31), vcallms(LARGO)])
    c.pon(B, monta([li(17, N), addiu(16, 0, 0), addiu(18, 0, 0), addiu(19, 0, 0), ctc2(0, 1), ctc2(0, 2), ctc2(0, 4),
      'otra:', jal(F), NOP, cfc2(2, 1), R(0, 19, 2, 19, 0, 0x21), jal(G), NOP, cfc2(2, 2), R(0, 19, 2, 19, 0, 0x21), andi(3, 16, 63), bne(3, 0, 'sin'), NOP, jal(L), NOP, 'sin:',
      addiu(16, 16, 1), bne(16, 17, 'otra'), NOP, cfc2(20, 4), 'fin:', beq(0, 0, 'fin'), NOP]))
    c.M._b_vaciar()
    c.salta(B)
    for (let k = 0; k < 60 && c.g(16) !== N; k++) c.cpu(500)
    c.cpu(50)
    let suma = 0
    for (let i = 1; i <= N; i++) suma = (suma + (i & 0xffff) + ((i * 3) & 0xffff)) | 0
    const largos = Math.ceil(N / 64)
    if (process.env.VER) console.log(`  ${c.entradas()} entradas`)
    return c.g(16) === N && c.g(18) === N * 3 && (c.g(19) | 0) === suma && c.g(20) === largos ? '' : `${c.g(16)} vueltas, ${c.g(18)}, suma ${c.g(19)} y no ${suma}, ${c.g(20)} largos y no ${largos}`
  },
  // El hueco de un salto condicional, con cada clase de salto y por los dos caminos (v0.159.0): Jak and Daxter
  async 'microprograma en el hueco de un salto condicional'(a) {
    const c = await consola(a), N = 3000
    c.micro(0, [[isumau(1, 1, 1), VARRIBA], [VNOP, VFIN], [VNOP, VARRIBA]])
    const s1 = (f, s) => (e) => (rel) => I(1, s, f, rel(e)), sv = (op, s) => (e) => (rel) => I(op, s, 0, rel(e))
    const clases = [(e) => beq(5, 0, e), (e) => bne(5, 0, e), sv(6, 6), sv(7, 6), s1(0, 6), s1(1, 6)]
    const prog = [li(17, N), addiu(16, 0, 0), addiu(19, 0, 0), addiu(20, 0, 0), ctc2(0, 1), 'otra:', andi(5, 16, 3), addiu(6, 5, -1)]
    clases.forEach((f, i) => prog.push(f(`s${i}`), vcallms(0), addiu(20, 20, 1 << i), `s${i}:`, cfc2(2, 1), R(0, 19, 2, 19, 0, 0x21)))
    prog.push(addiu(16, 16, 1), bne(16, 17, 'otra'), NOP, 'fin:', beq(0, 0, 'fin'), NOP)
    c.pon(B, monta(prog))
    c.M._b_vaciar()
    c.salta(B)
    c.entradas()
    for (let k = 0; k < 80 && c.g(16) !== N; k++) c.cpu(500)
    const entradas = c.entradas()
    let suma = 0, veces = 0, noSalta = 0
    for (let i = 0; i < N; i++) {
      const x = i & 3, y = x - 1
      ;[x === 0, x !== 0, y <= 0, y > 0, y < 0, y >= 0].forEach((salta, k) => { suma = (suma + (++veces & 0xffff)) | 0; if (!salta) noSalta += 1 << k })
    }
    if (process.env.VER) console.log(`  ${entradas} entradas`)
    if (c.g(16) !== N || (c.g(19) | 0) !== suma || c.g(20) !== noSalta) return `${c.g(16)} vueltas, suma ${c.g(19)} y no ${suma}, ${c.g(20)} y no ${noSalta}`
    return a.some(([k, v]) => k === 20 && v) && !a.some(([k, v]) => k === 111 && !(v & 4)) && entradas > N ? `${entradas} entradas a regiones` : ''
  },
  // Un programa de la VU0 que se para tras cada dato a esperar a que el juego ponga un registro a cero (v0.169.0), como el de
  // Ratchet & Clank: el procesador le da el siguiente mientras, y lee lo que lleva. Con una división a medias en la espera
  async 'la VU0 espera al procesador'(a) {
    // Play! hace el programa con el procesador parado: no acaba nunca
    if (!a.some(([k, v]) => k === 20 && v)) return ''
    const c = await consola([...a, [28, 1]]), N = 60, V = 150
    const qmfc2 = (t, d) => R(18, 1, t, d, 0, 0), qmtc2 = (t, d) => R(18, 5, t, d, 0, 0), mtc1 = (t, d) => R(17, 4, t, d, 0, 0), mfc1 = (t, d) => R(17, 0, t, d, 0, 0)
    const suma = ((15 << 21) | (1 << 16) | (2 << 11) | (2 << 6) | 0x28) >>> 0, sumaQ = ((8 << 21) | (3 << 11) | (3 << 6) | 0x20) >>> 0
    const div = (0x80000000 | (3 << 23) | (1 << 11) | (14 << 6) | 0x3c) >>> 0, waitq = (0x80000000 | (14 << 6) | 0x3f) >>> 0, iadd = (0x80000000 | (2 << 16) | (4 << 11) | (4 << 6) | 0x30) >>> 0
    const ibeq = (t, s, i) => ((0x28 << 25) | (t << 16) | (s << 11) | (i & 0x7ff)) >>> 0, b = (i) => ((0x20 << 25) | (i & 0x7ff)) >>> 0
    const P = [[isumau(1, 0, 1), VARRIBA], [iadd, suma], [div, VARRIBA], [ibeq(1, 0, 3), VARRIBA], [VNOP, VARRIBA], [b(-3), VARRIBA], [VNOP, VARRIBA],
      [waitq, VARRIBA], [irestau(3, 3, 1), sumaQ], [VNOP, VARRIBA], [ibne(3, 0, -11), VARRIBA], [VNOP, VARRIBA], [VNOP, VFIN], [VNOP, VARRIBA]]
    // Y otro con la espera en un solo salto
    const D = 512, Q = [[isumau(1, 0, 1), VARRIBA], [iadd, suma], [VNOP, VARRIBA], [ibne(1, 0, -1), VARRIBA], [VNOP, VARRIBA], [irestau(3, 3, 1), VARRIBA], [VNOP, VARRIBA], [ibne(3, 0, -8), VARRIBA], [VNOP, VARRIBA], [VNOP, VFIN], [VNOP, VARRIBA]]
    c.micro(0, P)
    c.micro(D, Q)
    const addu = (d, s, t) => R(0, s, t, d, 0, 0x21)
    // $8, el dato, también en coma flotante en vf1.x; $19, lo que se ha leído de vi4; $20, de VPU-STAT
    const dato = [addiu(8, 8, 1), mtc1(8, 4), fpu(0x20, 4, 4, 0) + (4 << 21), mfc1(9, 4), qmtc2(9, 1), ctc2(8, 2)]
    const vuelta = (d, n) => [addiu(9, 0, V), ctc2(9, 3), ...dato, vcallms(d), addiu(18, 0, V), `v${n}:`, cfc2(2, 4), addu(19, 19, 2), cfc2(2, 29), addu(20, 20, 2), ...dato, ctc2(0, 1), addiu(18, 18, -1), bne(18, 0, `v${n}`), NOP, cfc2(2, 29), addu(21, 21, 2)]
    c.pon(B, monta([li(17, N), addiu(16, 0, 0), addiu(8, 0, 0), addiu(19, 0, 0), addiu(20, 0, 0), addiu(21, 0, 0), ctc2(0, 4), qmtc2(0, 2), qmtc2(0, 3),
      'otra:', vuelta(0, 1), vuelta(D, 2), addiu(16, 16, 1), bne(16, 17, 'otra'), NOP, cfc2(22, 4), qmfc2(23, 2), qmfc2(24, 3), 'fin:', beq(0, 0, 'fin'), NOP]))
    c.M._b_vaciar()
    c.salta(B)
    // Y con el estado guardado y vuelto a cargar en medio de una espera
    for (let k = 0; k < 400 && c.g(16) !== N; k++) {
      c.cpu(k < 40 ? 7 : 500)
      if (k < 12) { c.M.ccall('b_guardar', 'number', ['string'], ['/e.sta']); c.M.ccall('b_estado', 'number', ['string'], ['/e.sta']) }
    }
    c.cpu(50)
    let x = 0, vi = 0, s = 0, f2 = 0, f3 = 0
    const r = Math.fround
    for (let n = 0; n < N; n++)
      for (const conQ of [true, false]) {
        x++
        for (let k = 0; k < V; k++) {
          vi = (vi + (x & 0xffff)) & 0xffff; f2 = r(f2 + x)
          s = (s + vi) | 0
          if (conQ) f3 = r(f3 + x)
          x++
        }
      }
    const bits = (v) => new Uint32Array(new Float32Array([v]).buffer)[0]
    const bien = c.g(16) === N && (c.g(19) | 0) === s && c.g(20) === N * V * 2 && c.g(21) === 0 && c.g(22) === vi
    if (!bien) return `${c.g(16)} vueltas, suma ${c.g(19) | 0} y no ${s}, en marcha ${c.g(20)} y no ${N * V * 2}, al acabar ${c.g(21)}, vi4 ${c.g(22)} y no ${vi}`
    // La consola redondea hacia cero: cerca, no igual
    const real = (w) => new Float32Array(new Uint32Array([w]).buffer)[0]
    return Math.abs(real(c.g(23)) / f2 - 1) < 1e-3 && Math.abs(real(c.g(24)) / f3 - 1) < 1e-3 ? '' : `vf2 ${real(c.g(23))} y no ${f2}, vf3 ${real(c.g(24))} y no ${f3}, ${bits(f2)}`
  },
  // PMULTH, PMADDH y PMFHL con LO y HI en un vector (v0.159.0): seguidas, leyendo una mitad con MFLO y MFHI1, cambiando solo
  // LO entre medias y por dos caminos que se juntan
  async 'productos de 16 bits'(a) {
    const c = await consola([...a, [36, 1]]), D = 0x300000, N = 4000
    const mmi = (f, d, s, t, sa) => R(28, s, t, d, sa, f), pmulth = (d, s, t) => mmi(9, d, s, t, 28), pmaddh = (d, s, t) => mmi(9, d, s, t, 16), pmfhl = (d, m) => mmi(0x30, d, 0, 0, m)
    const mflo = (d) => R(0, 0, 0, d, 0, 0x12), mfhi1 = (d) => mmi(0x10, d, 0, 0, 0), mtlo = (s) => R(0, s, 0, 0, 0, 0x13), lq = (t, i, s) => I(30, s, t, i), sq = (t, i, s) => I(31, s, t, i)
    const dato = (i) => ((i * 48271) % 65521) & 0xffff
    c.pon(D, [...Array(64)].map((_, i) => (dato(i * 2) | (dato(i * 2 + 1) << 16)) >>> 0))
    const pasos = [
      li(17, N), addiu(16, 0, 0), li(23, D), addiu(19, 0, 0), 'otra:', andi(4, 16, 7), R(0, 0, 4, 4, 4, 0), R(0, 23, 4, 4, 0, 0x21), lq(8, 0, 4), lq(9, 128, 4),
      pmulth(10, 8, 9), pmaddh(11, 9, 9), pmaddh(0, 8, 8), pmfhl(12, 3), pmfhl(13, 4), mflo(14), mfhi1(15),
      andi(5, 16, 1), beq(5, 0, 'par'), NOP, mtlo(16), pmaddh(2, 8, 9), beq(0, 0, 'junta'), NOP, 'par:', pmulth(2, 9, 8), 'junta:', pmfhl(3, 0), pmfhl(6, 1), pmaddh(7, 2, 3),
    ]
    ;[10, 11, 12, 13, 2, 3, 6, 7].forEach((r, i) => pasos.push(sq(r, 0x400 + i * 16, 23)))
    pasos.push(sw(14, 0x480, 23), sw(15, 0x484, 23))
    // Una suma de lo escrito en cada vuelta
    for (let i = 0; i < 34; i++) pasos.push(lw(20, 0x400 + i * 4, 23), R(0, 0, 19, 21, 1, 0), R(0, 0, 19, 19, 31, 2), R(0, 19, 21, 19, 0, 0x25), R(0, 19, 20, 19, 0, 0x21))
    pasos.push(addiu(16, 16, 1), bne(16, 17, 'otra'), NOP, 'fin:', beq(0, 0, 'fin'), NOP)
    c.pon(B, monta(pasos))
    c.M._b_vaciar()
    c.salta(B)
    for (let k = 0; k < 2000 && c.g(16) !== N; k++) c.cpu(500)
    let suma = 0
    const H = (v) => { const o = []; for (const w of v) o.push((w << 16) >> 16, w >> 16); return o }
    const de = (h) => [0, 1, 2, 3].map((i) => (h[i * 2] & 0xffff) | (h[i * 2 + 1] << 16))
    const corta = (x) => Math.min(Math.max(x, -32768), 32767)
    for (let n = 0; n < N; n++) {
      const q = (d) => [0, 1, 2, 3].map((i) => { const k = d / 4 + i; return dato(k * 2) | (dato(k * 2 + 1) << 16) })
      const r8 = q((n & 7) * 16), r9 = q((n & 7) * 16 + 128)
      let p = [], r = {}
      const mul = (x, y, mas) => { const u = H(x), v = H(y); p = u.map((s, i) => (Math.imul(s, v[i]) + (mas ? p[i] : 0)) | 0); return [p[0], p[2], p[4], p[6]] }
      r[10] = mul(r8, r9); r[11] = mul(r9, r9, 1); mul(r8, r8, 1)
      r[12] = de(p); r[13] = de(p.map(corta))
      const r14 = p[0], r15 = p[6]
      // MTLO pone los 64 bits
      if (n & 1) { p[0] = n; p[1] = 0; r[2] = mul(r8, r9, 1) } else r[2] = mul(r9, r8)
      r[3] = [p[0], p[2], p[4], p[6]]; r[6] = [p[1], p[3], p[5], p[7]]; r[7] = mul(r[2], r[3], 1)
      for (const w of [10, 11, 12, 13, 2, 3, 6, 7].flatMap((k) => r[k]).concat(r14, r15)) suma = (((suma << 1) | (suma >>> 31)) + w) | 0
    }
    if (a.some(([k, v]) => k === 20 && v) && !c.traducidas()) return 'sin traducir'
    return c.g(16) === N && (c.g(19) | 0) === suma ? '' : `${c.g(16)} vueltas, ${c.g(19) | 0} y no ${suma}`
  },
  // LWL y LWR que no van en pareja (v0.159.0): en registros distintos y con el registro usado entre las dos
  async 'LWL y LWR sueltas'(a) {
    const c = await consola([...a, [36, 1]]), D = 0x300000, N = 6000
    const lwl = (t, i, s) => I(34, s, t, i), lwr = (t, i, s) => I(38, s, t, i), addu = (d, s, t) => R(0, s, t, d, 0, 0x21), xor = (d, s, t) => R(0, s, t, d, 0, 0x26)
    const byte = (i) => (i * 167 + (i >> 5) * 13) & 0xff
    c.pon(D, [...Array(64)].map((_, i) => (byte(i * 4) | (byte(i * 4 + 1) << 8) | (byte(i * 4 + 2) << 16) | (byte(i * 4 + 3) << 24)) >>> 0))
    c.pon(B, monta([li(17, N), addiu(16, 0, 0), li(23, D), addiu(19, 0, 0), addiu(5, 0, 0), addiu(6, 0, 0),
      'otra:', andi(4, 16, 127), addu(4, 23, 4), lwl(5, 3, 4), addu(19, 19, 5), lwr(5, 0, 4), addu(19, 19, 5), lwr(6, 9, 4), xor(19, 19, 6), lwl(6, 21, 4), xor(19, 19, 6), lwl(4, 40, 4), addu(19, 19, 4),
      addiu(16, 16, 1), bne(16, 17, 'otra'), NOP, 'fin:', beq(0, 0, 'fin'), NOP]))
    c.M._b_vaciar()
    c.salta(B)
    for (let k = 0; k < 60 && c.g(16) !== N; k++) c.cpu(500)
    const pal = (d) => byte(d & ~3) | (byte((d & ~3) + 1) << 8) | (byte((d & ~3) + 2) << 16) | (byte((d & ~3) + 3) << 24)
    const izq = (r, d) => { const s = 24 - 8 * (d & 3); return (pal(d) << s) | (r & ~(-1 << s)) }, der = (r, d) => { const s = 8 * (d & 3); return (pal(d) >>> s) | (r & ~(0xffffffff >>> s)) }
    let r5 = 0, r6 = 0, s = 0
    for (let n = 0; n < N; n++) {
      const x = n & 127
      r5 = izq(r5, x + 3); s = (s + r5) | 0; r5 = der(r5, x); s = (s + r5) | 0; r6 = der(r6, x + 9); s ^= r6; r6 = izq(r6, x + 21); s ^= r6
      s = (s + izq(D + x, x + 40)) | 0
    }
    if (a.some(([k, v]) => k === 20 && v) && !c.traducidas()) return 'sin traducir'
    return c.g(16) === N && (c.g(19) | 0) === s ? '' : `${c.g(16)} vueltas, ${c.g(19) | 0} y no ${s}`
  },
  // Bucles a los que se entra por dos sitios (v0.138.0): uno con su primera instrucción copiada en el hueco del salto que
  // vuelve, que es como los deja el compilador; otro al que unas veces se entra por arriba y otras por la mitad, y otro por
  // el que se salta desde dentro de los otros. Antes, uno de los caminos salía de la región en cada vuelta
  async 'bucle con dos entradas'(a) {
    const c = await consola(a), D = 0x300000, N = 3000
    const sll = (d, t, n) => R(0, 0, t, d, n, 0), addu = (d, s, t) => R(0, s, t, d, 0, 0x21), subu = (d, s, t) => R(0, s, t, d, 0, 0x23), lh = (t, i, s) => I(33, s, t, i)
    const bltz = (s, e) => (rel) => I(1, s, 0, rel(e)), bgtz = (s, e) => (rel) => I(7, s, 0, rel(e))
    const dato = (i) => ((i * 7919) % 401) - 200
    c.pon(D, [...Array(32)].map((_, i) => ((dato(i * 2) & 0xffff) | (dato(i * 2 + 1) << 16)) >>> 0))
    c.pon(B, monta([li(17, N), li(23, D), addiu(16, 0, 0), addiu(19, 0, 0), addiu(20, 0, 0), addiu(21, 0, 0), addiu(22, 0, 0), addiu(18, 0, 0),
      'vuelta:', addiu(6, 0, 0), addiu(7, 0, 64), sll(2, 6, 1),
      'cabeza:', addu(3, 23, 2), lh(5, 0, 3), bltz(5, 'negativo'), addiu(18, 18, 1), addu(19, 19, 5), beq(0, 0, 'sigue'), NOP,
      'negativo:', subu(20, 20, 5), 'sigue:', addiu(6, 6, 1), bne(6, 7, 'cabeza'), sll(2, 6, 1),
      andi(5, 16, 1), bne(5, 0, 'medio'), addiu(6, 0, 30),
      'arriba:', addiu(21, 21, 3), andi(5, 21, 8), beq(5, 0, 'medio'), addiu(22, 22, 1), addiu(22, 22, 5),
      'medio:', addiu(6, 6, -1), andi(5, 6, 3), bne(5, 0, 'baja'), NOP, addiu(22, 22, 7), 'baja:', bgtz(6, 'arriba'), addiu(22, 22, 2),
      addiu(16, 16, 1), bne(16, 17, 'vuelta'), NOP, 'fin:', beq(0, 0, 'fin'), NOP]))
    c.M._b_vaciar()
    c.salta(B)
    for (let k = 0; k < 40 && c.g(16) !== N; k++) c.cpu(500)
    const entradas = c.entradas()
    let mas = 0, menos = 0, r21 = 0, r22 = 0
    for (let i = 0; i < 64; i++) if (dato(i) < 0) menos -= dato(i); else mas += dato(i)
    for (let v = 0; v < N; v++) {
      let r6 = 30, medio = v & 1
      do {
        if (!medio) { r21 += 3; r22++; if (r21 & 8) r22 += 5 }
        medio = 0
        r6--
        if (!(r6 & 3)) r22 += 7
        r22 += 2
      } while (r6 > 0)
    }
    if (process.env.VER) console.log(`  ${entradas} entradas`)
    if (c.g(16) !== N || c.g(18) !== N * 64 || c.g(19) !== mas * N || c.g(20) !== menos * N || c.g(21) !== r21 || c.g(22) !== r22)
      return `${c.g(16)} vueltas, ${c.g(18)}; ${c.g(19)} y ${c.g(20)}, no ${mas * N} y ${menos * N}; ${c.g(21)} y ${c.g(22)}, no ${r21} y ${r22}`
    return a.some(([k, v]) => k === 20 && v) && !a.some(([k, v]) => k === 78 && !v) && entradas > N * 2 ? `${entradas} entradas a regiones` : ''
  },
}

;(async () => {
  let mal = 0
  for (const [nombre, caso] of Object.entries(CASOS)) {
    if (solo && solo !== nombre) continue
    for (const [quien, a] of [['Play!', [[20, 0]]], ['traductor', [[20, 1]]]]) {
      if (process.env.AJ) for (const x of process.env.AJ.split(',')) a.push(x.split('=').map(Number))
      const r = await caso(a).catch((e) => `error: ${String(e).slice(0, 160)}`)
      if (r) mal++
      console.log(r ? 'MAL ' : 'bien', nombre, `(${quien})`, r)
    }
  }
  console.log(mal ? `MAL ${mal}` : 'BIEN')
  process.exit(mal ? 1 : 0)
})()
