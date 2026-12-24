import 'fake-indexeddb/auto'
import { crc32 as crcDeNode } from 'node:zlib'
import { readFileSync } from 'node:fs'
import { unzipSync, zipSync } from 'fflate'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { _reiniciarConexion, leerJuego, leerRomGuardada, listarJuegos, type Juego } from './almacen'
import { abrirZips, anadirFichero, descargarJuego, huellaDe, quitarDescarga, type ComoAnadir } from './biblioteca'
import { Crc32 } from './crc32'
import { anotarGuardado, comprobarCopias, enviosDe, ficheroDeEnvio, ficheroParaNube, jugarSinCopiar } from './nube'
import { esPaqueteVita, finalDePaquete, indiceDePaquete } from './paqueteVita'
import { conPrestado, devolver, ficherosPrestados, prestar, romDeJuego, siguePrestado } from './prestados'
import { NOTA_ZIP, trozosDeZip, zipDePiezas } from './zipFichero'

const fichero = (nombre: string) => new Uint8Array(readFileSync(`tests/fixtures/${nombre}`)).buffer as ArrayBuffer
const bytesDe = (nombre: string) => new Uint8Array(fichero(nombre))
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

  it('los cartuchos van en un .zip por consola, y con esos .zip se comprueban todos a la vez (v0.137.0)', async () => {
    for (const n of ['prueba.gba', 'prueba.gb', 'prueba.nes']) await nuevo(n)
    const otra = bytesDe('prueba.gba')
    otra[otra.length - 1] ^= 1
    await anadirFichero('Otra versión.gba', otra.buffer as ArrayBuffer)
    const envios = enviosDe(await listarJuegos())
    // Uno solo de una consola va suelto
    expect(envios.map((e) => [e.zip, e.juegos.length])).toEqual([[undefined, 1], ['gba', 2], [undefined, 1]])
    const ficheros = (await Promise.all(envios.map((e) => ficheroDeEnvio(e)))) as File[]
    const zip = ficheros.find((f) => f.name.endsWith('.zip'))!
    // Con la fecha y la hora: el de otro día no se guarda encima
    expect(zip.name).toMatch(/^Game Boy Advance, 2 juegos, \d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d\.zip$/)
    expect(Object.keys(unzipSync(new Uint8Array(await zip.arrayBuffer()))).sort()).toEqual(['Game Boy Advance/Otra versión.gba', 'Game Boy Advance/prueba.gba'])
    expect((await comprobarCopias(ficheros)).bien).toHaveLength(4)
    for (const j of await listarJuegos()) expect(await quitarDescarga(j.id)).toBeTruthy()
    // Ya no queda ninguno que guardar
    expect(enviosDe(await listarJuegos())).toEqual([])
    // Con el .zip de la consola entera se juega a cualquiera de los suyos, y se vuelve a tener en la app
    for (const j of (await listarJuegos()).filter((x) => x.sistema === 'gba')) {
      expect(await jugarSinCopiar(j, [zip])).toEqual({ tipo: 'bien' })
      expect((await romDeJuego(j.id))?.byteLength).toBe(j.tam)
      devolver(j.id)
      expect(await descargarJuego(j, [zip])).toMatchObject({ tipo: 'bien', juego: { id: j.id } })
    }
    const nes = (await listarJuegos()).find((x) => x.sistema === 'nes')!
    expect(await jugarSinCopiar(nes, [zip])).toMatchObject({ tipo: 'mal' })
  })

  it('los de disco y los cartuchos grandes van sueltos, primero los pequeños, y un .zip cabe en la hoja de compartir', () => {
    const j = (id: string, sistema: string, mb: number, mas: object = {}) => ({ id, nombre: id, sistema, tam: mb * 1048576, nombreFichero: `${id}.x`, ...mas }) as unknown as Juego
    const disco = { disco: { carpeta: 'c', principal: 'p', ficheros: ['p'] } }
    const ds = Array.from({ length: 12 }, (_, i) => j(`ds${i}`, 'nds', 60))
    const envios = enviosDe([j('gt', 'ps2', 3000, disco), j('grande', 'nds', 256), j('xeno', 'psx', 700, disco), ...ds, j('nube', 'gba', 8, { enNube: {} })])
    expect(envios.map((e) => [e.zip, e.juegos.length, e.juegos[0].id, e.parte])).toEqual([
      ['nds', 3, 'ds0', [1, 4]],
      ['nds', 3, 'ds3', [2, 4]],
      ['nds', 3, 'ds6', [3, 4]],
      ['nds', 3, 'ds9', [4, 4]],
      [undefined, 1, 'grande', undefined],
      [undefined, 1, 'xeno', undefined],
      [undefined, 1, 'gt', undefined],
    ])
  })

  it('dos juegos con el mismo nombre no se guardan uno encima del otro', async () => {
    const a = await nuevo('prueba.gba')
    const otra = bytesDe('prueba.gba')
    otra[otra.length - 1] ^= 1
    const r = await anadirFichero('prueba.gba', otra.buffer as ArrayBuffer)
    const nombres = await Promise.all((await listarJuegos()).map(async (j) => (await ficheroParaNube(j))!.name))
    expect(r.tipo).toBe('nuevo')
    expect(new Set(nombres).size).toBe(2)
    expect(nombres).toContain(`prueba [${a.id.slice(0, 4)}].gba`)
  })

  /** Variantes del mismo cartucho: otros juegos para la app */
  const variante = async (nombre: string, n: number, como?: ComoAnadir) => {
    const b = bytesDe('prueba.gba')
    b[b.length - 1] ^= n
    return anadirFichero(nombre, b.buffer as ArrayBuffer, como)
  }

  it('con el .zip de una consola vuelven solo los juegos pedidos, y se sabe en qué fichero está cada uno (v0.137.0)', async () => {
    for (let i = 1; i <= 4; i++) await variante(`J${i}.gba`, i)
    const juegos = await listarJuegos()
    const zip = (await ficheroDeEnvio(enviosDe(juegos)[0]))!
    await comprobarCopias([zip])
    for (const j of juegos) expect((await quitarDescarga(j.id))!.juego.copiaNube?.fichero).toBe(zip.name)
    const estos = new Set([juegos[2].id])
    const tipos: string[] = []
    for (const f of (await abrirZips([zip]))[0]) tipos.push((await anadirFichero(f.name, await f.arrayBuffer(), { estos })).tipo)
    expect(tipos.sort()).toEqual(['descargado', 'otro', 'otro', 'otro'])
    expect((await listarJuegos()).filter((j) => !j.enNube).map((j) => j.id)).toEqual([juegos[2].id])
  })

  it('un fichero que no se deja leer no para la comprobación de los demás (v0.137.0)', async () => {
    for (let i = 1; i <= 3; i++) await variante(`J${i}.gba`, i)
    const copias = (await Promise.all((await listarJuegos()).map((j) => ficheroParaNube(j)))) as File[]
    const falla = () => Promise.reject(new DOMException('no', 'NotReadableError'))
    // Uno falla desde el principio, y otro a mitad
    const mala = new File([new Uint8Array(100)], 'sin bajar.gba')
    mala.slice = () => Object.assign(new Blob(), { arrayBuffer: falla })
    const mala2 = new File([new Uint8Array(100)], 'a medias.gba')
    mala2.arrayBuffer = falla
    const r = await comprobarCopias([copias[0], mala, copias[1], mala2, copias[2]])
    expect(r.bien).toHaveLength(3)
    expect(r.mal.map((x) => x.nombre).sort()).toEqual(['a medias.gba', 'sin bajar.gba'])
    expect(r.mal[0].motivo).toContain('no se ha podido leer')
  })

  it('el mismo nombre en dos consolas tampoco se guarda encima (v0.137.0)', async () => {
    await nuevo('prueba.gba')
    const gb = await nuevo('prueba.gb')
    const nombres = await Promise.all((await listarJuegos()).map(async (j) => (await ficheroParaNube(j))!.name))
    expect(nombres.every((n) => /^prueba \[[0-9a-f]{4}\]\.gba?$/.test(n))).toBe(true)
    expect(gb.sistema).not.toBe('gba')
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
