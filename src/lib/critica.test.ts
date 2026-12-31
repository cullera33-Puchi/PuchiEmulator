import { describe, expect, it } from 'vitest'
import type { DatosCritica, Juego } from './almacen'
import { ordenarJuegos, prepararBiblioteca } from './biblioteca'
import { codigos, juntarCritica, leerRespuesta, pasaFiltro, resumenCritica, textoParaRellenar, textoTactil } from './critica'

const id = (p: string) => p.padEnd(40, '0')
const juego = (i: string, nombre: string, mas: Partial<Juego> = {}): Juego => ({ id: id(i), nombre, sistema: 'gba', titulo: '', nombreFichero: 'x', tam: 1, anadido: 1, ...mas })
const JUEGOS = [juego('a1b2c3d', 'Golden Sun'), juego('a1b2c3e', 'Metroid Fusion'), juego('ffff', 'Chrono | Trigger', { sistema: 'snes' }), juego('1111', 'Tetris', { sistema: 'gb' }), juego('2222', 'Tetris', { sistema: 'nes' })]

describe('la lista para el chat', () => {
  it('un código por juego, más largo si dos empiezan igual', () => {
    const c = codigos(JUEGOS)
    expect(c.get(id('a1b2c3d'))).toBe('a1b2c3d')
    expect(c.get(id('ffff'))).toBe('ffff00')
    expect(new Set(c.values()).size).toBe(5)
  })

  it('cada juego en su línea, y los códigos valen aunque solo vayan algunos', () => {
    const t = textoParaRellenar([JUEGOS[0], JUEGOS[2]], JUEGOS)
    expect(t).toContain('estos 2 juegos')
    expect(t).toContain('\na1b2c3d | Golden Sun | Game Boy Advance\n')
    expect(t).toContain('\nffff00 | Chrono / Trigger | Super Nintendo\n')
    // La propia lista no es una respuesta
    expect(leerRespuesta(t, JUEGOS, 1)).toEqual({ datos: [], conDatos: 0, sinJuego: 0, malas: 0 })
  })
})

describe('lo que vuelve del chat', () => {
  const leer = (t: string) => leerRespuesta(t, JUEGOS, 9)

  it('con textos alrededor, tablas, comas, medias horas y notas aproximadas', () => {
    const r = leer(
      [
        'Aquí tienes:',
        '```',
        'código | nota | horas de la historia | horas al completo | nombre',
        'a1b2c3d | 91 | 22 | 27,5 | Golden Sun',
        '| A1B2C3E | 92/100 | 4½ h | 9 horas | Metroid Fusion |',
        '|---|---|---|---|---|',
        '- `ffff00` | ~95 | - | n/d | Chrono',
        '```',
        'Fuentes: Metacritic | HowLongToBeat',
      ].join('\n'),
    )
    expect(r).toEqual({
      datos: [
        { id: id('a1b2c3d'), fecha: 9, nota: 91, historia: 22, completo: 27.5 },
        { id: id('a1b2c3e'), fecha: 9, nota: 92, historia: 4.5, completo: 9 },
        { id: id('ffff'), fecha: 9, nota: 95, estimada: true },
      ],
      conDatos: 3,
      sinJuego: 0,
      malas: 0,
    })
  })

  it('el impacto histórico, con su porqué, o sin las dos columnas', () => {
    const r = leer(['a1b2c3d | 91 | 22 | 27 | 3 | Llevó el rol de consola a la portátil. | Golden Sun', 'a1b2c3e | 92 | 4 | 9 | 5/5 | - | Metroid Fusion', '? | ~95 | 23 | 41 | - | - | Chrono / Trigger', '111100 | 80 | - | - | Tetris'].join('\n'))
    expect(r.datos).toEqual([
      { id: id('a1b2c3d'), fecha: 9, nota: 91, historia: 22, completo: 27, impacto: 3, porque: 'Llevó el rol de consola a la portátil.' },
      { id: id('a1b2c3e'), fecha: 9, nota: 92, historia: 4, completo: 9, impacto: 5 },
      { id: id('ffff'), fecha: 9, nota: 95, estimada: true, historia: 23, completo: 41 },
      { id: id('1111'), fecha: 9, nota: 80 },
    ])
    expect(r.malas).toBe(0)
  })

  it('los controles táctiles solos: con su cabecera o sin ella, y sin confundirlos con una nota (v0.212.0)', () => {
    const r = leer(['código | controles táctiles | por qué | nombre', '|---|---|---|---|', 'a1b2c3d | 5 | Por turnos, sin prisa. | Golden Sun', 'a1b2c3e | 2/5 | - | Metroid Fusion', 'ffff00 | - | - | Chrono / Trigger', '111100 | 9 | No es de 1 a 5 | Tetris'].join('\n'))
    expect(r).toEqual({
      datos: [
        { id: id('a1b2c3d'), fecha: 9, soloTactil: true, tactil: 5, tactilPorque: 'Por turnos, sin prisa.' },
        { id: id('a1b2c3e'), fecha: 9, soloTactil: true, tactil: 2 },
        { id: id('ffff'), fecha: 9, soloTactil: true },
      ],
      conDatos: 2,
      sinJuego: 0,
      malas: 1,
    })
    // La segunda parte suele venir sin cabecera
    expect(leer('a1b2c3d | 4 | Por turnos | Golden Sun').datos[0]).toMatchObject({ tactil: 4, tactilPorque: 'Por turnos' })
    expect(leer('? | 4 | Por turnos | golden sun').datos[0]).toMatchObject({ tactil: 4 })
    // Una nota baja con sus horas es una nota
    expect(leer('a1b2c3d | 5 | 22 | 27 | Golden Sun').datos[0]).toEqual({ id: id('a1b2c3d'), fecha: 9, nota: 5, historia: 22, completo: 27 })
    expect(leer('a1b2c3d | - | - | - | Golden Sun').datos[0]).toEqual({ id: id('a1b2c3d'), fecha: 9 })
  })

  it('con todo en la misma línea, y las dos listas pegadas a la vez en cualquier orden', () => {
    const todo = leer('a1b2c3d | 91 | 22 | 27 | 3 | Llevó el rol a la portátil. | 5 | Por turnos. | Golden Sun').datos[0]
    expect(todo).toEqual({ id: id('a1b2c3d'), fecha: 9, nota: 91, historia: 22, completo: 27, impacto: 3, porque: 'Llevó el rol a la portátil.', tactil: 5, tactilPorque: 'Por turnos.' })
    expect(leer('a1b2c3d | 91 | 22 | 27 | - | - | - | - | Golden Sun').datos[0]).toEqual({ id: id('a1b2c3d'), fecha: 9, nota: 91, historia: 22, completo: 27 })
    const [a, b] = ['código | nota | horas de la historia | horas al completo | nombre\na1b2c3d | 91 | 22 | 27 | Golden Sun', 'código | controles táctiles | por qué | nombre\na1b2c3d | 5 | Por turnos. | Golden Sun']
    for (const t of [`${a}\n${b}`, `${b}\n${a}`]) expect(leer(t).datos).toEqual([{ id: id('a1b2c3d'), fecha: 9, nota: 91, historia: 22, completo: 27, tactil: 5, tactilPorque: 'Por turnos.' }])
  })

  it('las dos listas para el chat: los controles, solo si hay juegos de la app', () => {
    const t = textoTactil([JUEGOS[0]], JUEGOS)
    expect(t).toContain('a este juego de mi biblioteca')
    expect(t).toContain('\ncódigo | controles táctiles | por qué | nombre\n')
    expect(t).toContain('\na1b2c3d | Golden Sun | Game Boy Advance\n')
    expect(leer(t).datos).toEqual([])
    expect(textoParaRellenar(JUEGOS)).toContain('| impacto | por qué | controles táctiles | por qué | nombre\n')
    const fuera = textoParaRellenar([{ id: id('9999'), nombre: 'Hades', plataforma: 'PC' }])
    expect(fuera).toContain('| impacto | por qué | nombre\n')
    expect(fuera).not.toContain('táctiles')
  })

  it('sin código, por el nombre, si solo hay uno que se llame así', () => {
    expect(leer('? | 91 | 22 | 27 | golden sun').datos).toHaveLength(1)
    expect(leer('? | 80 | 1 | 2 | Tetris')).toMatchObject({ datos: [], sinJuego: 1 })
    expect(leer('abc999 | 80 | 1 | 2 | Otro')).toMatchObject({ datos: [], sinJuego: 1 })
  })

  it('un juego sin ningún dato cuenta como buscado, y lo que no se entiende se dice', () => {
    expect(leer('111100 | - | - | - | Tetris')).toEqual({ datos: [{ id: id('1111'), fecha: 9 }], conDatos: 0, sinJuego: 0, malas: 0 })
    expect(leer('111100 | 120 | muchas | 3 | Tetris')).toEqual({ datos: [{ id: id('1111'), fecha: 9, completo: 3 }], conDatos: 1, sinJuego: 0, malas: 1 })
  })

  it('un guion no borra lo que ya había', () => {
    const antes: DatosCritica = { id: 'x', fecha: 1, nota: 80, estimada: true, historia: 5 }
    expect(juntarCritica(antes, { id: 'x', fecha: 2, completo: 9 })).toEqual({ id: 'x', fecha: 2, nota: 80, estimada: true, historia: 5, completo: 9 })
    expect(juntarCritica(antes, { id: 'x', fecha: 2, nota: 84 })).toEqual({ id: 'x', fecha: 2, nota: 84, historia: 5 })
  })
})

describe('ordenar y filtrar', () => {
  const critica = new Map<string, DatosCritica>([
    [id('a1b2c3d'), { id: '', fecha: 1, nota: 91, historia: 22 }],
    [id('a1b2c3e'), { id: '', fecha: 1, nota: 92, historia: 10 }],
    [id('ffff'), { id: '', fecha: 1, nota: 70, completo: 40 }],
  ])
  const nombres = (l: Juego[]) => l.map((j) => j.nombre)

  it('la nota, de mejor a peor; la duración, de corto a largo; sin dato, al final', () => {
    expect(nombres(ordenarJuegos(JUEGOS, { orden: 'critica', critica })).slice(0, 3)).toEqual(['Metroid Fusion', 'Golden Sun', 'Chrono | Trigger'])
    expect(nombres(ordenarJuegos(JUEGOS, { orden: 'duracion', critica }))).toEqual(['Metroid Fusion', 'Golden Sun', 'Chrono | Trigger', 'Tetris', 'Tetris'])
    expect(nombres(ordenarJuegos(JUEGOS, { orden: 'duracion', critica, inverso: true })).slice(0, 3)).toEqual(['Chrono | Trigger', 'Golden Sun', 'Metroid Fusion'])
  })

  it('cada duración en un solo tramo, y sin el dato no sale', () => {
    expect(nombres(prepararBiblioteca(JUEGOS, { orden: 'nombre', critica, filtro: { tramo: 'corto' } }).resto)).toEqual(['Metroid Fusion'])
    expect(nombres(prepararBiblioteca(JUEGOS, { orden: 'nombre', critica, filtro: { tramo: 'medio' } }).resto)).toEqual(['Golden Sun'])
    expect(nombres(prepararBiblioteca(JUEGOS, { orden: 'nombre', critica, filtro: { tramo: 'largo' } }).resto)).toEqual(['Chrono | Trigger'])
    expect(nombres(prepararBiblioteca(JUEGOS, { orden: 'nombre', critica, filtro: { minima: 91 } }).resto)).toEqual(['Golden Sun', 'Metroid Fusion'])
    expect(pasaFiltro(undefined, {})).toBe(true)
    expect(pasaFiltro({ id: '', fecha: 1, impacto: 4 }, { impacto: 4 })).toBe(true)
    expect(pasaFiltro({ id: '', fecha: 1, impacto: 4 }, { impacto: 5 })).toBe(false)
    expect(pasaFiltro(undefined, { minima: 70 })).toBe(false)
    // Mi nota (v0.196.0), con la de la crítica o sin ella
    const notas = new Map([[id('a1b2c3d'), 9], [id('ffff'), 7.95]])
    expect(nombres(prepararBiblioteca(JUEGOS, { orden: 'nota', notas, filtro: { mia: 80 } }).resto)).toEqual(['Chrono | Trigger', 'Golden Sun'].reverse())
    expect(pasaFiltro(undefined, { mia: 70 })).toBe(false)
    expect(pasaFiltro({ id: '', fecha: 1, nota: 95 }, { mia: 90, minima: 90 }, 8.9)).toBe(false)
  })

  it('el resumen de un juego', () => {
    expect(resumenCritica({ id: '', fecha: 1, nota: 91, historia: 22, completo: 27.5 })).toBe('Metacritic 91, 22 h, 27,5 h al completo')
    expect(resumenCritica({ id: '', fecha: 1, nota: 80, estimada: true })).toBe('Nota aproximada 80')
    expect(resumenCritica({ id: '', fecha: 1 })).toBe('')
  })
})

describe('para jugar sin mando (v0.212.0)', () => {
  const de = (tactil?: number): DatosCritica => ({ id: '', fecha: 1, ...(tactil ? { tactil } : {}) })
  it('el filtro va desde un valor, y sin el dato no sale', () => {
    expect([undefined, 3, 4, 5].map((n) => pasaFiltro(de(n), { tactil: 4 }))).toEqual([false, false, true, true])
    expect(resumenCritica(de(4))).toBe('controles táctiles 4 de 5')
  })
  it('se suma a lo que había sin borrarlo, y buscar después lo demás quita la marca', () => {
    const antes: DatosCritica = { id: 'a', fecha: 1, nota: 91, estimada: true, historia: 22, impacto: 4, porque: 'x' }
    expect(juntarCritica(antes, { id: 'a', fecha: 2, tactil: 5, soloTactil: true })).toEqual({ ...antes, fecha: 2, tactil: 5 })
    const solo: DatosCritica = { id: 'a', fecha: 1, tactil: 5, tactilPorque: 'y', soloTactil: true }
    expect(juntarCritica(solo, { id: 'a', fecha: 2, tactil: 4, soloTactil: true })).toEqual({ ...solo, fecha: 2, tactil: 4 })
    expect(juntarCritica(solo, { id: 'a', fecha: 2, nota: 80 })).toEqual({ id: 'a', fecha: 2, nota: 80, tactil: 5, tactilPorque: 'y' })
  })
  it('ordena de más fácil a más difícil, y los que no lo tienen, al final', () => {
    const critica = new Map(JUEGOS.map((j, i) => [j.id, de([2, 5, undefined, 4, undefined][i])]))
    expect(ordenarJuegos(JUEGOS, { orden: 'tactil', critica }).map((j) => critica.get(j.id)!.tactil)).toEqual([5, 4, 2, undefined, undefined])
  })
})
