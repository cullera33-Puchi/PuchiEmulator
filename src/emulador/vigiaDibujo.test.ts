import { describe, expect, it } from 'vitest'
import { diferencia, puntosClaros, VigiaDibujo } from './vigiaDibujo'

const NEGRA = { claros: 100, vistos: 0, diferencia: 1 }
const BIEN = { claros: 100, vistos: 90, diferencia: 0.1 }
const VIEJA = { claros: 100, vistos: 12, diferencia: 0.9 }
const varias = (v: VigiaDibujo, n: number, m: Parameters<VigiaDibujo['muestra']>[0], pack = true) => Array.from({ length: n }, () => v.muestra(m, pack))

describe('la imagen en alta resolución no cuadra con la de siempre (PlayStation, v0.107.0 y v0.108.0)', () => {
  it('en negro: la rehace, prueba con otra tarjeta gráfica, quita el pack y, si nada vale, vuelve al dibujo de siempre', () => {
    expect(varias(new VigiaDibujo(), 8, NEGRA)).toEqual(['nada', 'rehacer', 'tarjeta', 'nada', 'sinPack', 'nada', 'fallido', 'nada'])
    expect(varias(new VigiaDibujo(), 7, NEGRA, false)).toEqual(['nada', 'rehacer', 'tarjeta', 'nada', 'rehacer', 'nada', 'fallido'])
  })

  it('si la tarjeta gráfica no contesta, lo mismo', () => {
    const v = new VigiaDibujo()
    v.muestra(BIEN, true)
    expect(varias(v, 3, null)).toEqual(['nada', 'rehacer', 'tarjeta'])
    // Si no ha contestado nunca, no se sabe nada de la imagen
    expect(varias(new VigiaDibujo(), 20, null)).toEqual(Array(20).fill('nada'))
  })

  it('mira más a menudo cuando va mal, y le da tiempo a la tarjeta gráfica nueva', () => {
    const v = new VigiaDibujo()
    const cada = [v.cada]
    for (let i = 0; i < 4; i++) {
      v.muestra(NEGRA, true)
      cada.push(v.cada)
    }
    v.muestra(BIEN, true)
    expect([...cada, v.cada]).toEqual([60, 12, 12, 45, 45, 60])
  })

  it('una muestra mala suelta no hace nada, y se dice cuando la imagen vuelve', () => {
    const v = new VigiaDibujo()
    expect([NEGRA, BIEN, NEGRA, NEGRA, BIEN, BIEN].map((m) => v.muestra(m, true))).toEqual(['nada', 'nada', 'nada', 'rehacer', 'vuelve', 'nada'])
  })

  it('una imagen que se ha quedado vieja se rehace, más despacio y sin quitar el pack', () => {
    const v = new VigiaDibujo()
    v.muestra(BIEN, true)
    const r = varias(v, 40, VIEJA)
    expect(r.filter((x) => x !== 'nada')).toEqual(['rehacer', 'tarjeta'])
    expect([r.indexOf('rehacer'), r.indexOf('tarjeta')]).toEqual([3, 5])
    expect(v.sinPack).toBe(false)
    // Si después se queda en negro, sigue desde ahí
    expect(varias(v, 3, NEGRA)).toContain('sinPack')
  })

  it('sin ninguna muestra buena antes, una distinta no cuenta: puede que el aparato no sepa sacarla', () => {
    expect(varias(new VigiaDibujo(), 20, { claros: 100, vistos: 192, diferencia: 0.8 })).toEqual(Array(20).fill('nada'))
  })

  it('si el juego está casi en negro de verdad, no se toca nada', () => {
    const v = new VigiaDibujo()
    for (let i = 0; i < 20; i++) expect(v.muestra({ claros: i % 12, vistos: 0, diferencia: 1 }, true)).toBe('nada')
    // Un fundido en medio no borra lo contado
    v.muestra(NEGRA, true)
    v.muestra({ claros: 0, vistos: 0, diferencia: 0 }, true)
    expect(v.muestra(NEGRA, true)).toBe('rehacer')
  })

  it('con la tarjeta gráfica perdida, otra al momento; si se pierde seguido, sin el pack y, al final, el dibujo de siempre', () => {
    const v = new VigiaDibujo()
    expect([0, 1, 2, 3, 4, 5].map((s) => v.perdida(true, s * 1000))).toEqual(['tarjeta', 'tarjeta', 'sinPack', 'tarjeta', 'tarjeta', 'fallido'])
    expect(v.muestra(BIEN, false)).toBe('vuelve')
    // Una de vez en cuando (al volver de segundo plano) no cansa
    const w = new VigiaDibujo()
    for (let i = 0; i < 20; i++) expect(w.perdida(true, i * 300_000)).toBe('tarjeta')
  })

  it('cuenta los puntos por su color más claro, sin mirar el alfa', () => {
    expect(puntosClaros(new Uint8Array([0, 0, 0, 255, 0, 41, 0, 0, 40, 40, 40, 255, 255, 0, 0, 255]), 40)).toBe(2)
  })

  it('mide cuánto se diferencian dos imágenes', () => {
    const a = new Uint8Array([200, 100, 50, 255, 20, 40, 0, 255])
    expect(diferencia(a, a)).toBe(0)
    expect(diferencia(a, new Uint8Array(8))).toBe(1)
    expect(diferencia(new Uint8Array(8), new Uint8Array(8))).toBe(0)
    expect(diferencia(a, a.map((x, i) => (i % 4 === 3 ? 0 : x / 2)))).toBeCloseTo(0.5)
  })
})
