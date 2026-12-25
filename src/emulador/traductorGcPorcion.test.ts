import { describe, expect, it } from 'vitest'

/**
 * GameCube (v0.130.0): el código traducido atiende sin salir los finales de porción, los bucles de espera, la llamada del
 * sistema (sc) y las SPR con efectos
 */
const INICIO = 0x80003100
const RAM = 0x100000
const ESTADO = 0x80000
const SPR = 0x70000
const VECTOR = [0x7d30faa6, 0x612a0008, 0x7d50fba6, 0x4c00012c, 0x7c0004ac, 0x7d30fba6, 0x4c000064]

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

/** Traduce y prepara un programa. `porcion(espera)` es lo que hace Dolphin: 0, seguir; 1, salir */
async function preparar(palabras: number[], porcion: (espera: number, dv: DataView, DC: number) => number, conPorcion = true, mas: Record<string, number | boolean> = {}) {
  const GC = (await import('../../public/nucleos/traductor-gc.js' as string)).default
  GC.gen.ponerBases({ ram: RAM, estado: ESTADO, mapa: 0x90000, spr: SPR, exc: 0x60000, porcion: conPorcion, interrup: false, fifoPtr: 0, fifoBase: 0, ...mas })
  const M = GC.gen.M
  const memoria = new WebAssembly.Memory({ initial: 96 })
  const dv = new DataView(memoria.buffer)
  const DC = ESTADO + M.DC
  dv.setUint32(ESTADO + M.MSR, 0x9032, true)
  dv.setInt32(DC, 100, true)
  const ay = new WebAssembly.Instance(new WebAssembly.Module(GC.ayudasWasm), {}).exports
  const escrituras: [number, number, number][] = []
  const porciones: number[] = []
  const env = {
    mem: memoria, fmaD: ay.fma_d, fmaS: ay.fma_s,
    tiempo: (espera: number) => {
      porciones.push(espera)
      return porcion(espera, dv, DC)
    },
    mmioL: (ea: number) => Math.imul(ea & 0xff, 0x01010101),
    mmioE: (ea: number, valor: number, bytes: number) => escrituras.push([ea >>> 0, valor >>> 0, bytes]),
    fifo: () => 0,
  }
  const dol = dolCon(palabras)
  const tr = GC.traductor.traducir(GC.entorno.imagen(dol), { dolphin: true })
  GC.traductor.ponerEnMapa(memoria, tr.mapa)
  const inst = new WebAssembly.Instance(new WebAssembly.Module(tr.bytes), { env })
  const correr = inst.exports.correr as (pc: number) => number
  const r = (n: number) => dv.getUint32(ESTADO + M.GPR + 4 * n, true)
  const ponR = (n: number, x: number) => dv.setUint32(ESTADO + M.GPR + 4 * n, x, true)
  const err = () => dv.getInt32(ESTADO + M.ERR, true)
  const ponVector = (ps: number[]) => ps.forEach((p, i) => dv.setUint32(RAM + 0xc00 + 4 * i, p))
  return { GC, M, dv, tr, correr, r, ponR, err, escrituras, porciones, ponVector, LR: ESTADO + M.LR, DC }
}

describe('finales de porción sin salir del código traducido (GameCube, v0.130.0)', () => {
  // main: mflr r31; bl f; mtlr r31; blr   f: li r4,500; mtctr r4; li r3,0; b1: addi r3,r3,1; addi r5,r5,3; bdnz b1; blr
  const PROGRAMA = [0x7fe802a6, 0x4800000d, 0x7fe803a6, 0x4e800020, 0x388001f4, 0x7c8903a6, 0x38600000, 0x38630001, 0x38a50003, 0x4200fff8, 0x4e800020]

  it('un bucle largo sigue por donde iba, con sus registros, y vuelve a quien lo llamó', async () => {
    const p = await preparar(PROGRAMA, (_e, dv, DC) => {
      dv.setInt32(DC, 100, true)
      return 0
    })
    p.dv.setUint32(p.LR, 0x80003000, true)
    p.ponR(5, 7)
    expect(p.correr(INICIO) >>> 0).toBe(0x80003000)
    expect(p.r(3)).toBe(500)
    expect(p.r(5)).toBe(7 + 1500)
    expect(p.porciones.length).toBeGreaterThan(10)
    expect(p.porciones.every((x) => x === 0)).toBe(true)
  })

  it('si hay que salir (una interrupción), deja el PC y los registros como hasta ahora', async () => {
    let n = 0
    const p = await preparar(PROGRAMA, (_e, dv, DC) => {
      dv.setInt32(DC, 100, true)
      return ++n === 3 ? 1 : 0
    })
    p.dv.setUint32(p.LR, 0x80003000, true)
    expect(p.correr(INICIO) >>> 0).toBe(INICIO + 0x1c)
    expect(p.err()).toBe(4)
    expect(p.r(5)).toBe(p.r(3) * 3)
    expect(p.r(3)).toBeGreaterThan(50)
    expect(p.r(3)).toBeLessThan(150)
  })

  it('un bucle de espera pide el salto al siguiente suceso y vuelve a mirar', async () => {
    // b1: lwz r0,0(r3); cmpwi r0,0; beq b1; mr r3,r0; blr
    let n = 0
    const p = await preparar([0x80030000, 0x2c000000, 0x4182fff8, 0x7c030378, 0x4e800020], (espera, dv, DC) => {
      dv.setInt32(DC, 100, true)
      if (espera && ++n === 4) dv.setUint32(RAM + 0x5000, 1)
      return 0
    })
    p.dv.setUint32(p.LR, 0x80003000, true)
    p.ponR(3, 0x80005000)
    expect(p.correr(INICIO) >>> 0).toBe(0x80003000)
    expect(p.porciones).toEqual([1, 1, 1, 1])
    expect(p.r(3)).toBe(1)
  })
})

describe('la llamada del sistema y las SPR con efectos, sin salir (GameCube, v0.130.0)', () => {
  // li r9,5; li r10,6; sc; addi r3,r9,0; addi r4,r10,0; blr
  const SC = [0x39200005, 0x39400006, 0x44000002, 0x38690000, 0x388a0000, 0x4e800020]
  const HID0 = 0x0011c464
  const nada = () => 0

  it('con el vector del sistema: r9 y r10 como los deja, y SRR0 y SRR1', async () => {
    const p = await preparar(SC, nada)
    p.ponVector(VECTOR)
    p.dv.setUint32(SPR + 4 * 1008, HID0, true)
    p.dv.setUint32(p.LR, 0x80003000, true)
    expect(p.correr(INICIO) >>> 0).toBe(0x80003000)
    expect([p.r(3), p.r(4)]).toEqual([HID0, HID0 | 8])
    expect(p.dv.getUint32(SPR + 4 * 26, true)).toBe(INICIO + 12)
    expect(p.dv.getUint32(SPR + 4 * 27, true)).toBe(0x9032)
  })

  it('con el vector que dejan los parches de F-Zero GX (solo la vuelta), los registros no cambian', async () => {
    const p = await preparar(SC, nada)
    p.ponVector([0x4c000064, ...VECTOR.slice(1)])
    p.dv.setUint32(p.LR, 0x80003000, true)
    expect(p.correr(INICIO) >>> 0).toBe(0x80003000)
    expect([p.r(3), p.r(4)]).toEqual([5, 6])
  })

  it('con otro vector, la hace Dolphin', async () => {
    const p = await preparar(SC, nada)
    p.ponVector([VECTOR[0], VECTOR[1], VECTOR[2], VECTOR[3], VECTOR[4], 0x60000000, VECTOR[6]])
    p.dv.setUint32(p.LR, 0x80003000, true)
    expect(p.correr(INICIO) >>> 0).toBe(INICIO + 8)
    expect(p.err()).toBe(2)
    expect([p.r(9), p.r(10)]).toEqual([5, 6])
  })

  it('la DMA de la caché bloqueada, HID2 y el decrementador van a la función del hardware', async () => {
    // mtspr DMAU,r3; mtspr DMAL,r4; mtspr HID2,r5; mtspr DEC,r6; blr
    const p = await preparar([0x7c7ae3a6, 0x7c9be3a6, 0x7cb8e3a6, 0x7cd603a6, 0x4e800020], nada)
    p.ponR(3, 0x1234)
    p.ponR(4, 0x5678)
    p.ponR(5, 0x9abc)
    p.ponR(6, 0xdef0)
    p.dv.setUint32(p.LR, 0x80003000, true)
    expect(p.correr(INICIO) >>> 0).toBe(0x80003000)
    expect(p.dv.getUint32(SPR + 4 * 922, true)).toBe(0x1234)
    expect(p.escrituras).toEqual([[0xcc00f000 + 923, 0x5678, 0x100], [0xcc00f000 + 920, 0x9abc, 0x100], [0xcc00f000 + 22, 0xdef0, 0x100]])
  })

  it('sin la función en el núcleo, todo como antes', async () => {
    const p = await preparar(SC, nada, false)
    p.ponVector(VECTOR)
    p.dv.setUint32(p.LR, 0x80003000, true)
    expect(p.correr(INICIO) >>> 0).toBe(INICIO + 8)
    expect(p.err()).toBe(2)
  })
})

describe('la vuelta de una interrupción y WPAR, sin Dolphin (GameCube, v0.138.0)', () => {
  const nada = () => 0
  const TUBO = 0x68000

  it('rfi deja MSR y el PC como el procesador, y todos los registros en su sitio', async () => {
    // addi r3,r3,1; li r30,9; mtspr SRR0,r4; mtspr SRR1,r5; rfi
    const p = await preparar([0x38630001, 0x3bc00009, 0x7c9a03a6, 0x7cbb03a6, 0x4c000064], nada, true, { interrup: true })
    p.ponR(3, 7)
    p.ponR(4, 0x80004321)
    p.ponR(5, 0xffffffff)
    p.dv.setUint32(ESTADO + p.M.MSR, 0x0004a032, true)
    p.dv.setInt32(p.DC, 100, true)
    p.correr(INICIO)
    expect(p.err()).toBe(6)
    expect(p.dv.getUint32(ESTADO + p.M.PC, true)).toBe(0x80004321)
    expect(p.dv.getUint32(ESTADO + p.M.MSR, true)).toBe((((0x0004a032 & ~0x87c0ffff) | 0x87c0ffff) & 0xfffbffff) >>> 0)
    expect([p.r(3), p.r(30)]).toEqual([8, 9])
    expect(p.dv.getInt32(p.DC, true)).toBe(94)
  })

  it('rfi en una función llamada: no se sigue en quien la llamó, aunque el destino sea su vuelta', async () => {
    // mflr r31; bl f; li r3,1; mtlr r31; blr; f: mtspr SRR0,r4; mtspr SRR1,r5; rfi
    const p = await preparar([0x7fe802a6, 0x48000011, 0x38600001, 0x7fe803a6, 0x4e800020, 0x7c9a03a6, 0x7cbb03a6, 0x4c000064], nada, true, { interrup: true })
    p.ponR(3, 7)
    p.ponR(4, INICIO + 8)
    p.ponR(5, 0x9032)
    p.dv.setUint32(p.LR, 0x80003000, true)
    p.correr(INICIO)
    expect(p.err()).toBe(6)
    expect(p.dv.getUint32(ESTADO + p.M.PC, true)).toBe(INICIO + 8)
    expect(p.r(3)).toBe(7)
    expect(p.dv.getUint32(p.LR, true)).toBe(INICIO + 8)
  })

  it('WPAR se lee con la tubería vacía y al escribirla la vacía', async () => {
    // mtspr WPAR,r4; mfspr r3,WPAR; blr
    const p = await preparar([0x7c99e3a6, 0x7c79e2a6, 0x4e800020], nada, true, { interrup: true, fifoPtr: TUBO, fifoBase: TUBO + 64 })
    p.dv.setUint32(TUBO, TUBO + 64 + 12, true)
    p.ponR(4, 0x0c008001)
    p.dv.setUint32(p.LR, 0x80003000, true)
    expect(p.correr(INICIO) >>> 0).toBe(0x80003000)
    expect(p.dv.getUint32(SPR + 4 * 921, true)).toBe(0x0c008001)
    expect(p.r(3)).toBe(0x0c008000)
    expect(p.dv.getUint32(TUBO, true)).toBe(TUBO + 64)
    expect(p.dv.getInt32(p.DC, true)).toBe(96)
  })

  it('con el núcleo sin esto, los hace Dolphin', async () => {
    const p = await preparar([0x4c000064], nada)
    expect(p.correr(INICIO) >>> 0).toBe(INICIO)
    expect(p.err()).toBe(2)
    const q = await preparar([0x7c79e2a6, 0x4e800020], nada)
    expect(q.correr(INICIO) >>> 0).toBe(INICIO)
    expect(q.err()).toBe(2)
  })
})

describe('copias de varios bytes: lswi y stswi (GameCube, v0.130.0)', () => {
  const x = (rd: number, ra: number, nb: number, xo: number) => ((31 << 26) | (rd << 21) | (ra << 16) | ((nb & 31) << 11) | (xo << 1)) >>> 0
  const lswi = (rd: number, ra: number, nb: number) => x(rd, ra, nb, 597)
  const stswi = (rd: number, ra: number, nb: number) => x(rd, ra, nb, 725)
  const BLR = 0x4e800020
  const nada = () => 0
  const conDatos = async (palabras: number[], r3: number, r4: number) => {
    const p = await preparar(palabras, nada)
    p.dv.setUint32(p.LR, 0x80003000, true)
    p.ponR(3, r3)
    p.ponR(4, r4)
    for (let i = 0; i < 64; i++) p.dv.setUint8(RAM + 0x5000 + i, 0x80 + i)
    for (let i = 0; i < 64; i++) p.dv.setUint8(RAM + 0x6000 + i, 0xee)
    return p
  }

  it.each([1, 2, 3, 4, 7, 12, 13, 28, 32])('copia %i bytes, también desde una dirección sin alinear, y no toca el resto', async (n) => {
    const p = await conDatos([lswi(5, 3, n), stswi(5, 4, n), BLR], 0x80005001, 0x80006002)
    expect(p.correr(INICIO) >>> 0).toBe(0x80003000)
    const v = [...new Uint8Array(p.dv.buffer, RAM + 0x6000, 40)]
    expect(v).toEqual(v.map((_, i) => (i >= 2 && i < 2 + n ? 0x81 + i - 2 : 0xee)))
  })

  it('lo que falta del último registro queda a cero y del 31 se pasa al 0', async () => {
    // lswi r31,r3,7; mr r3,r31; mr r4,r0; blr
    const p = await conDatos([lswi(31, 3, 7), 0x7fe3fb78, 0x7c040378, BLR], 0x80005000, 0)
    p.correr(INICIO)
    expect(p.r(3)).toBe(0x80818283)
    expect(p.r(4)).toBe(0x84858600)
  })

  it('entre otros accesos con la misma base', async () => {
    // lwz r9,0(r3); lswi r5,r3,12; stw r9,16(r3); lwz r10,8(r3); add r3,r7,r10; blr
    const p = await conDatos([0x81230000, lswi(5, 3, 12), 0x91230010, 0x81430008, 0x7c675214, BLR], 0x80005000, 0)
    p.correr(INICIO)
    expect(p.r(3)).toBe((0x88898a8b * 2) >>> 0)
    expect(p.dv.getUint32(RAM + 0x5010)).toBe(0x80818283)
  })

  it('fuera de la memoria van por el hardware', async () => {
    const p = await conDatos([lswi(5, 3, 6), stswi(5, 4, 6), BLR], 0x80005000, 0xcc003010)
    p.correr(INICIO)
    expect(p.escrituras).toEqual([[0xcc003010, 0x80818283, 4], [0xcc003014, 0x84, 1], [0xcc003015, 0x85, 1]])
    const q = await conDatos([lswi(5, 3, 6), stswi(5, 4, 6), BLR], 0xcc003010, 0x80006000)
    q.correr(INICIO)
    expect([...new Uint8Array(q.dv.buffer, RAM + 0x6000, 7)]).toEqual([0x10, 0x10, 0x10, 0x10, 0x14, 0x15, 0xee])
  })
})
