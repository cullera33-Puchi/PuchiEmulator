import { describe, expect, it } from 'vitest'
import type { JuegoFuera } from './almacen'
import { textoParaRellenar, leerRespuesta } from './critica'
import { ordenarDiario, resumenDiario } from './diario'
import { conFuera, idNuevo, leerFecha, leerListaFuera, leerNota, lugarDe, plataformaDe, PLATAFORMAS_FUERA, repartirFuera, siglas, textoFecha } from './fuera'
import { textoParaRecomendar } from './paraRecomendar'
import { leerBusqueda, portadaSegura, urlBusqueda } from './portadas'
import { primerTramo, resumir } from './resumen'

const AHORA = new Date(2026, 11, 30, 12).getTime()
const nadie = new Set<string>()
const leer = (t: string, fuera: JuegoFuera[] = [], app: { nombre: string; sistema: 'snes' | 'gc' }[] = [], con = nadie) => leerListaFuera(t, fuera, app, con, AHORA)
const juego = (p: Partial<JuegoFuera>): JuegoFuera => ({ id: idNuevo(), nombre: 'Hades', estado: 'terminado', anadido: 1, cambiado: 1, ...p })

describe('plataformas', () => {
  it('se reconocen escritas de otra forma, y lo que no se sabe queda sin poner', () => {
    expect(['ps5', 'Switch 2', 'PC (Steam)', 'xbox series x', 'nintendo switch', 'SNES', 'Playstation 5'].map(plataformaDe)).toEqual(['PlayStation 5', 'Nintendo Switch 2', 'PC', 'Xbox Series', 'Nintendo Switch', 'Super Nintendo', 'PlayStation 5'])
    expect(['-', '', '?', 'sin plataforma', undefined, 'N/D'].map(plataformaDe)).toEqual(Array(6).fill(undefined))
    expect(plataformaDe('Atari | Jaguar')).toBe('Atari / Jaguar')
  })
  it('las habituales van primero y todas tienen siglas cortas', () => {
    expect(PLATAFORMAS_FUERA.slice(0, 3)).toEqual(['PC', 'Nintendo Switch 2', 'PlayStation 5'])
    for (const p of [...PLATAFORMAS_FUERA, 'GameCube', undefined]) expect(siglas(p).length).toBeLessThanOrEqual(5)
  })
})

describe('fechas a medias', () => {
  it('el día, el mes o solo el año', () => {
    for (const [t, sale, p] of [['14/03/2023', '14/03/2023', undefined], ['2023-03-14', '14/03/2023', undefined], ['03/2023', '03/2023', 'mes'], ['2023-03', '03/2023', 'mes'], ['2021', '2021', 'ano'], ['2026', '2026', 'ano'], ['12/2026', '12/2026', 'mes']] as const) {
      const f = leerFecha(t, AHORA)!
      expect(textoFecha(f)).toBe(sale)
      expect(f.precision).toBe(p)
      expect(f.fecha).toBeLessThanOrEqual(AHORA)
    }
  })
  it('las imposibles y las que no han llegado, no', () => {
    for (const t of ['31/02/2023', '13/2023', '2027', '01/01/2027', 'ayer', '20', '1/1/1900']) expect(leerFecha(t, AHORA)).toBeNull()
  })
})

describe('pegar una lista', () => {
  it('lee una tabla con textos alrededor, y los que vienen sin plataforma', () => {
    const r = leer(`Aquí tienes:
| Nombre | Plataforma | Estado | Mi nota | Fecha | Horas | Comentario |
|---|---|---|---|---|---|---|
| Hades | PC | terminado | 9,5 | 2021 | 60 | Una | joya |
| Elden Ring | - | Abandonado | 7.3 | 03/2022 | - | - |
Mario Kart World | switch 2 | jugando
- Silksong | ps5 | pendiente | - | - | - | -`)
    expect(r).toMatchObject({ iguales: 0, sinPlataforma: 1, dudosas: 0, malas: 0, enApp: [], completados: [] })
    expect(r.nuevos.map(({ id: _i, anadido: _a, cambiado: _c, fecha: _f, ...j }) => j)).toEqual([
      { nombre: 'Hades', plataforma: 'PC', estado: 'terminado', nota: 9.5, precision: 'ano', horas: 60 },
      { nombre: 'Elden Ring', estado: 'abandonado', nota: 7.3, precision: 'mes' },
      { nombre: 'Mario Kart World', plataforma: 'Nintendo Switch 2', estado: 'jugando' },
      { nombre: 'Silksong', plataforma: 'PlayStation 5', estado: 'pendiente' },
    ])
    expect(r.comentarios).toEqual([{ id: r.nuevos[0].id, texto: 'Una / joya' }])
    expect(new Set(r.nuevos.map((j) => j.id)).size).toBe(4)
    for (const j of r.nuevos) expect(j.id).toMatch(/^[0-9a-f]{40}$/)
  })

  it('lo que ya está puesto no cambia: solo se completa lo que falta', () => {
    const hades = juego({ plataforma: 'PC', nota: 8, estado: 'terminado' })
    const suelto = juego({ nombre: 'Elden Ring', estado: 'terminado', nota: undefined })
    const r = leer('HADES | PC | abandonado | 3 | 2020 | 60 | Otro\nElden Ring | PS5 | terminado | 9 | 2022', [hades, suelto])
    expect(r.nuevos).toEqual([])
    const [h, e] = r.completados
    // Ni la nota, ni el estado, ni una fecha que es de otro estado
    expect(h).toEqual({ ...hades, horas: 60, cambiado: AHORA })
    expect(e).toMatchObject({ id: suelto.id, plataforma: 'PlayStation 5', nota: 9, precision: 'ano', estado: 'terminado' })
    expect(r.comentarios).toEqual([{ id: hades.id, texto: 'Otro' }])
    // Pegada otra vez, nada
    const otra = leer('HADES | PC | abandonado | 3 | 2020 | 60 | Otro\nElden Ring | PS5 | terminado | 9 | 2022', r.completados, [], new Set([hades.id]))
    expect(otra).toMatchObject({ nuevos: [], completados: [], comentarios: [], iguales: 2 })
  })

  it('el mismo juego en dos plataformas son dos, y repetido en la lista, uno', () => {
    const r = leer('Hades | PC | terminado\nHades | Switch | terminado\nHades | PC | terminado | 9\nHades | PC | terminado | 5')
    expect(r.nuevos.map((j) => [j.plataforma, j.nota])).toEqual([['PC', 9], ['Nintendo Switch', undefined]])
    // La cuarta trae otra nota: se dice (v0.195.0)
    expect(r).toMatchObject({ iguales: 0, repetidos: ['Hades'] })
  })

  it('los de la app no se duplican ni se tocan; en otra plataforma sí son otro', () => {
    const r = leer('Chrono Trigger | SNES | terminado | 10\nChrono Trigger | PC | terminado', [], [{ nombre: 'Chrono Trigger', sistema: 'snes' }])
    expect(r.enApp).toEqual(['Chrono Trigger'])
    expect(r.nuevos.map((j) => j.plataforma)).toEqual(['PC'])
  })

  it('cuenta lo que no se entiende sin inventarlo', () => {
    const r = leer('Hades | PC | terminado | 110 | mañana | muchas\n? | PC | terminado\nOtro | PC | quizá\nuna línea normal\nuno | dos')
    expect(r).toMatchObject({ dudosas: 1, malas: 3 })
    expect(r.nuevos).toHaveLength(1)
    expect(Object.keys(r.nuevos[0]).sort()).toEqual(['anadido', 'cambiado', 'estado', 'id', 'nombre', 'plataforma'])
  })
  it('la nota, de 0 a 100 o, hasta 10, sobre 10 (v0.196.0)', () => {
    expect(['85', '85/100', '8,5', '8.5/10', '10', '9/100', '100', '0', '11/10', 'ocho', '8 h'].map(leerNota)).toEqual([8.5, 8.5, 8.5, 8.5, 10, 0.9, 10, 0, null, null, null])
  })
  it('las horas con el punto de los millares', () => {
    expect(leer('A | PC | terminado | - | - | 1.200\nB | PC | terminado | - | - | 1.25\nC | PC | terminado | - | - | 12,5 h').nuevos.map((j) => j.horas)).toEqual([1200, 1.25, 12.5])
  })
  it('un nombre en japonés vale', () => {
    expect(leer('ゼルダ | PC | terminado\n龍 | PC | jugando').nuevos).toHaveLength(2)
  })
})

describe('lo que no entra de una lista se dice (v0.195.0)', () => {
  it('el mismo juego dos veces con otros datos, y las líneas a medias', () => {
    const r = leer('Hades | PC | terminado | 9 | 2021 | 30 | la primera\nHades | PC | terminado | 10 | 2024 | 60 | la segunda\nBalatro | PC | pendiente\nBalatro | PC | pendiente\nCeleste | PC')
    expect(r.nuevos.map((j) => [j.nombre, j.nota])).toEqual([['Hades', 9], ['Balatro', undefined]])
    expect(r).toMatchObject({ repetidos: ['Hades'], iguales: 1, malas: 1 })
  })
})

describe('en el diario y en los resúmenes', () => {
  const app = { id: 'a'.repeat(40), nombre: 'Chrono Trigger', sistema: 'snes' as const, estado: 'terminado' as const, fecha: new Date(2021, 6, 20).getTime(), nota: 10 }
  const fuera = [
    juego({ plataforma: 'PC', ...leerFecha('2021', AHORA)!, nota: 9, horas: 60 }),
    juego({ nombre: 'Balatro', plataforma: 'PC', ...leerFecha('07/2021', AHORA)! }),
    juego({ nombre: 'Sin fecha' }),
    juego({ nombre: 'Silksong', estado: 'jugando' }),
  ]
  const todo = conFuera([app], fuera)
  it('salen con los de la app, y sin fecha, al final', () => {
    expect(ordenarDiario(todo).map((e) => e.nombre)).toEqual(['Chrono Trigger', 'Balatro', 'Hades', 'Sin fecha'])
    expect(resumenDiario(todo, AHORA)).toMatchObject({ terminados: 4, conNota: 2, media: 9.5, esteAño: 0 })
    expect(todo.map(lugarDe)).toEqual(['Super Nintendo', 'PC', 'PC', 'sin plataforma'])
    expect(repartirFuera(fuera)).toMatchObject({ jugando: [{ nombre: 'Silksong' }], pendientes: [], sinPlataforma: [{ nombre: 'Silksong' }, { nombre: 'Sin fecha' }].reverse().sort((a, b) => b.nombre.localeCompare(a.nombre)).reverse() })
  })
  it('del que solo se sabe el año sale en el año y no en un mes', () => {
    const ano = resumir([], todo, { tipo: 'ano', ano: 2021, mes: 0 }, AHORA)
    expect(ano.terminados.map((j) => j.entrada.nombre)).toEqual(['Chrono Trigger', 'Balatro', 'Hades'])
    expect(ano.terminados[2].ms).toBe(60 * 3_600_000)
    expect(ano.meses.map((m) => [m.tramo.mes, m.terminados])).toEqual([[6, 2]])
    expect(resumir([], todo, { tipo: 'mes', ano: 2021, mes: 6 }, AHORA).terminados).toHaveLength(2)
    expect(primerTramo([], todo, 'ano')?.ano).toBe(2021)
    expect(primerTramo([], conFuera([], [fuera[2]]), 'ano')).toBeNull()
  })
})

describe('para el chat', () => {
  const fuera = [juego({ plataforma: 'PlayStation 5', ...leerFecha('2021', AHORA)!, nota: 9.25, horas: 60.5 }), juego({ nombre: 'Silksong', estado: 'pendiente' }), juego({ nombre: 'Balatro', estado: 'jugando', plataforma: 'PC' })]
  it('van todos, también sin plataforma, con su nota y sus horas', () => {
    const t = textoParaRecomendar({ juegos: [], sesiones: [], diario: [], notas: [{ id: fuera[0].id, texto: 'Muy bueno', fecha: 1 }], critica: [{ id: fuera[0].id, fecha: 1, nota: 93 }], fuera }, AHORA, '1')
    expect(t).toContain('## Fuera de la app: 3 juegos')
    expect(t).toContain('### Terminados: 1\n- Hades | PlayStation 5 | terminado en 2021 | mi nota 93 | Metacritic 93 | 60,5 h jugadas')
    expect(t).toContain('### Pendientes: 1\n- Silksong | sin plataforma')
    expect(t).toContain('### Jugando ahora: 1\n- Balatro | PC')
    expect(t).toContain('- Hades: Muy bueno')
  })
  it('sin ninguno, el texto es el de antes', () => {
    const t = textoParaRecomendar({ juegos: [], sesiones: [], diario: [], notas: [] }, AHORA, '1')
    expect(t).not.toContain('uera de la app')
  })
  it('entran en la lista de Metacritic y su respuesta los reconoce por el código y por el nombre', () => {
    const t = textoParaRellenar(fuera)
    expect(t).toMatch(new RegExp(`^${fuera[0].id.slice(0, 6)}\\w* \\| Hades \\| PlayStation 5$`, 'm'))
    expect(t).toMatch(/\| Silksong \| -$/m)
    const r = leerRespuesta(`${fuera[0].id.slice(0, 8)} | 93 | 23 | 95 | 4 | x | Hades\n? | 90 | 27 | 60 | 3 | y | Silksong`, fuera, 1)
    expect(r.datos.map((d) => d.id)).toEqual([fuera[0].id, fuera[1].id])
  })
})

describe('carátulas de la Wikipedia', () => {
  const pagina = (title: string, index: number, description?: string, source?: string) => ({ title, index, description, ...(source ? { thumbnail: { source } } : {}) })
  const respuesta = {
    query: {
      pages: [
        pagina('Mario Kart (soundtrack)', 1, 'Album', 'https://upload.wikimedia.org/c.jpg'),
        pagina('Mario Kart 8', 3, '2014 video game', 'https://upload.wikimedia.org/8.jpg'),
        pagina('Mario Kart World', 2, '2025 video game', 'https://upload.wikimedia.org/w.jpg'),
        pagina('Nintendo', 4, 'Company'),
      ],
    },
  }
  it('solo las que tienen imagen, y los videojuegos primero', () => {
    const p = leerBusqueda(respuesta)
    expect(p.map((x) => x.titulo)).toEqual(['Mario Kart World', 'Mario Kart 8', 'Mario Kart (soundtrack)'])
    expect(portadaSegura('Mario Kart World', p)?.url).toBe('https://upload.wikimedia.org/w.jpg')
    expect(portadaSegura('Mario Kart', p)).toBeNull()
    expect(leerBusqueda({ error: {} })).toEqual([])
  })
  it('dos juegos con el mismo nombre: no se elige sola', () => {
    const p = leerBusqueda({ query: { pages: [pagina('God of War (2005 video game)', 1, 'x', 'https://a/1.jpg'), pagina('God of War (2018 video game)', 2, 'x', 'https://a/2.jpg')] } })
    expect(portadaSegura('God of War', p)).toBeNull()
  })
  it('la búsqueda solo lleva el nombre', () => {
    const u = new URL(urlBusqueda(' Pokémon & co '))
    expect(u.origin).toBe('https://en.wikipedia.org')
    expect(u.searchParams.get('gsrsearch')).toBe('Pokémon & co video game')
    expect(u.searchParams.get('origin')).toBe('*')
  })
})
