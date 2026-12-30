import { describe, expect, it } from 'vitest'
import { factorPs2, medidaPs2, FACTORES_PS2, clavePsx, medidaEscalaPsx, factor3ds, segunda3ds, medida3ds, opciones3ds, factorPsp, medidaPsp, opcionesPsp, etiquetaFactor, FACTORES_GC, FACTORES_N64, FACTORES_PSX, factorDc, factorGc, factorN64, factorPsx, medidaDc, medidaGc, medidaN64, medidaPsx, opcionesDibujoN64, opcionesDc, opcionesGc, opcionesPsx, reduccionPsx } from './resolucion'

describe('resolución de Nintendo 64', () => {
  it('lee lo guardado de antes y lo que no se reconoce', () => {
    expect(factorN64('normal')).toBe('1')
    expect(factorN64('alta')).toBe('2')
    expect(factorN64(undefined)).toBe('1.5')
    expect(factorN64('7')).toBe('1.5')
    expect(factorN64('1.75')).toBe('1.75')
  })

  it('x1,75 entre x1,5 y x2 (v0.51.8), a 560 x 420', () => {
    expect(FACTORES_N64).toEqual(['1', '1.25', '1.5', '1.75', '2', '3'])
    expect(medidaN64('1.75')).toBe('560x420')
    expect(medidaN64('1.25')).toBe('400x300')
    expect(etiquetaFactor('1.75')).toBe('x1,75')
  })

  it('con todos los efectos no manda ninguna opción al núcleo', () => {
    expect(opcionesDibujoN64('completo')).toEqual({})
    expect(opcionesDibujoN64(undefined)).toEqual({})
    expect(opcionesDibujoN64('rapido')).toEqual({ 'mupen64plus-EnableFBEmulation': 'False' })
  })
})

describe('resolución de PlayStation 2 (v0.127.0)', () => {
  it('de x1 a x2, y lo que no se reconoce, x1', () => {
    expect(FACTORES_PS2).toEqual(['1', '1.25', '1.5', '1.75', '2'])
    expect(factorPs2(undefined)).toBe('1')
    expect(factorPs2('3')).toBe('1')
    expect(factorPs2('1.25')).toBe('1.25')
    expect(medidaPs2('1')).toBe('640 x 448, la de la consola')
    expect(medidaPs2('1.25')).toBe('800 x 560')
    expect(medidaPs2('2')).toBe('1280 x 896')
    // Play! la quiere en cuartos: todas son exactas
    for (const f of FACTORES_PS2) expect(Number.isInteger(Number(f) * 4)).toBe(true)
  })
})

describe('resolución de PlayStation (v0.51.8)', () => {
  it('de x1 a x2, y lo que no se reconoce, x1', () => {
    expect(FACTORES_PSX).toEqual(['1', '1.25', '1.5', '1.75', '2'])
    expect(factorPsx(undefined)).toBe('1')
    expect(factorPsx('3')).toBe('1')
    expect(factorPsx('1.5')).toBe('1.5')
  })

  it('de x1,25 en adelante, el núcleo dibuja al doble', () => {
    expect(opcionesPsx({ resolucionPsx: '1' })).toEqual({ pcsx_rearmed_neon_enhancement_enable: 'disabled' })
    for (const f of ['1.25', '1.5', '1.75', '2']) expect(opcionesPsx({ resolucionPsx: f })).toEqual({ pcsx_rearmed_neon_enhancement_enable: 'enabled' })
    expect(opcionesPsx({ resolucionPsx: 'raro' })).toEqual({ pcsx_rearmed_neon_enhancement_enable: 'disabled' })
    // Con la tarjeta gráfica (v0.103.0), el núcleo dibuja a x1 y la escala va aparte; sin dato, x2
    expect(opcionesPsx({ dibujoPsx: 'grafica', resolucionPsx: '2', escalaPsx: '3' })).toEqual({ pcsx_rearmed_neon_enhancement_enable: 'disabled', 'psx-escala': '3' })
    expect(opcionesPsx({ dibujoPsx: 'grafica' })['psx-escala']).toBe('2')
    expect(clavePsx({ dibujoPsx: 'grafica', escalaPsx: '4' })).toBe('grafica-x4')
    expect(clavePsx({ dibujoPsx: 'procesador', escalaPsx: '4', resolucionPsx: '1.5' })).toBe('x1,5')
    expect(medidaEscalaPsx('3')).toBe('960 x 720, también en los juegos en 2D')
  })

  it('los escalones intermedios reducen la imagen doble; x1 y x2 no', () => {
    expect(reduccionPsx('1')).toBe(1)
    expect(reduccionPsx('1.25')).toBe(0.625)
    expect(reduccionPsx('1.5')).toBe(0.75)
    expect(reduccionPsx('1.75')).toBe(0.875)
    expect(reduccionPsx('2')).toBe(1)
    expect(reduccionPsx(undefined)).toBe(1)
  })

  it('la medida que se ve en Ajustes', () => {
    expect(medidaPsx('1')).toBe('320 x 240, la de la consola')
    expect(medidaPsx('1.5')).toBe('480 x 360 en 3D (dibujada a x2 y reducida)')
    expect(medidaPsx('2')).toBe('640 x 480 en 3D')
  })
})

describe('resolución de GameCube', () => {
  it('de x1 a x3, con x1,25 y x1,75 (v0.140.0); lo que no se reconoce, x1', () => {
    expect(FACTORES_GC).toEqual(['1', '1.25', '1.5', '1.75', '2', '3'])
    expect(factorGc(undefined)).toBe('1')
    expect(factorGc('1.5')).toBe('1.5')
    expect(factorGc('1.25')).toBe('1.25')
    expect(factorGc('1.3')).toBe('1')
    expect(factorGc('3')).toBe('3')
    expect(opcionesGc({ resolucionGc: '2' })).toEqual({ 'gc-resolucion': '2', 'gc-traductor': 'si', 'gc-hilos': 'no', 'gc-sombreadores': 'si', 'gc-imagenes': 'auto', 'gc-palanca': 'normal', 'gc-corte': 'no', 'gc-panoramico': 'no' })
    expect(opcionesGc({ resolucionGc: 'raro', traductorGc: false, dosHilosGc: true })).toEqual({ 'gc-resolucion': '1', 'gc-traductor': 'no', 'gc-hilos': 'si', 'gc-sombreadores': 'si', 'gc-imagenes': 'auto', 'gc-palanca': 'normal', 'gc-corte': 'no', 'gc-panoramico': 'no' })
    expect(opcionesGc({ sombreadoresGc: false })['gc-sombreadores']).toBe('no')
    expect(opcionesGc({ imagenesGc: false })['gc-imagenes']).toBe('todas')
    expect(opcionesGc({}, 'GFZE01')['gc-palanca']).toBe('fzero')
    // El campo acaba en la copia de la imagen (v0.174.0): solo donde está comprobado
    expect(opcionesGc({}, 'GFZP01')['gc-corte']).toBe('si')
    expect(opcionesGc({}, 'GKYE01')['gc-corte']).toBe('no')
    expect(medidaGc('1')).toBe('640 x 480, la de la consola')
    expect(medidaGc('3')).toBe('1920 x 1440')
    expect(medidaGc('1.5')).toBe('960 x 720')
    expect(medidaGc('1.25')).toBe('800 x 600')
    expect(medidaGc('1.75')).toBe('1120 x 840')
  })
})

describe('resolución de Dreamcast (v0.87.0)', () => {
  it('x1 por defecto; la medida va a Flycast y al lienzo, y la BIOS del usuario quita la imitada', () => {
    expect(factorDc(undefined)).toBe('1')
    expect(factorDc('3')).toBe('1')
    expect(medidaDc('1')).toBe('640x480')
    expect(medidaDc('1.5')).toBe('960x720')
    expect(medidaDc('2')).toBe('1280x960')
    expect(opcionesDc({}, false)).toEqual({ reicast_internal_resolution: '640x480', reicast_hle_bios: 'enabled' })
    expect(opcionesDc({ resolucionDc: '2' }, true)).toEqual({ reicast_internal_resolution: '1280x960', reicast_hle_bios: 'disabled' })
  })
})

describe('resolución de Nintendo 3DS (v0.89.0)', () => {
  it('x2 por defecto, con las intermedias, y la segunda pantalla con la suya', () => {
    expect(factor3ds(undefined)).toBe('2')
    expect(factor3ds('1.5')).toBe('1.5')
    expect(factor3ds('1.6')).toBe('2')
    expect(medida3ds('1.25')).toBe('500x300')
    expect(medida3ds('1')).toBe('400x240')
    expect(opciones3ds({})).toEqual({ citra_resolution_factor: '2', citra_puchi_segunda: '0', citra_puchi_ojo_derecho: 'disabled' })
    expect(opciones3ds({ resolucion3ds: '3' })).toEqual({ citra_resolution_factor: '3', citra_puchi_segunda: '0', citra_puchi_ojo_derecho: 'disabled' })
    // La segunda pantalla, con la suya (v0.189.0)
    expect(opciones3ds({ resolucion3ds: '1', segunda3ds: '1.5' })).toEqual({ citra_resolution_factor: '1', citra_puchi_segunda: '1.5', citra_puchi_ojo_derecho: 'disabled' })
    expect(segunda3ds('3')).toBe('igual')
    // La imagen del ojo derecho solo se dibuja si se pide (v0.198.0)
    expect(opciones3ds({ dosOjos3ds: true }).citra_puchi_ojo_derecho).toBe('enabled')
  })
})

describe('resolución de PSP (v0.88.0)', () => {
  it('x2 por defecto; múltiplos de la pantalla de la consola', () => {
    expect(factorPsp(undefined)).toBe('2')
    expect(factorPsp('1.3')).toBe('2')
    expect((['1.25', '1.5', '1.75'] as const).map(medidaPsp)).toEqual(['600x340', '720x408', '840x476'])
    expect(medidaPsp('1')).toBe('480x272')
    expect(opcionesPsp({})).toEqual({ ppsspp_internal_resolution: '960x544' })
    expect(opcionesPsp({ resolucionPsp: '3' })).toEqual({ ppsspp_internal_resolution: '1440x816' })
    // Las texturas en HD (v0.90.0), solo si el juego tiene su pack y no se han quitado
    expect(opcionesPsp({ texturasPsp: 'ajustadas' })).toEqual({ ppsspp_internal_resolution: '960x544' })
    expect(opcionesPsp({ texturasPsp: 'ajustadas' }, true)).toEqual({ ppsspp_internal_resolution: '960x544', ppsspp_texture_replacement: 'enabled' })
    expect(opcionesPsp({ texturasPsp: 'no' }, true)).toEqual({ ppsspp_internal_resolution: '960x544' })
  })
})
