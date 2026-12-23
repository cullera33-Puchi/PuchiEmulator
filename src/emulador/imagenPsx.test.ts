import { describe, expect, it } from 'vitest'
import { ajustarImagen } from './imagenPsx'

/** Una fila de puntos del mismo color con cada alfa, y el alfa que queda */
const alfas = (marcada: boolean, puntos: number[][]) => {
  const d = new Uint8Array(puntos.flat())
  return [...ajustarImagen(d, puntos.length, 1, puntos.length, 1, marcada)].filter((_, i) => i % 4 === 3)
}

describe('el alfa de las imágenes de un pack de PlayStation, como DuckStation (v0.109.0)', () => {
  it('sin «STP» en el nombre: de la mitad para abajo, transparente; el resto, opaco', () => {
    expect(alfas(false, [0, 1, 60, 127, 128, 200, 255].map((a) => [9, 9, 9, a]))).toEqual([0, 0, 0, 0, 255, 255, 255])
  })

  it('con «STP»: opaco solo lo que casi lo es del todo; transparente, solo lo vacío', () => {
    expect(alfas(true, [[0, 0, 0, 0], [9, 0, 0, 0], [0, 0, 0, 1], [9, 9, 9, 128], [9, 9, 9, 242], [9, 9, 9, 243], [9, 9, 9, 255]])).toEqual([0, 128, 128, 128, 128, 255, 255])
  })
})
