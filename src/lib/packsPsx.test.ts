import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { deTexturasPsx, indicePsx, packPsx, texturaPsx } from './packsPsx'
import { EscritorZip, indiceZip, leerDeZip } from './zipFichero'

const P4 = 'texupload-P4-0123456789ABCDEF-00112233445566AA-64x256-8-16-32x48-P0-15.png'

describe('nombres de las texturas de DuckStation (v0.101.0)', () => {
  it('lee cada dato del nombre', () => {
    expect(texturaPsx(`a/b/${P4}`)).toEqual({ de: 'envio', modo: 'P4', suma: '0123456789ABCDEF', paleta: '00112233445566AA', ancho: 64, alto: 256, x: 8, y: 16, w: 32, h: 48, desde: 0, hasta: 15 })
    expect(texturaPsx('texpage-STP8-0123456789abcdef-00112233445566aa-256x256-0-0-256x256-P3-9.webp')).toMatchObject({ de: 'pagina', modo: 'STP8', suma: '0123456789ABCDEF', desde: 3, hasta: 9 })
    const directa = texturaPsx('texupload-C16-0123456789ABCDEF-64x32-0-0-64x32.jpg')
    expect(directa).toMatchObject({ modo: 'C16', w: 64, h: 32 })
    expect(directa).not.toHaveProperty('paleta')
    expect(texturaPsx('vram-write-00112233445566778899AABBCCDDEEFF.png')).toMatchObject({ de: 'imagen', suma: '00112233445566778899AABBCCDDEEFF' })
  })

  it('lo demás no es una textura', () => {
    for (const n of ['config.yaml', P4.replace('.png', '.txt'), P4.replace('P4', 'P5'), P4.replace('-00112233445566AA', ''), 'texupload-C16-0123456789ABCDEF-00112233445566AA-64x32-0-0-64x32.png', '0badf0000000060612345678.png']) expect(texturaPsx(n), n).toBeNull()
  })
})

describe('nombres con la paleta al revés o fuera de sitio (v0.105.0)', () => {
  it('no entran: el núcleo se salía de la memoria al sumarla', () => {
    const f = (nombre: string) => ({ nombre, metodo: 0, comprimido: 1, tam: 1, desde: 0 })
    const malos = ['P0-15', 'P20-5', 'P9-3', 'P16-20'].map((r) => f(P4.replace('P0-15', r)))
    expect(indicePsx(malos).n).toBe(1)
    expect(packPsx(malos.slice(1))).toBeNull()
    expect(indicePsx([f(P4.replace('-P4-', '-P8-').replace('P0-15', 'P200-255')), f(P4.replace('-P4-', '-P8-').replace('P0-15', 'P300-310'))]).n).toBe(1)
  })
})

describe('un pack de PlayStation (v0.104.0)', () => {
  const zip = new Uint8Array(readFileSync(resolve(__dirname, '../../tests/fixtures/prueba-psx-texturas.zip')))
  const entradas = () => indiceZip(async (a, b) => zip.slice(a, b), zip.length)
  const e = (nombre: string, desde = 0) => ({ nombre, metodo: 0, comprimido: 10, tam: 10, desde })

  it('se reconoce por sus nombres, con los códigos de sus carpetas', async () => {
    expect(packPsx((await entradas())!)).toEqual({ carpeta: 'Pack de prueba/SLUS-00000/replacements/A/', imagenes: 4, codigos: ['SLUS00000'] })
    expect(packPsx([e('a/foto.png'), e('config.yaml'), e('vram-write-00112233445566778899AABBCCDDEEFF.png')])).toBeNull()
    expect(packPsx([e(`SCES_123.45/${P4}`), e(`SLES-54321/${P4}`)])?.codigos).toEqual(['SCES12345', 'SLES54321'])
  })

  it('de un comprimido solo entra lo que sirve', () => {
    for (const n of [`a/${P4}`, 'a/config.yaml', 'vram-write-00112233445566778899AABBCCDDEEFF.png']) expect(deTexturasPsx(n), n).toBe(true)
    for (const n of ['a/leeme.txt', 'a/foto.png', `__MACOSX/a/${P4}`, `a/._${P4}`]) expect(deTexturasPsx(n), n).toBe(false)
  })

  it('el índice va por orden de la suma, con las de página detrás y sin repetidas', () => {
    const otra = 'texupload-STP8-0000000000000002-00112233445566AA-64x256-0-0-128x64-P3-200.png'
    const directa = 'texpage-C16-FFFFFFFF00000001-256x256-32-186-54x38.png'
    const i = indicePsx([e(`x/${directa}`, 7), e(`x/${P4}`, 8), e(`y/${P4}`, 9), e(`x/${otra}`, 10), e('x/foto.png')])
    expect([i.n, i.envios]).toEqual([3, 2])
    expect([...i.alto]).toEqual([0, 0x01234567, 0xffffffff])
    expect([...i.bajo]).toEqual([2, 0x89abcdef, 1])
    expect([...i.modo]).toEqual([5, 0, 2])
    expect([...i.desde, ...i.hasta]).toEqual([3, 0, 0, 200, 15, 255])
    expect([...i.caja]).toEqual([0, 0, 128, 64, 8, 16, 32, 48, 32, 186, 54, 38])
    expect([...i.donde]).toEqual([10, 8, 7])
    expect([i.paletaAlto[1], i.paletaBajo[1]]).toEqual([0x00112233, 0x445566aa])
  })
})

it('un pack de más de 65.535 imágenes y de más de 4 GB: el .zip que escribe la app se vuelve a leer', async () => {
  // Como si ya llevara 5 GB: solo se guarda lo que viene después
  const base = 5_000_000_000
  let hasta = 0
  const b = new Uint8Array(24 << 20)
  const z = new EscritorZip((t, en) => {
    b.set(t, en - base)
    hasta = en + t.length
  })
  z.tam = base
  const N = 70_000
  for (let i = 0; i < N; i++) z.anadir(`r/${P4.replace('01234567', i.toString(16).padStart(8, '0'))}`, Uint8Array.of(i & 255, i >> 8), 0)
  z.acabar()
  expect(z.tam).toBe(hasta)
  const leer = async (x: number, y: number) => b.slice(x - base, y - base)
  const e = (await indiceZip(leer, hasta))!
  const ind = indicePsx(e)
  expect([ind.n, packPsx(e)?.imagenes]).toEqual([N, N])
  const k = 69_999
  expect([ind.alto[k], ind.donde[k] > base]).toEqual([k, true])
  expect([...(await leerDeZip(leer, { nombre: '', metodo: ind.metodo[k], comprimido: ind.ocupa[k], tam: 0, desde: ind.donde[k] }))]).toEqual([k & 255, k >> 8 & 255])
}, 30_000)
