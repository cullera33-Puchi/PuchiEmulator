import { describe, expect, it } from 'vitest'
import { etiquetaFactor, FACTORES_N64, FACTORES_PSX, factorN64, factorPsx, medidaN64, medidaPsx, opcionesDibujoN64, opcionesPsx, reduccionPsx } from './resolucion'

describe('resolución de Nintendo 64', () => {
  it('lee lo guardado de antes y lo que no se reconoce', () => {
    expect(factorN64('normal')).toBe('1')
    expect(factorN64('alta')).toBe('2')
    expect(factorN64(undefined)).toBe('1.5')
    expect(factorN64('7')).toBe('1.5')
    expect(factorN64('1.75')).toBe('1.75')
  })

  it('x1,75 entre x1,5 y x2 (v0.51.8), a 560 x 420', () => {
    expect(FACTORES_N64).toEqual(['1', '1.25', '1.5', '1.75', '2', '3'])
    expect(medidaN64('1.75')).toBe('560x420')
    expect(medidaN64('1.25')).toBe('400x300')
    expect(etiquetaFactor('1.75')).toBe('x1,75')
  })

  it('con todos los efectos no manda ninguna opción al núcleo', () => {
    expect(opcionesDibujoN64('completo')).toEqual({})
    expect(opcionesDibujoN64(undefined)).toEqual({})
    expect(opcionesDibujoN64('rapido')).toEqual({ 'mupen64plus-EnableFBEmulation': 'False' })
  })
})

describe('resolución de PlayStation (v0.51.8)', () => {
  it('de x1 a x2, y lo que no se reconoce, x1', () => {
    expect(FACTORES_PSX).toEqual(['1', '1.25', '1.5', '1.75', '2'])
    expect(factorPsx(undefined)).toBe('1')
    expect(factorPsx('3')).toBe('1')
    expect(factorPsx('1.5')).toBe('1.5')
  })

  it('de x1,25 en adelante, el núcleo dibuja al doble', () => {
    expect(opcionesPsx('1')).toEqual({ pcsx_rearmed_neon_enhancement_enable: 'disabled' })
    for (const f of ['1.25', '1.5', '1.75', '2']) expect(opcionesPsx(f)).toEqual({ pcsx_rearmed_neon_enhancement_enable: 'enabled' })
    expect(opcionesPsx('raro')).toEqual({ pcsx_rearmed_neon_enhancement_enable: 'disabled' })
  })

  it('los escalones intermedios reducen la imagen doble; x1 y x2 no', () => {
    expect(reduccionPsx('1')).toBe(1)
    expect(reduccionPsx('1.25')).toBe(0.625)
    expect(reduccionPsx('1.5')).toBe(0.75)
    expect(reduccionPsx('1.75')).toBe(0.875)
    expect(reduccionPsx('2')).toBe(1)
    expect(reduccionPsx(undefined)).toBe(1)
  })

  it('la medida que se ve en Ajustes', () => {
    expect(medidaPsx('1')).toBe('320 x 240, la de la consola')
    expect(medidaPsx('1.5')).toBe('480 x 360 en 3D (dibujada a x2 y reducida)')
    expect(medidaPsx('2')).toBe('640 x 480 en 3D')
  })
})
