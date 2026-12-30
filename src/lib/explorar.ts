/**
 * «Explorar» de Estadísticas (v0.194.0, pedido por el usuario): todos los juegos juntos, los de la app y los de fuera, repartidos
 * por su impacto histórico, por la nota de la crítica o por lo que duran.
 */
import type { DatosCritica, EstadoJuego, Juego, JuegoFuera } from './almacen'
import { estadoDe, normalizar } from './biblioteca'
import { conAlgo, horasDe } from './critica'
import { lugarDe } from './fuera'
import type { Sistema } from './sistemas'

export type Eje = 'impacto' | 'critica' | 'duracion'

/** Qué quiere decir cada valor del impacto: los mismos cinco que se le piden a Claude */
export const NOMBRE_IMPACTO: Record<number, string> = {
  5: 'Cambió la industria',
  4: 'Muy influyente',
  3: 'Importante en su género',
  2: 'Recordado por sus jugadores',
  1: 'Poca huella',
}

/** Los tramos de cada eje, en el orden en que se ven. La clave es desde dónde empieza */
export const TRAMOS_DE: Record<Eje, { clave: number; nombre: string }[]> = {
  impacto: [5, 4, 3, 2, 1].map((clave) => ({ clave, nombre: NOMBRE_IMPACTO[clave] })),
  critica: [
    { clave: 90, nombre: '90 o más' },
    { clave: 80, nombre: 'De 80 a 89' },
    { clave: 70, nombre: 'De 70 a 79' },
    { clave: 60, nombre: 'De 60 a 69' },
    { clave: 0, nombre: 'Menos de 60' },
  ],
  duracion: [
    { clave: 0, nombre: 'Hasta 10 h' },
    { clave: 10, nombre: 'De 10 a 30 h' },
    { clave: 30, nombre: 'De 30 a 60 h' },
    { clave: 60, nombre: 'Más de 60 h' },
  ],
}

/** En qué tramo cae un juego, o null si no se sabe */
export function tramoDe(eje: Eje, d: DatosCritica | undefined): number | null {
  if (eje === 'impacto') return d?.impacto ?? null
  if (eje === 'critica') return d?.nota === undefined ? null : TRAMOS_DE.critica.find((t) => d.nota! >= t.clave)!.clave
  const h = horasDe(d)
  // Diez horas justas son «Hasta 10 h», como en el filtro de la biblioteca
  return h === undefined ? null : ([...TRAMOS_DE.duracion].reverse().find((t) => h > t.clave)?.clave ?? 0)
}

export interface JuegoExplorado {
  id: string
  nombre: string
  /** Sin sistema, es de fuera de la app */
  sistema?: Sistema
  plataforma?: string
  lugar: string
  estado: EstadoJuego
  critica?: DatosCritica
}

export function juntarJuegos(juegos: Juego[], fuera: JuegoFuera[], critica: DatosCritica[]): JuegoExplorado[] {
  const de = new Map(critica.map((c) => [c.id, c]))
  return [
    ...juegos.map((j) => ({ id: j.id, nombre: j.nombre, sistema: j.sistema, lugar: lugarDe(j), estado: estadoDe(j), critica: de.get(j.id) })),
    ...fuera.map((j) => ({ id: j.id, nombre: j.nombre, plataforma: j.plataforma, lugar: j.plataforma ?? 'Sin plataforma', estado: j.estado, critica: de.get(j.id) })),
  ]
}

export interface FiltroExplorar {
  texto?: string
  lugar?: string
  estado?: EstadoJuego
  /** Un tramo de cada eje, y se cumplen todos a la vez */
  tramos: Partial<Record<Eje, number>>
}

export interface Explorado {
  /** Cuántos hay en cada tramo del eje que se ve, sin contar lo elegido en ese mismo eje: son los que saldrían al tocarlo */
  barras: { clave: number; nombre: string; cuantos: number }[]
  /** De los que cumplen lo demás, los que no tienen ese dato */
  sinDato: number
  grupos: { clave: number; nombre: string; juegos: JuegoExplorado[] }[]
  total: number
}

const alReves = (a: number | undefined, b: number | undefined) => (b ?? -1) - (a ?? -1)

export function explorar(juegos: JuegoExplorado[], eje: Eje, f: FiltroExplorar): Explorado {
  const busca = normalizar(f.texto ?? '').trim()
  const otros = (Object.keys(f.tramos) as Eje[]).filter((e) => e !== eje && f.tramos[e] !== undefined)
  const cumplen = juegos.filter(
    (j) =>
      (!busca || normalizar(`${j.nombre} ${j.lugar}`).includes(busca)) &&
      (!f.lugar || j.lugar === f.lugar) &&
      (!f.estado || j.estado === f.estado) &&
      otros.every((e) => tramoDe(e, j.critica) === f.tramos[e]),
  )
  const porTramo = new Map<number, JuegoExplorado[]>()
  let sinDato = 0
  for (const j of cumplen) {
    const t = tramoDe(eje, j.critica)
    if (t === null) sinDato++
    else porTramo.set(t, [...(porTramo.get(t) ?? []), j])
  }
  // Dentro de cada tramo, los mejores primero; por duración, los más cortos
  const orden = (a: JuegoExplorado, b: JuegoExplorado) =>
    (eje === 'duracion' ? (horasDe(a.critica) ?? 0) - (horasDe(b.critica) ?? 0) : 0) || alReves(a.critica?.nota, b.critica?.nota) || a.nombre.localeCompare(b.nombre, 'es', { numeric: true, sensitivity: 'base' })
  const grupos = TRAMOS_DE[eje]
    .filter((t) => porTramo.has(t.clave) && (f.tramos[eje] === undefined || f.tramos[eje] === t.clave))
    .map((t) => ({ ...t, juegos: porTramo.get(t.clave)!.sort(orden) }))
  return {
    barras: TRAMOS_DE[eje].map((t) => ({ ...t, cuantos: porTramo.get(t.clave)?.length ?? 0 })),
    sinDato,
    grupos,
    total: grupos.reduce((n, g) => n + g.juegos.length, 0),
  }
}

/** Las plataformas que hay, de la que más juegos tiene a la que menos */
export function lugaresDe(juegos: JuegoExplorado[]): [string, number][] {
  const n = new Map<string, number>()
  for (const j of juegos) n.set(j.lugar, (n.get(j.lugar) ?? 0) + 1)
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es'))
}

export const hayDatos = (juegos: JuegoExplorado[]): boolean => juegos.some((j) => conAlgo(j.critica))
