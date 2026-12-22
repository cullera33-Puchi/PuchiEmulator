import { describe, expect, it } from 'vitest'
import { avisoTamano, extensionPartida, nombreFicheroPartida, problemaPartida } from './partidaFichero'
import { empaquetarTarjeta } from '../emulador/tarjetaCarpeta'

describe('partida como fichero', () => {
  it('.sav en las portátiles de Nintendo y .srm en el resto', () => {
    expect(extensionPartida('gba')).toBe('sav')
    expect(extensionPartida('gb')).toBe('sav')
    expect(extensionPartida('nds')).toBe('sav')
    expect(extensionPartida('snes')).toBe('srm')
    expect(extensionPartida('psx')).toBe('srm')
    expect(extensionPartida('n64')).toBe('srm')
    // GameCube: la tarjeta de memoria de Dolphin
    expect(extensionPartida('gc')).toBe('raw')
    // Dreamcast (v0.87.0): la tarjeta de Flycast
    expect(extensionPartida('dc')).toBe('bin')
  })

  it('nombre del fichero sin caracteres prohibidos', () => {
    expect(nombreFicheroPartida({ nombre: 'Zelda: A Link / Past?', sistema: 'snes' })).toBe('Zelda A Link Past.srm')
    expect(nombreFicheroPartida({ nombre: '   ', sistema: 'gba' })).toBe('partida.sav')
  })

  it('rechaza vacíos y enormes; avisa si el tamaño no coincide', () => {
    expect(problemaPartida(0)).toMatch(/vacío/)
    expect(problemaPartida(32 * 1024 * 1024)).toMatch(/grande/)
    expect(problemaPartida(8192)).toBeNull()
    expect(avisoTamano(8192, 8192)).toBeNull()
    expect(avisoTamano(8192)).toBeNull()
    expect(avisoTamano(32768, 8192)).toMatch(/otro juego/)
  })

  it('en las consolas cuya partida es una carpeta, el bloque de la app y nada más (v0.94.1)', () => {
    for (const s of ['ps2', 'psp', 'n3ds', 'vita'] as const) expect(extensionPartida(s)).toBe('partida')
    const partida = empaquetarTarjeta(Array.from({ length: 10 }, (_, i) => ({ ruta: `ULES0${i}/DATA.BIN`, datos: new Uint8Array(500_000) })))!
    expect(partida.length).toBeGreaterThan(4 * 1024 * 1024)
    expect(problemaPartida(partida.length, 'psp', partida.subarray(0, 16))).toBeNull()
    expect(problemaPartida(8192, 'psp', new Uint8Array(16))).toMatch(/exportada desde esta app/)
    expect(problemaPartida(8192, 'gba', new Uint8Array(16))).toBeNull()
    expect(avisoTamano(8192, 9000, 'psp')).toBeNull()
  })
})
