/**
 * Todo lo que guarda la app en el iPhone, en IndexedDB:
 * - juegos: la ficha de cada juego de la biblioteca (sin la ROM, para listar rápido).
 * - roms: la copia de la ROM, por el mismo identificador. Desde la v0.82.0 va en un fichero aparte
 *   (`romsFichero.ts`) y aquí solo está si no se puede; también las BIOS y las listas de sombreadores.
 * - partidas: la partida guardada del juego (SRAM, Flash o EEPROM, y el reloj del cartucho).
 * - estados: estados guardados, por juego y ranura («auto» es el de reanudar).
 *
 * El identificador de un juego es el SHA-1 de su ROM: si se quita de la biblioteca y se vuelve a
 * añadir, encuentra su partida.
 */
import { apuntarBorrado } from './borrados'
import { registrar } from './registro'
import type { Disco, FormaDisco } from './discos'
import type { SesionJuego } from './estadisticas'
import { borrarRomFichero, ficheroDeRom, guardarRomFichero, leerRomFichero, listarRomsFichero } from './romsFichero'
import type { Sistema } from './sistemas'
import type { PackTexturas } from './texturasPsp'

export interface Juego {
  id: string
  nombre: string
  sistema: Sistema
  titulo: string
  nombreFichero: string
  tam: number
  anadido: number
  ultimaVez?: number
  /** Ya se buscó su carátula automáticamente (se busca una sola vez) */
  caratulaBuscada?: boolean
  /** Marcado como favorito: sale primero en la biblioteca (v0.14.0) */
  favorito?: boolean
  /** Estado que elige el usuario (v0.15.0); sin él, «probando» si ya se ha abierto y si no «pendiente» (v0.153.0) */
  estado?: EstadoJuego
  /** Fecha en que se marcó como terminado */
  terminado?: number
  /** Cuándo cambió el usuario el favorito o el estado (v0.192.0): al recuperar una copia manda lo más nuevo */
  fichaCambiada?: number
  /**
   * PlayStation (v0.37.0): el disco está en los ficheros de la app (OPFS), no en el almacén `roms`.
   * Al quitar el juego, la carpeta se queda hasta la siguiente apertura (para «Deshacer»)
   */
  disco?: Disco
  /** Código del disco de PlayStation que dice el núcleo al cargarlo («SLES02965», v0.51.0): la versión exacta, para sus trucos */
  serie?: string
  /** Mega CD (v0.75.0): región del disco (U, E o J), que decide la BIOS que hace falta; sin ella, no se sabe */
  region?: 'U' | 'E' | 'J'
  /** Nintendo 3DS (v0.89.0): hecho solo para la New 3DS */
  new3ds?: boolean
  /** PSP (v0.90.0): el pack de texturas en HD, en la carpeta del disco con el nombre `fichero` */
  texturas?: PackGuardado
  /** PS Vita (v0.185.0): la traducción, en la carpeta del disco con el nombre `fichero`. Los ficheros del juego no cambian */
  traduccion?: TraduccionGuardada
  /**
   * El juego está en iCloud o donde el usuario tenga su fichero, y no en el iPhone (v0.125.0): aquí solo
   * queda su ficha, sin `disco` ni ROM. Para jugar se vuelve a elegir el fichero, que se reconoce por su SHA-1
   */
  enNube?: EnNube
  /** Hay una copia del juego en Archivos, comprobada entera por la app (v0.136.0). Sin ella no se quita su descarga */
  copiaNube?: { fecha: number; /** El fichero que se comprobó, para pedirlo por su nombre (v0.137.0) */ fichero?: string }
  /** Guardado en Archivos desde la app, sin comprobar todavía (v0.136.0) */
  guardadoNube?: number
}

export interface EnNube {
  fecha: number
  /** Cuántos discos tenía, para pedirlos todos */
  discos?: number
  /** El pack de texturas que se quitó con la descarga */
  pack?: string
  /** La traducción que se quitó con la descarga (v0.185.0) */
  traduccion?: string
  /** Para reconocer el fichero al momento, sin leerlo entero (v0.136.0, `huellaDe`) */
  huella?: string
  /** Cómo estaba su disco en la app, con sus hojas y sus .sbi, para dejarlo igual al volver (v0.136.0) */
  forma?: FormaDisco
}

/** Un pack de texturas en HD guardado con su juego */
export interface PackGuardado extends PackTexturas {
  fichero: string
  /** Cómo se llamaba el .zip */
  nombre: string
  tam: number
  /** Los que van encima, en orden (v0.133.0): las actualizaciones de un pack. `tam` e `imagenes` cuentan con ellos */
  parches?: { fichero: string; nombre: string }[]
  /** La app cambió el dibujo del juego a «En alta resolución» al ponerlo (PlayStation, v0.105.0): al quitarlo, vuelve */
  cambioDibujo?: boolean
}

/** Una traducción guardada con su juego (v0.185.0); con `puesta` a false, el juego se abre en su idioma */
export interface TraduccionGuardada {
  fichero: string
  nombre: string
  tam: number
  puesta: boolean
}

/** Los ficheros de un pack en la carpeta del juego: el principal y los que van encima */
export const ficherosDelPack = (t?: Pick<PackGuardado, 'fichero' | 'parches'>): string[] => (t ? [t.fichero, ...(t.parches ?? []).map((p) => p.fichero)] : [])

/** Todo lo que hay en la carpeta de un juego que no es su disco: el pack de texturas y la traducción (v0.185.0) */
export const ficherosDeMas = (j: Pick<Juego, 'texturas' | 'traduccion'>): string[] => [...ficherosDelPack(j.texturas), ...(j.traduccion ? [j.traduccion.fichero] : [])]

/** Lo que ocupa todo eso */
export const pesoDeMas = (j: Pick<Juego, 'texturas' | 'traduccion'>): number => (j.texturas?.tam ?? 0) + (j.traduccion?.tam ?? 0)

/**
 * «probando» (v0.153.0, decisión del usuario): lo que se ha abierto. «jugando» es solo lo que él marca como que juega de
 * verdad. Hasta entonces, abrir un juego lo dejaba en «jugando».
 */
export type EstadoJuego = 'pendiente' | 'probando' | 'jugando' | 'terminado' | 'abandonado'

/** Lo que el usuario dice de un juego y viaja en la copia: favorito, estado y fecha de terminado. */
export type FichaJuego = Pick<Juego, 'id' | 'favorito' | 'estado' | 'terminado' | 'fichaCambiada'>

/** Notas del usuario sobre un juego (v0.14.0). Van aparte del juego: se conservan si se quita y viajan en la copia. */
export interface Nota {
  id: string
  texto: string
  fecha: number
}

/**
 * Un juego terminado o abandonado, con su nota (v0.153.0). Va aparte del juego: se conserva si se quita, con su nombre y su
 * consola, y viaja en la copia. Mientras el juego está en la biblioteca, hay entrada si y solo si su estado es uno de los dos.
 */
export interface EntradaDiario {
  id: string
  nombre: string
  sistema: Sistema
  estado: 'terminado' | 'abandonado'
  /** Cuándo se terminó o se dejó */
  fecha: number
  /** De 0 a 10, con décimas; se enseña de 0 a 100 (`puntos` en `notaJuego.ts`). Sin ella, sin puntuar */
  nota?: number
  /** El último cambio (v0.192.0): al recuperar una copia manda lo más nuevo */
  cambiado?: number
}

/** En qué quedó un juego de fuera de la app. Sin «probando»: eso es lo que la app ha abierto */
export type EstadoFuera = Exclude<EstadoJuego, 'probando'>

/**
 * Un juego que se juega fuera de la app (v0.192.0, pedido por el usuario): Nintendo Switch 2, PlayStation 5, PC… Solo es el
 * registro. Va en su propio almacén, con un identificador como los de los demás (40 cifras hexadecimales, al azar), así que
 * su carátula, sus comentarios (`notas`) y su nota de la crítica se guardan igual que las de los juegos de la app.
 */
export interface JuegoFuera {
  id: string
  nombre: string
  /** Sin ella, no se sabe todavía */
  plataforma?: string
  estado: EstadoFuera
  /** Cuándo se terminó o se dejó, si se sabe */
  fecha?: number
  /** Solo se sabe el mes o el año: `fecha` es un día de en medio */
  precision?: 'mes' | 'ano'
  /** De 0 a 10, con décimas, como la del diario */
  nota?: number
  /** Horas jugadas, puestas a mano */
  horas?: number
  /** Las que llevaba al empezar el mes en el que se cambiaron por última vez («2027-01»), para saber las de ese mes (v0.211.0) */
  antesDelMes?: { mes: string; horas: number }
  /** El usuario lo ha elegido de la app para apuntarlo también fuera (v0.207.0): no se quita por estar en los dos sitios */
  tambienEnApp?: true
  anadido: number
  /** El último cambio: al recuperar una copia manda lo más nuevo */
  cambiado: number
}

/**
 * Un juego en el plan de un año (v0.207.0, pedido por el usuario): de la app o de fuera. Guarda su nombre y su sitio, para que
 * se vea aunque se quite. Lo que dura sale de `critica` si no se pone a mano, y si está terminado, del diario o de su ficha.
 */
export interface JuegoPlan {
  /** El año y el identificador del juego: el mismo juego puede estar en varios años */
  clave: string
  ano: number
  id: string
  nombre: string
  /** Solo en los de la app */
  sistema?: Sistema
  plataforma?: string
  /** De 1 a 12, si lo elige el usuario: no empieza antes. Sin él, lo coloca la app */
  mes?: number
  /** Horas que dura, puestas a mano */
  horas?: number
  orden: number
  /** Ya estaba terminado o abandonado al ponerlo: se vuelve a jugar y cuenta desde entonces */
  otraVez?: true
  /** De ratos sueltos (v0.214.0): suma lo que se juega, sin mes y sin contar para el reparto del año */
  suelto?: true
  /** Las horas que llevaba fuera al ponerlo en el plan (v0.214.0) */
  llevaba?: number
  /** De la app: las que llevaba fuera cuando se pasó aquí (v0.214.0) */
  horasFuera?: number
  /** De fuera y de ratos sueltos: las que llevaba al seguir con él el año siguiente (v0.233.0), para que este no siga sumando */
  hasta?: number
  /** Marcado como terminado aquí: el que se vuelve a jugar ya estaba en el diario */
  hecho?: number
  anadido: number
  /** Cuándo pasó de ratos sueltos al plan, si empezó ahí (v0.218.0) */
  entra?: number
  /** El último cambio: al recuperar una copia manda lo más nuevo */
  cambiado: number
}

/** Una lista del usuario (v0.229.0). De cada juego, cuándo se puso o, en negativo, cuándo se quitó (`listas.ts`) */
export interface ListaJuegos {
  id: string
  nombre: string
  juegos: Record<string, number>
  creada: number
  /** El último cambio de nombre, o cuándo se borró */
  cambiada: number
  borrada?: true
}

export const entradaDiario = (j: Pick<Juego, 'id' | 'nombre' | 'sistema'>, estado: EntradaDiario['estado'], fecha: number, nota?: number): EntradaDiario => ({
  id: j.id,
  nombre: j.nombre,
  sistema: j.sistema,
  estado,
  fecha,
  ...(nota === undefined ? {} : { nota }),
})

/** Un truco: su nombre, el código tal cual y si está puesto (v0.48.0) */
/** Nota de la crítica y horas que dura un juego (v0.191.0), que el usuario pega desde el chat. Va aparte del juego: se conserva si se quita */
export interface DatosCritica {
  id: string
  fecha: number
  /** De 0 a 100 */
  nota?: number
  /** No es la de Metacritic, donde el juego no está, sino una aproximada */
  estimada?: true
  /** Horas de la historia principal y de hacerlo todo */
  historia?: number
  completo?: number
  /** Impacto histórico, de 1 a 5, y por qué, en una frase: es la opinión de Claude */
  impacto?: number
  porque?: string
  /** Lo fácil que es jugarlo con los controles de la pantalla, sin mando, de 1 a 5, y por qué (v0.212.0): también lo dice Claude */
  tactil?: number
  tactilPorque?: string
  /** Solo se ha preguntado por los controles: la nota, las horas y el impacto siguen sin buscar */
  soloTactil?: true
}

export interface Truco {
  nombre: string
  codigo: string
  activo: boolean
  /** Lo ha escrito el usuario (no viene del archivo de trucos) */
  propio?: boolean
}

/**
 * Los trucos de un juego (v0.48.0), aparte de su ficha: un fichero del archivo puede traer más de
 * mil, y la ficha se lee entera con toda la biblioteca. `origen`: el fichero del que salieron.
 */
export interface TrucosJuego {
  id: string
  origen?: string
  trucos: Truco[]
  fecha: number
}

export interface Partida {
  id: string
  datos: ArrayBuffer
  rtc?: ArrayBuffer
  fecha: number
}

/** «auto» es el de seguir donde se dejó; «rapida», la del botón de guardar rápido */
/** Ranuras de estado que elige el usuario: nueve desde la v0.19.0 (antes, tres). */
export const RANURAS_USUARIO = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const
export type Ranura = 'auto' | 'rapida' | (typeof RANURAS_USUARIO)[number]
export const RANURAS: Ranura[] = ['auto', 'rapida', ...RANURAS_USUARIO]

export interface Estado {
  clave: string
  id: string
  ranura: Ranura
  datos: ArrayBuffer
  fecha: number
  /** Captura de la pantalla en PNG, para reconocer el estado */
  captura?: ArrayBuffer
  /** Nombre que le pone el usuario («Antes del jefe»), v0.19.0 */
  nombre?: string
  /** PlayStation con varios discos (v0.47.0): el fichero del disco que estaba puesto */
  disco?: string
}

export interface Caratula {
  id: string
  datos: ArrayBuffer
  origen: 'libretro' | 'propia' | 'wikipedia'
  fecha: number
  /** De qué imagen del archivo de libretro salió (v0.214.0): sus capturas se llaman igual */
  de?: string
}

/**
 * La base de datos tiene dos nombres posibles (v0.82.0): «Liberar espacio» la copia de uno a otro y borra la
 * vieja, porque Safari nunca encoge su fichero. La copia nace con la marca sin completar; se pone completa,
 * con un número más que la vieja, cuando está todo comprobado. Si la app se cierra a medias, manda la completa
 */
const NOMBRES = ['puchiemulator', 'puchiemulator-b'] as const
type NombreBase = (typeof NOMBRES)[number]
const CLAVE_MARCA = 'bd:marca'
interface Marca {
  completa: boolean
  n: number
}
/**
 * 1: juegos, roms, partidas y estados. 2: carátulas. 3: sesiones de juego (tiempo jugado). 4: notas. 5: trucos (v0.48.0).
 * 6: diario de terminados y abandonados, y «jugando» solo si lo marca el usuario (v0.153.0). 7: nota de la crítica y horas (v0.191.0).
 * 8: juegos de fuera de la app (v0.192.0). 9: plan de juegos de cada año (v0.207.0).
 * 10: listas del usuario (v0.229.0); lo demás no se toca.
 */
const VERSION = 11

/**
 * Al pasar a la versión 6, en la misma transacción que crea el diario: los juegos que estaban en «jugando» (lo estaban con
 * solo abrirlos) pasan a «probando», y los terminados y abandonados entran en el diario con su fecha.
 */
function pasarAlDiario(tx: IDBTransaction): void {
  const diario = tx.objectStore('diario')
  const p = tx.objectStore('juegos').openCursor()
  p.onsuccess = () => {
    const c = p.result
    if (!c) return
    const j = c.value as Juego
    if (j.estado === 'jugando') c.update({ ...j, estado: 'probando' } satisfies Juego)
    else if (j.estado === 'terminado' || j.estado === 'abandonado') diario.put(entradaDiario(j, j.estado, j.terminado ?? j.ultimaVez ?? j.anadido))
    c.continue()
  }
}

let abierta: Promise<IDBDatabase> | null = null
/** «Liberar espacio» en marcha: nadie más toca la base de datos hasta que acaba */
let liberando: Promise<unknown> | null = null

function abrirBase(nombre: NombreBase, copia = false): Promise<IDBDatabase> {
  return new Promise((resolver, rechazar) => {
    const peticion = indexedDB.open(nombre, VERSION)
    peticion.onupgradeneeded = (e) => {
      const bd = peticion.result
      if (!bd.objectStoreNames.contains('juegos')) bd.createObjectStore('juegos', { keyPath: 'id' })
      if (!bd.objectStoreNames.contains('roms')) bd.createObjectStore('roms')
      if (!bd.objectStoreNames.contains('partidas')) bd.createObjectStore('partidas', { keyPath: 'id' })
      if (!bd.objectStoreNames.contains('estados')) {
        const estados = bd.createObjectStore('estados', { keyPath: 'clave' })
        estados.createIndex('id', 'id')
      }
      if (!bd.objectStoreNames.contains('caratulas')) bd.createObjectStore('caratulas', { keyPath: 'id' })
      if (!bd.objectStoreNames.contains('sesiones')) {
        const sesiones = bd.createObjectStore('sesiones', { keyPath: 'id', autoIncrement: true })
        sesiones.createIndex('juegoId', 'juegoId')
      }
      if (!bd.objectStoreNames.contains('notas')) bd.createObjectStore('notas', { keyPath: 'id' })
      if (!bd.objectStoreNames.contains('trucos')) bd.createObjectStore('trucos', { keyPath: 'id' })
      if (!bd.objectStoreNames.contains('diario')) bd.createObjectStore('diario', { keyPath: 'id' })
      if (!bd.objectStoreNames.contains('critica')) bd.createObjectStore('critica', { keyPath: 'id' })
      if (!bd.objectStoreNames.contains('fuera')) bd.createObjectStore('fuera', { keyPath: 'id' })
      if (!bd.objectStoreNames.contains('plan')) bd.createObjectStore('plan', { keyPath: 'clave' })
      if (!bd.objectStoreNames.contains('listas')) bd.createObjectStore('listas', { keyPath: 'id' })
      if (!bd.objectStoreNames.contains('papelera')) bd.createObjectStore('papelera', { keyPath: 'clave' })
      if (e.oldVersion > 0 && e.oldVersion < 6) pasarAlDiario(peticion.transaction!)
      if (copia) peticion.transaction!.objectStore('roms').put({ completa: false, n: 0 } satisfies Marca, CLAVE_MARCA)
    }
    peticion.onsuccess = () => resolver(peticion.result)
    peticion.onerror = () => rechazar(peticion.error)
  })
}

function borrarBase(nombre: NombreBase): Promise<boolean> {
  return new Promise((resolver) => {
    const p = indexedDB.deleteDatabase(nombre)
    p.onsuccess = () => resolver(true)
    // Bloqueada: se borra sola en cuanto se cierre la conexión que queda
    p.onerror = p.onblocked = () => resolver(false)
  })
}

/** El nombre de la base buena la última vez (v0.220.0) */
const CLAVE_BASE = 'puchiemulator-base-buena'

function apuntarBase(nombre: string): void {
  try {
    localStorage.setItem(CLAVE_BASE, nombre)
  } catch {
    // sin localStorage
  }
}

/**
 * Si Safari no dice qué bases hay, o dice que ninguna, vale la de la última vez (v0.220.0): tras «Liberar espacio» los datos pueden estar
 * en la segunda, y con la primera la app salía vacía y lo guardado en esa sesión se perdía
 */
async function basesQueHay(): Promise<NombreBase[]> {
  let hay: NombreBase[] = []
  try {
    const nombres = (await indexedDB.databases()).map((b) => b.name)
    hay = NOMBRES.filter((n) => nombres.includes(n))
  } catch {
    // no lo dice
  }
  if (hay.length) return hay
  try {
    const ultima = localStorage.getItem(CLAVE_BASE)
    return NOMBRES.filter((n) => n === ultima)
  } catch {
    return []
  }
}

/** Orden de una base: -1, copia a medias; 0, la de siempre; más, las que han pasado por «Liberar espacio» */
async function ordenDe(bd: IDBDatabase): Promise<number> {
  const m = (await esperar(bd.transaction('roms').objectStore('roms').get(CLAVE_MARCA))) as Marca | undefined
  return !m ? 0 : m.completa ? m.n : -1
}

/**
 * Permiso compartido mientras la app está abierta (Web Locks): «Liberar espacio» solo empieza si no hay otra
 * ventana con la app, y otra que se abra mientras tanto espera. Sin él en 5 s, se sigue igual
 */
let soltarPermiso: (() => Promise<unknown>) | null = null
const PERMISO = 'puchiemulator-base'

function pedirPermiso(): Promise<boolean> {
  if (soltarPermiso) return Promise.resolve(true)
  if (typeof navigator === 'undefined' || !navigator.locks) return Promise.resolve(false)
  return new Promise((resolver) => {
    const limite = setTimeout(() => resolver(false), 5000)
    const suelto: Promise<unknown> = navigator.locks
      .request(PERMISO, { mode: 'shared' }, () => {
        clearTimeout(limite)
        return new Promise<void>((soltar) => {
          soltarPermiso = () => {
            soltarPermiso = null
            soltar()
            return suelto
          }
          resolver(true)
        })
      })
      .catch(() => resolver(false))
  })
}

async function abrirLaBuena(): Promise<IDBDatabase> {
  const permiso = await pedirPermiso()
  const hay = await basesQueHay()
  let bd: IDBDatabase
  if (hay.length < 2) bd = await abrirBase(hay[0] ?? NOMBRES[0])
  else {
    // «Liberar espacio» se cortó: manda la completa más nueva y la otra sobra
    const dos = [await abrirBase(NOMBRES[0]), await abrirBase(NOMBRES[1])]
    const orden = [await ordenDe(dos[0]), await ordenDe(dos[1])]
    const buena = orden[1] > orden[0] ? 1 : 0
    dos[1 - buena].close()
    if (permiso) void borrarBase(NOMBRES[1 - buena])
    bd = dos[buena]
  }
  apuntarBase(bd.name)
  // Si otra pestaña abre una versión nueva, se cierra esta conexión para no bloquearla
  bd.onversionchange = () => {
    bd.close()
    abierta = null
  }
  // Safari la cierra a veces al volver de segundo plano: se abre otra vez al usarla
  bd.onclose = () => {
    abierta = null
  }
  return bd
}

function abrir(): Promise<IDBDatabase> {
  if (liberando) return liberando.then(abrir, abrir)
  abierta ??= abrirLaBuena().catch((e) => {
    abierta = null
    throw e
  })
  return abierta
}

/** Solo para las pruebas: olvida la conexión abierta. */
export function _reiniciarConexion(): void {
  abierta = null
}

function esperar<T>(peticion: IDBRequest<T>): Promise<T> {
  return new Promise((resolver, rechazar) => {
    peticion.onsuccess = () => resolver(peticion.result)
    peticion.onerror = () => rechazar(peticion.error)
  })
}

/**
 * El motivo por el que ha fallado una escritura (v0.94.1). Dentro de `onerror`, la transacción aún no lo tiene
 * (`tx.error` es null): lo lleva la petición que ha fallado. Antes se rechazaba con null y quien esperaba un error
 * con su mensaje fallaba a su vez: sin espacio, «Añadiendo…» se quedaba para siempre en la pantalla.
 */
export function errorDe(tx: IDBTransaction, evento?: Event): Error {
  return tx.error ?? (evento?.target as IDBRequest | null | undefined)?.error ?? new Error('No se ha podido escribir en el iPhone')
}

/** Si un fallo al escribir es por falta de espacio */
export const esSinEspacio = (e: unknown): boolean => (e as DOMException | null)?.name === 'QuotaExceededError' || /no cabe|quota|exceed/i.test((e as Error | null)?.message ?? '')

export function terminar(tx: IDBTransaction): Promise<void> {
  return new Promise((resolver, rechazar) => {
    tx.oncomplete = () => resolver()
    tx.onerror = (e) => rechazar(errorDe(tx, e))
    tx.onabort = (e) => rechazar(errorDe(tx, e))
  })
}

async function leer<T>(almacen: string, clave: IDBValidKey): Promise<T | undefined> {
  const bd = await abrir()
  return esperar(bd.transaction(almacen).objectStore(almacen).get(clave)) as Promise<T | undefined>
}

async function todos<T>(almacen: string): Promise<T[]> {
  const bd = await abrir()
  return esperar(bd.transaction(almacen).objectStore(almacen).getAll()) as Promise<T[]>
}

async function poner(almacen: string, valor: unknown, clave?: IDBValidKey): Promise<void> {
  const bd = await abrir()
  const tx = bd.transaction(almacen, 'readwrite')
  tx.objectStore(almacen).put(valor, clave)
  await terminar(tx)
}

/** Escribir lo que no se puede perder: si no cabe, se vacía antes la papelera de estados, que es lo que sobra (v0.233.0) */
async function conSitio(escribir: () => Promise<void>): Promise<void> {
  try {
    await escribir()
  } catch (e) {
    if (!esSinEspacio(e) || !(await pesoPapelera().catch(() => 0))) throw e
    registrar('aviso', 'Sin espacio: papelera de estados vaciada')
    await vaciarPapelera()
    await escribir()
  }
}

/* ---- Juegos ---- */

export function listarJuegos(): Promise<Juego[]> {
  return todos<Juego>('juegos')
}

export function leerJuego(id: string): Promise<Juego | undefined> {
  return leer<Juego>('juegos', id)
}

/** Guarda la ficha y, si la trae, la ROM: en su fichero o, si no se puede, en IndexedDB (v0.82.0) */
export async function guardarJuego(juego: Juego, rom?: ArrayBuffer): Promise<void> {
  const r = rom ? await guardarRomFichero(juego.id, rom) : null
  const bd = await abrir()
  const tx = bd.transaction(['juegos', 'roms', 'diario'], 'readwrite')
  // Un juego sin estado que está en el diario (v0.153.0) es uno que se quitó y vuelve: vuelve como terminado o abandonado
  if (juego.estado === undefined) {
    const p = tx.objectStore('diario').get(juego.id)
    p.onsuccess = () => {
      const e = p.result as EntradaDiario | undefined
      tx.objectStore('juegos').put(e ? ({ ...juego, estado: e.estado, terminado: e.estado === 'terminado' ? e.fecha : undefined } satisfies Juego) : juego)
    }
  } else tx.objectStore('juegos').put(juego)
  if (r && !r.bien) tx.objectStore('roms').put(r.datos, juego.id)
  await terminar(tx)
}

export function actualizarJuego(juego: Juego): Promise<void> {
  return poner('juegos', juego)
}

/** Lo que la app pone sola al abrir un juego: no es un cambio del usuario */
const sinTocar = (e: EstadoJuego | undefined) => e === undefined || e === 'pendiente' || e === 'probando'

/** Apunta cuándo ha cambiado el usuario el favorito o el estado (v0.192.0) */
function sellar(antes: Juego, nuevo: Juego): Juego {
  const cambia = !!antes.favorito !== !!nuevo.favorito || antes.terminado !== nuevo.terminado || (antes.estado !== nuevo.estado && !(sinTocar(antes.estado) && sinTocar(nuevo.estado)))
  return cambia ? { ...nuevo, fichaCambiada: Date.now() } : nuevo
}

/**
 * Cambia la ficha de un juego leyéndola y escribiéndola en una sola transacción (v0.51.8): con leer y
 * después escribir, dos cambios a la vez (un .sbi añadido y las carátulas automáticas) se pisaban. Si el
 * juego ya no está, no hace nada y devuelve undefined.
 */
export async function modificarJuego(id: string, cambio: (j: Juego) => Juego): Promise<Juego | undefined> {
  const bd = await abrir()
  const tx = bd.transaction('juegos', 'readwrite')
  const almacen = tx.objectStore('juegos')
  let nueva: Juego | undefined
  const peticion = almacen.get(id)
  peticion.onsuccess = () => {
    const j = peticion.result as Juego | undefined
    if (!j) return
    nueva = sellar(j, cambio(j))
    almacen.put(nueva)
  }
  await terminar(tx)
  return nueva
}

/**
 * BIOS de PlayStation del usuario (v0.37.0): en el almacén de las ROM, con su propia clave. Nunca va
 * en las copias de partidas (como las ROM).
 */
const CLAVE_BIOS_PSX = 'bios:psx'

export function leerBiosPsx(): Promise<ArrayBuffer | undefined> {
  return leer<ArrayBuffer>('roms', CLAVE_BIOS_PSX)
}

export async function guardarBiosPsx(datos: ArrayBuffer | null): Promise<void> {
  const bd = await abrir()
  const tx = bd.transaction(['roms'], 'readwrite')
  if (datos) tx.objectStore('roms').put(datos, CLAVE_BIOS_PSX)
  else tx.objectStore('roms').delete(CLAVE_BIOS_PSX)
  await terminar(tx)
}

/** BIOS de Saturn del usuario (v0.54.0, opcional): los 512 KB, como la de PlayStation */
const CLAVE_BIOS_SATURN = 'bios:saturn'

export function leerBiosSaturn(): Promise<ArrayBuffer | undefined> {
  return leer<ArrayBuffer>('roms', CLAVE_BIOS_SATURN)
}

export async function guardarBiosSaturn(datos: ArrayBuffer | null): Promise<void> {
  const bd = await abrir()
  const tx = bd.transaction(['roms'], 'readwrite')
  if (datos) tx.objectStore('roms').put(datos, CLAVE_BIOS_SATURN)
  else tx.objectStore('roms').delete(CLAVE_BIOS_SATURN)
  await terminar(tx)
}

/** BIOS de Dreamcast del usuario (v0.87.0, opcional): 2 MB */
const CLAVE_BIOS_DC = 'bios:dc'

export function leerBiosDc(): Promise<ArrayBuffer | undefined> {
  return leer<ArrayBuffer>('roms', CLAVE_BIOS_DC)
}

export async function guardarBiosDc(datos: ArrayBuffer | null): Promise<void> {
  const bd = await abrir()
  const tx = bd.transaction(['roms'], 'readwrite')
  if (datos) tx.objectStore('roms').put(datos, CLAVE_BIOS_DC)
  else tx.objectStore('roms').delete(CLAVE_BIOS_DC)
  await terminar(tx)
}

/** BIOS del Mega CD del usuario (v0.75.0, obligatoria): una por región (U, E y J), de 128 KB cada una */
const claveBiosMcd = (region: 'U' | 'E' | 'J') => `bios:mcd-${region.toLowerCase()}`

export function leerBiosMcd(region: 'U' | 'E' | 'J'): Promise<ArrayBuffer | undefined> {
  return leer<ArrayBuffer>('roms', claveBiosMcd(region))
}

export async function guardarBiosMcd(region: 'U' | 'E' | 'J', datos: ArrayBuffer | null): Promise<void> {
  const bd = await abrir()
  const tx = bd.transaction(['roms'], 'readwrite')
  if (datos) tx.objectStore('roms').put(datos, claveBiosMcd(region))
  else tx.objectStore('roms').delete(claveBiosMcd(region))
  await terminar(tx)
}

/** BIOS de Neo Geo del usuario (v0.53.0, obligatoria): el neogeo.zip entero, como la de PlayStation */
const CLAVE_BIOS_NEOGEO = 'bios:neogeo'

export function leerBiosNeoGeo(): Promise<ArrayBuffer | undefined> {
  return leer<ArrayBuffer>('roms', CLAVE_BIOS_NEOGEO)
}

export async function guardarBiosNeoGeo(datos: ArrayBuffer | null): Promise<void> {
  const bd = await abrir()
  const tx = bd.transaction(['roms'], 'readwrite')
  if (datos) tx.objectStore('roms').put(datos, CLAVE_BIOS_NEOGEO)
  else tx.objectStore('roms').delete(CLAVE_BIOS_NEOGEO)
  await terminar(tx)
}

/**
 * Lista de sombreadores de un juego de Nintendo 64 (v0.40.0): en el almacén de las ROM, con su propia
 * clave. Se rehace sola si se pierde; no va en las copias de partidas
 */
export interface Sombreadores {
  nombre: string
  datos: ArrayBuffer
}

const claveSombreadores = (id: string) => `sombreadores:${id}`

export function leerSombreadores(id: string): Promise<Sombreadores[] | undefined> {
  return leer<Sombreadores[]>('roms', claveSombreadores(id))
}

export async function guardarSombreadores(id: string, lista: Sombreadores[]): Promise<void> {
  const bd = await abrir()
  const tx = bd.transaction(['roms'], 'readwrite')
  tx.objectStore('roms').put(lista, claveSombreadores(id))
  await terminar(tx)
}

/** Primero IndexedDB: mientras una ROM se pasa a su fichero, la buena es esa (v0.82.0) */
export async function leerRomGuardada(id: string): Promise<ArrayBuffer | undefined> {
  return (await leer<ArrayBuffer>('roms', id)) ?? (await leerRomFichero(id))
}

/** La ROM de un cartucho sin leerla (v0.136.0), para guardar muchas de una vez sin tenerlas todas en la memoria */
export async function blobDeRom(id: string): Promise<Blob | undefined> {
  const enBd = await leer<ArrayBuffer>('roms', id)
  return enBd ? new Blob([enBd]) : ficheroDeRom(id)
}

const ES_ROM = /^[0-9a-f]{40}$/

/**
 * Pasa a ficheros las ROMs que siguen en IndexedDB (v0.82.0), una a una: escribe, relee y solo entonces la
 * borra de donde estaba. `seguir` se mira antes de cada una (no mientras se juega). Devuelve cuántas.
 */
export async function moverRomsAFicheros(seguir: () => boolean = () => true): Promise<{ movidas: number; quedan: number; error?: string }> {
  const bd = await abrir()
  const ids = ((await esperar(bd.transaction('roms').objectStore('roms').getAllKeys())) as string[]).filter((k) => ES_ROM.test(k))
  let movidas = 0
  for (const id of ids) {
    if (!seguir()) break
    const datos = await leer<ArrayBuffer>('roms', id)
    if (!datos) continue
    const r = await guardarRomFichero(id, datos)
    if (!r.bien) return { movidas, quedan: ids.length - movidas, error: r.error }
    const tx = (await abrir()).transaction(['juegos', 'roms'], 'readwrite')
    const juego = esperar(tx.objectStore('juegos').count(id))
    tx.objectStore('roms').delete(id)
    await terminar(tx)
    // Quitado mientras se copiaba: su fichero tampoco hace falta
    if (!(await juego)) await borrarRomFichero(id).catch(() => undefined)
    movidas++
  }
  return { movidas, quedan: ids.length - movidas }
}

/** Ficheros de ROM sin juego (la app se cerró a medias): los de hace más de una hora. Sin juegos, no toca nada */
export async function limpiarRomsHuerfanas(ahora = Date.now()): Promise<number> {
  const lista = await listarJuegos()
  if (!lista.length) return 0
  // La ROM de un juego que está en iCloud sobra aquí (v0.125.0): la app se cerró antes de borrarla
  const juegos = new Set(lista.filter((j) => !j.enNube).map((j) => j.id))
  let borradas = 0
  for (const f of await listarRomsFichero()) {
    if (juegos.has(f.id) || ahora - f.fecha < 3_600_000) continue
    await borrarRomFichero(f.id)
    borradas++
  }
  return borradas
}

/** Borra la copia de la ROM de un juego y deja su ficha (v0.125.0, «Quitar la descarga») */
export async function borrarRom(id: string): Promise<void> {
  const tx = (await abrir()).transaction('roms', 'readwrite')
  tx.objectStore('roms').delete(id)
  await terminar(tx)
  await borrarRomFichero(id).catch(() => undefined)
}

/**
 * Quita el juego y su ROM de la biblioteca. La partida y los estados se conservan. Con `dejarRom` (v0.220.0), la ROM se queda para
 * «Deshacer» y la borra quien lo llama
 */
export async function quitarJuego(id: string, dejarRom = false): Promise<void> {
  const bd = await abrir()
  const tx = bd.transaction(['juegos', 'roms'], 'readwrite')
  tx.objectStore('juegos').delete(id)
  if (!dejarRom) tx.objectStore('roms').delete(id)
  tx.objectStore('roms').delete(claveSombreadores(id))
  await terminar(tx)
  apuntarBorrado('juego', [id])
  if (!dejarRom) await borrarRomFichero(id).catch(() => undefined)
}

/* ---- Carátulas ---- */

/** Sube con cada cambio de las carátulas (v0.220.0): con la misma cuenta, no hay que volver a leerlas */
let cambiosCaratulas = 0
export const versionCaratulas = (): number => cambiosCaratulas

export function listarCaratulas(): Promise<Caratula[]> {
  return todos<Caratula>('caratulas')
}

export function leerCaratula(id: string): Promise<Caratula | undefined> {
  return leer<Caratula>('caratulas', id)
}

export async function guardarCaratula(c: Caratula): Promise<void> {
  await poner('caratulas', c)
  cambiosCaratulas++
}

/** Pone una carátula solo si el juego no tiene: la que haya puesto el usuario mientras se buscaba otra se queda (v0.192.0) */
export async function guardarCaratulaSiFalta(c: Caratula): Promise<boolean> {
  const bd = await abrir()
  const tx = bd.transaction('caratulas', 'readwrite')
  const almacen = tx.objectStore('caratulas')
  let puesta = false
  const p = almacen.getKey(c.id)
  p.onsuccess = () => {
    if (p.result !== undefined) return
    puesta = true
    almacen.put(c)
  }
  await terminar(tx)
  cambiosCaratulas++
  return puesta
}

/** Quita una carátula si sigue siendo la que se puso en ese momento */
export async function borrarCaratulaSiEs(id: string, fecha: number): Promise<void> {
  const bd = await abrir()
  const tx = bd.transaction('caratulas', 'readwrite')
  const almacen = tx.objectStore('caratulas')
  const p = almacen.get(id)
  p.onsuccess = () => void ((p.result as Caratula | undefined)?.fecha === fecha && almacen.delete(id))
  await terminar(tx)
  cambiosCaratulas++
}

export async function borrarCaratula(id: string): Promise<void> {
  const bd = await abrir()
  const tx = bd.transaction('caratulas', 'readwrite')
  tx.objectStore('caratulas').delete(id)
  await terminar(tx)
  cambiosCaratulas++
}

/* ---- Sesiones de juego (tiempo jugado) ---- */

export function listarSesiones(): Promise<SesionJuego[]> {
  return todos<SesionJuego>('sesiones')
}

/** Guarda o actualiza una sesión y devuelve su identificador. */
export async function guardarSesionJuego(s: SesionJuego): Promise<number> {
  const bd = await abrir()
  const tx = bd.transaction('sesiones', 'readwrite')
  const valor = s.id === undefined ? (({ id: _id, ...resto }) => resto)(s) : s
  const p = tx.objectStore('sesiones').put(valor)
  await terminar(tx)
  return p.result as number
}

/**
 * La última vez que se jugó, también con lo jugado en el otro aparato (v0.230.0): sin eso, un juego de ayer en el ordenador seguía «hace
 * cinco semanas»
 */
export async function ponerUltimaVez(sesiones: Pick<SesionJuego, 'juegoId' | 'fin'>[]): Promise<void> {
  const fin = new Map<string, number>()
  for (const s of sesiones) fin.set(s.juegoId, Math.max(fin.get(s.juegoId) ?? 0, s.fin))
  for (const j of fin.size ? await listarJuegos() : []) {
    const t = fin.get(j.id) ?? 0
    if (t > (j.ultimaVez ?? 0)) await modificarJuego(j.id, (x) => (t > (x.ultimaVez ?? 0) ? { ...x, ultimaVez: t, estado: x.estado === 'pendiente' && t > (x.fichaCambiada ?? 0) ? 'probando' : x.estado } : x))
  }
}

/** Añade sesiones de una copia sin repetir las que ya están (mismo juego y misma hora de inicio). */
export async function importarSesiones(sesiones: SesionJuego[]): Promise<number[]> {
  const existentes = new Map((await listarSesiones()).map((s) => [`${s.juegoId}:${s.inicio}`, s]))
  const nuevas = sesiones.filter((s) => !existentes.has(`${s.juegoId}:${s.inicio}`))
  // Una que volvió del otro aparato y era de este, según su propia copia: cuenta otra vez como jugada aquí (v0.232.0)
  const deAqui = sesiones.flatMap((s) => (s.deFuera ? [] : (existentes.get(`${s.juegoId}:${s.inicio}`) ?? []))).filter((s) => s.deFuera)
  await ponerUltimaVez(nuevas)
  if (!nuevas.length && !deAqui.length) return []
  const bd = await abrir()
  const tx = bd.transaction('sesiones', 'readwrite')
  const puestas: number[] = []
  for (const { deFuera: _f, ...s } of deAqui) tx.objectStore('sesiones').put(s)
  for (const { id: _id, ...s } of nuevas) {
    const p = tx.objectStore('sesiones').add(s)
    p.onsuccess = () => puestas.push(p.result as number)
  }
  await terminar(tx)
  return puestas
}

/** Quita las partidas jugadas que puso una copia («Deshacer», v0.220.0) */
export async function borrarSesiones(ids: number[]): Promise<void> {
  if (!ids.length) return
  const tx = (await abrir()).transaction('sesiones', 'readwrite')
  for (const id of ids) tx.objectStore('sesiones').delete(id)
  await terminar(tx)
}

/* ---- Partidas ---- */

export function leerPartida(id: string): Promise<Partida | undefined> {
  return leer<Partida>('partidas', id)
}

export function listarPartidas(): Promise<Partida[]> {
  return todos<Partida>('partidas')
}

/** Si un juego tiene partida guardada, sin leerla (v0.51.8) */
export async function hayPartida(id: string): Promise<boolean> {
  const bd = await abrir()
  return ((await esperar(bd.transaction('partidas').objectStore('partidas').count(id))) as number) > 0
}

/** Cuántas partidas hay guardadas, sin leerlas. */
export async function contarPartidas(): Promise<number> {
  const bd = await abrir()
  return esperar(bd.transaction('partidas').objectStore('partidas').count()) as Promise<number>
}

export function guardarPartida(partida: Partida): Promise<void> {
  return conSitio(() => poner('partidas', partida))
}

/** Sustituye todas las partidas (restaurar una copia de seguridad o deshacerlo). */
export async function sustituirPartidas(partidas: Partida[]): Promise<void> {
  const bd = await abrir()
  const tx = bd.transaction('partidas', 'readwrite')
  const almacen = tx.objectStore('partidas')
  almacen.clear()
  for (const p of partidas) almacen.put(p)
  await terminar(tx)
}

/* ---- Estados ---- */

export const claveEstado = (id: string, ranura: Ranura) => `${id}:${ranura}`

export function leerEstado(id: string, ranura: Ranura): Promise<Estado | undefined> {
  return leer<Estado>('estados', claveEstado(id, ranura))
}

/** Guarda un estado. Si no trae nombre, conserva el que tuviera la ranura. */
export async function guardarEstado(estado: Omit<Estado, 'clave'>): Promise<void> {
  const clave = claveEstado(estado.id, estado.ranura)
  const antes = estado.nombre === undefined || estado.ranura !== 'auto' ? await leer<Estado>('estados', clave) : undefined
  const nombre = estado.nombre ?? antes?.nombre
  olvidarCopiado(clave)
  const nuevo: Estado = { ...estado, nombre, clave }
  // Uno de hace rato que se pisa queda unos días en la papelera (v0.233.0), en la misma operación. Si no caben los dos, manda el nuevo
  if (antes && estado.ranura !== 'auto' && estado.fecha - antes.fecha > MS_PISADO) {
    try {
      const tx = (await abrir()).transaction(['estados', 'papelera'], 'readwrite')
      tx.objectStore('papelera').put(enPapelera(antes, 'pisado', estado.fecha))
      tx.objectStore('estados').put(nuevo)
      await terminar(tx)
      await limpiarPapelera(estado.fecha).catch(() => 0)
      return
    } catch (e) {
      registrar('aviso', 'El estado de antes no cabe en la papelera', (e as Error)?.message)
    }
  }
  return conSitio(() => poner('estados', nuevo))
}

/** Pone o quita (vacío) el nombre de una ranura. */
export async function renombrarEstado(id: string, ranura: Ranura, nombre: string): Promise<void> {
  const e = await leer<Estado>('estados', claveEstado(id, ranura))
  if (!e) return
  // Con el nombre nuevo no está en ninguna copia (v0.195.0)
  return ponerEstado({ ...e, nombre: nombre.trim() || undefined })
}

export async function estadosDe(id: string): Promise<Estado[]> {
  const bd = await abrir()
  const indice = bd.transaction('estados').objectStore('estados').index('id')
  return esperar(indice.getAll(id)) as Promise<Estado[]>
}

/** Un estado sin sus datos: lo que hace falta para enseñarlo en la lista de ranuras */
export type ResumenEstado = Omit<Estado, 'datos'> & {
  /** Lo que ocupa (v0.95.3) */
  bytes: number
}

/**
 * Los estados de un juego sin sus datos (v0.43.2), uno a uno. La lista de ranuras guardaba los estados
 * enteros mientras durase el juego: hasta 11 de 16 MB en Nintendo 64, cuando solo usa nombre, fecha y captura.
 */
export async function resumenEstados(id: string): Promise<ResumenEstado[]> {
  const bd = await abrir()
  const indice = bd.transaction('estados').objectStore('estados').index('id')
  return new Promise((resolver, rechazar) => {
    const lista: ResumenEstado[] = []
    const peticion = indice.openCursor(IDBKeyRange.only(id))
    peticion.onerror = () => rechazar(peticion.error)
    peticion.onsuccess = () => {
      const cursor = peticion.result
      if (!cursor) return resolver(lista)
      const e = cursor.value as Estado
      lista.push({ clave: e.clave, id: e.id, ranura: e.ranura, fecha: e.fecha, captura: e.captura, nombre: e.nombre, disco: e.disco, bytes: e.datos.byteLength })
      cursor.continue()
    }
  })
}

/** Cuántos estados tiene un juego, sin leerlos (v0.51.8): cada uno de PlayStation ocupa unos 4 MB */
export async function contarEstados(id: string): Promise<number> {
  const bd = await abrir()
  return (await esperar(bd.transaction('estados').objectStore('estados').index('id').count(IDBKeyRange.only(id)))) as number
}

/** Si hay un estado en esa ranura, sin leerlo (v0.43.2) */
export async function hayEstado(id: string, ranura: Ranura): Promise<boolean> {
  const bd = await abrir()
  return (await esperar(bd.transaction('estados').objectStore('estados').count(claveEstado(id, ranura)))) > 0
}

export function listarEstados(): Promise<Estado[]> {
  return todos<Estado>('estados')
}

/**
 * Las claves de todos los estados, sin leerlos (v0.60.0, copia de partidas): con muchos juegos, los
 * estados juntos ocupan cientos de megas y la copia los lee de uno en uno.
 */
export async function listarClavesEstados(): Promise<{ id: string; ranura: Ranura }[]> {
  const bd = await abrir()
  const claves = (await esperar(bd.transaction('estados').objectStore('estados').getAllKeys())) as string[]
  const lista: { id: string; ranura: Ranura }[] = []
  for (const c of claves) {
    const i = c.lastIndexOf(':')
    const ranura = c.slice(i + 1) as Ranura
    if (i > 0 && RANURAS.includes(ranura)) lista.push({ id: c.slice(0, i), ranura })
  }
  return lista
}

const COPIADOS = 'puchiemulator-estados-copiados'

/**
 * Los estados que ya van en alguna copia de partidas guardada en Archivos y no han cambiado desde entonces (v0.137.0): con
 * muchos no caben todos en un fichero, y los que faltan van primero en el siguiente
 */
export function estadosCopiados(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(COPIADOS) ?? '[]') as string[])
  } catch {
    return new Set()
  }
}

export function anotarCopiados(claves: string[]): void {
  try {
    localStorage.setItem(COPIADOS, JSON.stringify([...new Set([...estadosCopiados(), ...claves])]))
  } catch {
    // Sin apuntarlos, irán otra vez en la copia siguiente
  }
}

/** Para volver a guardar todos los estados: si se han borrado los ficheros de antes (v0.192.1) */
export function olvidarCopiados(): void {
  try {
    localStorage.removeItem(COPIADOS)
  } catch {
    // Nada apuntado
  }
}

function olvidarCopiado(clave: string): void {
  const s = estadosCopiados()
  if (!s.delete(clave)) return
  try {
    localStorage.setItem(COPIADOS, JSON.stringify([...s]))
  } catch {
    // Con el almacenamiento lleno: mejor ninguno que uno de más
    localStorage.removeItem(COPIADOS)
  }
}

/** Pone un estado tal cual, con su clave (v0.60.0, recuperar una copia estado a estado). */
export function ponerEstado(estado: Estado): Promise<void> {
  olvidarCopiado(estado.clave)
  return conSitio(() => poner('estados', estado))
}

export async function borrarEstado(id: string, ranura: Ranura): Promise<void> {
  const bd = await abrir()
  const tx = bd.transaction('estados', 'readwrite')
  tx.objectStore('estados').delete(claveEstado(id, ranura))
  await terminar(tx)
}

/**
 * Deja los estados como estaban (v0.30.0, «Deshacer» al recuperar una copia): vuelve a poner los que
 * había y borra los que no existían antes.
 */
export async function restaurarEstados(previos: Estado[], nuevos: (readonly [string, Ranura])[]): Promise<void> {
  const bd = await abrir()
  const tx = bd.transaction('estados', 'readwrite')
  for (const [id, ranura] of nuevos) tx.objectStore('estados').delete(claveEstado(id, ranura))
  for (const e of previos) tx.objectStore('estados').put(e)
  await terminar(tx)
}

/**
 * Lo que ocupan los estados y la partida de cada juego (v0.38.0, Ajustes, Almacenamiento). Recorre
 * los almacenes con un cursor, de uno en uno: los estados de N64 pesan 16 MB y no se cargan todos a
 * la vez.
 */
export async function ocupacionGuardada(): Promise<Map<string, { estados: number; bytesEstados: number; partida: number }>> {
  const bd = await abrir()
  const mapa = new Map<string, { estados: number; bytesEstados: number; partida: number }>()
  const de = (id: string) => {
    let o = mapa.get(id)
    if (!o) mapa.set(id, (o = { estados: 0, bytesEstados: 0, partida: 0 }))
    return o
  }
  const recorrer = (almacen: 'estados' | 'partidas', alVer: (v: Estado | Partida) => void) =>
    new Promise<void>((resolver, rechazar) => {
      const peticion = bd.transaction(almacen).objectStore(almacen).openCursor()
      peticion.onsuccess = () => {
        const c = peticion.result
        if (!c) return resolver()
        alVer(c.value)
        c.continue()
      }
      peticion.onerror = () => rechazar(peticion.error)
    })
  await recorrer('estados', (v) => {
    const e = v as Estado
    const o = de(e.id)
    o.estados++
    o.bytesEstados += e.datos.byteLength + (e.captura?.byteLength ?? 0)
  })
  await recorrer('partidas', (v) => {
    const p = v as Partida
    de(p.id).partida = p.datos.byteLength + (p.rtc?.byteLength ?? 0)
  })
  return mapa
}

/** Borra los estados de un juego (la partida no) y los devuelve, para «Deshacer» (v0.38.0). */
export async function borrarEstadosDe(id: string): Promise<number> {
  const tx = (await abrir()).transaction('estados', 'readwrite')
  let cuantos = 0
  // Solo las claves (v0.220.0): leídos enteros para «Deshacer» podían pasar de 400 MB, y Safari cerraba la app
  const claves = tx.objectStore('estados').index('id').getAllKeys(IDBKeyRange.only(id))
  claves.onsuccess = () => {
    cuantos = claves.result.length
    claves.result.forEach((k) => tx.objectStore('estados').delete(k))
  }
  await terminar(tx)
  return cuantos
}

/** Borra solo la partida de un juego, sin sus estados («Deshacer» al importar una, v0.38.0). */
export async function borrarSoloPartida(id: string): Promise<void> {
  const bd = await abrir()
  const tx = bd.transaction('partidas', 'readwrite')
  tx.objectStore('partidas').delete(id)
  await terminar(tx)
}

/** Borra la partida guardada y todos los estados de un juego. */
export async function borrarProgreso(id: string): Promise<void> {
  const bd = await abrir()
  const tx = bd.transaction(['partidas', 'estados'], 'readwrite')
  tx.objectStore('partidas').delete(id)
  // Solo las claves (v0.82.0): los estados de un juego pueden pasar de 100 MB
  const claves = tx.objectStore('estados').index('id').getAllKeys(IDBKeyRange.only(id))
  claves.onsuccess = () => claves.result.forEach((k) => tx.objectStore('estados').delete(k))
  await terminar(tx)
}

/* ---- Papelera de estados (v0.233.0): lo borrado y lo pisado, unos días ---- */

/** Lo que dura un estado en la papelera, lo que cabe en total y cuántos pisados se guardan de cada juego */
export const DIAS_PAPELERA = 7
export const TOPE_PAPELERA = 400e6
const PISADOS_POR_JUEGO = 3
/** Guardar encima de uno más nuevo que esto es seguir jugando: no se guarda el de antes */
const MS_PISADO = 10 * 60_000

export type Tirado = Estado & {
  /** El juego, la ranura, por qué está aquí, cuándo entró y lo que ocupa: con las claves basta para hacer limpieza sin leer los estados */
  clave: string
  motivo: 'borrado' | 'pisado'
  tirado: number
}
export type ResumenTirado = Omit<Tirado, 'datos'> & { bytes: number }

const enPapelera = (e: Estado, motivo: Tirado['motivo'], cuando: number): Tirado => ({ ...e, clave: `${e.id}:${e.ranura}:${motivo}:${cuando}:${e.datos.byteLength}:${e.fecha}`, motivo, tirado: cuando })

interface ClaveTirado {
  clave: string
  id: string
  motivo: string
  tirado: number
  bytes: number
  fecha: number
}
async function clavesPapelera(): Promise<ClaveTirado[]> {
  const bd = await abrir()
  return ((await esperar(bd.transaction('papelera').objectStore('papelera').getAllKeys())) as string[]).map((clave) => {
    const [id, , motivo, tirado, bytes, fecha] = clave.split(':')
    return { clave, id, motivo, tirado: Number(tirado), bytes: Number(bytes), fecha: Number(fecha) }
  })
}

/** Pasa a la papelera esos estados de un juego, o todos. Van en la misma operación: nunca se pierde uno por el camino. Devuelve sus claves allí */
export async function tirarEstados(id: string, ranuras?: readonly Ranura[], ahora = Date.now()): Promise<string[]> {
  const bd = await abrir()
  const tx = bd.transaction(['estados', 'papelera'], 'readwrite')
  const puestas: string[] = []
  // De uno en uno: juntos pueden pasar de 400 MB
  const p = tx.objectStore('estados').index('id').openCursor(IDBKeyRange.only(id))
  p.onsuccess = () => {
    const c = p.result
    if (!c) return
    const e = c.value as Estado
    if (!ranuras || ranuras.includes(e.ranura)) {
      const t = enPapelera(e, 'borrado', ahora)
      puestas.push(t.clave)
      tx.objectStore('papelera').put(t)
      c.delete()
    }
    c.continue()
  }
  await terminar(tx)
  // Ya están allí: que no se pueda hacer limpieza no es que no se hayan borrado
  await limpiarPapelera(ahora).catch(() => 0)
  return puestas
}

/** Lo que hay de un juego, lo último primero, sin los datos */
export async function listarPapelera(id: string): Promise<ResumenTirado[]> {
  const bd = await abrir()
  const lista: ResumenTirado[] = []
  return new Promise((resolver, rechazar) => {
    const p = bd.transaction('papelera').objectStore('papelera').openCursor(IDBKeyRange.bound(`${id}:`, `${id};`, false, true))
    p.onerror = () => rechazar(p.error)
    p.onsuccess = () => {
      const c = p.result
      if (!c) return resolver(lista.sort((a, b) => b.tirado - a.tirado || a.ranura.localeCompare(b.ranura)))
      const { datos, ...resto } = c.value as Tirado
      lista.push({ ...resto, bytes: datos.byteLength })
      c.continue()
    }
  })
}

export const contarPapelera = async (id: string): Promise<number> => (await clavesPapelera()).filter((c) => c.id === id).length
export const pesoPapelera = async (): Promise<number> => (await clavesPapelera()).reduce((n, c) => n + c.bytes, 0)

/**
 * Devuelve uno a su ranura o, si está ocupada, a una libre, con un nombre que dice de dónde viene. Null si no queda sitio; undefined si ya
 * no está en la papelera.
 */
export async function recuperarEstado(clave: string): Promise<Ranura | null | undefined> {
  // Mirar qué ranura está libre y ponerlo, en la misma operación: dos a la vez iban a la misma y uno se perdía
  const tx = (await abrir()).transaction(['estados', 'papelera'], 'readwrite')
  let puesto: Ranura | null | undefined
  const p = tx.objectStore('papelera').get(clave)
  p.onsuccess = () => {
    const t = p.result as Tirado | undefined
    if (!t) return
    const hay = tx.objectStore('estados').index('id').getAllKeys(IDBKeyRange.only(t.id))
    hay.onsuccess = () => {
      const ocupadas = new Set(hay.result.map(String))
      const libre = (r: Ranura) => !ocupadas.has(claveEstado(t.id, r))
      const suya = t.ranura !== 'auto' && libre(t.ranura)
      const ranura = suya ? t.ranura : RANURAS_USUARIO.find(libre)
      puesto = ranura ?? null
      if (!ranura) return
      const { motivo: _m, tirado: _t, ...e } = t
      const nombre = e.nombre ?? (suya ? undefined : e.ranura === 'auto' ? 'Donde lo dejaste' : e.ranura === 'rapida' ? 'Guardado rápido de antes' : `Ranura ${e.ranura} de antes`)
      const nueva = claveEstado(e.id, ranura)
      olvidarCopiado(nueva)
      tx.objectStore('estados').put({ ...e, clave: nueva, ranura, nombre } satisfies Estado)
      tx.objectStore('papelera').delete(clave)
    }
  }
  await terminar(tx)
  return puesto
}

/** La de un juego o, sin él, entera */
export async function vaciarPapelera(id?: string): Promise<void> {
  const bd = await abrir()
  const tx = bd.transaction('papelera', 'readwrite')
  if (id) tx.objectStore('papelera').delete(IDBKeyRange.bound(`${id}:`, `${id};`, false, true))
  else tx.objectStore('papelera').clear()
  await terminar(tx)
}

/** Quita lo que lleva más días de la cuenta, los pisados que sobran de cada juego y, si no cabe, lo más antiguo: de los borrados a la vez, los guardados antes */
export async function limpiarPapelera(ahora = Date.now()): Promise<number> {
  const sobran: string[] = []
  const pisados = new Map<string, number>()
  let total = 0
  for (const c of (await clavesPapelera()).sort((a, b) => b.tirado - a.tirado || b.fecha - a.fecha)) {
    const n = c.motivo === 'pisado' ? (pisados.get(c.id) ?? 0) + 1 : 0
    if (n) pisados.set(c.id, n)
    // Lo que no entra por tamaño no quita sitio a uno más pequeño de después
    if (ahora - c.tirado > DIAS_PAPELERA * 86_400_000 || n > PISADOS_POR_JUEGO || total + c.bytes > TOPE_PAPELERA) sobran.push(c.clave)
    else total += c.bytes
  }
  if (!sobran.length) return 0
  const bd = await abrir()
  const tx = bd.transaction('papelera', 'readwrite')
  for (const k of sobran) tx.objectStore('papelera').delete(k)
  await terminar(tx)
  return sobran.length
}

/** Sustituye o añade partidas y estados en una sola transacción (importar una copia). */
export async function importarProgreso(partidas: Partida[], estados: Estado[], sinEstados: { id: string; ranura: Ranura }[] = []): Promise<void> {
  const bd = await abrir()
  const tx = bd.transaction(['partidas', 'estados'], 'readwrite')
  for (const p of partidas) tx.objectStore('partidas').put(p)
  for (const e of estados) tx.objectStore('estados').put(e)
  // Lo que se quita va en la misma operación: o todo o nada (v0.164.0)
  for (const e of sinEstados) tx.objectStore('estados').delete(claveEstado(e.id, e.ranura))
  await terminar(tx)
}

export function leerNota(id: string): Promise<Nota | undefined> {
  return leer<Nota>('notas', id)
}

export function listarNotas(): Promise<Nota[]> {
  return todos<Nota>('notas')
}

/** Guarda la nota; si queda vacía, la borra. */
export async function guardarNota(id: string, texto: string): Promise<void> {
  if (!texto.trim()) {
    const bd = await abrir()
    const tx = bd.transaction('notas', 'readwrite')
    tx.objectStore('notas').delete(id)
    await terminar(tx)
    return apuntarBorrado('nota', [id])
  }
  return poner('notas', { id, texto, fecha: Date.now() } satisfies Nota)
}

/** Recupera las notas de una copia: sustituyen a las de esos juegos. */
export async function importarNotas(notas: Nota[]): Promise<void> {
  const bd = await abrir()
  const tx = bd.transaction('notas', 'readwrite')
  for (const n of notas) tx.objectStore('notas').put(n)
  await terminar(tx)
}

/**
 * Recupera favorito y estado de una copia en los juegos que están en la biblioteca. El diario va con el estado (v0.153.0):
 * un juego que queda terminado o abandonado y no está en él entra, y uno que deja de estarlo sale. Lo terminado después de
 * `creada`, cuando se hizo la copia, se queda como está.
 */
export async function aplicarFichas(fichas: FichaJuego[], creada = Infinity): Promise<number> {
  let n = 0
  for (const f of fichas) {
    const r = await modificarConDiario(f.id, (j, e) => {
      if (!j) return {}
      if (e && e.fecha > creada && e.estado === j.estado) return { juego: { ...j, favorito: f.favorito, fichaCambiada: f.fichaCambiada } }
      const juego: Juego = { ...j, favorito: f.favorito, estado: f.estado, terminado: f.terminado, fichaCambiada: f.fichaCambiada }
      if (f.estado !== 'terminado' && f.estado !== 'abandonado') return { juego, entrada: e ? null : undefined }
      if (e?.estado === f.estado) return { juego }
      return { juego, entrada: entradaDiario(j, f.estado, f.terminado ?? e?.fecha ?? j.ultimaVez ?? Date.now(), e?.nota) }
    }, false)
    if (r.juego) n++
  }
  return n
}

/* ---- Nota de la crítica y horas (v0.191.0) ---- */

export function listarCritica(): Promise<DatosCritica[]> {
  return todos<DatosCritica>('critica')
}

export function leerCritica(id: string): Promise<DatosCritica | undefined> {
  return leer<DatosCritica>('critica', id)
}

/** Pone unos y quita otros en la misma operación */
export async function ponerCritica(datos: DatosCritica[], quitar: string[] = []): Promise<void> {
  const bd = await abrir()
  const tx = bd.transaction('critica', 'readwrite')
  for (const id of quitar) tx.objectStore('critica').delete(id)
  for (const d of datos) tx.objectStore('critica').put(d)
  await terminar(tx)
}

/* ---- Juegos de fuera de la app (v0.192.0) ---- */

export function listarFuera(): Promise<JuegoFuera[]> {
  return todos<JuegoFuera>('fuera')
}

/** Pone unos y quita otros en la misma operación */
export async function ponerFuera(juegos: JuegoFuera[], quitar: string[] = []): Promise<void> {
  const bd = await abrir()
  const tx = bd.transaction('fuera', 'readwrite')
  for (const id of quitar) tx.objectStore('fuera').delete(id)
  for (const j of juegos) tx.objectStore('fuera').put(j)
  await terminar(tx)
  apuntarBorrado('fuera', quitar)
}

/* ---- Plan de juegos de cada año (v0.207.0) ---- */

export function listarPlan(): Promise<JuegoPlan[]> {
  return todos<JuegoPlan>('plan')
}

/** Pone unos y quita otros en la misma operación */
export async function ponerPlan(juegos: JuegoPlan[], quitar: string[] = []): Promise<void> {
  const bd = await abrir()
  const tx = bd.transaction('plan', 'readwrite')
  for (const clave of quitar) tx.objectStore('plan').delete(clave)
  for (const j of juegos) tx.objectStore('plan').put(j)
  await terminar(tx)
  apuntarBorrado('plan', quitar)
}

/* ---- Listas del usuario (v0.229.0) ---- */

export function listarListas(): Promise<ListaJuegos[]> {
  return todos<ListaJuegos>('listas')
}

export async function ponerListas(listas: ListaJuegos[], quitar: string[] = []): Promise<void> {
  const bd = await abrir()
  const tx = bd.transaction('listas', 'readwrite')
  for (const id of quitar) tx.objectStore('listas').delete(id)
  for (const l of listas) tx.objectStore('listas').put(l)
  await terminar(tx)
}

/* ---- Diario de juegos terminados y abandonados (v0.153.0) ---- */

export function listarDiario(): Promise<EntradaDiario[]> {
  return todos<EntradaDiario>('diario')
}

export function leerDiario(id: string): Promise<EntradaDiario | undefined> {
  return leer<EntradaDiario>('diario', id)
}

/** Pone las entradas de una copia (o las de antes, al deshacer): sustituyen a las de esos juegos. */
export async function importarDiario(entradas: EntradaDiario[]): Promise<void> {
  if (!entradas.length) return
  const bd = await abrir()
  const tx = bd.transaction('diario', 'readwrite')
  for (const e of entradas) tx.objectStore('diario').put(e)
  await terminar(tx)
}

export async function borrarDiario(id: string): Promise<void> {
  const bd = await abrir()
  const tx = bd.transaction('diario', 'readwrite')
  tx.objectStore('diario').delete(id)
  await terminar(tx)
}

/**
 * Cambia la ficha de un juego y su entrada del diario en una sola transacción: el estado del juego y el diario no pueden
 * quedar cada uno por su lado. `cambio` recibe la ficha (undefined si el juego no está en la biblioteca) y la entrada, y
 * dice cómo quedan: sin `juego`, la ficha no se toca; `entrada` a null la quita y sin ella se queda como está. Devuelve
 * cómo ha quedado todo.
 */
export async function modificarConDiario(
  id: string,
  cambio: (j: Juego | undefined, e: EntradaDiario | undefined) => { juego?: Juego; entrada?: EntradaDiario | null },
  /** false, al recuperar una copia o deshacer: se quedan las fechas de cambio que traen */
  sella = true,
): Promise<{ juego?: Juego; entrada?: EntradaDiario }> {
  const bd = await abrir()
  const tx = bd.transaction(['juegos', 'diario'], 'readwrite')
  const juegos = tx.objectStore('juegos')
  const diario = tx.objectStore('diario')
  const final: { juego?: Juego; entrada?: EntradaDiario } = {}
  const pj = juegos.get(id)
  pj.onsuccess = () => {
    const pe = diario.get(id)
    pe.onsuccess = () => {
      const j = pj.result as Juego | undefined
      const e = pe.result as EntradaDiario | undefined
      const r = cambio(j, e)
      if (sella && r.juego && j) r.juego = sellar(j, r.juego)
      if (sella && r.entrada && (!e || (['nombre', 'estado', 'fecha', 'nota'] as const).some((k) => r.entrada![k] !== e[k]))) r.entrada = { ...r.entrada, cambiado: Date.now() }
      if (r.juego && j) juegos.put(r.juego)
      final.juego = j ? (r.juego ?? j) : undefined
      if (r.entrada === null) diario.delete(id)
      else if (r.entrada) diario.put(r.entrada)
      final.entrada = r.entrada === null ? undefined : (r.entrada ?? e)
    }
  }
  await terminar(tx)
  return final
}

/** Pide al navegador que no borre los datos si falta espacio. */
export async function pedirPersistencia(): Promise<boolean> {
  try {
    if (await navigator.storage?.persisted?.()) return true
    return (await navigator.storage?.persist?.()) ?? false
  } catch {
    return false
  }
}

export async function espacioUsado(): Promise<{ usado: number; cuota: number } | null> {
  try {
    const e = await navigator.storage?.estimate?.()
    if (!e) return null
    return { usado: e.usage ?? 0, cuota: e.quota ?? 0 }
  } catch {
    return null
  }
}

export function leerTrucos(id: string): Promise<TrucosJuego | undefined> {
  return leer<TrucosJuego>('trucos', id)
}

export function listarTrucos(): Promise<TrucosJuego[]> {
  return todos<TrucosJuego>('trucos')
}

export async function borrarTrucos(id: string): Promise<void> {
  const bd = await abrir()
  const tx = bd.transaction('trucos', 'readwrite')
  tx.objectStore('trucos').delete(id)
  await terminar(tx)
}

export function guardarTrucos(t: TrucosJuego): Promise<void> {
  return poner('trucos', t)
}

/* ---- Liberar espacio (v0.82.0) ---- */

/** Lo que pesa un valor guardado, más o menos: sus búferes y sus textos */
export function pesoDe(v: unknown): number {
  if (v instanceof ArrayBuffer) return v.byteLength
  if (ArrayBuffer.isView(v)) return v.byteLength
  if (typeof v === 'string') return v.length * 2
  if (Array.isArray(v)) return v.reduce((s: number, x) => s + pesoDe(x), 0)
  if (v && typeof v === 'object') return Object.entries(v).reduce((s, [k, x]) => s + k.length + pesoDe(x), 0)
  return 8
}

/** Lo que pesa lo guardado que no son partidas ni estados (esos, en `ocupacionGuardada`) */
export async function pesoDelResto(): Promise<number> {
  const bd = await abrir()
  let total = 0
  for (const almacen of ['juegos', 'roms', 'caratulas', 'sesiones', 'notas', 'trucos', 'diario', 'critica', 'fuera', 'plan', 'listas']) {
    await new Promise<void>((resolver, rechazar) => {
      const p = bd.transaction(almacen).objectStore(almacen).openCursor()
      p.onerror = () => rechazar(p.error)
      p.onsuccess = () => {
        const c = p.result
        if (!c) return resolver()
        total += pesoDe(c.value)
        c.continue()
      }
    })
  }
  return total
}

function mismosBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  let i = 0
  if (a.byteOffset % 4 === 0 && b.byteOffset % 4 === 0) {
    const n = a.length >> 2
    const [x, y] = [new Uint32Array(a.buffer, a.byteOffset, n), new Uint32Array(b.buffer, b.byteOffset, n)]
    for (let k = 0; k < n; k++) if (x[k] !== y[k]) return false
    i = n * 4
  }
  for (; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

function mismoValor(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  const bytes = (x: object) => (x instanceof ArrayBuffer ? new Uint8Array(x) : ArrayBuffer.isView(x) ? new Uint8Array(x.buffer, x.byteOffset, x.byteLength) : null)
  const [x, y] = [bytes(a), bytes(b)]
  if (x || y) return !!x && !!y && mismosBytes(x, y)
  const claves = Object.keys(a)
  return claves.length === Object.keys(b).length && claves.every((k) => k in b && mismoValor((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
}

export class OtraVentana extends Error {}

/**
 * Pasa todo a una base de datos nueva y borra la vieja (v0.82.0): Safari guarda IndexedDB en un fichero que
 * nunca encoge, y lo borrado (estados, ROMs que ya son ficheros) seguía ocupando en el iPhone. Dato a dato,
 * releyendo cada uno, y la vieja solo se borra con todo comprobado. Si algo falla, todo sigue como estaba.
 */
export async function liberarEspacio(alProgreso?: (hechos: number, total: number) => void): Promise<void> {
  if (liberando) throw new Error('Ya se está liberando espacio')
  if (typeof navigator === 'undefined' || !navigator.locks || typeof indexedDB.databases !== 'function') throw new Error('Este navegador no lo permite')
  const vieja = await abrir()
  const hacer = async () => {
    const origen = vieja.name as NombreBase
    const destino = NOMBRES[origen === NOMBRES[0] ? 1 : 0]
    // Lo que ya tenía la base de datos abierta empieza antes de cerrarla; lo demás espera en `abrir`
    await new Promise((r) => setTimeout(r, 0))
    vieja.close()
    abierta = null
    await soltarPermiso?.()
    await navigator.locks.request(PERMISO, { ifAvailable: true }, async (permiso) => {
      if (!permiso) throw new OtraVentana('La app está abierta en otra ventana')
      await borrarBase(destino)
      const de = await abrirBase(origen)
      const a = await abrirBase(destino, true)
      let completa = false
      try {
        const almacenes = Array.from(de.objectStoreNames)
        const claves: [string, IDBValidKey][] = []
        for (const n of almacenes) for (const k of await esperar(de.transaction(n).objectStore(n).getAllKeys())) if (k !== CLAVE_MARCA) claves.push([n, k])
        for (const [i, [n, k]] of claves.entries()) {
          alProgreso?.(i, claves.length)
          const valor = await esperar(de.transaction(n).objectStore(n).get(k))
          const tx = a.transaction(n, 'readwrite')
          if (tx.objectStore(n).keyPath === null) tx.objectStore(n).put(valor, k)
          else tx.objectStore(n).put(valor)
          await terminar(tx)
          if (!mismoValor(valor, await esperar(a.transaction(n).objectStore(n).get(k)))) throw new Error('Un dato no ha salido igual')
        }
        let copiados = -1 // la marca
        for (const n of almacenes) copiados += await esperar(a.transaction(n).objectStore(n).count())
        if (copiados !== claves.length) throw new Error('Faltan datos en la copia')
        const n = Math.max(0, await ordenDe(de)) + 1
        // Estricta: hasta que todo está en el disco del iPhone no se da por hecha (después se borra la vieja)
        const tx = a.transaction('roms', 'readwrite', { durability: 'strict' })
        tx.objectStore('roms').put({ completa: true, n } satisfies Marca, CLAVE_MARCA)
        await terminar(tx)
        completa = true
        apuntarBase(destino)
        alProgreso?.(claves.length, claves.length)
      } finally {
        de.close()
        a.close()
        await borrarBase(completa ? origen : destino)
      }
    })
  }
  const tarea = hacer()
  liberando = tarea.catch(() => undefined)
  try {
    await tarea
  } finally {
    liberando = null
  }
}
