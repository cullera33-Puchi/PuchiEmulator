/**
 * Trucos (v0.48.0). Los ficheros de trucos del archivo público de libretro (libretro-database,
 * carpeta cht, licencia CC BY-SA 4.0): la app lleva un índice con los nombres
 * (public/trucos/<sistema>.json, `npm run indice:trucos`), busca el juego en el iPhone como con las
 * carátulas y solo descarga el fichero que toca. El usuario también puede escribir sus códigos.
 *
 * Cada núcleo recibe los trucos activos uno a uno (`envios`): la lista se vacía y se vuelve a mandar
 * entera cada vez que cambia algo.
 */
import { buscarEn, elegirAutomatica, palabras, type Candidato } from './caratulas'
import type { Truco } from './almacen'
import { conMotorPropio, leerIniTrucos, ordenesDe, repartirMegaDrive, textoOrdenes } from './codigosTrucos'
import type { Sistema } from './sistemas'

/** Consolas con trucos y su carpeta en el archivo. La DS aplica cada truco una sola vez y no deja quitarlo */
export const CARPETAS_TRUCOS: Partial<Record<Sistema, string>> = {
  gb: 'Nintendo - Game Boy',
  gbc: 'Nintendo - Game Boy Color',
  gba: 'Nintendo - Game Boy Advance',
  nes: 'Nintendo - Nintendo Entertainment System',
  snes: 'Nintendo - Super Nintendo Entertainment System',
  md: 'Sega - Mega Drive - Genesis',
  sms: 'Sega - Master System - Mark III',
  gg: 'Sega - Game Gear',
  // PlayStation (v0.51.0): códigos de GameShark, Game Buster y Xploder, por la versión exacta del disco
  psx: 'Sony - PlayStation',
  // Con el motor de trucos de la app (v0.84.0): GameShark, Action Replay y direcciones de memoria
  n64: 'Nintendo - Nintendo 64',
  saturn: 'Sega - Saturn',
  mcd: 'Sega - Mega-CD - Sega CD',
  // Neo Geo (v0.84.0): del archivo público de FinalBurn Neo, un fichero por romset
  neogeo: 'FBNeo-cheats',
}

export const tieneTrucos = (s: Sistema) => s in CARPETAS_TRUCOS

/**
 * Lo más largo que admite cada núcleo en una llamada y si un código de varias partes («A+B+C») se
 * puede mandar por trozos. Snes9x y Genesis Plus GX copian el código en 256 bytes; FCEUmm, en 1024.
 * Los de Game Boy no tienen tope, pero no se parten: hay códigos que dependen de la línea anterior.
 */
const LIMITES: Partial<Record<Sistema, { largo: number; partir: boolean }>> = {
  snes: { largo: 250, partir: true },
  md: { largo: 250, partir: true },
  sms: { largo: 250, partir: true },
  gg: { largo: 250, partir: true },
  nes: { largo: 1000, partir: true },
}
const SIN_TOPE = 4000

/** Un código limpio: sin espacios a los lados ni saltos de línea (que algunos pegan) */
export function limpiarCodigo(codigo: string): string {
  return codigo
    .trim()
    .replace(/\s*\n\s*/g, '+')
    .replace(/\++/g, '+')
    .replace(/^\+|\+$/g, '')
}

/**
 * Lo que se manda al núcleo por los trucos activos, en orden: cada uno en una llamada o, si es muy
 * largo y la consola lo permite, en varias por sus partes. Los que no caben o no se entienden van a
 * `fuera`. En las consolas con el motor de la app (v0.84.0), ya traducidos a sus órdenes.
 */
export function envios(trucos: Truco[], sistema: Sistema): { codigos: string[]; fuera: Truco[] } {
  const { largo, partir } = LIMITES[sistema] ?? { largo: SIN_TOPE, partir: false }
  const codigos: string[] = []
  const fuera: Truco[] = []
  for (const t of trucos) {
    if (!t.activo) continue
    let c = limpiarCodigo(t.codigo)
    if (!c) continue
    if (conMotorPropio(sistema)) {
      const ordenes = ordenesDe(c, sistema)
      if (ordenes) codigos.push(textoOrdenes(ordenes))
      else fuera.push(t)
      continue
    }
    if (sistema === 'md') {
      const { ordenes, resto } = repartirMegaDrive(c)
      if (ordenes.length) codigos.push(textoOrdenes(ordenes))
      if (!resto) continue
      c = resto
    }
    if (c.length <= largo) {
      codigos.push(c)
      continue
    }
    const partes = c.split('+')
    if (!partir || partes.some((p) => p.length > largo)) {
      fuera.push(t)
      continue
    }
    let trozo = ''
    for (const p of partes) {
      if (trozo && trozo.length + 1 + p.length > largo) {
        codigos.push(trozo)
        trozo = ''
      }
      trozo = trozo ? `${trozo}+${p}` : p
    }
    if (trozo) codigos.push(trozo)
  }
  return { codigos, fuera }
}

/** Valor de una línea «clave = valor» de un fichero .cht, sin comillas */
function valor(v: string): string {
  const t = v.trim()
  if (t.startsWith('"')) {
    const fin = t.lastIndexOf('"')
    return (fin > 0 ? t.slice(1, fin) : t.slice(1)).replace(/\\"/g, '"')
  }
  return t
}

/**
 * Lee un fichero de trucos de libretro (.cht): «cheatN_desc», «cheatN_code» y «cheatN_enable». Los
 * que no tienen código (los de búsqueda en memoria de RetroArch) se dejan fuera.
 */
export function leerCht(texto: string): Truco[] {
  const porNumero = new Map<number, { nombre?: string; codigo?: string; activo?: boolean }>()
  for (const linea of texto.split(/\r?\n/)) {
    const m = /^\s*cheat(\d+)_(desc|code|enable)\s*=\s*(.*)$/.exec(linea)
    if (!m) continue
    const n = Number(m[1])
    const t = porNumero.get(n) ?? {}
    const v = valor(m[3])
    if (m[2] === 'desc') t.nombre = v
    else if (m[2] === 'code') t.codigo = v
    else t.activo = v === 'true'
    porNumero.set(n, t)
  }
  return [...porNumero.entries()]
    .sort((a, b) => a[0] - b[0])
    .filter(([, t]) => t.codigo && limpiarCodigo(t.codigo))
    .map(([n, t]) => ({ nombre: (t.nombre || `Truco ${n + 1}`).slice(0, 120), codigo: t.codigo!.slice(0, SIN_TOPE), activo: false }))
}

/* ---- Índice y búsqueda ---- */

interface Indice {
  carpeta: string
  nombres: string[]
  normalizados: string[][]
  /** PlayStation (v0.51.0): código del disco («SLES02965») y su juego sin el disco («Final Fantasy IX (Europe)») */
  series?: Record<string, string>
}

const indices = new Map<Sistema, Promise<Indice>>()

function cargarIndice(sistema: Sistema): Promise<Indice> {
  let p = indices.get(sistema)
  if (!p) {
    p = fetch(`${import.meta.env.BASE_URL}trucos/${sistema}.json`)
      .then((r) => {
        if (!r.ok) throw new Error('Sin índice de trucos')
        return r.json() as Promise<{ carpeta: string; nombres: string[]; series?: Record<string, string> }>
      })
      .then(({ carpeta, nombres, series }) => ({ carpeta, nombres, normalizados: nombres.map(palabras), series }))
    p.catch(() => indices.delete(sistema))
    indices.set(sistema, p)
  }
  return p
}

/** Un fichero de trucos que puede ser el del juego */
export interface FicheroTrucos extends Candidato {
  carpeta: string
  /** El nombre del juego, si el fichero se llama de otra forma (Neo Geo: el romset) */
  titulo?: string
}

/**
 * Ficheros de trucos parecidos al nombre del juego, del más al menos parecido. Los de Game Boy
 * pueden estar en la carpeta de Game Boy Color y al revés.
 */
export async function buscarTrucos(sistema: Sistema, consulta: string): Promise<FicheroTrucos[]> {
  const sistemas: Sistema[] = sistema === 'gb' ? ['gb', 'gbc'] : sistema === 'gbc' ? ['gbc', 'gb'] : [sistema]
  const lista: FicheroTrucos[] = []
  for (const s of sistemas) {
    const indice = await cargarIndice(s).catch(() => null)
    if (!indice) continue
    lista.push(...buscarEn(indice.nombres, indice.normalizados, consulta, 20).map((c) => ({ ...c, carpeta: indice.carpeta })))
  }
  return lista.sort((a, b) => b.puntos - a.puntos || a.nombre.localeCompare(b.nombre)).slice(0, 20)
}

/* ---- La versión del juego: en Nintendo 64 y Saturn las direcciones cambian con cada una (v0.84.0) ---- */

/**
 * Versión por su país: U (América), E (Europa), J (Japón) y las que salieron en un solo país, que son otro
 * cartucho: S (España), F (Francia), D (Alemania), I (Italia) y A (Australia)
 */
export type PaisJuego = 'U' | 'E' | 'J' | 'S' | 'F' | 'D' | 'I' | 'A'

const PAISES: [RegExp, PaisJuego[]][] = [
  [/^(USA|U|Canada|Brazil)$/, ['U']],
  [/^(Europe|E|UK)$/, ['E']],
  [/^(Japan|J)$/, ['J']],
  [/^(Spain|S)$/, ['S']],
  [/^(France|F)$/, ['F']],
  [/^(Germany|G)$/, ['D']],
  [/^(Italy|I)$/, ['I']],
  [/^(Australia|A)$/, ['A']],
  [/^(World|W|JUE)$/, ['U', 'E', 'J']],
  [/^JU$/, ['U', 'J']],
  [/^UE$/, ['U', 'E']],
]

/** Los países que dice el nombre de un fichero, «(USA, Europe)» o «(E)». Vacío: no lo dice */
export function paisesDe(nombre: string): Set<PaisJuego> {
  const r = new Set<PaisJuego>()
  for (const m of nombre.matchAll(/\(([^)]*)\)/g))
    for (const t of m[1].split(',').map((x) => x.trim())) for (const [re, paises] of PAISES) if (re.test(t)) for (const p of paises) r.add(p)
  return r
}

/** Revisión que dice el nombre: «(Rev 1)», «(Rev A)», «(V1.1)» o «(1.1)»; sin ella, la primera (0) */
export function revisionDe(nombre: string): number {
  const m = /\(Rev ([0-9]|[A-Z])\)/i.exec(nombre) ?? /\(V?1\.([0-9])\)/i.exec(nombre)
  if (!m) return 0
  return /\d/.test(m[1]) ? Number(m[1]) : m[1].toUpperCase().charCodeAt(0) - 64
}

/** Reediciones y versiones de prueba: sus direcciones no son las del cartucho o el disco */
const OTRA_EDICION = /\((GC Version|GameCube|Debug|Virtual Console|Beta|Proto|Demo|Sample|Kiosk|iQue|Unl|Unreleased|early|diff|\d{4}-)[^)]*\)/i

/**
 * Los ficheros de la misma versión que el juego y, aparte, los del mismo título de otras versiones, con las
 * más cercanas primero. Sin país conocido no hay ninguno seguro.
 */
export function porVersion(ficheros: FicheroTrucos[], pais: PaisJuego | undefined, revision = 0): { exactos: FicheroTrucos[]; parecidos: FicheroTrucos[] } {
  const mismos = ficheros.filter((f) => f.exacto)
  const delPais = (f: FicheroTrucos) => !!pais && paisesDe(f.nombre).has(pais)
  const seguro = (f: FicheroTrucos) => delPais(f) && revisionDe(f.nombre) === revision && !OTRA_EDICION.test(f.nombre)
  // La versión de un país suelto se parece más a la europea que a las demás
  const suelto = !!pais && !['U', 'E', 'J'].includes(pais)
  const orden = (f: FicheroTrucos) => (delPais(f) ? 0 : suelto && paisesDe(f.nombre).has('E') ? 1 : 2) + (OTRA_EDICION.test(f.nombre) ? 3 : 0)
  return { exactos: mismos.filter(seguro), parecidos: mismos.filter((f) => !seguro(f)).sort((a, b) => orden(a) - orden(b)) }
}

/** País y revisión de un cartucho de Nintendo 64 por su código, como lo da `serieN64`: «NSMP0» */
export function versionN64(serie: string | undefined): { pais?: PaisJuego; revision: number } {
  const m = /^.{3}(.)(\d+)$/.exec(serie ?? '')
  if (!m) return { revision: 0 }
  // En la cabecera, la E es de Estados Unidos (inglés), la P de Europa (PAL) y la U de Australia
  const paises: Record<string, PaisJuego> = { E: 'U', N: 'U', J: 'J', P: 'E', X: 'E', Y: 'E', S: 'S', F: 'F', D: 'D', I: 'I', U: 'A' }
  return { pais: paises[m[1]], revision: Number(m[2]) }
}

/** La región de un disco de Saturn, detrás de los dos puntos en lo que dice el núcleo: «T-8131H-50:E» */
export function paisSaturn(serie: string | undefined): PaisJuego | undefined {
  const l = /:(.)$/.exec(serie ?? '')?.[1]
  return l === 'E' ? 'E' : l === 'U' ? 'U' : l === 'J' || l === 'T' ? 'J' : undefined
}

/** Saturn: por el código del disco, como en PlayStation, con las formas en que lo escriben Sega y Redump */
export async function buscarPorSerieSaturn(serie: string): Promise<{ juego: string | null; exactos: FicheroTrucos[]; parecidos: FicheroTrucos[] }> {
  const indice = await cargarIndice('saturn')
  const s = serie.replace(/:.$/, '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  const series = indice.series ?? {}
  const clave = [s, s.replace(/^MK/, ''), `MK${s}`].find((k) => series[k])
  return clave ? trucosDelJuego(series[clave], indice.nombres, indice.carpeta) : { juego: null, exactos: [], parecidos: [] }
}

/**
 * Neo Geo: los trucos del romset o, si no hay, los del juego original (`padre`), como hace FinalBurn Neo
 */
export async function buscarNeoGeo(romset: string, padre?: string): Promise<FicheroTrucos | null> {
  const indice = await cargarIndice('neogeo')
  const nombre = [romset, padre].find((r) => r && indice.nombres.includes(r))
  return nombre ? { nombre, carpeta: indice.carpeta, puntos: 1, exacto: true } : null
}

/** Neo Geo: a mano, por el nombre del juego. `titulos`: el nombre de cada romset */
export async function buscarNeoGeoPorNombre(consulta: string, titulos: (romset: string) => string | undefined): Promise<FicheroTrucos[]> {
  const indice = await cargarIndice('neogeo')
  const lista = indice.nombres.map((n) => titulos(n) ?? n)
  const por = new Map(lista.map((t, i) => [t, indice.nombres[i]]))
  return buscarEn(lista, lista.map(palabras), consulta, 20).map((c) => ({ ...c, nombre: por.get(c.nombre)!, titulo: c.nombre, carpeta: indice.carpeta }))
}

/** El fichero del juego sin preguntar, solo si la coincidencia es segura (como las carátulas) */
export function elegirTrucos(consulta: string, ficheros: FicheroTrucos[]): FicheroTrucos | null {
  return (elegirAutomatica(consulta, ficheros) as FicheroTrucos | null) ?? null
}

/* ---- PlayStation: por el código del disco (v0.51.0) ---- */

const DISCO = /\s*\(Disc \d+(?: of \d+)?\)/i
const APARATO = /\s*\((GameShark|Game Buster|Xploder|Action Replay|Pro Action Replay|Code Breaker|Caetla|Equalizer)\)$/i
const REGION = /\s*\((?:USA|Europe|Japan|Spain|France|Germany|Italy|Asia|Australia|Canada|Korea|Netherlands|Sweden|Brazil|UK|World)[^)]*\)/g

/** El nombre de un fichero de trucos sin el disco ni el aparato: «Final Fantasy IX (Europe)» */
export const baseTrucos = (nombre: string) => nombre.replace(APARATO, '').replace(DISCO, '').trim()
/** Sin la región: «final fantasy ix» */
export const tituloTrucos = (nombre: string) => baseTrucos(nombre).replace(REGION, '').trim().toLowerCase()

/**
 * Qué aparato de trucos se prefiere cuando hay varios ficheros del mismo juego: los de GameShark y
 * Game Buster van en el formato que entiende el núcleo; los de Xploder, a veces no.
 */
function ordenAparato(nombre: string): number {
  const m = APARATO.exec(nombre)?.[1]?.toLowerCase() ?? ''
  return ['gameshark', 'game buster', 'action replay', 'pro action replay', 'code breaker', 'caetla', 'equalizer', 'xploder'].indexOf(m) >>> 0
}

/** Preferencia de región si no hay trucos de la versión exacta: la de España, la europea y luego el resto */
function ordenRegion(nombre: string): number {
  if (/\(Spain\)/i.test(nombre)) return 0
  if (/\(Europe/i.test(nombre)) return 1
  if (/\(USA/i.test(nombre)) return 2
  return 3
}

/** Código del disco como lo escribe el núcleo: letras y números, nueve como mucho */
export const normalizarSerie = (serie: string) => serie.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 9)

/**
 * Ficheros de trucos de un disco de PlayStation por su código (v0.51.0). `exactos`: los de esa misma
 * versión (región e idioma), del aparato preferido al menos; `parecidos`: los del mismo juego en otras
 * regiones, por si no hay de la exacta (pueden no funcionar: cambian las direcciones de memoria).
 */
export function trucosPorSerie(serie: string, nombres: string[], series: Record<string, string>, carpeta: string): { juego: string | null; exactos: FicheroTrucos[]; parecidos: FicheroTrucos[] } {
  const juego = series[normalizarSerie(serie)] ?? null
  if (!juego) return { juego: null, exactos: [], parecidos: [] }
  return trucosDelJuego(juego, nombres, carpeta)
}

/** Los ficheros de un juego de la base de Redump: los de esa versión o, si no hay, los de otras regiones */
function trucosDelJuego(juego: string, nombres: string[], carpeta: string): { juego: string; exactos: FicheroTrucos[]; parecidos: FicheroTrucos[] } {
  const fichero = (nombre: string): FicheroTrucos => ({ nombre, carpeta, puntos: 1, exacto: true })
  const exactos = nombres.filter((n) => baseTrucos(n) === juego).sort((a, b) => ordenAparato(a) - ordenAparato(b) || a.localeCompare(b))
  const titulo = tituloTrucos(juego)
  const parecidos = exactos.length
    ? []
    : nombres.filter((n) => tituloTrucos(n) === titulo).sort((a, b) => ordenRegion(a) - ordenRegion(b) || ordenAparato(a) - ordenAparato(b) || a.localeCompare(b))
  return { juego, exactos: exactos.map(fichero), parecidos: parecidos.map((n) => ({ ...fichero(n), exacto: false })) }
}

/** Lo mismo, con el índice de la app */
export async function buscarPorSerie(serie: string): Promise<{ juego: string | null; exactos: FicheroTrucos[]; parecidos: FicheroTrucos[] }> {
  const indice = await cargarIndice('psx')
  return trucosPorSerie(serie, indice.nombres, indice.series ?? {}, indice.carpeta)
}

/* ---- Juegos de rol: lo más usado, primero (v0.51.0) ---- */

/**
 * Los trucos que más se usan en los juegos de rol (dinero, experiencia y nivel, vida y magia, objetos,
 * sin combates), por su nombre en inglés, que es como vienen en el archivo, o en español. Van arriba.
 */
const DE_ROL = /\b(money|gil|gold|cash|zenny|dinero|oro|exp|experience|experiencia|levels?|lvl?|nivel|max hp|max mp|infinite hp|infinite mp|hp|mp|vida|magia|items?|objetos?|all items|no (random )?(encounters?|battles?)|encuentros?)\b/i

export function esDeRol(nombre: string): boolean {
  return DE_ROL.test(nombre)
}

export function urlTrucos(f: { carpeta: string; nombre: string }): string {
  if (f.carpeta === CARPETAS_TRUCOS.neogeo) return `https://raw.githubusercontent.com/finalburnneo/FBNeo-cheats/master/cheats/${encodeURIComponent(f.nombre)}.ini`
  return `https://raw.githubusercontent.com/libretro/libretro-database/master/cht/${encodeURIComponent(f.carpeta)}/${encodeURIComponent(f.nombre)}.cht`
}

async function descargarTexto(f: { carpeta: string; nombre: string }): Promise<string> {
  const r = await fetch(urlTrucos(f))
  if (!r.ok) throw new Error(`No se ha podido descargar (${r.status})`)
  return r.text()
}

/**
 * Descarga y lee un fichero de trucos. En las consolas con el motor de la app (v0.84.0), los que no se
 * pueden poner (con el valor por elegir, los del botón del cartucho, los códigos maestros) se quitan.
 */
export async function descargarTrucos(f: { carpeta: string; nombre: string }, sistema?: Sistema): Promise<Truco[]> {
  let trucos: Truco[]
  if (f.carpeta === CARPETAS_TRUCOS.neogeo) {
    const { trucos: propios, incluye } = leerIniTrucos(await descargarTexto(f))
    const otros = await Promise.all(incluye.filter((n) => n !== f.nombre).slice(0, 4).map((nombre) => descargarTexto({ ...f, nombre }).then((t) => leerIniTrucos(t).trucos, () => [])))
    trucos = [...propios, ...otros.flat()].map((t) => ({ nombre: t.nombre.slice(0, 120), codigo: t.codigo.slice(0, SIN_TOPE), activo: false }))
  } else trucos = leerCht(await descargarTexto(f))
  return sistema && conMotorPropio(sistema) ? trucos.filter((t) => ordenesDe(limpiarCodigo(t.codigo), sistema)) : trucos
}

/**
 * Junta los trucos descargados con los que ya tenía el juego: los propios se quedan, y los del
 * archivo que estaban puestos siguen puestos si el código es el mismo.
 */
export function juntarTrucos(antes: Truco[], nuevos: Truco[]): Truco[] {
  const puestos = new Set(antes.filter((t) => t.activo && !t.propio).map((t) => limpiarCodigo(t.codigo)))
  return [...antes.filter((t) => t.propio), ...nuevos.map((t) => ({ ...t, activo: puestos.has(limpiarCodigo(t.codigo)) }))]
}
