import { describe, expect, it } from 'vitest'
import { adoptarTextoDeRam, compararDol, dolEnRam, funcionesDeFuera, dolReconocible, inicioDeFuncion, leerCalientes, leerInvalidos, leerMedidasTr, MEDIDA_TR, medidaTraductor, modulosEnRam, pareceCodigo, ponerEnMapa, textoCalientes, tramosDistintos } from './traductorGc'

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

describe('compararDol y adoptarTextoDeRam (GameCube, v0.81.16)', () => {
  it('cuenta las palabras que el juego ha cambiado en su código y dónde está la primera', () => {
    const m = moduloCon(dolDePrueba(), true)
    expect(compararDol(m)).toMatchObject({ bytes: 16, distintas: 0, primera: 0, secciones: 0, ceros: 0 })
    m.HEAPU8[0x10000 + 0x3100 + 9] ^= 1
    m.HEAPU8.fill(0, 0x10000 + 0x3100 + 12, 0x10000 + 0x3100 + 16)
    expect(compararDol(m)).toMatchObject({ bytes: 16, distintas: 2, primera: 0x80003108, secciones: 1, ceros: 1 })
  })

  it('la huella cambia si cambia la memoria y no si cambia el ejecutable', () => {
    const m = moduloCon(dolDePrueba(), true)
    const antes = compararDol(m)!.firma
    m.HEAPU8[0x1000 + 0x100 + 2] ^= 1
    expect(compararDol(m)!.firma).toBe(antes)
    m.HEAPU8[0x10000 + 0x3100 + 2] ^= 1
    expect(compararDol(m)!.firma).not.toBe(antes)
  })

  it('con el texto de la memoria puesto en el ejecutable, ya está en la memoria', () => {
    const m = moduloCon(dolDePrueba(), true)
    m.HEAPU8[0x10000 + 0x3100 + 5] = 0x99
    expect(dolEnRam(m)).toBe(false)
    adoptarTextoDeRam(m)
    expect(dolEnRam(m)).toBe(true)
    expect(m.HEAPU8[0x1000 + 0x100 + 5]).toBe(0x99)
    // La cabecera del ejecutable no se toca
    expect(m.HEAPU8[0x1000 + 0x48]).toBe(0x80)
  })

  it('sin ejecutable o sin consola arrancada, nada', () => {
    const m = moduloCon(dolDePrueba(), true)
    expect(compararDol({ ...m, _gc_dol_tam: () => 0 })).toBeNull()
    expect(compararDol({ ...m, _gc_tr_ram: () => 0 })).toBeNull()
  })
})

/** Un ejecutable con todo en una sección de texto en 0x80004000, una letra por página: código (c), datos (d) o basura (b) */
function dolMezclado(paginas: string, semilla = 1): Uint8Array {
  const dol = new Uint8Array(0x100 + paginas.length * 4096)
  const v = new DataView(dol.buffer)
  v.setUint32(0x00, 0x100)
  v.setUint32(0x48, 0x80004000)
  v.setUint32(0x90, paginas.length * 4096)
  let s = semilla
  const azar = () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) ^ (s >>> 13)
  for (let p = 0; p < paginas.length; p++)
    for (let i = 0; i < 1024; i++) {
      const o = 0x100 + p * 4096 + i * 4
      // Funciones de 8 instrucciones: stwu, mflr, stw, li, bl a la siguiente, lwz, addi y blr
      const codigo = [0x9421fff0, 0x7c0802a6, 0x90010014, 0x38600000 | (p & 0xff), 0x48000011, 0x80010014, 0x38210010, 0x4e800020]
      v.setUint32(o, paginas[p] === 'c' ? codigo[i % 8] : paginas[p] === 'd' ? 0x3f800000 + (i << 8) : azar() >>> 0)
    }
  return dol
}

/** El ejecutable en el disco y lo que hay en la memoria de la consola */
function consolaCon(dol: Uint8Array, memoria: Uint8Array) {
  const DOL = 0x1000
  const RAM = 0x20000
  const HEAPU8 = new Uint8Array(RAM + 0x4000 + dol.length)
  HEAPU8.set(dol, DOL)
  HEAPU8.set(memoria.subarray(0x100), RAM + 0x4000)
  const enDol = (dir: number) => DOL + 0x100 + dir - 0x80004000
  const enRam = (dir: number) => RAM + dir - 0x80000000
  return { HEAPU8, _gc_dol_tam: () => dol.length, _gc_dol: () => DOL, _gc_tr_ram: () => RAM, enDol, enRam }
}

describe('un ejecutable con datos en sus secciones de texto (Mario Power Tennis y Mario Golf, v0.113.0)', () => {
  it('distingue una página de código de una de datos', () => {
    const dol = dolMezclado('cdb')
    const v = new DataView(dol.buffer)
    const leer = (a: number) => v.getUint32(0x100 + a - 0x80004000)
    const enTexto = (a: number) => a >= 0x80004000 && a < 0x80007000
    expect([0, 1, 2].map((p) => pareceCodigo(leer, 0x80004000 + p * 4096, 0x80005000 + p * 4096, enTexto))).toEqual([true, false, false])
    // El principio de la función que lleva esa instrucción
    expect(inicioDeFuncion(leer, [{ dir: 0x80004000, tam: 0x3000 }], 0x8000410c).toString(16)).toBe('80004100')
  })

  it('un bloque detrás de un salto o de una vuelta es de la función que llega a él, y no otra (v0.138.0)', () => {
    // a: con un «if», una vuelta en medio y un salto que se salta datos; b: sin prólogo; c: llega por registro (no se sigue)
    const codigo = [
      0x9421fff0, 0x7c0802a6, 0x2c030000, 0x4182000c, 0x38600001, 0x4e800020, 0x38600002, 0x48000008, 0x12345678, 0x38840001, 0x4e800020,
      0x38a50001, 0x4e800020,
      0x9421fff0, 0x7c0802a6, 0x7c6903a6, 0x4e800420, 0x38c60001, 0x4e800020,
    ]
    const Z = 0x80004000
    const leer = (a: number) => codigo[(a - Z) >> 2] ?? null
    const textos = [{ dir: Z, tam: codigo.length * 4 }]
    const de = (i: number) => (inicioDeFuncion(leer, textos, Z + i * 4) - Z) / 4
    expect([0, 4, 6, 9].map(de)).toEqual([0, 0, 0, 0])
    expect(de(11)).toBe(11)
    expect(de(17)).toBe(17)
  })

  it('las variables que cambian no cuentan como código cambiado ni pasan a la copia', () => {
    const dol = dolMezclado('ccdc')
    const m = consolaCon(dol, dol)
    m.HEAPU8[m.enRam(0x80006010)] ^= 0xff
    const c = compararDol(m)!
    expect(c).toMatchObject({ distintas: 0, codigo: 3 * 4096, bytes: 3 * 4096, tapadas: 0 })
    expect(dolReconocible(c)).toBe(true)
    adoptarTextoDeRam(m)
    expect(m.HEAPU8.slice(0x1000, 0x1000 + dol.length)).toEqual(dol)
  })

  it('lo que el juego ha movido o tapado al arrancar queda fuera, y el resto se reconoce', () => {
    // Las tres últimas páginas llevan código en el disco, y en la memoria hay otra cosa
    const dol = dolMezclado('ccccdccc')
    const m = consolaCon(dol, dolMezclado('ccccddbb', 7))
    const c = compararDol(m)!
    expect(c).toMatchObject({ distintas: 0, tapadas: 3, codigo: 7 * 4096, iguales: 4 * 4096 })
    expect(dolReconocible(c)).toBe(true)
    adoptarTextoDeRam(m)
    // Ninguna queda como código
    expect(compararDol(m)).toMatchObject({ codigo: 4 * 4096, tapadas: 0 })
    expect(m.HEAPU8.slice(m.enDol(0x80009000), m.enDol(0x8000c000)).every((x) => !x)).toBe(true)
  })

  it('sin apenas nada igual, no es ese ejecutable (o aún no está cargado)', () => {
    const dol = dolMezclado('cccccccc')
    expect(dolReconocible(compararDol(consolaCon(dol, dolMezclado('cbbbbbbb')))!)).toBe(false)
    expect(dolReconocible(compararDol(consolaCon(dol, new Uint8Array(dol.length)))!)).toBe(false)
  })

  it('una función que no está en la memoria como en la copia se encuentra y se puede dejar fuera', () => {
    const dol = dolMezclado('cc')
    const m = consolaCon(dol, dol)
    m.HEAPU8[m.enRam(0x80004105)] ^= 1
    const f = [{ dir: 0x800040e0, tam: 32 }, { dir: 0x80004100, tam: 32 }, { dir: 0x80004120, tam: 32 }]
    expect(tramosDistintos(m, f)).toEqual([f[1]])
    adoptarTextoDeRam(m, [f[1]])
    expect(m.HEAPU8.slice(m.enDol(0x80004100), m.enDol(0x80004120)).every((x) => !x)).toBe(true)
    expect(tramosDistintos(m, [f[0], f[2]])).toEqual([])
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

  it('lee del núcleo todos los contadores de la tabla: ninguno sale vacío (v0.138.0)', () => {
    const m = (k: number) => ({ _gc_tr_medida: (i: number) => k * (i + 1) * 60 }) as unknown as Parameters<typeof leerMedidasTr>[0]
    const r = medidaTraductor(leerMedidasTr(m(2)), leerMedidasTr(m(1)), 60)
    expect(r.trVectores).toBe(MEDIDA_TR.vectores + 1)
    expect(Object.entries(r).filter(([, v]) => typeof v === 'number' && !Number.isFinite(v))).toEqual([])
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
      0x2c030000, // 80003120: f2: cmpwi r3,0   (con un salto: una función seguida iría dentro de quien la llama)
      0x4d820020, // 80003124: beqlr
      0x4e800020, // 80003128: blr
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

/** Un DOL con las palabras dadas en 0x80003100 (texto 0), entrada al principio */
function dolCon(palabras: number[]): Uint8Array {
  const dol = new Uint8Array(0x100 + palabras.length * 4)
  const v = new DataView(dol.buffer)
  v.setUint32(0x00, 0x100)
  v.setUint32(0x48, 0x80003100)
  v.setUint32(0x90, palabras.length * 4)
  v.setUint32(0xe0, 0x80003100)
  palabras.forEach((p, i) => v.setUint32(0x100 + i * 4, p))
  return dol
}

describe('lo que restaura el cambio de contexto de la FPU (GameCube, v0.95.3)', () => {
  it('una función llamada antes de rfi guarda todos los registros que cambia; antes de blr, los que pide la norma', async () => {
    const GC = (await import('../../public/nucleos/traductor-gc.js' as string)).default
    GC.gen.ponerBases({ ram: 0x100000, estado: 0x80000, mapa: 0x90000, spr: 0x70000, exc: 0x60000 })
    const S = GC.gen.S
    // bl carga; <fin>; carga: lfd f2,0(r4); lfd f1,8(r4); lwz r12,16(r4); blr
    const vivas = (fin: number) => GC.traductor.traducir(GC.entorno.imagen(dolCon([0x48000009, fin, 0xc8440000, 0xc8240008, 0x81840010, 0x4e800020])), { dolphin: true }).analisis.funciones.get(0x80003108).VV
    // rfi: el código interrumpido puede tener vivo cualquier registro
    expect([S.F0 + 2, S.F1 + 2, S.F0 + 1, 12].map((r) => vivas(0x4c000064).has(r))).toEqual([true, true, true, true])
    // blr: f1 puede ser el resultado; f2 y r12 no los lee nadie
    expect([S.F0 + 2, S.F0 + 1, 12].map((r) => vivas(0x4e800020).has(r))).toEqual([false, true, false])
  })
})

/** Memoria de prueba con el traductor: RAM en 0x100000, estado en 0x80000 y mapa en 0x90000 */
async function entornoDePrueba() {
  const GC = (await import('../../public/nucleos/traductor-gc.js' as string)).default
  GC.gen.ponerBases({ ram: 0x100000, estado: 0x80000, mapa: 0x90000, spr: 0x70000, exc: 0x60000 })
  const M = GC.gen.M
  const memoria = new WebAssembly.Memory({ initial: 96 })
  const dv = new DataView(memoria.buffer)
  const u8 = new Uint8Array(memoria.buffer)
  dv.setUint32(0x80000 + M.MSR, 0x2030, true)
  const ay = new WebAssembly.Instance(new WebAssembly.Module(GC.ayudasWasm), {}).exports
  const lecturasHw: number[] = []
  const env: Record<string, unknown> = {
    mem: memoria,
    fmaD: ay.fma_d,
    fmaS: ay.fma_s,
    tiempo: () => {
      dv.setInt32(0x80000 + M.DC, 20000, true)
      return 0
    },
    mmioL: (ea: number) => {
      lecturasHw.push(ea >>> 0)
      return 0
    },
    mmioE: () => {},
  }
  const r = (n: number) => dv.getInt32(0x80000 + M.GPR + 4 * n, true)
  return { GC, M, memoria, dv, u8, env, lecturasHw, r }
}

describe('módulos del juego (.rel) traducidos aparte (GameCube, v0.81.11)', () => {
  it('lee la lista de módulos del sistema: su código, sus datos y sus entradas', () => {
    const RAM = 0x1000
    const HEAPU8 = new Uint8Array(RAM + 0x1800000)
    const v = new DataView(HEAPU8.buffer)
    const p = (a: number, x: number) => v.setUint32(RAM + (a & 0x1ffffff), x >>> 0)
    p(0x800030c8, 0x80400000) // primero de la lista
    // Módulo 3 en 0x80400000: dos secciones (código y datos) en 0x80400100
    p(0x80400000, 3)
    p(0x80400004, 0x80500000) // siguiente
    p(0x8040000c, 2)
    p(0x80400010, 0x80400100)
    p(0x80400034, 0x80400208) // prolog
    p(0x80400038, 0x80400210) // epilog
    p(0x8040003c, 0x90000000) // unresolved fuera de la RAM: no cuenta
    p(0x80400100, 0x80400201) // código (bit de ejecución)
    p(0x80400104, 0x40)
    p(0x80400108, 0x80400300) // datos
    p(0x8040010c, 0x20)
    // Módulo 7 en 0x80500000, sin código: no sale
    p(0x80500000, 7)
    p(0x8050000c, 1)
    p(0x80500010, 0x80500100)
    p(0x80500100, 0x80500200)
    p(0x80500104, 0x10)
    const lista = modulosEnRam({ HEAPU8, _gc_tr_ram: () => RAM })
    expect(lista).toEqual([
      { id: 3, cab: 0x80400000, textos: [{ dir: 0x80400200, tam: 0x40 }], datos: [{ dir: 0x80400300, tam: 0x20 }], entradas: [0x80400208, 0x80400210] },
    ])
  })

  it('una lista que da la vuelta sobre sí misma no deja colgada la revisión', () => {
    const RAM = 0x1000
    const HEAPU8 = new Uint8Array(RAM + 0x1800000)
    const v = new DataView(HEAPU8.buffer)
    const p = (a: number, x: number) => v.setUint32(RAM + (a & 0x1ffffff), x >>> 0)
    p(0x800030c8, 0x80400000)
    p(0x80400000, 1)
    p(0x80400004, 0x80400000) // el siguiente es él mismo
    p(0x8040000c, 1)
    p(0x80400010, 0x80400100)
    p(0x80400100, 0x80400201)
    p(0x80400104, 0x10)
    expect(modulosEnRam({ HEAPU8, _gc_tr_ram: () => RAM }).length).toBe(1)
  })

  it('el módulo llama al ejecutable y el ejecutable al módulo, por la tabla y sin llamadas de cola', async () => {
    const { GC, memoria, dv, env, r } = await entornoDePrueba()
    const bl = (desde: number, a: number) => (0x48000001 | ((a - desde) & 0x3fffffc)) >>> 0
    // DOL: llama por puntero a 0x80400000 (el módulo) y para; en 0x80003114, dolf: r3 += 100
    const dol = dolCon([0x3c208010, 0x3d808040, 0x7d8903a6, 0x4e800421, 0x48000000, 0x38630064, 0x4e800020])
    // Módulo en 0x80400000: r3 = 5, llama a dolf, suma 1 y llama a su modf2 (r3 *= 3)
    const modPal = [0x7c0802a6, 0x9421fff0, 0x90010014, 0x38600005, bl(0x80400010, 0x80003114), 0x38630001, bl(0x80400018, 0x80400030), 0x80010014, 0x38210010, 0x7c0803a6, 0x4e800020, 0x60000000, 0x1c630003, 0x4e800020]
    const u8 = new Uint8Array(memoria.buffer)
    GC.entorno.cargarDol(dol, u8.subarray(0x100000, 0x100000 + 0x2000000))
    modPal.forEach((x, i) => dv.setUint32(0x100000 + 0x400000 + 4 * i, x))
    const img = {
      entrada: 0x80400000,
      textos: [{ dir: 0x80400000, tam: modPal.length * 4 }],
      otrosTextos: [{ dir: 0x80003100, tam: 7 * 4 }],
      datos: [],
      leer32: (a: number) => dv.getUint32(0x100000 + ((a >>> 0) & 0x1ffffff)),
    }
    const trD = GC.traductor.traducir(GC.entorno.imagen(dol), { dolphin: true })
    const x = new WebAssembly.Instance(new WebAssembly.Module(trD.bytes), { env } as WebAssembly.Imports).exports as Record<string, any>
    GC.traductor.ponerEnMapa(memoria, trD.mapa)
    const slotBase = x.tabla.length
    // dolf solo lo llama el módulo: se traduce dentro del módulo
    expect(trD.analisis.funciones.has(0x80003114)).toBe(false)
    const trM = GC.traductor.traducir(img, { dolphin: true, modulo: { slotBase, externas: [trD] } })
    expect(trM.mapa.map(([a]: [number, number]) => a)).toEqual([0x80003114, 0x80400000, 0x80400030])
    // dolf es del DOL: sus marcas de «sin traducción» se quitan al poner el módulo (v0.81.12)
    expect(funcionesDeFuera(trM.mapa, trM.base.an, img.textos)).toEqual([{ dir: 0x80003114, tam: 8 }])
    // Ninguna llamada de cola por la tabla (a otra instancia cierran Safari)
    const b: Uint8Array = trM.bytes
    let cola = 0
    for (let i = 2; i + 2 < b.length; i++) if (b[i] === 0x13 && b[i + 2] === 0 && b[i - 2] === 0x41) cola++
    expect(cola).toBe(0)
    x.tabla.grow(trM.nTabla - slotBase)
    new WebAssembly.Instance(new WebAssembly.Module(trM.bytes), { env: { ...env, tabla: x.tabla, cvt: x.cvt, psqL: x.psqL, psqSt: x.psqSt, recip: x.recip, rsqrte: x.rsqrte, arregla: x.arregla, vacia: x.vacia } } as WebAssembly.Imports)
    GC.traductor.ponerEnMapa(memoria, trM.mapa)
    expect(GC.traductor.leerMapa(memoria, 0x80400000)).toBe(slotBase + 1)
    dv.setInt32(0x80000 + GC.gen.M.DC, 20000, true)
    const pc = x.correr(0x80003100) >>> 0
    expect(pc).toBe(0x80003110)
    expect(r(3)).toBe(((5 + 100) + 1) * 3)
  })
})

describe('direcciones sin el bit alto (GameCube, v0.81.11)', () => {
  it('un puntero nulo se lee por Dolphin (0), no de la RAM física', async () => {
    const { GC, memoria, dv, env, lecturasHw, r } = await entornoDePrueba()
    // li r3,0 ; lwz r4,0(r3) ; lwz r5,4(r3) ; b .
    const dol = dolCon([0x38600000, 0x80830000, 0x80a30004, 0x48000000])
    const u8 = new Uint8Array(memoria.buffer)
    GC.entorno.cargarDol(dol, u8.subarray(0x100000, 0x100000 + 0x2000000))
    dv.setUint32(0x100000, 0x47465a45) // «GFZE» al principio de la RAM, como la cabecera del disco
    const tr = GC.traductor.traducir(GC.entorno.imagen(dol), { dolphin: true })
    const x = new WebAssembly.Instance(new WebAssembly.Module(tr.bytes), { env } as WebAssembly.Imports).exports as Record<string, any>
    GC.traductor.ponerEnMapa(memoria, tr.mapa)
    dv.setInt32(0x80000 + GC.gen.M.DC, 20000, true)
    x.correr(0x80003100)
    expect(r(4)).toBe(0)
    expect(lecturasHw).toEqual([0, 4])
  })
})

describe('direcciones más repetidas en Dolphin (GameCube, v0.81.12)', () => {
  it('lee la tabla del núcleo: dirección, veces y ciclos', () => {
    const wasmMemory = new WebAssembly.Memory({ initial: 1 })
    let libre = 0
    const m = {
      wasmMemory,
      _malloc: (n: number) => ((libre = 64), n ? 64 : 0),
      _free: () => {},
      _gc_tr_calientes: (tabla: number, salida: number, max: number) => {
        expect(tabla).toBe(0)
        const v = new Uint32Array(wasmMemory.buffer, salida, max * 3)
        v.set([0x800828c0, 120000, 1080000, 0x80082850, 70000, 760000])
        return 2
      },
    }
    expect(leerCalientes(m as never, 0, 8)).toEqual([
      { pc: 0x800828c0, n: 120000, ciclos: 1080000 },
      { pc: 0x80082850, n: 70000, ciclos: 760000 },
    ])
    expect(libre).toBe(64)
  })

  it('un núcleo de antes, sin la tabla, no da nada', () => {
    expect(leerCalientes({ wasmMemory: new WebAssembly.Memory({ initial: 1 }), _malloc: () => 64, _free: () => {} } as never, 0, 8)).toEqual([])
  })

  it('el texto: parte de los ciclos en la de Dolphin y veces por campo en las otras', () => {
    const l = [
      { pc: 0x800828c0, n: 300, ciclos: 3000 },
      { pc: 0x80000500, n: 60, ciclos: 1000 },
    ]
    expect(textoCalientes(l, true, 60)).toBe('800828c0 75%, 80000500 25%')
    expect(textoCalientes(l, false, 60)).toBe('800828c0 x5, 80000500 x1')
  })
})

describe('accesos a direcciones que no existen (GameCube, v0.81.22)', () => {
  const nucleo = (total: number, parejas: number[]) => {
    const wasmMemory = new WebAssembly.Memory({ initial: 1 })
    return {
      wasmMemory,
      _malloc: () => 64,
      _free: () => {},
      _gc_invalidos: (salida: number, max: number) => {
        expect(parejas.length / 3).toBeLessThanOrEqual(max)
        new Uint32Array(wasmMemory.buffer, salida, 1 + max * 3).set([total, ...parejas])
        return parejas.length / 3
      },
    } as never
  }

  it('cuántos por campo y de dónde salen', () => {
    expect(leerInvalidos(nucleo(78300, [0x80073778, 0x8, 60000, 0x8003462c, 0x81800001, 18300]), 60)).toEqual({
      invalidos: 1305,
      invalidosDonde: '80073778 lee 00000008 x1000, 8003462c escribe 81800000 x305',
    })
  })

  it('sin ninguno, o con un núcleo de antes, no añade nada al registro', () => {
    expect(leerInvalidos(nucleo(0, []), 60)).toEqual({})
    expect(leerInvalidos({ wasmMemory: new WebAssembly.Memory({ initial: 1 }), _malloc: () => 64, _free: () => {} } as never, 60)).toEqual({})
  })
})

describe('rutinas escritas a mano (GameCube, v0.113.0)', () => {
  it('la que guarda valores en registros de una llamada a la siguiente los encuentra, aunque nadie más los lea', async () => {
    const { GC, M, memoria, dv, env } = await entornoDePrueba()
    // Como la de los vértices de Mario Golf: si la dirección es la de la última vez (r17), no vuelve a leer f0
    const dol = dolCon([
      0x7c038800, 0x41820008, // cmpw r3,r17 ; beq +8
      0xc0030000, // lfs f0,0(r3)
      0x7c711b78, 0xd0040000, 0x4e800020, // mr r17,r3 ; stfs f0,0(r4) ; blr
      0x3860002a, 0x4e800020, // una normal: li r3,42 ; blr
    ])
    GC.entorno.cargarDol(dol, new Uint8Array(memoria.buffer).subarray(0x100000, 0x100000 + 0x2000000))
    const img = GC.entorno.imagen(dol)
    const tr = GC.traductor.traducir({ ...img, entradas: [0x80003118] }, { dolphin: true })
    const x = new WebAssembly.Instance(new WebAssembly.Module(tr.bytes), { env } as WebAssembly.Imports).exports as Record<string, any>
    GC.traductor.ponerEnMapa(memoria, tr.mapa)
    const E = 0x80000
    dv.setFloat32(0x104000, 1.5)
    const llamar = (a: number) => {
      dv.setInt32(E + M.GPR + 12, 0x80004000 | 0, true)
      dv.setInt32(E + M.GPR + 16, a | 0, true)
      dv.setInt32(E + M.LR, 0x80000100 | 0, true)
      dv.setInt32(E + M.DC, 20000, true)
      x.correr(0x80003100)
    }
    llamar(0x80005000)
    llamar(0x80005004)
    expect([dv.getFloat32(0x105000), dv.getFloat32(0x105004)]).toEqual([1.5, 1.5])
    // Solo ella: a las demás no les cuesta nada
    expect(tr.base.an.aMano).toBe(1)
  })
})

describe('redondeo con el FPSCR (GameCube, v0.81.13)', () => {
  it('floor como el de F-Zero GX: mffs, mtfsb1 30 y 31, fctiw y mtfsf 255 lo devuelve; fctiw sigue al modo', async () => {
    const { GC, memoria, dv, env } = await entornoDePrueba()
    const dol = dolCon([
      0x3c608000, // lis r3,0x8000
      0x60634000, // ori r3,r3,0x4000
      0xc8230000, // lfd f1,0(r3)
      0xfc00048e, // mffs f0
      0xffc0004c, // mtfsb1 30
      0xffe0004c, // mtfsb1 31  (RN = 3: hacia -inf)
      0xfc40081c, // fctiw f2,f1
      0xd8430008, // stfd f2,8(r3)
      0xfdfe058e, // mtfsf 255,f0  (RN otra vez a 0)
      0xfc60081c, // fctiw f3,f1  (al más cercano, a par)
      0xd8630010, // stfd f3,16(r3)
      0x48000000, // b .
    ])
    const u8 = new Uint8Array(memoria.buffer)
    GC.entorno.cargarDol(dol, u8.subarray(0x100000, 0x100000 + 0x2000000))
    dv.setFloat64(0x100000 + 0x4000, -2.5)
    const tr = GC.traductor.traducir(GC.entorno.imagen(dol), { dolphin: true })
    expect(tr.estad.noSoportadas).toBe(0)
    const x = new WebAssembly.Instance(new WebAssembly.Module(tr.bytes), { env } as WebAssembly.Imports).exports as Record<string, any>
    GC.traductor.ponerEnMapa(memoria, tr.mapa)
    dv.setInt32(0x80000 + GC.gen.M.DC, 20000, true)
    x.correr(0x80003100)
    expect(dv.getInt32(0x100000 + 0x400c)).toBe(-3)
    expect(dv.getUint32(0x100000 + 0x4008)).toBe(0xfff80000)
    expect(dv.getInt32(0x100000 + 0x4014)).toBe(-2)
    expect(dv.getUint32(0x80000 + GC.gen.M.FPSCR, true) & 3).toBe(0)
  })
})

describe('la pila en la espera de un hilo (GameCube, v0.112.0)', () => {
  it('al pararse en la espera, r1 va a la memoria aunque el código ya no lo lea: la interrupción siguiente lo usa', async () => {
    const { GC, M, memoria, dv, env, r } = await entornoDePrueba()
    // Como el cambio de hilo del sistema: hace su hueco en la pila, espera a que haya un hilo y salta a él con rfi
    const dol = dolCon([
      0x48000009, 0x48000000, // bl f ; b .
      0x9421fff0, 0x38c00001, 0x38c60001, 0x38c60001, 0x38c60001, 0x38c60001, // stwu r1,-16(r1) ; li r6,1 ; addi r6,r6,1...
      0x80070000, 0x28000000, 0x4182fff8, // lwz r0,0(r7) ; cmplwi r0,0 ; beq -8
      0x38670000, 0x4800000d, 0x38210010, 0x4e800020, // addi r3,r7,0 ; bl g ; addi r1,r1,16 ; blr
      0x80230004, 0x4c000064, // g: lwz r1,4(r3) ; rfi
    ])
    GC.entorno.cargarDol(dol, new Uint8Array(memoria.buffer).subarray(0x100000, 0x100000 + 0x2000000))
    const tr = GC.traductor.traducir(GC.entorno.imagen(dol), { dolphin: true, pausa: 'bucles' })
    const x = new WebAssembly.Instance(new WebAssembly.Module(tr.bytes), { env } as WebAssembly.Imports).exports as Record<string, any>
    GC.traductor.ponerEnMapa(memoria, tr.mapa)
    const E = 0x80000
    const paradas = new Set<number>()
    for (let dc = 0; dc < 24; dc++) {
      dv.setInt32(E + M.GPR + 4, 0x80010000 | 0, true)
      dv.setInt32(E + M.GPR + 28, 0x80020000 | 0, true)
      dv.setInt32(E + M.DC, dc, true)
      const pc = x.correr(0x80003100) >>> 0
      if (pc !== 0x80003120) continue
      paradas.add(dv.getInt32(E + M.ERR, true))
      expect(r(1) >>> 0, `con ${dc} ciclos`).toBe(0x8000fff0)
    }
    // Las dos formas de pararse ahí: sin tiempo (4) y en espera (5)
    expect([...paradas].sort()).toEqual([4, 5])
  })
})

describe('funciones grandes en trozos (GameCube, v0.107.0)', () => {
  /** Dos bucles, uno dentro del otro, con una bifurcación: 5 vueltas por fuera y 4 por dentro, con bloques largos */
  function programa(): number[] {
    const d = (op: number, rd: number, ra: number, i: number) => ((op << 26) | (rd << 21) | (ra << 16) | (i & 0xffff)) >>> 0
    const veces = (n: number, ...p: number[]) => Array.from({ length: n }, () => p).flat()
    const salto = (bo: number, bi: number, palabras: number) => ((16 << 26) | (bo << 21) | (bi << 16) | ((palabras * 4) & 0xfffc)) >>> 0
    const dentro = veces(12, d(7, 3, 3, 3), d(26, 3, 3, 0x55)) // mulli r3,r3,3 ; xori r3,r3,0x55
    const impar = veces(12, d(14, 3, 3, 7), d(27, 3, 3, 0x21)) // addi r3,r3,7 ; xoris r3,r3,0x21
    const par = veces(12, d(26, 3, 3, 0x1234), d(12, 3, 3, -3)) // xori r3,r3,0x1234 ; addic r3,r3,-3
    const vuelta = [d(14, 6, 0, 4), ...dentro, d(13, 6, 6, -1), salto(4, 2, -(dentro.length + 1)), d(28, 5, 7, 1), salto(12, 2, impar.length + 2)]
    const cuerpo = [...vuelta, ...impar, (0x48000000 | ((par.length + 1) * 4)) >>> 0, ...par, d(13, 5, 5, -1)]
    return [
      0x48000011, // bl f
      d(14, 8, 5, 0), // addi r8,r5,0 (lo que nadie lee después no se guarda)
      d(14, 9, 6, 0), // addi r9,r6,0
      0x48000000, // b .
      d(14, 3, 0, 1),
      d(14, 5, 0, 5),
      ...cuerpo,
      salto(4, 2, -cuerpo.length),
      0x4e800020, // blr
    ]
  }

  async function correr(maxBytes: number | undefined, dc: number) {
    const { GC, M, memoria, dv, env, r } = await entornoDePrueba()
    const dol = dolCon(programa())
    GC.entorno.cargarDol(dol, new Uint8Array(memoria.buffer).subarray(0x100000, 0x100000 + 0x2000000))
    const tr = GC.traductor.traducir(GC.entorno.imagen(dol), { dolphin: true, pausa: 'bucles', ...(maxBytes ? { maxBytes } : {}) })
    const x = new WebAssembly.Instance(new WebAssembly.Module(tr.bytes), { env } as WebAssembly.Imports).exports as Record<string, any>
    GC.traductor.ponerEnMapa(memoria, tr.mapa)
    dv.setInt32(0x80000 + M.DC, dc, true)
    const pc = x.correr(0x80003100) >>> 0
    const E = 0x80000
    return { tr, tras: { pc, err: dv.getInt32(E + M.ERR, true), dc: dv.getInt32(E + M.DC, true), r3: r(3), r5: r(5), r9: r(9), lr: dv.getInt32(E + M.LR, true) } }
  }

  it('da lo mismo entera que en trozos, también si se para a mitad', async () => {
    // Entero gasta unos 670 ciclos
    for (const dc of [1_000_000, 600, 300, 90, 20]) {
      const entera = await correr(undefined, dc)
      const cortada = await correr(500, dc)
      expect(entera.tr.estad.trozos ?? 0).toBe(0)
      expect(cortada.tr.estad.trozos).toBeGreaterThan(1)
      expect(cortada.tras, `con ${dc} ciclos`).toEqual(entera.tras)
      expect(entera.tras.err).toBe(dc > 600 ? 1 : 4)
      // Las casillas de la tabla no cambian: los trozos no se ven desde fuera
      expect(cortada.tr.mapa).toEqual(entera.tr.mapa)
    }
  })
})

describe('coma flotante con la FPU apagada (GameCube, v0.124.0)', () => {
  /** f solo usa la FPU si r3 no es 0; al final, r3 += 1. Con un bucle, para que no vaya dentro de quien la llama */
  const PALABRAS = [
    0x4800000d, 0x48000000, 0x60000000, // 80003100: bl f ; b . ; nop
    0x38c00002, // 8000310c: f: li r6,2
    0x34c6ffff, 0x4082fffc, // 80003110: addic. r6,r6,-1 ; bne -4
    0x2c030000, 0x4182000c, // 80003118: cmpwi r3,0 ; beq 80003128
    0xc0240000, 0xd0240004, // 80003120: lfs f1,0(r4) ; stfs f1,4(r4)
    0x38630001, 0x4e800020, // 80003128: addi r3,r3,1 ; blr
  ]

  it('una función que solo la usa en otra rama no vuelve a Dolphin; en la que la usa, sí, y en ese punto', async () => {
    const { GC, M, memoria, dv, env, r } = await entornoDePrueba()
    const dol = dolCon(PALABRAS)
    GC.entorno.cargarDol(dol, new Uint8Array(memoria.buffer).subarray(0x100000, 0x100000 + 0x2000000))
    const tr = GC.traductor.traducir(GC.entorno.imagen(dol), { dolphin: true, pausa: 'bucles' })
    const x = new WebAssembly.Instance(new WebAssembly.Module(tr.bytes), { env } as WebAssembly.Imports).exports as Record<string, any>
    GC.traductor.ponerEnMapa(memoria, tr.mapa)
    const E = 0x80000
    const correr = (pc: number, r3: number, fpu: boolean) => {
      dv.setInt32(E + M.GPR + 12, r3, true)
      dv.setUint32(E + M.GPR + 16, 0x80020000, true)
      dv.setUint32(E + M.LR, 0x80003104, true)
      dv.setUint32(E + M.MSR, fpu ? 0x2032 : 0x0032, true)
      dv.setInt32(E + M.ERR, 0, true)
      dv.setInt32(E + M.DC, 20000, true)
      dv.setFloat32(0x100000 + 0x20000, 1.5)
      dv.setFloat32(0x100000 + 0x20004, 0)
      return x.correr(pc) >>> 0
    }
    // Con la FPU apagada y por la rama que no la usa: entera, sin salir
    expect(correr(0x8000310c, 0, false)).not.toBe(0x8000310c)
    expect(r(3)).toBe(1)
    expect(dv.getInt32(E + M.ERR, true)).not.toBe(2)
    // Por la que la usa: la sigue Dolphin donde hace falta, sin haber tocado la memoria
    expect(correr(0x8000310c, 5, false)).toBe(0x80003120)
    expect(dv.getInt32(E + M.ERR, true)).toBe(2)
    expect(r(3)).toBe(5)
    expect(dv.getFloat32(0x100000 + 0x20004)).toBe(0)
    // Y encendida, entera
    correr(0x8000310c, 5, true)
    expect(r(3)).toBe(6)
    expect(dv.getFloat32(0x100000 + 0x20004)).toBe(1.5)
    // Lo mismo en su reanudación, que entra por cualquier bloque
    const k = GC.traductor.reanudacion(tr, 0x80003118)
    const ins = new WebAssembly.Instance(new WebAssembly.Module(k.bytes), {
      env: { ...env, tabla: x.tabla, cvt: x.cvt, psqL: x.psqL, psqSt: x.psqSt, recip: x.recip, rsqrte: x.rsqrte, arregla: x.arregla, vacia: x.vacia },
    } as WebAssembly.Imports).exports as Record<string, any>
    const seguir = (r3: number, fpu: boolean) => {
      correr(0x80003104, r3, fpu)
      dv.setInt32(E + M.ERR, 0, true)
      dv.setInt32(E + M.DC, 20000, true)
      return ins['e' + k.entradas.indexOf(0x80003118)]() >>> 0
    }
    expect(seguir(0, false)).toBe(0x80003104)
    expect(r(3)).toBe(1)
    expect(seguir(5, false)).toBe(0x80003120)
    expect(r(3)).toBe(5)
    expect(seguir(5, true)).toBe(0x80003104)
    expect(r(3)).toBe(6)
  })
})

describe('reanudación por función (GameCube, v0.81.13)', () => {
  /** E llama a f; f guarda LR, llama a g (r3 += 10), suma 1 y vuelve */
  const PALABRAS = [
    0x48000009, // 80003100: bl f
    0x48000000, // 80003104: b .
    0x7c0802a6, // 80003108: f: mflr r0
    0x9421fff0, // 8000310c: stwu r1,-16(r1)
    0x90010014, // 80003110: stw r0,20(r1)
    0x4800001d, // 80003114: bl g
    0x38630001, // 80003118: addi r3,r3,1   (vuelta de g, a mitad de bloque)
    0x80010014, // 8000311c: lwz r0,20(r1)
    0x38210010, // 80003120: addi r1,r1,16
    0x7c0803a6, // 80003124: mtlr r0
    0x4e800020, // 80003128: blr
    0x60000000, // 8000312c: nop
    0x3863000a, // 80003130: g: addi r3,r3,10
    0x4e800020, // 80003134: blr
  ]

  it('traduce la función entera una vez, con una entrada en cada bloque y detrás de cada llamada', async () => {
    const { GC, memoria, dv, env, r } = await entornoDePrueba()
    const dol = dolCon(PALABRAS)
    const u8 = new Uint8Array(memoria.buffer)
    GC.entorno.cargarDol(dol, u8.subarray(0x100000, 0x100000 + 0x2000000))
    const tr = GC.traductor.traducir(GC.entorno.imagen(dol), { dolphin: true })
    const x = new WebAssembly.Instance(new WebAssembly.Module(tr.bytes), { env } as WebAssembly.Imports).exports as Record<string, any>
    GC.traductor.ponerEnMapa(memoria, tr.mapa)
    const k = GC.traductor.reanudacion(tr, 0x80003118)
    expect(k).not.toBeNull()
    expect(k.entradas).toContain(0x80003118)
    expect(k.entradas).not.toContain(0x80003108) // el inicio de f es de la traducción principal
    // la segunda pausa en f ya no pide otra: se usa la de antes (o una continuación si no es una entrada)
    expect(GC.traductor.reanudacion(tr, 0x8000311c)).toBeNull()
    const ins = new WebAssembly.Instance(new WebAssembly.Module(k.bytes), {
      env: { ...env, tabla: x.tabla, cvt: x.cvt, psqL: x.psqL, psqSt: x.psqSt, recip: x.recip, rsqrte: x.rsqrte, arregla: x.arregla, vacia: x.vacia },
    } as WebAssembly.Imports).exports as Record<string, any>
    // seguir en la vuelta de g: r3 = 5, la pila con el LR guardado de E
    const M = GC.gen.M
    dv.setInt32(0x80000 + M.GPR + 4 * 3, 5, true)
    dv.setUint32(0x80000 + M.GPR + 4 * 1, 0x80010000, true)
    dv.setUint32(0x100000 + 0x10014, 0x80003104)
    dv.setInt32(0x80000 + M.DC, 20000, true)
    const i = k.entradas.indexOf(0x80003118)
    expect(ins['e' + i]() >>> 0).toBe(0x80003104)
    expect(r(3)).toBe(6)
    expect(r(1) >>> 0).toBe(0x80010010)
    // sin llamadas de cola por la tabla (a otra instancia cierran Safari)
    let cola = 0
    for (let j = 2; j + 2 < k.bytes.length; j++) if (k.bytes[j] === 0x13 && k.bytes[j + 2] === 0 && k.bytes[j - 2] === 0x41) cola++
    expect(cola).toBe(0)
  })

  it('al volver a abrir el juego: solo el análisis da lo mismo y las de la vez anterior van juntas en un módulo (v0.81.17)', async () => {
    const { GC, memoria, dv, env, r } = await entornoDePrueba()
    const dol = dolCon(PALABRAS)
    const u8 = new Uint8Array(memoria.buffer)
    GC.entorno.cargarDol(dol, u8.subarray(0x100000, 0x100000 + 0x2000000))
    const entero = GC.traductor.traducir(GC.entorno.imagen(dol), { dolphin: true })
    const solo = GC.traductor.traducir(GC.entorno.imagen(dol), { dolphin: true, soloAnalisis: true })
    // Sin generar el código, las mismas casillas
    expect(solo.bytes).toBeNull()
    expect(solo.mapa).toEqual(entero.mapa)
    expect(solo.nTabla).toBe(entero.nTabla)
    const una = GC.traductor.reanudacion(entero, 0x80003118)
    // Dos puntos de f y uno de la entrada: dos funciones en un solo módulo
    const lote = GC.traductor.reanudaciones(solo, [0x80003118, 0x8000311c, 0x80003104])
    expect(lote).not.toBeNull()
    expect(lote.funciones).toBe(2)
    for (const e of una.entradas) expect(lote.entradas).toContain(e)
    expect(lote.entradas).toContain(0x80003104)
    // Lo ya hecho no se vuelve a pedir
    expect(GC.traductor.reanudacion(solo, 0x80003118)).toBeNull()
    const x = new WebAssembly.Instance(new WebAssembly.Module(entero.bytes), { env } as WebAssembly.Imports).exports as Record<string, any>
    GC.traductor.ponerEnMapa(memoria, entero.mapa)
    const ins = new WebAssembly.Instance(new WebAssembly.Module(lote.bytes), {
      env: { ...env, tabla: x.tabla, cvt: x.cvt, psqL: x.psqL, psqSt: x.psqSt, recip: x.recip, rsqrte: x.rsqrte, arregla: x.arregla, vacia: x.vacia },
    } as WebAssembly.Imports).exports as Record<string, any>
    // Igual que con la de una en una: seguir en la vuelta de g
    const M = GC.gen.M
    dv.setInt32(0x80000 + M.GPR + 4 * 3, 5, true)
    dv.setUint32(0x80000 + M.GPR + 4 * 1, 0x80010000, true)
    dv.setUint32(0x100000 + 0x10014, 0x80003104)
    dv.setInt32(0x80000 + M.DC, 20000, true)
    expect(ins['e' + lote.entradas.indexOf(0x80003118)]() >>> 0).toBe(0x80003104)
    expect(r(3)).toBe(6)
    expect(r(1) >>> 0).toBe(0x80010010)
  })

  it('el mapa no pisa lo que ya tiene (la entrada de otra función)', () => {
    const HEAPU32 = new Uint32Array(0x4000)
    const m = { HEAPU32, _gc_tr_pagina: () => 0x1000 }
    HEAPU32[(0x1000 + 0x104) >>> 2] = 77
    ponerEnMapa(m, [[0x80003104, 5], [0x80003108, 6]], true)
    expect(HEAPU32[(0x1000 + 0x104) >>> 2]).toBe(77)
    expect(HEAPU32[(0x1000 + 0x108) >>> 2]).toBe(6)
    ponerEnMapa(m, [[0x80003104, 5]])
    expect(HEAPU32[(0x1000 + 0x104) >>> 2]).toBe(5)
  })
})

describe('la parte lenta de un tramo (GameCube, v0.106.0)', () => {
  it('una variable que se copia conserva su valor aunque un puntero de antes sea nulo o del hardware', async () => {
    for (const puntero of [0, 0xcc002000, 0x80005020]) {
      const { GC, memoria, dv, env } = await entornoDePrueba()
      const dol = dolCon([
        0x3ca08000, // lis r5,0x8000
        0x80655000, // lwz r3,0x5000(r5): el puntero
        0x80830000, // lwz r4,0(r3)
        0x80c55010, // lwz r6,0x5010(r5): la variable
        0x80e40004, // lwz r7,4(r4)
        0x90c55014, // stw r6,0x5014(r5): su copia
        0x48000000, // b .
      ])
      const u8 = new Uint8Array(memoria.buffer)
      GC.entorno.cargarDol(dol, u8.subarray(0x100000, 0x100000 + 0x2000000))
      dv.setUint32(0x105000, puntero)
      dv.setUint32(0x105010, 0x12345678)
      const tr = GC.traductor.traducir(GC.entorno.imagen(dol), { dolphin: true })
      const x = new WebAssembly.Instance(new WebAssembly.Module(tr.bytes), { env } as WebAssembly.Imports).exports as Record<string, any>
      GC.traductor.ponerEnMapa(memoria, tr.mapa)
      dv.setInt32(0x80000 + GC.gen.M.DC, 20000, true)
      x.correr(0x80003100)
      expect(dv.getUint32(0x105014).toString(16)).toBe('12345678')
    }
  })

  it('un evento programado al escribir en el hardware acorta la cuenta sin que se pierda tiempo de la consola', async () => {
    const { GC, memoria, dv, env, r } = await entornoDePrueba()
    dv.setBigInt64(0x40000, 1_000_000n, true)
    dv.setInt32(0x40008, 20000, true)
    dv.setBigUint64(0x40010, 0n, true)
    dv.setBigUint64(0x40018, 0n, true)
    GC.gen.ponerBases({ reloj: 0x40000 })
    try {
      const DC = 0x80000 + GC.gen.M.DC
      // Como Dolphin con un evento a 1.000 ciclos (CoreTiming::ForceExceptionCheck): lo que quita de la cuenta, lo
      // quita también de la rebanada
      const mmioE = () => {
        const quedan = dv.getInt32(DC, true)
        dv.setInt32(0x40008, dv.getInt32(0x40008, true) - (quedan - 1000), true)
        dv.setInt32(DC, 1000, true)
      }
      const dol = dolCon([
        0x3ca0cc00, // lis r5,0xcc00
        0x7c6c42e6, // mftb r3
        0x90056800, // stw r0,0x6800(r5)
        0x7c8c42e6, // mftb r4
        0x48000000, // b .
      ])
      const u8 = new Uint8Array(memoria.buffer)
      GC.entorno.cargarDol(dol, u8.subarray(0x100000, 0x100000 + 0x2000000))
      const tr = GC.traductor.traducir(GC.entorno.imagen(dol), { dolphin: true })
      const x = new WebAssembly.Instance(new WebAssembly.Module(tr.bytes), { env: { ...env, mmioE } } as WebAssembly.Imports).exports as Record<string, any>
      GC.traductor.ponerEnMapa(memoria, tr.mapa)
      dv.setInt32(DC, 20000, true)
      x.correr(0x80003100)
      // La hora no salta (antes, 1.583 ticks: los 19.000 ciclos que se perdían entre 12) y la cuenta es la del evento
      expect(Math.abs((r(4) >>> 0) - (r(3) >>> 0))).toBeLessThanOrEqual(1)
      expect(dv.getInt32(DC, true)).toBeLessThanOrEqual(1000)
    } finally {
      GC.gen.ponerBases({ reloj: 0 })
    }
  })
})

describe('caché bloqueada y tubería de órdenes en el código traducido (GameCube, v0.81.13)', () => {
  it('lee y escribe la caché en 0xE0000000 y llena la tubería en 0xCC008000 sin pasar por Dolphin', async () => {
    const { GC, memoria, dv, env, lecturasHw, r } = await entornoDePrueba()
    // la caché bloqueada en 0x20000 (16 KB); el puntero de la tubería en 0x30000, que empieza en 0x30100
    GC.gen.ponerBases({ l1: 0x20000, l1tam: 0x4000, fifoPtr: 0x30000, fifoBase: 0x30100 })
    try {
      dv.setUint32(0x30000, 0x30100, true)
      const escriturasHw: number[] = []
      let vaciados = 0
      const e2 = {
        ...env,
        mmioE: (ea: number) => escriturasHw.push(ea >>> 0),
        // Dolphin manda a la GPU los bytes de 32 en 32 y deja el resto al principio
        fifo: () => {
          vaciados++
          const n = dv.getUint32(0x30000, true) - 0x30100
          new Uint8Array(memoria.buffer).copyWithin(0x30100, 0x30100 + (n & ~31), 0x30100 + n)
          dv.setUint32(0x30000, 0x30100 + (n & 31), true)
        },
      }
      const dol = dolCon([
        0x38601234, // li r3,0x1234
        0x6463abcd, // oris r3,r3,0xabcd
        0x3c80e000, // lis r4,0xe000
        0x90640004, // stw r3,4(r4)
        0x80a40004, // lwz r5,4(r4)
        0x3cc0cc00, // lis r6,0xcc00
        0x60c68000, // ori r6,r6,0x8000
        ...Array(9).fill(0x90660000), // stw r3,0(r6), nueve veces: 36 bytes
        0x48000000, // b .
      ])
      const u8 = new Uint8Array(memoria.buffer)
      GC.entorno.cargarDol(dol, u8.subarray(0x100000, 0x100000 + 0x2000000))
      const tr = GC.traductor.traducir(GC.entorno.imagen(dol), { dolphin: true })
      const x = new WebAssembly.Instance(new WebAssembly.Module(tr.bytes), { env: e2 } as WebAssembly.Imports).exports as Record<string, any>
      expect(typeof x.hwL).toBe('function')
      GC.traductor.ponerEnMapa(memoria, tr.mapa)
      dv.setInt32(0x80000 + GC.gen.M.DC, 20000, true)
      x.correr(0x80003100)
      expect(r(5) >>> 0).toBe(0xabcd1234)
      expect(dv.getUint32(0x20004)).toBe(0xabcd1234)
      expect(vaciados).toBe(1)
      expect(dv.getUint32(0x30000, true)).toBe(0x30104) // la novena, después de vaciar
      expect(dv.getUint32(0x30100)).toBe(0xabcd1234)
      expect(lecturasHw).toEqual([])
      expect(escriturasHw).toEqual([])
    } finally {
      GC.gen.ponerBases({ l1: 0, l1tam: 0, fifoPtr: 0, fifoBase: 0 })
    }
  })
})

describe('memoria compartida con dos hilos (GameCube, v0.81.14)', () => {
  it('con la memoria de Dolphin compartida, el módulo traducido la importa como compartida y funciona igual', async () => {
    const GC = (await import('../../public/nucleos/traductor-gc.js' as string)).default
    GC.gen.ponerBases({ ram: 0x100000, estado: 0x80000, mapa: 0x90000, spr: 0x70000, exc: 0x60000, compartida: true })
    try {
      const M = GC.gen.M
      const memoria = new WebAssembly.Memory({ initial: 96, maximum: 65536, shared: true })
      expect(memoria.buffer).toBeInstanceOf(SharedArrayBuffer)
      const dv = new DataView(memoria.buffer)
      dv.setUint32(0x80000 + M.MSR, 0x2030, true)
      const ay = new WebAssembly.Instance(new WebAssembly.Module(GC.ayudasWasm), {}).exports
      const env = {
        mem: memoria,
        fmaD: ay.fma_d,
        fmaS: ay.fma_s,
        tiempo: () => {
          dv.setInt32(0x80000 + M.DC, 20000, true)
          return 0
        },
        mmioL: () => 0,
        mmioE: () => {},
      }
      const dol = dolCon([0x38600007, 0x38630005, 0x48000000]) // li r3,7; addi r3,r3,5; b .
      GC.entorno.cargarDol(dol, new Uint8Array(memoria.buffer).subarray(0x100000, 0x100000 + 0x2000000))
      const tr = GC.traductor.traducir(GC.entorno.imagen(dol), { dolphin: true })
      const x = new WebAssembly.Instance(new WebAssembly.Module(tr.bytes), { env } as WebAssembly.Imports).exports as Record<string, any>
      GC.traductor.ponerEnMapa(memoria, tr.mapa)
      dv.setInt32(0x80000 + M.DC, 20000, true)
      x.correr(0x80003100)
      expect(dv.getInt32(0x80000 + M.GPR + 12, true)).toBe(12)
      // Sin marcarla, un módulo con la memoria normal no se puede instanciar sobre la compartida
      GC.gen.ponerBases({ compartida: false })
      const normal = GC.traductor.traducir(GC.entorno.imagen(dol), { dolphin: true })
      expect(() => new WebAssembly.Instance(new WebAssembly.Module(normal.bytes), { env } as WebAssembly.Imports)).toThrow()
    } finally {
      GC.gen.ponerBases({ compartida: false })
    }
  })
})

describe('registro de tiempo en el código traducido (GameCube, v0.81.14)', () => {
  it('mftbu, mftb y mfspr de TL con el reloj de Dolphin, sin volver a él', async () => {
    const { GC, memoria, dv, env, r } = await entornoDePrueba()
    // CoreTiming::Globals en 0x40000: global_timer, slice_length, fake_TB_start_value y fake_TB_start_ticks
    dv.setBigInt64(0x40000, 1_000_000n, true)
    dv.setInt32(0x40008, 20000, true)
    dv.setBigUint64(0x40010, 0x1_0000_0005n, true)
    dv.setBigUint64(0x40018, 400_000n, true)
    GC.gen.ponerBases({ reloj: 0x40000 })
    try {
      const dol = dolCon([
        0x7c6d42e6, // mftbu r3
        0x7c8c42e6, // mftb r4
        0x7cac42a6, // mfspr r5,268 (TL)
        0x48000000, // b .
      ])
      const u8 = new Uint8Array(memoria.buffer)
      GC.entorno.cargarDol(dol, u8.subarray(0x100000, 0x100000 + 0x2000000))
      const tr = GC.traductor.traducir(GC.entorno.imagen(dol), { dolphin: true })
      expect(tr.estad.noSoportadas).toBe(0)
      const x = new WebAssembly.Instance(new WebAssembly.Module(tr.bytes), { env } as WebAssembly.Imports).exports as Record<string, any>
      GC.traductor.ponerEnMapa(memoria, tr.mapa)
      dv.setInt32(0x80000 + GC.gen.M.DC, 20000, true)
      x.correr(0x80003100)
      // (1.000.000 + 20.000 - lo que queda de la cuenta - 400.000) / 12 sobre 0x1_0000_0005: con la cuenta del bloque
      // ya descontada, unos 50.000 ticks
      expect(r(3) >>> 0).toBe(1)
      expect(r(4) >>> 0).toBeGreaterThanOrEqual(0x5 + 50000)
      expect(r(4) >>> 0).toBeLessThanOrEqual(0x5 + 50001)
      expect(r(5) >>> 0).toBe(r(4) >>> 0)
      // como Dolphin, queda en TL y TU
      const spr = 0x70000 // el vector de SPR de Dolphin en el entorno de prueba
      expect(dv.getUint32(spr + 4 * 268, true)).toBe(r(4) >>> 0)
      expect(dv.getUint32(spr + 4 * 269, true)).toBe(1)
    } finally {
      GC.gen.ponerBases({ reloj: 0 })
    }
  })

  it('sin reloj (un núcleo de antes o con overclock), mftb lo hace Dolphin', async () => {
    const { GC, memoria } = await entornoDePrueba()
    const dol = dolCon([0x7c8c42e6, 0x48000000])
    const u8 = new Uint8Array(memoria.buffer)
    GC.entorno.cargarDol(dol, u8.subarray(0x100000, 0x100000 + 0x2000000))
    const tr = GC.traductor.traducir(GC.entorno.imagen(dol), { dolphin: true })
    expect(tr.estad.noSoportadas).toBe(1)
  })
})

describe('módulos reubicables para la traducción aparte (GameCube, v0.81.14)', () => {
  it('el módulo toma su sitio en la tabla de un global: el mismo código vale en cualquier casilla', async () => {
    const { GC, memoria, dv, env, r } = await entornoDePrueba()
    const bl = (desde: number, a: number) => (0x48000001 | ((a - desde) & 0x3fffffc)) >>> 0
    const dol = dolCon([0x3c208010, 0x3d808040, 0x7d8903a6, 0x4e800421, 0x48000000, 0x38630064, 0x4e800020])
    const modPal = [0x7c0802a6, 0x9421fff0, 0x90010014, 0x38600005, bl(0x80400010, 0x80003114), 0x38630001, bl(0x80400018, 0x80400030), 0x80010014, 0x38210010, 0x7c0803a6, 0x4e800020, 0x60000000, 0x1c630003, 0x4e800020]
    const u8 = new Uint8Array(memoria.buffer)
    GC.entorno.cargarDol(dol, u8.subarray(0x100000, 0x100000 + 0x2000000))
    modPal.forEach((x, i) => dv.setUint32(0x100000 + 0x400000 + 4 * i, x))
    const img = {
      entrada: 0x80400000,
      textos: [{ dir: 0x80400000, tam: modPal.length * 4 }],
      otrosTextos: [{ dir: 0x80003100, tam: 7 * 4 }],
      datos: [],
      leer32: (a: number) => dv.getUint32(0x100000 + ((a >>> 0) & 0x1ffffff)),
    }
    const trD = GC.traductor.traducir(GC.entorno.imagen(dol), { dolphin: true })
    const x = new WebAssembly.Instance(new WebAssembly.Module(trD.bytes), { env } as WebAssembly.Imports).exports as Record<string, any>
    GC.traductor.ponerEnMapa(memoria, trD.mapa)
    // Traducido sin saber dónde irá: casillas provisionales desde 0
    const trM = GC.traductor.traducir(img, { dolphin: true, modulo: { reubicable: true, externas: [trD] } })
    expect(trM.reubicable).toBe(true)
    expect(trM.mapa.map(([, k]: [number, number]) => k)).toEqual([0, 1, 2])
    // Se pone unas casillas más allá (como si antes hubiera otro módulo)
    const base = x.tabla.length + 5
    x.tabla.grow(trM.nTabla + 5)
    const glob = new WebAssembly.Global({ value: 'i32', mutable: false }, base)
    new WebAssembly.Instance(new WebAssembly.Module(trM.bytes), { env: { ...env, base: glob, tabla: x.tabla, cvt: x.cvt, psqL: x.psqL, psqSt: x.psqSt, recip: x.recip, rsqrte: x.rsqrte, arregla: x.arregla, vacia: x.vacia } } as WebAssembly.Imports)
    GC.traductor.ponerEnMapa(memoria, trM.mapa.map(([a, k]: [number, number]) => [a, base + k]))
    expect(x.tabla.get(base + 1)).toBeTruthy()
    dv.setInt32(0x80000 + GC.gen.M.DC, 20000, true)
    expect(x.correr(0x80003100) >>> 0).toBe(0x80003110)
    expect(r(3)).toBe((5 + 100 + 1) * 3)
    // Reubicado, sus casillas son las de verdad (para traducir después módulos que lo llaman)
    GC.traductor.reubicar(trM, base)
    expect(trM.propias.get(0x80400000)).toBe(base + 1)
    GC.traductor.reubicar(trM, 999)
    expect(trM.propias.get(0x80400000)).toBe(base + 1)
  })

  it('un módulo llama a otro por el mapa: su traducción no depende de qué módulos están puestos (v0.81.19)', async () => {
    const { GC, memoria, dv, env, r } = await entornoDePrueba()
    const bl = (desde: number, a: number) => (0x48000001 | ((a - desde) & 0x3fffffc)) >>> 0
    // DOL: llama por puntero al módulo B (0x80410000) y para (en 0x80003114, r3 += 100, solo para A)
    const dol = dolCon([0x3c208010, 0x3d808041, 0x7d8903a6, 0x4e800421, 0x48000000, 0x38630064, 0x4e800020])
    // Módulo A en 0x80400000 (el de la prueba de arriba): en 0x80400030, r3 *= 3
    const modA = [0x7c0802a6, 0x9421fff0, 0x90010014, 0x38600005, bl(0x80400010, 0x80003114), 0x38630001, bl(0x80400018, 0x80400030), 0x80010014, 0x38210010, 0x7c0803a6, 0x4e800020, 0x60000000, 0x1c630003, 0x4e800020]
    // Módulo B en 0x80410000: r3 = 7, llama a la de A (r3 *= 3) y suma 1
    const modB = [0x7c0802a6, 0x9421fff0, 0x90010014, 0x38600007, bl(0x80410010, 0x80400030), 0x38630001, 0x80010014, 0x38210010, 0x7c0803a6, 0x4e800020]
    const u8 = new Uint8Array(memoria.buffer)
    GC.entorno.cargarDol(dol, u8.subarray(0x100000, 0x100000 + 0x2000000))
    modA.forEach((x, i) => dv.setUint32(0x100000 + 0x400000 + 4 * i, x))
    modB.forEach((x, i) => dv.setUint32(0x100000 + 0x410000 + 4 * i, x))
    const leer32 = (a: number) => dv.getUint32(0x100000 + ((a >>> 0) & 0x1ffffff))
    const imagen = (dir: number, n: number) => ({ entrada: dir, textos: [{ dir, tam: n * 4 }], otrosTextos: [{ dir: 0x80003100, tam: 7 * 4 }], datos: [], leer32 })
    const trD = GC.traductor.traducir(GC.entorno.imagen(dol), { dolphin: true })
    const x = new WebAssembly.Instance(new WebAssembly.Module(trD.bytes), { env } as WebAssembly.Imports).exports as Record<string, any>
    GC.traductor.ponerEnMapa(memoria, trD.mapa)
    const poner = (tr: any) => {
      const base = x.tabla.length
      x.tabla.grow(tr.nTabla)
      const glob = new WebAssembly.Global({ value: 'i32', mutable: false }, base)
      new WebAssembly.Instance(new WebAssembly.Module(tr.bytes), { env: { ...env, base: glob, tabla: x.tabla, cvt: x.cvt, psqL: x.psqL, psqSt: x.psqSt, recip: x.recip, rsqrte: x.rsqrte, arregla: x.arregla, vacia: x.vacia } } as WebAssembly.Imports)
      GC.traductor.ponerEnMapa(memoria, tr.mapa.map(([a, k]: [number, number]) => [a, base + k]))
    }
    // B se traduce solo con el DOL (A no está): lo mismo antes y después de poner A
    const trB = GC.traductor.traducir(imagen(0x80410000, modB.length), { dolphin: true, modulo: { reubicable: true, externas: [trD] } })
    const trA = GC.traductor.traducir(imagen(0x80400000, modA.length), { dolphin: true, modulo: { reubicable: true, externas: [trD] } })
    const trB2 = GC.traductor.traducir(imagen(0x80410000, modB.length), { dolphin: true, modulo: { reubicable: true, externas: [trD] } })
    expect(trB.mapa.map(([a]: [number, number]) => a)).toEqual([0x80410000])
    expect([...trB2.bytes]).toEqual([...trB.bytes])
    poner(trB)
    // Sin A en el mapa, la llamada vuelve a Dolphin con la dirección de A
    dv.setInt32(0x80000 + GC.gen.M.DC, 20000, true)
    expect(x.correr(0x80003100) >>> 0).toBe(0x80400030)
    // Con A puesto después, B la encuentra en el mapa
    poner(trA)
    expect(GC.traductor.leerMapa(memoria, 0x80400030)).toBeGreaterThan(0)
    dv.setInt32(0x80000 + GC.gen.M.ERR, 0, true)
    dv.setInt32(0x80000 + GC.gen.M.DC, 20000, true)
    expect(x.correr(0x80003100) >>> 0).toBe(0x80003110)
    expect(r(3)).toBe(7 * 3 + 1)
  })
})
