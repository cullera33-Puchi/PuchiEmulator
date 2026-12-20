/**
 * GameCube: el código del juego traducido a WebAssembly como procesador de Dolphin.
 *
 * Dolphin, sin recompilador en WebAssembly, interpreta el código del Gekko (su CachedInterpreter). La app
 * traduce el ejecutable principal del disco (main.dol) a un módulo de WebAssembly con el traductor propio
 * (scripts/gc_prueba/traductor, empaquetado en public/nucleos/traductor-gc.js), lo instancia sobre la
 * memoria de Dolphin y se lo da como procesador: cuando el PC cae en el texto traducido, Dolphin copia los
 * registros al bloque de estado del traductor y llama a su despachador (Puchi::Traducido, parche de
 * nucleos/dolphin.patch). Lo que el código traducido no hace (instrucciones del sistema, registros con
 * efectos, el código cargado después) lo sigue haciendo Dolphin.
 *
 * - Bases: la RAM, el bloque de estado, el mapa de funciones y el vector de SPR viven en la memoria de
 *   Dolphin; el traductor las lleva en los desplazamientos de cada acceso (`ponerBases`).
 * - Los accesos fuera de la RAM (registros del hardware, caché bloqueada) llaman a `gc_mmio_leer` y
 *   `gc_mmio_escribir` de Dolphin, importadas sin pasar por JavaScript (desde su tabla de funciones).
 * - Continuaciones: tras una pausa a mitad de función (fin de la rebanada de tiempo, una interrupción),
 *   la parte que queda se traduce en un módulo pequeño al momento (`continuacion`).
 */

/** Lo que usa el traductor del módulo de Dolphin */
export interface ModuloConTraductor {
  HEAPU8: Uint8Array
  HEAPU32: Uint32Array
  wasmMemory: WebAssembly.Memory
  wasmTable: WebAssembly.Table
  addFunction(f: (...args: number[]) => number, firma: string): number
  _malloc(n: number): number
  _free(p: number): void
  _gc_dol_tam(): number
  _gc_dol(): number
  _gc_tr_ram(): number
  _gc_tr_preparar(lo: number, len: number): number
  _gc_tr_mapa(): number
  _gc_tr_spr(): number
  _gc_tr_excepciones(): number
  _gc_tr_funciones(salida: number): void
  _gc_tr_activar(funcion: number): void
  _gc_tr_medida(cual: number): number
  puchiTraductor?: { continuacion(pc: number): number }
}

/** El traductor empaquetado (globalThis.GC de scripts/gc_prueba/traductor) */
interface Traduccion {
  bytes: Uint8Array | null
  estad: { funciones: number; instrucciones: number; noSoportadas: number; sinTraducir: number; esperas?: number }
  ms: { analisis: number; generar: number; total: number }
}
interface ContinuacionTr {
  bytes: Uint8Array
}
export interface Traductor {
  gen: { M: Record<string, number>; ponerBases(b: { ram: number; estado: number; mapa: number; spr: number; exc: number }): void }
  entorno: { imagen(dol: Uint8Array): { textos: { dir: number; tam: number }[] } }
  traductor: {
    traducir(img: unknown, opciones: Record<string, unknown>): Traduccion
    continuacion(tr: Traduccion, pc: number): ContinuacionTr | null
  }
  ayudasWasm: Uint8Array
}

/** Carga el traductor (un módulo de unos 150 KB) */
export async function cargarTraductor(raiz: string): Promise<Traductor> {
  const m = (await import(/* @vite-ignore */ `${raiz}traductor-gc.js`)) as { default: Traductor }
  return m.default
}

/** Lo que cuenta el registro al activar el traductor */
export interface InfoTraductor {
  funciones: number
  /** Bucles de espera reconocidos (el resto de la rebanada pasa sin trabajo, como en Dolphin) */
  esperas: number
  instrucciones: number
  noSoportadas: number
  kbTexto: number
  kbModulo: number
  msAnalisis: number
  msGenerar: number
  msCompilar: number
  msTotal: number
}

/** Contadores del núcleo (`gc_tr_medida`) */
export const MEDIDA_TR = {
  entradas: 0, noSoportadas: 1, sinTraducir: 2, pausas: 3, paradas: 4, continuaciones: 5, sinContinuacion: 6,
  ciclosTr: 7, ciclosInt: 8, bloquesInt: 9, mmioL: 10, mmioE: 11, invalidadas: 12, invalidadaDir: 13,
  cambios: 14, cambioDir: 15, activo: 16, esperas: 17,
} as const
const N_MEDIDAS = 18

/**
 * Si el código del ejecutable del disco ya está en la memoria de la consola, tal cual (las 7 secciones de
 * texto del DOL). Antes de activar el traductor: si el juego aún no lo ha cargado, se espera.
 */
export function dolEnRam(m: Pick<ModuloConTraductor, 'HEAPU8' | '_gc_dol_tam' | '_gc_dol' | '_gc_tr_ram'>): boolean {
  const n = m._gc_dol_tam()
  const ram = m._gc_tr_ram() >>> 0
  if (n < 0x100 || !ram) return false
  const h = m.HEAPU8
  const p = m._gc_dol() >>> 0
  const b32 = (o: number) => ((h[p + o] << 24) | (h[p + o + 1] << 16) | (h[p + o + 2] << 8) | h[p + o + 3]) >>> 0
  let alguna = false
  for (let s = 0; s < 7; s++) {
    const off = b32(s * 4)
    const dir = b32(0x48 + s * 4)
    const tam = b32(0x90 + s * 4)
    if (!tam || off + tam > n) continue
    const f = ram + (dir & 0x01ffffff)
    for (let i = 0; i < tam; i++) if (h[f + i] !== h[p + off + i]) return false
    alguna = true
  }
  return alguna
}

/**
 * Traduce el DOL del disco y lo activa en Dolphin. Después del primer campo (la RAM ya existe y el DOL ya
 * está cargado). Devuelve lo que ha hecho o un error (el juego sigue con el intérprete de Dolphin).
 */
export function activarTraductor(m: ModuloConTraductor, GC: Traductor): InfoTraductor {
  const n = m._gc_dol_tam()
  if (n < 0x100) throw new Error('el disco no tiene ejecutable que traducir')
  const p = m._gc_dol() >>> 0
  const dol = m.HEAPU8.slice(p, p + n)
  const img = GC.entorno.imagen(dol)
  let lo = 0xffffffff
  let hi = 0
  for (const s of img.textos) {
    lo = Math.min(lo, s.dir)
    hi = Math.max(hi, s.dir + s.tam)
  }
  const len = hi - lo
  if (len <= 0) throw new Error('el ejecutable no tiene código')
  const estado = m._gc_tr_preparar(lo, len) >>> 0
  if (!estado) throw new Error('no hay memoria para el código traducido')
  const mapa = m._gc_tr_mapa() >>> 0
  const ram = m._gc_tr_ram() >>> 0
  if (!ram) throw new Error('la consola no ha arrancado')
  GC.gen.ponerBases({ ram, estado, mapa, spr: m._gc_tr_spr() >>> 0, exc: m._gc_tr_excepciones() >>> 0 })
  const B = GC.gen.M
  const t0 = performance.now()
  const tr = GC.traductor.traducir(img, { dolphin: true })
  const t1 = performance.now()
  const bytes = tr.bytes
  if (!bytes) throw new Error('el traductor no ha dado nada')
  const modulo = new WebAssembly.Module(bytes as BufferSource)
  const t2 = performance.now()
  tr.bytes = null
  // Tablas de escala de la cuantización (psq_l y psq_st)
  {
    const d = new DataView(m.wasmMemory.buffer)
    for (let i = 0; i < 64; i++) {
      const dq = i < 32 ? 2 ** -i : 2 ** (64 - i)
      const cq = i < 32 ? 2 ** i : 2 ** -(64 - i)
      d.setFloat32(estado + B.DECUANT + 4 * i, dq, true)
      d.setFloat32(estado + B.CUANT + 4 * i, cq, true)
    }
  }
  // Los accesos fuera de la RAM, directamente desde la tabla de funciones de Dolphin
  const fp = m._malloc(8)
  m._gc_tr_funciones(fp)
  const mmioL = m.wasmTable.get(m.HEAPU32[fp >>> 2])
  const mmioE = m.wasmTable.get(m.HEAPU32[(fp >>> 2) + 1])
  m._free(fp)
  const ayudas = new WebAssembly.Instance(new WebAssembly.Module(GC.ayudasWasm as BufferSource), {}).exports
  const env: Record<string, WebAssembly.ExportValue> = {
    mem: m.wasmMemory,
    fmaD: ayudas.fma_d,
    fmaS: ayudas.fma_s,
    tiempo: (() => 1) as unknown as WebAssembly.ExportValue,
    mmioL,
    mmioE,
  }
  const inst = new WebAssembly.Instance(modulo, { env })
  const x = inst.exports as Record<string, WebAssembly.ExportValue>
  const tabla = x.tabla as WebAssembly.Table
  m.puchiTraductor = {
    continuacion(pc: number): number {
      const k = GC.traductor.continuacion(tr, pc >>> 0)
      if (!k) return 0
      const i2 = new WebAssembly.Instance(new WebAssembly.Module(k.bytes as BufferSource), {
        env: { ...env, tabla, cvt: x.cvt, psqL: x.psqL, psqSt: x.psqSt, recip: x.recip, rsqrte: x.rsqrte },
      })
      const slot = tabla.grow(1)
      tabla.set(slot, i2.exports.f as unknown as (...a: unknown[]) => unknown)
      new DataView(m.wasmMemory.buffer).setUint32(mapa + ((pc >>> 0) - lo), slot, true)
      return 1
    },
  }
  m._gc_tr_activar(m.addFunction(x.correr as unknown as (...args: number[]) => number, 'ii'))
  return {
    funciones: tr.estad.funciones,
    esperas: tr.estad.esperas ?? 0,
    instrucciones: tr.estad.instrucciones,
    noSoportadas: tr.estad.noSoportadas,
    kbTexto: Math.round(len / 1024),
    kbModulo: Math.round(bytes.length / 1024),
    msAnalisis: Math.round(tr.ms.analisis),
    msGenerar: Math.round(tr.ms.generar),
    msCompilar: Math.round(t2 - t1),
    msTotal: Math.round(performance.now() - t0),
  }
}

/** Lectura de los contadores del traductor (acumulados) */
export function leerMedidasTr(m: ModuloConTraductor): number[] {
  return Array.from({ length: N_MEDIDAS }, (_, i) => m._gc_tr_medida(i))
}

/**
 * Medidas del traductor para «Rendimiento», por campo desde la lectura anterior: el porcentaje de la CPU
 * de la consola que ha hecho el código traducido (`trPct`), las entradas y por qué ha vuelto a Dolphin, y
 * los accesos fuera de la RAM. Con `trCambio` el juego ha cambiado su código y todo vuelve a Dolphin.
 */
export function medidaTraductor(ahora: number[], antes: number[], campos: number): Record<string, number | string> {
  const d = ahora.map((v, i) => v - (antes[i] ?? 0))
  const f = Math.max(1, campos)
  const ciclos = d[MEDIDA_TR.ciclosTr] + d[MEDIDA_TR.ciclosInt]
  const r: Record<string, number | string> = {
    trActivo: ahora[MEDIDA_TR.activo],
    trPct: ciclos > 0 ? Math.round((1000 * d[MEDIDA_TR.ciclosTr]) / ciclos) / 10 : 0,
    trEntradas: Math.round(d[MEDIDA_TR.entradas] / f),
    trNoSoportadas: Math.round(d[MEDIDA_TR.noSoportadas] / f),
    trSinTraducir: Math.round(d[MEDIDA_TR.sinTraducir] / f),
    trPausas: Math.round(d[MEDIDA_TR.pausas] / f),
    trContinuaciones: d[MEDIDA_TR.continuaciones],
    trBloquesDolphin: Math.round(d[MEDIDA_TR.bloquesInt] / f),
    trLecturasHw: Math.round(d[MEDIDA_TR.mmioL] / f),
    trEscriturasHw: Math.round(d[MEDIDA_TR.mmioE] / f),
    trEsperas: Math.round(d[MEDIDA_TR.esperas] / f),
  }
  if (ahora[MEDIDA_TR.invalidadas]) r.trInvalidadas = `${ahora[MEDIDA_TR.invalidadas]} en ${hex(ahora[MEDIDA_TR.invalidadaDir])}`
  if (ahora[MEDIDA_TR.cambios]) r.trCambio = hex(ahora[MEDIDA_TR.cambioDir])
  return r
}

function hex(v: number): string {
  return (v >>> 0).toString(16).padStart(8, '0')
}
