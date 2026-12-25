/**
 * GameCube: el código traducido guardado en el iPhone (v0.81.14), para no traducirlo otra vez en la sesión
 * siguiente. Va en OPFS, en la carpeta `traducido`, un fichero por traducción (el ejecutable o un módulo del
 * juego) comprimido con gzip: una cabecera, el módulo de WebAssembly y, en los módulos, sus datos (con ellos
 * el hilo del traductor vuelve a analizarlo igual, para las continuaciones).
 *
 * La clave es un SHA-256 de todo lo que decide el resultado: el código traducido, la versión, las direcciones de
 * Dolphin que lleva dentro el código y las opciones. La versión es la de lo que hace la traducción (el traductor y
 * los núcleos, `vite.config.ts`, v0.107.0), no la de la app. Los de otras versiones se borran solos.
 * Todo esto es la traducción de un juego del usuario: se queda en su iPhone y nunca sale de él.
 */

declare const __VERSION_TRADUCCION_GC__: string
const VERSION_TRADUCCION = typeof __VERSION_TRADUCCION_GC__ === 'string' ? __VERSION_TRADUCCION_GC__ : 'pruebas'

const CARPETA = 'traducido'
const MAGIA = 0x50474354 // «PGCT»

export interface CabeceraCacheGc {
  version: string
  nTabla: number
  /** La dirección de cada función, en el orden de la tabla (para comprobar el análisis de después) */
  inicios: number[]
  fuera: { dir: number; tam: number }[]
  funciones: number
  /** Los datos del módulo guardados detrás del código: dirección y tamaño de cada trozo */
  datos: { dir: number; tam: number }[]
  /** Con qué principios se tradujo, si no son todos los del código (las funciones que aparecen al jugar, v0.138.0) */
  lista?: number[]
}

/** Un trozo de la memoria y la suma de su código, para reconocerlo */
export interface MuestraGc {
  dir: number
  tam: number
  suma: number
}

/** Código que carga el propio juego (v0.113.0), reconocible sin ejecutarlo (v0.138.0) */
export interface ZonaGc {
  id: string
  dir: number
  tam: number
  muestra: MuestraGc[]
}

/**
 * Lo aprendido de un juego que no es código (v0.138.0): los trozos que carga por su cuenta, para ponerlos en cuanto están en
 * la memoria, y las funciones del ejecutable que en la memoria ya no están, para no volver a empezar por ellas en cada sesión
 */
export interface AprendidoGc {
  zonas: ZonaGc[]
  tapados: { dir: number; tam: number }[]
}

export interface EntradaCacheGc {
  cab: CabeceraCacheGc
  bytes: Uint8Array
  datos: { dir: number; bytes: Uint8Array }[]
}

/** La clave de una traducción: SHA-256 (en hexadecimal, 32 cifras) de los trozos y del texto que la describe */
export async function claveCacheGc(trozos: Uint8Array[], texto: string): Promise<string> {
  const t = new TextEncoder().encode(texto)
  let n = t.length
  for (const x of trozos) n += x.length + 4
  const todo = new Uint8Array(n)
  let p = 0
  todo.set(t, p)
  p += t.length
  for (const x of trozos) {
    new DataView(todo.buffer).setUint32(p, x.length, true)
    p += 4
    todo.set(x, p)
    p += x.length
  }
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', todo))
  return Array.from(h.subarray(0, 16), (b) => b.toString(16).padStart(2, '0')).join('')
}

async function carpeta(crear: boolean): Promise<FileSystemDirectoryHandle | null> {
  try {
    const raiz = await navigator.storage.getDirectory()
    return await raiz.getDirectoryHandle(CARPETA, { create: crear })
  } catch {
    return null
  }
}

const nombre = (version: string, clave: string) => `${version}-${clave}.gctr`

async function comprimir(b: Uint8Array): Promise<Uint8Array> {
  if (typeof CompressionStream === 'undefined') return b
  const s = new Blob([b as BlobPart]).stream().pipeThrough(new CompressionStream('gzip'))
  return new Uint8Array(await new Response(s).arrayBuffer())
}

async function descomprimir(b: Uint8Array): Promise<Uint8Array> {
  // gzip empieza por 1f 8b; sin CompressionStream se guardó tal cual
  if (b[0] !== 0x1f || b[1] !== 0x8b) return b
  const s = new Blob([b as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Uint8Array(await new Response(s).arrayBuffer())
}

/** Junta la cabecera, el módulo y los datos en un bloque */
export function empaquetarCacheGc(cab: CabeceraCacheGc, bytes: Uint8Array, datos: Uint8Array[]): Uint8Array {
  const c = new TextEncoder().encode(JSON.stringify(cab))
  const total = 12 + c.length + bytes.length + datos.reduce((s, d) => s + d.length, 0)
  const r = new Uint8Array(total)
  const v = new DataView(r.buffer)
  v.setUint32(0, MAGIA, true)
  v.setUint32(4, c.length, true)
  v.setUint32(8, bytes.length, true)
  r.set(c, 12)
  let p = 12 + c.length
  r.set(bytes, p)
  p += bytes.length
  for (const d of datos) {
    r.set(d, p)
    p += d.length
  }
  return r
}

/** Lo contrario de `empaquetarCacheGc`; null si no encaja */
export function desempaquetarCacheGc(r: Uint8Array): EntradaCacheGc | null {
  if (r.length < 12) return null
  const v = new DataView(r.buffer, r.byteOffset, r.length)
  if (v.getUint32(0, true) !== MAGIA) return null
  const nc = v.getUint32(4, true)
  const nb = v.getUint32(8, true)
  if (12 + nc + nb > r.length) return null
  const cab = JSON.parse(new TextDecoder().decode(r.subarray(12, 12 + nc))) as CabeceraCacheGc
  let p = 12 + nc
  const bytes = r.slice(p, p + nb)
  p += nb
  const datos: EntradaCacheGc['datos'] = []
  for (const d of cab.datos) {
    if (p + d.tam > r.length) return null
    datos.push({ dir: d.dir, bytes: r.slice(p, p + d.tam) })
    p += d.tam
  }
  return { cab, bytes, datos }
}

/** Escribe un fichero entero: con acceso síncrono si lo hay (en un hilo), si no con createWritable */
async function escribir(dir: FileSystemDirectoryHandle, n: string, datos: Uint8Array): Promise<void> {
  const fichero = await dir.getFileHandle(n, { create: true })
  const conAcceso = fichero as FileSystemFileHandle & { createSyncAccessHandle?: () => Promise<{ write(b: Uint8Array, o: { at: number }): number; truncate(n: number): void; flush(): void; close(): void }> }
  if (conAcceso.createSyncAccessHandle) {
    const a = await conAcceso.createSyncAccessHandle()
    try {
      a.truncate(0)
      const escritos = a.write(datos, { at: 0 })
      if (escritos !== datos.length) throw new Error(`escritos ${escritos} de ${datos.length}`)
      a.flush()
    } finally {
      a.close()
    }
  } else {
    const w = await fichero.createWritable()
    await w.write(datos as BlobPart)
    await w.close()
  }
}

/**
 * Guarda una traducción (en el hilo del traductor, sin prisa). Si no se puede, no pasa nada: se traducirá otra
 * vez. Devuelve lo que ocupa en KB o, si falla, por qué (para el registro).
 *
 * Se escribe directamente con su nombre (v0.81.15): un fichero a medias no se puede leer (gzip cortado o
 * tamaños que no encajan) y se vuelve a traducir y a guardar. Hasta la v0.81.14 se escribía con otro nombre y
 * se renombraba con `move`, que Safari puede no tener.
 */
export async function guardarCacheGc(clave: string, cab: CabeceraCacheGc, bytes: Uint8Array, datos: Uint8Array[]): Promise<{ kb: number } | { error: string }> {
  try {
    const dir = await carpeta(true)
    if (!dir) return { error: 'sin OPFS' }
    const comprimido = await comprimir(empaquetarCacheGc(cab, bytes, datos))
    await escribir(dir, nombre(cab.version, clave), comprimido)
    return { kb: Math.round(comprimido.length / 1024) }
  } catch (e) {
    return { error: e instanceof Error ? `${e.name}: ${e.message}` : String(e) }
  }
}

/** Lee una traducción guardada; null si no está o no se puede leer */
export async function leerCacheGc(version: string, clave: string): Promise<EntradaCacheGc | null> {
  try {
    const dir = await carpeta(false)
    if (!dir) return null
    const f = await (await dir.getFileHandle(nombre(version, clave))).getFile()
    const e = desempaquetarCacheGc(await descomprimir(new Uint8Array(await f.arrayBuffer())))
    return e && e.cab.version === version ? e : null
  } catch {
    return null
  }
}

/** Borra una traducción guardada (no encaja con lo que hay ahora) */
export async function borrarCacheGc(version: string, clave: string): Promise<void> {
  try {
    const dir = await carpeta(false)
    await dir?.removeEntry(nombre(version, clave))
  } catch {
    /* ya no estaba */
  }
}

/**
 * Los puntos donde el juego pidió reanudar (v0.81.17): las direcciones de las pausas a mitad de función, por
 * código (la clave no lleva la versión de la app: las direcciones no cambian con ella y sirven también tras
 * actualizar). Al abrir el juego, el hilo del traductor prepara de una vez las reanudaciones de esas funciones.
 */
const nombrePuntos = (clave: string) => `puntos-${clave}.bin`

export async function guardarPuntosGc(clave: string, puntos: Iterable<number>): Promise<void> {
  try {
    const dir = await carpeta(true)
    if (!dir) return
    await escribir(dir, nombrePuntos(clave), new Uint8Array(Uint32Array.from(puntos).buffer))
  } catch {
    /* sin OPFS o sin escritura: la vez siguiente se reanudará como antes */
  }
}

export async function leerPuntosGc(clave: string): Promise<number[]> {
  try {
    const dir = await carpeta(false)
    if (!dir) return []
    const b = await (await (await dir.getFileHandle(nombrePuntos(clave))).getFile()).arrayBuffer()
    return Array.from(new Uint32Array(b, 0, b.byteLength >>> 2))
  } catch {
    return []
  }
}

const nombreAprendido = (juego: string) => `puntos-juego-${juego}.json`

export async function guardarAprendidoGc(juego: string, a: AprendidoGc): Promise<void> {
  try {
    const dir = await carpeta(true)
    if (!dir) return
    // Con la versión, por las funciones tapadas
    const texto = JSON.stringify({ zonas: a.zonas, tapados: a.tapados, version: VERSION_TRADUCCION })
    await escribir(dir, nombreAprendido(juego), new TextEncoder().encode(texto))
  } catch {
    /* sin OPFS: la vez siguiente se aprenderá otra vez */
  }
}

/** Lo aprendido de un juego; vacío si no hay nada o no se entiende */
export async function leerAprendidoGc(juego: string): Promise<AprendidoGc> {
  const vacio: AprendidoGc = { zonas: [], tapados: [] }
  try {
    const dir = await carpeta(false)
    if (!dir) return vacio
    return entenderAprendidoGc(await (await (await dir.getFileHandle(nombreAprendido(juego))).getFile()).text())
  } catch {
    return vacio
  }
}

/**
 * Solo lo que está entero: un fichero a medias no puede dar direcciones cualquiera. Las funciones tapadas, que se quedan en el
 * intérprete, valen para la misma versión del traductor: si alguna se tapó por casualidad, no es para siempre
 */
export function entenderAprendidoGc(texto: string): AprendidoGc {
  const vacio: AprendidoGc = { zonas: [], tapados: [] }
  try {
    const j = JSON.parse(texto) as Partial<AprendidoGc> & { version?: string }
    const tramo = (t: { dir: number; tam: number }) => Number.isInteger(t?.dir) && Number.isInteger(t?.tam) && t.dir >= 0x80000000 && t.tam > 0 && t.dir + t.tam <= 0x81800000 && !((t.dir | t.tam) & 3)
    if (!Array.isArray(j.zonas) || !Array.isArray(j.tapados)) return vacio
    return {
      zonas: j.zonas.filter((z) => typeof z?.id === 'string' && tramo(z) && Array.isArray(z.muestra) && z.muestra.length > 0 && z.muestra.every((x) => tramo(x) && Number.isInteger(x.suma) && x.dir >= z.dir && x.dir + x.tam <= z.dir + z.tam)),
      tapados: j.version === VERSION_TRADUCCION ? j.tapados.filter(tramo) : [],
    }
  } catch {
    return vacio
  }
}

/** Borra lo de otras versiones del traductor y lo que quedó a medias (los puntos de reanudar se quedan) */
export async function limpiarCacheGc(version: string): Promise<number> {
  let borrados = 0
  try {
    const dir = await carpeta(false)
    if (!dir) return 0
    const nombres: string[] = []
    for await (const n of (dir as unknown as { keys(): AsyncIterable<string> }).keys()) nombres.push(n)
    for (const n of nombres) {
      if ((n.startsWith(`${version}-`) || n.startsWith('puntos-')) && !n.endsWith('.tmp')) continue
      try {
        await dir.removeEntry(n)
        borrados++
      } catch {
        /* en uso: la próxima vez */
      }
    }
  } catch {
    /* sin OPFS */
  }
  return borrados
}

/** Las traducciones guardadas de esta versión, cuántas y lo que ocupan en KB (para el registro, v0.81.15) */
export async function resumenCacheGc(version: string): Promise<{ ficheros: number; kb: number }> {
  let ficheros = 0
  let bytes = 0
  try {
    const dir = await carpeta(false)
    if (!dir) return { ficheros, kb: 0 }
    for await (const h of (dir as unknown as { values(): AsyncIterable<FileSystemHandle> }).values()) {
      if (h.kind !== 'file' || !h.name.startsWith(`${version}-`)) continue
      ficheros++
      bytes += (await (h as FileSystemFileHandle).getFile()).size
    }
  } catch {
    /* sin OPFS */
  }
  return { ficheros, kb: Math.round(bytes / 1024) }
}

/** Lo que ocupa lo guardado (para Ajustes y el registro) */
export async function tamanoCacheGc(): Promise<number> {
  let total = 0
  try {
    const dir = await carpeta(false)
    if (!dir) return 0
    for await (const h of (dir as unknown as { values(): AsyncIterable<FileSystemHandle> }).values()) {
      if (h.kind === 'file') total += (await (h as FileSystemFileHandle).getFile()).size
    }
  } catch {
    /* sin OPFS */
  }
  return total
}
