import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { casillaDe } from './traductorGc'
import { TraductorAparte } from './traductorGcAparte'

declare const __VERSION_TRADUCCION_GC__: string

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
const reloj = globalThis.setTimeout
const relojes: ReturnType<typeof setTimeout>[] = []
const espera = (ms: number) => new Promise((r) => reloj(r, ms))

interface Mensaje {
  tipo: string
  clave?: string
}

/** Los ficheros de la app, en la memoria: lo que queda de una partida a la siguiente (v0.138.0) */
function ficheros() {
  const datos = new Map<string, Uint8Array<ArrayBuffer>>()
  const fichero = (n: string) => ({
    kind: 'file',
    getFile: async () => new File([datos.get(n)!], n),
    createSyncAccessHandle: async () => ({ truncate: () => undefined, write: (b: Uint8Array) => (datos.set(n, b.slice()), b.length), flush: () => undefined, close: () => undefined }),
  })
  const carpeta = {
    getFileHandle: async (n: string, o?: { create?: boolean }) => {
      if (!datos.has(n) && !o?.create) throw new Error('no hay')
      if (!datos.has(n)) datos.set(n, new Uint8Array(0))
      return fichero(n)
    },
    removeEntry: async (n: string) => void datos.delete(n),
    async *keys() {
      yield* [...datos.keys()]
    },
    async *values() {
      yield* [...datos.keys()].map(fichero)
    },
  }
  return { datos, getDirectory: async () => ({ getDirectoryHandle: async () => carpeta }) }
}

/** Con `guarda`, lo traducido y lo aprendido se guardan; `antes` cambia la memoria antes de empezar */
async function preparar({ guarda, antes }: { guarda?: ReturnType<typeof ficheros>; antes?: (w32: (a: number, v: number) => void) => void } = {}) {
  vi.resetModules()
  // El hilo de la partida anterior va en este mismo proceso: lo que le quedara pendiente acaba con él, como al terminarlo
  relojes.splice(0).forEach((x) => clearTimeout(x))
  vi.stubGlobal('setTimeout', (f: () => void, ms?: number) => { const x = reloj(f, ms); relojes.push(x); return x })
  if (guarda) vi.stubGlobal('navigator', { storage: guarda })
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
  antes?.(w32)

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
  const t = TraductorAparte.iniciar(m as never, GC, { raiz, sinCache: !guarda, juego: 'PRUEBA', crearHilo: () => hilo as never })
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
  return { t, m, cuentas, regiones, vigilados, w32, pedir, poner, llegue, entregar, casilla, correr, hilo, llegados: () => alMotor }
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

describe('lo aprendido de un juego de GameCube se guarda para la vez siguiente (v0.138.0)', () => {
  // Lo que aún tenga a medias el hilo de la prueba anterior
  beforeEach(() => {
    vi.stubGlobal('postMessage', () => undefined)
    return espera(400)
  })

  /** Una partida en la que se aprende el trozo suelto entero */
  const aprender = async (guarda: ReturnType<typeof ficheros>) => {
    const a = await preparar({ guarda })
    await a.poner(F1, H, G, K)
    expect(a.correr(G)).toBe(65)
    // Cuando deja de crecer, se traduce junto y se guarda
    await vi.waitFor(() => { if (!a.llegados().some((x) => x.tipo === 'guardado' && (x as unknown as { que: string }).que === 'funciones')) throw new Error('sin guardar') }, { timeout: 12000, interval: 50 })
    expect(a.llegados().some((x) => x.tipo === 'zonaConocida')).toBe(true)
    await a.entregar()
    return a
  }

  it('el código suelto se reconoce en la memoria y se pone sin que el juego lo ejecute', async () => {
    const guarda = ficheros()
    const a = await aprender(guarda)
    expect([...guarda.datos.keys()].some((n) => n === 'puntos-juego-PRUEBA.json')).toBe(true)
    // El juego lo vuelve a cargar en la misma partida: se pone otra vez, sin esperar al intérprete
    a.regiones.length = 0
    expect(a.t.revisar().quitados).toHaveLength(1)
    expect(a.casilla(F1)).toBe(0)
    await a.llegue('nuevas')
    await a.entregar()
    expect(a.correr(G)).toBe(65)
    a.t.cerrar()
    // Y en la partida siguiente
    const b = await preparar({ guarda })
    await b.llegue('nuevas')
    expect((b.llegados().find((x) => x.tipo === 'nuevas') as unknown as { desdeCache: boolean }).desdeCache).toBe(true)
    await b.entregar()
    for (const f of [F1, G, H, K]) expect(b.casilla(f)).toBeGreaterThan(0)
    expect(b.correr(F1)).toBe(65)
    expect(b.correr(K)).toBe(6)
    // Lo que no se conocía se sigue traduciendo al aparecer
    await b.poner(N)
    expect(b.casilla(N)).toBeGreaterThan(0)
    b.t.cerrar()
  }, 30000)

  it('si en la memoria hay otro código, no se pone el de la vez anterior', async () => {
    const guarda = ficheros()
    ;(await aprender(guarda)).t.cerrar()
    const b = await preparar({ guarda, antes: (w32) => w32(F1 + 8, 0x38630064) })
    await espera(300)
    expect(b.llegados().some((x) => x.tipo === 'nuevas')).toBe(false)
    expect(b.casilla(F1)).toBe(0)
    await b.poner(F1)
    expect(b.correr(F1)).toBe(5 + 59 + 100)
    b.t.cerrar()
  }, 30000)

  it('si el juego quita o cambia el trozo mientras llega lo de la caché, no se pone', async () => {
    const guarda = ficheros()
    ;(await aprender(guarda)).t.cerrar()
    const b = await preparar({ guarda })
    await b.llegue('nuevas')
    // Ha vaciado la caché de instrucciones de esa zona: la región ya no está
    b.m._gc_tr_region(F1, 4, 0)
    await b.entregar()
    expect(b.casilla(F1)).toBe(0)
    // Y el hilo no se pone a traducir todo lo de un trozo que ya no está
    await espera(300)
    expect(b.llegados().filter((x) => x.tipo === 'nuevas')).toHaveLength(0)
    // Y al ponerlo otra vez, cambia sin avisar entre la comparación del hilo y la llegada
    b.t.revisar()
    await b.llegue('nuevas')
    b.w32(F1 + 8, 0x38630064)
    await b.entregar()
    expect(b.casilla(F1)).toBe(0)
    b.t.revisar()
    await espera(100)
    await b.entregar()
    // Lo que cambia sin avisar cuenta como datos: vuelve al intérprete sin haber hecho nada, y nunca con el código de antes
    await b.poner(F1)
    expect(b.correr(F1)).toBe(5)
    b.t.cerrar()
  }, 30000)

  it('el trozo que se usa no se olvida porque lleguen otros después', async () => {
    const guarda = ficheros()
    ;(await aprender(guarda)).t.cerrar()
    const leer = () => JSON.parse(new TextDecoder().decode(guarda.datos.get('puntos-juego-PRUEBA.json'))) as { zonas: { id: string; dir: number; tam: number; muestra: unknown[] }[]; tapados: unknown[]; version: string }
    const a = leer()
    const { id } = a.zonas[0]
    // Otros 23, de otro sitio, aprendidos detrás
    const otros = Array.from({ length: 23 }, (_, k) => ({ id: `otro${k}`, dir: 0x80400000 + k * 0x1000, tam: 4096, muestra: [{ dir: 0x80400000 + k * 0x1000, tam: 64, suma: 1 }] }))
    guarda.datos.set('puntos-juego-PRUEBA.json', new TextEncoder().encode(JSON.stringify({ ...a, zonas: [...a.zonas, ...otros] })))
    const b = await preparar({ guarda })
    await b.llegue('nuevas')
    await b.entregar()
    expect(b.correr(G)).toBe(65)
    expect(leer().zonas).toHaveLength(24)
    expect(leer().zonas.at(-1)!.id).toBe(id)
    b.t.cerrar()
  }, 30000)

  it('un fichero a medias no da direcciones cualquiera', async () => {
    const { entenderAprendidoGc } = await import('./cacheGc')
    const vacio = { zonas: [], tapados: [] }
    expect(entenderAprendidoGc('{"zonas":[{"id":"a"')).toEqual(vacio)
    expect(entenderAprendidoGc('{"zonas":[]}')).toEqual(vacio)
    const zona = { id: 'a', dir: Z, tam: 4096, muestra: [{ dir: Z, tam: 64, suma: 1 }] }
    const mala = { ...zona, muestra: [{ dir: Z + 4096, tam: 64, suma: 1 }] }
    const lista = { zonas: [zona, mala, { ...zona, dir: 0 }], tapados: [{ dir: 0x80003100, tam: 16 }, { dir: 3, tam: 1 }] }
    expect(entenderAprendidoGc(JSON.stringify({ ...lista, version: __VERSION_TRADUCCION_GC__ }))).toEqual({ zonas: [zona], tapados: [{ dir: 0x80003100, tam: 16 }] })
    // Las funciones que se quedan en el intérprete, solo para la misma versión
    expect(entenderAprendidoGc(JSON.stringify({ ...lista, version: 'otra' }))).toEqual({ zonas: [zona], tapados: [] })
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
