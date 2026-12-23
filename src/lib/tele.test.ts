import { afterEach, describe, expect, it, vi } from 'vitest'
import { POR_DEFECTO } from './ajustes'
import { admiteAdelanto } from './sistemas'
import { conPantallaEncendida, desfase, mantenerEncendida, medirRetraso, PULSACIONES, teleDe } from './tele'

describe('jugar en la tele', () => {
  it('lo que va retrasada una pulsación, también si se adelanta un poco', () => {
    expect(desfase(1000, 1000)).toBe(0)
    expect(desfase(4120, 1000)).toBe(120)
    expect(desfase(3950, 1000)).toBe(-50)
    expect(desfase(990, 1000)).toBe(-10)
    // Con 700 ms de retraso sigue siendo de su destello
    expect(desfase(5700, 1000)).toBe(700)
  })

  it('mide con la mediana, sin las dos de ensayo, y avisa si no son regulares', () => {
    const buenas = [400, -90, 120, 118, 131, 125, 119, 610, 122, 127]
    expect(buenas).toHaveLength(PULSACIONES)
    expect(medirRetraso(buenas)).toEqual({ ms: 124, regular: true })
    expect(medirRetraso([0, 0, 10, 300, 90, 500, 200, 20, 410, 150])!.regular).toBe(false)
    expect(medirRetraso([1, 2, 3, 4, 5])).toBeNull()
    // En el propio iPhone se pulsa hasta un poco antes: nunca sale negativo
    expect(medirRetraso([0, 0, -20, -25, -18, -30])!.ms).toBe(0)
  })

  it('lo guardado se lee dentro de los límites, también lo de antes sin este ajuste', () => {
    expect(teleDe(POR_DEFECTO)).toEqual({ activo: false, imagenMs: 0, sonidoMs: 0 })
    expect(teleDe({ tele: undefined } as never)).toEqual({ activo: false, imagenMs: 0, sonidoMs: 0 })
    expect(teleDe({ tele: { activo: true, imagenMs: 999, sonidoMs: -4 } })).toEqual({ activo: true, imagenMs: 250, sonidoMs: 0 })
    expect(teleDe({ tele: { activo: true, imagenMs: NaN, sonidoMs: 33.4 } })).toEqual({ activo: true, imagenMs: 0, sonidoMs: 33 })
  })

  it('las consolas que pueden adelantar la imagen', () => {
    expect(['gb', 'gbc', 'gba', 'nes', 'snes', 'md', 'sms', 'gg', 'psx', 'neogeo'].every(admiteAdelanto)).toBe(true)
    expect(['n64', 'gc', 'ps2', 'psp', 'dc', 'nds', 'n3ds', 'mcd', 'saturn', undefined].some(admiteAdelanto)).toBe(false)
  })

  describe('pantalla encendida', () => {
    afterEach(() => {
      mantenerEncendida(false)
      vi.unstubAllGlobals()
    })

    it('la pide una vez, la vuelve a pedir al volver y la suelta', async () => {
      const oyentes = new Set<() => void>()
      const bloqueos: { released: boolean; release: () => Promise<void> }[] = []
      vi.stubGlobal('document', { visibilityState: 'visible', addEventListener: (_: string, f: () => void) => oyentes.add(f), removeEventListener: (_: string, f: () => void) => oyentes.delete(f) })
      vi.stubGlobal('navigator', {
        wakeLock: {
          request: async () => {
            const b = { released: false, release: async () => void (b.released = true) }
            bloqueos.push(b)
            return b
          },
        },
      })
      mantenerEncendida(true)
      mantenerEncendida(true)
      await Promise.resolve()
      await Promise.resolve()
      expect(bloqueos).toHaveLength(1)
      // iOS lo suelta al pasar a segundo plano
      bloqueos[0].released = true
      oyentes.forEach((f) => f())
      await Promise.resolve()
      await Promise.resolve()
      expect(bloqueos).toHaveLength(2)
      // Una copia larga la mantiene aunque el mando la suelte
      let acabar = () => {}
      const tarea = conPantallaEncendida(() => new Promise<void>((r) => (acabar = r)))
      mantenerEncendida(false)
      expect(bloqueos[1].released).toBe(false)
      acabar()
      await tarea
      expect(bloqueos).toHaveLength(2)
      expect(bloqueos[1].released).toBe(true)
      expect(oyentes.size).toBe(0)
    })
  })
})
