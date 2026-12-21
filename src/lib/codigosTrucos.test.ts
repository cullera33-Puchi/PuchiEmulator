import { describe, expect, it } from 'vitest'
import { leerIniTrucos, ordenesDe, repartirMegaDrive, textoOrdenes } from './codigosTrucos'

describe('códigos de trucos para el motor de la app (v0.84.0)', () => {
  it('Nintendo 64: escribir uno o dos bytes, condiciones y una vez al arrancar', () => {
    expect(ordenesDe('8033B21E 0008', 'n64')).toEqual(['w1:33B21E:8'])
    expect(ordenesDe('8133B176+0015', 'n64')).toEqual(['w2:33B176:15'])
    expect(ordenesDe('D033AFA1 0020+8133B176 0015', 'n64')).toEqual(['e1:33AFA1:20', 'w2:33B176:15'])
    expect(ordenesDe('D3001234 0001 81005678 ABCD', 'n64')).toEqual(['n2:1234:1', 'w2:5678:ABCD'])
    expect(ordenesDe('F1012345 2400', 'n64')).toEqual(['u2:12345:2400'])
    expect(ordenesDe('EE000000 0000+80100000 0001', 'n64')).toEqual(['u2:318:40', 'u2:31A:0', 'w1:100000:1'])
  })

  it('Nintendo 64: el 50 repite el siguiente, con la condición de delante en cada repetición y restando si es negativo', () => {
    expect(ordenesDe('50000302 0001+80100000 0005', 'n64')).toEqual(['w1:100000:5', 'w1:100002:6', 'w1:100004:7'])
    expect(ordenesDe('D0100010 0001+50000204 0000+81200000 0063', 'n64')).toEqual(['e1:100010:1', 'w2:200000:63', 'e1:100010:1', 'w2:200004:63'])
    expect(ordenesDe('50000201 FFFF+80100000 0005', 'n64')).toEqual(['w1:100000:5', 'w1:100001:4'])
  })

  it('Nintendo 64: los del botón del cartucho, los maestros y los de valor por elegir no se ponen', () => {
    expect(ordenesDe('8833B21E 0008', 'n64')).toBeNull()
    expect(ordenesDe('DE000400 0000', 'n64')).toBeNull()
    expect(ordenesDe('8033B21E 00??', 'n64')).toBeNull()
    expect(ordenesDe('8033B21E XXXX', 'n64')).toBeNull()
    expect(ordenesDe('ABCD-1234', 'n64')).toBeNull()
    expect(ordenesDe('8033B21E', 'n64')).toBeNull()
    // Una condición delante de algo que no se manda no se queda para lo siguiente
    expect(ordenesDe('D033AFA1 0020+8933B176 0015+80100000 0001', 'n64')).toEqual(['w1:100000:1'])
    expect(ordenesDe('80100000 0001+D033AFA1 0020', 'n64')).toEqual(['w1:100000:1'])
  })

  it('Saturn: 1, 3, 0 y D; los maestros se quitan, y un truco que solo lleva el maestro no vale', () => {
    expect(ordenesDe('F6000914 C305+B6002800 0000+16054334 0009', 'saturn')).toEqual(['w2:6054334:9'])
    expect(ordenesDe('360D1234 00FF', 'saturn')).toEqual(['w1:60D1234:FF'])
    expect(ordenesDe('D6010000 0001 16054334 0009', 'saturn')).toEqual(['e2:6010000:1', 'w2:6054334:9'])
    expect(ordenesDe('160543340009', 'saturn')).toEqual(['w2:6054334:9'])
    expect(ordenesDe('F6000914 C305+B6002800 0000', 'saturn')).toBeNull()
    expect(ordenesDe('16054334 ????', 'saturn')).toBeNull()
  })

  it('Mega CD: cuatro cifras son dos bytes en una dirección par y dos cifras, el byte de esa dirección', () => {
    expect(ordenesDe('FF1512:03E7', 'mcd')).toEqual(['w2:FF1512:3E7'])
    expect(ordenesDe('FF1512:0032+FF1514:0001', 'mcd')).toEqual(['w2:FF1512:32', 'w2:FF1514:1'])
    expect(ordenesDe('FFD031:FF', 'mcd')).toEqual(['w1:FFD031:FF'])
    // En una dirección impar, un byte; con más de un byte, la palabra de la par
    expect(ordenesDe('FF1513:0001', 'mcd')).toEqual(['w1:FF1513:1'])
    expect(ordenesDe('FFF761:6410', 'mcd')).toEqual(['w2:FFF760:6410'])
    expect(ordenesDe('ABCD-EFGH', 'mcd')).toBeNull()
    expect(ordenesDe('FF1512:03E7+ABCD', 'mcd')).toBeNull()
  })

  it('Mega Drive: la memoria va al motor de la app y la ROM, al del núcleo', () => {
    expect(repartirMegaDrive('FFFE20:00C8')).toEqual({ ordenes: ['w2:FFFE20:C8'], resto: '' })
    expect(repartirMegaDrive('AJDA-AA4E+FFD921:01')).toEqual({ ordenes: ['w1:FFD921:1'], resto: 'AJDA-AA4E' })
    expect(repartirMegaDrive('009C76:5338')).toEqual({ ordenes: [], resto: '009C76:5338' })
  })

  it('Neo Geo: un byte o dos por dirección', () => {
    expect(ordenesDe('106E93:3C+106E94:0102', 'neogeo')).toEqual(['w1:106E93:3C', 'w2:106E94:102'])
    expect(ordenesDe('0x106E93:0x3C', 'neogeo')).toEqual(['w1:106E93:3C'])
    expect(ordenesDe('106E93', 'neogeo')).toBeNull()
  })

  it('no se inventa nada para las consolas con su propio motor', () => {
    expect(ordenesDe('7E0DBE09', 'snes')).toBeNull()
    expect(textoOrdenes(['w1:1:2', 'e2:3:4'])).toBe('#w1:1:2;e2:3:4')
  })

  it('lee los .ini de FinalBurn Neo: una opción por truco, sin las del sonido, y los ficheros que incluye', () => {
    const ini = [
      'include "mslug.ini"',
      'cheat "Infinite Time"',
      'default 0',
      '0 "Disabled"',
      '1 "Enabled", 0, 0x106E93, 0x3C',
      '',
      'cheat " "',
      '0 "Disabled"',
      '',
      'cheat "Select Weapon PL1"',
      'default 0',
      '0 "Disabled"',
      '1 "Shotgun", 0, 0x100412, 0x01, 0, 0x100413, 0x02',
      '2 "Laser", 0, 0x100412, 0x03',
      'cheat "Sonido"',
      '1 "Enabled", 1, 0x10, 0x01',
    ].join('\r\n')
    expect(leerIniTrucos(ini)).toEqual({
      incluye: ['mslug'],
      trucos: [
        { nombre: 'Infinite Time', codigo: '106E93:3C' },
        { nombre: 'Select Weapon PL1: Shotgun', codigo: '100412:01+100413:02' },
        { nombre: 'Select Weapon PL1: Laser', codigo: '100412:03' },
      ],
    })
  })
})
