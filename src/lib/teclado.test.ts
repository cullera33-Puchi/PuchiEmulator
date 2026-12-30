import { describe, expect, it } from 'vitest'
import { altoSupuesto, desplazarHasta } from './teclado'

describe('el teclado con una hoja abierta (v0.202.0)', () => {
  it('supone lo de la última vez con el iPhone así puesto, y si no, lo normal', () => {
    expect(altoSupuesto(402, 874, null)).toBe(367)
    expect(altoSupuesto(402, 874, '{"v":359,"h":210}')).toBe(359)
    expect(altoSupuesto(874, 402, '{"v":359,"h":210}')).toBe(210)
    expect(altoSupuesto(402, 874, '{"h":210}')).toBe(367)
    // Lo que no puede ser no vale
    expect(altoSupuesto(402, 874, '{"v":800}')).toBe(367)
    expect(altoSupuesto(402, 874, 'x')).toBe(367)
  })

  it('desplaza lo justo para que el campo se vea entero', () => {
    const hueco = { top: 70, bottom: 500 }
    expect(desplazarHasta({ top: 200, bottom: 260 }, hueco)).toBe(0)
    expect(desplazarHasta({ top: 600, bottom: 690 }, hueco)).toBe(206)
    expect(desplazarHasta({ top: 20, bottom: 80 }, hueco)).toBe(-66)
    // Más alto que el hueco: desde su principio
    expect(desplazarHasta({ top: 300, bottom: 900 }, hueco)).toBe(214)
  })
})
