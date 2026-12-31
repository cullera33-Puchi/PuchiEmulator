import { beforeEach, describe, expect, it, vi } from 'vitest'

// Las pruebas van sin navegador: un localStorage de mentira
const guardados = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => guardados.get(k) ?? null,
  setItem: (k: string, v: string) => void guardados.set(k, v),
  removeItem: (k: string) => void guardados.delete(k),
  clear: () => guardados.clear(),
})

const cargarCon = async (guardado: object) => {
  localStorage.setItem('puchiemulator-ajustes', JSON.stringify(guardado))
  vi.resetModules()
  return (await import('./ajustes')).leerAjustes()
}

describe('ajustes guardados de versiones anteriores', () => {
  beforeEach(() => localStorage.clear())

  it('el dibujo rápido de antes vuelve a todos los efectos (v0.51.6) y la resolución general x2 pasa a x1,5 (v0.51.7)', async () => {
    const a = await cargarCon({ dibujoN64: 'rapido', resolucionN64: '2', mandos: { j: { resolucionN64: '2', dibujoN64: 'rapido' } } })
    expect(a.dibujoN64).toBe('completo')
    expect(a.resolucionN64).toBe('1.5')
    // Lo elegido en cada juego se respeta
    expect(a.mandos.j).toEqual({ resolucionN64: '2', dibujoN64: 'rapido' })
  })

  it('«alta» de antes de la v0.50.0 también pasa a x1,5; una resolución elegida distinta, no', async () => {
    expect((await cargarCon({ resolucionN64: 'alta' })).resolucionN64).toBe('1.5')
    expect((await cargarCon({ resolucionN64: '1' })).resolucionN64).toBe('1')
    expect((await cargarCon({ resolucionN64: '3' })).resolucionN64).toBe('3')
  })

  it('una vez migrado, lo elegido después se respeta', async () => {
    const a = await cargarCon({ resolucionN64: '2', dibujoN64: 'rapido', migradoResolucion: true, migradoDibujo: true })
    expect(a.resolucionN64).toBe('2')
    expect(a.dibujoN64).toBe('rapido')
  })

  it('el dibujo de la 3DS en otro hilo pasa a activado una vez (v0.203.0); lo de cada juego y lo elegido después, no', async () => {
    const a = await cargarCon({ hiloDibujo3ds: false, mandos: { j: { hiloDibujo3ds: false } } })
    expect(a.hiloDibujo3ds).toBe(true)
    expect(a.mandos.j.hiloDibujo3ds).toBe(false)
    expect((await cargarCon({ hiloDibujo3ds: false, migradoHilo3ds: true })).hiloDibujo3ds).toBe(false)
  })

  it('los de una copia anterior pasan por lo mismo (v0.214.0)', async () => {
    await cargarCon({ migradoHilo3ds: true })
    const { ponerAjustesDeCopia, leerAjustes } = await import('./ajustes')
    ponerAjustesDeCopia({ filtro: 'retro', hiloDibujo3ds: false, mandos: { j: { filtro: 'ninguno' } } } as never)
    expect(leerAjustes()).toMatchObject({ retro: true, hiloDibujo3ds: true, mandos: { j: { retro: false } } })
    ponerAjustesDeCopia({ ...leerAjustes(), hiloDibujo3ds: false })
    expect(leerAjustes().hiloDibujo3ds).toBe(false)
  })
})
