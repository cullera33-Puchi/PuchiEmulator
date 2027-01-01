/**
 * Listas propias (v0.229.0, aprobadas por el usuario): «Para el verano», «Cortos»… Cada juego lleva cuándo se puso o, en negativo, cuándo
 * se quitó, para que al juntar lo de dos aparatos no se pierda lo que se cambió en cada uno. Una lista borrada se queda marcada, sin sus
 * juegos, para que no vuelva del otro.
 */
import { listarListas, ponerListas, type ListaJuegos } from './almacen'

export const MAXIMO_NOMBRE_LISTA = 40
export const MAXIMO_LISTAS = 100

export const limpiarNombre = (t: string): string => t.replace(/\s+/g, ' ').trim().slice(0, MAXIMO_NOMBRE_LISTA)
export const enLista = (l: ListaJuegos, id: string): boolean => (l.juegos[id] ?? 0) > 0
export const juegosDe = (l: ListaJuegos): string[] => Object.keys(l.juegos).filter((id) => enLista(l, id))
/** Las que se ven, por su nombre */
export const vivas = (l: ListaJuegos[]): ListaJuegos[] => l.filter((x) => !x.borrada).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { numeric: true, sensitivity: 'base' }))

/** Lo último de cada aparato: del nombre y de cada juego, lo que se cambió después */
export function juntar(a: ListaJuegos, b: ListaJuegos): ListaJuegos {
  const nueva = b.cambiada > a.cambiada ? b : a
  const juegos: Record<string, number> = {}
  for (const id of new Set([...Object.keys(a.juegos), ...Object.keys(b.juegos)])) {
    const [x, y] = [a.juegos[id] ?? 0, b.juegos[id] ?? 0]
    juegos[id] = Math.abs(y) > Math.abs(x) ? y : x
  }
  return { ...nueva, creada: Math.min(a.creada, b.creada), juegos: nueva.borrada ? {} : juegos }
}

/** Lo que cambia aquí al llegar las de otro aparato o las de una copia */
export function queLlegan(aqui: ListaJuegos[], llegan: ListaJuegos[]): ListaJuegos[] {
  const suyas = new Map(aqui.map((l) => [l.id, l]))
  return llegan.flatMap((l) => {
    const antes = suyas.get(l.id)
    const nueva = antes ? juntar(antes, l) : l
    return antes && JSON.stringify(ordenada(antes)) === JSON.stringify(ordenada(nueva)) ? [] : [nueva]
  })
}
const ordenada = (l: ListaJuegos) => [l.nombre, l.cambiada, l.creada, !!l.borrada, Object.entries(l.juegos).sort(([a], [b]) => (a < b ? -1 : 1))]

const leerUna = async (id: string) => (await listarListas()).find((l) => l.id === id && !l.borrada)

/** Con el nombre de una que ya está, es esa */
export async function crearLista(nombre: string, juegos: string[] = [], ahora = Date.now()): Promise<ListaJuegos | undefined> {
  const n = limpiarNombre(nombre)
  if (!n) return undefined
  const hay = vivas(await listarListas())
  const ya = hay.find((l) => l.nombre.localeCompare(n, 'es', { sensitivity: 'base' }) === 0)
  if (!ya && hay.length >= MAXIMO_LISTAS) throw new Error(`Ya hay ${MAXIMO_LISTAS} listas`)
  const l: ListaJuegos = ya ?? { id: crypto.randomUUID(), nombre: n, juegos: {}, creada: ahora, cambiada: ahora }
  const nueva = { ...l, juegos: { ...l.juegos, ...Object.fromEntries(juegos.filter((id) => !enLista(l, id)).map((id) => [id, ahora])) } }
  await ponerListas([nueva])
  return nueva
}

/** Pone o quita juegos de una lista */
export async function cambiarEnLista(lista: string, ids: string[], si: boolean, ahora = Date.now()): Promise<ListaJuegos | undefined> {
  const l = await leerUna(lista)
  if (!l) return undefined
  const nueva = { ...l, juegos: { ...l.juegos, ...Object.fromEntries(ids.filter((id) => enLista(l, id) !== si).map((id) => [id, si ? ahora : -ahora])) } }
  await ponerListas([nueva])
  return nueva
}

export async function renombrarLista(lista: string, nombre: string, ahora = Date.now()): Promise<void> {
  const [l, n] = [await leerUna(lista), limpiarNombre(nombre)]
  if (l && n && n !== l.nombre) await ponerListas([{ ...l, nombre: n, cambiada: ahora }])
}

/** Devuelve cómo recuperarla */
export async function borrarLista(lista: string, ahora = Date.now()): Promise<() => Promise<void>> {
  const l = await leerUna(lista)
  if (!l) return async () => undefined
  await ponerListas([{ ...l, juegos: {}, borrada: true, cambiada: ahora }])
  return () => ponerListas([{ ...l, cambiada: Date.now() }])
}

/** Las de una copia, comprobadas */
export function leerListas(v: unknown, idValido: (id: unknown) => boolean): ListaJuegos[] {
  return (Array.isArray(v) ? (v as ListaJuegos[]) : []).slice(0, 5 * MAXIMO_LISTAS).flatMap((l) => {
    const nombre = typeof l?.nombre === 'string' ? limpiarNombre(l.nombre) : ''
    if (!nombre || typeof l.id !== 'string' || !/^[\w-]{1,64}$/.test(l.id) || !l.juegos || typeof l.juegos !== 'object') return []
    const juegos = Object.fromEntries(Object.entries(l.juegos).filter(([id, t]) => idValido(id) && Number.isFinite(t) && t !== 0))
    return [{ id: l.id, nombre, juegos, creada: Number(l.creada) || 0, cambiada: Number(l.cambiada) || 0, ...(l.borrada === true ? { borrada: true as const } : {}) }]
  })
}
