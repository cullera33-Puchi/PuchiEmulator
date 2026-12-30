import { describe, expect, it } from 'vitest'
import type { DatosCritica, Juego, JuegoFuera } from './almacen'
import { explorar, juntarJuegos, lugaresDe, tramoDe } from './explorar'

const d = (id: string, x: Partial<DatosCritica>): DatosCritica => ({ id, fecha: 1, ...x })
const juego = (id: string, nombre: string, sistema: Juego['sistema'], estado?: Juego['estado']) => ({ id, nombre, sistema, titulo: '', nombreFichero: '', tam: 1, anadido: 1, estado }) as Juego
const lista = juntarJuegos(
  [juego('a', 'Zelda', 'gb', 'terminado'), juego('b', 'Metroid', 'gbc'), juego('c', 'Ikaruga', 'gc'), juego('e', 'Sin buscar', 'gc')],
  [{ id: 'f', nombre: 'Hades', plataforma: 'PC', estado: 'terminado', anadido: 1, cambiado: 1 }, { id: 'g', nombre: 'Elden Ring', estado: 'pendiente', anadido: 1, cambiado: 1 }] as JuegoFuera[],
  [d('a', { impacto: 5, nota: 95, historia: 10 }), d('b', { impacto: 5, nota: 97, historia: 12 }), d('c', { impacto: 3, nota: 85, completo: 3 }), d('f', { impacto: 4, nota: 93, historia: 22 }), d('g', { impacto: 4, nota: 96, historia: 60 })],
)
const nombres = (r: ReturnType<typeof explorar>) => r.grupos.map((g) => [g.clave, ...g.juegos.map((j) => j.nombre)])

describe('explorar todos los juegos (v0.194.0)', () => {
  it('cada uno en su tramo; los límites, como en el filtro de la biblioteca', () => {
    expect([90, 89, 60, 59, 0].map((nota) => tramoDe('critica', { critica: d('x', { nota }) }))).toEqual([90, 80, 60, 0, 0])
    expect([0.5, 10, 10.5, 30, 60, 61].map((historia) => tramoDe('duracion', { critica: d('x', { historia }) }))).toEqual([0, 0, 10, 10, 30, 60])
    expect(tramoDe('duracion', { critica: d('x', { completo: 40 }) })).toBe(30)
    expect([tramoDe('impacto', {}), tramoDe('critica', { critica: d('x', {}) }), tramoDe('duracion', { critica: d('x', {}) }), tramoDe('mia', {})]).toEqual([null, null, null, null])
    // La mía se guarda de 0 a 10 y se mira como se enseña: 8,95 es 90
    expect([9, 8.95, 8.9, 5.9, 0].map((mia) => tramoDe('mia', { mia }))).toEqual([90, 90, 80, 0, 0])
  })

  it('por impacto: del mayor al menor y dentro los mejores primero, con los de fuera', () => {
    const r = explorar(lista, 'impacto', { tramos: {} })
    expect(nombres(r)).toEqual([[5, 'Metroid', 'Zelda'], [4, 'Elden Ring', 'Hades'], [3, 'Ikaruga']])
    expect(r.barras.map((b) => b.cuantos)).toEqual([2, 2, 1, 0, 0])
    expect(r).toMatchObject({ sinDato: 1, total: 5 })
  })

  it('por duración, los más cortos primero', () => {
    expect(nombres(explorar(lista, 'duracion', { tramos: {} }))).toEqual([[0, 'Ikaruga', 'Zelda'], [10, 'Metroid', 'Hades'], [30, 'Elden Ring']])
  })

  it('un tramo elegido deja su grupo y no cambia las barras; los de otros ejes, sí', () => {
    const uno = explorar(lista, 'impacto', { tramos: { impacto: 4 } })
    expect(nombres(uno)).toEqual([[4, 'Elden Ring', 'Hades']])
    expect(uno.barras.map((b) => b.cuantos)).toEqual([2, 2, 1, 0, 0])
    const dos = explorar(lista, 'critica', { tramos: { impacto: 4, duracion: 10 } })
    expect(nombres(dos)).toEqual([[90, 'Hades']])
    expect(dos.barras[0].cuantos).toBe(1)
  })

  it('por mi nota (v0.196.0): los de la app, los de fuera y los que ya no están, y se suma a lo demás', () => {
    const e = (id: string, nota?: number) => ({ id, nombre: id === 'q' ? 'Golden Sun' : '', sistema: 'gba' as const, estado: 'terminado' as const, fecha: 1, nota })
    const con = juntarJuegos([juego('a', 'Zelda', 'gb', 'terminado'), juego('b', 'Metroid', 'gbc')], [{ id: 'f', nombre: 'Hades', plataforma: 'PC', estado: 'terminado', nota: 9.2, anadido: 1, cambiado: 1 }, { id: 'g', nombre: 'Elden Ring', estado: 'pendiente', nota: 9, anadido: 1, cambiado: 1 }] as JuegoFuera[], [d('a', { nota: 95 }), d('f', { nota: 70 })], [e('a', 9.6), e('q', 8.5)])
    expect(nombres(explorar(con, 'mia', { tramos: {} }))).toEqual([[90, 'Zelda', 'Hades'], [80, 'Golden Sun']])
    expect(nombres(explorar(con, 'critica', { tramos: { mia: 90 } }))).toEqual([[90, 'Zelda'], [70, 'Hades']])
    expect(con.find((j) => j.id === 'q')).toMatchObject({ quitado: true, estado: 'terminado' })
    expect(con.filter((j) => j.id === 'a')).toHaveLength(1)
  })

  it('se busca por nombre o plataforma, y se filtra por plataforma y por estado', () => {
    expect(nombres(explorar(lista, 'impacto', { texto: 'métroid', tramos: {} }))).toEqual([[5, 'Metroid']])
    expect(explorar(lista, 'impacto', { texto: 'gamecube', tramos: {} }).total).toBe(1)
    expect(explorar(lista, 'impacto', { lugar: 'PC', tramos: {} }).total).toBe(1)
    expect(nombres(explorar(lista, 'impacto', { estado: 'terminado', tramos: {} }))).toEqual([[5, 'Zelda'], [4, 'Hades']])
    expect(lugaresDe(lista).map(([l, n]) => `${l} ${n}`)).toContain('Sin plataforma 1')
  })
})
