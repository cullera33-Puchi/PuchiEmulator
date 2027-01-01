import { beforeEach, expect, it } from 'vitest'
import { apuntarBorrado, quitadosAqui, sinApuntar, sinBorrados, soloAqui } from './borrados'

beforeEach(() => {
  const m = new Map<string, string>()
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } })
})
const ids = () => quitadosAqui().map((q) => q.id)

it('una sincronización que falla no deja nada apuntado como quitado, y lo suyo vuelve a llegar (v0.226.0)', async () => {
  apuntarBorrado('juego', ['suyo'])
  await sinApuntar(async () => apuntarBorrado('juego', ['a', 'suyo']))
  expect(ids()).toEqual(['suyo'])
  expect(sinBorrados()('juego', 'a', 1)).toBe(true)
  // También si la vuelta atrás falla a medias
  await expect(sinApuntar(async () => (apuntarBorrado('fuera', ['b']), Promise.reject(new Error('no'))))).rejects.toThrow('no')
  expect(ids()).toEqual(['suyo'])
})

it('lo que se deshace no vuelve solo, pero al otro aparato no se le dice hasta que lo quita el usuario', async () => {
  await soloAqui(async () => apuntarBorrado('juego', ['a']))
  expect(ids()).toEqual([])
  expect(sinBorrados()('juego', 'a', 1)).toBe(false)
  await new Promise((r) => setTimeout(r, 3))
  apuntarBorrado('juego', ['a'])
  expect(ids()).toEqual(['a'])
})
