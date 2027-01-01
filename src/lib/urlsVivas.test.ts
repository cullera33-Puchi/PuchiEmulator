import 'fake-indexeddb/auto'
import { expect, it, vi } from 'vitest'
import { borrarCaratula, guardarCaratula } from './almacen'
import { direccionesDeCaratulas, direccionesLeidas } from './urlsCaratulas'

it('todas las pantallas usan las mismas direcciones, y solo se vuelve a leer si cambia alguna (v0.220.0)', async () => {
  let n = 0
  const crear = vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:${++n}`)
  const soltar = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
  vi.useFakeTimers({ toFake: ['setTimeout'] })
  const c = (id: string, fecha: number) => guardarCaratula({ id, datos: new Uint8Array([1]).buffer, origen: 'propia', fecha })
  await c('a', 1)
  await c('b', 1)
  const [una, otra] = await Promise.all([direccionesDeCaratulas(), direccionesDeCaratulas()])
  expect(una).toBe(otra)
  expect(await direccionesDeCaratulas()).toBe(una)
  expect(direccionesLeidas()).toBe(una)
  expect(crear).toHaveBeenCalledTimes(2)
  await c('b', 2)
  const nueva = await direccionesDeCaratulas()
  expect(nueva.get('a')).toBe(una.get('a'))
  expect(nueva.get('b')).not.toBe(una.get('b'))
  // La vieja se suelta más tarde: otra pantalla puede estar enseñándola
  expect(soltar).not.toHaveBeenCalled()
  vi.advanceTimersByTime(10_000)
  expect(soltar).toHaveBeenCalledTimes(1)
  await borrarCaratula('a')
  expect((await direccionesDeCaratulas()).has('a')).toBe(false)
  vi.useRealTimers()
})
