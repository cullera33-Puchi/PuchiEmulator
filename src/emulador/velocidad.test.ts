import { describe, expect, it } from 'vitest'
import { siguienteVelocidad, sinSonidoA, textoVelocidad, vecesDe } from './velocidad'

describe('velocidad del juego', () => {
  it('el botón pasa de normal a x2, a x4 y a normal; desde cámara lenta, a normal', () => {
    expect([1, 2, 4, 0.5, 0.25].map((v) => siguienteVelocidad(v as 1))).toEqual([2, 4, 1, 1, 1])
  })
  it('sin sonido con avance rápido y a x0,25; los topes no bajan de los normales', () => {
    expect([0.25, 0.5, 1, 2, 4].map(sinSonidoA)).toEqual([true, false, false, true, true])
    expect([0.25, 0.5, 1, 4].map(vecesDe)).toEqual([1, 1, 1, 4])
    expect(textoVelocidad(0.25)).toBe('x0,25')
  })
})
