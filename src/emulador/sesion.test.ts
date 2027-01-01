import { afterEach, describe, expect, it, vi } from 'vitest'

const guardadas: { id: string; datos: ArrayBuffer }[] = []
let falla = false
vi.mock('../lib/almacen', async (original) => ({
  ...((await original()) as object),
  guardarPartida: async (p: { id: string; datos: ArrayBuffer }) => {
    if (falla) throw new Error('Connection to Indexed Database server lost')
    guardadas.push(p)
  },
}))
vi.mock('../lib/ajustes', async (original) => ({ ...((await original()) as object), leerAjustes: () => ({ mandoFisico: {} }) }))

import { AtajosMando } from './botones'
import { Motor } from './motor'
import { LapizMando } from './lapizMando'
import { zonaTactil } from './pantallasDS'
import { Sesion } from './sesion'

afterEach(() => vi.unstubAllGlobals())

/** Una sesión con lo justo para la partida, sobre el motor de verdad y un núcleo de mentira con 8 bytes guardados */
function conPartida() {
  const sram = new Uint8Array(8)
  const nucleo = { leerPartida: () => ({ datos: sram.slice() }) }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const motor = new (Motor as any)(nucleo, { tipo: '2d' }, { nucleo: 'mgba', extension: 'gba', opciones: {}, disposicion: {}, conRebobinado: false })
  motor.ultimaPartida = sram.slice()
  const avisos: number[] = []
  const s = Object.create(Sesion.prototype)
  Object.assign(s, {
    cerrada: false,
    roto: false,
    sinEscribir: null,
    fallosPartida: 0,
    guardando: Promise.resolve(),
    o: { juego: { id: 'x' }, alFallarPartida: () => avisos.push(1) },
    motor: { partidaSiCambia: async () => motor.partidaSiCambia() },
  })
  return { s: s as Sesion & { roto: boolean }, sram, avisos }
}

describe('partida del juego que no se puede escribir (v0.94.1)', () => {
  it('se reintenta hasta que se escribe, y una sola vez', async () => {
    guardadas.length = 0
    const { s, sram, avisos } = conPartida()
    sram[0] = 7
    falla = true
    await s.guardarPartidaSiCambia()
    expect(guardadas).toHaveLength(0)
    falla = false
    await s.guardarPartidaSiCambia()
    await s.guardarPartidaSiCambia()
    expect(guardadas).toHaveLength(1)
    expect(new Uint8Array(guardadas[0].datos)[0]).toBe(7)
    expect(avisos).toHaveLength(0)
  })

  it('si el juego guarda otra vez mientras tanto, se escribe lo último', async () => {
    guardadas.length = 0
    const { s, sram } = conPartida()
    sram[0] = 1
    falla = true
    await s.guardarPartidaSiCambia()
    sram[0] = 2
    falla = false
    await s.guardarPartidaSiCambia()
    expect(guardadas.map((g) => new Uint8Array(g.datos)[0])).toEqual([2])
  })

  it('avisa una vez tras varios fallos seguidos, y con el núcleo caído aún se escribe lo pendiente', async () => {
    guardadas.length = 0
    const { s, sram, avisos } = conPartida()
    sram[0] = 9
    falla = true
    for (let i = 0; i < 8; i++) await s.guardarPartidaSiCambia()
    expect(avisos).toHaveLength(1)
    s.roto = true
    // Lo que traiga ahora un núcleo que ha fallado no cuenta
    sram[0] = 0xff
    falla = false
    await s.guardarPartidaSiCambia()
    expect(guardadas.map((g) => new Uint8Array(g.datos)[0])).toEqual([9])
  })
})

describe('gatillos analógicos y atajos del mando (v0.94.1)', () => {
  it.each([
    ['izquierdo', 6, 'lenta'],
    ['derecho', 7, 'avance'],
  ])('Select con el gatillo %s es solo un atajo: al juego no le llega apretado', (_nombre, indice, atajo) => {
    const botones = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }))
    vi.stubGlobal('navigator', { getGamepads: () => [{ id: 'x', mapping: 'standard', buttons: botones, axes: [0, 0, 0, 0] }] })
    const atajos: string[] = []
    const s = Object.create(Sesion.prototype)
    Object.assign(s, {
      atajos: new AtajosMando(),
      bloqueados: 0,
      repartidos: 0,
      reteniendo: false,
      botonesReparto: [],
      funciones: [],
      mandoAntes: 0,
      reposo: [],
      botonesTactil: 0,
      botonesTeclado: 0,
      turbo: 0,
      turboMando: 0,
      correr: 0,
      extra: 0,
      palancaTactil: [
        [0, 0],
        [0, 0],
      ],
      lapiz: new LapizMando(),
      o: { juego: { sistema: 'gc' }, alMando: (e: { atajo?: string }) => e.atajo && atajos.push(e.atajo) },
    })
    Object.defineProperty(s, 'gc', { value: true })
    Object.defineProperty(s, 'palancasPsx', { value: true })
    const entrada = () => {
      s.leerMandos()
      return s.entrada()
    }
    botones[indice] = { pressed: true, value: 1 }
    expect(entrada().gatillos).toEqual(indice === 6 ? [1, 0] : [0, 1])
    botones[indice] = { pressed: false, value: 0 }
    entrada()
    botones[8] = { pressed: true, value: 1 }
    entrada()
    botones[indice] = { pressed: true, value: 1 }
    expect(entrada().gatillos).toEqual([0, 0])
    expect(atajos).toEqual([atajo])
    // Al soltar los dos y apretar solo el gatillo, vuelve a ser del juego
    botones[8] = { pressed: false, value: 0 }
    botones[indice] = { pressed: false, value: 0 }
    entrada()
    botones[indice] = { pressed: true, value: 1 }
    expect(entrada().gatillos).toEqual(indice === 6 ? [1, 0] : [0, 1])
  })
})

describe('la palanca derecha como lápiz en la partida (v0.111.0)', () => {
  it('con el cursor a la vista, el gatillo toca la pantalla y no llega al juego; al irse, vuelve a ser suyo', () => {
    let ahora = 1000
    vi.spyOn(performance, 'now').mockImplementation(() => ahora)
    const botones = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }))
    const axes = [0, 0, 0, 0]
    vi.stubGlobal('navigator', { getGamepads: () => [{ id: 'x', mapping: 'standard', buttons: botones, axes }] })
    const toques: unknown[][] = []
    const puntos: unknown[] = []
    const s = Object.create(Sesion.prototype)
    Object.assign(s, {
      atajos: new AtajosMando(),
      lapiz: new LapizMando(),
      zonaLapiz: null,
      corriendo: true,
      pantallas: 'apiladas',
      principal: 'abajo',
      motor: { puntero: async (...a: unknown[]) => void toques.push(a) },
      bloqueados: 0,
      repartidos: 0,
      reteniendo: false,
      botonesReparto: [],
      funciones: [],
      mandoAntes: 0,
      reposo: [],
      palancaTactil: [
        [0, 0],
        [0, 0],
      ],
      o: { juego: { sistema: 'n3ds' }, alLapiz: (p: unknown) => puntos.push(p) },
    })
    s.ponerLapiz(true, zonaTactil('n3ds', 'apiladas', 'arriba'))
    const leer = () => {
      ahora += 16
      s.leerMandos()
      return s.botonesFisicos as number
    }
    const gatillo = (si: boolean) => (botones[7] = { pressed: si, value: si ? 1 : 0 })
    // Sin cursor, el gatillo es del juego
    gatillo(true)
    const suyo = leer()
    expect(suyo).not.toBe(0)
    gatillo(false)
    expect(leer()).toBe(0)
    axes[2] = 1
    leer()
    leer()
    axes[2] = 0
    gatillo(true)
    expect(leer()).toBe(0)
    expect(toques).toHaveLength(1)
    expect(toques[0].slice(2)).toEqual(['apiladas', 'abajo'])
    expect(puntos.at(-1)).toMatchObject({ tocando: true })
    gatillo(false)
    expect(leer()).toBe(0)
    expect(toques[1][0]).toBeNull()
    ahora += 5000
    leer()
    expect(puntos.at(-1)).toBeNull()
    gatillo(true)
    expect(leer()).toBe(suyo)
    expect(toques).toHaveLength(2)
    // Sin la táctil a la vista («Solo una» con la de arriba), la palanca es la C del juego (v0.115.0)
    gatillo(false)
    leer()
    s.palancasPsx = true
    axes[2] = 1
    s.leerMandos()
    expect(s.palancaDer()).toEqual([0, 0])
    s.ponerLapiz(true, zonaTactil('n3ds', 'una', 'arriba'))
    expect(s.palancaDer()[0]).toBeGreaterThan(0.9)
    vi.restoreAllMocks()
  })
})

describe('con el reloj en el hilo y sin mando (v0.138.0)', () => {
  it('un toque más corto que la vuelta de la página cuenta como actividad, en la pantalla y en el teclado', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const s = Object.create(Sesion.prototype) as any
    Object.assign(s, { propio: true, conPulso: false, corriendo: true, ultimaMascara: 0, toquesSinCambio: 0, botonesTactil: 0, botonesTeclado: 0, botonesFisicos: 0, enviarEntrada: () => undefined })
    for (const poner of ['ponerBotonesTactil', 'ponerBotonesTeclado']) {
      s.ultimaActividad = 0
      s[poner](1)
      s[poner](0)
      expect(s.ultimaActividad).toBeGreaterThan(0)
    }
    expect(s.toquesSinCambio).toBe(2)
    expect(s.ultimaMascara).toBe(0)
  })
})

describe('el estado para reabrir con otra imagen y el cierre (v0.220.0)', () => {
  const sesionCon = (motor: object) => {
    const s = Object.create(Sesion.prototype)
    Object.assign(s, { cerrada: false, roto: false, cierre: null, arranques: 1, estadoTomado: null, sinEscribir: null, medida: { tiempo: 0 }, canalSonido: null, historial: { cerrar() {} }, o: { juego: { id: 'x', sistema: 'gba' } }, motor })
    s.mirarDisco = async () => undefined
    s.pausar = () => undefined
    return s
  }

  it('un estado que llega cuando el juego ya ha seguido no vale', async () => {
    let llega: (r: object) => void = () => undefined
    const s = sesionCon({ guardarEstado: () => new Promise((r) => (llega = r)) })
    const tarde = s.estadoActual()
    s.arranques++
    llega({ datos: new Uint8Array(4) })
    expect(await tarde).toBeNull()
    expect(s.estadoTomado).toBeNull()
    const bien = s.estadoActual()
    llega({ datos: new Uint8Array(4) })
    expect((await bien)?.byteLength).toBe(4)
  })

  it('con el motor colgado, el cierre acaba y se termina su hilo', async () => {
    vi.useFakeTimers()
    const pasos: string[] = []
    const s = sesionCon({ desechar: () => pasos.push('desechar'), terminar: () => pasos.push('terminar'), descargar: async () => void pasos.push('descargar') })
    s.guardarTodo = () => new Promise(() => undefined)
    const cierre = s.cerrar()
    await vi.advanceTimersByTimeAsync(6500)
    expect(pasos).toEqual(['desechar'])
    await vi.advanceTimersByTimeAsync(14_000)
    await cierre
    expect(pasos).toEqual(['desechar', 'terminar'])
    vi.useRealTimers()
  })

  it('si todo contesta, se descarga como siempre', async () => {
    const pasos: string[] = []
    const s = sesionCon({ desechar: () => pasos.push('desechar'), terminar: () => pasos.push('terminar'), descargar: async () => void pasos.push('descargar') })
    s.guardarTodo = async () => undefined
    await s.cerrar()
    expect(pasos).toEqual(['descargar'])
  })
})
