import { describe, expect, it, vi } from 'vitest'

const almacen = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => almacen.get(k) ?? null,
  setItem: (k: string, v: string) => void almacen.set(k, v),
  removeItem: (k: string) => void almacen.delete(k),
})

const { anotarRastroGc, olvidarRastroGc, revisarCierreGc } = await import('./cierreGc')
const { leerRegistro } = await import('./registro')

describe('cierre de la app con la GameCube abierta (v0.81.6)', () => {
  it('si quedó un rastro, al abrir la app lo anota una vez con dónde estaba el juego', () => {
    anotarRastroGc({ paso: 'carga', campos: 33, pc: '80003458' })
    revisarCierreGc()
    const e = leerRegistro().at(-1)
    expect(e?.m).toBe('La app se cerró con la GameCube abierta')
    expect(JSON.parse(e?.x ?? '{}')).toMatchObject({ paso: 'carga', campos: 33, pc: '80003458' })
    const n = leerRegistro().length
    revisarCierreGc()
    expect(leerRegistro()).toHaveLength(n)
  })

  it('al cerrar bien el juego no queda nada', () => {
    anotarRastroGc({ paso: 'campo', campos: 10 })
    olvidarRastroGc()
    const n = leerRegistro().length
    revisarCierreGc()
    expect(leerRegistro()).toHaveLength(n)
  })
})
