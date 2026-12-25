/** Si dos bloques de bytes son iguales: de cuatro en cuatro cuando se puede (la tarjeta de GameCube ocupa 2 MB y se mira cada segundo) */
export function iguales(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  const n4 = a.byteOffset % 4 === 0 && b.byteOffset % 4 === 0 ? a.length >> 2 : 0
  if (n4) {
    const x = new Uint32Array(a.buffer, a.byteOffset, n4)
    const y = new Uint32Array(b.buffer, b.byteOffset, n4)
    for (let i = 0; i < n4; i++) if (x[i] !== y[i]) return false
  }
  for (let i = n4 << 2; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}
