import { afterEach, describe, expect, it, vi } from 'vitest'
import { casillaDe } from './traductorGc'
import { TraductorAparte } from './traductorGcAparte'

/**
 * El traductor de GameCube con su hilo de verdad (en el mismo proceso) y un Dolphin de mentira: su memoria, el mapa de
 * direcciones y las regiones. Los programas son propios. Para lo que pasa cuando el juego cambia su código mientras el
 * hilo traduce (v0.115.0).
 */
const RAM = 0x100000
const ESTADO = 0x10000
const MAPA = 0x40000
const DOL = 0x20000
/** Código suelto: el que carga el juego por su cuenta */
const Z = 0x80100000
const F1 = Z
const G = Z + 0x400
const H = Z + 0x800
const N = Z + 0xa00
const K = Z + 0xc00
/** Una función del ejecutable a la que solo llama el código suelto */
const X = 0x80003110
const BLR = 0x4e800020
const bl = (de: number, a: number) => 0x48000001 | ((a - de) & 0x3fffffc)
/** Una función que llama a otra */
const queLlama = (en: number, a: number) => [0x9421fff0, 0x7c0802a6, 0x90010014, bl(en + 12, a), 0x80010014, 0x7c0803a6, 0x38210010, BLR]
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms))

interface Mensaje {
  tipo: string
  clave?: string
}

async function preparar() {
  vi.resetModules()
  const memoria = new WebAssembly.Memory({ initial: 1400 })
  const H8 = new Uint8Array(memoria.buffer)
  const H32 = new Uint32Array(memoria.buffer)
  const DV = new DataView(memoria.buffer)
  let libre = 0x2000000
  const reservar = (n: number) => {
    const p = libre
    libre += (n + 15) & ~15
    H8.fill(0, p, p + n)
    return p
  }
  const w32 = (a: number, v: number) => DV.setUint32(RAM + (a & 0x1ffffff), v >>> 0)
  const pon = (a: number, l: number[]) => l.forEach((p, i) => w32(a + 4 * i, p))
  // Ocho funciones iguales: r3 += 1, r4 += 1
  const programa = Array.from({ length: 8 }, () => [0x38630001, 0x38840001, BLR, 0]).flat()
  const dol = new Uint8Array(0x100 + programa.length * 4)
  const v = new DataView(dol.buffer)
  for (const [en, valor] of [[0, 0x100], [0x48, 0x80003100], [0x90, programa.length * 4], [0xe0, 0x80003100]]) v.setUint32(en, valor)
  programa.forEach((p, i) => v.setUint32(0x100 + 4 * i, p))
  H8.set(dol, DOL)
  pon(0x80003100, programa)
  pon(F1, [...Array<number>(60).fill(0x38630001), BLR])
  pon(G, queLlama(G, F1))
  // h salta un dato que lleva dentro
  pon(H, [0x48000008, 0x12345678, 0x38a50001, BLR])
  for (let k = 0; k < 20; k++) pon(N + k * 16, [0x38c60001, 0x38e70001, BLR, 0])
  pon(K, queLlama(K, X))

  const cuentas = { paginas: 0, correr: 0 }
  const regiones: [number, number][] = []
  const vigilados: [number, number][] = []
  const pagina = (dir: number, crear: boolean) => {
    const i = (MAPA >>> 2) + (((dir >>> 0) - 0x80000000) >>> 12)
    if (!H32[i] && crear) H32[i] = reservar(0x1080)
    return H32[i]
  }
  const wasmTable = new WebAssembly.Table({ element: 'anyfunc', initial: 10 })
  // Leer y escribir el hardware: nada
  const nada = new WebAssembly.Module(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 13, 2, 96, 2, 127, 127, 1, 127, 96, 3, 127, 127, 127, 0, 3, 3, 2, 0, 1, 7, 9, 2, 1, 108, 0, 0, 1, 101, 0, 1, 10, 9, 2, 4, 0, 65, 0, 11, 2, 0, 11]))
  const hw = new WebAssembly.Instance(nada).exports as Record<string, () => void>
  wasmTable.set(1, hw.l)
  wasmTable.set(2, hw.e)
  const m = {
    HEAPU8: H8,
    HEAPU32: H32,
    wasmMemory: memoria,
    wasmTable,
    addFunction: () => ++cuentas.correr && 5,
    _malloc: reservar,
    _free: () => undefined,
    _gc_dol_tam: () => dol.length,
    _gc_dol: () => DOL,
    _gc_tr_ram: () => RAM,
    _gc_tr_preparar: () => ESTADO,
    _gc_tr_mapa: () => MAPA,
    _gc_tr_pagina: (d: number) => {
      cuentas.paginas++
      const o = (d >>> 0) - 0x80000000
      return o < 0 || o >= 0x1800000 ? 0 : pagina(d, true)
    },
    _gc_tr_spr: () => 0x30000,
    _gc_tr_excepciones: () => 0x3f000,
    _gc_tr_region: (dir: number, tam: number, que: number) => {
      const lo = dir >>> 0
      if (que === 0 || que === 1) {
        for (let a = lo; a < lo + tam; a += 4) {
          const p = pagina(a, que === 1)
          if (p) H32[(p + (a & 0xffc)) >>> 2] = 0
        }
        for (let k = regiones.length - 1; k >= 0; k--) if (lo + tam > regiones[k][0] && lo < regiones[k][0] + regiones[k][1]) regiones.splice(k, 1)
        if (que === 1) regiones.push([lo, tam])
      }
      return regiones.some((r) => r[0] === lo) ? 1 : 0
    },
    _gc_tr_activo: () => 1,
    _gc_tr_funciones: (p: number) => {
      H32[p >>> 2] = 1
      H32[(p >>> 2) + 1] = 2
    },
    _gc_tr_activar: () => undefined,
    _gc_tr_codigo: (p: number, n: number) => {
      for (let i = 0; i < n; i++) vigilados.push([H32[(p >>> 2) + 2 * i], H32[(p >>> 2) + 2 * i + 1]])
    },
    _gc_tr_medida: () => 0,
    puchiTraductor: undefined as undefined | { continuacion(pc: number): number },
  }

  let alMotor: Mensaje[] = []
  vi.stubGlobal('postMessage', (x: Mensaje) => alMotor.push(x))
  await import('./traductorGc.worker')
  const alHilo = (globalThis as unknown as { onmessage: (e: { data: unknown }) => void }).onmessage
  const GC = (await import('../../public/nucleos/traductor-gc.js' as string)).default
  const hilo = { postMessage: (x: unknown) => { const y = structuredClone(x); queueMicrotask(() => alHilo({ data: y })) }, terminate: () => undefined, onmessage: null as null | ((e: { data: unknown }) => void), onerror: null }
  const raiz = new URL('../../public/nucleos/', import.meta.url).href
  const t = TraductorAparte.iniciar(m as never, GC, { raiz, sinCache: true, crearHilo: () => hilo as never })
  const entregar = async () => {
    const l = alMotor
    alMotor = []
    for (const data of l) hilo.onmessage!({ data })
    await espera(10)
  }
  /** Espera a que el hilo tenga algo para el motor de ese tipo */
  const llegue = async (tipo: string) => vi.waitFor(() => { if (!alMotor.some((x) => x.tipo === tipo)) throw new Error(`sin «${tipo}»`) }, { timeout: 5000, interval: 10 })
  await llegue('dol')
  await entregar()
  expect(t.error).toBe('')
  const casilla = (dir: number) => casillaDe(m, dir)
  /** Ejecuta una función con r3 = 5 y devuelve cómo queda; null si no está traducida (la hace el intérprete) */
  const correr = (dir: number) => {
    if (!casilla(dir)) return null
    const pr = (r: number, valor: number) => DV.setUint32(GC.gen.dirRanura(r), valor >>> 0, true)
    pr(1, 0x80200000)
    pr(3, 5)
    pr(104, 0x80003100)
    DV.setInt32(ESTADO + GC.gen.M.DC, 100000, true)
    ;((t as unknown as { tabla: WebAssembly.Table }).tabla.get(casilla(dir)) as () => number)()
    return DV.getUint32(GC.gen.dirRanura(3), true)
  }
  const pedir = (pc: number) => m.puchiTraductor!.continuacion(pc)
  /** Pide funciones y las deja puestas */
  const poner = async (...pcs: number[]) => {
    for (const pc of pcs) pedir(pc)
    await llegue('nuevas')
    await entregar()
  }
  return { t, m, cuentas, regiones, vigilados, w32, pedir, poner, llegue, entregar, casilla, correr, hilo }
}

afterEach(() => vi.unstubAllGlobals())

describe('código suelto de GameCube que cambia mientras se traduce (v0.115.0)', () => {
  it('lo que llega tarde de un trozo que se ha quitado no se pone en el que ocupa su sitio', async () => {
    const { t, w32, pedir, poner, llegue, entregar, casilla, correr } = await preparar()
    await poner(F1, H)
    expect(correr(F1)).toBe(65)
    // g llama a f1 por su casilla. Mientras se traduce, cambia un dato de dentro de h y el trozo se quita
    pedir(G)
    await llegue('nuevas')
    w32(H + 4, 0x12345679)
    expect(t.revisar().quitados).toHaveLength(1)
    // El juego sigue en el mismo sitio: un trozo nuevo
    expect(pedir(F1)).toBe(2)
    await entregar()
    expect(casilla(G)).toBe(0)
    await llegue('nuevas')
    await entregar()
    expect(correr(F1)).toBe(65)
    await poner(G)
    expect(correr(G)).toBe(65)
  })

  it('una función del ejecutable que solo llama el código suelto se compara con la memoria y se vigila', async () => {
    const a = await preparar()
    await a.poner(K)
    expect(a.correr(K)).toBe(6)
    expect(a.vigilados.some(([d, n]) => X >= d && X < d + n)).toBe(true)
    // Y si el juego la cambia antes de que llegue, no se pone la vieja
    const b = await preparar()
    b.pedir(K)
    await b.llegue('nuevas')
    b.w32(X, 0x38630064)
    await b.entregar()
    expect(b.casilla(K)).toBe(0)
    expect(b.casilla(X)).toBe(0)
  })

  it('si cambia lo que aún no estaba traducido, el trozo se vuelve a copiar y se traduce lo nuevo', async () => {
    const { m, t, w32, pedir, poner, casilla } = await preparar()
    await poner(F1)
    w32(N, 0x38c60007)
    expect(t.revisar().quitados).toHaveLength(0)
    await poner(N)
    expect(casilla(N)).toBe(0)
    expect(m._gc_tr_region(Z - 4096, 0, 2)).toBe(0)
    expect(pedir(N)).toBe(2)
    await poner(N)
    expect(casilla(N)).toBeGreaterThan(0)
  })

  it('la respuesta a una petición de antes no deja sin traducir el código nuevo', async () => {
    const { t, regiones, pedir, poner, hilo } = await preparar()
    await poner(F1)
    expect(pedir(N)).toBe(2)
    // El juego vacía la caché de instrucciones: hay código nuevo ahí
    regiones.length = 0
    expect(t.revisar().quitados).toHaveLength(1)
    hilo.onmessage!({ data: { tipo: 'sinContinuacion', pc: N, ms: 0 } })
    await espera(5)
    expect(pedir(N)).toBe(2)
  })
})

describe('el ejecutable de GameCube traducido otra vez (v0.115.0)', () => {
  it('ocupa el mismo sitio en la tabla de Dolphin, y solo se crean las páginas de su código', async () => {
    const { m, t, cuentas } = await preparar()
    // Hasta la v0.114.0 recorría toda la memoria: un millón
    expect(cuentas.paginas).toBeLessThan(10)
    expect(cuentas.correr).toBe(1)
    const primera = m.wasmTable.get(5)
    const GC = (await import('../../public/nucleos/traductor-gc.js' as string)).default
    const mensajes: Mensaje[] = []
    vi.stubGlobal('postMessage', (x: Mensaje) => mensajes.push(x))
    vi.resetModules()
    await import('./traductorGc.worker')
    const alHilo = (globalThis as unknown as { onmessage: (e: { data: unknown }) => void }).onmessage
    const hilo = { postMessage: (x: unknown) => alHilo({ data: structuredClone(x) }), terminate: () => undefined, onmessage: null as null | ((e: { data: unknown }) => void), onerror: null }
    t.cerrar()
    const otro = TraductorAparte.iniciar(m as never, GC, { raiz: new URL('../../public/nucleos/', import.meta.url).href, sinCache: true, crearHilo: () => hilo as never })
    await vi.waitFor(() => expect(mensajes.some((x) => x.tipo === 'dol')).toBe(true), { timeout: 5000 })
    for (const data of mensajes) hilo.onmessage!({ data })
    await vi.waitFor(() => expect(otro.info).not.toBeNull())
    expect(cuentas.correr).toBe(1)
    expect(m.wasmTable.get(5)).not.toBe(primera)
    expect(m.wasmTable.get(5)).not.toBeNull()
  })
})
