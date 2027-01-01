import { expect, it } from 'vitest'
import { conPie3ds, esDeNew3ds, sinPie3ds } from './consola3ds'

it('un estado de Nintendo 3DS dice de qué consola es y no se carga en la otra (v0.220.0)', () => {
  const estado = Uint8Array.from({ length: 50 }, (_, i) => i)
  const nueva = conPie3ds(estado)
  expect(esDeNew3ds(estado)).toBe(false)
  expect(esDeNew3ds(nueva)).toBe(true)
  expect(esDeNew3ds(nueva.slice().buffer)).toBe(true)
  expect(sinPie3ds(nueva, true)).toEqual(estado)
  expect(sinPie3ds(estado, false)).toBe(estado)
  expect(sinPie3ds(nueva, false)).toBeNull()
  expect(sinPie3ds(estado, true)).toBeNull()
})
