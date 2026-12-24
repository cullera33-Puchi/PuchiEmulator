import { describe, expect, it } from 'vitest'
import { claveDe, codigosDeRuta, indicePorNombre, packPorNombre } from './packsNombre'
import { ordenarPacks } from './packsTexturas'

describe('packs de texturas por nombre (v0.133.0)', () => {
  it('PCSX2: el mismo nombre se escriba como se escriba', () => {
    const clave = 'a56b3b3def9ed8a3-8263bb50f72323f4-00001594'
    for (const n of ['a56b3b3def9ed8a3-8263bb50f72323f4-00001594.png', 'A56B3B3DEF9ED8A3-8263BB50F72323F4-00005594.DDS', 'Pack/SCES-51719/replacements/coches/a56b3b3def9ed8a3-8263bb50f72323f4-00001594.png']) expect(claveDe('ps2', n)).toBe(clave)
    // Sin los ceros de delante, sin paleta y con zona
    expect(claveDe('ps2', '00d0fac9d18331c9-00001580.png')).toBe('d0fac9d18331c9-00001580')
    expect(claveDe('ps2', '1bb86f9a17199c2d-3d9a2f7848f89e66-r32x32-00001993.png')).toBe('1bb86f9a17199c2d-3d9a2f7848f89e66-r32x32-00001993')
  })

  it('PCSX2: la zona de los packs antiguos, con sus cuatro lados, da la misma medida', () => {
    // x de 16 a 48, y de 8 a 72
    expect(claveDe('ps2', '1bb86f9a17199c2d-r0048000800300010-00001980.png')).toBe('1bb86f9a17199c2d-r32x64-00001980')
  })

  it('lo que no es una textura del pack no cuenta', () => {
    for (const n of ['leeme.txt', 'portada.png', 'SLUS-00001/dumps/a56b3b3def9ed8a3-00001594.png', '__MACOSX/a56b3b3def9ed8a3-00001594.png', 'a56b3b3def9ed8a3-00001594-mip1.png']) expect(claveDe('ps2', n)).toBeNull()
    expect(packPorNombre('ps2', [{ nombre: 'fotos/portada.png' }])).toBeNull()
  })

  it('Dolphin: con niveles, paleta o comodín; los niveles sueltos no se usan', () => {
    expect(claveDe('gc', 'GFZ/tex1_64x64_m_0123456789ABCDEF_14.png')).toBe('tex1_64x64_m_0123456789abcdef_14')
    expect(claveDe('gc', 'tex1_64x64_0123456789abcdef_$_9.dds')).toBe('tex1_64x64_0123456789abcdef_$_9')
    expect(claveDe('gc', 'tex1_64x64_m_0123456789abcdef_14_arb.png')).toBe('tex1_64x64_m_0123456789abcdef_14')
    for (const n of ['tex1_64x64_m_0123456789abcdef_14_mip1.png', 'tex1_64x64_$_$_9.png', 'tex1_64x64_$_14.png']) expect(claveDe('gc', n)).toBeNull()
  })

  it('los códigos de las carpetas', () => {
    expect(codigosDeRuta('ps2', 'GT4/SCES_517.19/replacements/x.png')).toEqual(['SCES51719'])
    expect(codigosDeRuta('ps2', 'SCUS-97328 (USA)/replacements/x.png')).toEqual(['SCUS97328'])
    expect(codigosDeRuta('gc', 'Load/Textures/GFZ/x.png')).toEqual(['GFZ'])
    expect(codigosDeRuta('gc', 'GFZE01/x.png')).toEqual(['GFZE01'])
  })

  it('en un pack con carpetas de varias versiones manda la del disco, y entre packs, el último', () => {
    const n = 'a56b3b3def9ed8a3-00001594.png'
    const uno = [{ nombre: `SCES-51719/${n}` }, { nombre: `SCUS-97328/${n}` }]
    const de = (serie?: string, packs = [uno]) => indicePorNombre('ps2', packs, serie).get('a56b3b3def9ed8a3-00001594')
    expect(de('SCUS97328')?.entrada).toBe(uno[1])
    expect(de('SCES51719')?.entrada).toBe(uno[0])
    // Sin saberla, la primera
    expect(de()?.entrada).toBe(uno[0])
    const encima = [{ nombre: n }]
    expect(de('SCUS97328', [uno, encima])).toEqual({ pack: 1, entrada: encima[0] })
  })

  it('de varios elegidos a la vez, el grande primero y sus actualizaciones en orden', () => {
    const p = (nombre: string, tam: number) => ({ nombre, tam })
    expect(ordenarPacks([p('mod 3.0.10.7z', 3), p('mod 3.0.2.7z', 9), p('mod 3.0.7z', 5000), p('mod 3.0.1.7z', 40)]).map((x) => x.nombre)).toEqual(['mod 3.0.7z', 'mod 3.0.1.7z', 'mod 3.0.2.7z', 'mod 3.0.10.7z'])
  })
})
