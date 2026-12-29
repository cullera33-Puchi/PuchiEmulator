import { describe, expect, it } from 'vitest'
import { DerivaReloj, esperaLectura, FasePantalla } from './fasePantalla'

/** Una partida de `s` segundos: el hilo con su reloj a 59,94, la imagen unos ms después y la página que mide y corrige */
function partida(s: number, { con = true, tarda = (_: number) => 10, fps = 60000 / 1001, hz = 60, cada = 1, guardar = true } = {}) {
  const fase = new FasePantalla()
  const deriva = new DerivaReloj()
  const T = 1000 / 60
  const paso = 1000 / fps
  let t = 3
  let corregido = 0
  const esperas: number[] = []
  const refresco = 1000 / hz
  /** El refresco en el que sale cada imagen: lo que se pinta en uno sale en él, y lo que llega después, en el siguiente */
  const salidas: number[] = []
  for (let i = 0; t < s * 1000; i++) {
    const llega = t + tarda(i)
    // Un refresco cualquiera de vez en cuando, par o impar según caiga
    if (i % 29 === 0) fase.pulso(Math.floor((llega - (i % 2) * 9) / refresco) * refresco, refresco)
    if (i % cada === 0) {
      let sale = Math.ceil(llega / refresco)
      if (fase.imagen(llega) && guardar) while (!fase.esBueno(sale * refresco)) sale++
      if (t > (s - 10) * 1000) salidas.push(sale)
      if (t > (s - 5) * 1000) esperas.push(T - (llega % T))
    }
    if (con && t - corregido > 400) {
      corregido = t
      const c = fase.corregir()
      if (c) deriva.poner(c)
    }
    t += paso + deriva.campo(paso)
  }
  const duran = salidas.slice(1).map((x, i) => x - salidas[i])
  esperas.sort((a, b) => a - b)
  return { iguales: duran.filter((d) => d === (hz / 60) * cada).length / duran.length, media: esperas.reduce((a, b) => a + b, 0) / esperas.length, minima: esperas[0], maxima: esperas[esperas.length - 1] }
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

  describe('a 120 (v0.175.0)', () => {
    // Como en el iPhone: unos ms arriba o abajo de una a otra
    const desiguales = (i: number) => 11 + ((i * 7919) % 100) / 20
    it('cada imagen dura dos refrescos, también si unas tardan más que otras', () => {
      expect(partida(40, { hz: 120, tarda: desiguales }).iguales).toBeGreaterThan(0.97)
      expect(partida(40, { hz: 120 }).iguales).toBe(1)
      // Sin esperar a su refresco, unas durarían uno y otras tres
      const mas = (i: number) => 9 + ((i * 7919) % 100) / 11
      expect(partida(40, { hz: 120, tarda: mas }).iguales).toBeGreaterThan(0.9)
      expect(partida(40, { hz: 120, tarda: mas, guardar: false }).iguales).toBeLessThan(0.8)
    })

    it('a 60 sigue igual, y con un juego a 30 imágenes, cuatro refrescos', () => {
      expect(partida(40, { tarda: desiguales }).iguales).toBeGreaterThan(0.97)
      expect(partida(40, { hz: 120, cada: 2, tarda: desiguales }).iguales).toBeGreaterThan(0.95)
    })

    it('un refresco perdido no la confunde, y si la pantalla baja a 60 se adapta', () => {
      const T = 1000 / 60
      const f = new FasePantalla()
      f.pulso(0, T / 2)
      f.pulso(30 * T, T)
      // Sigue a 120: la que llega antes del impar espera al suyo
      f.imagen(30 * T - 3)
      expect(f.imagen(31 * T + 5 - T)).toBe(true)
      f.pulso(60 * T, T)
      f.pulso(90 * T, T)
      f.imagen(90 * T - 3)
      expect(f.imagen(90 * T + 5)).toBe(false)
    })

    it('una imagen que llega justo tarde sale cuanto antes, sin esperar a la siguiente', () => {
      const T = 1000 / 60
      const f = new FasePantalla()
      f.pulso(0, T / 2)
      f.imagen(10 * T - 4)
      // La del refresco 11 llega 2 ms tarde: en el impar. La del 12, a su hora
      expect(f.imagen(11 * T + 2)).toBe(false)
      expect(f.imagen(12 * T - 4)).toBe(false)
      // Y la del 13 que llega 10 ms antes, guardada
      expect(f.imagen(13 * T - 10)).toBe(true)
      expect([f.esBueno(12.5 * T), f.esBueno(13 * T)]).toEqual([false, true])
    })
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
