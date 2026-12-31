/**
 * Efecto retro (v0.205.0, petición del usuario: «que se vea como se veía originalmente»). Un solo interruptor en lugar de
 * los cuatro filtros con tres intensidades de antes, que en las consolas de 3D no pintaban nada.
 *
 * - Consolas de sobremesa: una tele de tubo. Una línea por cada fila del juego y unas 240 en las que dibujan a más
 *   resolución (la mitad de una imagen entrelazada, lo que se veía en una tele), los puntos de color, los bordes algo más
 *   oscuros y las esquinas redondeadas.
 * - Portátiles: la rejilla de su pantalla. En la 3DS y la PS Vita no se ofrece: sus puntos ya eran tan finos que no se veían.
 *
 * Es una imagen fija, transparente, encima de la del juego: se calcula una vez, al abrir o al girar, y no toca lo que
 * dibuja el juego. Se hace punto a punto de la pantalla del iPhone, repartiendo cada línea entre los puntos que pisa: con
 * degradados de CSS del tamaño de un punto del juego, las líneas finas salían desiguales (muaré).
 */
import type { Sistema } from './sistemas'

export type TipoRetro = 'lcd' | 'tele'

const PORTATILES: readonly Sistema[] = ['gb', 'gbc', 'gba', 'gg', 'nds', 'psp']
const SIN_RETRO: readonly Sistema[] = ['n3ds', 'vita']
/** Dibujan a 480 líneas o a la resolución que se elija: en la tele, 240 líneas por campo */
const EN_3D: readonly Sistema[] = ['n64', 'gc', 'ps2', 'dc']
const LINEAS_TELE = 240

export const conRetro = (s: Sistema): boolean => !SIN_RETRO.includes(s)
export const tipoRetro = (s: Sistema): TipoRetro | null => (!conRetro(s) ? null : PORTATILES.includes(s) ? 'lcd' : 'tele')

/** Columnas y filas que tenía la pantalla, a partir de la imagen que da el núcleo */
export function puntosRetro(s: Sistema, nativo: { ancho: number; alto: number }): { ancho: number; alto: number } {
  // A más resolución, el núcleo da una imagen más grande que la pantalla de la consola
  if (s === 'psp') return { ancho: 480, alto: 272 }
  // La PlayStation, sin doblar, no pasa de 256 líneas: a x1,25 llega con 300 (v0.214.0)
  if (EN_3D.includes(s) || nativo.alto > (s === 'psx' ? 256 : 300)) {
    if (tipoRetro(s) === 'tele') return { ancho: nativo.ancho, alto: LINEAS_TELE }
  }
  return nativo
}

/**
 * Lo que deja pasar cada punto de la pantalla, de 0 a 1, a lo largo de `n` puntos con `celdas` líneas o columnas.
 * `perfil(x)` es la luz dentro de una celda (x de 0 a 1); cada punto lleva la media de lo que pisa
 */
export function franjas(n: number, celdas: number, perfil: (x: number) => number): Float32Array {
  const TRAMOS = 64
  const suma = new Float64Array(TRAMOS + 1)
  for (let i = 0; i < TRAMOS; i++) suma[i + 1] = suma[i] + perfil((i + 0.5) / TRAMOS) / TRAMOS
  const total = suma[TRAMOS]
  /** Luz acumulada desde el principio hasta la celda `c`, con decimales */
  const hasta = (c: number) => {
    const entera = Math.floor(c)
    const p = (c - entera) * TRAMOS
    const i = Math.min(TRAMOS - 1, Math.floor(p))
    return entera * total + suma[i] + (suma[i + 1] - suma[i]) * (p - i)
  }
  const r = new Float32Array(n)
  const paso = celdas / n
  for (let i = 0; i < n; i++) r[i] = (hasta((i + 1) * paso) - hasta(i * paso)) / paso
  return r
}

/** Una línea de la tele: luz llena en el centro y suave hacia los lados */
const lineaTele = (x: number) => 0.55 + 0.45 * Math.min(1, 1.25 * Math.exp(-(((x - 0.5) / 0.32) ** 2)))
/** Un punto de una LCD: una separación fina con el siguiente */
const puntoLcd = (x: number) => (x < 0.07 || x > 0.93 ? 0.62 : 1)

/** Los tres colores de los puntos de la tele, muy tenues, uno por punto de la pantalla */
const COLORES = [
  [255, 60, 60],
  [50, 235, 50],
  [80, 80, 255],
] as const
const COLOR = 0.07

/**
 * Cuántas líneas de la tele caben en `alto` puntos de la pantalla para que todas ocupen los mismos, y enteros. Con 3,76
 * puntos cada una, unas caían en su sitio y otras a medias, y se veían bandas anchas. Al menos 3 puntos: con menos no hay línea
 */
export function lineasEnteras(alto: number, filas: number): number {
  return alto / Math.max(3, Math.round(alto / filas))
}

/** La imagen fija del efecto, en RGBA, de `ancho` por `alto` puntos de la pantalla */
export function pintarRetro(tipo: TipoRetro, ancho: number, alto: number, puntos: { ancho: number; alto: number }): Uint8ClampedArray<ArrayBuffer> {
  const d = new Uint8ClampedArray(ancho * alto * 4)
  if (tipo === 'lcd') {
    const cols = franjas(ancho, puntos.ancho, puntoLcd), filas = franjas(alto, puntos.alto, puntoLcd)
    for (let y = 0, i = 3; y < alto; y++) for (let x = 0; x < ancho; x++, i += 4) d[i] = (1 - Math.min(cols[x], filas[y])) * 255
    return d
  }
  const filas = franjas(alto, lineasEnteras(alto, puntos.alto), lineaTele)
  /** Los bordes, algo más oscuros: casi nada hasta cerca del final */
  const borde = (n: number) => Float32Array.from({ length: n }, (_, i) => 1 - 0.22 * Math.abs((2 * i + 1) / n - 1) ** 10)
  const bx = borde(ancho), by = borde(alto)
  const radio = Math.min(ancho, alto) * 0.035
  for (let y = 0, i = 0; y < alto; y++) {
    const cy = Math.max(radio - y - 0.5, y + 0.5 - (alto - radio), 0)
    for (let x = 0; x < ancho; x++, i += 4) {
      const luz = filas[y] * bx[x] * by[y]
      const [r, g, b] = COLORES[x % 3]
      // Primero los colores y encima lo oscuro, en un solo punto
      const a = 1 - luz * (1 - COLOR)
      const parte = (luz * COLOR) / a
      d[i] = r * parte
      d[i + 1] = g * parte
      d[i + 2] = b * parte
      // Fuera de la esquina redondeada, negro
      const cx = cy > 0 ? Math.max(radio - x - 0.5, x + 0.5 - (ancho - radio), 0) : 0
      const fuera = cx > 0 ? Math.min(1, Math.max(0, Math.hypot(cx, cy) - radio + 0.5)) : 0
      if (fuera > 0) for (let c = 0; c < 3; c++) d[i + c] *= 1 - fuera
      d[i + 3] = (fuera + (1 - fuera) * a) * 255
    }
  }
  return d
}
