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
