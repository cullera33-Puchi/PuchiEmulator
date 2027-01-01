import { afterEach, describe, expect, it, vi } from 'vitest'
import { aVita, leerConTrozos, leerListaVita, NucleoVita, ponerListaVita, programasDeLista } from './nucleoVita'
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

  it('la lista de sombreadores va y vuelve sin los ya traducidos', () => {
    const disco = () => {
      const ficheros = new Map<string, Uint8Array>()
      const hijos = (d: string) => new Set([...ficheros.keys()].filter((f) => f.startsWith(`${d}/`)).map((f) => f.slice(d.length + 1).split('/')[0]))
      return {
        ficheros,
        mkdirTree: () => undefined,
        writeFile: (r: string, d: Uint8Array) => void ficheros.set(r, d),
        analyzePath: (r: string) => ({ exists: ficheros.has(r) || hijos(r).size > 0 }),
        readdir: (r: string) => ['.', '..', ...hijos(r)],
        stat: (r: string) => ({ mode: ficheros.has(r) ? 0 : 1 }),
        isDir: (m: number) => m === 1,
        readFile: (r: string) => ficheros.get(r)!,
      }
    }
    const a = disco()
    expect(leerListaVita(a)).toBeNull()
    const base = '/r/cache/shaders/PCSE00000/eboot.bin'
    const gxp = `${base}/gxp-${'0a'.repeat(32)}.dat`
    a.ficheros.set(`${base}/v27ns-${'0a'.repeat(32)}.frag`, new Uint8Array([9]))
    a.ficheros.set(gxp, new Uint8Array([4, 5]))
    expect(leerListaVita(a)).toBeNull()
    a.ficheros.set(`${base}/hashs.dat`, new Uint8Array([1, 2, 3]))
    const b = disco()
    ponerListaVita(b, leerListaVita(a)!)
    expect([...b.ficheros].sort().map(([r, d]) => [r, ...d])).toEqual([[gxp, 4, 5], [`${base}/hashs.dat`, 1, 2, 3]])
    // Cuántos lleva, y la marca de la variante que descarta una cara (v0.195.0)
    a.ficheros.set(`${base}/hashs.dat`, new Uint8Array(32 + 68 * 3))
    a.ficheros.set(`${base}/v27nm-side.frag`, new Uint8Array(0))
    expect(programasDeLista(leerListaVita(a)!)).toBe(3)
    ponerListaVita(b, leerListaVita(a)!)
    expect(b.ficheros.has(`${base}/v27nm-side.frag`)).toBe(true)

    // Lo que se entrega se va a otro hilo con su memoria: la segunda vez tiene que estar entera (v0.219.0)
    const nucleo = Object.assign(Object.create(NucleoVita.prototype) as NucleoVita, { m: { FS: a, _pv_medida: () => 3 }, listaLeida: [], programasLeidos: -1 })
    const [primera] = nucleo.leerSombreadores()
    const largo = primera.datos.length
    structuredClone(primera.datos, { transfer: [primera.datos.buffer as ArrayBuffer] })
    expect(primera.datos.length).toBe(0)
    expect(nucleo.leerSombreadores()[0].datos.length).toBe(largo)
  })
})
