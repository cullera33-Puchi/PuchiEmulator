import { describe, expect, it, vi } from 'vitest'
import { faltaSitio, SitioCodigo, vigilarSitio } from './sitioCodigo'

const sinSitio = () => new Error('Out of executable memory at stub generation')

describe('sitio de Safari para el código', () => {
  it('si no cabe, limpia y prueba otra vez', () => {
    let falla = true
    const limpiar = vi.fn(() => (falla = false))
    const s = new SitioCodigo(limpiar, () => 0)
    expect(s.crear(() => { if (falla) throw sinSitio(); return 7 })).toBe(7)
    expect(limpiar).toHaveBeenCalledTimes(1)
    expect(s.medida()).toEqual({ sinSitio: 1, sigueSinSitio: 0 })
  })

  it('si sigue sin caber, espera cada vez más antes de otra limpieza, y la hace más larga', () => {
    let t = 0
    const limpiar = vi.fn()
    const s = new SitioCodigo(limpiar, () => t)
    const mal = () => expect(() => s.crear(() => { throw sinSitio() })).toThrow(/executable/)
    mal()
    for (t = 10; t < 3000; t += 100) mal()
    expect(limpiar).toHaveBeenCalledTimes(1)
    t = 3000
    mal()
    expect(limpiar.mock.calls).toEqual([[150], [400]])
    t = 8900
    mal()
    expect(limpiar).toHaveBeenCalledTimes(2)
    for (let i = 0; i < 12; i++) {
      t += 12000
      mal()
    }
    expect(limpiar).toHaveBeenCalledTimes(14)
    // Cargar un estado, con el juego parado, es empezar otra vez
    s.alCargar()
    expect(limpiar).toHaveBeenCalledTimes(15)
    t += 3000
    mal()
    expect(limpiar.mock.lastCall).toEqual([150])
  })

  it('aunque cada limpieza sirva, no más de una cada pocos segundos', () => {
    let t = 0
    const limpiar = vi.fn()
    const s = new SitioCodigo(limpiar, () => t)
    for (; t < 9000; t += 100) {
      let veces = 0
      try {
        s.crear(() => { if (!veces++) throw sinSitio() })
      } catch {
        // espera
      }
    }
    expect(limpiar).toHaveBeenCalledTimes(3)
  })

  it('también lo que se crea sin esperar, y nada si lo lleva el núcleo', async () => {
    let falla = true
    const limpiar = vi.fn(() => (falla = false))
    const s = new SitioCodigo(limpiar, () => 0)
    const hacer = async () => { if (falla) throw sinSitio(); return 7 }
    expect(await s.crearLuego(hacer)).toBe(7)
    falla = true
    const otro = new SitioCodigo(limpiar, () => 0)
    otro.activo = false
    await expect(otro.crearLuego(hacer)).rejects.toThrow(/executable/)
    expect(limpiar).toHaveBeenCalledTimes(1)
  })

  it('un módulo malo no es falta de sitio', () => {
    const limpiar = vi.fn()
    const s = new SitioCodigo(limpiar)
    expect(() => s.crear(() => { throw new Error('CompileError: invalid opcode') })).toThrow(/opcode/)
    expect(limpiar).not.toHaveBeenCalled()
    expect(faltaSitio(new RangeError('Out of memory'))).toBe(false)
    expect(s.medida()).toEqual({})
  })

  it('al cargar un estado limpia solo si se ha creado bastante', () => {
    const limpiar = vi.fn()
    const s = new SitioCodigo(limpiar)
    s.crear(() => 1, 5 << 20)
    s.alCargar()
    expect(limpiar).not.toHaveBeenCalled()
    s.crear(() => 1, 8 << 20)
    s.alCargar()
    s.alCargar()
    expect(limpiar).toHaveBeenCalledTimes(1)
  })

  it('los módulos vigilados son módulos de verdad', async () => {
    const { Module, Instance, compile, instantiate } = WebAssembly
    try {
      vigilarSitio()
      expect(WebAssembly.Module).not.toBe(Module)
      const bytes = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 0x60, 0, 0, 3, 2, 1, 0, 7, 5, 1, 1, 102, 0, 0, 10, 4, 1, 2, 0, 11])
      const m = new WebAssembly.Module(bytes)
      expect(m instanceof Module && m instanceof WebAssembly.Module).toBe(true)
      expect(WebAssembly.Module.exports(m)).toEqual([{ name: 'f', kind: 'function' }])
      const i = new WebAssembly.Instance(m, {})
      expect(typeof i.exports.f).toBe('function')
      expect(i instanceof Instance).toBe(true)
      const d = await WebAssembly.compile(bytes)
      expect(d instanceof Module).toBe(true)
      expect(typeof (await WebAssembly.instantiate(d, {})).exports.f).toBe('function')
      expect(typeof (await WebAssembly.instantiate(bytes, {})).instance.exports.f).toBe('function')
    } finally {
      Object.assign(WebAssembly, { compile, instantiate })
      Object.defineProperty(WebAssembly, 'Module', { value: Module, configurable: true, writable: true })
      Object.defineProperty(WebAssembly, 'Instance', { value: Instance, configurable: true, writable: true })
    }
  })
})
