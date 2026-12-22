import { describe, expect, it } from 'vitest'
import { TEMA_DE_CONSOLA, TEMAS, temaPara, temasPara } from './temas'

describe('temas (v0.51.3)', () => {
  it('los de Nintendo 64 y PlayStation van primero en su selector, y en las demás consolas, después', () => {
    const n64 = temasPara('n64').map((t) => t.id)
    expect(n64.slice(0, 6)).toEqual(['carbon', 'mando-gris', 'humo', 'jungla', 'fuego', 'hielo'])
    const psx = temasPara('psx').map((t) => t.id)
    expect(psx.slice(0, 6)).toEqual(['plata', 'gris-original', 'medianoche', 'blanca', 'azul-pruebas', 'esmeralda'])
    expect(temasPara('gba')[0].id).toBe('oscuro')
    expect(temasPara('gba')).toHaveLength(TEMAS.length)
  })

  it('identificadores sin repetir, cada uno con su fondo, y el de la consola por defecto sin cambiar', () => {
    expect(new Set(TEMAS.map((t) => t.id)).size).toBe(TEMAS.length)
    for (const t of TEMAS.filter((t) => t.id !== 'oscuro')) expect(t.vars['--fondo'], t.id).toBeTruthy()
    expect(TEMA_DE_CONSOLA.n64).toBe('carbon')
    expect(TEMA_DE_CONSOLA.psx).toBe('plata')
    // Dreamcast (v0.87.0)
    expect(TEMA_DE_CONSOLA.dc).toBe('niebla')
    expect(temasPara('dc')[0].id).toBe('niebla')
    // PSP (v0.88.0)
    expect(TEMA_DE_CONSOLA.psp).toBe('azabache')
    expect(TEMA_DE_CONSOLA.vita).toBe('nocturna')
    expect(temasPara('vita').slice(0, 2).map((t) => t.id)).toEqual(['nocturna', 'nieve'])
    expect(temasPara('psp').slice(0, 2).map((t) => t.id)).toEqual(['azabache', 'perla'])
    expect(temasPara('n3ds').slice(0, 2).map((t) => t.id)).toEqual(['laguna', 'granate'])
    expect(temaPara('n64', 'humo').vars['--boton-c']).toBe('#e6b41e')
  })
})
