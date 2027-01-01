/**
 * La segunda palanca de la Nintendo 3DS (v0.220.0). La tienen la New 3DS y los juegos que la miran (Super Smash Bros., Majora's Mask 3D)
 * solo la usan si la consola dice que lo es. Con «Palanca derecha como lápiz» quitado, el núcleo se abre como una New 3DS.
 *
 * Un estado de una consola no vale en la otra: la New 3DS tiene el doble de memoria. Los de la New 3DS elegida por el usuario llevan este
 * pie, y así se sabe de cuál son también en una copia. Los de los juegos hechos solo para ella no lo llevan, que no hay otra con la que
 * confundirlos.
 */
const PIE = Uint8Array.from('PUCHNEW3', (c) => c.charCodeAt(0))

/** Opción propia de la app para el núcleo: la consola la ha elegido el usuario */
export const OPCION_NEW3DS = 'n3ds-new-elegida'

export function esDeNew3ds(datos: ArrayBuffer | Uint8Array): boolean {
  const d = datos instanceof Uint8Array ? datos : new Uint8Array(datos)
  return d.length > PIE.length && PIE.every((b, i) => d[d.length - PIE.length + i] === b)
}

export function conPie3ds(estado: Uint8Array): Uint8Array {
  const r = new Uint8Array(estado.length + PIE.length)
  r.set(estado)
  r.set(PIE, estado.length)
  return r
}

/** El estado sin su pie, o null si es de la otra consola */
export function sinPie3ds(estado: Uint8Array, elegida: boolean): Uint8Array | null {
  if (esDeNew3ds(estado) !== elegida) return null
  return elegida ? estado.subarray(0, estado.length - PIE.length) : estado
}
