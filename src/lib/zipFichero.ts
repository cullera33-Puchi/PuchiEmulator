/**
 * Lectura de un .zip grande sin cargarlo en la memoria (v0.90.0): el índice del final y cada fichero cuando hace
 * falta, por trozos del `Blob`. Lo usan los packs de texturas de PSP, que pueden ocupar gigas; con ZIP64, para los de
 * más de 4 GB o más de 65.535 ficheros.
 */

export interface EntradaZip {
  nombre: string
  /** 0: sin comprimir; 8: deflate */
  metodo: number
  comprimido: number
  tam: number
  /** Dónde está su cabecera en el fichero */
  desde: number
}

/** Un trozo del fichero, ya en memoria */
export type LeerTrozo = (desde: number, hasta: number) => Promise<Uint8Array>

const vista = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength)
const grande = (v: DataView, i: number) => v.getUint32(i, true) + v.getUint32(i + 4, true) * 2 ** 32

/** El índice de un .zip; null si no lo es o está dañado */
export async function indiceZip(leer: LeerTrozo, tam: number): Promise<EntradaZip[] | null> {
  if (tam < 22) return null
  // El final del índice lleva detrás un comentario de 64 KB como mucho
  const cola = await leer(Math.max(0, tam - 65_557), tam)
  const v = vista(cola)
  let fin = -1
  for (let i = cola.length - 22; i >= 0 && fin < 0; i--) if (v.getUint32(i, true) === 0x06054b50) fin = i
  if (fin < 0) return null
  let cuantas = v.getUint16(fin + 10, true)
  let largo = v.getUint32(fin + 12, true)
  let desde = v.getUint32(fin + 16, true)
  if (cuantas === 0xffff || largo === 0xffffffff || desde === 0xffffffff) {
    const aviso = fin - 20
    if (aviso < 0 || v.getUint32(aviso, true) !== 0x07064b50) return null
    const donde = grande(v, aviso + 8)
    if (donde + 56 > tam) return null
    const z = vista(await leer(donde, donde + 56))
    if (z.getUint32(0, true) !== 0x06064b50) return null
    cuantas = grande(z, 32)
    largo = grande(z, 40)
    desde = grande(z, 48)
  }
  if (desde + largo > tam) return null
  const b = await leer(desde, desde + largo)
  const w = vista(b)
  const letras = new TextDecoder()
  const entradas: EntradaZip[] = []
  for (let i = 0, n = 0; n < cuantas; n++) {
    if (i + 46 > b.length || w.getUint32(i, true) !== 0x02014b50) return null
    const [largoNombre, largoExtra, largoNota] = [w.getUint16(i + 28, true), w.getUint16(i + 30, true), w.getUint16(i + 32, true)]
    const e: EntradaZip = {
      nombre: letras.decode(b.subarray(i + 46, i + 46 + largoNombre)).replaceAll('\\', '/'),
      metodo: w.getUint16(i + 10, true),
      comprimido: w.getUint32(i + 20, true),
      tam: w.getUint32(i + 24, true),
      desde: w.getUint32(i + 42, true),
    }
    // ZIP64: lo que no cabe en 32 bits va en un dato aparte, en este orden
    for (let x = i + 46 + largoNombre, f = Math.min(x + largoExtra, b.length); x + 4 <= f; x += 4 + w.getUint16(x + 2, true)) {
      if (w.getUint16(x, true) !== 1) continue
      let p = x + 4
      const siguiente = () => ((p += 8), p <= f ? grande(w, p - 8) : 0)
      if (e.tam === 0xffffffff) e.tam = siguiente()
      if (e.comprimido === 0xffffffff) e.comprimido = siguiente()
      if (e.desde === 0xffffffff) e.desde = siguiente()
    }
    if (!e.nombre.endsWith('/')) entradas.push(e)
    i += 46 + largoNombre + largoExtra + largoNota
  }
  return entradas
}

/** El contenido de un fichero del .zip */
export async function leerDeZip(leer: LeerTrozo, e: EntradaZip): Promise<Uint8Array> {
  const cabecera = vista(await leer(e.desde, e.desde + 30))
  if (cabecera.getUint32(0, true) !== 0x04034b50) throw new Error('El .zip está dañado')
  const inicio = e.desde + 30 + cabecera.getUint16(26, true) + cabecera.getUint16(28, true)
  const datos = await leer(inicio, inicio + e.comprimido)
  if (datos.length !== e.comprimido) throw new Error('El .zip está cortado')
  if (e.metodo === 0) return datos
  if (e.metodo !== 8) throw new Error(`Compresión ${e.metodo} no admitida en el .zip`)
  const salida = new Blob([datos as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(salida).arrayBuffer())
}

/** Para leer de un `Blob` (un fichero elegido o uno de OPFS) */
export const leerBlob =
  (b: Blob): LeerTrozo =>
  async (desde, hasta) =>
    new Uint8Array(await b.slice(desde, hasta).arrayBuffer())

/**
 * Escribe un .zip sin comprimir fichero a fichero (v0.100.0), en un destino en el que se escribe por posición. Las
 * imágenes de un pack ya van comprimidas; con ZIP64 si pasa de 4 GB o de 65.535 ficheros.
 */
export class EscritorZip {
  private readonly escribir: (datos: Uint8Array, en: number) => void
  private readonly indice: Uint8Array[] = []
  private cuantos = 0
  /** Lo que ocupa hasta ahora */
  tam = 0

  constructor(escribir: (datos: Uint8Array, en: number) => void) {
    this.escribir = escribir
  }

  private anotar(...trozos: Uint8Array[]): void {
    for (const t of trozos) {
      this.escribir(t, this.tam)
      this.tam += t.length
    }
  }

  /** `crc`: el CRC-32 de los datos */
  anadir(nombre: string, datos: Uint8Array, crc: number): void {
    const n = new TextEncoder().encode(nombre)
    const comun = (v: DataView, i: number) => {
      // Versión 4.5 (ZIP64) y nombres en UTF-8
      v.setUint16(i, 45, true)
      v.setUint16(i + 2, 0x800, true)
      v.setUint16(i + 8, 0x21, true)
      v.setUint32(i + 10, crc, true)
      v.setUint32(i + 14, datos.length, true)
      v.setUint32(i + 18, datos.length, true)
      v.setUint16(i + 22, n.length, true)
    }
    const lejos = this.tam >= 0xffffffff
    const c = new Uint8Array(46 + n.length + (lejos ? 12 : 0))
    const v = vista(c)
    v.setUint32(0, 0x02014b50, true)
    v.setUint16(4, 45, true)
    comun(v, 6)
    v.setUint16(30, lejos ? 12 : 0, true)
    v.setUint32(42, lejos ? 0xffffffff : this.tam, true)
    c.set(n, 46)
    if (lejos) {
      v.setUint16(46 + n.length, 1, true)
      v.setUint16(48 + n.length, 8, true)
      v.setBigUint64(50 + n.length, BigInt(this.tam), true)
    }
    this.indice.push(c)
    this.cuantos++
    const l = new Uint8Array(30 + n.length)
    vista(l).setUint32(0, 0x04034b50, true)
    comun(vista(l), 4)
    l.set(n, 30)
    this.anotar(l, datos)
  }

  /** El índice y el final */
  acabar(): void {
    const desde = this.tam
    const todo = new Uint8Array(this.indice.reduce((s, c) => s + c.length, 0))
    let i = 0
    for (const c of this.indice) {
      todo.set(c, i)
      i += c.length
    }
    const gigante = desde >= 0xffffffff || this.cuantos >= 0xffff
    const fin = new Uint8Array((gigante ? 76 : 0) + 22)
    const v = vista(fin)
    if (gigante) {
      v.setUint32(0, 0x06064b50, true)
      v.setBigUint64(4, 44n, true)
      v.setUint16(12, 45, true)
      v.setUint16(14, 45, true)
      v.setBigUint64(24, BigInt(this.cuantos), true)
      v.setBigUint64(32, BigInt(this.cuantos), true)
      v.setBigUint64(40, BigInt(todo.length), true)
      v.setBigUint64(48, BigInt(desde), true)
      v.setUint32(56, 0x07064b50, true)
      v.setBigUint64(64, BigInt(desde + todo.length), true)
      v.setUint32(72, 1, true)
    }
    const f = gigante ? 76 : 0
    v.setUint32(f, 0x06054b50, true)
    v.setUint16(f + 8, gigante ? 0xffff : this.cuantos, true)
    v.setUint16(f + 10, gigante ? 0xffff : this.cuantos, true)
    v.setUint32(f + 12, gigante ? 0xffffffff : todo.length, true)
    v.setUint32(f + 16, gigante ? 0xffffffff : desde, true)
    this.anotar(todo, fin)
  }
}
