import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { esBiosMcd, NOMBRE_BIOS_MCD, nombreBiosPsx, problemaBiosNeoGeo, problemaBiosPsx, TAM_BIOS_DC, TAM_BIOS_MCD, TAM_BIOS_PSX, TAM_BIOS_SATURN, validarBiosDc, validarBiosMcd, validarBiosSaturn } from './bios'
import { faltaBiosMcd } from './megacd'
import { zipSync } from 'fflate'
import { a3ds, aDreamcast, aNeoGeo } from '../emulador/nucleo'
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

describe('BIOS del Mega CD (v0.75.0)', () => {
  const propia = () => new Uint8Array(readFileSync(new URL('../../tests/fixtures/prueba-mcd-bios.bin', import.meta.url)))
  it('reconoce la de prueba (128 KB, «SEGA» y «BR») y vale suelta o en un ZIP', () => {
    expect(esBiosMcd(propia())).toBe(true)
    expect(validarBiosMcd(propia())).toEqual(propia())
    expect(validarBiosMcd(zipSync({ 'bios_CD_U.bin': propia(), 'LEEME.txt': new TextEncoder().encode('hola') }))).toEqual(propia())
  })
  it('no vale otro tamaño, un fichero sin cabecera de Mega Drive ni un ZIP sin ella', () => {
    expect(validarBiosMcd(new Uint8Array(1000))).toMatch(/128 KB/)
    expect(validarBiosMcd(new Uint8Array(TAM_BIOS_MCD))).toMatch(/No parece/)
    expect(validarBiosMcd(zipSync({ 'otra.bin': new Uint8Array(10) }))).toMatch(/no lleva/)
    // Un cartucho de Mega Drive de 128 KB no es la BIOS: le falta el tipo de ROM de arranque
    const cartucho = propia()
    cartucho.set(new TextEncoder().encode('GM'), 0x180)
    expect(esBiosMcd(cartucho)).toBe(false)
  })
  it('se deja en /sistema con el nombre de su región, el que busca el núcleo', () => {
    expect(NOMBRE_BIOS_MCD).toEqual({ U: 'bios_CD_U.bin', E: 'bios_CD_E.bin', J: 'bios_CD_J.bin' })
  })
  it('un disco con región necesita la BIOS de esa región; sin región, cualquiera', () => {
    expect(faltaBiosMcd('U', ['U', 'E'])).toBeNull()
    expect(faltaBiosMcd('U', ['E', 'J'])).toMatch(/de Estados Unidos y necesita la BIOS del Mega CD de esa región/)
    expect(faltaBiosMcd('E', [])).toMatch(/de Europa/)
    expect(faltaBiosMcd(undefined, ['J'])).toBeNull()
    expect(faltaBiosMcd(undefined, [])).toMatch(/Falta la BIOS del Mega CD/)
  })
})

describe('BIOS y mando de Dreamcast (v0.87.0)', () => {
  it('vale el .bin de 2 MB o un .zip que lo lleve; nada más', () => {
    // Una BIOS inventada: 2 MB con la marca en sus primeros KB, sin código de nadie
    const falsa = new Uint8Array(TAM_BIOS_DC)
    falsa.set(new TextEncoder().encode('SEGA'), 0x400)
    expect(validarBiosDc(falsa)).toBe(falsa)
    expect(validarBiosDc(zipSync({ 'leeme.txt': new Uint8Array(4), 'dc_boot.bin': falsa }))).toHaveLength(TAM_BIOS_DC)
    expect(validarBiosDc(new Uint8Array(TAM_BIOS_DC))).toMatch(/No parece/)
    expect(validarBiosDc(new Uint8Array(128 * 1024))).toMatch(/2 MB/)
    expect(validarBiosDc(zipSync({ 'dc_flash.bin': new Uint8Array(128 * 1024) }))).toMatch(/2 MB/)
  })

  it('L y R son los gatillos de la consola (L2 y R2 de libretro); el resto de botones no cambia', () => {
    expect(aDreamcast(bit('L') | bit('A') | bit('START'))).toBe(bit('L2') | bit('A') | bit('START'))
    expect(aDreamcast(bit('R'))).toBe(bit('R2'))
    // Nintendo 3DS (v0.89.0): L3 y R3 no llegan (en Azahar cambian las pantallas); L2 y R2 son ZL y ZR
    expect(a3ds((1 << 14) | (1 << 15) | bit('L2') | bit('R2') | bit('A'))).toBe(bit('L2') | bit('R2') | bit('A'))
    expect(aDreamcast(bit('X') | bit('Y') | bit('B'))).toBe(bit('X') | bit('Y') | bit('B'))
  })
})
