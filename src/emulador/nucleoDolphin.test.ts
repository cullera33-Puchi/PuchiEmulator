import { comprimirEstado, descomprimirEstado, estadoComprimido } from './estadoComprimido'
import { describe, expect, it } from 'vitest'
import { BOTON } from './botones'
import {
  aGc,
  avisosDolphin,
  ejeGcX,
  ejeGcY,
  gatilloGc,
  iguales,
  medidaLienzoGc,
} from './nucleoDolphin'

const b = (...nombres: (keyof typeof BOTON)[]) => nombres.reduce((m, n) => m | (1 << BOTON[n]), 0)

describe('GameCube con Dolphin', () => {
  it('los botones de la app van a los de Dolphin (PAD_BUTTON_*)', () => {
    expect(aGc(b('IZQUIERDA'))).toBe(0x0001)
    expect(aGc(b('DERECHA'))).toBe(0x0002)
    expect(aGc(b('ABAJO'))).toBe(0x0004)
    expect(aGc(b('ARRIBA'))).toBe(0x0008)
    expect(aGc(b('Z'))).toBe(0x0010)
    expect(aGc(b('R'))).toBe(0x0020)
    expect(aGc(b('L'))).toBe(0x0040)
    expect(aGc(b('A'))).toBe(0x0100)
    expect(aGc(b('B'))).toBe(0x0200)
    expect(aGc(b('X'))).toBe(0x0400)
    expect(aGc(b('Y'))).toBe(0x0800)
    expect(aGc(b('START'))).toBe(0x1000)
    expect(aGc(b('A', 'B', 'START'))).toBe(0x1300)
    // Select no existe en la consola (solo cuenta para los atajos del mando)
    expect(aGc(b('SELECT'))).toBe(0)
    expect(aGc(0)).toBe(0)
  })

  it('palancas de 0 a 255 con el centro en 128; arriba es mayor (en la app, abajo es positivo)', () => {
    expect(ejeGcX(0)).toBe(128)
    expect(ejeGcY(0)).toBe(128)
    expect(ejeGcX(1)).toBe(255)
    expect(ejeGcX(-1)).toBe(1)
    expect(ejeGcY(-1)).toBe(255)
    expect(ejeGcY(1)).toBe(1)
    expect(ejeGcX(5)).toBe(255)
    expect(ejeGcY(5)).toBe(0)
  })

  it('gatillos: lo apretado en el mando o, pulsado del todo, entero', () => {
    expect(gatilloGc(0, false)).toBe(0)
    expect(gatilloGc(0.5, false)).toBe(128)
    expect(gatilloGc(0.3, true)).toBe(255)
    expect(gatilloGc(2, false)).toBe(255)
  })

  it('el lienzo, 640 x 480 por la resolución interna, de x1 a x3', () => {
    expect(medidaLienzoGc(1)).toEqual({ ancho: 640, alto: 480 })
    expect(medidaLienzoGc(2)).toEqual({ ancho: 1280, alto: 960 })
    expect(medidaLienzoGc(3)).toEqual({ ancho: 1920, alto: 1440 })
    expect(medidaLienzoGc(7)).toEqual({ ancho: 1920, alto: 1440 })
    expect(medidaLienzoGc(Number.NaN)).toEqual({ ancho: 640, alto: 480 })
  })

  it('compara tarjetas de memoria (2 MB) sin perder los bytes del final', () => {
    const a = new Uint8Array(2 * 1024 * 1024 + 3)
    const c = a.slice()
    expect(iguales(a, c)).toBe(true)
    c[c.length - 1] = 1
    expect(iguales(a, c)).toBe(false)
    c[c.length - 1] = 0
    c[1000] = 9
    expect(iguales(a, c)).toBe(false)
    expect(iguales(a, a.subarray(1))).toBe(false)
    // Vistas que no empiezan alineadas
    const d = new Uint8Array(11)
    expect(iguales(d.subarray(1), new Uint8Array(10))).toBe(true)
  })

  it('los estados se guardan sin las páginas vacías y vuelven enteros', () => {
    // 10 páginas y media: datos en la primera, en la sexta y en la última (corta)
    const estado = new Uint8Array(4096 * 10 + 1000)
    estado[3] = 7
    estado[4096 * 5 + 4095] = 9
    estado[4096 * 10 + 999] = 1
    const c = comprimirEstado(estado)
    expect(estadoComprimido(c)).toBe(true)
    expect(c.length).toBe(13 + 2 + 4096 * 2 + 1000)
    expect(iguales(descomprimirEstado(c)!, estado)).toBe(true)
    // Todo ceros y vacío
    const vacio = comprimirEstado(new Uint8Array(4096 * 3))
    expect(vacio.length).toBe(13 + 1)
    expect(descomprimirEstado(vacio)).toEqual(new Uint8Array(4096 * 3))
    expect(descomprimirEstado(comprimirEstado(new Uint8Array(0)))).toEqual(new Uint8Array(0))
    // Una vista que no empieza alineada
    const grande = new Uint8Array(4096 * 2 + 1)
    grande[4096 + 2] = 5
    const vista = grande.subarray(1)
    expect(iguales(descomprimirEstado(comprimirEstado(vista))!, vista)).toBe(true)
  })

  it('un estado sin comprimir se carga tal cual y uno roto no se carga', () => {
    const crudo = new Uint8Array([1, 2, 3, 4, 5])
    expect(estadoComprimido(crudo)).toBe(false)
    expect(descomprimirEstado(crudo)).toBe(crudo)
    const estado = new Uint8Array(4096 * 4)
    estado[4096 * 2] = 1
    const c = comprimirEstado(estado)
    expect(descomprimirEstado(c.subarray(0, c.length - 1))).toBeNull()
    const otraVersion = c.slice()
    otraVersion[4] = 2
    expect(descomprimirEstado(otraVersion)).toBeNull()
  })

  it('el rastro del arranque copia los últimos avisos de Dolphin, sin hora, sin repetir y sin el disco', () => {
    const registro = [
      '18:47:430 Core/HW/EXI/EXI_DeviceIPL.cpp:334 W[MASTER]: Warning: Error: Trying to access Windows-1252 fonts but they are not loaded.',
      '[aviso] Warning: Error: Trying to access Windows-1252 fonts but they are not loaded.',
      '18:47:500 Core/Boot/Boot.cpp:80 N[BOOT]: Booting from disc: /disco/Juego privado.iso',
      '18:47:600 Core/DVD/DVDInterface.cpp:500 E[DVDINTERFACE]: Error reading /disco/Juego privado.iso',
      '18:49:975 Core/PowerPC/MMU.cpp:1238 W[MASTER]: Warning: Invalid read from 0x81800000, PC = 0x8149a7c4.',
      'The game probably would have crashed on real hardware.',
      '',
    ].join('\n')
    expect(avisosDolphin(registro)).toEqual([
      'Error: Trying to access Windows-1252 fonts but they are not loaded.',
      'Invalid read from 0x81800000, PC = 0x8149a7c4.',
    ])
    expect(avisosDolphin(registro, 1)).toEqual(['Invalid read from 0x81800000, PC = 0x8149a7c4.'])
    expect(avisosDolphin('')).toEqual([])
  })
})
