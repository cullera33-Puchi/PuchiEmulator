import { afterEach, describe, expect, it, vi } from 'vitest'
import { limpiarRestosPruebaPs2 } from './restosPrueba'

describe('restos de la página de prueba de PS2 (v0.60.0)', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('quita su service worker y sus ficheros, no los de la app, y solo una vez', async () => {
    const guardado = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (k: string) => guardado.get(k) ?? null, setItem: (k: string, v: string) => guardado.set(k, v), removeItem: () => undefined })
    const quitados: string[] = []
    const registro = (scope: string) => ({ scope, unregister: async () => (quitados.push(scope), true) })
    const borrados: string[] = []
    const ficheros = new Set(['discos', 'ps2-estados', 'prueba-ps2-espacio.bin'])
    vi.stubGlobal('navigator', {
      serviceWorker: { getRegistrations: async () => [registro('https://x.github.io/PuchiEmulator/'), registro('https://x.github.io/PuchiEmulator/pruebas/ps2/')] },
      storage: {
        getDirectory: async () => ({
          removeEntry: async (n: string) => {
            if (!ficheros.delete(n)) throw new DOMException('no está', 'NotFoundError')
            borrados.push(n)
          },
        }),
      },
    })
    await limpiarRestosPruebaPs2()
    expect(quitados).toEqual(['https://x.github.io/PuchiEmulator/pruebas/ps2/'])
    expect(borrados).toEqual(['ps2-estados', 'prueba-ps2-espacio.bin'])
    expect([...ficheros]).toEqual(['discos'])
    // La segunda vez no hace nada
    quitados.length = 0
    await limpiarRestosPruebaPs2()
    expect(quitados).toEqual([])
  })
})
