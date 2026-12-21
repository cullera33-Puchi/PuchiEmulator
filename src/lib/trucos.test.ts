import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Truco } from './almacen'
import { baseTrucos, elegirTrucos, envios, esDeRol, juntarTrucos, leerCht, limpiarCodigo, normalizarSerie, paisesDe, paisSaturn, porVersion, revisionDe, trucosPorSerie, urlTrucos, versionN64, type FicheroTrucos } from './trucos'
import { buscarEn, palabras } from './caratulas'
import { serieN64 } from './sistemas'

const truco = (codigo: string, activo = true, nombre = 'T'): Truco => ({ nombre, codigo, activo })

describe('trucos (v0.48.0)', () => {
  it('lee un fichero .cht de libretro y deja fuera los que no tienen código', () => {
    const cht = [
      'cheats = 4',
      '',
      'cheat0_desc = "Infinite \\"Lives\\""',
      'cheat0_code = "7E0DBE09"',
      'cheat0_enable = false',
      '',
      'cheat1_desc = "Max Money"',
      'cheat1_code = "7E1234FF+7E1235FF"',
      'cheat1_enable = true',
      '',
      'cheat2_desc = "Memory search (RetroArch)"',
      'cheat2_handler = "1"',
      '',
      'cheat3_code = "ABCD-1234"',
    ].join('\r\n')
    expect(leerCht(cht)).toEqual([
      { nombre: 'Infinite "Lives"', codigo: '7E0DBE09', activo: false },
      // Llegan todos sin poner: los pone el usuario
      { nombre: 'Max Money', codigo: '7E1234FF+7E1235FF', activo: false },
      { nombre: 'Truco 4', codigo: 'ABCD-1234', activo: false },
    ])
  })

  it('limpia el código pegado: espacios a los lados y saltos de línea', () => {
    expect(limpiarCodigo('  7E00001F\n7E000100 \n')).toBe('7E00001F+7E000100')
    expect(limpiarCodigo('+A++B+')).toBe('A+B')
    expect(limpiarCodigo('82000000 0063')).toBe('82000000 0063')
  })

  it('manda solo los activos, uno por llamada', () => {
    const r = envios([truco('7E00001F'), truco('7E000200', false), truco('7E000300')], 'snes')
    expect(r).toEqual({ codigos: ['7E00001F', '7E000300'], fuera: [] })
  })

  it('parte los códigos largos donde se puede (Super Nintendo) y deja fuera los que no (GBA sin tope, PlayStation…)', () => {
    const largo = Array.from({ length: 40 }, (_, i) => `7E${String(i).padStart(4, '0')}FF`).join('+')
    const { codigos, fuera } = envios([truco(largo)], 'snes')
    expect(fuera).toEqual([])
    expect(codigos.length).toBeGreaterThan(1)
    expect(codigos.every((c) => c.length <= 250)).toBe(true)
    expect(codigos.join('+')).toBe(largo)
    // En Game Boy no se parte (hay códigos que dependen del anterior), pero el tope es mucho mayor
    expect(envios([truco(largo)], 'gba').codigos).toEqual([largo])
    // Una parte sola más larga que el tope no se puede poner
    const enorme = truco('A'.repeat(300))
    expect(envios([enorme], 'md')).toEqual({ codigos: [], fuera: [enorme] })
  })

  it('elige el fichero solo si la coincidencia es segura', () => {
    const f = (nombre: string): FicheroTrucos => ({ nombre, carpeta: 'Nintendo - Super Nintendo Entertainment System', puntos: 1, exacto: true })
    expect(elegirTrucos('Chrono Trigger', [f('Chrono Trigger (USA)')])?.nombre).toBe('Chrono Trigger (USA)')
    expect(elegirTrucos('Chrono', [{ ...f('Chrono Trigger (USA)'), exacto: false }])).toBeNull()
  })

  it('dirección del fichero en el archivo, con espacios y paréntesis escapados', () => {
    expect(urlTrucos({ carpeta: 'Nintendo - Game Boy', nombre: 'Pokemon - Red Version (USA, Europe)' })).toBe(
      'https://raw.githubusercontent.com/libretro/libretro-database/master/cht/Nintendo%20-%20Game%20Boy/Pokemon%20-%20Red%20Version%20(USA%2C%20Europe).cht',
    )
  })

  it('al cambiar de fichero se quedan los propios y siguen puestos los del archivo con el mismo código', () => {
    const antes: Truco[] = [
      { nombre: 'Mío', codigo: 'AAAA', activo: true, propio: true },
      { nombre: 'Viejo', codigo: '7E00001F', activo: true },
      { nombre: 'Otro', codigo: '7E000200', activo: false },
    ]
    const nuevos: Truco[] = [truco('7E00001F', false, 'Rojo'), truco('7E000300', false, 'Nuevo')]
    expect(juntarTrucos(antes, nuevos)).toEqual([
      { nombre: 'Mío', codigo: 'AAAA', activo: true, propio: true },
      { nombre: 'Rojo', codigo: '7E00001F', activo: true },
      { nombre: 'Nuevo', codigo: '7E000300', activo: false },
    ])
  })
})

describe('trucos de PlayStation por el código del disco (v0.51.0)', () => {
  const nombres = [
    'Final Fantasy VII (Europe) (Disc 1) (Game Buster)',
    'Final Fantasy VII (Spain) (Disc 1) (Game Buster)',
    'Final Fantasy VII (USA) (GameShark)',
    'Final Fantasy IX (Europe) (Disc 1) (Game Buster)',
    'Final Fantasy IX (Italy) (Disc 1) (Game Buster)',
    'Final Fantasy IX (USA, Canada) (GameShark)',
    'Koudelka (Spain) (Disc 1) (Xploder)',
    'Koudelka (Spain) (Disc 1) (Game Buster)',
  ]
  const series = { SCES00900: 'Final Fantasy VII (Spain)', SLES02969: 'Final Fantasy IX (Spain)', SLES02901: 'Koudelka (Spain)' }

  it('con la versión exacta, su fichero; entre varios aparatos, Game Buster antes que Xploder', () => {
    expect(trucosPorSerie('SCES00900', nombres, series, 'Sony - PlayStation').exactos.map((f) => f.nombre)).toEqual(['Final Fantasy VII (Spain) (Disc 1) (Game Buster)'])
    expect(trucosPorSerie('SLES_029.01', nombres, series, 'Sony - PlayStation').exactos.map((f) => f.nombre)).toEqual(['Koudelka (Spain) (Disc 1) (Game Buster)', 'Koudelka (Spain) (Disc 1) (Xploder)'])
  })

  it('sin trucos de la versión exacta, los del mismo juego de otras regiones: la europea primero', () => {
    const r = trucosPorSerie('SLES02969', nombres, series, 'Sony - PlayStation')
    expect(r.juego).toBe('Final Fantasy IX (Spain)')
    expect(r.exactos).toEqual([])
    expect(r.parecidos.map((f) => f.nombre)).toEqual(['Final Fantasy IX (Europe) (Disc 1) (Game Buster)', 'Final Fantasy IX (USA, Canada) (GameShark)', 'Final Fantasy IX (Italy) (Disc 1) (Game Buster)'])
  })

  it('un disco que no está en el índice, nada', () => {
    expect(trucosPorSerie('SLUS99999', nombres, series, 'Sony - PlayStation')).toEqual({ juego: null, exactos: [], parecidos: [] })
  })

  it('el nombre sin disco ni aparato, y el código como lo escribe el núcleo', () => {
    expect(baseTrucos('Final Fantasy IX (Europe) (Disc 1) (Game Buster)')).toBe('Final Fantasy IX (Europe)')
    expect(normalizarSerie('SLES-02965-0')).toBe('SLES02965')
  })

  it('reconoce los trucos de juegos de rol, en inglés y en español', () => {
    for (const n of ['Max Gil', 'Infinite HP', 'Max EXP', 'Level 99', 'All Items', 'No Random Battles', 'Dinero al máximo', 'Have All Items']) expect(esDeRol(n), n).toBe(true)
    for (const n of ['Walk Through Walls', 'Moon Jump', 'Unlock All Characters']) expect(esDeRol(n), n).toBe(false)
  })
})

describe('trucos de la versión del juego en Nintendo 64, Saturn, Mega CD y Neo Geo (v0.84.0)', () => {
  const n64 = JSON.parse(readFileSync('public/trucos/n64.json', 'utf8')) as { carpeta: string; nombres: string[] }
  const buscar = (q: string): FicheroTrucos[] => buscarEn(n64.nombres, n64.nombres.map(palabras), q, 20).map((c) => ({ ...c, carpeta: n64.carpeta }))
  const elegir = (q: string, serie?: string) => {
    const v = versionN64(serie)
    const r = porVersion(buscar(q), v.pais, v.revision)
    return { exactos: r.exactos.map((f) => f.nombre), parecidos: r.parecidos.map((f) => f.nombre) }
  }

  it('el código del cartucho de Nintendo 64, en los tres órdenes de bytes de los volcados', () => {
    const z = new Uint8Array(0x1000)
    z.set([0x80, 0x37, 0x12, 0x40])
    z.set([...'NSMP'].map((c) => c.charCodeAt(0)), 0x3b)
    z[0x3f] = 2
    expect(serieN64(z)).toBe('NSMP2')
    expect(serieN64(z.map((_, i) => z[i ^ 1]))).toBe('NSMP2')
    expect(serieN64(z.map((_, i) => z[i ^ 3]))).toBe('NSMP2')
    expect(serieN64(new Uint8Array(0x1000))).toBeUndefined()
    // Los programas caseros no llevan código
    z[0x3b] = 0
    expect(serieN64(z)).toBeUndefined()
    expect(versionN64('NSMP2')).toEqual({ pais: 'E', revision: 2 })
    expect(versionN64('NSME0')).toEqual({ pais: 'U', revision: 0 })
    expect(versionN64(undefined)).toEqual({ revision: 0 })
  })

  it('con el índice de verdad, solo los de la misma versión, y las reediciones de GameCube nunca', () => {
    expect(elegir('Super Mario 64 (Europe) (En,Fr,De)', 'NSMP0').exactos).toEqual(['Super Mario 64 (Europe) (En,Fr,De)'])
    expect(elegir('Super Mario 64', 'NSMJ3').exactos).toEqual(['Super Mario 64 (Japan) (Rev 3) (Shindou Edition)'])
    expect(elegir('Mario Kart 64', 'NKTP1').exactos).toEqual(expect.arrayContaining(['Mario Kart 64 (E) (V1.1)', 'Mario Kart 64 (Europe) (Rev 1)']))
    expect(elegir('Mario Kart 64', 'NKTP1').exactos).toHaveLength(2)
    const zelda = elegir('Legend of Zelda, The - Ocarina of Time', 'CZLE2')
    // La misma versión, con los dos nombres que usa el archivo
    expect(zelda.exactos).toEqual(['Legend of Zelda, The - Ocarina of Time (USA) (Rev 2)', 'Legend of Zelda The - Ocarina of Time (U) (V1.2)'])
    expect(zelda.parecidos.slice(0, 2)).toEqual(expect.arrayContaining(['Legend of Zelda, The - Ocarina of Time (USA)', 'Legend of Zelda, The - Ocarina of Time (USA) (Rev 1)']))
  })

  it('sin la versión del cartucho, ninguno seguro: se enseñan los del mismo título, la europea antes en un cartucho español', () => {
    expect(elegir('GoldenEye 007', undefined).exactos).toEqual([])
    expect(elegir('GoldenEye 007', undefined).parecidos.length).toBeGreaterThan(2)
    const espanol = elegir('GoldenEye 007', 'NGES0')
    expect(espanol.exactos).toEqual([])
    expect(espanol.parecidos[0]).toBe('GoldenEye 007 (Europe)')
  })

  it('países y revisión en el nombre del fichero', () => {
    expect([...paisesDe('Juego (USA, Europe) (En,Fr,De)')]).toEqual(['U', 'E'])
    expect([...paisesDe('Juego (G) (V1.1)')]).toEqual(['D'])
    expect([...paisesDe('Juego')]).toEqual([])
    expect(['Juego (Rev 2)', 'Juego (Rev A)', 'Juego (v1.1)', 'Juego (J) (1.1)', 'Juego (V1.0)', 'Juego'].map(revisionDe)).toEqual([2, 1, 1, 1, 0, 0])
    expect(['T-8131H-50:E', 'MK-81003:U', 'T-1201G:J', 'T-1201G', undefined].map(paisSaturn)).toEqual(['E', 'U', 'J', undefined, undefined])
  })

  it('Neo Geo: el fichero de FinalBurn Neo por su romset', () => {
    expect(urlTrucos({ carpeta: 'FBNeo-cheats', nombre: 'mslug' })).toBe('https://raw.githubusercontent.com/finalburnneo/FBNeo-cheats/master/cheats/mslug.ini')
  })

  it('al núcleo van las órdenes de la app; lo que no se entiende se queda fuera y no se corta por largo', () => {
    expect(envios([truco('8033B21E 0008')], 'n64')).toEqual({ codigos: ['#w1:33B21E:8'], fuera: [] })
    const malo = truco('hola')
    expect(envios([malo], 'saturn')).toEqual({ codigos: [], fuera: [malo] })
    const largo = Array.from({ length: 200 }, (_, i) => `801000${i.toString(16).padStart(2, '0')} 0001`).join('+')
    expect(envios([truco(largo)], 'n64').codigos).toHaveLength(1)
    // Mega Drive: la memoria, por el motor de la app; la ROM, por el del núcleo
    expect(envios([truco('AJDA-AA4E+FFFE20:00C8')], 'md')).toEqual({ codigos: ['#w2:FFFE20:C8', 'AJDA-AA4E'], fuera: [] })
  })
})
