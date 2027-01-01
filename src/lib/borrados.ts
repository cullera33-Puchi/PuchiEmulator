/**
 * Lo que se ha quitado en este aparato (v0.225.0). La biblioteca del otro llega entera en cada sincronización, y sin esto un juego
 * quitado, un pendiente que ya salió o una nota borrada volvían solos. No se manda: quitar algo aquí no lo quita allí. Recuperar una
 * copia elegida por el usuario no lo mira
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

/** Si se quitó aquí después de lo último que se cambió allí */
export function sinBorrados(): (tipo: Tipo, id: string, cambiado?: number) => boolean {
  const b = leer()
  return (tipo, id, cambiado = 0) => (b[`${tipo}:${id}`] ?? 0) < (cambiado || 1)
}
