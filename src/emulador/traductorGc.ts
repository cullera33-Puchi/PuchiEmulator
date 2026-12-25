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
 * - Módulos del juego (v0.81.11): el código que el juego carga después del DOL (sus .rel, ya reubicados
 *   en la RAM; en F-Zero GX, la carrera) se traduce desde la lista de módulos del sistema de la consola
 *   (`modulosEnRam`, `revisarModulos`) en un módulo de WebAssembly por cada uno, que comparte la tabla y
 *   llama a las funciones del DOL por ella. Si el juego lo descarga o pone otro código encima, se quita.
 * - Mapa de dos niveles (v0.81.11): toda la RAM en páginas de 4 KB; las páginas las reserva Dolphin
 *   (`gc_tr_pagina`) y aquí se escriben las casillas (`ponerEnMapa`).
 */

/** Lo que usa el traductor del módulo de Dolphin */
export interface ModuloConTraductor {
  HEAPU8: Uint8Array
  HEAPU32: Uint32Array
  wasmMemory: WebAssembly.Memory
  wasmTable: WebAssembly.Table
  addFunction(f: (...args: number[]) => number, firma: string): number
  /** La casilla de la función que ejecuta el código traducido, para la siguiente vez que se traduzca (v0.115.0) */
  puchiCorrer?: number
  _malloc(n: number): number
  _free(p: number): void
  _gc_dol_tam(): number
  _gc_dol(): number
  _gc_tr_ram(): number
  _gc_tr_preparar(lo: number, len: number): number
  _gc_tr_mapa(): number
  _gc_tr_pagina(direccion: number): number
  _gc_tr_region(lo: number, len: number, que: number): number
  /** Si el código traducido está en uso: Dolphin lo apaga si el juego lo cambia */
  _gc_tr_activo(): number
  /** El código traducido del ejecutable, en tramos: lo que se vigila por si el juego lo cambia (v0.113.0) */
  _gc_tr_codigo?(tramos: number, n: number): void
  _gc_tr_spr(): number
  _gc_tr_excepciones(): number
  _gc_tr_funciones(salida: number): void
  /** v0.81.13: la tubería de órdenes y la caché bloqueada para el código traducido */
  _gc_tr_hardware?(salida: number): void
  /** v0.81.14: el reloj de Dolphin (CoreTiming::Globals) para mftb; 0 con overclock */
  _gc_tr_reloj?(): number
  _gc_tr_activar(funcion: number): void
  _gc_tr_medida(cual: number): number
  /** v0.81.12; los núcleos de antes no la tienen */
  _gc_tr_calientes?(tabla: number, salida: number, max: number): number
  /** Accesos a direcciones que no existen (v0.81.22) */
  _gc_invalidos?(salida: number, max: number): number
  puchiTraductor?: { continuacion(pc: number): number; estado?: EstadoTr }
}

/** El traductor empaquetado (globalThis.GC de scripts/gc_prueba/traductor) */
interface Traduccion {
  bytes: Uint8Array | null
  estad: { funciones: number; instrucciones: number; noSoportadas: number; sinTraducir: number; esperas?: number }
  ms: { analisis: number; generar: number; total: number }
  /** [dirección, casilla de la tabla] de cada función */
  mapa: [number, number][]
  nTabla: number
  /** Sus funciones (las de `base.an` llevan también las de fuera) */
  analisis: { funciones: Map<number, { min: number; max: number }> }
  base: { an: { funcionDe(a: number): unknown; funciones: { get(a: number): { min: number; max: number } | undefined } } }
}
/** Lo que lee el analizador: el código y los datos de un programa */
export interface ImagenPpc {
  entrada: number
  entradas?: number[]
  textos: { dir: number; tam: number }[]
  otrosTextos?: { dir: number; tam: number }[]
  datos: { dir: number; tam: number }[]
  leer32(a: number): number | null
}
interface ContinuacionTr {
  bytes: Uint8Array
}
interface ReanudacionTr {
  bytes: Uint8Array
  /** La dirección de cada entrada (exportada como e0, e1...) */
  entradas: number[]
}
export interface Traductor {
  gen: { M: Record<string, number>; ponerBases(b: { ram: number; estado: number; mapa: number; spr: number; exc: number; l1?: number; l1tam?: number; fifoPtr?: number; fifoBase?: number; reloj?: number; compartida?: boolean; porcion?: boolean; interrup?: boolean }): void }
  /** `esCodigo` separa las páginas de datos que haya dentro de las secciones de texto (v0.113.0) */
  entorno: { imagen(dol: Uint8Array, esCodigo?: typeof pareceCodigo): ImagenPpc }
  traductor: {
    traducir(img: ImagenPpc, opciones: Record<string, unknown>): Traduccion
    continuacion(tr: Traduccion, pc: number): ContinuacionTr | null
    /** La función entera con una entrada por bloque (v0.81.13); null si no toca */
    reanudacion?(tr: Traduccion, pc: number): ReanudacionTr | null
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
  cambios: 14, cambioDir: 15, activo: 16, esperas: 17, modulosQuitados: 18, moduloQuitadoDir: 19,
  /** v0.81.14: vueltas a Dolphin mientras el hilo del traductor hace la continuación */
  pedidas: 20,
  /** v0.130.0: finales de porción atendidos sin salir del código traducido */
  porciones: 21,
  /** v0.138.0: excepciones que han entrado sin el intérprete */
  vectores: 22,
} as const
// La última de la tabla: con el número a mano, una nueva se quedaba sin leer y salía vacía en el registro (v0.138.0)
const N_MEDIDAS = 1 + Math.max(...Object.values(MEDIDA_TR))

/**
 * Si el código del ejecutable del disco ya está en la memoria de la consola, tal cual (las 7 secciones de
 * texto del DOL). Antes de activar el traductor: si el juego aún no lo ha cargado, se espera.
 */
export function dolEnRam(m: ModuloDol): boolean {
  const h = m.HEAPU8
  let alguna = false
  let igual = true
  const hay = seccionesTexto(m, (f, o, tam) => {
    if (!igual) return
    for (let i = 0; i < tam; i++)
      if (h[f + i] !== h[o + i]) {
        igual = false
        return
      }
    alguna = true
  })
  return hay && igual && alguna
}

/** Páginas de 4 KB: el tamaño con el que se separan el código y los datos (v0.113.0) */
const PAGINA = 4096

/**
 * ¿Esa página es código? (v0.113.0). Un ejecutable puede llevar datos dentro de sus secciones de texto (Mario Power
 * Tennis), y el código que carga el propio juego no dice dónde acaba. Se cuentan las vueltas (blr) y los saltos que caen
 * en código: en los datos casi no hay palabras así. `leer`, la palabra de una dirección; `enTexto`, dónde puede caer un salto
 */
export function pareceCodigo(leer: (a: number) => number, dir: number, fin: number, enTexto: (a: number) => boolean): boolean {
  let saltos = 0
  let raras = 0
  let palabras = 0
  for (let a = dir; a + 4 <= fin; a += 4) {
    const w = leer(a) >>> 0
    if (w === 0) continue
    palabras++
    const op = w >>> 26
    if (w === 0x4e800020) saltos++
    else if (op === 18) {
      const d = ((w & 0x03fffffc) << 6) >> 6
      if (enTexto((w & 2 ? d : a + d) >>> 0)) saltos++
      else raras++
    } else if (op === 0 || op === 1 || op === 2 || op === 5 || op === 6 || op === 9 || op === 22 || op === 30 || op === 58 || op === 62) raras++
  }
  // Un salto cada 256 instrucciones como poco (una función larga y seguida) y casi ninguna palabra que no sea del procesador
  return palabras >= 16 && saltos * 256 >= palabras && saltos >= Math.min(2, palabras >> 6) && raras * 25 <= palabras
}

/** ¿Acaba ahí una función? (la palabra de antes de un principio): blr, bctr, rfi, un salto sin vuelta o un hueco */
const acaba = (w: number) => w === 0 || w === 0x4e800020 || w === 0x4e800420 || w === 0x4c000064 || (w >>> 26 === 18 && !(w & 1))

/**
 * ¿Se llega a `pc` sin salir de la función que empieza en `desde`? Siguiendo sus saltos, sin entrar en las que llama
 * (v0.138.0). Los saltos por registro (un switch) no se siguen: ahí, `pc` queda como un principio aparte
 */
function alcanzaFuncion(leer: (a: number) => number | null, desde: number, pc: number): boolean {
  const vistas = new Set<number>()
  const pila = [desde]
  while (pila.length && vistas.size < 8192) {
    for (let a = pila.pop()!; !vistas.has(a) && vistas.size < 8192; a += 4) {
      if (a === pc) return true
      vistas.add(a)
      const w = (leer(a) ?? 0) >>> 0
      const op = w >>> 26
      if (w === 0) break
      if (op === 18 && !(w & 1)) {
        pila.push(((w & 2 ? 0 : a) + (((w & 0x03fffffc) << 6) >> 6)) >>> 0)
        break
      }
      if (op === 16 && !(w & 1)) pila.push(((w & 2 ? 0 : a) + (((w & 0xfffc) << 16) >> 16)) >>> 0)
      const siempre = (w & 0x02800000) === 0x02800000
      if (op === 16 && !(w & 1) && siempre) break
      if (op === 19 && !(w & 1)) {
        const xo = (w >>> 1) & 0x3ff
        if (xo === 50 || ((xo === 16 || xo === 528) && siempre)) break
      }
    }
  }
  return false
}

/**
 * El principio de la función donde está `pc`: hacia atrás, el primer prólogo detrás de un final; si no, `pc`. Detrás de un
 * final también empieza un bloque cualquiera de la función de antes (v0.138.0): si se llega a él desde ella, es suyo. Sin
 * mirarlo, el intérprete, que pide bloque a bloque, dejaba la misma función traducida entera hasta cinco veces
 */
export function inicioDeFuncion(leer: (a: number) => number | null, textos: { dir: number; tam: number }[], pc: number): number {
  const enAlguno = (a: number) => textos.some((t) => a >= t.dir && a - t.dir < t.tam)
  let suelta = false
  for (let k = 0, a = pc; k < 4096; k++, a -= 4) {
    const w = leer(a)
    if (w === null || !enAlguno(a)) break
    // stwu r1 o mflr r0; la propia dirección, si va detrás de un final, también puede ser una función sin prólogo
    const prologo = w >>> 16 === 0x9421 || w === 0x7c0802a6
    if (!prologo && k > 0) continue
    if (enAlguno(a - 4) && !acaba((leer(a - 4) ?? 0) >>> 0)) continue
    if (prologo) return !suelta || alcanzaFuncion(leer, a >>> 0, pc) ? a >>> 0 : pc >>> 0
    suelta = true
  }
  return pc >>> 0
}

/** Cómo se parece el código de la memoria al del ejecutable del disco (v0.81.16) */
export interface ComparacionDol {
  /** Bytes de código del ejecutable que están en la memoria, iguales o cambiados (desde la v0.113.0, sin los datos) */
  bytes: number
  /** De esos, los de las páginas que están tal cual, y todo el código que lleva el ejecutable (v0.113.0) */
  iguales: number
  codigo: number
  /** Páginas de código del ejecutable que en la memoria ya son datos: el juego las ha usado para otra cosa (v0.113.0) */
  tapadas: number
  /** Palabras de 4 bytes distintas en la memoria */
  distintas: number
  /** Primera dirección distinta (0 si no hay ninguna) */
  primera: number
  /** Secciones de texto con algo distinto */
  secciones: number
  /** De las distintas, las que en la memoria son cero */
  ceros: number
  /** Huella del texto de la memoria: si no cambia de un intento al siguiente, el juego ya no lo toca */
  firma: number
}

type ModuloDol = Pick<ModuloConTraductor, 'HEAPU8' | '_gc_dol_tam' | '_gc_dol' | '_gc_tr_ram'>

/** Recorre las secciones de texto del DOL con su sitio en la memoria (`f`) y en el ejecutable (`p + off`) */
function seccionesTexto(m: ModuloDol, alHacer: (f: number, o: number, tam: number, dir: number) => void): boolean {
  const n = m._gc_dol_tam()
  const ram = m._gc_tr_ram() >>> 0
  if (n < 0x100 || !ram) return false
  const h = m.HEAPU8
  const p = m._gc_dol() >>> 0
  const b32 = (o: number) => ((h[p + o] << 24) | (h[p + o + 1] << 16) | (h[p + o + 2] << 8) | h[p + o + 3]) >>> 0
  for (let s = 0; s < 7; s++) {
    const off = b32(s * 4)
    const dir = b32(0x48 + s * 4)
    const tam = b32(0x90 + s * 4)
    if (!tam || off + tam > n) continue
    alHacer(ram + (dir & 0x01ffffff), p + off, tam, dir)
  }
  return true
}

/**
 * Compara el texto del ejecutable con la memoria palabra a palabra (v0.81.16): un juego que cambia su propio
 * código al arrancar (Mario Power Tennis no aparecía nunca tal cual) se reconoce si cambia poco y deja de
 * cambiarlo. null si no hay ejecutable o memoria.
 */
export function compararDol(m: ModuloDol): ComparacionDol | null {
  const h = m.HEAPU8
  const c: ComparacionDol = { bytes: 0, iguales: 0, codigo: 0, tapadas: 0, distintas: 0, primera: 0, secciones: 0, ceros: 0, firma: 0x811c9dc5 }
  let ultima = -1
  const hay = paginasTexto(m, (p) => {
    if (p.enDisco) c.codigo += p.tam
    if (!p.enRam) {
      if (p.enDisco) c.tapadas++
      return
    }
    // Donde el disco tiene datos y la memoria código, lo ha puesto el juego: se traduce, pero no dice si el ejecutable está
    if (!p.enDisco) return
    c.bytes += p.tam
    if (p.igual) c.iguales += p.tam
    for (let i = 0; i + 3 < p.tam; i += 4) {
      const a = h[p.f + i] | (h[p.f + i + 1] << 8) | (h[p.f + i + 2] << 16) | (h[p.f + i + 3] << 24)
      c.firma = Math.imul(c.firma ^ a, 0x01000193) >>> 0
      if (p.igual || a === (h[p.o + i] | (h[p.o + i + 1] << 8) | (h[p.o + i + 2] << 16) | (h[p.o + i + 3] << 24))) continue
      if (!c.distintas) c.primera = (p.dir + i) >>> 0
      if (!a) c.ceros++
      if (ultima !== p.seccion) {
        ultima = p.seccion
        c.secciones++
      }
      c.distintas++
    }
  })
  return hay ? c : null
}

/** Lo más que puede cambiar un juego de su propio código para seguir siendo el del disco (de cada 100 palabras) */
const MAX_CAMBIADO = 10
/** Lo menos que tiene que estar tal cual del código del ejecutable (de cada 100 bytes): el resto puede haberlo movido o tapado */
const MIN_IGUAL = 25

/** ¿Está el ejecutable del disco en la memoria, aunque el juego haya cambiado, movido o tapado parte? (v0.113.0) */
export function dolReconocible(c: ComparacionDol): boolean {
  return c.iguales > 0 && c.distintas * 4 * 100 <= c.bytes * MAX_CAMBIADO && c.iguales * 100 >= c.codigo * MIN_IGUAL
}

interface PaginaTexto {
  /** Dónde está en la memoria y en el ejecutable (`HEAPU8`) */
  f: number
  o: number
  tam: number
  dir: number
  seccion: number
  igual: boolean
  /** Si es código en el disco y en la memoria */
  enDisco: boolean
  enRam: boolean
}

/** Las secciones de texto del DOL, página a página, y si cada una es código en el disco y en la memoria (v0.113.0) */
function paginasTexto(m: ModuloDol, alHacer: (p: PaginaTexto) => void): boolean {
  const h = m.HEAPU8
  const textos: { dir: number; tam: number }[] = []
  seccionesTexto(m, (_f, _o, tam, dir) => textos.push({ dir: dir >>> 0, tam }))
  const enTexto = (a: number) => textos.some((t) => a >= t.dir && a < t.dir + t.tam)
  let seccion = -1
  return seccionesTexto(m, (f, o, tam, dir) => {
    dir >>>= 0
    seccion++
    for (let i = 0; i < tam; ) {
      const n = Math.min(PAGINA - ((dir + i) & (PAGINA - 1)), tam - i)
      const esCodigo = (base: number) =>
        pareceCodigo(
          (a) => {
            const p = base + (a - dir)
            return (h[p] << 24) | (h[p + 1] << 16) | (h[p + 2] << 8) | h[p + 3]
          },
          dir + i,
          dir + i + n,
          enTexto,
        )
      let igual = true
      for (let k = 0; k < n && igual; k++) igual = h[f + i + k] === h[o + i + k]
      // Una sección de menos de una página no da para saberlo: código
      const enDisco = tam < PAGINA || esCodigo(o)
      alHacer({ f: f + i, o: o + i, tam: n, dir: dir + i, seccion, igual, enDisco, enRam: tam < PAGINA || (igual ? enDisco : esCodigo(f)) })
      i += n
    }
  })
}

/** Lo que tiene que cambiar una página que no es código en la memoria para darla por perdida (de cada 100 palabras) */
const MIN_TAPADA = 25
/** De una página así se conservan los trozos que siguen en la memoria: su principio puede ser el final del código */
const LINEA_TAPADA = 64

/** Un trozo de la memoria de la consola: dirección y bytes */
export interface Tramo {
  dir: number
  tam: number
}

/**
 * Pone en el ejecutable del disco (la copia que se traduce y con la que Dolphin compara cada 60 campos) el código que el
 * juego tiene en la memoria (v0.81.16). Los datos de sus secciones de texto se quedan como en el disco (v0.113.0): cambian
 * en cada partida, y con ellos la clave de la traducción guardada. Y lo que el juego ha tapado con otra cosa, a cero, que no
 * es una instrucción: si algo llega a llamarlo, lo hace Dolphin. `tapados`, lo que hay que quitar aunque parezca código
 */
export function adoptarTextoDeRam(m: ModuloDol, tapados: Tramo[] = []): void {
  const h = m.HEAPU8
  // Primero se mira todo y después se cambia: decidir si una página es código no debe depender de lo ya copiado
  const paginas: PaginaTexto[] = []
  paginasTexto(m, (p) => {
    if (!p.igual) paginas.push(p)
  })
  for (const p of paginas) {
    if (p.enRam) {
      h.copyWithin(p.o, p.f, p.f + p.tam)
      continue
    }
    const igualDe = (i: number, n: number) => {
      for (let k = i; k < i + n; k++) if (h[p.f + k] !== h[p.o + k]) return false
      return true
    }
    let distintas = 0
    for (let i = 0; i + 3 < p.tam; i += 4) if (!igualDe(i, 4)) distintas++
    if (!p.enDisco && distintas * 4 * 100 < p.tam * MIN_TAPADA) continue
    for (let i = 0; i < p.tam; i += LINEA_TAPADA) {
      const n = Math.min(LINEA_TAPADA, p.tam - i)
      if (!igualDe(i, n)) h.fill(0, p.o + i, p.o + i + n)
    }
  }
  porTramos(m, tapados, (_f, o, tam) => h.fill(0, o, o + tam))
}

/** Cada tramo que cae en una sección de texto del ejecutable, con su sitio en la memoria y en el ejecutable */
function porTramos(m: ModuloDol, tramos: Tramo[], alHacer: (f: number, o: number, tam: number, t: Tramo) => void): void {
  if (!tramos.length) return
  seccionesTexto(m, (f, o, tam, dir) => {
    dir >>>= 0
    for (const t of tramos) if (t.dir >= dir && t.dir + t.tam <= dir + tam) alHacer(f + (t.dir - dir), o + (t.dir - dir), t.tam, t)
  })
}

/** Los tramos del ejecutable que no están en la memoria como en su copia (v0.113.0) */
export function tramosDistintos(m: ModuloDol, tramos: Tramo[]): Tramo[] {
  const h = m.HEAPU8
  const r: Tramo[] = []
  porTramos(m, tramos, (f, o, tam, t) => {
    for (let i = 0; i < tam; i++)
      if (h[f + i] !== h[o + i]) {
        r.push(t)
        return
      }
  })
  return r
}

/** El código de cada función traducida (v0.113.0): lo que hay que vigilar por si el juego lo cambia */
export function tramosDe(tr: Pick<Traduccion, 'analisis'>): Tramo[] {
  const r: Tramo[] = []
  for (const f of tr.analisis.funciones.values()) if (f.max > f.min) r.push({ dir: f.min >>> 0, tam: f.max - f.min })
  return r.sort((a, b) => a.dir - b.dir)
}

/** Dice a Dolphin qué código del ejecutable está traducido: solo eso se compara con la memoria (v0.113.0) */
export function vigilarCodigo(m: ModuloConTraductor, tramos: Tramo[]): void {
  if (!m._gc_tr_codigo || !tramos.length) return
  const p = m._malloc(tramos.length * 8)
  if (!p) return
  m.HEAPU32.set(tramos.flatMap((t) => [t.dir, t.tam]), p >>> 2)
  m._gc_tr_codigo(p, tramos.length)
  m._free(p)
}

/**
 * Traduce el DOL del disco y lo activa en Dolphin. Después del primer campo (la RAM ya existe y el DOL ya
 * está cargado). Devuelve lo que ha hecho o un error (el juego sigue con el intérprete de Dolphin).
 */
/** Las direcciones de Dolphin que lleva dentro el código traducido, y lo que hace falta para ponerlo */
export interface PreparacionTr {
  dol: Uint8Array
  img: ImagenPpc
  len: number
  bloque: number
  bases: { ram: number; estado: number; mapa: number; spr: number; exc: number; l1: number; l1tam: number; fifoPtr: number; fifoBase: number; reloj: number; compartida: boolean; porcion: boolean; interrup: boolean }
  /** Funciones de Dolphin en su tabla: los accesos fuera de la RAM y el fin de la porción de tiempo (0, un núcleo de antes) */
  fn: { mmioL: number; mmioE: number; porcion: number }
  hw: { l1: number; l1tam: number; fifoPtr: number; fifoBase: number; fifoFn: number }
}

/**
 * Prepara el traductor con el DOL ya en la memoria: el bloque de estado, las bases (`ponerBases`, también aquí
 * para las constantes del bloque) y el texto del ejecutable
 */
export function prepararTraductor(m: ModuloConTraductor, GC: Traductor, opciones: { hw?: boolean; reloj?: boolean } = {}): PreparacionTr {
  const n = m._gc_dol_tam()
  if (n < 0x100) throw new Error('el disco no tiene ejecutable que traducir')
  const p = m._gc_dol() >>> 0
  const dol = m.HEAPU8.slice(p, p + n)
  const img = GC.entorno.imagen(dol, pareceCodigo)
  let lo = 0xffffffff
  let hi = 0
  for (const s of img.textos) {
    lo = Math.min(lo, s.dir)
    hi = Math.max(hi, s.dir + s.tam)
  }
  const len = hi - lo
  if (len <= 0) throw new Error('el ejecutable no tiene código')
  const bloque = m._gc_tr_preparar(lo, len) >>> 0
  if (!bloque) throw new Error('no hay memoria para el código traducido')
  const mapa = m._gc_tr_mapa() >>> 0
  const ram = m._gc_tr_ram() >>> 0
  if (!ram) throw new Error('la consola no ha arrancado')
  // La caché bloqueada y la tubería de órdenes, directas (v0.81.13; sin la función, un núcleo de antes: por Dolphin)
  const hw = { l1: 0, l1tam: 0, fifoPtr: 0, fifoBase: 0, fifoFn: 0 }
  if (m._gc_tr_hardware && opciones.hw !== false) {
    const p = m._malloc(20)
    if (p) {
      m._gc_tr_hardware(p)
      const v = m.HEAPU32.subarray(p >>> 2, (p >>> 2) + 5)
      Object.assign(hw, { fifoPtr: v[0], fifoBase: v[1], fifoFn: v[2], l1: v[3], l1tam: v[4] })
      m._free(p)
      if (!hw.fifoPtr || !hw.fifoBase || !hw.fifoFn) Object.assign(hw, { fifoPtr: 0, fifoBase: 0, fifoFn: 0 })
      if (!hw.l1) hw.l1tam = 0
    }
  }
  // mftb con el reloj de Dolphin (v0.81.14; sin la función, un núcleo de antes: por Dolphin)
  const reloj = m._gc_tr_reloj && opciones.reloj !== false ? m._gc_tr_reloj() >>> 0 : 0
  // Con el núcleo de dos hilos (v0.81.14), la memoria es compartida y los módulos traducidos la importan así
  const compartida = typeof SharedArrayBuffer !== 'undefined' && m.wasmMemory.buffer instanceof SharedArrayBuffer
  const pf = m._malloc(16)
  if (!pf) throw new Error('no hay memoria para el código traducido')
  m.HEAPU32.fill(0, pf >>> 2, (pf >>> 2) + 4)
  m._gc_tr_funciones(pf)
  const fn = { mmioL: m.HEAPU32[pf >>> 2], mmioE: m.HEAPU32[(pf >>> 2) + 1], porcion: m.HEAPU32[(pf >>> 2) + 2] }
  const interrup = m.HEAPU32[(pf >>> 2) + 3] === 1
  m._free(pf)
  const bases = { ram, estado: bloque, mapa, spr: m._gc_tr_spr() >>> 0, exc: m._gc_tr_excepciones() >>> 0, l1: hw.l1, l1tam: hw.l1tam, fifoPtr: hw.fifoPtr, fifoBase: hw.fifoBase, reloj, compartida, porcion: fn.porcion !== 0, interrup }
  GC.gen.ponerBases(bases)
  return { dol, img, len, bloque, bases, fn, hw }
}

/** Las tablas de la cuantización en el bloque de estado y las funciones de Dolphin que importa el código */
export function entornoDolphin(m: ModuloConTraductor, GC: Traductor, prep: PreparacionTr): Record<string, WebAssembly.ExportValue> {
  const B = GC.gen.M
  const bloque = prep.bloque
  // Tablas de escala de la cuantización (psq_l y psq_st)
  {
    const d = new DataView(m.wasmMemory.buffer)
    for (let i = 0; i < 64; i++) {
      const dq = i < 32 ? 2 ** -i : 2 ** (64 - i)
      const cq = i < 32 ? 2 ** i : 2 ** -(64 - i)
      d.setFloat32(bloque + B.DECUANT + 4 * i, dq, true)
      d.setFloat32(bloque + B.CUANT + 4 * i, cq, true)
    }
  }
  // Los accesos fuera de la RAM, directamente desde la tabla de funciones de Dolphin
  const mmioL = m.wasmTable.get(prep.fn.mmioL)
  const mmioE = m.wasmTable.get(prep.fn.mmioE)
  const ayudas = new WebAssembly.Instance(new WebAssembly.Module(GC.ayudasWasm as BufferSource), {}).exports
  const env: Record<string, WebAssembly.ExportValue> = {
    mem: m.wasmMemory,
    fmaD: ayudas.fma_d,
    fmaS: ayudas.fma_s,
    // Fin de la porción de tiempo sin salir (v0.130.0)
    tiempo: (prep.fn.porcion ? m.wasmTable.get(prep.fn.porcion) : () => 1) as WebAssembly.ExportValue,
    mmioL,
    mmioE,
  }
  if (prep.hw.fifoPtr) env.fifo = m.wasmTable.get(prep.hw.fifoFn) as WebAssembly.ExportValue
  return env
}

export function activarTraductor(m: ModuloConTraductor, GC: Traductor, opciones: { hw?: boolean; reanudar?: boolean; reloj?: boolean } = {}): InfoTraductor {
  const prep = prepararTraductor(m, GC, opciones)
  const { img, len } = prep
  const t0 = performance.now()
  const tr = GC.traductor.traducir(img, { dolphin: true })
  const t1 = performance.now()
  const bytes = tr.bytes
  if (!bytes) throw new Error('el traductor no ha dado nada')
  const modulo = new WebAssembly.Module(bytes as BufferSource)
  const t2 = performance.now()
  tr.bytes = null
  const env = entornoDolphin(m, GC, prep)
  const mmioL = env.mmioL
  const mmioE = env.mmioE
  const inst = new WebAssembly.Instance(modulo, { env })
  const x = inst.exports as Record<string, WebAssembly.ExportValue>
  const tabla = x.tabla as WebAssembly.Table
  ponerEnMapa(m, tr.mapa)
  tr.mapa = []
  vigilarCodigo(m, tramosDe(tr))
  const estado: EstadoTr = {
    GC,
    // Los módulos y las continuaciones llaman al hardware por las ayudas del principal, si las tiene (v0.81.13)
    envModulo: { ...env, tabla, cvt: x.cvt, psqL: x.psqL, psqSt: x.psqSt, recip: x.recip, rsqrte: x.rsqrte, arregla: x.arregla, vacia: x.vacia, mmioL: x.hwL ?? mmioL, mmioE: x.hwE ?? mmioE },
    tabla,
    casillas: new Casillas(tabla),
    dol: { tr, textos: img.textos },
    modulos: [],
    pendientes: new Map(),
    medidas: { traducidos: 0, quitados: 0, msTraducir: 0, kbModulo: 0, funciones: 0, fallidos: 0, msContinuaciones: 0, maxContinuacion: 0, msContBuscar: 0, msContGenerar: 0, msContCompilar: 0, reanudaciones: 0, entradasReanudacion: 0 },
  }
  m.puchiTraductor = {
    estado,
    continuacion(pc: number): number {
      pc >>>= 0
      const t0 = performance.now()
      try {
        return hacerContinuacion(pc)
      } finally {
        // Lo que cuesta cada una (v0.81.12): se traduce y se compila al momento, con el juego parado
        const ms = performance.now() - t0
        estado.medidas.msContinuaciones += ms
        if (ms > estado.medidas.maxContinuacion) estado.medidas.maxContinuacion = ms
      }
    },
  }
  function hacerContinuacion(pc: number): number {
    // La traducción que tiene esa dirección: la del DOL o la de un módulo que sigue puesto (Dolphin quita
    // la región de un módulo en cuanto el juego invalida su código, antes de que lo vea la revisión)
    const vigentes = estado.modulos.filter((x) => x.textos.every((t) => m._gc_tr_region(t.dir, t.tam, 2) === 1))
    for (const { tr: t, clave } of [{ tr: estado.dol.tr, clave: '' }, ...vigentes]) {
      const ta = performance.now()
      if (!t.base.an.funcionDe(pc)) {
        estado.medidas.msContBuscar += performance.now() - ta
        continue
      }
      const tb = performance.now()
      estado.medidas.msContBuscar += tb - ta
      // Primero, la función entera con todas sus entradas (v0.81.13): las pausas siguientes en otros
      // puntos de la misma función ya no paran el juego
      const r = opciones.reanudar !== false && GC.traductor.reanudacion ? GC.traductor.reanudacion(t, pc) : null
      if (r) {
        const tr2 = performance.now()
        estado.medidas.msContGenerar += tr2 - tb
        const ir = new WebAssembly.Instance(new WebAssembly.Module(r.bytes as BufferSource), { env: estado.envModulo })
        estado.medidas.msContCompilar += performance.now() - tr2
        const base = estado.casillas.pedir(r.entradas.length)
        if (clave) estado.casillas.apuntar(clave, base, r.entradas)
        r.entradas.forEach((_, i) => tabla.set(base + i, ir.exports['e' + i] as unknown as (...a: unknown[]) => unknown))
        // sin pisar lo que ya está en el mapa (la entrada de otra función que empieza ahí)
        ponerEnMapa(m, r.entradas.map((dir, i) => [dir, base + i] as [number, number]), true)
        estado.medidas.reanudaciones++
        estado.medidas.entradasReanudacion += r.entradas.length
        return 1
      }
      const k = GC.traductor.continuacion(t, pc)
      const tc = performance.now()
      estado.medidas.msContGenerar += tc - tb
      if (!k) return 0
      const i2 = new WebAssembly.Instance(new WebAssembly.Module(k.bytes as BufferSource), { env: estado.envModulo })
      estado.medidas.msContCompilar += performance.now() - tc
      const slot = estado.casillas.pedir(1)
      if (clave) estado.casillas.apuntar(clave, slot, [pc])
      tabla.set(slot, i2.exports.f as unknown as (...a: unknown[]) => unknown)
      ponerEnMapa(m, [[pc, slot]])
      return 1
    }
    return 0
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

/** Lo que el traductor guarda mientras dura el juego: la traducción del DOL, la de cada módulo y la tabla */
export interface EstadoTr {
  GC: Traductor
  envModulo: Record<string, WebAssembly.ExportValue>
  tabla: WebAssembly.Table
  casillas: Casillas
  dol: { tr: Traduccion; textos: { dir: number; tam: number }[] }
  modulos: ModuloTraducido[]
  /** Módulos vistos sin traducir todavía: su firma la vez anterior (se traducen si no ha cambiado) */
  pendientes: Map<string, number>
  medidas: {
    traducidos: number
    quitados: number
    msTraducir: number
    kbModulo: number
    funciones: number
    fallidos: number
    /** Tiempo de las continuaciones, en total y la más larga desde la última lectura (v0.81.12) */
    msContinuaciones: number
    maxContinuacion: number
    /** Sus partes (v0.81.13): buscar la función, generar el código y compilarlo */
    msContBuscar: number
    msContGenerar: number
    msContCompilar: number
    /** Funciones traducidas enteras con todas sus entradas, y cuántas entradas (v0.81.13) */
    reanudaciones: number
    entradasReanudacion: number
  }
}

interface ModuloTraducido {
  clave: string
  id: number
  textos: { dir: number; tam: number }[]
  /** El código tal como se tradujo (para ver si el juego lo cambia) */
  copias: Uint32Array[]
  tr: Traduccion
  /** Los módulos traducidos antes de este, con los que se ha traducido (sus funciones se llaman por la tabla) */
  depende: string[]
}

/** Un módulo del juego (.rel) en la lista del sistema de la consola */
export interface ModuloRel {
  id: number
  /** Dirección de su cabecera (OSModuleHeader) */
  cab: number
  textos: { dir: number; tam: number }[]
  datos: { dir: number; tam: number }[]
  /** prolog, epilog y unresolved */
  entradas: number[]
}

const RAM_LO = 0x80000000
const RAM_HI = 0x81800000
const enRam = (a: number) => a >>> 0 >= RAM_LO && a >>> 0 < RAM_HI
/** Lista de módulos del sistema: primero (__OSModuleInfoList.head) */
const LISTA_MODULOS = 0x800030c8

/** Los que se miran como mucho: Twilight Princess tiene cientos y carga decenas a la vez (hasta la v0.129.0, 64) */
const MAX_MODULOS = 512

/**
 * Los módulos (.rel) que el juego tiene enlazados, leídos de la lista del sistema de la consola en la RAM
 * (v0.81.11). Ya enlazados, las secciones y las entradas llevan su dirección en la RAM. Lo que no encaja
 * (punteros fuera de la RAM, demasiadas secciones) se deja: la lista puede estar a medio cambiar.
 */
export function modulosEnRam(m: Pick<ModuloConTraductor, 'HEAPU8' | '_gc_tr_ram'>): ModuloRel[] {
  const ram = m._gc_tr_ram() >>> 0
  if (!ram) return []
  const h = m.HEAPU8
  const r32 = (a: number) => {
    const p = ram + ((a >>> 0) & 0x01ffffff)
    return ((h[p] << 24) | (h[p + 1] << 16) | (h[p + 2] << 8) | h[p + 3]) >>> 0
  }
  const lista: ModuloRel[] = []
  const vistos = new Set<number>()
  let mod = r32(LISTA_MODULOS)
  while (enRam(mod) && !vistos.has(mod) && vistos.size < MAX_MODULOS) {
    vistos.add(mod)
    const nsec = r32(mod + 0x0c)
    const info = r32(mod + 0x10)
    if (nsec === 0 || nsec > 64 || !enRam(info)) break
    const textos: ModuloRel['textos'] = []
    const datos: ModuloRel['datos'] = []
    for (let i = 0; i < nsec; i++) {
      const off = r32(info + 8 * i)
      const tam = r32(info + 8 * i + 4)
      const dir = (off & ~3) >>> 0
      if (!tam || !enRam(dir) || dir + tam > RAM_HI) continue
      ;(off & 1 ? textos : datos).push({ dir, tam })
    }
    const entradas = [r32(mod + 0x34), r32(mod + 0x38), r32(mod + 0x3c)].filter((a) => enRam(a) && !(a & 3) && textos.some((t) => a >= t.dir && a < t.dir + t.tam))
    if (textos.length) lista.push({ id: r32(mod), cab: mod, textos, datos, entradas })
    mod = r32(mod + 4)
  }
  return lista
}

/** La firma de un módulo en la lista (su cabecera, su id y su código) */
export function claveModulo(r: ModuloRel): string {
  return `${r.cab.toString(16)}:${r.id}:${r.textos.map((t) => `${t.dir.toString(16)}+${t.tam.toString(16)}`).join(',')}`
}

/** Una suma rápida del código de un módulo en la RAM, para ver que no está cambiando */
export function sumaTexto(m: Pick<ModuloConTraductor, 'HEAPU8' | '_gc_tr_ram'>, textos: { dir: number; tam: number }[]): number {
  const ram = m._gc_tr_ram() >>> 0
  const h = m.HEAPU8
  let a = 0x811c9dc5
  for (const t of textos) {
    const p = ram + (t.dir & 0x01ffffff)
    for (let i = 0; i < t.tam; i += 64) a = Math.imul(a ^ (h[p + i] | (h[p + i + 1] << 8) | (h[p + i + 2] << 16) | (h[p + i + 3] << 24)), 0x01000193)
  }
  return a >>> 0
}

/** La suma de todo el código de un trozo de memoria (`h`, desde el byte `p`), para reconocerlo (v0.138.0) */
export function sumaCodigo(h: Uint8Array, p: number, tam: number): number {
  let a = 0x811c9dc5
  for (let i = p; i < p + tam; i += 4) a = Math.imul(a ^ (h[i] | (h[i + 1] << 8) | (h[i + 2] << 16) | (h[i + 3] << 24)), 0x01000193)
  return a >>> 0
}

/** Escribe las casillas de la tabla en el mapa de dos niveles de Dolphin */
export function ponerEnMapa(m: Pick<ModuloConTraductor, 'HEAPU32' | '_gc_tr_pagina'>, pares: [number, number][], sinPisar = false): void {
  // Primero las páginas (reservarlas puede ampliar la memoria y cambiar HEAPU32), después las casillas
  const paginas = new Map<number, number>()
  for (const [pc] of pares) {
    const k = (pc >>> 0) >>> 12
    if (!paginas.has(k)) paginas.set(k, m._gc_tr_pagina(pc >>> 0) >>> 0)
  }
  const h = m.HEAPU32
  for (const [pc, casilla] of pares) {
    const p = paginas.get((pc >>> 0) >>> 12)
    if (!p) continue
    const i = (p + ((pc >>> 0) & 0xffc)) >>> 2
    if (!sinPisar || h[i] === 0) h[i] = casilla >>> 0
  }
}

/** La casilla del mapa de Dolphin para una dirección (0, ninguna) */
export function casillaDe(m: Pick<ModuloConTraductor, 'HEAPU32' | '_gc_tr_mapa'>, pc: number): number {
  const i = sitioEnMapa(m, pc)
  return i ? m.HEAPU32[i] : 0
}

/** Dónde está la casilla de una dirección en `HEAPU32` (0 si su página no se ha usado) */
function sitioEnMapa(m: Pick<ModuloConTraductor, 'HEAPU32' | '_gc_tr_mapa'>, pc: number): number {
  const off = ((pc >>> 0) - 0x80000000) >>> 0
  if (off >= 0x01800000) return 0
  const p = m.HEAPU32[((m._gc_tr_mapa() >>> 0) >>> 2) + (off >>> 12)]
  return p ? (p + (off & 0xffc)) >>> 2 : 0
}

/**
 * Las casillas de la tabla que ocupa cada módulo del juego, con las de sus continuaciones (v0.106.0): al quitarlo se
 * vacían y sirven para lo siguiente. Antes se quedaban, y la tabla mantenía viva la instancia con todo su código compilado
 * (unos 30 MB el de la carrera de F-Zero GX) cada vez que el juego lo quitaba y lo volvía a cargar
 */
export class Casillas {
  private readonly bloques = new Map<string, { base: number; dirs: number[] }[]>()
  private libres: { base: number; n: number }[] = []
  private readonly tabla: WebAssembly.Table

  constructor(tabla: WebAssembly.Table) {
    this.tabla = tabla
  }

  /** `n` casillas seguidas: las que ha dejado otro módulo o, si no hay, nuevas */
  pedir(n: number): number {
    const x = this.libres.find((l) => l.n >= n)
    if (!x) return this.tabla.grow(n)
    const base = x.base
    x.base += n
    x.n -= n
    if (!x.n) this.libres = this.libres.filter((l) => l !== x)
    return base
  }

  /** Apunta de qué módulo son unas casillas y la dirección de la consola de cada una */
  apuntar(clave: string, base: number, dirs: number[]): void {
    const b = this.bloques.get(clave)
    if (b) b.push({ base, dirs })
    else this.bloques.set(clave, [{ base, dirs }])
  }

  /** El módulo ya no está: fuera del mapa lo que siga en él (las funciones de fuera de su código) y las casillas, libres */
  soltar(m: Pick<ModuloConTraductor, 'HEAPU32' | '_gc_tr_mapa'>, clave: string): void {
    for (const { base, dirs } of this.bloques.get(clave) ?? []) {
      dirs.forEach((dir, i) => {
        const k = sitioEnMapa(m, dir)
        if (k && m.HEAPU32[k] === base + i) m.HEAPU32[k] = 0
        this.tabla.set(base + i, null)
      })
      if (dirs.length) this.libres.push({ base, n: dirs.length })
    }
    this.bloques.delete(clave)
  }
}

/** Las direcciones de un mapa, por el orden de sus casillas desde `base` */
export function porCasilla(mapa: [number, number][], base: number, n: number): number[] {
  const dirs = new Array<number>(n).fill(0)
  for (const [dir, k] of mapa) dirs[k - base] = dir
  return dirs
}

/** Lo que ha pasado en una revisión de los módulos, para el registro */
export interface CambioModulos {
  traducido?: { id: number; kbTexto: number; funciones: number; kbModulo: number; msTraducir: number; msCompilar: number }
  quitados: number[]
  error?: string
}

/**
 * Revisa los módulos del juego (v0.81.11, cada pocos campos): quita la traducción de los que ya no están, de
 * los que el juego ha cambiado y de los que Dolphin ha quitado (una invalidación de la caché de instrucciones),
 * y traduce uno nuevo si su código no ha cambiado desde la revisión anterior (para no traducir uno a medio
 * cargar o a medio enlazar). Uno por revisión, para no parar el juego más de una vez seguida.
 */
export function revisarModulos(m: ModuloConTraductor, antesDeTraducir?: (mod: ModuloRel) => void): CambioModulos {
  const e = m.puchiTraductor?.estado
  const r: CambioModulos = { quitados: [] }
  if (!e) return r
  const lista = modulosEnRam(m)
  const claves = new Map(lista.map((x) => [claveModulo(x), x]))
  // Quitar los que ya no valen (y los que se tradujeron con ellos: llaman a sus funciones por la tabla)
  const quitar = new Set<string>()
  for (const t of e.modulos) {
    const sigue = claves.has(t.clave) && t.textos.every((x) => m._gc_tr_region(x.dir, x.tam, 2) === 1) && !textoCambiado(m, t)
    if (!sigue) quitar.add(t.clave)
  }
  for (let cambio = true; cambio; ) {
    cambio = false
    for (const t of e.modulos) if (!quitar.has(t.clave) && t.depende.some((d) => quitar.has(d))) quitar.add(t.clave), (cambio = true)
  }
  if (quitar.size) {
    for (const t of e.modulos) {
      if (!quitar.has(t.clave)) continue
      for (const x of t.textos) m._gc_tr_region(x.dir, x.tam, 0)
      e.casillas.soltar(m, t.clave)
      r.quitados.push(t.id)
      e.medidas.quitados++
    }
    e.modulos = e.modulos.filter((t) => !quitar.has(t.clave))
  }
  // Traducir uno nuevo
  for (const [clave, mod] of claves) {
    if (e.modulos.some((t) => t.clave === clave)) continue
    const suma = sumaTexto(m, mod.textos)
    const antes = e.pendientes.get(clave)
    e.pendientes.set(clave, suma)
    if (antes !== suma) continue
    e.pendientes.delete(clave)
    try {
      antesDeTraducir?.(mod)
      r.traducido = traducirModulo(m, e, mod, clave)
    } catch (err) {
      e.medidas.fallidos++
      r.error = `módulo ${mod.id}: ${err instanceof Error ? err.message : String(err)}`
    }
    break
  }
  for (const k of [...e.pendientes.keys()]) if (!claves.has(k)) e.pendientes.delete(k)
  return r
}

export function textoCambiado(m: Pick<ModuloConTraductor, 'HEAPU8' | '_gc_tr_ram'>, t: { textos: { dir: number; tam: number }[]; copias: Uint32Array[] }): boolean {
  const ram = m._gc_tr_ram() >>> 0
  const h = m.HEAPU8
  for (let k = 0; k < t.textos.length; k++) {
    const p = ram + (t.textos[k].dir & 0x01ffffff)
    const c = t.copias[k]
    if ((h.byteOffset + p) & 3) {
      const b = new Uint8Array(c.buffer)
      for (let i = 0; i < b.length; i++) if (h[p + i] !== b[i]) return true
      continue
    }
    const v = new Uint32Array(h.buffer, h.byteOffset + p, c.length)
    for (let i = 0; i < c.length; i++) if (v[i] !== c[i]) return true
  }
  return false
}

function traducirModulo(m: ModuloConTraductor, e: EstadoTr, mod: ModuloRel, clave: string): NonNullable<CambioModulos['traducido']> {
  const ram = m._gc_tr_ram() >>> 0
  const h = m.HEAPU8
  // El código, copiado: el análisis vuelve a leerlo para las continuaciones y tiene que ser el traducido
  const copias = mod.textos.map((t) => new Uint32Array(h.buffer.slice(h.byteOffset + ram + (t.dir & 0x01ffffff), h.byteOffset + ram + (t.dir & 0x01ffffff) + (t.tam & ~3))))
  const vistas = copias.map((c) => new DataView(c.buffer))
  const leer32 = (a: number): number | null => {
    a >>>= 0
    if (!enRam(a)) return null
    for (let k = 0; k < mod.textos.length; k++) {
      const o = a - mod.textos[k].dir
      if (o >= 0 && o + 4 <= copias[k].length * 4) return vistas[k].getUint32(o)
    }
    const hh = m.HEAPU8
    const p = ram + (a & 0x01ffffff)
    return ((hh[p] << 24) | (hh[p + 1] << 16) | (hh[p + 2] << 8) | hh[p + 3]) >>> 0
  }
  const externas = [e.dol.tr, ...e.modulos.map((t) => t.tr)]
  const otrosTextos = [...e.dol.textos, ...e.modulos.flatMap((t) => t.textos)]
  const img: ImagenPpc = { entrada: mod.entradas[0] ?? mod.textos[0].dir, entradas: mod.entradas, textos: mod.textos, otrosTextos, datos: mod.datos, leer32 }
  const t0 = performance.now()
  const slotBase = e.tabla.length
  const tr = e.GC.traductor.traducir(img, { dolphin: true, modulo: { slotBase, externas } })
  const t1 = performance.now()
  const bytes = tr.bytes
  if (!bytes) throw new Error('el traductor no ha dado nada')
  tr.bytes = null
  const modulo = new WebAssembly.Module(bytes as BufferSource)
  const t2 = performance.now()
  e.tabla.grow(tr.nTabla - slotBase)
  new WebAssembly.Instance(modulo, { env: e.envModulo })
  e.casillas.apuntar(clave, slotBase, porCasilla(tr.mapa, slotBase, tr.nTabla - slotBase))
  // Primero la región (limpia lo que hubiera en esas direcciones), después las casillas
  for (const x of mod.textos) m._gc_tr_region(x.dir, x.tam, 1)
  ponerEnMapa(m, tr.mapa)
  // Las funciones de fuera del módulo que solo llama el módulo (v0.81.12): Dolphin pudo marcar sus direcciones
  // como «sin traducción» antes de que existieran (al seguir a mitad de una tras una pausa), y la marca las
  // dejaba en el intérprete para siempre (el qsort de la biblioteca de C de F-Zero GX en la carrera)
  for (const x of funcionesDeFuera(tr.mapa, tr.base.an, mod.textos)) m._gc_tr_region(x.dir, x.tam, 3)
  tr.mapa = []
  e.modulos.push({ clave, id: mod.id, textos: mod.textos, copias, tr, depende: e.modulos.map((t) => t.clave) })
  const kbTexto = Math.round(mod.textos.reduce((a, t) => a + t.tam, 0) / 1024)
  const info = { id: mod.id, kbTexto, funciones: tr.estad.funciones, kbModulo: Math.round(bytes.length / 1024), msTraducir: Math.round(t1 - t0), msCompilar: Math.round(t2 - t1) }
  e.medidas.traducidos++
  e.medidas.msTraducir += info.msTraducir + info.msCompilar
  e.medidas.kbModulo += info.kbModulo
  e.medidas.funciones += info.funciones
  return info
}

/**
 * Las funciones que un módulo ha traducido fuera de su propio código (las del DOL o de otro módulo que solo
 * llama él), con su extensión: dónde hay que quitar las marcas de «sin traducción» (v0.81.12)
 */
export function funcionesDeFuera(
  mapa: [number, number][],
  an: { funciones: { get(a: number): { min: number; max: number } | undefined } },
  textos: { dir: number; tam: number }[],
): { dir: number; tam: number }[] {
  const r: { dir: number; tam: number }[] = []
  for (const [dir] of mapa) {
    if (textos.some((t) => dir >= t.dir && dir < t.dir + t.tam)) continue
    const f = an.funciones.get(dir)
    if (f && f.max > f.min) r.push({ dir: f.min, tam: f.max - f.min })
  }
  return r
}

/** Tablas de direcciones más repetidas en Dolphin (v0.81.12): bloques del intérprete, ERR 2 y ERR 3 */
/** Tablas del núcleo: bloques que hace Dolphin, vueltas por no soportada y sin traducir; desde la v0.81.13, los
 * accesos al hardware que aún llegan a Dolphin (lecturas y escrituras, uno de cada 16) */
export const TABLA_CALIENTE = { dolphin: 0, noSoportadas: 1, sinTraducir: 2, hwLecturas: 3, hwEscrituras: 4 } as const
/** Los accesos al hardware se cuentan uno de cada 16 */
export const MUESTREO_HW = 16

/**
 * Las `max` direcciones más repetidas de una tabla desde la lectura anterior (la tabla se vacía al leerla):
 * dirección, veces y ciclos de la consola (solo en la de Dolphin)
 */
export function leerCalientes(m: ModuloConTraductor, tabla: number, max: number): { pc: number; n: number; ciclos: number }[] {
  if (!m._gc_tr_calientes) return []
  const p = m._malloc(max * 12)
  if (!p) return []
  try {
    const k = m._gc_tr_calientes(tabla, p, max)
    const v = new Uint32Array(m.wasmMemory.buffer, p, max * 3)
    return Array.from({ length: Math.max(0, k) }, (_, i) => ({ pc: v[i * 3], n: v[i * 3 + 1], ciclos: v[i * 3 + 2] }))
  } finally {
    m._free(p)
  }
}

/**
 * Accesos del juego a direcciones que no existen (v0.81.22): cuántos por campo y los más repetidos, con el
 * código que los hace. Dolphin da 0; antes, además, escribía un aviso por cada uno. Vacía la cuenta
 */
export function leerInvalidos(m: ModuloConTraductor, campos: number, max = 4): { invalidos?: number; invalidosDonde?: string } {
  if (!m._gc_invalidos) return {}
  const p = m._malloc(4 + max * 12)
  if (!p) return {}
  try {
    const k = m._gc_invalidos(p, max)
    const v = new Uint32Array(m.wasmMemory.buffer, p, 1 + max * 3)
    if (!v[0]) return {}
    const f = Math.max(1, campos)
    const porCampo = (n: number) => Math.round((10 * n) / f) / 10
    const donde = Array.from({ length: Math.max(0, k) }, (_, i) => {
      const [pc, d, n] = [v[1 + i * 3], v[2 + i * 3], v[3 + i * 3]]
      return `${hex(pc)} ${d & 1 ? 'escribe' : 'lee'} ${hex((d & ~3) >>> 0)} x${porCampo(n)}`
    })
    return { invalidos: porCampo(v[0]), ...(donde.length ? { invalidosDonde: donde.join(', ') } : {}) }
  } finally {
    m._free(p)
  }
}

/**
 * Las direcciones más repetidas para «Rendimiento» (v0.81.12): en la de Dolphin, cada una con su parte de los
 * ciclos que hace el intérprete; en las otras, con las veces por campo
 */
export function textoCalientes(lista: { pc: number; n: number; ciclos: number }[], porCiclos: boolean, campos: number): string {
  const total = lista.reduce((s, x) => s + x.ciclos, 0)
  const f = Math.max(1, campos)
  return lista
    .map((x) => `${hex(x.pc)} ${porCiclos ? `${total ? Math.round((100 * x.ciclos) / total) : 0}%` : `x${Math.round((10 * x.n) / f) / 10}`}`)
    .join(', ')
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
    // Millones de ciclos de la consola por campo en código traducido (v0.81.22): el trabajo del juego
    trMCiclos: Math.round(d[MEDIDA_TR.ciclosTr] / f / 1e4) / 100,
    trEntradas: Math.round(d[MEDIDA_TR.entradas] / f),
    trNoSoportadas: Math.round(d[MEDIDA_TR.noSoportadas] / f),
    trSinTraducir: Math.round(d[MEDIDA_TR.sinTraducir] / f),
    trPausas: Math.round(d[MEDIDA_TR.pausas] / f),
    trPorciones: Math.round(d[MEDIDA_TR.porciones] / f),
    trVectores: Math.round(d[MEDIDA_TR.vectores] / f),
    trContinuaciones: d[MEDIDA_TR.continuaciones],
    trBloquesDolphin: Math.round(d[MEDIDA_TR.bloquesInt] / f),
    trLecturasHw: Math.round(d[MEDIDA_TR.mmioL] / f),
    trEscriturasHw: Math.round(d[MEDIDA_TR.mmioE] / f),
    trEsperas: Math.round(d[MEDIDA_TR.esperas] / f),
  }
  if (d[MEDIDA_TR.pedidas]) r.trPedidas = Math.round(d[MEDIDA_TR.pedidas] / f)
  if (ahora[MEDIDA_TR.invalidadas]) r.trInvalidadas = `${ahora[MEDIDA_TR.invalidadas]} en ${hex(ahora[MEDIDA_TR.invalidadaDir])}`
  if (ahora[MEDIDA_TR.cambios]) r.trCambio = hex(ahora[MEDIDA_TR.cambioDir])
  if (ahora[MEDIDA_TR.modulosQuitados]) r.trInvalidadoModulo = `${ahora[MEDIDA_TR.modulosQuitados]} en ${hex(ahora[MEDIDA_TR.moduloQuitadoDir])}`
  return r
}

function hex(v: number): string {
  return (v >>> 0).toString(16).padStart(8, '0')
}
