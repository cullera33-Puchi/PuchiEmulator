import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  _reiniciarConexion,
  guardarCaratula,
  guardarJuego,
  guardarNota,
  guardarPartida,
  guardarTrucos,
  leerCaratula,
  leerDiario,
  leerJuego,
  leerNota,
  leerPartida,
  leerTrucos,
  listarFuera,
  listarJuegos,
  listarPartidas,
  ponerFuera,
  type Juego,
  type JuegoFuera,
} from './almacen'
import { cambiarAjustes, leerAjustes, POR_DEFECTO, volverAjustes } from './ajustes'
import { importarCopia, mirarCopia, prepararCopia } from './copias'
import { cambiarEstado } from './diario'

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
const deFuera: JuegoFuera = { id: id('b'), nombre: 'Hades', plataforma: 'PC', estado: 'terminado', fecha: 5, precision: 'ano', nota: 9, horas: 60, anadido: 1, cambiado: 10 }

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
