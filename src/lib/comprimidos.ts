/**
 * Packs de texturas en .rar o .7z (v0.100.0, petición del usuario): como los .zip, pero hay que descomprimirlos una vez.
 * Los abre `comprimidos.worker.ts` con libarchive (`public/nucleos/comprimidos.wasm`), por trozos y sin tenerlos enteros en
 * la memoria, y deja un .zip con sus imágenes en la carpeta del juego.
 */
import { borrarFicherosDelDisco } from './discos'

/** Un fichero comprimido con todas sus partes, en orden */
export interface Comprimido {
  /** El nombre de la primera parte */
  nombre: string
  partes: File[]
  tam: number
  /** Las partes que faltan por en medio («1», «3») */
  faltan: number[]
}

/** Lo que se ve al mirar un comprimido, sin descomprimirlo entero */
export interface VistaComprimido {
  esPack: boolean
  codigos: string[]
}

/** Lo que lleva un pack de PlayStation, en un texto para el chat (`packsPsx.ts`) */
export interface ResumenDePack {
  texturas: number
  texto: string
}

export type OrdenComprimidos = { raiz: string; partes: File[] } & ({ orden: 'mirar' } | { orden: 'convertir'; carpeta: string; fichero: string } | { orden: 'resumen'; ms: number })
export type RespuestaComprimidos = { progreso: number } | { vista: VistaComprimido } | { hecho: { ficheros: number; tam: number } } | { resumen: ResumenDePack } | { error: string }

/** El nombre sin la parte y el número de parte (desde 1); null si no es un .rar ni un .7z */
export function parteDe(nombre: string): { base: string; parte: number } | null {
  let m = /^(.+)\.part(\d+)\.rar$/i.exec(nombre)
  if (m) return { base: `${m[1]}.part`.toLowerCase(), parte: Number(m[2]) }
  m = /^(.+)\.7z\.(\d{3})$/i.exec(nombre)
  if (m) return { base: `${m[1]}.7z.`.toLowerCase(), parte: Number(m[2]) }
  // Los de antes: «pack.rar», «pack.r00», «pack.r01»… y, tras «.r99», «.s00». No más letras: «.v64» y «.z64» son juegos
  m = /^(.+)\.([rs])(\d\d)$/i.exec(nombre)
  if (m) return { base: `${m[1]}.rar`.toLowerCase(), parte: 2 + (m[2].toLowerCase().charCodeAt(0) - 114) * 100 + Number(m[3]) }
  return /\.(rar|7z)$/i.test(nombre) ? { base: nombre.toLowerCase(), parte: 1 } : null
}

/** Junta las partes de cada comprimido; lo demás, aparte y en su orden */
export function juntarPartes(ficheros: File[]): { comprimidos: Comprimido[]; resto: File[] } {
  const grupos = new Map<string, { parte: number; f: File }[]>()
  const resto: File[] = []
  for (const f of ficheros) {
    const p = parteDe(f.name)
    if (!p) resto.push(f)
    else grupos.set(p.base, [...(grupos.get(p.base) ?? []), { parte: p.parte, f }])
  }
  const comprimidos = [...grupos.values()].map((g) => {
    const orden = g.sort((a, b) => a.parte - b.parte)
    const hay = new Set(orden.map((x) => x.parte))
    const faltan = Array.from({ length: orden[orden.length - 1].parte }, (_, i) => i + 1).filter((n) => !hay.has(n))
    return { nombre: orden[0].f.name, partes: orden.map((x) => x.f), tam: orden.reduce((s, x) => s + x.f.size, 0), faltan }
  })
  return { comprimidos, resto }
}

/** Un motivo que se puede enseñar tal cual */
export class ErrorComprimido extends Error {}

async function enHilo<T>(orden: OrdenComprimidos, leer: (r: RespuestaComprimidos) => T | undefined, alProgreso?: (fraccion: number) => void): Promise<T> {
  const hilo = new Worker(new URL('./comprimidos.worker.ts', import.meta.url), { type: 'module' })
  try {
    return await new Promise<T>((resolver, rechazar) => {
      hilo.onmessage = (e: MessageEvent<RespuestaComprimidos>) => {
        if ('progreso' in e.data) return alProgreso?.(e.data.progreso)
        if ('error' in e.data) return rechazar(new ErrorComprimido(e.data.error))
        const r = leer(e.data)
        if (r) resolver(r)
      }
      hilo.onerror = (e) => rechazar(new Error(e.message || 'El hilo de los comprimidos no ha arrancado'))
      hilo.postMessage(orden)
    })
  } finally {
    hilo.terminate()
  }
}

const raiz = () => new URL(`${import.meta.env.BASE_URL}nucleos/`, location.href).href

const conTodasSusPartes = (c: Comprimido) => {
  if (c.faltan.length) throw new ErrorComprimido(`Falta la parte ${c.faltan[0]} de «${c.nombre}»: elige todas a la vez`)
}

/** Si lleva un pack de texturas y qué juegos nombra. Para en cuanto lo sabe */
export async function mirarComprimido(c: Comprimido): Promise<VistaComprimido> {
  conTodasSusPartes(c)
  return enHilo({ orden: 'mirar', raiz: raiz(), partes: c.partes }, (r) => ('vista' in r ? r.vista : undefined))
}

/** Qué lleva un pack de PlayStation (v0.101.0), mirando sus nombres durante `ms` como mucho */
export async function resumirComprimido(c: Comprimido, ms: number, alProgreso?: (fraccion: number) => void): Promise<ResumenDePack> {
  conTodasSusPartes(c)
  return enHilo({ orden: 'resumen', raiz: raiz(), partes: c.partes, ms }, (r) => ('resumen' in r ? r.resumen : undefined), alProgreso)
}

/** Deja sus imágenes y sus .ini en un .zip de la carpeta de un disco. Si falla a medias, no lo deja */
export async function convertirComprimido(c: Comprimido, carpeta: string, fichero: string, alProgreso?: (fraccion: number) => void): Promise<{ ficheros: number; tam: number }> {
  conTodasSusPartes(c)
  try {
    return await enHilo({ orden: 'convertir', raiz: raiz(), partes: c.partes, carpeta, fichero }, (r) => ('hecho' in r ? r.hecho : undefined), alProgreso)
  } catch (e) {
    await borrarFicherosDelDisco(carpeta, [fichero])
    throw e
  }
}
