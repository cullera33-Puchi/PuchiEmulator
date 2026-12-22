import { afterEach, describe, expect, it, vi } from 'vitest'
import { Adelanto, fotogramasDeAdelanto, MAX_ADELANTO, palancaEstable, type NucleoEspejo, type Palancas } from './adelanto'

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
    this.valor = (Math.imul(this.valor, 31) + this.pulsado + 7 + this.azar + this.ejes.reduce((t, v, i) => t + Math.round(v * 100) * (i + 3), 0)) | 0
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
  /** Las palancas cuentan en el estado como los botones (v0.92.0) */
  ejes = [0, 0, 0, 0]
  palanca(x: number, y: number) {
    this.ejes[0] = x
    this.ejes[1] = y
  }
  palancaDerecha(x: number, y: number) {
    this.ejes[2] = x
    this.ejes[3] = y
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

  describe('palancas (PlayStation, v0.92.0)', () => {
    /** Una partida con la palanca de cada fotograma; devuelve en cuáles lo que se ve es lo que vendrá */
    const jugar = (palanca: (t: number) => Palancas, n = 4, total = 200) => {
      const real = new Consola()
      const espejo = new Consola()
      const a = new Adelanto(espejoDe(espejo), n)
      const referencia = new Consola()
      const futuro = Array.from({ length: total + n }, (_, t) => {
        const p = palanca(t)
        referencia.palanca(p[0], p[1])
        referencia.palancaDerecha(p[2], p[3])
        referencia.fotograma()
        return referencia.valor
      })
      const bien: boolean[] = []
      for (let t = 0; t < total; t++) {
        const p = palanca(t)
        real.palanca(p[0], p[1])
        real.palancaDerecha(p[2], p[3])
        real.fotograma()
        expect(a.paso(real, 0, () => 0, p)).not.toBeNull()
        bien.push(espejo.valor === futuro[t + n])
      }
      return { a, bien }
    }

    it('quieta no cuesta nada, y al moverla de golpe se corrige en el mismo fotograma', () => {
      const { a, bien } = jugar((t) => (t < 50 ? [0, 0, 0, 0] : [1, 0, 0, 0]))
      expect(a.correcciones).toBe(2)
      expect(a.desajustes).toBe(0)
      // Solo salen distintas las que se enseñaron antes de saber que se iba a mover
      expect(bien.map((b, t) => (b ? -1 : t)).filter((t) => t >= 0)).toEqual([46, 47, 48, 49])
    })

    it('mientras se mueve no corrige en cada fotograma, y al pararse queda bien', () => {
      const { a, bien } = jugar((t) => (t < 40 ? [0, 0, 0, 0] : t < 100 ? [(t - 39) / 70, 0, 0.5, 0] : [0.9, 0, 0.5, 0]))
      // Al empezar a jugar, al empezar a moverla, una cada doce fotogramas y al parar
      expect(a.correcciones).toBeGreaterThanOrEqual(6)
      expect(a.correcciones).toBeLessThanOrEqual(8)
      // Nunca lo toma por un fallo del núcleo
      expect(a.desajustes).toBe(0)
      expect(bien.slice(103).every(Boolean)).toBe(true)
    })

    it('el temblor del mando no cuenta; el centro y los topes, siempre exactos', () => {
      expect(palancaEstable([0.5, 0.5], [0.52, 0.47])).toEqual([0.5, 0.5])
      expect(palancaEstable([0.5, 0.5], [0.56, 0.5])).toEqual([0.56, 0.5])
      expect(palancaEstable([0.02, -0.98], [0, -1])).toEqual([0, -1])
    })
  })

  describe('lo que tarda corregir (v0.92.0)', () => {
    afterEach(() => vi.restoreAllMocks())

    it('si no cabe, adelanta menos; si después sobra, vuelve a lo pedido', () => {
      let ahora = 0
      let coste = 4
      vi.spyOn(performance, 'now').mockImplementation(() => ahora)
      const real = new Consola()
      const espejo = new Consola()
      const hacer = espejo.fotograma.bind(espejo)
      espejo.fotograma = () => ((ahora += coste), hacer())
      const a = new Adelanto(espejoDe(espejo), 8)
      let t = 0
      // Un botón cada diez fotogramas: diez correcciones cada cien
      const jugar = (fotogramas: number) => {
        for (const fin = t + fotogramas; t < fin; t++) {
          const b = Math.floor(t / 10) % 2
          real.botones(b)
          real.fotograma()
          a.paso(real, b, () => b)
        }
      }
      jugar(400)
      // 8 fotogramas a 4 ms son 32 ms: caben en los dos y medio de margen
      expect([a.fotogramas, a.fotogramasPedidos]).toEqual([8, 8])
      expect(a.msCorregir).toBeCloseTo(32, 0)
      coste = 9
      jugar(600)
      expect(a.fotogramas).toBe(4)
      expect(a.fotogramasPedidos).toBe(8)
      expect(a.msCorregir).toBeLessThan(43)
      // Al pedir otro adelanto, directamente lo que cabe
      a.ponerFotogramas(10)
      expect(a.fotogramas).toBe(4)
      coste = 2
      jugar(2000)
      expect(a.fotogramas).toBe(10)
      expect(a.desajustes).toBe(0)
    })
  })

  it('si los dos núcleos no caben en cada fotograma, dice que no llega; un rato cargado o las correcciones no cuentan (v0.92.0)', () => {
    const real = new Consola()
    const a = new Adelanto(espejoDe(new Consola()), 4)
    const pasos = (n: number, ms: number, boton = 0) => {
      for (let i = 0; i < n; i++) {
        const b = boton && i % 2 ? boton : 0
        real.botones(b)
        real.fotograma()
        a.paso(real, b, () => b)
        if (a.noLlega(ms)) return i
      }
      return null
    }
    expect(pasos(600, 9)).toBeNull()
    // Dos segundos por encima y vuelve a caber
    expect(pasos(120, 22)).toBeNull()
    expect(pasos(600, 9)).toBeNull()
    // Un botón en cada fotograma: todo son correcciones, largas, y no cuentan
    expect(pasos(600, 40, 1)).toBeNull()
    expect(pasos(600, 22)).toBeGreaterThan(200)
  })

  it('de lo que se repite solo se dibuja lo último, y se copia lo que no va en el estado (v0.92.0)', () => {
    const real = new Consola()
    const espejo = new Consola()
    const saltos: boolean[] = []
    let saltando = false
    let copias = 0
    const hacer = espejo.fotograma.bind(espejo)
    espejo.fotograma = () => (saltos.push(saltando), hacer() && !saltando)
    const conExtras = Object.assign(espejo, {
      saltarImagen: (si: boolean) => (saltando = si),
      completarCopia: (de: unknown) => {
        expect(de).toBe(real)
        copias++
      },
    })
    const a = new Adelanto(espejoDe(conExtras), 4)
    const paso = (b: number) => (real.botones(b), real.fotograma(), a.paso(real, b, () => b))
    expect(paso(0)?.hayImagen).toBe(true)
    expect(saltos).toEqual([true, true, true, false])
    expect(paso(0)?.hayImagen).toBe(true)
    expect(saltos.length).toBe(5)
    expect(saltos[4]).toBe(false)
    expect(paso(1)?.hayImagen).toBe(true)
    expect(saltos.slice(5)).toEqual([true, true, true, false])
    expect(copias).toBe(2)
  })
})
