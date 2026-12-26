import { describe, expect, it } from 'vitest'
import { CuentaVolante, giroVolante } from './volante'

/** La gravedad que da el iPhone girado `grados` a la derecha desde `base`, con la pantalla echada hacia atrás `atras` */
const gravedad = (base: number, grados: number, atras = 0, signo = 1) => {
  const a = ((base + grados) * Math.PI) / 180
  const p = Math.cos((atras * Math.PI) / 180) * 9.81 * signo
  return { x: Math.cos(a) * p, y: Math.sin(a) * p, z: -Math.sin((atras * Math.PI) / 180) * 9.81 * signo }
}

/** Hacia dónde cae en horizontal: con la isla a la izquierda, por el lado de x negativa (como en vertical cae por y negativa) */
const ISLA_IZQUIERDA = 180
const ISLA_DERECHA = 0

describe('el iPhone como volante (v0.160.0)', () => {
  it('sin girar cerca del centro, en línea recta hasta el tope y sin pasar de él', () => {
    expect(giroVolante(1, 30)).toBe(0)
    expect(giroVolante(-1.4, 30)).toBe(0)
    expect(giroVolante(15.75, 30)).toBeCloseTo(0.5)
    expect(giroVolante(-30, 30)).toBe(-1)
    expect(giroVolante(80, 30)).toBe(1)
  })

  it('a la derecha es a la derecha en los dos lados, con el signo de Safari o el de los demás y con la pantalla echada', () => {
    for (const base of [ISLA_IZQUIERDA, ISLA_DERECHA])
      for (const signo of [1, -1])
        for (const atras of [0, 30, 60]) {
          const v = new CuentaVolante()
          v.leer(gravedad(base, 0, atras, signo), null, 0)
          expect(v.valor(30)).toBeCloseTo(0)
          v.leer(gravedad(base, 20, atras, signo), null, 16)
          expect(v.grados).toBeCloseTo(20)
          v.leer(gravedad(base, -35, atras, signo), null, 32)
          expect(v.valor(30)).toBe(-1)
        }
  })

  it('aunque el juego se abra con el iPhone algo torcido, recto es en horizontal; «Centrar» lo cambia', () => {
    const v = new CuentaVolante()
    expect(v.centrar()).toBe(false)
    v.leer(gravedad(ISLA_IZQUIERDA, 12), null, 0)
    expect(v.grados).toBeCloseTo(12)
    expect(v.centrar()).toBe(true)
    expect(v.valor(30)).toBe(0)
    v.leer(gravedad(ISLA_IZQUIERDA, 22), null, 16)
    expect(v.grados).toBeCloseTo(10)
  })

  it('quita los tirones de la mano, que Safari da aparte', () => {
    const v = new CuentaVolante()
    const g = gravedad(ISLA_IZQUIERDA, 0)
    v.leer({ x: g.x + 1, y: g.y - 6, z: g.z }, { x: 1, y: -6, z: 0 }, 0)
    expect(v.grados).toBeCloseTo(0)
  })

  it('una curva cerrada no cambia el centro; sujetar el iPhone del otro lado durante un rato, sí', () => {
    const v = new CuentaVolante()
    v.leer(gravedad(ISLA_IZQUIERDA, 0), null, 0)
    v.leer(gravedad(ISLA_IZQUIERDA, 85), null, 100)
    v.leer(gravedad(ISLA_IZQUIERDA, 85), null, 1900)
    expect(v.valor(30)).toBe(1)
    v.leer(gravedad(ISLA_IZQUIERDA, 0), null, 2000)
    v.leer(gravedad(ISLA_DERECHA, 3), null, 3000)
    v.leer(gravedad(ISLA_DERECHA, 3), null, 5100)
    expect(v.grados).toBeCloseTo(3)
  })

  it('con la pantalla mirando al techo no gira', () => {
    const v = new CuentaVolante()
    v.leer(gravedad(ISLA_IZQUIERDA, 0), null, 0)
    v.leer(gravedad(ISLA_IZQUIERDA, 40, 89), null, 16)
    expect(v.valor(30)).toBe(0)
    v.leer({ x: 0, y: 0, z: 0 }, null, 32)
    expect(v.valor(30)).toBe(0)
  })
})
