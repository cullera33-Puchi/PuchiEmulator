/**
 * Discos de PlayStation (v0.37.0). Pesan de 300 a 700 MB: no caben en IndexedDB de una vez ni en la
 * memoria del iPhone. Se copian por trozos a los ficheros privados de la app (OPFS), en una carpeta
 * por disco, calculando su SHA-1 a la vez (`discos.worker.ts`); el núcleo los lee después sector a
 * sector desde el hilo del motor. Admite CHD (un fichero) y BIN con CUE (la hoja que dice qué pistas
 * hay); un BIN sin CUE vale si es de una sola pista de datos.
 */
import { FICHEROS_DE_LA_APP } from './aprendido'
import { rutaDe } from './juegoVita'
import { PAQUETE_VITA } from './paqueteVita'
import { EXTENSIONES_3DS, nombreDeJuego3ds, reconocer3ds } from './disco3ds'
import { EXTENSIONES_GC, reconocerDiscoGc } from './discoGc'
import { nombreDeDiscoPsp, reconocerDiscoPsp, reconocerPbp } from './discoPsp'
import { extensionDe, nombreDesdeFichero, type Consola } from './sistemas'
import { indiceZip, type LeerTrozo } from './zipFichero'

/** Disco guardado en el iPhone: su carpeta en OPFS, el fichero que se abre y todos los que tiene */
export interface Disco {
  carpeta: string
  principal: string
  ficheros: string[]
  /** Varios discos (v0.38.0): cuántos y cuál estaba puesto la última vez (desde 0) */
  discos?: number
  actual?: number
  /**
   * Desde la v0.47.0: el fichero de cada disco en el orden de la lista .m3u, su número («Disc 2») y el
   * nombre del juego sin él, para juntar los discos que se añadan otro día. Sin ellos (antes), se
   * deducen de los nombres de la copia (`listaDeDiscos`, `numerosDeDisco`).
   */
  lista?: string[]
  numeros?: number[]
  base?: string
}

/**
 * Cómo estaba un disco en la app (v0.136.0): los nombres de sus ficheros, qué disco estaba puesto, sus hojas y sus .sbi.
 * Con los mismos datos vuelve a quedar exactamente igual, aunque ahora se elija solo el .bin o los discos tuvieran otros
 * nombres. Se guarda en la ficha mientras el juego está en iCloud
 */
export interface FormaDisco {
  disco: Omit<Disco, 'carpeta'>
  /** Los ficheros de datos, por discos y por pistas */
  datos: { nombre: string; tam: number }[]
  textos: { nombre: string; datos: ArrayBuffer }[]
}

/** Lo que el usuario ha elegido para un juego (uno o varios discos), listo para copiar */
export interface GrupoDisco {
  /** Nombre para la biblioteca */
  nombre: string
  /** El fichero del primer disco, como se eligió */
  nombreFichero: string
  /** Los BIN, CHD o PBP de todos los discos, en orden: lo que se copia y forma el SHA-1 */
  datos: File[]
  /** Nombre con el que se guarda cada uno de `datos` */
  nombres: string[]
  /**
   * Lo que escribe la app: los CUE con los nombres nuevos, con varios discos la lista .m3u y, desde la
   * v0.51.5, el .sbi de los discos con LibCrypt. No forma el SHA-1
   */
  textos: FicheroEscrito[]
  /** El fichero que abre el núcleo */
  principal: string
  discos: number
  /** El fichero de cada disco, en orden (v0.47.0) */
  lista: string[]
  /** El número de cada disco y el nombre del juego sin él, si los discos lo llevan (v0.47.0) */
  numeros: number[]
  base: string | null
  /** Cuántos discos dice el nombre que tiene el juego («Disc 1 of 3»), si lo dice */
  total: number | null
  /**
   * La consola del juego (v0.54.0): la que dice el primer disco que se reconoce (PlayStation o Saturn)
   * o, si ninguno lo dice (CHD, comprimido), la de la biblioteca desde la que se añade
   */
  sistema: SistemaDisco
  /** Los discos que no parecen de esa consola (v0.47.0; antes, `noPsx`) */
  dudosos: string[]
  /** Los discos, sueltos: para añadirlos a un juego que ya está (v0.47.0) */
  partes: { numero: number; suelto: DiscoSuelto }[]
  /** Cuántos de `datos` son de cada disco, en orden (v0.51.9): para el SHA-1 de cada uno */
  porDisco: number[]
  /** Mega CD (v0.75.0): la región del primer disco, que decide la BIOS que carga el núcleo; sin ella, no se sabe */
  region?: RegionMcd
  /** GameCube: el nombre del juego que dice la cabecera del disco (para buscarlo) y su código («GFZE01») */
  titulo?: string
  serie?: string
  /** Nintendo 3DS (v0.89.0): hecho solo para la New 3DS */
  new3ds?: boolean
  /** Un CHD de DVD añadido desde fuera de sus bibliotecas (v0.94.1): puede ser de PlayStation 2 o de PSP */
  ps2OPsp?: true
  /** Un juego que vuelve de iCloud (v0.136.0, `conForma`): el disco como estaba */
  disco?: Omit<Disco, 'carpeta'>
}

export const CARPETA_DISCOS = 'discos'

/** Un fichero que escribe la app en la carpeta del disco: una hoja (texto) o un .sbi (datos, v0.51.5) */
export interface FicheroEscrito {
  nombre: string
  contenido: string | Uint8Array
}

/** Inicio de un sector de CD en bruto (2352 bytes): 00, diez FF y 00 */
export function esSectorCd(b: Uint8Array): boolean {
  if (b.length < 16 || b[0] !== 0 || b[11] !== 0) return false
  for (let i = 1; i < 11; i++) if (b[i] !== 0xff) return false
  return true
}

/** Fichero CHD («MComprHD» al principio) */
export function esChd(b: Uint8Array): boolean {
  return b.length >= 8 && String.fromCharCode(...b.subarray(0, 8)) === 'MComprHD'
}

/** Fichero PBP, el formato de PlayStation de la PSP (v0.38.0): «\0PBP» al principio */
export function esPbp(b: Uint8Array): boolean {
  return b.length >= 4 && b[0] === 0 && b[1] === 0x50 && b[2] === 0x42 && b[3] === 0x50
}

/** Ficheros que nombra una hoja CUE, en orden y sin repetir */
export function ficherosDelCue(texto: string): string[] {
  const nombres: string[] = []
  for (const linea of texto.split(/\r?\n/)) {
    const m = /^\s*FILE\s+(?:"([^"]+)"|(\S+))\s+\S+/i.exec(linea)
    if (!m) continue
    const nombre = (m[1] ?? m[2]).split(/[\\/]/).pop()!
    if (!nombres.includes(nombre)) nombres.push(nombre)
  }
  return nombres
}

/** La misma hoja con otros nombres de fichero (los de la copia en el iPhone). */
export function reescribirCue(texto: string, nombres: Map<string, string>): string {
  return texto
    .split(/\r?\n/)
    .map((linea) => {
      const m = /^(\s*FILE\s+)(?:"([^"]+)"|(\S+))(\s+\S+.*)$/i.exec(linea)
      if (!m) return linea
      const original = (m[2] ?? m[3]).split(/[\\/]/).pop()!
      const nuevo = nombres.get(original.toLowerCase())
      return nuevo ? `${m[1]}"${nuevo}"${m[4]}` : linea
    })
    .join('\r\n')
}

/**
 * Ficheros de un GDI de Dreamcast (v0.87.0), en orden. La primera línea dice cuántas pistas hay y cada una de las
 * siguientes, número, sector, tipo (0, música; 4, datos), bytes por sector, fichero (con comillas si lleva
 * espacios) y posición
 */
const LINEA_GDI = /^(\s*\d+\s+\d+\s+\d+\s+\d+\s+)(?:"([^"]+)"|(\S.*?))(\s+-?\d+\s*)$/

/** Cuántas pistas dice la primera línea del GDI; null si no lo dice */
export function pistasDelGdi(texto: string): number | null {
  const m = /^\s*(\d+)\s*(?:\r?\n|$)/.exec(texto)
  return m ? Number(m[1]) : null
}

export function ficherosDelGdi(texto: string): string[] {
  const nombres: string[] = []
  for (const linea of texto.split(/\r?\n/)) {
    const m = LINEA_GDI.exec(linea)
    if (m) nombres.push((m[2] ?? m[3]).split(/[\\/]/).pop()!)
  }
  return nombres
}

/** El mismo GDI con otros nombres de fichero (los de la copia en el iPhone, sin espacios ni comillas) */
export function reescribirGdi(texto: string, nombres: Map<string, string>): string {
  return texto
    .split(/\r?\n/)
    .map((linea) => {
      const m = LINEA_GDI.exec(linea)
      if (!m) return linea
      const nuevo = nombres.get((m[2] ?? m[3]).split(/[\\/]/).pop()!.toLowerCase())
      return nuevo ? `${m[1]}${nuevo}${m[4]}` : linea
    })
    .join('\r\n')
}

/** Hoja para un BIN suelto: una pista de datos, en modo 1 o 2 según su primer sector. */
export function cueParaBin(nombre: string, modo: number): string {
  return `FILE "${nombre}" BINARY\r\n  TRACK 01 MODE${modo === 1 ? 1 : 2}/2352\r\n    INDEX 01 00:00:00\r\n`
}

/** Números escritos con letra que salen en los nombres de los discos */
const NUMEROS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, uno: 1, dos: 2, tres: 3, cuatro: 4 }
const NUMERO = '(\\d{1,2}|one|two|three|four|uno|dos|tres|cuatro)'
const PALABRA_DISCO = '(?:disc|disco|disk|cd)'
/** Entre paréntesis o corchetes: «(Disc 2)», «(Disco 2 de 3)», «[CD2]» (v0.38.0) */
const DISCO_ENTRE = new RegExp(`\\s*[([]\\s*${PALABRA_DISCO}\\s*${NUMERO}(?:\\s*(?:of|de|/)\\s*(\\d{1,2}))?\\s*[)\\]]`, 'i')
/**
 * Suelto: «Juego CD1», «Juego - Disc 2», «Juego_CD3», «Juego Disco 2 de 3» (v0.50.0). Solo con una cifra
 * del 1 al 9 o con letra (v0.51.8): «Demo Disc 01» o «Demo Disc 54» son recopilatorios, no discos de un juego
 */
const DISCO_SUELTO = new RegExp(`(?:^|[\\s_\\-.])${PALABRA_DISCO}[\\s_\\-]*([1-9]|one|two|three|four|uno|dos|tres|cuatro)(?:\\s*(?:of|de|/)\\s*(\\d{1,2}))?(?=$|[\\s_\\-.([])`, 'i')
/** Número de disco al final del nombre, sin paréntesis («Juego CD2») */
const DISCO_AL_FINAL = new RegExp(`${PALABRA_DISCO}[\\s_\\-]*${NUMERO}$`, 'i')

/**
 * Quita el « 2» que añade Archivos al copiar un fichero que ya estaba (v0.50.0): solo en los nombres con
 * número de disco, detrás de un paréntesis o corchete («Juego (Disc 1 of 2) 2», «Juego CD1 (Europe) 2»,
 * desde la v0.51.8) o del número de disco («Juego CD2 2»). «Tekken 2» o «Juego CD 2» se quedan igual.
 */
function sinCopiaDeArchivos(nombre: string): string {
  const m = /\s+\d{1,2}$/.exec(nombre)
  if (!m) return nombre
  const sin = nombre.slice(0, m.index)
  if (!/[)\]]$/.test(sin) && !DISCO_AL_FINAL.test(sin)) return nombre
  return DISCO_ENTRE.test(sin) || DISCO_SUELTO.test(sin) ? sin : nombre
}

/**
 * Número de disco en el nombre y el nombre sin él, para juntar los discos de un mismo juego (v0.38.0):
 * «Juego (Disc 2)», «(Disco 2 de 3)», «[CD2]» y, desde la v0.50.0, sin paréntesis: «Juego CD1»,
 * «Juego - Disc 2», «Juego_CD3» o «Juego Disc One». El « 2» que añade Archivos a un fichero repetido
 * («Juego CD2 2») no cuenta: sin quitarlo, ese disco era otro juego (captura del usuario).
 */
export function numeroDeDisco(nombre: string): { base: string; numero: number | null; de?: number } {
  const sinExtension = sinCopiaDeArchivos(nombre.replace(/\.[^.]+$/, ''))
  const m = DISCO_ENTRE.exec(sinExtension) ?? DISCO_SUELTO.exec(sinExtension)
  if (!m) return { base: sinExtension.trim(), numero: null }
  const base = (sinExtension.slice(0, m.index) + ' ' + sinExtension.slice(m.index + m[0].length))
    .replace(/\s+/g, ' ')
    .replace(/^[\s_\-.]+|[\s_\-.]+$/g, '')
    .replace(/\s+[_\-]+\s+(?=\()/g, ' ')
  // Sin nombre del juego («CD1.cue», «Disc 2.chd»): no se sabe de qué juego es y va solo (v0.51.8)
  if (!base) return { base: sinExtension.trim(), numero: null }
  const numero = NUMEROS[m[1].toLowerCase()] ?? Number(m[1])
  return m[2] ? { base, numero, de: Number(m[2]) } : { base, numero }
}

/** Nombre del juego sin el número de disco, para compararlo (sin mayúsculas y con las tildes iguales) */
export const claveBase = (base: string) => base.normalize('NFC').toLowerCase()

/**
 * En GameCube (v0.175.0) los discos de un juego se reconocen por su código, que es el mismo en todos, y no por el
 * nombre del fichero, que puede no decir qué disco es
 */
export const baseGc = (serie: string) => `gc:${serie}`

/** Qué disco es uno de GameCube: el que dice su cabecera o, si dice el primero, el de su nombre */
export const numeroGc = (nombreFichero: string, cabecera = 1): number => (cabecera > 1 ? cabecera : (numeroDeDisco(nombreFichero).numero ?? 1))

/** Un disco suelto, antes de juntarlo con los demás de su juego */
export interface DiscoSuelto {
  nombreFichero: string
  tipo: 'cue' | 'gdi' | 'chd' | 'pbp' | 'iso' | 'cdi' | 'gc' | 'psp' | '3ds'
  /** GameCube, PSP y 3DS: la extensión con la que se guarda (iso, gcm, ciso, rvz, wia, gcz, cso, chd, pbp, cci, cxi…) */
  extension?: string
  /** GameCube, PSP y 3DS: el nombre y el código del juego en la cabecera */
  titulo?: string
  serie?: string
  /** Nintendo 3DS (v0.89.0): hecho solo para la New 3DS */
  new3ds?: boolean
  datos: File[]
  /** Hoja CUE original (o la de un BIN suelto) o, en Dreamcast, el GDI, con los nombres de los ficheros de `datos` */
  cue?: string
  nombresCue?: string[]
  /**
   * De qué consola parece (v0.54.0; antes, `noPsx`): `null` si no parece de ninguna; sin dato (CHD,
   * comprimido), no se sabe
   */
  sistema?: SistemaDisco | null
  /** Su .sbi (v0.51.5): los datos de la protección LibCrypt de algunos discos europeos */
  sbi?: Uint8Array
  /** Mega CD (v0.75.0): la región del disco */
  region?: RegionMcd
  /** GameCube (v0.175.0): qué disco es de los del juego, desde 1, según su cabecera */
  numeroGc?: number
  /** CHD de DVD que puede ser de PlayStation 2 o de PSP (v0.94.1) */
  ps2OPsp?: true
}

/** Los ficheros con que se guarda un disco suelto y el que se abre, con un prefijo («disco2») */
function nombresDeParte(p: DiscoSuelto, prefijo: string, conPrefijoEnPistas: boolean): { datos: File[]; nombres: string[]; texto?: FicheroEscrito; sbi?: FicheroEscrito; principal: string } {
  // El núcleo busca el .sbi junto al fichero que abre, con su mismo nombre (v0.51.5), también en un PBP
  // de un disco (v0.51.9); los de un PBP con varios discos, «disco_N.sbi», van por `destinoSbi`
  const sbi = p.sbi ? { nombre: `${prefijo}.sbi`, contenido: p.sbi } : undefined
  if (p.tipo !== 'cue' && p.tipo !== 'gdi') {
    // GameCube, PSP y 3DS: con su extensión, que es la que mira el núcleo para saber el formato
    const ext = p.tipo === 'gc' || p.tipo === 'psp' || p.tipo === '3ds' ? (p.extension ?? 'iso') : p.tipo
    return { datos: [p.datos[0]], nombres: [`${prefijo}.${ext}`], sbi, principal: `${prefijo}.${ext}` }
  }
  const pistas = p.datos.map((_, n) => (conPrefijoEnPistas ? `${prefijo}-pista${n + 1}.bin` : `pista${n + 1}.bin`))
  const cambios = new Map(p.nombresCue!.map((n, k) => [n.toLowerCase(), pistas[k]]))
  return { datos: p.datos, nombres: pistas, texto: { nombre: `${prefijo}.${p.tipo}`, contenido: (p.tipo === 'gdi' ? reescribirGdi : reescribirCue)(p.cue!, cambios) }, sbi, principal: `${prefijo}.${p.tipo}` }
}

/** Consolas de disco de la app (v0.54.0; el Mega CD, desde la v0.75.0) */
export type SistemaDisco = 'psx' | 'saturn' | 'ps2' | 'mcd' | 'gc' | 'dc' | 'psp' | 'n3ds'

const SATURN = 'SEGA SEGASATURN'
const MEGA_CD = 'SEGADISCSYSTEM'
const DREAMCAST = 'SEGA SEGAKATANA'

/**
 * De qué consola es un disco por su primer fichero de datos (v0.54.0): la Saturn lleva «SEGA SEGASATURN»
 * al principio del primer sector (el IP), en bruto (2352 bytes, después de la cabecera) o en sectores de
 * 2048 (MODE1/2048), y el Mega CD (v0.75.0), «SEGADISCSYSTEM» en el mismo sitio; la PlayStation,
 * «PLAYSTATION» en el descriptor de volumen. `b`, los primeros 48 bytes
 */
export async function sistemaDelDisco(f: File, b: Uint8Array): Promise<SistemaDisco | null> {
  const texto = (desde: number, t = SATURN) => String.fromCharCode(...b.subarray(desde, desde + t.length))
  if (!esSectorCd(b)) return texto(0) === SATURN ? 'saturn' : texto(0) === DREAMCAST ? 'dc' : texto(0, MEGA_CD) === MEGA_CD ? 'mcd' : null
  const datos = b[15] === 1 ? 16 : 24
  if (texto(datos) === SATURN) return 'saturn'
  if (texto(datos) === DREAMCAST) return 'dc'
  if (texto(datos, MEGA_CD) === MEGA_CD) return 'mcd'
  if (!(await pareceDePlayStation(f, b[15]))) return null
  // Unos pocos juegos de PlayStation 2 venían en CD (v0.59.0): su SYSTEM.CNF dice «BOOT2»
  return (await arrancaComoPs2(f, 2352, b[15] === 1 ? 16 : 24)) ? 'ps2' : 'psx'
}

/** Regiones del Mega CD (v0.75.0): Estados Unidos, Europa y Japón, cada una con su BIOS */
export type RegionMcd = 'U' | 'E' | 'J'

/**
 * Región de un disco de Mega CD (v0.75.0), como la saca el núcleo: el primer byte del código de
 * seguridad (0x20B de la cabecera) es 0x64 en los europeos y 0xA1 en los japoneses; el resto, de
 * Estados Unidos. `b`, los primeros 48 bytes del fichero de la primera pista
 */
export async function regionDelDiscoMcd(f: File, b: Uint8Array): Promise<RegionMcd> {
  const desde = (esSectorCd(b) ? (b[15] === 1 ? 16 : 24) : 0) + 0x20b
  const byte = new Uint8Array(await f.slice(desde, desde + 1).arrayBuffer())[0]
  return byte === 0x64 ? 'E' : byte === 0xa1 ? 'J' : 'U'
}

/**
 * Región por el nombre del fichero (v0.75.0), para los CHD, que van comprimidos: la que ponen las copias
 * («Flashback (USA)», «(Europe)», «(Japan)»). Sin ella, no se sabe
 */
export function regionPorNombre(nombre: string): RegionMcd | undefined {
  const t = nombre.toLowerCase()
  if (/[([][^)\]]*\b(usa|us|u)\b/.test(t)) return 'U'
  if (/[([][^)\]]*\b(europe|eur|e)\b/.test(t)) return 'E'
  if (/[([][^)\]]*\b(japan|jpn|jp|j)\b/.test(t)) return 'J'
  return undefined
}

/** Hoja para un disco de 2048 bytes por sector (ISO de Mega CD, v0.75.0) */
export function cueParaIso(nombre: string): string {
  return `FILE "${nombre}" BINARY\r\n  TRACK 01 MODE1/2048\r\n    INDEX 01 00:00:00\r\n`
}

/** Un sector de datos de un disco: de 2048 bytes (ISO) o dentro de uno en bruto de 2352 (`desplazamiento`, 16 o 24) */
async function leerSector(f: File, lba: number, tamSector: number, desplazamiento: number, n = 1): Promise<Uint8Array> {
  if (tamSector === 2048) return new Uint8Array(await f.slice(lba * 2048, (lba + n) * 2048).arrayBuffer())
  const salida = new Uint8Array(n * 2048)
  const bruto = new Uint8Array(await f.slice(lba * tamSector, (lba + n) * tamSector).arrayBuffer())
  for (let i = 0; i < n; i++) salida.set(bruto.subarray(i * tamSector + desplazamiento, i * tamSector + desplazamiento + 2048), i * 2048)
  return salida
}

/**
 * Si un disco arranca como de PlayStation 2 (v0.59.0): el descriptor de volumen (sector 16) dice
 * «PLAYSTATION» y el SYSTEM.CNF de la raíz lleva «BOOT2 =» (los de PlayStation llevan «BOOT =»).
 */
export async function arrancaComoPs2(f: File, tamSector = 2048, desplazamiento = 0): Promise<boolean> {
  try {
    const pvd = await leerSector(f, 16, tamSector, desplazamiento)
    if (String.fromCharCode(...pvd.subarray(1, 6)) !== 'CD001') return false
    if (String.fromCharCode(...pvd.subarray(8, 40)).trim() !== 'PLAYSTATION') return false
    const dv = new DataView(pvd.buffer)
    const raiz = dv.getUint32(156 + 2, true)
    const tamRaiz = Math.min(dv.getUint32(156 + 10, true), 16 * 2048)
    const carpeta = await leerSector(f, raiz, tamSector, desplazamiento, Math.max(1, Math.ceil(tamRaiz / 2048)))
    const dc = new DataView(carpeta.buffer)
    for (let i = 0; i < carpeta.length; ) {
      const largo = carpeta[i]
      // Los registros no cruzan de un sector al siguiente: el resto del sector va a cero
      if (!largo) {
        i = (Math.floor(i / 2048) + 1) * 2048
        continue
      }
      const nombre = String.fromCharCode(...carpeta.subarray(i + 33, i + 33 + carpeta[i + 32])).toUpperCase()
      if (nombre === 'SYSTEM.CNF;1' || nombre === 'SYSTEM.CNF') {
        const lba = dc.getUint32(i + 2, true)
        const tam = Math.min(dc.getUint32(i + 10, true), 2048)
        const cnf = String.fromCharCode(...(await leerSector(f, lba, tamSector, desplazamiento)).subarray(0, tam))
        return /BOOT2\s*=/i.test(cnf)
      }
      i += largo
    }
  } catch {
    /* no se puede leer: no se sabe */
  }
  return false
}

/**
 * De qué consola es un CHD, si lo dice su lista de metadatos: los de DVD («DVD ») son de PlayStation 2
 * (v0.59.0) y los de GD-ROM («CHGD» o «CHGT»), de Dreamcast (v0.87.0). Con un CD («CHT2» o «CHCD») no se
 * sabe sin descomprimirlo.
 */
export async function sistemaDelChd(f: File): Promise<SistemaDisco | undefined> {
  const e = await etiquetaDelChd(f)
  return e === 'DVD ' ? 'ps2' : e === 'CHGD' || e === 'CHGT' ? 'dc' : undefined
}

/** Lo que cabe en un disco de PSP (UMD de dos capas), con margen */
const TAM_UMD = 1_900_000_000

/** Lo que ocupa sin comprimir el disco de un CHD 5; 0 si no se sabe */
async function tamDelChd(f: File): Promise<number> {
  const cab = new DataView(await f.slice(0, 124).arrayBuffer())
  return cab.byteLength === 124 && cab.getUint32(12, false) === 5 ? Number(cab.getBigUint64(32, false)) : 0
}

/** El primer dato de la lista de metadatos de un CHD */
async function etiquetaDelChd(f: File): Promise<string | null> {
  try {
    const cab = new Uint8Array(await f.slice(0, 124).arrayBuffer())
    if (!esChd(cab)) return null
    const dv = new DataView(cab.buffer)
    // CHD 5: tamaño de la cabecera 124 y la posición de los metadatos en el byte 48 (en orden de red)
    if (dv.getUint32(12, false) !== 5) return null
    const posicion = Number(dv.getBigUint64(48, false))
    if (!posicion || posicion + 4 > f.size) return null
    return String.fromCharCode(...new Uint8Array(await f.slice(posicion, posicion + 4).arrayBuffer()))
  } catch {
    return null
  }
}

/**
 * Si un disco en bruto (sectores de 2352 bytes) es de PlayStation (v0.47.0): su descriptor de volumen
 * (sector 16) dice «PLAYSTATION». Los de otras consolas dicen otra cosa o no lo tienen (los de PC
 * Engine empiezan con una pista de música). `modo` es el del primer sector (1 o 2).
 */
export async function pareceDePlayStation(f: File, modo: number): Promise<boolean> {
  const desde = 16 * 2352
  const b = new Uint8Array(await f.slice(desde, desde + 2352).arrayBuffer())
  if (!esSectorCd(b)) return false
  const d = modo === 1 ? 16 : 24
  if (String.fromCharCode(...b.subarray(d + 1, d + 6)) !== 'CD001') return false
  return String.fromCharCode(...b.subarray(d + 8, d + 40)).trim() === 'PLAYSTATION'
}

/** Los discos que faltan entre el 1 y el último (o los que dice el nombre, «Disc 1 of 3») */
export function discosQueFaltan(numeros: number[], total: number | null): number[] {
  const hasta = Math.max(total ?? 0, ...numeros)
  const faltan: number[] = []
  for (let n = 1; n <= hasta; n++) if (!numeros.includes(n)) faltan.push(n)
  return faltan
}

/** Si alguna pista de un CUE lleva la cabecera de Dreamcast al principio (v0.87.0) */
async function algunaDeDreamcast(datos: File[]): Promise<boolean> {
  for (const f of datos.slice(1)) if ((await sistemaDelDisco(f, await cabecera(f))) === 'dc') return true
  return false
}

/** Fichero CDI (v0.87.0): los ocho últimos bytes son su versión (0x80000004, 5 o 6) y dónde está su índice */
export async function esCdi(f: File): Promise<boolean> {
  if (f.size < 16) return false
  const v = new DataView(await f.slice(f.size - 8).arrayBuffer()).getUint32(0, true)
  return v >= 0x80000004 && v <= 0x80000006
}

async function cabecera(f: File, bytes = 48): Promise<Uint8Array> {
  return new Uint8Array(await f.slice(0, bytes).arrayBuffer())
}

/** Nombres de la copia: los de siempre con un disco; con varios, «disco2-pista1.bin», «disco2.cue»… */
function montarGrupo(partes: { numero: number | null; suelto: DiscoSuelto }[], desde?: Consola): GrupoDisco {
  const varios = partes.length > 1
  // GameCube y PSP, por su cabecera; PBP, de PlayStation; la ISO, de PlayStation 2. Los CHD de CD, sin
  // saber de qué consola son, van a la de la biblioteca (PlayStation 2 desde la v0.59.0)
  const sistema: SistemaDisco = partes.some((p) => p.suelto.tipo === 'gc' || p.suelto.tipo === '3ds')
    ? partes[0].suelto.tipo === '3ds'
      ? 'n3ds'
      : 'gc'
    : partes.some((p) => p.suelto.tipo === 'psp')
      ? 'psp'
      : partes.some((p) => p.suelto.tipo === 'pbp')
        ? 'psx'
        : partes.some((p) => p.suelto.tipo === 'iso')
          ? 'ps2'
          : (partes.find((p) => p.suelto.sistema)?.suelto.sistema ?? (desde === 'saturn' || desde === 'ps2' || desde === 'mcd' || desde === 'dc' ? desde : 'psx'))
  const datos: File[] = []
  const nombres: string[] = []
  const textos: FicheroEscrito[] = []
  const principales: string[] = []
  const porDisco: number[] = []
  partes.forEach(({ suelto: p }, i) => {
    const r = nombresDeParte(p, varios ? `disco${i + 1}` : 'disco', varios)
    porDisco.push(r.datos.length)
    datos.push(...r.datos)
    nombres.push(...r.nombres)
    if (r.texto) textos.push(r.texto)
    if (r.sbi) textos.push(r.sbi)
    principales.push(r.principal)
  })
  if (varios) textos.push({ nombre: 'discos.m3u', contenido: principales.join('\n') + '\n' })
  const primero = numeroDeDisco(partes[0].suelto.nombreFichero)
  const numerados = partes.every((p) => p.numero !== null)
  const suelto = partes[0].suelto
  const deGc = suelto.tipo === 'gc'
  return {
    nombre: deGc ? nombreDeDiscoGc(numerados ? { ...suelto, nombreFichero: `${primero.base}.x` } : suelto) : suelto.tipo === 'psp' ? nombreDeDiscoPsp(suelto) : suelto.tipo === '3ds' ? nombreDeJuego3ds(suelto) : nombreDesdeFichero(varios || numerados ? `${primero.base}.x` : suelto.nombreFichero),
    nombreFichero: partes[0].suelto.nombreFichero,
    datos,
    nombres,
    textos,
    principal: varios ? 'discos.m3u' : principales[0],
    discos: partes.length,
    lista: principales,
    numeros: numerados ? partes.map((p) => p.numero!) : [],
    base: !numerados ? null : deGc && suelto.serie ? baseGc(suelto.serie) : claveBase(primero.base),
    total: Math.max(0, ...partes.map((p) => numeroDeDisco(p.suelto.nombreFichero).de ?? 0)) || null,
    sistema,
    dudosos: partes.filter((p) => p.suelto.sistema !== undefined && p.suelto.sistema !== sistema).map((p) => p.suelto.nombreFichero),
    partes: numerados ? partes.map((p) => ({ numero: p.numero!, suelto: p.suelto })) : deGc && !varios ? [{ numero: numeroGc(suelto.nombreFichero, suelto.numeroGc), suelto }] : [],
    porDisco,
    // Mega CD (v0.75.0): la del primer disco o, en un CHD, la que diga su nombre
    ...(sistema === 'mcd' ? { region: partes[0].suelto.region ?? regionPorNombre(partes[0].suelto.nombreFichero) } : {}),
    ...(suelto.titulo ? { titulo: suelto.titulo } : {}),
    ...(suelto.serie ? { serie: suelto.serie } : {}),
    ...(suelto.new3ds ? { new3ds: true } : {}),
    ...(suelto.ps2OPsp ? { ps2OPsp: true as const } : {}),
  }
}

/**
 * Nombre de un disco de GameCube en la biblioteca: el del fichero, que suele llevar la región y es el
 * que encuentra la carátula («F-Zero GX (USA)»), salvo si no dice nada del juego («GFZE01.iso»,
 * «game.iso», «disco.rvz»): entonces, el de la cabecera.
 */
export function nombreDeDiscoGc(d: { nombreFichero: string; titulo?: string; serie?: string }): string {
  const nombre = nombreDesdeFichero(d.nombreFichero)
  const generico = /^(?=.*\d)[a-z0-9]{6}$/i.test(nombre) || /^(game|juego|disco|disc|image|imagen|gc|gamecube)[\s_\-]*\d*$/i.test(nombre) || (!!d.serie && nombre.toUpperCase() === d.serie)
  return generico && d.titulo ? d.titulo : nombre
}

/**
 * Separa los discos (PlayStation y, desde la v0.54.0, Saturn) del resto de ficheros elegidos. `desde`,
 * la consola de la biblioteca en la que se añaden: decide la de los CHD, que no se pueden leer sin
 * descomprimirlos. Cada CUE se junta con sus BIN
 * (por el nombre, sin mayúsculas); si falta alguno, el disco va a `incompletos`. Un BIN sin CUE es un
 * disco si empieza como un sector de CD (si no, puede ser un juego de Mega Drive). Los discos de un
 * mismo juego («(Disc 1)», «(Disc 2)»…) se juntan en uno (v0.38.0).
 */
export async function agruparDiscos(
  ficheros: File[],
  desde?: Consola,
): Promise<{ discos: GrupoDisco[]; resto: File[]; incompletos: string[]; sinHoja: string[]; sbis: File[]; rechazados: { nombre: string; motivo: string }[] }> {
  const sueltos: DiscoSuelto[] = []
  const incompletos: string[] = []
  // Discos que se reconocen pero la app no abre (de Wii), con el motivo
  const rechazados: { nombre: string; motivo: string }[] = []
  const sinHoja: string[] = []
  const usados = new Set<File>()
  // Los .sbi (v0.51.5) van con el disco del mismo nombre; los que no tienen disco aquí, aparte, para
  // añadirlos a un juego que ya está
  const sbis = ficheros.filter((f) => extensionDe(f.name) === 'sbi')
  sbis.forEach((f) => usados.add(f))
  // Sin mayúsculas y con las tildes en la misma forma (v0.43.2): Archivos da «é» en dos caracteres y
  // la hoja suele llevarla en uno, y el BIN de «Pokémon» no se encontraba
  const clave = (n: string) => n.normalize('NFC').toLowerCase()
  const porNombre = new Map(ficheros.map((f) => [clave(f.name), f]))
  for (const f of ficheros) {
    const hoja = extensionDe(f.name)
    if (hoja !== 'cue' && hoja !== 'gdi') continue
    usados.add(f)
    const texto = await f.text()
    // Dreamcast (v0.87.0): el GDI nombra sus pistas como un CUE; es un formato solo suyo
    const nombres = hoja === 'gdi' ? ficherosDelGdi(texto) : ficherosDelCue(texto)
    const datos = nombres.map((n) => porNombre.get(clave(n)))
    // Un GDI cortado (v0.94.1) dice más pistas de las que nombra: entraba con una menos y la otra salía como otro juego
    const cortado = hoja === 'gdi' && nombres.length < (pistasDelGdi(texto) ?? 0)
    if (!nombres.length || cortado || datos.some((d) => !d)) {
      incompletos.push(f.name)
      // Las pistas que sí están son de este disco (v0.43.2): no se añaden como otro juego con la
      // pista 1 sola (sin música y con otra tarjeta de memoria)
      for (const d of datos) if (d) usados.add(d)
      continue
    }
    datos.forEach((d) => usados.add(d!))
    if (hoja === 'gdi') {
      sueltos.push({ nombreFichero: f.name, tipo: 'gdi', datos: datos as File[], cue: texto, nombresCue: nombres, sistema: 'dc' })
      continue
    }
    // Los CUE de Dreamcast dicen dónde empieza la zona de alta densidad; en los de un CD-R, la cabecera del
    // juego va en la última pista de datos
    if (/^\s*REM\s+HIGH-DENSITY\s+AREA/im.test(texto) || (await algunaDeDreamcast(datos as File[]))) {
      sueltos.push({ nombreFichero: f.name, tipo: 'cue', datos: datos as File[], cue: texto, nombresCue: nombres, sistema: 'dc' })
      continue
    }
    // La primera pista es la de datos: si es música o no dice de qué consola es, se pregunta (v0.47.0)
    const b = await cabecera(datos[0]!)
    const sistema = await sistemaDelDisco(datos[0]!, b)
    const region = sistema === 'mcd' ? await regionDelDiscoMcd(datos[0]!, b) : undefined
    sueltos.push({ nombreFichero: f.name, tipo: 'cue', datos: datos as File[], cue: texto, nombresCue: nombres, sistema, ...(region ? { region } : {}) })
  }
  const resto: File[] = []
  for (const f of ficheros) {
    if (usados.has(f)) continue
    const ext = extensionDe(f.name)
    // Nintendo 3DS (v0.89.0): cartuchos, programas y paquetes, por su cabecera; los cifrados, con su motivo
    if (EXTENSIONES_3DS.includes(ext)) {
      const j = await reconocer3ds(f)
      if (!j) resto.push(f)
      else if ('motivo' in j) rechazados.push({ nombre: f.name, motivo: j.motivo })
      else sueltos.push({ nombreFichero: f.name, tipo: '3ds', extension: j.formato, datos: [j.datos], sistema: 'n3ds', ...(j.titulo ? { titulo: j.titulo } : {}), ...(j.serie ? { serie: j.serie } : {}), ...(j.new3ds ? { new3ds: true } : {}) })
      continue
    }
    // PSP (v0.88.0): ISO o CSO con «PSP GAME» en su descriptor de volumen
    if (ext === 'iso' || ext === 'cso') {
      const psp = await reconocerDiscoPsp(f)
      if (psp) {
        const { formato, ...info } = psp
        sueltos.push({ nombreFichero: f.name, tipo: 'psp', extension: formato, datos: [f], sistema: 'psp', ...info })
        continue
      }
    }
    // GameCube: por la cabecera del disco (ISO, GCM, CISO, RVZ, WIA o GCZ). Los de Wii llevan las mismas
    // extensiones y se rechazan con su motivo
    if (EXTENSIONES_GC.includes(ext)) {
      const gc = await reconocerDiscoGc(f)
      if (gc?.consola === 'wii') {
        rechazados.push({ nombre: f.name, motivo: 'es un disco de Wii, y la app solo abre los de GameCube' })
        continue
      }
      if (gc) {
        sueltos.push({ nombreFichero: f.name, tipo: 'gc', extension: ext === 'gcm' ? 'gcm' : gc.formato, datos: [f], sistema: 'gc', ...(gc.nombre ? { titulo: gc.nombre } : {}), ...(gc.id ? { serie: gc.id } : {}), numeroGc: gc.numero })
        continue
      }
      if (ext !== 'iso') {
        resto.push(f)
        continue
      }
    }
    // CDI de Dreamcast (v0.87.0): se reconoce por la marca de su final
    if (ext === 'cdi' && (await esCdi(f))) {
      sueltos.push({ nombreFichero: f.name, tipo: 'cdi', datos: [f], sistema: 'dc' })
      continue
    }
    // PlayStation 2 (v0.59.0): ISO (sectores de 2048 bytes). Si no arranca como de PlayStation 2, se pregunta
    if (ext === 'iso') {
      // Mega CD (v0.75.0): la pista de datos en una ISO, con su cabecera al principio; se abre con una hoja
      const b = await cabecera(f)
      if ((await sistemaDelDisco(f, b)) === 'mcd') {
        sueltos.push({ nombreFichero: f.name, tipo: 'cue', datos: [f], cue: cueParaIso(f.name), nombresCue: [f.name], sistema: 'mcd', region: await regionDelDiscoMcd(f, b) })
        continue
      }
      sueltos.push({ nombreFichero: f.name, tipo: 'iso', datos: [f], sistema: (await arrancaComoPs2(f)) ? 'ps2' : null })
      continue
    }
    if (ext === 'chd' || ext === 'bin' || ext === 'pbp') {
      const b = await cabecera(f)
      if (esChd(b)) {
        // Un CHD de DVD es de PlayStation 2 y uno de GD-ROM, de Dreamcast; uno de CD, de la consola de la biblioteca
        const sistema = await sistemaDelChd(f)
        // Desde la biblioteca de PSP (v0.88.0): los suyos también son de DVD y comprimidos no se distinguen
        if (desde === 'psp' && sistema !== 'dc') {
          sueltos.push({ nombreFichero: f.name, tipo: 'psp', extension: 'chd', datos: [f], sistema: 'psp' })
          continue
        }
        // Desde el inicio o desde otra consola, uno de DVD se pregunta (v0.94.1: iba a PlayStation 2 y uno de PSP no
        // arrancaba), salvo si no cabe en un disco de PSP
        const duda = sistema === 'ps2' && desde !== 'ps2' && (await tamDelChd(f)) <= TAM_UMD
        sueltos.push({ nombreFichero: f.name, tipo: 'chd', datos: [f], ...(sistema ? { sistema } : {}), ...(duda ? { ps2OPsp: true as const } : {}) })
        continue
      }
      if (esPbp(b)) {
        // PBP (v0.88.0): de PSP o un clásico de PlayStation, según su categoría; si no la dice, la de la biblioteca
        const info = await reconocerPbp(f)
        if (info ? info.consola === 'psp' : desde === 'psp') {
          sueltos.push({ nombreFichero: f.name, tipo: 'psp', extension: 'pbp', datos: [f], sistema: 'psp', ...(info?.titulo ? { titulo: info.titulo } : {}), ...(info?.serie ? { serie: info.serie } : {}) })
          continue
        }
        sueltos.push({ nombreFichero: f.name, tipo: 'pbp', datos: [f] })
        continue
      }
      // Una pista suelta («Juego (Track 1).bin») es parte de un disco con varias: sin su hoja no se
      // sabe cuáles son ni en qué orden (v0.43.2; antes la pista 1 entraba sola como otro juego)
      if (ext === 'bin' && /\(track\s*\d+\)/i.test(f.name)) {
        sinHoja.push(f.name)
        continue
      }
      if (esSectorCd(b)) {
        const sistema = await sistemaDelDisco(f, b)
        const region = sistema === 'mcd' ? await regionDelDiscoMcd(f, b) : undefined
        sueltos.push({ nombreFichero: f.name, tipo: 'cue', datos: [f], cue: cueParaBin(f.name, b[15]), nombresCue: [f.name], sistema, ...(region ? { region } : {}) })
        continue
      }
    }
    resto.push(f)
  }
  const sinExtension = (n: string) => n.normalize('NFC').toLowerCase().replace(/\.[^.]+$/, '')
  const sbisSueltos: File[] = []
  for (const f of sbis) {
    const d = sueltos.find((x) => sinExtension(x.nombreFichero) === sinExtension(f.name))
    if (d) d.sbi = new Uint8Array(await f.arrayBuffer())
    else sbisSueltos.push(f)
  }
  // Los discos con número y el mismo nombre de juego van juntos, en orden; el resto, cada uno solo
  const juntos = new Map<string, { numero: number; disco: DiscoSuelto }[]>()
  const discos: GrupoDisco[] = []
  const deGc: DiscoSuelto[] = []
  for (const d of sueltos) {
    const { base, numero } = numeroDeDisco(d.nombreFichero)
    // Play! no cambia de disco: los de PlayStation 2 van cada uno solo (v0.59.0), también los CHD de CD
    // añadidos desde su biblioteca (v0.60.0: juntos, se abría una lista de discos que Play! no sabe arrancar)
    const dePs2 = d.sistema === 'ps2' || d.tipo === 'iso' || (d.tipo === 'chd' && !d.sistema && desde === 'ps2')
    // GameCube (v0.175.0): por el código del juego y el número de disco de la cabecera, más abajo
    if (d.tipo === 'gc') {
      deGc.push(d)
      continue
    }
    // PSP y 3DS: cada disco solo
    if (numero === null || dePs2 || d.tipo === 'psp' || d.tipo === '3ds') {
      discos.push(montarGrupo([{ numero: null, suelto: d }], desde))
      continue
    }
    const clave = claveBase(base)
    if (!juntos.has(clave)) juntos.set(clave, [])
    juntos.get(clave)!.push({ numero, disco: d })
  }
  for (const lista of juntos.values()) {
    // El mismo disco elegido dos veces cuenta una
    const unicos = lista.sort((a, b) => a.numero - b.numero).filter((x, k, l) => k === 0 || l[k - 1].numero !== x.numero)
    discos.push(montarGrupo(unicos.map((x) => ({ numero: x.numero, suelto: x.disco })), desde))
  }
  for (const partes of agruparGc(deGc)) discos.push(montarGrupo(partes, desde))
  return { discos, resto, incompletos, sinHoja, sbis: sbisSueltos, rechazados }
}

/**
 * Los discos de GameCube, por juegos (v0.175.0): los que tienen el mismo código y distinto número de disco en la
 * cabecera van juntos, se llamen como se llamen. Si la cabecera no los distingue, por el número del nombre. Dos copias
 * del mismo disco (dos versiones, o una modificada) siguen siendo dos juegos, y uno que va solo no lleva número salvo si
 * su cabecera dice que no es el primero («Demo Disc 5» no es el quinto de nada)
 */
function agruparGc(discos: DiscoSuelto[]): { numero: number | null; suelto: DiscoSuelto }[][] {
  const porJuego = new Map<string, DiscoSuelto[]>()
  for (const d of discos) {
    const clave = d.serie ? baseGc(d.serie) : claveBase(numeroDeDisco(d.nombreFichero).base)
    porJuego.set(clave, [...(porJuego.get(clave) ?? []), d])
  }
  const grupos: { numero: number | null; suelto: DiscoSuelto }[][] = []
  for (const lista of porJuego.values()) {
    const porCabecera = lista.some((d) => (d.numeroGc ?? 1) > 1)
    if (!porCabecera && new Set(lista.map((d) => numeroDeDisco(d.nombreFichero).numero).filter((n) => n !== null)).size < 2) {
      grupos.push(...lista.map((suelto) => [{ numero: null, suelto }]))
      continue
    }
    const juntos = new Map<number, DiscoSuelto>()
    for (const d of lista) {
      const numero = porCabecera ? (d.numeroGc ?? 1) : numeroDeDisco(d.nombreFichero).numero
      if (numero === null || juntos.has(numero)) grupos.push([{ numero, suelto: d }])
      else juntos.set(numero, d)
    }
    if (juntos.size) grupos.push([...juntos].sort((a, b) => a[0] - b[0]).map(([numero, suelto]) => ({ numero, suelto })))
  }
  return grupos
}

/**
 * Si un fichero que no es un disco se puede leer entero a la memoria para ver qué juego es (v0.43.2).
 * Las imágenes de disco que la app no abre (.iso, .img) y los .bin de más de 64 MB (un cartucho de Mega
 * Drive no pasa de 8) no se leen: 700 MB de golpe en la memoria cerraban la app solo para decir «no reconocido».
 */
export function seLeeEntero(nombre: string, tam: number): boolean {
  const ext = extensionDe(nombre)
  if (ext === 'iso' || ext === 'cso' || ext === 'img' || ext === 'cdi' || ext === 'raw' || EXTENSIONES_GC.includes(ext) || EXTENSIONES_3DS.includes(ext)) return false
  if (ext === 'bin') return tam <= 64 * 1024 * 1024
  return tam <= 640 * 1024 * 1024
}

/** Extensiones que son siempre un disco o un programa que la app no lee dentro de un .zip */
const DE_DISCO_EN_ZIP = new Set(['iso', 'cso', 'chd', 'cue', 'gdi', 'cdi', 'pbp', 'img', 'mdf', 'gcm', 'ciso', 'rvz', 'wia', 'gcz', ...EXTENSIONES_3DS])

/** Si un .zip lleva dentro un disco (v0.94.1), mirando solo su índice */
export async function discoEnZip(leer: LeerTrozo, tam: number): Promise<boolean> {
  const dentro = await indiceZip(leer, tam).catch(() => null)
  return !!dentro?.some((e) => {
    const ext = extensionDe(e.nombre.split('/').pop()!)
    return DE_DISCO_EN_ZIP.has(ext) || (ext === 'bin' && e.tam > 64 * 1024 * 1024)
  })
}

/** Ficheros con los que se guarda un disco en su carpeta, y cuál se abre */
export function ficherosDeGrupo(g: GrupoDisco): { nombres: string[]; principal: string } {
  return { nombres: [...g.nombres, ...g.textos.map((t) => t.nombre)], principal: g.principal }
}

/**
 * El fichero de cada disco de un juego, en orden. Los guardados antes de la v0.47.0 no lo llevan: con
 * varios, son «disco1.cue», «disco2.chd»…; con uno, el principal.
 */
export function listaDeDiscos(d: Disco): string[] {
  if (d.lista?.length) return d.lista
  if (!d.principal.endsWith('.m3u')) return [d.principal]
  const lista: string[] = []
  for (let i = 1; i <= (d.discos ?? 0); i++) {
    const f = d.ficheros.find((x) => new RegExp(`^disco${i}\\.(cue|gdi|chd|pbp|iso|cdi|gcm|ciso|rvz|wia|gcz)$`).test(x))
    if (f) lista.push(f)
  }
  return lista
}

/**
 * El número de cada disco de un juego guardado y su nombre sin él, si el fichero llevaba número
 * («Juego (Disc 1).cue»). Antes de la v0.47.0 no se guardaban: se toman del nombre del primer disco y
 * se cuentan seguidos.
 */
export function numerosDeDisco(d: Disco, nombreFichero: string): { base: string; numeros: number[] } | null {
  const { base, numero } = numeroDeDisco(nombreFichero)
  if (d.numeros?.length) {
    // El nombre del juego, del fichero si lleva número (v0.51.8): el guardado pudo salir de un
    // reconocimiento anterior («Juego (Disc 2) 2» guardó «juego 2» y sus otros discos no se juntaban)
    const b = numero !== null && !d.base?.startsWith('gc:') ? claveBase(base) : d.base
    return b ? { base: b, numeros: d.numeros } : null
  }
  if (numero === null) return null
  return { base: claveBase(base), numeros: listaDeDiscos(d).map((_, i) => numero + i) }
}

/**
 * El fichero del disco con que se guardó un estado (v0.47.0). Los guardados cuando el juego tenía un
 * solo disco no lo llevan: si después se le juntaron otros (añadidos otro día o con «Juntar los
 * discos»), son del disco que ya tenía, que en su carpeta se sigue llamando «disco.cue» o «disco.chd»
 * (v0.51.8; antes se cargaban con el disco que estuviera puesto).
 */
export function discoDelEstado(d: Disco, marcado: string | undefined): string | undefined {
  if (marcado) return marcado
  const lista = listaDeDiscos(d)
  return lista.length > 1 ? lista.find((f) => /^disco\.[^.]+$/i.test(f)) : undefined
}

/** Lo que hay que copiar y cómo queda el disco al añadir discos a un juego que ya está (v0.47.0) */
export interface PlanJuntar {
  datos: File[]
  nombres: string[]
  textos: FicheroEscrito[]
  /** El disco del juego con los nuevos dentro (sin cambiar de carpeta) */
  disco: Disco
  /** Los números de disco que se añaden y los que ya estaban (no se copian) */
  anadidos: number[]
  yaEstaban: number[]
}

/**
 * Añadir a un juego guardado los discos de otro día (v0.47.0): los nuevos van a la misma carpeta con
 * nombres que no chocan («disco-n2.cue»), la lista .m3u se escribe de nuevo en orden y el disco que
 * estaba puesto sigue puesto. El juego conserva su identificador: su tarjeta de memoria y sus estados
 * siguen siendo suyos. Sin nada nuevo, `null`.
 */
export function planJuntar(d: Disco, nombreFichero: string, g: GrupoDisco): PlanJuntar | null {
  const antes = numerosDeDisco(d, nombreFichero)
  if (!antes || !g.partes.length) return null
  const lista = listaDeDiscos(d)
  const actual = lista[d.actual ?? 0]
  const entradas = lista.map((fichero, i) => ({ numero: antes.numeros[i], fichero }))
  const ocupados = new Set(d.ficheros)
  const datos: File[] = []
  const nombres: string[] = []
  const textos: FicheroEscrito[] = []
  const anadidos: number[] = []
  const yaEstaban: number[] = []
  for (const { numero, suelto } of g.partes) {
    if (entradas.some((e) => e.numero === numero)) {
      yaEstaban.push(numero)
      continue
    }
    let prefijo = `disco-n${numero}`
    for (let k = 2; [...ocupados].some((f) => f.startsWith(`${prefijo}.`) || f.startsWith(`${prefijo}-`)); k++) prefijo = `disco-n${numero}-${k}`
    const r = nombresDeParte(suelto, prefijo, true)
    r.nombres.forEach((n) => ocupados.add(n))
    datos.push(...r.datos)
    nombres.push(...r.nombres)
    if (r.texto) textos.push(r.texto)
    if (r.sbi) textos.push(r.sbi)
    entradas.push({ numero, fichero: r.principal })
    anadidos.push(numero)
  }
  if (!anadidos.length) return null
  entradas.sort((a, b) => a.numero - b.numero)
  const nuevaLista = entradas.map((e) => e.fichero)
  // La lista va la última: si la copia falla antes, el juego sigue como estaba
  textos.push({ nombre: 'discos.m3u', contenido: nuevaLista.join('\n') + '\n' })
  const ficheros = [...d.ficheros, ...nombres, ...textos.map((t) => t.nombre)].filter((f, i, l) => l.indexOf(f) === i)
  return {
    datos,
    nombres,
    textos,
    disco: {
      ...d,
      principal: 'discos.m3u',
      ficheros,
      discos: nuevaLista.length,
      actual: Math.max(0, nuevaLista.indexOf(actual)),
      lista: nuevaLista,
      numeros: entradas.map((e) => e.numero),
      base: antes.base,
    },
    anadidos,
    yaEstaban,
  }
}

/**
 * A qué juego y disco va un .sbi elegido solo (v0.51.5): al disco con su mismo nombre. Con número
 * («Juego (Disc 2).sbi»), al disco 2 del juego con ese nombre; sin número, al juego de un disco con ese
 * nombre. Devuelve el nombre con que se guarda: el del fichero que abre el núcleo, con .sbi.
 */
export function destinoSbi<J extends { disco?: Disco; nombreFichero: string }>(juegos: J[], nombre: string): { juego: J; sbi: string } | null {
  const { base, numero } = numeroDeDisco(nombre)
  const clave = claveBase(base)
  const conSbi = (juego: J, fichero: string | undefined) => (fichero ? { juego, sbi: fichero.replace(/\.[^.]+$/, '.sbi') } : null)
  const sinExtension = (n: string) => claveBase(n.replace(/\.[^.]+$/, ''))
  for (const j of juegos) {
    if (!j.disco) continue
    // PBP (v0.51.9): con su mismo nombre, el de un disco («disco.sbi»); con número de disco y el nombre
    // del PBP, el de ese disco dentro del PBP («disco_2.sbi»), como lo busca el núcleo
    if (j.disco.principal.endsWith('.pbp')) {
      if (sinExtension(j.nombreFichero) === sinExtension(nombre)) return { juego: j, sbi: nombreSbiPbp(j.disco.principal, 1, 0) }
      if (numero !== null && claveBase(numeroDeDisco(j.nombreFichero).base) === clave) return { juego: j, sbi: j.disco.principal.replace(/\.pbp$/i, `_${numero}.sbi`) }
      continue
    }
    const nd = numerosDeDisco(j.disco, j.nombreFichero)
    if (numero !== null && nd?.base === clave) {
      const i = nd.numeros.indexOf(numero)
      if (i >= 0) return conSbi(j, listaDeDiscos(j.disco)[i])
    }
    if (listaDeDiscos(j.disco).length === 1 && claveBase(j.nombreFichero.replace(/\.[^.]+$/, '')) === claveBase(nombre.replace(/\.[^.]+$/, ''))) return conSbi(j, listaDeDiscos(j.disco)[0])
  }
  return null
}

/**
 * El .sbi que busca el núcleo para el disco puesto de un PBP (v0.51.9): «disco.sbi» con un disco y
 * «disco_N.sbi» con varios dentro del mismo PBP (`opensbifile` de PCSX ReARMed)
 */
export function nombreSbiPbp(principal: string, total: number, actual: number): string {
  return principal.replace(/\.pbp$/i, total > 1 ? `_${actual + 1}.sbi` : '.sbi')
}

/** Si el disco de ese fichero lleva su .sbi (v0.51.5) */
export function tieneSbi(d: Disco, fichero: string): boolean {
  return d.ficheros.includes(fichero.replace(/\.[^.]+$/, '.sbi'))
}

/** Guarda un .sbi en la carpeta de un disco y devuelve el disco con él (v0.51.5) */
export async function anadirSbi(d: Disco, nombre: string, f: File): Promise<Disco> {
  await copiarEnCarpeta(d.carpeta, [], [], [{ nombre, contenido: new Uint8Array(await f.arrayBuffer()) }])
  return { ...d, ficheros: d.ficheros.includes(nombre) ? d.ficheros : [...d.ficheros, nombre] }
}

/* ---- Copia en el iPhone, por el hilo de los discos ---- */

type Respuesta = { progreso: number } | { hecho: { sha1: string; tam: number; porDisco?: string[] } } | { error: string }

/** Carpeta nueva para un disco: no depende del SHA-1, que se sabe al terminar de copiar */
const carpetaNueva = () => `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`

/** Copia ficheros a una carpeta de discos por el hilo de los discos, con el SHA-1 de los datos */
async function copiarEnCarpeta(
  carpeta: string,
  datos: File[],
  nombres: string[],
  textos: FicheroEscrito[],
  alProgreso?: (fraccion: number) => void,
  porDisco?: number[],
  sinSuma?: boolean,
  soloSuma?: boolean,
  conCrc?: boolean,
): Promise<{ sha1: string; tam: number; porDisco?: string[]; crcs?: number[] }> {
  const total = datos.reduce((s, f) => s + f.size, 0)
  const hilo = new Worker(new URL('./discos.worker.ts', import.meta.url), { type: 'module' })
  try {
    return await new Promise<{ sha1: string; tam: number; porDisco?: string[]; crcs?: number[] }>((resolver, rechazar) => {
      hilo.onmessage = (e: MessageEvent<Respuesta>) => {
        if ('progreso' in e.data) alProgreso?.(total ? e.data.progreso / total : 1)
        else if ('hecho' in e.data) resolver(e.data.hecho)
        else rechazar(new Error(e.data.error))
      }
      hilo.onerror = (e) => rechazar(new Error(e.message || 'El hilo de los discos no ha arrancado'))
      hilo.postMessage({ orden: 'copiar', carpeta, ficheros: datos.map((f, i) => ({ fichero: f, nombre: nombres[i] })), textos, porDisco, sinSuma, soloSuma, conCrc })
    })
  } finally {
    hilo.terminate()
  }
}

/**
 * Copia un juego de PS Vita (v0.94.0), ya comprobado, a un solo fichero de su carpeta, sin comprimir. El
 * identificador sale del código del juego: la partida vale aunque se vuelva a añadir desde otra copia
 */
export async function copiarJuegoVita(ficheros: File[], alProgreso?: (fraccion: number) => void): Promise<{ disco: Disco; sha1: string; tam: number }> {
  const carpeta = carpetaNueva()
  const hilo = new Worker(new URL('./discos.worker.ts', import.meta.url), { type: 'module' })
  try {
    const r = await new Promise<{ sha1: string; tam: number }>((resolver, rechazar) => {
      hilo.onmessage = (e: MessageEvent<{ progreso: number; total: number } | { hecho: { sha1: string; tam: number } } | { error: string }>) => {
        if ('progreso' in e.data) alProgreso?.(e.data.total ? e.data.progreso / e.data.total : 1)
        else if ('hecho' in e.data) resolver(e.data.hecho)
        else rechazar(new Error(e.data.error))
      }
      hilo.onerror = (e) => rechazar(new Error(e.message || 'El hilo de los discos no ha arrancado'))
      hilo.postMessage({ orden: 'vita', carpeta, ficheros, rutas: ficheros.map(rutaDe) })
    })
    return { disco: { carpeta, principal: PAQUETE_VITA, ficheros: [PAQUETE_VITA] }, ...r }
  } catch (e) {
    await borrarCarpetaDisco(carpeta).catch(() => undefined)
    throw e
  } finally {
    hilo.terminate()
  }
}

/** Rehace con los ficheros del juego los de una traducción y los deja en su carpeta (v0.185.0). Si falla, no deja nada */
export async function traducirJuegoVita(d: Disco, fichero: File, nombre: string, alProgreso?: (fraccion: number) => void): Promise<{ nombre: string; tam: number }> {
  const hilo = new Worker(new URL('./discos.worker.ts', import.meta.url), { type: 'module' })
  try {
    return await new Promise((resolver, rechazar) => {
      hilo.onmessage = (e: MessageEvent<{ progreso: number; total: number } | { hecho: { nombre: string; tam: number } } | { error: string }>) => {
        if ('progreso' in e.data) alProgreso?.(e.data.total ? e.data.progreso / e.data.total : 1)
        else if ('hecho' in e.data) resolver(e.data.hecho)
        else rechazar(new Error(e.data.error))
      }
      hilo.onerror = (e) => rechazar(new Error(e.message || 'El hilo de los discos no ha arrancado'))
      hilo.postMessage({ orden: 'traducir', carpeta: d.carpeta, fichero, nombre })
    })
  } catch (e) {
    await borrarFicherosDelDisco(d.carpeta, [nombre])
    throw e
  } finally {
    hilo.terminate()
  }
}

/**
 * Copia un disco a su carpeta, con el SHA-1 de sus datos (los BIN o el CHD, no la hoja). Si falla a
 * medias, no deja la carpeta.
 */
export async function copiarDisco(g: GrupoDisco, alProgreso?: (fraccion: number) => void): Promise<{ disco: Disco; sha1: string; tam: number; porDisco?: string[] }> {
  const carpeta = carpetaNueva()
  try {
    // Con varios discos, también el SHA-1 de cada uno (v0.51.9): el de un juego juntado es el de su primer disco
    const r = await copiarEnCarpeta(carpeta, g.datos, g.nombres, g.textos, alProgreso, g.porDisco.length > 1 ? g.porDisco : undefined)
    return { disco: discoDelGrupo(g, carpeta), ...r }
  } catch (e) {
    await borrarCarpetaDisco(carpeta).catch(() => undefined)
    throw e
  }
}

/** El SHA-1 de un disco sin copiarlo (v0.125.0): para tener el juego en la biblioteca y su fichero en iCloud */
export async function sumaDeDisco(g: GrupoDisco, alProgreso?: (fraccion: number) => void): Promise<{ sha1: string; tam: number; porDisco?: string[] }> {
  return copiarEnCarpeta('', g.datos, g.nombres, [], alProgreso, g.porDisco.length > 1 ? g.porDisco : undefined, false, true)
}

/** El SHA-1 de unos ficheros seguidos, sin copiarlos (v0.136.0) */
export async function sumaDeFicheros(ficheros: File[], alProgreso?: (fraccion: number) => void): Promise<string> {
  return (await copiarEnCarpeta('', ficheros, ficheros.map((f) => f.name), [], alProgreso, undefined, false, true)).sha1
}

/** El CRC-32 de unos ficheros, para ponerlos en un .zip sin copiarlos (v0.136.0) */
export async function crcDeFicheros(ficheros: File[], alProgreso?: (fraccion: number) => void): Promise<number[]> {
  return (await copiarEnCarpeta('', ficheros, ficheros.map((f) => f.name), [], alProgreso, undefined, true, true, true)).crcs!
}

/** El disco de un grupo, guardado en esa carpeta */
function discoDelGrupo(g: GrupoDisco, carpeta: string): Disco {
  if (g.disco) return { ...g.disco, carpeta }
  const { nombres, principal } = ficherosDeGrupo(g)
  const disco: Disco = { carpeta, principal, ficheros: nombres, ...(g.discos > 1 ? { discos: g.discos, actual: 0, lista: g.lista } : {}) }
  if (g.base) Object.assign(disco, { numeros: g.numeros, base: g.base })
  return disco
}

/** El disco de un grupo como lo dejaría `copiarDisco`, con sus ficheros, sin copiarlos (v0.136.0): para jugar desde iCloud */
export function discoSinCopiar(g: GrupoDisco, carpeta: string): { disco: Disco; ficheros: File[] } {
  const ficheros = [...g.datos.map((f, i) => new File([f], g.nombres[i])), ...g.textos.map((t) => new File([t.contenido as BlobPart], t.nombre))]
  return { disco: discoDelGrupo(g, carpeta), ficheros }
}

/* ---- Cómo estaba un disco, para los juegos en iCloud (v0.136.0) ---- */

const ES_TEXTO = /\.(cue|gdi|m3u|sbi)$/i
const deTexto = (c: string | Uint8Array): string => (typeof c === 'string' ? c : new TextDecoder().decode(c))
const sbiDe = (fichero: string) => fichero.replace(/\.[^.]+$/, '.sbi')

/** Cuántas pistas dicen las hojas de un disco: un .bin suelto lleva una inventada, sin las de música */
function pistasDe(textos: FicheroEscrito[]): number {
  let n = 0
  for (const t of textos) {
    if (/\.cue$/i.test(t.nombre)) n += deTexto(t.contenido).match(/^\s*TRACK\s+\d+/gim)?.length ?? 0
    else if (/\.gdi$/i.test(t.nombre)) n += ficherosDelGdi(deTexto(t.contenido)).length
  }
  return n
}
const textosDe = (f: FormaDisco): FicheroEscrito[] => f.textos.map((t) => ({ nombre: t.nombre, contenido: new Uint8Array(t.datos) }))
export const pistasDeForma = (f: FormaDisco): number => pistasDe(textosDe(f))
export const pistasDeGrupo = (g: GrupoDisco): number => pistasDe(g.textos)

/** Cómo está un disco que está en la app, y sus ficheros de datos en el orden en que se eligen */
export async function formaDelDisco(d: Disco): Promise<{ forma: FormaDisco; datos: File[] }> {
  const { carpeta: _c, ...disco } = d
  const todos = new Map((await ficherosDelDisco(d)).map((f, i) => [d.ficheros[i], f]))
  const textos: FormaDisco['textos'] = []
  for (const [nombre, f] of todos) if (ES_TEXTO.test(nombre)) textos.push({ nombre, datos: await f.arrayBuffer() })
  const hoja = (n: string) => new TextDecoder().decode(textos.find((t) => t.nombre === n)?.datos)
  const orden = new Set<string>()
  for (const p of listaDeDiscos(d)) for (const n of /\.cue$/i.test(p) ? ficherosDelCue(hoja(p)) : /\.gdi$/i.test(p) ? ficherosDelGdi(hoja(p)) : [p]) orden.add(n)
  for (const n of todos.keys()) if (!ES_TEXTO.test(n)) orden.add(n)
  const datos = [...orden].map((n) => ({ nombre: n, f: todos.get(n) }))
  if (datos.some((x) => !x.f)) throw new Error('Falta un fichero del disco en la app.')
  return { forma: { disco, datos: datos.map((x) => ({ nombre: x.nombre, tam: x.f!.size })), textos }, datos: datos.map((x) => x.f!) }
}

/** Cómo quedaría en la app un disco elegido */
export function formaDelGrupo(g: GrupoDisco): FormaDisco {
  const { carpeta: _c, ...disco } = discoDelGrupo(g, '')
  return {
    disco,
    datos: g.datos.map((f, i) => ({ nombre: g.nombres[i], tam: f.size })),
    textos: g.textos.map((t) => ({ nombre: t.nombre, datos: (typeof t.contenido === 'string' ? new TextEncoder().encode(t.contenido) : t.contenido.slice()).buffer as ArrayBuffer })),
  }
}

/**
 * Un disco elegido, con la forma que tenía en la app. Si son los mismos ficheros (por su tamaño; que sean los suyos se
 * mira aparte, por el SHA-1), queda exactamente igual. Si no (faltan discos o la hoja de ahora dice más pistas), se
 * queda como viene, con los .sbi que tenía cada disco
 */
export function conForma(g: GrupoDisco, forma: FormaDisco | undefined): GrupoDisco {
  if (!forma) return g
  const suyos = textosDe(forma)
  const lista = listaDeDiscos({ ...forma.disco, carpeta: '' })
  const numeros = forma.disco.numeros
  /** El disco de antes que es este de ahora: por su número o, si no lo llevan, por su sitio */
  const deAntes = (i: number): string | undefined => (numeros && g.numeros.length ? lista[numeros.indexOf(g.numeros[i])] : lista.length === g.lista.length ? lista[i] : undefined)
  const iguales = g.datos.length === forma.datos.length && g.datos.every((f, i) => f.size === forma.datos[i].tam)
  if (iguales && lista.length === g.lista.length && pistasDe(g.textos) <= pistasDe(suyos)) {
    // Los .sbi que vienen ahora y no tenía
    const nuevos = g.lista.flatMap((p, i) => {
      const sbi = g.textos.find((t) => t.nombre === sbiDe(p))
      const nombre = sbiDe(lista[i])
      return sbi && !suyos.some((t) => t.nombre === nombre) ? [{ nombre, contenido: sbi.contenido }] : []
    })
    const disco = { ...forma.disco, ficheros: [...forma.disco.ficheros, ...nuevos.map((n) => n.nombre)] }
    return { ...g, nombres: forma.datos.map((d) => d.nombre), textos: [...suyos, ...nuevos], principal: disco.principal, lista, disco }
  }
  const sbis = g.lista.flatMap((p, i) => {
    const antes = deAntes(i)
    const sbi = antes && suyos.find((t) => t.nombre === sbiDe(antes))
    return sbi && !g.textos.some((t) => t.nombre === sbiDe(p)) ? [{ nombre: sbiDe(p), contenido: sbi.contenido }] : []
  })
  return sbis.length ? { ...g, textos: [...g.textos, ...sbis] } : g
}

/**
 * Copia los discos nuevos de un plan a la carpeta del juego (v0.47.0). Si falla, quita solo lo nuevo
 * (la lista .m3u se escribe la última); lo que ya tenía el juego no se toca.
 */
export async function copiarPlanJuntar(plan: PlanJuntar, alProgreso?: (fraccion: number) => void): Promise<{ sha1: string; tam: number }> {
  const listaAntes = await leerTextoDelDisco(plan.disco.carpeta, 'discos.m3u')
  try {
    return await copiarEnCarpeta(plan.disco.carpeta, plan.datos, plan.nombres, plan.textos, alProgreso)
  } catch (e) {
    await borrarFicherosDelDisco(plan.disco.carpeta, [...plan.nombres, ...plan.textos.map((t) => t.nombre).filter((n) => n !== 'discos.m3u')])
    if (listaAntes !== null) await copiarEnCarpeta(plan.disco.carpeta, [], [], [{ nombre: 'discos.m3u', contenido: listaAntes }]).catch(() => undefined)
    throw e
  }
}

/** Quita unos ficheros de la carpeta de un disco (los que se copiaron de más) */
/** Los packs de texturas de esa carpeta que no son el que está puesto: intentos que se cortaron (v0.104.0) */
export async function borrarPacksAMedias(carpeta: string, puestos: string[] = []): Promise<number> {
  const c = await (await raizDiscos()).getDirectoryHandle(carpeta).catch(() => null)
  if (!c) return 0
  const sobran: string[] = []
  for await (const [n] of (c as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) if (/^texturas-\w+\.zip$/.test(n) && !puestos.includes(n)) sobran.push(n)
  for (const n of sobran) await c.removeEntry(n).catch(() => undefined)
  return sobran.length
}

export async function borrarFicherosDelDisco(carpeta: string, nombres: string[]): Promise<void> {
  const c = await (await raizDiscos()).getDirectoryHandle(carpeta).catch(() => null)
  if (!c) return
  for (const n of nombres) await c.removeEntry(n).catch(() => undefined)
}

async function leerTextoDelDisco(carpeta: string, nombre: string): Promise<string | null> {
  try {
    const c = await (await raizDiscos()).getDirectoryHandle(carpeta)
    return await (await (await c.getFileHandle(nombre)).getFile()).text()
  } catch {
    return null
  }
}

async function raizDiscos(): Promise<FileSystemDirectoryHandle> {
  const raiz = await navigator.storage.getDirectory()
  return raiz.getDirectoryHandle(CARPETA_DISCOS, { create: true })
}

export async function borrarCarpetaDisco(carpeta: string): Promise<void> {
  const raiz = await raizDiscos()
  await raiz.removeEntry(carpeta, { recursive: true }).catch((e: DOMException) => {
    if (e?.name !== 'NotFoundError') throw e
  })
}

/**
 * Borra las carpetas de discos que ya no son de ningún juego (v0.37.0). Al quitar un juego, el disco
 * se queda hasta aquí para que «Deshacer» lo recupere; se llama al abrir la app. No toca las carpetas
 * de hace menos de una hora, por si hay una copia en marcha.
 */
export async function limpiarDiscosHuerfanos(enUso: Set<string>, ahora = Date.now()): Promise<number> {
  if (!navigator.storage?.getDirectory) return 0
  const raiz = await raizDiscos()
  let borradas = 0
  for await (const [nombre] of (raiz as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) {
    if (enUso.has(nombre)) continue
    const creada = parseInt(nombre.slice(1, 9), 36)
    if (Number.isFinite(creada) && ahora - creada < 3_600_000) continue
    await borrarCarpetaDisco(nombre)
    borradas++
  }
  return borradas
}

/**
 * Borra de la carpeta de cada juego lo que no es suyo (v0.94.1): una copia que se cortó al cerrarse la app (un pack de
 * texturas o un disco añadido) ocupaba su sitio sin que se viera hasta quitar el juego. Solo lo de hace más de una hora.
 */
export async function limpiarSobrasDeDiscos(discos: { carpeta: string; ficheros: string[] }[], ahora = Date.now()): Promise<number> {
  if (!navigator.storage?.getDirectory) return 0
  const raiz = await raizDiscos()
  let borrados = 0
  for (const d of discos) {
    const carpeta = await raiz.getDirectoryHandle(d.carpeta).catch(() => null)
    if (!carpeta) continue
    const suyos = new Set(d.ficheros)
    // Si no está ni lo suyo, la ficha no describe la carpeta: no se toca nada
    const hay: [string, FileSystemFileHandle][] = []
    for await (const [nombre, h] of (carpeta as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) if (h.kind === 'file') hay.push([nombre, h as FileSystemFileHandle])
    if (!hay.some(([n]) => suyos.has(n))) continue
    for (const [nombre, h] of hay) {
      if (suyos.has(nombre) || FICHEROS_DE_LA_APP.includes(nombre)) continue
      const f = await h.getFile().catch(() => null)
      if (!f || ahora - f.lastModified < 3_600_000) continue
      await carpeta.removeEntry(nombre).then(
        () => borrados++,
        () => undefined,
      )
    }
  }
  return borrados
}

/** Un fichero de la carpeta de un disco que no es del disco (el pack de texturas de PSP, v0.90.0) */
export async function ficheroDelDisco(d: Disco, nombre: string): Promise<File> {
  return (await (await (await raizDiscos()).getDirectoryHandle(d.carpeta)).getFileHandle(nombre)).getFile()
}

/** Copia un fichero grande a la carpeta de un disco, por trozos (v0.90.0). Si falla a medias, no lo deja */
export async function copiarJuntoAlDisco(d: Disco, f: File, nombre: string, alProgreso?: (fraccion: number) => void): Promise<void> {
  try {
    await copiarEnCarpeta(d.carpeta, [f], [nombre], [], alProgreso, undefined, true)
  } catch (e) {
    await borrarFicherosDelDisco(d.carpeta, [nombre])
    throw e
  }
}

/** Los ficheros de un disco, para montarlos en el núcleo (en el hilo del motor). */
export async function ficherosDelDisco(d: Disco): Promise<File[]> {
  const carpeta = await (await raizDiscos()).getDirectoryHandle(d.carpeta)
  return Promise.all(d.ficheros.map(async (n) => (await carpeta.getFileHandle(n)).getFile()))
}
