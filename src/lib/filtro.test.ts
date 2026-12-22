import { describe, expect, it } from 'vitest'
import { filtroPintado } from './filtro'

const f = (...a: Parameters<typeof filtroPintado>) => filtroPintado(...a).filtro

describe('filtro de imagen (v0.54.2 y v0.55.0)', () => {
  it('«Consola» es la rejilla en las portátiles y las líneas en las de sobremesa', () => {
    for (const s of ['gb', 'gbc', 'gba', 'gg', 'nds', 'psp'] as const) expect(f('consola', s, 3, 3)).toBe('lcd')
    for (const s of ['nes', 'snes', 'n64', 'psx', 'md', 'mcd', 'sms', 'saturn', 'neogeo'] as const) expect(f('consola', s, 3, 3)).toBe('tv')
  })
  it('lo elegido a mano se respeta si el píxel del juego es grande', () => {
    expect(f('lcd', 'saturn', 1.6, 1.6)).toBe('lcd')
    expect(f('tv', 'gba', 2.3, 2.3)).toBe('tv')
    expect(f('ninguno', 'gba', 2.3, 2.3)).toBe('ninguno')
    expect(filtroPintado('retro', 'snes', 2.3, 2.3)).toEqual({ filtro: 'retro', lineas: true })
  })
  it('sin rejilla ni líneas más finas que un punto y poco: un juego de 640 de ancho en el iPhone', () => {
    // 640 x 240 en unos 507 x 380 puntos (horizontal): 0,79 puntos de ancho por píxel y 1,58 de alto
    expect(f('lcd', 'saturn', 0.79, 1.58)).toBe('tv')
    expect(f('consola', 'nds', 0.79, 1.58)).toBe('tv')
    // 640 x 480: tampoco caben las líneas; la tele retro se queda sin ellas
    expect(f('tv', 'psx', 0.79, 0.79)).toBe('ninguno')
    expect(f('lcd', 'psx', 0.79, 0.79)).toBe('ninguno')
    expect(filtroPintado('retro', 'psx', 0.79, 0.79)).toEqual({ filtro: 'retro', lineas: false })
  })
  it('antes de medir la imagen, el elegido', () => {
    expect(f('consola', 'saturn', 0, 0)).toBe('tv')
    expect(f('lcd', 'saturn', 0, 0)).toBe('lcd')
    expect(filtroPintado('ninguno', 'saturn', 0, 0)).toEqual({ filtro: 'ninguno', lineas: false })
  })
})
