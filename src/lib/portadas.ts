/**
 * Carátulas de los juegos de fuera de la app (v0.192.0): el archivo de libretro no tiene las de Nintendo Switch 2 o
 * PlayStation 5, así que se buscan en la Wikipedia en inglés, que deja leerla desde una página y no pide cuenta. Solo sale
 * del iPhone el nombre que se busca, y solo cuando el usuario busca; se guarda la imagen elegida, reducida.
 */
import { borrarCaratulaSiEs, guardarCaratulaSiFalta, leerCaratula, type JuegoFuera } from './almacen'
import { descargarCaratula } from './caratulas'

export interface Portada {
  /** El título del artículo */
  titulo: string
  url: string
  /** El artículo dice que es un videojuego */
  esJuego: boolean
}

const API = 'https://en.wikipedia.org/w/api.php'

export function urlBusqueda(consulta: string): string {
  const p = new URLSearchParams({
    action: 'query',
    format: 'json',
    formatversion: '2',
    // Sin esto, la Wikipedia no deja leer la respuesta desde otra página
    origin: '*',
    generator: 'search',
    gsrsearch: `${consulta.trim()} video game`,
    gsrlimit: '18',
    prop: 'pageimages|description',
    piprop: 'thumbnail',
    pithumbsize: '500',
    // Las carátulas no son imágenes libres: sin esto no salen
    pilicense: 'any',
  })
  return `${API}?${p}`
}

interface Pagina {
  title?: string
  index?: number
  description?: string
  thumbnail?: { source?: string }
}

/** Las que tienen imagen, primero las de videojuegos y, dentro, en el orden de la búsqueda */
export function leerBusqueda(respuesta: unknown): Portada[] {
  const paginas = (respuesta as { query?: { pages?: Pagina[] } })?.query?.pages
  if (!Array.isArray(paginas)) return []
  return [...paginas]
    .sort((a, b) => (a.index ?? 99) - (b.index ?? 99))
    .flatMap((p) => (p.title && p.thumbnail?.source?.startsWith('https://') ? [{ titulo: p.title, url: p.thumbnail.source, esJuego: /video ?game|computer game|expansion pack/i.test(`${p.description ?? ''} ${p.title}`) }] : []))
    .sort((a, b) => Number(b.esJuego) - Number(a.esJuego))
    .slice(0, 12)
}

export async function buscarPortadas(consulta: string): Promise<Portada[]> {
  if (!consulta.trim()) return []
  const r = await fetch(urlBusqueda(consulta), { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' })
  if (!r.ok) throw new Error(`La búsqueda no responde (${r.status})`)
  return leerBusqueda(await r.json())
}

const igual = (t: string) =>
  t
    .replace(/\s*\([^)]*\)\s*$/, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '')

/** La que se puede poner sin preguntar: un videojuego que se llama igual, y solo uno */
export function portadaSegura(nombre: string, portadas: Portada[]): Portada | null {
  const n = igual(nombre)
  const suyas = n ? portadas.filter((p) => p.esJuego && igual(p.titulo) === n) : []
  return suyas.length === 1 ? suyas[0] : null
}

interface PortadaPuesta {
  id: string
  fecha: number
}

/** Pone la carátula a los que no la tienen, de uno en uno. Devuelve a cuáles, para «Deshacer». `sigue` a false lo deja */
export async function ponerPortadas(juegos: JuegoFuera[], sigue: (hechos: number) => boolean): Promise<{ puestas: PortadaPuesta[]; fallos: number }> {
  const puestas: PortadaPuesta[] = []
  let fallos = 0
  for (const [i, j] of juegos.entries()) {
    if (!sigue(i)) break
    // Sin conexión no hay nada que hacer con los demás
    if (fallos >= 3 && !puestas.length) break
    try {
      if (await leerCaratula(j.id)) continue
      const p = portadaSegura(j.nombre, await buscarPortadas(j.nombre))
      if (!p) continue
      const datos = await descargarCaratula(p.url)
      const fecha = Date.now()
      if (await guardarCaratulaSiFalta({ id: j.id, datos, origen: 'wikipedia', fecha })) puestas.push({ id: j.id, fecha })
    } catch {
      fallos++
    }
  }
  return { puestas, fallos }
}

/** «Deshacer»: solo las que siguen siendo las que se pusieron */
export const quitarPortadas = async (puestas: PortadaPuesta[]): Promise<void> => {
  for (const { id, fecha } of puestas) await borrarCaratulaSiEs(id, fecha)
}
