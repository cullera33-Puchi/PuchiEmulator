import { describe, expect, it } from 'vitest'
import { Parones } from './parones'

const nada = () => ({ juego: 0, pintar: 0, enviar: 0 })

describe('parones (v0.199.0)', () => {
  it('cuenta las tandas por lo que tardan y empieza de nuevo al tomarlas', () => {
    const p = new Parones()
    for (const ms of [3, 7.9, 8, 15, 16, 140]) p.apuntar(1000, ms, nada)
    expect(p.tomar().reparto).toBe('<8: 2, <12: 1, <16: 1, <20: 1, >100: 1')
    expect(p.tomar()).toEqual({})
  })

  it('guarda las seis peores, en orden, con lo que ha pasado en cada una', () => {
    const p = new Parones()
    let veces = 0
    for (let i = 0; i < 40; i++)
      p.apuntar(1000 + i * 100, 10 + i, () => {
        veces++
        return { juego: i, pintar: 1.24, enviar: 0, causas: { traducir: i, disco: 0 } }
      })
    const r = p.tomar().peores!.split(' | ')
    expect(r).toHaveLength(6)
    expect(r[0]).toBe('3.4 s, 44 ms: juego 34, pintar 1.2, enviar 0, traducir 34')
    expect(r[5]).toContain('49 ms')
    // Lo de una tanda rápida no se llega a mirar
    expect(veces).toBe(30)
  })

  it('una peor no se va por otra más corta', () => {
    const p = new Parones()
    p.apuntar(500, 300, nada)
    for (let i = 0; i < 20; i++) p.apuntar(600 + i, 25, nada)
    expect(p.tomar().peores).toContain('300 ms')
  })
})
