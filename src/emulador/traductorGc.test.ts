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

describe('continuaciones del traductor (GameCube, v0.81.7)', () => {
  /** Tres funciones: la entrada llama a f1 y a f2; f1 tiene un bucle y acaba saltando a f2 */
  function dolConBucle(): Uint8Array {
    const palabras = [
      0x4800000d, // 80003100: bl f1
      0x4800001d, // 80003104: bl f2
      0x48000000, // 80003108: b .
      0x38600000, // 8000310c: f1: li r3,0
      0x38630001, // 80003110: addi r3,r3,1   (cabecera del bucle)
      0x2c030064, // 80003114: cmpwi r3,100
      0x4180fff8, // 80003118: blt 80003110
      0x48000004, // 8000311c: b f2
      0x4e800020, // 80003120: f2: blr
    ]
    const dol = new Uint8Array(0x100 + palabras.length * 4)
    const v = new DataView(dol.buffer)
    v.setUint32(0x00, 0x100)
    v.setUint32(0x48, 0x80003100)
    v.setUint32(0x90, palabras.length * 4)
    v.setUint32(0xe0, 0x80003100)
    palabras.forEach((p, i) => v.setUint32(0x100 + i * 4, p))
    return dol
  }

  /** Posiciones de `i32.const <casilla>; <op> <tipo> 0` en el código (op 0x11 call_indirect, 0x13 return_call_indirect) */
  function llamadasPorTabla(b: Uint8Array, op: number): number[] {
    const r: number[] = []
    for (let i = 2; i + 2 < b.length; i++) if (b[i] === op && b[i + 2] === 0 && b[i - 2] === 0x41) r.push(i)
    return r
  }

  it('desde una continuación, la salida a otra función va por la tabla sin llamada de cola (cerraba Safari en el iPhone)', async () => {
    const GC = (await import('../../public/nucleos/traductor-gc.js' as string)).default
    GC.gen.ponerBases({ ram: 0x100000, estado: 0x80000, mapa: 0x90000, spr: 0x70000, exc: 0x60000 })
    const tr = GC.traductor.traducir(GC.entorno.imagen(dolConBucle()), { dolphin: true })
    expect(tr.estad.funciones).toBe(3)
    const k = GC.traductor.continuacion(tr, 0x80003110)
    expect(k).not.toBeNull()
    expect(llamadasPorTabla(k.bytes, 0x13)).toEqual([])
    expect(llamadasPorTabla(k.bytes, 0x11).length).toBe(1)
    expect(() => new WebAssembly.Module(k.bytes)).not.toThrow()
  })
})

describe('registros que solo lee Dolphin en funciones hoja (GameCube, v0.81.8)', () => {
  it('una hoja que lee WPAR puede volver a Dolphin a mitad: quien la llama mira la vuelta', async () => {
    // Como GXRestoreWriteGatherPipe en Eternal Darkness: un bucle que llama a una hoja con mfwpar
    const palabras = [
      0x4800000d, // 80003100: bl hoja
      0x38600007, // 80003104: li r3,7
      0x48000000, // 80003108: b .
      0x7c79e2a6, // 8000310c: hoja: mfspr r3,WPAR
      0x4e800020, // 80003110: blr
    ]
    const dol = new Uint8Array(0x100 + palabras.length * 4)
    const v = new DataView(dol.buffer)
    v.setUint32(0x00, 0x100)
    v.setUint32(0x48, 0x80003100)
    v.setUint32(0x90, palabras.length * 4)
    v.setUint32(0xe0, 0x80003100)
    palabras.forEach((p, i) => v.setUint32(0x100 + i * 4, p))
    const GC = (await import('../../public/nucleos/traductor-gc.js' as string)).default
    GC.gen.ponerBases({ ram: 0x100000, estado: 0x80000, mapa: 0x90000, spr: 0x70000, exc: 0x60000 })
    const conDolphin = GC.traductor.traducir(GC.entorno.imagen(dol), { dolphin: true })
    const hoja = conDolphin.analisis.funciones.get(0x8000310c)
    expect(hoja.puedeFallar).toBe(true)
    expect(hoja.conservaLR).toBe(false)
    // Sin Dolphin, el traductor lee WPAR directamente y la hoja sí vuelve siempre
    const sola = GC.traductor.traducir(GC.entorno.imagen(dol), {})
    expect(sola.analisis.funciones.get(0x8000310c).conservaLR).toBe(true)
  })
})
