/**
 * Llevar las partidas del iPhone a Windows y traerlas de vuelta (v0.164.0), con un fichero en iCloud Drive. Safari no deja
 * que una app web lea o escriba ahí por su cuenta: el usuario guarda y elige el fichero.
 */
import { borrarSoloPartida, importarProgreso, leerEstado, leerPartida, listarJuegos, listarPartidas, listarSesiones, RANURAS_USUARIO, resumenEstados, type Estado, type Juego, type Partida } from '../almacen'
import { normalizar } from '../biblioteca'
import { soloOrdenador } from '../sistemas'
import { importarCopia, prepararBiblioteca } from '../copias'
import type { SesionJuego } from '../estadisticas'
import { registrar } from '../registro'
import { crearCopia } from '../seguridad'
import { APP_VERSION } from '../version'
import { aFicheros, deFicheros, huella, sinPartidaPropia } from './formas'
import { conHuella, decidir, hacerPaquete, leerPaquete, type Decision, type JuegoSincro, type PartidaSincro } from './paquete'

const CLAVE = 'puchiemulator-sincro'

/** Las huellas que ha tenido la partida de cada juego. Sin ellas solo se pierde saber quién va por delante: se pregunta */
export function historias(): Record<string, string[]> {
  try {
    const h = JSON.parse(localStorage.getItem(CLAVE) ?? '{}') as Record<string, string[]>
    return h && typeof h === 'object' ? h : {}
  } catch {
    return {}
  }
}

function guardarHistorias(h: Record<string, string[]>): void {
  try {
    localStorage.setItem(CLAVE, JSON.stringify(h))
  } catch (e) {
    registrar('aviso', 'Historia de las partidas sin guardar', (e as Error).message)
  }
}

export const baseDe = (j: Pick<Juego, 'nombreFichero' | 'nombre'>): string => (j.nombreFichero || j.nombre).split('/').pop()!.replace(/(\.nkit)?\.[a-z0-9]{1,5}$/i, '') || j.nombre

const ficha = (j: Juego): JuegoSincro => ({ id: j.id, nombre: j.nombre, sistema: j.sistema, ...(j.serie ? { serie: j.serie } : {}), base: baseDe(j) })

/** Un juego en el que se ha jugado después de guardar dentro de él: lo de después está solo en los guardados rápidos */
export interface Atrasada {
  juego: Juego
  /** Cuándo se guardó dentro del juego. Sin ella, no hay ninguna partida que llevar */
  fecha?: number
  /** Lo jugado desde entonces */
  ms: number
}

/** Menos que esto es lo que se tarda en guardar y salir */
const MS_ATRASADA = 2 * 60_000
/** Lo que hace más que no se juega no se va a seguir en el ordenador, y avisar siempre de todo cansa */
const DIAS_ATRASADA = 14

/** Los juegos que llegarían al ordenador por detrás de donde está el usuario, los últimos jugados primero */
export function atrasadas(juegos: Juego[], fechas: Map<string, number>, sesiones: SesionJuego[], ahora: number): Atrasada[] {
  const porJuego = new Map<string, { ms: number; ultima: number }>()
  for (const s of sesiones) {
    // Lo jugado en el otro aparato ya viene en su partida
    if (s.deFuera) continue
    // Solo se sabe cuánto se ha jugado en la sesión, no en qué momentos: como mucho, lo que ha pasado desde que se guardó
    const ms = Math.min(s.ms, s.fin - (fechas.get(s.juegoId) ?? 0))
    if (ms <= 0) continue
    const j = porJuego.get(s.juegoId) ?? { ms: 0, ultima: 0 }
    porJuego.set(s.juegoId, { ms: j.ms + ms, ultima: Math.max(j.ultima, s.fin) })
  }
  const de = (j: Juego) => porJuego.get(j.id)
  return juegos
    .filter((j) => (de(j)?.ms ?? 0) >= MS_ATRASADA && ahora - de(j)!.ultima < DIAS_ATRASADA * 86_400_000)
    .sort((a, b) => de(b)!.ultima - de(a)!.ultima)
    .map((juego) => ({ juego, ms: de(juego)!.ms, ...(fechas.has(juego.id) ? { fecha: fechas.get(juego.id) } : {}) }))
}

export interface ParaLlevar {
  fichero: File
  partidas: number
  atrasadas: Atrasada[]
  /** Juegos con una partida que no se ha entendido: no viajan */
  sinEntender: string[]
  /** Cambia si cambia algo de lo que lleva, sin contar la hora (v0.222.0) */
  firma: string
}

const dos = (n: number) => String(n).padStart(2, '0')
/** Con la fecha y la hora: en iCloud, un fichero con el mismo nombre taparía al anterior */
export const nombrePaquete = (d = new Date()): string => `Partidas del iPhone ${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())} ${dos(d.getHours())}.${dos(d.getMinutes())}.${dos(d.getSeconds())}.zip`

/**
 * El nombre del fichero de ahora, siempre detrás del anterior: el programa de Windows usa el último por orden, y la hora del
 * iPhone puede volver atrás (un viaje, el cambio de octubre)
 */
function siguienteNombre(ahora: Date): string {
  const CLAVE_ULTIMO = 'puchiemulator-sincro-ultimo'
  let nombre = nombrePaquete(ahora)
  try {
    const ultimo = localStorage.getItem(CLAVE_ULTIMO) ?? ''
    const n = ultimo.match(/(\d+)-(\d+)-(\d+) (\d+)\.(\d+)\.(\d+)/)?.slice(1).map(Number)
    if (n && nombre <= ultimo) nombre = nombrePaquete(new Date(n[0], n[1] - 1, n[2], n[3], n[4], n[5] + 1))
    localStorage.setItem(CLAVE_ULTIMO, nombre)
  } catch {
    // Sin localStorage, por la hora
  }
  return nombre
}

/** Si ya se ha enviado algo al ordenador alguna vez */
export const haEnviado = (): boolean => {
  try {
    return !!localStorage.getItem('puchiemulator-sincro-ultimo')
  } catch {
    return false
  }
}

const resumen = async (x: unknown) => [...new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(JSON.stringify(x))))].map((b) => b.toString(16).padStart(2, '0')).join('')

/** El paquete con todas las partidas de los juegos de la biblioteca. Null si no hay ninguna */
export async function prepararLlevar(ahora = new Date()): Promise<ParaLlevar | null> {
  // Los que solo se juegan en el ordenador van con la biblioteca: aquí no tienen partida
  const [juegos, partidas, sesiones] = await Promise.all([listarJuegos().then((l) => l.filter((j) => !soloOrdenador(j.sistema))), listarPartidas(), listarSesiones()])
  const porId = new Map(partidas.map((p) => [p.id, p]))
  const h = historias()
  const sinEntender: string[] = []
  const fechas = new Map<string, number>()
  let n = 0
  const lista = juegos.map((j): JuegoSincro | PartidaSincro => {
    const p = porId.get(j.id)
    if (!p || sinPartidaPropia(j.sistema, p, j.serie)) return ficha(j)
    const contenido = aFicheros(j.sistema, p, j.serie)
    if (!contenido) {
      sinEntender.push(j.nombre)
      fechas.set(j.id, Infinity)
      return ficha(j)
    }
    n++
    fechas.set(j.id, p.fecha)
    const actual = huella(j.sistema, contenido)
    h[j.id] = conHuella(h[j.id] ?? [], actual)
    return { ...ficha(j), fecha: p.fecha, huella: actual, previas: h[j.id].slice(0, -1), contenido }
  })
  const biblioteca = await prepararBiblioteca(APP_VERSION)
  if (!n && !biblioteca) return null
  guardarHistorias(h)
  const datos = hacerPaquete('iphone', lista, ahora.getTime(), biblioteca ? new Uint8Array(await biblioteca.fichero.arrayBuffer()) : undefined)
  const atras = atrasadas(juegos, fechas, sesiones, ahora.getTime())
  registrar('info', 'Partidas preparadas para Windows', { partidas: n, sinEntender: sinEntender.length, atrasadas: atras.length, kb: Math.round(datos.length / 1024) })
  // Lo que lleva, sin la hora: si no cambia, no hay nada que volver a subir
  const firma = await resumen([lista.map((x) => [x.id, x.serie, 'contenido' in x ? [x.huella, x.previas] : 0]), biblioteca?.firma])
  return { fichero: new File([datos as BlobPart], siguienteNombre(ahora), { type: 'application/zip' }), partidas: n, atrasadas: atras, sinEntender, firma }
}

export interface Llegada {
  juego: Juego
  decision: Decision
  llega: PartidaSincro
  /** Cuándo se guardó la de aquí */
  fechaAqui?: number
}

export interface PaqueteAbierto {
  creado: number
  origen: 'iphone' | 'windows'
  llegadas: Llegada[]
  /** Partidas de juegos que no están en la app */
  sinJuego: string[]
  /** Lo que ha traído la biblioteca del otro aparato (v0.222.0): ya está puesto */
  biblioteca?: { sesiones: number; juegos: number; listas?: number }
}

/** De qué juego de la app es una partida: por su identificador, por el código del disco o por el nombre de su fichero */
export function juegoDe(p: JuegoSincro, juegos: Juego[]): Juego | undefined {
  const mismos = juegos.filter((j) => j.sistema === p.sistema || (['gb', 'gbc'].includes(j.sistema) && ['gb', 'gbc'].includes(p.sistema)))
  const uno = (f: (j: Juego) => boolean) => {
    const r = mismos.filter(f)
    return r.length === 1 ? r[0] : undefined
  }
  const codigo = (t?: string) => (t ?? '').replace(/[^a-z0-9]/gi, '').toUpperCase()
  return (
    juegos.find((j) => j.id === p.id && j.sistema === p.sistema) ??
    (codigo(p.serie) ? uno((j) => codigo(j.serie) === codigo(p.serie)) : undefined) ??
    (p.base ? uno((j) => normalizar(baseDe(j)) === normalizar(p.base)) : undefined)
  )
}

/** Abre un paquete y mira qué pasaría con cada juego, sin cambiar nada. `aMano`, el fichero lo ha elegido el usuario */
export async function abrirPaquete(b: Uint8Array, aMano = false): Promise<PaqueteAbierto> {
  const { indice, partidas, biblioteca } = leerPaquete(b)
  // Antes que las partidas: puede traer juegos nuevos. Solo suma, y de cada cosa manda lo más nuevo, así que no hay nada que preguntar
  const traido = biblioteca && (await importarCopia(new Blob([biblioteca as BlobPart]), undefined, true, undefined, true))
  const juegos = await listarJuegos()
  const h = historias()
  const llegadas: Llegada[] = []
  const sinJuego: string[] = []
  // Una sola por juego: puede venir también con el identificador que tuvo antes de volver a añadirlo
  const porJuego = new Map<string, { juego: Juego; llega: PartidaSincro }>()
  for (const llega of partidas) {
    const juego = juegoDe(llega, juegos)
    if (!juego) {
      sinJuego.push(llega.nombre)
      continue
    }
    const otra = porJuego.get(juego.id)?.llega
    if (!otra || llega.id === juego.id || (otra.id !== juego.id && llega.fecha > otra.fecha)) porJuego.set(juego.id, { juego, llega })
  }
  for (const { juego, llega } of porJuego.values()) {
    const p = await leerPartida(juego.id)
    const contenido = p && aFicheros(juego.sistema, p, juego.serie)
    // Una partida de aquí que no se entiende también es algo que se puede perder: se pregunta
    const aqui = contenido ? { huella: huella(juego.sistema, contenido), previas: h[juego.id] ?? [] } : p && !sinPartidaPropia(juego.sistema, p, juego.serie) ? { huella: 'desconocida', previas: h[juego.id] ?? [] } : null
    // Una que ya se tuvo aquí y se borró a propósito, para empezar de cero, no vuelve sola; pedida a mano, sí (v0.232.0)
    const borrada = !aMano && !aqui && (h[juego.id] ?? []).includes(llega.huella)
    llegadas.push({ juego, llega, decision: borrada ? 'queda' : decidir(llega, aqui), fechaAqui: p?.fecha })
  }
  registrar('info', 'Partidas de Windows abiertas', { origen: indice.origen, ...cuentas(llegadas), sinJuego: sinJuego.length })
  return { creado: indice.creado, origen: indice.origen, llegadas, sinJuego, ...(traido ? { biblioteca: { sesiones: traido.sesiones, juegos: traido.juegos, listas: traido.listas } } : {}) }
}

/** Antes de borrar la partida de un juego: que la del otro aparato, si es la misma, no la devuelva */
export async function recordarBorrada(juego: Juego): Promise<void> {
  const p = await leerPartida(juego.id)
  const c = p && !sinPartidaPropia(juego.sistema, p, juego.serie) && aFicheros(juego.sistema, p, juego.serie)
  if (!c) return
  const h = historias()
  h[juego.id] = conHuella(h[juego.id] ?? [], huella(juego.sistema, c))
  guardarHistorias(h)
}

export const cuentas = (l: Llegada[]): Record<Decision, number> => {
  const c: Record<Decision, number> = { igual: 0, entra: 0, queda: 0, choque: 0 }
  for (const x of l) c[x.decision]++
  return c
}

/**
 * Pone las partidas de `elegidas`. Antes se guarda una copia de todas, y si falla no se cambia nada. El punto donde se dejó
 * cada juego lleva dentro la partida de antes, así que se aparta: a una ranura libre si se había jugado después de guardar dentro del
 * juego, porque eso no está en ningún otro sitio (v0.181.0). `seQuedan`, las que ya eran iguales y los choques en que el
 * usuario se queda con la del iPhone: desde ahora la de aquí va por delante. Devuelve cómo deshacerlo
 */
export async function traerPartidas(elegidas: Llegada[], seQuedan: Llegada[] = []): Promise<{ puestas: number; fallos: string[]; apartados: string[]; sinSitio: string[]; deshacer: (meQuedo?: boolean) => Promise<void> }> {
  const nuevas: Partida[] = []
  const previas: (Partida | undefined)[] = []
  const autos: Estado[] = []
  const entran: Llegada[] = []
  const fallos: string[] = []
  const apartados: Estado[] = []
  const nombres: string[] = []
  const sinSitio: string[] = []
  const sesiones = await listarSesiones()
  for (const l of elegidas) {
    const { juego, llega } = l
    const antes = await leerPartida(juego.id)
    const auto = await leerEstado(juego.id, 'auto')
    if (auto && atrasadas([juego], new Map(antes ? [[juego.id, antes.fecha]] : []), sesiones, 0).length) {
      const ocupadas = new Set((await resumenEstados(juego.id)).map((e) => e.ranura))
      const libre = RANURAS_USUARIO.find((r) => !ocupadas.has(r))
      if (!libre) {
        sinSitio.push(juego.nombre)
        continue
      }
      apartados.push({ ...auto, clave: `${juego.id}:${libre}`, ranura: libre, nombre: 'Antes de traer de Windows' })
      nombres.push(juego.nombre)
    }
    try {
      // Con la hora del otro aparato adelantada, lo que se juegue aquí después parecería de antes (v0.233.0)
      nuevas.push({ id: juego.id, fecha: Math.min(llega.fecha, Date.now()), ...deFicheros(juego.sistema, llega.contenido, antes) })
    } catch (e) {
      registrar('aviso', 'Partida de Windows que no se entiende', { sistema: juego.sistema, motivo: (e as Error).message })
      fallos.push(juego.nombre)
      if (apartados.at(-1)?.id === juego.id) {
        apartados.pop()
        nombres.pop()
      }
      continue
    }
    entran.push(l)
    previas.push(antes)
    if (auto) autos.push(auto)
  }
  const h = historias()
  const hAntes = historias()
  for (const x of [...entran, ...seQuedan]) {
    // La que queda por delante lleva las huellas de las dos
    const va = entran.includes(x)
    const deAqui = h[x.juego.id] ?? []
    const p = await leerPartida(x.juego.id)
    const c = p && aFicheros(x.juego.sistema, p, x.juego.serie)
    const actual = c ? [huella(x.juego.sistema, c)] : []
    h[x.juego.id] = va ? conHuella(deAqui, ...x.llega.previas, ...actual, x.llega.huella) : conHuella(x.llega.previas, ...deAqui, x.llega.huella, ...actual)
  }
  if (nuevas.length) {
    await crearCopia('previa')
    await importarProgreso(nuevas, apartados, autos.map((a) => ({ id: a.id, ranura: 'auto' as const })))
  }
  guardarHistorias(h)
  registrar('info', 'Partidas traídas de Windows', { puestas: nuevas.length, fallos: fallos.length, apartados: apartados.length, sinSitio: sinSitio.length })
  return {
    puestas: nuevas.length,
    fallos,
    apartados: nombres,
    sinSitio,
    // `meQuedo`: la de antes de aquí es la buena también para el otro aparato, que si no la mandaría otra vez (v0.225.0)
    deshacer: async (meQuedo) => {
      for (const [i, n] of nuevas.entries()) if (!previas[i]) await borrarSoloPartida(n.id)
      await importarProgreso(previas.filter((p): p is Partida => !!p), autos, apartados.map((a) => ({ id: a.id, ranura: a.ranura })))
      if (meQuedo) {
        for (const [i, l] of entran.entries()) {
          const p = previas[i]
          const c = p && aFicheros(l.juego.sistema, p, l.juego.serie)
          if (c) hAntes[l.juego.id] = conHuella(l.llega.previas, ...(hAntes[l.juego.id] ?? []), l.llega.huella, huella(l.juego.sistema, c))
        }
      }
      guardarHistorias(hAntes)
      registrar('info', 'Traer partidas de Windows deshecho')
    },
  }
}
