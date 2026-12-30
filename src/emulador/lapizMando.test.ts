import { describe, expect, it } from 'vitest'
import { MANDO } from './botones'
import { LapizMando, MS_CURSOR, PULSAR_DERECHA } from './lapizMando'
import { zonaTactil } from './pantallasDS'

const ds = zonaTactil('nds', 'apiladas', 'abajo')!

describe('la palanca derecha como lápiz (v0.111.0)', () => {
  it('sin mover la palanca no hay cursor y el gatillo y la palanca pulsada siguen siendo del juego', () => {
    const l = new LapizMando()
    expect(l.leer(ds, [0, 0], MANDO.R2, 0)).toBe(false)
    expect(l.punto).toBeNull()
    expect(l.tomados).toBe(0)
  })

  it('la palanca lo mueve por la táctil, igual de rápido en las dos direcciones, y no se sale', () => {
    const l = new LapizMando()
    l.leer(ds, [0, 0], 0, 0)
    for (let t = 16; t <= 160; t += 16) l.leer(ds, [1, 0], 0, t)
    const dx = (l.punto!.x - 0.5) * 256
    const m = new LapizMando()
    m.leer(ds, [0, 0], 0, 0)
    for (let t = 16; t <= 160; t += 16) m.leer(ds, [0, 1], 0, t)
    // La táctil es la mitad de abajo de la imagen, de 192 líneas
    const dy = (m.punto!.y - 0.75) * 384
    expect(dx).toBeCloseTo(256 * 1.15 * 0.16, 1)
    expect(dy).toBeCloseTo(dx, 5)
    for (let t = 176; t < 3000; t += 16) l.leer(ds, [1, 1], 0, t)
    expect(l.punto!.x).toBeLessThan(1)
    expect(l.punto!.y).toBeLessThan(1)
    expect(l.punto!.x).toBeGreaterThan(0.99)
  })

  it('con el cursor a la vista, el gatillo o la palanca pulsada tocan hasta soltarlos, y el botón no llega al juego', () => {
    const l = new LapizMando()
    l.leer(ds, [0, 0], 0, 0)
    l.leer(ds, [1, 0], 0, 16)
    expect(l.leer(ds, [0, 0], MANDO.R2 | MANDO.R, 32)).toBe(true)
    expect(l.punto!.tocando).toBe(true)
    expect(l.tomados).toBe(MANDO.R2)
    // Mantenido más de lo que dura el cursor, sigue tocando
    l.leer(ds, [0, 0], MANDO.R2, 32 + MS_CURSOR * 2)
    expect(l.punto!.tocando).toBe(true)
    expect(l.leer(ds, [0, 0], 0, 48 + MS_CURSOR * 2)).toBe(true)
    expect(l.punto!.tocando).toBe(false)
    expect(l.tomados).toBe(0)
    l.leer(ds, [0, 0], PULSAR_DERECHA, 64 + MS_CURSOR * 2)
    expect(l.tomados).toBe(PULSAR_DERECHA)
  })

  it('un gatillo ya pulsado al aparecer el cursor sigue siendo del juego', () => {
    const l = new LapizMando()
    l.leer(ds, [0, 0], MANDO.R2, 0)
    l.leer(ds, [1, 0], MANDO.R2, 16)
    l.leer(ds, [1, 0], MANDO.R2, 32)
    expect(l.punto!.tocando).toBe(false)
    expect(l.tomados).toBe(0)
  })

  it('se va solo, y entonces los botones vuelven a lo suyo; sin zona o al parar, también', () => {
    const l = new LapizMando()
    l.leer(ds, [0, 0], 0, 0)
    l.leer(ds, [1, 0], 0, 16)
    expect(l.leer(ds, [0, 0], 0, 16 + MS_CURSOR - 1)).toBe(false)
    expect(l.punto).not.toBeNull()
    expect(l.leer(ds, [0, 0], 0, 16 + MS_CURSOR)).toBe(true)
    expect(l.punto).toBeNull()
    l.leer(ds, [0, 0], MANDO.R2, 32 + MS_CURSOR)
    expect(l.tomados).toBe(0)
    // Vuelve donde estaba
    l.leer(ds, [0.01, 0], 0, 48 + MS_CURSOR)
    expect(l.punto!.x).toBeGreaterThan(0.5)
    expect(l.leer(null, [1, 0], 0, 64 + MS_CURSOR)).toBe(true)
    expect(l.punto).toBeNull()
    expect(l.quitar()).toBe(false)
  })
})

describe('dónde está la pantalla táctil en cada disposición (v0.111.0)', () => {
  it('Nintendo DS', () => {
    expect(ds).toMatchObject({ x: 0, y: 0.5, w: 1, h: 0.5 })
    expect(zonaTactil('nds', 'lado', 'abajo')).toMatchObject({ x: 0.5, y: 0, w: 0.5, h: 1 })
    expect(zonaTactil('nds', 'libro-derecha', 'abajo')).toMatchObject({ x: 0.5, w: 0.5, ancho: 192, alto: 256 })
    expect(zonaTactil('nds', 'libro-izquierda', 'abajo')).toMatchObject({ x: 0, w: 0.5 })
    expect(zonaTactil('nds', 'una', 'abajo')).toMatchObject({ x: 0, y: 0, w: 1, h: 1 })
    expect(zonaTactil('nds', 'una', 'arriba')).toBeNull()
    expect(zonaTactil('nds', 'grande', 'abajo')?.mini).toBeUndefined()
    expect(zonaTactil('nds', 'grande', 'arriba')?.mini).toBe(true)
  })

  it('Nintendo 3DS, como las coloca su núcleo', () => {
    expect(zonaTactil('n3ds', 'apiladas', 'arriba')).toMatchObject({ x: 0.1, y: 0.5, w: 0.8, h: 0.5 })
    expect(zonaTactil('n3ds', 'una', 'arriba')).toBeNull()
    const grande = zonaTactil('n3ds', 'grande', 'arriba')!
    expect(grande.x + grande.w).toBeCloseTo(1, 5)
    expect(grande.y).toBe(0)
    expect(zonaTactil('n3ds', 'grande', 'abajo')).toMatchObject({ x: 0, y: 0, h: 1 })
    // «Intermedia» (v0.186.0): a la derecha, en el centro, y con su proporción
    const media = zonaTactil('n3ds', 'intermedia', 'arriba')!
    expect((media.w * 613) / (media.h * 240)).toBeCloseTo(320 / 240, 1)
    expect(media.y + media.h / 2).toBeCloseTo(0.5)
    expect(media.x + media.w).toBeCloseTo(1)
    expect(zonaTactil('n3ds', 'intermedia', 'abajo')).toMatchObject({ x: 0, y: 0, h: 1 })
    expect(zonaTactil('nds', 'intermedia', 'arriba')).toBeNull()
  })

  it('R3 con Select es del atajo hasta soltarla; si ya tocaba, sigue tocando (v0.195.0)', () => {
    const { SELECT, R3 } = MANDO
    const l = new LapizMando()
    expect(l.sinAtajo(SELECT)).toBe(SELECT)
    expect(l.sinAtajo(SELECT | R3)).toBe(SELECT)
    // Se suelta antes Select: no es una pulsación nueva del lápiz
    expect(l.sinAtajo(R3)).toBe(0)
    l.sinAtajo(0)
    expect(l.sinAtajo(R3)).toBe(R3)
    l.tomados = R3
    expect(l.sinAtajo(SELECT | R3)).toBe(SELECT | R3)
  })
})
