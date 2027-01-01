import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Altavoz } from './audio'

/** Un AudioContext de mentira: como en Safari, suspender y seguir tardan un momento y van en orden */
class Contexto {
  static ultimo: Contexto
  static falla = false
  state = 'suspended'
  sampleRate = 48000
  destination = {}
  onstatechange: (() => void) | null = null
  cerrado = false
  noQuiere = false
  private cola = Promise.resolve()
  audioWorklet = { addModule: async () => { if (Contexto.falla) throw new Error('no carga') } }
  constructor() {
    Contexto.ultimo = this
  }
  private pon(state: string) {
    this.cola = this.cola.then(() => new Promise<void>((r) => setTimeout(r, 5))).then(() => this.cambia(state))
    return this.cola
  }
  cambia(state: string) {
    if (this.state === state) return
    this.state = state
    this.onstatechange?.()
  }
  resume = () => (this.noQuiere ? Promise.reject(new Error('sin gesto')) : this.pon('running'))
  suspend = () => this.pon('suspended')
  close = async () => void (this.cerrado = true)
  createGain = () => ({ gain: { value: 1 }, connect() {} })
}

beforeEach(() => {
  vi.useFakeTimers()
  Contexto.falla = false
  vi.stubGlobal('window', { AudioContext: Contexto, setTimeout: (f: () => void, ms: number) => setTimeout(f, ms) })
  vi.stubGlobal('navigator', {})
  vi.stubGlobal('AudioWorkletNode', class { port = { postMessage() {}, onmessage: null }; connect() {} disconnect() {} })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('altavoz (v0.220.0)', () => {
  it('pausar y seguir en el mismo momento no deja el juego mudo', async () => {
    const a = new Altavoz()
    void a.activar(false)
    await vi.advanceTimersByTimeAsync(20)
    expect(Contexto.ultimo.state).toBe('running')
    a.pausar()
    void a.activar(false)
    await vi.advanceTimersByTimeAsync(50)
    expect(Contexto.ultimo.state).toBe('running')
    a.pausar()
    await vi.advanceTimersByTimeAsync(50)
    expect(Contexto.ultimo.state).toBe('suspended')
  })

  it('tras una llamada, el sonido vuelve solo; si el iPhone no quiere, pide un toque', async () => {
    const a = new Altavoz()
    const pide = vi.fn()
    a.alNecesitarToque = pide
    void a.activar(false)
    await vi.advanceTimersByTimeAsync(20)
    Contexto.ultimo.cambia('interrupted')
    Contexto.ultimo.cambia('suspended')
    await vi.advanceTimersByTimeAsync(2000)
    expect(Contexto.ultimo.state).toBe('running')
    expect(pide).not.toHaveBeenCalled()
    Contexto.ultimo.noQuiere = true
    Contexto.ultimo.cambia('suspended')
    await vi.advanceTimersByTimeAsync(2000)
    expect(pide).toHaveBeenCalledTimes(1)
  })

  it('en pausa no se toca', async () => {
    const a = new Altavoz()
    const pide = vi.fn()
    a.alNecesitarToque = pide
    void a.activar(false)
    await vi.advanceTimersByTimeAsync(20)
    a.pausar()
    await vi.advanceTimersByTimeAsync(3000)
    expect(Contexto.ultimo.state).toBe('suspended')
    expect(pide).not.toHaveBeenCalled()
  })

  it('si no se puede preparar, la próxima vez se empieza de nuevo', async () => {
    Contexto.falla = true
    const a = new Altavoz()
    void a.activar(false)
    await vi.advanceTimersByTimeAsync(20)
    const primero = Contexto.ultimo
    expect(primero.cerrado).toBe(true)
    Contexto.falla = false
    void a.activar(false)
    await vi.advanceTimersByTimeAsync(20)
    expect(Contexto.ultimo).not.toBe(primero)
    expect(a.activo).toBe(true)
  })
})
