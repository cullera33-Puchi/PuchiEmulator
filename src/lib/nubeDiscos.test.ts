import 'fake-indexeddb/auto'
import { carpetasDeDiscos, enCarpeta, raiz } from '../../tests/opfs'
import { beforeEach, describe, expect, it } from 'vitest'
import { _reiniciarConexion, leerJuego, modificarJuego, type Juego } from './almacen'
import { abrirZips, anadirDisco, buscarDiscosSueltos, conNumerosGc, descargarJuego, juegosJugados, juntarDiscosSueltos, quitarDescarga, type ComoAnadir } from './biblioteca'
import { agruparDiscos, listaDeDiscos } from './discos'
import { comprobarCopias, ficheroParaNube, jugarSinCopiar } from './nube'
import { anotarDiscoPrestado, conPrestado, ficherosPrestados } from './prestados'

/** Una pista de datos de PlayStation, distinta con cada semilla */
const pista = (semilla: number, sectores = 20) => {
  const b = new Uint8Array(2352 * sectores)
  for (let s = 0; s < sectores; s++) {
    const o = s * 2352
    b.fill(255, o + 1, o + 11)
    b.set([2, s, 2], o + 13)
    for (let i = 100; i < 2352; i++) b[o + i] = (i * semilla + s) & 255
  }
  b.set(new TextEncoder().encode('\x01CD001\x01\0PLAYSTATION                     '), 16 * 2352 + 24)
  return b
}
const saturn = (semilla: number) => {
  const b = pista(semilla)
  b.set(new TextEncoder().encode('SEGA SEGASATURN '), 24)
  return b
}
const F = (b: BlobPart, n: string) => new File([b], n)
const hoja = (bin: string, musica = false) =>
  `FILE "${bin}" BINARY\r\n  TRACK 01 MODE2/2352\r\n    INDEX 01 00:00:00\r\n${musica ? '  TRACK 02 AUDIO\r\n    INDEX 01 00:00:10\r\n' : ''}`
const disco = (nombre: string, semilla: number, musica = false) => [F(hoja(`${nombre}.bin`, musica), `${nombre}.cue`), F(pista(semilla), `${nombre}.bin`)]
const sbi = (nombre: string, n = 1) => F(new Uint8Array([83, 66, 73, 0, n]), `${nombre}.sbi`)

const anadir = async (ficheros: File[], como?: ComoAnadir) => {
  const { discos } = await agruparDiscos(ficheros, 'psx')
  const r = []
  for (const g of discos) r.push(await anadirDisco(g, undefined, undefined, como))
  return r
}
const alta = async (ficheros: File[], como?: ComoAnadir): Promise<Juego> => {
  const [r] = await anadir(ficheros, como)
  if (r.tipo !== 'nuevo') throw new Error(r.tipo)
  return r.juego
}
const ficha = async (j: Juego) => (await leerJuego(j.id))!
const textoDe = async (j: Juego, nombre: string) => {
  const c = await (await raiz.getDirectoryHandle('discos')).getDirectoryHandle(j.disco!.carpeta)
  return (await (await c.getFileHandle(nombre)).getFile()).text()
}
/** Comprueba la copia y quita el juego de la app */
const aLaNube = async (j: Juego, copia: File[]) => {
  expect((await comprobarCopias(copia)).mal).toEqual([])
  expect(await quitarDescarga(j.id)).toBeTruthy()
  expect(enCarpeta(j.disco!.carpeta)).toBeUndefined()
  return ficha(j)
}

beforeEach(async () => {
  raiz.hijos.clear()
  _reiniciarConexion()
  await new Promise<void>((resolver) => {
    const p = indexedDB.deleteDatabase('puchiemulator')
    p.onsuccess = p.onerror = p.onblocked = () => resolver()
  })
})

describe('juegos de disco en iCloud (v0.136.0)', () => {
  it('la copia de la app en un .zip deja quitarlo, jugarlo y traerlo, con el disco como estaba', async () => {
    const j = await alta(disco('Xeno', 3, true))
    const antes = { ...j.disco!, carpeta: '' }
    const cue = await textoDe(j, j.disco!.principal)
    const copia = (await ficheroParaNube(j))!
    expect(copia.name).toBe('Xeno.zip')
    const n = await aLaNube(j, [copia])
    expect(await jugarSinCopiar(n, [copia])).toEqual({ tipo: 'bien' })
    expect({ ...conPrestado(n).disco!, carpeta: '' }).toEqual(antes)
    expect(carpetasDeDiscos()).toEqual([])
    expect(await descargarJuego(n, [copia])).toMatchObject({ tipo: 'bien' })
    const vuelto = await ficha(j)
    expect({ ...vuelto.disco!, carpeta: '' }).toEqual(antes)
    expect(await textoDe(vuelto, antes.principal)).toBe(cue)
    // Ya en la app, el fichero de Archivos no hace falta
    expect(ficherosPrestados(j.id)).toBeUndefined()
  })

  it('los .sbi añadidos aparte vuelven también con «+», que no sabe qué juego es', async () => {
    const d = disco('FF9', 5)
    const j = await alta([...d, sbi('FF9')])
    expect(j.disco!.ficheros.some((f) => f.endsWith('.sbi'))).toBe(true)
    await aLaNube(j, d)
    expect(await anadir(d)).toMatchObject([{ tipo: 'descargado' }])
    const vuelto = await ficha(j)
    expect(vuelto.disco!.ficheros).toEqual(j.disco!.ficheros)
    expect(enCarpeta(vuelto.disco!.carpeta)).toEqual([...j.disco!.ficheros].sort())
  })

  it('sin la hoja de un disco con música, la copia no vale; y para jugar basta el .bin', async () => {
    const d = disco('Musica', 7, true)
    const j = await alta(d)
    expect((await comprobarCopias([d[1]])).mal[0].motivo).toContain('falta su .cue')
    expect(await quitarDescarga(j.id)).toBeNull()
    const n = await aLaNube(j, d)
    expect(await jugarSinCopiar(n, [d[1]])).toEqual({ tipo: 'bien' })
    const cue = ficherosPrestados(j.id)!.find((f) => f.name.endsWith('.cue'))!
    expect(await cue.text()).toContain('TRACK 02 AUDIO')
    expect(await descargarJuego(n, [d[1]])).toMatchObject({ tipo: 'bien' })
    const vuelto = await ficha(j)
    expect(await textoDe(vuelto, vuelto.disco!.principal)).toContain('TRACK 02 AUDIO')
  })

  it('con discos añadidos otro día vuelven los nombres que llevan los estados, su .sbi y el disco puesto', async () => {
    const d1 = disco('FF7 (Disc 1)', 11)
    const d2 = disco('FF7 (Disc 2)', 13)
    const j = await alta(d1)
    expect(await anadir([...d2, sbi('FF7 (Disc 2)', 2)])).toMatchObject([{ tipo: 'juntado' }])
    let ahora = await ficha(j)
    const lista = listaDeDiscos(ahora.disco!)
    expect(lista).toContain('disco-n2.cue')
    await modificarJuego(j.id, (x) => ({ ...x, disco: { ...x.disco!, actual: 1 } }))
    ahora = await ficha(j)
    // Con uno solo de los dos no se puede quitar
    expect((await comprobarCopias(d1)).mal[0].motivo).toContain('faltan discos')
    const n = await aLaNube(ahora, [...d1, ...d2])
    expect(await jugarSinCopiar(n, d1)).toMatchObject({ tipo: 'mal', motivo: expect.stringContaining('Faltan discos') })
    expect(await jugarSinCopiar(n, [...d2, ...d1])).toEqual({ tipo: 'bien' })
    expect(conPrestado(n).disco).toMatchObject({ actual: 1, lista })
    expect(ficherosPrestados(j.id)!.map((f) => f.name)).toContain('disco-n2.sbi')
    // El disco que se deja puesto se recuerda aunque se cierre la app
    await anotarDiscoPrestado(j.id, 0)
    expect((await ficha(j)).enNube!.forma!.disco.actual).toBe(0)
    expect(await descargarJuego(await ficha(j), [...d1, ...d2])).toMatchObject({ tipo: 'bien' })
    expect(await ficha(j)).toMatchObject({ disco: { actual: 0, lista, ficheros: ahora.disco!.ficheros } })
    // Con menos discos vuelve con los que hay, y entonces ya no se puede quitar: en Archivos falta uno
    await aLaNube(await ficha(j), [...d1, ...d2])
    expect(await descargarJuego(await ficha(j), d2)).toMatchObject({ tipo: 'mal' })
    expect(await descargarJuego(await ficha(j), d1)).toMatchObject({ tipo: 'bien', faltan: [2] })
    expect(await quitarDescarga(j.id)).toBeNull()
  })

  it('el mismo juego de dos consolas, en dos .zip a la vez, no mezcla sus hojas', async () => {
    const psx = await alta(disco('Resident', 17, true))
    const deSaturn = [F(hoja('Resident.bin'), 'Resident.cue'), F(saturn(19), 'Resident.bin')]
    const sat = await alta(deSaturn)
    expect([psx.sistema, sat.sistema]).toEqual(['psx', 'saturn'])
    const copias = [(await ficheroParaNube(psx))!, (await ficheroParaNube(sat))!]
    expect(await abrirZips(copias)).toHaveLength(2)
    const r = await comprobarCopias(copias)
    expect(r.mal).toEqual([])
    expect(r.bien.map((j) => j.id).sort()).toEqual([psx.id, sat.id].sort())
  })

  it('uno añadido sin descargar guarda su hoja, y si falta el fichero de la app no se quita', async () => {
    const d = disco('Nuevo', 23, true)
    const j = await alta(d, { sinDescargar: true })
    expect(await jugarSinCopiar(await ficha(j), [d[1]])).toEqual({ tipo: 'bien' })
    expect(await ficherosPrestados(j.id)!.find((f) => f.name.endsWith('.cue'))!.text()).toContain('TRACK 02 AUDIO')
    const otro = await alta(disco('Otro', 29))
    await comprobarCopias(disco('Otro', 29))
    await (await (await raiz.getDirectoryHandle('discos')).getDirectoryHandle(otro.disco!.carpeta)).removeEntry(otro.disco!.principal)
    await expect(quitarDescarga(otro.id)).rejects.toThrow()
    expect((await ficha(otro)).enNube).toBeUndefined()
  })
})

describe('GameCube, juegos de dos discos (v0.175.0)', () => {
  const gc = (numero: number, semilla = 7, codigo = 'GXXP01') => {
    const b = new Uint8Array(4096).map((_, i) => (i * semilla + numero) & 255)
    b.set(new TextEncoder().encode(codigo), 0)
    b[6] = numero - 1
    b.fill(0, 7, 0x80)
    new DataView(b.buffer).setUint32(0x1c, 0xc2339f3d)
    b.set(new TextEncoder().encode('JUEGO DE DOS'), 0x20)
    return b
  }
  const anadirGc = async (ficheros: File[]) => {
    const r = []
    for (const g of (await agruparDiscos(ficheros)).discos) r.push(await anadirDisco(g))
    return r
  }

  it('juntos, uno solo; otro día, el segundo se junta con el primero; y repetidos no se copian', async () => {
    const [r] = await anadirGc([F(gc(1), 'uno.iso'), F(gc(2), 'dos.iso')])
    expect(r).toMatchObject({ tipo: 'nuevo', juego: { nombre: 'uno', serie: 'GXXP01', disco: { principal: 'discos.m3u', discos: 2, numeros: [1, 2], base: 'gc:GXXP01' } } })
    expect((await anadirGc([F(gc(1), 'uno.iso'), F(gc(2), 'dos.iso')])).map((x) => x.tipo)).toEqual(['repetido'])
    expect((await anadirGc([F(gc(2), 'dos.iso')])).map((x) => x.tipo)).toEqual(['repetido'])
    // Otro juego, un disco cada día
    const [a] = await anadirGc([F(gc(1, 5, 'GYYP01'), 'Otro (Disc 1).iso')])
    const [b] = await anadirGc([F(gc(2, 5, 'GYYP01'), 'cualquiera.iso')])
    expect(a.tipo).toBe('nuevo')
    expect(b).toMatchObject({ tipo: 'juntado', anadidos: [2], juego: { id: (a as { juego: Juego }).juego.id, nombre: 'Otro', disco: { principal: 'discos.m3u', lista: ['disco.iso', 'disco-n2.iso'], actual: 0 } } })
    // Y al revés: primero el segundo
    const [c] = await anadirGc([F(gc(2, 3, 'GZZP01'), 'Tercero.iso')])
    expect(c).toMatchObject({ tipo: 'nuevo', faltan: [1] })
    const [d] = await anadirGc([F(gc(1, 3, 'GZZP01'), 'x.iso')])
    expect(d).toMatchObject({ tipo: 'juntado', anadidos: [1], juego: { disco: { lista: ['disco-n1.iso', 'disco.iso'], actual: 1 } } })
  })

  it('otra versión del mismo disco va aparte', async () => {
    const r = [...(await anadirGc([F(gc(1), 'Original.iso')])), ...(await anadirGc([F(gc(1, 9), 'Modificado.iso')]))]
    expect(r.map((x) => x.tipo)).toEqual(['nuevo', 'nuevo'])
  })

  it('los que ya estaban por separado se juntan desde la biblioteca, sin número en la ficha ni en el nombre', async () => {
    const suelto = async (n: number, nombre: string) => {
      // Como los añadía la app hasta la v0.174.0: cada disco, un juego
      const [g] = (await agruparDiscos([F(gc(n), nombre)])).discos
      const [x] = [await anadirDisco({ ...g, serie: undefined, numeros: [], base: null, partes: [] })]
      const j = (x as { juego: Juego }).juego
      return (await modificarJuego(j.id, (y) => ({ ...y, serie: 'GXXP01' })))!
    }
    const uno = await suelto(1, 'Juego.iso')
    const dos = await suelto(2, 'Juego 2.iso')
    const lista = await conNumerosGc([uno, dos])
    const [grupo] = buscarDiscosSueltos(lista, await juegosJugados(lista))
    expect([grupo.destino.id, grupo.sueltos.map((j) => j.id)]).toEqual([uno.id, [dos.id]])
    expect(await juntarDiscosSueltos(grupo)).toBe(1)
    expect(await leerJuego(dos.id)).toBeUndefined()
    const j = await ficha(uno)
    expect(j.disco).toMatchObject({ principal: 'discos.m3u', lista: ['disco.iso', 'disco-n2.iso'], numeros: [1, 2] })
    expect(await textoDe(j, 'discos.m3u')).toBe('disco.iso\ndisco-n2.iso\n')
  })

  it('a iCloud y de vuelta, con sus dos discos', async () => {
    const [r] = await anadirGc([F(gc(1), 'Juego (Disc 1).iso'), F(gc(2), 'Juego (Disc 2).iso')])
    const j = (r as { juego: Juego }).juego
    const zip = (await ficheroParaNube(j))!
    const copia = (await abrirZips([zip])).flat()
    expect(copia.map((f) => f.name)).toEqual(['Juego (Disc 1).iso', 'Juego (Disc 2).iso'])
    const fuera = await aLaNube(j, [zip])
    expect(await descargarJuego(fuera, [zip])).toMatchObject({ tipo: 'bien' })
    expect((await ficha(j)).disco).toMatchObject({ principal: 'discos.m3u', discos: 2 })
  })
})
