import 'fake-indexeddb/auto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { zlibSync } from 'fflate'
import { beforeEach, describe, expect, it } from 'vitest'
import { desempaquetarTarjeta, empaquetarTarjeta } from '../../emulador/tarjetaCarpeta'
import { _reiniciarConexion, borrarSoloPartida, resumenEstados, guardarEstado, guardarJuego, guardarPartida, guardarSesionJuego, importarSesiones, leerEstado, listarSesiones, leerPartida, type Juego } from '../almacen'
import type { Sistema } from '../sistemas'
import { aFicheros, deFicheros, huella, type FicheroPartida } from './formas'
import { conHuella, decidir, hacerPaquete, leerPaquete, rutaSegura, type PartidaSincro } from './paquete'
import { abrirPaquete, atrasadas, baseDe, cuentas, historias, juegoDe, prepararLlevar, recordarBorrada, traerPartidas } from './sincro'
import { esTarjetaGc, partidasDeTarjeta, tarjetaConPartidas } from './tarjetaGc'

const almacen = new Map<string, string>()
globalThis.localStorage ??= { getItem: (k: string) => almacen.get(k) ?? null, setItem: (k: string, v: string) => void almacen.set(k, v), removeItem: (k: string) => void almacen.delete(k), clear: () => almacen.clear(), key: () => null, length: 0 } as Storage

const bytes = (n: number, semilla: number) => Uint8Array.from({ length: n }, (_, i) => (i * semilla + (i >> 8)) & 255)
const t8 = (t: string) => new TextEncoder().encode(t)

/** Una partida .gci inventada */
function gci(codigo: string, nombre: string, bloques: number, semilla: number): Uint8Array {
  const g = new Uint8Array(64 + bloques * 0x2000)
  g.fill(255, 0, 64)
  g.set(t8(`${codigo}01`))
  g.fill(0, 8, 40)
  g.set(t8(nombre), 8)
  new DataView(g.buffer).setUint16(0x38, bloques)
  g.set(bytes(bloques * 0x2000, semilla), 64)
  return g
}

const buf = (b: Uint8Array) => b.slice().buffer as ArrayBuffer
const juego = (id: string, sistema: Sistema, nombre: string, mas: Partial<Juego> = {}): Juego => ({ id, nombre, sistema, titulo: '', nombreFichero: `${nombre}.bin`, tam: 1, anadido: 1, ...mas })
const igual = (a: FicheroPartida[] | null, b: FicheroPartida[] | null) => {
  expect(a?.map((f) => f.ruta)).toEqual(b?.map((f) => f.ruta))
  a?.forEach((f, i) => expect(Buffer.compare(f.datos, b![i].datos)).toBe(0))
}

describe('tarjeta de GameCube', () => {
  it('saca lo que se metió y conserva la cabecera al volver a hacerla', () => {
    const a = gci('GZLE', 'gczelda', 12, 7)
    const b = gci('GFZE', 'f_zero.dat', 4, 11)
    const t = tarjetaConPartidas([a, b], undefined, Date.UTC(2026, 11, 27))
    expect(t.length).toBe(2 * 1024 * 1024)
    expect(esTarjetaGc(t)).toBe(true)
    const p = partidasDeTarjeta(t)!
    expect(p.map((x) => x.nombre)).toEqual(['01-GZLE-gczelda.gci', '01-GFZE-f_zero.dat.gci'])
    expect(Buffer.compare(p[0].datos.subarray(64), a.subarray(64))).toBe(0)
    // F-Zero GX lleva el número de serie de la tarjeta: cambia, pero es la misma partida
    expect(Buffer.compare(p[1].datos.subarray(64), b.subarray(64))).not.toBe(0)
    const otra = tarjetaConPartidas([p[1].datos], undefined, Date.UTC(2025, 1, 1))
    const deOtra = partidasDeTarjeta(otra)!
    const h = (d: Uint8Array) => huella('gc', [{ ruta: 'x', datos: d }])
    expect(Buffer.compare(deOtra[0].datos, p[1].datos)).not.toBe(0)
    expect(h(deOtra[0].datos)).toBe(h(p[1].datos))
    const denuevo = tarjetaConPartidas(p.map((x) => x.datos), t)
    expect(Buffer.compare(denuevo.subarray(0, 0x2000), t.subarray(0, 0x2000))).toBe(0)
    igual(partidasDeTarjeta(denuevo)!.map((x) => ({ ruta: x.nombre, datos: x.datos })), p.map((x) => ({ ruta: x.nombre, datos: x.datos })))
  })

  it('una tarjeta rota o demasiado llena no pasa', () => {
    const t = tarjetaConPartidas([gci('GZLE', 'gczelda', 12, 7)])
    t.fill(0, 0x2000, 0xa000)
    expect(partidasDeTarjeta(t)).toBeNull()
    expect(() => tarjetaConPartidas([gci('GZLE', 'a', 200, 7), gci('GZLE', 'b', 60, 7)])).toThrow(/no caben/)
  })
})

const ARBOL = (raices: string[]) => empaquetarTarjeta(raices.flatMap((r, i) => [{ ruta: r }, { ruta: `${r}/datos.bin`, datos: bytes(900 + i, 5 + i) }]))!

/** Una partida de cada consola, como las guarda la app */
const MUESTRAS: Partial<Record<Sistema, { datos: Uint8Array; rtc?: Uint8Array }>> = {
  gbc: { datos: bytes(32768, 3), rtc: bytes(48, 9) },
  gba: { datos: bytes(131072, 5) },
  psx: { datos: bytes(131072, 7) },
  n64: { datos: bytes(296960, 3) },
  saturn: { datos: Uint8Array.from({ length: 65536 }, (_, i) => (i & 1 ? (i * 7) & 255 : 255)) },
  mcd: { datos: bytes(0x12000, 7) },
  neogeo: { datos: bytes(0x30000, 7) },
  dc: { datos: bytes(131072, 11) },
  ps2: { datos: ARBOL(['mc0', 'mc0/BESCES-51719GAMEDATA', 'mc1']) },
  psp: { datos: ARBOL(['ULES01556DATA00']) },
  vita: { datos: ARBOL(['PCSB00245']) },
  n3ds: { datos: ARBOL(['Nintendo 3DS/0/0/title/00040000/00055d00/data/00000001', 'consola/00010017']) },
  gc: { datos: tarjetaConPartidas([gci('GZLP', 'gczelda', 12, 7), gci('GFZP', 'f_zero.dat', 4, 9)]) },
}

describe('la partida de cada consola', () => {
  for (const [sistema, m] of Object.entries(MUESTRAS) as [Sistema, { datos: Uint8Array; rtc?: Uint8Array }][])
    it(`${sistema}: va y vuelve sin perder nada`, () => {
      const f = aFicheros(sistema, m)!
      expect(f.length).toBeGreaterThan(0)
      const vuelta = deFicheros(sistema, f, m)
      if (sistema === 'gc') {
        // Cambian de sitio en la tarjeta y, en otra, de número de serie: siguen siendo las mismas
        for (const v of [vuelta, deFicheros('gc', f)]) expect(huella('gc', aFicheros('gc', v)!)).toBe(huella('gc', f))
        return
      }
      igual(aFicheros(sistema, vuelta), f)
      if (['ps2', 'psp', 'vita', 'n3ds'].includes(sistema)) {
        const orden = (d: Uint8Array) => desempaquetarTarjeta(d).filter((e) => e.datos).map((e) => ({ ruta: e.ruta, datos: e.datos! })).sort((a, b) => (a.ruta < b.ruta ? -1 : 1))
        igual(orden(new Uint8Array(vuelta.datos)), orden(m.datos))
      } else expect(Buffer.compare(new Uint8Array(vuelta.datos), m.datos)).toBe(0)
      if (m.rtc) expect(Buffer.compare(new Uint8Array(vuelta.rtc!), m.rtc)).toBe(0)
      // Y también si el juego aún no tenía partida en la app
      igual(aFicheros(sistema, deFicheros(sistema, f)), f)
    })

  it('la segunda ranura de PlayStation 2 y la consola de la 3DS no viajan', () => {
    expect(aFicheros('ps2', MUESTRAS.ps2!)!.map((f) => f.ruta)).toEqual(['BESCES-51719GAMEDATA/datos.bin', 'datos.bin'])
    expect(aFicheros('n3ds', MUESTRAS.n3ds!)!.some((f) => f.ruta.startsWith('consola'))).toBe(false)
  })

  it('de una tarjeta de GameCube con varios juegos solo viaja lo suyo, y lo demás no se pierde', () => {
    const f = aFicheros('gc', MUESTRAS.gc!, 'GZLP01')!
    expect(f.map((x) => x.ruta)).toEqual(['01-GZLP-gczelda.gci'])
    const vuelta = new Uint8Array(deFicheros('gc', f, MUESTRAS.gc).datos)
    expect(partidasDeTarjeta(vuelta)!.map((x) => x.nombre).sort()).toEqual(['01-GFZP-f_zero.dat.gci', '01-GZLP-gczelda.gci'])
  })

  it('una partida a medias se rechaza', () => {
    expect(() => deFicheros('saturn', [{ ruta: 'partida.bin', datos: bytes(100, 1) }])).toThrow()
    expect(() => deFicheros('gba', [])).toThrow()
    expect(() => deFicheros('gc', [{ ruta: 'a.gci', datos: bytes(100, 1) }])).toThrow()
  })

  it('la huella no cuenta el reloj', () => {
    const f = aFicheros('gbc', MUESTRAS.gbc!)!
    const g = f.map((x) => (x.ruta === 'reloj.bin' ? { ...x, datos: bytes(48, 77) } : x))
    expect(huella('gbc', g)).toBe(huella('gbc', f))
  })
})

const partida = (id: string, sistema: Sistema, contenido: FicheroPartida[], previas: string[] = [], mas: Partial<PartidaSincro> = {}): PartidaSincro => ({ id, sistema, nombre: `Juego ${id}`, base: `Juego ${id}`, fecha: Date.UTC(2026, 11, 27), huella: huella(sistema, contenido), previas, contenido, ...mas })

describe('paquete', () => {
  it('se lee como se hizo', () => {
    const c = aFicheros('gba', MUESTRAS.gba!)!
    const { indice, partidas } = leerPaquete(hacerPaquete('windows', [partida('a1b2c3d4', 'gba', c, ['1', '2'], { nombre: 'Golden Sun: La edad / perdida' }), { id: 'x', nombre: 'Sin partida', sistema: 'nes', base: 'x' }]))
    expect(indice.juegos).toHaveLength(2)
    expect(partidas).toHaveLength(1)
    expect(partidas[0].previas).toEqual(['1', '2'])
    igual(partidas[0].contenido, c)
  })

  it('uno a medio subir o de otra cosa no se usa', () => {
    const bien = hacerPaquete('windows', [partida('a', 'gba', aFicheros('gba', MUESTRAS.gba!)!)])
    expect(() => leerPaquete(bien.subarray(0, bien.length - 200))).toThrow(/dañado/)
    expect(() => leerPaquete(hacerPaquete('windows', [partida('a', 'gba', aFicheros('gba', MUESTRAS.gba!)!, [], { huella: '0000000000000000' })]))).toThrow(/dañado/)
    expect(['a/../b', '/a', 'c:/a', 'a//b', 'a\\b', ''].map(rutaSegura)).toEqual([false, false, false, false, false, false])
  })

  it('sabe quién va por delante', () => {
    const d = (h: string, p: string[], h2: string, p2: string[]) => decidir({ huella: h, previas: p }, { huella: h2, previas: p2 })
    expect(decidir({ huella: 'a', previas: [] }, null)).toBe('entra')
    expect(d('a', [], 'a', ['z'])).toBe('igual')
    expect(d('b', ['a'], 'a', [])).toBe('entra')
    expect(d('a', [], 'b', ['a'])).toBe('queda')
    expect(d('b', ['a'], 'c', ['a'])).toBe('choque')
    expect(d('b', [], 'c', [])).toBe('choque')
    // Se volvió a una partida de antes: no se sabe, se pregunta
    expect(d('a', ['b'], 'b', ['a'])).toBe('choque')
    expect(conHuella(['a', 'b'], 'a')).toEqual(['b', 'a'])
    expect(conHuella(Array.from({ length: 60 }, (_, i) => String(i)), 'x')).toHaveLength(40)
  })
})

describe('entre el iPhone y Windows', () => {
  beforeEach(async () => {
    localStorage.clear()
    almacen.clear()
    _reiniciarConexion()
    for (const n of ['puchiemulator', 'puchiemulator-b', 'puchiemulator-seguridad'])
      await new Promise<void>((r) => {
        const p = indexedDB.deleteDatabase(n)
        p.onsuccess = p.onerror = p.onblocked = () => r()
      })
  })

  const gba = (semilla: number) => bytes(8192, semilla)
  const llegar = async (previas: string[], semilla: number, mas: Partial<PartidaSincro> = {}) => abrirPaquete(hacerPaquete('windows', [partida('j1', 'gba', aFicheros('gba', { datos: gba(semilla) })!, previas, mas)]))
  const semillaDe = async () => {
    const p = new Uint8Array((await leerPartida('j1'))!.datos)
    return p[1]
  }

  it('lo jugado en Windows entra, aparta el punto donde se dejó y se puede deshacer', async () => {
    await guardarJuego(juego('j1', 'gba', 'Golden Sun'))
    await guardarJuego(juego('j2', 'snes', 'Sin partida'))
    await guardarPartida({ id: 'j1', datos: buf(gba(3)), fecha: 5 })
    await guardarEstado({ id: 'j1', ranura: 'auto', datos: buf(gba(1)), fecha: 5 })
    const llevado = (await prepararLlevar(new Date(2026, 11, 27, 9, 5, 7)))!
    expect(llevado.partidas).toBe(1)
    expect(llevado.fichero.name).toBe('Partidas del iPhone 2026-12-27 09.05.07.zip')
    const { indice, partidas } = leerPaquete(new Uint8Array(await llevado.fichero.arrayBuffer()))
    expect(indice.juegos.map((j) => [j.nombre, !!j.huella])).toEqual([['Golden Sun', true], ['Sin partida', false]])

    const p = await llegar([partidas[0].huella], 5)
    expect(cuentas(p.llegadas)).toEqual({ igual: 0, entra: 1, queda: 0, choque: 0 })
    const { puestas, deshacer } = await traerPartidas(p.llegadas)
    expect(puestas).toBe(1)
    expect(await semillaDe()).toBe(5)
    expect(await leerEstado('j1', 'auto')).toBeUndefined()
    // Ahora el mismo fichero ya no cambia nada, y el de antes va por detrás
    expect((await llegar([partidas[0].huella], 5)).llegadas[0].decision).toBe('igual')
    expect((await llegar([], 3)).llegadas[0].decision).toBe('queda')
    await deshacer()
    expect(await semillaDe()).toBe(3)
    expect(await leerEstado('j1', 'auto')).toBeTruthy()
    expect((await llegar([partidas[0].huella], 5)).llegadas[0].decision).toBe('entra')
  })

  it('si se había jugado después de guardar, el punto donde se dejó pasa a una ranura libre (v0.181.0)', async () => {
    await guardarJuego(juego('j1', 'gba', 'Golden Sun'))
    await guardarPartida({ id: 'j1', datos: buf(gba(3)), fecha: 1000 })
    await guardarEstado({ id: 'j1', ranura: 'auto', datos: buf(gba(1)), fecha: 9_000_000 })
    await guardarEstado({ id: 'j1', ranura: '1', datos: buf(gba(2)), fecha: 5 })
    await importarSesiones([{ juegoId: 'j1', nombre: 'Golden Sun', sistema: 'gba', inicio: 1000, fin: 9_000_000, ms: 7_200_000 }])
    const antes = leerPaquete(new Uint8Array(await (await prepararLlevar())!.fichero.arrayBuffer())).partidas[0].huella
    const p = await llegar([antes], 5)
    const { puestas, apartados, deshacer } = await traerPartidas(p.llegadas)
    expect([puestas, apartados]).toEqual([1, ['Golden Sun']])
    expect(await leerEstado('j1', 'auto')).toBeUndefined()
    expect(await leerEstado('j1', '2')).toMatchObject({ fecha: 9_000_000, nombre: 'Antes de traer de Windows' })
    expect(await leerEstado('j1', '1')).toMatchObject({ fecha: 5 })
    await deshacer()
    expect(await leerEstado('j1', 'auto')).toBeTruthy()
    expect(await leerEstado('j1', '2')).toBeUndefined()
    // Sin ninguna libre, ese juego no se cambia
    for (const r of ['2', '3', '4', '5', '6', '7', '8', '9'] as const) await guardarEstado({ id: 'j1', ranura: r, datos: buf(gba(2)), fecha: 5 })
    expect(await traerPartidas((await llegar([antes], 5)).llegadas)).toMatchObject({ puestas: 0, sinSitio: ['Golden Sun'] })
    expect(await semillaDe()).toBe(3)
  })

  it('lo jugado en el ordenador no cuenta como jugado aquí sin guardar: no gasta ranuras ni avisa (v0.232.0)', async () => {
    await guardarJuego(juego('j1', 'gba', 'Golden Sun'))
    await guardarPartida({ id: 'j1', datos: buf(gba(3)), fecha: 1000 })
    await guardarEstado({ id: 'j1', ranura: 'auto', datos: buf(gba(1)), fecha: 1000 })
    await importarSesiones([{ juegoId: 'j1', nombre: 'Golden Sun', sistema: 'gba', inicio: Date.now() - 7_300_000, fin: Date.now() - 1000, ms: 7_200_000, deFuera: true }])
    const l = (await prepararLlevar())!
    expect(l.atrasadas).toEqual([])
    const antes = leerPaquete(new Uint8Array(await l.fichero.arrayBuffer())).partidas[0].huella
    expect(await traerPartidas((await llegar([antes], 5)).llegadas)).toMatchObject({ puestas: 1, apartados: [] })
    expect(await leerEstado('j1', '1')).toBeUndefined()
  })

  it('una partida borrada a propósito no vuelve sola, pero lo que se juegue después en el ordenador sí entra (v0.232.0)', async () => {
    const j = juego('j1', 'gba', 'Golden Sun')
    await guardarJuego(j)
    await guardarPartida({ id: 'j1', datos: buf(gba(3)), fecha: 1000 })
    await recordarBorrada(j)
    await borrarSoloPartida('j1')
    expect((await llegar([], 3)).llegadas[0].decision).toBe('queda')
    expect((await llegar([], 5)).llegadas[0].decision).toBe('entra')
    // Pedida a mano, con el fichero, sí vuelve
    const suelto = hacerPaquete('windows', [partida('j1', 'gba', aFicheros('gba', { datos: gba(3) })!, [])])
    expect((await abrirPaquete(suelto, true)).llegadas[0].decision).toBe('entra')
  })

  it('una sesión propia que volvió del ordenador deja de contar como de fuera al recuperar la copia de este iPhone (v0.232.0)', async () => {
    const s = { juegoId: 'j1', nombre: 'Golden Sun', sistema: 'gba' as Sistema, inicio: 1000, fin: 9000, ms: 8000 }
    await importarSesiones([{ ...s, deFuera: true }])
    await importarSesiones([{ ...s, deFuera: true }])
    expect((await listarSesiones()).map((x) => x.deFuera)).toEqual([true])
    await importarSesiones([s])
    expect((await listarSesiones()).map((x) => [x.ms, x.deFuera])).toEqual([[8000, undefined]])
  })

  it('cada fichero lleva un nombre posterior al de antes, aunque el reloj vuelva atrás', async () => {
    await guardarJuego(juego('j1', 'gba', 'Golden Sun'))
    await guardarPartida({ id: 'j1', datos: buf(gba(3)), fecha: 5 })
    const nombre = async (h: number) => (await prepararLlevar(new Date(2027, 0, 5, h, 0, 59)))!.fichero.name
    expect(await nombre(18)).toBe('Partidas del iPhone 2027-01-05 18.00.59.zip')
    expect(await nombre(14)).toBe('Partidas del iPhone 2027-01-05 18.01.00.zip')
    expect(await nombre(19)).toBe('Partidas del iPhone 2027-01-05 19.00.59.zip')
  })

  it('si se ha jugado en los dos, se pregunta, y lo elegido va por delante', async () => {
    await guardarJuego(juego('j1', 'gba', 'Golden Sun'))
    await guardarPartida({ id: 'j1', datos: buf(gba(3)), fecha: 5 })
    const antes = leerPaquete(new Uint8Array(await (await prepararLlevar())!.fichero.arrayBuffer())).partidas[0].huella
    await guardarPartida({ id: 'j1', datos: buf(gba(7)), fecha: 6 })
    const p = await llegar([antes], 5)
    expect(p.llegadas[0].decision).toBe('choque')
    await traerPartidas([], p.llegadas)
    expect(await semillaDe()).toBe(7)
    const otra = leerPaquete(new Uint8Array(await (await prepararLlevar())!.fichero.arrayBuffer())).partidas[0]
    // Windows verá que la del iPhone sigue a la suya
    expect(decidir(otra, { huella: p.llegadas[0].llega.huella, previas: [antes] })).toBe('entra')
    expect(historias().j1.length).toBeGreaterThan(1)
  })

  it('si una no se entiende, entran las demás; y dos del mismo juego cuentan como una', async () => {
    await guardarJuego(juego('j1', 'gba', 'Golden Sun'))
    await guardarJuego(juego('j2', 'saturn', 'Sonic R'))
    const buena = partida('j1', 'gba', aFicheros('gba', { datos: gba(5) })!, [], { nombre: 'Golden Sun', base: 'Golden Sun' })
    const vieja = { ...partida('antes', 'gba', aFicheros('gba', { datos: gba(6) })!, [], { nombre: 'Golden Sun', base: baseDe(juego('j1', 'gba', 'Golden Sun')) }), fecha: 1 }
    const corta = partida('j2', 'saturn', [{ ruta: 'partida.bin', datos: new Uint8Array(100) }], [], { nombre: 'Sonic R' })
    const p = await abrirPaquete(hacerPaquete('windows', [vieja, buena, corta]))
    expect(p.llegadas.map((l) => l.llega.id)).toEqual(['j1', 'j2'])
    const r = await traerPartidas(p.llegadas)
    expect([r.puestas, r.fallos]).toEqual([1, ['Sonic R']])
    expect(await semillaDe()).toBe(5)
  })

  it('una tarjeta de GameCube solo con partidas de otros juegos no se manda como suya ni impide que entre la buena', async () => {
    const zelda = aFicheros('gc', MUESTRAS.gc!, 'GZLP01')!
    const soloZelda = deFicheros('gc', zelda)
    expect(aFicheros('gc', soloZelda, 'GFZP01')).toBeNull()
    await guardarJuego(juego('f', 'gc', 'F-Zero', { serie: 'GFZP01' }))
    await guardarPartida({ id: 'f', datos: soloZelda.datos, fecha: 5 })
    const p = await abrirPaquete(hacerPaquete('windows', [partida('f', 'gc', aFicheros('gc', MUESTRAS.gc!, 'GFZP01')!, [], { nombre: 'F-Zero', serie: 'GFZP01' })]))
    expect(p.llegadas[0].decision).toBe('entra')
    await traerPartidas(p.llegadas)
    const t = (await leerPartida('f'))!
    expect(aFicheros('gc', t, 'GFZP01')).toHaveLength(1)
    // La de Zelda sigue en la tarjeta
    expect(huella('gc', aFicheros('gc', t, 'GZLP01')!)).toBe(huella('gc', zelda))
  })

  it('reconoce el juego por su código o por el nombre del fichero', () => {
    const lista = [juego('1', 'ps2', 'GT4', { serie: 'SCES51719' }), juego('2', 'gba', 'Golden Sun', { nombreFichero: 'Golden Sun (Europe).gba' }), juego('3', 'gc', 'F-Zero', { nombreFichero: 'F-Zero GX.nkit.iso', serie: 'GFZE01' })]
    const de = (sistema: Sistema, mas: object) => juegoDe({ id: '', nombre: '', base: '', sistema, ...mas }, lista)?.id
    expect(de('ps2', { serie: 'SCES-51719' })).toBe('1')
    expect(de('gba', { base: 'golden sun (europe)' })).toBe('2')
    expect(de('snes', { base: 'golden sun (europe)' })).toBeUndefined()
    expect(baseDe(lista[2])).toBe('F-Zero GX')
  })
})

it('deja las muestras para las pruebas del programa de Windows', () => {
  if (!process.env.PUCHI_MUESTRAS) return
  mkdirSync('windows/testdata', { recursive: true })
  const lista = (Object.entries(MUESTRAS) as [Sistema, { datos: Uint8Array; rtc?: Uint8Array }][]).map(([s, m], i) => {
    const contenido = aFicheros(s, m, s === 'gc' ? 'GZLP01' : undefined)!
    return partida(`id-${s}`, s, contenido, ['0123456789abcdef'], { nombre: `Prueba ${s}`, base: `Prueba ${s} (Europe)`, fecha: Date.UTC(2026, 11, 20, 10, i), ...(s === 'ps2' ? { serie: 'SCES51719' } : s === 'gc' ? { serie: 'GZLP01' } : s === 'psp' ? { serie: 'ULES01556' } : s === 'vita' ? { serie: 'PCSB00245' } : {}) })
  })
  lista.push(partida('id-gcf', 'gc', aFicheros('gc', MUESTRAS.gc!, 'GFZP01')!, ['0123456789abcdef'], { nombre: 'Prueba F-Zero', serie: 'GFZP01' }))
  writeFileSync('windows/testdata/del-iphone.zip', hacerPaquete('iphone', lista, Date.UTC(2026, 11, 27, 12)))
  writeFileSync('windows/testdata/tarjeta.raw.z', zlibSync(MUESTRAS.gc!.datos, { level: 9 }))
})

it('lee lo que hace el programa de Windows: todo igual menos lo jugado allí', () => {
  const de = (f: string) => leerPaquete(new Uint8Array(readFileSync(`windows/testdata/${f}.zip`)))
  const alli = de('de-windows')
  const aqui = de('del-iphone')
  expect(alli.indice.origen).toBe('windows')
  expect(alli.partidas.length).toBe(aqui.partidas.length)
  for (const p of alli.partidas) {
    const q = aqui.partidas.find((x) => x.id === p.id)!
    expect([p.sistema, decidir(p, q)]).toEqual([p.sistema, p.sistema === 'gbc' ? 'entra' : 'igual'])
    // Y la app la puede volver a poner
    expect(deFicheros(p.sistema, p.contenido).datos.byteLength).toBeGreaterThan(0)
  }
})

describe('jugado después de guardar dentro del juego', () => {
  const MIN = 60_000
  const ahora = Date.UTC(2026, 11, 28, 15)
  const jak = juego('jak', 'ps2', 'Jak')
  const s = (juegoId: string, haceMin: number, dura: number, ms = dura * MIN) => ({ juegoId, nombre: juegoId, sistema: 'ps2' as Sistema, inicio: ahora - haceMin * MIN, fin: ahora - (haceMin - dura) * MIN, ms })
  const guardo = (haceMin: number) => new Map([['jak', ahora - haceMin * MIN]])

  it('cuenta solo lo jugado desde que se guardó', () => {
    // Guardó a los 50 minutos de una sesión de 60 y jugó otra de 30
    expect(atrasadas([jak], guardo(110), [s('jak', 160, 60), s('jak', 40, 30)], ahora)).toEqual([{ juego: jak, fecha: ahora - 110 * MIN, ms: 40 * MIN }])
    // Con pausas, nunca más de lo jugado en la sesión
    expect(atrasadas([jak], guardo(150), [s('jak', 160, 60, 5 * MIN)], ahora)[0].ms).toBe(5 * MIN)
  })

  it('no avisa si guardó y salió, ni de lo que hace tiempo que no se juega', () => {
    expect(atrasadas([jak], guardo(101), [s('jak', 160, 60)], ahora)).toEqual([])
    expect(atrasadas([jak], guardo(10), [s('jak', 160, 60)], ahora)).toEqual([])
    const dias = 15 * 24 * 60
    expect(atrasadas([jak], guardo(dias + 60), [s('jak', dias, 60)], ahora)).toEqual([])
  })

  it('sin partida dentro del juego también lo dice, y los últimos jugados van primero', () => {
    const otro = juego('otro', 'ps2', 'Otro')
    const r = atrasadas([jak, otro, juego('nunca', 'ps2', 'Nunca')], guardo(500), [s('jak', 400, 60), s('otro', 100, 30)], ahora)
    expect(r.map((a) => [a.juego.id, 'fecha' in a])).toEqual([['otro', false], ['jak', true]])
  })

  it('va con lo que se prepara, y una partida que no se entiende no sale dos veces', async () => {
    const h = Date.now()
    await guardarJuego(juego('gba-at', 'gba', 'Atrasado'))
    await guardarPartida({ id: 'gba-at', datos: buf(bytes(1024, 3)), fecha: h - 60 * MIN })
    await guardarSesionJuego({ juegoId: 'gba-at', nombre: 'Atrasado', sistema: 'gba', inicio: h - 40 * MIN, fin: h - 10 * MIN, ms: 30 * MIN })
    await guardarJuego(juego('gc-mal', 'gc', 'Rota', { serie: 'GZLE01' }))
    await guardarPartida({ id: 'gc-mal', datos: buf(bytes(64, 3)), fecha: h - 60 * MIN })
    await guardarSesionJuego({ juegoId: 'gc-mal', nombre: 'Rota', sistema: 'gc', inicio: h - 40 * MIN, fin: h - 10 * MIN, ms: 30 * MIN })
    const p = (await prepararLlevar())!
    expect(p.atrasadas.map((a) => [a.juego.id, a.ms])).toEqual([['gba-at', 30 * MIN]])
    expect(p.sinEntender).toEqual(['Rota'])
  })
})

describe('lo que encontró la revisión de la v0.233.0', () => {
  beforeEach(
    () =>
      new Promise<void>((resolver) => {
        localStorage.clear()
        _reiniciarConexion()
        const p = indexedDB.deleteDatabase('puchiemulator')
        p.onsuccess = p.onerror = p.onblocked = () => resolver()
      }),
  )
  const id = 'a'.repeat(40)
  const unBin = (t: string): FicheroPartida[] => [{ ruta: 'partida.bin', datos: t8(t) }]
  const deWindows = (sistema: Sistema, contenido: FicheroPartida[], previas: string[], fecha: number, mas = {}): PartidaSincro => ({ id, nombre: 'Uno', sistema, base: 'Uno', fecha, huella: huella(sistema, contenido), previas, contenido, ...mas })

  it('elegir la de aquí se sube aunque la lista de huellas esté llena', async () => {
    await guardarJuego(juego(id, 'gba', 'Uno'))
    await guardarPartida({ id, datos: buf(t8('la de aqui')), fecha: 1000 })
    localStorage.setItem('puchiemulator-sincro', JSON.stringify({ [id]: Array.from({ length: 40 }, (_, i) => `v${i}`) }))
    const antes = await prepararLlevar()
    const a = await abrirPaquete(hacerPaquete('windows', [deWindows('gba', unBin('la de Windows'), ['otra'], 5)], 5))
    await traerPartidas([], a.llegadas)
    expect((await prepararLlevar())!.firma).not.toBe(antes!.firma)
  })

  it('una tarjeta vaciada desde el juego no pregunta cada vez', async () => {
    await guardarJuego(juego(id, 'ps2', 'Uno', { serie: 'SLES-12345' }))
    const llena = empaquetarTarjeta([{ ruta: 'mc0' }, { ruta: 'mc0/BESLES-12345' }, { ruta: 'mc0/BESLES-12345/D', datos: new Uint8Array([1, 2]) }])!
    await guardarPartida({ id, datos: buf(llena), fecha: 1000 })
    const suya = leerPaquete(new Uint8Array(await (await prepararLlevar())!.fichero.arrayBuffer())).partidas[0]
    await guardarPartida({ id, datos: buf(empaquetarTarjeta([{ ruta: 'mc0' }], true)!), fecha: 2000 })
    // Es la que ya tenía y ha borrado: no vuelve sola. Una nueva de allí, sí
    expect((await abrirPaquete(hacerPaquete('windows', [suya], 5))).llegadas[0].decision).toBe('queda')
    const nueva = [{ ruta: 'BESLES-12345/D', datos: new Uint8Array([3]) }]
    expect((await abrirPaquete(hacerPaquete('windows', [deWindows('ps2', nueva, [suya.huella], 5, { serie: 'SLES-12345' })], 5))).llegadas[0].decision).toBe('entra')
    expect((await prepararLlevar())?.sinEntender ?? []).toEqual([])
    // Una que se corta a mitad no es una vacía
    await guardarPartida({ id, datos: buf(llena.slice(0, -1)), fecha: 3000 })
    expect((await abrirPaquete(hacerPaquete('windows', [deWindows('ps2', nueva, ['x'], 5, { serie: 'SLES-12345' })], 5))).llegadas[0].decision).toBe('choque')
  })

  it('con la hora de Windows adelantada, lo jugado aquí después se aparta antes de cambiar la partida', async () => {
    const [ahora, H] = [Date.now(), 3_600_000]
    await guardarJuego(juego(id, 'gba', 'Uno'))
    const a = await abrirPaquete(hacerPaquete('windows', [deWindows('gba', unBin('primera'), [], ahora + 2 * H)], 5))
    await traerPartidas(a.llegadas)
    expect((await leerPartida(id))!.fecha).toBeLessThanOrEqual(Date.now())
    await guardarPartida({ ...(await leerPartida(id))!, fecha: ahora - 2 * H })
    await guardarEstado({ id, ranura: 'auto', datos: buf(t8('hora y media')), fecha: ahora })
    await importarSesiones([{ juegoId: id, nombre: 'Uno', sistema: 'gba', inicio: ahora - 1.5 * H, fin: ahora, ms: 1.5 * H }])
    const b = await abrirPaquete(hacerPaquete('windows', [deWindows('gba', unBin('segunda'), [huella('gba', unBin('primera'))], ahora + 3 * H)], 5))
    const r = await traerPartidas(b.llegadas)
    expect([r.puestas, r.apartados]).toEqual([1, ['Uno']])
    expect((await resumenEstados(id)).map((e) => e.ranura)).toEqual(['1'])
  })
})
