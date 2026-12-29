import { describe, expect, it } from 'vitest'
import type { Juego } from './almacen'
import { alAbrir, buscarDiscosSueltos, conEstado, estadoDe, juegosJugados, ordenarConsolas, prepararBiblioteca, resumenEstados, seguirJugando, terminados } from './biblioteca'

const juego = (id: string, nombre: string, extra: Partial<Juego> = {}): Juego => ({ id, nombre, sistema: 'gba', titulo: '', nombreFichero: '', tam: 0, anadido: 0, ...extra })

describe('biblioteca: búsqueda, orden y favoritos', () => {
  const juegos = [
    juego('1', 'Pokémon Esmeralda', { ultimaVez: 30, titulo: 'POKEMON EMER' }),
    juego('2', 'Golden Sun', { ultimaVez: 10, favorito: true }),
    juego('3', 'Final Fantasy VI Advance', { ultimaVez: 20 }),
    juego('4', 'Final Fantasy IV Advance'),
  ]
  const nombres = (l: Juego[]) => l.map((j) => j.nombre)

  it('favoritos aparte y primero; el resto, el último jugado antes', () => {
    const r = prepararBiblioteca(juegos)
    expect(nombres(r.favoritos)).toEqual(['Golden Sun'])
    expect(nombres(r.resto)).toEqual(['Pokémon Esmeralda', 'Final Fantasy VI Advance', 'Final Fantasy IV Advance'])
  })

  it('busca sin acentos ni mayúsculas, por palabras y también en el título de la ROM', () => {
    expect(nombres(prepararBiblioteca(juegos, { texto: 'pokemon' }).resto)).toEqual(['Pokémon Esmeralda'])
    expect(nombres(prepararBiblioteca(juegos, { texto: 'emer' }).resto)).toEqual(['Pokémon Esmeralda'])
    expect(nombres(prepararBiblioteca(juegos, { texto: 'fantasy iv' }).resto)).toEqual(['Final Fantasy IV Advance'])
    expect(prepararBiblioteca(juegos, { texto: 'zelda' })).toEqual({ favoritos: [], resto: [] })
  })

  it('ordena por nombre o por tiempo jugado', () => {
    expect(nombres(prepararBiblioteca(juegos, { orden: 'nombre' }).resto)).toEqual(['Final Fantasy IV Advance', 'Final Fantasy VI Advance', 'Pokémon Esmeralda'])
    const tiempos = new Map([
      ['4', 5000],
      ['1', 100],
    ])
    expect(nombres(prepararBiblioteca(juegos, { orden: 'tiempo', tiempos }).resto)).toEqual(['Final Fantasy IV Advance', 'Pokémon Esmeralda', 'Final Fantasy VI Advance'])
  })

  it('por nota, fecha en que se añadió y tamaño, y al revés; sin el dato, al final en los dos sentidos (v0.178.0)', () => {
    const l = [juego('a', 'A', { anadido: 1, tam: 30 }), juego('b', 'B', { anadido: 3, tam: 10 }), juego('c', 'C', { anadido: 2, tam: 20 })]
    const de = (como: Parameters<typeof prepararBiblioteca>[1]) => prepararBiblioteca(l, como).resto.map((j) => j.id).join('')
    const notas = new Map([
      ['a', 0],
      ['c', 8.5],
    ])
    expect(de({ orden: 'nota', notas })).toBe('cab')
    expect(de({ orden: 'nota', notas, inverso: true })).toBe('acb')
    expect(de({ orden: 'anadido' })).toBe('bca')
    expect(de({ orden: 'anadido', inverso: true })).toBe('acb')
    expect(de({ orden: 'tamano' })).toBe('acb')
    expect(de({ orden: 'nombre', inverso: true })).toBe('cba')
    // Sin jugar: por nombre, también al revés
    expect(de({ orden: 'reciente', inverso: true })).toBe('abc')
  })
})

describe('estado de cada juego y seguir jugando', () => {
  it('sin estado elegido: pendiente si no se ha abierto y probando si sí; jugando, solo si se marca', () => {
    expect(estadoDe(juego('1', 'A'))).toBe('pendiente')
    expect(estadoDe(juego('1', 'A', { ultimaVez: 5 }))).toBe('probando')
    expect(estadoDe(juego('1', 'A', { ultimaVez: 5, estado: 'jugando' }))).toBe('jugando')
    expect(estadoDe(juego('1', 'A', { ultimaVez: 5, estado: 'abandonado' }))).toBe('abandonado')
  })

  it('al terminarlo anota la fecha, la conserva si se vuelve a marcar y la quita al cambiar', () => {
    const t = conEstado(juego('1', 'A'), 'terminado', 100)
    expect(t).toMatchObject({ estado: 'terminado', terminado: 100 })
    expect(conEstado(t, 'terminado', 200).terminado).toBe(100)
    expect(conEstado(t, 'jugando', 300).terminado).toBeUndefined()
  })

  it('abrir un pendiente lo pasa a probando; lo marcado como jugando y lo terminado no cambian', () => {
    expect(alAbrir(juego('1', 'A', { estado: 'pendiente' }), 9)).toMatchObject({ estado: 'probando', ultimaVez: 9 })
    expect(alAbrir(juego('1', 'A', { estado: 'jugando' }), 9).estado).toBe('jugando')
    expect(alAbrir(juego('1', 'A', { estado: 'terminado' }), 9).estado).toBe('terminado')
  })

  it('filtra la biblioteca por estado y cuenta cuántos hay de cada uno', () => {
    const l = [juego('1', 'A', { ultimaVez: 1 }), juego('2', 'B'), juego('3', 'C', { estado: 'terminado', terminado: 5 }), juego('4', 'D', { estado: 'terminado', terminado: 9 })]
    expect(prepararBiblioteca(l, { estado: 'terminado', orden: 'nombre' }).resto.map((j) => j.id)).toEqual(['3', '4'])
    expect(resumenEstados(l)).toEqual({ pendiente: 1, probando: 1, jugando: 0, terminado: 2, abandonado: 0 })
    expect(terminados(l).map((j) => j.id)).toEqual(['4', '3'])
  })

  it('seguir jugando: con alguno marcado como jugando, solo los marcados, del más reciente al más antiguo', () => {
    const l = Array.from({ length: 8 }, (_, i) => juego(String(i), `J${i}`, { ultimaVez: i + 1 }))
    l[2].estado = 'jugando'
    l[5].estado = 'jugando'
    // Marcado sin haberlo abierto: sale el último
    l.push(juego('x', 'Sin abrir', { estado: 'jugando' }))
    expect(seguirJugando(l).map((j) => j.id)).toEqual(['5', '2', 'x'])
    // Al desmarcarlos todos, vuelven los últimos abiertos
    for (const j of l) if (j.estado === 'jugando') j.estado = 'probando'
    expect(seguirJugando(l, 3).map((j) => j.id)).toEqual(['7', '6', '5'])
  })

  it('seguir jugando sin ninguno marcado: los últimos abiertos sin terminados ni abandonados, como mucho cinco', () => {
    const l = Array.from({ length: 8 }, (_, i) => juego(String(i), `J${i}`, { ultimaVez: i + 1 }))
    l[7].estado = 'terminado'
    l[6].estado = 'abandonado'
    l.push(juego('x', 'Sin jugar'))
    expect(seguirJugando(l).map((j) => j.id)).toEqual(['5', '4', '3', '2', '1'])
  })
})

describe('ordenarConsolas', () => {
  const juegos = [{ sistema: 'gba' as const }, { sistema: 'gba' as const }, { sistema: 'nds' as const }, { sistema: 'gbc' as const }, { sistema: 'md' as const }]

  it('primero la más jugada; Game Boy Color cuenta en su consola, y las vacías van aparte', () => {
    const r = ordenarConsolas(juegos, [
      { sistema: 'nds', ms: 5_000 },
      { sistema: 'gbc', ms: 3_000 },
      { sistema: 'gb', ms: 3_000 },
      { sistema: 'gba', ms: 1_000 },
    ])
    expect(r.conJuegos).toEqual(['gb', 'nds', 'gba', 'md'])
    expect(r.sinJuegos).toEqual(['nes', 'snes', 'n64', 'gc', 'psx', 'ps2', 'psp', 'vita', 'n3ds', 'sms', 'mcd', 'saturn', 'dc', 'neogeo'])
  })

  it('sin tiempo jugado, la que tiene más juegos y después el orden de siempre', () => {
    expect(ordenarConsolas(juegos, []).conJuegos).toEqual(['gba', 'gb', 'nds', 'md'])
  })

  it('el tiempo de un juego quitado sigue contando, pero una consola sin juegos no sube', () => {
    expect(ordenarConsolas(juegos, [{ sistema: 'snes', ms: 9_000 }, { sistema: 'md', ms: 10 }]).conJuegos[0]).toBe('md')
  })
})

describe('discos sueltos de PlayStation (v0.50.0)', () => {
  const disco = (id: string, nombreFichero: string, discos = 1): Juego =>
    ({ id, nombre: nombreFichero, sistema: 'psx', titulo: '', nombreFichero, tam: 1, anadido: 0, disco: { carpeta: id, principal: 'disco.chd', ficheros: ['disco.chd'], discos } }) as Juego

  it('agrupa los juegos que son discos de otro y deja aparte los jugados y los repetidos', () => {
    const juegos = [
      disco('k1', 'KOUDELKA CD1.chd'),
      disco('k2', 'KOUDELKA CD2.chd'),
      disco('k3', 'Koudelka CD3.chd'),
      disco('k3b', 'KOUDELKA CD3 2.chd'),
      disco('p1', 'PARASITE EVE CD1.chd'),
      disco('p2', 'PARASITE EVE CD2 2.chd'),
      disco('pe2', 'Parasite Eve 2.chd'),
      disco('ff', 'Final Fantasy IX.chd', 4),
    ]
    const r = buscarDiscosSueltos(juegos, new Set(['p2']))
    expect(r.map((g) => [g.nombre, g.destino.id, g.sueltos.map((j) => j.id), g.jugados.map((j) => j.id)])).toEqual([
      ['KOUDELKA', 'k1', ['k2', 'k3'], []],
      // El jugado se queda como destino y el otro se le junta
      ['PARASITE EVE', 'p2', ['p1'], []],
    ])
  })

  it('un disco con texturas en HD cuenta como jugado: no se junta con otro, que borraría su pack (v0.105.0)', async () => {
    const pack = { ...disco('p2', 'PARASITE EVE CD2.chd'), texturas: { fichero: 'texturas-1.zip', nombre: 'pack.rar', tam: 1, imagenes: 1, codigos: [] } } as unknown as Juego
    const aparte = await juegosJugados([pack])
    expect([...aparte]).toEqual(['p2'])
    expect(buscarDiscosSueltos([disco('p1', 'PARASITE EVE CD1.chd'), pack], aparte).map((g) => [g.destino.id, g.sueltos.map((j) => j.id)])).toEqual([['p2', ['p1']]])
  })

  it('sin discos sueltos, nada', () => {
    expect(buscarDiscosSueltos([disco('a', 'Juego (Disc 1).chd'), disco('b', 'Otro (Disc 2).chd')], new Set())).toEqual([])
  })

  it('los sueltos van al juego que ya tiene varios discos, también uno solo (v0.51.8)', () => {
    const varios = { ...disco('j12', 'Juego (Disc 1).chd', 2), disco: { carpeta: 'j12', principal: 'discos.m3u', ficheros: ['disco1.chd', 'disco2.chd', 'discos.m3u'], discos: 2, lista: ['disco1.chd', 'disco2.chd'], numeros: [1, 2], base: 'juego' } } as Juego
    const r = buscarDiscosSueltos([varios, disco('j3', 'Juego CD3.chd'), disco('j4', 'Juego CD4.chd')], new Set())
    expect(r.map((g) => [g.destino.id, g.sueltos.map((j) => j.id)])).toEqual([['j12', ['j3', 'j4']]])
    expect(buscarDiscosSueltos([varios, disco('j3', 'Juego CD3.chd')], new Set()).map((g) => g.sueltos.map((j) => j.id))).toEqual([['j3']])
    // Sin nombre de juego («CD1»), no se agrupa con nada
    expect(buscarDiscosSueltos([disco('x1', 'CD1.chd'), disco('x2', 'CD2.chd')], new Set())).toEqual([])
  })
})
