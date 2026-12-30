/**
 * Diario de juegos terminados y abandonados, con su nota, y los juegos que el usuario marca como «jugando» (v0.153.0,
 * pedido por el usuario). El estado de un juego y su entrada del diario se cambian siempre juntos, aquí: mientras el
 * juego está en la biblioteca hay entrada si y solo si está terminado o abandonado. Al quitarlo, la entrada se queda.
 */
import { entradaDiario, modificarConDiario, type EntradaDiario, type EstadoJuego, type Juego } from './almacen'
import { conEstado, estadoDe } from './biblioteca'
import type { EntradaVista } from './fuera'
import { ajustarNota, esFinal, type Final } from './notaJuego'

export { ajustarNota, esFinal, textoNota, type Final } from './notaJuego'

/** El estado al que vuelve un juego que deja de estar marcado, terminado o abandonado */
const sinMarcar = (j: Juego): EstadoJuego => (j.ultimaVez ? 'probando' : 'pendiente')

/**
 * Cambia el estado de un juego de la biblioteca y deja el diario de acuerdo con él. De terminado a abandonado, o al
 * revés, la fecha y la nota se quedan.
 */
export function cambiarEstado(id: string, estado: EstadoJuego, ahora = Date.now()): Promise<{ juego?: Juego; entrada?: EntradaDiario }> {
  return modificarConDiario(id, (j, e) => {
    if (!j) return {}
    if (!esFinal(estado)) return { juego: conEstado(j, estado, ahora), entrada: e ? null : undefined }
    const fecha = e?.fecha ?? (j.estado === 'terminado' && j.terminado ? j.terminado : ahora)
    return { juego: { ...j, estado, terminado: estado === 'terminado' ? fecha : undefined }, entrada: entradaDiario(j, estado, fecha, e?.nota) }
  })
}

/** Marca un juego como que se juega de verdad, o lo desmarca */
export function marcarJugando(id: string, si: boolean, ahora = Date.now()): Promise<{ juego?: Juego; entrada?: EntradaDiario }> {
  return modificarConDiario(id, (j, e) => (j ? { juego: conEstado(j, si ? 'jugando' : sinMarcar(j), ahora), entrada: e ? null : undefined } : {}))
}

/** Pone la nota de un juego del diario, o la quita con undefined. Vale también para los que ya no están en la biblioteca */
export async function ponerNota(id: string, nota: number | undefined): Promise<EntradaDiario | undefined> {
  const r = await modificarConDiario(id, (_j, e) => {
    if (!e) return {}
    const { nota: _antes, ...resto } = e
    return { entrada: nota === undefined ? resto : { ...resto, nota: ajustarNota(nota) } }
  })
  return r.entrada
}

/** Pasa una entrada de terminado a abandonado o al revés, con el juego si sigue en la biblioteca */
export function cambiarFinal(id: string, estado: Final): Promise<{ juego?: Juego; entrada?: EntradaDiario }> {
  return modificarConDiario(id, (j, e) => {
    if (!e) return {}
    return { juego: j ? { ...j, estado, terminado: estado === 'terminado' ? e.fecha : undefined } : undefined, entrada: { ...e, estado } }
  })
}

/** Cambia el día en que se terminó o se dejó un juego (v0.178.0): de él depende en qué mes y en qué año sale en el resumen */
export async function cambiarFecha(id: string, fecha: number): Promise<EntradaDiario | undefined> {
  const r = await modificarConDiario(id, (j, e) => {
    if (!e || !Number.isFinite(fecha)) return {}
    return { juego: j && j.estado === 'terminado' ? { ...j, terminado: fecha } : undefined, entrada: { ...e, fecha } }
  })
  return r.entrada
}

/**
 * Quita un juego del diario. Si sigue en la biblioteca, deja de estar terminado o abandonado. Devuelve cómo deshacerlo.
 */
export async function quitarDelDiario(id: string): Promise<() => Promise<void>> {
  let antes: { juego?: Juego; entrada?: EntradaDiario } = {}
  await modificarConDiario(id, (j, e) => {
    antes = { juego: j, entrada: e }
    return { juego: j && esFinal(estadoDe(j)) ? conEstado(j, sinMarcar(j)) : undefined, entrada: e ? null : undefined }
  })
  return async () => {
    const { juego, entrada } = antes
    // Solo el estado: entretanto la ficha puede haber cambiado en otra cosa
    await modificarConDiario(id, (j) => ({ juego: j && juego ? { ...j, estado: juego.estado, terminado: juego.terminado } : undefined, entrada: entrada ?? undefined }))
  }
}

export type FiltroDiario = 'todos' | Final

/** El diario, de lo más reciente a lo más antiguo */
export function ordenarDiario(entradas: EntradaVista[], filtro: FiltroDiario = 'todos'): EntradaVista[] {
  return entradas
    .filter((e) => filtro === 'todos' || e.estado === filtro)
    .sort((a, b) => b.fecha - a.fecha || a.nombre.localeCompare(b.nombre, 'es', { numeric: true, sensitivity: 'base' }))
}

/** El año en que se terminó o se dejó; 0, si no se sabe (de fuera de la app, sin fecha) */
export const añoDe = (e: Pick<EntradaVista, 'fecha'>): number => (e.fecha ? new Date(e.fecha).getFullYear() : 0)

/** Los años que hay en el diario con cuántos juegos, del más reciente al más antiguo; los que no tienen fecha, al final (v0.193.0) */
export function añosDelDiario(entradas: EntradaVista[]): [number, number][] {
  const cuantos = new Map<number, number>()
  for (const e of entradas) cuantos.set(añoDe(e), (cuantos.get(añoDe(e)) ?? 0) + 1)
  return [...cuantos].sort((a, b) => b[0] - a[0])
}

export interface ResumenDiario {
  terminados: number
  abandonados: number
  /** Terminados en el año en curso */
  esteAño: number
  conNota: number
  /** La media de los que tienen nota, o null si ninguno la tiene */
  media: number | null
}

export function resumenDiario(entradas: EntradaVista[], ahora = Date.now()): ResumenDiario {
  const año = new Date(ahora).getFullYear()
  const notas = entradas.flatMap((e) => (e.nota === undefined ? [] : [e.nota]))
  return {
    terminados: entradas.filter((e) => e.estado === 'terminado').length,
    abandonados: entradas.filter((e) => e.estado === 'abandonado').length,
    esteAño: entradas.filter((e) => e.estado === 'terminado' && new Date(e.fecha).getFullYear() === año).length,
    conNota: notas.length,
    media: notas.length ? notas.reduce((s, n) => s + n, 0) / notas.length : null,
  }
}

/** La media, de 0 a 100 y con un decimal como mucho: «75», «81,3» */
export function textoMedia(media: number): string {
  return String(Math.round(Number((media * 100).toFixed(4))) / 10).replace('.', ',')
}

/**
 * Para «Jugando ahora»: los que el usuario ha marcado y, aparte, los que solo ha abierto, cada lista de lo más reciente
 * a lo más antiguo.
 */
export function jugandoAhora(juegos: Juego[]): { jugando: Juego[]; probando: Juego[] } {
  const porFecha = (a: Juego, b: Juego) => (b.ultimaVez ?? 0) - (a.ultimaVez ?? 0) || a.nombre.localeCompare(b.nombre, 'es', { numeric: true, sensitivity: 'base' })
  return {
    jugando: juegos.filter((j) => estadoDe(j) === 'jugando').sort(porFecha),
    probando: juegos.filter((j) => estadoDe(j) === 'probando').sort(porFecha),
  }
}
