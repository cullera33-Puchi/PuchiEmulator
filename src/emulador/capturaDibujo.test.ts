import { describe, expect, it } from 'vitest'
import { capturaDibujo, guardarCapturaDibujo, juegoDeCaptura } from '../lib/capturaPsx'
import { abrirCaptura, comprimirCaptura } from './capturaDibujo'

describe('la captura de un dibujo de PlayStation que no cuadra (v0.109.0)', () => {
  it('guarda la ficha y los trozos, y los devuelve iguales', async () => {
    const trozos = { fb: new Uint8Array(5000).map((_, i) => i), vacio: new Uint8Array(0), 'ordenes-0': new Uint8Array(new Uint32Array([1, 2, 0x64000000]).buffer) }
    const gz = await comprimirCaptura({ escala: 2, texto: 'ñ' }, trozos)
    const c = await abrirCaptura(gz)
    expect(c.datos).toEqual({ formato: 'puchiemulator-dibujo-psx', version: 1, escala: 2, texto: 'ñ' })
    expect(Object.keys(c.trozos)).toEqual(Object.keys(trozos))
    expect(Object.values(c.trozos).map((t) => [...t])).toEqual(Object.values(trozos).map((t) => [...t]))
  })

  it('es solo del juego que estaba abierto', () => {
    guardarCapturaDibujo(new Uint8Array(1))
    expect(capturaDibujo('')).toBeNull()
    juegoDeCaptura('a')
    guardarCapturaDibujo(new Uint8Array(2))
    juegoDeCaptura('b')
    expect([capturaDibujo('a')?.length, capturaDibujo('b')]).toEqual([2, null])
  })
})
