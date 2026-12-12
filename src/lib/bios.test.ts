import { describe, expect, it } from 'vitest'
import { nombreBiosPsx, problemaBiosNeoGeo, problemaBiosPsx, TAM_BIOS_PSX, TAM_BIOS_SATURN, validarBiosSaturn } from './bios'
import { zipSync } from 'fflate'
import { aNeoGeo } from '../emulador/nucleo'
import { bit } from '../emulador/botones'

describe('BIOS de PlayStation', () => {
  it('se deja con su nombre si el núcleo lo busca y, si no, con uno de la lista', () => {
    expect(nombreBiosPsx('SCPH1001.BIN')).toBe('scph1001.bin')
    expect(nombreBiosPsx('carpeta/scph7001.bin')).toBe('scph7001.bin')
    expect(nombreBiosPsx('mi bios.bin')).toBe('scph5501.bin')
    expect(nombreBiosPsx()).toBe('scph5501.bin')
  })

  it('solo vale un fichero de 512 KB', () => {
    expect(problemaBiosPsx(TAM_BIOS_PSX)).toBeNull()
    expect(problemaBiosPsx(1000)).toMatch(/512 KB/)
  })
})

describe('BIOS de Neo Geo (v0.53.0)', () => {
  it('vale el neogeo.zip con la BIOS del Z80, la de los textos y una del 68000; nada más', () => {
    const zip = (nombres: string[]) => zipSync(Object.fromEntries(nombres.map((n) => [n, new Uint8Array(8)])))
    expect(problemaBiosNeoGeo(zip(['sp-s2.sp1', 'sm1.sm1', 'sfix.sfix', '000-lo.lo']))).toBeNull()
    expect(problemaBiosNeoGeo(zip(['201-p1.p1', '201-c1.c1', '201-m1.m1']))).toMatch(/No es la BIOS de Neo Geo/)
    expect(problemaBiosNeoGeo(new Uint8Array(512 * 1024))).toMatch(/No es la BIOS de Neo Geo/)
  })
})

describe('botones de Neo Geo (v0.53.0)', () => {
  it('Select pulsa también L3, el Select del mando de la consola de casa en FinalBurn Neo', () => {
    expect(aNeoGeo(bit('SELECT'))).toBe(bit('SELECT') | bit('L3'))
    expect(aNeoGeo(bit('A') | bit('B'))).toBe(bit('A') | bit('B'))
  })
})

describe('BIOS de Saturn (v0.54.0)', () => {
  // Una BIOS inventada: 512 KB con el aviso de copyright de Sega en sus primeros KB
  const falsa = () => {
    const b = new Uint8Array(TAM_BIOS_SATURN)
    b.set(new TextEncoder().encode('COPYRIGHT(C) SEGA ENTERPRISES,LTD. 1994'), 0x9c0)
    return b
  }
  it('vale el .bin de 512 KB o un ZIP que lo lleve', () => {
    expect(validarBiosSaturn(falsa())).toEqual(falsa())
    const zip = zipSync({ 'Sega Saturn BIOS (E).bin': falsa(), 'LEEME.txt': new TextEncoder().encode('hola') })
    expect(validarBiosSaturn(zip)).toEqual(falsa())
  })
  it('no vale otro tamaño, la de PlayStation ni un ZIP sin ella', () => {
    expect(validarBiosSaturn(new Uint8Array(1000))).toMatch(/512 KB/)
    expect(validarBiosSaturn(new Uint8Array(TAM_BIOS_SATURN))).toMatch(/No parece/)
    expect(validarBiosSaturn(zipSync({ 'otra.bin': new Uint8Array(10) }))).toMatch(/no lleva/)
  })
})
