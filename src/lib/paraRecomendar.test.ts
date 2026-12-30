import { describe, expect, it } from 'vitest'
import type { EntradaDiario, Juego } from './almacen'
import type { SesionJuego } from './estadisticas'
import { MAXIMO_NOTA, textoParaRecomendar } from './paraRecomendar'

const HORA = 3_600_000
const DIA = 24 * HORA
const AHORA = new Date(2026, 11, 30, 12).getTime()
const juego = (id: string, nombre: string, mas: Partial<Juego> = {}): Juego => ({ id, nombre, sistema: 'gba', titulo: '', nombreFichero: `${id}.gba`, tam: 1, anadido: 1, ...mas })
const sesion = (juegoId: string, nombre: string, hace: number, horas: number): SesionJuego => ({ juegoId, nombre, sistema: 'gba', inicio: AHORA - hace * DIA, fin: AHORA - hace * DIA + horas * HORA, ms: horas * HORA })
const entrada = (id: string, nombre: string, estado: EntradaDiario['estado'], nota?: number): EntradaDiario => ({ id, nombre, sistema: 'snes', estado, fecha: AHORA - 10 * DIA, nota })
const linea = (t: string, con: string) => t.split('\n').filter((l) => l.includes(con))

describe('el texto para que Claude recomiende', () => {
  const texto = textoParaRecomendar(
    {
      juegos: [
        juego('a', 'Golden Sun', { estado: 'jugando', ultimaVez: 1, favorito: true }),
        juego('b', 'Metroid | Fusion', { enNube: { fecha: 1 } }),
        juego('c', 'Chrono', { sistema: 'snes', estado: 'terminado', terminado: 5 }),
        juego('d', 'Zelda', { sistema: 'gbc', ultimaVez: 3 }),
      ],
      sesiones: [sesion('a', 'golden sun viejo', 2, 3), sesion('a', 'golden sun viejo', 60, 2), sesion('a', 'golden sun viejo', 200, 1), sesion('z', 'Mother', 100, 4), sesion('y', 'Corto', 100, 0.01)],
      diario: [entrada('c', 'Chrono', 'terminado', 9.25), entrada('q', 'Quitado', 'abandonado')],
      critica: [{ id: 'c', fecha: 1, nota: 92, historia: 23, completo: 41 }, { id: 'b', fecha: 1 }],
      notas: [
        { id: 'a', texto: 'Voy por\nel faro', fecha: 1 },
        { id: 'd', texto: 'x'.repeat(MAXIMO_NOTA + 50), fecha: 2 },
        { id: 'nadie', texto: 'sin juego', fecha: 3 },
      ],
    },
    AHORA,
    '1.2.3',
  )

  it('cada juego en su estado, con el tiempo, la nota y dónde está', () => {
    expect(texto).toContain('## Biblioteca: 4 juegos')
    expect(linea(texto, 'última vez 28/12/2026')[0]).toBe('- Golden Sun | Game Boy Advance | favorito | 6 h en 3 partidas, 3 h los últimos 30 días, última vez 28/12/2026')
    expect(linea(texto, 'Metroid')).toEqual(['- Metroid / Fusion | Game Boy Advance | en iCloud'])
    expect(linea(texto, 'Chrono')).toEqual(['- Chrono | Super Nintendo | terminado el 20/12/2026 | mi nota 9,25 | Metacritic 92, 23 h, 41 h al completo'])
    expect(texto).toMatch(/### Jugando ahora: 1\n- Golden Sun[^\n]*\n\n### Terminados: 1\n- Chrono[^\n]*\n\n### Probados[^\n]*: 1\n- Zelda \| Game Boy Color\n\n### Pendientes[^\n]*: 1\n- Metroid/)
  })

  it('lo de los últimos 90 días, con el nombre de ahora', () => {
    expect(texto).toMatch(/últimos 90 días, de más a menos\n- Golden Sun \| Game Boy Advance \| 5 h \(3 h los últimos 30 días\)\n\n/)
  })

  it('lo que ya no está en la biblioteca, sin lo que apenas se abrió', () => {
    expect(texto).toContain('## Ya no los tengo en la biblioteca: 2')
    expect(linea(texto, 'Mother')).toHaveLength(1)
    expect(linea(texto, 'Quitado')).toEqual(['- Quitado | Super Nintendo | dejado el 20/12/2026 | sin nota'])
    expect(texto).not.toContain('Corto')
  })

  it('los apuntes, en una línea y sin pasarse', () => {
    expect(texto).toContain('- Golden Sun: Voy por el faro\n')
    expect(linea(texto, 'xxxx')[0]).toHaveLength('- Zelda: '.length + MAXIMO_NOTA + 1)
    expect(texto).not.toContain('sin juego')
  })

  it('sin nada jugado, también vale', () => {
    const t = textoParaRecomendar({ juegos: [juego('a', 'Uno')], sesiones: [], diario: [], notas: [] }, AHORA, '1')
    expect(t).toContain('## Biblioteca: 1 juego\n\n### Pendientes (sin abrir): 1\n- Uno | Game Boy Advance\n')
    expect(t).not.toContain('Lo que juego')
    expect(t).not.toContain('NaN')
  })
})
