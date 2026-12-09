import { describe, expect, it } from 'vitest'
import { tamanoReducido } from './pintor'

describe('imagen doble de PlayStation reducida en el hilo (v0.51.8)', () => {
  it('reduce las imágenes dobles a la medida del escalón', () => {
    expect(tamanoReducido(640, 480, 0.75)).toEqual({ ancho: 480, alto: 360 })
    expect(tamanoReducido(640, 480, 0.625)).toEqual({ ancho: 400, alto: 300 })
    expect(tamanoReducido(640, 480, 0.875)).toEqual({ ancho: 560, alto: 420 })
    // Juegos europeos (256 líneas) y modos más anchos
    expect(tamanoReducido(640, 512, 0.75)).toEqual({ ancho: 480, alto: 384 })
    expect(tamanoReducido(736, 480, 0.75)).toEqual({ ancho: 552, alto: 360 })
  })

  it('deja como están las de la medida de la consola y las de 480 líneas estrechas', () => {
    expect(tamanoReducido(320, 240, 0.75)).toEqual({ ancho: 320, alto: 240 })
    expect(tamanoReducido(368, 256, 0.75)).toEqual({ ancho: 368, alto: 256 })
    expect(tamanoReducido(384, 480, 0.75)).toEqual({ ancho: 384, alto: 480 })
  })

  it('sin reducción (x1, x2 y el resto de consolas), igual', () => {
    expect(tamanoReducido(640, 480, 1)).toEqual({ ancho: 640, alto: 480 })
    expect(tamanoReducido(640, 480, 0)).toEqual({ ancho: 640, alto: 480 })
    expect(tamanoReducido(640, 480, Number.NaN)).toEqual({ ancho: 640, alto: 480 })
  })
})
