import { expect, it, vi } from 'vitest'
import type { IndicePsx } from '../lib/packsPsx'
import { PackPsx } from './packPsx'
import type { TexturasPsx } from './texturasPsx'

class HiloFalso {
  recibidos: { id: number }[] = []
  onmessage: (e: { data: unknown }) => void = () => {}
  onerror: (e: { preventDefault(): void; message: string }) => void = () => {}
  terminate = vi.fn()
  postMessage(m: { id: number }) {
    if ('id' in m) this.recibidos.push(m)
  }
}

it('un hilo que falla con el pack abierto deja lo suyo al otro (v0.105.0)', async () => {
  const hilos: HiloFalso[] = []
  const abriendo = PackPsx.abrir({} as File, '/', () => {
    hilos.push(new HiloFalso())
    return hilos[hilos.length - 1] as unknown as Worker
  })
  const n = 8
  const indice = { n, donde: new Float64Array(n), ocupa: new Uint32Array(n), metodo: new Uint8Array(n), modo: new Uint8Array(n), caja: new Uint16Array(n * 4) } as IndicePsx
  hilos[0].onmessage({ data: { indice } })
  const pack = await abriendo
  const pedidas = new Map(Array.from({ length: n }, (_, i) => [i, 0]))
  const llegadas: number[] = []
  const texturas = {
    pedidas,
    siguiente: () => {
      const [k] = pedidas.keys()
      pedidas.delete(k)
      return k ?? null
    },
    devolver: (e: number) => void pedidas.set(e, 0),
    llega: (e: number) => void llegadas.push(e),
    puestas: 0,
    esperando: 0,
    fallidas: 0,
  } as unknown as TexturasPsx
  pack.usar(() => texturas)
  pack.pedir()
  expect(hilos.map((h) => h.recibidos.length)).toEqual([2, 2])
  hilos[1].onerror({ preventDefault() {}, message: 'caído' })
  // Lo que conteste tarde el caído ya lo tiene el otro
  hilos[1].onmessage({ data: { id: hilos[1].recibidos[0].id, datos: null, ms: 1 } })
  for (let i = 0; i < hilos[0].recibidos.length; i++) hilos[0].onmessage({ data: { id: hilos[0].recibidos[i].id, datos: null, ms: 1 } })
  expect(hilos[1].recibidos.length).toBe(2)
  expect([...llegadas].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
  expect(pack.medida()).toMatchObject({ hdFallo: 'caído' })
})
