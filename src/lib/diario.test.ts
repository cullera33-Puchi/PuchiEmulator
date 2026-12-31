import 'fake-indexeddb/auto'
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  _reiniciarConexion,
  guardarCaratula,
  guardarPartida,
  leerCaratula,
  leerDiario,
  leerJuego,
  listarDiario,
  listarJuegos,
  type EntradaDiario,
  type Juego,
} from './almacen'
import { anadirFichero, estadoDe, quitarDeLaBiblioteca } from './biblioteca'
import { dePuntos, puntos } from './notaJuego'
import { crearArchivo, importarArchivo, importarCopia, prepararCopia } from './copias'
import {
  ajustarNota,
  cambiarEstado,
  cambiarFinal,
  jugandoAhora,
  marcarJugando,
  añosDelDiario,
  ordenarDiario,
  ponerNota,
  quitarDelDiario,
  resumenDiario,
  textoMedia,
  textoNota,
} from './diario'

const fichero = (n: string) => {
  const b = readFileSync(new URL(`../../tests/fixtures/${n}`, import.meta.url))
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer
}

const borrarBase = () =>
  new Promise<void>((resolver) => {
    _reiniciarConexion()
    const p = indexedDB.deleteDatabase('puchiemulator')
    p.onsuccess = p.onerror = p.onblocked = () => resolver()
  })

beforeEach(borrarBase)

const anadir = async (nombre = 'prueba.gba'): Promise<Juego> => {
  const r = await anadirFichero(nombre, fichero(nombre))
  if (r.tipo !== 'nuevo') throw new Error('no se añadió')
  return r.juego
}

describe('la nota', () => {
  it('se guarda de 0 a 10, y una de las de antes no cambia', () => {
    expect(ajustarNota(7.3)).toBe(7.3)
    expect(ajustarNota(8.25)).toBe(8.25)
    expect(ajustarNota(-2)).toBe(0)
    expect(ajustarNota(11)).toBe(10)
    expect(ajustarNota(Number.NaN)).toBe(0)
  })

  it('se enseña de 0 a 100, como la de Metacritic (v0.196.0)', () => {
    expect([0, 0.7, 8, 8.5, 8.25, 7.75, 10].map(textoNota)).toEqual(['0', '7', '80', '85', '83', '78', '100'])
    expect(textoMedia(8.125)).toBe('81,3')
    expect(textoMedia(7.5)).toBe('75')
    // Cada punto, de ida y vuelta, da el mismo
    for (let p = 0; p <= 100; p++) expect(puntos(dePuntos(p))).toBe(p)
  })
})

describe('el diario, en limpio', () => {
  const e = (id: string, estado: EntradaDiario['estado'], fecha: number, nota?: number): EntradaDiario => ({ id, nombre: `J${id}`, sistema: 'gba', estado, fecha, ...(nota === undefined ? {} : { nota }) })
  const enero = new Date(2026, 0, 15).getTime()
  const hace2 = new Date(2024, 5, 1).getTime()
  const lista = [e('1', 'terminado', hace2, 9), e('2', 'abandonado', enero, 4.5), e('3', 'terminado', enero + 1000), e('4', 'terminado', enero + 2000, 7.25)]

  it('se ordena de lo más reciente a lo más antiguo y se filtra por cómo se dejó', () => {
    expect(ordenarDiario(lista).map((x) => x.id)).toEqual(['4', '3', '2', '1'])
    expect(ordenarDiario(lista, 'abandonado').map((x) => x.id)).toEqual(['2'])
    expect(ordenarDiario(lista, 'terminado').map((x) => x.id)).toEqual(['4', '3', '1'])
  })

  it('los años, del más reciente al más antiguo y con cuántos; los que no tienen fecha, al final', () => {
    const sinFecha = { id: '5', nombre: 'De fuera', estado: 'terminado' as const, fecha: 0 }
    expect(añosDelDiario([sinFecha, ...lista])).toEqual([[2026, 3], [2024, 1], [0, 1]])
    expect(añosDelDiario([])).toEqual([])
  })

  it('el resumen cuenta terminados, abandonados y los de este año, y la media solo de los que tienen nota', () => {
    const r = resumenDiario(lista, new Date(2026, 11, 26).getTime())
    expect(r).toMatchObject({ terminados: 3, abandonados: 1, esteAño: 2, conNota: 3 })
    expect(r.media).toBeCloseTo((9 + 4.5 + 7.25) / 3)
    expect(resumenDiario([e('1', 'terminado', enero)], enero).media).toBeNull()
  })

  it('«Jugando ahora»: los marcados por un lado y los que solo se han abierto por otro', () => {
    const j = (id: string, extra: Partial<Juego>): Juego => ({ id, nombre: `J${id}`, sistema: 'gba', titulo: '', nombreFichero: `${id}.gba`, tam: 1, anadido: 0, ...extra })
    const r = jugandoAhora([j('a', { ultimaVez: 5 }), j('b', { ultimaVez: 9, estado: 'jugando' }), j('c', {}), j('d', { ultimaVez: 7, estado: 'terminado' }), j('e', { ultimaVez: 8 }), j('f', { estado: 'jugando' })])
    expect(r.jugando.map((x) => x.id)).toEqual(['b', 'f'])
    expect(r.probando.map((x) => x.id)).toEqual(['e', 'a'])
  })
})

describe('el estado de un juego y el diario van juntos', () => {
  it('al terminarlo entra en el diario; de terminado a abandonado conserva la fecha y la nota; al volver a jugarlo sale', async () => {
    const j = await anadir()
    const r = await cambiarEstado(j.id, 'terminado', 1000)
    expect(r.juego).toMatchObject({ estado: 'terminado', terminado: 1000 })
    expect(r.entrada).toEqual({ id: j.id, nombre: j.nombre, sistema: 'gba', estado: 'terminado', fecha: 1000, cambiado: expect.any(Number) as number })
    expect((await ponerNota(j.id, 8.25))?.nota).toBe(8.25)

    const a = await cambiarEstado(j.id, 'abandonado', 2000)
    expect(a.juego?.estado).toBe('abandonado')
    expect(a.juego?.terminado).toBeUndefined()
    expect(a.entrada).toMatchObject({ estado: 'abandonado', fecha: 1000, nota: 8.25 })

    const v = await cambiarEstado(j.id, 'jugando', 3000)
    expect(v.juego?.estado).toBe('jugando')
    expect(v.entrada).toBeUndefined()
    expect(await listarDiario()).toHaveLength(0)
  })

  it('marcar como que se juega de verdad y desmarcar: vuelve a probando si se ha abierto y a pendiente si no', async () => {
    const j = await anadir()
    expect(estadoDe((await marcarJugando(j.id, true)).juego!)).toBe('jugando')
    expect(estadoDe((await marcarJugando(j.id, false)).juego!)).toBe('pendiente')
    await cambiarEstado(j.id, 'terminado', 1000)
    // Marcar uno terminado lo saca del diario
    await marcarJugando(j.id, true)
    expect(await leerDiario(j.id)).toBeUndefined()
  })

  it('la nota se quita con undefined, y sin entrada en el diario no se pone', async () => {
    const j = await anadir()
    expect(await ponerNota(j.id, 9)).toBeUndefined()
    await cambiarEstado(j.id, 'abandonado', 1000)
    await ponerNota(j.id, 3)
    expect((await leerDiario(j.id))?.nota).toBe(3)
    const sin = await ponerNota(j.id, undefined)
    expect(sin && 'nota' in sin).toBe(false)
  })

  it('en el diario se pasa de terminado a abandonado y el juego cambia con él', async () => {
    const j = await anadir()
    await cambiarEstado(j.id, 'terminado', 1000)
    const r = await cambiarFinal(j.id, 'abandonado')
    expect(r.entrada).toMatchObject({ estado: 'abandonado', fecha: 1000 })
    expect(r.juego).toMatchObject({ estado: 'abandonado', terminado: undefined })
    expect((await cambiarFinal(j.id, 'terminado')).juego).toMatchObject({ estado: 'terminado', terminado: 1000 })
  })

  it('quitarlo del diario deja el juego sin terminar, y se deshace', async () => {
    const j = await anadir()
    await cambiarEstado(j.id, 'terminado', 1000)
    await ponerNota(j.id, 6.75)
    const deshacer = await quitarDelDiario(j.id)
    expect(await leerDiario(j.id)).toBeUndefined()
    expect(estadoDe((await leerJuego(j.id))!)).toBe('pendiente')
    await deshacer()
    expect(await leerDiario(j.id)).toMatchObject({ estado: 'terminado', fecha: 1000, nota: 6.75 })
    expect(await leerJuego(j.id)).toMatchObject({ estado: 'terminado', terminado: 1000 })
  })
})

describe('un juego quitado de la biblioteca', () => {
  it('sigue en el diario con su nota y conserva su carátula; al volver, vuelve como estaba', async () => {
    const j = await anadir()
    await guardarCaratula({ id: j.id, datos: new Uint8Array([1, 2, 3]).buffer, origen: 'foto', fecha: 1 })
    await cambiarEstado(j.id, 'terminado', 1000)
    await ponerNota(j.id, 9.5)
    await quitarDeLaBiblioteca((await leerJuego(j.id))!)
    expect(await listarJuegos()).toHaveLength(0)
    expect(await leerDiario(j.id)).toMatchObject({ nombre: j.nombre, sistema: 'gba', estado: 'terminado', nota: 9.5 })
    expect(new Uint8Array((await leerCaratula(j.id))!.datos)).toEqual(new Uint8Array([1, 2, 3]))

    // La nota se puede cambiar y la entrada se puede quitar, aunque el juego no esté
    expect((await ponerNota(j.id, 8))?.nota).toBe(8)
    expect((await cambiarFinal(j.id, 'abandonado')).juego).toBeUndefined()
    await cambiarFinal(j.id, 'terminado')

    const otra = await anadir()
    expect(otra.id).toBe(j.id)
    expect(await leerJuego(j.id)).toMatchObject({ estado: 'terminado', terminado: 1000 })
  })

  it('quitarlo del diario cuando ya no está en la biblioteca borra solo la entrada, y se deshace', async () => {
    const j = await anadir()
    await cambiarEstado(j.id, 'abandonado', 1000)
    await quitarDeLaBiblioteca((await leerJuego(j.id))!)
    const deshacer = await quitarDelDiario(j.id)
    expect(await listarDiario()).toHaveLength(0)
    await deshacer()
    expect(await leerDiario(j.id)).toMatchObject({ estado: 'abandonado', fecha: 1000 })
    expect(await listarJuegos()).toHaveLength(0)
  })
})

describe('datos de una versión anterior de la app (base de datos 5)', () => {
  const j = (id: string, extra: Partial<Juego>): Juego => ({ id, nombre: `Juego ${id}`, sistema: 'snes', titulo: '', nombreFichero: `${id}.sfc`, tam: 1, anadido: 50, ...extra })

  it('lo que estaba en «jugando» pasa a «probando», y lo terminado y abandonado entra en el diario con su fecha', async () => {
    // La base de datos como la dejaba la v0.152.1: sin el diario
    await new Promise<void>((resolver, rechazar) => {
      const p = indexedDB.open('puchiemulator', 5)
      p.onupgradeneeded = () => {
        const bd = p.result
        bd.createObjectStore('juegos', { keyPath: 'id' })
        bd.createObjectStore('roms')
        bd.createObjectStore('partidas', { keyPath: 'id' })
        bd.createObjectStore('estados', { keyPath: 'clave' }).createIndex('id', 'id')
        bd.createObjectStore('caratulas', { keyPath: 'id' })
        bd.createObjectStore('sesiones', { keyPath: 'id', autoIncrement: true }).createIndex('juegoId', 'juegoId')
        bd.createObjectStore('notas', { keyPath: 'id' })
        bd.createObjectStore('trucos', { keyPath: 'id' })
        const juegos = p.transaction!.objectStore('juegos')
        juegos.put(j('a', { estado: 'jugando', ultimaVez: 100 }))
        juegos.put(j('b', { estado: 'terminado', terminado: 300, ultimaVez: 200 }))
        juegos.put(j('c', { estado: 'abandonado', ultimaVez: 400 }))
        juegos.put(j('d', { ultimaVez: 500 }))
        juegos.put(j('e', { estado: 'pendiente' }))
      }
      p.onsuccess = () => {
        p.result.close()
        resolver()
      }
      p.onerror = () => rechazar(p.error)
    })
    _reiniciarConexion()

    const juegos = new Map((await listarJuegos()).map((x) => [x.id, x]))
    expect(juegos.get('a')?.estado).toBe('probando')
    expect(estadoDe(juegos.get('d')!)).toBe('probando')
    expect(juegos.get('e')?.estado).toBe('pendiente')
    expect(juegos.get('b')?.estado).toBe('terminado')
    const diario = new Map((await listarDiario()).map((x) => [x.id, x]))
    expect([...diario.keys()].sort()).toEqual(['b', 'c'])
    expect(diario.get('b')).toEqual({ id: 'b', nombre: 'Juego b', sistema: 'snes', estado: 'terminado', fecha: 300 })
    // El abandonado no tenía fecha: la de la última vez que se jugó
    expect(diario.get('c')).toMatchObject({ estado: 'abandonado', fecha: 400 })
  })
})

describe('la nota de la crítica y las horas (v0.191.0)', () => {
  it('se conservan al quitar el juego y viajan en la copia; lo pegado después de hacerla no se pisa, y se deshace', async () => {
    const { leerCritica, listarCritica, ponerCritica } = await import('./almacen')
    const a = await anadir('prueba.gba')
    const b = await anadir('prueba.gb')
    await guardarPartida({ id: a.id, datos: new Uint8Array([1]).buffer, fecha: 1 })
    await ponerCritica([{ id: a.id, fecha: 10, nota: 91, historia: 22.5, impacto: 4, porque: 'Creó escuela', tactil: 5, tactilPorque: 'Por turnos' }, { id: b.id, fecha: 10, nota: 70, estimada: true }])
    await quitarDeLaBiblioteca((await leerJuego(b.id))!)
    expect(await leerCritica(b.id)).toMatchObject({ nota: 70 })
    const copia = await prepararCopia(false, '0.191.0')

    await borrarBase()
    await anadir('prueba.gba')
    await ponerCritica([{ id: a.id, fecha: 20, nota: 92 }])
    await ponerCritica([{ id: b.id, fecha: 5, impacto: 1 }])
    const r = await importarCopia(copia!.fichero)
    expect(await leerCritica(a.id)).toEqual({ id: a.id, fecha: 20, nota: 92 })
    expect(await leerCritica(b.id)).toEqual({ id: b.id, fecha: 10, nota: 70, estimada: true })
    await r.deshacerEstadosYNotas()
    expect((await listarCritica()).sort((x, y) => y.fecha - x.fecha)).toEqual([{ id: a.id, fecha: 20, nota: 92 }, { id: b.id, fecha: 5, impacto: 1 }])
    await ponerCritica([], [a.id])
    await importarCopia(copia!.fichero)
    expect(await leerCritica(a.id)).toMatchObject({ nota: 91, historia: 22.5, impacto: 4, porque: 'Creó escuela', tactil: 5, tactilPorque: 'Por turnos' })
  })
})

describe('el diario en la copia de partidas (formato 6)', () => {
  it('ida y vuelta: el diario vuelve con sus notas, también el de un juego que ya no está, y «jugando» sigue marcado', async () => {
    const a = await anadir('prueba.gba')
    const b = await anadir('prueba.gb')
    await guardarPartida({ id: a.id, datos: new Uint8Array([1]).buffer, fecha: 1 })
    await cambiarEstado(a.id, 'terminado', 1000)
    await ponerNota(a.id, 9.25)
    await marcarJugando(b.id, true)
    const quitado = 'd'.repeat(40)
    // Uno que se terminó y se quitó de la biblioteca: solo queda su entrada
    const { importarDiario } = await import('./almacen')
    await importarDiario([{ id: quitado, nombre: 'Ya no está', sistema: 'nes', estado: 'abandonado', fecha: 500, nota: 2 }])
    const copia = await prepararCopia(false, '0.153.0')

    await borrarBase()
    await anadir('prueba.gba')
    await anadir('prueba.gb')
    await importarCopia(copia!.fichero)
    expect(await leerJuego(a.id)).toMatchObject({ estado: 'terminado', terminado: 1000 })
    expect((await leerJuego(b.id))?.estado).toBe('jugando')
    expect(await leerDiario(a.id)).toMatchObject({ estado: 'terminado', fecha: 1000, nota: 9.25 })
    expect(await leerDiario(quitado)).toEqual({ id: quitado, nombre: 'Ya no está', sistema: 'nes', estado: 'abandonado', fecha: 500, nota: 2 })
  })

  it('una copia de antes del diario: «jugando» se lee como «probando» y lo terminado entra en el diario', async () => {
    const a = await anadir('prueba.gba')
    const b = await anadir('prueba.gb')
    const antigua = await crearArchivo(false, '0.152.1')
    antigua.fichas = [
      { id: a.id, estado: 'jugando' },
      { id: b.id, estado: 'terminado', terminado: 777 },
    ]
    await importarArchivo(JSON.stringify(antigua))
    expect((await leerJuego(a.id))?.estado).toBe('probando')
    expect(await leerJuego(b.id)).toMatchObject({ estado: 'terminado', terminado: 777 })
    expect(await leerDiario(b.id)).toMatchObject({ nombre: b.nombre, sistema: 'gb', estado: 'terminado', fecha: 777 })
    expect(await leerDiario(a.id)).toBeUndefined()
  })

  it('«Deshacer» al recuperar una copia devuelve el estado y el diario de antes', async () => {
    const a = await anadir('prueba.gba')
    await guardarPartida({ id: a.id, datos: new Uint8Array([1]).buffer, fecha: 1 })
    // En la copia, el juego está sin terminar
    await marcarJugando(a.id, true)
    const copia = await prepararCopia(false, '0.153.0')
    // Lo de aquí es de antes de la v0.192.0, sin su fecha de cambio: manda la copia, que sí la lleva
    const { actualizarJuego, importarDiario } = await import('./almacen')
    const { fichaCambiada: _f, ...j } = (await leerJuego(a.id))!
    await actualizarJuego({ ...j, estado: 'terminado', terminado: 1000 })
    await importarDiario([{ id: a.id, nombre: a.nombre, sistema: 'gba', estado: 'terminado', fecha: 1000, nota: 7 }])
    const r = await importarCopia(copia!.fichero)
    expect((await leerJuego(a.id))?.estado).toBe('jugando')
    expect(await leerDiario(a.id)).toBeUndefined()
    await r.deshacerEstadosYNotas()
    expect(await leerJuego(a.id)).toMatchObject({ estado: 'terminado', terminado: 1000 })
    expect(await leerDiario(a.id)).toMatchObject({ estado: 'terminado', fecha: 1000, nota: 7 })
  })

  it('lo cambiado aquí después de hacer la copia no se pierde, aunque la fecha sea de antes (v0.192.0)', async () => {
    const { modificarJuego } = await import('./almacen')
    const espera = () => new Promise((r) => setTimeout(r, 3))
    const a = await anadir('prueba.gba')
    const b = await anadir('prueba.gb')
    await marcarJugando(a.id, true)
    await cambiarEstado(b.id, 'terminado', 500)
    await ponerNota(b.id, 7)
    const copia = await prepararCopia(false, 'x')
    await espera()
    // Uno se termina con fecha del mes pasado, y al otro se le cambia la nota y se marca como favorito
    await cambiarEstado(a.id, 'terminado', 1000)
    await ponerNota(a.id, 9)
    await ponerNota(b.id, 8)
    await modificarJuego(b.id, (j) => ({ ...j, favorito: true }))
    await importarCopia(copia!.fichero)
    expect(await leerDiario(a.id)).toMatchObject({ estado: 'terminado', fecha: 1000, nota: 9 })
    expect((await leerJuego(a.id))?.estado).toBe('terminado')
    expect(await leerDiario(b.id)).toMatchObject({ nota: 8 })
    expect((await leerJuego(b.id))?.favorito).toBe(true)
    // Una copia de antes, sin fechas de cambio, tampoco lo pisa
    const vieja = await crearArchivo(false, 'x')
    vieja.fichas = [{ id: a.id, estado: 'jugando' }]
    await importarArchivo(JSON.stringify(vieja))
    expect(await leerDiario(a.id)).toMatchObject({ nota: 9 })
  })

  it('abrir un juego antes de recuperar la copia no impide que vuelva su estado (v0.192.0)', async () => {
    const { modificarJuego } = await import('./almacen')
    const { alAbrir } = await import('./biblioteca')
    const a = await anadir('prueba.gba')
    await cambiarEstado(a.id, 'terminado', 1000)
    const copia = await prepararCopia(false, 'x')
    await borrarBase()
    await anadir('prueba.gba')
    await modificarJuego(a.id, (j) => alAbrir({ ...j, estado: 'pendiente' }))
    await importarCopia(copia!.fichero)
    expect((await leerJuego(a.id))?.estado).toBe('terminado')
    expect(await leerDiario(a.id)).toMatchObject({ fecha: 1000 })
  })

  it('lo terminado después de hacer la copia se queda con su nota (v0.181.0)', async () => {
    const a = await anadir('prueba.gba')
    await marcarJugando(a.id, true)
    await guardarPartida({ id: a.id, datos: new Uint8Array([1]).buffer, fecha: 1 })
    const copia = await prepararCopia(false, '0.153.0')
    const luego = Date.now() + 60_000
    await cambiarEstado(a.id, 'terminado', luego)
    await ponerNota(a.id, 9)
    await importarCopia(copia!.fichero)
    expect(await leerJuego(a.id)).toMatchObject({ estado: 'terminado', terminado: luego })
    expect(await leerDiario(a.id)).toMatchObject({ estado: 'terminado', fecha: luego, nota: 9 })
  })

  it('un juego que ya no estaba al hacer la copia: si ahora se está jugando, su entrada no vuelve; si no, vuelve con su estado', async () => {
    const { importarDiario } = await import('./almacen')
    const a = await anadir('prueba.gba')
    const b = await anadir('prueba.gb')
    const copia = await crearArchivo(false, '0.153.0')
    copia.fichas = []
    copia.diario = [a, b].map((j) => ({ id: j.id, nombre: j.nombre, sistema: j.sistema, estado: 'terminado' as const, fecha: 500, nota: 8 }))
    await marcarJugando(a.id, true)
    await importarDiario([])
    const r = await importarArchivo(JSON.stringify(copia))
    expect((await leerJuego(a.id))?.estado).toBe('jugando')
    expect(await leerDiario(a.id)).toBeUndefined()
    expect(await leerJuego(b.id)).toMatchObject({ estado: 'terminado', terminado: 500 })
    expect(await leerDiario(b.id)).toMatchObject({ nota: 8 })
    await r.deshacerEstadosYNotas()
    expect(await leerDiario(b.id)).toBeUndefined()
    expect((await leerJuego(b.id))?.estado).not.toBe('terminado')
  })

  it('una entrada del diario mal formada hace que la copia se rechace entera', async () => {
    const a = await anadir('prueba.gba')
    const mala = await crearArchivo(false, '0.153.0')
    ;(mala as unknown as { diario: unknown[] }).diario = [{ id: a.id, nombre: 'x', sistema: 'gba', estado: 'jugando', fecha: 1 }]
    await expect(importarArchivo(JSON.stringify(mala))).rejects.toThrow('dañada')
  })
})
