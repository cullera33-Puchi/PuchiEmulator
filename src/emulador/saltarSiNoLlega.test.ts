import { describe, expect, it } from 'vitest'
import { SaltarSiNoLlega, type TandaCampos } from './saltarSiNoLlega'

describe('GameCube: menos imágenes si el juego no llega a su velocidad (v0.123.0)', () => {
  const lento: TandaCampos = { carga: 1.2, cargaEntera: 1.2, saltadas: 0, velocidad: 0.83 }
  const bien: TandaCampos = { carga: 0.7, cargaEntera: 0.7, saltadas: 0, velocidad: 1 }
  const saltando = (cargaEntera: number): TandaCampos => ({ carga: cargaEntera * 0.7, cargaEntera, saltadas: 0.5, velocidad: 1 })
  const tandas = (s: SaltarSiNoLlega, n: number, t: TandaCampos) => Array.from({ length: n }, () => (s.tanda(t) ? 1 : 0)).join('')

  it('mientras llega, todas; un parón suelto no cuenta', () => {
    const s = new SaltarSiNoLlega()
    expect(tandas(s, 10, { ...bien, carga: 0.95 })).toBe('0000000000')
    s.tanda(lento)
    expect(tandas(s, 2, bien)).toBe('00')
  })

  it('va justo y el tiempo se va fuera de la consola: cuenta la velocidad de verdad, pero no la cámara lenta', () => {
    expect(tandas(new SaltarSiNoLlega(), 2, { ...bien, carga: 0.93, velocidad: 0.95 })).toBe('01')
    expect(tandas(new SaltarSiNoLlega(), 4, { ...bien, carga: 0.93, velocidad: 0.5 })).toBe('0000')
    // Sobra tiempo: lo que lo frena es otra cosa
    expect(tandas(new SaltarSiNoLlega(), 4, { ...bien, carga: 0.5, velocidad: 0.9 })).toBe('0000')
  })

  it('si no llega, una de cada dos hasta que sobra tiempo un rato', () => {
    const s = new SaltarSiNoLlega()
    expect(tandas(s, 2, lento)).toBe('01')
    // Justo: dibujándolas todas no llegaría
    expect(tandas(s, 10, saltando(0.95))).toBe('1111111111')
    expect(tandas(s, 4, saltando(0.7))).toBe('1110')
    // Al volver a todas no llega: ahora espera el doble, y otra vez el doble
    expect(tandas(s, 2, lento)).toBe('01')
    expect(tandas(s, 8, saltando(0.7))).toBe('11111110')
    tandas(s, 2, lento)
    expect(tandas(s, 16, saltando(0.7))).toBe('1111111111111110')
    // Va bien un buen rato: la siguiente, la mitad
    tandas(s, 10, bien)
    tandas(s, 2, lento)
    expect(tandas(s, 8, saltando(0.7))).toBe('11111110')
  })

  it('una carga o un menú sin nada que saltar no lo quitan', () => {
    const s = new SaltarSiNoLlega()
    tandas(s, 2, lento)
    tandas(s, 5, saltando(1.1))
    expect(tandas(s, 10, { ...bien, carga: 0.3, cargaEntera: 0.3 })).toBe('1111111111')
    expect(tandas(s, 3, saltando(1.1))).toBe('111')
  })

  it('en un juego a 30 no hay nada que saltar: se queda puesto hasta que va bien', () => {
    const s = new SaltarSiNoLlega()
    expect(tandas(s, 6, lento)).toBe('011111')
    expect(tandas(s, 4, bien)).toBe('1110')
    // Lo puso una carga: la siguiente, sin esperar más
    tandas(s, 2, lento)
    expect(tandas(s, 4, saltando(0.7))).toBe('1110')
  })
})
