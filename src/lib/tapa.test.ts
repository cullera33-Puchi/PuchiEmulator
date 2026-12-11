import { describe, expect, it } from 'vitest'
import { fraccionDeLimite, fraccionTapa, LIMITE_TAPA_DEFECTO, limiteTapaPx } from './tapa'

describe('mando que tapa la pantalla (v0.52.0)', () => {
  it('sin ajustar, a la mitad; y siempre dentro de los límites', () => {
    expect(fraccionTapa(undefined)).toBe(LIMITE_TAPA_DEFECTO)
    expect(fraccionTapa(Number.NaN)).toBe(LIMITE_TAPA_DEFECTO)
    expect(fraccionTapa(0.05)).toBe(0.3)
    expect(fraccionTapa(1)).toBe(0.9)
  })

  it('de la fracción a los puntos y de vuelta, en un iPhone de 874 puntos', () => {
    expect(limiteTapaPx(undefined, 874)).toBe(437)
    expect(limiteTapaPx(0.55, 874)).toBe(481)
    expect(fraccionDeLimite(481, 874)).toBe(0.55)
    expect(fraccionDeLimite(10, 874)).toBe(0.3)
  })
})
