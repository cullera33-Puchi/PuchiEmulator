import { describe, expect, it } from 'vitest'
import { BOTON } from './botones'

const b = (...nombres: (keyof typeof BOTON)[]) => nombres.reduce((m, n) => m | (1 << BOTON[n]), 0)
import { aPs2, desempaquetarTarjeta, ejePs2, empaquetarTarjeta } from './nucleoPlay'

describe('PlayStation 2 con Play! (v0.59.0)', () => {
  it('los botones de la app van a los de Play!: X triángulo, A círculo, B equis e Y cuadrado', () => {
    expect(aPs2(b('B'))).toBe(1 << 13)
    expect(aPs2(b('A'))).toBe(1 << 12)
    expect(aPs2(b('X'))).toBe(1 << 11)
    expect(aPs2(b('Y'))).toBe(1 << 10)
    expect(aPs2(b('ARRIBA', 'DERECHA'))).toBe((1 << 4) | (1 << 7))
    expect(aPs2(b('L'))).toBe(1 << 14)
    expect(aPs2(b('L2'))).toBe(1 << 15)
    expect(aPs2(b('R'))).toBe(1 << 17)
    expect(aPs2(b('R2'))).toBe(1 << 18)
    expect(aPs2(b('L3', 'R3'))).toBe((1 << 16) | (1 << 19))
    expect(aPs2(b('SELECT', 'START'))).toBe((1 << 8) | (1 << 9))
    expect(aPs2(0)).toBe(0)
  })

  it('las palancas van de 0 a 255, con 128 en el centro', () => {
    expect(ejePs2(0)).toBe(128)
    expect(ejePs2(-1)).toBe(1)
    expect(ejePs2(1)).toBe(255)
    expect(ejePs2(5)).toBe(255)
  })

  it('las tarjetas de memoria se empaquetan y vuelven igual; sin ficheros, no hay partida', () => {
    expect(empaquetarTarjeta([{ ruta: 'mc0' }, { ruta: 'mc1' }])).toBeNull()
    const entradas = [
      { ruta: 'mc0' },
      { ruta: 'mc0/BESLES-12345' },
      { ruta: 'mc0/BESLES-12345/icon.sys', datos: new Uint8Array([1, 2, 3]) },
      { ruta: 'mc0/BESLES-12345/partida', datos: new Uint8Array(70_000).map((_, i) => i & 0xff) },
      { ruta: 'mc1' },
    ]
    const datos = empaquetarTarjeta(entradas)!
    expect(String.fromCharCode(...datos.subarray(0, 4))).toBe('P2MC')
    expect(desempaquetarTarjeta(datos)).toEqual(entradas)
  })

  it('no deja escribir fuera de la carpeta de las tarjetas ni lee basura', () => {
    expect(desempaquetarTarjeta(new Uint8Array([1, 2, 3]))).toEqual([])
    const malo = empaquetarTarjeta([{ ruta: '../fuera', datos: new Uint8Array([1]) }])!
    expect(desempaquetarTarjeta(malo)).toEqual([])
    const cortado = empaquetarTarjeta([{ ruta: 'mc0/a', datos: new Uint8Array(100) }])!.slice(0, 30)
    expect(desempaquetarTarjeta(cortado)).toEqual([])
  })
})
