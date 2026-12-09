import { describe, expect, it } from 'vitest'
import { atajoDe, bit, botonesDeMando, direccionCruceta, MANDO, palancaDeMando, pulsadosMando, vectorPalanca } from './botones'
import { aN64, funcionesDelFallo } from './nucleo'

describe('direccionCruceta', () => {
  const grados = (g: number, r = 1): [number, number] => [Math.cos((g * Math.PI) / 180) * r, Math.sin((g * Math.PI) / 180) * r]
  const D = bit('DERECHA')
  const AB = bit('ABAJO')

  it('da las cuatro direcciones', () => {
    expect(direccionCruceta(1, 0)).toBe(D)
    expect(direccionCruceta(-1, 0)).toBe(bit('IZQUIERDA'))
    expect(direccionCruceta(0, -1)).toBe(bit('ARRIBA'))
    expect(direccionCruceta(0, 1)).toBe(AB)
  })

  it('da las diagonales', () => {
    expect(direccionCruceta(0.7, -0.7)).toBe(bit('ARRIBA') | D)
    expect(direccionCruceta(-0.7, 0.7)).toBe(AB | bit('IZQUIERDA'))
  })

  it('no pulsa nada en el centro', () => {
    expect(direccionCruceta(0.05, 0.05)).toBe(0)
    expect(direccionCruceta(...grados(0, 0.2))).toBe(0)
  })

  it('un pulgar torcido hasta 30 grados sigue siendo la dirección recta (antes, 22,5)', () => {
    expect(direccionCruceta(...grados(28))).toBe(D)
    expect(direccionCruceta(...grados(-28))).toBe(D)
    expect(direccionCruceta(...grados(32))).toBe(D | AB)
  })

  it('en la frontera no salta: lo pulsado aguanta 10 grados más', () => {
    // Pulsando a la derecha, a 36 grados sigue a la derecha; a 42 ya es la diagonal
    expect(direccionCruceta(...grados(36), D)).toBe(D)
    expect(direccionCruceta(...grados(42), D)).toBe(D | AB)
    // Y de vuelta desde la diagonal, a 24 grados sigue en diagonal
    expect(direccionCruceta(...grados(24), D | AB)).toBe(D | AB)
    expect(direccionCruceta(...grados(18), D | AB)).toBe(D)
  })

  it('el centro también tiene margen: se suelta al volver al 12 % del radio', () => {
    expect(direccionCruceta(...grados(0, 0.18))).toBe(0)
    expect(direccionCruceta(...grados(0, 0.18), D)).toBe(D)
    expect(direccionCruceta(...grados(0, 0.1), D)).toBe(0)
  })

  it('con cuatro direcciones no hay diagonales', () => {
    expect(direccionCruceta(...grados(44), 0, true)).toBe(D)
    expect(direccionCruceta(...grados(46), 0, true)).toBe(AB)
    expect(direccionCruceta(...grados(50), D, true)).toBe(D)
    expect(direccionCruceta(...grados(60), D, true)).toBe(AB)
  })
})

describe('botonesDeMando', () => {
  const mando = (pulsados: number[], ejes = [0, 0]) =>
    ({ buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pulsados.includes(i) })), axes: ejes }) as unknown as Gamepad

  it('usa la distribución de Nintendo', () => {
    expect(botonesDeMando(mando([0]))).toBe(bit('B'))
    expect(botonesDeMando(mando([1]))).toBe(bit('A'))
    expect(botonesDeMando(mando([9, 12]))).toBe(bit('START') | bit('ARRIBA'))
  })

  it('lee la palanca izquierda como cruceta', () => {
    expect(botonesDeMando(mando([], [0.9, 0]))).toBe(bit('DERECHA'))
    expect(botonesDeMando(mando([], [0.2, 0]))).toBe(0)
  })

  it('Nintendo 64: la palanca izquierda va aparte, la derecha da los botones C y el gatillo izquierdo es Z', () => {
    expect(botonesDeMando(mando([], [0.9, 0]), true)).toBe(0)
    expect(palancaDeMando(mando([], [0.9, -0.3]))).toEqual([0.9, -0.3])
    expect(palancaDeMando(mando([], [0.05, 0.05]))).toEqual([0, 0])
    expect(botonesDeMando(mando([], [0, 0, 0.9, 0]), true)).toBe(bit('C_DERECHA'))
    expect(botonesDeMando(mando([], [0, 0, 0, -0.9]), true)).toBe(bit('C_ARRIBA'))
    expect(botonesDeMando(mando([6]), true)).toBe(bit('Z'))
    expect(botonesDeMando(mando([4]), true)).toBe(bit('L'))
    expect(botonesDeMando(mando([7]), true)).toBe(bit('R'))
  })

  it('PlayStation: L1, L2, R1 y R2 por separado; la X (abajo) es la B de libretro', () => {
    expect(botonesDeMando(mando([4]), false, true)).toBe(bit('L'))
    expect(botonesDeMando(mando([6]), false, true)).toBe(bit('L2'))
    expect(botonesDeMando(mando([5]), false, true)).toBe(bit('R'))
    expect(botonesDeMando(mando([7]), false, true)).toBe(bit('R2'))
    expect(botonesDeMando(mando([0, 3]), false, true)).toBe(bit('B') | bit('X'))
    expect(botonesDeMando(mando([], [0.9, 0]), false, true)).toBe(bit('DERECHA'))
  })
})

describe('aN64', () => {
  it('la A de la app es la B de libretro y la B, la Y; los botones C no pasan', () => {
    expect(aN64(bit('A'))).toBe(bit('B'))
    expect(aN64(bit('B'))).toBe(bit('Y'))
    expect(aN64(bit('A') | bit('B') | bit('START') | bit('Z'))).toBe(bit('B') | bit('Y') | bit('START') | bit('Z'))
    expect(aN64(bit('C_DERECHA') | bit('R'))).toBe(bit('R'))
  })
})

describe('funcionesDelFallo', () => {
  it('saca los nombres de las funciones del núcleo de la pila de Safari y de la de Chrome', () => {
    const safari = ['gen_interrupt@http://x/nucleos/n64.wasm:wasm-function[812]:0x1a2b', 'cached_interp_BEQ@http://x/nucleos/n64.wasm:wasm-function[90]:0x10', 'doRewind@http://x/nucleos/n64.js:7:100'].join('\n')
    expect(funcionesDelFallo(safari)).toEqual(['gen_interrupt', 'cached_interp_BEQ'])
    const chrome = ['RuntimeError: unreachable', '    at n64.wasm.opengl::Foo() (http://x/n64.wasm:wasm-function[5]:0x1)', '    at n64.wasm.gen_interrupt (http://x/n64.wasm:wasm-function[6]:0x2)', '    at wrapper (http://x/n64.js:7:1)'].join('\n')
    expect(funcionesDelFallo(chrome)).toEqual(['opengl::Foo', 'gen_interrupt'])
    expect(funcionesDelFallo('Error: nada\n    at f (x.js:1:1)')).toEqual([])
  })
})

describe('vectorPalanca', () => {
  it('zona muerta sin salto: empieza en 0 y llega a 1 en el tope', () => {
    expect(vectorPalanca(1, 1, 100)).toEqual([0, 0])
    const [x] = vectorPalanca(9, 0, 100)
    expect(x).toBeGreaterThan(0)
    expect(x).toBeLessThan(0.02)
    expect(vectorPalanca(200, 0, 100)[0]).toBeCloseTo(1)
  })

  it('recto aunque el dedo vaya algo torcido, y diagonal exacta cerca de los 45 grados', () => {
    const [, y] = vectorPalanca(80, -8, 100)
    expect(y).toBe(0)
    const [x2, y2] = vectorPalanca(60, 66, 100)
    expect(x2).toBeCloseTo(y2)
  })

  it('sin saltos de ángulo al salir del imán', () => {
    const angulo = (g: number) => {
      const [x, y] = vectorPalanca(Math.cos((g * Math.PI) / 180) * 80, Math.sin((g * Math.PI) / 180) * 80, 100)
      return (Math.atan2(y, x) * 180) / Math.PI
    }
    expect(angulo(8)).toBeCloseTo(0)
    expect(angulo(8.5)).toBeLessThan(1.5)
    expect(angulo(22.5)).toBeCloseTo(22.5)
    for (let g = 0; g < 90; g += 0.5) expect(Math.abs(angulo(g + 0.5) - angulo(g))).toBeLessThan(2)
  })
})


describe('mando Bluetooth (v0.50.0)', () => {
  const mando = (pulsados: number[], axes: number[] = [0, 0, 0, 0]) =>
    ({ buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pulsados.includes(i), value: pulsados.includes(i) ? 1 : 0 })), axes }) as unknown as Gamepad

  it('por su nombre, en las de Nintendo: A el de abajo y B el de la derecha', () => {
    expect(botonesDeMando(mando([0]), false, false, false, { porEtiqueta: true })).toBe(bit('A'))
    expect(botonesDeMando(mando([1]), false, false, false, { porEtiqueta: true })).toBe(bit('B'))
    expect(botonesDeMando(mando([2]), false, false, false, { porEtiqueta: true })).toBe(bit('X'))
    expect(botonesDeMando(mando([3]), false, false, false, { porEtiqueta: true })).toBe(bit('Y'))
  })

  it('con los botones configurados, cada botón estándar lo hace el del mando que se eligió', () => {
    // Un mando que da Select en el 6 y L2 en el 8
    const tabla = Array.from({ length: 17 }, (_, i) => (i === 8 ? 6 : i === 6 ? 8 : i))
    expect(botonesDeMando(mando([6]), false, false, false, { tabla })).toBe(bit('SELECT'))
    expect(pulsadosMando(mando([6]), tabla)).toBe(MANDO.SELECT)
  })

  it('atajos: Select con Start, L, R o el gatillo derecho, al pulsar el segundo; el botón central abre el menú', () => {
    expect(atajoDe(MANDO.SELECT | MANDO.START, MANDO.SELECT)).toBe('menu')
    expect(atajoDe(MANDO.SELECT | MANDO.L1, MANDO.SELECT)).toBe('guardar')
    expect(atajoDe(MANDO.SELECT | MANDO.R1, MANDO.SELECT)).toBe('cargar')
    expect(atajoDe(MANDO.SELECT | MANDO.R2, MANDO.SELECT)).toBe('avance')
    // Ya estaba pulsado: no se repite
    expect(atajoDe(MANDO.SELECT | MANDO.START, MANDO.SELECT | MANDO.START)).toBeNull()
    // Sin Select, Start es Start
    expect(atajoDe(MANDO.START, 0)).toBeNull()
    expect(atajoDe(MANDO.CENTRAL, 0)).toBe('menu')
  })
})
