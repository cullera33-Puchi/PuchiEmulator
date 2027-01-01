import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  _reiniciarConexion,
  guardarCaratula,
  guardarJuego,
  guardarNota,
  guardarEstado,
  guardarPartida,
  guardarTrucos,
  leerCaratula,
  leerDiario,
  leerEstado,
  leerJuego,
  leerNota,
  leerPartida,
  leerTrucos,
  listarFuera,
  listarJuegos,
  listarListas,
  listarPartidas,
  ponerFuera,
  ponerUltimaVez,
  quitarJuego,
  type Juego,
  type JuegoFuera,
} from './almacen'
import { cambiarAjustes, leerAjustes, POR_DEFECTO, volverAjustes } from './ajustes'
import { quitadosAlli, quitadosResueltos } from './borrados'
import { importarCopia, importarCopias, mirarCopia, prepararBiblioteca, prepararCopia } from './copias'
import { cambiarEstado } from './diario'
import { borrarLista, cambiarEnLista, crearLista, juegosDe, vivas } from './listas'

const borrarBase = () =>
  new Promise<void>((resolver) => {
    _reiniciarConexion()
    const p = indexedDB.deleteDatabase('puchiemulator')
    p.onsuccess = p.onerror = p.onblocked = () => resolver()
  })
beforeEach(async () => {
  await borrarBase()
  volverAjustes({ ...POR_DEFECTO })
})

const id = (c: string) => c.repeat(40)
const bytes = (...n: number[]) => new Uint8Array(n).buffer
const texto = (b: ArrayBuffer | undefined) => b && [...new Uint8Array(b)]
const disco: Juego = { id: id('a'), nombre: 'Disco', sistema: 'psx', titulo: 'D', nombreFichero: 'disco.cue', tam: 5, anadido: 1, favorito: true, disco: { carpeta: 'c', principal: 'discos.m3u', ficheros: [], discos: 3 } as unknown as Juego['disco'] }
const deFuera: JuegoFuera = { id: id('b'), nombre: 'Hades', plataforma: 'PC', estado: 'terminado', fecha: 5, precision: 'ano', nota: 9, horas: 60, antesDelMes: { mes: '2027-01', horas: 0 }, anadido: 1, cambiado: 10 }

async function llenar() {
  await guardarJuego(disco)
  await cambiarEstado(disco.id, 'terminado', 1000)
  await guardarPartida({ id: disco.id, datos: bytes(1, 2, 3), fecha: 1 })
  await guardarCaratula({ id: disco.id, datos: bytes(9, 9), origen: 'propia', fecha: 1 })
  await guardarNota(disco.id, 'Apunte')
  await guardarTrucos({ id: disco.id, trucos: [{ nombre: 'Vidas', codigo: '80000000 0001', activo: true }], fecha: 3 })
  await ponerFuera([deFuera])
  cambiarAjustes({ volumen: 0.3, mandos: { [disco.id]: { escala: 1.3 } as never }, ultimaCopia: 77, biosPsx: { nombre: 'mia', tam: 1 } })
}

describe('varios ficheros a la vez (v0.192.1)', () => {
  const copiaCon = async (n: number, fecha: number) => {
    vi.setSystemTime(fecha)
    await guardarPartida({ id: disco.id, datos: bytes(n), fecha })
    await guardarEstado({ id: disco.id, ranura: String(n) as '1', datos: bytes(n, n), fecha })
    await guardarEstado({ id: disco.id, ranura: 'rapida', datos: bytes(n), fecha })
    return (await prepararCopia(true, 'x'))!.fichero
  }
  beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'] }))
  afterEach(() => void vi.useRealTimers())

  it('en cualquier orden, manda la más nueva, y «Deshacer» deja lo que había', async () => {
    const [vieja, nueva] = [await copiaCon(1, 1000), await copiaCon(2, 2000)]
    await borrarBase()
    await guardarPartida({ id: disco.id, datos: bytes(7), fecha: 1 })
    expect((await mirarCopia([vieja, nueva]))?.fecha).toBe(2000)
    const r = await importarCopias([nueva, vieja])
    expect(texto((await leerPartida(disco.id))?.datos)).toEqual([2])
    expect(texto((await leerEstado(disco.id, 'rapida'))?.datos)).toEqual([2])
    expect(await leerEstado(disco.id, '1')).toBeTruthy()
    expect(r.partidas).toBe(1)
    await r.deshacerEstadosYNotas()
    expect(texto((await leerPartida(disco.id))?.datos)).toEqual([7])
    expect(await leerEstado(disco.id, 'rapida')).toBeUndefined()
    expect(await leerEstado(disco.id, '1')).toBeUndefined()
  })

  it('las fichas y las carátulas también son las de la más nueva; lo que ya estaba no se toca (v0.195.0)', async () => {
    const con = async (nombre: string, n: number, fecha: number, ultimaVez: number) => {
      await guardarJuego({ ...disco, nombre, ultimaVez })
      await guardarCaratula({ id: disco.id, datos: bytes(n), origen: 'propia', fecha })
      return copiaCon(n, fecha)
    }
    const [vieja, nueva] = [await con('Viejo', 1, 1000, 1), await con('Nuevo', 2, 2000, 2)]
    await borrarBase()
    const r = await importarCopias([vieja, nueva], undefined, true)
    expect(await leerJuego(disco.id)).toMatchObject({ nombre: 'Nuevo', ultimaVez: 2 })
    expect(texto((await leerCaratula(disco.id))?.datos)).toEqual([2])
    await r.deshacerEstadosYNotas()
    expect([await leerJuego(disco.id), await leerCaratula(disco.id), await leerPartida(disco.id)]).toEqual([undefined, undefined, undefined])
    await guardarJuego({ ...disco, nombre: 'El mío' })
    await guardarCaratula({ id: disco.id, datos: bytes(7), origen: 'propia', fecha: 5 })
    await importarCopias([vieja, nueva], undefined, true)
    expect((await leerJuego(disco.id))?.nombre).toBe('El mío')
    expect(texto((await leerCaratula(disco.id))?.datos)).toEqual([7])
  })

  it('un punto donde se dejó más antiguo que la partida recuperada pasa a una ranura, y «Deshacer» lo devuelve (v0.195.0)', async () => {
    const nueva = await copiaCon(2, 9_000_000)
    const auto = { id: disco.id, ranura: 'auto' as const, datos: bytes(5), fecha: 1000 }
    await borrarBase()
    await guardarPartida({ id: disco.id, datos: bytes(7), fecha: 1000 })
    await guardarEstado(auto)
    await guardarEstado({ ...auto, ranura: '1', datos: bytes(6) })
    const r = await importarCopias([nueva])
    expect(await leerEstado(disco.id, 'auto')).toBeUndefined()
    // La 1 está ocupada y la 2 la trae la copia
    expect(await leerEstado(disco.id, '3')).toMatchObject({ nombre: 'Antes de recuperar la copia', fecha: 1000 })
    await r.deshacerEstadosYNotas()
    expect(texto((await leerEstado(disco.id, 'auto'))?.datos)).toEqual([5])
    expect((await leerEstado(disco.id, 'auto'))?.nombre).toBeUndefined()
    expect(await leerEstado(disco.id, '3')).toBeUndefined()
    // Más nuevo que la partida, pero de otra (v0.220.0): al volver atrás con una copia, el juego no puede seguir en lo de después
    await guardarEstado({ ...auto, fecha: 9_500_000 })
    await importarCopias([nueva])
    expect(await leerEstado(disco.id, 'auto')).toBeUndefined()
    expect(await leerEstado(disco.id, '3')).toMatchObject({ fecha: 9_500_000 })
    // Con la partida igual, se queda en su sitio
    await guardarEstado(auto)
    await importarCopias([nueva])
    expect(await leerEstado(disco.id, 'auto')).toBeTruthy()
  })

  it('si uno está dañado, no cambia nada', async () => {
    const [vieja, nueva] = [await copiaCon(1, 1000), await copiaCon(2, 2000)]
    // Los datos, con otros bytes: el índice se lee y el fallo llega al recuperar el segundo
    const rota = new Uint8Array(await nueva.arrayBuffer())
    rota.fill(255, 8, 60)
    await borrarBase()
    await guardarPartida({ id: disco.id, datos: bytes(7), fecha: 1 })
    for (const mala of [new File([rota], 'b'), new File([rota.slice(0, 50)], 'c')]) {
      await expect(importarCopias([vieja, mala])).rejects.toThrow()
      expect(texto((await leerPartida(disco.id))?.datos)).toEqual([7])
      expect(await leerEstado(disco.id, '1')).toBeUndefined()
    }
  })
})

describe('copia de toda la app (v0.192.0)', () => {
  it('en un iPhone nuevo, con todo: vuelve todo menos los ficheros de los juegos y las BIOS', async () => {
    await llenar()
    const c = (await prepararCopia(true, 'x'))!
    expect(c.deFuera).toBe(1)
    await borrarBase()
    volverAjustes({ ...POR_DEFECTO, ultimaCopia: 88 })
    expect(await mirarCopia(c.fichero)).toMatchObject({ juegosQueFaltan: 1 })
    expect(await importarCopia(c.fichero, undefined, true)).toMatchObject({ partidas: 1, fuera: 1, juegos: 1, notas: 1 })
    const j = (await leerJuego(disco.id))!
    expect(j).toMatchObject({ nombre: 'Disco', favorito: true, estado: 'terminado', enNube: { discos: 3 } })
    expect(j.disco).toBeUndefined()
    expect(await leerDiario(disco.id)).toMatchObject({ estado: 'terminado', fecha: 1000 })
    expect(texto((await leerPartida(disco.id))?.datos)).toEqual([1, 2, 3])
    expect(await leerCaratula(disco.id)).toMatchObject({ origen: 'propia' })
    expect(texto((await leerCaratula(disco.id))?.datos)).toEqual([9, 9])
    expect((await leerNota(disco.id))?.texto).toBe('Apunte')
    expect((await leerTrucos(disco.id))?.trucos[0].nombre).toBe('Vidas')
    expect(await listarFuera()).toEqual([deFuera])
    expect(leerAjustes()).toMatchObject({ volumen: 0.3, ultimaCopia: 88 })
    expect(leerAjustes().mandos[disco.id]).toEqual({ escala: 1.3 })
    expect(leerAjustes().biosPsx).toBeUndefined()
  })

  it('sin pedir los ajustes ni la lista, no se tocan', async () => {
    await llenar()
    const c = (await prepararCopia(false, 'x'))!
    await borrarBase()
    volverAjustes({ ...POR_DEFECTO, volumen: 0.8 })
    await importarCopia(c.fichero)
    expect(await listarJuegos()).toEqual([])
    expect(leerAjustes().volumen).toBe(0.8)
    // El registro y las partidas, sí
    expect(await listarFuera()).toHaveLength(1)
    expect(await listarPartidas()).toHaveLength(1)
  })

  it('una copia antigua no pisa lo cambiado después, ni quita lo que no lleva', async () => {
    await llenar()
    const c = (await prepararCopia(false, 'x'))!
    await new Promise((r) => setTimeout(r, 5))
    const nuevo = { ...deFuera, nota: 10, cambiado: 20 }
    const otro = { ...deFuera, id: id('c'), nombre: 'Balatro' }
    await ponerFuera([nuevo, otro])
    await guardarNota(disco.id, 'Más nuevo')
    await guardarCaratula({ id: disco.id, datos: bytes(7), origen: 'propia', fecha: 2 })
    await guardarTrucos({ id: disco.id, trucos: [], fecha: 9 })
    await importarCopia(c.fichero, undefined, true)
    expect((await listarFuera()).sort((a, b) => a.id.localeCompare(b.id))).toEqual([nuevo, otro])
    expect((await leerNota(disco.id))?.texto).toBe('Más nuevo')
    expect(texto((await leerCaratula(disco.id))?.datos)).toEqual([7])
    expect((await leerTrucos(disco.id))?.trucos).toEqual([])
    // El juego que ya está conserva su fichero
    expect((await leerJuego(disco.id))?.disco).toBeTruthy()
    expect((await leerJuego(disco.id))?.enNube).toBeUndefined()
  })

  it('se puede deshacer entera', async () => {
    await llenar()
    const c = (await prepararCopia(true, 'x'))!
    await borrarBase()
    const antes = { ...POR_DEFECTO, volumen: 0.6 }
    volverAjustes(antes)
    const viejo = { ...deFuera, nota: 1, cambiado: 2 }
    await ponerFuera([viejo])
    const r = await importarCopia(c.fichero, undefined, true)
    expect((await listarFuera())[0].nota).toBe(9)
    await r.deshacerEstadosYNotas()
    expect(await listarFuera()).toEqual([viejo])
    expect(await listarJuegos()).toEqual([])
    expect(await leerCaratula(disco.id)).toBeUndefined()
    expect(await leerTrucos(disco.id)).toBeUndefined()
    expect(await leerDiario(disco.id)).toBeUndefined()
    expect(leerAjustes()).toEqual(antes)
  })

  it('sin partidas pero con registro también hay copia, y la de un solo juego no lleva lo demás', async () => {
    expect(await prepararCopia(true, 'x')).toBeNull()
    await ponerFuera([deFuera])
    expect(await prepararCopia(true, 'x')).not.toBeNull()
    await llenar()
    const uno = (await prepararCopia(true, 'x', undefined, disco.id))!
    expect(uno.deFuera).toBeUndefined()
    expect(await mirarCopia(uno.fichero)).toBeNull()
  })
})

describe('lo que encontró la revisión', () => {
  it('un juego de varios discos que está en iCloud vuelve con sus hojas enteras', async () => {
    const hoja = new TextEncoder().encode('disco.chd\ndisco-n2.chd\n').buffer as ArrayBuffer
    const enNube = { fecha: 1, discos: 2, huella: 'h', forma: { disco: { principal: 'discos.m3u', ficheros: [], discos: 2 }, datos: [{ nombre: 'disco.chd', tam: 4 }], textos: [{ nombre: 'discos.m3u', datos: hoja }] } } as unknown as NonNullable<Juego['enNube']>
    const { disco: _d, ...sin } = disco
    await guardarJuego({ ...sin, enNube })
    const c = (await prepararCopia(true, 'x'))!
    await borrarBase()
    await importarCopia(c.fichero, undefined, true)
    const vuelto = (await leerJuego(disco.id))!.enNube!
    expect(vuelto.huella).toBe('h')
    expect(texto(vuelto.forma!.textos[0].datos)).toEqual(texto(hoja))
  })

  it('las fotos de las consolas también vuelven', async () => {
    await llenar()
    await guardarCaratula({ id: 'consola-gba', datos: bytes(4), origen: 'propia', fecha: 1 })
    const c = (await prepararCopia(true, 'x'))!
    await borrarBase()
    await importarCopia(c.fichero, undefined, true)
    expect(texto((await leerCaratula('consola-gba'))?.datos)).toEqual([4])
  })

  it('si falla al final, todo queda como estaba', async () => {
    await llenar()
    const c = (await prepararCopia(true, 'x'))!
    await borrarBase()
    const antes = { ...POR_DEFECTO, volumen: 0.6 }
    volverAjustes(antes)
    await guardarPartida({ id: disco.id, datos: bytes(5), fecha: 9 })
    await ponerFuera([{ ...deFuera, nota: 1, cambiado: 2 }])
    const original = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...a: Parameters<typeof original>) {
      if (this.name === 'diario') throw new DOMException('Sin espacio', 'QuotaExceededError')
      return original.apply(this, a)
    }
    try {
      await expect(importarCopia(c.fichero, undefined, true)).rejects.toThrow('Sin espacio')
    } finally {
      IDBObjectStore.prototype.put = original
    }
    expect(texto((await leerPartida(disco.id))?.datos)).toEqual([5])
    expect((await listarFuera())[0].nota).toBe(1)
    expect(await listarJuegos()).toEqual([])
    expect(await leerNota(disco.id)).toBeUndefined()
    expect(leerAjustes()).toEqual(antes)
  })

  it('una carátula puesta a mano mientras se busca otra se queda, y «Deshacer» no la quita', async () => {
    const { borrarCaratulaSiEs, guardarCaratulaSiFalta } = await import('./almacen')
    await guardarCaratula({ id: id('b'), datos: bytes(1), origen: 'propia', fecha: 5 })
    expect(await guardarCaratulaSiFalta({ id: id('b'), datos: bytes(2), origen: 'wikipedia', fecha: 6 })).toBe(false)
    await borrarCaratulaSiEs(id('b'), 6)
    expect(texto((await leerCaratula(id('b')))?.datos)).toEqual([1])
    await borrarCaratulaSiEs(id('b'), 5)
    expect(await leerCaratula(id('b'))).toBeUndefined()
  })
})

describe('la base de datos de la v0.191.0', () => {
  it('se abre con todo lo que tenía, y con sitio para los juegos de fuera', async () => {
    const almacenes = ['juegos', 'partidas', 'caratulas', 'notas', 'trucos', 'diario', 'critica']
    await new Promise<void>((resolver, rechazar) => {
      const p = indexedDB.open('puchiemulator', 7)
      p.onupgradeneeded = () => {
        const bd = p.result
        for (const a of almacenes) bd.createObjectStore(a, { keyPath: 'id' })
        bd.createObjectStore('roms')
        bd.createObjectStore('estados', { keyPath: 'clave' }).createIndex('id', 'id')
        bd.createObjectStore('sesiones', { keyPath: 'id', autoIncrement: true }).createIndex('juegoId', 'juegoId')
      }
      p.onerror = () => rechazar(p.error)
      p.onsuccess = () => {
        const tx = p.result.transaction(almacenes, 'readwrite')
        for (const a of almacenes) tx.objectStore(a).put({ id: id('a'), de: a })
        tx.oncomplete = () => {
          p.result.close()
          resolver()
        }
      }
    })
    expect(await listarFuera()).toEqual([])
    expect(await listarJuegos()).toEqual([{ id: id('a'), de: 'juegos' }])
    expect(await listarPartidas()).toEqual([{ id: id('a'), de: 'partidas' }])
    for (const f of [leerCaratula, leerNota, leerTrucos, leerDiario]) expect(await f(id('a'))).toBeTruthy()
  })
})

describe('sincronizar con otro aparato (v0.225.0)', () => {
  beforeEach(() => {
    const m = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) })
  })
  afterEach(() => void vi.unstubAllGlobals())

  it('lo que se quitó aquí no vuelve solo; lo cambiado después allí, y una copia elegida por el usuario, sí', async () => {
    await llenar()
    const f = (await prepararCopia(true, 'x'))!.fichero
    await quitarJuego(disco.id)
    await ponerFuera([], [deFuera.id])
    await guardarNota(disco.id, '')
    await importarCopia(f, undefined, true, undefined, true)
    expect(await leerJuego(disco.id)).toBeUndefined()
    expect(await listarFuera()).toEqual([])
    expect(await leerNota(disco.id)).toBeUndefined()

    await ponerFuera([{ ...deFuera, cambiado: Date.now() + 60_000 }])
    const g = (await prepararCopia(true, 'x'))!.fichero
    await ponerFuera([], [deFuera.id])
    await importarCopia(g, undefined, true, undefined, true)
    expect(await listarFuera()).toHaveLength(1)

    await importarCopia(f, undefined, true)
    expect((await leerJuego(disco.id))?.nombre).toBe('Disco')
    expect((await leerNota(disco.id))?.texto).toBe('Apunte')
  })
})

describe('quitar en un aparato y en el otro (v0.226.0)', () => {
  it('lo que se quita viaja con la biblioteca, el otro lo pregunta, y lo que se decide dejar no se pregunta otra vez', async () => {
    const m = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) })
    await llenar()
    await quitarJuego(disco.id)
    const f = (await prepararBiblioteca('x'))!.fichero
    // El otro aparato, que lo tiene
    m.clear()
    await guardarJuego(disco)
    const r = await importarCopia(f, undefined, true, undefined, true)
    expect(r).toBeTruthy()
    expect(quitadosAlli().map((q) => [q.tipo, q.id])).toEqual([['juego', disco.id]])
    // Nunca solo
    expect(await leerJuego(disco.id)).toBeTruthy()
    quitadosResueltos(quitadosAlli())
    await importarCopia(f, undefined, true, undefined, true)
    expect(quitadosAlli()).toEqual([])
    // Una copia elegida por el usuario no pregunta nada
    m.clear()
    await importarCopia(f, undefined, true)
    expect(quitadosAlli()).toEqual([])
    vi.unstubAllGlobals()
  })
})

describe('las listas del usuario (v0.229.0)', () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'] }))
  afterEach(() => void vi.useRealTimers())

  it('viajan con la biblioteca y con la copia, se suma lo de los dos lados y una copia se puede deshacer', async () => {
    vi.setSystemTime(1000)
    await guardarJuego(disco)
    const l = (await crearLista('Cortos', [disco.id]))!
    const copia = (await prepararCopia(false, 'x'))!.fichero
    const antes = (await prepararBiblioteca('x'))!
    vi.setSystemTime(2000)
    await cambiarEnLista(l.id, [id('b')], true)
    const despues = (await prepararBiblioteca('x'))!
    expect(despues.firma).not.toBe(antes.firma)

    // En otro aparato que ya tenía la misma lista con otro juego
    vi.setSystemTime(3000)
    await cambiarEnLista(l.id, [id('b')], false)
    await cambiarEnLista(l.id, [id('c')], true)
    await importarCopia(despues.fichero)
    expect(juegosDe(vivas(await listarListas())[0]).sort()).toEqual([disco.id, id('c')])

    // Borrada aquí: lo que llega del otro aparato no la devuelve, y una copia que se elige, sí (v0.230.0)
    await borrarLista(l.id)
    await importarCopia(copia, undefined, false, undefined, true)
    expect(vivas(await listarListas())).toEqual([])
    await importarCopia(copia)
    expect(vivas(await listarListas())).toMatchObject([{ nombre: 'Cortos', juegos: { [disco.id]: 1000 } }])
    // Y lo jugado en el otro aparato cuenta como la última vez
    await ponerUltimaVez([{ juegoId: disco.id, fin: 5000 }, { juegoId: disco.id, fin: 4000 }])
    expect((await listarJuegos())[0].ultimaVez).toBe(5000)
    await ponerUltimaVez([{ juegoId: disco.id, fin: 4500 }])
    expect((await listarJuegos())[0].ultimaVez).toBe(5000)

    await borrarBase()
    const r = await importarCopia(copia)
    expect(vivas(await listarListas())).toMatchObject([{ nombre: 'Cortos', juegos: { [disco.id]: 1000 } }])
    await r.deshacerEstadosYNotas()
    expect(await listarListas()).toEqual([])
  })
})
