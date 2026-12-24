import { describe, expect, it } from 'vitest'
import { ModoFresco, type TomaFresco } from './fresco'
import { Termometro } from './termometro'

const normal: TomaFresco = { reloj: 0.4, ocupacion: 0.7, velocidad: 1 }
const pasa = (f: ModoFresco, n: number, t: Partial<TomaFresco> = {}) => Array.from({ length: n }, () => f.toma({ ...normal, ...t }))

describe('modo fresco (v0.134.0)', () => {
  it('se pone cuando el procesador del iPhone lleva 20 segundos más lento con mucho trabajo', () => {
    const f = new ModoFresco(0.4)
    expect(pasa(f, 50).some(Boolean)).toBe(false)
    expect(pasa(f, 3, { reloj: 0.48 }).some(Boolean)).toBe(false)
    // Una toma normal en medio: no era calor
    pasa(f, 1)
    expect(pasa(f, 4, { reloj: 0.48 })).toEqual([false, false, false, true])
  })

  it('más lento con poco trabajo no es calor: el iPhone baja la velocidad para gastar menos', () => {
    expect(pasa(new ModoFresco(0.4), 50, { reloj: 0.7, ocupacion: 0.4 }).some(Boolean)).toBe(false)
  })

  it('también si el juego no llega a su velocidad, y no por estar cargando', () => {
    expect(pasa(new ModoFresco(), 4, { reloj: 0, velocidad: 0.9, ocupacion: 0.95 }).pop()).toBe(true)
    expect(pasa(new ModoFresco(), 40, { reloj: 0, velocidad: 0.3, ocupacion: 0.95 }).some(Boolean)).toBe(false)
    expect(pasa(new ModoFresco(), 40, { reloj: 0, velocidad: 0.9, ocupacion: 0.5 }).some(Boolean)).toBe(false)
  })

  it('a los tres minutos prueba con todas las imágenes; si vuelve a calentarse, la próxima vez espera el doble', () => {
    const f = new ModoFresco(0.4)
    pasa(f, 4, { reloj: 0.5 })
    expect(pasa(f, 36).filter(Boolean)).toHaveLength(35)
    pasa(f, 4, { reloj: 0.5 })
    expect(f.activo).toBe(true)
    expect(pasa(f, 80).filter(Boolean)).toHaveLength(71)
    // Tras un buen rato fresco, otra vez tres minutos
    pasa(f, 40)
    pasa(f, 4, { reloj: 0.5 })
    expect(pasa(f, 80).filter(Boolean)).toHaveLength(35)
  })

  it('recuerda lo mejor que ha visto', () => {
    const f = new ModoFresco()
    pasa(f, 1, { reloj: 0.5 })
    pasa(f, 1, { reloj: 0.41 })
    pasa(f, 1, { reloj: 0.6 })
    expect(f.mejor).toBe(0.41)
    expect(f.calor(0.82)).toBeCloseTo(2)
  })

  it('el termómetro mide una cuenta de verdad', () => {
    const t = new Termometro()
    const ms = Array.from({ length: 20 }, () => t.medir())
    expect(Math.min(...ms)).toBeGreaterThan(0.05)
    expect(Math.min(...ms)).toBeLessThan(20)
  })
})
