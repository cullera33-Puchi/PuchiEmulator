/**
 * Lo rápido que va el procesador del iPhone (v0.134.0). Safari no dice la temperatura, pero cuando el iPhone se calienta baja
 * la velocidad del procesador, y una cuenta que siempre es la misma tarda más. Aquí, una en WebAssembly de menos de un
 * milisegundo cada dos segundos; vale la más corta de varias, porque a las demás las ha parado otra cosa.
 *
 * Solo con la app aislada: sin eso, el reloj de Safari va de milisegundo en milisegundo.
 */

/** Vueltas de cada medida: algo más de medio milisegundo en un iPhone 17 (el reloj de Safari va de 20 en 20 microsegundos) */
const VUELTAS = 800_000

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

export class Termometro {
  private readonly cuenta: ((n: number) => bigint) | null
  private readonly ahora: () => number

  constructor(ahora: () => number = () => performance.now()) {
    this.ahora = ahora
    let cuenta: ((n: number) => bigint) | null = null
    try {
      cuenta = new WebAssembly.Instance(new WebAssembly.Module(modulo())).exports.r as (n: number) => bigint
    } catch {
      // Sin él, el modo fresco va solo por lo que tarda el juego
    }
    this.cuenta = cuenta
  }

  /** Lo que tarda ahora la cuenta, en ms; 0 si no se puede medir */
  medir(): number {
    if (!this.cuenta) return 0
    const t0 = this.ahora()
    this.cuenta(VUELTAS)
    return this.ahora() - t0
  }
}
