import { afterEach, describe, expect, it, vi } from 'vitest'
import { conRetro, franjas, lineasEnteras, pintarRetro, puntosRetro, tipoRetro } from './retro'

describe('efecto retro (v0.205.0)', () => {
  it('tele en las de sobremesa, rejilla en las portátiles y nada en la 3DS y la PS Vita', () => {
    for (const s of ['nes', 'snes', 'n64', 'psx', 'ps2', 'gc', 'md', 'mcd', 'sms', 'saturn', 'dc', 'neogeo'] as const) expect(tipoRetro(s)).toBe('tele')
    for (const s of ['gb', 'gbc', 'gba', 'gg', 'nds', 'psp'] as const) expect(tipoRetro(s)).toBe('lcd')
    for (const s of ['n3ds', 'vita'] as const) expect(conRetro(s)).toBe(false)
  })
  it('una línea por fila del juego y 240 donde el juego va a más resolución', () => {
    expect(puntosRetro('snes', { ancho: 256, alto: 224 }).alto).toBe(224)
    expect(puntosRetro('psx', { ancho: 320, alto: 240 }).alto).toBe(240)
    expect(puntosRetro('psx', { ancho: 640, alto: 480 }).alto).toBe(240)
    // A x1,25, la imagen doble reducida
    expect(puntosRetro('psx', { ancho: 400, alto: 300 }).alto).toBe(240)
    expect(puntosRetro('psx', { ancho: 320, alto: 256 }).alto).toBe(256)
    expect(puntosRetro('ps2', { ancho: 640, alto: 448 }).alto).toBe(240)
    expect(puntosRetro('n64', { ancho: 480, alto: 360 }).alto).toBe(240)
    expect(puntosRetro('nds', { ancho: 256, alto: 384 })).toEqual({ ancho: 256, alto: 384 })
    // La PSP, siempre con los puntos de su pantalla, a cualquier resolución
    expect(puntosRetro('psp', { ancho: 960, alto: 544 })).toEqual({ ancho: 480, alto: 272 })
  })
  it('las líneas se reparten entre los puntos que pisan: la misma luz de media en toda la imagen', () => {
    const perfil = (x: number) => (x < 0.5 ? 1 : 0.4)
    const f = franjas(904, 240, perfil)
    const media = (a: Float32Array) => a.reduce((s, v) => s + v, 0) / a.length
    for (const desde of [0, 300, 754]) expect(media(f.slice(desde, desde + 150))).toBeCloseTo(0.7, 1)
    // Con líneas más finas que un punto no queda dibujo, ni rayas: solo la media
    const finas = franjas(100, 400, perfil)
    for (const v of finas) expect(v).toBeCloseTo(0.7, 5)
  })
  it('en la tele, todas las líneas iguales: cada una, un número entero de puntos de la pantalla', () => {
    for (const [alto, filas, cada] of [[903, 240, 4], [1206, 240, 5], [904, 224, 4], [400, 240, 3]]) expect(alto / lineasEnteras(alto, filas)).toBeCloseTo(cada, 9)
    const [w, h] = [30, 903], d = pintarRetro('tele', w, h, { ancho: 640, alto: 240 })
    const alfa = (y: number) => d[(y * w + 15) * 4 + 3]
    for (let y = 300; y < 500; y++) expect(Math.abs(alfa(y) - alfa(y + 4))).toBeLessThanOrEqual(1)
  })
  it('la tele deja casi toda la luz en el centro y las esquinas en negro; la rejilla no toca el color', () => {
    const [w, h] = [402, 301], tele = pintarRetro('tele', w, h, { ancho: 640, alto: 100 })
    const alfa = (x: number, y: number) => tele[(y * w + x) * 4 + 3]
    expect(alfa(0, 0)).toBe(255)
    expect(alfa(w - 1, h - 1)).toBe(255)
    // El centro de una línea y el hueco con la siguiente
    const columna = Array.from({ length: 9 }, (_, i) => alfa(200, 147 + i))
    expect(Math.min(...columna)).toBeLessThan(40)
    expect(Math.max(...columna)).toBeGreaterThan(70)
    const lcd = pintarRetro('lcd', 60, 40, { ancho: 10, alto: 10 })
    expect(lcd.filter((v, i) => i % 4 !== 3 && v > 0)).toHaveLength(0)
    expect(lcd[(20 * 60 + 33) * 4 + 3]).toBeLessThan(lcd[(20 * 60 + 30) * 4 + 3])
  })
})

describe('los filtros de antes (v0.205.0)', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('el que tuviera uno puesto, en general o en un juego, tiene el efecto retro; el que lo quitó, no', async () => {
    const guardado = JSON.stringify({ filtro: 'consola', intensidadFiltro: 'fuerte', mandos: { a: { filtro: 'ninguno', jrpg: true }, b: { filtro: 'tv' }, c: { intensidadFiltro: 'suave' }, d: { retro: false, filtro: 'lcd' } } })
    vi.stubGlobal('localStorage', { getItem: () => guardado, setItem: () => undefined })
    vi.resetModules()
    const { leerAjustes } = await import('./ajustes')
    const a = leerAjustes()
    expect(a.retro).toBe(true)
    expect(a.mandos).toEqual({ a: { retro: false, jrpg: true }, b: { retro: true }, c: {}, d: { retro: false } })
    expect('filtro' in a || 'intensidadFiltro' in a).toBe(false)
  })
})
