import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { VistasPagina } from './imagenesVistas'
import type { Motor, PeticionFotogramas, ResultadoFotogramas } from './motor'
import { horaComun, MAX_DEUDA, MAX_IMAGENES_EN_VUELO, MS_SIN_PULSO, RitmoPropio } from './ritmoPropio'
import { Termometro } from './termometro'

// La tanda siguiente va con setTimeout, que mueve el reloj de prueba, salvo donde se ponga otra cosa
const seguirDePrueba = vi.hoisted(() => ({ crear: null as ((alSeguir: () => void) => unknown) | null }))
vi.mock('./seguir', () => ({ crearSeguir: (alSeguir: () => void) => seguirDePrueba.crear?.(alSeguir) ?? null }))

/** Motor de mentira: cuenta los fotogramas que le piden y no pinta nada */
function motorDePrueba() {
  const peticiones: PeticionFotogramas[] = []
  const motor = {
    ponerAhorro() {},
    fotogramas(p: PeticionFotogramas): ResultadoFotogramas {
      peticiones.push(p)
      return { hechos: p.n, audio: new Int16Array(0), imagenes: null, rebobinado: [], msTrabajo: 1, msPintar: 0 }
    },
  } as unknown as Motor
  const total = () => peticiones.reduce((s, p) => s + p.n, 0)
  return { motor, peticiones, total }
}

const entrada = { mascara: 0, turbo: 0, correr: 0, extra: 0 }

describe('ritmo propio del hilo', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
  })
  afterEach(() => {
    vi.useRealTimers()
    seguirDePrueba.crear = null
    vi.restoreAllMocks()
  })

  it('con el reloj, hace los fotogramas de la consola (60 por segundo)', () => {
    const { motor, total } = motorDePrueba()
    const r = new RitmoPropio(motor, 60, 48000, () => undefined)
    r.arrancar(entrada, 1, false)
    vi.advanceTimersByTime(1000)
    expect(total()).toBeGreaterThanOrEqual(59)
    expect(total()).toBeLessThanOrEqual(61)
    expect(r.tomarMedida().pulsos).toBe(0)
    r.cerrar()
  })

  it.each([50, 59.94, 60])('a %f por segundo, el hilo despierta una vez por fotograma y a su hora (v0.138.0)', (fps) => {
    // Como en Safari: la espera, en milisegundos enteros y nunca de menos de 4 si viene de otra
    let ahora = 1000
    let cola: { cuando: number; f: () => void } | null = null
    vi.spyOn(performance, 'now').mockImplementation(() => ahora)
    vi.stubGlobal('setTimeout', (f: () => void, ms: number) => ((cola = { cuando: ahora + Math.max(4, Math.trunc(ms)), f }), 1))
    vi.stubGlobal('clearTimeout', () => (cola = null))
    const { motor, total } = motorDePrueba()
    const horas: number[] = []
    const hacer = motor.fotogramas.bind(motor)
    motor.fotogramas = (p) => {
      horas.push(ahora)
      ahora += 7.3
      return hacer(p)
    }
    const r = new RitmoPropio(motor, fps, 48000, () => undefined)
    r.arrancar(entrada, 1, false)
    let despertares = 0
    while (ahora < 11_000) {
      const { cuando, f } = cola!
      cola = null
      ahora = Math.max(ahora, cuando)
      despertares++
      f()
    }
    const m = r.tomarMedida()
    r.cerrar()
    vi.unstubAllGlobals()
    expect(Math.abs(total() - fps * 10)).toBeLessThanOrEqual(2)
    expect(m.enBalde).toBeLessThanOrEqual(2)
    expect(despertares).toBeLessThanOrEqual(total() + 2)
    // Cada fotograma, a medio milisegundo de su hora como mucho; antes, 3,5 ms tarde de media
    const tarde = horas.map((h, i) => Math.abs(h - 1000 - ((i + 1) * 1000) / fps))
    expect(Math.max(...tarde)).toBeLessThan(0.51)
  })

  /** Consola de campo a campo (GameCube) que tarda `coste` ms, con un hilo que pierde `hueco` ms cada vez que cede */
  function correrAtrasada(coste: number, hueco: number, segundos: number) {
    const { motor, total } = motorDePrueba()
    Object.assign(motor, { unoConDeuda: true })
    const hacer = motor.fotogramas.bind(motor)
    let reloj = performance.now()
    vi.spyOn(performance, 'now').mockImplementation(() => reloj)
    motor.fotogramas = (p) => {
      reloj += coste
      return hacer(p)
    }
    let pendiente: number | null = null
    let seguir = () => {}
    seguirDePrueba.crear = (f) => {
      seguir = f
      return { via: 'atomics', pedir: (ms: number) => (pendiente = ms), cerrar: () => {} }
    }
    const r = new RitmoPropio(motor, 60, 48000, () => undefined)
    const fin = reloj + segundos * 1000
    r.arrancar(entrada, 1, false)
    while (reloj < fin) {
      if (pendiente === null) {
        reloj += 1
        vi.advanceTimersByTime(1)
        continue
      }
      reloj += pendiente + hueco
      pendiente = null
      seguir()
    }
    const m = r.tomarMedida()
    r.cerrar()
    return { porSegundo: total() / segundos, m }
  }

  it('atrasado, sigue sin perder tiempo entre campos y lo mide (F-Zero GX, v0.81.22)', () => {
    // 16,5 ms por campo y 5 perdidos al ceder: las 46 imágenes por segundo del registro del usuario
    const antes = correrAtrasada(16.5, 5, 5)
    expect(antes.porSegundo).toBeGreaterThan(45)
    expect(antes.porSegundo).toBeLessThan(48)
    expect(antes.m.huecoSeguidas / antes.m.seguidas).toBeCloseTo(5, 0)
    // Con 0,1 ms, llega a las 60
    const ahora = correrAtrasada(16.5, 0.1, 5)
    expect(ahora.porSegundo).toBeGreaterThan(59)
    expect(ahora.m.perdidos).toBe(0)
    expect(ahora.m.via).toBe('atomics')
  })

  it('al pulso de la pantalla, solo los que manda la página, y el reloj no añade ninguno', () => {
    const { motor, total } = motorDePrueba()
    const r = new RitmoPropio(motor, 59.73, 48000, () => undefined)
    r.arrancar(entrada, 1, false)
    const antes = total()
    // Un pulso por refresco de 60 Hz, durante un segundo
    for (let i = 0; i < 60; i++) {
      vi.advanceTimersByTime(1000 / 60)
      r.pulso(1, 60 / 59.73)
    }
    // Lo que hizo el reloj antes del primer pulso, y después solo los 60 del pulso
    expect(total() - antes).toBeLessThanOrEqual(61)
    expect(total() - antes).toBeGreaterThanOrEqual(60)
    expect(r.tomarMedida().pulsos).toBe(60)
    r.cerrar()
  })

  it('sin pulsos, vuelve al reloj desde el último pulso', () => {
    const { motor, total } = motorDePrueba()
    const r = new RitmoPropio(motor, 60, 48000, () => undefined)
    r.arrancar(entrada, 1, false)
    for (let i = 0; i < 10; i++) {
      vi.advanceTimersByTime(1000 / 60)
      r.pulso(1, 1)
    }
    const conPulso = total()
    // La página deja de mandar pulsos: tras el margen, el reloj sigue (unos 60 por segundo)
    vi.advanceTimersByTime(1000)
    const despues = total() - conPulso
    expect(despues).toBeGreaterThanOrEqual(60 - Math.ceil((MS_SIN_PULSO * 60) / 1000) - 1)
    expect(despues).toBeLessThanOrEqual(61)
    r.cerrar()
  })

  it('con avance rápido, no pide sonido ni lo manda; al volver a normal, sí (v0.46.0)', () => {
    const { motor, peticiones } = motorDePrueba()
    const enviar = vi.fn()
    const r = new RitmoPropio(motor, 60, 48000, () => undefined)
    r.ponerSonido({ atender: vi.fn(), ponerMinimo: vi.fn(), enviar, vaciar: vi.fn(), cerrar: vi.fn() } as unknown as Parameters<RitmoPropio['ponerSonido']>[0])
    r.arrancar(entrada, 2, false)
    vi.advanceTimersByTime(500)
    expect(peticiones.length).toBeGreaterThan(0)
    expect(peticiones.every((p) => p.sinSonido)).toBe(true)
    expect(enviar).not.toHaveBeenCalled()
    peticiones.length = 0
    r.ponerVelocidad(1)
    vi.advanceTimersByTime(500)
    expect(peticiones.some((p) => !p.sinSonido)).toBe(true)
    expect(enviar).toHaveBeenCalled()
    r.cerrar()
  })

  it('en cámara lenta hace la mitad o la cuarta parte de los fotogramas, de uno en uno y con su imagen; a x0,5 suena y a x0,25 no (v0.82.1)', () => {
    for (const [v, esperados] of [[0.5, 30], [0.25, 15]] as const) {
      const { motor, peticiones, total } = motorDePrueba()
      const enviar = vi.fn()
      const r = new RitmoPropio(motor, 60, 48000, () => undefined)
      r.ponerSonido({ atender: vi.fn(), ponerMinimo: vi.fn(), enviar, vaciar: vi.fn(), cerrar: vi.fn(), tomarMedida: vi.fn() } as unknown as Parameters<RitmoPropio['ponerSonido']>[0])
      r.arrancar(entrada, 1, false)
      // Venía al pulso de la pantalla, a velocidad normal
      for (let i = 0; i < 30; i++) {
        vi.advanceTimersByTime(1000 / 60)
        r.pulso(1, 1)
      }
      peticiones.length = 0
      enviar.mockClear()
      r.ponerVelocidad(v)
      vi.advanceTimersByTime(1000)
      expect(Math.abs(total() - esperados)).toBeLessThanOrEqual(1)
      expect(peticiones.every((p) => p.n === 1 && !p.sinImagen)).toBe(true)
      expect(peticiones.every((p) => p.sinSonido === (v < 0.5))).toBe(true)
      // El sonido, a la mitad de su frecuencia: llena la cola al mismo ritmo que se vacía
      if (v === 0.5) expect(enviar.mock.calls.every(([, f]) => f === 24000)).toBe(true)
      else expect(enviar).not.toHaveBeenCalled()
      // Al volver a lo normal, los pulsos cuentan desde el primero: lo hecho en cámara lenta no se descuenta
      r.ponerVelocidad(1)
      peticiones.length = 0
      for (let i = 0; i < 60; i++) {
        vi.advanceTimersByTime(1000 / 60)
        r.pulso(1, 1)
      }
      expect(Math.abs(total() - 60)).toBeLessThanOrEqual(1)
      expect(r.tomarMedida().perdidos).toBe(0)
      r.cerrar()
    }
  })

  it('en cámara lenta, un parón en GameCube no deja fotogramas a medias en la cuenta (v0.82.1)', () => {
    const { motor, peticiones } = motorDePrueba()
    Object.assign(motor, { unoConDeuda: true })
    const r = new RitmoPropio(motor, 60, 48000, () => undefined)
    r.arrancar(entrada, 0.25, false)
    vi.advanceTimersByTime(200)
    // La página y el hilo se paran un segundo entero: el reloj avanza sin que corra ningún temporizador
    const ahora = performance.now()
    vi.spyOn(performance, 'now').mockImplementation(() => ahora + 1000 + (Date.now() % 1))
    vi.advanceTimersByTime(500)
    expect(peticiones.every((p) => Number.isInteger(p.n))).toBe(true)
    r.cerrar()
  })

  it('un pulso con demasiados fotogramas se recorta y lo demás se cuenta como perdido', () => {
    const { motor, peticiones } = motorDePrueba()
    const r = new RitmoPropio(motor, 60, 48000, () => undefined)
    r.arrancar(entrada, 1, false)
    peticiones.length = 0
    r.pulso(10, 1)
    expect(peticiones.at(-1)?.n).toBe(4)
    expect(r.tomarMedida().perdidos).toBe(6)
    r.cerrar()
  })

  it('los pulsos viejos (amontonados en la cola mientras el hilo iba atrasado) se descartan (v0.43.0)', () => {
    const { motor, total } = motorDePrueba()
    const r = new RitmoPropio(motor, 60, 48000, () => undefined)
    r.arrancar(entrada, 1, false)
    // El primero marca el retraso normal (aquí, con los relojes desfasados 500 ms: no importa)
    r.pulso(1, 1, horaComun() - 500)
    const antes = total()
    r.pulso(1, 1, horaComun() - 500 - MS_SIN_PULSO - 50)
    r.pulso(1, 1, horaComun() - 500 - MS_SIN_PULSO - 30)
    expect(total()).toBe(antes)
    r.pulso(1, 1, horaComun() - 500)
    expect(total()).toBe(antes + 1)
    r.cerrar()
  })

  it('sin confirmar las imágenes, deja de pintar y sigue el juego; al confirmar, vuelve a pintar (v0.43.0)', () => {
    const pedidas: boolean[] = []
    const motor = {
      ponerAhorro() {},
      fotogramas(p: PeticionFotogramas): ResultadoFotogramas {
        pedidas.push(!p.sinImagen)
        const imagenes = p.sinImagen ? null : { imagen: { close() {} } as unknown as ImageBitmap, ancho: 1, alto: 1 }
        return { hechos: p.n, audio: new Int16Array(0), imagenes, rebobinado: [], msTrabajo: 1, msPintar: 0 }
      },
    } as unknown as Motor
    let recibidas = 0
    const r = new RitmoPropio(motor, 60, 48000, (e) => e.evento === 'imagen' && recibidas++)
    r.arrancar(entrada, 1, false)
    for (let i = 0; i < 10; i++) r.pulso(1, 1, horaComun())
    expect(recibidas).toBe(MAX_IMAGENES_EN_VUELO)
    expect(pedidas.length).toBe(10)
    r.imagenVista()
    r.pulso(1, 1, horaComun())
    expect(recibidas).toBe(MAX_IMAGENES_EN_VUELO + 1)
    // Si la página no contesta en un segundo, se prueba con otra (el reloj sigue, sin pulsos): una por segundo
    const antes = recibidas
    vi.advanceTimersByTime(1100)
    expect(recibidas).toBe(antes + 1)
    r.cerrar()
  })

  it('si la página se salta varios refrescos, el reloj sigue enseguida y no se pierde ningún fotograma (v0.49.0)', () => {
    const { motor, total } = motorDePrueba()
    const r = new RitmoPropio(motor, 60, 48000, () => undefined)
    r.arrancar(entrada, 1, false)
    for (let i = 0; i < 30; i++) {
      vi.advanceTimersByTime(1000 / 60)
      r.pulso(1, 1)
    }
    const antes = total()
    // Cinco refrescos sin pulso (83 ms): la página no los cuenta y sigue con uno
    vi.advanceTimersByTime((1000 / 60) * 6)
    r.pulso(1, 1)
    for (let i = 0; i < 30; i++) {
      vi.advanceTimersByTime(1000 / 60)
      r.pulso(1, 1)
    }
    // 36 refrescos en total, uno arriba o abajo; antes se perdían los cinco
    expect(total() - antes).toBeGreaterThanOrEqual(35)
    expect(total() - antes).toBeLessThanOrEqual(37)
    const m = r.tomarMedida()
    expect(m.relevos).toBe(1)
    expect(m.perdidos).toBe(0)
    r.cerrar()
  })

  it('los pulsos que llegan tarde, después de que el reloj haya seguido, no se hacen dos veces (v0.49.0)', () => {
    const { motor, total } = motorDePrueba()
    const r = new RitmoPropio(motor, 60, 48000, () => undefined)
    r.arrancar(entrada, 1, false)
    for (let i = 0; i < 30; i++) {
      vi.advanceTimersByTime(1000 / 60)
      r.pulso(1, 1)
    }
    const antes = total()
    // Tres refrescos cuyos pulsos llegan juntos, tarde: el reloj ya ha hecho esos fotogramas
    vi.advanceTimersByTime(50)
    const delReloj = total() - antes
    expect(delReloj).toBeGreaterThanOrEqual(2)
    r.pulso(1, 1)
    r.pulso(1, 1)
    r.pulso(1, 1)
    expect(total() - antes).toBe(Math.max(delReloj, 3))
    r.cerrar()
  })

  it('con un núcleo que va sobrado, recupera más de 4 fotogramas seguidos sin perderlos (v0.49.0)', () => {
    const { motor, peticiones } = motorDePrueba()
    const r = new RitmoPropio(motor, 60, 48000, () => undefined)
    r.arrancar(entrada, 1, false)
    // Unos cuantos pulsos para medir lo que tarda: 1 ms por fotograma
    for (let i = 0; i < 10; i++) {
      vi.advanceTimersByTime(1000 / 60)
      r.pulso(1, 1)
    }
    r.tomarMedida()
    r.pulso(8, 1)
    expect(peticiones.at(-1)?.n).toBe(8)
    expect(r.tomarMedida().perdidos).toBe(0)
    r.cerrar()
  })

  /**
   * Bucle de eventos simulado a mano (v0.70.0): el reloj solo avanza con el trabajo del motor y con las
   * esperas de setTimeout, como en el hilo. `ms()` es lo que tarda cada fotograma (Manhunt 2: 23 ms con 20
   * de la consola)
   */
  function simulacion(ms: () => number, puedeAdelantar: boolean, unoSiAtrasado = puedeAdelantar, unoConDeuda = false) {
    vi.useRealTimers()
    let reloj = 1000
    let pendiente: { fn: () => void; ms: number } | null = null
    vi.spyOn(performance, 'now').mockImplementation(() => reloj)
    vi.stubGlobal('setTimeout', (fn: () => void, espera: number) => {
      pendiente = { fn, ms: espera }
      return 1
    })
    vi.stubGlobal('clearTimeout', () => {
      pendiente = null
    })
    const peticiones: PeticionFotogramas[] = []
    const motor = {
      ponerAhorro() {},
      puedeAdelantar,
      unoSiAtrasado,
      unoConDeuda,
      fotogramas(p: PeticionFotogramas): ResultadoFotogramas {
        peticiones.push(p)
        reloj += ms() * p.n
        return { hechos: p.n, audio: new Int16Array(0), imagenes: null, rebobinado: [], msTrabajo: ms() * p.n, msPintar: 0 }
      },
    } as unknown as Motor
    const avanzar = (total: number) => {
      const fin = reloj + total
      while (reloj < fin && pendiente) {
        const p: { fn: () => void; ms: number } = pendiente
        pendiente = null
        // Como mínimo una centésima de milisegundo: con 60 por segundo, el paso no es exacto y una espera de
        // 1e-13 ms no movía el reloj
        reloj += Math.max(0.01, p.ms)
        p.fn()
      }
    }
    const gastar = (t: number) => void (reloj += t)
    return { motor, peticiones, avanzar, gastar }
  }

  it('con el juego atrasado y un núcleo que adelanta un fotograma, tandas de uno (una imagen por fotograma) al mismo ritmo (v0.70.0)', () => {
    const { motor, peticiones, avanzar } = simulacion(() => 23, true)
    const r = new RitmoPropio(motor, 50, 48000, () => undefined)
    r.arrancar(entrada, 1, false)
    avanzar(3000)
    r.tomarMedida()
    const antes = peticiones.length
    avanzar(4000)
    const nuevas = peticiones.slice(antes)
    const m = r.tomarMedida()
    // Todas de un fotograma, pidiendo el siguiente por adelantado
    expect(nuevas.length).toBeGreaterThan(100)
    expect(nuevas.every((p) => p.n === 1 && p.adelantar === true)).toBe(true)
    expect(m.adelantados).toBe(m.fotogramas)
    // El juego, a lo que da el núcleo (1000 / 23, unos 43 por segundo); el resto se pierde
    const porSegundo = m.fotogramas / (m.ms / 1000)
    expect(porSegundo).toBeGreaterThan(42)
    expect(porSegundo).toBeLessThan(44)
    expect(m.tandas).toBe(m.fotogramas)
    r.cerrar()
  })

  it('sin poder adelantar, el juego atrasado sigue con tandas de 4 fotogramas, como antes (v0.70.0)', () => {
    const { motor, peticiones, avanzar } = simulacion(() => 23, false)
    const r = new RitmoPropio(motor, 50, 48000, () => undefined)
    r.arrancar(entrada, 1, false)
    avanzar(5000)
    expect(peticiones.slice(-20).every((p) => p.n === 4 && !p.adelantar)).toBe(true)
    r.cerrar()
  })

  /**
   * Nintendo 3DS (v0.199.0): el juego tarda `ms()` por fotograma y la tarjeta gráfica acaba la imagen 5 ms después; mandarla antes
   * espera a que esté, como en Safari
   */
  function conTarjeta(ms: () => number, imagenRetenible: boolean) {
    const s = simulacion(ms, false, false, true)
    let lista = 0
    let turno = 0
    const enviadas: number[] = []
    const hacer = s.motor.fotogramas.bind(s.motor)
    Object.assign(s.motor, {
      imagenRetenible,
      fotogramas(p: PeticionFotogramas): ResultadoFotogramas {
        const r = hacer(p)
        lista = performance.now() + 5
        return { ...r, imagenes: { imagen: { n: ++turno, lista, close() {} } } as unknown as ResultadoFotogramas['imagenes'], causas: { msTraducir: 2 } }
      },
    })
    const r: RitmoPropio = new RitmoPropio(s.motor, 60, 48000, (e) => {
      if (e.evento !== 'imagen') return
      const i = e.imagenes.imagen as unknown as { n: number; lista: number }
      s.gastar(Math.max(0, i.lista - performance.now()))
      enviadas.push(i.n)
      r.imagenVista()
    })
    return { ...s, r, enviadas }
  }

  it('con el juego justo de tiempo, la imagen se manda detrás del fotograma siguiente y no se pierde ninguno (v0.199.0)', () => {
    // 13 ms de juego y 5 de tarjeta gráfica: uno detrás de otro no caben en 16,7
    const antes = conTarjeta(() => 13, false)
    antes.r.arrancar(entrada, 1, false)
    antes.avanzar(1000)
    antes.r.tomarMedida()
    antes.avanzar(4000)
    const a = antes.r.tomarMedida()
    expect(a.fotogramas / (a.ms / 1000)).toBeLessThan(57)
    expect(a.perdidos).toBeGreaterThan(10)
    expect(a.retenidas).toBe(0)
    antes.r.cerrar()

    const ahora = conTarjeta(() => 13, true)
    ahora.r.arrancar(entrada, 1, false)
    ahora.avanzar(1000)
    ahora.r.tomarMedida()
    ahora.avanzar(4000)
    const m = ahora.r.tomarMedida()
    expect(m.perdidos).toBe(0)
    expect(m.fotogramas / (m.ms / 1000)).toBeGreaterThan(59.5)
    expect(m.retenidas).toBeGreaterThan(0)
    expect(m.imagenes).toBeGreaterThanOrEqual(m.fotogramas - 1)
    // En su orden y sin saltarse ninguna; al parar, también la última
    ahora.r.parar()
    expect(ahora.enviadas).toEqual(ahora.enviadas.map((_, i) => i + 1))
    ahora.r.cerrar()
  })

  it('con tiempo de sobra la imagen se manda al momento, y las tandas lentas quedan apuntadas con su causa (v0.199.0)', () => {
    let k = 0
    // Se pregunta dos veces por fotograma: el 51 es el lento
    const { r, avanzar } = conTarjeta(() => (Math.ceil(++k / 2) === 51 ? 90 : 6), true)
    r.arrancar(entrada, 1, false)
    avanzar(700)
    expect(r.tomarMedida().retenidas).toBe(0)
    avanzar(1000)
    const m = r.tomarMedida()
    expect(m.peores).toMatch(/9[0-9] ms: juego 90, .*msTraducir 2/)
    expect(m.perdidos).toBe(0)
    // Recuperado el retraso, otra vez al momento
    avanzar(1000)
    expect(r.tomarMedida().retenidas).toBe(0)
    r.cerrar()
  })

  it('GameCube: sin adelantar, el juego algo atrasado pasa a tandas de un campo, cada una con su imagen (v0.81.10)', () => {
    // F-Zero GX: la consola a unos 17,5 ms por campo con 16,7 de margen
    const { motor, peticiones, avanzar } = simulacion(() => 17.5, false, true)
    const r = new RitmoPropio(motor, 60, 48000, () => undefined)
    r.arrancar(entrada, 1, false)
    avanzar(3000)
    r.tomarMedida()
    const antes = peticiones.length
    avanzar(4000)
    const nuevas = peticiones.slice(antes)
    const m = r.tomarMedida()
    expect(nuevas.length).toBeGreaterThan(150)
    expect(nuevas.every((p) => p.n === 1 && !p.adelantar)).toBe(true)
    expect(m.deUno).toBe(m.fotogramas)
    expect(m.adelantados).toBe(0)
    expect(m.tandas).toBe(m.fotogramas)
    // El juego, a lo que da la consola (unos 57 campos por segundo)
    const porSegundo = m.fotogramas / (m.ms / 1000)
    expect(porSegundo).toBeGreaterThan(55)
    expect(porSegundo).toBeLessThan(58)
    r.cerrar()
  })

  /**
   * Campos de F-Zero GX en el iPhone (registro de la v0.81.11): de media por debajo del paso (15,7 ms de 16,7),
   * con campos de unos 20 ms y dos parones de 90 ms por segundo
   */
  const camposFZero = () => {
    const tanda = Array.from({ length: 60 }, (_, i) => (i === 15 || i === 45 ? 90 : i % 7 === 3 ? 20 : 12))
    let i = 0
    let actual = tanda[0]
    // El coste de cada campo se pide dos veces (para el reloj y para la medida): cambia cada dos llamadas
    let llamadas = 0
    return () => {
      if (llamadas++ % 2 === 0) actual = tanda[i++ % tanda.length]
      return actual
    }
  }

  it('GameCube: con el coste medio por debajo del paso y campos lentos sueltos, el retraso se recupera y el juego va a su velocidad, un campo por tanda (v0.81.12)', () => {
    const { motor, peticiones, avanzar } = simulacion(camposFZero(), false, true, true)
    const r = new RitmoPropio(motor, 59.94, 48000, () => undefined)
    r.arrancar(entrada, 1, false)
    avanzar(2000)
    r.tomarMedida()
    const antes = peticiones.length
    avanzar(10000)
    const nuevas = peticiones.slice(antes)
    const m = r.tomarMedida()
    expect(nuevas.every((p) => p.n === 1 && !p.adelantar)).toBe(true)
    expect(m.tandas).toBe(m.fotogramas)
    expect(m.imagenes).toBe(0) // la simulación no pinta; cada tanda pediría su imagen
    // Cada parón de 90 ms son 5,4 campos, dentro de MAX_DEUDA: se recuperan todos
    expect(m.perdidos).toBe(0)
    const porSegundo = m.fotogramas / (m.ms / 1000)
    expect(porSegundo).toBeGreaterThan(59.5)
    expect(porSegundo).toBeLessThan(60.4)
    r.cerrar()
  })

  it('GameCube: antes, con el retraso tirado en las tandas de uno, el mismo juego iba más lento (v0.81.11)', () => {
    const { motor, avanzar } = simulacion(camposFZero(), false, true, false)
    const r = new RitmoPropio(motor, 59.94, 48000, () => undefined)
    r.arrancar(entrada, 1, false)
    avanzar(2000)
    r.tomarMedida()
    avanzar(10000)
    const m = r.tomarMedida()
    // Unos 53 campos por segundo, como en el registro del usuario con la v0.81.11 (52 a 54)
    expect(m.perdidos).toBeGreaterThan(0)
    expect(m.fotogramas / (m.ms / 1000)).toBeLessThan(55)
    r.cerrar()
  })

  it('GameCube: un parón largo solo hace perder lo que pasa de MAX_DEUDA campos (v0.81.12)', () => {
    let coste = 14
    const { motor, avanzar } = simulacion(() => coste, false, true, true)
    const r = new RitmoPropio(motor, 60, 48000, () => undefined)
    r.arrancar(entrada, 1, false)
    avanzar(1000)
    r.tomarMedida()
    coste = 150
    avanzar(1)
    coste = 14
    avanzar(3000)
    const m = r.tomarMedida()
    // 150 ms son 9 campos: se recuperan MAX_DEUDA y se pierden los otros
    expect(m.perdidos).toBeGreaterThanOrEqual(9 - MAX_DEUDA - 1)
    expect(m.perdidos).toBeLessThanOrEqual(9 - MAX_DEUDA + 1)
    expect(m.deUno).toBeGreaterThan(0)
    r.cerrar()
  })

  it('GameCube con avance rápido: campo a campo, tan rápido como pueda el núcleo, sin campos perdidos y unas 30 imágenes por segundo (v0.81.15)', () => {
    const { motor, peticiones, avanzar } = simulacion(() => 10, false, true, true)
    // Imagen cuando se pide (como el núcleo de GameCube)
    const fotogramas = motor.fotogramas.bind(motor)
    motor.fotogramas = (p: PeticionFotogramas) => ({ ...fotogramas(p), imagenes: p.sinImagen ? null : ({ imagen: {} } as unknown as ResultadoFotogramas['imagenes']) })
    const r = new RitmoPropio(motor, 60, 48000, () => undefined)
    r.arrancar(entrada, 2, true)
    avanzar(1000)
    r.tomarMedida()
    const antes = peticiones.length
    // La página confirma cada imagen al momento
    for (let i = 0; i < 300; i++) {
      avanzar(10)
      r.imagenVista()
    }
    const m = r.tomarMedida()
    expect(peticiones.slice(antes).every((p) => p.n === 1 && p.sinSonido === true)).toBe(true)
    // x2 serían 120 campos por segundo; el núcleo da 100 (10 ms cada uno). Antes, tandas de hasta 8 campos
    const porSegundo = m.fotogramas / (m.ms / 1000)
    expect(porSegundo).toBeGreaterThan(95)
    expect(porSegundo).toBeLessThan(101)
    expect(m.perdidos).toBe(0)
    const imagenes = m.imagenes / (m.ms / 1000)
    expect(imagenes).toBeGreaterThan(24)
    expect(imagenes).toBeLessThanOrEqual(31)
    r.cerrar()
  })

  it('con el juego a su velocidad no se adelanta nada; si se atrasa, sí, y al recuperarse vuelve a lo normal (v0.70.0)', () => {
    let coste = 12
    const { motor, peticiones, avanzar } = simulacion(() => coste, true)
    const r = new RitmoPropio(motor, 50, 48000, () => undefined)
    r.arrancar(entrada, 1, false)
    avanzar(3000)
    expect(peticiones.some((p) => p.adelantar)).toBe(false)
    expect(r.tomarMedida().perdidos).toBe(0)
    // Una pausa suelta de 120 ms: se recupera como siempre (hasta 4 seguidos), sin pasar a adelantar
    coste = 120
    avanzar(1)
    coste = 12
    avanzar(1000)
    expect(peticiones.some((p) => p.adelantar)).toBe(false)
    expect(peticiones.some((p) => p.n === 4)).toBe(true)
    // Atrasado de verdad, aunque sea un 5 % más lento que la consola: pasa a tandas de uno
    coste = 21
    avanzar(8000)
    expect(peticiones.slice(-20).every((p) => p.n === 1 && p.adelantar)).toBe(true)
    // Vuelve a ir sobrado: deja de adelantar en cuanto no pierde fotogramas en 2 s
    coste = 12
    avanzar(3000)
    expect(peticiones.slice(-20).some((p) => p.adelantar)).toBe(false)
    // Si recae al poco, se queda más tiempo así: salir y volver a entrar cuesta fotogramas cada vez (v0.133.0)
    coste = 21
    avanzar(8000)
    expect(peticiones.slice(-20).every((p) => p.adelantar)).toBe(true)
    coste = 12
    avanzar(2500)
    expect(peticiones.slice(-5).every((p) => p.adelantar)).toBe(true)
    avanzar(3000)
    expect(peticiones.slice(-20).some((p) => p.adelantar)).toBe(false)
    // Con avance rápido nunca se adelanta
    coste = 23
    r.ponerVelocidad(2)
    avanzar(4000)
    expect(peticiones.slice(-20).some((p) => p.adelantar)).toBe(false)
    r.cerrar()
  })

  it('con un núcleo asíncrono (PS Vita), una tanda no empieza hasta que acaba la anterior, y va al ritmo de la consola (v0.94.0)', async () => {
    let enMarcha = 0
    let maximo = 0
    let total = 0
    let tarda = 5
    const motor = {
      ponerAhorro() {},
      asincrono: true,
      fotogramas: () => {
        throw new Error('no se usa')
      },
      fotogramasAsync: async (p: PeticionFotogramas) => {
        maximo = Math.max(maximo, ++enMarcha)
        await new Promise((r) => setTimeout(r, tarda * p.n))
        enMarcha--
        total += p.n
        return { hechos: p.n, audio: new Int16Array(0), imagenes: null, rebobinado: [], msTrabajo: tarda, msPintar: 0 }
      },
    } as unknown as Motor
    const eventos: string[] = []
    const r = new RitmoPropio(motor, 60, 48000, (e) => eventos.push(e.evento))
    r.arrancar(entrada, 1, false)
    await vi.advanceTimersByTimeAsync(1000)
    expect(total).toBeGreaterThanOrEqual(57)
    expect(total).toBeLessThanOrEqual(61)
    // Parar y seguir con una tanda en marcha no deja dos bucles
    tarda = 30
    await vi.advanceTimersByTimeAsync(20)
    r.parar()
    r.arrancar(entrada, 1, false)
    r.parar()
    r.arrancar(entrada, 1, false)
    tarda = 5
    total = 0
    await vi.advanceTimersByTimeAsync(1000)
    expect(total).toBeGreaterThanOrEqual(55)
    expect(total).toBeLessThanOrEqual(62)
    expect(maximo).toBe(1)
    // Parado, nada más
    r.parar()
    await vi.advanceTimersByTimeAsync(100)
    total = 0
    await vi.advanceTimersByTimeAsync(500)
    expect(total).toBe(0)
    expect(eventos).toEqual([])
    r.cerrar()
  })

  it('un fallo de un núcleo asíncrono para el ritmo y se dice (v0.94.0)', async () => {
    const motor = { ponerAhorro() {}, asincrono: true, fotogramasAsync: () => Promise.reject(new Error('se ha roto')) } as unknown as Motor
    const eventos: unknown[] = []
    const r = new RitmoPropio(motor, 60, 48000, (e) => eventos.push(e))
    r.arrancar(entrada, 1, false)
    await vi.advanceTimersByTimeAsync(200)
    expect(eventos).toEqual([{ evento: 'fallo', mensaje: 'se ha roto' }])
    r.cerrar()
  })

  it('parado, los pulsos no hacen nada', () => {
    const { motor, total } = motorDePrueba()
    const r = new RitmoPropio(motor, 60, 48000, () => undefined)
    r.pulso(1, 1)
    expect(total()).toBe(0)
  })

  /** Imagen de mentira: solo se mira si se cierra */
  const imagenDePrueba = () => {
    const cerrar = vi.fn()
    return { imagenes: { imagen: { close: cerrar } as unknown as ImageBitmap, ancho: 640, alto: 480 }, cerrar }
  }

  it('GameCube con dos hilos: las imágenes que llegan aparte se mandan al momento, como mucho dos sin confirmar, y la última pendiente sale al confirmar (v0.81.14)', () => {
    const { motor } = motorDePrueba()
    const eventos: Array<{ imagen: unknown; cambio: boolean }> = []
    const r = new RitmoPropio(motor, 60, 48000, (e) => {
      if (e.evento === 'imagen') eventos.push({ imagen: e.imagenes.imagen, cambio: e.cambio })
    })
    // Sin el ritmo en marcha, el motor se la queda
    expect(r.imagenAparte(imagenDePrueba().imagenes)).toBe(false)
    r.arrancar(entrada, 1, false)
    const a = imagenDePrueba()
    const b = imagenDePrueba()
    const c = imagenDePrueba()
    const d = imagenDePrueba()
    expect(r.imagenAparte(a.imagenes)).toBe(true)
    expect(r.imagenAparte(b.imagenes)).toBe(true)
    expect(eventos.map((e) => e.imagen)).toEqual([a.imagenes.imagen, b.imagenes.imagen])
    expect(eventos.every((e) => e.cambio)).toBe(true)
    expect(MAX_IMAGENES_EN_VUELO).toBe(2)
    // Dos en vuelo: la tercera espera y la cuarta la sustituye (la tercera se cierra)
    expect(r.imagenAparte(c.imagenes)).toBe(true)
    expect(r.imagenAparte(d.imagenes)).toBe(true)
    expect(eventos.length).toBe(2)
    expect(c.cerrar).toHaveBeenCalled()
    r.imagenVista()
    expect(eventos.length).toBe(3)
    expect(eventos[2].imagen).toBe(d.imagenes.imagen)
    expect(d.cerrar).not.toHaveBeenCalled()
    // Al parar, una pendiente se cierra
    const e = imagenDePrueba()
    r.imagenAparte(e.imagenes)
    r.parar()
    expect(e.cerrar).toHaveBeenCalled()
    r.cerrar()
  })

  it('con la memoria compartida, la página confirma sin mensajes; solo avisa si hay una imagen esperando (v0.138.0)', () => {
    const { motor } = motorDePrueba()
    const eventos: EventoRitmo[] = []
    const r = new RitmoPropio(motor, 60, 48000, (e) => eventos.push(e))
    const pagina = VistasPagina.crear()!
    r.ponerVistas(pagina.memoria)
    r.arrancar(entrada, 1, false)
    const mandadas = () => eventos.filter((e) => e.evento === 'imagen').length
    let avisos = 0
    const recibir = () => {
      if (!pagina.sumar()) return
      avisos++
      r.imagenVista()
    }
    // Como en la app: cada imagen se recibe antes de la siguiente, o una después
    for (let i = 0; i < 50; i++) {
      expect(r.imagenAparte(imagenDePrueba().imagenes)).toBe(true)
      if (i % 5 !== 3) recibir()
      if (i % 5 === 4) recibir()
    }
    expect(mandadas()).toBe(50)
    expect(avisos).toBe(0)
    // Dos sin recibir: la tercera espera, y sale en cuanto la página recibe una
    for (let i = 0; i < 3; i++) r.imagenAparte(imagenDePrueba().imagenes)
    expect(mandadas()).toBe(50 + MAX_IMAGENES_EN_VUELO)
    recibir()
    expect(avisos).toBe(1)
    expect(mandadas()).toBe(50 + MAX_IMAGENES_EN_VUELO + 1)
    // Lo recibido con el juego parado no cuenta al seguir
    recibir()
    recibir()
    r.parar()
    r.arrancar(entrada, 1, false)
    for (let i = 0; i < 4; i++) r.imagenAparte(imagenDePrueba().imagenes)
    expect(mandadas()).toBe(50 + 1 + 2 * MAX_IMAGENES_EN_VUELO)
    r.cerrar()
  })

  it('ahorrar batería llega al núcleo, y a 30 imágenes por segundo no se pierde ninguna por llegar algo antes (v0.122.0)', () => {
    let reloj = 1000
    vi.spyOn(performance, 'now').mockImplementation(() => reloj)
    const { motor } = motorDePrueba()
    const ahorros: boolean[] = []
    motor.ponerAhorro = (a: boolean) => void ahorros.push(a)
    const eventos: EventoRitmo[] = []
    const r = new RitmoPropio(motor, 60, 48000, (e) => eventos.push(e))
    r.arrancar(entrada, 1, true)
    r.ponerLimite30(false)
    r.ponerLimite30(true)
    expect(ahorros).toEqual([true, false, true])
    const mandadas = () => eventos.filter((e) => e.evento === 'imagen').length
    const llegan = (esperas: number[]) => {
      const antes = mandadas()
      for (const ms of esperas) {
        reloj += ms
        r.imagenAparte(imagenDePrueba().imagenes)
        r.imagenVista()
      }
      return mandadas() - antes
    }
    // Un juego que ya va a 30, con el ritmo algo irregular
    expect(llegan([33, 29, 38, 28, 39, 33])).toBe(6)
    // Y uno que da las 60: la mitad
    expect(llegan(Array.from({ length: 20 }, () => 16.7))).toBe(10)
    // La última se queda pendiente si llega antes de tiempo, y sale en cuanto toca aunque el juego no dibuje más
    expect(llegan([33.4, 16.7])).toBe(1)
    reloj += 16.7
    r.pulso(1, 1)
    expect(mandadas()).toBe(6 + 10 + 2)
    // Una imagen que sale al momento quita la pendiente, que es más vieja
    const vieja = imagenDePrueba()
    reloj += 10
    r.imagenAparte(vieja.imagenes)
    reloj += 20
    r.imagenAparte(imagenDePrueba().imagenes)
    reloj += 40
    r.imagenVista()
    expect(mandadas()).toBe(6 + 10 + 3)
    r.cerrar()
    vi.restoreAllMocks()
  })

  it.each([
    [60, 3, 30],
    [59.94, 11, 30],
    [59.94, 16, 30],
    [50, 12, 25],
  ])('ahorrando batería a %f por segundo y %i ms por fotograma, la mitad de las imágenes y no una de cada tres (v0.138.0)', (fps, coste, esperadas) => {
    let reloj = 1000
    vi.spyOn(performance, 'now').mockImplementation(() => reloj)
    let cola: { cuando: number; f: () => void } | null = null
    vi.stubGlobal('setTimeout', (f: () => void, ms: number) => ((cola = { cuando: reloj + Math.trunc(ms), f }), 1))
    vi.stubGlobal('clearTimeout', () => (cola = null))
    const { motor } = motorDePrueba()
    motor.fotogramas = (p) => {
      reloj += coste * p.n
      return { hechos: p.n, audio: new Int16Array(0), imagenes: p.sinImagen ? null : imagenDePrueba().imagenes, rebobinado: [], msTrabajo: coste, msPintar: 0 }
    }
    const r: RitmoPropio = new RitmoPropio(motor, fps, 48000, (e) => e.evento === 'imagen' && r.imagenVista())
    r.arrancar(entrada, 1, true)
    while (reloj < 11_000) {
      const { cuando, f } = cola!
      cola = null
      reloj = Math.max(reloj, cuando)
      f()
    }
    const { imagenes } = r.tomarMedida()
    r.cerrar()
    vi.unstubAllGlobals()
    expect(Math.abs(imagenes / 10 - esperadas)).toBeLessThan(0.6)
  })

  it('la primera imagen hecha con un cambio de botones lleva la hora del cambio, una sola vez (v0.81.14)', () => {
    const imagenes = imagenDePrueba().imagenes
    const motor = {
      ponerAhorro() {},
      fotogramas(p: PeticionFotogramas): ResultadoFotogramas {
        return { hechos: p.n, audio: new Int16Array(0), imagenes: p.sinImagen ? null : imagenes, rebobinado: [], msTrabajo: 1, msPintar: 0 }
      },
    } as unknown as Motor
    const horas: Array<number | undefined> = []
    const r = new RitmoPropio(motor, 60, 48000, (e) => {
      if (e.evento === 'imagen') {
        horas.push(e.entradaHora)
        r.imagenVista()
      }
    })
    r.arrancar(entrada, 1, false)
    vi.advanceTimersByTime(100)
    expect(horas.length).toBeGreaterThan(0)
    expect(horas.every((h) => h === undefined)).toBe(true)
    const antes = horas.length
    const hora = horaComun()
    r.ponerEntrada({ ...entrada, mascara: 1, hora })
    vi.advanceTimersByTime(100)
    const despues = horas.slice(antes)
    expect(despues.filter((h) => h !== undefined)).toEqual([hora])
    expect(despues[0]).toBe(hora)
    // La misma entrada otra vez (sin cambio de hora) no vuelve a marcar
    r.ponerEntrada({ ...entrada, mascara: 1, hora })
    const otra = horas.length
    vi.advanceTimersByTime(100)
    expect(horas.slice(otra).every((h) => h === undefined)).toBe(true)
    r.cerrar()
  })
})

describe('ahorro automático por el calor (v0.134.0)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  // Un núcleo con dos hilos que trabaja el 80 % del tiempo, y un iPhone que tarda en la cuenta lo que se diga
  function caliente() {
    const cuenta = { ms: 0.5 }
    vi.spyOn(Termometro.prototype, 'medir').mockImplementation(() => cuenta.ms)
    vi.spyOn(Termometro.prototype, 'medirAncho').mockReturnValue(7)
    const ahorros: boolean[] = []
    const sirve: { valor: boolean | undefined } = { valor: undefined }
    let ms = 0
    const motor = {
      ponerAhorro: (a: boolean) => ahorros.push(a),
      ahorroSirve: () => sirve.valor,
      trabajos: () => [ms * 0.8, ms * 0.3],
      fotogramas(p: PeticionFotogramas): ResultadoFotogramas {
        ms += (p.n * 1000) / 60
        return { hechos: p.n, audio: new Int16Array(0), imagenes: null, rebobinado: [], msTrabajo: 1, msPintar: 0 }
      },
    } as unknown as Motor
    const eventos: { activo: boolean; calor: number; sinEfecto?: boolean }[] = []
    const r = new RitmoPropio(motor, 60, 48000, (e) => e.evento === 'fresco' && eventos.push(e))
    r.arrancar(entrada, 1, false)
    return { r, cuenta, ahorros, eventos, sirve }
  }

  it('si el núcleo sigue dibujando todas las imágenes con el ahorro puesto, lo quita y no insiste (v0.155.0)', () => {
    // Beyond Good & Evil no borra la pantalla entre imágenes: Dolphin no puede saltarse ninguna, y dos campos seguidos cada
    // 33 ms lo dejaban peor que sin ahorro
    const { r, cuenta, ahorros, eventos, sirve } = caliente()
    r.ponerFresco(true, 0)
    vi.advanceTimersByTime(60_000)
    cuenta.ms = 0.65
    sirve.valor = false
    // Cuatro tomas de cinco segundos para ponerlo y dos más para ver que no sirve
    vi.advanceTimersByTime(40_000)
    expect(ahorros.filter(Boolean)).toHaveLength(1)
    expect(ahorros.at(-1)).toBe(false)
    expect(eventos.at(-1)).toMatchObject({ activo: false, sinEfecto: true })
    // Sigue caliente: no vuelve a ponerse en un buen rato
    const antes = ahorros.length
    vi.advanceTimersByTime(300_000)
    expect(ahorros.slice(antes).some(Boolean)).toBe(false)
    r.parar()
  })

  it('puesto por el usuario, no se quita: si no sirve se dice, una sola vez (v0.166.0)', () => {
    const { r, ahorros, sirve } = caliente()
    const avisos: string[] = []
    ;(r as unknown as { emitir: (e: { evento: string }) => void }).emitir = (e) => void (e.evento === 'ahorroNoSirve' && avisos.push(e.evento))
    r.ponerFresco(false, 0)
    r.ponerLimite30(true)
    sirve.valor = true
    vi.advanceTimersByTime(60_000)
    expect(avisos).toEqual([])
    sirve.valor = false
    vi.advanceTimersByTime(12_000)
    expect(avisos).toEqual([])
    vi.advanceTimersByTime(60_000)
    expect(avisos).toHaveLength(1)
    expect(ahorros.at(-1)).toBe(true)
    r.parar()
  })

  it('si el núcleo dice que el ahorro le quita trabajo, se queda puesto', () => {
    const { r, cuenta, ahorros, sirve } = caliente()
    r.ponerFresco(true, 0)
    vi.advanceTimersByTime(60_000)
    cuenta.ms = 0.65
    sirve.valor = true
    vi.advanceTimersByTime(90_000)
    expect(ahorros.at(-1)).toBe(true)
    r.parar()
  })

  it('baja a la mitad de imágenes con el iPhone caliente y lo dice', () => {
    const { r, cuenta, ahorros, eventos } = caliente()
    r.ponerFresco(true, 0)
    vi.advanceTimersByTime(60_000)
    expect(ahorros.at(-1)).toBe(false)
    cuenta.ms = 0.65
    vi.advanceTimersByTime(40_000)
    expect(ahorros.at(-1)).toBe(true)
    expect(eventos.at(-1)).toMatchObject({ activo: true })
    expect(eventos.at(-1)!.calor).toBeCloseTo(1.3)
    // Si el usuario lo quita, fuera en el momento
    r.ponerFresco(false, 0)
    expect(ahorros.at(-1)).toBe(false)
    r.parar()
  })

  it('en «Nunca», no baja aunque se caliente', () => {
    const { r, cuenta, ahorros, eventos } = caliente()
    r.ponerFresco(false, 0)
    vi.advanceTimersByTime(30_000)
    cuenta.ms = 1
    vi.advanceTimersByTime(120_000)
    expect(ahorros.some(Boolean)).toBe(false)
    expect(eventos.some((e) => e.activo)).toBe(false)
    r.parar()
  })

  it('el registro lleva el trabajo por segundo de todos los hilos, y el mismo con el iPhone frío', () => {
    const { r, cuenta } = caliente()
    r.ponerFresco(false, 0.5)
    vi.advanceTimersByTime(10_000)
    r.tomarMedida()
    cuenta.ms = 0.75
    vi.advanceTimersByTime(30_000)
    const m = r.tomarMedida()
    expect(m.trabajoSeg).toBeGreaterThan(1050)
    expect(m.trabajoSeg).toBeLessThan(1150)
    expect(m.calor).toBe(1.5)
    expect(m.trabajoFrio).toBe(Math.round(m.trabajoSeg! / 1.5))
    // Y en ciclos, que no dependen de a qué velocidad lo haya puesto el iPhone (v0.144.0): 2,4 millones en 0,75 ms
    expect(m.ghz).toBeCloseTo(3.2, 1)
    expect(Math.abs(m.mCiclosSeg! - m.trabajoSeg! * 3.2)).toBeLessThan(40)
    expect(m.ancho).toBe(7)
    r.parar()
  })
})
