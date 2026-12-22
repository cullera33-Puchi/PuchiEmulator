import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { leerSfo, nombreDeDiscoPsp, reconocerDiscoPsp, reconocerPbp } from './discoPsp'
import { agruparDiscos, ficherosDeGrupo } from './discos'

const fixture = (n: string) => new Uint8Array(readFileSync(new URL(`../../tests/fixtures/${n}`, import.meta.url)))
const fichero = (nombre: string, datos: Uint8Array | string) => new File([datos as BlobPart], nombre)
const pista = (n: string) => fichero(n, fixture(n))

/** Un PARAM.SFO con textos (UTF-8) y números */
function sfo(datos: Record<string, string | number>): Uint8Array {
  const claves = Object.keys(datos).sort()
  const enc = new TextEncoder()
  const textos = claves.map((k) => enc.encode(k + '\0'))
  const valores = claves.map((k) => {
    const v = datos[k]
    if (typeof v === 'number') return new Uint8Array(new Uint32Array([v]).buffer)
    const t = enc.encode(v + '\0')
    const r = new Uint8Array(Math.ceil(t.length / 4) * 4)
    r.set(t)
    return r
  })
  const inicioClaves = 20 + claves.length * 16
  const largoClaves = Math.ceil(textos.reduce((s, t) => s + t.length, 0) / 4) * 4
  const inicioDatos = inicioClaves + largoClaves
  const salida = new Uint8Array(inicioDatos + valores.reduce((s, v) => s + v.length, 0))
  const dv = new DataView(salida.buffer)
  salida.set([0, 0x50, 0x53, 0x46, 1, 1, 0, 0])
  dv.setUint32(8, inicioClaves, true)
  dv.setUint32(12, inicioDatos, true)
  dv.setUint32(16, claves.length, true)
  let c = 0
  let d = 0
  claves.forEach((k, i) => {
    const e = 20 + i * 16
    dv.setUint16(e, c, true)
    dv.setUint16(e + 2, typeof datos[k] === 'number' ? 0x404 : 0x204, true)
    dv.setUint32(e + 4, valores[i].length, true)
    dv.setUint32(e + 8, valores[i].length, true)
    dv.setUint32(e + 12, d, true)
    salida.set(textos[i], inicioClaves + c)
    salida.set(valores[i], inicioDatos + d)
    c += textos[i].length
    d += valores[i].length
  })
  return salida
}

/** Un PBP con su PARAM.SFO y nada más */
function pbp(datos: Record<string, string | number>): Uint8Array {
  const s = sfo(datos)
  const b = new Uint8Array(40 + s.length + 64)
  const dv = new DataView(b.buffer)
  b.set([0, 0x50, 0x42, 0x50, 0, 0, 1, 0])
  dv.setUint32(8, 40, true)
  for (let i = 1; i < 8; i++) dv.setUint32(8 + i * 4, 40 + s.length, true)
  b.set(s, 40)
  return b
}

describe('discos de PSP (v0.88.0)', () => {
  it('una ISO y un CSO se reconocen por su descriptor y dicen su nombre y su código', async () => {
    const iso = await reconocerDiscoPsp(pista('prueba-psp.iso'))
    expect(iso).toMatchObject({ formato: 'iso', serie: expect.stringMatching(/^[A-Z]{4}\d{5}$/) })
    expect(iso!.titulo).toBeTruthy()
    // El CSO, comprimido por bloques, dice lo mismo
    expect(await reconocerDiscoPsp(pista('prueba-psp.cso'))).toEqual({ ...iso, formato: 'cso' })
    // Un disco de PS2, el CISO de GameCube y un fichero cualquiera no son de PSP
    for (const n of ['prueba-ps2.iso', 'prueba-gc.iso', 'prueba-gc.ciso', 'prueba.gba']) expect(await reconocerDiscoPsp(pista(n)), n).toBeNull()
    expect(await reconocerDiscoPsp(fichero('corto.iso', new Uint8Array(10)))).toBeNull()
  })

  it('van a la biblioteca de PSP con su extensión, cada disco como un juego', async () => {
    const r = await agruparDiscos([pista('prueba-psp.iso'), fichero('Otro (Disc 1).cso', fixture('prueba-psp.cso')), fichero('Otro (Disc 2).cso', fixture('prueba-psp.cso'))])
    expect(r.discos.map((d) => [d.sistema, d.nombre, ficherosDeGrupo(d).principal, d.dudosos])).toEqual([
      ['psp', 'prueba-psp', 'disco.iso', []],
      ['psp', 'Otro (Disc 1)', 'disco.cso', []],
      ['psp', 'Otro (Disc 2)', 'disco.cso', []],
    ])
    expect(r.discos[0].serie).toMatch(/^[A-Z]{4}\d{5}$/)
    // Los de PS2 y GameCube siguen en lo suyo
    const otros = await agruparDiscos([pista('prueba-ps2.iso'), pista('prueba-gc.iso'), pista('prueba-gc.ciso')], 'psp')
    expect(otros.discos.map((d) => d.sistema).sort()).toEqual(['gc', 'gc', 'ps2'])
  })

  it('un CHD, comprimido, es de PSP si se añade desde su biblioteca', async () => {
    expect((await agruparDiscos([pista('prueba-psp.chd')], 'psp')).discos[0]).toMatchObject({ sistema: 'psp', principal: 'disco.chd' })
    expect((await agruparDiscos([pista('prueba-psp.chd')])).discos[0].sistema).not.toBe('psp')
    // El de Dreamcast se distingue por sus metadatos
    expect((await agruparDiscos([pista('prueba-dc.chd')], 'psp')).discos[0].sistema).toBe('dc')
  })

  it('un PBP de PSP va a PSP y un clásico de PlayStation, a PlayStation, se añada desde donde se añada', async () => {
    const deTienda = { CATEGORY: 'EG', TITLE: 'Mi  juego', DISC_ID: 'NPEZ00001', PARENTAL_LEVEL: 5 }
    const clasico = { CATEGORY: 'ME', TITLE: 'Un clásico', DISC_ID: 'SLES01234' }
    expect(leerSfo(sfo(deTienda))).toEqual({ ...deTienda })
    expect(await reconocerPbp(fichero('EBOOT.PBP', pbp(deTienda)))).toEqual({ consola: 'psp', titulo: 'Mi juego', serie: 'NPEZ00001' })
    const a = await agruparDiscos([fichero('EBOOT.PBP', pbp(deTienda))], 'psx')
    expect(a.discos[0]).toMatchObject({ sistema: 'psp', nombre: 'Mi juego', principal: 'disco.pbp', serie: 'NPEZ00001' })
    expect((await agruparDiscos([fichero('Clasico.pbp', pbp(clasico))], 'psp')).discos[0].sistema).toBe('psx')
    // Sin categoría legible, la de la biblioteca; desde el inicio, PlayStation como antes
    const raro = pbp({ TITLE: 'x' })
    expect((await agruparDiscos([fichero('raro.pbp', raro)], 'psp')).discos[0].sistema).toBe('psp')
    expect((await agruparDiscos([fichero('raro.pbp', raro)])).discos[0].sistema).toBe('psx')
  })

  it('el nombre es el del fichero, salvo si no dice nada del juego', () => {
    expect(nombreDeDiscoPsp({ nombreFichero: 'Mi juego (Europe).iso', titulo: 'MI JUEGO' })).toBe('Mi juego (Europe)')
    for (const n of ['EBOOT.PBP', 'ULES00151.iso', 'ULES-00151.cso', 'game.iso']) expect(nombreDeDiscoPsp({ nombreFichero: n, titulo: 'Mi juego' }), n).toBe('Mi juego')
    expect(nombreDeDiscoPsp({ nombreFichero: 'EBOOT.PBP' })).toBe('EBOOT')
  })
})
