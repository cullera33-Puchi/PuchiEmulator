import { describe, expect, it, vi } from 'vitest'

const almacen = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => almacen.get(k) ?? null,
  setItem: (k: string, v: string) => void almacen.set(k, v),
  removeItem: (k: string) => void almacen.delete(k),
})

const { anotarRastroGc, olvidarRastroGc, revisarCierreGc, sinModulosGc } = await import('./cierreGc')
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

describe('cierre mientras se traducía un módulo del juego (v0.81.11)', () => {
  it('ese juego deja de traducir sus módulos; los demás, no', () => {
    expect(sinModulosGc('GFZE01')).toBe(false)
    anotarRastroGc({ paso: 'traduciendo módulo', trModulo: 1, juego: 'GFZE01' })
    revisarCierreGc()
    expect(sinModulosGc('GFZE01')).toBe(true)
    expect(sinModulosGc('GEDP01')).toBe(false)
    expect(sinModulosGc(undefined)).toBe(false)
  })

  it('con otra versión de la app se vuelve a intentar', () => {
    almacen.set('puchiemulator-gc-sin-modulos', JSON.stringify({ version: '0.0.1', juegos: ['GFZE01'] }))
    expect(sinModulosGc('GFZE01')).toBe(false)
  })

  it('un cierre en otro paso no los quita', () => {
    almacen.delete('puchiemulator-gc-sin-modulos')
    anotarRastroGc({ paso: 'módulo traducido', juego: 'GFZE01' })
    revisarCierreGc()
    expect(sinModulosGc('GFZE01')).toBe(false)
  })
})
