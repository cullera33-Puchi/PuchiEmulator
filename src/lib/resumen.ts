/**
 * Resumen de un mes o de un año natural (v0.178.0, pedido por el usuario): lo que se ha jugado, los juegos terminados y los
 * abandonados con sus horas y su nota, y, en un año, mes a mes. Funciones puras sobre las sesiones y el diario.
 */
import { claveDia, porDia, porJuego, total, type Columna, type SesionJuego } from './estadisticas'
import { esDeFuera, lugarDe, type EntradaVista } from './fuera'
import type { Sistema } from './sistemas'

export interface Tramo {
  tipo: 'mes' | 'ano'
  ano: number
  /** De 0 a 11; en un año, 0 */
  mes: number
}

/** Con menos de esto, un juego se ha probado, no jugado: abrir veinte juegos para ver si arrancan no es jugar a veinte */
export const MS_JUGADO = 5 * 60_000

export function tramoDe(t: number, tipo: Tramo['tipo']): Tramo {
  const d = new Date(t)
  return { tipo, ano: d.getFullYear(), mes: tipo === 'mes' ? d.getMonth() : 0 }
}

/** El mes o el año que está `n` más allá (o más acá, en negativo) */
export function moverTramo(t: Tramo, n: number): Tramo {
  if (t.tipo === 'ano') return { ...t, ano: t.ano + n }
  const d = new Date(t.ano, t.mes + n, 1)
  return { tipo: 'mes', ano: d.getFullYear(), mes: d.getMonth() }
}

/** Desde cuándo y hasta cuándo, sin incluir el final */
export function limites(t: Tramo): [number, number] {
  if (t.tipo === 'ano') return [new Date(t.ano, 0, 1).getTime(), new Date(t.ano + 1, 0, 1).getTime()]
  return [new Date(t.ano, t.mes, 1).getTime(), new Date(t.ano, t.mes + 1, 1).getTime()]
}

export const mismoTramo = (a: Tramo, b: Tramo): boolean => a.tipo === b.tipo && a.ano === b.ano && a.mes === b.mes

/** «Diciembre de 2026» o «2026» */
export function nombreTramo(t: Tramo): string {
  if (t.tipo === 'ano') return String(t.ano)
  const s = new Date(t.ano, t.mes, 1).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** «noviembre» o «2025», para comparar con el anterior */
export function nombreCorto(t: Tramo): string {
  return t.tipo === 'ano' ? String(t.ano) : new Date(t.ano, t.mes, 1).toLocaleDateString('es-ES', { month: 'long' })
}

/** Las sesiones entre dos momentos; las que cruzan un extremo cuentan solo por la parte de dentro */
export function entre(sesiones: SesionJuego[], ini: number, fin: number): SesionJuego[] {
  const r: SesionJuego[] = []
  for (const s of sesiones) {
    if (s.fin <= s.inicio) {
      if (s.inicio >= ini && s.inicio < fin) r.push(s)
      continue
    }
    const a = Math.max(s.inicio, ini)
    const b = Math.min(s.fin, fin)
    if (b <= a) continue
    r.push(a === s.inicio && b === s.fin ? s : { ...s, inicio: a, fin: b, ms: (s.ms * (b - a)) / (s.fin - s.inicio) })
  }
  return r
}

/** De un juego de fuera de la app puede saberse solo el año, o nada (v0.192.0): no sale en un mes cualquiera */
const fechado = (e: EntradaVista, tipo: Tramo['tipo']) => e.fecha > 0 && (tipo === 'ano' || e.precision !== 'ano')

/** El primer mes o año con algo que contar, o null si no hay nada */
export function primerTramo(sesiones: SesionJuego[], diario: EntradaVista[], tipo: Tramo['tipo']): Tramo | null {
  let t = Infinity
  for (const s of sesiones) t = Math.min(t, s.inicio)
  for (const e of diario) if (fechado(e, tipo)) t = Math.min(t, e.fecha)
  return Number.isFinite(t) ? tramoDe(t, tipo) : null
}

/** Un juego terminado o abandonado en el tramo */
export interface JuegoAcabado {
  entrada: EntradaVista
  /** Todo lo jugado a ese juego hasta que acaba el tramo, también antes de que empezara */
  ms: number
}

export interface JuegoJugado {
  juegoId: string
  nombre: string
  sistema: Sistema
  /** Lo jugado dentro del tramo */
  ms: number
  sesiones: number
  /** Cómo acabó, si acabó dentro del tramo */
  estado?: EntradaVista['estado']
}

/** Lo jugado en una consola de la app o en una plataforma de fuera (v0.210.0) */
export interface PlataformaResumen {
  nombre: string
  ms: number
  juegos: number
  /** De fuera no se sabe cuándo se jugó: son las horas de los que se han acabado en el tramo */
  fuera: boolean
}

export interface MesResumen {
  tramo: Tramo
  ms: number
  jugados: number
  terminados: number
  abandonados: number
}

export interface ResumenTramo {
  ms: number
  /** Lo jugado en el tramo anterior, a la misma altura si este está en curso; null si entonces no se usaba la app */
  antes: number | null
  /** Si el tramo está en curso */
  enCurso: boolean
  /** Los juegos a los que se ha jugado de verdad (`MS_JUGADO`), los terminados o los abandonados, de más a menos tiempo */
  jugados: JuegoJugado[]
  /** Los que solo se han abierto unos minutos */
  probados: number
  terminados: JuegoAcabado[]
  abandonados: JuegoAcabado[]
  /** La media de las notas puestas a los juegos del tramo, o null sin ninguna */
  media: number | null
  conNota: number
  /** El juego con mejor nota; con la misma, el de más tiempo. Solo con dos o más puntuados */
  mejor: JuegoAcabado | null
  /** Días del mes o meses del año, para el gráfico */
  columnas: Columna[]
  plataformas: PlataformaResumen[]
  /** En un año, los meses con algo que contar, del último al primero */
  meses: MesResumen[]
}

const dentro = (diario: EntradaVista[], ini: number, fin: number, tipo: Tramo['tipo']) => diario.filter((e) => fechado(e, tipo) && e.fecha >= ini && e.fecha < fin)

function columnasDe(sesiones: SesionJuego[], t: Tramo): Columna[] {
  const dias = porDia(sesiones)
  if (t.tipo === 'mes') {
    const n = new Date(t.ano, t.mes + 1, 0).getDate()
    return Array.from({ length: n }, (_, i) => {
      const d = new Date(t.ano, t.mes, i + 1)
      const clave = claveDia(d.getTime())
      return { clave, etiqueta: String(i + 1), titulo: d.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'short' }), ms: dias.get(clave) ?? 0 }
    })
  }
  const meses = new Map<string, number>()
  for (const [k, v] of dias) meses.set(k.slice(0, 7), (meses.get(k.slice(0, 7)) ?? 0) + v)
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(t.ano, i, 1)
    const clave = claveDia(d.getTime()).slice(0, 7)
    return { clave, etiqueta: d.toLocaleDateString('es-ES', { month: 'short' }).charAt(0).toUpperCase(), titulo: d.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' }), ms: meses.get(clave) ?? 0 }
  })
}

function jugadosDe(del: SesionJuego[], acabados: EntradaVista[]): { jugados: JuegoJugado[]; probados: number } {
  const estados = new Map(acabados.map((e) => [e.id, e.estado]))
  const filas = porJuego(del)
  const jugados = filas
    .filter((f) => f.ms >= MS_JUGADO || estados.has(f.juegoId))
    .map((f) => ({ juegoId: f.juegoId, nombre: f.nombre, sistema: f.sistema, ms: f.ms, sesiones: f.sesiones, estado: estados.get(f.juegoId) }))
  return { jugados, probados: filas.length - jugados.length }
}

function plataformasDe(del: SesionJuego[], acabados: EntradaVista[]): PlataformaResumen[] {
  const r = new Map<string, PlataformaResumen>()
  const suma = (nombre: string, ms: number, fuera: boolean) => {
    const clave = `${fuera} ${nombre}`
    const x = r.get(clave) ?? { nombre, ms: 0, juegos: 0, fuera }
    r.set(clave, { ...x, ms: x.ms + ms, juegos: x.juegos + 1 })
  }
  for (const j of porJuego(del)) suma(lugarDe(j), j.ms, false)
  for (const e of acabados) if (esDeFuera(e) && e.ms) suma(lugarDe(e), e.ms, true)
  return [...r.values()].filter((x) => x.ms >= 60_000).sort((a, b) => b.ms - a.ms || a.nombre.localeCompare(b.nombre, 'es'))
}

export function resumir(sesiones: SesionJuego[], diario: EntradaVista[], t: Tramo, ahora: number): ResumenTramo {
  const [ini, fin] = limites(t)
  const del = entre(sesiones, ini, fin)
  const acabados = dentro(diario, ini, fin, t.tipo)
  const enCurso = ahora >= ini && ahora < fin

  // Con el tramo a medias, el anterior se cuenta hasta la misma altura: si no, siempre parecería que se juega menos
  const [ia, fa] = limites(moverTramo(t, -1))
  const primera = sesiones.reduce((a, s) => Math.min(a, s.inicio), Infinity)
  const antes = primera < ini ? total(entre(sesiones, ia, enCurso ? Math.min(fa, ia + (ahora - ini)) : fa)) : null

  const horas = new Map(porJuego(entre(sesiones, 0, fin)).map((f) => [f.juegoId, f.ms]))
  const lista = (estado: EntradaVista['estado']): JuegoAcabado[] =>
    acabados
      .filter((e) => e.estado === estado)
      .sort((a, b) => b.fecha - a.fecha || a.nombre.localeCompare(b.nombre, 'es', { numeric: true, sensitivity: 'base' }))
      .map((entrada) => ({ entrada, ms: horas.get(entrada.id) ?? entrada.ms ?? 0 }))
  const terminados = lista('terminado')
  const abandonados = lista('abandonado')
  const puntuados = [...terminados, ...abandonados].filter((j) => j.entrada.nota !== undefined)
  const mejor = [...puntuados].sort((a, b) => (b.entrada.nota ?? 0) - (a.entrada.nota ?? 0) || b.ms - a.ms)[0]

  const meses: MesResumen[] = []
  if (t.tipo === 'ano') {
    for (let mes = 11; mes >= 0; mes--) {
      const tramo: Tramo = { tipo: 'mes', ano: t.ano, mes }
      const [a, b] = limites(tramo)
      const s = entre(del, a, b)
      const d = dentro(acabados, a, b, 'mes')
      if (!s.length && !d.length) continue
      meses.push({
        tramo,
        ms: total(s),
        jugados: jugadosDe(s, d).jugados.length,
        terminados: d.filter((e) => e.estado === 'terminado').length,
        abandonados: d.filter((e) => e.estado === 'abandonado').length,
      })
    }
  }

  return {
    ms: total(del),
    antes,
    enCurso,
    ...jugadosDe(del, acabados),
    terminados,
    abandonados,
    media: puntuados.length ? puntuados.reduce((a, j) => a + (j.entrada.nota ?? 0), 0) / puntuados.length : null,
    conNota: puntuados.length,
    mejor: puntuados.length > 1 ? mejor : null,
    plataformas: plataformasDe(del, acabados),
    columnas: columnasDe(del, t),
    meses,
  }
}
