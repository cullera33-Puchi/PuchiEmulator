/**
 * Un juego de PS Vita del usuario (v0.93.0), para prepararlo antes de que la consola esté en la app: decir si la
 * copia está descifrada y sacar de ella lo que hace falta para ajustar el emulador al juego (los programas, la lista
 * de ficheros, los índices y, después, los trozos que se pidan). Nada sale del aparato salvo los .zip que guarda el
 * usuario. Un juego de Vita es una carpeta de ficheros: llega en un .zip o un .vpk, o como carpeta en un ordenador.
 */
import { Zip, ZipDeflate, ZipPassThrough } from 'fflate'
import { leerSfo } from './discoPsp'
import { esPaqueteVita, indiceDePaquete } from './paqueteVita'
import { indiceZip, leerBlob, type EntradaZip } from './zipFichero'

/** Un trozo de un fichero, en bytes */
export interface Rango {
  desde: number
  largo: number
}

export interface FicheroVita {
  ruta: string
  tam: number
  /** Los trozos pedidos, de menor a mayor posición; se entregan según se leen */
  leer(rangos: readonly Rango[], alLeer: (datos: Uint8Array, r: Rango) => void | Promise<void>): Promise<void>
}

export type EstadoPrograma = 'descifrado' | 'cifrado' | 'otro'

export interface JuegoVita {
  titulo: string
  serie: string
  version: string
  ficheros: FicheroVita[]
  programas: { ruta: string; tam: number; estado: EstadoPrograma }[]
  /** Los datos del juego (no solo el programa) se pueden leer */
  datosLegibles: boolean
  tam: number
}

export class ErrorJuegoVita extends Error {}

/** Lo más grande que se junta en memoria de una vez */
export const TROZO = 4_000_000
/** Al pasar de aquí se cierra la parte: con un trozo más sin comprimir no llega a los 24 MB que admite el chat */
export const CIERRE_PARTE = 19_500_000
const MAX_INDICE = 16_000_000
/** Los ficheros pequeños que se mandan enteros, en total */
const MAX_SUELTOS = 8_000_000
const MAX_PETICION = 400_000_000

const texto = (b: Uint8Array, desde: number, n: number) => String.fromCharCode(...b.subarray(desde, desde + n))
const vista = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength)
const grande = (v: DataView, i: number, le = true) => v.getUint32(le ? i : i + 4, le) + v.getUint32(le ? i + 4 : i, le) * 2 ** 32
const esPrograma = (ruta: string) => /(^|\/)eboot\.bin$|\.(suprx|skprx|self|prx|velf)$/i.test(ruta)

/** Si un ejecutable de Vita se puede leer: su cabecera dice, trozo a trozo, si va cifrado (1) o no (2) */
export function estadoDePrograma(b: Uint8Array): EstadoPrograma {
  if (b.length < 4) return 'otro'
  if (texto(b, 0, 4) === '\x7fELF') return 'descifrado'
  if (texto(b, 0, 4) !== 'SCE\0' || b.length < 0x60) return 'otro'
  const v = vista(b)
  const trozos = grande(v, 0x58)
  if (trozos + 32 > b.length) return 'otro'
  return grande(v, trozos + 24) === 2 ? 'descifrado' : 'cifrado'
}

const deBlob = (ruta: string, f: Blob): FicheroVita => ({
  ruta,
  tam: f.size,
  async leer(rangos, alLeer) {
    for (const r of rangos) await alLeer(new Uint8Array(await f.slice(r.desde, r.desde + r.largo).arrayBuffer()), r)
  },
})

/** Un fichero comprimido no se puede leer por el medio: se descomprime de principio a fin y se queda lo pedido */
async function leerSaltando(origen: Blob, rangos: readonly Rango[], alLeer: (datos: Uint8Array, r: Rango) => void | Promise<void>): Promise<void> {
  const lector = origen.stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
  let pos = 0
  let bloque: Uint8Array = new Uint8Array(0)
  try {
    for (const r of rangos) {
      const junto = new Uint8Array(r.largo)
      let hechos = 0
      while (hechos < r.largo) {
        const falta = r.desde + hechos
        if (falta < pos) throw new ErrorJuegoVita('Trozos desordenados')
        if (falta >= pos + bloque.length) {
          pos += bloque.length
          const { done, value } = await lector.read()
          if (done) break
          bloque = value as Uint8Array
          continue
        }
        const parte = bloque.subarray(falta - pos, falta - pos + r.largo - hechos)
        junto.set(parte, hechos)
        hechos += parte.length
      }
      await alLeer(junto.subarray(0, hechos), r)
    }
  } finally {
    await lector.cancel().catch(() => undefined)
  }
}

const deZip = (zip: Blob, e: EntradaZip): FicheroVita => ({
  ruta: e.nombre,
  tam: e.tam,
  async leer(rangos, alLeer) {
    const cab = vista(await leerBlob(zip)(e.desde, e.desde + 30))
    if (cab.byteLength < 30 || cab.getUint32(0, true) !== 0x04034b50) throw new ErrorJuegoVita('El .zip está dañado')
    const inicio = e.desde + 30 + cab.getUint16(26, true) + cab.getUint16(28, true)
    const datos = zip.slice(inicio, inicio + e.comprimido)
    if (e.metodo === 0) return deBlob(e.nombre, datos).leer(rangos, alLeer)
    if (e.metodo !== 8) throw new ErrorJuegoVita(`El .zip usa una compresión que no se puede leer (${e.metodo}). Vuelve a comprimirlo como .zip normal.`)
    return leerSaltando(datos, rangos, alLeer)
  },
})

/** El principio de un fichero */
export async function cabeza(f: FicheroVita, n: number): Promise<Uint8Array> {
  let b = new Uint8Array(0)
  const largo = Math.min(n, f.tam)
  if (largo) await f.leer([{ desde: 0, largo }], (d) => void (b = new Uint8Array(d)))
  return b
}

export const rutaDe = (f: File) => (f.webkitRelativePath || f.name).replaceAll('\\', '/')

/**
 * Junta lo elegido (uno o varios .zip o .vpk, una carpeta o ficheros sueltos) y mira de qué juego es. `rutas`: la de
 * cada fichero de una carpeta, que se pierde al mandarlo a otro hilo
 */
export async function abrirJuegoVita(elegidos: readonly File[], rutas?: readonly string[]): Promise<JuegoVita> {
  let todos: FicheroVita[] = []
  for (const [k, f] of elegidos.entries()) {
    const inicio = texto(new Uint8Array(await f.slice(0, 4).arrayBuffer()), 0, 4)
    if (inicio === '\x7fPKG')
      throw new ErrorJuegoVita('Es un .pkg de la tienda, que va cifrado entero. Instálalo antes en tu PS Vita o en Vita3K en el ordenador y usa la carpeta del juego ya instalado.')
    if (inicio.startsWith('PK')) {
      const indice = await indiceZip(leerBlob(f), f.size)
      if (!indice) throw new ErrorJuegoVita(`«${f.name}» está dañado o incompleto.`)
      todos.push(...indice.map((e) => deZip(f, e)))
    } else if (await esPaqueteVita(f)) {
      // El fichero que guarda la app (v0.136.0): los del juego, uno detrás de otro
      for (const e of await indiceDePaquete(f)) todos.push(deBlob(e.ruta, f.slice(e.desde, e.desde + e.tam)))
    } else todos.push(deBlob(rutas?.[k] ?? rutaDe(f), f))
  }
  todos = todos.filter((f) => !/(^|\/)(__MACOSX\/|\.DS_Store$|\._)/.test(f.ruta))

  // La carpeta del juego es la que tiene sce_sys/param.sfo; con varias (parches, extras), la del juego
  let sfo: Record<string, string | number> = {}
  let raiz: string | null = null
  for (const f of todos.filter((x) => /(^|\/)sce_sys\/param\.sfo$/i.test(x.ruta))) {
    const s = leerSfo(await cabeza(f, 65536))
    if (raiz === null || String(s.CATEGORY ?? '').startsWith('gd')) {
      sfo = s
      raiz = f.ruta.slice(0, -'sce_sys/param.sfo'.length)
      if (String(s.CATEGORY ?? '').startsWith('gd')) break
    }
  }
  if (raiz === null) throw new ErrorJuegoVita('No encuentro el juego: falta «sce_sys/param.sfo». Elige el .zip o el .vpk entero, o la carpeta del juego.')

  const porRuta = new Map<string, FicheroVita>()
  const fuera: FicheroVita[] = []
  for (const f of todos) {
    if (f.ruta.startsWith(raiz)) porRuta.set(f.ruta.slice(raiz.length), { ...f, ruta: f.ruta.slice(raiz.length) })
    else fuera.push(f)
  }
  // Los programas ya descifrados pueden venir en otra carpeta (la que deja Vita3K): sustituyen a los del juego
  for (const f of fuera) {
    if (!esPrograma(f.ruta)) continue
    const igual = [...porRuta.keys()].filter((r) => esPrograma(r) && f.ruta.endsWith(`/${r}`)).sort((a, b) => b.length - a.length)[0]
    if (igual && estadoDePrograma(await cabeza(f, 4096)) === 'descifrado') porRuta.set(igual, { ...f, ruta: igual })
  }
  const ficheros = [...porRuta.values()].sort((a, b) => (a.ruta < b.ruta ? -1 : 1))
  const programas: JuegoVita['programas'] = []
  // Los de «sce_sys» (el aviso legal, `about/right.suprx`) van siempre cifrados y no hacen falta para jugar
  for (const f of ficheros.filter((x) => esPrograma(x.ruta) && !/^sce_sys\//i.test(x.ruta))) programas.push({ ruta: f.ruta, tam: f.tam, estado: estadoDePrograma(await cabeza(f, 4096)) })
  if (!programas.some((p) => p.ruta.toLowerCase() === 'eboot.bin')) throw new ErrorJuegoVita('A esta copia le falta «eboot.bin», el programa del juego.')

  // En una copia sacada tal cual de la consola van cifrados también los datos: ni el programa ni los .cpk se reconocen
  const cpk = ficheros.filter((f) => /\.cpk$/i.test(f.ruta) && f.tam > 16)
  let datosLegibles = programas.find((p) => p.ruta.toLowerCase() === 'eboot.bin')?.estado !== 'otro'
  if (datosLegibles && cpk.length) datosLegibles = texto(await cabeza(cpk[0], 16), 0, 4) === 'CPK '
  return {
    titulo: String(sfo.TITLE ?? sfo.STITLE ?? '').replace(/\s+/g, ' ').trim(),
    serie: String(sfo.TITLE_ID ?? '').trim(),
    version: String(sfo.APP_VER ?? '').trim(),
    ficheros,
    programas,
    datosLegibles,
    tam: ficheros.reduce((n, f) => n + f.tam, 0),
  }
}

/** Los programas que faltan por descifrar (sin contar los que no hacen falta para arrancar) */
/**
 * Si lo elegido es un juego de PS Vita (v0.94.0): un .zip o .vpk con su programa y su ficha (`eboot.bin` y
 * `sce_sys/param.sfo` en la misma carpeta), sin descomprimir nada
 */
export async function esJuegoVita(f: File): Promise<boolean> {
  if (/\.vita$/i.test(f.name)) return esPaqueteVita(f)
  if (!/\.(zip|vpk)$/i.test(f.name) || texto(new Uint8Array(await f.slice(0, 2).arrayBuffer()), 0, 2) !== 'PK') return false
  const indice = await indiceZip(leerBlob(f), f.size)
  const raices = new Set((indice ?? []).map((e) => e.nombre.toLowerCase()).filter((n) => /(^|\/)eboot\.bin$/.test(n)).map((n) => n.slice(0, -'eboot.bin'.length)))
  return !!indice?.some((e) => /(^|\/)sce_sys\/param\.sfo$/i.test(e.nombre) && raices.has(e.nombre.toLowerCase().slice(0, -'sce_sys/param.sfo'.length)))
}

/** Por qué no se puede jugar a esta copia, o '' si está lista */
export function motivoNoListo(j: JuegoVita): string {
  if (!j.datosLegibles) return 'los datos del juego están cifrados, como salen de la consola. En Ajustes, «Juego de PS Vita» explica cómo prepararlo'
  if (programasCifrados(j).length) return 'el programa del juego está cifrado. En Ajustes, «Juego de PS Vita» explica cómo prepararlo'
  return ''
}

export const programasCifrados = (j: JuegoVita) => j.programas.filter((p) => p.estado === 'cifrado')
export const juegoListo = (j: JuegoVita) => j.datosLegibles && programasCifrados(j).length === 0

/** Dónde están los índices de un .cpk (una tabla de CRI, en big endian): con ellos se sabe qué hay dentro */
export function indicesCpk(b: Uint8Array): Rango[] {
  if (b.length < 0x40 || texto(b, 0, 4) !== 'CPK ' || texto(b, 16, 4) !== '@UTF') return []
  const t = b.subarray(16)
  const v = vista(t)
  const filas = v.getUint16(10) + 8
  const nombres = v.getUint32(12) + 8
  const columnas = v.getUint16(24)
  const ANCHO = [1, 1, 2, 2, 4, 4, 8, 8, 4, 8, 4, 8]
  const valores: Record<string, number> = {}
  let i = 32
  let fila = filas
  try {
    for (let c = 0; c < columnas; c++) {
      const marca = v.getUint8(i++)
      const tipo = marca & 15
      let nombre = ''
      if (marca & 0x10) {
        let n = nombres + v.getUint32(i)
        i += 4
        while (n < t.length && t[n]) nombre += String.fromCharCode(t[n++])
      }
      const leer = (p: number) => (tipo === 6 || tipo === 7 ? grande(v, p, false) : ANCHO[tipo] === 4 ? v.getUint32(p) : ANCHO[tipo] === 2 ? v.getUint16(p) : v.getUint8(p))
      if (marca & 0x20) {
        valores[nombre] = leer(i)
        i += ANCHO[tipo] ?? 4
      }
      if (marca & 0x40) {
        valores[nombre] = leer(fila)
        fila += ANCHO[tipo] ?? 4
      }
    }
  } catch {
    return []
  }
  // El tamaño no cuenta los 16 bytes de la cabecera de cada índice, que el juego lee con él
  return ['Toc', 'Itoc', 'Etoc', 'Gtoc']
    .map((n) => ({ desde: valores[`${n}Offset`] ?? 0, largo: valores[`${n}Size`] ? Math.min(valores[`${n}Size`] + 16, MAX_INDICE) : 0 }))
    .filter((r) => r.desde > 0 && r.largo > 0)
}

/** Lo que se pide de cada fichero; sin rangos, entero */
export interface Pedido {
  fichero: FicheroVita
  rangos: Rango[]
}

/**
 * Una petición pegada del chat: una línea por trozo, «trozo desde largo ruta» o «fichero ruta», con los números en
 * decimal o en hexadecimal (0x…). Las líneas vacías y las que empiezan por # no cuentan
 */
export function leerPeticion(peticion: string, j: Pick<JuegoVita, 'ficheros'>): Pedido[] {
  const pedidos = new Map<string, Pedido>()
  let total = 0
  for (const [n, linea] of peticion.split(/\r?\n/).entries()) {
    const l = linea.trim()
    if (!l || l.startsWith('#')) continue
    const m = /^(?:trozo\s+(0x[\da-f]+|\d+)\s+(0x[\da-f]+|\d+)|fichero)\s+(.+)$/i.exec(l)
    if (!m) throw new ErrorJuegoVita(`No entiendo la línea ${n + 1} de la petición.`)
    const fichero = j.ficheros.find((f) => f.ruta === m[3]) ?? j.ficheros.find((f) => f.ruta.toLowerCase() === m[3].toLowerCase())
    if (!fichero) throw new ErrorJuegoVita(`El juego no tiene «${m[3]}» (línea ${n + 1}).`)
    const desde = m[1] ? Number(m[1]) : 0
    const largo = Math.min(m[2] ? Number(m[2]) : fichero.tam, fichero.tam - desde)
    if (largo <= 0) continue
    const p = pedidos.get(fichero.ruta) ?? { fichero, rangos: [] }
    p.rangos.push({ desde, largo })
    pedidos.set(fichero.ruta, p)
    total += largo
  }
  if (!pedidos.size) throw new ErrorJuegoVita('La petición está vacía.')
  if (total > MAX_PETICION) throw new ErrorJuegoVita('La petición es demasiado grande para mandarla por el chat.')
  return [...pedidos.values()]
}

/** Los .zip que se van llenando: al acercarse al límite del chat se cierra uno y empieza otro */
class Partes {
  readonly hechas: Uint8Array[][] = []
  private zip: Zip | null = null
  private bytes = 0

  anadir(nombre: string, datos: Uint8Array): void {
    if (!this.zip) {
      const trozos: Uint8Array[] = []
      this.hechas.push(trozos)
      this.bytes = 0
      this.zip = new Zip((e, d) => {
        if (e) throw e
        trozos.push(d)
        this.bytes += d.length
      })
    }
    // Lo que ya va comprimido (sonido y vídeo) no gana nada
    const f = /\.(cpk|at9|usm|mp4|png|jpg)(@|$)/i.test(nombre) ? new ZipPassThrough(nombre) : new ZipDeflate(nombre, { level: 6 })
    this.zip.add(f)
    f.push(datos, true)
    if (this.bytes > CIERRE_PARTE) this.cerrar()
  }

  cerrar(): void {
    this.zip?.end()
    this.zip = null
  }
}

/** Un trozo que no es el fichero entero lleva su posición en el nombre: «data.cpk@0x1000» */
export const nombreTrozo = (ruta: string, desde: number, entero: boolean) => (entero ? ruta : `${ruta}@0x${desde.toString(16)}`)

/** Los trozos en orden y sin repetir nada: los que se tocan o se pisan, juntos */
export function unirRangos(rangos: readonly Rango[]): Rango[] {
  const unidos: Rango[] = []
  for (const r of [...rangos].sort((a, b) => a.desde - b.desde)) {
    const u = unidos[unidos.length - 1]
    if (u && r.desde <= u.desde + u.largo) u.largo = Math.max(u.largo, r.desde + r.largo - u.desde)
    else unidos.push({ ...r })
  }
  return unidos
}

async function meter(partes: Partes, p: Pedido, alAvanzar: (bytes: number) => void): Promise<void> {
  const rangos: Rango[] = []
  for (const r of unirRangos(p.rangos)) for (let d = 0; d < r.largo; d += TROZO) rangos.push({ desde: r.desde + d, largo: Math.min(TROZO, r.largo - d) })
  const entero = rangos.length === 1 && rangos[0].desde === 0 && rangos[0].largo === p.fichero.tam
  await p.fichero.leer(rangos, (datos, r) => {
    partes.anadir(nombreTrozo(p.fichero.ruta, r.desde, entero), datos)
    alAvanzar(datos.length)
  })
}

/** La lista de ficheros del juego, con su tamaño y sus primeros bytes, para saber de qué es cada uno */
async function listaDeFicheros(j: JuegoVita): Promise<string> {
  const lineas = [`# ${j.titulo} (${j.serie}) ${j.version}`, `# datos legibles: ${j.datosLegibles ? 'sí' : 'no'}`, ...j.programas.map((p) => `# ${p.ruta}: ${p.estado}`)]
  for (const [i, f] of j.ficheros.entries()) {
    const b = i < 3000 ? await cabeza(f, 16) : new Uint8Array(0)
    lineas.push(`${f.tam}\t${Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')}\t${f.ruta}`)
  }
  return lineas.join('\n') + '\n'
}

export type AvanceVita = (hechos: number, total: number) => void

const aFicheros = (partes: Partes, base: string): File[] =>
  partes.hechas.map((t, i, { length }) => new File(t as BlobPart[], `${base}${length > 1 ? `-parte-${i + 1}-de-${length}` : ''}.zip`, { type: 'application/zip' }))

/** Lo que hace falta para empezar: los programas, los datos de sce_sys, la lista y los índices de los .cpk */
export async function sacarDatosVita(j: JuegoVita, base: string, alAvanzar?: AvanceVita): Promise<File[]> {
  const pedidos: Pedido[] = []
  let sueltos = 0
  for (const f of j.ficheros) {
    const entero = { fichero: f, rangos: [{ desde: 0, largo: f.tam }] }
    if (!f.tam) continue
    if (esPrograma(f.ruta) || /^sce_sys\/param\.sfo$/i.test(f.ruta) || (f.tam <= 65536 && !/^sce_(sys|pfs)\//i.test(f.ruta) && (sueltos += f.tam) < MAX_SUELTOS)) pedidos.push(entero)
    else if (/\.cpk$/i.test(f.ruta)) {
      const principio = await cabeza(f, 65536)
      pedidos.push({ fichero: f, rangos: [{ desde: 0, largo: principio.length }, ...indicesCpk(principio).flatMap((r) => (r.desde < f.tam ? [{ desde: r.desde, largo: Math.min(r.largo, f.tam - r.desde) }] : []))] })
    }
  }
  const lista = new TextEncoder().encode(await listaDeFicheros(j))
  return sacar(pedidos, base, alAvanzar, lista)
}

/** Lo que pide una petición del chat */
export const sacarPeticion = (pedidos: Pedido[], base: string, alAvanzar?: AvanceVita): Promise<File[]> => sacar(pedidos, base, alAvanzar)

/** Los .zip con lo pedido y, si se da, la lista de ficheros delante; también para la 3DS (juego3ds.ts, v0.186.0) */
export async function sacar(pedidos: Pedido[], base: string, alAvanzar?: AvanceVita, lista?: Uint8Array): Promise<File[]> {
  const total = pedidos.reduce((n, p) => n + p.rangos.reduce((m, r) => m + r.largo, 0), 0)
  let hechos = 0
  const partes = new Partes()
  if (lista) partes.anadir('ficheros.txt', lista)
  for (const p of pedidos) await meter(partes, p, (n) => alAvanzar?.((hechos += n), total))
  partes.cerrar()
  return aFicheros(partes, base)
}
