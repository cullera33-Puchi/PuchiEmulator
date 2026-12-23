/**
 * GameCube: el traductor del código del juego en su propio hilo (v0.81.14).
 *
 * El hilo del motor le pide traducciones y sigue con el juego mientras tanto (lo que aún no está traducido lo
 * hace el intérprete de Dolphin): el ejecutable (DOL), los módulos que carga el juego (.rel) y las
 * continuaciones tras una pausa a mitad de función. Aquí se quedan los análisis de cada traducción, que hacen
 * falta para las continuaciones. Lo traducido se guarda también en el iPhone (OPFS, `cacheGc.ts`): la vez
 * siguiente el motor lo pone sin traducir y este hilo solo vuelve a analizar, sin prisa.
 */
import { inicioDeFuncion, pareceCodigo, tramosDe, type ImagenPpc, type Traductor, type Tramo } from './traductorGc'
import { borrarCacheGc, claveCacheGc, guardarCacheGc, guardarPuntosGc, leerCacheGc, leerPuntosGc, limpiarCacheGc, resumenCacheGc, type CabeceraCacheGc } from './cacheGc'

/** Un trozo de la memoria de la consola copiado: su dirección y sus bytes */
export interface TrozoRam {
  dir: number
  bytes: Uint8Array
}

/** Lo que el motor manda para traducir (o sacar de la caché) un módulo */
export interface PeticionModulo {
  clave: string
  id: number
  textos: { dir: number; tam: number }[]
  datos: { dir: number; tam: number }[]
  entradas: number[]
  /** El código del módulo, sus datos y el código de fuera (el DOL y los otros módulos), copiados */
  trozos: TrozoRam[]
  /** Las claves de los módulos ya puestos con los que se traduce (sus funciones se llaman por la tabla) */
  externas: string[]
}

export type MensajeAlTraductor =
  | { tipo: 'iniciar'; raiz: string; bases: Record<string, number | boolean>; version: string; descripcion: string; sinCache: boolean }
  | { tipo: 'dol'; dol: Uint8Array }
  /** Con `soloCache`, si no está en la caché no se traduce (contesta `noEnCache`) */
  | ({ tipo: 'modulo'; soloCache: boolean } & PeticionModulo)
  /** Código que ha cargado el propio juego, sin ejecutable ni módulo que lo diga (v0.113.0): `trozos`, su código y lo de alrededor */
  | { tipo: 'zona'; clave: string; textos: { dir: number; tam: number }[]; datos: { dir: number; tam: number }[]; trozos: TrozoRam[] }
  | { tipo: 'instalado'; clave: string; base: number }
  | { tipo: 'quitar'; claves: string[] }
  /** Funciones del ejecutable que en la memoria no están así (v0.113.0): fuera, y las direcciones pedidas se vuelven a mirar */
  | { tipo: 'tapar'; tramos: Tramo[] }
  | { tipo: 'continuacion'; pc: number; vigentes: string[] }

/**
 * El código va ya compilado (`compilado`) si el navegador deja mandar un WebAssembly.Module a otro hilo; si no,
 * en bytes y lo compila el motor
 */
interface Codigo {
  compilado?: WebAssembly.Module
  bytes?: Uint8Array
  kb: number
}

export type MensajeDelTraductor =
  | { tipo: 'listo' }
  | { tipo: 'error'; donde: string; mensaje: string; clave?: string; pc?: number }
  /** Lo guardado de esta versión al empezar (v0.81.15) */
  | { tipo: 'cache'; ficheros: number; kb: number }
  /** Una traducción guardada (o por qué no) (v0.81.15) */
  | { tipo: 'guardado'; que: 'ejecutable' | 'módulo'; kb?: number; error?: string; ms: number }
  | ({
      tipo: 'dol'
      mapa: [number, number][]
      estad: { funciones: number; instrucciones: number; noSoportadas: number; esperas?: number }
      ms: { analisis: number; generar: number; total: number }
      desdeCache: boolean
      /** El código de cada una de sus funciones: lo que hay que vigilar (v0.113.0) */
      tramos: Tramo[]
      /** Las 8 primeras cifras de la clave de la caché (v0.81.15, para el registro) */
      huella?: string
    } & Codigo)
  | ({
      tipo: 'modulo'
      clave: string
      /** [dirección, número de función]: la casilla es la base donde se pone más ese número */
      mapa: [number, number][]
      nTabla: number
      /** Funciones de fuera del módulo traducidas con él: se les quitan las marcas de «sin traducción» */
      fuera: { dir: number; tam: number }[]
      funciones: number
      msTraducir: number
      msTotal: number
      desdeCache: boolean
    } & Codigo)
  | { tipo: 'noEnCache'; clave: string }
  /** Tras volver a analizar lo que salió de la caché: si sale igual (si no, hay que quitarlo) */
  | { tipo: 'analizado'; clave: string; igual: boolean; ms: number }
  /** Sin código: esa dirección ya es una entrada de una función traducida entera antes (nada que poner) */
  | ({ tipo: 'continuacion'; pc: number; de: string; entradas: number[] | null; ms: number } & Partial<Codigo>)
  /**
   * Las reanudaciones de las funciones donde el juego se paró la vez anterior, en un solo módulo (v0.81.17):
   * `entradas` son las direcciones de sus exportaciones e0, e1...
   */
  | ({ tipo: 'lote'; de: string; entradas: number[]; funciones: number; puntos: number; ms: number } & Codigo)
  | { tipo: 'sinContinuacion'; pc: number; ms: number }
  /**
   * Funciones que el juego ha ejecutado sin que las llame nada conocido (v0.113.0), traducidas juntas. `zona`: 'dol', la clave
   * del módulo o la del código suelto; `pcs`, las direcciones pedidas que quedan resueltas (se piden otra vez si caen a mitad)
   */
  | ({ tipo: 'nuevas'; zona: string; clave: string; mapa: [number, number][]; tramos: Tramo[]; funciones: number; pcs: number[]; ms: number; desdeCache: boolean } & Codigo)

interface Traduccion {
  bytes: Uint8Array | null
  estad: { funciones: number; instrucciones: number; noSoportadas: number; esperas?: number }
  ms: { analisis: number; generar: number; total: number }
  mapa: [number, number][]
  nTabla: number
  /** Sus funciones (las de `base.an` llevan también las de fuera) */
  analisis: { funciones: Map<number, { min: number; max: number }> }
  base: { an: { funcionDe(a: number): unknown; funciones: { get(a: number): { min: number; max: number } | undefined } } }
  reubicable?: boolean
  reubicado?: number
}
type TraductorCompleto = Traductor & {
  traductor: Traductor['traductor'] & {
    traducir(img: ImagenPpc, opciones: Record<string, unknown>): Traduccion
    continuacion(tr: Traduccion, pc: number): { bytes: Uint8Array } | null
    reanudacion?(tr: Traduccion, pc: number): { bytes: Uint8Array; entradas: number[] } | null
    reanudaciones?(tr: Traduccion, puntos: number[]): { bytes: Uint8Array; entradas: number[]; funciones: number } | null
    reubicar?(tr: Traduccion, base: number): void
  }
}

const ambito = globalThis as unknown as {
  onmessage: ((e: MessageEvent<MensajeAlTraductor>) => void) | null
  postMessage(m: MensajeDelTraductor, transferir?: Transferable[]): void
}

let GC: TraductorCompleto | null = null
let version = ''
/** Lo que decide la traducción además del código (versión, direcciones de Dolphin y opciones) */
let descripcion = ''
let sinCache = false
/** La clave de la caché del ejecutable (entra en la de los módulos) */
let claveDol = ''
/** De cada módulo: su clave de la caché y la casilla donde se puso */
const cacheDe = new Map<string, string>()
const baseDe = new Map<string, number>()
/** Falso si el navegador no deja mandar un WebAssembly.Module: desde entonces, bytes */
let mandarCompilado = true
let dol: Traduccion | null = null
/** Lo que lee el traductor de cada zona ('dol', un módulo o código suelto), para lo que aparezca después (v0.113.0) */
const imagenDe = new Map<string, ImagenPpc>()
let imagenDol: ImagenPpc | null = null
/** El ejecutable, del que lee su imagen */
let bytesDol: Uint8Array | null = null
/** Los módulos traducidos, por su clave, en el orden en que se pusieron */
const modulos = new Map<string, Traduccion>()
/** Las entradas de las funciones traducidas enteras (reanudaciones), por traducción: no se repiten */
const cubiertas = new Map<string, Set<number>>()
/** Lo que llega antes de que el traductor esté cargado espera aquí, en orden */
let cola: MensajeAlTraductor[] | null = []

type PeticionContinuacion = Extract<MensajeAlTraductor, { tipo: 'continuacion' }>
/**
 * Lo que salió de la caché y aún se está analizando ('dol' o la clave del módulo). Sus continuaciones esperan
 * al análisis (v0.81.17): antes se contestaban «sin continuación» y Dolphin las hacía siempre con su intérprete
 */
const analizando = new Set<string>()
const esperando = new Map<string, PeticionContinuacion[]>()
/** El código de cada traducción ('dol' o la clave del módulo): para saber de quién es una dirección */
const textosDe = new Map<string, { dir: number; tam: number }[]>()
/**
 * Los puntos donde el juego ha pedido reanudar, por traducción: su clave para guardarlos (por el código) y
 * cuántos hay guardados. Al abrir el juego se preparan todas sus funciones de una vez (`prepararLote`)
 */
const puntosDe = new Map<string, { clave: string; puntos: Set<number>; guardados: number }>()
const MAX_PUNTOS = 50000
/** Las traducciones que ya tienen su lote (uno cada una) */
const lotes = new Set<string>()
let guardarPronto: ReturnType<typeof setTimeout> | null = null

const dentro = (pc: number, textos: { dir: number; tam: number }[] | undefined) => !!textos?.some((t) => pc >= t.dir && pc - t.dir < t.tam)

/** Las secciones de código de un DOL (su cabecera) */
function textosDelDol(dol: Uint8Array): { dir: number; tam: number }[] {
  const v = new DataView(dol.buffer, dol.byteOffset, dol.length)
  const r: { dir: number; tam: number }[] = []
  for (let i = 0; i < 7; i++) {
    const dir = v.getUint32(0x48 + i * 4) >>> 0
    const tam = v.getUint32(0x90 + i * 4) >>> 0
    if (dir && tam) r.push({ dir, tam })
  }
  return r
}

/** Apunta un punto de reanudar; se guardan juntos unos segundos después */
function apuntar(de: string, pc: number): void {
  const p = puntosDe.get(de)
  if (!p || p.puntos.size >= MAX_PUNTOS || p.puntos.has(pc >>> 0)) return
  p.puntos.add(pc >>> 0)
  if (!guardarPronto) guardarPronto = setTimeout(guardarPuntos, 3000)
}

function guardarPuntos(): void {
  guardarPronto = null
  for (const p of puntosDe.values()) {
    if (p.puntos.size <= p.guardados) continue
    p.guardados = p.puntos.size
    void guardarPuntosGc(p.clave, p.puntos)
  }
}

/** Empieza a llevar los puntos de una traducción (los guardados se leen al preparar su lote) */
function llevarPuntos(de: string, clave: string): void {
  if (!puntosDe.has(de)) puntosDe.set(de, { clave, puntos: new Set(), guardados: 0 })
}

/**
 * Prepara de una vez las reanudaciones de las funciones donde el juego se paró la vez anterior (v0.81.17): un
 * solo módulo en lugar de cientos de peticiones al abrir el juego, cada una esperando a la anterior. Un módulo
 * reubicable, cuando ya se sabe su casilla.
 */
async function prepararLote(de: string): Promise<void> {
  const G = GC
  if (!G?.traductor.reanudaciones || lotes.has(de)) return
  const tr = de === 'dol' ? dol : modulos.get(de)
  const p = puntosDe.get(de)
  if (!tr || !p || (tr.reubicable && tr.reubicado === undefined)) return
  lotes.add(de)
  const t0 = performance.now()
  const guardados = await leerPuntosGc(p.clave)
  if (!guardados.length) return
  for (const x of guardados) if (p.puntos.size < MAX_PUNTOS) p.puntos.add(x)
  p.guardados = Math.max(p.guardados, guardados.length)
  const r = G.traductor.reanudaciones(tr, guardados)
  if (!r) return
  let c = cubiertas.get(de)
  if (!c) cubiertas.set(de, (c = new Set()))
  for (const e of r.entradas) c.add(e >>> 0)
  await enviarCodigo({ tipo: 'lote', de: zonaDe(de), entradas: r.entradas, funciones: r.funciones, puntos: guardados.length, ms: Math.round(performance.now() - t0) }, r.bytes)
}

/** Acabado el análisis de una traducción: su lote y, después, las continuaciones que esperaban */
async function analizada(de: string): Promise<void> {
  analizando.delete(de)
  await prepararLote(de)
  await nuevasDeAntes(de)
  const lista = esperando.get(de) ?? []
  esperando.delete(de)
  for (const m of lista) await atender(m)
}

function enviar(m: MensajeDelTraductor, transferir: Transferable[] = []): void {
  ambito.postMessage(m, transferir)
}

/** Compila aquí (sin ocupar al motor); null si no se puede mandar compilado */
async function compilar(bytes: Uint8Array): Promise<WebAssembly.Module | null> {
  if (!mandarCompilado) return null
  try {
    return await WebAssembly.compile(bytes as BufferSource)
  } catch {
    return null
  }
}

/** Manda un mensaje con código: compilado si se puede; si no, una copia de los bytes (los de aquí, para la caché) */
async function enviarCodigo(m: Record<string, unknown>, bytes: Uint8Array): Promise<void> {
  const kb = Math.round(bytes.length / 1024)
  const compilado = await compilar(bytes)
  if (compilado) {
    try {
      ambito.postMessage({ ...m, compilado, kb } as MensajeDelTraductor)
      return
    } catch {
      mandarCompilado = false
    }
  }
  const copia = bytes.slice()
  ambito.postMessage({ ...m, bytes: copia, kb } as MensajeDelTraductor, [copia.buffer])
}

/** La imagen de un módulo con lo copiado: lo que no está copiado se lee como nada (null) */
function imagenModulo(p: PeticionModulo): ImagenPpc {
  const vistas = p.trozos.map((t) => ({ dir: t.dir >>> 0, fin: (t.dir >>> 0) + t.bytes.length, v: new DataView(t.bytes.buffer, t.bytes.byteOffset, t.bytes.length) }))
  const leer32 = (a: number): number | null => {
    a >>>= 0
    for (const t of vistas) if (a >= t.dir && a + 4 <= t.fin) return t.v.getUint32(a - t.dir)
    return null
  }
  const propios = new Set(p.textos.map((t) => t.dir))
  const otrosTextos = p.trozos.filter((t) => !propios.has(t.dir) && !p.datos.some((d) => d.dir === t.dir)).map((t) => ({ dir: t.dir, tam: t.bytes.length }))
  return { entrada: p.entradas[0] ?? p.textos[0].dir, entradas: p.entradas, textos: p.textos, otrosTextos, datos: p.datos, leer32 }
}

/** Las funciones de fuera del módulo que se han traducido con él (como `funcionesDeFuera` del motor) */
function fueraDe(tr: Traduccion, textos: { dir: number; tam: number }[]): { dir: number; tam: number }[] {
  const r: { dir: number; tam: number }[] = []
  for (const [dir] of tr.mapa) {
    if (textos.some((t) => dir >= t.dir && dir < t.dir + t.tam)) continue
    const f = tr.base.an.funciones.get(dir)
    if (f && f.max > f.min) r.push({ dir: f.min, tam: f.max - f.min })
  }
  return r
}

/** Pone a cero unos tramos de las secciones de texto del ejecutable: ahí no hay función que traducir */
function taparEnDol(d: Uint8Array, tramos: Tramo[]): void {
  const b32 = (o: number) => ((d[o] << 24) | (d[o + 1] << 16) | (d[o + 2] << 8) | d[o + 3]) >>> 0
  for (let s = 0; s < 7; s++) {
    const off = b32(s * 4)
    const dir = b32(0x48 + s * 4)
    const tam = b32(0x90 + s * 4)
    for (const t of tramos) if (t.dir >= dir && t.dir + t.tam <= dir + tam) d.fill(0, off + t.dir - dir, off + t.dir - dir + t.tam)
  }
}

const mismoOrden = (a: number[], b: [number, number][]) => a.length === b.length && a.every((x, i) => x === b[i][0])

async function atender(msg: MensajeAlTraductor): Promise<void> {
  const G = GC
  if (!G) return
  switch (msg.tipo) {
    case 'dol': {
      const t0 = performance.now()
      textosDe.set('dol', textosDelDol(msg.dol))
      imagenDe.set('dol', G.entorno.imagen(msg.dol, pareceCodigo))
      imagenDol = imagenDe.get('dol') ?? null
      bytesDol = msg.dol
      try {
        llevarPuntos('dol', await claveCacheGc([msg.dol], 'puntos dol'))
      } catch {
        /* sin puntos de reanudar */
      }
      if (!sinCache) {
        try {
          claveDol = await claveCacheGc([msg.dol], `dol ${descripcion}`)
          const e = await leerCacheGc(version, claveDol)
          if (e && e.cab.nTabla === e.cab.inicios.length + 1) {
            // De la caché: al motor al momento, y aquí se vuelve a analizar para las continuaciones
            await enviarCodigo(
              { tipo: 'dol', mapa: e.cab.inicios.map((a, k) => [a, 1 + k]), estad: { funciones: e.cab.funciones, instrucciones: 0, noSoportadas: 0 }, ms: { analisis: 0, generar: 0, total: performance.now() - t0 }, desdeCache: true, tramos: e.cab.fuera, huella: claveDol.slice(0, 8) },
              e.bytes,
            )
            // El análisis (solo el análisis, sin generar el código, v0.81.17), al final de la cola: antes, lo que el
            // motor ya ha pedido (el módulo de la caché, lo que más cuenta). Mientras, sus continuaciones esperan
            const clave = claveDol
            analizando.add('dol')
            despues(async () => {
              const t1 = performance.now()
              try {
                const tr = G.traductor.traducir(imagenDe.get('dol')!, { dolphin: true, soloAnalisis: true })
                const igual = mismoOrden(e.cab.inicios, tr.mapa)
                tr.mapa = []
                // Si no sale igual, sus casillas no serían las puestas: sin análisis, sin continuaciones (y fuera de la caché)
                dol = igual ? tr : null
                if (!igual) void borrarCacheGc(version, clave)
                enviar({ tipo: 'analizado', clave: 'dol', igual, ms: Math.round(performance.now() - t1) })
              } catch {
                enviar({ tipo: 'analizado', clave: 'dol', igual: false, ms: Math.round(performance.now() - t1) })
              }
              await analizada('dol')
            }, 'dol')
            return
          }
        } catch {
          /* sin caché: se traduce */
        }
      }
      const tr = G.traductor.traducir(imagenDe.get('dol')!, { dolphin: true })
      dol = tr
      const bytes = tr.bytes
      tr.bytes = null
      if (!bytes) throw new Error('el traductor no ha dado nada')
      const mapa = tr.mapa
      tr.mapa = []
      const tramos = tramosDe(tr)
      await enviarCodigo({ tipo: 'dol', mapa, estad: tr.estad, ms: tr.ms, desdeCache: false, tramos, huella: claveDol ? claveDol.slice(0, 8) : '' }, bytes)
      // Con el análisis ya hecho: las reanudaciones de la vez anterior (también tras actualizar la app)
      await prepararLote('dol')
      await nuevasDeAntes('dol')
      if (!sinCache && claveDol) {
        const cab: CabeceraCacheGc = { version, nTabla: tr.nTabla, inicios: mapa.map((x) => x[0]), fuera: tramos, funciones: tr.estad.funciones, datos: [] }
        const t1 = performance.now()
        const g = await guardarCacheGc(claveDol, cab, bytes, [])
        enviar({ tipo: 'guardado', que: 'ejecutable', ...g, ms: Math.round(performance.now() - t1) })
      }
      return
    }
    case 'modulo': {
      const t0 = performance.now()
      const lasExternas = (): Traduccion[] => {
        const r = [dol, ...msg.externas.map((c) => modulos.get(c))].filter((x): x is Traduccion => !!x)
        if (!dol || r.length !== msg.externas.length + 1) throw new Error('falta la traducción de lo que llama el módulo')
        return r
      }
      const esTexto = new Set(msg.textos.map((t) => t.dir))
      const esDato = new Set(msg.datos.map((d) => d.dir))
      const textos = msg.trozos.filter((t) => esTexto.has(t.dir))
      const otros = msg.trozos.filter((t) => !esTexto.has(t.dir) && !esDato.has(t.dir))
      textosDe.set(msg.clave, msg.textos)
      imagenDe.set(msg.clave, imagenModulo(msg))
      try {
        llevarPuntos(msg.clave, await claveCacheGc(textos.map((t) => t.bytes), `puntos mod ${msg.clave}`))
      } catch {
        /* sin puntos de reanudar */
      }
      let cache = ''
      if (!sinCache) {
        try {
          // Lo que decide la traducción: su código, el de fuera, dónde está, el DOL y los módulos con los que va
          // (sus casillas van dentro del código)
          const ext = msg.externas.map((c) => `${cacheDe.get(c) || c}@${baseDe.get(c) ?? '?'}`).join(',')
          cache = await claveCacheGc([...textos, ...otros].map((t) => t.bytes), `mod ${msg.clave} ${claveDol} [${ext}] ${descripcion}`)
          const e = await leerCacheGc(version, cache)
          if (e && e.cab.inicios.length === e.cab.nTabla) {
            await enviarCodigo(
              { tipo: 'modulo', clave: msg.clave, mapa: e.cab.inicios.map((a, k) => [a, k]), nTabla: e.cab.nTabla, fuera: e.cab.fuera, funciones: e.cab.funciones, msTraducir: 0, msTotal: Math.round(performance.now() - t0), desdeCache: true },
              e.bytes,
            )
            // Se vuelve a analizar (al final de la cola) con los datos de la vez que se tradujo (las tablas de
            // direcciones). Mientras, el módulo ya está registrado: un «instalado» que llegue antes deja su casilla
            const clave = cache
            cacheDe.set(msg.clave, clave)
            analizando.add(msg.clave)
            despues(async () => {
              if (!cacheDe.has(msg.clave)) return analizada(msg.clave)
              const t1 = performance.now()
              try {
                const p: PeticionModulo = { ...msg, datos: e.cab.datos, trozos: [...textos, ...e.datos, ...otros] }
                const tr = G.traductor.traducir(imagenModulo(p), { dolphin: true, soloAnalisis: true, modulo: { reubicable: true, externas: lasExternas() } })
                const igual = mismoOrden(e.cab.inicios, tr.mapa)
                tr.mapa = []
                if (igual) {
                  modulos.set(msg.clave, tr)
                  const base = baseDe.get(msg.clave)
                  if (base !== undefined) G.traductor.reubicar?.(tr, base)
                } else {
                  cacheDe.delete(msg.clave)
                  void borrarCacheGc(version, clave)
                }
                enviar({ tipo: 'analizado', clave: msg.clave, igual, ms: Math.round(performance.now() - t1) })
              } catch {
                cacheDe.delete(msg.clave)
                enviar({ tipo: 'analizado', clave: msg.clave, igual: false, ms: Math.round(performance.now() - t1) })
              }
              await analizada(msg.clave)
            }, msg.clave)
            return
          }
        } catch {
          cache = ''
        }
      }
      if (msg.soloCache) {
        enviar({ tipo: 'noEnCache', clave: msg.clave })
        return
      }
      const tr = G.traductor.traducir(imagenModulo(msg), { dolphin: true, modulo: { reubicable: true, externas: lasExternas() } })
      const bytes = tr.bytes
      tr.bytes = null
      const fuera = fueraDe(tr, msg.textos)
      modulos.set(msg.clave, tr)
      if (cache) cacheDe.set(msg.clave, cache)
      if (!bytes) throw new Error('el traductor no ha dado nada')
      const mapa = tr.mapa
      tr.mapa = []
      const msTraducir = Math.round(performance.now() - t0)
      await enviarCodigo({ tipo: 'modulo', clave: msg.clave, mapa, nTabla: tr.nTabla, fuera, funciones: tr.estad.funciones, msTraducir, msTotal: Math.round(performance.now() - t0), desdeCache: false }, bytes)
      // Su lote, cuando el motor lo haya puesto y se sepa su casilla («instalado»)
      await prepararLote(msg.clave)
      await nuevasDeAntes(msg.clave)
      if (cache) {
        // Con los datos del módulo: para volver a analizarlo igual la vez siguiente
        const datos = msg.trozos.filter((t) => esDato.has(t.dir))
        const cab: CabeceraCacheGc = { version, nTabla: tr.nTabla, inicios: mapa.map((x) => x[0]), fuera, funciones: tr.estad.funciones, datos: datos.map((t) => ({ dir: t.dir, tam: t.bytes.length })) }
        const t1 = performance.now()
        const g = await guardarCacheGc(cache, cab, bytes, datos.map((t) => t.bytes))
        enviar({ tipo: 'guardado', que: 'módulo', ...g, ms: Math.round(performance.now() - t1) })
      }
      return
    }
    case 'instalado': {
      const tr = modulos.get(msg.clave)
      if (tr) G.traductor.reubicar?.(tr, msg.base)
      baseDe.set(msg.clave, msg.base)
      // Si ya estaba analizado, su lote (si se está analizando, al acabar)
      if (!analizando.has(msg.clave)) {
        await prepararLote(msg.clave)
        await nuevasDeAntes(msg.clave)
      }
      return
    }
    case 'zona': {
      // El código suelto lee también el del ejecutable, al que llama
      const suya = imagenModulo({ clave: msg.clave, id: 0, textos: msg.textos, datos: msg.datos, entradas: [], trozos: msg.trozos, externas: [] })
      const delDol = imagenDol
      textosDe.set(msg.clave, msg.textos)
      imagenDe.set(msg.clave, { ...suya, otrosTextos: delDol?.textos ?? [], leer32: (a) => suya.leer32(a) ?? delDol?.leer32(a) ?? null })
      try {
        const h = await claveCacheGc(msg.trozos.filter((t) => msg.textos.some((x) => x.dir === t.dir)).map((t) => t.bytes), `zona ${sinNumero(msg.clave)}`)
        cacheDe.set(msg.clave, h)
        await nuevasDeAntes(msg.clave)
      } catch {
        /* sin lo de la vez anterior */
      }
      return
    }
    case 'tapar': {
      if (bytesDol) taparEnDol(bytesDol, msg.tramos)
      // Lo ya intentado con ellas puede salir ahora bien, también desde un trozo suelto o un módulo
      nuevasPedidas.clear()
      return
    }
    case 'quitar':
      for (const c of [...msg.claves, ...msg.claves.flatMap((x) => nuevas.get(x) ?? [])]) {
        nuevas.delete(c)
        porDescubrir.delete(c)
        nuevasPedidas.delete(c)
        imagenDe.delete(c)
        textosDe.delete(c)
        puntosDe.delete(`nuevas ${c}`)
        puntosDe.delete(`reanudar ${c}`)
        deAntesHechas.delete(c)
        modulos.delete(c)
        cubiertas.delete(c)
        cacheDe.delete(c)
        baseDe.delete(c)
        lotes.delete(c)
        // Si se quita antes de analizarlo, lo que esperaba ya no tiene continuación
        const lista = esperando.get(c) ?? []
        esperando.delete(c)
        analizando.delete(c)
        for (const m of lista) enviar({ tipo: 'sinContinuacion', pc: m.pc, ms: 0 })
      }
      return
    case 'continuacion': {
      const t0 = performance.now()
      // De algo que aún se está analizando: espera al análisis
      for (const de of analizando) {
        if ((zonaDe(de) === 'dol' || msg.vigentes.includes(zonaDe(de))) && dentro(msg.pc >>> 0, textosDe.get(de))) {
          const lista = esperando.get(de)
          if (lista) lista.push(msg)
          else esperando.set(de, [msg])
          return
        }
      }
      const candidatas: [string, Traduccion][] = []
      if (dol) candidatas.push(['dol', dol])
      for (const z of ['dol', ...msg.vigentes])
        for (const c of [z, ...(nuevas.get(z) ?? [])]) {
          const t = modulos.get(c)
          if (t && t.reubicado !== undefined) candidatas.push([c, t])
        }
      for (const [de, t] of candidatas) {
        if (!t.base.an.funcionDe(msg.pc)) continue
        // Pedida otra vez mientras se ponía la función entera que ya la tiene: nada que hacer
        if (cubiertas.get(de)?.has(msg.pc)) {
          enviar({ tipo: 'continuacion', pc: msg.pc, de: zonaDe(de), entradas: null, ms: performance.now() - t0 })
          return
        }
        // La función entera con todas sus entradas; si ya la tiene, la continuación de siempre
        const r = G.traductor.reanudacion ? G.traductor.reanudacion(t, msg.pc) : null
        if (r) {
          let c = cubiertas.get(de)
          if (!c) cubiertas.set(de, (c = new Set()))
          for (const e of r.entradas) c.add(e >>> 0)
          apuntar(de, msg.pc)
          await enviarCodigo({ tipo: 'continuacion', pc: msg.pc, de: zonaDe(de), entradas: r.entradas, ms: performance.now() - t0 }, r.bytes)
          return
        }
        const k = G.traductor.continuacion(t, msg.pc)
        if (k) {
          apuntar(de, msg.pc)
          await enviarCodigo({ tipo: 'continuacion', pc: msg.pc, de: zonaDe(de), entradas: null, ms: performance.now() - t0 }, k.bytes)
          return
        }
        enviar({ tipo: 'sinContinuacion', pc: msg.pc, ms: performance.now() - t0 })
        return
      }
      // De una función que no conoce nadie (v0.113.0): se traduce con las demás que aparezcan
      if (apuntarNueva(msg.pc >>> 0, msg.vigentes)) return
      enviar({ tipo: 'sinContinuacion', pc: msg.pc, ms: performance.now() - t0 })
      return
    }
  }
}

/**
 * Lo que el juego ejecuta sin que lo llame nada de lo traducido (v0.113.0): funciones a las que solo llama código que carga él
 * mismo, o por un puntero que no está en los datos. Hasta ahora las hacía siempre el intérprete (en Mario Power Tennis, un
 * cuarto del procesador). Se juntan durante MS_NUEVAS y se traducen en un módulo, con todo lo que llaman. Las de la vez
 * anterior se traducen al empezar.
 */
const MS_NUEVAS = 300
/** Las direcciones pedidas de cada zona, a la espera del siguiente lote */
const porDescubrir = new Map<string, Set<number>>()
/** Las que ya se han intentado: la segunda vez, la propia dirección es el principio; la tercera, nada */
const nuevasPedidas = new Map<string, Map<number, number>>()
/** Los lotes de cada zona, por su clave (`zona#n`); sus traducciones, en `modulos` */
const nuevas = new Map<string, string[]>()
let numeroNuevas = 0
let relojNuevas: ReturnType<typeof setTimeout> | null = null
const deAntesHechas = new Set<string>()

const zonaDe = (clave: string) => clave.split('#')[0]
/** La de un trozo suelto sin el número de la vez que se ha puesto, que no puede ir a la caché */
const sinNumero = (clave: string) => clave.replace(/@\d+$/, '')

function apuntarNueva(pc: number, vigentes: string[]): boolean {
  if (!dol) return false
  const zona = ['dol', ...vigentes].find((z) => dentro(pc, textosDe.get(z)) && imagenDe.has(z))
  if (!zona) return false
  let intentos = nuevasPedidas.get(zona)
  if (!intentos) nuevasPedidas.set(zona, (intentos = new Map()))
  if ((intentos.get(pc) ?? 0) >= 2) return false
  let s = porDescubrir.get(zona)
  if (!s) porDescubrir.set(zona, (s = new Set()))
  s.add(pc)
  if (!relojNuevas)
    relojNuevas = setTimeout(() => {
      relojNuevas = null
      const lista = [...porDescubrir]
      porDescubrir.clear()
      for (const [z, pcs] of lista) {
        enCurso = enCurso.then(() =>
          descubrir(z, [...pcs]).catch((e: unknown) => {
            for (const pc of pcs) enviar({ tipo: 'sinContinuacion', pc, ms: 0 })
            enviar({ tipo: 'error', donde: 'nuevas', mensaje: e instanceof Error ? e.message : String(e) })
          }),
        )
      }
    }, MS_NUEVAS)
  return true
}

/** Traduce las funciones nuevas de una zona. `deAntes`: los principios guardados de la vez anterior */
async function descubrir(zona: string, pcs: number[], deAntes = false): Promise<void> {
  const G = GC
  const img = imagenDe.get(zona)
  if (!G || !dol || !img) {
    for (const pc of pcs) enviar({ tipo: 'sinContinuacion', pc, ms: 0 })
    return
  }
  const t0 = performance.now()
  const lotesZona = nuevas.get(zona) ?? []
  // Lo conocido de esta zona, ya puesto: se llama por su casilla y no se repite
  const conocidas = [dol, modulos.get(zona), ...lotesZona.map((c) => modulos.get(c))].filter((t): t is Traduccion => !!t && (t === dol || t.reubicado !== undefined))
  const conoce = (a: number) => conocidas.some((t) => !!t.base.an.funciones.get(a))
  const resueltas: number[] = []
  const inicios = new Set<number>()
  let intentos = nuevasPedidas.get(zona)
  if (!intentos) nuevasPedidas.set(zona, (intentos = new Map()))
  for (const pc of pcs) {
    if (!deAntes && conocidas.some((t) => t.base.an.funcionDe(pc))) {
      // Ha llegado con otro lote mientras esperaba: se vuelve a pedir
      resueltas.push(pc)
      continue
    }
    const n = intentos.get(pc) ?? 0
    intentos.set(pc, n + 1)
    const ini = deAntes || n ? pc : inicioDeFuncion(img.leer32, img.textos, pc)
    if (!conoce(ini)) inicios.add(ini)
    else if (!deAntes) inicios.add(pc)
    if (!deAntes) resueltas.push(pc)
  }
  const lista = [...inicios].sort((a, b) => a - b)
  if (!lista.length) {
    if (resueltas.length) enviar({ tipo: 'nuevas', zona, clave: '', mapa: [], tramos: [], funciones: 0, pcs: resueltas, ms: 0, desdeCache: false, kb: 0 })
    return
  }
  const clave = `${zona}#${++numeroNuevas}`
  const opciones = { dolphin: true, modulo: { reubicable: true, externas: conocidas, mismoCodigo: true } }
  const imagen: ImagenPpc = { ...img, entrada: lista[0], entradas: lista }
  const registrar = (tr: Traduccion) => {
    modulos.set(clave, tr)
    const base = baseDe.get(clave)
    if (base !== undefined) G.traductor.reubicar?.(tr, base)
  }
  nuevas.set(zona, [...lotesZona, clave])
  // Los puntos de reanudar de sus funciones, juntos para toda la zona (el primer lote, el de la vez anterior, los usa)
  if (puntosDe.has(`reanudar ${zona}`)) puntosDe.set(clave, puntosDe.get(`reanudar ${zona}`)!)
  if (!deAntes) lotes.add(clave)
  for (const a of lista) apuntar(`nuevas ${zona}`, a)
  // Con las de la vez anterior y solo el ejecutable (y su módulo) puestos, el resultado es siempre el mismo: a la caché
  let cache = ''
  if (deAntes && !sinCache && !lotesZona.length) {
    try {
      cache = await claveCacheGc([new Uint8Array(Uint32Array.from(lista).buffer)], `nuevas ${sinNumero(zona)} ${claveDol} ${cacheDe.get(zona) ?? ''}@${baseDe.get(zona) ?? ''} ${descripcion}`)
      const e = await leerCacheGc(version, cache)
      if (e && e.cab.inicios.length === e.cab.nTabla) {
        textosDe.set(clave, e.cab.fuera)
        analizando.add(clave)
        await enviarCodigo({ tipo: 'nuevas', zona, clave, mapa: e.cab.inicios.map((a, k) => [a, k]), tramos: e.cab.fuera, funciones: e.cab.funciones, pcs: resueltas, ms: Math.round(performance.now() - t0), desdeCache: true }, e.bytes)
        despues(async () => {
          try {
            if (nuevas.get(zona)?.includes(clave)) {
              const tr = G.traductor.traducir(imagen, { ...opciones, soloAnalisis: true })
              const igual = mismoOrden(e.cab.inicios, tr.mapa)
              tr.mapa = []
              // Si no sale igual, sin análisis: sus continuaciones las hace el intérprete (y fuera de la caché)
              if (igual) registrar(tr)
              else void borrarCacheGc(version, cache)
            }
          } finally {
            await analizada(clave)
          }
        }, clave)
        return
      }
    } catch {
      cache = ''
    }
  }
  const tr = G.traductor.traducir(imagen, opciones)
  const bytes = tr.bytes
  tr.bytes = null
  if (!bytes) throw new Error('el traductor no ha dado nada')
  const mapa = tr.mapa
  tr.mapa = []
  registrar(tr)
  const tramos = tramosDe(tr)
  await enviarCodigo({ tipo: 'nuevas', zona, clave, mapa, tramos, funciones: tr.estad.funciones, pcs: resueltas, ms: Math.round(performance.now() - t0), desdeCache: false }, bytes)
  if (cache) await guardarCacheGc(cache, { version, nTabla: tr.nTabla, inicios: mapa.map((x) => x[0]), fuera: tramos, funciones: tr.estad.funciones, datos: [] }, bytes, [])
}

/** Las funciones nuevas que esta zona tuvo la vez anterior, en cuanto se conoce su código (una vez) */
async function nuevasDeAntes(zona: string): Promise<void> {
  if (zona.includes('#') || deAntesHechas.has(zona) || !dol || (zona !== 'dol' && modulos.has(zona) && modulos.get(zona)!.reubicado === undefined)) return
  deAntesHechas.add(zona)
  try {
    const id = zona === 'dol' ? puntosDe.get('dol')?.clave : (puntosDe.get(zona)?.clave ?? cacheDe.get(zona))
    if (!id) return
    llevarPuntos(`nuevas ${zona}`, `${id}n`)
    llevarPuntos(`reanudar ${zona}`, `${id}r`)
    const p = puntosDe.get(`nuevas ${zona}`)!
    const antes = await leerPuntosGc(p.clave)
    if (!antes.length) return
    for (const a of antes) p.puntos.add(a)
    p.guardados = p.puntos.size
    await descubrir(zona, antes, true)
  } catch (e) {
    enviar({ tipo: 'error', donde: 'nuevas', mensaje: e instanceof Error ? e.message : String(e) })
  }
}

/** Una tras otra: el orden importa (un módulo puesto antes que sus continuaciones) */
let enCurso: Promise<void> = Promise.resolve()

function poner(msg: MensajeAlTraductor): void {
  enCurso = enCurso.then(() =>
    atender(msg).catch((e: unknown) => {
      const mensaje = e instanceof Error ? e.message : String(e)
      if (msg.tipo === 'continuacion') enviar({ tipo: 'sinContinuacion', pc: msg.pc, ms: 0 })
      else enviar({ tipo: 'error', donde: msg.tipo, mensaje, ...(msg.tipo === 'modulo' ? { clave: msg.clave } : {}) })
    }),
  )
}

/** Un análisis que puede esperar: al final de la cola (detrás de lo que ya ha pedido el motor) */
function despues(tarea: () => Promise<void>, clave: string): void {
  enCurso = enCurso.then(async () => {
    try {
      await tarea()
    } catch (e: unknown) {
      enviar({ tipo: 'analizado', clave, igual: false, ms: 0 })
      void e
    }
  })
}

ambito.onmessage = (e) => {
  const msg = e.data
  if (msg.tipo === 'iniciar') {
    version = msg.version
    descripcion = msg.descripcion
    sinCache = msg.sinCache
    import(/* @vite-ignore */ `${msg.raiz}traductor-gc.js`)
      .then((mod: { default: TraductorCompleto }) => {
        GC = mod.default
        GC.gen.ponerBases(msg.bases as Parameters<Traductor['gen']['ponerBases']>[0])
        enviar({ tipo: 'listo' })
        const pendientes = cola ?? []
        cola = null
        for (const m of pendientes) poner(m)
        // Lo de otras versiones ya no vale: se borra sin prisa. Y para el registro, lo que hay guardado
        if (!sinCache) void limpiarCacheGc(version).then(() => resumenCacheGc(version)).then((r) => enviar({ tipo: 'cache', ...r }))
      })
      .catch((err: unknown) => enviar({ tipo: 'error', donde: 'iniciar', mensaje: err instanceof Error ? err.message : String(err) }))
    return
  }
  if (cola) cola.push(msg)
  else poner(msg)
}
