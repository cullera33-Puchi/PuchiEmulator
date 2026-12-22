import { describe, expect, it } from 'vitest'
import { Adelanto, fotogramasDeAdelanto, MAX_ADELANTO, type NucleoEspejo } from './adelanto'

/**
 * Consola de mentira: su estado es un número que cambia en cada fotograma según lo pulsado (y según todo lo
 * de antes), así que una imagen adelantada con los botones que no son sale distinta.
 */
class Consola {
  valor = 1
  pulsado = 0
  hechos = 0
  cargas = 0
  /** Para el caso de un núcleo que no hace siempre lo mismo */
  azar = 0
  sinMemoria = false
  botones(m: number) {
    this.pulsado = m
  }
  fotograma() {
    this.hechos++
    this.valor = (Math.imul(this.valor, 31) + this.pulsado + 7 + this.azar) | 0
    return true
  }
  video() {
    return { datos: new Uint8Array(new Int32Array(64).fill(this.valor).buffer), ancho: 8, alto: 8 }
  }
  audio() {
    return new Int16Array(400).fill(this.valor & 0x3fff)
  }
  guardarEstado() {
    return this.sinMemoria ? null : new Uint8Array(new Int32Array([this.valor]).buffer.slice(0))
  }
  cargarEstado(d: Uint8Array) {
    this.cargas++
    this.valor = new Int32Array(d.slice().buffer)[0]
    return true
  }
  opcion() {}
  ponerMando() {}
  ponerTrucos() {
    return 0
  }
  descargar() {}
}

const espejoDe = (c: Consola) => c as unknown as NucleoEspejo

describe('adelantar la imagen', () => {
  it('pasa de milisegundos a fotogramas con el ritmo de la consola', () => {
    expect(fotogramasDeAdelanto(0, 16.7)).toBe(0)
    expect(fotogramasDeAdelanto(5, 16.7)).toBe(0)
    expect(fotogramasDeAdelanto(100, 1000 / 60)).toBe(6)
    // Las consolas europeas van a 50: cada fotograma dura 20 ms
    expect(fotogramasDeAdelanto(100, 20)).toBe(5)
    expect(fotogramasDeAdelanto(5000, 16.7)).toBe(MAX_ADELANTO)
  })

  it('enseña justo la imagen de dentro de N fotogramas, también tras cambiar los botones', () => {
    const real = new Consola()
    const espejo = new Consola()
    const a = new Adelanto(espejoDe(espejo), 4)
    // Botones de 200 fotogramas: se pulsan y se sueltan varias veces
    const botones = Array.from({ length: 220 }, (_, t) => (t > 20 && t < 60 ? 1 : t > 90 && t < 93 ? 2 : t > 150 ? 3 : 0))
    const referencia = new Consola()
    const futuro = botones.map((b) => (referencia.botones(b), referencia.fotograma(), referencia.valor))
    for (let t = 0; t < 200; t++) {
      real.botones(botones[t])
      real.fotograma()
      expect(real.valor).toBe(futuro[t])
      const r = a.paso(real, botones[t], () => botones[t])!
      expect(r.hayImagen).toBe(true)
      // Si los botones no cambian en los cuatro siguientes, la imagen es exactamente la que vendrá
      if ([1, 2, 3, 4].every((k) => botones[t + k] === botones[t])) expect(espejo.valor).toBe(futuro[t + 4])
    }
    // Una copia al empezar y una por cada cambio de botones (cuatro en este rato, y la de 150)
    expect(a.correcciones).toBe(6)
    expect(a.desajustes).toBe(0)
    // El resto de fotogramas cuesta uno en el espejo, y no cuatro
    expect(espejo.hechos).toBe(200 - 6 + 6 * 4)
    // El núcleo de verdad nunca carga un estado
    expect(real.cargas).toBe(0)
  })

  it('con turbo, supone el turbo: no corrige en cada cambio', () => {
    const real = new Consola()
    const espejo = new Consola()
    const a = new Adelanto(espejoDe(espejo), 6)
    const turbo = (t: number) => (Math.floor(t / 3) % 2 ? 0 : 1)
    for (let t = 0; t < 100; t++) {
      real.botones(turbo(t))
      real.fotograma()
      a.paso(real, turbo(t), (k) => turbo(t + k))
    }
    expect(a.correcciones).toBe(1)
  })

  it('un botón que cambia o un estado que se carga justo en la comprobación no es un desajuste (v0.86.0)', () => {
    for (let cambio = 40; cambio < 110; cambio++)
      for (const cargar of [false, true]) {
        const real = new Consola()
        const a = new Adelanto(espejoDe(new Consola()), 6)
        for (let t = 0; t < 130; t++) {
          const b = !cargar && t >= cambio ? 1 : 0
          if (cargar && t === cambio) {
            real.valor = 12345
            a.olvidar()
          }
          real.botones(b)
          real.fotograma()
          a.paso(real, b, () => b)
        }
        expect([cambio, a.desajustes, a.correcciones]).toEqual([cambio, 0, 2])
      }
  })

  it('si el espejo se desvía, se da cuenta y vuelve a copiar', () => {
    const real = new Consola()
    const espejo = new Consola()
    const a = new Adelanto(espejoDe(espejo), 3)
    for (let t = 0; t < 300; t++) {
      if (t === 30) espejo.azar = 5
      if (t === 40) espejo.azar = 0
      real.botones(0)
      real.fotograma()
      a.paso(real, 0, () => 0)
    }
    expect(a.desajustes).toBe(1)
    expect(a.correcciones).toBe(2)
    real.fotograma()
    real.fotograma()
    real.fotograma()
    expect(espejo.valor).toBe(real.valor)
  })

  it('al olvidar lo adelantado (estado cargado, otro adelanto) copia en el siguiente', () => {
    const real = new Consola()
    const espejo = new Consola()
    const a = new Adelanto(espejoDe(espejo), 2)
    const paso = () => (real.fotograma(), a.paso(real, 0, () => 0))
    paso()
    paso()
    expect(a.correcciones).toBe(1)
    real.valor = 1234
    a.olvidar()
    paso()
    expect(a.correcciones).toBe(2)
    a.ponerFotogramas(5)
    paso()
    expect(a.correcciones).toBe(3)
    a.ponerFotogramas(5)
    paso()
    expect(a.correcciones).toBe(3)
  })

  it('sin memoria para el estado, no adelanta y lo intenta en el siguiente', () => {
    const real = new Consola()
    const a = new Adelanto(espejoDe(new Consola()), 2)
    real.sinMemoria = true
    expect(a.paso(real, 0, () => 0)).toBeNull()
    real.sinMemoria = false
    expect(a.paso(real, 0, () => 0)).not.toBeNull()
  })

  it('al corregir, el sonido no salta: el cambio se reparte en unos 2 ms', () => {
    const real = new Consola()
    const espejo = new Consola()
    const a = new Adelanto(espejoDe(espejo), 2)
    real.fotograma()
    const uno = a.paso(real, 0, () => 0)!.audio.slice()
    real.botones(1)
    real.fotograma()
    const dos = a.paso(real, 1, () => 1)!.audio
    expect(Math.abs(dos[0] - uno[uno.length - 2])).toBeLessThan(2)
    let mayor = 0
    for (let i = 2; i < dos.length; i += 2) mayor = Math.max(mayor, Math.abs(dos[i] - dos[i - 2]))
    expect(mayor).toBeLessThan(400)
    // Pasado el empalme, el sonido es el del espejo tal cual
    expect(dos[300]).toBe(espejo.valor & 0x3fff)
  })
})
