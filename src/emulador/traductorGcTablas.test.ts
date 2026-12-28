import { Worker } from 'node:worker_threads'
import { describe, expect, it } from 'vitest'

/**
 * GameCube (v0.172.0): Super Mario Sunshine cerraba la app al arrancar. En sus datos, detrás de la tabla de saltos de un
 * switch viene la de otro, y se tomaban por una sola; y tiene funciones con más de mil comparaciones seguidas, que agotaban
 * la pila del hilo del traductor (512 KB en Safari)
 */
const INICIO = 0x80003100
const TABLA = 0x80200000
const RAM = 0x100000
const ESTADO = 0x80000
const D = (op: number, rd: number, ra: number, d: number) => ((op << 26) | (rd << 21) | (ra << 16) | (d & 0xffff)) >>> 0
const BLR = 0x4e800020
const li = (rd: number, x: number) => D(14, rd, 0, x)

function dolCon(palabras: number[], datos: number[] = []): Uint8Array {
  const dol = new Uint8Array(0x100 + (palabras.length + datos.length) * 4)
  const v = new DataView(dol.buffer)
  v.setUint32(0x00, 0x100)
  v.setUint32(0x48, INICIO)
  v.setUint32(0x90, palabras.length * 4)
  if (datos.length) {
    v.setUint32(0x1c, 0x100 + palabras.length * 4)
    v.setUint32(0x64, TABLA)
    v.setUint32(0xac, datos.length * 4)
  }
  v.setUint32(0xe0, INICIO)
  ;[...palabras, ...datos].forEach((p, i) => v.setUint32(0x100 + i * 4, p))
  return dol
}

async function preparar(dol: Uint8Array, datos: number[] = []) {
  const GC = (await import('../../public/nucleos/traductor-gc.js' as string)).default
  GC.gen.ponerBases({ ram: RAM, estado: ESTADO, mapa: 0x90000, spr: 0x70000, exc: 0x60000, l1: 0x1900000, l1tam: 0x40000 })
  const M = GC.gen.M
  const memoria = new WebAssembly.Memory({ initial: 416 })
  const dv = new DataView(memoria.buffer)
  datos.forEach((x, i) => dv.setUint32(RAM + (TABLA & 0x1ffffff) + 4 * i, x))
  const ay = new WebAssembly.Instance(new WebAssembly.Module(GC.ayudasWasm), {}).exports
  const env = { mem: memoria, fmaD: ay.fma_d, fmaS: ay.fma_s, tiempo: () => 0, fifo: () => {}, mmioL: () => 0, mmioE: () => {} }
  const tr = GC.traductor.traducir(GC.entorno.imagen(dol), { dolphin: true })
  GC.traductor.ponerEnMapa(memoria, tr.mapa)
  const inst = new WebAssembly.Instance(new WebAssembly.Module(tr.bytes), { env })
  const correr = (r3: number) => {
    dv.setUint32(ESTADO + M.MSR, 0xb032, true)
    dv.setInt32(ESTADO + M.DC, 100000, true)
    dv.setInt32(ESTADO + M.ERR, 0, true)
    dv.setUint32(ESTADO + M.LR, 0x80003000, true)
    dv.setUint32(ESTADO + M.GPR + 12, r3, true)
    const pc = (inst.exports.correr as (pc: number) => number)(INICIO) >>> 0
    return [pc, dv.getInt32(ESTADO + M.GPR + 12, true)]
  }
  return { correr, estad: tr.estad as { instrucciones: number } }
}

const cadena = (n: number) => {
  const palabras: number[] = []
  // cmpwi r3,i; beq caso i. Detrás, li r3,-1; blr, y los casos: li r3,2i; blr
  for (let i = 0; i < n; i++) palabras.push(D(11, 0, 3, i), 0x41820000 | ((2 * n + 2 + 2 * i - (2 * i + 1)) * 4))
  palabras.push(li(3, -1), BLR)
  for (let i = 0; i < n; i++) palabras.push(li(3, 2 * i), BLR)
  return palabras
}

describe('tablas de saltos y cadenas de comparaciones (GameCube, v0.172.0)', () => {
  it('de una tabla con otra detrás solo se toman los casos del switch', async () => {
    const palabras: number[] = []
    const datos: number[] = []
    // cmplwi r3,n-1; bgt fin; lis r4,TABLA; addi r4,r4,sitio; slwi r0,r3,2; lwzx r0,r4,r0; mtctr r0; bctr; los casos; fin
    const conSwitch = (n: number, valor: (i: number) => number[], fin: number[]) => {
      const largo = valor(0).length + 1
      palabras.push(D(10, 0, 3, n - 1), 0x41810000 | ((7 + n * largo) * 4), D(15, 4, 0, TABLA >>> 16), D(14, 4, 4, datos.length * 4))
      palabras.push(0x5460103a, 0x7c04002e, 0x7c0903a6, 0x4e800420)
      for (let i = 0; i < n; i++) {
        datos.push(INICIO + palabras.length * 4)
        palabras.push(...valor(i), BLR)
      }
      palabras.push(...fin)
    }
    // Lo que no es del primero lo hace otra función, con su propio switch: mflr r31; addi r3,r3,-4; bl; mtlr r31; blr
    conSwitch(4, (i) => [li(3, 100 + i)], [0x7fe802a6, D(14, 3, 3, -4), 0x48000001 | (3 * 4), 0x7fe803a6, BLR])
    conSwitch(60, (i) => [li(3, 200 + i), D(14, 3, 3, 1), D(14, 3, 3, 1)], [li(3, -1), BLR])
    const { correr, estad } = await preparar(dolCon(palabras, datos), datos)
    for (let i = 0; i < 4; i++) expect(correr(i)).toEqual([0x80003000, 100 + i])
    for (const i of [0, 1, 59]) expect(correr(4 + i)).toEqual([0x80003000, 202 + i])
    expect(correr(64)).toEqual([0x80003000, -1])
    // Antes, la primera función llevaba también los 60 casos de la segunda: 569 instrucciones traducidas en lugar de 385
    expect(estad.instrucciones).toBeLessThan(palabras.length * 1.5)
  })

  it('una función con miles de comparaciones seguidas da lo mismo', async () => {
    const { correr } = await preparar(dolCon(cadena(2500)))
    for (const i of [0, 1, 700, 2499]) expect(correr(i)).toEqual([0x80003000, 2 * i])
    expect(correr(5000)).toEqual([0x80003000, -1])
  })

  it('y se traduce con la pila de un hilo de Safari', async () => {
    const codigo = `
      const { workerData, parentPort } = require('node:worker_threads')
      import(workerData.ruta).then(({ default: GC }) => {
        const tr = GC.traductor.traducir(GC.entorno.imagen(workerData.dol), { dolphin: true })
        parentPort.postMessage(tr.bytes.length)
      }, (e) => { throw e })`
    const bytes = await new Promise<number>((ok, mal) => {
      const w = new Worker(codigo, {
        eval: true,
        workerData: { ruta: new URL('../../public/nucleos/traductor-gc.js', import.meta.url).href, dol: dolCon(cadena(1700)) },
        resourceLimits: { stackSizeMb: 0.5 },
      })
      w.once('message', ok)
      w.once('error', mal)
    })
    expect(bytes).toBeGreaterThan(1000)
  })
})
