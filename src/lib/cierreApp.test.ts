import { beforeEach, describe, expect, it, vi } from 'vitest'

const registrados: unknown[][] = []
vi.mock('./registro', () => ({ registrar: (...a: unknown[]) => registrados.push(a) }))

const guardado = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => guardado.get(k) ?? null,
  setItem: (k: string, v: string) => void guardado.set(k, v),
  removeItem: (k: string) => void guardado.delete(k),
})
vi.stubGlobal('document', { visibilityState: 'visible' })

const { cambioDePlano, juegoAbierto, juegoCerrado, revisarCierreApp } = await import('./cierreApp')

describe('la app se cierra sola con un juego abierto (v0.96.0)', () => {
  beforeEach(() => {
    guardado.clear()
    registrados.length = 0
    juegoCerrado()
  })
  it('lo dice al volver a abrirla, una vez', () => {
    juegoAbierto({ sistema: 'ps2', traductor: true })
    revisarCierreApp()
    revisarCierreApp()
    expect(registrados).toHaveLength(1)
    expect(registrados[0][1]).toBe('La app se cerró sola con un juego abierto')
    expect(registrados[0][2]).toMatchObject({ sistema: 'ps2', traductor: true })
  })
  it('no dice nada si el juego se cerró bien o si la app estaba en segundo plano', () => {
    juegoAbierto({ sistema: 'ps2' })
    juegoCerrado()
    revisarCierreApp()
    juegoAbierto({ sistema: 'ps2' })
    cambioDePlano(false)
    revisarCierreApp()
    expect(registrados).toHaveLength(0)
  })
  it('al volver del segundo plano vuelve a vigilar', () => {
    juegoAbierto({ sistema: 'gba' })
    cambioDePlano(false)
    cambioDePlano(true)
    revisarCierreApp()
    expect(registrados).toHaveLength(1)
  })
})
