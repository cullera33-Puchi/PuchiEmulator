import { describe, expect, it } from 'vitest'
import { calibradoGc, palancaGc, RECORRIDO_C_GC } from './palancaGc'

/** Lo que hace F-Zero GX con la palanca (su función de 0x801bca60, con sus tablas): de -100 a 100 en cada eje */
function juego(cx: number, cy: number): [number, number] {
  const x = cx - 128
  const y = cy - 128
  const [m, n] = [Math.max(Math.abs(x), Math.abs(y)), Math.min(Math.abs(x), Math.abs(y))]
  const u = Math.trunc(108 * ((m - n) / 75 + n / 53))
  const v = Math.trunc((108 * n) / 53)
  const eje = (w: number) => Math.max(0, Math.min(100, Math.trunc(((w - 8) * 100) / 92)))
  const [a, b] = Math.abs(x) >= Math.abs(y) ? [eje(u), eje(v)] : [eje(v), eje(u)]
  return [Math.sign(x) * a, Math.sign(y) * b]
}

describe('palanca de GameCube', () => {
  it('en el centro, 128; a fondo, lo que da el mando de la consola', () => {
    expect(palancaGc(0, 0)).toEqual([128, 128])
    expect(palancaGc(1, 0)).toEqual([229, 128])
    expect(palancaGc(-1, 0)).toEqual([27, 128])
    // arriba es mayor en la consola y menor en la app
    expect(palancaGc(0, -1)).toEqual([128, 229])
    expect(palancaGc(0, 1)).toEqual([128, 27])
    expect(palancaGc(1, 0, 'normal', RECORRIDO_C_GC)).toEqual([220, 128])
  })

  it('en las esquinas no pasa del círculo', () => {
    expect(palancaGc(1, -1)).toEqual([199, 199])
    expect(palancaGc(5, 5)).toEqual(palancaGc(1, 1))
  })

  it('F-Zero GX se reconoce por su código', () => {
    expect(calibradoGc('GFZE01')).toBe('fzero')
    expect(calibradoGc('GFZP01')).toBe('fzero')
    expect(calibradoGc('GZ2E01')).toBe('normal')
    expect(calibradoGc(undefined)).toBe('normal')
  })

  it('F-Zero GX: el giro del juego sigue a la palanca en todo su recorrido', () => {
    let antes = -1
    for (let k = 0; k <= 100; k++) {
      const [x, y] = juego(...palancaGc(k / 100, 0, 'fzero'))
      expect(y).toBe(0)
      expect(Math.abs(x - k)).toBeLessThanOrEqual(3)
      expect(x).toBeGreaterThanOrEqual(antes)
      antes = x
      expect(juego(...palancaGc(-k / 100, 0, 'fzero'))[0]).toBeCloseTo(-x)
      expect(Math.abs(juego(...palancaGc(0, -k / 100, 'fzero'))[1] - k)).toBeLessThanOrEqual(3)
    }
    expect(antes).toBe(100)
  })

  it('F-Zero GX: a fondo en diagonal, los dos ejes al máximo, y girar un poco subiendo no se pierde', () => {
    expect(juego(...palancaGc(1, -1, 'fzero'))).toEqual([100, 100])
    const [x, y] = juego(...palancaGc(0.05, -0.8, 'fzero'))
    expect(x).toBeGreaterThan(4)
    expect(y).toBeGreaterThan(75)
  })

  it('F-Zero GX con lo de antes (127 a fondo): al tope con algo más de la mitad del recorrido', () => {
    expect(juego(128 + Math.round(0.55 * 127), 128)[0]).toBe(100)
  })
})
