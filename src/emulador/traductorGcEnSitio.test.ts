import { describe, expect, it } from 'vitest'

/**
 * GameCube (v0.138.0): lo que pasa pocas veces (empates al redondear, decimales que no caben en un simple, y la RAM sin
 * caché y la caché bloqueada) se hace en su sitio, sin llamar a una ayuda. Tiene que dar lo mismo que llamándola
 */
const INICIO = 0x80003100
const RAM = 0x100000
const ESTADO = 0x80000
const L1 = 0x1900000
const DATOS = 0x5000
const SALIDA = 0x6000

const D = (op: number, rd: number, ra: number, d: number) => ((op << 26) | (rd << 21) | (ra << 16) | (d & 0xffff)) >>> 0
// lfd f1,0(r3); lfd f2,8(r3); lfs f3,16(r3); lfs f4,20(r3); lfd f7,0(r3); fmadds f5,f3,f4,f2; stfd f5,0(r4);
// stfs f7,8(r4); psq_st f7,16(r4),0,gqr0; lwz r6,0(r5); lwz r7,4(r5); lwz r8,8(r5); stw r6,24(r4); stw r7,28(r4);
// stw r8,32(r4); stw r6,12(r5); blr
const PROGRAMA = [
  D(50, 1, 3, 0), D(50, 2, 3, 8), D(48, 3, 3, 16), D(48, 4, 3, 20), D(50, 7, 3, 0),
  ((59 << 26) | (5 << 21) | (3 << 16) | (2 << 11) | (4 << 6) | (29 << 1)) >>> 0,
  D(54, 5, 4, 0), D(52, 7, 4, 8), D(60, 7, 4, 16),
  D(32, 6, 5, 0), D(32, 7, 5, 4), D(32, 8, 5, 8), D(36, 6, 4, 24), D(36, 7, 4, 28), D(36, 8, 4, 32), D(36, 6, 5, 12),
  0x4e800020,
]

function dolCon(palabras: number[]): Uint8Array {
  const dol = new Uint8Array(0x100 + palabras.length * 4)
  const v = new DataView(dol.buffer)
  v.setUint32(0x00, 0x100)
  v.setUint32(0x48, INICIO)
  v.setUint32(0x90, palabras.length * 4)
  v.setUint32(0xe0, INICIO)
  palabras.forEach((p, i) => v.setUint32(0x100 + i * 4, p))
  return dol
}

async function preparar(enSitio: boolean, programa = PROGRAMA) {
  const GC = (await import('../../public/nucleos/traductor-gc.js' as string)).default
  GC.gen.ponerBases({ ram: RAM, estado: ESTADO, mapa: 0x90000, spr: 0x70000, exc: 0x60000, l1: L1, l1tam: 0x40000 })
  const M = GC.gen.M
  const memoria = new WebAssembly.Memory({ initial: 416 })
  const dv = new DataView(memoria.buffer)
  const ay = new WebAssembly.Instance(new WebAssembly.Module(GC.ayudasWasm), {}).exports
  const lecturas: number[] = []
  const env = {
    mem: memoria, fmaD: ay.fma_d, fmaS: ay.fma_s, tiempo: () => 0, fifo: () => {},
    mmioL: (ea: number) => { lecturas.push(ea >>> 0); return 0x1234 },
    mmioE: () => {},
  }
  const tr = GC.traductor.traducir(GC.entorno.imagen(dolCon(programa)), { dolphin: true, enSitio })
  GC.traductor.ponerEnMapa(memoria, tr.mapa)
  const inst = new WebAssembly.Instance(new WebAssembly.Module(tr.bytes), { env })
  const correr = (d1: bigint, d2: number, s3: number, s4: number, r5: number) => {
    dv.setUint32(ESTADO + M.MSR, 0xb032, true)
    dv.setInt32(ESTADO + M.DC, 10000, true)
    dv.setInt32(ESTADO + M.ERR, 0, true)
    dv.setUint32(ESTADO + M.LR, 0x80003000, true)
    dv.setUint32(ESTADO + M.SPR + 4 * 912, 0, true)
    const pon = (n: number, x: number) => dv.setUint32(ESTADO + M.GPR + 4 * n, x, true)
    pon(3, 0x80000000 + DATOS)
    pon(4, 0x80000000 + SALIDA)
    pon(5, r5)
    pon(13, r5)
    dv.setBigUint64(RAM + DATOS, d1)
    dv.setFloat64(RAM + DATOS + 8, d2)
    dv.setFloat32(RAM + DATOS + 16, s3)
    dv.setFloat32(RAM + DATOS + 20, s4)
    for (let i = 0; i < 16; i++) {
      dv.setUint32(RAM + 0x7000 + 4 * i, 0x11110000 + i)
      dv.setUint32(L1 + 0x100 + 4 * i, 0x22220000 + i)
    }
    for (let i = 0; i < 64; i += 4) dv.setUint32(RAM + SALIDA + i, 0)
    lecturas.length = 0
    const pc = (inst.exports.correr as (pc: number) => number)(INICIO) >>> 0
    return {
      pc, err: dv.getInt32(ESTADO + M.ERR, true), fma: dv.getFloat64(RAM + SALIDA), corte: dv.getUint32(RAM + SALIDA + 8),
      par: [dv.getUint32(RAM + SALIDA + 16), dv.getUint32(RAM + SALIDA + 20)],
      leido: [24, 28, 32].map((o) => dv.getUint32(RAM + SALIDA + o)),
      escrito: [dv.getUint32(RAM + 0x700c), dv.getUint32(L1 + 0x10c)], lecturas: [...lecturas],
    }
  }
  return { correr, bytes: tr.bytes.length }
}

const bits = (x: number) => {
  const v = new DataView(new ArrayBuffer(8))
  v.setFloat64(0, x)
  return v.getBigUint64(0)
}

describe('lo que pasa pocas veces, en su sitio y sin llamadas (GameCube, v0.138.0)', () => {
  it('un empate al pasar a simple va hacia donde dice lo que se perdió en la suma', async () => {
    const p = await preparar(true)
    const q = await preparar(false)
    expect(p.bytes).not.toBe(q.bytes)
    const uno = 2 ** -23
    // 1 · 1 + b: con b = medio paso exacto, al par; con un poco más o menos, al lado que toca
    const CASOS: [number, number, number, number][] = [
      [1, 1, 2 ** -24, 1],
      [1 + uno, 1, 2 ** -24, 1 + 2 * uno],
      [2 ** -12, 2 ** -12, 1, 1],
      [2 ** -12, 2 ** -12, 1 + 2 ** -52, 1 + uno],
      [2 ** -12 * (1 + uno), 2 ** -12 * (1 + uno), 1, 1 + uno],
      [2 ** -12 * (1 - uno / 2), 2 ** -12, 1, 1],
      [-(2 ** -12) * (1 + uno), 2 ** -12 * (1 + uno), -1, -(1 + uno)],
      // la suma en doble se queda justo a la mitad y el sobrante no cabe: por encima y por debajo
      [2 ** -40, 2 ** -40, 1 + 2 ** -24, 1 + uno],
      [-(2 ** -40), 2 ** -40, 1 + 2 ** -24, 1],
      [2 ** -40, 2 ** -40, -(1 + 2 ** -24), -1],
      [-(2 ** -40), 2 ** -40, -(1 + 2 ** -24), -(1 + uno)],
    ]
    for (const [a, c, b, bien] of CASOS) {
      const r = p.correr(0n, b, a, c, 0x80007000)
      expect(r.pc).toBe(0x80003000)
      expect(r.fma, `${a} · ${c} + ${b}`).toBe(bien)
      expect(r).toEqual(q.correr(0n, b, a, c, 0x80007000))
    }
  })

  it('un doble que no cabe en un simple se corta como en la consola, y lo muy pequeño queda a cero en los pares', async () => {
    const p = await preparar(true)
    const q = await preparar(false)
    const casos: [number, number, number][] = [
      [1 / 3, 0x3eaaaaaa, 0x3eaaaaaa],
      [-0.1, 0xbdcccccc, 0xbdcccccc],
      [1e-40, 0x000116c2, 0],
      [-1e-40, 0x800116c2, 0x80000000],
    ]
    for (const [x, corte, par] of casos) {
      const r = p.correr(bits(x), 0, 1, 1, 0x80007000)
      expect([r.corte, r.par[0]], String(x)).toEqual([corte, par])
      expect(r).toEqual(q.correr(bits(x), 0, 1, 1, 0x80007000))
    }
    for (let e = 860; e < 2047; e += 7) {
      const b = (BigInt(e) << 52n) | 0x923456789abcdn | (e & 1 ? 1n << 63n : 0n)
      expect(p.correr(b, 0, 1, 1, 0x80007000)).toEqual(q.correr(b, 0, 1, 1, 0x80007000))
    }
  })

  it('la RAM sin caché y la caché bloqueada se leen y se escriben donde están; lo demás va por la copia lenta', async () => {
    const p = await preparar(true)
    const q = await preparar(false)
    const ram = [0x11110000, 0x11110001, 0x11110002]
    const l1 = [0x22220000, 0x22220001, 0x22220002]
    for (const [r5, leido, escrito] of [
      [0x80007000, ram, [0x11110000, 0x22220003]],
      [0xc0007000, ram, [0x11110000, 0x22220003]],
      [0xe0000100, l1, [0x11110003, 0x22220000]],
    ] as [number, number[], number[]][]) {
      const r = p.correr(0n, 0, 1, 1, r5)
      expect([r.pc, r.leido, r.escrito, r.lecturas], r5.toString(16)).toEqual([0x80003000, leido, escrito, []])
      expect(r).toEqual(q.correr(0n, 0, 1, 1, r5))
    }
    // el hardware, un puntero nulo, el final de la caché bloqueada y lo que hay detrás
    for (const r5 of [0xcc003000, 0, 0xe003fffc, 0xe0040000, 0xa0007000, 0x40007000, 0x817ffffc]) {
      expect(p.correr(0n, 0, 1, 1, r5), r5.toString(16)).toEqual(q.correr(0n, 0, 1, 1, r5))
    }
    expect(p.correr(0n, 0, 1, 1, 0xcc003000).lecturas).toEqual([0xcc003000, 0xcc003004, 0xcc003008])
  })

  it('los datos pequeños se leen sin mirar la dirección, pero no con un índice constante que se sale de la RAM', async () => {
    // lis r7,0xe000; lwzx r6,r13,r7; stw r6,24(r4); li r7,8; lwzx r6,r13,r7; stw r6,28(r4); blr
    const lwzx = ((31 << 26) | (6 << 21) | (13 << 16) | (7 << 11) | (23 << 1)) >>> 0
    const p = await preparar(true, [
      D(15, 7, 0, 0xe000), lwzx, D(36, 6, 4, 24), D(14, 7, 0, 8), lwzx, D(36, 6, 4, 28), 0x4e800020,
    ])
    const r = p.correr(0n, 0, 1, 1, 0x80007000)
    expect([r.pc, r.leido.slice(0, 2), r.lecturas]).toEqual([0x80003000, [0x1234, 0x11110002], [0x60007000]])
  })
})
