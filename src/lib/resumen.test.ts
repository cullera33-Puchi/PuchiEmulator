import { describe, expect, it } from 'vitest'
import type { EntradaDiario } from './almacen'
import type { SesionJuego } from './estadisticas'
import { entre, limites, moverTramo, nombreCorto, nombreTramo, primerTramo, resumir, tramoDe, type Tramo } from './resumen'

const HORA = 3_600_000
const el = (a: number, m: number, d: number, h = 12) => new Date(a, m - 1, d, h).getTime()
const sesion = (juegoId: string, inicio: number, horas: number): SesionJuego => ({ juegoId, nombre: juegoId, sistema: 'gba', inicio, fin: inicio + horas * HORA, ms: horas * HORA })
const entrada = (id: string, estado: EntradaDiario['estado'], fecha: number, nota?: number): EntradaDiario => ({ id, nombre: id, sistema: 'gba', estado, fecha, nota })
const dic: Tramo = { tipo: 'mes', ano: 2026, mes: 11 }
const ano: Tramo = { tipo: 'ano', ano: 2026, mes: 0 }

describe('los tramos', () => {
  it('meses y años naturales, también al cambiar de año', () => {
    expect(tramoDe(el(2026, 12, 29), 'mes')).toEqual(dic)
    expect(moverTramo(dic, 1)).toEqual({ tipo: 'mes', ano: 2027, mes: 0 })
    expect(moverTramo({ tipo: 'mes', ano: 2026, mes: 0 }, -1)).toEqual({ tipo: 'mes', ano: 2025, mes: 11 })
    expect(moverTramo(ano, -1).ano).toBe(2025)
    expect(limites(dic)).toEqual([el(2026, 12, 1, 0), el(2027, 1, 1, 0)])
    expect(nombreTramo(dic)).toBe('Diciembre de 2026')
    expect(nombreTramo(ano)).toBe('2026')
    expect(nombreCorto(dic)).toBe('diciembre')
  })

  it('el primero es el de la partida o el juego del diario más antiguo', () => {
    expect(primerTramo([], [], 'mes')).toBeNull()
    expect(primerTramo([sesion('a', el(2026, 11, 20), 1)], [entrada('b', 'terminado', el(2025, 3, 2))], 'mes')).toEqual({ tipo: 'mes', ano: 2025, mes: 2 })
  })

  it('una partida que cruza de mes cuenta en cada uno por su parte', () => {
    const s = sesion('a', el(2026, 11, 30, 23), 2)
    expect(entre([s], ...limites(dic))[0].ms).toBe(HORA)
    expect(entre([s], ...limites(moverTramo(dic, -1)))[0].ms).toBe(HORA)
    expect(entre([s], ...limites(moverTramo(dic, 1)))).toEqual([])
  })
})

describe('el resumen', () => {
  const sesiones = [
    sesion('a', el(2026, 11, 10), 6),
    sesion('a', el(2026, 12, 3), 4),
    sesion('b', el(2026, 12, 5), 1),
    // Solo abierto: tres minutos
    sesion('c', el(2026, 12, 6), 0.05),
    sesion('b', el(2026, 11, 25), 3),
  ]
  const diario = [entrada('a', 'terminado', el(2026, 12, 4), 9), entrada('b', 'abandonado', el(2026, 12, 6), 4.5), entrada('x', 'terminado', el(2026, 2, 1))]

  it('de un mes: horas, juegos, terminados con todas sus horas, abandonados y nota media', () => {
    const r = resumir(sesiones, diario, dic, el(2027, 1, 5))
    expect(r.ms).toBeCloseTo(5.05 * HORA)
    expect(r.jugados.map((j) => [j.juegoId, j.estado])).toEqual([
      ['a', 'terminado'],
      ['b', 'abandonado'],
    ])
    expect(r.probados).toBe(1)
    expect(r.terminados.map((j) => [j.entrada.id, j.ms / HORA])).toEqual([['a', 10]])
    expect(r.abandonados.map((j) => [j.entrada.id, j.ms / HORA])).toEqual([['b', 4]])
    expect(r.media).toBe(6.75)
    expect(r.mejor?.entrada.id).toBe('a')
    expect(r.columnas).toHaveLength(31)
    expect(r.columnas[2].ms).toBe(4 * HORA)
    expect(r.enCurso).toBe(false)
    expect(r.antes).toBe(9 * HORA)
    expect(r.meses).toEqual([])
  })

  it('las horas de cada plataforma: lo jugado en la app y, de fuera, las de los acabados en el tramo', () => {
    const s = [sesion('a', el(2026, 12, 3), 2), sesion('b', el(2026, 12, 4), 1), { ...sesion('c', el(2026, 12, 5), 4), sistema: 'ps2' as const }, { ...sesion('d', el(2026, 11, 5), 9), sistema: 'nds' as const }]
    const fuera = { id: 'f', nombre: 'F', plataforma: 'PC', estado: 'terminado' as const, fecha: el(2026, 12, 8), ms: 20 * HORA }
    const de = (t: Tramo) => resumir(s, [fuera, { ...fuera, id: 'g', fecha: el(2026, 12, 9), ms: undefined }], t, el(2027, 1, 5)).plataformas.map((x) => [x.nombre, x.ms / HORA, x.juegos, x.fuera])
    expect(de(dic)).toEqual([['PC', 20, 1, true], ['PlayStation 2', 4, 1, false], ['Game Boy Advance', 3, 2, false]])
    expect(de(ano)).toHaveLength(4)
  })

  it('con el mes a medias se compara con el anterior a la misma altura, y sin nada anterior no se compara', () => {
    const r = resumir(sesiones, diario, dic, el(2026, 12, 15))
    expect(r.enCurso).toBe(true)
    expect(r.antes).toBe(6 * HORA)
    expect(resumir(sesiones, diario, { tipo: 'mes', ano: 2026, mes: 10 }, el(2026, 12, 15)).antes).toBeNull()
  })

  it('de un año: mes a mes, del último al primero, también los que solo tienen un juego del diario', () => {
    const r = resumir(sesiones, diario, ano, el(2026, 12, 29))
    expect(r.columnas).toHaveLength(12)
    expect(r.columnas[10].ms).toBe(9 * HORA)
    expect(r.meses.map((m) => [m.tramo.mes, m.jugados, m.terminados, m.abandonados])).toEqual([
      [11, 2, 1, 1],
      [10, 2, 0, 0],
      [1, 0, 1, 0],
    ])
    expect(r.terminados.map((j) => j.entrada.id)).toEqual(['a', 'x'])
    // Terminado sin partidas en la app: cero horas, y sin nota no cuenta en la media
    expect(r.terminados[1].ms).toBe(0)
    expect(r.conNota).toBe(2)
  })

  it('las horas de un juego terminado no cuentan lo jugado después', () => {
    const r = resumir([...sesiones, sesion('a', el(2027, 1, 3), 5)], diario, dic, el(2027, 1, 5))
    expect(r.terminados[0].ms).toBe(10 * HORA)
  })
})
