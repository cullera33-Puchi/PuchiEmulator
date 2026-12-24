/** CRC-32 de los .zip, de ocho en ocho bytes para que un disco de 700 MB no tarde (v0.136.0) */
const TABLAS = (() => {
  const t = Array.from({ length: 8 }, () => new Int32Array(256))
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[0][n] = c
  }
  for (let n = 0; n < 256; n++) for (let k = 1; k < 8; k++) t[k][n] = t[0][t[k - 1][n] & 255] ^ (t[k - 1][n] >>> 8)
  return t
})()

export class Crc32 {
  private c = -1

  actualizar(b: Uint8Array): this {
    const [t0, t1, t2, t3, t4, t5, t6, t7] = TABLAS
    let c = this.c
    let i = 0
    for (const f = b.length - 7; i < f; i += 8) {
      const a = c ^ (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24))
      c = t7[a & 255] ^ t6[(a >>> 8) & 255] ^ t5[(a >>> 16) & 255] ^ t4[a >>> 24] ^ t3[b[i + 4]] ^ t2[b[i + 5]] ^ t1[b[i + 6]] ^ t0[b[i + 7]]
    }
    for (; i < b.length; i++) c = t0[(c ^ b[i]) & 255] ^ (c >>> 8)
    this.c = c
    return this
  }

  resumen(): number {
    return ~this.c >>> 0
  }
}
