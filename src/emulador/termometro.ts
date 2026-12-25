/**
 * Lo rápido que va el procesador del iPhone (v0.134.0). Safari no dice la temperatura, pero cuando el iPhone se calienta baja
 * la velocidad del procesador, y una cuenta que siempre es la misma tarda más. Aquí, una en WebAssembly de menos de un
 * milisegundo cada dos segundos; vale la más corta de varias, porque a las demás las ha parado otra cosa.
 *
 * Solo con la app aislada: sin eso, el reloj de Safari va de milisegundo en milisegundo.
 *
 * Desde la v0.144.0, otra cuenta más dice en qué núcleo va el juego. El iPhone baja la velocidad, o lo pasa a los núcleos de
 * bajo consumo, cuando ve que le sobra: es bueno para el calor, pero los mismos ciclos salen con el doble de milisegundos.
 */

/** Vueltas de cada medida: algo más de medio milisegundo en un iPhone 17 (el reloj de Safari va de 20 en 20 microsegundos) */
const VUELTAS = 800_000
/** Ciclos de cada vuelta: una multiplicación con suma, cada una con el resultado de la anterior */
const CICLOS_VUELTA = 3

/** La cuenta de lo ancho que es el núcleo: ocho cadenas a la vez de dos operaciones, y tres más de llevar la vuelta */
const VUELTAS_ANCHO = 300_000
const CADENAS = 8
const OPERACIONES_VUELTA = 2 * CADENAS + 3

/** (func (export "r") (param i32) (result i64)): x = x * K + i, cada vuelta con el resultado de la anterior */
function modulo(): Uint8Array<ArrayBuffer> {
  const cuerpo = [
    // Una variable local de 64 bits
    0x01, 0x01, 0x7e,
    // loop: x = x * 1103515245 + i
    0x03, 0x40, 0x20, 0x01, 0x42, 0xed, 0x9c, 0x99, 0x8e, 0x04, 0x7e, 0x20, 0x00, 0xac, 0x7c, 0x21, 0x01,
    // --i, y otra vuelta si queda alguna
    0x20, 0x00, 0x41, 0x01, 0x6b, 0x22, 0x00, 0x0d, 0x00, 0x0b, 0x20, 0x01, 0x0b,
  ]
  return new Uint8Array([
    0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
    0x01, 0x06, 0x01, 0x60, 0x01, 0x7f, 0x01, 0x7e,
    0x03, 0x02, 0x01, 0x00,
    0x07, 0x05, 0x01, 0x01, 0x72, 0x00, 0x00,
    0x0a, cuerpo.length + 2, 0x01, cuerpo.length, ...cuerpo,
  ])
}

/** (func (export "a") (param i32) (result i64)): ocho cadenas que no se esperan entre ellas, x = (x xor i) + k */
export function moduloAncho(): Uint8Array<ArrayBuffer> {
  const I = 1 + CADENAS
  const cuerpo = [0x01, CADENAS + 1, 0x7e, 0x03, 0x40, 0x20, 0x00, 0xad, 0x21, I]
  for (let k = 1; k <= CADENAS; k++) cuerpo.push(0x20, k, 0x20, I, 0x85, 0x42, 2 * k + 1, 0x7c, 0x21, k)
  cuerpo.push(0x20, 0x00, 0x41, 0x01, 0x6b, 0x22, 0x00, 0x0d, 0x00, 0x0b, 0x20, 0x01)
  for (let k = 2; k <= CADENAS; k++) cuerpo.push(0x20, k, 0x85)
  cuerpo.push(0x0b)
  // Las longitudes, en dos bytes
  const largo = (n: number) => [(n & 0x7f) | 0x80, n >> 7]
  return new Uint8Array([
    0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
    0x01, 0x06, 0x01, 0x60, 0x01, 0x7f, 0x01, 0x7e,
    0x03, 0x02, 0x01, 0x00,
    0x07, 0x05, 0x01, 0x01, 0x61, 0x00, 0x00,
    0x0a, ...largo(cuerpo.length + 3), 0x01, ...largo(cuerpo.length), ...cuerpo,
  ])
}

/** La velocidad del procesador, en GHz, con la cuenta en `ms` */
export function ghzDe(ms: number): number {
  return ms > 0 ? (VUELTAS * CICLOS_VUELTA) / ms / 1e6 : 0
}

export class Termometro {
  private readonly cuenta: ((n: number) => bigint) | null
  private readonly ancho: ((n: number) => bigint) | null
  private readonly ahora: () => number

  constructor(ahora: () => number = () => performance.now()) {
    this.ahora = ahora
    let cuenta: ((n: number) => bigint) | null = null
    let ancho: ((n: number) => bigint) | null = null
    try {
      cuenta = new WebAssembly.Instance(new WebAssembly.Module(modulo())).exports.r as (n: number) => bigint
      ancho = new WebAssembly.Instance(new WebAssembly.Module(moduloAncho())).exports.a as (n: number) => bigint
    } catch {
      // Sin él, el modo fresco va solo por lo que tarda el juego
    }
    this.cuenta = cuenta
    this.ancho = ancho
  }

  /** Lo que tarda ahora la cuenta, en ms; 0 si no se puede medir */
  medir(): number {
    if (!this.cuenta) return 0
    const t0 = this.ahora()
    this.cuenta(VUELTAS)
    return this.ahora() - t0
  }

  /**
   * Operaciones que hace el núcleo en cada ciclo, sabiendo lo que ha tardado la cuenta (`reloj`): alrededor de 7 en los núcleos
   * rápidos del iPhone y bastante menos en los de bajo consumo. 0 si no se puede medir
   */
  medirAncho(reloj: number): number {
    if (!this.ancho || !(reloj > 0)) return 0
    const t0 = this.ahora()
    this.ancho(VUELTAS_ANCHO)
    const ms = this.ahora() - t0
    return ms > 0 ? (VUELTAS_ANCHO * OPERACIONES_VUELTA) / (ms * ghzDe(reloj) * 1e6) : 0
  }
}
