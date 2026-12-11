/**
 * Mando que tapa la parte de abajo de la pantalla (v0.52.0, petición del usuario para el GameSir Pocket
 * Taco): un mando que se engancha abajo del iPhone en vertical y tapa la mitad de la pantalla. Con el
 * interruptor puesto, en vertical, la imagen ocupa a todo lo ancho lo que queda libre entre la isla y el
 * mando, y los botones de la pantalla se ocultan. Dónde empieza el mando se guarda como fracción del alto
 * de la pantalla en vertical, contada desde arriba (`limiteTapa`), y se ajusta una vez con el mando puesto.
 */

/** Por defecto, a la mitad: lo que tapa el Pocket Taco según las fotos, hasta ajustarlo con el mando puesto */
export const LIMITE_TAPA_DEFECTO = 0.5
/** Entre estos límites: ni casi toda la pantalla ni casi nada */
export const LIMITE_TAPA_MIN = 0.3
export const LIMITE_TAPA_MAX = 0.9

/** El alto de la pantalla del aparato en vertical, en puntos */
export function altoPantallaVertical(): number {
  try {
    return Math.max(screen.width, screen.height) || window.innerHeight
  } catch {
    return 800
  }
}

/** La fracción, dentro de los límites; sin dato o con uno que no vale, la de por defecto */
export function fraccionTapa(v: number | undefined): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return LIMITE_TAPA_DEFECTO
  return Math.min(LIMITE_TAPA_MAX, Math.max(LIMITE_TAPA_MIN, v))
}

/** Dónde empieza el mando, en puntos desde arriba de la pantalla (y de la página, en la app instalada) */
export function limiteTapaPx(fraccion: number | undefined, alto = altoPantallaVertical()): number {
  return Math.round(fraccionTapa(fraccion) * alto)
}

/** La fracción de una línea a esa altura (en puntos desde arriba), para guardarla */
export function fraccionDeLimite(y: number, alto = altoPantallaVertical()): number {
  return Math.round(fraccionTapa(y / alto) * 1000) / 1000
}
