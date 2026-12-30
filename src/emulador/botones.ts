/** Botones del mando, con los números de libretro (RETRO_DEVICE_ID_JOYPAD_*). */
export const BOTON = {
  B: 0,
  Y: 1,
  SELECT: 2,
  START: 3,
  ARRIBA: 4,
  ABAJO: 5,
  IZQUIERDA: 6,
  DERECHA: 7,
  A: 8,
  X: 9,
  L: 10,
  R: 11,
  /** DS: el micrófono oye un soplido mientras se mantiene (L2 en melonDS), v0.20.0 */
  SOPLAR: 12,
  /** Nintendo 64 (v0.32.0): el gatillo Z, que es L2 en el núcleo */
  Z: 12,
  /** PlayStation (v0.37.0): L2 y R2 */
  L2: 12,
  R2: 13,
  /** DS: la tapa cerrada (L3 en melonDS), v0.20.0 */
  TAPA: 14,
  /** PlayStation con palancas (v0.38.0): pulsar la palanca izquierda o la derecha */
  L3: 14,
  R3: 15,
  /**
   * Nintendo 64: botones C. No son de libretro: el núcleo los lee de la palanca derecha, y `Nucleo`
   * convierte estos bits en esa palanca antes de cada fotograma.
   */
  C_ARRIBA: 16,
  C_ABAJO: 17,
  C_IZQUIERDA: 18,
  C_DERECHA: 19,
} as const

export type NombreBoton = keyof typeof BOTON

export const bit = (b: NombreBoton) => 1 << BOTON[b]

/** Teclado (para probar en el ordenador o con un teclado conectado al iPhone). */
export const TECLAS: Record<string, NombreBoton> = {
  ArrowUp: 'ARRIBA',
  ArrowDown: 'ABAJO',
  ArrowLeft: 'IZQUIERDA',
  ArrowRight: 'DERECHA',
  KeyX: 'A',
  KeyZ: 'B',
  KeyS: 'X',
  KeyA: 'Y',
  KeyQ: 'L',
  KeyW: 'R',
  Enter: 'START',
  ShiftRight: 'SELECT',
  Backspace: 'SELECT',
}

/** Las ocho direcciones con el centro de su sector en grados (0 = derecha, 90 = abajo). */
const DIRECCIONES: [number, number][] = [
  [0, bit('DERECHA')],
  [45, bit('DERECHA') | bit('ABAJO')],
  [90, bit('ABAJO')],
  [135, bit('ABAJO') | bit('IZQUIERDA')],
  [180, bit('IZQUIERDA')],
  [225, bit('IZQUIERDA') | bit('ARRIBA')],
  [270, bit('ARRIBA')],
  [315, bit('ARRIBA') | bit('DERECHA')],
]

/** Medio sector de cada dirección: las rectas, 30 grados a cada lado; las diagonales, 15 (v0.13.2). */
const MEDIO_RECTA = 30
const MEDIO_DIAGONAL = 15
/** Margen para cambiar de dirección: la que ya está pulsada se mantiene 10 grados más allá. */
const MARGEN = 10
/** Zona muerta central: hay que salir del 22 % del radio para pulsar y volver al 12 % para soltar. */
const ZONA_PULSAR = 0.22
const ZONA_SOLTAR = 0.12

const distanciaAngular = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360
  return d > 180 ? 360 - d : d
}

/**
 * Dirección de la cruceta según el punto tocado respecto a su centro (dx y dy en unidades del
 * radio). Pensada para el pulgar (v0.13.2):
 * - Las rectas ocupan 60 grados y las diagonales 30: un pulgar algo torcido no se va a la diagonal.
 *   Con `cuatro`, sin diagonales (90 grados cada recta).
 * - Lo pulsado se mantiene hasta pasar 10 grados del borde de su sector: en la frontera entre dos
 *   direcciones no salta de una a otra.
 * - La zona muerta del centro también tiene margen, para que no parpadee al pasar por el medio.
 * @param anterior lo que daba la cruceta hasta ahora (0 si el dedo acaba de llegar)
 */
export function direccionCruceta(dx: number, dy: number, anterior = 0, cuatro = false): number {
  const r = Math.hypot(dx, dy)
  if (r < (anterior ? ZONA_SOLTAR : ZONA_PULSAR)) return 0
  const angulo = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360
  const medio = (centro: number) => (cuatro ? 45 : centro % 90 === 0 ? MEDIO_RECTA : MEDIO_DIAGONAL)
  const candidatas = cuatro ? DIRECCIONES.filter(([c]) => c % 90 === 0) : DIRECCIONES
  const actual = candidatas.find(([, m]) => m === anterior)
  if (actual && distanciaAngular(angulo, actual[0]) <= medio(actual[0]) + MARGEN) return anterior
  let mejor = candidatas[0]
  for (const d of candidatas) {
    if (distanciaAngular(angulo, d[0]) <= medio(d[0])) return d[1]
    if (distanciaAngular(angulo, d[0]) < distanciaAngular(angulo, mejor[0])) mejor = d
  }
  return mejor[1]
}

/** Inclinación de una palanca a partir de la que cuenta (de 0 a 1) */
export const ZONA_PALANCA = 0.15
/** A partir de aquí ya es el tope (v0.95.0): muchas palancas no llegan a 1 en todas las direcciones */
const TOPE_PALANCA = 0.97

/** Cómo se leen las palancas de un mando físico (v0.95.0) */
export interface AjustePalanca {
  /** Zona muerta, de 0 a 1 */
  zona: number
  /** Exponente de la curva: 1, la palanca tal cual; más, movimientos pequeños más finos */
  curva: number
}

/**
 * Una palanca de un mando físico, de -1 a 1 en cada eje; [0, 0] si está suelta. Desde la v0.95.0, lo que queda por
 * encima de la zona muerta empieza en 0: antes, al salir de ella el juego recibía de golpe un 15 % y no se podía girar
 * poco. La dirección no cambia
 */
export function palancaDeMando(mando: MandoLeido, lado: 0 | 1 = 0, ajuste: AjustePalanca = { zona: ZONA_PALANCA, curva: 1 }): [number, number] {
  const x = mando.axes[lado * 2] ?? 0
  const y = mando.axes[lado * 2 + 1] ?? 0
  const largo = Math.hypot(x, y)
  if (largo <= ajuste.zona) return [0, 0]
  const nuevo = Math.min(1, (largo - ajuste.zona) / (TOPE_PALANCA - ajuste.zona)) ** ajuste.curva
  const limitar = (v: number) => Math.max(-1, Math.min(1, v))
  // En una esquina, las palancas de recorrido cuadrado pasan de 1: se respeta lo que se salen
  const k = (nuevo * Math.max(1, largo)) / largo
  return [limitar(x * k), limitar(y * k)]
}

/**
 * Cómo se lee un mando físico (v0.50.0):
 * - `tabla`: para cada botón de la distribución estándar (0 el de abajo, 1 el de la derecha, 2 el de la
 *   izquierda, 3 el de arriba, 4 y 5 L1 y R1, 6 y 7 los gatillos, 8 Select, 9 Start, 10 y 11 las
 *   palancas pulsadas, 12 a 15 la cruceta, 16 el central), el botón del mando que hace de él. Sirve
 *   para los mandos que iOS no reconoce del todo y salen con los botones cambiados.
 * - `porEtiqueta`: en las consolas de Nintendo, los cuatro botones por su nombre (A el de abajo, como
 *   en Xbox) y no por su sitio (A el de la derecha, como en Nintendo).
 */
export interface LecturaMando {
  tabla?: readonly number[]
  porEtiqueta?: boolean
  /** Botones (bits de `pulsadosMando`) que no cuentan: los que seguían pulsados al seguir (v0.51.8) */
  ignorar?: number
}

/** De un mando físico, lo que se lee: vale el `Gamepad` o una copia de sus dos listas (v0.138.0, `Sesion.leerMandos`) */
export type MandoLeido = Pick<Gamepad, 'axes' | 'buttons'>

/** Botones de la distribución estándar pulsados, como bits (el bit i, el botón i) */
export function pulsadosMando(mando: MandoLeido, tabla?: readonly number[]): number {
  const { buttons } = mando
  let m = 0
  for (let i = 0; i <= 16; i++) if (buttons[tabla?.[i] ?? i]?.pressed) m |= 1 << i
  return m
}

/** Bits de `pulsadosMando` */
export const MANDO = { ABAJO: 1 << 0, DERECHA: 1 << 1, IZQUIERDA: 1 << 2, ARRIBA: 1 << 3, L1: 1 << 4, R1: 1 << 5, L2: 1 << 6, R2: 1 << 7, SELECT: 1 << 8, START: 1 << 9, L3: 1 << 10, R3: 1 << 11, CENTRAL: 1 << 16 } as const

/**
 * Mando físico con la distribución estándar (PlayStation, Xbox o MFi). En Nintendo 64 (v0.32.0), la
 * palanca izquierda va aparte (`palancaDeMando`), la derecha da los botones C y el gatillo izquierdo es Z.
 */
export function botonesDeMando(mando: MandoLeido, n64 = false, psx = false, palancas = false, lectura: LecturaMando = {}): number {
  const { tabla, porEtiqueta, ignorar = 0 } = lectura
  const p = (i: number) => !(ignorar & (1 << i)) && (mando.buttons[tabla?.[i] ?? i]?.pressed ?? false)
  let m = 0
  if (n64) {
    // Nintendo 64 (v0.95.0), por su sitio en el mando de la consola: A abajo y B a su izquierda, y los otros dos hacen
    // de C abajo y C izquierda, los botones C que van a su derecha. Antes, A a la derecha y B abajo
    if (p(0)) m |= bit('A')
    if (p(2)) m |= bit('B')
    if (p(1)) m |= bit('C_ABAJO')
    if (p(3)) m |= bit('C_IZQUIERDA')
  } else if (porEtiqueta) {
    // Por su nombre, como en Xbox: A el de abajo, B el de la derecha, X el de la izquierda, Y el de arriba
    if (p(0)) m |= bit('A')
    if (p(1)) m |= bit('B')
    if (p(2)) m |= bit('X')
    if (p(3)) m |= bit('Y')
  } else {
    // Distribución de Nintendo: el botón de abajo es B y el de la derecha es A
    if (p(0)) m |= bit('B')
    if (p(1)) m |= bit('A')
    if (p(2)) m |= bit('Y')
    if (p(3)) m |= bit('X')
  }
  if (n64) {
    if (p(4)) m |= bit('L')
    if (p(6)) m |= bit('Z')
  } else if (psx) {
    // PlayStation (v0.37.0) y Saturn (v0.54.0): L1, L2, R1 y R2, cada uno en el suyo
    if (p(4)) m |= bit('L')
    if (p(6)) m |= bit('L2')
  } else if (p(4) || p(6)) m |= bit('L')
  if (psx) {
    if (p(5)) m |= bit('R')
    if (p(7)) m |= bit('R2')
  } else if (p(5) || p(7)) m |= bit('R')
  if (p(8)) m |= bit('SELECT')
  if (p(9)) m |= bit('START')
  if (p(12)) m |= bit('ARRIBA')
  if (p(13)) m |= bit('ABAJO')
  if (p(14)) m |= bit('IZQUIERDA')
  if (p(15)) m |= bit('DERECHA')
  if (n64) {
    const [, , cx = 0, cy = 0] = mando.axes
    if (cx < -0.5) m |= bit('C_IZQUIERDA')
    if (cx > 0.5) m |= bit('C_DERECHA')
    if (cy < -0.5) m |= bit('C_ARRIBA')
    if (cy > 0.5) m |= bit('C_ABAJO')
    return m
  }
  // PlayStation con palancas (v0.38.0): las palancas van aparte (`palancaDeMando`), y se pulsan (L3 y R3)
  if (palancas) {
    if (p(10)) m |= bit('L3')
    if (p(11)) m |= bit('R3')
    return m
  }
  const [x = 0, y = 0] = mando.axes
  if (Math.hypot(x, y) > 0.5) m |= direccionCruceta(x, y)
  return m
}

/** Lo que hay que apretar un gatillo para que cuente como pulsado del todo (GameCube: L y R al fondo) */
export const GATILLO_AL_FONDO = 0.9

/**
 * Mando físico en GameCube. Los cuatro botones por su sitio, como en el mando de la consola: A el de
 * abajo (el grande, donde descansa el pulgar), B el de la izquierda, X el de la derecha e Y el de arriba;
 * o por su nombre (`porEtiqueta`, como en Xbox: B a la derecha y X a la izquierda). L1 y R1 hacen de Z, y
 * los gatillos son L y R, pulsados del todo solo al fondo (`GATILLO_AL_FONDO`; lo apretado va aparte,
 * `gatillosDeMando`). Las dos palancas, aparte (`palancaDeMando`: la derecha es la palanca C).
 */
export function botonesDeMandoGc(mando: MandoLeido, lectura: LecturaMando = {}): number {
  const { tabla, porEtiqueta, ignorar = 0 } = lectura
  const boton = (i: number) => (ignorar & (1 << i) ? undefined : mando.buttons[tabla?.[i] ?? i])
  const p = (i: number) => boton(i)?.pressed ?? false
  let m = 0
  if (p(0)) m |= bit('A')
  if (p(1)) m |= bit(porEtiqueta ? 'B' : 'X')
  if (p(2)) m |= bit(porEtiqueta ? 'X' : 'B')
  if (p(3)) m |= bit('Y')
  if (p(4) || p(5)) m |= bit('Z')
  const fondo = (i: number) => {
    const b = boton(i)
    if (!b) return false
    // Algunos mandos solo dan el gatillo como botón (sin cuánto se aprieta): pulsado es al fondo
    return b.value >= GATILLO_AL_FONDO || (b.pressed && b.value === 0)
  }
  if (fondo(6)) m |= bit('L')
  if (fondo(7)) m |= bit('R')
  if (p(9)) m |= bit('START')
  if (p(12)) m |= bit('ARRIBA')
  if (p(13)) m |= bit('ABAJO')
  if (p(14)) m |= bit('IZQUIERDA')
  if (p(15)) m |= bit('DERECHA')
  // Select no es de la consola, pero cuenta para los atajos
  if (p(8)) m |= bit('SELECT')
  return m
}

/** Lo apretados que están los gatillos de un mando físico (de 0 a 1), con la misma tabla que los botones */
export function gatillosDeMando(mando: MandoLeido, lectura: LecturaMando = {}): [number, number] {
  const { tabla, ignorar = 0 } = lectura
  const valor = (i: number) => {
    if (ignorar & (1 << i)) return 0
    const b = mando.buttons[tabla?.[i] ?? i]
    if (!b) return 0
    return b.value || (b.pressed ? 1 : 0)
  }
  return [valor(6), valor(7)]
}

/** Atajos del mando (v0.50.0): Select con otro botón, que no llegan al juego */
export type AtajoMando = 'menu' | 'guardar' | 'cargar' | 'avance' | 'lenta' | 'disposicion'
export const ATAJOS: readonly [number, AtajoMando][] = [
  [MANDO.START, 'menu'],
  [MANDO.L1, 'guardar'],
  [MANDO.R1, 'cargar'],
  [MANDO.R2, 'avance'],
  [MANDO.L2, 'lenta'],
]

/**
 * Atajo que empieza ahora (Select con Start, L, R o un gatillo; o el botón central, si iOS lo
 * deja pasar), comparando lo pulsado con lo de antes. Solo cuenta al pulsar el segundo botón.
 */
export function atajoDe(ahora: number, antes: number, dosPantallas = false): AtajoMando | null {
  if (ahora & MANDO.CENTRAL && !(antes & MANDO.CENTRAL)) return 'menu'
  if (!(ahora & MANDO.SELECT)) return null
  for (const [b, atajo] of ATAJOS) if (ahora & b && !(antes & b)) return atajo
  // Nintendo DS y 3DS (v0.187.0), que no tienen palancas que se pulsen: la derecha cambia de disposición
  if (dosPantallas && ahora & MANDO.R3 && !(antes & MANDO.R3)) return 'disposicion'
  return null
}

/** Botones de los atajos (bits de `pulsadosMando`): mientras se mantienen, no llegan al juego */
const BOTONES_ATAJO = MANDO.SELECT | MANDO.START | MANDO.L1 | MANDO.R1 | MANDO.L2 | MANDO.R2 | MANDO.CENTRAL
/** Select solo: lo que se retiene por si es el principio de un atajo, y el toque que llega si se suelta antes */
export const MS_SELECT_SOLO = 200
export const MS_TOQUE_SELECT = 70

export interface LecturaAtajos {
  /** Atajos que se lanzan en esta lectura */
  atajos: AtajoMando[]
  /** Los botones de los atajos no llegan al juego (hay uno en curso) */
  retener: boolean
  /** Select no llega todavía al juego */
  retenerSelect: boolean
  /** Select llega al juego aunque ya no esté pulsado: el toque corto de un Select solo y breve */
  toqueSelect: boolean
}

/**
 * Atajos del mando con Select (v0.50.0; desde la v0.51.8, revisión del código). En cada lectura recibe lo
 * pulsado (bits de `pulsadosMando`, sin lo que seguía pulsado al seguir) y dice qué atajos lanzar y qué
 * no debe llegar al juego:
 * - Select con Start o con un gatillo (el derecho, avance rápido; el izquierdo, cámara lenta), y el botón central: al momento.
 * - En la DS y la 3DS, Select pulsando la palanca derecha: la disposición siguiente (v0.187.0).
 * - Select con L o con R (guardar y cargar): al soltar. Si mientras se suma otro botón, era una
 *   combinación del juego y le llega entera: L1, R1 y Select es el botón ANALOG de PlayStation. Con L1 y
 *   R1 a la vez tampoco es un atajo.
 * - Select solo: los primeros 200 ms no llega al juego, por si es el principio de un atajo. Si se suelta
 *   antes, el juego recibe un toque corto; mantenido más, o con otro botón del juego, llega como siempre.
 */
export class AtajosMando {
  private antes = 0
  private enCurso = false
  private pendiente: { atajo: 'guardar' | 'cargar'; base: number } | null = null
  /** Desde cuándo está pulsado Select (null, suelto) */
  private selectDesde: number | null = null
  private selectLibre = false
  private toqueHasta = 0

  /** Al seguir: lo de antes ya no cuenta */
  reiniciar(): void {
    this.antes = 0
    this.enCurso = false
    this.pendiente = null
    this.selectDesde = null
    this.selectLibre = false
    this.toqueHasta = 0
  }

  leer(pulsados: number, ahora: number, dosPantallas = false): LecturaAtajos {
    const atajos: AtajoMando[] = []
    const antes = this.antes
    if (pulsados !== antes) {
      this.antes = pulsados
      const nuevos = pulsados & ~antes
      if (nuevos & MANDO.SELECT) {
        this.selectDesde = ahora
        this.selectLibre = true
      }
      // Select con un botón del juego: es del juego, que lo recibe ya
      if (nuevos & ~BOTONES_ATAJO) this.selectLibre = false
      const p = this.pendiente
      if (p) {
        if (nuevos) {
          // Se ha sumado otro botón: era una combinación del juego, que la recibe entera
          this.pendiente = null
          this.enCurso = false
          this.selectLibre = false
        } else if (!(pulsados & MANDO.SELECT) || !(pulsados & (p.atajo === 'guardar' ? MANDO.L1 : MANDO.R1))) {
          this.pendiente = null
          atajos.push(p.atajo)
        }
      } else {
        const atajo = atajoDe(pulsados, antes, dosPantallas)
        if (atajo === 'guardar' || atajo === 'cargar') {
          if (!(pulsados & MANDO.L1 && pulsados & MANDO.R1)) {
            this.pendiente = { atajo, base: pulsados }
            this.enCurso = true
            this.selectLibre = false
          }
        } else if (atajo) {
          atajos.push(atajo)
          this.enCurso = true
          this.selectLibre = false
        }
      }
      if (this.enCurso && !this.pendiente && !(pulsados & BOTONES_ATAJO)) this.enCurso = false
    }
    let retenerSelect = false
    if (pulsados & MANDO.SELECT) {
      retenerSelect = this.selectLibre && this.selectDesde !== null && ahora - this.selectDesde < MS_SELECT_SOLO
    } else if (this.selectDesde !== null) {
      if (this.selectLibre && ahora - this.selectDesde < MS_SELECT_SOLO) this.toqueHasta = ahora + MS_TOQUE_SELECT
      this.selectDesde = null
      this.selectLibre = false
    }
    return { atajos, retener: this.enCurso, retenerSelect, toqueSelect: ahora < this.toqueHasta }
  }
}

/** Palanca táctil de Nintendo 64 (v0.33.0): zona muerta, en fracción del recorrido */
export const PALANCA_MUERTA = 0.08
/** Grados alrededor de las rectas y las diagonales en los que la palanca se queda justo en ellas */
export const PALANCA_IMAN = 8

/**
 * Inclinación de la palanca a partir del desplazamiento del dedo (dx y dy en las mismas unidades que
 * `recorrido`, que es lo que hay que mover para llegar a tope). Devuelve x e y de -1 a 1 (y hacia
 * abajo es positivo). Sin saltos (v0.34.0; en la v0.33.0 los había y la palanca se sentía brusca):
 * - Zona muerta: por debajo, nada; a partir de ella, la inclinación empieza en 0 y llega a 1 en el tope.
 * - Imán: a menos de 8 grados de una recta o de una diagonal se queda exactamente en ella, para poder
 *   ir recto; entre medias, el ángulo se reparte para pasar de una a otra de forma continua.
 */
export function vectorPalanca(dx: number, dy: number, recorrido: number): [number, number] {
  if (recorrido <= 0) return [0, 0]
  const bruto = Math.min(1, Math.hypot(dx, dy) / recorrido)
  if (bruto < PALANCA_MUERTA) return [0, 0]
  const largo = (bruto - PALANCA_MUERTA) / (1 - PALANCA_MUERTA)
  const octavo = Math.PI / 4
  const medio = octavo / 2
  const iman = (PALANCA_IMAN * Math.PI) / 180
  const angulo = Math.atan2(dy, dx)
  const cercano = Math.round(angulo / octavo) * octavo
  const d = angulo - cercano
  // De 0 a «iman», exacto; de «iman» a medio octavo, se estira hasta el medio octavo
  const ajustado = Math.abs(d) <= iman ? 0 : (Math.sign(d) * (Math.abs(d) - iman) * medio) / (medio - iman)
  const final = cercano + ajustado
  const limpio = (v: number) => (Math.abs(v) < 1e-9 ? 0 : v)
  return [limpio(Math.cos(final) * largo), limpio(Math.sin(final) * largo)]
}
