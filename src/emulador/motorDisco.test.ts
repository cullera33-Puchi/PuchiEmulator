import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../lib/discos', async (original) => ({ ...((await original()) as object), ficherosDelDisco: async () => [] }))

import { Motor } from './motor'
import { Nucleo } from './nucleo'

/** Un núcleo de PlayStation de mentira que recuerda qué disco tiene puesto */
function falso() {
  const n = {
    nombre: 'psx',
    fps: 60,
    frecuenciaAudio: 44100,
    memoriaMb: 1,
    puesto: 0,
    leerPartida: () => null,
    escribirPartida() {},
    escribirSistema() {},
    ponerMando() {},
    ponerTrucos: () => 1,
    opcion() {},
    cargarDisco(_f: unknown, _p: string, inicial?: { indice: number }) {
      n.puesto = inicial?.indice ?? 0
      return true
    },
    cambiarDisco(i: number) {
      n.puesto = i
      return true
    },
    fotograma: () => true,
    video: () => null,
    audio: () => new Int16Array(0),
    guardarEstado: () => new Uint8Array(1),
    cargarEstado: () => true,
    descargar() {},
  }
  return n
}

const config = (principal: string, actual?: number) => ({
  nucleo: 'psx',
  extension: principal.split('.').pop(),
  opciones: {},
  disposicion: { pantallas: null, principal: 'arriba' },
  conRebobinado: false,
  disco: { carpeta: 'x', principal, ficheros: ['a.cue', 'b.cue', principal], discos: 2, lista: ['a.cue', 'b.cue'], actual },
})
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const crear = (nucleo: unknown, c: unknown): Motor => new (Motor as any)(nucleo, { tipo: '2d', descargar() {} }, c)
const espejos = (...n: unknown[]) => {
  const espia = vi.spyOn(Nucleo, 'cargar')
  for (const x of n) espia.mockResolvedValueOnce(x as Nucleo)
}

afterEach(() => vi.restoreAllMocks())

describe('imagen adelantada en PlayStation: el segundo núcleo lleva el mismo disco (v0.94.1)', () => {
  it('si se activa después de cambiar de disco', async () => {
    const real = falso()
    const espejo = falso()
    espejos(espejo)
    const m = crear(real, config('discos.m3u'))
    m.cambiarDisco(1)
    await m.ponerAdelanto(3, {} as never)
    expect([real.puesto, espejo.puesto]).toEqual([1, 1])
  })

  it('si se quita y se vuelve a poner', async () => {
    const real = falso()
    const [uno, otro] = [falso(), falso()]
    espejos(uno, otro)
    const m = crear(real, config('discos.m3u'))
    await m.ponerAdelanto(3, {} as never)
    m.cambiarDisco(1)
    expect(uno.puesto).toBe(1)
    await m.ponerAdelanto(0)
    await m.ponerAdelanto(3, {} as never)
    expect(otro.puesto).toBe(1)
  })

  it('en un PBP abierto con el disco 2, que se cambia después de cargar', async () => {
    const real = falso()
    real.puesto = 1
    const espejo = falso()
    espejos(espejo)
    await crear(real, config('disco.pbp', 1)).ponerAdelanto(3, {} as never)
    expect(espejo.puesto).toBe(1)
  })
})
