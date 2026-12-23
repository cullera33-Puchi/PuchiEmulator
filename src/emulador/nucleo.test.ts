import { afterEach, describe, expect, it, vi } from 'vitest'
import { Nucleo } from './nucleo'

/** Un núcleo con un módulo de mentira, sin pasar por la descarga */
function conModulo(m: Record<string, unknown>, lienzoNucleo: unknown = null): Nucleo {
  return Object.assign(Object.create(Nucleo.prototype) as Nucleo, { m, nombre: 'ppsspp', dibujo: null, lienzoNucleo })
}

afterEach(() => vi.restoreAllMocks())

describe('fallos del núcleo al abrir (v0.88.1)', () => {
  it('un núcleo que falla al cerrarse no tapa el primer error y suelta la tarjeta gráfica', () => {
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const loseContext = vi.fn()
    const lienzo = { removeEventListener: vi.fn(), getContext: () => ({ getExtension: () => ({ loseContext }) }) }
    const n = conModulo(
      {
        _pf_descargar: () => {
          throw new Error('call_indirect to a signature that does not match')
        },
      },
      lienzo,
    )
    expect(() => n.descargar()).not.toThrow()
    expect(loseContext).toHaveBeenCalledOnce()
    expect(aviso.mock.calls[0][0]).toContain('call_indirect')
  })

  it('lee por qué no ha arrancado el juego', () => {
    const HEAPU8 = new Uint8Array(256)
    HEAPU8.set(new TextEncoder().encode('Not a valid disc image.\0otra cosa'), 16)
    expect(conModulo({ HEAPU8, _puchi_error: () => 16 }).errorArranque()).toBe('Not a valid disc image.')
    expect(conModulo({ HEAPU8, _puchi_error: () => 100 }).errorArranque()).toBe('')
    expect(conModulo({ HEAPU8 }).errorArranque()).toBe('')
  })
})

describe('PlayStation en alta resolución (v0.115.0)', () => {
  it('con una paleta mala se sueltan también las fotos del modo tele, que la llevan igual', () => {
    const soltarFotos = vi.fn()
    const pocos = new Uint8Array(20 * 15 * 4).fill(90)
    const d = { paletaMala: null as null | { x: number }, muestra: () => pocos, soltarFotos, olvidarMuestra: vi.fn() }
    const n = conModulo({})
    const vigia = { debajo: false, cada: 15, muestra: () => 'nada' }
    const interno = Object.assign(n as unknown as { vigilar(d: unknown, esta: boolean): void; apuntando: boolean; muestraPedida: unknown }, { vigia, hechos: 10, paletasMalas: 0, apuntando: true })
    interno.muestraPedida = { software: pocos, hechos: 5, cuando: 0 }
    interno.vigilar(d, true)
    expect(interno.apuntando).toBe(true)
    expect(soltarFotos).not.toHaveBeenCalled()
    d.paletaMala = { x: 1 }
    interno.muestraPedida = { software: pocos, hechos: 5, cuando: 0 }
    interno.vigilar(d, true)
    expect(interno.apuntando).toBe(false)
    expect(soltarFotos).toHaveBeenCalledOnce()
  })

  it('al cerrar el juego se borran sus texturas antes de soltar la tarjeta gráfica', () => {
    const pasos: string[] = []
    const lienzo = { removeEventListener: vi.fn(), getContext: () => ({ getExtension: () => ({ loseContext: () => pasos.push('contexto') }) }) }
    const n = Object.assign(conModulo({ _pf_descargar: () => pasos.push('núcleo') }, lienzo), { dibujo: { lienzo, cerrar: () => pasos.push('texturas') } })
    n.descargar()
    expect(pasos).toEqual(['núcleo', 'texturas', 'contexto'])
  })
})
