import { describe, expect, it } from 'vitest'
import { conMejora, leerMejora, siempreSuave, textoImagenReal, valorMejora } from './mejora'

describe('mejorar imagen', () => {
  it('las consolas de 3D, siempre suavizadas; las de 2D, como se elija (v0.127.0)', () => {
    for (const c of ['n64', 'gc', 'ps2', 'psp', 'dc', 'n3ds', 'vita'] as const) expect(siempreSuave(c, {})).toBe(true)
    for (const c of ['gb', 'gbc', 'gba', 'nes', 'snes', 'md', 'mcd', 'sms', 'gg', 'neogeo', 'nds', 'saturn'] as const) expect(siempreSuave(c, {})).toBe(false)
    expect(siempreSuave(undefined, {})).toBe(false)
  })
  it('PlayStation, suavizada solo a más resolución que la consola', () => {
    expect(siempreSuave('psx', {})).toBe(false)
    expect(siempreSuave('psx', { dibujoPsx: 'procesador', resolucionPsx: '1', escalaPsx: '3' })).toBe(false)
    expect(siempreSuave('psx', { dibujoPsx: 'procesador', resolucionPsx: '1.5' })).toBe(true)
    expect(siempreSuave('psx', { dibujoPsx: 'grafica', escalaPsx: '1' })).toBe(false)
    expect(siempreSuave('psx', { dibujoPsx: 'grafica', escalaPsx: '3' })).toBe(true)
  })
  it('dice cómo se está dibujando (v0.129.0)', () => {
    expect(textoImagenReal({ escala: 1.25, mejora: 2 })).toBe('Imagen a x1,25, con FSR')
    expect(textoImagenReal({ escala: 2, mejora: 1 })).toBe('Imagen a x2, con los bordes suaves')
    expect(textoImagenReal({ escala: 1, mejora: 0 })).toBe('Imagen a x1')
  })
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
