/**
 * Lo que se ha quitado en este aparato (v0.225.0). La biblioteca del otro llega entera en cada sincronización, y sin esto un juego
 * quitado, un pendiente que ya salió o una nota borrada volvían solos. No se manda: quitar algo aquí no lo quita allí. Recuperar una
 * copia elegida por el usuario no lo mira
 *
 * Desde la v0.226.0, los juegos y los de fuera que se quitan viajan también con la biblioteca, y el otro aparato pregunta si los quita:
 * nunca lo hace solo
 */
type Tipo = 'juego' | 'fuera' | 'plan' | 'nota'
const CLAVE = 'puchiemulator-borrados'
const MAXIMO = 3000

const hayDonde = () => typeof localStorage !== 'undefined'
function leer(): Record<string, number> {
  try {
    return (hayDonde() && (JSON.parse(localStorage.getItem(CLAVE) ?? '{}') as Record<string, number>)) || {}
  } catch {
    return {}
  }
}

export function apuntarBorrado(tipo: Tipo, ids: readonly string[]): void {
  if (!hayDonde() || !ids.length) return
  const b = leer()
  for (const id of ids) b[`${tipo}:${id}`] = Date.now()
  const todos = Object.entries(b).sort((x, y) => y[1] - x[1])
  try {
    localStorage.setItem(CLAVE, JSON.stringify(Object.fromEntries(todos.slice(0, MAXIMO))))
  } catch {
    // Sin sitio, volverá al sincronizar: nada se pierde
  }
}

/**
 * Lo que se borra dentro no es el usuario quitando algo (v0.226.0). Con `sinApuntar`, como si no hubiera pasado: es la vuelta atrás de una
 * sincronización que ha fallado, y lo suyo tiene que volver a llegar. Con `soloAqui`, no vuelve solo, pero al otro aparato no se le dice
 */
async function aparte<T>(fn: () => Promise<T>, olvidar: boolean): Promise<T> {
  const antes = leer()
  try {
    return await fn()
  } finally {
    const b = leer()
    for (const [k, v] of Object.entries(b)) {
      if (antes[k] === v) continue
      if (!olvidar) b[`${AQUI}${k}`] = v
      else if (antes[k]) b[k] = antes[k]
      else delete b[k]
    }
    if (hayDonde()) poner(CLAVE, b)
  }
}
const AQUI = 'aqui:'
export const sinApuntar = <T>(fn: () => Promise<T>) => aparte(fn, true)
export const soloAqui = <T>(fn: () => Promise<T>) => aparte(fn, false)

/** Si se quitó aquí después de lo último que se cambió allí */
export function sinBorrados(): (tipo: Tipo, id: string, cambiado?: number) => boolean {
  const b = leer()
  return (tipo, id, cambiado = 0) => (b[`${tipo}:${id}`] ?? 0) < (cambiado || 1)
}

/* ---- Lo quitado en el otro aparato ---- */

export interface Quitado {
  tipo: 'juego' | 'fuera'
  id: string
  fecha: number
}

/** Lo que se ha quitado aquí, para el otro */
export const quitadosAqui = (): Quitado[] => {
  const b = leer()
  return Object.entries(b).flatMap(([k, fecha]) => {
    const [tipo, id] = [k.slice(0, k.indexOf(':')), k.slice(k.indexOf(':') + 1)]
    if ((b[`${AQUI}${k}`] ?? 0) >= fecha) return []
    return tipo === 'juego' || tipo === 'fuera' ? [{ tipo, id, fecha }] : []
  })
}

const ALLI = 'puchiemulator-quitados-alli'
const DEJADOS = 'puchiemulator-quitados-dejados'
export const HAY_QUITADOS = 'quitados-en-el-otro'
const lista = (clave: string): Quitado[] => {
  try {
    const l = hayDonde() && (JSON.parse(localStorage.getItem(clave) ?? '[]') as unknown)
    return Array.isArray(l) ? (l as Quitado[]).filter((q) => (q?.tipo === 'juego' || q?.tipo === 'fuera') && typeof q.id === 'string' && Number.isFinite(q.fecha)) : []
  } catch {
    return []
  }
}
function poner(clave: string, v: unknown) {
  try {
    if (hayDonde()) localStorage.setItem(clave, JSON.stringify(Array.isArray(v) ? v.slice(-MAXIMO) : v))
  } catch {
    // Sin sitio: se volverá a preguntar
  }
}

export const quitadosAlli = (): Quitado[] => lista(ALLI)
/** Lo que llega con la biblioteca del otro. Lo que ya se decidió dejar aquí no se vuelve a preguntar */
export function llegaQuitado(que: unknown): void {
  if (!hayDonde() || !Array.isArray(que)) return
  const dejados = new Map(lista(DEJADOS).map((q) => [q.tipo + q.id, q.fecha]))
  poner(ALLI, que as Quitado[])
  const l = lista(ALLI).filter((q) => q.fecha > (dejados.get(q.tipo + q.id) ?? 0))
  poner(ALLI, l)
  if (l.length && typeof window !== 'undefined') window.dispatchEvent(new Event(HAY_QUITADOS))
}
/** Ya se ha decidido: los que se dejan aquí no se vuelven a preguntar */
export function quitadosResueltos(dejados: Quitado[]): void {
  const suyos = new Set(dejados.map((q) => q.tipo + q.id))
  poner(DEJADOS, [...lista(DEJADOS).filter((q) => !suyos.has(q.tipo + q.id)), ...dejados])
  poner(ALLI, [])
}
