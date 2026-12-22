import { describe, expect, it } from 'vitest'
import { combinar, encaja, ladoDeLaIsla, leerRecordadas } from './zonaSegura'

describe('combinar', () => {
  it('un 0 pasajero de iOS tras girar no borra la zona segura conocida', () => {
    const conocida = { arriba: 62, abajo: 34, izquierda: 0, derecha: 0 }
    expect(combinar(conocida, { arriba: 0, abajo: 0, izquierda: 0, derecha: 0 })).toEqual(conocida)
  })

  it('una medida mayor se queda', () => {
    expect(combinar({ arriba: 47, abajo: 34, izquierda: 0, derecha: 0 }, { arriba: 62, abajo: 34, izquierda: 0, derecha: 0 }).arriba).toBe(62)
  })
})

describe('zona segura de la otra orientación (v0.75.1)', () => {
  it('lo guardado con lados en vertical se limpia al leerlo: el mando dejaba de estar encogido', () => {
    const guardado = JSON.stringify({
      vertical: { arriba: 59, abajo: 34, izquierda: 62, derecha: 62 },
      horizontal: { arriba: 20, abajo: 21, izquierda: 62, derecha: 62 },
    })
    expect(leerRecordadas(guardado)).toEqual({
      vertical: { arriba: 59, abajo: 34, izquierda: 0, derecha: 0 },
      horizontal: { arriba: 0, abajo: 21, izquierda: 62, derecha: 62 },
    })
  })

  it('una medida a medio giro no se recuerda', () => {
    expect(encaja('vertical', { arriba: 0, abajo: 21, izquierda: 62, derecha: 62 })).toBe(false)
    expect(encaja('vertical', { arriba: 62, abajo: 34, izquierda: 0, derecha: 0 })).toBe(true)
    expect(encaja('horizontal', { arriba: 62, abajo: 34, izquierda: 0, derecha: 0 })).toBe(false)
    expect(encaja('horizontal', { arriba: 0, abajo: 21, izquierda: 62, derecha: 62 })).toBe(true)
  })

  it('sin nada guardado o con un valor roto, todo a 0', () => {
    expect(leerRecordadas(null).vertical).toEqual({ arriba: 0, abajo: 0, izquierda: 0, derecha: 0 })
    expect(leerRecordadas('{roto').horizontal).toEqual({ arriba: 0, abajo: 0, izquierda: 0, derecha: 0 })
  })
})

describe('lado de la isla (v0.91.0)', () => {
  it('con la parte de arriba del iPhone a la izquierda, la isla a la izquierda; y al revés', () => {
    expect(ladoDeLaIsla(90)).toBe('izquierda')
    expect(ladoDeLaIsla(-90)).toBe('derecha')
    expect(ladoDeLaIsla(270)).toBe('derecha')
  })

  it('en vertical, ninguno; sin los grados, por el nombre de la orientación', () => {
    expect(ladoDeLaIsla(0)).toBeNull()
    expect(ladoDeLaIsla(undefined, 'landscape-primary')).toBe('izquierda')
    expect(ladoDeLaIsla(undefined, 'landscape-secondary')).toBe('derecha')
    expect(ladoDeLaIsla(undefined, 'portrait-primary')).toBeNull()
    expect(ladoDeLaIsla(undefined)).toBeNull()
  })
})
