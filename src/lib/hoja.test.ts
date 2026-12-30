import { beforeEach, describe, expect, it, vi } from 'vitest'
import { abrirHoja, MAXIMO_HOJA, revisarHoja, topeHoja } from './hoja'
import { compartirFichero } from './copias'

const guardado = new Map<string, string>()
beforeEach(() => {
  guardado.clear()
  vi.stubGlobal('localStorage', { getItem: (k: string) => guardado.get(k) ?? null, setItem: (k: string, v: string) => guardado.set(k, v), removeItem: (k: string) => guardado.delete(k) })
})
const deTamano = (n: number) => Object.defineProperty(new File(['x'], 'copia'), 'size', { value: n }) as File

describe('hoja de compartir (v0.192.1)', () => {
  it('con la hoja abierta hay marca, y al cerrarla o cancelarla se quita', async () => {
    let durante: string | undefined
    vi.stubGlobal('navigator', {
      share: async () => {
        durante = guardado.get('puchiemulator-hoja-abierta')
        throw new DOMException('', 'AbortError')
      },
    })
    await expect(abrirHoja({ files: [deTamano(150_000_000)] })).rejects.toThrow()
    expect(durante).toBe('150000000')
    expect(guardado.size).toBe(0)
    revisarHoja()
    expect(topeHoja()).toBe(MAXIMO_HOJA)
  })

  it('si la app se cerró con ella, cada vez la mitad, hasta 30 MB', () => {
    const topes = []
    for (let i = 0; i < 4; i++) {
      guardado.set('puchiemulator-hoja-abierta', String(Math.min(180_000_000, topeHoja())))
      revisarHoja()
      topes.push(topeHoja())
    }
    expect(topes).toEqual([90_000_000, 45_000_000, 30_000_000, 30_000_000])
  })

  it('un fichero que no cabe no abre la hoja: va como descarga', async () => {
    const share = vi.fn(async () => undefined)
    const click = vi.fn()
    vi.stubGlobal('navigator', { share, canShare: () => true })
    vi.stubGlobal('document', { createElement: () => ({ click }) })
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x')
    expect(await compartirFichero(deTamano(1_443_500_000), 'copia', '')).toBe('descargado')
    expect(share).not.toHaveBeenCalled()
    expect(click).toHaveBeenCalledOnce()
    expect(await compartirFichero(deTamano(1000), 'copia', '')).toBe('compartido')
  })
})
