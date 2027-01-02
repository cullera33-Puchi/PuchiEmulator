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
  const otra = nueva === b ? a : b
  // Borrada en uno y con juegos puestos después en el otro: sigue, que es lo último que se hizo con ella (v0.230.0)
  if (nueva.borrada && !otra.borrada && Object.values(otra.juegos).some((t) => t > nueva.cambiada)) return { ...otra, creada: Math.min(a.creada, b.creada), cambiada: nueva.cambiada + 1 }
  const juegos: Record<string, number> = {}
  for (const id of new Set([...Object.keys(a.juegos), ...Object.keys(b.juegos)])) {
    const [x, y] = [a.juegos[id] ?? 0, b.juegos[id] ?? 0]
    juegos[id] = Math.abs(y) > Math.abs(x) ? y : x
  }
  return { ...nueva, creada: Math.min(a.creada, b.creada), juegos: nueva.borrada ? {} : juegos }
}

const mismoNombre = (a: string, b: string) => a.localeCompare(b, 'es', { sensitivity: 'base' }) === 0

/** Las que tienen el mismo nombre, en una: creadas en dos aparatos antes de sincronizar, salían dos iguales (v0.230.0) */
export function unirIguales(todas: ListaJuegos[]): ListaJuegos[] {
  const r = [...todas].sort((a, b) => (a.id < b.id ? -1 : 1))
  for (let i = 0; i < r.length; i++)
    for (let k = i + 1; k < r.length; k++) {
      const [a, b] = [r[i], r[k]]
      if (a.borrada || b.borrada || !mismoNombre(a.nombre, b.nombre)) continue
      r[i] = { ...juntar(a, b), id: a.id }
      r[k] = { ...b, juegos: {}, borrada: true, cambiada: Math.max(b.cambiada, ...Object.values(b.juegos)) + 1 }
    }
  return r
}

/**
 * Lo que cambia aquí al llegar las de otro aparato o las de una copia. Una copia la elige el usuario: lo que aquí borró y en ella está,
 * vuelve, como los juegos y las notas
 */
export function queLlegan(aqui: ListaJuegos[], llegan: ListaJuegos[], deOtroAparato = true, ahora = Date.now()): ListaJuegos[] {
  const suyas = new Map(aqui.map((l) => [l.id, l]))
  const juntas = new Map(suyas)
  for (const l of llegan) {
    const antes = suyas.get(l.id)
    juntas.set(l.id, !antes ? l : antes.borrada && !l.borrada && !deOtroAparato ? { ...l, cambiada: despues(ahora, antes.cambiada) } : juntar(antes, l))
  }
  return unirIguales([...juntas.values()]).filter((l) => {
    const antes = suyas.get(l.id)
    return !antes || JSON.stringify(ordenada(antes)) !== JSON.stringify(ordenada(l))
  })
}
/** Cuándo, sin quedar nunca por detrás de lo que ya había: los relojes de los dos aparatos no van igual */
const despues = (ahora: number, antes = 0) => Math.max(ahora, Math.abs(antes) + 1)
const ordenada = (l: ListaJuegos) => [l.nombre, l.cambiada, l.creada, !!l.borrada, Object.entries(l.juegos).sort(([a], [b]) => (a < b ? -1 : 1))]

const leerUna = async (id: string) => (await listarListas()).find((l) => l.id === id && !l.borrada)

/** Con el nombre de una que ya está, es esa */
export async function crearLista(nombre: string, juegos: string[] = [], ahora = Date.now()): Promise<ListaJuegos | undefined> {
  const n = limpiarNombre(nombre)
  if (!n) return undefined
  const hay = vivas(await listarListas())
  const ya = hay.find((l) => mismoNombre(l.nombre, n))
  if (!ya && hay.length >= MAXIMO_LISTAS) throw new Error(`Ya hay ${MAXIMO_LISTAS} listas`)
  const l: ListaJuegos = ya ?? { id: crypto.randomUUID(), nombre: n, juegos: {}, creada: ahora, cambiada: ahora }
  const nueva = { ...l, juegos: { ...l.juegos, ...Object.fromEntries(juegos.filter((id) => !enLista(l, id)).map((id) => [id, despues(ahora, l.juegos[id])])) } }
  await ponerListas([nueva])
  return nueva
}

/** Pone o quita juegos de una lista */
export async function cambiarEnLista(lista: string, ids: string[], si: boolean, ahora = Date.now()): Promise<ListaJuegos | undefined> {
  const l = await leerUna(lista)
  if (!l) return undefined
  const nueva = { ...l, juegos: { ...l.juegos, ...Object.fromEntries(ids.filter((id) => enLista(l, id) !== si).map((id) => [id, (si ? 1 : -1) * despues(ahora, l.juegos[id])])) } }
  await ponerListas([nueva])
  return nueva
}

export async function renombrarLista(lista: string, nombre: string, ahora = Date.now()): Promise<void> {
  const [l, n] = [await leerUna(lista), limpiarNombre(nombre)]
  if (!l || !n || n === l.nombre) return
  const todas = await listarListas()
  const con = { ...l, nombre: n, cambiada: despues(ahora, l.cambiada) }
  // Con el nombre de otra, son una
  const suyas = new Map(todas.map((x) => [x.id, x]))
  await ponerListas(unirIguales(todas.map((x) => (x.id === l.id ? con : x))).filter((x) => x !== suyas.get(x.id)))
}

/** Devuelve cómo recuperarla */
export async function borrarLista(lista: string, ahora = Date.now()): Promise<() => Promise<void>> {
  const l = await leerUna(lista)
  if (!l) return async () => undefined
  // Después también de lo último que se hizo con sus juegos, que puede venir de un aparato con la hora adelantada
  const borrada = despues(ahora, Math.max(l.cambiada, ...Object.values(l.juegos).map(Math.abs)))
  await ponerListas([{ ...l, juegos: {}, borrada: true, cambiada: borrada }])
  return () => ponerListas([{ ...l, cambiada: despues(Date.now(), borrada) }])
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
