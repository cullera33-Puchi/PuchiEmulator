/**
 * El plan de juegos de un año (v0.207.0, pedido por el usuario): qué juegos quiere jugar, los de la app y los de fuera, repartidos
 * por meses según lo que dura cada uno y las horas que juega al día, para ver si le da tiempo. Funciones puras. Se juegan
 * en el orden de la lista, uno, dos o tres a la vez (v0.208.0): las horas de cada día van a partes iguales y, al acabar uno, entra el
 * siguiente. El que no tiene mes se coloca solo; el que tiene uno empieza ese mes, y el
 * que iba sin mes le deja el sitio y sigue después. Uno sin mes no empieza a final de mes para jugarlo un rato: esas
 * horas son para los que ya van y, si no hay, se quedan libres.
 */
import type { DatosCritica, EntradaDiario, Juego, JuegoFuera, JuegoPlan } from './almacen'
import type { SesionJuego } from './estadisticas'
import { esFinal } from './notaJuego'

const HORA = 3_600_000
export const MAXIMO_HORAS_PLAN = 2_000
/** Lo que se puede poner al día, en horas, y de cuánto en cuánto */
export const MAXIMO_DIA = 12
export const PASO_DIA = 0.25
/** Después del año del plan se sigue contando estos, para decir cuándo se acabaría lo que no cabe */
const AÑOS_DE_MAS = 5
const MINIMO = 1e-6
/** Cuántos a la vez, como mucho. De partida, dos: el usuario siempre lleva dos o tres */
export const MAXIMO_A_LA_VEZ = 3
/** A final de mes no se empieza un juego al que le toquen menos de estas horas ese mes (v0.209.0, petición del usuario): quedaba con media hora suelta */
export const HORAS_PARA_EMPEZAR = 3

export interface RitmoPlan {
  /** Horas al día de lunes a viernes */
  semana: number
  /** Y los sábados y los domingos */
  finde: number
  /** Los juegos que lleva a la vez */
  aLaVez: number
}
export type HorasDia = Pick<RitmoPlan, 'semana' | 'finde'>

export const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'] as const
export const MESES_CORTOS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'] as const

/** El ritmo guardado, con sus límites: puede venir de una copia */
export function ritmoValido(r: Partial<RitmoPlan> | undefined): RitmoPlan {
  const vale = (n: unknown, sin: number) => (typeof n === 'number' && Number.isFinite(n) ? Math.min(MAXIMO_DIA, Math.max(0, n)) : sin)
  return { semana: vale(r?.semana, 1), finde: vale(r?.finde, 2), aLaVez: Math.round(Math.min(MAXIMO_A_LA_VEZ, Math.max(1, typeof r?.aLaVez === 'number' && Number.isFinite(r.aLaVez) ? r.aLaVez : 2))) }
}

export const clavePlan = (ano: number, id: string): string => `${ano}:${id}`

export interface Previsto {
  p: JuegoPlan
  /** Lo que dura, en horas; sin él, no se sabe */
  dura?: number
  /** De dónde sale: puesta a mano, la historia o, sin ella, al completo */
  segun?: 'mano' | 'historia' | 'completo'
  /** Lo que lleva jugado, en horas */
  jugadas: number
  faltan: number
  estado: 'por jugar' | 'terminado' | 'abandonado'
  /** Cuándo se terminó o se dejó */
  hecho?: number
  /** Cuándo se empezaría y se acabaría a este ritmo, al principio de ese día */
  empieza?: number
  acaba?: number
  /** Acaba dentro del año */
  cabe: boolean
}

export interface ParteMes {
  juego: Previsto
  /** Las de ese mes */
  horas: number
  empieza: boolean
  acaba: boolean
}

export interface MesPlan {
  /** De 1 a 12 */
  mes: number
  partes: ParteMes[]
  /** Terminados y abandonados ese mes */
  hechos: Previsto[]
  /** Horas previstas y las que hay; en el mes en curso, desde hoy */
  horas: number
  disponibles: number
  estado: 'pasado' | 'en curso' | 'futuro'
}

export interface PlanAno {
  ano: number
  todos: Previsto[]
  meses: MesPlan[]
  /** Sin duración: no se pueden colocar */
  sinHoras: Previsto[]
  /** Los que no se acaban dentro del año a este ritmo */
  noCaben: Previsto[]
  terminados: number
  abandonados: number
  /** Horas que faltan por jugar, de los que se sabe */
  faltan: number
  /** Horas que quedan en el año a este ritmo */
  disponibles: number
  /** Las que no ocupa ningún juego */
  libres: number
  /** Horas al día de media, y las que harían falta para acabarlo todo. 0 si ya no quedan días */
  alDia: number
  harianFalta: number
  /** Ya ha pasado entero */
  pasado: boolean
}

export interface DatosPlan {
  plan: JuegoPlan[]
  ano: number
  ritmo: RitmoPlan
  juegos: Juego[]
  fuera: JuegoFuera[]
  diario: EntradaDiario[]
  critica: Map<string, DatosCritica>
  sesiones: SesionJuego[]
  ahora: number
}

const enOrden = (a: JuegoPlan, b: JuegoPlan) => a.orden - b.orden || a.anadido - b.anadido || a.nombre.localeCompare(b.nombre, 'es', { numeric: true })

const inicioDia = (t: number) => new Date(t).setHours(0, 0, 0, 0)
const diaSiguiente = (t: number) => {
  const d = new Date(t)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime()
}

export function horasDelDia(t: number, r: HorasDia): number {
  const d = new Date(t).getDay()
  return d === 0 || d === 6 ? r.finde : r.semana
}

/** Lo que le toca a uno que falta `suya` si `quedan` esas horas y se reparten a partes iguales con otros, que se van acabando */
export function leTocan(quedan: number, suya: number, otros: number[]): number {
  let [resto, cuantos] = [quedan, otros.length + 1]
  for (const o of [...otros].sort((a, b) => a - b)) {
    if (o >= resto / cuantos) break
    resto -= o
    cuantos--
  }
  return Math.min(suya, resto / cuantos)
}

const horasEntre = (de: number, a: number, r: HorasDia): number => {
  let n = 0
  for (let t = de; t < a; t = diaSiguiente(t)) n += horasDelDia(t, r)
  return n
}

function preparar(d: DatosPlan): Previsto[] {
  const deApp = new Map(d.juegos.map((j) => [j.id, j]))
  const deFuera = new Map(d.fuera.map((j) => [j.id, j]))
  const diario = new Map(d.diario.map((e) => [e.id, e]))
  return d.plan
    .filter((p) => p.ano === d.ano)
    .sort(enOrden)
    .map((p) => {
      const [suyo, fuera, entrada, c] = [deApp.get(p.id), deFuera.get(p.id), diario.get(p.id), d.critica.get(p.id)]
      // El nombre y el sitio, los de ahora: pueden haber cambiado
      const actual: JuegoPlan = fuera ? { ...p, nombre: fuera.nombre, plataforma: fuera.plataforma } : suyo ? { ...p, nombre: suyo.nombre } : p
      const [dura, segun] = p.horas ? ([p.horas, 'mano'] as const) : c?.historia ? ([c.historia, 'historia'] as const) : c?.completo ? ([c.completo, 'completo'] as const) : []
      const ms = d.sesiones.reduce((n, s) => (s.juegoId === p.id && (!p.otraVez || s.fin > p.anadido) ? n + s.ms : n), 0)
      // De fuera solo se sabe el total: al volver a jugarlo, no dice lo de esta vez
      const jugadas = fuera ? (p.otraVez ? 0 : (fuera.horas ?? 0)) : ms / HORA
      const final = fuera ? (esFinal(fuera.estado) ? { estado: fuera.estado, fecha: fuera.fecha ?? fuera.cambiado } : undefined) : entrada
      // Ya estaba terminado al ponerlo en el plan: cuenta la próxima vez, o lo que diga el usuario
      const vale = p.hecho ? { estado: 'terminado' as const, fecha: p.hecho } : final && (!p.otraVez || final.fecha > p.anadido) ? final : undefined
      return {
        p: actual,
        ...(dura ? { dura, segun } : {}),
        jugadas,
        faltan: vale || !dura ? 0 : Math.max(0, dura - jugadas),
        estado: vale?.estado ?? 'por jugar',
        ...(vale ? { hecho: vale.fecha } : {}),
        cabe: true,
      } satisfies Previsto
    })
}

export function planificar(d: DatosPlan): PlanAno {
  const { ano, ritmo } = d
  const todos = preparar(d)
  const [desde, hasta] = [new Date(ano, 0, 1).getTime(), new Date(ano + 1, 0, 1).getTime()]
  const hoy = inicioDia(d.ahora)
  const pasado = hoy >= hasta
  const meses = MESES.map((_, i): MesPlan => {
    const [de, a] = [new Date(ano, i, 1).getTime(), new Date(ano, i + 1, 1).getTime()]
    return { mes: i + 1, partes: [], hechos: [], horas: 0, disponibles: horasEntre(Math.max(de, hoy), a, ritmo), estado: a <= hoy ? 'pasado' : de > hoy ? 'futuro' : 'en curso' }
  })

  for (const j of todos) {
    if (j.hecho === undefined) continue
    // Terminado antes de empezar el año, o después: en el primer mes o en el último
    meses[new Date(Math.min(Math.max(j.hecho, desde), hasta - 1)).getMonth()].hechos.push(j)
  }

  const porJugar = todos.filter((j) => j.estado === 'por jugar' && j.dura)
  const sinHoras = todos.filter((j) => j.estado === 'por jugar' && !j.dura)
  if (ritmo.semana > 0 || ritmo.finde > 0) {
    // Cada uno, con lo que falta
    const turno = (j: Previsto) => ({ j, falta: j.faltan })
    const conMes = porJugar.filter((j) => j.p.mes).sort((a, b) => a.p.mes! - b.p.mes! || enOrden(a.p, b.p)).map(turno)
    const sinMes = porJugar.filter((j) => !j.p.mes).map(turno)
    const tope = new Date(ano + 1 + AÑOS_DE_MAS, 0, 1).getTime()
    /** Los que se están jugando ese día */
    const activos: typeof sinMes = []
    /** Con pocas horas al mes, el mínimo para empezar es menor: si no, no empezaría ninguno */
    const minimos = meses.map((_, i) => Math.min(HORAS_PARA_EMPEZAR, horasEntre(new Date(ano, i, 1).getTime(), new Date(ano, i + 1, 1).getTime(), ritmo) / ritmo.aLaVez / 4))
    // Los que van desde hoy no esperan al mes que viene: son los que está jugando
    let primero = true
    // Lo de un año que ya ha pasado no se reparte: no queda dónde
    for (let dia = pasado ? tope : Math.max(desde, hoy); dia < tope && (activos.length || conMes.length || sinMes.length); dia = diaSiguiente(dia)) {
      const f = new Date(dia)
      const mes = f.getFullYear() > ano ? 13 : f.getMonth() + 1
      const m = dia < hasta ? meses[f.getMonth()] : undefined
      /** El siguiente sin mes, si le tocan bastantes horas este mes o si lo acaba */
      const cabeEmpezar = (quedan: number) => {
        const x = sinMes[0]
        if (!m || primero || !x || m.partes.some((q) => q.juego === x.j)) return true
        const suyas = leTocan(quedan + horasEntre(diaSiguiente(dia), new Date(ano, f.getMonth() + 1, 1).getTime(), ritmo), x.falta, activos.map((o) => o.falta))
        return suyas > x.falta - MINIMO || suyas >= minimos[f.getMonth()]
      }
      // Un día sin horas no se juega, tampoco para empezar. Las cuentas con decimales dejan restos de milésimas de segundo
      for (let quedan = horasDelDia(dia, ritmo); quedan > MINIMO; ) {
        // El que tiene mes empieza ese mes aunque ya vayan todos los que caben: el último sin mes se deja a medias y sigue después
        for (let k = activos.length - 1; k >= 0 && activos.length + conMes.filter((x) => x.j.p.mes! <= mes).length > ritmo.aLaVez; k--) if (!activos[k].j.p.mes) sinMes.unshift(...activos.splice(k, 1))
        while (activos.length < ritmo.aLaVez) {
          const x = conMes[0]?.j.p.mes! <= mes ? conMes.shift()! : cabeEmpezar(quedan) ? sinMes.shift() : undefined
          if (!x) break
          x.j.empieza ??= dia
          activos.push(x)
        }
        primero = false
        if (!activos.length) break
        // A partes iguales hasta que uno se acaba: lo que sobra del día es para los demás y para el siguiente
        const parte = Math.min(quedan / activos.length, ...activos.map((x) => x.falta))
        for (const x of activos) {
          x.falta -= parte
          if (x.falta < MINIMO) x.j.acaba = dia
          if (!m) continue
          let suya = m.partes.find((q) => q.juego === x.j)
          if (!suya) m.partes.push((suya = { juego: x.j, horas: 0, empieza: x.j.empieza! >= desde && new Date(x.j.empieza!).getMonth() === f.getMonth(), acaba: false }))
          suya.horas += parte
          suya.acaba = x.j.acaba !== undefined
          m.horas += parte
        }
        quedan -= parte * activos.length
        for (let k = activos.length - 1; k >= 0; k--) if (activos[k].j.acaba !== undefined) activos.splice(k, 1)
      }
    }
  }
  for (const j of porJugar) j.cabe = j.acaba !== undefined && j.acaba < hasta

  const faltan = porJugar.reduce((n, j) => n + j.faltan, 0)
  const disponibles = meses.reduce((n, m) => n + m.disponibles, 0)
  const dias = pasado ? 0 : Math.round((hasta - Math.max(desde, hoy)) / (24 * HORA))
  return {
    ano,
    todos,
    meses,
    sinHoras,
    noCaben: porJugar.filter((j) => !j.cabe),
    terminados: todos.filter((j) => j.estado === 'terminado').length,
    abandonados: todos.filter((j) => j.estado === 'abandonado').length,
    faltan,
    disponibles,
    libres: Math.max(0, disponibles - meses.reduce((n, m) => n + m.horas, 0)),
    alDia: dias ? disponibles / dias : 0,
    harianFalta: dias ? faltan / dias : 0,
    pasado,
  }
}

/** Lo que juega de verdad en la app, en horas al día, los últimos `dias`; null si no ha jugado */
export function ritmoReal(sesiones: SesionJuego[], ahora: number, dias = 30): HorasDia | null {
  const hoy = new Date(inicioDia(ahora))
  // Hoy no ha acabado: los días enteros de antes
  const inicio = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - dias).getTime()
  const ms = { semana: 0, finde: 0 }
  const cuantos = { semana: 0, finde: 0 }
  const de = (t: number) => ([0, 6].includes(new Date(t).getDay()) ? 'finde' : 'semana')
  for (let t = inicio; t < hoy.getTime(); t = diaSiguiente(t)) cuantos[de(t)]++
  for (const s of sesiones) if (s.inicio >= inicio && s.inicio < hoy.getTime()) ms[de(s.inicio)] += s.ms
  if (!ms.semana && !ms.finde) return null
  const redondo = (k: 'semana' | 'finde') => Math.min(MAXIMO_DIA, Math.round(ms[k] / HORA / Math.max(1, cuantos[k]) / PASO_DIA) * PASO_DIA)
  return { semana: redondo('semana'), finde: redondo('finde') }
}

/** El año que se abre: este, o el que viene si es diciembre y este no tiene nada */
export function anoDelPlan(plan: JuegoPlan[], ahora: number): number {
  const d = new Date(ahora)
  const ano = d.getFullYear()
  return d.getMonth() === 11 && !plan.some((p) => p.ano === ano) ? ano + 1 : ano
}

/** Un juego para el plan: al final de la lista de ese año */
export function paraElPlan(j: { id: string; nombre: string; sistema?: JuegoPlan['sistema']; plataforma?: string; acabado: boolean }, ano: number, orden: number, ahora: number): JuegoPlan {
  return {
    clave: clavePlan(ano, j.id),
    ano,
    id: j.id,
    nombre: j.nombre,
    ...(j.sistema ? { sistema: j.sistema } : {}),
    ...(j.plataforma ? { plataforma: j.plataforma } : {}),
    orden,
    ...(j.acabado ? { otraVez: true as const } : {}),
    anadido: ahora,
    cambiado: ahora,
  }
}

export const siguienteOrden = (plan: JuegoPlan[], ano: number): number => Math.max(0, ...plan.filter((p) => p.ano === ano).map((p) => p.orden)) + 1

/** Los que hay que guardar para que un juego pase delante (-1) o detrás (1) del de al lado, entre los que no tienen mes o los de su mismo mes */
export function mover(plan: JuegoPlan[], clave: string, hacia: -1 | 1, porJugar: Set<string>, ahora: number): JuegoPlan[] {
  const p = plan.find((x) => x.clave === clave)
  if (!p) return []
  const suyos = plan.filter((x) => x.ano === p.ano && x.mes === p.mes && porJugar.has(x.clave)).sort(enOrden)
  const i = suyos.findIndex((x) => x.clave === clave)
  const otro = suyos[i + hacia]
  if (i < 0 || !otro) return []
  // Con el mismo número (dos copias juntas), cambiarlos no los movería
  const [a, b] = p.orden === otro.orden ? [otro.orden + hacia * 0.5, otro.orden] : [otro.orden, p.orden]
  return [
    { ...p, orden: a, cambiado: ahora },
    { ...otro, orden: b, cambiado: ahora },
  ]
}

/** Pasa al año siguiente los que no se han terminado o no caben. El mes no: era el de este año */
export function pasarDeAno(juegos: Previsto[], plan: JuegoPlan[], ano: number, ahora: number): { poner: JuegoPlan[]; quitar: string[] } {
  let orden = siguienteOrden(plan, ano)
  const ya = new Set(plan.map((p) => p.clave))
  const poner = juegos
    .filter((j) => !ya.has(clavePlan(ano, j.p.id)))
    .map(({ p }): JuegoPlan => {
      const { mes: _mes, ...resto } = p
      return { ...resto, clave: clavePlan(ano, p.id), ano, orden: orden++, cambiado: ahora }
    })
  return { poner, quitar: juegos.map((j) => j.p.clave) }
}

/** «14 de enero», y con el año si no es el del plan */
export function textoDia(t: number, ano: number): string {
  const d = new Date(t)
  return `${d.getDate()} de ${MESES[d.getMonth()]}${d.getFullYear() === ano ? '' : ` de ${d.getFullYear()}`}`
}

/** Horas para leer: «38 h», «7,5 h»; menos de una, en minutos */
export function textoHorasPlan(h: number): string {
  if (h > 0 && h < 1) return `${Math.max(1, Math.round(h * 60))} min`
  return `${h.toLocaleString('es-ES', { maximumFractionDigits: h < 10 ? 1 : 0 })} h`
}

/** Lo que se juega al día: «1 h 15 min» */
export function textoAlDia(h: number): string {
  const m = Math.round(h * 60)
  if (!m) return 'Nada'
  return [m >= 60 ? `${Math.floor(m / 60)} h` : '', m % 60 ? `${m % 60} min` : ''].filter(Boolean).join(' ')
}
