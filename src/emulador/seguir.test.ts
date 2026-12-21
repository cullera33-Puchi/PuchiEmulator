import { afterEach, describe, expect, it, vi } from 'vitest'
import { crearSeguir } from './seguir'

const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms))

describe('seguir sin esperar', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('sigue con Atomics, muchas veces seguidas y sin los 4 ms de setTimeout', async () => {
    let n = 0
    const inicio = performance.now()
    await new Promise<void>((fin) => {
      const s = crearSeguir(() => (++n < 100 ? s!.pedir(0) : fin()))
      expect(s!.via).toBe('atomics')
      s!.pedir(0)
    })
    expect(n).toBe(100)
    expect(performance.now() - inicio).toBeLessThan(400)
  })

  it('espera lo que se pide', async () => {
    const inicio = performance.now()
    await new Promise<void>((fin) => crearSeguir(fin)!.pedir(30))
    // setTimeout de Node recorta la espera a milisegundos enteros y puede saltar uno antes
    expect(performance.now() - inicio).toBeGreaterThanOrEqual(28)
  })

  it('deja pasar los mensajes que llegan mientras tanto', async () => {
    const canal = new MessageChannel()
    let recibido = 0
    canal.port1.onmessage = () => (recibido = vueltas)
    let vueltas = 0
    canal.port2.postMessage(null)
    await new Promise<void>((fin) => {
      const s = crearSeguir(() => {
        const t = performance.now()
        while (performance.now() - t < 2);
        if (++vueltas < 20) s!.pedir(0)
        else fin()
      })
      s!.pedir(0)
    })
    canal.port1.close()
    expect(recibido).toBeLessThan(10)
  })

  it('solo vale lo último que se pide, y nada tras cerrar', async () => {
    for (const sinAtomics of [false, true]) {
      if (sinAtomics) vi.stubGlobal('Atomics', undefined)
      let n = 0
      const s = crearSeguir(() => n++)!
      expect(s.via).toBe(sinAtomics ? 'mensaje' : 'atomics')
      s.pedir(0)
      s.pedir(0)
      await pausa(20)
      expect(n).toBe(1)
      s.pedir(0)
      s.cerrar()
      await pausa(20)
      expect(n).toBe(1)
    }
  })

  it('sin Atomics ni canal de mensajes, no hay', () => {
    vi.stubGlobal('Atomics', undefined)
    vi.stubGlobal('MessageChannel', undefined)
    expect(crearSeguir(() => {})).toBeNull()
  })
})
