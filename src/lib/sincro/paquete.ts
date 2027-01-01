/**
 * El paquete de partidas que va y viene entre el iPhone y Windows por iCloud Drive (v0.164.0): un .zip con los ficheros de
 * cada juego y un índice. Lo hacen y lo leen la app y el programa de Windows (`windows/`).
 *
 * Cada partida lleva su huella y las de antes. Con ellas se sabe quién va por delante: si la partida de aquí es una de las
 * de antes de la que llega, la que llega sigue a esta y la puede sustituir; al revés, la de aquí es la buena. Si ninguna
 * sigue a la otra, se ha jugado en los dos sitios y decide el usuario.
 */
import { unzipSync, zipSync, type Zippable } from 'fflate'
import type { Sistema } from '../sistemas'
import { SISTEMAS } from '../sistemas'
import { huella, type FicheroPartida } from './formas'

export const FORMATO_SINCRO = 'puchiemulator-sincro'
export const VERSION_SINCRO = 1
export const INDICE = 'puchiemulator.json'
/** La biblioteca de la app (v0.222.0): horas, notas, diario, plan y lista de juegos. Los de antes no la llevan */
export const BIBLIOTECA = 'biblioteca.puchicopia'
/** Cuántas huellas de antes se recuerdan de cada juego */
export const MAX_PREVIAS = 40
export const TAM_MAXIMO_PAQUETE = 600 * 1024 * 1024

export interface JuegoSincro {
  /** El identificador del juego en la app */
  id: string
  nombre: string
  sistema: Sistema
  serie?: string
  /** El nombre de su fichero sin la extensión: así llaman a la partida RetroArch y otros */
  base: string
  /** Lo que sigue, solo si tiene partida */
  fecha?: number
  huella?: string
  previas?: string[]
  /** Su carpeta dentro del .zip, y las rutas de sus ficheros dentro de ella */
  carpeta?: string
  ficheros?: string[]
}

export interface IndiceSincro {
  formato: typeof FORMATO_SINCRO
  version: number
  origen: 'iphone' | 'windows'
  creado: number
  juegos: JuegoSincro[]
}

export interface PartidaSincro extends JuegoSincro {
  fecha: number
  huella: string
  previas: string[]
  contenido: FicheroPartida[]
}

export class ErrorPaquete extends Error {}

/** Un nombre que admiten el iPhone y Windows */
export const nombreLimpio = (t: string): string => {
  const n = t.replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 80)
  return !n || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(n) ? `juego ${n}`.trim() : n
}

/** Una ruta de dentro del paquete que no se sale de su carpeta */
export const rutaSegura = (r: string): boolean => !!r && !/[\\\x00-\x1f]/.test(r) && !/^[a-z]:/i.test(r) && r.split('/').every((p) => p !== '' && p !== '.' && p !== '..')

export function hacerPaquete(origen: 'iphone' | 'windows', juegos: (JuegoSincro | PartidaSincro)[], creado = Date.now(), biblioteca?: Uint8Array): Uint8Array {
  const zip: Zippable = {}
  const indice: IndiceSincro = { formato: FORMATO_SINCRO, version: VERSION_SINCRO, origen, creado, juegos: [] }
  for (const j of juegos) {
    if (!('contenido' in j)) {
      indice.juegos.push(j)
      continue
    }
    const { contenido, ...ficha } = j
    const carpeta = `${j.sistema}/${nombreLimpio(j.nombre)} ${j.id.slice(0, 6)}`
    for (const f of contenido) zip[`${carpeta}/${f.ruta}`] = [f.datos, { level: 6 }]
    indice.juegos.push({ ...ficha, carpeta, ficheros: contenido.map((f) => f.ruta) })
  }
  // Sus carátulas ya van comprimidas
  if (biblioteca) zip[BIBLIOTECA] = [biblioteca, { level: 0 }]
  zip[INDICE] = [new TextEncoder().encode(JSON.stringify(indice)), { level: 6 }]
  return zipSync(zip, { mtime: new Date(Math.max(creado, Date.UTC(1981, 0, 1))) })
}

const danado = () => new ErrorPaquete('El fichero está dañado o incompleto. Si iCloud aún lo está bajando, espera un momento y vuelve a elegirlo.')

export function leerPaquete(b: Uint8Array): { indice: IndiceSincro; partidas: PartidaSincro[]; biblioteca?: Uint8Array } {
  let dentro: Record<string, Uint8Array>
  try {
    dentro = unzipSync(b)
  } catch {
    throw danado()
  }
  const texto = dentro[INDICE]
  if (!texto) throw new ErrorPaquete('No es un fichero de partidas para sincronizar.')
  let indice: IndiceSincro
  try {
    indice = JSON.parse(new TextDecoder().decode(texto)) as IndiceSincro
  } catch {
    throw danado()
  }
  if (indice.formato !== FORMATO_SINCRO || !Array.isArray(indice.juegos)) throw new ErrorPaquete('No es un fichero de partidas para sincronizar.')
  if (!(indice.version <= VERSION_SINCRO)) throw new ErrorPaquete('Este fichero es de una versión más nueva: actualiza la app.')
  const partidas: PartidaSincro[] = []
  for (const j of indice.juegos) {
    if (!j.carpeta || !j.huella || !Array.isArray(j.ficheros)) continue
    if (typeof j.nombre !== 'string' || !(j.sistema in SISTEMAS)) continue
    const contenido = j.ficheros.map((ruta) => {
      const datos = typeof ruta === 'string' && rutaSegura(ruta) ? dentro[`${j.carpeta}/${ruta}`] : undefined
      if (!datos) throw danado()
      return { ruta, datos }
    })
    // Una partida a medio subir no se usa nunca
    if (huella(j.sistema, contenido) !== j.huella) throw danado()
    partidas.push({ ...j, id: String(j.id ?? ''), base: String(j.base ?? ''), fecha: Number(j.fecha) || indice.creado, huella: j.huella, previas: Array.isArray(j.previas) ? j.previas.map(String) : [], contenido })
  }
  return { indice, partidas, ...(dentro[BIBLIOTECA] ? { biblioteca: dentro[BIBLIOTECA] } : {}) }
}

/** Añade una huella al final de las de antes; si ya estaba, pasa a ser la última */
export const conHuella = (previas: string[], ...nuevas: string[]): string[] => {
  let r = previas
  for (const n of nuevas) r = [...r.filter((x) => x !== n), n]
  return r.slice(-MAX_PREVIAS)
}

/**
 * Qué hacer con la partida que llega. `entra`, sigue a la de aquí (o aquí no hay); `queda`, la de aquí sigue a la que llega;
 * `choque`, se ha jugado en los dos sitios
 */
export type Decision = 'igual' | 'entra' | 'queda' | 'choque'

export function decidir(llega: { huella: string; previas: string[] }, aqui: { huella: string; previas: string[] } | null): Decision {
  if (!aqui) return 'entra'
  if (llega.huella === aqui.huella) return 'igual'
  const sigueAEsta = llega.previas.includes(aqui.huella)
  const vaDetras = aqui.previas.includes(llega.huella)
  if (sigueAEsta === vaDetras) return 'choque'
  return sigueAEsta ? 'entra' : 'queda'
}
