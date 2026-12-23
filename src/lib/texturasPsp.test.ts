import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { deflateRawSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { deOtraVersion, escalaMaxima, juegosParaElPack, reconocerTexturas } from './texturasPsp'
import { indiceZip, leerDeZip, type LeerTrozo } from './zipFichero'

const deBytes =
  (b: Uint8Array): LeerTrozo =>
  async (desde, hasta) =>
    b.slice(desde, hasta)

/** Un .zip hecho a mano; con `zip64`, los tamaños y el índice como en los de más de 4 GB */
function zip(ficheros: Record<string, string>, zip64 = false): Uint8Array {
  const t = new TextEncoder()
  const trozos: Buffer[] = []
  const indice: Buffer[] = []
  let en = 0
  for (const [nombre, texto] of Object.entries(ficheros)) {
    const n = Buffer.from(t.encode(nombre))
    const d = deflateRawSync(Buffer.from(texto))
    const cabecera = Buffer.alloc(30)
    cabecera.writeUInt32LE(0x04034b50, 0)
    cabecera.writeUInt16LE(8, 8)
    cabecera.writeUInt16LE(n.length, 26)
    const extra = Buffer.alloc(zip64 ? 28 : 0)
    if (zip64) {
      extra.writeUInt16LE(1, 0)
      extra.writeUInt16LE(24, 2)
      extra.writeBigUInt64LE(BigInt(texto.length), 4)
      extra.writeBigUInt64LE(BigInt(d.length), 12)
      extra.writeBigUInt64LE(BigInt(en), 20)
    }
    const c = Buffer.alloc(46)
    c.writeUInt32LE(0x02014b50, 0)
    c.writeUInt16LE(8, 10)
    c.writeUInt32LE(zip64 ? 0xffffffff : d.length, 20)
    c.writeUInt32LE(zip64 ? 0xffffffff : texto.length, 24)
    c.writeUInt16LE(n.length, 28)
    c.writeUInt16LE(extra.length, 30)
    c.writeUInt32LE(zip64 ? 0xffffffff : en, 42)
    indice.push(c, n, extra)
    trozos.push(cabecera, n, d)
    en += 30 + n.length + d.length
  }
  const largo = indice.reduce((s, b) => s + b.length, 0)
  const n = Object.keys(ficheros).length
  const fin = Buffer.alloc(22)
  fin.writeUInt32LE(0x06054b50, 0)
  fin.writeUInt16LE(zip64 ? 0xffff : n, 10)
  fin.writeUInt32LE(zip64 ? 0xffffffff : largo, 12)
  fin.writeUInt32LE(zip64 ? 0xffffffff : en, 16)
  const grande: Buffer[] = []
  if (zip64) {
    const g = Buffer.alloc(76)
    g.writeUInt32LE(0x06064b50, 0)
    g.writeBigUInt64LE(BigInt(n), 32)
    g.writeBigUInt64LE(BigInt(largo), 40)
    g.writeBigUInt64LE(BigInt(en), 48)
    g.writeUInt32LE(0x07064b50, 56)
    g.writeBigUInt64LE(BigInt(en + largo), 64)
    grande.push(g)
  }
  return new Uint8Array(Buffer.concat([...trozos, ...indice, ...grande, fin]))
}

const mirar = (b: Uint8Array, serie?: string) => reconocerTexturas(deBytes(b), b.length, serie)
const INI = '[games]\nULUS10512 = textures.ini\n[options]\nhash = xxh32\n'

describe('leer un .zip por trozos (v0.90.0)', () => {
  it.each([false, true])('encuentra y descomprime cada fichero (ZIP64: %s)', async (zip64) => {
    const b = zip({ 'a/uno.txt': 'hola '.repeat(100), 'dos.txt': 'adiós' }, zip64)
    const i = (await indiceZip(deBytes(b), b.length))!
    expect(i.map((e) => e.nombre)).toEqual(['a/uno.txt', 'dos.txt'])
    expect(new TextDecoder().decode(await leerDeZip(deBytes(b), i[0]))).toBe('hola '.repeat(100))
    expect(new TextDecoder().decode(await leerDeZip(deBytes(b), i[1]))).toBe('adiós')
  })
  it('un fichero que no es un .zip, o cortado, no pasa', async () => {
    expect(await indiceZip(deBytes(new Uint8Array(100)), 100)).toBeNull()
    expect(await indiceZip(deBytes(new Uint8Array(4)), 4)).toBeNull()
    const b = zip({ 'a.txt': 'x' })
    b.fill(0, b.length - 22 - 51, b.length - 22 - 47)
    expect(await indiceZip(deBytes(b), b.length)).toBeNull()
  })
})

describe('packs de texturas en HD de PSP (v0.90.0)', () => {
  it('el de prueba: su carpeta, sus imágenes sin lo que añade el Mac y los códigos que nombra', async () => {
    const b = new Uint8Array(readFileSync(resolve(__dirname, '../../tests/fixtures/prueba-psp-texturas.zip')))
    expect(await mirar(b)).toEqual({ carpeta: 'Pack de prueba/ULUS00000/', imagenes: 2, codigos: ['ULUS00000'] })
  })
  it('en la raíz, y con varias carpetas, la del código del juego', async () => {
    expect(await mirar(zip({ 'textures.ini': INI, 'a.png': 'x' }))).toEqual({ carpeta: '', imagenes: 1, codigos: ['ULUS10512'] })
    const dos = zip({ 'ULUS10512/textures.ini': INI, 'ULUS10512/a.png': 'x', 'ULES01523/Textures.INI': '[options]', 'ULES01523/a.dds': 'x', 'ULES01523/b/c.ktx2': 'x' })
    expect(await mirar(dos, 'ULES01523')).toEqual({ carpeta: 'ULES01523/', imagenes: 2, codigos: ['ULES01523'] })
    expect((await mirar(dos))!.carpeta).toBe('ULUS10512/')
  })
  it('sin textures.ini, solo si las imágenes llevan el código de la textura', async () => {
    expect(await mirar(zip({ 'ULES01523/09a1b2c30000080812345678.png': 'x', 'ULES01523/leeme.txt': 'x' }))).toEqual({ carpeta: 'ULES01523/', imagenes: 1, codigos: ['ULES01523'] })
    expect(await mirar(zip({ 'fotos/playa.png': 'x' }))).toBeNull()
    expect(await mirar(zip({ 'juego.gba': 'x' }))).toBeNull()
  })
  it('un pack de otra versión se nota, y uno que no nombra ninguna vale para todas', () => {
    expect(deOtraVersion({ codigos: ['ULUS10512'] }, 'ULES01523')).toBe(true)
    expect(deOtraVersion({ codigos: ['ULUS10512', 'ULES01523'] }, 'ULES01523')).toBe(false)
    expect(deOtraVersion({ codigos: [] }, 'ULES01523')).toBe(false)
    expect(deOtraVersion({ codigos: ['ULUS10512'] }, undefined)).toBe(false)
    // Cada disco de un juego de PlayStation lleva su código
    expect(['SLUS00664', 'SLUS00669', 'SLPS00664', 'SLUS00700'].map((s) => deOtraVersion({ codigos: ['SLUS00664'] }, s))).toEqual([false, false, true, true])
  })
  it('a qué juego va: el que nombra o, si no está, los de PSP', () => {
    const juegos = [
      { sistema: 'psp', serie: 'ULUS10512', disco: {} },
      { sistema: 'psp', serie: 'ULES00001', disco: {} },
      { sistema: 'gba' },
    ]
    expect(juegosParaElPack(juegos, { consola: 'psp', codigos: ['ULUS10512'] })).toEqual([juegos[0]])
    expect(juegosParaElPack(juegos, { consola: 'psp', codigos: ['ULJM05489'] })).toEqual(juegos.slice(0, 2))
    expect(juegosParaElPack(juegos, { consola: 'psp', codigos: [] })).toEqual(juegos.slice(0, 2))
  })
  it('ajustadas a la resolución: una vez más de lo que se dibuja, como poco el doble', () => {
    expect([1, 2, 3].map((f) => escalaMaxima('ajustadas', f))).toEqual([2, 3, 4])
    expect(escalaMaxima('completas', 2)).toBe(0)
  })
})
