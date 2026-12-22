/**
 * El tamaño de letra del iPhone (v0.86.0): Ajustes, Pantalla y brillo, Tamaño del texto. Safari lo da en el
 * tipo de letra `-apple-system-body`, que mide 17 puntos con el tamaño por defecto. La app lo mide y multiplica
 * los suyos por esa proporción (`--letra-iphone` en `src/index.css`).
 */

/** Lo que mide el texto normal del iPhone con el tamaño por defecto */
const CUERPO = 17
const MINIMO = 0.9
/** Con los tamaños de accesibilidad (hasta tres veces más), la app se queda aquí: más no cabe */
const MAXIMO = 1.5
/** A partir de aquí, las rejillas llevan una columna menos */
export const LETRA_GRANDE = 1.3

/** Por cuánto se multiplica la letra de la app, con el texto normal del iPhone a `puntos` */
export function factorLetra(puntos: number): number {
  if (!(puntos > 0)) return 1
  return Math.round(Math.min(MAXIMO, Math.max(MINIMO, puntos / CUERPO)) * 100) / 100
}

/** Lo que mide ahora el texto normal del iPhone; null fuera de él (en un Mac mide 13 siempre) */
function medir(): number | null {
  try {
    // En las pruebas, que van en Chromium
    const forzado = Number(localStorage.getItem('puchiemulator-letra'))
    if (forzado > 0) return forzado
  } catch {
    // sin almacenamiento
  }
  if (!navigator.maxTouchPoints || !globalThis.CSS?.supports?.('font', '-apple-system-body')) return null
  const e = document.createElement('span')
  e.style.cssText = 'font:-apple-system-body;position:absolute;visibility:hidden'
  e.textContent = 'A'
  document.body.append(e)
  const puntos = parseFloat(getComputedStyle(e).fontSize)
  e.remove()
  return puntos
}

/** La proporción puesta, para el registro */
export let letraPuesta = 1

export function aplicarLetra(activa: boolean): void {
  const puntos = activa ? medir() : null
  letraPuesta = puntos === null ? 1 : factorLetra(puntos)
  const raiz = document.documentElement
  if (letraPuesta === 1) raiz.style.removeProperty('--letra-iphone')
  else raiz.style.setProperty('--letra-iphone', String(letraPuesta))
  if (letraPuesta >= LETRA_GRANDE) raiz.dataset.letra = 'grande'
  else delete raiz.dataset.letra
}
