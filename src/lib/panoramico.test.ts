import { describe, expect, it } from 'vitest'
import { conForzado, conPanoramico, medidaAnchaN64, opcionesPanoramicoDc, opcionesPanoramicoN64, panoramicoDe } from './panoramico'
import { FACTORES_N64, medidaN64 } from './resolucion'
import { claveImagen } from './mandoJuego'
import { POR_DEFECTO } from './ajustes'

describe('panorámico', () => {
  it('solo en las consolas con juegos en 3D para la tele', () => {
    for (const s of ['gc', 'ps2', 'n64', 'dc', 'psx', 'saturn'] as const) expect(panoramicoDe('juego', s)).toBe('juego')
    for (const s of ['gba', 'snes', 'nds', 'psp', 'vita', 'n3ds', 'neogeo', undefined] as const) {
      expect(conPanoramico(s)).toBe(false)
      expect(panoramicoDe('juego', s)).toBe('no')
      expect(panoramicoDe('forzado', s)).toBe('no')
    }
  })
  it('forzado, donde el emulador sabe; en las demás, la imagen se queda como está', () => {
    for (const s of ['gc', 'n64', 'dc'] as const) expect(panoramicoDe('forzado', s)).toBe('forzado')
    for (const s of ['ps2', 'psx', 'saturn'] as const) {
      expect(conForzado(s)).toBe(false)
      expect(panoramicoDe('forzado', s)).toBe('no')
    }
    expect(panoramicoDe(undefined, 'gc')).toBe('no')
  })
  it('la medida ancha de la Nintendo 64, a 16:9 y nunca la que la baja a x1', () => {
    for (const f of FACTORES_N64) {
      const [w, h] = medidaAnchaN64(medidaN64(f)).split('x').map(Number)
      expect(Math.abs(w / h - 16 / 9)).toBeLessThan(0.01)
      expect(`${w}x${h}`).not.toBe('640x360')
    }
    expect(opcionesPanoramicoN64('juego', '480x360')).toEqual({})
    expect(opcionesPanoramicoDc('juego')).toEqual({})
  })
  it('reabre el juego solo si cambia lo que dibuja el núcleo y no se puede cambiar en marcha', () => {
    const a = POR_DEFECTO
    const con = (panoramico: 'no' | 'juego' | 'forzado') => ({ ...a, mandos: { j: { panoramico } } })
    for (const s of ['n64', 'dc'] as const) {
      expect(claveImagen(con('juego'), 'j', s)).toBe(claveImagen(con('no'), 'j', s))
      expect(claveImagen(con('forzado'), 'j', s)).not.toBe(claveImagen(con('no'), 'j', s))
    }
    expect(claveImagen(con('forzado'), 'j', 'gc')).toBe(claveImagen(con('no'), 'j', 'gc'))
    expect(claveImagen(con('juego'), 'j', 'ps2')).toBe(claveImagen(con('no'), 'j', 'ps2'))
  })
})
