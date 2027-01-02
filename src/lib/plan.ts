/**
 * El plan de juegos de un año (v0.207.0, pedido por el usuario): qué juegos quiere jugar, los de la app y los de fuera, repartidos
 * por meses según lo que dura cada uno y las horas que juega al día, para ver si le da tiempo. Funciones puras. Se juegan
 * en el orden de la lista, uno, dos o tres a la vez (v0.208.0): las horas de cada día van a partes iguales y, al acabar uno, entra el
 * siguiente. El que tiene mes empieza ese mes y el que no, se coloca solo. Un juego que empieza va del tirón hasta que
 * se acaba (v0.210.0, petición del usuario): antes, uno sin mes le dejaba el sitio a los de un mes y seguía después. Ahora
 * espera a un hueco en el que no estorbe a los de un mes, y mientras entra otro que sí quepa o van más deprisa los demás.
 * Uno sin mes no empieza a final de mes para jugarlo un rato: esas horas son para los que ya van y, si no hay, quedan libres.
 */
import type { DatosCritica, EntradaDiario, Juego, JuegoFuera, JuegoPlan } from './almacen'
import type { SesionJuego } from './estadisticas'
import { claveMes, horasDelMes, lugarDe } from './fuera'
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

/** Un juego con mes puede esperar hasta este día a que acabe otro que ya va, para no llevar uno más por unos días */
const DIAS_DE_ESPERA = 7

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
  /** Las jugadas en el año del plan. De fuera no se sabe cuándo se jugaron: todas */
  jugadasAno: number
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
  /** Solo en el mes en curso, si había algo que jugar */
  marcha?: MarchaMes
}

/** Horas de un mes: las que tocaban en total, las que tocaban hasta ayer y las jugadas */
export interface Marcha {
  meta: number
  tocaban: number
  jugadas: number
}

/** Cómo va el mes frente a lo que tocaba al empezarlo (v0.211.0, pedido por el usuario) */
export interface MarchaMes extends Marcha {
  /** De cada juego, por su clave del plan */
  juegos: Map<string, Marcha>
  /** Horas por detrás (en negativo) o por delante; 0, al día */
  ventaja: number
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

/** Lo jugado este mes de uno de fuera; si entró en el plan a mitad de mes, desde entonces, como los de la app */
function delMes(p: JuegoPlan, fuera: JuegoFuera, ahora: number): number {
  const del = horasDelMes(fuera, ahora)
  return p.llevaba !== undefined && claveMes(p.anadido) === claveMes(ahora) ? Math.min(del, Math.max(0, (fuera.horas ?? 0) - p.llevaba)) : del
}

/** Desde cuándo cuenta para el reparto: uno que estaba en ratos sueltos, desde que pasó al plan */
const entraEl = (p: JuegoPlan): number => inicioDia(p.entra ?? p.anadido)

/** Con `corte`, como estaba todo al empezar ese día: sin lo que se ha jugado ni terminado después */
function preparar(d: DatosPlan, corte = Infinity): Previsto[] {
  const deApp = new Map(d.juegos.map((j) => [j.id, j]))
  const deFuera = new Map(d.fuera.map((j) => [j.id, j]))
  const diario = new Map(d.diario.map((e) => [e.id, e]))
  const [enero, fin] = [new Date(d.ano, 0, 1).getTime(), new Date(d.ano + 1, 0, 1).getTime()]
  return d.plan
    .filter((p) => p.ano === d.ano && !p.suelto)
    .sort(enOrden)
    .map((p) => {
      const [suyo, fuera, entrada, c] = [deApp.get(p.id), deFuera.get(p.id), diario.get(p.id), d.critica.get(p.id)]
      // El nombre y el sitio, los de ahora: pueden haber cambiado
      const actual: JuegoPlan = fuera ? { ...p, nombre: fuera.nombre, plataforma: fuera.plataforma } : suyo ? { ...p, nombre: suyo.nombre } : p
      const [dura, segun] = p.horas ? ([p.horas, 'mano'] as const) : c?.historia ? ([c.historia, 'historia'] as const) : c?.completo ? ([c.completo, 'completo'] as const) : []
      const suyas = d.sesiones.filter((s) => s.juegoId === p.id && s.inicio < corte && (!p.otraVez || s.fin > p.anadido))
      const ms = suyas.reduce((n, s) => n + s.ms, 0)
      const msAno = suyas.reduce((n, s) => (s.inicio >= enero && s.inicio < fin ? n + s.ms : n), 0)
      // De fuera solo se sabe el total: al volver a jugarlo, no dice lo de esta vez
      const jugadas = fuera ? (p.otraVez ? 0 : (fuera.horas ?? 0) - (corte < Infinity ? delMes(p, fuera, d.ahora) : 0)) : ms / HORA + (p.horasFuera ?? 0)
      // Sin fecha y al volver a jugarlo, lo terminado es lo de la otra vez: `cambiado` se mueve con cualquier retoque de la ficha
      const final = fuera ? (esFinal(fuera.estado) ? { estado: fuera.estado, fecha: fuera.fecha ?? (p.otraVez ? 0 : fuera.cambiado) } : undefined) : entrada
      // Ya estaba terminado al ponerlo en el plan: cuenta la próxima vez, o lo que diga el usuario
      const hecho = p.hecho ? { estado: 'terminado' as const, fecha: p.hecho } : final && (!p.otraVez || final.fecha > p.anadido) ? final : undefined
      const vale = hecho && hecho.fecha < corte ? hecho : undefined
      return {
        p: actual,
        ...(dura ? { dura, segun } : {}),
        jugadas,
        jugadasAno: fuera ? jugadas : msAno / HORA,
        faltan: vale || !dura ? 0 : Math.max(0, dura - jugadas),
        estado: vale?.estado ?? 'por jugar',
        ...(vale ? { hecho: vale.fecha } : {}),
        cabe: true,
      } satisfies Previsto
    })
}

interface Dia {
  t: number
  horas: number
  /** De 1 a 12; 13 a partir del año siguiente */
  mes: number
  /** Horas que hay desde ese día hasta el `DIAS_DE_ESPERA` de su mes, los dos incluidos */
  espera: number
}

/** Un juego que se está jugando o que espera, con lo que le falta. Con `mes`, el que le ha puesto el usuario */
interface Turno {
  j: Previsto
  falta: number
  mes?: number
  /** No entra antes de ese día */
  desde?: number
}

/**
 * Un día de juego: entran los que tienen mes, después lo que diga `llenar` y las horas van a partes iguales. Al acabar uno,
 * lo que sobra del día es para los demás y para el siguiente. Los que llevan mes cuentan entre ellos: aunque ya vayan todos
 * los que caben, entran, y durante ese tiempo va uno más.
 */
function jugarDia(dia: Dia, van: Turno[], conMes: Turno[], aLaVez: number, juega: (x: Turno, horas: number) => void, llenar?: (quedan: number) => void) {
  // Un día sin horas no se juega, tampoco para empezar. Las cuentas con decimales dejan restos de milésimas de segundo
  for (let quedan = dia.horas; quedan > MINIMO; ) {
    while (van.filter((x) => x.mes).length < aLaVez) {
      const k = conMes.findIndex((x) => x.mes! <= dia.mes && !(x.desde! > dia.t))
      if (k < 0) break
      // A principios de su mes, si van todos los que caben y alguno acaba en unos días, lo espera
      if (van.length >= aLaVez && conMes[k].mes === dia.mes && Math.min(...van.map((x) => x.falta)) * van.length <= dia.espera) break
      van.push(...conMes.splice(k, 1))
    }
    llenar?.(quedan)
    if (!van.length) break
    const parte = Math.min(quedan / van.length, ...van.map((x) => x.falta))
    quedan -= parte * van.length
    for (const x of van) {
      x.falta -= parte
      juega(x, parte)
    }
    for (let k = van.length - 1; k >= 0; k--) if (van[k].falta < MINIMO) van.splice(k, 1)
  }
}

/**
 * Coloca los juegos día a día desde `desde`: pone cuándo empieza y acaba cada uno, y lo que toca cada mes. Con `alJugar`, solo
 * dice lo que toca cada día hasta `fin`, y ninguno entra antes del día en que se puso en el plan
 */
function repartir(porJugar: Previsto[], meses: MesPlan[], { ano, ritmo }: DatosPlan, desde: number, fin = Infinity, alJugar?: (j: Previsto, t: number, horas: number) => void) {
  const hasta = new Date(ano + 1, 0, 1).getTime()
  // Lo de un año que ya ha pasado no se reparte: no queda dónde
  if (desde >= hasta) return
  const dias: Dia[] = []
  const tope = new Date(ano + 1 + AÑOS_DE_MAS, 0, 1).getTime()
  for (let t = desde; t < tope; t = diaSiguiente(t)) {
    const f = new Date(t)
    dias.push({ t, horas: horasDelDia(t, ritmo), mes: t < hasta ? f.getMonth() + 1 : 13, espera: 0 })
  }
  for (let k = dias.length - 1; k >= 0; k--) if (new Date(dias[k].t).getDate() <= DIAS_DE_ESPERA) dias[k].espera = dias[k].horas + (dias[k + 1]?.espera ?? 0)
  const turno = (j: Previsto): Turno => ({ j, falta: j.faltan, ...(j.p.mes ? { mes: j.p.mes } : {}), ...(alJugar ? { desde: entraEl(j.p) } : {}) })
  const conMes = porJugar.filter((j) => j.p.mes).sort((a, b) => a.p.mes! - b.p.mes! || enOrden(a.p, b.p)).map(turno)
  const sinMes = porJugar.filter((j) => !j.p.mes).map(turno)
  const van: Turno[] = []
  /** Con pocas horas al mes, el mínimo para empezar es menor: si no, no empezaría ninguno */
  const minimos = meses.map((m) => Math.min(HORAS_PARA_EMPEZAR, horasEntre(new Date(ano, m.mes - 1, 1).getTime(), new Date(ano, m.mes, 1).getTime(), ritmo) / ritmo.aLaVez / 4))

  /** Los que irían a la vez, como mucho, hasta que se acabe `x` si empieza ahora: los de un mes se le pueden juntar */
  const juntos = (x: Turno, i: number, quedan: number): number => {
    const copia = (y: Turno): Turno => ({ ...y })
    const [suyos, esperan, uno] = [van.map(copia), conMes.map(copia), copia(x)]
    suyos.push(uno)
    let mas = suyos.length
    for (let k = i; k < dias.length && uno.falta >= MINIMO; k++) {
      jugarDia(k === i ? { ...dias[k], horas: quedan } : dias[k], suyos, esperan, ritmo.aLaVez, () => (mas = Math.max(mas, suyos.length)))
    }
    return mas
  }
  /** Si a final de mes le tocan bastantes horas, o si lo acaba */
  const merece = (x: Turno, i: number, quedan: number): boolean => {
    const { t, mes } = dias[i]
    if (mes > 12) return true
    const suyas = leTocan(quedan + horasEntre(diaSiguiente(t), new Date(ano, mes, 1).getTime(), ritmo), x.falta, van.map((o) => o.falta))
    return suyas > x.falta - MINIMO || suyas >= minimos[mes - 1]
  }
  /** Empezarlo ya, aunque después vaya uno más: hasta que lleguen los de un mes hace la mitad, o en el año no sobran esas horas */
  const compensa = (x: Turno, i: number): boolean => {
    const [t, siguiente] = [dias[i].t, new Date(ano, conMes[0].mes! - 1, 1).getTime()]
    const hueco = horasEntre(t, siguiente, ritmo)
    const sobran = horasEntre(t, hasta, ritmo) - [...conMes, ...sinMes].reduce((n, o) => n + o.falta, 0)
    return hueco >= x.falta / 2 || hueco > sobran
  }
  /** Lo que había la última vez que no cupo ninguno: hasta que cambie, no se vuelve a mirar */
  let sinSitio = ''
  // Los que van desde hoy no esperan al mes que viene: son los que está jugando
  let primero = true
  for (let i = 0; i < dias.length && dias[i].t < fin && (van.length || conMes.length || sinMes.length); i++) {
    const dia = dias[i]
    const m = dia.mes <= 12 ? meses[dia.mes - 1] : undefined
    const llenar = (quedan: number) => {
      while (van.length < ritmo.aLaVez && sinMes.length) {
        const estado = `${alJugar ? i : dia.mes} ${van.map((x) => x.j.p.clave).join()} ${conMes.length}`
        if (estado === sinSitio) return
        const pueden = sinMes.filter((x) => !(x.desde! > dia.t) && (primero || merece(x, i, quedan)))
        const cuantos = pueden.map((x) => juntos(x, i, quedan))
        // El primero de la lista que va del tirón sin pasar de los que lleva a la vez. Si no hay ninguno, las horas son para los
        // que ya van; y si no va ninguno, con uno más cuando lleguen los de un mes, si compensa
        let k = cuantos.findIndex((c) => c <= ritmo.aLaVez)
        if (k < 0 && !van.length) k = pueden.findIndex((x) => primero || compensa(x, i))
        if (k < 0) {
          sinSitio = estado
          return
        }
        van.push(...sinMes.splice(sinMes.indexOf(pueden[k]), 1))
      }
    }
    jugarDia(dia, van, conMes, ritmo.aLaVez, (x, horas) => {
      x.j.empieza ??= dia.t
      if (x.falta < MINIMO) x.j.acaba = dia.t
      alJugar?.(x.j, dia.t, horas)
      if (!m) return
      let suya = m.partes.find((q) => q.juego === x.j)
      if (!suya) m.partes.push((suya = { juego: x.j, horas: 0, empieza: x.j.empieza >= new Date(ano, m.mes - 1, 1).getTime(), acaba: false }))
      suya.horas += horas
      suya.acaba = x.j.acaba !== undefined
      m.horas += horas
    }, llenar)
    if (dia.horas > MINIMO) primero = false
  }
}

/**
 * Lo que tocaba este mes, con el plan de ahora visto desde el día 1 (o desde que hay plan), frente a lo que se ha jugado. No se
 * guarda nada: si cambia el plan o el ritmo, cambia lo que tocaba. El que se termina antes de tiempo ahorra las horas que le
 * quedaban, y las que se juegan por encima de lo que dura no adelantan nada.
 */
function marchaDelMes(d: DatosPlan, todos: Previsto[], hoy: number): MarchaMes | undefined {
  const f = new Date(hoy)
  const [primero, fin] = [new Date(d.ano, f.getMonth(), 1).getTime(), new Date(d.ano, f.getMonth() + 1, 1).getTime()]
  const suyos = d.plan.filter((p) => p.ano === d.ano && !p.suelto)
  if (!suyos.length) return undefined
  const desde = Math.min(hoy, Math.max(primero, Math.min(...suyos.map(entraEl))))
  const juegos = new Map<string, Marcha>()
  const de = (clave: string) => juegos.get(clave) ?? (juegos.set(clave, { meta: 0, tocaban: 0, jugadas: 0 }), juegos.get(clave)!)
  const vacios = MESES.map((_, i): MesPlan => ({ mes: i + 1, partes: [], hechos: [], horas: 0, disponibles: 0, estado: 'futuro' }))
  repartir(preparar(d, desde).filter((j) => j.estado === 'por jugar' && j.dura), vacios, d, desde, fin, (j, t, horas) => {
    const suya = de(j.p.clave)
    suya.meta += horas
    if (t < hoy) suya.tocaban += horas
  })
  const total: Marcha = { meta: 0, tocaban: 0, jugadas: 0 }
  for (const j of todos) {
    if (!j.dura) continue
    const fuera = d.fuera.find((x) => x.id === j.p.id)
    const ms = d.sesiones.reduce((n, s) => (s.juegoId === j.p.id && s.inicio >= desde && (!j.p.otraVez || s.fin > j.p.anadido) ? n + s.ms : n), 0)
    const jugadas = fuera ? (j.p.otraVez ? 0 : delMes(j.p, fuera, d.ahora)) : ms / HORA
    if (!juegos.has(j.p.clave) && jugadas < MINIMO) continue
    const suya = de(j.p.clave)
    suya.jugadas = jugadas
    const utiles = Math.max(0, jugadas - Math.max(0, j.jugadas - j.dura))
    const ahorro = j.estado !== 'por jugar' ? Math.max(0, suya.meta - utiles) : 0
    total.meta += suya.meta - ahorro
    total.tocaban += suya.tocaban - ahorro
    total.jugadas += utiles
  }
  if (total.meta < MINIMO) return undefined
  // Un día de más o de menos es ir al día
  const margen = Math.max(1, (5 * d.ritmo.semana + 2 * d.ritmo.finde) / 7)
  const ventaja = total.jugadas - total.tocaban
  return { ...total, tocaban: Math.max(0, total.tocaban), juegos, ventaja: Math.abs(ventaja) > margen + MINIMO ? ventaja : 0 }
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
  if (ritmo.semana > 0 || ritmo.finde > 0) repartir(porJugar, meses, d, pasado ? hasta : Math.max(desde, hoy))
  const enCurso = meses.find((m) => m.estado === 'en curso')
  if (enCurso) enCurso.marcha = marchaDelMes(d, todos, hoy)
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

/** Un juego de ratos sueltos (v0.214.0, pedido por el usuario), con sus horas del año, de este mes y en total */
export interface RatoSuelto {
  p: JuegoPlan
  ano: number
  mes: number
  total: number
}

/** Los de ratos sueltos de ese año, del más jugado al menos. De fuera solo se sabe el total: las del año, desde que se puso */
export function ratosSueltos({ plan, ano, juegos, fuera, sesiones, ahora }: Pick<DatosPlan, 'plan' | 'ano' | 'juegos' | 'fuera' | 'sesiones' | 'ahora'>): RatoSuelto[] {
  return plan
    .filter((p) => p.suelto && p.ano === ano)
    .map((p): RatoSuelto => {
      const [suyo, otro] = [juegos.find((j) => j.id === p.id), fuera.find((j) => j.id === p.id)]
      if (otro) {
        const total = p.hasta ?? otro.horas ?? 0
        return { p: { ...p, nombre: otro.nombre, plataforma: otro.plataforma }, ano: Math.max(0, total - (p.llevaba ?? total - horasDelMes(otro, ahora))), mes: p.hasta === undefined ? delMes(p, otro, ahora) : 0, total }
      }
      // Uno que era de fuera y ahora está en la app: lo que se jugó fuera desde que se puso también es de este año
      const deFuera = p.horasFuera ?? 0
      const r = { p: suyo ? { ...p, nombre: suyo.nombre } : p, ano: Math.max(0, deFuera - (p.llevaba ?? deFuera)), mes: 0, total: deFuera }
      for (const s of sesiones) {
        if (s.juegoId !== p.id) continue
        r.total += s.ms / HORA
        if (new Date(s.inicio).getFullYear() === ano) r.ano += s.ms / HORA
        if (claveMes(s.inicio) === claveMes(ahora)) r.mes += s.ms / HORA
      }
      return r
    })
    .sort((a, b) => b.ano - a.ano || enOrden(a.p, b.p))
}

/**
 * Los de ratos sueltos del año anterior, para seguir con ellos en este (v0.233.0). Los de allí se quedan, con sus horas: `antes` los
 * cierra, porque de los de fuera solo se sabe el total y seguirían sumando. Lo jugado en lo que va de mes ya es de este año
 */
export function ratosDelAnterior({ plan, ano, juegos, fuera, ahora }: Pick<DatosPlan, 'plan' | 'ano' | 'juegos' | 'fuera' | 'ahora'>): { poner: JuegoPlan[]; antes: JuegoPlan[] } {
  const r: { poner: JuegoPlan[]; antes: JuegoPlan[] } = { poner: [], antes: [] }
  // Uno que no ha empezado, no: se llevaría lo que se juegue en lo que queda de este
  if (ano > new Date(ahora).getFullYear()) return r
  let orden = siguienteOrden(plan, ano)
  for (const p of plan.filter((x) => x.suelto && x.ano === ano - 1).sort(enOrden)) {
    const otro = fuera.find((j) => j.id === p.id)
    const nueva = plan.find((x) => x.clave === clavePlan(ano, p.id))
    // Puesto ya a mano en el nuevo: el de antes se cierra igual, o contarían las mismas horas los dos
    if (nueva && otro && p.hasta === undefined) r.antes.push({ ...p, hasta: nueva.llevaba ?? (otro.horas ?? 0) - horasDelMes(otro, ahora), cambiado: ahora })
    if (nueva || (!otro && !juegos.some((j) => j.id === p.id))) continue
    const { hasta: _h, hecho: _f, entra: _e, ...resto } = p
    const llevaba = otro ? (otro.horas ?? 0) - horasDelMes(otro, ahora) : p.horasFuera
    r.poner.push({ ...resto, clave: clavePlan(ano, p.id), ano, orden: orden++, ...(llevaba === undefined ? {} : { llevaba }), anadido: ahora, cambiado: ahora })
    if (otro) r.antes.push({ ...p, hasta: llevaba, cambiado: ahora })
  }
  return r
}

export interface HorasPlataforma {
  nombre: string
  horas: number
}

/**
 * De más a menos horas. Las de los ya terminados o abandonados, las que se jugaron; las demás, las previstas. Con `todos`, las
 * del año entero: también las ya jugadas de los que siguen a medias (v0.214.0; el total bajaba según se jugaba)
 */
export function porPlataforma(meses: MesPlan[], todos?: Previsto[]): HorasPlataforma[] {
  const r = new Map<string, number>()
  const suma = (p: JuegoPlan, horas: number) => r.set(lugarDe(p), (r.get(lugarDe(p)) ?? 0) + horas)
  for (const m of meses) {
    if (!todos) for (const j of m.hechos) suma(j.p, j.jugadas)
    for (const x of m.partes) suma(x.juego.p, x.horas)
  }
  for (const j of todos ?? []) suma(j.p, j.jugadasAno)
  return [...r].filter(([, horas]) => horas > MINIMO).map(([nombre, horas]) => ({ nombre, horas })).sort((a, b) => b.horas - a.horas || a.nombre.localeCompare(b.nombre, 'es'))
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
  return d.getMonth() === 11 && !plan.some((p) => p.ano === ano && !p.suelto) ? ano + 1 : ano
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
