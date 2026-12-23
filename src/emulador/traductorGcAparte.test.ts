import { describe, expect, it } from 'vitest'
import { Casillas, casillaDe, porCasilla } from './traductorGc'
import { TraductorAparte } from './traductorGcAparte'

/** Un DOL con las palabras dadas en 0x80003100 */
function dolCon(palabras: number[]): Uint8Array {
  const dol = new Uint8Array(0x100 + palabras.length * 4)
  const v = new DataView(dol.buffer)
  v.setUint32(0x00, 0x100)
  v.setUint32(0x48, 0x80003100)
  v.setUint32(0x90, palabras.length * 4)
  v.setUint32(0xe0, 0x80003100)
  palabras.forEach((p, i) => v.setUint32(0x100 + i * 4, p))
  return dol
}

/** El traductor en su hilo, con un hilo de mentira que apunta lo que se le manda */
async function conHiloDeMentira() {
  const GC = (await import('../../public/nucleos/traductor-gc.js' as string)).default
  const memoria = new WebAssembly.Memory({ initial: 8 })
  const dol = dolCon([0x4e800020, 0x4e800020])
  const HEAPU8 = new Uint8Array(memoria.buffer)
  HEAPU8.set(dol, 0x1000)
  const regiones: [number, number, number][] = []
  const m = {
    HEAPU8,
    HEAPU32: new Uint32Array(memoria.buffer),
    wasmMemory: memoria,
    _gc_dol_tam: () => dol.length,
    _gc_dol: () => 0x1000,
    _gc_tr_ram: () => 0x10000,
    _gc_tr_preparar: () => 0x8000,
    _gc_tr_mapa: () => 0x9000,
    _gc_tr_spr: () => 0x7000,
    _gc_tr_excepciones: () => 0x6000,
    _gc_tr_region: (dir: number, tam: number, que: number) => {
      regiones.push([dir >>> 0, tam, que])
      return 0
    },
  }
  const mandados: { tipo: string; pc?: number }[] = []
  const hilo = { postMessage: (x: { tipo: string }) => mandados.push(x), terminate: () => {}, onmessage: null as null | ((e: { data: unknown }) => void), onerror: null }
  const t = TraductorAparte.iniciar(m as never, GC, { raiz: '/', sinModulos: true, crearHilo: () => hilo as never })
  const interno = t as unknown as { continuacion(pc: number): number; cambiaronModulos(): void }
  const llega = async (data: unknown) => {
    hilo.onmessage!({ data })
    for (let i = 0; i < 5; i++) await Promise.resolve()
  }
  return { interno, mandados, regiones, llega }
}

describe('continuaciones pedidas mientras se traduce su módulo (GameCube, v0.95.3)', () => {
  const PC = 0x80003104
  it('si entretanto se pone el módulo, Dolphin puede volver a pedirla', async () => {
    const { interno, mandados, regiones, llega } = await conHiloDeMentira()
    expect(interno.continuacion(PC)).toBe(2)
    interno.cambiaronModulos() // llega el módulo que la contiene
    await llega({ tipo: 'sinContinuacion', pc: PC })
    // Se quita la marca de «pedida» de esa palabra en el mapa de Dolphin
    expect(regiones).toContainEqual([PC, 4, 3])
    expect(interno.continuacion(PC)).toBe(2)
    expect(mandados.filter((x) => x.tipo === 'continuacion')).toHaveLength(2)
  })

  it('si no ha cambiado nada, no se vuelve a pedir', async () => {
    const { interno, mandados, regiones, llega } = await conHiloDeMentira()
    interno.continuacion(PC)
    await llega({ tipo: 'sinContinuacion', pc: PC })
    expect(regiones).toHaveLength(0)
    expect(interno.continuacion(PC)).toBe(0)
    expect(mandados.filter((x) => x.tipo === 'continuacion')).toHaveLength(1)
  })
})

describe('las casillas de un módulo que el juego quita (GameCube, v0.106.0)', () => {
  // Un mapa de Dolphin con una página: la de 0x80010000, en 0x4000
  const preparar = () => {
    const HEAPU32 = new Uint32Array(0x2000)
    const m = { HEAPU32, _gc_tr_mapa: () => 0 }
    HEAPU32[0x10] = 0x4000
    const tabla = new WebAssembly.Table({ element: 'anyfunc', initial: 10 })
    const f = new WebAssembly.Instance(new WebAssembly.Module(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 3, 2, 1, 0, 7, 5, 1, 1, 102, 0, 0, 10, 4, 1, 2, 0, 11]))).exports.f as () => void
    const poner = (dir: number, k: number) => {
      HEAPU32[(0x4000 + (dir & 0xffc)) >>> 2] = k
      tabla.set(k, f)
    }
    return { m, tabla, poner, c: new Casillas(tabla) }
  }

  it('se vacían, salen del mapa las que siguen en él y sirven para el siguiente', () => {
    const { m, tabla, poner, c } = preparar()
    const base = c.pedir(3)
    expect(base).toBe(10)
    const mapa: [number, number][] = [[0x80010008, 12], [0x80010000, 10], [0x80010004, 11]]
    c.apuntar('a', base, porCasilla(mapa, base, 3))
    for (const [dir, k] of mapa) poner(dir, k)
    // Una continuación suya, y otra del ejecutable que no se toca
    const cont = c.pedir(1)
    c.apuntar('a', cont, [0x80010010])
    poner(0x80010010, cont)
    const dol = c.pedir(1)
    poner(0x80010020, dol)
    // Otra traducción ocupa ya una de sus direcciones: se queda
    poner(0x80010004, dol)
    c.soltar(m, 'a')
    expect([0x80010000, 0x80010004, 0x80010008, 0x80010010, 0x80010020].map((d) => casillaDe(m, d))).toEqual([0, dol, 0, 0, dol])
    expect([10, 11, 12, cont].map((k) => tabla.get(k))).toEqual([null, null, null, null])
    expect(tabla.get(dol)).not.toBeNull()
    // Lo que deja sirve para otros, sin que la tabla crezca
    const antes = tabla.length
    expect(c.pedir(2)).toBe(10)
    expect(c.pedir(1)).toBe(12)
    expect(c.pedir(1)).toBe(cont)
    expect(tabla.length).toBe(antes)
    expect(c.pedir(1)).toBe(antes)
    // Quitarlo otra vez no hace nada
    c.soltar(m, 'a')
  })
})
