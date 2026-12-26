/**
 * Mando táctil. Admite varios dedos a la vez y deslizar de un botón a otro (por ejemplo, de B a A).
 * Un dedo que empieza en la cruceta sigue mandando en ella aunque se salga, y su dirección sale del
 * ángulo respecto al centro (ocho direcciones). Para no redibujar React a cada movimiento, el
 * aspecto de pulsado se cambia directamente en los elementos.
 */
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Footprints } from 'lucide-react'
import { useEffect, useRef, type PointerEvent as EventoPuntero, type ReactNode, type RefObject } from 'react'
import { bit, direccionCruceta, vectorPalanca, type NombreBoton } from '../emulador/botones'
import { vibracionActiva } from '../lib/ajustes'
import { ETIQUETAS_SATURN, NOMBRE_BOTON, type BotonAceptar, type BotonCorrer, type BotonMenu } from '../lib/mandoJuego'
import { estiloPieza, type DisposicionPiezas, type Orientacion, type Pieza } from '../lib/disposicionMando'
import { fraccionEn, giroDe, vectorJuego } from '../lib/giro'
import { vibrar } from '../lib/vibracion'

/** El botón de la consola que lleva y su nombre */
type Pedal = [boton: NombreBoton, nombre: string]

interface Props {
  hombros: boolean
  /** X e Y además de A y B, en rombo (Super Nintendo) */
  cuatro?: boolean
  alCambiar: (mascara: number) => void
  /** Cada toque que termina: sirve para activar el sonido en Safari */
  alToque?: () => void
  tactil?: Tactil
  /**
   * Mando para juegos de rol: A grande, B, el botón de menú del juego y los X e Y que sobren. En
   * PlayStation con ✕ para aceptar (`grande` B, v0.74.0), ✕ grande abajo, ○ a la derecha, □ a la
   * izquierda y △ arriba, como en el mando de la consola
   */
  jrpg?: { menu: BotonMenu; extras: ('X' | 'Y' | 'L' | 'B' | 'R')[]; grande?: BotonAceptar }
  /** Cruceta sin diagonales */
  cuatroDirecciones?: boolean
  /** Mega Drive: A, B y C en diagonal (son la Y, la B y la A de libretro) */
  tres?: boolean
  /** Mega Drive con el mando de seis botones (v0.52.2): X, Y y Z encima de A, B y C, y Mode en Select */
  seis?: boolean
  /** Neo Geo (v0.53.0): A, B, C y D en arco (B, A, Y y X de libretro) */
  neogeo?: boolean
  /**
   * Neo Geo (v0.82.1): palanca de recreativa en el sitio de la cruceta. Flotante como la de Nintendo 64, pero da
   * las ocho direcciones de la cruceta y el pomo cae en cada una, como la palanca de una máquina
   */
  arcade?: boolean
  /** Saturn (v0.54.0): A, B y C abajo y X, Y y Z encima, como el mando de seis botones; L y R arriba */
  saturn?: boolean
  /** Nombre de cada botón en la consola (Mega Drive, Master System) */
  etiquetas?: Partial<Record<'A' | 'B' | 'X' | 'Y' | 'START', string>>
  /** Sin Select (Sega) */
  sinSelect?: boolean
  /** Piezas movidas por el usuario (v0.20.0): dónde va cada una y su tamaño */
  colocaciones?: DisposicionPiezas
  /** Orientación del recuadro del juego (con «Girar la pantalla», horizontal): para colocar las piezas */
  orientacion?: Orientacion
  /** Editando la colocación: el mando no manda nada al juego */
  editando?: boolean
  /** Máscara de los botones con turbo: se marcan con una «T» */
  turbo?: number
  /** Correr fijo (modo JRPG): botón debajo de la A que se activa y se desactiva con un toque */
  correr?: { activo: boolean; boton: BotonCorrer; alCambiar: () => void }
  /**
   * Nintendo 64 (v0.32.0): palanca analógica en el sitio de la cruceta, A, B y los cuatro botones C,
   * Z en el hombro izquierdo, R en el derecho y L pequeño donde va Select. La palanca da de -1 a 1.
   */
  n64?: { alPalanca: (x: number, y: number) => void }
  /**
   * PlayStation (v0.37.0): triángulo, círculo, X y cuadrado en el rombo (los sitios de X, A, B e Y de
   * libretro) y dos botones en cada hombro, L2 y L1 a la izquierda y R1 y R2 a la derecha
   */
  psx?: boolean
  /**
   * PlayStation con las palancas activadas (v0.38.0): la izquierda en el sitio de la cruceta (flotante,
   * como la de la N64) y la derecha sobre los botones. Un toque corto en una palanca es L3 o R3.
   */
  palancasPsx?: { alMover: (lado: Lado, x: number, y: number) => void }
  /** PlayStation 2 (v0.59.0): la cruceta se queda y la palanca izquierda va aparte, como la derecha */
  ps2?: boolean
  /**
   * GameCube: la palanca principal aparte (como la izquierda de PlayStation 2) y grande, una cruceta
   * pequeña, la palanca C a la derecha, A grande con B, X e Y alrededor, L a la izquierda y Z y R a la
   * derecha. Necesita `palancasPsx` para las dos palancas
   */
  gc?: boolean
  /**
   * Dreamcast (v0.87.0): la palanca aparte y grande arriba a la izquierda con la cruceta debajo, como en su mando, y
   * los cuatro botones en rombo con sus nombres (`etiquetas`). Necesita `palancasPsx` para la palanca
   */
  dc?: boolean
  /**
   * PSP (v0.88.0): los cuatro botones con los símbolos de la PlayStation, L y R sueltos, la cruceta arriba a la
   * izquierda y la palanca debajo, como en la consola. Necesita `palancasPsx` para la palanca
   */
  psp?: boolean
  /**
   * Nintendo 3DS (v0.89.0): el botón deslizante (la palanca) arriba a la izquierda con la cruceta debajo, y A, B, X e
   * Y a la derecha, como en la consola. Necesita `palancasPsx` para la palanca
   */
  n3ds?: boolean
  /**
   * Para conducir girando el iPhone (v0.160.0): acelerador y freno grandes, uno para cada pulgar, y los demás botones,
   * pequeños. Sin palancas: la izquierda es el propio iPhone. En la Nintendo 64, que no tiene otra cosa para los menús, sigue
   */
  conducir?: { acelerar: Pedal; frenar: Pedal; otros: [NombreBoton, string][] }
  /** PS Vita (v0.94.0): como la PlayStation 2, con L y R sencillos */
  vita?: boolean
}

/** Palanca: 0, la izquierda (o la única, en N64); 1, la derecha (PlayStation) */
type Lado = 0 | 1

/** Un toque en una palanca de menos de este tiempo y sin moverla apenas es pulsarla (L3 o R3) */
const TOQUE_PALANCA_MS = 250
const TOQUE_PALANCA_MOVIMIENTO = 0.15
/** Lo que dura pulsado L3 o R3 tras un toque */
const PULSACION_PALANCA_MS = 120

interface Dedo {
  cruceta: boolean
  /** El dedo empezó en una palanca: la mueve aunque se salga */
  palanca?: Lado
  /** Cuándo empezó y cuánto se ha movido como mucho, en radios (para el toque de L3 y R3) */
  inicio?: number
  movido?: number
  /** Palanca flotante (v0.33.0): donde se apoyó el pulgar, que hace de centro */
  centro?: [number, number]
  mascara: number
  /** El dedo empezó en la imagen de una consola táctil: hace de lápiz */
  tactil?: boolean
  /** Botón de acción (correr): actúa al tocarlo, no se mantiene */
  accion?: boolean
}

/** La cruceta recoge los toques hasta un 25 % más allá de su dibujo: el pulgar no siempre cae dentro. */
const CRUCETA_AMPLIADA = 1.25

/** La palanca llega a tope a este tanto del radio de su dibujo: no hace falta llevar el dedo al borde */
const PALANCA_TOPE = 0.7
/**
 * Palanca flotante (v0.33.0, pedida por el usuario): el pulgar puede apoyarse en cualquier punto de
 * una zona amplia alrededor de la palanca, y ese punto hace de centro. La zona, en radios de la
 * palanca desde su centro: hasta 1,5 a la derecha, 1,8 por encima y sin límite a la izquierda y abajo
 * (los botones que caigan dentro mandan sobre ella).
 */
const ZONA_DERECHA = 1.5
const ZONA_ARRIBA = 1.8
/** Y hasta 2,5 radios a la izquierda y abajo (v0.36.0: antes sin límite, tomaba toques de otras piezas) */
const ZONA_RESTO = 2.5
/** Lo que se mueve el pomo a tope, en su propio tamaño: hasta el borde del aro (pomo del 46 %) */
const RECORRIDO_POMO = (50 - 23) / 46

/** Pantalla táctil (Nintendo DS): el lienzo y a quién avisar del toque (0 a 1 sobre la imagen, o null) */
export interface Tactil {
  lienzo: RefObject<HTMLCanvasElement | null>
  alTocar: (x: number | null, y?: number) => void
}

const BRAZOS: [NombreBoton, string][] = [
  ['ARRIBA', 'arriba'],
  ['ABAJO', 'abajo'],
  ['IZQUIERDA', 'izquierda'],
  ['DERECHA', 'derecha'],
]

/**
 * Botones de PlayStation (v0.37.0): formas geométricas de trazo, en el color del texto del tema (sin
 * los colores de la consola). Van en los sitios de X, A, B e Y del rombo, que son los de libretro.
 */
const trazo = { fill: 'none', stroke: 'currentColor', strokeWidth: 2.4, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const }
const SIMBOLOS_PSX: [NombreBoton, string, string, ReactNode][] = [
  ['X', 'x', 'Triángulo', <svg key="t" viewBox="0 0 24 24" width="46%" height="46%" aria-hidden><path d="M12 4.5 20.5 19h-17z" {...trazo} /></svg>],
  ['A', 'a', 'Círculo', <svg key="c" viewBox="0 0 24 24" width="46%" height="46%" aria-hidden><circle cx="12" cy="12" r="7.5" {...trazo} /></svg>],
  ['B', 'b', 'Equis', <svg key="x" viewBox="0 0 24 24" width="46%" height="46%" aria-hidden><path d="m5.5 5.5 13 13m0-13-13 13" {...trazo} /></svg>],
  ['Y', 'y', 'Cuadrado', <svg key="q" viewBox="0 0 24 24" width="46%" height="46%" aria-hidden><rect x="5.5" y="5.5" width="13" height="13" rx="0.5" {...trazo} /></svg>],
]

/** Botones C de Nintendo 64, en cruz encima de A y B */
/** Neo Geo (v0.53.0): botón de libretro, clase y letra en la consola */
/** GameCube: A grande en el centro, B abajo a su izquierda, X a la derecha e Y arriba */
const GAMECUBE: [NombreBoton, string][] = [
  ['Y', 'y'],
  ['X', 'x'],
  ['B', 'b'],
  ['A', 'a'],
]

const NEOGEO: [NombreBoton, string, string][] = [
  ['B', 'ng-a', 'A'],
  ['A', 'ng-b', 'B'],
  ['Y', 'ng-c', 'C'],
  ['X', 'ng-d', 'D'],
]

/**
 * Saturn (v0.54.0): botón de libretro, clase (los sitios del mando de seis botones de la Mega Drive) y
 * letra en la consola. Yabause lee A, B y C en B, A y R de libretro, y X, Y y Z en Y, X y L
 */
const SATURN: [NombreBoton, string, string][] = [
  ['Y', 'md-x', 'X'],
  ['X', 'md-y', 'Y'],
  ['L', 'md-z', 'Z'],
  ['B', 'y', 'A'],
  ['A', 'b', 'B'],
  ['R', 'a', 'C'],
]

const BOTONES_C: [NombreBoton, string, string, typeof ChevronUp][] = [
  ['C_ARRIBA', 'c-arriba', 'C arriba', ChevronUp],
  ['C_IZQUIERDA', 'c-izquierda', 'C izquierda', ChevronLeft],
  ['C_DERECHA', 'c-derecha', 'C derecha', ChevronRight],
  ['C_ABAJO', 'c-abajo', 'C abajo', ChevronDown],
]

export function Mando({ hombros, cuatro, alCambiar, alToque, tactil, jrpg, cuatroDirecciones, correr, turbo = 0, colocaciones, orientacion = 'vertical', editando, tres, seis, neogeo, arcade, saturn, etiquetas, sinSelect, n64, psx, palancasPsx, ps2, gc, dc, psp, n3ds, vita, conducir }: Props) {
  // Lo que pone en cada botón: el nombre de la consola o, si no, el de libretro
  const nombre = (b: NombreBoton) => (saturn ? ETIQUETAS_SATURN[b] : etiquetas?.[b as 'A']) ?? (b === 'START' ? 'Start' : b)
  // Los botones para conducir: el símbolo de la PlayStation, la flecha de la Nintendo 64 o la letra
  const dibujo = (b: NombreBoton, letra: string): ReactNode => {
    const Flecha = BOTONES_C.find(([c]) => c === b)?.[3]
    if (Flecha) return <Flecha size={20} />
    return ((psx || psp || vita) && SIMBOLOS_PSX.find(([c]) => c === b)?.[3]) || letra
  }
  // Atributos de cada pieza: su nombre (para el editor) y, si se ha movido, su sitio y su tamaño
  const pieza = (p: Pieza) => ({ 'data-pieza': p, style: colocaciones?.[p] ? (estiloPieza(colocaciones[p]!, orientacion) as React.CSSProperties) : undefined })
  const raiz = useRef<HTMLDivElement>(null)
  const cruceta = useRef<HTMLDivElement>(null)
  const dedos = useRef(new Map<number, Dedo>())
  const mascara = useRef(0)
  const alCambiarRef = useRef(alCambiar)
  alCambiarRef.current = alCambiar
  const cuatroRef = useRef(cuatroDirecciones)
  cuatroRef.current = cuatroDirecciones
  const palancaDer = useRef<HTMLDivElement>(null)
  const palancaIzq = useRef<HTMLDivElement>(null)
  /** La palanca izquierda va aparte y la cruceta se queda (PlayStation 2, GameCube, Dreamcast, PSP y 3DS) */
  const ps2Ref = useRef(ps2 || gc || !!dc || !!psp || !!n3ds || !!vita)
  ps2Ref.current = ps2 || gc || !!dc || !!psp || !!n3ds || !!vita
  const pomos = [useRef<HTMLSpanElement>(null), useRef<HTMLSpanElement>(null)] as const
  const aros = [useRef<HTMLSpanElement>(null), useRef<HTMLSpanElement>(null)] as const
  const n64Ref = useRef(n64)
  n64Ref.current = n64
  const palancasRef = useRef(palancasPsx)
  palancasRef.current = palancasPsx
  // Al perder el foco se usa el de ahora (v0.94.1): el del primer dibujado, sin el juego cargado, no levantaba el lápiz
  const tactilRef = useRef(tactil)
  tactilRef.current = tactil
  const arcadeRef = useRef(arcade)
  arcadeRef.current = arcade
  /** Hay palanca en el sitio de la cruceta: Nintendo 64, PlayStation con las palancas o la de recreativa */
  const conPalanca = () => !!n64Ref.current || !!palancasRef.current || !!arcadeRef.current
  /** Botones pulsados un momento por un toque en una palanca (L3 y R3) */
  const pulsacionPalanca = useRef(0)

  /** Centro de una palanca en su sitio, su radio en pantalla y lo que mide un píxel suyo en pantalla */
  const geometriaPalanca = (lado: Lado = 0) => {
    const el = lado === 0 ? (ps2Ref.current ? palancaIzq.current : cruceta.current) : palancaDer.current
    if (!el) return null
    const r = el.getBoundingClientRect()
    return { el, cx: r.left + r.width / 2, cy: r.top + r.height / 2, radio: r.width / 2, factor: el.offsetWidth ? r.width / el.offsetWidth : 1 }
  }

  /** El punto cae en la zona de la palanca flotante (medido en el juego, por si la pantalla va girada) */
  const enZonaPalanca = (x: number, y: number) => {
    const g = geometriaPalanca()
    if (!g) return false
    const [dx, dy] = vectorJuego(x - g.cx, y - g.cy, giroDe(g.el))
    return dx <= g.radio * ZONA_DERECHA && dy >= -g.radio * ZONA_ARRIBA && dx >= -g.radio * ZONA_RESTO && dy <= g.radio * ZONA_RESTO
  }

  /**
   * Mueve la palanca de Nintendo 64 (o la suelta, sin dedo). El centro es donde se apoyó el pulgar: el
   * dibujo va allí mientras dura el toque (palanca flotante, v0.33.0) y vuelve a su sitio al soltar.
   */
  const moverPalanca = (lado: Lado, d?: Dedo, x?: number, y?: number) => {
    const g = geometriaPalanca(lado)
    const aro = aros[lado]
    const pomo = pomos[lado]
    let vx = 0
    let vy = 0
    if (g && d?.centro && x !== undefined && y !== undefined) {
      const giro = giroDe(g.el)
      // Con la pantalla girada, la dirección se mide en el juego, no en el iPhone
      const [dx, dy] = vectorJuego(x - d.centro[0], y - d.centro[1], giro)
      ;[vx, vy] = vectorPalanca(dx, dy, g.radio * PALANCA_TOPE)
      d.movido = Math.max(d.movido ?? 0, Math.hypot(dx, dy) / g.radio)
      const [ox, oy] = vectorJuego(d.centro[0] - g.cx, d.centro[1] - g.cy, giro)
      if (aro.current) aro.current.style.transform = `translate(${(ox / g.factor).toFixed(1)}px, ${(oy / g.factor).toFixed(1)}px)`
      if (arcadeRef.current) {
        // Las direcciones de la cruceta, con sus márgenes; el pomo va a tope en la que toca
        d.mascara = direccionCruceta(dx / g.radio, dy / g.radio, d.mascara)
        const eje = (mas: NombreBoton, menos: NombreBoton) => (d.mascara & bit(mas) ? 1 : 0) - (d.mascara & bit(menos) ? 1 : 0)
        ;[vx, vy] = [eje('DERECHA', 'IZQUIERDA'), eje('ABAJO', 'ARRIBA')]
        if (vx && vy) [vx, vy] = [vx * Math.SQRT1_2, vy * Math.SQRT1_2]
      }
    } else if (aro.current) aro.current.style.transform = ''
    if (pomo.current) {
      pomo.current.style.transform = vx || vy ? `translate(${(vx * RECORRIDO_POMO * 100).toFixed(1)}%, ${(vy * RECORRIDO_POMO * 100).toFixed(1)}%)` : ''
      pomo.current.classList.toggle('pulsado', !!(vx || vy))
    }
    if (palancasRef.current) palancasRef.current.alMover(lado, vx, vy)
    else if (lado === 0) n64Ref.current?.alPalanca(vx, vy)
  }

  /** Suelta una palanca; si ha sido un toque corto sin moverla, la pulsa un momento (L3 o R3) */
  const soltarPalanca = (lado: Lado, d?: Dedo) => {
    moverPalanca(lado)
    if (!palancasRef.current || !d?.inicio || performance.now() - d.inicio > TOQUE_PALANCA_MS || (d.movido ?? 0) > TOQUE_PALANCA_MOVIMIENTO) return
    const b = bit(lado === 0 ? 'L3' : 'R3')
    pulsacionPalanca.current |= b
    recalcular()
    window.setTimeout(() => {
      pulsacionPalanca.current &= ~b
      recalcular()
    }, PULSACION_PALANCA_MS)
  }

  const pintar = (m: number) => {
    const r = raiz.current
    if (!r) return
    r.querySelectorAll<HTMLElement>('[data-boton]').forEach((el) => {
      const b = el.dataset.boton as NombreBoton
      el.classList.toggle('pulsado', (m & bit(b)) !== 0)
    })
  }

  const recalcular = () => {
    let m = pulsacionPalanca.current
    for (const d of dedos.current.values()) m |= d.mascara
    if (m !== mascara.current) {
      // Vibración breve solo al pulsar un botón nuevo, no al soltar
      if (m & ~mascara.current && vibracionActiva()) vibrar()
      mascara.current = m
      pintar(m)
      alCambiarRef.current(m)
    }
  }

  const desdeCruceta = (x: number, y: number, anterior = 0) => {
    const el = cruceta.current
    if (!el) return 0
    const r = el.getBoundingClientRect()
    const radio = r.width / 2
    // Con la pantalla girada, la dirección se mide en el juego, no en el iPhone
    const [dx, dy] = vectorJuego(x - (r.left + r.width / 2), y - (r.top + r.height / 2), giroDe(el))
    return direccionCruceta(dx / radio, dy / radio, anterior, !!cuatroRef.current)
  }

  /** El punto cae cerca de la cruceta, aunque sea fuera de su dibujo */
  const cercaDeLaCruceta = (x: number, y: number) => {
    const r = cruceta.current?.getBoundingClientRect()
    if (!r) return false
    const radio = r.width / 2
    return Math.hypot(x - (r.left + radio), y - (r.top + r.height / 2)) <= radio * CRUCETA_AMPLIADA
  }

  const enLaImagen = (x: number, y: number): [number, number] | null => {
    const el = tactil?.lienzo.current
    if (!el) return null
    const [fx, fy] = fraccionEn(el, x, y)
    return fx < 0 || fx > 1 || fy < 0 || fy > 1 ? null : [fx, fy]
  }

  const bajoElDedo = (x: number, y: number): Dedo => {
    const el = document.elementFromPoint(x, y)
    if (!el || !raiz.current?.contains(el)) return { cruceta: false, mascara: 0 }
    if (conPalanca()) {
      const ocupada = (lado: Lado) => [...dedos.current.values()].some((d) => d.palanca === lado)
      const empezar = (lado: Lado): Dedo => (ocupada(lado) ? { cruceta: false, mascara: 0 } : { cruceta: false, palanca: lado, mascara: 0, centro: [x, y], inicio: performance.now(), movido: 0 })
      // Palanca derecha (PlayStation): el dedo empieza en ella o muy cerca, sin caer en un botón
      if (palancasRef.current) {
        const g = geometriaPalanca(1)
        const boton = (el as HTMLElement).closest<HTMLElement>('[data-boton]')
        if (g && (palancaDer.current?.contains(el) || (!boton && Math.hypot(x - g.cx, y - g.cy) <= g.radio * CRUCETA_AMPLIADA))) return empezar(1)
      }
      // PlayStation 2 (v0.59.0): la izquierda, como la derecha, en su pieza o muy cerca; la cruceta sigue siendo cruceta
      if (ps2Ref.current) {
        const g = geometriaPalanca(0)
        const boton = (el as HTMLElement).closest<HTMLElement>('[data-boton]')
        if (g && (palancaIzq.current?.contains(el) || (!boton && !cruceta.current?.contains(el) && Math.hypot(x - g.cx, y - g.cy) <= g.radio * CRUCETA_AMPLIADA))) return empezar(0)
      } else {
        // Palanca flotante: en la palanca o en su zona, salvo que el dedo caiga en un botón u otra pieza.
        // Un solo dedo la lleva: un segundo dedo en la zona no se la quita al primero (v0.36.0)
        const otraPieza = (el as HTMLElement).closest<HTMLElement>('[data-boton], [data-pieza]')
        const enPalanca = cruceta.current?.contains(el) || ((!otraPieza || otraPieza === raiz.current) && enZonaPalanca(x, y))
        if (enPalanca) return empezar(0)
      }
    }
    if (cruceta.current?.contains(el)) return { cruceta: true, mascara: desdeCruceta(x, y) }
    if ((el as HTMLElement).closest('[data-accion]')) return { cruceta: false, mascara: 0, accion: true }
    const boton = (el as HTMLElement).closest<HTMLElement>('[data-boton]')
    if (boton) return { cruceta: false, mascara: bit(boton.dataset.boton as NombreBoton) }
    if (enLaImagen(x, y)) return { cruceta: false, mascara: 0, tactil: true }
    if (cercaDeLaCruceta(x, y)) return { cruceta: true, mascara: desdeCruceta(x, y) }
    return { cruceta: false, mascara: 0 }
  }

  /** Posición del lápiz, limitada a la imagen aunque el dedo se salga */
  const tocar = (x: number, y: number) => {
    const el = tactil?.lienzo.current
    if (!el) return
    const [fx, fy] = fraccionEn(el, x, y)
    tactil?.alTocar(Math.min(1, Math.max(0, fx)), Math.min(1, Math.max(0, fy)))
  }

  const alBajar = (e: EventoPuntero) => {
    e.preventDefault()
    if (editando) return
    const d = bajoElDedo(e.clientX, e.clientY)
    dedos.current.set(e.pointerId, d)
    if (d.tactil) tocar(e.clientX, e.clientY)
    if (d.palanca !== undefined) moverPalanca(d.palanca, d, e.clientX, e.clientY)
    if (d.accion) {
      correr?.alCambiar()
      if (vibracionActiva()) vibrar()
    }
    recalcular()
  }

  const alMover = (e: EventoPuntero) => {
    const d = dedos.current.get(e.pointerId)
    if (!d) return
    e.preventDefault()
    if (d.tactil) {
      tocar(e.clientX, e.clientY)
      return
    }
    if (d.palanca !== undefined) {
      moverPalanca(d.palanca, d, e.clientX, e.clientY)
      if (arcadeRef.current) recalcular()
      return
    }
    if (d.accion) return
    if (d.cruceta) d.mascara = desdeCruceta(e.clientX, e.clientY, d.mascara)
    else {
      const nuevo = bajoElDedo(e.clientX, e.clientY)
      // Deslizar desde un botón hasta la cruceta no la toma: la cruceta es de quien empieza en ella
      d.mascara = nuevo.cruceta || nuevo.palanca !== undefined ? 0 : nuevo.mascara
    }
    recalcular()
  }

  const alSubir = (e: EventoPuntero) => {
    const d = dedos.current.get(e.pointerId)
    if (!dedos.current.delete(e.pointerId)) return
    if (d?.tactil) tactil?.alTocar(null)
    if (d?.palanca !== undefined) soltarPalanca(d.palanca, d)
    recalcular()
    alToque?.()
  }

  // Los botones con turbo llevan su marca
  useEffect(() => {
    raiz.current?.querySelectorAll<HTMLElement>('[data-boton]').forEach((el) => {
      el.classList.toggle('turbo', (turbo & bit(el.dataset.boton as NombreBoton)) !== 0)
    })
  })

  // Si la app pasa a segundo plano con un dedo puesto, se sueltan todos los botones
  useEffect(() => {
    const soltar = () => {
      const lados = new Set([...dedos.current.values()].flatMap((d) => (d.palanca === undefined ? [] : [d.palanca])))
      // El lápiz de la DS también se levanta (v0.43.2): se quedaba apoyado en la pantalla táctil
      if ([...dedos.current.values()].some((d) => d.tactil)) tactilRef.current?.alTocar(null)
      dedos.current.clear()
      for (const lado of lados) moverPalanca(lado)
      recalcular()
    }
    window.addEventListener('blur', soltar)
    document.addEventListener('visibilitychange', soltar)
    return () => {
      window.removeEventListener('blur', soltar)
      document.removeEventListener('visibilitychange', soltar)
    }
  }, [])

  // Del mando para juegos de rol: el botón de menú del juego y «Correr»
  const botonMenu = (b: BotonMenu) => (
    <span data-boton={b} className="control menu" role="button" aria-label={`Menú del juego (${b === 'SELECT' ? NOMBRE_BOTON.SELECT : nombre(b)})`}>
      <span className="leyenda">Menú</span>
      <span className="letra">{b === 'SELECT' ? NOMBRE_BOTON.SELECT : nombre(b)}</span>
    </span>
  )
  const botonCorrer = correr && (
    <span
      data-accion="correr"
      className={`control correr ${correr.activo ? 'activo' : ''}`}
      role="button"
      aria-label={`Correr con ${nombre(correr.boton)} fijo`}
      aria-pressed={correr.activo}
    >
      <Footprints size={15} strokeWidth={2.2} />
      <span>{correr.activo ? `${nombre(correr.boton)} fijo` : 'Correr'}</span>
    </span>
  )

  return (
    <div
      ref={raiz}
      className={`mando ${editando ? 'editando' : ''}`}
      onPointerDown={alBajar}
      onPointerMove={alMover}
      onPointerUp={alSubir}
      onPointerCancel={alSubir}
      onContextMenu={(e) => e.preventDefault()}
      data-testid="mando"
    >
      {n64 || arcade || (palancasPsx && !conducir && !ps2 && !gc && !dc && !psp && !n3ds && !vita) ? (
        <div ref={cruceta} className={`control cruceta palanca ${arcade ? 'arcade' : ''}`} aria-label={palancasPsx ? 'Palanca izquierda' : 'Palanca'} data-testid="palanca" {...pieza('cruceta')}>
          <span ref={aros[0]} className="aro">
            <span ref={pomos[0]} className="pomo" />
          </span>
        </div>
      ) : (
        <div ref={cruceta} className="control cruceta" aria-label="Cruceta" {...pieza('cruceta')}>
          {BRAZOS.map(([b, clase]) => (
            <span key={b} data-boton={b} className={`brazo ${clase}`} />
          ))}
          <span className="centro" />
        </div>
      )}

      {conducir ? (
        <div className="otros-botones" {...pieza('botones')}>
          {conducir.otros.map(([b, letra]) => (
            <span key={b} data-boton={b} className="control" role="button" aria-label={letra}>
              {dibujo(b, letra)}
            </span>
          ))}
        </div>
      ) : n64 ? (
        <div className="botones-accion n64" {...pieza('botones')}>
          {BOTONES_C.map(([b, clase, etiqueta, Icono]) => (
            <span key={b} data-boton={b} className={`control c ${clase}`} role="button" aria-label={etiqueta}>
              <Icono size={18} strokeWidth={2.6} />
            </span>
          ))}
          <span data-boton="B" className="control b" role="button" aria-label="B">
            B
          </span>
          <span data-boton="A" className="control a" role="button" aria-label="A">
            A
          </span>
        </div>
      ) : neogeo ? (
        // Neo Geo (v0.53.0): A, B, C y D en arco, subiendo hacia la derecha; cada uno con su color en el
        // tema Recreativa. FinalBurn Neo los lee por su sitio: A y B abajo (B y A de libretro), C y D arriba
        <div className="botones-accion neogeo" {...pieza('botones')}>
          {NEOGEO.map(([b, clase, letra]) => (
            <span key={b} data-boton={b} className={`control ${clase}`} role="button" aria-label={letra}>
              {letra}
            </span>
          ))}
        </div>
      ) : gc ? (
        // GameCube: A grande donde descansa el pulgar, B abajo a su izquierda, X a la derecha e Y arriba
        <div className="botones-accion gc" {...pieza('botones')}>
          {GAMECUBE.map(([b, clase]) => (
            <span key={b} data-boton={b} className={`control ${clase}`} role="button" aria-label={b}>
              {b}
            </span>
          ))}
        </div>
      ) : saturn && jrpg ? (
        // Saturn para juegos de rol (v0.111.0): A o C grande para aceptar, B para cancelar y el resto, pequeños
        <div className={`botones-accion jrpg saturn-rol ${jrpg.extras.length > 3 ? 'con-cuatro' : ''}`} {...pieza('botones')}>
          {jrpg.extras.map((b, i) => (
            <span key={b} data-boton={b} className={`control extra e${i}`} role="button" aria-label={nombre(b)}>
              {nombre(b)}
            </span>
          ))}
          {botonMenu(jrpg.menu)}
          <span data-boton="A" className="control b" role="button" aria-label={nombre('A')}>
            {nombre('A')}
          </span>
          <span data-boton={jrpg.grande} className="control a" role="button" aria-label={nombre(jrpg.grande ?? 'B')}>
            {nombre(jrpg.grande ?? 'B')}
          </span>
          {botonCorrer}
        </div>
      ) : saturn ? (
        // Saturn (v0.54.0): los sitios del mando de seis botones de la Mega Drive
        <div className="botones-accion tres seis saturn" {...pieza('botones')}>
          {SATURN.map(([b, clase, letra]) => (
            <span key={b} data-boton={b} className={`control ${clase}`} role="button" aria-label={letra}>
              {letra}
            </span>
          ))}
        </div>
      ) : jrpg ? (
        <div className={`botones-accion jrpg ${jrpg.grande === 'B' ? 'grande-b' : ''}`} {...pieza('botones')}>
          {jrpg.extras.map((b) => (
            <span key={b} data-boton={b} className={`control ${b.toLowerCase()}`} role="button" aria-label={nombre(b)}>
              {nombre(b)}
            </span>
          ))}
          {botonMenu(jrpg.menu)}
          <span data-boton="B" className="control b" role="button" aria-label={nombre('B')}>
            {nombre('B')}
          </span>
          <span data-boton="A" className="control a" role="button" aria-label={nombre('A')}>
            {nombre('A')}
          </span>
          {botonCorrer}
        </div>
      ) : (
      <div className={`botones-accion ${cuatro ? 'cuatro' : ''} ${tres ? 'tres' : ''} ${tres && seis ? 'seis' : ''}`} {...pieza('botones')}>
        {tres && seis && (
          <>
            {/* Genesis Plus GX lee X, Y y Z en L, X y R de libretro */}
            <span data-boton="L" className="control md-x" role="button" aria-label="X">
              X
            </span>
            <span data-boton="X" className="control md-y" role="button" aria-label="Y">
              Y
            </span>
            <span data-boton="R" className="control md-z" role="button" aria-label="Z">
              Z
            </span>
          </>
        )}
        {tres && (
          <span data-boton="Y" className="control y" role="button" aria-label={nombre('Y')}>
            {nombre('Y')}
          </span>
        )}
        {psx || psp || vita ? (
          <>
            {SIMBOLOS_PSX.map(([b, clase, etiqueta, simbolo]) => (
              <span key={b} data-boton={b} className={`control ${clase} simbolo`} role="button" aria-label={etiqueta}>
                {simbolo}
              </span>
            ))}
          </>
        ) : (
          <>
            {cuatro && (
              <>
                <span data-boton="X" className="control x" role="button" aria-label={nombre('X')}>
                  {nombre('X')}
                </span>
                <span data-boton="Y" className="control y" role="button" aria-label={nombre('Y')}>
                  {nombre('Y')}
                </span>
              </>
            )}
            <span data-boton="B" className="control b" role="button" aria-label={nombre('B')}>
              {nombre('B')}
            </span>
            <span data-boton="A" className="control a" role="button" aria-label={nombre('A')}>
              {nombre('A')}
            </span>
          </>
        )}
      </div>
      )}

      {!conducir && palancasPsx && (ps2 || gc || dc || psp || n3ds || vita) && (
        <div ref={palancaIzq} className="control palanca-izquierda palanca" aria-label={gc || dc || psp || n3ds ? 'Palanca' : 'Palanca izquierda'} data-testid="palanca-izquierda" {...pieza('palancaIzq')}>
          <span ref={aros[0]} className="aro">
            <span ref={pomos[0]} className="pomo" />
          </span>
        </div>
      )}

      {!conducir && palancasPsx && !dc && !psp && !n3ds && (
        <div ref={palancaDer} className="control palanca-derecha palanca" aria-label={gc ? 'Palanca C' : 'Palanca derecha'} data-testid="palanca-derecha" {...pieza('palanca')}>
          <span ref={aros[1]} className="aro">
            <span ref={pomos[1]} className="pomo">
              {gc && 'C'}
            </span>
          </span>
        </div>
      )}

      {conducir &&
        (['frenar', 'acelerar'] as const).map((p) => (
          <span key={p} data-boton={conducir[p][0]} className={`control pedal ${p}`} role="button" aria-label={p === 'acelerar' ? 'Acelerar' : 'Frenar'} {...pieza(p)}>
            <span className="letra">{dibujo(...conducir[p])}</span>
            <span className="leyenda">{p === 'acelerar' ? 'Acelerar' : 'Frenar'}</span>
          </span>
        ))}

      {hombros && (
        <>
          {psx ? (
            <span className="control hombro l doble" aria-label="L2 y L1" {...pieza('l')}>
              <span data-boton="L2" className="control" role="button" aria-label="L2">
                L2
              </span>
              <span data-boton="L" className="control" role="button" aria-label="L1">
                L1
              </span>
            </span>
          ) : n64 ? (
            <span data-boton="Z" className="control hombro l" role="button" aria-label="Z" {...pieza('l')}>
              Z
            </span>
          ) : saturn ? (
            <span data-boton="L2" className="control hombro l" role="button" aria-label="L" {...pieza('l')}>
              L
            </span>
          ) : (
            <span data-boton="L" className="control hombro l" role="button" aria-label="L" {...pieza('l')}>
              L
            </span>
          )}
          {psx ? (
            <span className="control hombro r doble" aria-label="R1 y R2" {...pieza('r')}>
              <span data-boton="R" className="control" role="button" aria-label="R1">
                R1
              </span>
              <span data-boton="R2" className="control" role="button" aria-label="R2">
                R2
              </span>
            </span>
          ) : saturn ? (
            <span data-boton="R2" className="control hombro r" role="button" aria-label="R" {...pieza('r')}>
              R
            </span>
          ) : gc ? (
            // GameCube: Z encima de R en el mando; aquí, junto a R y hacia dentro
            <span className="control hombro r doble" aria-label="Z y R" {...pieza('r')}>
              <span data-boton="Z" className="control" role="button" aria-label="Z">
                Z
              </span>
              <span data-boton="R" className="control" role="button" aria-label="R">
                R
              </span>
            </span>
          ) : (
            <span data-boton="R" className="control hombro r" role="button" aria-label="R" {...pieza('r')}>
              R
            </span>
          )}
        </>
      )}

      {n64 && (
        <span data-boton="L" className="control pequeno select" role="button" aria-label="L" {...pieza('select')}>
          L
        </span>
      )}
      {!sinSelect && (
        <span data-boton="SELECT" className="control pequeno select" role="button" aria-label={seis ? 'Mode' : 'Select'} {...pieza('select')}>
          {seis ? 'MODE' : 'SELECT'}
        </span>
      )}
      <span data-boton="START" className="control pequeno start" role="button" aria-label={nombre('START')} {...pieza('start')}>
        {nombre('START').toUpperCase()}
      </span>
    </div>
  )
}
