import { describe, expect, it } from 'vitest'
import { PasoImagenes, seAdapta } from './pasoImagenes'

describe('PlayStation 2: imágenes que no se ven (v0.110.0)', () => {
  const suelto = (carga: number) => ({ imagenes: 100, repetidas: 50, carga })
  const tandas = (p: PasoImagenes, n: number, t: Parameters<PasoImagenes['tanda']>[0]) => Array.from({ length: n }, () => p.tanda(t))

  it('a un juego que espera a la pantalla no se le toca, aunque no llegue', () => {
    const p = new PasoImagenes()
    expect(tandas(p, 10, { imagenes: 100, repetidas: 3, carga: 1.8 })).toEqual(Array(10).fill(0))
    // Ni por un cambio de escena con alguna de más
    p.tanda(suelto(1))
    expect(tandas(p, 3, { imagenes: 100, repetidas: 0, carga: 1.8 })).toEqual([0, 0, 0])
    // Ni en una carga con pocas imágenes
    expect(tandas(p, 5, { imagenes: 4, repetidas: 4, carga: 1.8 })).toEqual(Array(5).fill(0))
  })

  it('si no espera y no se llega, menos imágenes, como mucho una de cada tres pantallas', () => {
    expect(tandas(new PasoImagenes(), 7, suelto(1.5))).toEqual([0, 0, 1, 2, 3, 3, 3])
    // Si llega, todas
    expect(tandas(new PasoImagenes(), 5, suelto(0.6))).toEqual([0, 0, 1, 1, 1])
    // «Todas»: solo se quitan las que no se ven
    expect(tandas(new PasoImagenes(1), 7, suelto(1.5))).toEqual([0, 0, 1, 1, 1, 1, 1])
  })

  it('vuelve a hacer más cuando sobra tiempo un buen rato, sin ir y venir', () => {
    const p = new PasoImagenes()
    tandas(p, 4, suelto(1.5))
    expect(p.paso).toBe(2)
    // Con una imagen por pantalla ocuparía 0,88: se queda
    expect(tandas(p, 6, suelto(0.55))).toEqual(Array(6).fill(2))
    // Los Simpson en el iPhone (v0.113.0): al 41 % haciendo la mitad, hay sitio para todas
    expect(tandas(p, 4, suelto(0.41))).toEqual([2, 2, 2, 1])
  })

  it('con «Ahorrar batería», una cada dos pantallas como mucho, y solo en los que no la esperan (v0.122.0)', () => {
    const p = new PasoImagenes()
    expect(p.ahorrar(true)).toBe(0)
    expect(tandas(p, 6, { imagenes: 100, repetidas: 3, carga: 0.5 })).toEqual(Array(6).fill(0))
    // Aunque sobre tiempo, no hace más; si no llega ni así, menos
    expect(tandas(p, 12, suelto(0.3))).toEqual([0, 0, ...Array(10).fill(2)])
    expect(tandas(p, 1, suelto(1.5))).toEqual([3])
    expect(tandas(p, 4, suelto(0.4))).toEqual([3, 3, 3, 2])
    // Al quitarlo, vuelve a todas si sobra tiempo. Al ponerlo en marcha, en el momento
    expect(p.ahorrar(false)).toBe(2)
    expect(tandas(p, 4, suelto(0.4))).toEqual([2, 2, 2, 1])
    expect(p.ahorrar(true)).toBe(2)
    // Con «Todas», también; y al quitarlo, todas ya
    const t = new PasoImagenes(1)
    tandas(t, 3, suelto(0.6))
    expect([t.ahorrar(true), ...tandas(t, 2, suelto(0.3)), t.ahorrar(false)]).toEqual([2, 2, 2, 1])
  })

  it('un parón suelto no le quita imágenes, y si al volver a hacerlas no llega, tarda más en probar otra vez (v0.113.0)', () => {
    const p = new PasoImagenes()
    tandas(p, 3, suelto(0.6))
    expect(tandas(p, 4, suelto(0.6)).concat(p.tanda(suelto(0.95)), tandas(p, 2, suelto(0.6)))).toEqual(Array(7).fill(1))
    // Dos seguidas sí
    expect(tandas(p, 2, suelto(0.95))).toEqual([1, 2])
    expect(tandas(p, 4, suelto(0.41))).toEqual([2, 2, 2, 1])
    // No llega: vuelve a la mitad y ahora espera ocho tandas
    expect(tandas(p, 2, suelto(0.95))).toEqual([1, 2])
    expect(tandas(p, 8, suelto(0.41))).toEqual([2, 2, 2, 2, 2, 2, 2, 1])
    // Llega un buen rato: la siguiente, como al principio
    tandas(p, 40, suelto(0.6))
    tandas(p, 2, suelto(0.95))
    expect(tandas(p, 4, suelto(0.41))).toEqual([2, 2, 2, 1])
  })

  it('un juego que espera a la pantalla pero cuenta el tiempo se frena solo con el ahorro, y sin él no se toca (v0.166.0)', () => {
    expect([seAdapta('SCES50361'), seAdapta('SLES55495'), seAdapta('SCES51719'), seAdapta('')]).toEqual([true, true, false, false])
    const p = new PasoImagenes()
    p.adaptable = true
    const tanda = () => p.tanda({ imagenes: 100, repetidas: 0, carga: 0.95 })
    // Aunque no llegue: sin el ahorro, manda el juego
    expect([tanda(), tanda(), tanda()]).toEqual([0, 0, 0])
    // Con 256 de más, también las imágenes que llegan justo al empezar la pantalla, que en este son todas
    expect([p.ahorrar(true), tanda(), tanda()]).toEqual([258, 258, 258])
    expect([p.ahorrar(false), tanda()]).toEqual([0, 0])
  })
})
