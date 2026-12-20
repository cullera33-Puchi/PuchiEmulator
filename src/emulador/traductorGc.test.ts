import { describe, expect, it } from 'vitest'
import { dolEnRam, MEDIDA_TR, medidaTraductor } from './traductorGc'

/** Un DOL mínimo con una sección de texto de 16 bytes en 0x80003100 */
function dolDePrueba(): Uint8Array {
  const dol = new Uint8Array(0x100 + 16)
  const v = new DataView(dol.buffer)
  v.setUint32(0x00, 0x100) // desplazamiento del texto 0
  v.setUint32(0x48, 0x80003100) // dirección
  v.setUint32(0x90, 16) // tamaño
  for (let i = 0; i < 16; i++) dol[0x100 + i] = 0x40 + i
  return dol
}

function moduloCon(dol: Uint8Array, conCodigo: boolean) {
  const RAM = 0x10000
  const DOL = 0x1000
  const HEAPU8 = new Uint8Array(RAM + 0x4000)
  HEAPU8.set(dol, DOL)
  if (conCodigo) HEAPU8.set(dol.subarray(0x100), RAM + 0x3100)
  return { HEAPU8, _gc_dol_tam: () => dol.length, _gc_dol: () => DOL, _gc_tr_ram: () => RAM }
}

describe('dolEnRam (GameCube, v0.81.0)', () => {
  it('sabe si el código del ejecutable ya está en la memoria de la consola', () => {
    const dol = dolDePrueba()
    expect(dolEnRam(moduloCon(dol, true))).toBe(true)
    expect(dolEnRam(moduloCon(dol, false))).toBe(false)
  })

  it('sin ejecutable o sin consola arrancada, no', () => {
    const m = moduloCon(dolDePrueba(), true)
    expect(dolEnRam({ ...m, _gc_dol_tam: () => 0 })).toBe(false)
    expect(dolEnRam({ ...m, _gc_tr_ram: () => 0 })).toBe(false)
  })

  it('un solo byte distinto basta para esperar', () => {
    const m = moduloCon(dolDePrueba(), true)
    m.HEAPU8[0x10000 + 0x3100 + 7] ^= 1
    expect(dolEnRam(m)).toBe(false)
  })
})

describe('medidaTraductor (GameCube, v0.81.0)', () => {
  const vacio = () => new Array(18).fill(0)

  it('reparte por campo y da el porcentaje de la CPU que hace el código traducido', () => {
    const antes = vacio()
    const ahora = vacio()
    ahora[MEDIDA_TR.activo] = 1
    ahora[MEDIDA_TR.ciclosTr] = 900
    ahora[MEDIDA_TR.ciclosInt] = 100
    ahora[MEDIDA_TR.entradas] = 600
    ahora[MEDIDA_TR.esperas] = 120
    ahora[MEDIDA_TR.bloquesInt] = 60
    const r = medidaTraductor(ahora, antes, 60)
    expect(r.trActivo).toBe(1)
    expect(r.trPct).toBe(90)
    expect(r.trEntradas).toBe(10)
    expect(r.trEsperas).toBe(2)
    expect(r.trBloquesDolphin).toBe(1)
    expect(r.trCambio).toBeUndefined()
  })

  it('avisa si el juego ha cambiado su código (todo vuelve a Dolphin)', () => {
    const ahora = vacio()
    ahora[MEDIDA_TR.cambios] = 1
    ahora[MEDIDA_TR.cambioDir] = 0x80012340
    ahora[MEDIDA_TR.invalidadas] = 3
    ahora[MEDIDA_TR.invalidadaDir] = 0x80005000
    const r = medidaTraductor(ahora, vacio(), 0)
    expect(r.trCambio).toBe('80012340')
    expect(r.trInvalidadas).toBe('3 en 80005000')
    expect(r.trPct).toBe(0)
  })
})
