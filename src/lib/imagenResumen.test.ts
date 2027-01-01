import { describe, expect, it } from 'vitest'
import type { SesionJuego } from './estadisticas'
import { enLineas, repartir } from './imagenResumen'
import { resumir, type Tramo } from './resumen'

const ano: Tramo = { tipo: 'ano', ano: 2026, mes: 0 }
const t = (mes: number, h = 1, n = 1) => ({ juegoId: `j${n}`, nombre: `Juego ${n}`, sistema: 'gba', inicio: new Date(2026, mes, 3, 10).getTime(), fin: new Date(2026, mes, 3, 10 + h).getTime(), ms: h * 3_600_000 }) as SesionJuego
const fin = (n: number, nota?: number) => ({ id: `j${n}`, nombre: `Juego ${n}`, sistema: 'gba' as const, estado: 'terminado' as const, fecha: new Date(2026, 5, n).getTime(), ...(nota === undefined ? {} : { nota }) })

describe('el resumen como imagen', () => {
  it('los terminados, con los de mejor nota delante y cuántos no caben', () => {
    const c = repartir(resumir([t(1, 3, 1), t(2, 2, 2)], [...[1, 2, 3, 4, 5, 6, 7].map((n) => fin(n)), fin(8, 9)], ano, new Date(2027, 0, 5).getTime()), ano)
    expect(c).toMatchObject({ titulo: '2026', horas: '5 h', apartado: 'Terminados', mas: 2 })
    expect(c.estampas).toHaveLength(6)
    expect(c.estampas[0]).toMatchObject({ id: 'j8', nota: '90' })
    expect(c.cifras[1]).toEqual(['8', 'terminados'])
    expect(c.lista?.filas[0]).toEqual(['Juego 1', '3 h'])
  })

  it('sin ninguno terminado, los más jugados, y no se repiten debajo', () => {
    const c = repartir(resumir([t(1, 3, 1), t(2, 2, 2)], [], ano, new Date(2027, 0, 5).getTime()), ano)
    expect(c.apartado).toBe('A lo que más he jugado')
    expect(c.estampas.map((e) => e.id)).toEqual(['j1', 'j2'])
    expect(c.lista).toBeUndefined()
    expect(c.cifras).toHaveLength(2)
  })

  it('los nombres largos se parten y, si no caben, se cortan', () => {
    const mide = (x: string) => x.length
    expect(enLineas('La leyenda de la espada', 11, 3, mide)).toEqual(['La leyenda', 'de la', 'espada'])
    expect(enLineas('La leyenda de la espada', 11, 2, mide)).toEqual(['La leyenda', 'de la espa…'])
    expect(enLineas('Supercalifragilístico', 8, 1, mide)).toEqual(['Superca…'])
    expect(enLineas('', 8, 1, mide)).toEqual([])
  })
})
