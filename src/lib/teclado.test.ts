import { afterEach, describe, expect, it, vi } from 'vitest'
import { altoSupuesto, desplazarHasta, seguirTeclado } from './teclado'

describe('el teclado con una hoja abierta (v0.202.0)', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })
  it('supone lo de la última vez con el iPhone así puesto, y si no, lo normal', () => {
    expect(altoSupuesto(402, 874, null)).toBe(367)
    expect(altoSupuesto(402, 874, '{"v":359,"h":210}')).toBe(359)
    expect(altoSupuesto(874, 402, '{"v":359,"h":210}')).toBe(210)
    expect(altoSupuesto(402, 874, '{"h":210}')).toBe(367)
    // Lo que no puede ser no vale
    expect(altoSupuesto(402, 874, '{"v":800}')).toBe(367)
    expect(altoSupuesto(402, 874, 'x')).toBe(367)
  })

  it('desplaza lo justo para que el campo se vea entero', () => {
    const hueco = { top: 70, bottom: 500 }
    expect(desplazarHasta({ top: 200, bottom: 260 }, hueco)).toBe(0)
    expect(desplazarHasta({ top: 600, bottom: 690 }, hueco)).toBe(206)
    expect(desplazarHasta({ top: 20, bottom: 80 }, hueco)).toBe(-66)
    // Más alto que el hueco: desde su principio
    expect(desplazarHasta({ top: 300, bottom: 900 }, hueco)).toBe(214)
  })

  it('si el campo se quita de la página sin avisar, como en Safari, la hoja baja al irse el teclado (v0.214.0)', () => {
    class Elemento extends EventTarget {
      isContentEditable = false
      type = 'text'
      scrollTop = 0
      hijos: Elemento[] = []
      variables = new Map<string, string>()
      clases = new Set<string>()
      style = { setProperty: (k: string, v: string) => this.variables.set(k, v), removeProperty: (k: string) => this.variables.delete(k) }
      classList = { toggle: (k: string, si: boolean) => (si ? this.clases.add(k) : this.clases.delete(k)) }
      contains = (x: Elemento) => this.hijos.includes(x)
      getBoundingClientRect = () => ({ top: 100, bottom: 200 })
    }
    const vista = Object.assign(new EventTarget(), { height: 874, offsetTop: 0 })
    const [capa, hoja, campo, documento] = [new Elemento(), new Elemento(), new Elemento(), { activeElement: null as unknown }]
    hoja.hijos.push(campo)
    vi.useFakeTimers()
    vi.stubGlobal('HTMLElement', Elemento)
    vi.stubGlobal('HTMLTextAreaElement', class {})
    vi.stubGlobal('HTMLInputElement', Elemento)
    vi.stubGlobal('document', documento)
    vi.stubGlobal('navigator', { maxTouchPoints: 5 })
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined })
    vi.stubGlobal('window', { visualViewport: vista, innerHeight: 874, innerWidth: 402, scrollY: 0, scrollTo: () => undefined, setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout })
    const teclado = (alto: number) => {
      vista.height = 874 - alto
      vista.dispatchEvent(new Event('resize'))
    }
    const dejar = seguirTeclado(capa as unknown as HTMLElement, hoja as unknown as HTMLElement)
    documento.activeElement = campo
    hoja.dispatchEvent(Object.defineProperty(new Event('focusin'), 'target', { value: campo }))
    teclado(354)
    expect(capa.variables.get('--teclado')).toBe('354px')
    documento.activeElement = new EventTarget()
    teclado(0)
    vi.advanceTimersByTime(3000)
    expect([capa.variables.size, capa.clases.size]).toEqual([0, 0])
    dejar()
  })
})
