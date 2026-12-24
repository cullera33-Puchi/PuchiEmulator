import 'fake-indexeddb/auto'
import { crc32 as crcDeNode } from 'node:zlib'
import { readFileSync } from 'node:fs'
import { unzipSync, zipSync } from 'fflate'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { _reiniciarConexion, guardarEstado, guardarPartida, leerJuego, leerRomGuardada, listarJuegos } from './almacen'
import { abrirZips, anadirFichero, huellaDe, quitarDescarga } from './biblioteca'
import { importarCopia } from './copias'
import { Crc32 } from './crc32'
import { anotarGuardado, comprobarCopias, ficheroParaNube, jugarSinCopiar, partidaParaArchivos, partidaSinCopiar, zipDeCartuchos } from './nube'
import { esPaqueteVita, finalDePaquete, indiceDePaquete } from './paqueteVita'
import { conPrestado, devolver, ficherosPrestados, prestar, romDeJuego, siguePrestado } from './prestados'
import { NOTA_ZIP, trozosDeZip, zipDePiezas } from './zipFichero'

const fichero = (nombre: string) => new Uint8Array(readFileSync(`tests/fixtures/${nombre}`)).buffer as ArrayBuffer
const elegido = (nombre: string, como = nombre) => new File([fichero(nombre)], como)
const bytes = (n: number, k = 7) => Uint8Array.from({ length: n }, (_, i) => (i * k + (i >> 8)) & 255)
const crc = (b: Uint8Array) => new Crc32().actualizar(b).resumen()

beforeEach(async () => {
  _reiniciarConexion()
  await new Promise<void>((resolver) => {
    const p = indexedDB.deleteDatabase('puchiemulator')
    p.onsuccess = p.onerror = p.onblocked = () => resolver()
  })
})

const nuevo = async (nombre = 'prueba.gba', como = {}) => {
  const r = await anadirFichero(nombre, fichero(nombre), como)
  if (r.tipo !== 'nuevo') throw new Error('no se añadió')
  return r.juego
}

describe('.zip hecho de piezas (v0.136.0)', () => {
  it('el CRC-32 es el de siempre, también a trozos y con largos que no son múltiplos de ocho', () => {
    for (const n of [0, 1, 7, 8, 9, 1000, 65_537]) {
      const b = bytes(n)
      expect(crc(b)).toBe(crcDeNode(b))
      expect(new Crc32().actualizar(b.subarray(0, n >> 1)).actualizar(b.subarray(n >> 1)).resumen()).toBe(crcDeNode(b))
    }
  })

  it('lo abre cualquier descompresor, y la app saca sus ficheros sin copiarlos', async () => {
    const a = bytes(5000)
    const b = bytes(300, 3)
    const z = zipDePiezas([{ nombre: 'Juego ñ.cue', datos: new Blob([a]), crc: crc(a) }, { nombre: 'Consola/Juego (Track 01).bin', datos: new Blob([b]), crc: crc(b) }], NOTA_ZIP)
    const fuera = unzipSync(new Uint8Array(await z.arrayBuffer()))
    expect(Object.keys(fuera)).toEqual(['Juego ñ.cue', 'Consola/Juego (Track 01).bin'])
    expect(fuera['Juego ñ.cue']).toEqual(a)
    const trozos = (await trozosDeZip(z))!
    expect(trozos.map((f) => f.name)).toEqual(['Juego ñ.cue', 'Juego (Track 01).bin'])
    expect(new Uint8Array(await trozos[1].arrayBuffer())).toEqual(b)
  })

  it('solo se abren los de la app o los de un disco sin comprimir; el resto se quedan como estaban', async () => {
    const rom = new Uint8Array(fichero('prueba.gba'))
    const ajeno = new File([zipSync({ 'prueba.gba': [rom, { level: 0 }] }) as Uint8Array<ArrayBuffer>], 'ajeno.zip')
    const disco = new File([zipSync({ 'juego.iso': [bytes(100), { level: 0 }] }) as Uint8Array<ArrayBuffer>], 'disco.zip')
    const comprimido = new File([zipSync({ 'juego.iso': bytes(5000) }) as Uint8Array<ArrayBuffer>], 'comprimido.zip')
    expect((await abrirZips([ajeno, disco, comprimido])).flat().map((f) => f.name)).toEqual(['juego.iso', 'ajeno.zip', 'comprimido.zip'])
  })
})

describe('la biblioteca en iCloud (v0.136.0)', () => {
  it('una copia comprobada deja quitar el juego; la de otro juego o una cortada, no', async () => {
    const j = await nuevo()
    await anotarGuardado(j.id)
    expect((await leerJuego(j.id))?.guardadoNube).toBeTruthy()
    expect(await quitarDescarga(j.id)).toBeNull()
    const cortada = new File([fichero('prueba.gba').slice(0, 1000)], 'prueba.gba')
    const mal = await comprobarCopias([elegido('prueba.gb'), cortada])
    expect(mal.bien).toHaveLength(0)
    expect(mal.mal).toHaveLength(2)
    expect((await leerJuego(j.id))?.copiaNube).toBeUndefined()
    const copia = (await ficheroParaNube(j))!
    expect(copia.name).toBe('prueba.gba')
    const bien = await comprobarCopias([copia])
    expect(bien).toMatchObject({ bien: [{ id: j.id, copiaNube: { fecha: expect.any(Number) } }], mal: [] })
    expect(bien.bien[0].guardadoNube).toBeUndefined()
    expect(await quitarDescarga(j.id)).toMatchObject({ bytes: j.tam })
    expect(await leerRomGuardada(j.id)).toBeUndefined()
  })

  it('los cartuchos van en un .zip con una carpeta por consola, y con ese mismo .zip se comprueban todos', async () => {
    const nombres = ['prueba.gba', 'prueba.gb', 'prueba.nes']
    for (const n of nombres) await nuevo(n)
    const z = (await zipDeCartuchos(await listarJuegos()))!
    expect(Object.keys(unzipSync(new Uint8Array(await z.arrayBuffer()))).sort()).toEqual(['PuchiEmulator/Game Boy Advance/prueba.gba', 'PuchiEmulator/Game Boy y Game Boy Color/prueba.gb', 'PuchiEmulator/NES/prueba.nes'])
    expect((await comprobarCopias([z])).bien).toHaveLength(3)
    for (const j of await listarJuegos()) expect(await quitarDescarga(j.id)).toBeTruthy()
    // Ya no queda ninguno que guardar
    expect(await zipDeCartuchos(await listarJuegos())).toBeNull()
  })

  it('se juega con el fichero elegido, sin guardar nada en la app', async () => {
    const j = await nuevo('prueba.gba', { sinDescargar: true })
    expect(await siguePrestado(j.id)).toBe(false)
    expect(await jugarSinCopiar(j, [elegido('prueba.gb')])).toMatchObject({ tipo: 'mal', motivo: expect.stringContaining('no es el de «prueba»') })
    expect(await romDeJuego(j.id)).toBeUndefined()
    expect(await jugarSinCopiar(j, [elegido('prueba.zip', 'Otro.zip')])).toEqual({ tipo: 'bien' })
    expect(await siguePrestado(j.id)).toBe(true)
    expect((await romDeJuego(j.id))?.byteLength).toBe(j.tam)
    expect(await leerRomGuardada(j.id)).toBeUndefined()
    expect((await leerJuego(j.id))?.enNube).toBeTruthy()
    devolver(j.id)
    expect(await romDeJuego(j.id)).toBeUndefined()
  })

  it('el disco prestado va en la ficha solo para abrirlo, y se olvida si el iPhone ya no da el fichero', async () => {
    const j = await nuevo('prueba.gba', { sinDescargar: true })
    const f = new File(['disco'], 'disco.iso')
    prestar(j.id, { disco: { carpeta: `nube-${j.id}`, principal: 'disco.iso', ficheros: ['disco.iso'] }, ficheros: [f] })
    expect(conPrestado(j).disco?.principal).toBe('disco.iso')
    expect(ficherosPrestados(j.id)).toEqual([f])
    // Uno que está en la app usa siempre su copia
    expect(conPrestado({ ...j, enNube: undefined }).disco).toBeUndefined()
    vi.spyOn(f, 'slice').mockImplementation(() => ({ arrayBuffer: () => Promise.reject(new DOMException('', 'NotReadableError')) }) as unknown as Blob)
    expect(await siguePrestado(j.id)).toBe(false)
    expect(conPrestado(j).disco).toBeUndefined()
  })

  it('la huella cambia con el tamaño, con un trozo y con el orden de los ficheros', async () => {
    const a = bytes(9_000_000)
    const h = await huellaDe([new Blob([a])])
    expect(await huellaDe([new Blob([a])])).toBe(h)
    expect(await huellaDe([new Blob([a.subarray(1)])])).not.toBe(h)
    const b = a.slice()
    b[b.length - 1] ^= 1
    expect(await huellaDe([new Blob([b])])).not.toBe(h)
    const [x, y] = [new Blob([bytes(10)]), new Blob([bytes(10, 3)])]
    expect(await huellaDe([x, y])).not.toBe(await huellaDe([y, x]))
  })

  it('la partida de un juego va en su propio fichero, y solo se ofrece si hay algo nuevo', async () => {
    const j = await nuevo()
    expect(await partidaSinCopiar(j.id)).toBe(false)
    expect(await partidaParaArchivos(j, '0.0.0')).toBeNull()
    await guardarPartida({ id: j.id, datos: new Uint8Array([1, 2, 3]).buffer, fecha: 50 })
    await guardarEstado({ id: j.id, ranura: 'auto', datos: new Uint8Array([4]).buffer, fecha: 60 })
    expect(await partidaSinCopiar(j.id)).toBe(true)
    const { fichero: f, sinRanuras } = (await partidaParaArchivos({ ...j, nombre: 'Uno: dos/tres' }, '0.0.0'))!
    expect(sinRanuras).toBe(false)
    expect(f.name).toBe('Uno- dos-tres.puchicopia')
    expect(await importarCopia(f)).toMatchObject({ partidas: 1, estados: 1 })
  })
})

describe('juego de PS Vita como lo guarda la app (v0.136.0)', () => {
  it('se reconoce por su final y se abre por trozos', async () => {
    const datos = bytes(100)
    const f = new File([datos, finalDePaquete([{ ruta: 'eboot.bin', desde: 0, tam: 60 }, { ruta: 'sce_sys/param.sfo', desde: 60, tam: 40 }]) as Uint8Array<ArrayBuffer>], 'Juego.vita')
    expect(await esPaqueteVita(f)).toBe(true)
    expect(await esPaqueteVita(new File([datos], 'Juego.vita'))).toBe(false)
    expect((await indiceDePaquete(f)).map((e) => e.ruta)).toEqual(['eboot.bin', 'sce_sys/param.sfo'])
  })
})
