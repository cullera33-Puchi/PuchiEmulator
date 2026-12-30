import { describe, expect, it } from 'vitest'
import { atajoDe, AtajosMando, bit, botonesDeMando, botonesDeMandoGc, direccionCruceta, gatillosDeMando, MANDO, MS_SELECT_SOLO, MS_TOQUE_SELECT, palancaDeMando, pulsadosMando, vectorPalanca } from './botones'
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
    expect(palancaDeMando(mando([], [0.9, -0.3]))[0]).toBeGreaterThan(0.88)
    expect(palancaDeMando(mando([], [0.05, 0.05]))).toEqual([0, 0])
    expect(botonesDeMando(mando([], [0, 0, 0.9, 0]), true)).toBe(bit('C_DERECHA'))
    expect(botonesDeMando(mando([], [0, 0, 0, -0.9]), true)).toBe(bit('C_ARRIBA'))
    expect(botonesDeMando(mando([6]), true)).toBe(bit('Z'))
    expect(botonesDeMando(mando([4]), true)).toBe(bit('L'))
    expect(botonesDeMando(mando([7]), true)).toBe(bit('R'))
  })

  it('Nintendo 64: A abajo y B a su izquierda, como en su mando, y los otros dos, botones C (v0.95.0)', () => {
    expect(botonesDeMando(mando([0]), true)).toBe(bit('A'))
    expect(botonesDeMando(mando([2]), true)).toBe(bit('B'))
    expect(botonesDeMando(mando([1]), true)).toBe(bit('C_ABAJO'))
    expect(botonesDeMando(mando([3]), true)).toBe(bit('C_IZQUIERDA'))
  })

  it('las palancas empiezan en 0 al salir de la zona muerta, llegan al tope y conservan la dirección (v0.95.0)', () => {
    const p = (x: number, y: number, zona = 0.15, curva = 1) => palancaDeMando(mando([], [x, y]), 0, { zona, curva })
    expect(p(0.15, 0)).toEqual([0, 0])
    expect(p(0.17, 0)[0]).toBeGreaterThan(0)
    expect(p(0.17, 0)[0]).toBeLessThan(0.03)
    expect(p(0.98, 0)).toEqual([1, 0])
    expect(p(-1, 0)).toEqual([-1, 0])
    // La mitad del recorrido, con la zona pequeña del Kishi y con la curva precisa
    expect(p(0.5, 0, 0.07)[0]).toBeCloseTo(0.478, 2)
    expect(p(0.5, 0, 0.07, 1.6)[0]).toBeCloseTo(0.307, 2)
    expect(p(1, 0, 0.07, 1.6)[0]).toBe(1)
    const [x, y] = p(0.4, -0.3)
    expect(y / x).toBeCloseTo(-0.75, 5)
    // Las esquinas de una palanca de recorrido cuadrado, enteras
    expect(p(1, 1)).toEqual([1, 1])
    for (const [a, b] of [[0.9, 0.9], [1, -1], [-1, 0.7]]) for (const v of p(a, b)) expect(Math.abs(v)).toBeLessThanOrEqual(1)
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

describe('atajos del mando al soltar y Select retenido (v0.51.8)', () => {
  const { SELECT, START, L1, R1, R2, ABAJO } = MANDO

  it('Select pulsando la palanca derecha: la disposición siguiente, solo en la DS y la 3DS (v0.187.0)', () => {
    const a = new AtajosMando()
    a.leer(MANDO.SELECT, 0, true)
    expect(a.leer(MANDO.SELECT | MANDO.R3, 50, true)).toMatchObject({ atajos: ['disposicion'], retener: true })
    // Mantenida no se repite, y Select no le llega al juego al soltarlo
    expect(a.leer(MANDO.SELECT | MANDO.R3, 90, true).atajos).toEqual([])
    expect(a.leer(0, 120, true)).toMatchObject({ atajos: [], toqueSelect: false })
    const b = new AtajosMando()
    b.leer(MANDO.SELECT, 0)
    expect(b.leer(MANDO.SELECT | MANDO.R3, 50)).toMatchObject({ atajos: [], retener: false })
  })

  it('Select y L guarda al soltar, sin que Select llegue antes al juego', () => {
    const a = new AtajosMando()
    let r = a.leer(SELECT, 0)
    expect(r.retenerSelect).toBe(true)
    r = a.leer(SELECT | L1, 50)
    expect(r.atajos).toEqual([])
    expect(r.retener).toBe(true)
    r = a.leer(SELECT | L1, 400)
    expect(r.atajos).toEqual([])
    r = a.leer(0, 450)
    expect(r.atajos).toEqual(['guardar'])
    expect(r.toqueSelect).toBe(false)
    expect(a.leer(0, 500).retener).toBe(false)
  })

  it('L1, R1 y Select juntos es del juego (el ANALOG de PlayStation): no guarda ni carga y le llega entero', () => {
    const a = new AtajosMando()
    a.leer(SELECT, 0)
    a.leer(SELECT | L1, 20)
    let r = a.leer(SELECT | L1 | R1, 40)
    expect(r.atajos).toEqual([])
    expect(r.retener).toBe(false)
    expect(r.retenerSelect).toBe(false)
    r = a.leer(0, 600)
    expect(r.atajos).toEqual([])
    expect(r.toqueSelect).toBe(false)
    // Los tres en la misma lectura, o L1 antes: tampoco
    const b = new AtajosMando()
    expect(b.leer(SELECT | L1 | R1, 0).atajos).toEqual([])
    expect(b.leer(0, 100).atajos).toEqual([])
    const c = new AtajosMando()
    c.leer(L1, 0)
    expect(c.leer(L1 | R1 | SELECT, 30).atajos).toEqual([])
    expect(c.leer(0, 100).atajos).toEqual([])
  })

  it('Select y Start, y Select y un gatillo, al momento (el izquierdo, cámara lenta, v0.82.1)', () => {
    const a = new AtajosMando()
    a.leer(SELECT, 0)
    expect(a.leer(SELECT | START, 30).atajos).toEqual(['menu'])
    const b = new AtajosMando()
    b.leer(SELECT, 0)
    expect(b.leer(SELECT | R2, 30).atajos).toEqual(['avance'])
    const c = new AtajosMando()
    c.leer(SELECT, 0)
    expect(c.leer(SELECT | MANDO.L2, 30)).toMatchObject({ atajos: ['lenta'], retener: true })
  })

  it('Select solo y corto llega como un toque al soltarlo; mantenido, llega como siempre', () => {
    const a = new AtajosMando()
    expect(a.leer(SELECT, 0).retenerSelect).toBe(true)
    let r = a.leer(0, 100)
    expect(r.toqueSelect).toBe(true)
    expect(a.leer(0, 100 + MS_TOQUE_SELECT + 1).toqueSelect).toBe(false)
    const b = new AtajosMando()
    b.leer(SELECT, 0)
    expect(b.leer(SELECT, MS_SELECT_SOLO + 1).retenerSelect).toBe(false)
    r = b.leer(0, 1000)
    expect(r.toqueSelect).toBe(false)
  })

  it('Select con un botón del juego llega enseguida, sin toque de más al soltar', () => {
    const a = new AtajosMando()
    a.leer(SELECT, 0)
    const r = a.leer(SELECT | ABAJO, 30)
    expect(r.retenerSelect).toBe(false)
    expect(r.retener).toBe(false)
    expect(a.leer(0, 60).toqueSelect).toBe(false)
    // A la vez en la misma lectura
    const b = new AtajosMando()
    expect(b.leer(SELECT | ABAJO, 0).retenerSelect).toBe(false)
  })

  it('al seguir, lo de antes no cuenta', () => {
    const a = new AtajosMando()
    a.leer(SELECT, 0)
    a.leer(SELECT | L1, 20)
    a.reiniciar()
    expect(a.leer(0, 40)).toEqual({ atajos: [], retener: false, retenerSelect: false, toqueSelect: false })
  })
})

describe('botones que siguen pulsados al seguir (v0.51.8)', () => {
  const mando = (pulsados: number[]) => ({ buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pulsados.includes(i), value: 0 })), axes: [0, 0, 0, 0] }) as unknown as Gamepad

  it('no cuentan los que se ignoran, y el resto sí', () => {
    // La derecha de la cruceta (15) sigue pulsada; la A (1, a la derecha) responde
    expect(botonesDeMando(mando([15, 1]), false, false, false, { ignorar: 1 << 15 })).toBe(bit('A'))
    expect(botonesDeMando(mando([15, 1]))).toBe(bit('A') | bit('DERECHA'))
  })
})

describe('mando Bluetooth en GameCube', () => {
  // Cada botón: pulsado y cuánto (los gatillos dan de 0 a 1)
  const mando = (botones: Record<number, number>) =>
    ({ buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: (botones[i] ?? 0) > 0, value: botones[i] ?? 0 })), axes: [0, 0, 0, 0] }) as unknown as Gamepad

  it('por su sitio, como en el mando de la consola: A abajo, B a la izquierda, X a la derecha e Y arriba', () => {
    expect(botonesDeMandoGc(mando({ 0: 1 }))).toBe(bit('A'))
    expect(botonesDeMandoGc(mando({ 2: 1 }))).toBe(bit('B'))
    expect(botonesDeMandoGc(mando({ 1: 1 }))).toBe(bit('X'))
    expect(botonesDeMandoGc(mando({ 3: 1 }))).toBe(bit('Y'))
  })

  it('por su nombre, como en Xbox: B a la derecha y X a la izquierda', () => {
    expect(botonesDeMandoGc(mando({ 1: 1 }), { porEtiqueta: true })).toBe(bit('B'))
    expect(botonesDeMandoGc(mando({ 2: 1 }), { porEtiqueta: true })).toBe(bit('X'))
  })

  it('L1 y R1 son Z; los gatillos, L y R solo al fondo, y lo apretado va aparte', () => {
    expect(botonesDeMandoGc(mando({ 4: 1 }))).toBe(bit('Z'))
    expect(botonesDeMandoGc(mando({ 5: 1 }))).toBe(bit('Z'))
    expect(botonesDeMandoGc(mando({ 6: 0.5, 7: 0.3 }))).toBe(0)
    expect(botonesDeMandoGc(mando({ 6: 0.95, 7: 1 }))).toBe(bit('L') | bit('R'))
    expect(gatillosDeMando(mando({ 6: 0.5, 7: 0.3 }))).toEqual([0.5, 0.3])
    // Un mando que da el gatillo solo como botón: pulsado es al fondo
    const digital = { buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: i === 6, value: 0 })), axes: [0, 0, 0, 0] } as unknown as Gamepad
    expect(botonesDeMandoGc(digital)).toBe(bit('L'))
    expect(gatillosDeMando(digital)).toEqual([1, 0])
  })

  it('Start, la cruceta y Select (solo para los atajos); lo ignorado no cuenta', () => {
    expect(botonesDeMandoGc(mando({ 9: 1, 12: 1, 15: 1 }))).toBe(bit('START') | bit('ARRIBA') | bit('DERECHA'))
    expect(botonesDeMandoGc(mando({ 8: 1 }))).toBe(bit('SELECT'))
    expect(botonesDeMandoGc(mando({ 0: 1, 9: 1 }), { ignorar: 1 << 9 })).toBe(bit('A'))
    expect(gatillosDeMando(mando({ 6: 1, 7: 1 }), { ignorar: 1 << 7 })).toEqual([1, 0])
  })
})
