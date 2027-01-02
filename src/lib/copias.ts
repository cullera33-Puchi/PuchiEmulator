/**
 * Copia de las partidas en un archivo, para guardarla en Archivos o iCloud Drive y recuperarla en
 * otro iPhone. Lleva las partidas guardadas y, si se pide, los estados; desde la v0.192.0, también el resto de los datos de
 * la app (ajustes, trucos, carátulas, juegos de fuera y la lista de la biblioteca). Nunca lleva las ROMs ni las BIOS.
 *
 * Desde la v0.60.0 (formato 5) es un fichero binario: los datos de cada partida y de cada estado,
 * comprimidos, uno detrás de otro, y al final un índice en JSON. Se escribe y se lee de uno en uno, sin
 * tener toda la copia en memoria: con muchos juegos, los estados juntos pasan de cientos de megas, y
 * la copia en un solo JSON con base64 (formato 1 a 4) agotaba la memoria del iPhone y la app se
 * cerraba. Las copias de antes se siguen recuperando.
 */
import { llegaQuitado, quitadosAqui, sinApuntar, sinBorrados, soloAqui, type Quitado } from './borrados'
import {
  anotarCopiados,
  aplicarFichas,
  borrarCaratulaSiEs,
  borrarEstado,
  borrarSoloPartida,
  borrarTrucos,
  claveEstado,
  estadosCopiados,
  guardarCaratula,
  guardarCaratulaSiFalta,
  guardarJuego,
  guardarPartida,
  guardarNota,
  guardarTrucos,
  importarDiario,
  importarNotas,
  importarProgreso,
  borrarSesiones,
  importarSesiones,
  borrarDiario,
  leerDiario,
  leerEstado,
  leerJuego,
  leerNota,
  leerPartida,
  leerTrucos,
  listarCaratulas,
  listarClavesEstados,
  listarCritica,
  listarDiario,
  listarFuera,
  listarListas,
  listarPlan,
  listarTrucos,
  ponerCritica,
  ponerFuera,
  ponerListas,
  ponerPlan,
  quitarJuego,
  listarEstados,
  listarJuegos,
  listarNotas,
  listarPartidas,
  listarSesiones,
  ponerEstado,
  sustituirPartidas,
  type Caratula,
  type EntradaDiario,
  type Estado,
  type EstadoJuego,
  type DatosCritica,
  type FichaJuego,
  type Juego,
  type JuegoFuera,
  type JuegoPlan,
  type ListaJuegos,
  type Nota,
  type Partida,
  RANURAS,
  type Ranura,
  type TrucosJuego,
} from './almacen'
import { zipSync, type Zippable } from 'fflate'
import type { SesionJuego } from './estadisticas'
import { apartarAutos, mismosBytes } from './apartar'
import { ajustesParaCopia, cambiarAjustes, leerAjustes, ponerAjustesDeCopia, volverAjustes, type Ajustes } from './ajustes'
import { MAXIMO_PORQUE } from './critica'
import type { FormaDisco } from './discos'
import { MAXIMO_HORAS, MAXIMO_NOMBRE, MAXIMO_PLATAFORMA } from './fuera'
import { leerListas, queLlegan } from './listas'
import { clavePlan, MAXIMO_HORAS_PLAN } from './plan'
import { ajustarNota, esFinal } from './notaJuego'
import { abrirHoja, topeHoja } from './hoja'
import { registrar } from './registro'
import { SISTEMAS, type Sistema } from './sistemas'

export const FORMATO = 'puchiemulator-partidas'
/**
 * 1: partidas, estados y sesiones. 2: notas de los juegos (v0.14.0). 3: favorito y estado de cada
 * juego (v0.15.0). 4: nueve ranuras y su nombre (v0.19.0). 5: binario con índice al final (v0.60.0).
 * 6: diario de terminados y abandonados con su nota, y «jugando» solo si lo marca el usuario (v0.153.0): en las
 * copias anteriores, «jugando» se lee como «probando». 7: nota de la crítica y horas de cada juego (v0.191.0).
 * 8: todos los datos de la app: juegos de fuera, ajustes, trucos, carátulas y la lista de la biblioteca (v0.192.0).
 * 9: el plan de juegos de cada año (v0.207.0).
 */
export const VERSION_FORMATO = 9
/** Desde esta, el estado «jugando» de una ficha es el que marca el usuario */
const VERSION_DIARIO = 6
/** Las copias en JSON (formato 1 a 4); se siguen leyendo */
const VERSION_JSON = 4

/** Avance de una copia: cuántos estados lleva hechos de cuántos */
export type Avance = (hechos: number, total: number) => void

interface PartidaArchivo {
  id: string
  nombre?: string
  sistema?: Sistema
  datos: string
  rtc?: string
  fecha: number
}

interface EstadoArchivo {
  id: string
  ranura: Ranura
  datos: string
  fecha: number
  captura?: string
  nombre?: string
  /** El disco puesto, en PlayStation con varios (v0.47.0; los archivos anteriores no lo llevan) */
  disco?: string
}

/** Una copia en JSON, formato 1 a 4 (hasta la v0.59.4) */
export interface ArchivoPartidas {
  formato: typeof FORMATO
  version: number
  fecha: number
  app: string
  partidas: PartidaArchivo[]
  estados: EstadoArchivo[]
  /** Tiempo jugado (desde la v0.6.0; los archivos anteriores no lo traen) */
  sesiones?: SesionJuego[]
  /** Notas de los juegos (desde la v0.14.0) */
  notas?: Nota[]
  /** Favorito y estado de cada juego (desde la v0.15.0) */
  fichas?: FichaJuego[]
}

/** Un trozo del fichero binario: desde dónde y cuántos bytes, y si va comprimido con gzip */
interface Trozo {
  o: number
  n: number
  z?: 1
}

/** El índice del formato 5: lo mismo que el JSON de antes, con trozos del fichero en lugar de base64 */
interface IndiceCopia {
  formato: typeof FORMATO
  version: number
  fecha: number
  app: string
  partidas: { id: string; nombre?: string; sistema?: Sistema; datos: Trozo; rtc?: Trozo; fecha: number }[]
  estados: { id: string; ranura: Ranura; datos: Trozo; captura?: Trozo; fecha: number; nombre?: string; disco?: string }[]
  sesiones: SesionJuego[]
  notas: Nota[]
  fichas: FichaJuego[]
  /** Juegos terminados y abandonados, con su nota (desde el formato 6) */
  diario?: EntradaDiario[]
  /** Nota de la crítica y horas (desde el formato 7) */
  critica?: DatosCritica[]
  /** Desde el formato 8, en la copia de toda la app (la de un solo juego no los lleva) */
  fuera?: JuegoFuera[]
  /** Desde el formato 9 */
  plan?: JuegoPlan[]
  /** Listas del usuario (v0.229.0). Sin subir el formato: una versión anterior abre la copia y no las mira */
  listas?: ListaJuegos[]
  trucos?: TrucosJuego[]
  caratulas?: { id: string; origen: Caratula['origen']; fecha: number; de?: string; datos: Trozo }[]
  /** Las fichas de los juegos, sin sus ficheros: al recuperarlas, cada uno queda pendiente de elegir el suyo */
  biblioteca?: JuegoEnCopia[]
  ajustes?: Partial<Ajustes>
  /** Solo en la que va al otro aparato (v0.226.0): lo que se ha quitado en este y sigue sin estar */
  quitados?: Quitado[]
}

/** Principio y final del fichero binario (8 bytes cada uno); antes del final, el tamaño del índice */
const MAGIA = 'PUCHICP5'
const MAGIA_FIN = 'PUCHIFIN'
const COLA = 16
/** Un índice de más de esto no es nuestro: sin datos, ocupa unos cientos de bytes por estado */
const MAXIMO_INDICE = 64 * 1024 * 1024

export function aBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(s)
}

export function deBase64(texto: string): ArrayBuffer {
  const s = atob(texto)
  const bytes = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i)
  return bytes.buffer
}

const hayCompresion = () => typeof CompressionStream === 'function' && typeof DecompressionStream === 'function'

/**
 * Los bytes en un Blob, comprimidos con gzip si sirve de algo. En el iPhone, un Blob guarda sus datos
 * fuera de la memoria del juego, así que la copia y lo que guarda «Deshacer» no se acumulan en ella.
 */
async function aBlob(datos: ArrayBuffer, comprimir = true): Promise<{ blob: Blob; z?: 1 }> {
  const crudo = new Blob([datos])
  if (!comprimir || datos.byteLength < 512 || !hayCompresion()) return { blob: crudo }
  const comprimido = await new Response(crudo.stream().pipeThrough(new CompressionStream('gzip'))).blob()
  return comprimido.size < crudo.size ? { blob: comprimido, z: 1 } : { blob: crudo }
}

async function deBlob(blob: Blob, z?: 1): Promise<ArrayBuffer> {
  if (!z) return blob.arrayBuffer()
  if (!hayCompresion()) throw new ErrorArchivo('Este iPhone no puede abrir la copia: actualiza iOS y vuelve a intentarlo.')
  try {
    return await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  } catch {
    throw new ErrorArchivo('La copia está dañada.')
  }
}

/** Copia en JSON (formato 4), la de hasta la v0.59.4. La app ya no la crea; queda para las pruebas. */
export async function crearArchivo(conEstados: boolean, version: string): Promise<ArchivoPartidas> {
  const [juegos, partidas, estados, sesiones, notas] = await Promise.all([
    listarJuegos(),
    listarPartidas(),
    conEstados ? listarEstados() : Promise.resolve([]),
    listarSesiones(),
    listarNotas(),
  ])
  const porId = new Map(juegos.map((j) => [j.id, j]))
  return {
    formato: FORMATO,
    version: VERSION_JSON,
    fecha: Date.now(),
    app: version,
    partidas: partidas.map((p) => ({
      id: p.id,
      nombre: porId.get(p.id)?.nombre,
      sistema: porId.get(p.id)?.sistema,
      datos: aBase64(p.datos),
      rtc: p.rtc ? aBase64(p.rtc) : undefined,
      fecha: p.fecha,
    })),
    estados: estados.map((e) => ({
      id: e.id,
      ranura: e.ranura,
      datos: aBase64(e.datos),
      fecha: e.fecha,
      captura: e.captura ? aBase64(e.captura) : undefined,
      nombre: e.nombre,
      disco: e.disco,
    })),
    sesiones: sesiones.map(({ id: _id, ...s }) => s),
    notas,
    fichas: juegos.filter((j) => j.favorito || j.estado).map((j) => ({ id: j.id, favorito: j.favorito, estado: j.estado, terminado: j.terminado })),
  }
}

/** Una copia lista para guardar en Archivos */
export interface CopiaPreparada {
  fichero: File
  partidas: number
  estados: number
  /** Juegos de fuera de la app que lleva (v0.192.0) */
  deFuera?: number
  /** Lo que ha tardado en prepararse */
  ms: number
  /** Estados que no han cabido (v0.137.0): solo con un tope */
  fuera?: number
  /** Y de esos, los que no están en ninguna otra copia */
  sinCopiar?: number
  /** Los estados que lleva, para saber cuáles faltan por guardar */
  claves?: string[]
  /** Solo los estados que no cabían en la primera parte */
  siguiente?: boolean
  /** Solo la biblioteca (v0.222.0): un resumen de lo que lleva */
  firma?: string
}

/**
 * Solo lo que tiene que ser igual en el iPhone y en el ordenador (v0.222.0): la lista de juegos, las horas, las notas, el diario, el
 * plan, los de fuera y las carátulas. Ni partidas, que van por su lado con su propio formato, ni ajustes, que son de cada aparato.
 * La firma cambia solo si cambia algo de dentro
 */
export async function prepararBiblioteca(version: string): Promise<{ fichero: File; firma: string } | null> {
  const r = await prepararCopia(false, version, undefined, undefined, undefined, true)
  return r && { fichero: r.fichero, firma: r.firma! }
}

/** La copia de todas las partidas para cada día (v0.137.0): con los estados que quepan, y se deja si `sigue` dice que no */
export interface TopeCopia {
  bytes: number
  sigue?: () => boolean
  /** Desde la 2, solo los estados que no están en ninguna copia: con todos, un fichero grande puede cerrar la app */
  parte?: number
}

/**
 * Lo que lleva una copia de un solo juego (v0.79.0). Por partes (v0.81.9): solo esas ranuras y, con
 * `sinPartida`, sin la partida del juego.
 */
export interface SoloJuego {
  id: string
  ranuras?: readonly Ranura[]
  sinPartida?: boolean
  /** Un estado que no está guardado en la app (v0.125.0): el momento en que está el juego abierto */
  suelto?: Omit<Estado, 'clave'>
}

/**
 * Prepara la copia (formato 5) leyendo los estados de uno en uno. Devuelve null si no hay nada que
 * copiar.
 */
export async function prepararCopia(conEstados: boolean, version: string, alAvanzar?: Avance, solo?: string | SoloJuego, tope?: TopeCopia, soloBiblioteca = false): Promise<CopiaPreparada | null> {
  const soloJuego = typeof solo === 'string' ? { id: solo } : solo
  const t0 = performance.now()
  let [juegos, partidas, claves, sesiones, notas, diario, critica] = await Promise.all([
    listarJuegos(),
    listarPartidas(),
    conEstados ? listarClavesEstados() : Promise.resolve([]),
    listarSesiones(),
    listarNotas(),
    listarDiario(),
    listarCritica(),
  ])
  // Un solo juego (v0.79.0, «Enviar los estados de este juego» en su menú)
  if (soloJuego) {
    const { id, ranuras, sinPartida } = soloJuego
    juegos = juegos.filter((j) => j.id === id)
    partidas = sinPartida ? [] : partidas.filter((p) => p.id === id)
    claves = claves.filter((c) => c.id === id && (!ranuras || ranuras.includes(c.ranura)))
    sesiones = sesiones.filter((x) => x.juegoId === id)
    notas = notas.filter((n) => n.id === id)
    diario = diario.filter((e) => e.id === id)
    critica = critica.filter((c) => c.id === id)
  }
  if (soloBiblioteca) partidas = []
  const copiados = tope ? estadosCopiados() : new Set<string>()
  const yaCopiado = (c: { id: string; ranura: Ranura }) => copiados.has(claveEstado(c.id, c.ranura))
  if (tope?.parte && tope.parte > 1) {
    partidas = []
    claves = claves.filter((c) => !yaCopiado(c))
  }
  // Los demás datos de la app (v0.192.0): en la copia entera y en su primera parte
  const todo = !soloJuego && !(tope?.parte && tope.parte > 1)
  const [fuera_, trucos, caratulas, plan, listas] = todo ? await Promise.all([listarFuera(), listarTrucos(), listarCaratulas(), listarPlan(), listarListas()]) : [[], [], [], [], []]
  const hayDatos = todo && (juegos.length > 0 || fuera_.length > 0 || plan.length > 0 || listas.length > 0 || sesiones.length > 0 || diario.length > 0 || notas.length > 0)
  if (!partidas.length && !claves.length && !soloJuego?.suelto && !hayDatos) return null
  const porId = new Map(juegos.map((j) => [j.id, j]))
  // Si no caben todos, primero los que no están en ninguna copia: el punto donde se dejó cada juego, después el guardado
  // rápido, y antes los jugados hace menos. Los que se queden fuera van en la siguiente
  if (tope) {
    const turno = (r: Ranura) => (r === 'auto' ? 0 : r === 'rapida' ? 1 : 2)
    claves = [...claves].sort((a, b) => Number(yaCopiado(a)) - Number(yaCopiado(b)) || turno(a.ranura) - turno(b.ranura) || (porId.get(b.id)?.ultimaVez ?? 0) - (porId.get(a.id)?.ultimaVez ?? 0))
  }
  let fuera = 0
  let sinCopiar = 0
  let fallidos = 0
  const puestas: string[] = []
  const partes: BlobPart[] = [MAGIA]
  let pos = MAGIA.length
  const anadir = async (datos: ArrayBuffer, comprimir = true): Promise<Trozo> => {
    const { blob, z } = await aBlob(datos, comprimir)
    const t: Trozo = z ? { o: pos, n: blob.size, z } : { o: pos, n: blob.size }
    partes.push(blob)
    pos += blob.size
    return t
  }
  const indice: IndiceCopia = {
    formato: FORMATO,
    version: VERSION_FORMATO,
    fecha: Date.now(),
    app: version,
    partidas: [],
    estados: [],
    sesiones: sesiones.map(({ id: _id, ...s }) => s),
    notas,
    fichas: juegos.filter((j) => j.favorito || j.estado).map((j) => ({ id: j.id, favorito: j.favorito, estado: j.estado, terminado: j.terminado, fichaCambiada: j.fichaCambiada })),
    diario,
    critica,
    ...(todo ? { fuera: fuera_, plan, listas, trucos, caratulas: [], biblioteca: juegos.map(paraCopia), ...(soloBiblioteca ? { quitados: quitadosAqui().filter((q) => !(q.tipo === 'juego' ? juegos : fuera_).some((j) => j.id === q.id)) } : { ajustes: ajustesParaCopia() }) } : {}),
  }
  // Ya van comprimidas (JPEG)
  for (const c of caratulas) indice.caratulas!.push({ id: c.id, origen: c.origen, fecha: c.fecha, de: c.de, datos: await anadir(c.datos, false) })
  for (const p of partidas) {
    indice.partidas.push({
      id: p.id,
      nombre: porId.get(p.id)?.nombre,
      sistema: porId.get(p.id)?.sistema,
      datos: await anadir(p.datos),
      rtc: p.rtc ? await anadir(p.rtc) : undefined,
      fecha: p.fecha,
    })
  }
  const anadirEstado = async (e: Omit<Estado, 'clave'>) => {
    indice.estados.push({
      id: e.id,
      ranura: e.ranura,
      datos: await anadir(e.datos),
      // La captura ya va comprimida (PNG o JPEG)
      captura: e.captura ? await anadir(e.captura, false) : undefined,
      fecha: e.fecha,
      nombre: e.nombre,
      disco: e.disco,
    })
  }
  alAvanzar?.(0, claves.length)
  for (const [i, c] of claves.entries()) {
    // De uno en uno: el estado se suelta en cuanto pasa al Blob
    if (tope?.sigue && !tope.sigue()) return null
    // Lleno: comprimir los demás para dejarlos fuera es calor para nada
    const lleno = !!tope && fallidos > 0 && (fallidos >= 3 || tope.bytes - pos < tope.bytes / 10)
    const e = lleno ? undefined : await leerEstado(c.id, c.ranura)
    let cabe = !lleno
    if (e) {
      const [cuantas, donde] = [partes.length, pos]
      await anadirEstado(e)
      // Uno que no cabe ni solo va igualmente: si no, no iría nunca
      if (tope && pos > tope.bytes && (indice.estados.length > 1 || partidas.length)) {
        partes.length = cuantas
        pos = donde
        indice.estados.pop()
        fallidos++
        cabe = false
      } else puestas.push(claveEstado(c.id, c.ranura))
    }
    if (!cabe) {
      fuera++
      if (!yaCopiado(c)) sinCopiar++
    }
    alAvanzar?.(i + 1, claves.length)
  }
  if (soloJuego?.suelto) await anadirEstado(soloJuego.suelto)
  const json = new TextEncoder().encode(JSON.stringify(indice))
  // Sin la fecha ni la versión, que cambian siempre, ni el sitio de cada carátula
  const firma = soloBiblioteca ? await sha1Hex(new TextEncoder().encode(JSON.stringify({ ...indice, fecha: 0, app: '', caratulas: indice.caratulas?.map((c) => [c.id, c.fecha]).sort() }))) : undefined
  const cola = new Uint8Array(COLA)
  new DataView(cola.buffer).setUint32(0, json.length, true)
  cola.set(new TextEncoder().encode(MAGIA_FIN), 8)
  partes.push(json, cola)
  const fichero = new File(partes, nombreArchivo(new Date(), !conEstados ? ', sin estados' : tope?.parte && tope.parte > 1 ? `, parte ${tope.parte}` : ''), { type: 'application/octet-stream' })
  return { fichero, partidas: indice.partidas.length, estados: indice.estados.length, ...(fuera_.length ? { deFuera: fuera_.length } : {}), ms: Math.round(performance.now() - t0), ...(tope ? { fuera, sinCopiar, siguiente: (tope.parte ?? 1) > 1 } : {}), ...(soloJuego || !conEstados ? {} : { claves: puestas }), ...(firma ? { firma } : {}) }
}

const sha1Hex = async (b: Uint8Array<ArrayBuffer>) => [...new Uint8Array(await crypto.subtle.digest('SHA-1', b))].map((x) => x.toString(16).padStart(2, '0')).join('')

export class ErrorArchivo extends Error {}

const ESTADOS_JUEGO: EstadoJuego[] = ['pendiente', 'probando', 'jugando', 'terminado', 'abandonado']
const idValido = (id: unknown): id is string => typeof id === 'string' && /^[0-9a-f]{40}$/.test(id)
const danada = () => new ErrorArchivo('La copia está dañada.')

/** Lo que trae una copia además de partidas y estados */
interface Resto {
  sesiones: SesionJuego[]
  notas: Nota[]
  fichas: FichaJuego[]
  diario: EntradaDiario[]
  critica: DatosCritica[]
  /** Cuándo se hizo la copia: lo terminado después no se toca */
  creada?: number
  fuera: JuegoFuera[]
  plan: JuegoPlan[]
  listas: ListaJuegos[]
  trucos: TrucosJuego[]
}

/** Lo que solo trae la copia completa y se recupera si se pide (v0.192.0) */
interface DeLaApp {
  biblioteca: Juego[]
  ajustes?: Partial<Ajustes>
  caratulas: { id: string; leer: () => Promise<Caratula> }[]
}

/** La ficha de un juego en el índice: las hojas de un disco que está en iCloud (.cue, .m3u y .sbi) van en base64 */
type JuegoEnCopia = Omit<Juego, 'enNube'> & { enNube?: Omit<NonNullable<Juego['enNube']>, 'forma'> & { forma?: Omit<FormaDisco, 'textos'> & { textos: { nombre: string; datos: string }[] } } }

function paraCopia(j: Juego): JuegoEnCopia {
  const forma = j.enNube?.forma
  return forma ? { ...j, enNube: { ...j.enNube!, forma: { ...forma, textos: forma.textos.map((t) => ({ nombre: t.nombre, datos: aBase64(t.datos) })) } } } : (j as JuegoEnCopia)
}

function deCopia(j: JuegoEnCopia): Juego {
  if (!j.enNube?.forma) return j as Juego
  const { forma, huella, ...enNube } = j.enNube
  // Unas hojas que no se leen estropearían el disco: sin ellas, se hacen otra vez al elegir su fichero
  if (!Array.isArray(forma.textos) || !Array.isArray(forma.datos) || !forma.disco || forma.textos.some((t) => typeof t?.nombre !== 'string' || typeof t.datos !== 'string')) return { ...j, enNube }
  return { ...j, enNube: { ...enNube, ...(huella ? { huella } : {}), forma: { ...forma, textos: forma.textos.map((t) => ({ nombre: t.nombre, datos: deBase64(t.datos) })) } } }
}

const texto = (v: unknown, maximo: number) => (typeof v === 'string' ? v.slice(0, maximo) : '')

function leerFuera(v: unknown): JuegoFuera[] {
  return (Array.isArray(v) ? (v as JuegoFuera[]) : []).map((j) => {
    if (!idValido(j?.id) || typeof j.nombre !== 'string' || !['pendiente', 'jugando', 'terminado', 'abandonado'].includes(j.estado)) throw danada()
    const plataforma = texto(j.plataforma, MAXIMO_PLATAFORMA)
    const vale = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0
    return {
      id: j.id,
      nombre: j.nombre.slice(0, MAXIMO_NOMBRE),
      ...(plataforma ? { plataforma } : {}),
      estado: j.estado,
      ...(vale(j.fecha) ? { fecha: j.fecha, ...(j.precision === 'mes' || j.precision === 'ano' ? { precision: j.precision } : {}) } : {}),
      ...(typeof j.nota === 'number' && Number.isFinite(j.nota) ? { nota: ajustarNota(j.nota) } : {}),
      ...(vale(j.horas) ? { horas: Math.min(j.horas, MAXIMO_HORAS) } : {}),
      ...(j.antesDelMes && /^\d{4}-\d{2}$/.test(j.antesDelMes.mes) && (j.antesDelMes.horas === 0 || vale(j.antesDelMes.horas)) ? { antesDelMes: { mes: j.antesDelMes.mes, horas: Math.min(j.antesDelMes.horas, MAXIMO_HORAS) } } : {}),
      ...(j.tambienEnApp === true ? { tambienEnApp: true as const } : {}),
      anadido: Number(j.anadido) || 0,
      cambiado: Number(j.cambiado) || 0,
    }
  })
}

function leerPlan(v: unknown): JuegoPlan[] {
  return (Array.isArray(v) ? (v as JuegoPlan[]) : []).map((p) => {
    if (!idValido(p?.id) || typeof p.nombre !== 'string' || !Number.isInteger(p.ano) || p.ano < 2000 || p.ano > 2200) throw danada()
    const vale = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0
    const plataforma = texto(p.plataforma, MAXIMO_PLATAFORMA)
    return {
      clave: clavePlan(p.ano, p.id),
      ano: p.ano,
      id: p.id,
      nombre: p.nombre.slice(0, MAXIMO_NOMBRE),
      ...(p.sistema && p.sistema in SISTEMAS ? { sistema: p.sistema } : {}),
      ...(plataforma ? { plataforma } : {}),
      ...(Number.isInteger(p.mes) && p.mes! >= 1 && p.mes! <= 12 ? { mes: p.mes } : {}),
      ...(vale(p.horas) ? { horas: Math.min(p.horas, MAXIMO_HORAS_PLAN) } : {}),
      orden: Number(p.orden) || 0,
      ...(p.otraVez === true ? { otraVez: true as const } : {}),
      ...(p.suelto === true ? { suelto: true as const } : {}),
      ...(p.llevaba === 0 || vale(p.llevaba) ? { llevaba: Math.min(p.llevaba, MAXIMO_HORAS) } : {}),
      ...(vale(p.horasFuera) ? { horasFuera: Math.min(p.horasFuera, MAXIMO_HORAS) } : {}),
      ...(p.hasta === 0 || vale(p.hasta) ? { hasta: Math.min(p.hasta, MAXIMO_HORAS) } : {}),
      ...(vale(p.hecho) ? { hecho: p.hecho } : {}),
      anadido: Number(p.anadido) || 0,
      ...(vale(p.entra) ? { entra: p.entra } : {}),
      cambiado: Number(p.cambiado) || 0,
    }
  })
}

function leerListaTrucos(v: unknown): TrucosJuego[] {
  return (Array.isArray(v) ? (v as TrucosJuego[]) : []).filter((t) => idValido(t?.id) && Array.isArray(t.trucos) && t.trucos.every((x) => typeof x?.nombre === 'string' && typeof x.codigo === 'string'))
}

/** La ficha de un juego que no está en este iPhone: queda en iCloud, pendiente de elegir su fichero */
export function sinSuFichero(j: Juego, ahora = Date.now()): Juego {
  const { disco, texturas, traduccion, ...resto } = j
  const discos = disco?.discos ?? 1
  return { ...resto, enNube: j.enNube ?? { fecha: ahora, ...(discos > 1 ? { discos } : {}), ...(texturas ? { pack: texturas.nombre } : {}), ...(traduccion ? { traduccion: traduccion.nombre } : {}) } }
}

/** Lo común a los dos formatos: sesiones, notas, fichas y diario, comprobados */
function leerResto(a: { version?: number; fecha?: unknown; sesiones?: unknown; notas?: unknown; fichas?: unknown; diario?: unknown; critica?: unknown; fuera?: unknown; plan?: unknown; listas?: unknown; trucos?: unknown }): Resto {
  // En las copias de antes del diario, un juego estaba en «jugando» con solo abrirlo: ahora eso es «probando»
  const deAntes = (a.version ?? 0) < VERSION_DIARIO
  const sesiones: SesionJuego[] = []
  for (const x of (a.sesiones as SesionJuego[] | undefined) ?? []) {
    if (!idValido(x?.juegoId) || !Number.isFinite(x.inicio) || !Number.isFinite(x.fin) || !Number.isFinite(x.ms) || x.ms < 0 || !(x.sistema in SISTEMAS)) throw danada()
    sesiones.push({ juegoId: x.juegoId, nombre: String(x.nombre ?? ''), sistema: x.sistema, inicio: x.inicio, fin: x.fin, ms: x.ms, ...(x.deFuera ? { deFuera: true } : {}) })
  }
  const notas: Nota[] = []
  for (const n of (a.notas as Nota[] | undefined) ?? []) {
    if (!idValido(n?.id) || typeof n.texto !== 'string') throw danada()
    notas.push({ id: n.id, texto: n.texto, fecha: Number(n.fecha) || Date.now() })
  }
  const fichas: FichaJuego[] = []
  for (const f of Array.isArray(a.fichas) ? (a.fichas as FichaJuego[]) : []) {
    if (!idValido(f?.id) || (f.estado !== undefined && !ESTADOS_JUEGO.includes(f.estado))) throw danada()
    const estado = deAntes && f.estado === 'jugando' ? 'probando' : f.estado
    fichas.push({ id: f.id, favorito: f.favorito === true ? true : undefined, estado, terminado: Number.isFinite(f.terminado) ? f.terminado : undefined, ...(Number.isFinite(f.fichaCambiada) ? { fichaCambiada: f.fichaCambiada } : {}) })
  }
  const diario: EntradaDiario[] = []
  for (const e of Array.isArray(a.diario) ? (a.diario as EntradaDiario[]) : []) {
    if (!idValido(e?.id) || !esFinal(e.estado) || !(e.sistema in SISTEMAS) || !Number.isFinite(e.fecha)) throw danada()
    const nota = typeof e.nota === 'number' && Number.isFinite(e.nota) ? ajustarNota(e.nota) : undefined
    diario.push({ id: e.id, nombre: String(e.nombre ?? '').slice(0, 200), sistema: e.sistema, estado: e.estado, fecha: e.fecha, ...(nota === undefined ? {} : { nota }), ...(Number.isFinite(e.cambiado) ? { cambiado: e.cambiado } : {}) })
  }
  const numero = (n: unknown, maximo: number) => (typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= maximo ? n : undefined)
  const critica: DatosCritica[] = []
  for (const c of Array.isArray(a.critica) ? (a.critica as DatosCritica[]) : []) {
    if (!idValido(c?.id)) throw danada()
    const [nota, historia, completo] = [numero(c.nota, 100), numero(c.historia, 5000), numero(c.completo, 5000)]
    const [impacto, tactil] = [numero(c.impacto, 5), numero(c.tactil, 5)]
    critica.push({ id: c.id, fecha: Number(c.fecha) || Date.now(), ...(nota === undefined ? {} : { nota, ...(c.estimada ? { estimada: true as const } : {}) }), ...(historia === undefined ? {} : { historia }), ...(completo === undefined ? {} : { completo }), ...(impacto ? { impacto, ...(typeof c.porque === 'string' ? { porque: c.porque.slice(0, MAXIMO_PORQUE) } : {}) } : {}), ...(tactil ? { tactil, ...(typeof c.tactilPorque === 'string' ? { tactilPorque: c.tactilPorque.slice(0, MAXIMO_PORQUE) } : {}) } : {}), ...(c.soloTactil === true ? { soloTactil: true as const } : {}) })
  }
  return { sesiones, notas, fichas, diario, critica, fuera: leerFuera(a.fuera), plan: leerPlan(a.plan), listas: leerListas(a.listas, idValido), trucos: leerListaTrucos(a.trucos), creada: Number.isFinite(a.fecha) ? (a.fecha as number) : undefined }
}

const nombreEstado = (v: unknown) => (typeof v === 'string' && v.trim() ? v.slice(0, 60) : undefined)
const discoEstado = (v: unknown) => (typeof v === 'string' && /^[\w.-]{1,80}$/.test(v) ? v : undefined)

/** Comprueba la cabecera común a los dos formatos */
function comprobarCabecera(a: Partial<ArchivoPartidas> | Partial<IndiceCopia> | null, maximo: number): void {
  const lista = (v: unknown) => v === undefined || Array.isArray(v)
  if (a?.formato !== FORMATO || !Array.isArray(a.partidas) || !lista(a.notas) || !lista(a.estados) || !lista(a.sesiones)) throw new ErrorArchivo('El archivo no es una copia de partidas de PuchiEmulator.')
  if ((a.version ?? 0) > maximo) throw new ErrorArchivo('La copia es de una versión más nueva de la app. Actualiza la app y vuelve a intentarlo.')
}

/** Comprueba y convierte una copia en JSON (formato 1 a 4). Lanza ErrorArchivo con un mensaje para el usuario. */
export function leerArchivo(texto: string): { partidas: Partida[]; estados: Estado[] } & Resto {
  let datos: unknown
  try {
    datos = JSON.parse(texto)
  } catch {
    throw new ErrorArchivo('El archivo no es una copia de partidas.')
  }
  const a = datos as Partial<ArchivoPartidas>
  comprobarCabecera(a, VERSION_JSON)
  const partidas: Partida[] = []
  for (const p of a.partidas!) {
    if (!idValido(p?.id) || typeof p.datos !== 'string') throw danada()
    partidas.push({ id: p.id, datos: deBase64(p.datos), rtc: p.rtc ? deBase64(p.rtc) : undefined, fecha: Number(p.fecha) || Date.now() })
  }
  const estados: Estado[] = []
  for (const e of a.estados ?? []) {
    if (!idValido(e?.id) || typeof e.datos !== 'string' || !RANURAS.includes(e.ranura)) throw danada()
    estados.push({
      clave: `${e.id}:${e.ranura}`,
      id: e.id,
      ranura: e.ranura,
      datos: deBase64(e.datos),
      fecha: Number(e.fecha) || Date.now(),
      captura: e.captura ? deBase64(e.captura) : undefined,
      nombre: nombreEstado(e.nombre),
      disco: discoEstado(e.disco),
    })
  }
  return { partidas, estados, ...leerResto(a) }
}

/** Un estado de la copia, que se lee del fichero cuando toca guardarlo */
interface EstadoEntrante {
  id: string
  ranura: Ranura
  fecha: number
  nombre?: string
  disco?: string
  leer: () => Promise<{ datos: ArrayBuffer; captura?: ArrayBuffer }>
}

/** Lo que había antes en una ranura que la copia sustituye, para «Deshacer», fuera de la memoria del juego */
interface EstadoPrevio {
  base: Omit<Estado, 'datos' | 'captura'>
  datos: { blob: Blob; z?: 1 }
  captura?: Blob
}

const mismoEstado = (a: Estado, b: Estado) =>
  a.fecha === b.fecha && a.nombre === b.nombre && a.disco === b.disco && mismosBytes(a.datos, b.datos) && mismosBytes(a.captura, b.captura)

export interface Recuperada {
  partidas: number
  estados: number
  sesiones: number
  notas: number
  /** Juegos de fuera de la app que trae, y fichas de juegos que no estaban (v0.192.0) */
  fuera: number
  juegos: number
  listas: number
  deshacerEstadosYNotas: () => Promise<void>
}

/** Todos los pasos aunque falle alguno, para dejar atrás lo menos posible; al final dice el primer fallo */
async function todosLosPasos(pasos: (() => unknown)[]): Promise<void> {
  let fallo: { e: unknown } | undefined
  for (const p of pasos) {
    try {
      await p()
    } catch (e) {
      fallo ??= { e }
    }
  }
  if (fallo) throw fallo.e
}

/** Lo que van dejando los ficheros de una misma recuperación (v0.195.0): lo que ha puesto uno lo puede cambiar el siguiente, más nuevo */
interface Vuelta {
  juegos: Set<string>
  caratulas: Set<string>
  fichas: Set<string>
  /** Los que han cambiado de partida */
  partidas: Set<string>
  /** Los que traen en la copia el punto donde se dejó (v0.220.0) */
  autos: Set<string>
}
const nuevaVuelta = (): Vuelta => ({ juegos: new Set(), caratulas: new Set(), fichas: new Set(), partidas: new Set(), autos: new Set() })

/** El punto donde se dejó y la partida se guardan a la vez al salir, con unos segundos de diferencia como mucho */
const MS_A_LA_VEZ = 60_000

/**
 * «Donde lo dejaste» no puede ser de otra partida que la que se acaba de recuperar (v0.195.0): si es de antes que ella, o si la copia ha
 * cambiado la partida sin traer su punto (v0.220.0), pasa a una ranura libre. Sin sitio se queda, que no se borra nada. Devuelve cómo
 * deshacerlo
 */
async function apartarAutoViejo(vuelta: Vuelta): Promise<() => Promise<void>> {
  const r = await apartarAutos(vuelta.partidas, 'Antes de recuperar la copia', async (id, fecha) => {
    const partida = await leerPartida(id)
    return !!partida && (!vuelta.autos.has(id) || fecha + MS_A_LA_VEZ < partida.fecha)
  })
  if (r.apartados || r.sinSitio.length) registrar('info', 'Punto donde se dejó de otra partida que la recuperada', { apartados: r.apartados, sinSitio: r.sinSitio.length })
  return r.deshacer
}

/**
 * Recupera lo que trae la copia: sustituye la partida y los estados de los juegos que vienen en ella.
 * Los estados se guardan de uno en uno; los que ya están igual no se tocan.
 */
async function aplicar(
  partidas: Partida[],
  estados: EstadoEntrante[],
  resto: Resto,
  alAvanzar?: Avance,
  deLaApp?: DeLaApp,
  vuelta: Vuelta = nuevaVuelta(),
  deOtroAparato = false,
): Promise<Recuperada> {
  const { sesiones, fichas: fichasQueVienen, diario: diarioQueViene, critica, creada, fuera, plan, listas, trucos } = resto
  // Un apunte cambiado después de hacer la copia se queda (v0.192.0)
  const notas = (await Promise.all(resto.notas.map(async (n) => ((await leerNota(n.id))?.fecha ?? 0) <= n.fecha && n))).filter((n): n is Nota => !!n)
  // Lo que la copia va a sustituir, para «Deshacer» (v0.30.0): los estados (con su nombre) y las notas
  const notasPrevias = await Promise.all(notas.map((n) => leerNota(n.id)))
  const previos: EstadoPrevio[] = []
  const nuevos: (readonly [string, Ranura])[] = []
  const deshacerEstados = async () => {
    for (const [id, ranura] of nuevos) await borrarEstado(id, ranura)
    for (const p of previos) {
      const datos = await deBlob(p.datos.blob, p.datos.z)
      await ponerEstado({ ...p.base, datos, captura: p.captura ? await p.captura.arrayBuffer() : undefined })
    }
  }
  // Si algo falla a medias (un estado dañado al final de la copia, el iPhone sin espacio), todo queda
  // como estaba: las partidas de esos juegos (pesan poco) y los estados ya puestos
  const partidasPrevias = await Promise.all(partidas.map((p) => leerPartida(p.id)))
  const dejarComoEstaba = async () => {
    try {
      await deshacerEstados()
      for (const [i, p] of partidas.entries()) {
        const antes = partidasPrevias[i]
        if (antes) await guardarPartida(antes)
        else await borrarSoloPartida(p.id)
      }
    } catch (e) {
      registrar('error', 'No se pudo dejar como estaba tras fallar la copia', (e as Error).message)
    }
  }
  try {
    await importarProgreso(partidas, [])
    alAvanzar?.(0, estados.length)
    for (const [i, e] of estados.entries()) {
      const { datos, captura } = await e.leer()
      const estado: Estado = { clave: `${e.id}:${e.ranura}`, id: e.id, ranura: e.ranura, datos, fecha: e.fecha, captura, nombre: e.nombre, disco: e.disco }
      const antes = await leerEstado(e.id, e.ranura)
      if (!antes || !mismoEstado(antes, estado)) {
        if (antes) {
          const { datos: d, captura: c, ...base } = antes
          previos.push({ base, datos: await aBlob(d), captura: c ? new Blob([c]) : undefined })
        } else nuevos.push([e.id, e.ranura] as const)
        await ponerEstado(estado)
      }
      if (e.ranura === 'auto') vuelta.autos.add(e.id)
      alAvanzar?.(i + 1, estados.length)
    }
  } catch (e) {
    await dejarComoEstaba()
    throw e
  }
  /*
   * La lista de la biblioteca y los ajustes, si se piden (v0.192.0). Van antes que las fichas, para que cada juego recupere su
   * estado. Los que ya están no se tocan
   */
  const juegosPuestos: string[] = []
  const caratulasPuestas: Caratula[] = []
  const trucosPrevios: { id: string; antes?: TrucosJuego }[] = []
  let ajustesAntes: Ajustes | undefined
  // De los juegos de fuera, del plan y de los trucos manda lo más nuevo: una copia antigua no pisa lo cambiado después
  const fueraPrevio = new Map((fuera.length ? await listarFuera() : []).map((j) => [j.id, j]))
  const fueraNuevo = fuera.filter((j) => j.cambiado > (fueraPrevio.get(j.id)?.cambiado ?? -1))
  const planPrevio = new Map((plan.length ? await listarPlan() : []).map((p) => [p.clave, p]))
  const planNuevo = plan.filter((p) => p.cambiado > (planPrevio.get(p.clave)?.cambiado ?? -1))
  // De las listas, lo último de cada juego: la copia suma, y no quita lo puesto después
  let listasPrevias = new Map<string, ListaJuegos>()
  let listasNuevas: ListaJuegos[] = []
  const deshacerDatos = () =>
    todosLosPasos([
      () => ajustesAntes && volverAjustes(ajustesAntes),
      ...caratulasPuestas.map((c) => () => borrarCaratulaSiEs(c.id, c.fecha)),
      () => ponerFuera(fueraNuevo.flatMap((j) => fueraPrevio.get(j.id) ?? []), fueraNuevo.filter((j) => !fueraPrevio.has(j.id)).map((j) => j.id)),
      () => ponerPlan(planNuevo.flatMap((p) => planPrevio.get(p.clave) ?? []), planNuevo.filter((p) => !planPrevio.has(p.clave)).map((p) => p.clave)),
      () => ponerListas(listasNuevas.flatMap((l) => listasPrevias.get(l.id) ?? []), listasNuevas.filter((l) => !listasPrevias.has(l.id)).map((l) => l.id)),
      ...trucosPrevios.map((t) => () => (t.antes ? guardarTrucos(t.antes) : borrarTrucos(t.id))),
      ...juegosPuestos.map((id) => () => quitarJuego(id)),
    ])
  try {
    for (const j of deLaApp?.biblioteca ?? []) {
      if (!vuelta.juegos.has(j.id) && (await leerJuego(j.id))) continue
      await guardarJuego(sinSuFichero(j))
      juegosPuestos.push(j.id)
      vuelta.juegos.add(j.id)
    }
    if (deLaApp?.ajustes) ajustesAntes = ponerAjustesDeCopia(deLaApp.ajustes)
    // Una carátula solo se pone donde no hay
    for (const c of deLaApp?.caratulas ?? []) {
      const suya = await c.leer()
      if (vuelta.caratulas.has(c.id)) await guardarCaratula(suya)
      else if (!(await guardarCaratulaSiFalta(suya))) continue
      caratulasPuestas.push(suya)
      vuelta.caratulas.add(c.id)
    }
    await ponerFuera(fueraNuevo)
    await ponerPlan(planNuevo)
    if (listas.length) {
      // Leídas ahora: con muchas carátulas, lo de antes puede llevar segundos, y el usuario haber cambiado una
      listasPrevias = new Map((await listarListas()).map((l) => [l.id, l]))
      listasNuevas = queLlegan([...listasPrevias.values()], listas, deOtroAparato)
      await ponerListas(listasNuevas)
    }
    for (const t of trucos) {
      const antes = await leerTrucos(t.id)
      if (antes && antes.fecha >= (Number(t.fecha) || 0)) continue
      trucosPrevios.push({ id: t.id, antes })
      await guardarTrucos(t)
    }
  } catch (e) {
    await sinApuntar(deshacerDatos).catch((e2: Error) => registrar('error', 'No se pudo dejar como estaba tras fallar la copia', e2.message))
    await dejarComoEstaba()
    throw e
  }
  /*
   * Lo terminado o abandonado después de hacer la copia se queda, con su nota (v0.181.0). Y una entrada sin su ficha, de un juego
   * que entonces no estaba en la biblioteca, no vuelve si ahora está y se está jugando: saldría a la vez como terminado. Si
   * está sin más, vuelve con su estado
   */
  /*
   * El favorito, el estado y el diario de un juego van juntos: o los de la copia o los de aquí, según cuál se cambió después
   * (v0.192.0). Si no se sabe (de antes de esta versión), se queda lo que el usuario tenga puesto aquí
   */
  const vienen = new Map(fichasQueVienen.map((f) => [f.id, f.fichaCambiada]))
  for (const e of diarioQueViene) if ((e.cambiado ?? 0) > (vienen.get(e.id) ?? 0) || !vienen.has(e.id)) vienen.set(e.id, e.cambiado)
  const deLaCopia = new Set<string>()
  for (const [id, copia] of vienen) {
    const [j, e] = await Promise.all([leerJuego(id), leerDiario(id)])
    const aqui = Math.max(j?.fichaCambiada ?? 0, e?.cambiado ?? 0)
    const puesto = !!e || !!j?.favorito || j?.estado === 'jugando' || esFinal(j?.estado)
    if (juegosPuestos.includes(id) || (copia ? copia >= aqui : !aqui && (!puesto || vuelta.fichas.has(id)))) deLaCopia.add(id)
  }
  for (const id of deLaCopia) vuelta.fichas.add(id)
  const fichas = fichasQueVienen.filter((f) => deLaCopia.has(f.id))
  const entrantes = diarioQueViene.filter((e) => deLaCopia.has(e.id))
  const conFicha = new Set(fichas.map((f) => f.id))
  const diario = (
    await Promise.all(
      entrantes.map(async (e) => {
        const [suya, j] = await Promise.all([leerDiario(e.id), leerJuego(e.id)])
        if (creada !== undefined && suya && suya.fecha > creada) return []
        if (j && !conFicha.has(e.id) && !esFinal(j.estado)) {
          if (j.estado === 'jugando') return []
          fichas.push({ id: e.id, favorito: j.favorito, estado: e.estado, terminado: e.estado === 'terminado' ? e.fecha : undefined })
        }
        return [e]
      }),
    )
  ).flat()
  // El estado de cada juego y el diario van juntos (v0.153.0): lo que había de los dos, para «Deshacer»
  const tocados = [...new Set([...fichas.map((f) => f.id), ...diario.map((e) => e.id)])]
  const diarioPrevio = await Promise.all(tocados.map((id) => leerDiario(id)))
  const fichasPrevias: FichaJuego[] = (await Promise.all(fichas.map((f) => leerJuego(f.id)))).flatMap((j) => (j && !juegosPuestos.includes(j.id) ? [{ id: j.id, favorito: j.favorito, estado: j.estado, terminado: j.terminado, fichaCambiada: j.fichaCambiada }] : []))
  const criticaPrevia = critica.length ? (await listarCritica()).filter((c) => critica.some((x) => x.id === c.id)) : []
  const deshacerEstadosYNotas = () =>
    todosLosPasos([
      () => borrarSesiones(nuevas),
      () => ponerCritica(criticaPrevia, critica.map((c) => c.id)),
      deshacerEstados,
      () => importarNotas(notasPrevias.filter((n): n is Nota => !!n)),
      ...notas.flatMap((n, i) => (notasPrevias[i] ? [] : [() => guardarNota(n.id, '')])),
      () => aplicarFichas(fichasPrevias),
      () => importarDiario(diarioPrevio.filter((e): e is EntradaDiario => !!e)),
      ...tocados.flatMap((id, i) => (diarioPrevio[i] ? [] : [() => borrarDiario(id)])),
      deshacerDatos,
    ])
  let nuevas: number[] = []
  try {
    await importarNotas(notas)
    await importarDiario(diario)
    // Lo más nuevo manda: una copia antigua no pisa lo pegado después (v0.191.0)
    const suya = new Map(criticaPrevia.map((c) => [c.id, c.fecha]))
    await ponerCritica(critica.filter((c) => c.fecha >= (suya.get(c.id) ?? 0)))
    // Favorito y estado, en los juegos que ya están en la biblioteca; el diario queda de acuerdo con el estado
    await aplicarFichas(fichas, creada)
    nuevas = await importarSesiones(deOtroAparato ? sesiones.map((s) => ({ ...s, deFuera: true })) : sesiones)
  } catch (e) {
    await sinApuntar(deshacerEstadosYNotas).catch((e2: Error) => registrar('error', 'No se pudo dejar como estaba tras fallar la copia', e2.message))
    await dejarComoEstaba()
    throw e
  }
  for (const [i, p] of partidas.entries()) if (!mismosBytes(partidasPrevias[i]?.datos, p.datos)) vuelta.partidas.add(p.id)
  // «Deshacer» se queda con estas funciones: que no guarde también las partidas en la memoria, una vez por fichero (v0.195.0)
  const cuantas = partidas.length
  partidas.length = 0
  partidasPrevias.length = 0
  return { partidas: cuantas, estados: estados.length, sesiones: nuevas.length, notas: notas.length, fuera: fuera.length, juegos: juegosPuestos.length, listas: listasNuevas.length, deshacerEstadosYNotas: () => soloAqui(deshacerEstadosYNotas) }
}

/** Importa una copia en JSON (formato 1 a 4). */
export async function importarArchivo(texto: string, alAvanzar?: Avance, vuelta?: Vuelta): Promise<Recuperada> {
  const { partidas, estados, ...resto } = leerArchivo(texto)
  const entrantes: EstadoEntrante[] = estados.map(({ datos, captura, ...e }) => ({ ...e, leer: async () => ({ datos, captura }) }))
  return aplicar(partidas, entrantes, resto, alAvanzar, undefined, vuelta)
}

const texto8 = (b: ArrayBuffer) => String.fromCharCode(...new Uint8Array(b))

/** Lee y comprueba el índice de una copia binaria (formato 5). */
async function leerIndice(f: Blob): Promise<{ indice: IndiceCopia; finDatos: number }> {
  if (f.size < MAGIA.length + COLA + 2) throw danada()
  const cola = await f.slice(f.size - COLA).arrayBuffer()
  if (texto8(cola.slice(8)) !== MAGIA_FIN) throw danada()
  const largo = new DataView(cola).getUint32(0, true)
  const finDatos = f.size - COLA - largo
  if (largo < 2 || largo > MAXIMO_INDICE || finDatos < MAGIA.length) throw danada()
  let indice: IndiceCopia
  try {
    indice = JSON.parse(new TextDecoder().decode(await f.slice(finDatos, f.size - COLA).arrayBuffer())) as IndiceCopia
  } catch {
    throw danada()
  }
  comprobarCabecera(indice, VERSION_FORMATO)
  return { indice, finDatos }
}

/**
 * Recupera una copia elegida en Archivos: la binaria (formato 5) de trozo en trozo y la de antes, en
 * JSON, entera.
 */
export async function importarCopia(f: Blob, alAvanzar?: Avance, conTodo = false, vuelta?: Vuelta, deOtroAparato = false, sinPartidas = false): Promise<Recuperada> {
  const cabeza = texto8(await f.slice(0, MAGIA.length).arrayBuffer())
  if (cabeza !== MAGIA) {
    // La de antes es un JSON: empieza por «{» (quizá con espacios o la marca de UTF-8). Cualquier otra
    // cosa no se lee entera, que puede ser un disco de varios gigas elegido sin querer
    if (!/^(\uFEFF|\u00EF\u00BB\u00BF)?\s*\{/.test(cabeza)) throw new ErrorArchivo('El archivo no es una copia de partidas.')
    return importarArchivo(await f.text(), alAvanzar, vuelta)
  }
  const { indice, finDatos } = await leerIndice(f)
  const trozoValido = (t: unknown): t is Trozo => {
    const x = t as Trozo
    return !!x && Number.isSafeInteger(x.o) && Number.isSafeInteger(x.n) && x.o >= MAGIA.length && x.n >= 0 && x.o + x.n <= finDatos && (x.z === undefined || x.z === 1)
  }
  const trozo = (t: Trozo) => deBlob(f.slice(t.o, t.o + t.n), t.z)
  // Primero se comprueba todo el índice, para no dejar la copia a medias por un dato mal
  for (const p of indice.partidas) if (!idValido(p?.id) || !trozoValido(p.datos) || (p.rtc !== undefined && !trozoValido(p.rtc))) throw danada()
  for (const e of indice.estados ?? []) {
    if (!idValido(e?.id) || !RANURAS.includes(e.ranura) || !trozoValido(e.datos) || (e.captura !== undefined && !trozoValido(e.captura))) throw danada()
  }
  const resto = leerResto(indice)
  // El ordenador empieza con la biblioteca del iPhone, y las partidas son las de sus emuladores (v0.233.0)
  if (sinPartidas) {
    indice.partidas = []
    indice.estados = []
  }
  const partidas: Partida[] = []
  for (const p of indice.partidas) {
    partidas.push({ id: p.id, datos: await trozo(p.datos), rtc: p.rtc ? await trozo(p.rtc) : undefined, fecha: Number(p.fecha) || Date.now() })
  }
  const estados: EstadoEntrante[] = (indice.estados ?? []).map((e) => ({
    id: e.id,
    ranura: e.ranura,
    fecha: Number(e.fecha) || Date.now(),
    nombre: nombreEstado(e.nombre),
    disco: discoEstado(e.disco),
    leer: async () => ({ datos: await trozo(e.datos), captura: e.captura ? await trozo(e.captura) : undefined }),
  }))
  let deLaApp: DeLaApp | undefined
  if (conTodo) {
    const caratulas = (Array.isArray(indice.caratulas) ? indice.caratulas : []).filter((c) => (idValido(c?.id) || (typeof c?.id === 'string' && /^consola-[a-z0-9]+$/.test(c.id))) && trozoValido(c.datos))
    deLaApp = {
      biblioteca: bibliotecaDe(indice),
      ajustes: ajustesDe(indice),
      caratulas: caratulas.map((c) => ({ id: c.id, leer: async () => ({ id: c.id, datos: await trozo(c.datos), origen: c.origen, fecha: Number(c.fecha) || Date.now(), ...(typeof c.de === 'string' ? { de: c.de } : {}) }) })),
    }
  }
  if (deOtroAparato) {
    // Al sincronizar, lo que se ha quitado aquí no vuelve (v0.225.0)
    const vale = sinBorrados()
    resto.notas = resto.notas.filter((n) => vale('nota', n.id, n.fecha))
    resto.fuera = resto.fuera.filter((j) => vale('fuera', j.id, j.cambiado))
    resto.plan = resto.plan.filter((p) => vale('plan', p.clave, p.cambiado))
    if (deLaApp) deLaApp.biblioteca = deLaApp.biblioteca?.filter((j) => vale('juego', j.id, Math.max(j.anadido || 0, j.fichaCambiada ?? 0)))
    const r = await aplicar(partidas, estados, resto, alAvanzar, deLaApp, vuelta, true)
    llegaQuitado(indice.quitados)
    return r
  }
  return aplicar(partidas, estados, resto, alAvanzar, deLaApp, vuelta)
}

/** Cuándo se hizo una copia; las de antes, en JSON, las primeras */
async function fechaDeCopia(f: Blob): Promise<number> {
  if (texto8(await f.slice(0, MAGIA.length).arrayBuffer()) !== MAGIA) return 0
  return Number((await leerIndice(f)).indice.fecha) || 0
}

/**
 * Recupera los ficheros de una copia guardada por partes, elegidos a la vez (v0.192.1): de la más antigua a la más nueva, para
 * que mande la última. Si uno falla, todo queda como estaba antes del primero
 */
export async function importarCopias(ficheros: File[], alAvanzar?: (fichero: number, hechos: number, total: number) => void, conTodo = false): Promise<Recuperada> {
  // Antes de tocar nada se lee el índice de todos: uno a medio bajar de iCloud se ve aquí
  const orden = (await Promise.all(ficheros.map(async (f) => ({ f, fecha: await fechaDeCopia(f) })))).sort((a, b) => a.fecha - b.fecha)
  const hechas: Recuperada[] = []
  // Las partidas de antes de empezar, una sola vez y fuera de la memoria (v0.195.0): con ocho o nueve ficheros eran otras tantas veces
  const antes = await Promise.all((await listarPartidas()).map(async ({ datos, ...base }) => ({ base, datos: await aBlob(datos) })))
  const vuelta = nuevaVuelta()
  let devolverAuto: () => Promise<void> = async () => undefined
  const deshacer = () =>
    todosLosPasos([
      () => devolverAuto(),
      ...[...hechas].reverse().map((r) => r.deshacerEstadosYNotas),
      async () => sustituirPartidas(await Promise.all(antes.map(async ({ base, datos }) => ({ ...base, datos: await deBlob(datos.blob, datos.z) })))),
    ])
  try {
    for (const [i, { f }] of orden.entries()) {
      hechas.push(await importarCopia(f, (hechos, total) => alAvanzar?.(i, hechos, total), conTodo, vuelta))
    }
    devolverAuto = await apartarAutoViejo(vuelta)
  } catch (e) {
    await deshacer().catch((e2: Error) => registrar('error', 'No se pudo dejar como estaba tras fallar la copia', e2.message))
    throw e
  }
  const suma = (que: 'estados' | 'sesiones' | 'juegos' | 'listas') => hechas.reduce((n, r) => n + r[que], 0)
  const mayor = (que: 'partidas' | 'notas' | 'fuera') => Math.max(0, ...hechas.map((r) => r[que]))
  return { partidas: mayor('partidas'), estados: suma('estados'), sesiones: suma('sesiones'), notas: mayor('notas'), fuera: mayor('fuera'), juegos: suma('juegos'), listas: suma('listas'), deshacerEstadosYNotas: deshacer }
}

const bibliotecaDe = (i: IndiceCopia): Juego[] => (Array.isArray(i.biblioteca) ? i.biblioteca : []).filter((j) => idValido(j?.id) && typeof j.nombre === 'string' && typeof j.nombreFichero === 'string' && j.sistema in SISTEMAS).map(deCopia)
const ajustesDe = (i: IndiceCopia): Partial<Ajustes> | undefined => (i.ajustes && typeof i.ajustes === 'object' && !Array.isArray(i.ajustes) ? i.ajustes : undefined)

/** Qué trae una copia además de las partidas, para preguntar si se recupera también (v0.192.0). null, si es de antes */
export async function mirarCopia(f: Blob | Blob[]): Promise<{ fecha: number; juegosQueFaltan: number } | null> {
  if (Array.isArray(f)) {
    // Varios ficheros (v0.192.1): el más nuevo de los que llevan todo es el que manda
    const miradas = (await Promise.all(f.map((x) => mirarCopia(x)))).filter((m) => !!m)
    return miradas.sort((a, b) => b.fecha - a.fecha)[0] ?? null
  }
  if (texto8(await f.slice(0, MAGIA.length).arrayBuffer()) !== MAGIA) return null
  const { indice } = await leerIndice(f)
  if (!ajustesDe(indice)) return null
  const tengo = new Set((await listarJuegos()).map((j) => j.id))
  return { fecha: Number(indice.fecha) || 0, juegosQueFaltan: bibliotecaDe(indice).filter((j) => !tengo.has(j.id)).length }
}

/** Con la hora (v0.137.0): dos copias del mismo día no llevan lo mismo, y con el mismo nombre una se guardaría encima de la otra */
export function nombreArchivo(fecha = new Date(), que = ''): string {
  const d = (n: number) => String(n).padStart(2, '0')
  return `PuchiEmulator-partidas-${fecha.getFullYear()}-${d(fecha.getMonth() + 1)}-${d(fecha.getDate())}-${d(fecha.getHours())}.${d(fecha.getMinutes())}.${d(fecha.getSeconds())}${que}.puchicopia`
}

/**
 * Cualquier fichero (v0.38.0: la partida de un juego, en binario) por la hoja de compartir o descargado.
 * Con `sinPermiso` (v0.60.0), si el iPhone no deja abrir la hoja porque ha pasado demasiado tiempo desde
 * el toque (una copia grande tarda en prepararse), devuelve 'sin-permiso' en lugar de descargarlo, para
 * pedir otro toque.
 */
export async function compartirFichero(
  contenido: BlobPart,
  nombre: string,
  tipo: string,
  opciones: { sinPermiso?: boolean } = {},
): Promise<'compartido' | 'descargado' | 'cancelado' | 'sin-permiso'> {
  const fichero = contenido instanceof File && contenido.name === nombre ? contenido : new File([contenido], nombre, { type: tipo })
  // Uno demasiado grande cierra la app al abrir la hoja (v0.192.1): va como descarga
  if (fichero.size <= topeHoja() && navigator.canShare?.({ files: [fichero] })) {
    try {
      await abrirHoja({ files: [fichero], title: nombre })
      return 'compartido'
    } catch (e) {
      const n = (e as DOMException)?.name
      if (n === 'AbortError') return 'cancelado'
      if (n === 'NotAllowedError' && opciones.sinPermiso) return 'sin-permiso'
    }
  }
  const url = URL.createObjectURL(fichero)
  const a = document.createElement('a')
  a.href = url
  a.download = nombre
  a.click()
  // Uno grande tarda en escribirse, y el iPhone puede preguntar antes
  if (fichero.size <= topeHoja()) setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return 'descargado'
}

/** Días sin copia fuera del iPhone a partir de los que se avisa (v0.14.0). */
export const DIAS_AVISO_COPIA = 14
const DIA = 86_400_000

/**
 * Si hay que recordar que se guarde una copia: hay partidas y nunca se ha guardado una copia, o la
 * última tiene 14 días o más; salvo que se haya dejado para más tarde.
 */
export function necesitaCopia(hayPartidas: boolean, ultima: number | undefined, aplazada: number | undefined, ahora = Date.now()): boolean {
  if (!hayPartidas) return false
  if (aplazada && ahora < aplazada) return false
  return !ultima || ahora - ultima >= DIAS_AVISO_COPIA * DIA
}

/** Días desde la última copia, o null si nunca se ha guardado. */
export function diasSinCopia(ultima: number | undefined, ahora = Date.now()): number | null {
  return ultima ? Math.floor((ahora - ultima) / DIA) : null
}

const mismoDia = (a: number | undefined, b: number) => !!a && new Date(a).toDateString() === new Date(b).toDateString()

/** Hasta aquí llega cada fichero de la copia: con más, la hoja de compartir puede cerrar la app */
const BYTES_COPIA = 180_000_000

/** Si toca ofrecer hoy la copia de todas las partidas (v0.137.0, petición del usuario): una vez al día */
export const tocaCopiaDiaria = (a: { copiaDiaria?: boolean; ultimaCopia?: number; copiaSinEstados?: boolean; copiaOfrecida?: number }, ahora = Date.now()): boolean =>
  a.copiaDiaria !== false && (!!a.copiaSinEstados || !mismoDia(a.ultimaCopia, ahora)) && !mismoDia(a.copiaOfrecida, ahora)

/**
 * La copia de todas las partidas para Archivos, con los estados que quepan: los demás, en las partes siguientes
 * (`parte`) o en la copia de otro día. null si no hay nada nuevo desde la última o si `sigue` dice que se deje (se ha
 * abierto un juego, o se ha cerrado la hoja)
 */
export async function copiaDeTodas(version: string, { sigue, siempre, parte = 1, alAvanzar }: { sigue?: () => boolean; siempre?: boolean; parte?: number; alAvanzar?: Avance } = {}): Promise<CopiaPreparada | null> {
  const { ultimaCopia, copiaSinEstados } = leerAjustes()
  const desde = copiaSinEstados ? 0 : (ultimaCopia ?? 0)
  if (!siempre && parte === 1) {
    const [partidas, juegos, deFuera, plan, listas, notas, diario, critica] = await Promise.all([listarPartidas(), listarJuegos(), listarFuera(), listarPlan(), listarListas(), listarNotas(), listarDiario(), listarCritica()])
    // Un comentario, una nota o lo pegado del chat también cuentan, aunque no se haya jugado (v0.220.0)
    const apuntes = notas.some((n) => n.fecha > desde) || diario.some((e) => (e.cambiado ?? 0) > desde) || critica.some((c) => c.fecha > desde)
    // Cada vez que se juega se guarda el punto donde se dejó
    if (!apuntes && !partidas.some((p) => p.fecha > desde) && !juegos.some((j) => (j.ultimaVez ?? 0) > desde) && !deFuera.some((j) => j.cambiado > desde) && !plan.some((p) => p.cambiado > desde) && !listas.some((l) => l.cambiada > desde || Object.values(l.juegos).some((t) => Math.abs(t) > desde))) return null
  }
  const c = await prepararCopia(true, version, alAvanzar, undefined, { bytes: Math.min(BYTES_COPIA, topeHoja()), sigue, parte })
  return !c || (sigue && !sigue()) ? null : c
}

/** Deja el aviso para dentro de tres días. */
export function aplazarCopia(ahora = Date.now()): void {
  cambiarAjustes({ copiaAplazada: ahora + 3 * DIA })
}

/**
 * Guarda en Archivos una copia ya preparada. Si llega a guardarse (compartida o descargada), anota la
 * fecha para el aviso.
 */
export async function guardarCopia(c: CopiaPreparada): Promise<'compartido' | 'descargado' | 'cancelado' | 'sin-permiso'> {
  const resultado = await compartirFichero(c.fichero, c.fichero.name, c.fichero.type, { sinPermiso: true })
  registrar('info', 'Copia de partidas exportada', { partidas: c.partidas, estados: c.estados, mb: Math.round(c.fichero.size / 1e5) / 10, ms: c.ms, resultado })
  if (resultado === 'compartido' || resultado === 'descargado') {
    if (c.claves) anotarCopiados(c.claves)
    // Las partes siguientes llevan solo estados: la fecha es la de las partidas
    if (!c.siguiente) cambiarAjustes({ ultimaCopia: Date.now(), copiaSinEstados: !c.claves, copiaAplazada: undefined })
  }
  return resultado
}

export interface CopiaExportada {
  resultado: 'compartido' | 'descargado' | 'cancelado' | 'vacia' | 'sin-permiso'
  partidas: number
  estados: number
  /** La copia preparada, para guardarla con otro toque si el iPhone no dejó abrir la hoja ('sin-permiso') */
  copia?: CopiaPreparada
}

/**
 * Tope de cada fichero de «Enviar los estados de este juego» (v0.81.9): el chat no acepta ficheros de
 * más de 30 MB y un estado de GameCube ocupa de 8 a 12 MB comprimido.
 */
export const BYTES_PARTE = 24_000_000

/**
 * Reparte ficheros por su tamaño en grupos que no pasen de `limite` (v0.81.9). Cada uno va al primer
 * grupo en el que cabe, sin cambiar el orden dentro de cada grupo; uno que ya pasa del límite va solo.
 */
export function repartirEnPartes(tamanos: readonly number[], limite: number): number[][] {
  const grupos: { indices: number[]; total: number }[] = []
  tamanos.forEach((t, i) => {
    const g = grupos.find((x) => x.total + t <= limite)
    if (g) {
      g.indices.push(i)
      g.total += t
    } else grupos.push({ indices: [i], total: t })
  })
  return grupos.map((g) => g.indices)
}

/** Los estados de un juego en uno o varios .zip, listos para el chat */
export interface EstadosPorPartes {
  ficheros: File[]
  partidas: number
  estados: number
  bytes: number
}

/**
 * «Enviar los estados de este juego» (v0.79.0; por partes desde la v0.81.9). Una copia de partidas por
 * estado y otra con la partida del juego (cada una se recupera sola en Ajustes, Copia de partidas, y no
 * borra nada), repartidas en .zip sin comprimir de `limite` bytes como mucho. Con una sola parte, el
 * nombre de siempre; con varias, «parte N de M». Un estado que no cabe en una parte (los de Nintendo 3DS, de más de
 * 30 MB) va en trozos (v0.199.0: salía entero y el chat no lo aceptaba): `<nombre>.puchicopia.001`, `.002`…, que se
 * vuelven a juntar uno detrás de otro.
 *
 * Desde la v0.125.0, con el juego abierto van también el momento en que está (`momento`, una copia más, que
 * al recuperarla queda como el punto donde se dejó) y su registro: con un juego que se queda parado, ni el
 * punto donde se dejó ni las ranuras decían dónde.
 */
export async function prepararEstadosPorPartes(
  id: string,
  version: string,
  fecha = new Date(),
  limite = BYTES_PARTE,
  captura: Uint8Array | null = null,
  ahora: { momento?: Omit<Estado, 'clave'> | null; registro?: string } = {},
): Promise<EstadosPorPartes | null> {
  const ranuras = (await listarClavesEstados()).filter((c) => c.id === id).map((c) => c.ranura)
  const sello = sellarFecha(fecha)
  const copias: { nombre: string; fichero: File }[] = []
  let partidas = 0
  let estados = 0
  // Primero la partida del juego, sus notas y sesiones; después cada estado en su copia
  const base = await prepararCopia(true, version, undefined, { id, ranuras: [] })
  if (base) {
    copias.push({ nombre: `PuchiEmulator-partida-${sello}.puchicopia`, fichero: base.fichero })
    partidas += base.partidas
  }
  for (const r of ranuras) {
    const c = await prepararCopia(true, version, undefined, { id, ranuras: [r], sinPartida: true })
    if (!c) continue
    copias.push({ nombre: `PuchiEmulator-estado-${r}-${sello}.puchicopia`, fichero: c.fichero })
    estados += c.estados
  }
  if (ahora.momento) {
    const c = await prepararCopia(true, version, undefined, { id, ranuras: [], sinPartida: true, suelto: ahora.momento })
    if (c) {
      copias.push({ nombre: `PuchiEmulator-momento-${sello}.puchicopia`, fichero: c.fichero })
      estados += c.estados
    }
  }
  // El dibujo que no cuadraba, si la app lo ha guardado (PlayStation, v0.109.0)
  if (captura) copias.push({ nombre: `PuchiEmulator-dibujo-${sello}.gz`, fichero: new File([captura as Uint8Array<ArrayBuffer>], 'dibujo.gz') })
  if (!copias.length || (!partidas && !estados && !captura)) return null
  if (ahora.registro) copias.push({ nombre: `PuchiEmulator-registro-${sello}.txt`, fichero: new File([ahora.registro], 'registro.txt') })
  const maximo = Math.max(1, limite - 4096)
  const piezas = copias.flatMap((c) => {
    if (c.fichero.size <= limite) return [{ nombre: c.nombre, datos: c.fichero as Blob }]
    return Array.from({ length: Math.ceil(c.fichero.size / maximo) }, (_, i) => ({
      nombre: `${c.nombre}.${String(i + 1).padStart(3, '0')}`,
      datos: c.fichero.slice(i * maximo, (i + 1) * maximo),
    }))
  })
  const grupos = repartirEnPartes(
    piezas.map((c) => c.datos.size),
    limite,
  )
  const ficheros: File[] = []
  let bytes = 0
  for (const [n, g] of grupos.entries()) {
    const contenido: Zippable = {}
    for (const i of g) contenido[piezas[i].nombre] = [new Uint8Array(await piezas[i].datos.arrayBuffer()), { level: 0 }]
    const zip = zipSync(contenido)
    bytes += zip.length
    const parte = grupos.length > 1 ? `-parte-${n + 1}-de-${grupos.length}` : ''
    ficheros.push(new File([zip as Uint8Array<ArrayBuffer>], `PuchiEmulator-estados-${sello}${parte}.zip`, { type: 'application/zip' }))
  }
  return { ficheros, partidas, estados, bytes }
}

/** Un fichero en su .zip, sin comprimir otra vez */
export const enZip = (nombre: string, datos: Uint8Array): Uint8Array => zipSync({ [nombre]: [datos, { level: 0 }] })

/**
 * Un .zip ya hecho, en trozos para el chat si pasa de `limite` (v0.81.9, «Capturar fotograma»): cada trozo
 * va dentro de su propio .zip sin comprimir («parte N de M», con `<nombre>.zip.001`, `.002`…), que se
 * vuelven a juntar uno detrás de otro. Si cabe, el .zip tal cual.
 */
export function partirZip(datos: Uint8Array, nombre: string, limite = BYTES_PARTE): File[] {
  if (datos.length <= limite) return [new File([datos as Uint8Array<ArrayBuffer>], `${nombre}.zip`, { type: 'application/zip' })]
  const trozo = limite - 4096
  const total = Math.ceil(datos.length / trozo)
  const ficheros: File[] = []
  for (let i = 0; i < total; i++) {
    const zip = zipSync({ [`${nombre}.zip.${String(i + 1).padStart(3, '0')}`]: [datos.subarray(i * trozo, (i + 1) * trozo), { level: 0 }] })
    ficheros.push(new File([zip as Uint8Array<ArrayBuffer>], `${nombre}-parte-${i + 1}-de-${total}.zip`, { type: 'application/zip' }))
  }
  return ficheros
}

/** Año, mes, día, hora, minutos y segundos, para el nombre de un fichero */
export function sellarFecha(d = new Date()): string {
  const n = (x: number) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${n(d.getMonth() + 1)}-${n(d.getDate())}-${n(d.getHours())}${n(d.getMinutes())}${n(d.getSeconds())}`
}

/**
 * Varios ficheros a la vez por la hoja de compartir (v0.81.9) o, si el iPhone no deja, descargados uno a
 * uno. Como `compartirFichero`, con `sinPermiso` devuelve 'sin-permiso' para pedir otro toque.
 */
export async function compartirFicheros(ficheros: File[], opciones: { sinPermiso?: boolean } = {}): Promise<'compartido' | 'descargado' | 'cancelado' | 'sin-permiso'> {
  if (ficheros.length === 1) return compartirFichero(ficheros[0], ficheros[0].name, ficheros[0].type, opciones)
  if (ficheros.reduce((n, f) => n + f.size, 0) <= topeHoja() && navigator.canShare?.({ files: ficheros })) {
    try {
      await abrirHoja({ files: ficheros })
      return 'compartido'
    } catch (e) {
      const n = (e as DOMException)?.name
      if (n === 'AbortError') return 'cancelado'
      if (n === 'NotAllowedError' && opciones.sinPermiso) return 'sin-permiso'
    }
  }
  for (const f of ficheros) await compartirFichero(f, f.name, f.type)
  return 'descargado'
}

/** Prepara la copia y la guarda en Archivos. Devuelve qué ha pasado y cuántas partidas y estados lleva. */
export async function exportarCopia(conEstados: boolean, version: string, alAvanzar?: Avance): Promise<CopiaExportada> {
  const copia = await prepararCopia(conEstados, version, alAvanzar)
  if (!copia) return { resultado: 'vacia', partidas: 0, estados: 0 }
  return { resultado: await guardarCopia(copia), partidas: copia.partidas, estados: copia.estados, copia }
}
