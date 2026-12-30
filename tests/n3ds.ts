/**
 * Contenidos de Nintendo 3DS hechos aquí para las pruebas (v0.186.0): un programa (NCCH) con su código, su ficha y una
 * carpeta de ficheros (RomFS), dentro de un cartucho (.3ds) o de un paquete (.cia). Sin código ni datos de Nintendo.
 */
import { createHash } from 'node:crypto'

const UNIDAD = 0x200
const alinear = (n: number, a: number) => Math.ceil(n / a) * a
const juntar = (...b: Uint8Array[]) => new Uint8Array(Buffer.concat(b))
const relleno = (b: Uint8Array, a: number) => juntar(b, new Uint8Array(alinear(b.length, a) - b.length))
const utf16 = (t: string) => new Uint8Array(Buffer.from(t, 'utf16le'))
const poner = (b: Uint8Array, en: number, t: string) => b.set([...t].map((c) => c.charCodeAt(0)), en)
const vista = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength)

/** Un RomFS con esos ficheros (ruta con «/» y contenido) */
export function romfs(ficheros: Record<string, Uint8Array>): Uint8Array {
  interface Carpeta { nombre: string; hijas: Map<string, Carpeta>; fichs: [string, Uint8Array][]; en: number }
  const nueva = (nombre: string): Carpeta => ({ nombre, hijas: new Map(), fichs: [], en: 0 })
  const raiz = nueva('')
  for (const [ruta, datos] of Object.entries(ficheros)) {
    const partes = ruta.split('/')
    let c = raiz
    for (const p of partes.slice(0, -1)) c = c.hijas.get(p) ?? c.hijas.set(p, nueva(p)).get(p)!
    c.fichs.push([partes.at(-1)!, datos])
  }
  const orden: Carpeta[] = []
  let tamDirs = 0
  const colocar = (c: Carpeta) => {
    c.en = tamDirs
    tamDirs += 0x18 + alinear(c.nombre.length * 2, 4)
    orden.push(c)
    for (const h of c.hijas.values()) colocar(h)
  }
  colocar(raiz)
  const dirs = new Uint8Array(tamDirs)
  const fichs: Uint8Array[] = []
  const datos: Uint8Array[] = []
  let tamFichs = 0
  let tamDatos = 0
  const hermanas = new Map<Carpeta, number>()
  for (const c of orden) {
    const v = vista(dirs)
    const hijas = [...c.hijas.values()]
    hijas.forEach((h, i) => hermanas.set(h, hijas[i + 1]?.en ?? 0xffffffff))
    v.setUint32(c.en + 4, hermanas.get(c) ?? 0xffffffff, true)
    v.setUint32(c.en + 8, hijas[0]?.en ?? 0xffffffff, true)
    v.setUint32(c.en + 12, c.fichs.length ? tamFichs : 0xffffffff, true)
    v.setUint32(c.en + 0x10, 0xffffffff, true)
    v.setUint32(c.en + 0x14, c.nombre.length * 2, true)
    dirs.set(utf16(c.nombre), c.en + 0x18)
    c.fichs.forEach(([nombre, d], i) => {
      const e = new Uint8Array(0x20 + alinear(nombre.length * 2, 4))
      const w = vista(e)
      w.setUint32(0, c.en, true)
      w.setUint32(4, i + 1 < c.fichs.length ? tamFichs + e.length : 0xffffffff, true)
      w.setBigUint64(8, BigInt(tamDatos), true)
      w.setBigUint64(16, BigInt(d.length), true)
      w.setUint32(0x18, 0xffffffff, true)
      w.setUint32(0x1c, nombre.length * 2, true)
      e.set(utf16(nombre), 0x20)
      fichs.push(e)
      tamFichs += e.length
      datos.push(relleno(d, 16))
      tamDatos += datos.at(-1)!.length
    })
  }
  const nivel3 = new Uint8Array(0x28)
  const enDatos = alinear(0x28 + tamDirs + tamFichs, 16)
  ;[0x28, 0x28, 0, 0x28, tamDirs, 0x28 + tamDirs, 0, 0x28 + tamDirs, tamFichs, enDatos].forEach((n, i) => vista(nivel3).setUint32(i * 4, n, true))
  const cab = new Uint8Array(0x1000)
  poner(cab, 0, 'IVFC')
  vista(cab).setUint32(4, 0x10000, true)
  vista(cab).setUint32(8, 0x20, true)
  vista(cab).setUint32(0x4c, 12, true)
  return juntar(cab, relleno(juntar(nivel3, dirs, ...fichs), 16), ...datos)
}

export interface Programa3ds {
  ficheros?: Record<string, Uint8Array>
  titulo?: string
  serie?: string
  id?: bigint
  /** Con la marca de «sin cifrar» (por defecto) o sin ella */
  marcado?: boolean
}

export const CODIGO = new Uint8Array(3000).map((_, i) => (i * 7) & 0xff)

export function programa3ds({ ficheros, titulo = 'Juego de prueba', serie = 'CTR-P-PUCH', id = 0x0004000000f00d00n, marcado = true }: Programa3ds = {}): Uint8Array {
  const ficha = new Uint8Array(0x36c0)
  poner(ficha, 0, 'SMDH')
  ficha.set(utf16(titulo), 8 + 5 * 0x200)
  const cabExefs = new Uint8Array(0x200)
  const partes: Uint8Array[] = []
  let en = 0
  for (const [i, [nombre, d]] of (Object.entries({ '.code': CODIGO, icon: ficha }) as [string, Uint8Array][]).entries()) {
    poner(cabExefs, i * 16, nombre)
    vista(cabExefs).setUint32(i * 16 + 8, en, true)
    vista(cabExefs).setUint32(i * 16 + 12, d.length, true)
    cabExefs.set(createHash('sha256').update(d).digest(), 0xc0 + (9 - i) * 32)
    partes.push(relleno(d, UNIDAD))
    en += partes.at(-1)!.length
  }
  const exefs = juntar(cabExefs, ...partes)
  const datos = ficheros ? relleno(romfs(ficheros), UNIDAD) : new Uint8Array(0)
  const cab = new Uint8Array(0x200)
  poner(cab, 0x100, 'NCCH')
  const v = vista(cab)
  v.setBigUint64(0x118, id, true)
  poner(cab, 0x150, serie)
  v.setUint32(0x180, 0x400, true)
  cab[0x18f] = marcado ? 4 : 0
  const enExefs = (0x200 + 0x800) / UNIDAD
  v.setUint32(0x1a0, enExefs, true)
  v.setUint32(0x1a4, exefs.length / UNIDAD, true)
  if (datos.length) {
    v.setUint32(0x1b0, enExefs + exefs.length / UNIDAD, true)
    v.setUint32(0x1b4, datos.length / UNIDAD, true)
  }
  const todo = juntar(cab, new Uint8Array(0x800), exefs, datos)
  vista(todo).setUint32(0x104, todo.length / UNIDAD, true)
  return todo
}

/** Un cartucho con el juego y, si se da, el manual */
export function cartucho3ds(juego: Uint8Array, manual?: Uint8Array): Uint8Array {
  const cab = new Uint8Array(0x4000)
  poner(cab, 0x100, 'NCSD')
  const v = vista(cab)
  v.setBigUint64(0x108, vista(juego).getBigUint64(0x118, true), true)
  let en = cab.length
  for (const [i, p] of [juego, manual].entries()) {
    if (!p) continue
    v.setUint32(0x120 + i * 8, en / UNIDAD, true)
    v.setUint32(0x124 + i * 8, p.length / UNIDAD, true)
    en += p.length
  }
  return juntar(cab, juego, ...(manual ? [manual] : []))
}

/** Un paquete con esas partes, cada una con su número. Sin firmar: la app no mira las firmas */
export function paquete3ds(id: bigint, partes: [indice: number, datos: Uint8Array][], cifrado = false): Uint8Array {
  const cab = new Uint8Array(0x2020)
  const v = vista(cab)
  v.setUint32(0, 0x2020, true)
  const firma = 0x140
  const lista = firma + 0xc4 + 64 * 0x24
  const tmd = new Uint8Array(lista + partes.length * 0x30)
  const t = vista(tmd)
  t.setUint32(0, 0x10004)
  t.setBigUint64(firma + 0x4c, id)
  t.setUint16(firma + 0x9e, partes.length)
  partes.forEach(([indice, d], i) => {
    cab[0x20 + (indice >> 3)] |= 0x80 >> (indice & 7)
    t.setUint16(lista + i * 0x30 + 4, indice)
    t.setUint16(lista + i * 0x30 + 6, cifrado ? 1 : 0)
    t.setBigUint64(lista + i * 0x30 + 8, BigInt(d.length))
  })
  v.setUint32(16, tmd.length, true)
  return juntar(relleno(cab, 64), relleno(tmd, 64), ...partes.map(([, d]) => relleno(d, 64)))
}
