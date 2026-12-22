import { afterEach, describe, expect, it, vi } from 'vitest'
import { aVita, leerConTrozos } from './nucleoVita'
import { bit } from './botones'

describe('PS Vita', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('cada botón cae en el suyo de la consola', () => {
    const casos = { B: 0x4000, A: 0x2000, Y: 0x8000, X: 0x1000, L: 0x100, R: 0x200, SELECT: 0x1, START: 0x8 } as const
    for (const [b, v] of Object.entries(casos)) expect(aVita(bit(b as keyof typeof casos)), b).toBe(v)
    expect(aVita(bit('B') | bit('START'))).toBe(0x4008)
    expect(aVita(1 << 20)).toBe(0)
  })

  it('lee el juego por trozos grandes y da siempre lo que hay en el fichero', () => {
    const TAM = 700_001
    const datos = new Uint8Array(TAM).map((_, i) => (i * 7 + (i >> 8)) & 0xff)
    let lecturas = 0
    // En lugar de un Blob: un trozo recuerda dónde empieza y dónde acaba
    const fichero = { slice: (a: number, b: number) => ({ a, b: Math.min(b, TAM) }) }
    vi.stubGlobal(
      'FileReaderSync',
      class {
        readAsArrayBuffer(t: { a: number; b: number }) {
          lecturas++
          return datos.slice(t.a, t.b).buffer
        }
      },
    )
    const s = { node: { size: TAM, contents: fichero as unknown as Blob } }
    const leer = (posicion: number, largo: number) => {
      const a = new Uint8Array(largo + 4)
      const n = leerConTrozos(s, a, 2, largo, posicion)
      expect([...a.subarray(2, 2 + n)]).toEqual([...datos.subarray(posicion, posicion + n)])
      return n
    }
    for (let i = 0; i < 100; i++) expect(leer(i * 1000, 1000)).toBe(1000)
    expect(lecturas).toBe(1)
    expect(leer(262_100, 200)).toBe(200)
    expect(lecturas).toBe(2)
    // Una lectura grande, de una vez; y el final del fichero, solo lo que queda
    expect(leer(10, 600_000)).toBe(600_000)
    expect(leer(TAM - 50, 400)).toBe(50)
    expect(leer(TAM, 10)).toBe(0)
    expect(leer(TAM + 10, 10)).toBe(0)
  })
})
