/**
 * Disposición de las dos pantallas de Nintendo DS (v0.17.0, paso 3 del plan de DS).
 *
 * El núcleo da siempre las dos pantallas apiladas (256 x 384: la de arriba y debajo la táctil). La
 * app las recoloca:
 * - «apiladas»: tal cual.
 * - «libro-derecha» y «libro-izquierda»: la consola de lado, como un libro (Hotel Dusk, Last Window,
 *   Brain Training). Cada pantalla se gira un cuarto de vuelta y quedan lado a lado (384 x 256). Con
 *   la táctil a la derecha, la consola se gira a la izquierda (la de arriba queda a la izquierda);
 *   con la táctil a la izquierda, al revés.
 * - «lado» (v0.20.0): una junto a otra, sin girar (512 x 192), la táctil a la derecha.
 * - «grande»: una pantalla grande (256 x 192) y la otra en una miniatura aparte.
 * - «una» (v0.82.1): solo una pantalla, lo más grande posible, y un botón para pasar a la otra.
 *
 * Los toques llegan en coordenadas de la imagen que se ve (0 a 1) y hay que llevarlos a la imagen
 * del núcleo (`aNucleo`), donde la táctil es la mitad de abajo.
 */
export type PantallasDS = 'apiladas' | 'lado' | 'libro-derecha' | 'libro-izquierda' | 'grande' | 'una'
export type PrincipalDS = 'arriba' | 'abajo'
/**
 * Nintendo 3DS (v0.89.0): las mismas sin «libro», y las coloca el propio núcleo (`opcionesPantallas3ds`). «intermedia»
 * (v0.186.0): la grande y, a su derecha y en el centro, la otra, solo una vez y media menor; pensada para un mando
 */
export type Pantallas3ds = Exclude<PantallasDS, 'libro-derecha' | 'libro-izquierda'> | 'intermedia'

/**
 * Nintendo 3DS (v0.89.0): las opciones de Azahar que colocan las dos pantallas. El núcleo dibuja en su lienzo ya con
 * la disposición y lleva los toques a la táctil; en «grande», la otra va arriba a la derecha, a menos de la mitad
 * (abajo están los botones), y en «intermedia», a la derecha en el centro: el núcleo la pone ahí cuando la proporción es
 * menor de 2. Se pueden cambiar con el juego en marcha.
 */
export function opcionesPantallas3ds(d: Pantallas3ds, principal: PrincipalDS): Record<string, string> {
  return {
    citra_layout_option: d === 'lado' ? 'side_by_side' : d === 'grande' || d === 'intermedia' ? 'large_screen' : d === 'una' ? 'single_screen' : 'default',
    citra_swap_screen: cambiaPrincipal(d) && principal === 'abajo' ? 'Bottom' : 'Top',
    citra_large_screen_proportion: d === 'intermedia' ? '1.50' : '2.25',
  }
}

/**
 * Pasar de una disposición a otra con un botón (v0.187.0, petición del usuario). «Solo una» son dos pasos, uno por
 * pantalla, para poder ir de la de arriba a la táctil. Cada juego guarda los suyos (`pasosPantallas`)
 */
export type PasoPantallas = 'apiladas' | 'lado' | 'intermedia' | 'grande' | 'una-arriba' | 'una-abajo'

const PASOS: [PasoPantallas, string][] = [
  ['apiladas', 'Apiladas'],
  ['lado', 'Lado a lado'],
  ['intermedia', 'Intermedia'],
  ['grande', 'Grande y pequeña'],
  ['una-arriba', 'Solo la de arriba'],
  ['una-abajo', 'Solo la táctil'],
]

/** Las consolas con dos pantallas */
export const dosPantallas = (sistema: string): sistema is 'nds' | 'n3ds' => sistema === 'nds' || sistema === 'n3ds'

/** Los pasos que se pueden elegir en cada consola, en el orden en que salen */
export const pasosPosibles = (sistema: 'nds' | 'n3ds') => PASOS.filter(([p]) => sistema === 'n3ds' || p !== 'intermedia')

/** Los del juego o, si no se han elegido, los que van bien con el iPhone así puesto y las dos pantallas por separado */
export function pasosDe(sistema: 'nds' | 'n3ds', elegidos: readonly PasoPantallas[] | undefined, horizontal: boolean): PasoPantallas[] {
  const lista = elegidos ?? [!horizontal ? 'apiladas' : sistema === 'nds' ? 'lado' : 'intermedia', 'una-arriba', 'una-abajo']
  return pasosPosibles(sistema).map(([p]) => p).filter((p) => lista.includes(p))
}

/** El paso siguiente al de ahora; si el de ahora no está en la lista, el primero */
export function siguientePaso(pasos: readonly PasoPantallas[], d: PantallasDS | Pantallas3ds, principal: PrincipalDS): PasoPantallas | null {
  const ahora = d === 'una' ? `una-${principal}` : d
  return pasos.length ? pasos[(pasos.findIndex((p) => p === ahora) + 1) % pasos.length] : null
}

/** La disposición de un juego en el que no se ha elegido ninguna: con el mando enganchado al iPhone, las dos por separado (v0.186.0) */
export function disposicionSola<D extends PantallasDS | Pantallas3ds>(sistema: 'nds' | 'n3ds', general: D, enganchado: boolean): D {
  return enganchado && general === 'apiladas' ? ((sistema === 'nds' ? 'lado' : 'intermedia') as D) : general
}

/** Lo que se guarda en el juego al llegar a un paso: la disposición y cuál es la pantalla principal */
export function valoresDelPaso(sistema: 'nds' | 'n3ds', p: PasoPantallas): { pantallasDS?: PantallasDS; pantallas3ds?: Pantallas3ds; principalDS?: PrincipalDS } {
  const d = p === 'una-arriba' || p === 'una-abajo' ? 'una' : p
  const principalDS: PrincipalDS = p === 'una-abajo' ? 'abajo' : p === 'una-arriba' ? 'arriba' : sistema === 'n3ds' ? 'arriba' : 'abajo'
  return { ...(sistema === 'n3ds' ? { pantallas3ds: d } : { pantallasDS: d as PantallasDS }), principalDS }
}

/**
 * Lo mismo, al pasar con el botón (v0.195.0): la que saldría sola no se guarda. Si no, una vuelta entera con el Kishi dejaba
 * «Intermedia» puesta para siempre, también en vertical y sin mando
 */
export function alPasar(sistema: 'nds' | 'n3ds', p: PasoPantallas, sola: PantallasDS | Pantallas3ds): ReturnType<typeof valoresDelPaso> {
  if (p !== sola) return valoresDelPaso(sistema, p)
  return { ...(sistema === 'n3ds' ? { pantallas3ds: undefined } : { pantallasDS: undefined }), principalDS: undefined }
}

/** Ancho y alto de una pantalla de DS. */
export const ANCHO = 256
export const ALTO = 192

/** Se ve una sola pantalla a tamaño grande (con la otra en miniatura o sin ella) */
export const soloUna = (d: PantallasDS) => d === 'grande' || d === 'una'
/** Hay una pantalla principal, que se puede cambiar por la otra */
export const cambiaPrincipal = (d: PantallasDS | Pantallas3ds) => d === 'intermedia' || soloUna(d)

export const esLibro = (d: PantallasDS | Pantallas3ds) => d === 'libro-derecha' || d === 'libro-izquierda'

/** Tamaño de la imagen que se ve, según la disposición. */
export function tamanoSalida(d: PantallasDS): { ancho: number; alto: number } {
  if (esLibro(d)) return { ancho: ALTO * 2, alto: ANCHO }
  if (soloUna(d)) return { ancho: ANCHO, alto: ALTO }
  if (d === 'lado') return { ancho: ANCHO * 2, alto: ALTO }
  return { ancho: ANCHO, alto: ALTO * 2 }
}

/**
 * Lleva un toque sobre la imagen que se ve (x e y de 0 a 1) a la imagen del núcleo (de 0 a 1, con la
 * táctil en la mitad de abajo). Devuelve null si el toque no cae en la pantalla táctil.
 */
export function aNucleo(d: PantallasDS, principal: PrincipalDS, x: number, y: number): [number, number] | null {
  if (d === 'apiladas') return [x, y]
  if (soloUna(d)) return principal === 'abajo' ? [x, 0.5 + y / 2] : null
  if (d === 'lado') return x < 0.5 ? null : [(x - 0.5) * 2, 0.5 + y / 2]
  // Libro: la imagen mide 384 x 256 y cada mitad es una pantalla girada
  const px = x * ALTO * 2
  const py = y * ANCHO
  if (d === 'libro-derecha') {
    // Táctil en la mitad derecha, girada a la izquierda: u = 256 - y', v = x' - 192
    if (px < ALTO) return null
    return [(ANCHO - py) / ANCHO, (ALTO + (px - ALTO)) / (ALTO * 2)]
  }
  // Táctil en la mitad izquierda, girada a la derecha: u = y', v = 192 - x'
  if (px > ALTO) return null
  return [py / ANCHO, (ALTO + (ALTO - px)) / (ALTO * 2)]
}

/** Dónde está la pantalla táctil en la imagen que se ve (de 0 a 1) y su medida, para llevar la proporción */
export interface ZonaTactil {
  x: number
  y: number
  w: number
  h: number
  ancho: number
  alto: number
  /** DS en «grande» con la de arriba grande: la táctil es la miniatura */
  mini?: boolean
}

/**
 * La pantalla táctil en cada disposición (v0.111.0), para el lápiz del mando. Null si no se ve. Las de la 3DS, como las
 * coloca Azahar: la pequeña de «grande», arriba a la derecha y 2,25 veces menor.
 */
export function zonaTactil(sistema: 'nds' | 'n3ds', d: PantallasDS | Pantallas3ds, principal: PrincipalDS): ZonaTactil | null {
  const tactil3ds = { ancho: 320, alto: 240 }
  if (sistema === 'n3ds') {
    if (d === 'lado') return { x: 400 / 720, y: 0, w: 320 / 720, h: 1, ...tactil3ds }
    if (d === 'grande' && principal === 'arriba') return { x: 400 / 542, y: 0, w: 142 / 542, h: 106 / 240, ...tactil3ds }
    if (d === 'grande') return { x: 0, y: 0, w: 320 / 497, h: 1, ...tactil3ds }
    if (d === 'intermedia' && principal === 'arriba') return { x: 400 / 613, y: 1 / 6, w: 213 / 613, h: 2 / 3, ...tactil3ds }
    if (d === 'intermedia') return { x: 0, y: 0, w: 320 / 586, h: 1, ...tactil3ds }
    if (d === 'una') return principal === 'abajo' ? { x: 0, y: 0, w: 1, h: 1, ...tactil3ds } : null
    return { x: 0.1, y: 0.5, w: 0.8, h: 0.5, ...tactil3ds }
  }
  if (d === 'intermedia') return null
  const normal = { ancho: ANCHO, alto: ALTO }
  const girada = { ancho: ALTO, alto: ANCHO }
  if (d === 'lado') return { x: 0.5, y: 0, w: 0.5, h: 1, ...normal }
  if (d === 'libro-derecha') return { x: 0.5, y: 0, w: 0.5, h: 1, ...girada }
  if (d === 'libro-izquierda') return { x: 0, y: 0, w: 0.5, h: 1, ...girada }
  if (soloUna(d)) return principal === 'abajo' ? { x: 0, y: 0, w: 1, h: 1, ...normal } : d === 'grande' ? { x: 0, y: 0, w: 1, h: 1, ...normal, mini: true } : null
  return { x: 0, y: 0.5, w: 1, h: 0.5, ...normal }
}

/**
 * Pinta las pantallas del núcleo (en `fuente`, 256 x 384) en el lienzo con la disposición elegida.
 * En «grande», la otra pantalla va a `mini` si lo hay.
 */
type Contexto2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

export function componer(ctx: Contexto2D, fuente: CanvasImageSource, d: PantallasDS, principal: PrincipalDS, mini?: Contexto2D | null): void {
  ctx.imageSmoothingEnabled = false
  const pantalla = (c: Contexto2D, cual: PrincipalDS) => c.drawImage(fuente, 0, cual === 'arriba' ? 0 : ALTO, ANCHO, ALTO, 0, 0, ANCHO, ALTO)
  if (d === 'lado') {
    pantalla(ctx, 'arriba')
    ctx.drawImage(fuente, 0, ALTO, ANCHO, ALTO, ANCHO, 0, ANCHO, ALTO)
    return
  }
  if (soloUna(d)) {
    pantalla(ctx, principal)
    if (mini) {
      mini.imageSmoothingEnabled = false
      pantalla(mini, principal === 'arriba' ? 'abajo' : 'arriba')
    }
    return
  }
  // Libro: cada pantalla girada un cuarto de vuelta
  const girada = (cual: PrincipalDS, dx: number, angulo: number, dy: number) => {
    ctx.save()
    ctx.translate(dx, dy)
    ctx.rotate(angulo)
    pantalla(ctx, cual)
    ctx.restore()
  }
  if (d === 'libro-derecha') {
    girada('arriba', 0, -Math.PI / 2, ANCHO)
    girada('abajo', ALTO, -Math.PI / 2, ANCHO)
  } else {
    girada('arriba', ALTO * 2, Math.PI / 2, 0)
    girada('abajo', ALTO, Math.PI / 2, 0)
  }
}

/**
 * Un rectángulo de la imagen que se ve (en píxeles de la salida) y de dónde sale en la imagen del
 * núcleo: coordenadas de 0 a 1 de sus cuatro esquinas (arriba izquierda, arriba derecha, abajo
 * izquierda y abajo derecha). Para pintar con la tarjeta gráfica (v0.31.0).
 */
export interface Cuadro {
  x0: number
  y0: number
  x1: number
  y1: number
  uv: [[number, number], [number, number], [number, number], [number, number]]
}

/**
 * Los rectángulos que forman la imagen que se ve: el fotograma entero si no hay que recolocar nada,
 * o cada pantalla de DS en su sitio (giradas en «libro»). Es la misma colocación que `componer` y que
 * deshace `aNucleo`. En «grande», solo la pantalla grande (la miniatura va aparte).
 */
export function cuadrosDS(d: PantallasDS | null, principal: PrincipalDS, ancho: number, alto: number): Cuadro[] {
  const rect = (x0: number, y0: number, x1: number, y1: number, fuente: (x: number, y: number) => [number, number]): Cuadro => ({
    x0,
    y0,
    x1,
    y1,
    uv: [fuente(x0, y0), fuente(x1, y0), fuente(x0, y1), fuente(x1, y1)],
  })
  // Sin recolocar: el fotograma tal cual
  if (!d || d === 'apiladas' || alto !== ancho * 1.5) return [rect(0, 0, ancho, alto, (x, y) => [x / ancho, y / alto])]
  // v de cada pantalla en la imagen del núcleo (256 x 384): arriba de 0 a 0,5 y abajo de 0,5 a 1
  const v = (cual: PrincipalDS, y: number) => (cual === 'arriba' ? 0 : 0.5) + y / (ALTO * 2)
  if (soloUna(d)) return [rect(0, 0, ANCHO, ALTO, (x, y) => [x / ANCHO, v(principal, y)])]
  if (d === 'lado') {
    return [rect(0, 0, ANCHO, ALTO, (x, y) => [x / ANCHO, v('arriba', y)]), rect(ANCHO, 0, ANCHO * 2, ALTO, (x, y) => [(x - ANCHO) / ANCHO, v('abajo', y)])]
  }
  if (d === 'libro-derecha') {
    // La consola girada a la izquierda: arriba a la izquierda y la táctil a la derecha
    return [
      rect(0, 0, ALTO, ANCHO, (x, y) => [(ANCHO - y) / ANCHO, v('arriba', x)]),
      rect(ALTO, 0, ALTO * 2, ANCHO, (x, y) => [(ANCHO - y) / ANCHO, v('abajo', x - ALTO)]),
    ]
  }
  // Libro con la táctil a la izquierda: la consola girada a la derecha
  return [
    rect(ALTO, 0, ALTO * 2, ANCHO, (x, y) => [y / ANCHO, v('arriba', ALTO * 2 - x)]),
    rect(0, 0, ALTO, ANCHO, (x, y) => [y / ANCHO, v('abajo', ALTO - x)]),
  ]
}
