import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { medidaImagen, ResumenPack, texturaPsx } from './packsPsx'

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

describe('medidas de una imagen por sus primeros bytes', () => {
  const con = (n: number, ...datos: [number, number[]][]) => {
    const b = new Uint8Array(n)
    for (const [i, d] of datos) b.set(d, i)
    return b
  }
  const letras = (t: string) => [...t].map((c) => c.charCodeAt(0))
  it('PNG, DDS, WebP y JPEG', () => {
    const rar = readFileSync(resolve(__dirname, '../../tests/fixtures/prueba-psx-texturas.rar'))
    const png = rar.subarray(rar.indexOf(Buffer.from([0x89, 0x50, 0x4e, 0x47])))
    expect(medidaImagen(png)).toEqual({ w: 256, h: 256 })
    expect(medidaImagen(con(40, [0, letras('DDS ')], [12, [0x40, 0, 0, 0]], [16, [0x80, 1, 0, 0]]))).toEqual({ w: 384, h: 64 })
    expect(medidaImagen(con(40, [0, letras('RIFF')], [8, letras('WEBPVP8X')], [24, [255, 1, 0, 127, 0, 0]]))).toEqual({ w: 512, h: 128 })
    // VP8L: 14 bits de ancho y 14 de alto, menos uno
    expect(medidaImagen(con(40, [0, letras('RIFF')], [8, letras('WEBPVP8L')], [21, [255, 0xc0, 15, 0]]))).toEqual({ w: 256, h: 64 })
    expect(medidaImagen(con(40, [0, letras('RIFF')], [8, letras('WEBPVP8 ')], [26, [0, 2, 0, 1]]))).toEqual({ w: 512, h: 256 })
    expect(medidaImagen(con(60, [0, [0xff, 0xd8, 0xff, 0xe0, 0, 16]], [20, [0xff, 0xc0, 0, 17, 8, 1, 0, 2, 0]]))).toEqual({ w: 512, h: 256 })
    expect(medidaImagen(con(40))).toBeNull()
    expect(medidaImagen(con(4))).toBeNull()
  })
})

describe('ResumenPack', () => {
  it('cuenta lo que lleva y lo dice en pocas líneas', () => {
    const r = new ResumenPack()
    expect(r.anadir('SLUS-1/config.yaml', 100)).toBe('texto')
    r.texto('SLUS-1/config.yaml', 'Aliases: 3\n')
    expect(r.anadir(`SLUS-1/${P4}`, 1 << 20)).toBe('medidas')
    r.medidas(`SLUS-1/${P4}`, { w: 128, h: 192 })
    for (let i = 0; i < 60; i++) r.anadir(`SLUS-1/${P4.replace('0123', String(1000 + i))}`, 1 << 20)
    expect(r.anadir('__MACOSX/SLUS-1/._x.png', 9)).toBeNull()
    expect(r.anadir('otra/foto.png', 9)).toBeNull()
    r.cortado = true
    expect(r.texturas).toBe(61)
    const t = r.toString()
    for (const x of ['Ficheros: 63 (61 MB sin comprimir), sin acabar', 'Tipos: envio P4: 61, imagen con otro nombre: 1', 'Aumento: x4: 1', 'Extensiones: png: 62, yaml: 1', 'SLUS-1/: 62', '--- SLUS-1/config.yaml\nAliases: 3']) expect(t).toContain(x)
    // De cada tipo, el primero y el 50, no una lista interminable
    expect(t.match(/texupload-P4/g)).toHaveLength(2)
  })
})
