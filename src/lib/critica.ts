/**
 * Nota de Metacritic, horas de HowLongToBeat e impacto histórico de cada juego (v0.191.0, pedido por el usuario). La app no las busca: saca la
 * lista de juegos en un texto, Claude la devuelve rellena en el chat y se pega aquí. Se guardan solo en el iPhone.
 */
import type { DatosCritica, Juego } from './almacen'
import { normalizar } from './biblioteca'
import { puntos } from './notaJuego'
import { SISTEMAS } from './sistemas'

/** Lo que se tarda en acabarlo: la historia o, si no se sabe, lo que haya */
export const horasDe = (d: DatosCritica | undefined): number | undefined => d?.historia ?? d?.completo

export type TramoHoras = 'corto' | 'medio' | 'largo'
export const TRAMOS: { tramo: TramoHoras; nombre: string; desde: number; hasta: number }[] = [
  { tramo: 'corto', nombre: 'Hasta 10 h', desde: 0, hasta: 10 },
  { tramo: 'medio', nombre: 'De 10 a 30 h', desde: 10, hasta: 30 },
  { tramo: 'largo', nombre: 'Más de 30 h', desde: 30, hasta: Infinity },
]
export const NOTAS_MINIMAS = [90, 80, 70] as const

export const IMPACTOS = [3, 4, 5] as const
/** La frase del impacto, como mucho */
export const MAXIMO_PORQUE = 200

export interface FiltroCritica {
  minima?: number
  /** Mi nota desde esta, de 0 a 100 (v0.196.0) */
  mia?: number
  /** Impacto histórico desde este */
  impacto?: number
  tramo?: TramoHoras
}

/** Un juego sin el dato que se filtra no sale: no se sabe si cumple */
export function pasaFiltro(d: DatosCritica | undefined, { minima, mia, tramo, impacto }: FiltroCritica, nota?: number): boolean {
  if (mia !== undefined && !(nota !== undefined && puntos(nota) >= mia)) return false
  if (impacto !== undefined && !(d?.impacto !== undefined && d.impacto >= impacto)) return false
  if (minima !== undefined && !(d?.nota !== undefined && d.nota >= minima)) return false
  if (tramo) {
    const h = horasDe(d)
    const t = TRAMOS.find((x) => x.tramo === tramo)!
    if (h === undefined || (t.desde > 0 && h <= t.desde) || h > t.hasta) return false
  }
  return true
}

export const textoHoras = (h: number): string => `${h.toLocaleString('es-ES', { maximumFractionDigits: 1 })} h`
export const textoCritica = (d: DatosCritica): string => (d.nota === undefined ? '' : `${d.estimada ? '~' : ''}${d.nota}`)

/** ¿Hay algo que enseñar? Un juego buscado sin ningún dato también tiene su ficha */
export const conAlgo = (d: DatosCritica | undefined): boolean => !!d && (d.nota !== undefined || horasDe(d) !== undefined || d.impacto !== undefined)

/** «Metacritic 91, 22 h, 27 h al completo, impacto histórico 4 de 5» */
export function resumenCritica(d: DatosCritica | undefined): string {
  if (!d) return ''
  return [
    d.nota === undefined ? '' : `${d.estimada ? 'Nota aproximada' : 'Metacritic'} ${d.nota}`,
    d.historia === undefined ? '' : textoHoras(d.historia),
    d.completo === undefined ? '' : `${textoHoras(d.completo)} al completo`,
    d.impacto === undefined ? '' : `impacto histórico ${d.impacto} de 5`,
  ]
    .filter(Boolean)
    .join(', ')
}

/** Un código corto por juego: el principio de su identificador, tan largo como haga falta para que no se repita */
export function codigos(juegos: Pick<Juego, 'id'>[]): Map<string, string> {
  const ids = [...new Set(juegos.map((j) => j.id))].sort()
  const comunes = (a: string | undefined, b: string) => {
    let n = 0
    while (a && n < a.length && a[n] === b[n]) n++
    return n
  }
  return new Map(ids.map((id, i) => [id, id.slice(0, Math.max(6, comunes(ids[i - 1], id) + 1, comunes(ids[i + 1], id) + 1))]))
}

const limpio = (t: string) => t.replace(/\s+/g, ' ').replace(/\|/g, '/').trim()

/** Un juego de la app, con su consola, o de fuera, con su plataforma (v0.192.0) */
export type JuegoDeLista = Pick<Juego, 'id' | 'nombre'> & { sistema?: Juego['sistema']; plataforma?: string }
const plataforma = (j: JuegoDeLista): string => (j.sistema ? SISTEMAS[j.sistema].nombre : limpio(j.plataforma ?? '-'))

/** La lista para el chat, con lo que se pide y cómo tiene que volver */
export function textoParaRellenar(juegos: JuegoDeLista[], todos: JuegoDeLista[] = juegos): string {
  const codigo = codigos(todos)
  const lista = [...juegos].sort((a, b) => plataforma(a).localeCompare(plataforma(b), 'es') || a.nombre.localeCompare(b.nombre, 'es', { numeric: true }))
  return `Busca la nota, la duración y el impacto histórico de ${juegos.length === 1 ? 'este juego' : `estos ${juegos.length} juegos`} de mi biblioteca, cada uno en su plataforma (con un guion, no está indicada: la versión más conocida):
- Nota: la de la crítica en Metacritic, de 0 a 100. Si el juego no está allí (los anteriores a 1996 o así no suelen estar), pon una aproximada con las críticas que encuentres y una ~ delante, como ~85.
- Horas: las de HowLongToBeat, la historia principal y todo al completo.
- Impacto histórico: tu valoración de 1 a 5 de lo que supuso para los videojuegos, y por qué en una frase corta, sin contar la trama. 5, cambió la industria o creó un género; 4, muy influyente; 3, importante en su género o en su consola; 2, recordado por sus jugadores; 1, poca huella.
- Un guion si no hay dato. No te inventes notas ni horas.

Devuélvemelo en un bloque de código, una línea por juego, con el código sin cambiar y así, para pegarlo en mi app:
código | nota | horas de la historia | horas al completo | impacto | por qué | nombre
Si son muchos, hazlo por partes: puedo pegarlas una a una.

${lista.map((j) => `${codigo.get(j.id)} | ${limpio(j.nombre)} | ${plataforma(j)}`).join('\n')}
`
}

export interface LineasLeidas {
  /** Uno por juego reconocido, también los que vuelven sin ningún dato: ya se han buscado */
  datos: DatosCritica[]
  conDatos: number
  /** Líneas con forma de respuesta que no son de ningún juego */
  sinJuego: number
  /** Líneas de un juego con algo que no se entiende */
  malas: number
}

const VACIO = /^(?:[-–—?]*|n\/?[ad]|s\/?d|sin datos?|no hay)$/i

/** undefined, no hay dato; null, no se entiende */
function leerNumero(t: string, maximo: number): number | undefined | null {
  const s = t.trim()
  if (VACIO.test(s)) return undefined
  const m = /^~?\s*(\d{1,4}(?:[.,]\d+)?)\s*(½)?\s*(?:h|horas?|hours?|\/\s*100)?$/i.exec(s)
  if (!m) return null
  const n = Number(m[1].replace(',', '.')) + (m[2] ? 0.5 : 0)
  return n >= 0 && n <= maximo ? n : null
}

/** Lo que devuelve Claude, pegado tal cual: se saltan los textos de alrededor y las líneas de la propia lista */
export function leerRespuesta(texto: string, juegos: Pick<Juego, 'id' | 'nombre'>[], ahora: number): LineasLeidas {
  const ids = [...new Set(juegos.map((j) => j.id))]
  const porNombre = new Map<string, string | null>()
  for (const j of juegos) {
    const n = normalizar(limpio(j.nombre))
    // Dos juegos con el mismo nombre (en dos consolas): por el nombre no se sabe cuál
    porNombre.set(n, porNombre.has(n) ? null : j.id)
  }
  const datos = new Map<string, DatosCritica>()
  let sinJuego = 0
  let malas = 0
  for (const cruda of texto.split(/\r?\n/)) {
    const campos = cruda
      .replace(/[`*]/g, '')
      .replace(/^\s*(?:[-•]\s+|\d+[.)]\s+)?\|?/, '')
      .replace(/\|\s*$/, '')
      .split('|')
      .map((c) => c.trim())
    if (campos.length < 4) continue
    const codigo = campos[0].toLowerCase()
    if (!codigo || /^:?-+:?$/.test(codigo) || /^c[oó]digo$/.test(codigo)) continue
    // Sin las dos columnas del impacto también vale
    const impacto = leerNumero(campos[4]?.replace(/\/\s*5$/, '') ?? '', 5)
    const conImpacto = campos.length >= 6 && impacto !== null
    const suyos = codigo.length >= 6 ? ids.filter((id) => id.startsWith(codigo)) : []
    const id = suyos.length === 1 ? suyos[0] : porNombre.get(normalizar(campos.slice(conImpacto ? 6 : 4).join(' / ')))
    if (!id) {
      sinJuego++
      continue
    }
    const nota = leerNumero(campos[1], 100)
    const historia = leerNumero(campos[2], 5000)
    const completo = leerNumero(campos[3], 5000)
    if (nota === null || historia === null || completo === null) malas++
    // Una hora a cero es que no hay dato
    datos.set(id, {
      id,
      fecha: ahora,
      ...(typeof nota === 'number' ? { nota: Math.round(nota), ...(campos[1].includes('~') ? { estimada: true as const } : {}) } : {}),
      ...(historia ? { historia } : {}),
      ...(completo ? { completo } : {}),
      ...(conImpacto && impacto ? { impacto: Math.round(impacto), ...(VACIO.test(campos[5]) ? {} : { porque: campos[5].slice(0, MAXIMO_PORQUE) }) } : {}),
    })
  }
  const lista = [...datos.values()]
  return { datos: lista, conDatos: lista.filter(conAlgo).length, sinJuego, malas }
}

/** Lo nuevo encima de lo que había: un guion no borra un dato que ya se tenía */
export function juntarCritica(antes: DatosCritica | undefined, nuevo: DatosCritica): DatosCritica {
  if (!antes) return nuevo
  const { nota, estimada, ...resto } = antes
  return { ...resto, ...(nuevo.nota === undefined && nota !== undefined ? { nota, ...(estimada ? { estimada } : {}) } : {}), ...nuevo }
}
