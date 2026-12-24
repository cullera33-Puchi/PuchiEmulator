import { describe, expect, it } from 'vitest'
import { conMejora, leerMejora, valorMejora } from './mejora'

describe('mejorar imagen', () => {
  it('solo en las consolas cuyo núcleo lleva los filtros', () => {
    expect(conMejora('ps2')).toBe(true)
    expect(conMejora('gc')).toBe(true)
    expect(conMejora('psx')).toBe(false)
    expect(conMejora(undefined)).toBe(false)
  })
  it('lleva el modo y la medida en la pantalla, y se lee igual', () => {
    expect(valorMejora('nitida', 1608, 1206)).toBe('2,1608,1206')
    expect(leerMejora('2,1608,1206')).toEqual({ modo: 2, ancho: 1608, alto: 1206 })
    expect(leerMejora(valorMejora('bordes', 1206, 904.5))).toEqual({ modo: 1, ancho: 1206, alto: 905 })
    expect(leerMejora(valorMejora(undefined, 100, 100)).modo).toBe(0)
  })
  it('no pide una imagen enorme, y conserva la proporción', () => {
    expect(valorMejora('nitida', 5120, 3840)).toBe('2,2560,1920')
  })
  it('sin la medida, solo los bordes; con algo raro, nada', () => {
    expect(leerMejora(valorMejora('nitida', 0, 0))).toEqual({ modo: 1, ancho: 0, alto: 0 })
    expect(leerMejora('')).toEqual({ modo: 0, ancho: 0, alto: 0 })
    expect(leerMejora('7,10,10').modo).toBe(0)
  })
})
