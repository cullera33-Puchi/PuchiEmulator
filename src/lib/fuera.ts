/**
 * Juegos que se juegan fuera de la app (v0.192.0, pedido por el usuario): Nintendo Switch 2, PlayStation 5, PC… Sirven de
 * registro, con su estado, su nota y sus horas puestas a mano, y salen en el diario, en los resúmenes y en los textos para
 * el chat. Funciones puras. Se añaden uno a uno o pegando una lista, que nunca cambia lo que ya estaba puesto.
 */
import type { EntradaDiario, EstadoFuera, Juego, JuegoFuera } from './almacen'
import { ajustarNota, esFinal, type Final } from './notaJuego'
import { CONSOLAS_APP, consolaDe, SISTEMAS, type Sistema } from './sistemas'

/** Las que más usa el usuario van primero */
export const PLATAFORMAS_HABITUALES = ['PC', 'Nintendo Switch 2', 'PlayStation 5'] as const
export const PLATAFORMAS_FUERA: readonly string[] = [...PLATAFORMAS_HABITUALES, 'Nintendo Switch', 'PlayStation 4', 'PlayStation 3', 'Xbox Series', 'Xbox One', 'Xbox 360', 'Xbox', 'Wii U', 'Wii', 'Steam Deck', 'Mac', 'iPhone y iPad', 'Android']
/** Las de la app, para lo que se juega en la consola de verdad */
export const PLATAFORMAS_APP: readonly string[] = (Object.keys(SISTEMAS) as Sistema[]).map((s) => SISTEMAS[s].nombre)

export const MAXIMO_NOMBRE = 200
export const MAXIMO_PLATAFORMA = 40
export const MAXIMO_HORAS = 20_000

export const ESTADOS_FUERA: [EstadoFuera, string][] = [
  ['pendiente', 'Pendiente'],
  ['jugando', 'Jugando'],
  ['terminado', 'Terminado'],
  ['abandonado', 'Abandonado'],
]

/** En minúsculas, sin acentos y solo con letras y cifras: para comparar nombres */
const clave = (t: string) =>
  t
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' y ')
    .replace(/[^a-z0-9]+/g, '')

const OTROS_NOMBRES: Record<string, string> = {
  switch2: 'Nintendo Switch 2',
  nsw2: 'Nintendo Switch 2',
  ns2: 'Nintendo Switch 2',
  sw2: 'Nintendo Switch 2',
  switch: 'Nintendo Switch',
  nsw: 'Nintendo Switch',
  ps5: 'PlayStation 5',
  play5: 'PlayStation 5',
  ps4: 'PlayStation 4',
  play4: 'PlayStation 4',
  ps3: 'PlayStation 3',
  ps2: 'PlayStation 2',
  ps1: 'PlayStation',
  psx: 'PlayStation',
  psvita: 'PS Vita',
  vita: 'PS Vita',
  ordenador: 'PC',
  windows: 'PC',
  steam: 'PC',
  pcsteam: 'PC',
  xboxseriesx: 'Xbox Series',
  xboxseriess: 'Xbox Series',
  xboxseriesxs: 'Xbox Series',
  iphone: 'iPhone y iPad',
  ipad: 'iPhone y iPad',
  ios: 'iPhone y iPad',
  snes: 'Super Nintendo',
  n64: 'Nintendo 64',
  gba: 'Game Boy Advance',
  gbc: 'Game Boy Color',
  gb: 'Game Boy',
  ds: 'Nintendo DS',
  nds: 'Nintendo DS',
  '3ds': 'Nintendo 3DS',
  gc: 'GameCube',
  nintendogamecube: 'GameCube',
}
const CONOCIDAS = new Map<string, string>([...[...PLATAFORMAS_FUERA, ...PLATAFORMAS_APP].map((p) => [clave(p), p] as [string, string]), ...Object.entries(OTROS_NOMBRES)])

/** Para saber si dos nombres son el mismo juego; en otro alfabeto, tal cual */
const claveNombre = (t: string) => clave(t) || t.replace(/\s+/g, ' ').trim().toLowerCase()

/** Un guion, un interrogante o nada: no hay dato */
const SIN_DATO = /^(?:[-–—?\s]*|n\/?[ad]|s\/?d|sin (?:datos?|plataforma|fecha|nota|indicar|plataforma indicada)|desconocid[ao]|no se sabe)$/i

/** El nombre de la app para una plataforma escrita de cualquier forma; undefined si no dice ninguna */
export function plataformaDe(texto: string | undefined): string | undefined {
  const t = (texto ?? '').replace(/\s+/g, ' ').trim()
  if (SIN_DATO.test(t)) return undefined
  return CONOCIDAS.get(clave(t)) ?? t.replace(/\|/g, '/').slice(0, MAXIMO_PLATAFORMA)
}

/** Las letras que salen en lugar de la carátula */
export function siglas(plataforma: string | undefined): string {
  if (!plataforma) return '?'
  const cortas: Record<string, string> = { 'Nintendo Switch 2': 'SW2', 'Nintendo Switch': 'SW', 'PlayStation 5': 'PS5', 'PlayStation 4': 'PS4', 'PlayStation 3': 'PS3', 'Xbox Series': 'XS', 'Xbox One': 'ONE', 'Xbox 360': '360', Xbox: 'XB', 'Steam Deck': 'DECK', 'iPhone y iPad': 'iOS', Android: 'AND' }
  if (cortas[plataforma]) return cortas[plataforma]
  const s = (Object.keys(SISTEMAS) as Sistema[]).find((x) => SISTEMAS[x].nombre === plataforma)
  return s ? SISTEMAS[s].corto : plataforma.slice(0, 4)
}

/** Con la forma de los identificadores de la app, para que sirva en los mismos almacenes y en la copia */
export function idNuevo(): string {
  return [...crypto.getRandomValues(new Uint8Array(20))].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/* ---- En las listas de la app ---- */

/** Un juego terminado o abandonado para las listas: de la app, con su consola, o de fuera, con su plataforma */
export interface EntradaVista {
  id: string
  nombre: string
  /** Solo en los de la app */
  sistema?: Sistema
  plataforma?: string
  estado: Final
  /** 0, no se sabe */
  fecha: number
  precision?: JuegoFuera['precision']
  nota?: number
  /** Horas puestas a mano, en ms */
  ms?: number
}

export const esDeFuera = (e: Pick<EntradaVista, 'sistema'>): boolean => e.sistema === undefined

/** El diario de la app y, con él, los terminados y abandonados de fuera */
export function conFuera(diario: EntradaDiario[], fuera: JuegoFuera[]): EntradaVista[] {
  return [
    ...diario,
    ...fuera.flatMap((j): EntradaVista[] =>
      esFinal(j.estado) ? [{ id: j.id, nombre: j.nombre, plataforma: j.plataforma, estado: j.estado, fecha: j.fecha ?? 0, precision: j.precision, nota: j.nota, ms: j.horas ? j.horas * 3_600_000 : undefined }] : [],
    ),
  ]
}

/** La consola como en el resto de la app o, de fuera, la plataforma */
export const lugarDe = (e: Pick<EntradaVista, 'sistema' | 'plataforma'>): string => (e.sistema ? CONSOLAS_APP[consolaDe(e.sistema)].nombre : (e.plataforma ?? 'sin plataforma'))

const deNombre = (a: { nombre: string }, b: { nombre: string }) => a.nombre.localeCompare(b.nombre, 'es', { numeric: true, sensitivity: 'base' })

export const claveMes = (t: number): string => `${new Date(t).getFullYear()}-${String(new Date(t).getMonth() + 1).padStart(2, '0')}`

/**
 * Le pone las horas jugadas. De fuera solo se sabe el total: al cambiarlo se apunta lo que llevaba al empezar el mes, y lo que
 * suba es lo de este mes (v0.211.0). Las que se ponen el mismo día que se añade son las de antes.
 */
export function conHorasPuestas(j: JuegoFuera, horas: number | undefined, ahora = Date.now()): JuegoFuera {
  const mes = claveMes(ahora)
  const recien = new Date(j.anadido).toDateString() === new Date(ahora).toDateString()
  const antes = recien ? (horas ?? 0) : j.antesDelMes?.mes === mes ? j.antesDelMes.horas : (j.horas ?? 0)
  return { ...j, horas, antesDelMes: { mes, horas: antes } }
}

/** Las que lleva este mes, según lo que se ha ido poniendo */
export const horasDelMes = (j: JuegoFuera, ahora: number): number => (j.antesDelMes?.mes === claveMes(ahora) ? Math.max(0, (j.horas ?? 0) - j.antesDelMes.horas) : 0)

/** Los de fuera por estado, para «Mis juegos» */
export function repartirFuera(fuera: JuegoFuera[]): { jugando: JuegoFuera[]; pendientes: JuegoFuera[]; sinPlataforma: JuegoFuera[] } {
  return {
    jugando: fuera.filter((j) => j.estado === 'jugando').sort((a, b) => b.cambiado - a.cambiado || deNombre(a, b)),
    pendientes: fuera.filter((j) => j.estado === 'pendiente').sort(deNombre),
    sinPlataforma: fuera.filter((j) => !j.plataforma).sort((a, b) => (b.fecha ?? 0) - (a.fecha ?? 0) || deNombre(a, b)),
  }
}

/* ---- Fechas que no se saben del todo ---- */

export interface FechaLeida {
  fecha: number
  precision?: 'mes' | 'ano'
}

const dosCifras = (n: number) => String(n).padStart(2, '0')

/** «14/03/2023», «2023-03-14», «03/2023», «2023-03» o «2023»; null si no es una fecha posible */
export function leerFecha(texto: string, ahora: number): FechaLeida | null {
  const t = texto.trim()
  const dia = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t)
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t)
  const mes = /^(\d{1,2})[/.-](\d{4})$/.exec(t)
  const mesIso = /^(\d{4})-(\d{1,2})$/.exec(t)
  const ano = /^(\d{4})$/.exec(t)
  const [a, m, d] = dia ? [dia[3], dia[2], dia[1]] : iso ? [iso[1], iso[2], iso[3]] : mes ? [mes[2], mes[1], '15'] : mesIso ? [mesIso[1], mesIso[2], '15'] : ano ? [ano[1], '7', '1'] : []
  if (!a) return null
  const f = new Date(Number(a), Number(m) - 1, Number(d), 12)
  if (Number(a) < 1970 || f.getMonth() !== Number(m) - 1 || f.getDate() !== Number(d)) return null
  const precision = ano ? 'ano' : mes || mesIso ? 'mes' : undefined
  // El mes y el año en curso valen, aunque su día de en medio no haya llegado
  const hoy = new Date(ahora)
  const enCurso = f.getFullYear() === hoy.getFullYear() && (precision === 'ano' || (precision === 'mes' && f.getMonth() === hoy.getMonth()))
  if (f.getTime() > ahora && !enCurso && f.toDateString() !== hoy.toDateString()) return null
  return { fecha: Math.min(f.getTime(), ahora), ...(precision ? { precision } : {}) }
}

/** Como se escribe en los textos: el día, el mes o solo el año */
export function textoFecha(f: { fecha?: number; precision?: 'mes' | 'ano' }): string {
  if (!f.fecha) return ''
  const d = new Date(f.fecha)
  if (f.precision === 'ano') return String(d.getFullYear())
  const mes = `${dosCifras(d.getMonth() + 1)}/${d.getFullYear()}`
  return f.precision === 'mes' ? mes : `${dosCifras(d.getDate())}/${mes}`
}

/* ---- Pegar una lista ---- */

const ESTADOS_TEXTO: Record<string, EstadoFuera> = {
  pendiente: 'pendiente', pendientes: 'pendiente', porjugar: 'pendiente', probado: 'pendiente', probando: 'pendiente', wishlist: 'pendiente',
  jugando: 'jugando', encurso: 'jugando', jugandoahora: 'jugando',
  terminado: 'terminado', terminados: 'terminado', completado: 'terminado', acabado: 'terminado', pasado: 'terminado',
  abandonado: 'abandonado', abandonados: 'abandonado', dejado: 'abandonado',
}

const numero = (t: string, maximo: number): number | null => {
  // «1.200» son mil doscientas
  const m = /^(\d{1,5}(?:[.,]\d+)?)\s*(?:h|horas?)?$/i.exec(t.trim().replace(/^(\d{1,2})\.(\d{3})(?!\d)/, '$1$2'))
  const n = m ? Number(m[1].replace(',', '.')) : NaN
  return n >= 0 && n <= maximo ? n : null
}

/**
 * Una nota escrita, como se guarda (de 0 a 10). Desde la v0.196.0 van de 0 a 100, pero una lista puede traerlas de 0 a 10: manda lo
 * que diga («8,5/10», «85/100») y, si no dice nada, hasta 10 es sobre 10.
 */
export function leerNota(t: string): number | null {
  const m = /^(\d{1,3}(?:[.,]\d+)?)\s*(?:\/\s*(100?))?$/.exec(t.trim())
  if (!m) return null
  const n = Number(m[1].replace(',', '.'))
  const sobre = m[2] ? Number(m[2]) : n <= 10 ? 10 : 100
  return n <= sobre ? ajustarNota((n * 10) / sobre) : null
}

export interface ListaFuera {
  nuevos: JuegoFuera[]
  /** Los que ya estaban y ganan algún dato que les faltaba. Lo que tenían puesto no cambia */
  completados: JuegoFuera[]
  /** Comentarios de los nuevos, y de los que no tenían */
  comentarios: { id: string; texto: string }[]
  /** Ya estaban y no traen nada que falte */
  iguales: number
  /** Son de una consola de la app y ya están en ella: allí tienen su estado y su nota */
  enApp: string[]
  sinPlataforma: number
  /** Líneas con algo que no se entiende: esa parte se deja en blanco */
  dudosas: number
  /** El mismo juego otra vez en la lista, con otros datos: cada juego tiene una sola ficha y se queda la primera (v0.195.0) */
  repetidos: string[]
  /** Líneas con barras que no valen: sin nombre o con un estado que no existe */
  malas: number
}

/** Sin los campos que están pero vacíos, para que no tapen un dato */
const sinHuecos = (j: JuegoFuera): JuegoFuera => Object.fromEntries(Object.entries(j).filter(([, v]) => v !== undefined)) as unknown as JuegoFuera

/** La primera línea de una tabla */
const CABECERA = /^(?:nombre|juego|t[ií]tulo)$/i

/**
 * Una línea por juego: nombre | plataforma | estado | mi nota | fecha | horas | comentario. Solo hacen falta las tres
 * primeras, y un guion es que no hay dato. Se saltan los textos de alrededor y las líneas de una tabla de Markdown.
 * `comentadas`, los identificadores que ya tienen comentario.
 */
export function leerListaFuera(texto: string, fuera: JuegoFuera[], enLaApp: Pick<Juego, 'nombre' | 'sistema'>[], comentadas: Set<string>, ahora: number): ListaFuera {
  const r: ListaFuera = { nuevos: [], completados: [], comentarios: [], iguales: 0, enApp: [], sinPlataforma: 0, dudosas: 0, repetidos: [], malas: 0 }
  const deLaApp = new Set(enLaApp.map((j) => `${claveNombre(j.nombre)}|${SISTEMAS[j.sistema].nombre}`))
  // Los que hay y los que se van añadiendo: una lista puede traer el mismo juego dos veces
  const todos = [...fuera]
  const cambiados = new Map<string, JuegoFuera>()
  const nuevos = new Set<string>()
  for (const cruda of texto.split(/\r?\n/)) {
    if (!cruda.includes('|')) continue
    const campos = cruda
      .replace(/[`*]/g, '')
      .replace(/^\s*(?:[-•]\s+|\d+[.)]\s+)?\|?/, '')
      .replace(/\|\s*$/, '')
      .split('|')
      .map((c) => c.replace(/\s+/g, ' ').trim())
    if (CABECERA.test(campos[0]) || campos.every((c) => /^:?-+:?$/.test(c))) continue
    if (campos.length < 3) {
      r.malas++
      continue
    }
    const [nombre, donde, como, laNota = '', cuando = '', lasHoras = '', ...resto] = campos
    const estado = ESTADOS_TEXTO[clave(como)]
    if (SIN_DATO.test(nombre) || !estado) {
      r.malas++
      continue
    }
    const plataforma = plataformaDe(donde)
    const nota = SIN_DATO.test(laNota) ? undefined : leerNota(laNota)
    const fecha = SIN_DATO.test(cuando) ? undefined : leerFecha(cuando, ahora)
    const horas = SIN_DATO.test(lasHoras) ? undefined : numero(lasHoras, MAXIMO_HORAS)
    if (nota === null || fecha === null || horas === null) r.dudosas++
    const comentario = resto.filter((c) => !SIN_DATO.test(c)).join(' / ').trim()
    const datos = {
      ...(plataforma ? { plataforma } : {}),
      ...(typeof nota === 'number' ? { nota } : {}),
      // La fecha es la de terminarlo o dejarlo: en los demás no dice nada
      ...(fecha && esFinal(estado) ? fecha : {}),
      ...(horas ? { horas } : {}),
    }
    if (plataforma && deLaApp.has(`${claveNombre(nombre)}|${plataforma}`)) {
      r.enApp.push(nombre)
      continue
    }
    // El mismo juego en dos plataformas son dos; si una de las dos no la dice, es el mismo
    const n = claveNombre(nombre)
    const suyos = todos.filter((j) => claveNombre(j.nombre) === n)
    const ya = suyos.find((j) => j.plataforma === plataforma) ?? (plataforma ? suyos.find((j) => !j.plataforma) : suyos[0])
    if (ya) {
      const antes = sinHuecos(ya)
      // La fecha solo vale si está en el mismo estado: la de terminar no es la de abandonar
      const { fecha: f, precision: p, ...demas } = datos as Partial<JuegoFuera>
      const conFecha = f && !antes.fecha && antes.estado === estado ? { fecha: f, ...(p ? { precision: p } : {}) } : {}
      const junto = { ...demas, ...conFecha, ...antes }
      const gana = Object.keys(junto).length > Object.keys(antes).length
      const comenta = !!comentario && !comentadas.has(ya.id) && !r.comentarios.some((c) => c.id === ya.id)
      if (comenta) r.comentarios.push({ id: ya.id, texto: comentario })
      if (gana) {
        cambiados.set(ya.id, { ...junto, cambiado: ahora })
        todos[todos.findIndex((j) => j.id === ya.id)] = cambiados.get(ya.id)!
      } else if (!comenta) {
        const distinto = estado !== ya.estado || (comentario && r.comentarios.some((c) => c.id === ya.id && c.texto !== comentario)) || (Object.keys(datos) as (keyof typeof datos)[]).some((k) => datos[k] !== antes[k])
        if (nuevos.has(ya.id) && distinto) r.repetidos.push(nombre)
        else r.iguales++
      }
      continue
    }
    const j: JuegoFuera = { id: idNuevo(), nombre: nombre.slice(0, MAXIMO_NOMBRE), estado, ...datos, anadido: ahora, cambiado: ahora }
    todos.push(j)
    nuevos.add(j.id)
    cambiados.set(j.id, j)
    if (comentario) r.comentarios.push({ id: j.id, texto: comentario })
  }
  for (const j of cambiados.values()) (nuevos.has(j.id) ? r.nuevos : r.completados).push(j)
  r.sinPlataforma = r.nuevos.filter((j) => !j.plataforma).length
  return r
}
