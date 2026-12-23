/**
 * Jugar en la tele (v0.83.0), con el iPhone duplicando la pantalla por AirPlay o con un cable. El retraso de
 * AirPlay y de la tele no se puede quitar desde la app; se compensa adelantando la imagen (`adelanto.ts`) y,
 * si hace falta, retrasando el sonido. Aquí, los límites, la medida del retraso y la pantalla encendida.
 */
import type { Ajustes } from './ajustes'

/** Lo más que se puede adelantar la imagen y retrasar el sonido, en ms */
export const MAX_IMAGEN_MS = 250
export const MAX_SONIDO_MS = 500

/** Cada cuánto parpadea la prueba del retraso */
export const MS_COMPAS = 1000
/** Pulsaciones que se piden; las dos primeras son para coger el ritmo y no cuentan */
export const PULSACIONES = 10
const DE_ENSAYO = 2
/** Se admite pulsar un poco antes de verlo */
const ANTES_MS = 200

/**
 * Lo que va retrasada una pulsación respecto al destello más cercano, en ms. Quien sigue el ritmo pulsa cuando
 * lo ve, así que la diferencia con el momento en que la app lo dibujó es lo que ha tardado en verse.
 */
export function desfase(pulsacion: number, inicio: number, compas = MS_COMPAS): number {
  const t = pulsacion - inicio + ANTES_MS
  return (((t % compas) + compas) % compas) - ANTES_MS
}

/**
 * El retraso a partir de las pulsaciones: la mediana, que no se mueve por una mala. `regular` dice si las
 * pulsaciones se parecen entre sí (la mitad de ellas, en menos de 90 ms); si no, mejor repetir.
 */
export function medirRetraso(desfases: number[]): { ms: number; regular: boolean } | null {
  const buenos = desfases.slice(DE_ENSAYO).sort((a, b) => a - b)
  if (buenos.length < 4) return null
  const en = (p: number) => buenos[Math.round((buenos.length - 1) * p)]
  return { ms: Math.max(0, Math.round((buenos[(buenos.length - 1) >> 1] + buenos[buenos.length >> 1]) / 2)), regular: en(0.75) - en(0.25) < 90 }
}

/** Lo guardado, dentro de los límites */
export function teleDe(a: Pick<Ajustes, 'tele'>): { activo: boolean; imagenMs: number; sonidoMs: number } {
  const ms = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(0, Math.round(v))) : 0)
  return { activo: !!a.tele?.activo, imagenMs: ms(a.tele?.imagenMs, MAX_IMAGEN_MS), sonidoMs: ms(a.tele?.sonidoMs, MAX_SONIDO_MS) }
}

type Bloqueo = { released?: boolean; release(): Promise<void> }

let bloqueo: Bloqueo | null = null
let quiere = false
/** Tareas largas en marcha, aparte de lo que pida el juego o el mando */
let tareas = 0
let pidiendo = false

async function pedir(): Promise<void> {
  const w = (navigator as Navigator & { wakeLock?: { request(tipo: 'screen'): Promise<Bloqueo> } }).wakeLock
  if (!w || pidiendo || (bloqueo && !bloqueo.released) || document.visibilityState !== 'visible') return
  pidiendo = true
  try {
    bloqueo = await w.request('screen')
  } catch {
    // El iPhone puede negarlo (modo de bajo consumo): la pantalla se apaga cuando toque
    bloqueo = null
  } finally {
    pidiendo = false
  }
  if (!quiere && !tareas) soltar()
}

function soltar(): void {
  const b = bloqueo
  bloqueo = null
  void b?.release().catch(() => undefined)
}

const alVolver = () => {
  if (quiere || tareas) void pedir()
}

/**
 * Que la pantalla no se apague mientras se juega con un mando Bluetooth: sin tocar la pantalla, el iPhone la
 * bloquea a su hora, y con ella se corta lo que se ve en la tele. Al volver de segundo plano se vuelve a pedir.
 */
export function mantenerEncendida(activo: boolean): void {
  if (activo === quiere) return
  quiere = activo
  revisar()
}

/** Que no se apague mientras dura algo largo (v0.104.0): con la pantalla bloqueada, el iPhone para la app a medias */
export async function conPantallaEncendida<T>(tarea: () => Promise<T>): Promise<T> {
  if (typeof document === 'undefined') return tarea()
  tareas++
  revisar()
  try {
    return await tarea()
  } finally {
    tareas--
    revisar()
  }
}

let atento = false
function revisar(): void {
  const activo = quiere || tareas > 0
  if (activo === atento) return
  atento = activo
  if (activo) {
    document.addEventListener('visibilitychange', alVolver)
    void pedir()
  } else {
    document.removeEventListener('visibilitychange', alVolver)
    soltar()
  }
}
