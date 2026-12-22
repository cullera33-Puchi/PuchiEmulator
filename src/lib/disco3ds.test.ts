import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { nombreDeJuego3ds, reconocer3ds, tituloDeFicha, type Juego3ds } from './disco3ds'
import { agruparDiscos, ficherosDeGrupo } from './discos'

const fixture = (n: string) => new Uint8Array(readFileSync(new URL(`../../tests/fixtures/${n}`, import.meta.url)))
const fichero = (nombre: string, datos: Uint8Array | string) => new File([datos as BlobPart], nombre)
const pista = (n: string) => fichero(n, fixture(n))
const bytes = async (f: File) => new Uint8Array(await f.arrayBuffer())
/** Dónde empieza el programa (NCCH) de un cartucho */
const programaDe = (b: Uint8Array) => new DataView(b.buffer).getUint32(0x120, true) * 0x200

/** Una ficha (SMDH) con el nombre en los idiomas que se digan */
function ficha(nombres: Record<number, string>): Uint8Array {
  const b = new Uint8Array(0x2040)
  b.set([0x53, 0x4d, 0x44, 0x48])
  for (const [idioma, t] of Object.entries(nombres)) [...t].forEach((c, i) => new DataView(b.buffer).setUint16(8 + Number(idioma) * 0x200 + i * 2, c.charCodeAt(0), true))
  return b
}

describe('juegos de Nintendo 3DS (v0.89.0)', () => {
  it('un cartucho, un programa suelto y un paquete: el nombre y el código, y del paquete, solo el programa', async () => {
    const cartucho = (await reconocer3ds(pista('prueba-3ds.3ds'))) as Juego3ds
    expect(cartucho).toMatchObject({ formato: 'cci', serie: 'CTR-P-PUCH', titulo: expect.any(String) })
    expect(cartucho.datos.size).toBe(fixture('prueba-3ds.3ds').length)
    const programa = (await reconocer3ds(pista('prueba-3ds.cxi'))) as Juego3ds
    expect(programa).toMatchObject({ formato: 'cxi', serie: 'CTR-P-PUCH', titulo: cartucho.titulo })
    // El .cia lleva dentro el mismo .cxi, byte a byte: es lo que se guarda
    const paquete = (await reconocer3ds(pista('prueba-3ds.cia'))) as Juego3ds
    expect(paquete).toMatchObject({ formato: 'cxi', serie: 'CTR-P-PUCH', titulo: cartucho.titulo })
    expect(await bytes(paquete.datos)).toEqual(fixture('prueba-3ds.cxi'))
    expect(paquete.new3ds).toBeUndefined()
  })

  it('una copia cortada se rechaza y lo dice; una recortada, sin el relleno del final, vale (v0.94.1)', async () => {
    const motivo = { motivo: expect.stringContaining('incompleto') }
    const cia = fixture('prueba-3ds.cia')
    expect(await reconocer3ds(fichero('corto.cia', cia.subarray(0, cia.length - 4096)))).toEqual(motivo)
    const cartucho = fixture('prueba-3ds.3ds')
    const v = new DataView(cartucho.buffer)
    const fin = (v.getUint32(0x120, true) + v.getUint32(0x124, true)) * 0x200
    expect(await reconocer3ds(fichero('corto.3ds', cartucho.subarray(0, fin - 1)))).toEqual(motivo)
    expect(await reconocer3ds(fichero('recortado.3ds', cartucho.subarray(0, fin)))).toMatchObject({ formato: 'cci' })
  })

  it('un juego cifrado se rechaza con su motivo; uno descifrado sin la marca se arregla', async () => {
    const b = fixture('prueba-3ds.3ds')
    const p = programaDe(b)
    // Sin la marca de «sin cifrar» y con el contenido legible: se pone, que Azahar la mira
    const sinMarca = b.slice()
    sinMarca[p + 0x18f] &= ~4
    const arreglado = (await reconocer3ds(fichero('juego.3ds', sinMarca))) as Juego3ds
    expect(await bytes(arreglado.datos)).toEqual(b)
    // Sin la marca y con el contenido revuelto: cifrado
    const cifrado = sinMarca.slice()
    for (let i = p + 0x200; i < cifrado.length; i++) cifrado[i] = (i * 73) & 0xff
    expect(await reconocer3ds(fichero('juego.3ds', cifrado))).toEqual({ motivo: expect.stringContaining('cifrado') })
    // Ni siquiera se lee la cabecera del programa
    const todo = b.slice()
    todo.fill(0xa5, p)
    expect(await reconocer3ds(fichero('juego.3ds', todo))).toEqual({ motivo: expect.stringContaining('cifrado') })
  })

  it('las actualizaciones, los contenidos y los paquetes cifrados o comprimidos dicen por qué no', async () => {
    const b = fixture('prueba-3ds.cia')
    const v = new DataView(b.buffer)
    const alinear = (n: number) => Math.ceil(n / 64) * 64
    const tmd = alinear(0x2020) + alinear(v.getUint32(8, true)) + alinear(v.getUint32(12, true))
    const clase = tmd + 0x140 + 0x4c
    expect(v.getUint32(clase)).toBe(0x00040000)
    const con = (en: number, valor: number) => {
      const c = b.slice()
      new DataView(c.buffer).setUint32(en, valor)
      return fichero('paquete.cia', c)
    }
    expect(await reconocer3ds(con(clase, 0x0004000e))).toEqual({ motivo: expect.stringContaining('actualización') })
    expect(await reconocer3ds(con(clase, 0x0004008c))).toEqual({ motivo: expect.stringContaining('contenido adicional') })
    const cifrado = b.slice()
    cifrado[tmd + 0x140 + 0xc4 + 64 * 0x24 + 7] |= 1
    // Con la marca puesta y el contenido legible, está descifrado (v0.90.0); con el contenido revuelto, no
    expect(await reconocer3ds(fichero('paquete.cia', cifrado))).toMatchObject({ formato: 'cxi' })
    const dentro = tmd + alinear(v.getUint32(16, true))
    for (let i = dentro; i < cifrado.length; i++) cifrado[i] = (i * 73) & 0xff
    expect(await reconocer3ds(fichero('paquete.cia', cifrado))).toEqual({ motivo: expect.stringMatching(/cifrado.*GodMode9/) })
    expect(await reconocer3ds(fichero('paquete.zcia', 'Z3DSCIA\0' + '\0'.repeat(100)))).toEqual({ motivo: expect.stringContaining('zcia') })
    expect(await reconocer3ds(fichero('juego.zcci', 'Z3DSNCSD' + '\0'.repeat(100)))).toMatchObject({ formato: 'zcci' })
    expect(await reconocer3ds(fichero('programa.3dsx', '3DSX' + '\0'.repeat(100)))).toMatchObject({ formato: '3dsx' })
    for (const n of ['prueba.nds', 'prueba-psp.iso', 'prueba.gba']) expect(await reconocer3ds(pista(n)), n).toBeNull()
  })

  it('los juegos hechos solo para la New 3DS se reconocen por el código o por su ficha', async () => {
    const b = fixture('prueba-3ds.cxi')
    const ktr = b.slice()
    ktr.set(new TextEncoder().encode('KTR'), 0x150)
    expect(await reconocer3ds(fichero('juego.cxi', ktr))).toMatchObject({ new3ds: true, serie: 'KTR-P-PUCH' })
    const conFicha = b.slice()
    const desde = Buffer.from(conFicha).indexOf('SMDH')
    new DataView(conFicha.buffer).setUint32(desde + 0x2028, 0x1001, true)
    expect(await reconocer3ds(fichero('juego.cxi', conFicha))).toMatchObject({ new3ds: true, serie: 'CTR-P-PUCH' })
  })

  it('el nombre: el del fichero o, si no dice nada, el de la ficha en español o en inglés', () => {
    expect(tituloDeFicha(ficha({ 0: '日本', 1: 'My game', 5: 'Mi  juego' }))).toBe('Mi juego')
    expect(tituloDeFicha(ficha({ 0: '日本', 1: 'My game' }))).toBe('My game')
    expect(tituloDeFicha(new Uint8Array(0x2040))).toBeUndefined()
    expect(nombreDeJuego3ds({ nombreFichero: 'Mi juego (Europe).3ds', titulo: 'Otro' })).toBe('Mi juego (Europe)')
    expect(nombreDeJuego3ds({ nombreFichero: '000400000FF3DE00.cia', titulo: 'Otro' })).toBe('Otro')
    expect(nombreDeJuego3ds({ nombreFichero: 'CTR-P-PUCH.3ds', titulo: 'Otro' })).toBe('Otro')
    expect(nombreDeJuego3ds({ nombreFichero: '00000000.app' })).toBe('00000000')
  })

  it('van a la biblioteca de 3DS, cada fichero como un juego, con su extensión', async () => {
    const r = await agruparDiscos([pista('prueba-3ds.3ds'), fichero('Uno (Disc 1).cia', fixture('prueba-3ds.cia')), fichero('Uno (Disc 2).cia', fixture('prueba-3ds.cia'))])
    expect(r.discos.map((d) => [d.sistema, d.nombre, ficherosDeGrupo(d).principal, d.serie])).toEqual([
      ['n3ds', 'prueba-3ds', 'disco.cci', 'CTR-P-PUCH'],
      ['n3ds', 'Uno (Disc 1)', 'disco.cxi', 'CTR-P-PUCH'],
      ['n3ds', 'Uno (Disc 2)', 'disco.cxi', 'CTR-P-PUCH'],
    ])
    const b = fixture('prueba-3ds.3ds')
    b.fill(0xa5, programaDe(b))
    const mal = await agruparDiscos([fichero('Cifrado.3ds', b), fichero('otra cosa.app', 'hola')])
    expect(mal.discos).toEqual([])
    expect(mal.rechazados).toEqual([{ nombre: 'Cifrado.3ds', motivo: expect.stringContaining('cifrado') }])
    expect(mal.resto.map((f) => f.name)).toEqual(['otra cosa.app'])
  })
})
