/**
 * La tarjeta de memoria de GameCube por dentro (v0.164.0): sacar las partidas como ficheros .gci, que es como las guarda
 * Dolphin en un ordenador (un fichero por partida), y volver a hacer la tarjeta con ellas. Bloques de 8 KB: la cabecera, el
 * directorio y su copia, el mapa de bloques y su copia, y los datos desde el quinto. Todo en big endian.
 */
const BLOQUE = 0x2000
const PRIMERO = 5
const ENTRADA = 64
const ENTRADAS = 127
/** Los bloques de la tarjeta de la app: 16 Mbit, 2 MB */
const BLOQUES = 256

export interface Gci {
  nombre: string
  datos: Uint8Array
}

const vista = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength)

/** Las dos sumas de cada bloque del sistema: de 16 en 16 bits, tal cual y con los bits del revés */
function sumas(b: Uint8Array, desde: number, hasta: number): [number, number] {
  const v = vista(b)
  let suma = 0
  let inversa = 0
  for (let i = desde; i < hasta; i += 2) {
    const x = v.getUint16(i)
    suma = (suma + x) & 0xffff
    inversa = (inversa + (x ^ 0xffff)) & 0xffff
  }
  return [suma === 0xffff ? 0 : suma, inversa === 0xffff ? 0 : inversa]
}

const cuadraDirectorio = (b: Uint8Array) => {
  const [s, i] = sumas(b, 0, 0x1ffc)
  return vista(b).getUint16(0x1ffc) === s && vista(b).getUint16(0x1ffe) === i
}
const cuadraMapa = (b: Uint8Array) => {
  const [s, i] = sumas(b, 4, BLOQUE)
  return vista(b).getUint16(0) === s && vista(b).getUint16(2) === i
}

/** De las dos copias, la buena con el contador más alto */
function vigente(a: Uint8Array, b: Uint8Array, cuadra: (x: Uint8Array) => boolean, contador: number): Uint8Array | null {
  const va = cuadra(a)
  const vb = cuadra(b)
  if (va && vb) return vista(a).getInt16(contador) >= vista(b).getInt16(contador) ? a : b
  return va ? a : vb ? b : null
}

export const esTarjetaGc = (t: Uint8Array): boolean => t.length >= BLOQUE * 16 && t.length % BLOQUE === 0 && vista(t).getUint16(0x22) * 16 * BLOQUE === t.length

const texto = (b: Uint8Array) => {
  let s = ''
  for (const c of b) {
    if (!c) break
    s += String.fromCharCode(c)
  }
  return s
}

/** De qué juego es una partida .gci: los cuatro caracteres de su código */
export const codigoGci = (g: Uint8Array): string => texto(g.subarray(0, 4))
/** El nombre que le pone el juego a la partida */
export const interiorGci = (g: Uint8Array): string => texto(g.subarray(8, 40))

/** Como nombra Dolphin sus ficheros: «01-GFZE-f_zero.dat.gci» */
export function nombreGci(g: Uint8Array): string {
  const limpio = (t: string) => t.replace(/[\x00-\x1f"*/:<>?\\|\x7f-\xff]/g, '_')
  return `${limpio(texto(g.subarray(4, 6)))}-${limpio(codigoGci(g))}-${limpio(interiorGci(g))}.gci`
}

export const esGci = (g: Uint8Array): boolean => g.length > ENTRADA && (g.length - ENTRADA) % BLOQUE === 0 && vista(g).getUint16(0x38) * BLOQUE === g.length - ENTRADA && codigoGci(g).length === 4

/** Las partidas de una tarjeta, o null si la tarjeta no se entiende */
export function partidasDeTarjeta(t: Uint8Array): Gci[] | null {
  if (!esTarjetaGc(t)) return null
  const bloque = (n: number) => t.subarray(n * BLOQUE, (n + 1) * BLOQUE)
  const dir = vigente(bloque(1), bloque(2), cuadraDirectorio, 0x1ffa)
  const mapa = vigente(bloque(3), bloque(4), cuadraMapa, 4)
  if (!dir || !mapa) return null
  const total = t.length / BLOQUE
  const salida: Gci[] = []
  for (let i = 0; i < ENTRADAS; i++) {
    const e = dir.subarray(i * ENTRADA, (i + 1) * ENTRADA)
    if (vista(e).getUint32(0) === 0xffffffff) continue
    const cuantos = vista(e).getUint16(0x38)
    if (!cuantos || cuantos > total) return null
    const datos = new Uint8Array(ENTRADA + cuantos * BLOQUE)
    datos.set(e)
    let b = vista(e).getUint16(0x36)
    for (let k = 0; k < cuantos; k++) {
      if (b < PRIMERO || b >= total) return null
      datos.set(bloque(b), ENTRADA + k * BLOQUE)
      b = vista(mapa).getUint16(0x0a + (b - PRIMERO) * 2)
    }
    salida.push({ nombre: nombreGci(datos), datos })
  }
  return salida
}

/** Cabecera de una tarjeta recién formateada, como la hace la consola: su número de serie sale de la hora */
function cabeceraNueva(ahora: number): Uint8Array {
  const b = new Uint8Array(BLOQUE).fill(0xff)
  const v = vista(b)
  // Hora de la consola: ciclos de 40,5 MHz desde el año 2000
  const hora = BigInt(Math.max(0, ahora - Date.UTC(2000, 0, 1))) * 40500n
  const M = (1n << 64n) - 1n
  let azar = hora
  for (let i = 0; i < 12; i++) {
    azar = ((azar * 0x41c64e6dn + 0x3039n) & M) >> 16n
    b[i] = Number(azar & 0xffn)
    azar = (((azar * 0x41c64e6dn + 0x3039n) & M) >> 16n) & 0x7fffn
  }
  v.setBigUint64(0x0c, hora)
  b.fill(0, 0x14, 0x22)
  v.setUint16(0x22, BLOQUES / 16)
  v.setUint16(0x24, 0)
  const [s, i] = sumas(b, 0, 0x1fc)
  v.setUint16(0x1fc, s)
  v.setUint16(0x1fe, i)
  return b
}

/** Dónde llevan F-Zero GX y Phantasy Star Online el número de serie de la tarjeta y su suma, dentro de los datos */
function sitiosDeSerie(g: Uint8Array): [number, number][] {
  const n = interiorGci(g)
  const b = (bloque: number, d: number) => ENTRADA + bloque * BLOQUE + d
  if (n === 'f_zero.dat' && g.length === ENTRADA + 4 * BLOQUE) return [[b(0, 0), 2], [b(1, 0x60), 2], [b(1, 0x66), 2], [b(1, 0x200), 2], [b(3, 0x1580), 2]]
  if ((n === 'PSO_SYSTEM' || n === 'PSO3_SYSTEM') && g.length >= ENTRADA + 2 * BLOQUE) return [[b(1, 0x48), 4], [b(1, 0x158), 8]]
  return []
}

/**
 * La partida sin lo que cambia al pasarla de una tarjeta a otra (el sitio, las veces copiada y el número de serie), para
 * saber si dos son la misma
 */
export function gciSinTarjeta(g: Uint8Array): Uint8Array {
  const c = g.slice()
  c.fill(0, 0x35, 0x38)
  for (const [d, n] of sitiosDeSerie(g)) c.fill(0, d, d + n)
  return c
}

/**
 * F-Zero GX y Phantasy Star Online atan su partida a la tarjeta: llevan dentro su número de serie. Al pasarla a otra se
 * pone el de esa y se rehace su suma, como hace Dolphin
 */
function atarATarjeta(g: Uint8Array, cabecera: Uint8Array): void {
  if (!sitiosDeSerie(g).length) return
  const s1 = new Uint8Array(4)
  const s2 = new Uint8Array(4)
  for (let i = 0; i < 32; i += 8)
    for (let k = 0; k < 4; k++) {
      s1[k] ^= cabecera[i + k]
      s2[k] ^= cabecera[i + 4 + k]
    }
  const d = g.subarray(ENTRADA)
  if (interiorGci(g) === 'f_zero.dat') {
    d.set(s1.subarray(0, 2), BLOQUE + 0x66)
    d.set(s2.subarray(0, 2), 3 * BLOQUE + 0x1580)
    d.set(s1.subarray(2), BLOQUE + 0x60)
    d.set(s2.subarray(2), BLOQUE + 0x200)
    let suma = 0xffff
    for (let i = 2; i < 0x8000; i++) {
      suma ^= d[i]
      for (let j = 0; j < 8; j++) suma = suma & 1 ? (suma >> 1) ^ 0x8408 : suma >> 1
    }
    vista(d).setUint16(0, ~suma & 0xffff)
    return
  }
  const b = d.subarray(BLOQUE)
  b.set(s1, 0x158)
  b.set(s2, 0x15c)
  let suma = 0xdebb20e3
  const fin = 0x164 + (interiorGci(g) === 'PSO3_SYSTEM' ? 0x10 : 0)
  for (let i = 0x4c; i < fin; i++) {
    suma ^= b[i]
    for (let j = 0; j < 8; j++) suma = suma & 1 ? (suma >>> 1) ^ 0xedb88320 : suma >>> 1
  }
  vista(b).setUint32(0x48, ~suma >>> 0)
}

/** Una tarjeta con esas partidas. Con `anterior`, se conserva su cabecera: es la misma tarjeta para el juego */
export function tarjetaConPartidas(gcis: Uint8Array[], anterior?: Uint8Array, ahora = Date.now()): Uint8Array {
  const previa = anterior && esTarjetaGc(anterior) ? anterior : undefined
  const total = previa ? previa.length / BLOQUE : BLOQUES
  const t = new Uint8Array(total * BLOQUE).fill(0xff)
  const cabecera = previa ? previa.subarray(0, BLOQUE) : cabeceraNueva(ahora)
  t.set(cabecera)
  const dir = new Uint8Array(BLOQUE).fill(0xff)
  const mapa = new Uint8Array(BLOQUE)
  const vm = vista(mapa)
  let b = PRIMERO
  if (gcis.length > ENTRADAS) throw new Error('La tarjeta de memoria no admite tantas partidas.')
  gcis.forEach((original, i) => {
    if (!esGci(original)) throw new Error('Una partida de GameCube no se entiende.')
    const g = original.slice()
    atarATarjeta(g, cabecera)
    const cuantos = (g.length - ENTRADA) / BLOQUE
    if (b + cuantos > total) throw new Error('Las partidas no caben en la tarjeta de memoria.')
    vista(g).setUint16(0x36, b)
    dir.set(g.subarray(0, ENTRADA), i * ENTRADA)
    t.set(g.subarray(ENTRADA), b * BLOQUE)
    for (let k = 0; k < cuantos; k++, b++) vm.setUint16(0x0a + (b - PRIMERO) * 2, k === cuantos - 1 ? 0xffff : b + 1)
  })
  vm.setUint16(6, total - b)
  vm.setUint16(8, b - 1)
  // Las dos copias, con contadores seguidos: manda la segunda
  for (const c of [0, 1]) {
    vista(dir).setUint16(0x1ffa, c)
    const [s, i] = sumas(dir, 0, 0x1ffc)
    vista(dir).setUint16(0x1ffc, s)
    vista(dir).setUint16(0x1ffe, i)
    t.set(dir, (1 + c) * BLOQUE)
    vm.setUint16(4, c)
    const [sm, im] = sumas(mapa, 4, BLOQUE)
    vm.setUint16(0, sm)
    vm.setUint16(2, im)
    t.set(mapa, (3 + c) * BLOQUE)
  }
  return t
}
