import { describe, expect, it } from 'vitest'
import { puntosClaros, VigiaDibujo } from './vigiaDibujo'

describe('imagen negra en alta resolución (PlayStation, v0.107.0)', () => {
  it('rehace la imagen, quita el pack y, si nada vale, vuelve al dibujo de siempre', () => {
    const v = new VigiaDibujo()
    expect(Array.from({ length: 6 }, () => v.muestra(100, 0, true))).toEqual(['nada', 'rehacer', 'rehacer', 'sinPack', 'rehacer', 'fallido'])
    const sinPack = new VigiaDibujo()
    expect(Array.from({ length: 6 }, () => sinPack.muestra(100, 0, false))).toEqual(['nada', 'rehacer', 'rehacer', 'rehacer', 'rehacer', 'fallido'])
  })

  it('una muestra suelta en negro no hace nada, y se dice cuando la imagen vuelve', () => {
    const v = new VigiaDibujo()
    expect([v.muestra(100, 0, true), v.muestra(100, 50, true), v.muestra(100, 0, true)]).toEqual(['nada', 'nada', 'nada'])
    expect([v.muestra(100, 0, true), v.muestra(100, 3, true), v.muestra(100, 60, true)]).toEqual(['rehacer', 'vuelve', 'nada'])
  })

  it('si el juego está en negro de verdad, no se toca nada', () => {
    const v = new VigiaDibujo()
    for (let i = 0; i < 20; i++) expect(v.muestra(i % 12, 0, true)).toBe('nada')
    // Un fundido en medio no borra lo contado
    v.muestra(100, 0, true)
    v.muestra(0, 0, true)
    expect(v.muestra(100, 0, true)).toBe('rehacer')
  })

  it('cuenta los puntos por su color más claro, sin mirar el alfa', () => {
    expect(puntosClaros(new Uint8Array([0, 0, 0, 255, 0, 41, 0, 0, 40, 40, 40, 255, 255, 0, 0, 255]), 40)).toBe(2)
  })
})
