/*
 * Lo que cabe en la hoja de compartir del iPhone (v0.192.1). Safari carga el fichero entero en la memoria antes de abrirla: con
 * la copia de toda la app de 1,4 GB, la app se cerraba. Hasta aquí, por la hoja, que deja elegir la carpeta; con más, como
 * descarga, que se escribe por partes.
 *
 * Además se apunta lo que se manda mientras la hoja está abierta. Si la app se cierra con ella, al volver se sabe con cuánto,
 * y las copias siguientes van en ficheros más pequeños.
 */
import { registrar } from './registro'

export const MAXIMO_HOJA = 200 * 1024 * 1024
/** Lo pequeño no cierra la app: no se apunta */
const DESDE = 40_000_000
/** Más pequeños serían demasiados ficheros */
const MINIMO = 30_000_000
const ABIERTA = 'puchiemulator-hoja-abierta'
const TOPE = 'puchiemulator-hoja-tope'

/** Lo más grande que se puede mandar por la hoja en este iPhone */
export function topeHoja(): number {
  try {
    const n = Number(localStorage.getItem(TOPE))
    return n > 0 ? Math.min(n, MAXIMO_HOJA) : MAXIMO_HOJA
  } catch {
    return MAXIMO_HOJA
  }
}

/** Abre la hoja de compartir con la marca puesta */
export async function abrirHoja(datos: ShareData & { files: File[] }): Promise<void> {
  const bytes = datos.files.reduce((n, f) => n + f.size, 0)
  const marcar = bytes >= DESDE
  try {
    if (marcar) localStorage.setItem(ABIERTA, String(bytes))
  } catch {
    // Sin marca, no se aprende de un cierre
  }
  try {
    await navigator.share(datos)
  } finally {
    try {
      if (marcar) localStorage.removeItem(ABIERTA)
    } catch {
      // Nada que quitar
    }
  }
}

/** Al abrir la app: si la vez anterior se cerró con la hoja abierta, la próxima copia va en ficheros de la mitad */
export function revisarHoja(): void {
  try {
    const bytes = Number(localStorage.getItem(ABIERTA))
    if (!bytes) return
    localStorage.removeItem(ABIERTA)
    const tope = Math.max(MINIMO, Math.round(Math.min(bytes, topeHoja()) / 2))
    localStorage.setItem(TOPE, String(tope))
    registrar('aviso', 'La app se cerró con la hoja de compartir abierta', { mb: Math.round(bytes / 1e6), tope: Math.round(tope / 1e6) })
  } catch {
    // Sin localStorage no hay marca
  }
}
