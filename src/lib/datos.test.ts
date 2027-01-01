import 'fake-indexeddb/auto'
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  anotarCopiados,
  _reiniciarConexion,
  actualizarJuego,
  leerJuego,
  guardarEstado,
  guardarNota,
  guardarPartida,
  guardarSesionJuego,
  leerEstado,
  leerNota,
  leerPartida,
  leerRomGuardada, modificarJuego,
  listarJuegos,
  listarSesiones,
  quitarJuego,
  renombrarEstado,
} from './almacen'
import { anadirFichero, descargarJuego, ficheroParaArchivos, quitarDeLaBiblioteca, quitarDescarga, sha1 } from './biblioteca'
import { unzipSync } from 'fflate'
import { copiaDeTodas, crearArchivo, ErrorArchivo, importarArchivo, importarCopia, leerArchivo, partirZip, prepararCopia, prepararEstadosPorPartes, repartirEnPartes, tocaCopiaDiaria } from './copias'

const fichero = (n: string) => {
  const b = readFileSync(new URL(`../../tests/fixtures/${n}`, import.meta.url))
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer
}

beforeEach(async () => {
  _reiniciarConexion()
  await new Promise<void>((resolver) => {
    const p = indexedDB.deleteDatabase('puchiemulator')
    p.onsuccess = p.onerror = p.onblocked = () => resolver()
  })
})

describe('biblioteca', () => {
  it('añade una ROM con su consola y su copia', async () => {
    const r = await anadirFichero('Prueba [!].gba', fichero('prueba.gba'))
    expect(r.tipo).toBe('nuevo')
    const [j] = await listarJuegos()
    expect(j.nombre).toBe('Prueba')
    expect(j.sistema).toBe('gba')
    expect(j.id).toBe(await sha1(new Uint8Array(fichero('prueba.gba'))))
    expect((await leerRomGuardada(j.id))?.byteLength).toBe(32768)
  })

  it('no duplica un juego que ya está, aunque venga en un zip', async () => {
    await anadirFichero('prueba.gba', fichero('prueba.gba'))
    // El zip trae la misma ROM de GBA
    expect((await anadirFichero('Prueba.zip', fichero('prueba.zip'))).tipo).toBe('repetido')
    expect(await listarJuegos()).toHaveLength(1)
  })

  it('rechaza lo que no es un juego', async () => {
    const r = await anadirFichero('notas.txt', new TextEncoder().encode('hola').buffer as ArrayBuffer)
    expect(r.tipo).toBe('no-reconocido')
  })

  it('quitar un juego conserva su partida', async () => {
    const r = await anadirFichero('prueba.gb', fichero('prueba.gb'))
    if (r.tipo !== 'nuevo') throw new Error()
    await guardarPartida({ id: r.juego.id, datos: new Uint8Array([1, 2, 3]).buffer, fecha: 1 })
    await quitarJuego(r.juego.id)
    expect(await listarJuegos()).toHaveLength(0)
    expect(await leerRomGuardada(r.juego.id)).toBeUndefined()
    expect(new Uint8Array((await leerPartida(r.juego.id))!.datos)).toEqual(new Uint8Array([1, 2, 3]))
  })
})

describe('copia de partidas', () => {
  const id = 'a'.repeat(40)

  it('exporta e importa partidas y estados sin cambios', async () => {
    await guardarPartida({ id, datos: new Uint8Array([9, 8, 7]).buffer, rtc: new Uint8Array([1]).buffer, fecha: 10 })
    await guardarEstado({ id, ranura: '2', datos: new Uint8Array(70000).fill(5).buffer, fecha: 20 })
    const texto = JSON.stringify(await crearArchivo(true, '0.1.0'))

    _reiniciarConexion()
    await new Promise<void>((r) => {
      const p = indexedDB.deleteDatabase('puchiemulator')
      p.onsuccess = () => r()
    })
    expect(await leerPartida(id)).toBeUndefined()

    expect(await importarArchivo(texto)).toMatchObject({ partidas: 1, estados: 1, sesiones: 0, notas: 0 })
    const p = await leerPartida(id)
    expect(new Uint8Array(p!.datos)).toEqual(new Uint8Array([9, 8, 7]))
    expect(new Uint8Array(p!.rtc!)).toEqual(new Uint8Array([1]))
    const e = await leerEstado(id, '2')
    expect(e?.datos.byteLength).toBe(70000)
    expect(new Uint8Array(e!.datos)[69999]).toBe(5)
  })

  it('la copia lleva las notas de los juegos; una nota vacía se borra', async () => {
    await guardarNota(id, 'Voy por la tercera mazmorra. Contraseña: 1234')
    expect((await leerNota(id))?.texto).toMatch(/tercera/)
    const texto = JSON.stringify(await crearArchivo(false, '0.14.0'))
    await guardarNota(id, '   ')
    expect(await leerNota(id)).toBeUndefined()
    expect((await importarArchivo(texto)).notas).toBe(1)
    expect((await leerNota(id))?.texto).toBe('Voy por la tercera mazmorra. Contraseña: 1234')
  })

  it('la copia lleva el favorito y el estado de cada juego y los pone en los que están en la biblioteca', async () => {
    const r = await anadirFichero('prueba.gba', fichero('prueba.gba'))
    if (r.tipo !== 'nuevo') throw new Error('no se añadió')
    const j = r.juego
    await actualizarJuego({ ...j, favorito: true, estado: 'terminado', terminado: 1234 })
    const texto = JSON.stringify(await crearArchivo(false, '0.15.0'))
    await actualizarJuego({ ...j, favorito: undefined, estado: undefined, terminado: undefined })
    await importarArchivo(texto)
    expect((await leerJuego(j.id))?.estado).toBe('terminado')
    expect((await leerJuego(j.id))?.favorito).toBe(true)
    expect((await leerJuego(j.id))?.terminado).toBe(1234)
  })

  it('la copia lleva las nueve ranuras con su nombre, y guardar de nuevo conserva el nombre', async () => {
    await guardarEstado({ id, ranura: '9', datos: new Uint8Array([7]).buffer, fecha: 5 })
    await renombrarEstado(id, '9', '  Antes del jefe  ')
    await guardarEstado({ id, ranura: '9', datos: new Uint8Array([8]).buffer, fecha: 6 })
    expect((await leerEstado(id, '9'))?.nombre).toBe('Antes del jefe')
    const texto = JSON.stringify(await crearArchivo(true, '0.19.0'))
    await renombrarEstado(id, '9', '')
    expect((await leerEstado(id, '9'))?.nombre).toBeUndefined()
    await importarArchivo(texto)
    expect((await leerEstado(id, '9'))?.nombre).toBe('Antes del jefe')
  })

  it('«Deshacer» al recuperar una copia devuelve los estados y las notas de antes (v0.30.0)', async () => {
    await guardarEstado({ id, ranura: '3', datos: new Uint8Array([1]).buffer, fecha: 1 })
    await guardarNota(id, 'Nota vieja')
    const texto = JSON.stringify(await crearArchivo(true, '0.29.0'))
    // Después de la copia: estado nuevo con nombre, otro en una ranura que la copia no tiene, y otra nota
    await guardarEstado({ id, ranura: '3', datos: new Uint8Array([2]).buffer, fecha: 2 })
    await renombrarEstado(id, '3', 'Antes del jefe')
    await guardarNota(id, 'Nota nueva')
    const r = await importarArchivo(texto)
    expect(new Uint8Array((await leerEstado(id, '3'))!.datos)).toEqual(new Uint8Array([1]))
    await r.deshacerEstadosYNotas()
    const e = await leerEstado(id, '3')
    expect(new Uint8Array(e!.datos)).toEqual(new Uint8Array([2]))
    expect(e?.nombre).toBe('Antes del jefe')
    expect((await leerNota(id))?.texto).toBe('Nota nueva')
  })

  it('«Deshacer» borra los estados que la copia trajo y antes no estaban', async () => {
    await guardarEstado({ id, ranura: '5', datos: new Uint8Array([1]).buffer, fecha: 1 })
    const texto = JSON.stringify(await crearArchivo(true, '0.29.0'))
    _reiniciarConexion()
    await new Promise<void>((r) => {
      const p = indexedDB.deleteDatabase('puchiemulator')
      p.onsuccess = () => r()
    })
    const r = await importarArchivo(texto)
    expect(await leerEstado(id, '5')).toBeDefined()
    await r.deshacerEstadosYNotas()
    expect(await leerEstado(id, '5')).toBeUndefined()
  })

  it('una copia con sesiones de una consola desconocida o colecciones que no son listas se rechaza', () => {
    const base = { formato: 'puchiemulator-partidas', version: 4, fecha: 1, app: '0.29.0', partidas: [] }
    expect(() => leerArchivo(JSON.stringify({ ...base, sesiones: [{ juegoId: id, nombre: 'x', sistema: 'wiiu', inicio: 1, fin: 2, ms: 1 }] }))).toThrow(ErrorArchivo)
    expect(() => leerArchivo(JSON.stringify({ ...base, estados: {} }))).toThrow(ErrorArchivo)
    expect(() => leerArchivo(JSON.stringify({ ...base, sesiones: {} }))).toThrow(ErrorArchivo)
  })

  it('una copia de antes de las notas (formato 1) se sigue leyendo', () => {
    const viejo = JSON.stringify({ formato: 'puchiemulator-partidas', version: 1, fecha: 1, app: '0.13.0', partidas: [{ id, datos: 'AQI=', fecha: 1 }], estados: [] })
    expect(leerArchivo(viejo)).toMatchObject({ notas: [], partidas: [{ id }] })
  })

  it('la copia lleva el tiempo jugado y al recuperarla no se duplican sesiones', async () => {
    const s = { juegoId: id, nombre: 'Juego', sistema: 'gba' as const, inicio: 1000, fin: 61000, ms: 60000 }
    const nuevo = await guardarSesionJuego(s)
    expect(typeof nuevo).toBe('number')
    // Actualizar la misma sesión no crea otra
    await guardarSesionJuego({ ...s, id: nuevo, fin: 91000, ms: 90000 })
    expect(await listarSesiones()).toHaveLength(1)
    const texto = JSON.stringify(await crearArchivo(false, '0.6.0'))
    expect((await importarArchivo(texto)).sesiones).toBe(0)
    _reiniciarConexion()
    await new Promise<void>((r) => {
      const p = indexedDB.deleteDatabase('puchiemulator')
      p.onsuccess = () => r()
    })
    const r = await importarArchivo(texto)
    expect(r.sesiones).toBe(1)
    // «Deshacer» quita también el tiempo jugado que puso (v0.220.0)
    await r.deshacerEstadosYNotas()
    expect(await listarSesiones()).toHaveLength(0)
    expect((await importarArchivo(texto)).sesiones).toBe(1)
    expect((await listarSesiones())[0]).toMatchObject({ juegoId: id, ms: 90000 })
  })

  it('sin estados, la copia solo lleva las partidas', async () => {
    await guardarPartida({ id, datos: new Uint8Array([1]).buffer, fecha: 1 })
    await guardarEstado({ id, ranura: 'auto', datos: new Uint8Array([2]).buffer, fecha: 1 })
    const a = await crearArchivo(false, '0.1.0')
    expect(a.partidas).toHaveLength(1)
    expect(a.estados).toHaveLength(0)
  })

  it('rechaza archivos que no son copias o están dañados', () => {
    expect(() => leerArchivo('hola')).toThrow(ErrorArchivo)
    expect(() => leerArchivo('{"formato":"otro"}')).toThrow(ErrorArchivo)
    expect(() => leerArchivo(JSON.stringify({ formato: 'puchiemulator-partidas', version: 1, partidas: [{ id: '../x', datos: '' }] }))).toThrow(ErrorArchivo)
    expect(() => leerArchivo(JSON.stringify({ formato: 'puchiemulator-partidas', version: 99, partidas: [] }))).toThrow(/más nueva/)
  })
})

describe('copia de partidas binaria (formato 5, v0.60.0)', () => {
  const id = 'b'.repeat(40)
  const otro = 'c'.repeat(40)
  const borrarTodo = async () => {
    _reiniciarConexion()
    await new Promise<void>((r) => {
      const p = indexedDB.deleteDatabase('puchiemulator')
      p.onsuccess = () => r()
    })
  }
  /** Datos que se comprimen poco, como la memoria de un juego en marcha */
  const ruido = (n: number, semilla: number) => {
    const b = new Uint8Array(n)
    let x = semilla
    for (let i = 0; i < n; i++) {
      x = (x * 1103515245 + 12345) >>> 0
      b[i] = i % 4 === 0 ? x >>> 24 : 0
    }
    return b.buffer
  }

  it('la copia de cada día lleva todas las partidas y los estados que quepan, y solo si hay algo nuevo (v0.137.0)', async () => {
    expect(await copiaDeTodas('0.137.0')).toBeNull()
    const [a, b] = ['a'.repeat(40), 'b'.repeat(40)]
    await guardarPartida({ id: a, datos: new Uint8Array([1]).buffer, fecha: 50 })
    await guardarPartida({ id: b, datos: new Uint8Array([2]).buffer, fecha: 50 })
    for (const [id, ranura] of [[a, '1'], [a, 'auto'], [b, 'rapida']] as const) await guardarEstado({ id, ranura, datos: ruido(100_000, 5), fecha: 60 })
    // Sin sitio para todos, primero el punto donde se dejó y después el guardado rápido
    const entera = (await prepararCopia(true, '0.137.0'))!.fichero.size
    const c = (await prepararCopia(true, '0.137.0', undefined, undefined, { bytes: Math.round(entera * 0.8) }))!
    expect(c).toMatchObject({ partidas: 2, estados: 2, fuera: 1 })
    expect(await copiaDeTodas('0.137.0')).toMatchObject({ partidas: 2, estados: 3, fuera: 0 })
    // Con un juego abierto se deja
    expect(await copiaDeTodas('0.137.0', { sigue: () => false })).toBeNull()
    await borrarTodo()
    expect(await importarCopia(c.fichero)).toMatchObject({ partidas: 2, estados: 2 })
    expect(await leerEstado(a, 'auto')).toBeTruthy()
    expect(await leerEstado(b, 'rapida')).toBeTruthy()
    expect(await leerEstado(a, '1')).toBeUndefined()
  })

  it('los estados que no caben van en otro fichero, y entre todos los llevan todos (v0.137.0)', async () => {
    const guardado = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (k: string) => guardado.get(k) ?? null, setItem: (k: string, v: string) => guardado.set(k, v), removeItem: (k: string) => guardado.delete(k) })
    const ids = ['a', 'b', 'c'].map((x) => x.repeat(40))
    for (const [i, id] of ids.entries()) {
      await guardarPartida({ id, datos: new Uint8Array([i]).buffer, fecha: 50 })
      for (const ranura of ['auto', '1', '2', '3'] as const) await guardarEstado({ id, ranura, datos: ruido(100_000, i + 5), fecha: 60 })
    }
    const entera = (await prepararCopia(true, 'x'))!.fichero.size
    const bytes = Math.round(entera * 0.4)
    const copias = []
    for (let parte = 1; parte < 9; parte++) {
      const c = await prepararCopia(true, 'x', undefined, undefined, { bytes, parte })
      if (!c) break
      expect(c.partidas).toBe(parte === 1 ? 3 : 0)
      expect(c.estados + c.fuera!).toBe(12 - copias.reduce((n, x) => n + x.estados, 0))
      expect(c.fichero.name).toMatch(parte === 1 ? /\d\.puchicopia$/ : new RegExp(`, parte ${parte}\\.puchicopia$`))
      copias.push(c)
      anotarCopiados(c.claves!)
      if (!c.sinCopiar) break
    }
    expect(copias.length).toBeGreaterThan(2)
    expect(copias.at(-1)!.sinCopiar).toBe(0)
    // El que cambia va el primero en la copia siguiente, aunque sea el de la ranura del final
    await guardarEstado({ id: ids[1], ranura: '3', datos: ruido(100_000, 77), fecha: 90 })
    const otra = (await prepararCopia(true, 'x', undefined, undefined, { bytes }))!
    expect(otra.claves![0]).toBe(`${ids[1]}:3`)
    expect(otra).toMatchObject({ partidas: 3, sinCopiar: 0 })
    expect(otra.fuera).toBeGreaterThan(0)
    // Recuperadas todas, está todo
    await borrarTodo()
    for (const c of copias) await importarCopia(c.fichero)
    for (const id of ids) for (const r of ['auto', '1', '2', '3'] as const) expect(await leerEstado(id, r)).toBeTruthy()
    vi.unstubAllGlobals()
  })

  it('se ofrece una vez al día', () => {
    const hoy = new Date(2026, 11, 24, 20).getTime()
    const ayer = hoy - 86_400_000
    expect(tocaCopiaDiaria({}, hoy)).toBe(true)
    expect(tocaCopiaDiaria({ copiaDiaria: false }, hoy)).toBe(false)
    expect(tocaCopiaDiaria({ ultimaCopia: hoy - 3_600_000 }, hoy)).toBe(false)
    expect(tocaCopiaDiaria({ ultimaCopia: hoy - 3_600_000, copiaSinEstados: true }, hoy)).toBe(true)
    expect(tocaCopiaDiaria({ ultimaCopia: ayer, copiaOfrecida: hoy - 3_600_000 }, hoy)).toBe(false)
    expect(tocaCopiaDiaria({ ultimaCopia: ayer, copiaOfrecida: ayer }, hoy)).toBe(true)
  })

  it('ida y vuelta: partidas, estados con captura, nombre y disco, notas, fichas y tiempo jugado', async () => {
    const r = await anadirFichero('prueba.gba', fichero('prueba.gba'))
    if (r.tipo !== 'nuevo') throw new Error('no se añadió')
    const j = r.juego
    await actualizarJuego({ ...j, favorito: true, estado: 'jugando' })
    await guardarPartida({ id: j.id, datos: new Uint8Array([9, 8, 7]).buffer, rtc: new Uint8Array([1]).buffer, fecha: 10 })
    await guardarEstado({ id: j.id, ranura: '4', datos: ruido(300_000, 1), captura: new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer, fecha: 20, disco: 'disco-n2.cue' })
    await renombrarEstado(j.id, '4', 'Antes del jefe')
    await guardarEstado({ id: otro, ranura: 'auto', datos: new Uint8Array(1_000_000).fill(3).buffer, fecha: 30 })
    await guardarNota(j.id, 'Voy por la tercera mazmorra')
    await guardarSesionJuego({ juegoId: j.id, nombre: 'Prueba', sistema: 'gba', inicio: 1000, fin: 61000, ms: 60000 })
    const avance: number[][] = []
    const c = await prepararCopia(true, '0.60.0', (h, t) => avance.push([h, t]))
    expect(c).toMatchObject({ partidas: 1, estados: 2 })
    expect(c!.fichero.name).toMatch(/\.puchicopia$/)
    expect(avance.at(-1)).toEqual([2, 2])
    // El estado de 1 MB lleno de lo mismo va comprimido: la copia ocupa mucho menos que los datos
    expect(c!.fichero.size).toBeLessThan(400_000)

    await borrarTodo()
    await anadirFichero('prueba.gba', fichero('prueba.gba'))
    const vuelta: number[][] = []
    expect(await importarCopia(c!.fichero, (h, t) => vuelta.push([h, t]))).toMatchObject({ partidas: 1, estados: 2, sesiones: 1, notas: 1 })
    expect(vuelta.at(-1)).toEqual([2, 2])
    const p = await leerPartida(j.id)
    expect(new Uint8Array(p!.datos)).toEqual(new Uint8Array([9, 8, 7]))
    expect(new Uint8Array(p!.rtc!)).toEqual(new Uint8Array([1]))
    const e = await leerEstado(j.id, '4')
    expect(new Uint8Array(e!.datos)).toEqual(new Uint8Array(ruido(300_000, 1)))
    expect(new Uint8Array(e!.captura!)).toEqual(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))
    expect(e).toMatchObject({ nombre: 'Antes del jefe', disco: 'disco-n2.cue', fecha: 20 })
    expect(new Uint8Array((await leerEstado(otro, 'auto'))!.datos)[999_999]).toBe(3)
    expect((await leerNota(j.id))?.texto).toBe('Voy por la tercera mazmorra')
    expect(await leerJuego(j.id)).toMatchObject({ favorito: true, estado: 'jugando' })
    expect(await listarSesiones()).toHaveLength(1)
  })

  it('sin estados, la copia solo lleva las partidas; sin nada que copiar, no hay copia', async () => {
    expect(await prepararCopia(true, '0.60.0')).toBeNull()
    await guardarEstado({ id, ranura: 'auto', datos: new Uint8Array([2]).buffer, fecha: 1 })
    expect(await prepararCopia(false, '0.60.0')).toBeNull()
    await guardarPartida({ id, datos: new Uint8Array([1]).buffer, fecha: 1 })
    expect(await prepararCopia(false, '0.60.0')).toMatchObject({ partidas: 1, estados: 0 })
  })

  it('muchos estados grandes: se leen y se recuperan de uno en uno', async () => {
    // 24 estados de 2 MB (48 MB): la copia en JSON los tenía todos a la vez, y además en base64
    for (let i = 0; i < 24; i++) await guardarEstado({ id: i.toString(16).padStart(40, '0'), ranura: 'rapida', datos: ruido(2_000_000, i + 1), fecha: i })
    const c = await prepararCopia(true, '0.60.0')
    expect(c?.estados).toBe(24)
    await borrarTodo()
    const r = await importarCopia(c!.fichero)
    expect(r.estados).toBe(24)
    for (const i of [0, 11, 23]) {
      const e = await leerEstado(i.toString(16).padStart(40, '0'), 'rapida')
      expect(new Uint8Array(e!.datos)).toEqual(new Uint8Array(ruido(2_000_000, i + 1)))
    }
    // Son 48 MB de ida y vuelta: con la máquina cargada pasa de los 5 s de siempre
  }, 30_000)

  it('«Deshacer» devuelve los estados y notas de antes y borra los que la copia trajo nuevos', async () => {
    await guardarEstado({ id, ranura: '3', datos: ruido(100_000, 7), fecha: 1 })
    await guardarEstado({ id, ranura: '6', datos: new Uint8Array([6]).buffer, fecha: 1 })
    await guardarNota(id, 'Nota vieja')
    const c = await prepararCopia(true, '0.60.0')
    // Después de la copia: el 3 cambia y se renombra, el 6 se borra (la copia lo trae nuevo) y otra nota
    await guardarEstado({ id, ranura: '3', datos: ruido(120_000, 8), fecha: 2 })
    await renombrarEstado(id, '3', 'Antes del jefe')
    const { borrarEstado } = await import('./almacen')
    await borrarEstado(id, '6')
    await guardarNota(id, 'Nota nueva')
    const r = await importarCopia(c!.fichero)
    expect(new Uint8Array((await leerEstado(id, '3'))!.datos)).toEqual(new Uint8Array(ruido(100_000, 7)))
    expect(await leerEstado(id, '6')).toBeDefined()
    await r.deshacerEstadosYNotas()
    const e = await leerEstado(id, '3')
    expect(new Uint8Array(e!.datos)).toEqual(new Uint8Array(ruido(120_000, 8)))
    expect(e).toMatchObject({ nombre: 'Antes del jefe', fecha: 2 })
    expect(await leerEstado(id, '6')).toBeUndefined()
    expect((await leerNota(id))?.texto).toBe('Nota nueva')
  })

  it('recuperar la misma copia otra vez no reescribe los estados que ya están iguales', async () => {
    await guardarEstado({ id, ranura: '1', datos: ruido(50_000, 3), fecha: 5 })
    const c = await prepararCopia(true, '0.60.0')
    const r = await importarCopia(c!.fichero)
    // Con todo igual, «Deshacer» no tiene nada que devolver ni que borrar
    await r.deshacerEstadosYNotas()
    expect(new Uint8Array((await leerEstado(id, '1'))!.datos)).toEqual(new Uint8Array(ruido(50_000, 3)))
  })

  it('las copias en JSON de antes se siguen recuperando desde el fichero', async () => {
    await guardarPartida({ id, datos: new Uint8Array([4, 5]).buffer, fecha: 3 })
    await guardarEstado({ id, ranura: '2', datos: new Uint8Array(70000).fill(5).buffer, fecha: 20 })
    const json = JSON.stringify(await crearArchivo(true, '0.59.4'))
    await borrarTodo()
    expect(await importarCopia(new Blob(['\uFEFF' + json]))).toMatchObject({ partidas: 1, estados: 1 })
    expect(new Uint8Array((await leerPartida(id))!.datos)).toEqual(new Uint8Array([4, 5]))
    expect((await leerEstado(id, '2'))?.datos.byteLength).toBe(70000)
  })

  it('un fichero que no es una copia se rechaza sin leerlo entero; una copia dañada, sin tocar nada', async () => {
    const disco = new Blob([new Uint8Array(4096).fill(0x41)])
    disco.text = () => Promise.reject(new Error('no debería leerse entero'))
    await expect(importarCopia(disco)).rejects.toThrow(ErrorArchivo)

    await guardarPartida({ id, datos: new Uint8Array([1, 2, 3]).buffer, fecha: 1 })
    await guardarEstado({ id, ranura: '7', datos: ruido(10_000, 2), fecha: 1 })
    const c = (await prepararCopia(true, '0.60.0'))!.fichero
    const bytes = new Uint8Array(await c.arrayBuffer())
    // Cortada a medias
    await expect(importarCopia(new Blob([bytes.slice(0, bytes.length - 40)]))).rejects.toThrow(ErrorArchivo)
    // Con un índice cambiado: el estado se sale del fichero, o un id que no es de un juego
    const largo = new DataView(bytes.buffer).getUint32(bytes.length - 16, true)
    const inicio = bytes.length - 16 - largo
    const indice = JSON.parse(new TextDecoder().decode(bytes.slice(inicio, bytes.length - 16)))
    const conIndice = (cambio: (i: typeof indice) => void) => {
      const copia = structuredClone(indice)
      cambio(copia)
      const json = new TextEncoder().encode(JSON.stringify(copia))
      const cola = bytes.slice(bytes.length - 16)
      new DataView(cola.buffer).setUint32(0, json.length, true)
      return new Blob([bytes.slice(0, inicio), json, cola])
    }
    await borrarTodo()
    await expect(importarCopia(conIndice((i) => (i.estados[0].datos.o = 1e12)))).rejects.toThrow(ErrorArchivo)
    await expect(importarCopia(conIndice((i) => (i.estados[0].id = '../../x')))).rejects.toThrow(ErrorArchivo)
    await expect(importarCopia(conIndice((i) => (i.estados[0].ranura = 'otra')))).rejects.toThrow(ErrorArchivo)
    await expect(importarCopia(conIndice((i) => (i.version = 99)))).rejects.toThrow(/más nueva/)
    // Datos comprimidos estropeados
    const rotos = bytes.slice()
    const t = indice.estados[0].datos
    expect(t.z).toBe(1)
    rotos.fill(0x55, t.o + 10, t.o + t.n - 10)
    await expect(importarCopia(new Blob([rotos]))).rejects.toThrow(ErrorArchivo)
    // No se ha guardado nada a medias
    expect(await leerPartida(id)).toBeUndefined()
    expect(await leerEstado(id, '7')).toBeUndefined()
    // La buena sí entra
    expect((await importarCopia(c)).estados).toBe(1)
  })

  it('si un estado falla a medias, todo queda como estaba', async () => {
    await guardarPartida({ id, datos: new Uint8Array([1]).buffer, fecha: 1 })
    await guardarEstado({ id, ranura: '1', datos: ruido(20_000, 1), fecha: 1 })
    await guardarEstado({ id, ranura: '2', datos: ruido(20_000, 2), fecha: 1 })
    const bytes = new Uint8Array(await (await prepararCopia(true, '0.60.0'))!.fichero.arrayBuffer())
    // Lo de ahora, distinto de la copia
    await guardarPartida({ id, datos: new Uint8Array([7]).buffer, fecha: 2 })
    await guardarEstado({ id, ranura: '1', datos: ruido(20_000, 11), fecha: 2 })
    const { borrarEstado } = await import('./almacen')
    await borrarEstado(id, '2')
    // El segundo estado de la copia, estropeado
    const largo = new DataView(bytes.buffer).getUint32(bytes.length - 16, true)
    const indice = JSON.parse(new TextDecoder().decode(bytes.slice(bytes.length - 16 - largo, bytes.length - 16)))
    const t = indice.estados[1].datos
    bytes.fill(0x55, t.o + 10, t.o + t.n - 10)
    await expect(importarCopia(new Blob([bytes]))).rejects.toThrow(ErrorArchivo)
    expect(new Uint8Array((await leerPartida(id))!.datos)).toEqual(new Uint8Array([7]))
    expect(new Uint8Array((await leerEstado(id, '1'))!.datos)).toEqual(new Uint8Array(ruido(20_000, 11)))
    expect(await leerEstado(id, '2')).toBeUndefined()
  })
})

describe('estados de un juego por partes para el chat (v0.81.9)', () => {
  const id = 'd'.repeat(40)
  const otro = 'e'.repeat(40)
  /** Datos que no se comprimen: el tamaño de cada copia es el de su estado */
  const azar = (n: number, semilla: number) => {
    const b = new Uint8Array(n)
    let x = semilla * 2654435761
    for (let i = 0; i < n; i++) {
      x ^= x << 13
      x ^= x >>> 17
      x ^= x << 5
      b[i] = x & 0xff
    }
    return b.buffer
  }

  it('reparte por tamaño sin pasar del límite; uno que ya lo pasa va solo', () => {
    expect(repartirEnPartes([10, 10, 10], 20)).toEqual([[0, 1], [2]])
    expect(repartirEnPartes([30, 5, 5], 20)).toEqual([[0], [1, 2]])
    expect(repartirEnPartes([15, 10, 5], 20)).toEqual([[0, 2], [1]])
    expect(repartirEnPartes([], 20)).toEqual([])
  })

  it('una copia por estado y otra con la partida, en .zip de menos del límite que se recuperan uno a uno', async () => {
    await guardarPartida({ id, datos: new Uint8Array([4, 5, 6]).buffer, fecha: 1 })
    await guardarEstado({ id, ranura: 'auto', datos: azar(300_000, 1), fecha: 2 })
    await guardarEstado({ id, ranura: 'rapida', datos: azar(300_000, 2), fecha: 3 })
    await guardarEstado({ id, ranura: '2', datos: azar(300_000, 3), fecha: 4 })
    await guardarEstado({ id: otro, ranura: 'auto', datos: azar(1000, 4), fecha: 5 })
    const c = await prepararEstadosPorPartes(id, '0.81.9', new Date(2026, 11, 20, 14, 26, 42), 700_000)
    expect(c).toMatchObject({ partidas: 1, estados: 3 })
    expect(c!.ficheros.map((f) => f.name)).toEqual(['PuchiEmulator-estados-2026-12-20-142642-parte-1-de-2.zip', 'PuchiEmulator-estados-2026-12-20-142642-parte-2-de-2.zip'])
    const copias: { nombre: string; datos: Uint8Array }[] = []
    for (const f of c!.ficheros) {
      expect(f.size).toBeLessThanOrEqual(700_000)
      for (const [nombre, datos] of Object.entries(unzipSync(new Uint8Array(await f.arrayBuffer())))) copias.push({ nombre, datos })
    }
    expect(copias.map((x) => x.nombre).sort()).toEqual([
      'PuchiEmulator-estado-2-2026-12-20-142642.puchicopia',
      'PuchiEmulator-estado-auto-2026-12-20-142642.puchicopia',
      'PuchiEmulator-estado-rapida-2026-12-20-142642.puchicopia',
      'PuchiEmulator-partida-2026-12-20-142642.puchicopia',
    ])

    // Se recuperan en una app vacía, de una en una, sin pisar lo que trajo la anterior
    _reiniciarConexion()
    await new Promise<void>((r) => {
      const p = indexedDB.deleteDatabase('puchiemulator')
      p.onsuccess = () => r()
    })
    for (const x of copias) await importarCopia(new File([x.datos as Uint8Array<ArrayBuffer>], x.nombre))
    expect(new Uint8Array((await leerPartida(id))!.datos)).toEqual(new Uint8Array([4, 5, 6]))
    for (const [r, semilla] of [['auto', 1], ['rapida', 2], ['2', 3]] as const) expect(new Uint8Array((await leerEstado(id, r))!.datos)).toEqual(new Uint8Array(azar(300_000, semilla)))
    expect(await leerEstado(otro, 'auto')).toBeUndefined()
  })

  it('un estado que no cabe en una parte va en trozos que se vuelven a juntar (v0.199.0)', async () => {
    await guardarPartida({ id, datos: new Uint8Array([4, 5, 6]).buffer, fecha: 1 })
    await guardarEstado({ id, ranura: 'auto', datos: azar(230_000, 1), fecha: 2 })
    await guardarEstado({ id, ranura: 'rapida', datos: azar(20_000, 2), fecha: 3 })
    const c = await prepararEstadosPorPartes(id, '0.199.0', new Date(2026, 11, 30, 18, 0, 0), 100_000)
    expect(c).toMatchObject({ partidas: 1, estados: 2 })
    const dentro: Record<string, Uint8Array> = {}
    for (const f of c!.ficheros) {
      expect(f.size).toBeLessThanOrEqual(100_000)
      Object.assign(dentro, unzipSync(new Uint8Array(await f.arrayBuffer())))
    }
    const base = 'PuchiEmulator-estado-auto-2026-12-30-180000.puchicopia'
    const trozos = Object.keys(dentro).filter((n) => n.startsWith(base)).sort()
    expect(trozos).toEqual([`${base}.001`, `${base}.002`, `${base}.003`])
    await importarCopia(new File(trozos.map((n) => dentro[n] as Uint8Array<ArrayBuffer>), base))
    expect(new Uint8Array((await leerEstado(id, 'auto'))!.datos)).toEqual(new Uint8Array(azar(230_000, 1)))
    expect(dentro['PuchiEmulator-estado-rapida-2026-12-30-180000.puchicopia']).toBeDefined()
  })

  it('sin estados ni partida no hay nada que enviar; con todo en el límite, un solo .zip con su nombre de siempre', async () => {
    expect(await prepararEstadosPorPartes(id, '0.81.9')).toBeNull()
    await guardarEstado({ id, ranura: 'rapida', datos: azar(10_000, 5), fecha: 1 })
    const c = await prepararEstadosPorPartes(id, '0.81.9', new Date(2026, 11, 20, 9, 5, 7))
    expect(c).toMatchObject({ partidas: 0, estados: 1 })
    expect(c!.ficheros.map((f) => f.name)).toEqual(['PuchiEmulator-estados-2026-12-20-090507.zip'])
  })

  it('con el juego abierto, también el momento en que está y su registro, sin guardar nada en la app (v0.125.0)', async () => {
    const momento = { id, ranura: 'auto' as const, datos: azar(20_000, 7), fecha: 8, captura: new Uint8Array([1, 2]).buffer }
    const c = await prepararEstadosPorPartes(id, '0.125.0', new Date(2026, 11, 24, 8, 0, 0), undefined, null, { momento, registro: 'línea' })
    expect(c).toMatchObject({ partidas: 0, estados: 1 })
    const dentro = unzipSync(new Uint8Array(await c!.ficheros[0].arrayBuffer()))
    expect(Object.keys(dentro).sort()).toEqual(['PuchiEmulator-momento-2026-12-24-080000.puchicopia', 'PuchiEmulator-registro-2026-12-24-080000.txt'])
    expect(new TextDecoder().decode(dentro['PuchiEmulator-registro-2026-12-24-080000.txt'])).toBe('línea')
    expect(await leerEstado(id, 'auto')).toBeUndefined()
    // Al recuperarla queda como el punto donde se dejó
    await importarCopia(new File([dentro['PuchiEmulator-momento-2026-12-24-080000.puchicopia'] as Uint8Array<ArrayBuffer>], 'x.puchicopia'))
    expect(new Uint8Array((await leerEstado(id, 'auto'))!.datos)).toEqual(new Uint8Array(azar(20_000, 7)))
  })

  it('un .zip grande va en trozos que se vuelven a juntar uno detrás de otro', async () => {
    const datos = new Uint8Array(azar(10_000, 6))
    expect(partirZip(datos, 'PuchiEmulator-fotograma-x').map((f) => f.name)).toEqual(['PuchiEmulator-fotograma-x.zip'])
    const trozos = partirZip(datos, 'PuchiEmulator-fotograma-x', 4096 + 3000)
    expect(trozos.map((f) => f.name)).toEqual([1, 2, 3, 4].map((i) => `PuchiEmulator-fotograma-x-parte-${i}-de-4.zip`))
    const juntos: number[] = []
    for (const [i, f] of trozos.entries()) {
      const dentro = unzipSync(new Uint8Array(await f.arrayBuffer()))
      expect(Object.keys(dentro)).toEqual([`PuchiEmulator-fotograma-x.zip.00${i + 1}`])
      juntos.push(...dentro[`PuchiEmulator-fotograma-x.zip.00${i + 1}`])
    }
    expect(new Uint8Array(juntos)).toEqual(datos)
  })
})

describe('juegos en iCloud (v0.125.0)', () => {
  const nuevo = async (nombre = 'prueba.gba', como = {}) => {
    const r = await anadirFichero(nombre, fichero(nombre), como)
    if (r.tipo !== 'nuevo') throw new Error('no se añadió')
    return r.juego
  }
  const elegido = (nombre: string, como = nombre) => new File([fichero(nombre)], como)
  /** Con su copia comprobada: sin ella no se quita (v0.136.0) */
  const quitar = async (id: string) => {
    await modificarJuego(id, (j) => ({ ...j, copiaNube: { fecha: 1 } }))
    return quitarDescarga(id)
  }

  it('quitar la descarga borra el juego del iPhone y deja su ficha, su partida, sus estados y sus notas', async () => {
    const j = await nuevo()
    await actualizarJuego({ ...j, favorito: true, estado: 'jugando' })
    await guardarPartida({ id: j.id, datos: new Uint8Array([1, 2, 3]).buffer, fecha: 1 })
    await guardarEstado({ id: j.id, ranura: '1', datos: new Uint8Array([4]).buffer, fecha: 2 })
    await guardarNota(j.id, 'Segunda isla')
    // Sin haber comprobado que hay una copia, no se quita (v0.136.0)
    expect(await quitarDescarga(j.id)).toBeNull()
    expect(await leerRomGuardada(j.id)).toBeTruthy()
    expect(await quitar(j.id)).toMatchObject({ bytes: j.tam })
    expect(await leerRomGuardada(j.id)).toBeUndefined()
    expect(await leerJuego(j.id)).toMatchObject({ nombre: 'prueba', favorito: true, estado: 'jugando', tam: j.tam, enNube: { fecha: expect.any(Number) } })
    expect((await leerPartida(j.id))?.datos.byteLength).toBe(3)
    expect(await leerEstado(j.id, '1')).toBeTruthy()
    expect((await leerNota(j.id))?.texto).toBe('Segunda isla')
    // Dos veces no hace nada
    expect(await quitarDescarga(j.id)).toBeNull()
  })

  it('volver a descargarlo exige su mismo fichero, aunque se llame de otra forma o venga en un .zip', async () => {
    const j = await nuevo()
    await actualizarJuego({ ...j, favorito: true })
    await quitar(j.id)
    const enNube = (await leerJuego(j.id))!
    const mal = await descargarJuego(enNube, [elegido('prueba.gb')])
    expect(mal).toMatchObject({ tipo: 'mal', motivo: expect.stringContaining('no es el de «prueba»') })
    // El de otro juego no se queda en la biblioteca
    expect(await listarJuegos()).toHaveLength(1)
    expect((await leerJuego(j.id))?.enNube).toBeTruthy()
    expect((await descargarJuego(enNube, [elegido('prueba.zip', 'Otro nombre.zip')])).tipo).toBe('bien')
    const vuelto = (await leerJuego(j.id))!
    expect(vuelto.enNube).toBeUndefined()
    expect(vuelto.favorito).toBe(true)
    expect((await leerRomGuardada(j.id))?.byteLength).toBe(j.tam)
  })

  it('con «+» también vuelve, sin quedar repetido', async () => {
    const j = await nuevo()
    await quitar(j.id)
    expect((await anadirFichero('prueba.gba', fichero('prueba.gba'))).tipo).toBe('descargado')
    expect(await leerRomGuardada(j.id)).toBeTruthy()
    expect((await anadirFichero('prueba.gba', fichero('prueba.gba'))).tipo).toBe('repetido')
  })

  it('se añade sin descargarlo, y añadirlo así no quita la copia de uno que ya está', async () => {
    const j = await nuevo('prueba.gba', { sinDescargar: true })
    expect(j).toMatchObject({ sistema: 'gba', nombre: 'prueba', enNube: { fecha: expect.any(Number) } })
    expect(await leerRomGuardada(j.id)).toBeUndefined()
    expect((await anadirFichero('prueba.gba', fichero('prueba.gba'), { sinDescargar: true })).tipo).toBe('repetido')
    const otro = await nuevo('prueba.gb')
    expect((await anadirFichero('prueba.gb', fichero('prueba.gb'), { sinDescargar: true })).tipo).toBe('repetido')
    expect(await leerRomGuardada(otro.id)).toBeTruthy()
  })

  it('quitarlo de la biblioteca se deshace también con el juego en iCloud', async () => {
    const j = await nuevo()
    await quitar(j.id)
    const deshacer = await quitarDeLaBiblioteca((await leerJuego(j.id))!)
    expect(await listarJuegos()).toHaveLength(0)
    await deshacer()
    expect((await leerJuego(j.id))?.enNube).toBeTruthy()
  })

  it('el fichero para guardar en Archivos lleva su extensión aunque viniera en un .zip, y sirve para volver', async () => {
    const r = await anadirFichero('Mi juego.zip', fichero('prueba.zip'))
    if (r.tipo !== 'nuevo') throw new Error('no se añadió')
    const f = (await ficheroParaArchivos(r.juego))!
    expect(f.name).toBe('Mi juego.gba')
    await quitar(r.juego.id)
    expect((await descargarJuego((await leerJuego(r.juego.id))!, [f])).tipo).toBe('bien')
  })
})
