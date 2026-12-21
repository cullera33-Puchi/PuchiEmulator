import { describe, expect, it } from 'vitest'
import { MedidorFps } from './contadorFps'

describe('contador de imágenes por segundo', () => {
  it('da las imágenes y la velocidad del juego del último segundo', () => {
    const m = new MedidorFps()
    expect(m.medir(0, 0, 0, 60)).toBeNull()
    // 30 imágenes por segundo con el juego a 60 fotogramas (PS2 que dibuja una imagen cada dos)
    expect(m.medir(500, 15, 30, 60)).toEqual({ fps: 30, juego: 100 })
    expect(m.medir(1000, 30, 60, 60)).toEqual({ fps: 30, juego: 100 })
    // El juego se frena: en el último segundo, 20 imágenes y 40 fotogramas
    m.medir(1500, 40, 80, 60)
    const l = m.medir(2000, 50, 100, 60)
    expect(l?.fps).toBe(20)
    expect(l?.juego).toBeCloseTo(66.7, 1)
  })

  it('empieza de nuevo si las cuentas bajan o tras una pausa', () => {
    const m = new MedidorFps()
    m.medir(0, 100, 200, 50)
    expect(m.medir(500, 125, 225, 50)).toEqual({ fps: 50, juego: 100 })
    // Juego reabierto: las cuentas vuelven a cero
    expect(m.medir(1000, 2, 2, 50)).toBeNull()
    expect(m.medir(1500, 27, 27, 50)).toEqual({ fps: 50, juego: 100 })
    m.reiniciar()
    expect(m.medir(9000, 30, 30, 50)).toBeNull()
  })

  it('sin ritmo de la consola no da velocidad', () => {
    const m = new MedidorFps()
    m.medir(0, 0, 0, 0)
    expect(m.medir(1000, 60, 60, 0)).toEqual({ fps: 60, juego: 0 })
  })
})
