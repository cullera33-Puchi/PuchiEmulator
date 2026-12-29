import { describe, expect, it } from 'vitest'
import { DerivaReloj, esperaLectura, FasePantalla } from './fasePantalla'

/** Una partida de `s` segundos: el hilo con su reloj a 59,94, la imagen unos ms después y la página que mide y corrige */
function partida(s: number, { con = true, tarda = (_: number) => 10, fps = 60000 / 1001 } = {}) {
  const fase = new FasePantalla()
  const deriva = new DerivaReloj()
  const T = 1000 / 60
  const paso = 1000 / fps
  let t = 3
  let corregido = 0
  const esperas: number[] = []
  for (let i = 0; t < s * 1000; i++) {
    const llega = t + tarda(i)
    if (i % 25 === 0) fase.pulso(Math.floor(llega / T) * T)
    fase.imagen(llega)
    if (t > (s - 5) * 1000) esperas.push(T - (llega % T))
    if (con && t - corregido > 400) {
      corregido = t
      const c = fase.corregir()
      if (c) deriva.poner(c)
    }
    t += paso + deriva.campo(paso)
  }
  esperas.sort((a, b) => a - b)
  return { media: esperas.reduce((a, b) => a + b, 0) / esperas.length, minima: esperas[0], maxima: esperas[esperas.length - 1] }
}

describe('la imagen, a tiempo para la pantalla', () => {
  it('sin corregir, la espera recorre el refresco entero', () => {
    const largo = partida(40, { con: false })
    expect(largo.maxima - largo.minima).toBeGreaterThan(4)
  })

  it('corrigiendo, todas llegan un poco antes del refresco, también con imágenes que tardan distinto', () => {
    const fijo = partida(30)
    expect(fijo.media).toBeGreaterThan(2)
    expect(fijo.media).toBeLessThan(5)
    const variable = partida(30, { tarda: (i) => 9 + ((i * 7919) % 100) / 33 })
    expect(variable.minima).toBeGreaterThan(0.5)
    expect(variable.maxima).toBeLessThan(9)
  })

  it('no toca los juegos europeos, a 50', () => {
    const d = new DerivaReloj()
    d.poner({ error: 5, periodo: 1000 / 60 })
    expect(d.campo(20)).toBe(0)
  })

  it('sin refrescos recientes o con pocas imágenes no corrige', () => {
    const f = new FasePantalla()
    for (let i = 0; i < 50; i++) f.imagen(i * 16)
    expect(f.corregir()).toBeNull()
  })
})

describe('cuándo se lee el mando', () => {
  it('a la hora buena o medio fotograma antes o después, y nunca enseguida', () => {
    const paso = 1000 / 60
    for (let ahora = 1000; ahora < 1040; ahora += 0.7) {
      const falta = esperaLectura(ahora, 1012, paso)
      expect(falta).toBeGreaterThanOrEqual(2)
      expect(falta).toBeLessThan(paso / 2 + 2)
      const resto = (((ahora + falta - 1012) % (paso / 2)) + paso / 2) % (paso / 2)
      expect(Math.min(resto, paso / 2 - resto)).toBeLessThan(1e-6)
    }
  })
})
