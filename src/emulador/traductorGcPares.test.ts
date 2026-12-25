import { describe, expect, it } from 'vitest'

/**
 * GameCube (v0.144.0): las operaciones por pares hacen las dos mitades de una vez, con SIMD. Programas al azar que mezclan pares,
 * cuentas sueltas, lecturas y escrituras tienen que dejar los mismos registros y la misma memoria que haciéndolas mitad a mitad,
 * también cuando una dirección no es de la RAM y se sigue por la copia lenta. Con la RAM donde caiga y en un múltiplo de 32 MB
 */
const INICIO = 0x80003100
const ESTADO = 0x80000
const DATOS = 0x5000

const D = (op: number, rd: number, ra: number, d: number) => ((op << 26) | (rd << 21) | (ra << 16) | (d & 0xffff)) >>> 0
const A = (op: number, rd: number, ra: number, rb: number, rc: number, xo: number) => ((op << 26) | (rd << 21) | (ra << 16) | (rb << 11) | (rc << 6) | (xo << 1)) >>> 0

const VALORES = [0, -0, 1, -1, 1.5, 0.1, -2.5, 3.14159265, 255.5, 65536, 1e10, 1e-10, 1e-40, -1e-42, 3e38, -3e38, 2 ** -24, 1 + 2 ** -23, Infinity, -Infinity, NaN]
/** Un NaN con sus bits y otro sin silenciar, tal cual en la memoria */
const PALABRAS = [0x7fc12345, 0xffc00001, 0x7f812345, 0x00000001, 0x80000000]

function azar(semilla: number) {
  let s = semilla
  const n = (m: number) => {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0
    return (s >>> 8) % m
  }
  return { n, de: <T>(a: readonly T[]) => a[n(a.length)] }
}

function programa({ n, de }: ReturnType<typeof azar>): number[] {
  const f = () => n(8)
  const base = () => (n(7) === 0 ? 5 : de([3, 4]))
  const p: number[] = []
  const cuantas = 12 + n(30)
  for (let i = 0; i < cuantas; i++) {
    const k = n(20)
    if (k < 4) p.push(D(56, f(), base(), de([0, 8, 16, 24, 4]) | (n(8) ? 0 : 0x8000)))
    else if (k < 7) p.push(D(60, f(), base(), de([32, 40, 48, 36]) | (n(8) ? 0 : 0x8000)))
    else if (k < 11) p.push(A(4, f(), f(), f(), f(), de([29, 28, 31, 30, 23, 10, 11, 14, 15])))
    else if (k < 13) p.push(A(4, f(), f(), f(), 0, de([21, 20, 18])))
    else if (k < 14) p.push(A(4, f(), f(), 0, f(), de([25, 12, 13])))
    else if (k < 16) p.push(((4 << 26) | (f() << 21) | (f() << 16) | (f() << 11) | (de([528, 560, 592, 624]) << 1)) >>> 0)
    else if (k < 17) p.push(((4 << 26) | (f() << 21) | (f() << 11) | (de([40, 72, 264, 136]) << 1)) >>> 0)
    else if (k < 18) p.push(A(de([59, 63]), f(), f(), f(), f(), de([29, 28, 31, 30])))
    else if (k < 19) p.push(D(de([48, 50]), f(), base(), 8 * n(4)))
    else p.push(D(de([52, 54]), f(), base(), 32 + 8 * n(4)))
  }
  p.push(0x4e800020)
  return p
}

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

const REPARTOS = { suelta: { ram: 0x100000, l1: 0x1900000, paginas: 416 }, justa: { ram: 0x2000000, l1: 0x4020000, paginas: 1030 } }

async function correr(p: number[], semilla: number, reparto: keyof typeof REPARTOS, pares: boolean, memoria: WebAssembly.Memory) {
  const { ram: RAM, l1 } = REPARTOS[reparto]
  const GC = (await import('../../public/nucleos/traductor-gc.js' as string)).default
  GC.gen.ponerBases({ ram: RAM, estado: ESTADO, mapa: 0x90000, spr: 0x70000, exc: 0x60000, l1, l1tam: 0x40000 })
  const M = GC.gen.M
  const dv = new DataView(memoria.buffer)
  const ay = new WebAssembly.Instance(new WebAssembly.Module(GC.ayudasWasm), {}).exports
  const fuera: string[] = []
  const env = {
    mem: memoria, fmaD: ay.fma_d, fmaS: ay.fma_s, tiempo: () => 0, fifo: () => {},
    mmioL: (ea: number, n: number) => (fuera.push(`L${ea >>> 0} ${n}`), 0x3f800000),
    mmioE: (ea: number, v: number, n: number) => void fuera.push(`E${ea >>> 0} ${v >>> 0} ${n}`),
  }
  const tr = GC.traductor.traducir(GC.entorno.imagen(dolCon(p)), { dolphin: true, pares })
  GC.traductor.ponerEnMapa(memoria, tr.mapa)
  const inst = new WebAssembly.Instance(new WebAssembly.Module(tr.bytes), { env })
  const { n, de } = azar(semilla + 77)
  dv.setUint32(ESTADO + M.MSR, 0xb032, true)
  dv.setInt32(ESTADO + M.DC, 10000, true)
  dv.setInt32(ESTADO + M.ERR, 0, true)
  dv.setUint32(ESTADO + M.LR, 0x80003000, true)
  for (let i = 0; i < 8; i++) dv.setUint32(ESTADO + M.SPR + 4 * (912 + i), 0, true)
  for (let i = 0; i < 32; i++) {
    const a = de(VALORES)
    dv.setFloat64(ESTADO + M.PS0 + 8 * i, n(5) ? Math.fround(a) : a, true)
    dv.setFloat64(ESTADO + M.PS1 + 8 * i, Math.fround(de(VALORES)), true)
  }
  for (const zona of [DATOS, DATOS + 0x100])
    for (let i = 0; i < 0x80; i += 4) {
      if (n(8)) dv.setFloat32(RAM + zona + i, de(VALORES))
      else dv.setUint32(RAM + zona + i, de(PALABRAS))
    }
  const pon = (r: number, x: number) => dv.setUint32(ESTADO + M.GPR + 4 * r, x, true)
  pon(3, 0x80000000 + DATOS)
  pon(4, 0x80000000 + DATOS + 0x100)
  pon(5, de([0x80000000 + DATOS + 0x20, 0xc0000000 + DATOS, 0xcc003000]))
  const pc = (inst.exports.correr as (pc: number) => number)(INICIO) >>> 0
  // Un NaN sin silenciar que solo se copia sale tal cual por pares y silenciado mitad a mitad: es lo único que puede cambiar
  const callado = (x: number) => ((x & 0x7f800000) === 0x7f800000 && x & 0x7fffff ? x | 0x400000 : x) >>> 0
  const regs: string[] = []
  for (let i = 0; i < 8; i++) for (const b of [M.PS0, M.PS1]) regs.push(dv.getBigUint64(ESTADO + b + 8 * i, true).toString(16))
  const datos: number[] = []
  for (let i = 0; i < 0x180; i += 4) datos.push(callado(dv.getUint32(RAM + DATOS + i)))
  return { r: { pc, err: dv.getInt32(ESTADO + M.ERR, true), regs, datos, fuera: fuera.length }, bytes: tr.bytes.length as number }
}

describe('operaciones por pares de una vez (GameCube, v0.144.0)', () => {
  for (const reparto of ['suelta', 'justa'] as const)
    it(`250 programas al azar, con la RAM ${reparto}: lo mismo que mitad a mitad`, async () => {
      const memoria = new WebAssembly.Memory({ initial: REPARTOS[reparto].paginas })
      let distintos = 0
      for (let k = 1; k <= 250; k++) {
        const p = programa(azar(k * 7919 + (reparto === 'justa' ? 1 : 0)))
        const una = await correr(p, k, reparto, true, memoria)
        const otra = await correr(p, k, reparto, false, memoria)
        expect(una.r, `programa ${k}`).toEqual(otra.r)
        if (una.bytes !== otra.bytes) distintos++
      }
      // Que de verdad se traducen de otra forma
      expect(distintos).toBeGreaterThan(200)
    }, 60_000)
})
