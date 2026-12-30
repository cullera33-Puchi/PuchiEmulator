import { describe, expect, it } from 'vitest'
import { ImagenRepetida } from './imagenRepetida'

const imagen = (ancho: number, alto: number, color = 7) => ({ datos: new Uint8Array(ancho * alto * 4).fill(color), ancho, alto })

describe('imágenes repetidas (v0.206.0)', () => {
  it('la primera siempre es nueva y la misma, no; con un solo punto cambiado, en cualquier sitio, sí', () => {
    const r = new ImagenRepetida()
    const v = imagen(32, 24)
    expect(r.cambia(v)).toBe(true)
    expect(r.cambia(v)).toBe(false)
    for (const punto of [0, 1, 100, 32 * 24 - 1]) {
      v.datos[punto * 4 + 1] ^= 1
      expect(r.cambia(v)).toBe(true)
      expect(r.cambia(v)).toBe(false)
    }
  })
  it('compara con la última que ha visto, y no con la primera', () => {
    const r = new ImagenRepetida()
    const [a, b] = [imagen(8, 8, 1), imagen(8, 8, 2)]
    expect([a, b, a, a, b].map((v) => r.cambia(v))).toEqual([true, true, true, false, true])
  })
  it('otra medida es otra imagen, aunque ocupe lo mismo', () => {
    const r = new ImagenRepetida()
    r.cambia(imagen(32, 16))
    expect(r.cambia(imagen(16, 32))).toBe(true)
    expect(r.cambia(imagen(16, 32))).toBe(false)
    expect(r.cambia(imagen(16, 16))).toBe(true)
  })
  it('lee la imagen esté donde esté en la memoria del núcleo', () => {
    const r = new ImagenRepetida()
    const memoria = new Uint8Array(4096)
    const v = { datos: memoria.subarray(1000, 1000 + 256), ancho: 8 }
    r.cambia(v)
    memoria[999] = memoria[1256] = 9
    expect(r.cambia(v)).toBe(false)
    memoria[1255] = 9
    expect(r.cambia(v)).toBe(true)
  })
})
