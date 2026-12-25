import { describe, expect, it } from 'vitest'
import { diferencia, enLetras, luz, reducir, VigiaDibujo } from './vigiaDibujo'

const NEGRA = { luz: 100, vista: 0, diferencia: 1 }
const BIEN = { luz: 100, vista: 90, diferencia: 0.1 }
const VIEJA = { luz: 100, vista: 40, diferencia: 0.7 }
type M = Parameters<VigiaDibujo['muestra']>[0]
const varias = (v: VigiaDibujo, n: number, m: M, pack = true) => Array.from({ length: n }, () => v.muestra(m, pack))
/** Qué imagen se enseña después de cada muestra: N, la normal; A, la de alta resolución */
const seVe = (v: VigiaDibujo, muestras: M[]) => muestras.map((m) => (v.muestra(m, true), v.debajo ? 'N' : 'A')).join('')

describe('la imagen en alta resolución no cuadra con la de siempre (PlayStation, v0.107.0 a v0.109.0)', () => {
  it('en negro: la rehace, prueba con otra tarjeta gráfica, quita el pack y, si nada vale, vuelve al dibujo de siempre', () => {
    expect(varias(new VigiaDibujo(), 8, NEGRA)).toEqual(['nada', 'rehacer', 'tarjeta', 'nada', 'sinPack', 'nada', 'fallido', 'nada'])
    expect(varias(new VigiaDibujo(), 7, NEGRA, false)).toEqual(['nada', 'rehacer', 'tarjeta', 'nada', 'rehacer', 'nada', 'fallido'])
  })

  it('enseña la normal al momento si está en negro y, si es distinta, cuando se repite; la otra vuelve tras seis buenas', () => {
    expect(seVe(new VigiaDibujo(), [BIEN, NEGRA, BIEN, BIEN, BIEN, BIEN, BIEN, BIEN])).toBe('ANNNNNNA')
    expect(seVe(new VigiaDibujo(), [BIEN, VIEJA, BIEN, BIEN, BIEN])).toBe('AAAAA')
    // Una de cada dos: el juego alterna dos imágenes y solo una está mal
    expect(seVe(new VigiaDibujo(), [BIEN, VIEJA, BIEN, VIEJA, BIEN, VIEJA])).toBe('AAANNN')
  })

  it('si vuelve a fallar pronto, tarda cada vez más en volver a enseñarla', () => {
    const v = new VigiaDibujo()
    v.muestra(BIEN, true)
    const esperas = Array.from({ length: 7 }, () => {
      varias(v, 2, VIEJA)
      let n = 0
      while (v.debajo) {
        v.muestra(BIEN, true)
        n++
      }
      return n
    })
    expect(esperas).toEqual([6, 12, 24, 48, 96, 96, 96])
    // Tras un buen rato bien, como al principio
    varias(v, 80, BIEN)
    varias(v, 2, VIEJA)
    expect(varias(v, 6, BIEN).pop()).toBe('vuelve')
  })

  it('si la tarjeta gráfica no contesta, lo mismo', () => {
    const v = new VigiaDibujo()
    v.muestra(BIEN, true)
    expect(varias(v, 3, null)).toEqual(['nada', 'rehacer', 'tarjeta'])
    expect(v.debajo).toBe(true)
    // Si no ha contestado nunca, no se sabe nada de la imagen
    const w = new VigiaDibujo()
    expect(varias(w, 20, null)).toEqual(Array(20).fill('nada'))
    expect(w.debajo).toBe(false)
  })

  it('mira más a menudo cuando va mal, y le da tiempo a la tarjeta gráfica nueva', () => {
    const v = new VigiaDibujo()
    const cada = [v.cada]
    for (let i = 0; i < 4; i++) {
      v.muestra(NEGRA, true)
      cada.push(v.cada)
    }
    for (let i = 0; i < 6; i++) v.muestra(BIEN, true)
    expect([...cada, v.cada]).toEqual([15, 7, 45, 45, 7, 15])
  })

  it('con diez segundos bien mira una vez por segundo, hasta que algo va mal o el juego copia en la memoria de vídeo', () => {
    const v = new VigiaDibujo()
    varias(v, 39, BIEN)
    expect(v.cada).toBe(15)
    v.muestra(BIEN, true)
    expect(v.cada).toBe(60)
    v.atenta()
    expect(v.cada).toBe(15)
    varias(v, 40, BIEN)
    // Una distinta suelta: a mirar deprisa y, si no se repite, otra vez desde el principio
    v.muestra(VIEJA, true)
    expect(v.cada).toBe(7)
    varias(v, 4, BIEN)
    expect(v.cada).toBe(15)
  })

  it('una imagen que se ha quedado vieja se rehace, más despacio y sin quitar el pack', () => {
    const v = new VigiaDibujo()
    v.muestra(BIEN, true)
    const r = varias(v, 40, VIEJA)
    expect(r.filter((x) => x !== 'nada')).toEqual(['rehacer', 'tarjeta'])
    expect([r.indexOf('rehacer'), r.indexOf('tarjeta')]).toEqual([3, 5])
    expect(v.sinPack).toBe(false)
    // Si después se queda en negro, sigue desde ahí
    expect(varias(v, 3, NEGRA)).toContain('sinPack')
  })

  it('sin ninguna muestra buena antes, una distinta no cuenta: puede que el aparato no sepa sacarla', () => {
    const v = new VigiaDibujo()
    expect(varias(v, 20, { luz: 100, vista: 255, diferencia: 0.8 })).toEqual(Array(20).fill('nada'))
    expect(v.debajo).toBe(false)
    // Tampoco para volver a enseñarla con otra tarjeta gráfica
    v.perdida(true, 0)
    expect(varias(v, 2, { luz: 100, vista: 255, diferencia: 0.8 }).pop()).toBe('vuelve')
  })

  it('si el juego está casi en negro de verdad, no se toca nada', () => {
    const v = new VigiaDibujo()
    for (let i = 0; i < 20; i++) expect(v.muestra({ luz: i % 3, vista: 0, diferencia: 1 }, true)).toBe('nada')
    expect(v.debajo).toBe(false)
    // Un fundido en medio no borra lo contado
    v.muestra(NEGRA, true)
    v.muestra({ luz: 0, vista: 0, diferencia: 0 }, true)
    expect(v.muestra(NEGRA, true)).toBe('rehacer')
  })

  it('con la tarjeta gráfica perdida, otra al momento y mientras la normal; si se pierde seguido, sin el pack y, al final, el dibujo de siempre', () => {
    const v = new VigiaDibujo()
    expect([0, 1, 2, 3, 4, 5].map((s) => v.perdida(true, s * 1000))).toEqual(['tarjeta', 'tarjeta', 'sinPack', 'tarjeta', 'tarjeta', 'fallido'])
    expect(v.debajo).toBe(true)
    expect(varias(v, 2, BIEN, false)).toEqual(['nada', 'vuelve'])
    expect(v.debajo).toBe(false)
    // Una de vez en cuando (al volver de segundo plano) no cansa
    const w = new VigiaDibujo()
    for (let i = 0; i < 20; i++) expect(w.perdida(true, i * 300_000)).toBe('tarjeta')
  })

  it('mide la luz por el color más claro y cuánto se diferencian dos imágenes, sin mirar el alfa', () => {
    expect(luz(new Uint8Array([0, 0, 0, 255, 0, 40, 0, 0]))).toBe(20)
    const a = new Uint8Array([200, 100, 50, 255, 20, 40, 0, 255])
    expect(diferencia(a, a)).toBe(0)
    expect(diferencia(a, new Uint8Array(8))).toBe(1)
    expect(diferencia(new Uint8Array(8), new Uint8Array(8))).toBe(0)
    expect(diferencia(a, a.map((x, i) => (i % 4 === 3 ? 0 : x / 2)))).toBeCloseTo(0.5)
  })

  it('saca la media de cada parte de la imagen, con la primera fila abajo, y la escribe en letras desde arriba', () => {
    // 4 x 2: arriba, 255 y 0 a la izquierda y 80 a la derecha; abajo, todo negro
    const d = new Uint8Array(4 * 2 * 4)
    ;[255, 0, 80, 80].forEach((x, i) => d.fill(x, i * 4, i * 4 + 3))
    const m = reducir(d, 4, 2, 2, 2)
    expect([...m]).toEqual([0, 0, 0, 255, 0, 0, 0, 255, 128, 128, 128, 255, 80, 80, 80, 255])
    expect(enLetras(m, 2)).toBe('ga00')
    // Una imagen más pequeña que la muestra no da error
    expect(reducir(new Uint8Array(4), 1, 1, 20, 15).length).toBe(1200)
  })
})
