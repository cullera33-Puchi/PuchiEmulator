import { describe, expect, it } from 'vitest'
import { factorLetra } from './letra'

describe('tamaño de letra del iPhone (v0.86.0)', () => {
  it('con el tamaño por defecto, el de la app', () => expect(factorLetra(17)).toBe(1))
  it('los siete tamaños normales del iPhone, en proporción', () => expect([14, 15, 16, 19, 21, 23].map(factorLetra)).toEqual([0.9, 0.9, 0.94, 1.12, 1.24, 1.35]))
  it('los de accesibilidad se quedan en el máximo', () => expect([28, 33, 53].map(factorLetra)).toEqual([1.5, 1.5, 1.5]))
  it('sin medida, el de la app', () => expect([0, NaN, -1].map(factorLetra)).toEqual([1, 1, 1]))
})
