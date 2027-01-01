/**
 * La biblioteca, las estadísticas y las notas en un texto para el chat (v0.191.0, pedido por el usuario): con él, Claude
 * puede recomendar a qué jugar. Funciones puras. Solo lo exporta el usuario, y nunca lleva juegos ni partidas.
 */
import type { DatosCritica, EntradaDiario, EstadoJuego, Juego, JuegoFuera, Nota } from './almacen'
import { ESTADOS, estadoDe } from './biblioteca'
import { resumenCritica } from './critica'
import { textoFecha } from './fuera'
import { duracion, porConsola, porHora, franjaFavorita, total, type SesionJuego } from './estadisticas'
import { esFinal, textoNota } from './notaJuego'
import { entre } from './resumen'
import { CONSOLAS, CONSOLAS_ORDENADOR, consolaDe, SISTEMAS } from './sistemas'

export interface DatosBiblioteca {
  juegos: Juego[]
  sesiones: SesionJuego[]
  diario: EntradaDiario[]
  notas: Nota[]
  /** Nota de la crítica y horas que dura */
  critica?: DatosCritica[]
  /** Los que juega fuera de la app (v0.192.0) */
  fuera?: JuegoFuera[]
}

const DIA = 86_400_000
/** Una nota más larga se corta: es para dar una idea, no para llevarla entera */
export const MAXIMO_NOTA = 600

const TITULOS: Record<EstadoJuego, string> = {
  jugando: 'Jugando ahora',
  probando: 'Probados (abiertos alguna vez, sin marcar)',
  pendiente: 'Pendientes (sin abrir)',
  terminado: 'Terminados',
  abandonado: 'Abandonados',
}

/** En una línea y sin la barra que separa los campos */
const limpio = (t: string) => t.replace(/\s+/g, ' ').replace(/\|/g, '/').trim()

const fecha = (t: number) => {
  const d = new Date(t)
  const n = (x: number) => String(x).padStart(2, '0')
  return `${n(d.getDate())}/${n(d.getMonth() + 1)}/${d.getFullYear()}`
}

interface Tiempo {
  ms: number
  mes: number
  trimestre: number
  partidas: number
  ultima: number
}

function tiempos(sesiones: SesionJuego[], ahora: number): Map<string, Tiempo> {
  const m = new Map<string, Tiempo>()
  const suma = (lista: SesionJuego[], campo: 'ms' | 'mes' | 'trimestre') => {
    for (const s of lista) {
      const t = m.get(s.juegoId) ?? { ms: 0, mes: 0, trimestre: 0, partidas: 0, ultima: 0 }
      t[campo] += s.ms
      if (campo === 'ms') {
        t.partidas++
        t.ultima = Math.max(t.ultima, s.fin)
      }
      m.set(s.juegoId, t)
    }
  }
  suma(sesiones, 'ms')
  suma(entre(sesiones, ahora - 30 * DIA, ahora + DIA), 'mes')
  suma(entre(sesiones, ahora - 90 * DIA, ahora + DIA), 'trimestre')
  return m
}

/** Lo jugado: «12 h 30 min en 8 partidas, 3 h el último mes, última vez 28/12/2026» */
function jugado(t: Tiempo | undefined): string {
  if (!t?.partidas) return ''
  const trozos = [`${duracion(t.ms)} en ${t.partidas} ${t.partidas === 1 ? 'partida' : 'partidas'}`]
  if (t.mes) trozos.push(`${duracion(t.mes)} los últimos 30 días`)
  trozos.push(`última vez ${fecha(t.ultima)}`)
  return trozos.join(', ')
}

export function textoParaRecomendar({ juegos, sesiones, diario, notas, critica = [], fuera: deFuera = [] }: DatosBiblioteca, ahora: number, version: string): string {
  const t = tiempos(sesiones, ahora)
  const deCritica = new Map(critica.map((c) => [c.id, resumenCritica(c)]))
  const enDiario = new Map(diario.map((e) => [e.id, e]))
  const consola = (j: { sistema: Juego['sistema'] }) => SISTEMAS[j.sistema].nombre
  const lineas: string[] = [
    '# Mi biblioteca de juegos (PuchiEmulator)',
    '',
    `Recomiéndame a qué jugar ahora de los juegos que tengo en la biblioteca. Mira lo que he jugado últimamente, mis notas (de 0 a 100), lo que he terminado y lo que he abandonado, la nota de Metacritic, la duración y el impacto histórico de los que los tengan, y lo que ya sepas de mis gustos.${deFuera.length ? ' Los de «Fuera de la app» los juego en otras plataformas: cuentan para mis gustos, y los pendientes también valen.' : ''} Dame tres opciones por orden, con el porqué y cuánto duran más o menos, y no me cuentes la trama.`,
    '',
    `Datos del ${fecha(ahora)}, versión ${version} de la app. Los juegos «en iCloud» también se pueden jugar: hay que elegir su fichero.`,
  ]

  const mes = entre(sesiones, ahora - 30 * DIA, ahora + DIA)
  if (sesiones.length) {
    const primera = Math.min(...sesiones.map((s) => s.inicio))
    lineas.push('', '## Lo que juego', `- En total: ${duracion(total(sesiones))} en ${sesiones.length} ${sesiones.length === 1 ? 'partida' : 'partidas'}, desde el ${fecha(primera)}`)
    lineas.push(`- Los últimos 30 días: ${duracion(total(mes))}`)
    lineas.push(`- De media por partida: ${duracion(total(sesiones) / sesiones.length)}`)
    const franja = franjaFavorita(porHora(sesiones))
    if (franja) lineas.push(`- Cuándo juego más: ${franja}`)
    const consolas = [...porConsola(sesiones)].sort((a, b) => b[1] - a[1])
    lineas.push(`- Por consola: ${consolas.map(([s, ms]) => `${SISTEMAS[s].nombre} ${duracion(ms)}`).join(', ')}`)

    const nombres = new Map([...sesiones].sort((a, b) => a.fin - b.fin).map((s) => [s.juegoId, s]))
    for (const j of juegos) if (nombres.has(j.id)) nombres.set(j.id, { ...nombres.get(j.id)!, nombre: j.nombre, sistema: j.sistema })
    const recientes = [...t].filter(([, x]) => x.trimestre >= 60_000).sort((a, b) => b[1].trimestre - a[1].trimestre).slice(0, 25)
    if (recientes.length) {
      lineas.push('', '## A qué he jugado los últimos 90 días, de más a menos')
      for (const [id, x] of recientes) {
        const s = nombres.get(id)!
        lineas.push(`- ${limpio(s.nombre)} | ${consola(s)} | ${duracion(x.trimestre)}${x.mes ? ` (${duracion(x.mes)} los últimos 30 días)` : ''}`)
      }
    }
  }

  const ordenConsola = new Map([...CONSOLAS, ...CONSOLAS_ORDENADOR].map((c, i) => [c, i]))
  const orden = (a: Juego, b: Juego) => ordenConsola.get(consolaDe(a.sistema))! - ordenConsola.get(consolaDe(b.sistema))! || a.nombre.localeCompare(b.nombre, 'es')
  const estadoReal = (j: Juego): EstadoJuego => enDiario.get(j.id)?.estado ?? estadoDe(j)
  lineas.push('', `## Biblioteca: ${juegos.length} ${juegos.length === 1 ? 'juego' : 'juegos'}`)
  for (const estado of ['jugando', 'terminado', 'abandonado', 'probando', 'pendiente'] satisfies typeof ESTADOS) {
    const suyos = juegos.filter((j) => estadoReal(j) === estado)
    if (!suyos.length) continue
    if (esFinal(estado)) suyos.sort((a, b) => (enDiario.get(b.id)?.fecha ?? 0) - (enDiario.get(a.id)?.fecha ?? 0))
    else suyos.sort(orden)
    lineas.push('', `### ${TITULOS[estado]}: ${suyos.length}`)
    for (const j of suyos) {
      const e = enDiario.get(j.id)
      const campos = [limpio(j.nombre), consola(j)]
      if (e) campos.push(`${e.estado === 'terminado' ? 'terminado' : 'dejado'} el ${fecha(e.fecha)}`, e.nota === undefined ? 'sin nota' : `mi nota ${textoNota(e.nota)}`)
      if (j.favorito) campos.push('favorito')
      const c = deCritica.get(j.id)
      if (c) campos.push(c)
      const x = jugado(t.get(j.id))
      if (x) campos.push(x)
      if (j.enNube) campos.push('en iCloud')
      lineas.push(`- ${campos.join(' | ')}`)
    }
  }

  // Lo que se quitó de la biblioteca también dice lo que gusta
  const tengo = new Set(juegos.map((j) => j.id))
  const fuera = new Map<string, { nombre: string; sistema: Juego['sistema'] }>()
  for (const s of [...sesiones].sort((a, b) => a.fin - b.fin)) if (!tengo.has(s.juegoId) && (t.get(s.juegoId)?.ms ?? 0) >= 5 * 60_000) fuera.set(s.juegoId, s)
  for (const e of diario) if (!tengo.has(e.id)) fuera.set(e.id, e)
  if (fuera.size) {
    lineas.push('', `## Ya no los tengo en la biblioteca: ${fuera.size}`)
    for (const [id, j] of [...fuera].sort((a, b) => a[1].nombre.localeCompare(b[1].nombre, 'es'))) {
      const e = enDiario.get(id)
      const campos = [limpio(j.nombre), consola(j)]
      if (e) campos.push(`${e.estado === 'terminado' ? 'terminado' : 'dejado'} el ${fecha(e.fecha)}`, e.nota === undefined ? 'sin nota' : `mi nota ${textoNota(e.nota)}`)
      const x = jugado(t.get(id))
      if (x) campos.push(x)
      lineas.push(`- ${campos.join(' | ')}`)
    }
  }

  if (deFuera.length) {
    lineas.push('', `## Fuera de la app: ${deFuera.length} ${deFuera.length === 1 ? 'juego' : 'juegos'}`)
    for (const estado of ['jugando', 'terminado', 'abandonado', 'pendiente'] as const) {
      const suyos = deFuera.filter((j) => j.estado === estado).sort((a, b) => (esFinal(estado) ? (b.fecha ?? 0) - (a.fecha ?? 0) : 0) || (a.plataforma ?? '').localeCompare(b.plataforma ?? '', 'es') || a.nombre.localeCompare(b.nombre, 'es'))
      if (!suyos.length) continue
      lineas.push('', `### ${estado === 'pendiente' ? 'Pendientes' : TITULOS[estado]}: ${suyos.length}`)
      for (const j of suyos) {
        const campos = [limpio(j.nombre), limpio(j.plataforma ?? 'sin plataforma')]
        if (esFinal(estado)) {
          const f = textoFecha(j)
          campos.push(`${estado === 'terminado' ? 'terminado' : 'dejado'} ${f ? `${j.precision ? 'en' : 'el'} ${f}` : 'sin fecha'}`)
        }
        if (j.nota !== undefined && esFinal(estado)) campos.push(`mi nota ${textoNota(j.nota)}`)
        else if (esFinal(estado)) campos.push('sin nota')
        const c = deCritica.get(j.id)
        if (c) campos.push(c)
        if (j.horas) campos.push(`${String(j.horas).replace('.', ',')} h jugadas`)
        lineas.push(`- ${campos.join(' | ')}`)
      }
    }
  }

  const nombre = new Map([...fuera].map(([id, j]) => [id, j.nombre]))
  for (const j of deFuera) nombre.set(j.id, j.nombre)
  for (const j of juegos) nombre.set(j.id, j.nombre)
  const conTexto = notas.filter((n) => n.texto.trim() && nombre.has(n.id)).sort((a, b) => b.fecha - a.fecha)
  if (conTexto.length) {
    lineas.push('', '## Mis apuntes de cada juego')
    for (const n of conTexto) {
      const texto = limpio(n.texto)
      lineas.push(`- ${limpio(nombre.get(n.id)!)}: ${texto.length > MAXIMO_NOTA ? `${texto.slice(0, MAXIMO_NOTA)}…` : texto}`)
    }
  }
  return `${lineas.join('\n')}\n`
}
