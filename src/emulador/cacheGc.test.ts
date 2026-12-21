import { describe, expect, it } from 'vitest'
import { claveCacheGc, desempaquetarCacheGc, empaquetarCacheGc, type CabeceraCacheGc } from './cacheGc'

describe('caché del código traducido de GameCube (v0.81.14)', () => {
  const cab: CabeceraCacheGc = { version: '0.81.14', nTabla: 3, inicios: [0x80400000, 0x80400030, 0x80003114], fuera: [{ dir: 0x80003114, tam: 8 }], funciones: 3, datos: [{ dir: 0x80410000, tam: 8 }, { dir: 0x80420000, tam: 4 }] }

  it('el bloque guardado se lee igual: cabecera, módulo y datos', () => {
    const bytes = new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0])
    const d1 = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])
    const d2 = new Uint8Array([9, 10, 11, 12])
    const e = desempaquetarCacheGc(empaquetarCacheGc(cab, bytes, [d1, d2]))
    expect(e).not.toBeNull()
    expect(e!.cab).toEqual(cab)
    expect([...e!.bytes]).toEqual([...bytes])
    expect(e!.datos.map((x) => [x.dir, [...x.bytes]])).toEqual([[0x80410000, [...d1]], [0x80420000, [...d2]]])
  })

  it('un fichero roto o de otra cosa no se usa', () => {
    const b = empaquetarCacheGc(cab, new Uint8Array(8), [new Uint8Array(8), new Uint8Array(4)])
    expect(desempaquetarCacheGc(b.subarray(0, b.length - 2))).toBeNull()
    const otro = b.slice()
    otro[0] ^= 1
    expect(desempaquetarCacheGc(otro)).toBeNull()
    expect(desempaquetarCacheGc(new Uint8Array(5))).toBeNull()
  })

  it('la clave cambia con el código, con la descripción y con dónde se corta cada trozo', async () => {
    const a = new Uint8Array([1, 2, 3, 4])
    const k = await claveCacheGc([a], 'dol x')
    expect(k).toMatch(/^[0-9a-f]{32}$/)
    expect(await claveCacheGc([a], 'dol x')).toBe(k)
    expect(await claveCacheGc([a], 'dol y')).not.toBe(k)
    expect(await claveCacheGc([new Uint8Array([1, 2, 3, 5])], 'dol x')).not.toBe(k)
    expect(await claveCacheGc([a.subarray(0, 2), a.subarray(2)], 'dol x')).not.toBe(k)
  })
})
