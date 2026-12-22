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
      o: { juego: { sistema: 'gc' }, alMando: (e: { atajo?: string }) => e.atajo && atajos.push(e.atajo) },
    })
    Object.defineProperty(s, 'gc', { value: true })
    Object.defineProperty(s, 'palancasPsx', { value: true })
    botones[indice] = { pressed: true, value: 1 }
    expect(s.entrada().gatillos).toEqual(indice === 6 ? [1, 0] : [0, 1])
    botones[indice] = { pressed: false, value: 0 }
    s.entrada()
    botones[8] = { pressed: true, value: 1 }
    s.entrada()
    botones[indice] = { pressed: true, value: 1 }
    expect(s.entrada().gatillos).toEqual([0, 0])
    expect(atajos).toEqual([atajo])
    // Al soltar los dos y apretar solo el gatillo, vuelve a ser del juego
    botones[8] = { pressed: false, value: 0 }
    botones[indice] = { pressed: false, value: 0 }
    s.entrada()
    botones[indice] = { pressed: true, value: 1 }
    expect(s.entrada().gatillos).toEqual(indice === 6 ? [1, 0] : [0, 1])
  })
})
