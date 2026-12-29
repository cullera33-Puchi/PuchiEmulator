/**
 * Discos de GameCube: reconocerlos por su cabecera, sin leerlos enteros (pesan 1,4 GB), y sacar de ellos
 * el código del juego (`main.dol` y los módulos `.rel`) para mandarlo por el chat. Formatos: la imagen
 * sin comprimir (ISO o GCM), CISO, GCZ, RVZ y WIA. Los de Wii, con las mismas extensiones, se rechazan.
 *
 * Todo se lee por trozos con `slice`: vale para un fichero elegido en Archivos y para la copia del disco
 * en el iPhone (OPFS). Nada sale del iPhone salvo el .zip que el usuario comparta.
 */
import { unzlibSync, zipSync } from 'fflate'

/** Lo que hace falta de un fichero: su tamaño y leer un trozo (File y Blob lo cumplen) */
export interface FicheroLeible {
  size: number
  slice(desde?: number, hasta?: number): Blob
}

/** Un fallo del disco con un mensaje escrito para el usuario (los demás, de lectura o de zlib, no lo son) */
export class ErrorDiscoGc extends Error {}

/** Cabecera de un disco de GameCube (en el byte 0x1C) y de uno de Wii (en el 0x18) */
export const MAGIA_GC = 0xc2339f3d
export const MAGIA_WII = 0x5d1c9ea3
/** GCZ, el formato comprimido de Dolphin (en el byte 0, en orden de Intel) */
const MAGIA_GCZ = 0xb10bc001
/** CISO: la cabecera y el mapa de bloques ocupan los primeros 0x8000 bytes */
const CABECERA_CISO = 0x8000

export type FormatoGc = 'iso' | 'ciso' | 'gcz' | 'rvz' | 'wia'

/** Extensiones de los discos de GameCube que admite la app */
export const EXTENSIONES_GC = ['iso', 'gcm', 'ciso', 'rvz', 'wia', 'gcz']

export interface DiscoGcReconocido {
  formato: FormatoGc
  /** De GameCube o de Wii (este, se rechaza) */
  consola: 'gc' | 'wii'
  /** El código del juego («GFZE01»), si se puede leer */
  id: string
  /** El nombre del juego que dice la cabecera, si se puede leer */
  nombre: string
  /** Qué disco es de los del juego (v0.175.0), desde 1: lo dice su cabecera; 1 en los de un disco */
  numero: number
}

async function leerTrozo(f: FicheroLeible, desde: number, n: number): Promise<Uint8Array> {
  return new Uint8Array(await f.slice(desde, desde + n).arrayBuffer())
}

const texto = (b: Uint8Array, desde: number, n: number) => String.fromCharCode(...b.subarray(desde, desde + n))

/** Código del juego: seis letras o cifras al principio de la cabecera (si no lo son, no se da) */
function idDeCabecera(cab: Uint8Array): string {
  const id = texto(cab, 0, 6)
  return /^[A-Z0-9]{6}$/.test(id) ? id : ''
}

/** Número del disco (byte 6 de la cabecera, desde 0): los juegos de dos discos llevan el mismo código en los dos */
const numeroDeCabecera = (cab: Uint8Array | null): number => (cab && cab[6] < 9 ? cab[6] + 1 : 1)

/**
 * Nombre del juego en la cabecera (byte 0x20, hasta el primer cero): en Shift-JIS en los japoneses
 * (la cuarta letra del código es la región, J) y en Windows-1252 en el resto, como lo lee Dolphin.
 */
export function nombreDeCabecera(cab: Uint8Array): string {
  const bytes = cab.subarray(0x20, Math.min(cab.length, 0x20 + 0x60))
  const fin = bytes.indexOf(0)
  const util = fin >= 0 ? bytes.subarray(0, fin) : bytes
  const codificacion = cab[3] === 0x4a ? 'shift_jis' : 'windows-1252'
  try {
    return new TextDecoder(codificacion).decode(util).replace(/\s+/g, ' ').trim()
  } catch {
    return String.fromCharCode(...util).replace(/[^\x20-\x7e]/g, '').trim()
  }
}

/** Qué consola dice la cabecera de un disco (sus primeros 0x20 bytes como mínimo) */
function consolaDeCabecera(cab: Uint8Array): 'gc' | 'wii' | null {
  if (cab.length < 0x20) return null
  const dv = new DataView(cab.buffer, cab.byteOffset, cab.byteLength)
  if (dv.getUint32(0x1c) === MAGIA_GC) return 'gc'
  if (dv.getUint32(0x18) === MAGIA_WII) return 'wii'
  return null
}

/**
 * Reconoce un disco de GameCube (o de Wii) por su cabecera:
 * - ISO o GCM: la cabecera del disco al principio.
 * - CISO: «CISO», el tamaño de bloque y un mapa de un byte por bloque; el primer bloque guardado
 *   (el 0, si está) empieza en 0x8000 con la cabecera del disco.
 * - RVZ y WIA: «RVZ\x01» o «WIA\x01», el tipo de disco en 0x48 (1, GameCube; 2, Wii) y una copia de la
 *   cabecera del disco en 0x58.
 * - GCZ: 0xB10BC001 en orden de Intel y el subtipo en 4 (0, GameCube; 1, Wii); la cabecera del disco va
 *   en el primer bloque, comprimido con zlib.
 * Si no es ninguno, `null`.
 */
export async function reconocerDiscoGc(f: FicheroLeible): Promise<DiscoGcReconocido | null> {
  try {
    const cab = await leerTrozo(f, 0, 0x100)
    if (cab.length < 0x20) return null
    const dv = new DataView(cab.buffer)
    const magia = texto(cab, 0, 4)
    if (magia === 'RVZ\x01' || magia === 'WIA\x01') {
      if (cab.length < 0x58 + 0x80) return null
      const tipo = dv.getUint32(0x48)
      if (tipo !== 1 && tipo !== 2) return null
      const dhead = cab.subarray(0x58, 0x58 + 0x80)
      return { formato: magia === 'RVZ\x01' ? 'rvz' : 'wia', consola: tipo === 1 ? 'gc' : 'wii', id: idDeCabecera(dhead), nombre: nombreDeCabecera(dhead), numero: numeroDeCabecera(dhead) }
    }
    if (dv.getUint32(0, true) === MAGIA_GCZ) {
      const subtipo = dv.getUint32(4, true)
      if (subtipo !== 0 && subtipo !== 1) return null
      const disco = await leerDisco(f, 'gcz', 0, 0x80).catch(() => null)
      return { formato: 'gcz', consola: subtipo === 0 ? 'gc' : 'wii', id: disco ? idDeCabecera(disco) : '', nombre: disco ? nombreDeCabecera(disco) : '', numero: numeroDeCabecera(disco) }
    }
    if (magia === 'CISO') {
      const disco = await leerDisco(f, 'ciso', 0, 0x80).catch(() => null)
      const consola = disco && consolaDeCabecera(disco)
      return consola ? { formato: 'ciso', consola, id: idDeCabecera(disco), nombre: nombreDeCabecera(disco), numero: numeroDeCabecera(disco) } : null
    }
    const consola = consolaDeCabecera(cab)
    return consola ? { formato: 'iso', consola, id: idDeCabecera(cab), nombre: nombreDeCabecera(cab), numero: numeroDeCabecera(cab) } : null
  } catch {
    return null
  }
}

/** Formato de un disco por sus primeros bytes, sin mirar si es de GameCube */
async function formatoDe(f: FicheroLeible): Promise<FormatoGc> {
  const cab = await leerTrozo(f, 0, 8)
  const magia = texto(cab, 0, 4)
  if (magia === 'RVZ\x01') return 'rvz'
  if (magia === 'WIA\x01') return 'wia'
  if (magia === 'CISO') return 'ciso'
  if (cab.length >= 4 && new DataView(cab.buffer).getUint32(0, true) === MAGIA_GCZ) return 'gcz'
  return 'iso'
}

/** Lee `n` bytes del disco desde `desde` (en el disco sin comprimir) */
export type LectorDisco = (desde: number, n: number) => Promise<Uint8Array>

/**
 * Lector del disco sin comprimir, por trozos. ISO, GCM, CISO y GCZ; RVZ y WIA (con compresiones que
 * la app no tiene y el disco reorganizado) no se pueden leer así y dan un error que lo explica.
 */
export async function abrirLectorGc(f: FicheroLeible): Promise<LectorDisco> {
  const formato = await formatoDe(f)
  if (formato === 'rvz' || formato === 'wia') throw new ErrorDiscoGc(`El disco está en ${formato.toUpperCase()}: sacar el código solo funciona con ISO, GCM, CISO o GCZ. Puedes pasarlo a ISO en Dolphin, en un ordenador (botón derecho, Convertir archivo), y añadirlo así.`)
  if (formato === 'ciso') return lectorCiso(f)
  if (formato === 'gcz') return lectorGcz(f)
  return (desde, n) => leerTrozo(f, desde, n)
}

async function leerDisco(f: FicheroLeible, formato: 'ciso' | 'gcz', desde: number, n: number): Promise<Uint8Array> {
  const leer = formato === 'ciso' ? await lectorCiso(f) : await lectorGcz(f)
  return leer(desde, n)
}

/** CISO: bloques del tamaño de la cabecera; el mapa dice cuáles están en el fichero, en orden */
async function lectorCiso(f: FicheroLeible): Promise<LectorDisco> {
  const cab = await leerTrozo(f, 0, CABECERA_CISO)
  const tamBloque = new DataView(cab.buffer).getUint32(4, true)
  if (!tamBloque || tamBloque > 64 * 1024 * 1024) throw new ErrorDiscoGc('CISO con un tamaño de bloque que no se entiende')
  const mapa = cab.subarray(8)
  const posBloque = new Int32Array(mapa.length)
  let guardados = 0
  for (let i = 0; i < mapa.length; i++) posBloque[i] = mapa[i] ? guardados++ : -1
  return async (desde, n) => {
    const salida = new Uint8Array(n)
    for (let hecho = 0; hecho < n; ) {
      const p = desde + hecho
      const bloque = Math.floor(p / tamBloque)
      const dentro = p % tamBloque
      const cuanto = Math.min(n - hecho, tamBloque - dentro)
      // Un bloque que no está es de ceros
      if (bloque < posBloque.length && posBloque[bloque] >= 0) {
        const inicio = CABECERA_CISO + posBloque[bloque] * tamBloque + dentro
        salida.set(await leerTrozo(f, inicio, cuanto), hecho)
      }
      hecho += cuanto
    }
    return salida
  }
}

/**
 * GCZ (de Dolphin): cabecera de 32 bytes (tamaño comprimido, tamaño del disco, tamaño de bloque y
 * número de bloques), la posición de cada bloque (u64; el bit de arriba, sin comprimir), una suma por
 * bloque (u32) y los datos. Cada bloque va comprimido con zlib por su cuenta.
 */
async function lectorGcz(f: FicheroLeible): Promise<LectorDisco> {
  const cab = await leerTrozo(f, 0, 32)
  const dv = new DataView(cab.buffer)
  const comprimido = Number(dv.getBigUint64(8, true))
  const tamDisco = Number(dv.getBigUint64(16, true))
  const tamBloque = dv.getUint32(24, true)
  const bloques = dv.getUint32(28, true)
  if (!tamBloque || tamBloque > 64 * 1024 * 1024 || !bloques || bloques > 1 << 22) throw new ErrorDiscoGc('GCZ con una cabecera que no se entiende')
  const tabla = new DataView((await leerTrozo(f, 32, bloques * 8)).buffer)
  const datos = 32 + bloques * 12
  const SIN_COMPRIMIR = 1n << 63n
  const posicion = (i: number) => {
    const p = tabla.getBigUint64(i * 8, true)
    return { desde: Number(p & ~SIN_COMPRIMIR), sinComprimir: (p & SIN_COMPRIMIR) !== 0n }
  }
  // El último bloque leído, porque se suele leer seguido
  let ultimo: { i: number; datos: Uint8Array } | null = null
  const bloque = async (i: number): Promise<Uint8Array> => {
    if (ultimo?.i === i) return ultimo.datos
    const { desde, sinComprimir } = posicion(i)
    const hasta = i + 1 < bloques ? posicion(i + 1).desde : comprimido
    const crudo = await leerTrozo(f, datos + desde, hasta - desde)
    const salida = sinComprimir ? crudo : unzlibSync(crudo)
    ultimo = { i, datos: salida }
    return salida
  }
  return async (desde, n) => {
    const salida = new Uint8Array(Math.max(0, Math.min(n, tamDisco - desde)))
    for (let hecho = 0; hecho < salida.length; ) {
      const p = desde + hecho
      const i = Math.floor(p / tamBloque)
      const dentro = p % tamBloque
      const cuanto = Math.min(salida.length - hecho, tamBloque - dentro)
      salida.set((await bloque(i)).subarray(dentro, dentro + cuanto), hecho)
      hecho += cuanto
    }
    return salida
  }
}

/** Tamaño de un .dol por su cabecera: 7 secciones de código y 11 de datos, posición y tamaño de cada una */
export function tamDol(cab: Uint8Array): number {
  const dv = new DataView(cab.buffer, cab.byteOffset, cab.byteLength)
  let fin = 0x100
  for (let i = 0; i < 18; i++) {
    const desde = dv.getUint32(i * 4)
    const tam = dv.getUint32(0x90 + i * 4)
    if (tam) fin = Math.max(fin, desde + tam)
  }
  return fin
}

export interface FicheroDelDisco {
  ruta: string
  pos: number
  tam: number
}

/**
 * Lista de ficheros del disco (la FST, en 0x424 con su tamaño en 0x428) y dónde está el programa
 * principal (0x420). Cada entrada de la FST ocupa 12 bytes: el tipo y dónde está el nombre, y la
 * posición y el tamaño (en una carpeta, el padre y la entrada en la que acaba).
 */
export async function listaDeFicheros(leer: LectorDisco): Promise<{ id: string; nombre: string; dol: FicheroDelDisco; ficheros: FicheroDelDisco[] }> {
  const cab = await leer(0, 0x440)
  const dv = new DataView(cab.buffer, cab.byteOffset, cab.byteLength)
  if (cab.length < 0x440 || dv.getUint32(0x1c) !== MAGIA_GC) throw new ErrorDiscoGc('No parece un disco de GameCube')
  const posDol = dv.getUint32(0x420)
  const posFst = dv.getUint32(0x424)
  const tamFst = dv.getUint32(0x428)
  if (tamFst > 64 * 1024 * 1024) throw new ErrorDiscoGc('La lista de ficheros del disco no se entiende')
  const dol = { ruta: 'main.dol', pos: posDol, tam: tamDol(await leer(posDol, 0x100)) }
  // Un disco sin lista de ficheros (algunos programas caseros): solo el main.dol
  if (!tamFst) return { id: idDeCabecera(cab), nombre: nombreDeCabecera(cab), dol, ficheros: [] }
  const fst = await leer(posFst, tamFst)
  const fv = new DataView(fst.buffer, fst.byteOffset, fst.byteLength)
  const total = fst.length >= 12 ? fv.getUint32(8) : 0
  if (!total || total * 12 > fst.length) throw new ErrorDiscoGc('La lista de ficheros del disco no se entiende')
  const japones = cab[3] === 0x4a
  const decodificador = (() => {
    try {
      return new TextDecoder(japones ? 'shift_jis' : 'windows-1252')
    } catch {
      return new TextDecoder()
    }
  })()
  const cadenas = total * 12
  const nombreEn = (desde: number) => {
    const inicio = cadenas + desde
    let fin = inicio
    while (fin < fst.length && fst[fin]) fin++
    return decodificador.decode(fst.subarray(inicio, fin))
  }
  const ficheros: FicheroDelDisco[] = []
  const pila = [{ fin: total, ruta: '' }]
  for (let i = 1; i < total; i++) {
    while (pila.length > 1 && i >= pila[pila.length - 1].fin) pila.pop()
    const w0 = fv.getUint32(i * 12)
    const w1 = fv.getUint32(i * 12 + 4)
    const w2 = fv.getUint32(i * 12 + 8)
    const ruta = pila[pila.length - 1].ruta + nombreEn(w0 & 0xffffff)
    if (w0 >>> 24) pila.push({ fin: w2, ruta: ruta + '/' })
    else ficheros.push({ ruta, pos: w1, tam: w2 })
  }
  return { id: idDeCabecera(cab), nombre: nombreDeCabecera(cab), dol, ficheros }
}

/** Los ficheros con código: los módulos .rel y sus tablas de símbolos (.map y .sel) */
export const esDeCodigo = (ruta: string) => /\.(rel|map|sel)$/i.test(ruta)

export interface CodigoDelJuego {
  nombre: string
  datos: Uint8Array
  id: string
  /** Cuántos .rel lleva y cuánto ocupa lo sacado, antes de juntarlo */
  modulos: number
  bytes: number
}

/**
 * El código del juego en un .zip sin comprimir: `main.dol`, los .rel (con .map y .sel, si los hay) con
 * su ruta en el disco y `ficheros.txt`, con el código y el nombre del juego en la primera línea y una
 * línea por fichero del disco con su tamaño.
 */
export async function extraerCodigo(f: FicheroLeible, alProgreso?: (texto: string) => void): Promise<CodigoDelJuego> {
  const leer = await abrirLectorGc(f)
  const d = await listaDeFicheros(leer)
  const elegidos = [d.dol, ...d.ficheros.filter((x) => esDeCodigo(x.ruta))]
  const entradas: Record<string, Uint8Array> = {}
  let bytes = 0
  for (const x of elegidos) {
    alProgreso?.(x.ruta)
    const datos = await leer(x.pos, x.tam)
    entradas[x.ruta] = datos
    bytes += datos.length
  }
  const lista = d.ficheros.map((x) => `${x.ruta}\t${x.tam}`).join('\n')
  entradas['ficheros.txt'] = new TextEncoder().encode(`${d.id}\t${d.nombre}\n${lista}\n`)
  const id = d.id || 'juego'
  return {
    nombre: `codigo-gc-${id}.zip`,
    datos: zipSync(entradas, { level: 0 }),
    id,
    modulos: elegidos.filter((x) => /\.rel$/i.test(x.ruta)).length,
    bytes,
  }
}

/**
 * Juegos que Dolphin juega siempre con un hilo (v0.81.14): `CPUThread = False` en sus ajustes por juego
 * (Data/Sys/GameSettings del commit 2a1bcd93, por las tres primeras letras del código del disco). Con el dibujo
 * en otro hilo se desincronizan: F-Zero GX cambia de tubería de órdenes en la carrera y el hilo de dibujo lee
 * basura («FIFO: Unknown Opcode»). Desde la v0.95.1 pueden dibujar en otro hilo de otra forma (`hilosGc`).
 */
const SOLO_UN_HILO_GC = new Set([
  'G2M', 'G4Z', 'G96', 'G97', 'GDV', 'GEA', 'GFZ', 'GGC', 'GGV', 'GIC', 'GIH', 'GIQ',
  'GIS', 'GIT', 'GKB', 'GL5', 'GLR', 'GLS', 'GM2', 'GMB', 'GPL', 'GPO', 'GPS', 'GQN',
  'GQP', 'GR6', 'GRA', 'GSB', 'GSN', 'GST', 'GSZ', 'GT3', 'GU2', 'GU3', 'GU4', 'GUP',
  'GVD', 'GVS', 'GWH', 'GWR', 'GWT', 'GWX', 'GXX', 'DLS',
])

/** Si Dolphin juega este juego solo con un hilo (por el código del disco, p. ej. GFZE01) */
export function soloUnHiloGc(serie?: string | null): boolean {
  return !!serie && SOLO_UN_HILO_GC.has(serie.slice(0, 3).toUpperCase())
}

/**
 * De esos, los que se han comprobado con el dibujo en otro hilo y en orden: lo llevan activado (v0.95.1) y, desde
 * la v0.95.2, sin esperar al dibujo: se ha visto que no tocan lo que el dibujo lee hasta la imagen siguiente
 */
const LIBRES_PROBADOS_GC = new Set(['GFZ'])
/**
 * Lo mismo, pero esperando al dibujo (v0.123.0): los comprobados que Dolphin sí juega con dos hilos y que van mejor así que
 * con los suyos, porque la imagen sale igual que con uno. Mario Golf y Mario Power Tennis. Sin esperar no valen: cambian
 * sus texturas mientras se dibuja. Beyond Good & Evil (v0.138.0): con un hilo, la espera a la tarjeta gráfica al mandar cada
 * imagen (6,5 ms en el iPhone) se sumaba al procesador y no llegaba a 60. Kirby Air Ride (v0.171.0): lo mismo, 6,2 ms de
 * entrega más 8,4 de consola, de 16,7
 */
const EN_ORDEN_PROBADOS_GC = new Set(['GFT', 'GOM', 'GGE', 'GKY'])

/**
 * Los juegos en los que cada campo acaba en cuanto se copia la imagen terminada, y el siguiente empieza con el mando recién leído
 * (v0.174.0): la imagen sale un campo antes. Solo sirve si el juego copia la imagen al empezar el campo y mira el mando justo
 * después: comprobado en F-Zero GX con sus guardados. En Kirby Air Ride no cambia nada
 */
const CORTE_PROBADOS_GC = new Set(['GFZ'])

export function corteGc(serie?: string | null): boolean {
  return CORTE_PROBADOS_GC.has(juegoDe(serie))
}

const juegoDe = (serie?: string | null) => (serie ?? '').slice(0, 3).toUpperCase()

/** Si el juego tiene el ajuste «Dibujar en otro hilo» y no el de los dos hilos de Dolphin */
export function conDibujoAparteGc(serie?: string | null): boolean {
  return soloUnHiloGc(serie) || EN_ORDEN_PROBADOS_GC.has(juegoDe(serie))
}

/** Si el juego dibuja en otro hilo con las órdenes en orden: lo elegido o, sin elegir, solo en los probados */
export function dibujoAparteGc(serie: string | null | undefined, elegido: boolean | undefined): boolean {
  return conDibujoAparteGc(serie) && (elegido ?? (LIBRES_PROBADOS_GC.has(juegoDe(serie)) || EN_ORDEN_PROBADOS_GC.has(juegoDe(serie))))
}

/**
 * Los hilos de Dolphin (v0.95.1): «si», el dibujo en el suyo sin esperarse (`dosHilosGc`, en pruebas); «orden», el
 * dibujo en el suyo con las órdenes repasadas antes por el procesador, que espera a que esté acabado de verdad
 * antes de decírselo al juego (los que Dolphin juega solo con un hilo); «libre» (v0.95.2), lo mismo sin esperar,
 * con el dibujo como mucho una imagen por detrás (solo los comprobados); y «no», todo en uno
 */
export function hilosGc(serie: string | null | undefined, c: { dosHilosGc?: boolean; dibujoAparteGc?: boolean }): 'no' | 'si' | 'orden' | 'libre' {
  if (conDibujoAparteGc(serie)) return !dibujoAparteGc(serie, c.dibujoAparteGc) ? 'no' : LIBRES_PROBADOS_GC.has(juegoDe(serie)) ? 'libre' : 'orden'
  return c.dosHilosGc === true ? 'si' : 'no'
}
