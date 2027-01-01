/**
 * Capturas de los juegos (v0.214.0): una de la partida y otra de la pantalla de título, del mismo archivo público
 * que las carátulas (libretro-thumbnails), donde los tres ficheros de un juego se llaman igual. Se bajan al abrir la
 * ficha o todas de una vez desde Ajustes, y se quedan en una caché aparte: se pueden volver a bajar, así que no van
 * en la copia de la app.
 */
import { leerCaratula, listarJuegos, type Juego } from './almacen'
import { bajarImagen, buscarCaratulas, elegirAutomatica, palabras, nombreVisible, reducirImagen, urlCaratula } from './caratulas'
import { registrar } from './registro'

export const TIPOS_CAPTURA = ['partida', 'titulo'] as const
export type TipoCaptura = (typeof TIPOS_CAPTURA)[number]
export type Capturas = Partial<Record<TipoCaptura, Blob>>

const CARPETA: Record<TipoCaptura, string> = { partida: 'Named_Snaps', titulo: 'Named_Titles' }
const CACHE = 'capturas-1'
const ARCHIVO = 'https://raw.githubusercontent.com/libretro-thumbnails/'
/** Lo más grande que se guarda tal cual; por encima, reducida */
const MAXIMO = 200_000
const LADO = 640
/** Ediciones de un mismo juego en las que se mira, como mucho */
const EDICIONES = 5

const clave = (id: string, tipo: TipoCaptura) => `/capturas/${id}/${tipo}`

/** Las carátulas cuyas capturas valen para el juego, de la mejor a la peor: la que tiene puesta, la segura por el
 * nombre y las demás ediciones con el mismo título. Sin una segura, ninguna. */
export async function caratulasDe(j: Juego, puesta?: string): Promise<string[]> {
  const elegida = puesta?.startsWith(ARCHIVO) ? puesta : undefined
  const consulta = elegida ? decodeURIComponent(elegida.slice(elegida.lastIndexOf('/') + 1)).replace(/\.png$/, '') : j.nombre
  const { repo, candidatos } = await buscarCaratulas(j.sistema, consulta)
  const segura = elegirAutomatica(consulta, candidatos)
  const titulo = palabras(consulta).join(' ')
  const mismas = segura ? candidatos.filter((c) => palabras(nombreVisible(c.nombre)).join(' ') === titulo) : []
  const urls = [elegida, segura && urlCaratula(repo, segura.nombre), ...mismas.map((c) => urlCaratula(repo, c.nombre))]
  return [...new Set(urls.filter((u): u is string => !!u))].slice(0, EDICIONES)
}

/** Lo que hay guardado. `null`: no se ha buscado nunca. Un tipo sin imagen es que no la hay en el archivo. */
export async function leerCapturas(id: string): Promise<Capturas | null> {
  const c = await caches.open(CACHE)
  const r: Capturas = {}
  for (const t of TIPOS_CAPTURA) {
    const b = await (await c.match(clave(id, t)))?.blob()
    if (!b) return null
    if (b.size) r[t] = b
  }
  return r
}

async function preparar(b: Blob): Promise<Blob> {
  return b.size <= MAXIMO ? b : new Blob([await reducirImagen(b, LADO)], { type: 'image/jpeg' })
}

/** Baja las capturas de un juego y las guarda. Falla si no hay conexión, sin guardar nada. */
export async function bajarCapturas(j: Juego): Promise<Capturas> {
  const puesta = (await leerCaratula(j.id))?.de
  const de = await caratulasDe(j, puesta)
  const r: Capturas = {}
  for (const t of TIPOS_CAPTURA) {
    for (const u of de) {
      const b = await bajarImagen(u.replace('/Named_Boxarts/', `/${CARPETA[t]}/`))
      if (!b) continue
      r[t] = await preparar(b)
      break
    }
  }
  // Mientras se bajaban le han puesto otra carátula: estas ya no son las suyas
  if ((await leerCaratula(j.id))?.de !== puesta) return bajarCapturas(j)
  const c = await caches.open(CACHE)
  for (const t of TIPOS_CAPTURA) await c.put(clave(j.id, t), new Response(r[t] ?? new Blob([])))
  return r
}

/** Al cambiar el nombre, el que no tenía puede tenerlas: se vuelve a buscar. Las que hay se quedan (v0.218.0) */
export async function olvidarSiNoHay(id: string): Promise<void> {
  if (!('caches' in globalThis)) return
  const hay = await leerCapturas(id)
  if (hay && !Object.keys(hay).length) await olvidarCapturas(id)
}

/** Olvida las de un juego: al cambiarle la carátula pueden ser otras */
export async function olvidarCapturas(id: string): Promise<void> {
  if (!('caches' in globalThis)) return
  const c = await caches.open(CACHE)
  for (const t of TIPOS_CAPTURA) await c.delete(clave(id, t))
}

export interface ProgresoCapturas {
  hechos: number
  total: number
}
export interface ResultadoCapturas {
  /** Juegos con alguna captura nueva */
  puestas: number
  sinCapturas: number
  fallidas: number
}

let progreso: ProgresoCapturas | null = null
let enMarcha: Promise<ResultadoCapturas> | null = null
const oyentes = new Set<() => void>()
export const progresoCapturas = () => progreso
export function oirCapturas(f: () => void): () => void {
  oyentes.add(f)
  return () => void oyentes.delete(f)
}
function anotar(p: ProgresoCapturas | null) {
  progreso = p
  for (const f of oyentes) f()
}

/** Baja las que faltan de toda la biblioteca, varias a la vez. Sigue aunque se salga de la pantalla. */
export function bajarTodasLasCapturas(): Promise<ResultadoCapturas> {
  enMarcha ??= (async () => {
    const r: ResultadoCapturas = { puestas: 0, sinCapturas: 0, fallidas: 0 }
    try {
      const juegos = await listarJuegos()
      const ids = new Set(juegos.map((j) => j.id))
      // Las de juegos que ya no están sobran
      const c = await caches.open(CACHE)
      for (const p of await c.keys()) if (!ids.has(new URL(p.url).pathname.split('/').at(-2) ?? '')) await c.delete(p)
      const faltan: Juego[] = []
      for (const j of juegos) {
        const hay = await leerCapturas(j.id)
        if (!hay || !Object.keys(hay).length) faltan.push(j)
      }
      let hechos = 0
      anotar({ hechos, total: faltan.length })
      const turno = async () => {
        for (let j = faltan.shift(); j; j = faltan.shift()) {
          try {
            if (Object.keys(await bajarCapturas(j)).length) r.puestas++
            else r.sinCapturas++
          } catch {
            r.fallidas++
          }
          anotar({ hechos: ++hechos, total: progreso?.total ?? 0 })
        }
      }
      await Promise.all(Array.from({ length: 4 }, turno))
      registrar('info', 'Capturas de los juegos', r)
      return r
    } finally {
      enMarcha = null
      anotar(null)
    }
  })()
  return enMarcha
}
