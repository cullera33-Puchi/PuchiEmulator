import { crc32 } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { juntarPartes, parteDe } from './comprimidos'
import { packsElegidos } from './packsTexturas'
import { codigosDe, deTexturas, nombraTexturas } from './texturasPsp'
import { EscritorZip, indiceZip, leerDeZip } from './zipFichero'

const f = (nombre: string, largo = 1) => new File([new Uint8Array(largo)], nombre)

describe('partes de un comprimido (v0.100.0)', () => {
  it('reconoce los nombres de las partes', () => {
    expect(parteDe('Pack.rar')).toEqual({ base: 'pack.rar', parte: 1 })
    expect(parteDe('Pack.7Z')).toEqual({ base: 'pack.7z', parte: 1 })
    expect(parteDe('Pack.part02.rar')).toEqual({ base: 'pack.part', parte: 2 })
    expect(parteDe('Pack.7z.003')).toEqual({ base: 'pack.7z.', parte: 3 })
    expect(parteDe('Pack.r00')).toEqual({ base: 'pack.rar', parte: 2 })
    expect(parteDe('Pack.s01')).toEqual({ base: 'pack.rar', parte: 103 })
    expect(parteDe('Pack.zip')).toBeNull()
    // Los juegos de la app no son partes: «.z64» y «.v64» lo parecían
    for (const x of ['iso', 'z64', 'v64', 'n64', 'gba', 'nds', '3ds', 'cue', 'bin', 'cso', 'pbp', 'sbi']) expect(parteDe(`juego.${x}`), x).toBeNull()
  })

  it('junta las partes en orden y dice las que faltan', () => {
    const r = juntarPartes([f('a.part3.rar', 3), f('juego.iso'), f('a.part1.rar', 1), f('b.r00'), f('b.rar'), f('c.7z')])
    expect(r.resto.map((x) => x.name)).toEqual(['juego.iso'])
    expect(r.comprimidos.map((c) => [c.nombre, c.partes.map((p) => p.name), c.faltan])).toEqual([
      ['a.part1.rar', ['a.part1.rar', 'a.part3.rar'], [2]],
      ['b.rar', ['b.rar', 'b.r00'], []],
      ['c.7z', ['c.7z'], []],
    ])
    expect(r.comprimidos[0].tam).toBe(4)
    // Sin la primera
    expect(juntarPartes([f('a.part2.rar')]).comprimidos[0].faltan).toEqual([1])
  })

  it('separa los packs posibles de lo demás', () => {
    const r = packsElegidos([f('x.zip'), f('y.iso'), f('z.part1.rar'), f('z.part2.rar')])
    expect(r.packs.map((p) => p.nombre)).toEqual(['x.zip', 'z.part1.rar'])
    expect(r.resto.map((x) => x.name)).toEqual(['y.iso'])
  })
})

describe('lo que se saca de un pack', () => {
  it('imágenes y .ini, sin lo que añaden los Mac', () => {
    expect(['a/textures.ini', 'a/B.PNG', 'x.dds', 'y.ktx2', 'otro.ini'].every(deTexturas)).toBe(true)
    expect(['leeme.txt', '__MACOSX/a/textures.ini', 'a/._b.png', '.oculta/b.png'].some(deTexturas)).toBe(false)
    expect(nombraTexturas('ULES01523/Textures.ini')).toBe(true)
    expect(nombraTexturas('x/0badf0000000060612345678.png')).toBe(true)
    expect(nombraTexturas('fotos/playa.png')).toBe(false)
    expect(codigosDe('PSP/TEXTURES/ules01523/a.png ULUS10512 ULES01523')).toEqual(['ULES01523', 'ULUS10512'])
  })
})

describe('EscritorZip (v0.100.0)', () => {
  const datos = (n: number) => Uint8Array.from({ length: 100 + n }, (_, i) => (i * 7 + n) & 255)

  /** Un .zip que empieza en `desde`, como si antes hubiera otros ficheros: solo se guarda lo escrito */
  async function comprobar(desde: number, cuantos: number) {
    const trozos: { en: number; t: Uint8Array }[] = []
    const z = new EscritorZip((t, en) => trozos.push({ en, t: t.slice() }))
    z.tam = desde
    for (let i = 0; i < cuantos; i++) z.anadir(`carpeta/ñ${i}.png`, datos(i % 50), crc32(datos(i % 50)))
    z.acabar()
    const todo = new Uint8Array(z.tam - desde)
    for (const { en, t } of trozos) todo.set(t, en - desde)
    const leer = async (a: number, b: number) => todo.slice(Math.max(0, a - desde), b - desde)
    const indice = await indiceZip(leer, z.tam)
    expect(indice?.length).toBe(cuantos)
    for (const i of [0, cuantos - 1]) {
      expect(indice![i]).toMatchObject({ nombre: `carpeta/ñ${i}.png`, metodo: 0, tam: 100 + (i % 50) })
      expect(await leerDeZip(leer, indice![i])).toEqual(datos(i % 50))
    }
    return todo
  }

  it('lo que escribe se vuelve a leer', async () => void (await comprobar(0, 3)))
  it('con más de 4 GB por delante', async () => void (await comprobar(5_000_000_000, 3)))
  it('con más de 65.535 ficheros', async () => void (await comprobar(0, 66_000)), 30_000)
})
