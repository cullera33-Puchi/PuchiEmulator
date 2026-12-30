/**
 * «Mejorar imagen» (v0.126.0): suavizar los dientes de sierra y escalar la imagen a los puntos de la pantalla con FSR 1,
 * en PlayStation 2, GameCube, Nintendo 64 (v0.154.0), PSP (v0.177.0) y Nintendo 3DS (v0.188.0). Los filtros van dentro del núcleo, en su tarjeta gráfica
 * (`nucleos/mejora/mejora.js`); aquí, lo que se elige y cómo se le dice al núcleo, que lo cambia con el juego en marcha.
 */
import { clavePsx } from './resolucion'
import type { Sistema } from './sistemas'

/** «no», la imagen tal cual; «bordes», suavizada; «nitida», además escalada a la pantalla y afilada; «ligera» (v0.144.0), igual, a 720 líneas */
export type MejoraImagen = 'no' | 'bordes' | 'ligera' | 'nitida'

/** Consolas cuyo núcleo lleva los filtros */
const CON_MEJORA: readonly Sistema[] = ['ps2', 'gc', 'n64', 'psp', 'n3ds']
export const conMejora = (s: Sistema | undefined): boolean => s !== undefined && CON_MEJORA.includes(s)

/**
 * Cómo se amplía la imagen a la pantalla (v0.127.0, decisión del usuario: que no haya que pensar en ello). «Píxeles
 * nítidos» repite cada punto del juego: va bien con lo dibujado punto a punto y en 3D marca los dientes de sierra.
 * - Consolas de 3D: siempre suavizada, sin la opción.
 * - Nintendo DS, PlayStation y Saturn, que tienen de todo: la opción, mientras sus puntos sean los de la consola.
 * - Las demás, de 2D: la opción, como siempre.
 */
const EN_3D: readonly Sistema[] = ['n64', 'gc', 'ps2', 'psp', 'dc', 'n3ds', 'vita']
export function siempreSuave(s: Sistema | undefined, c: { dibujoPsx?: string; escalaPsx?: string; resolucionPsx?: string }): boolean {
  if (s === undefined) return false
  // PlayStation a más resolución: sus puntos ya no son los de la consola
  if (s === 'psx') return !['x1', 'grafica-x1'].includes(clavePsx(c))
  return EN_3D.includes(s)
}

export const OPCION_MEJORA = 'mejora-imagen'

/** Lo que se dice al cambiar la resolución o la mejora (v0.129.0), con lo que dibuja el núcleo de verdad */
export function textoImagenReal(r: { escala: number; mejora: number }): string {
  const como = r.mejora === 2 ? ', con FSR' : r.mejora === 1 ? ', con los bordes suaves' : ''
  return `Imagen a x${String(r.escala).replace('.', ',')}${como}`
}

/** La imagen más grande que se pide: por encima no se ve y cuesta igual que se vea */
const TOPE = 2560

/**
 * Los puntos a los que se escala con FSR (v0.142.0). Cada imagen se escribe y se lee tres veces desde que sale del filtro
 * hasta que está en la pantalla, así que lo que cuesta va con sus puntos: a toda la pantalla en horizontal, 1608 x 1206,
 * son 47 MB por imagen. Con 1,1 millones quedan unos 345 puntos por pulgada, más de lo que se distingue a la distancia a la que
 * se juega; el resto lo estira el iPhone. En vertical, la imagen ya ocupa menos y se queda entera. En la tele, que se ve en
 * grande, también.
 */
const PUNTOS_NITIDA = 1_100_000

/**
 * Los de «FSR 720» (v0.144.0, petición del usuario: jugar a la resolución de la consola y que lo suba el filtro): 960 x 720 a 4:3,
 * un 37 % menos en el filtro y en las copias hasta la pantalla. También en la tele: quien la elige quiere que gaste poco. Si el
 * juego ya dibuja más líneas, el núcleo solo afila.
 */
const PUNTOS_LIGERA = 960 * 720

/** Los modos del núcleo (`nucleos/mejora/mejora.js`): los dos de FSR son el mismo, a otra medida */
const MODOS: Record<MejoraImagen, number> = { no: 0, bordes: 1, ligera: 2, nitida: 2 }

/**
 * Lo que se le dice al núcleo: «modo,ancho,alto», con la medida de la imagen en puntos de la pantalla. Los topes son para una imagen a
 * 4:3; en una más ancha (la PSP), los que hacen falta para las mismas líneas. En la Nintendo 3DS (v0.188.0) no: con las dos
 * pantallas una al lado de otra serían el doble de puntos, y es la consola a la que más le cuesta llevar la imagen a la pantalla
 */
export function valorMejora(m: MejoraImagen | undefined, ancho: number, alto: number, enLaTele = false, sistema?: Sistema): string {
  const modo = MODOS[m ?? 'no'] ?? 0
  const tope = m === 'ligera' ? PUNTOS_LIGERA : m === 'nitida' && !enLaTele ? PUNTOS_NITIDA : Infinity
  const ancha = ancho > alto * 1.5 && sistema !== 'n3ds' ? ancho / alto / (4 / 3) : 1
  const puntos = Math.sqrt((tope * ancha) / Math.max(ancho * alto, 1))
  const f = Math.min(1, puntos, TOPE / Math.max(ancho, alto, 1))
  return [modo, Math.round(ancho * f), Math.round(alto * f)].join(',')
}

export function leerMejora(valor: string): { modo: number; ancho: number; alto: number } {
  const [modo, ancho, alto] = valor.split(',').map(Number)
  // Sin saber cuánto mide en la pantalla no se puede escalar: solo los bordes
  const medida = ancho > 0 && alto > 0
  return { modo: modo === 2 && !medida ? 1 : modo === 1 || modo === 2 ? modo : 0, ancho: medida ? ancho : 0, alto: medida ? alto : 0 }
}
