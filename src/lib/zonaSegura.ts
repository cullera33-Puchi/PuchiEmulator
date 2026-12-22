/**
 * Zona segura (Dynamic Island, esquinas y barra de inicio).
 *
 * iOS da la zona segura con env(safe-area-inset-*), pero tras girar el iPhone a veces la deja a 0
 * en vertical hasta que algo la recalcula: la imagen del juego queda bajo la Dynamic Island. Por eso
 * se mide en cada cambio de orientación y se recuerda la mayor de cada orientación; el CSS usa el
 * máximo entre lo que dice iOS y lo recordado (variables --zona-* en <html>).
 */
import { registrar } from './registro'

export type Orientacion = 'vertical' | 'horizontal'
export interface Medida {
  arriba: number
  abajo: number
  izquierda: number
  derecha: number
}

const CLAVE = 'puchiemulator-zona-segura'
const CERO: Medida = { arriba: 0, abajo: 0, izquierda: 0, derecha: 0 }

/**
 * Lo que no puede existir en esa orientación (v0.75.1): en vertical, el iPhone no tiene zona segura a
 * los lados; en horizontal, no la tiene arriba. Una medida tomada a medio giro (la ventana ya en
 * vertical e iOS aún con la zona de horizontal) dejaba recordados 62 puntos a cada lado en vertical, y
 * como se recuerda la mayor, el mando de todas las consolas quedaba encogido hacia el centro para
 * siempre (captura del usuario con el Mega CD). Esos lados se quitan de lo recordado.
 */
export function sanear(o: Orientacion, m: Medida): Medida {
  return o === 'vertical' ? { ...m, izquierda: 0, derecha: 0 } : { ...m, arriba: 0 }
}

/** Una medida que no encaja con la orientación es de otra (a medio giro): no se recuerda */
export function encaja(o: Orientacion, m: Medida): boolean {
  return o === 'vertical' ? m.izquierda === 0 && m.derecha === 0 : m.arriba === 0
}

export function leerRecordadas(texto: string | null): Record<Orientacion, Medida> {
  try {
    const v = JSON.parse(texto ?? '{}') as Partial<Record<Orientacion, Medida>>
    return {
      vertical: sanear('vertical', { ...CERO, ...v.vertical }),
      horizontal: sanear('horizontal', { ...CERO, ...v.horizontal }),
    }
  } catch {
    return { vertical: { ...CERO }, horizontal: { ...CERO } }
  }
}

function leer(): Record<Orientacion, Medida> {
  try {
    return leerRecordadas(localStorage.getItem(CLAVE))
  } catch {
    return { vertical: { ...CERO }, horizontal: { ...CERO } }
  }
}

/** La mayor de cada lado: un 0 pasajero de iOS no borra lo que ya se sabe. */
export function combinar(recordada: Medida, nueva: Medida): Medida {
  return {
    arriba: Math.max(recordada.arriba, nueva.arriba),
    abajo: Math.max(recordada.abajo, nueva.abajo),
    izquierda: Math.max(recordada.izquierda, nueva.izquierda),
    derecha: Math.max(recordada.derecha, nueva.derecha),
  }
}

function medirAhora(): Medida {
  const sonda = document.createElement('div')
  sonda.style.cssText =
    'position:fixed;top:0;left:0;visibility:hidden;pointer-events:none;' +
    'padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)'
  document.body.appendChild(sonda)
  const e = getComputedStyle(sonda)
  const m = {
    arriba: parseFloat(e.paddingTop) || 0,
    abajo: parseFloat(e.paddingBottom) || 0,
    izquierda: parseFloat(e.paddingLeft) || 0,
    derecha: parseFloat(e.paddingRight) || 0,
  }
  sonda.remove()
  return m
}

/**
 * Altos de la pantalla según el navegador (v0.35.0), para ver en el registro si la app instalada llega
 * hasta abajo: el de la ventana, el grande (lvh), el de la pantalla y si va instalada.
 */
function altos(): Record<string, number | boolean> {
  // Lo que mide un elemento fijo con cada alto de CSS
  const medir = (css: string) => {
    const sonda = document.createElement('div')
    sonda.style.cssText = `position:fixed;top:0;left:0;width:1px;visibility:hidden;pointer-events:none;${css}`
    document.body.appendChild(sonda)
    const alto = Math.round(sonda.getBoundingClientRect().height)
    sonda.remove()
    return alto
  }
  const grande = medir('height:100lvh')
  const vertical = window.innerWidth <= window.innerHeight
  const pantalla = vertical ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height)
  const instalada = esInstalada()
  // Más medidas (v0.48.1): iOS 26 da a veces el alto corto (812) con la app a pantalla completa y otras
  // con la franja de abajo fuera de la app; con innerHeight y lvh no se distinguen
  return {
    ventana: window.innerHeight,
    grande,
    pantalla,
    instalada,
    pequeno: medir('height:100svh'),
    dinamico: medir('height:100dvh'),
    fijo: medir('bottom:0'),
    visual: Math.round(window.visualViewport?.height ?? 0),
    exterior: window.outerHeight,
    cliente: document.documentElement.clientHeight,
    usado: altoUsado(),
  }
}

/**
 * En horizontal, a qué lado queda la isla (v0.91.0): iOS deja la misma zona segura a los dos, pero en el otro
 * no hay nada y los controles pueden ir más al borde. Con 90 grados, el iPhone está girado hacia la izquierda y
 * lo de arriba queda a la izquierda. null si no se sabe: entonces, los dos lados cuentan como si la tuvieran
 */
export function ladoDeLaIsla(grados: number | undefined, tipo?: string): 'izquierda' | 'derecha' | null {
  if (grados === 90) return 'izquierda'
  if (grados === -90 || grados === 270) return 'derecha'
  if (grados !== undefined) return null
  return tipo === 'landscape-primary' ? 'izquierda' : tipo === 'landscape-secondary' ? 'derecha' : null
}

function ponerIsla(): string {
  const isla = ladoDeLaIsla((window as Window & { orientation?: number }).orientation, screen.orientation?.type)
  const raiz = document.documentElement
  if (isla) raiz.dataset.isla = isla
  else delete raiz.dataset.isla
  return isla ?? 'no'
}

function orientacion(): Orientacion {
  return window.innerWidth > window.innerHeight ? 'horizontal' : 'vertical'
}

let ultimaRegistrada = ''

/** La app va instalada en la pantalla de inicio */
function esInstalada(): boolean {
  try {
    return matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
  } catch {
    return false
  }
}

/**
 * El alto que usa el juego: el de la página (`innerHeight`). iOS 26, en la app instalada, a veces encoge
 * la página 62 puntos un instante después de girar (812) con la ventana entera (`outerHeight` 874). En
 * la v0.48.3 se probó a usar el de la ventana y la fila de abajo de la DS salió cortada (captura del
 * usuario): esa franja queda fuera de la página, iOS solo la pinta con el fondo. Vuelve al de la página
 * (v0.48.4).
 */
export function altoUsado(): number {
  return window.innerHeight
}

/** Alto y ancho de la ventana de verdad para el CSS, solo si han cambiado (v0.42.1; v0.43.0) */
function ponerTamanoVentana(): void {
  const raiz = document.documentElement.style
  const alto = `${altoUsado()}px`
  const ancho = `${window.innerWidth}px`
  if (raiz.getPropertyValue('--alto-ventana') !== alto) raiz.setProperty('--alto-ventana', alto)
  if (raiz.getPropertyValue('--ancho-ventana') !== ancho) raiz.setProperty('--ancho-ventana', ancho)
}

function actualizar(): void {
  const o = orientacion()
  const todas = leer()
  const medida = medirAhora()
  // A medio giro iOS puede dar la zona de la otra orientación: esa medida no se recuerda (v0.75.1)
  const recordada = encaja(o, medida) ? combinar(todas[o], medida) : todas[o]
  todas[o] = recordada
  try {
    localStorage.setItem(CLAVE, JSON.stringify(todas))
  } catch {
    // sin almacenamiento: vale para esta sesión
  }
  const raiz = document.documentElement.style
  raiz.setProperty('--zona-arriba', `${recordada.arriba}px`)
  raiz.setProperty('--zona-abajo', `${recordada.abajo}px`)
  raiz.setProperty('--zona-izquierda', `${recordada.izquierda}px`)
  raiz.setProperty('--zona-derecha', `${recordada.derecha}px`)
  // Alto de la ventana de verdad (v0.42.1): en la app instalada, iOS 26 la abre unas veces con todo el
  // alto de la pantalla (874 en el iPhone 17) y otras con 62 puntos menos (812); lo que pase de ella
  // no se ve. El juego mide esto, ni más (se cortaba) ni menos (quedaba una franja)
  ponerTamanoVentana()
  const isla = ponerIsla()
  // En el registro, para ver en el iPhone si iOS falla al girar (solo cuando cambia algo)
  // También cuando solo cambia el alto (v0.48.1)
  const alto = altos()
  const firma = `${o}:${isla}:${JSON.stringify(medida)}:${JSON.stringify(recordada)}:${JSON.stringify(alto)}`
  if (firma !== ultimaRegistrada) {
    ultimaRegistrada = firma
    registrar('info', 'Zona segura', { orientacion: o, isla, ios: medida, usada: recordada, alto })
  }
}

/** Mide ahora y después de cada giro (iOS tarda un poco en dar los valores buenos). */
export function vigilarZonaSegura(): void {
  actualizar()
  let temporizadores: number[] = []
  const despues = () => {
    for (const t of temporizadores) clearTimeout(t)
    actualizar()
    // iOS puede dar el alto bueno un poco más tarde que el aviso de giro: se vuelve a mirar (v0.43.0)
    temporizadores = [150, 400, 1000].map((ms) => window.setTimeout(actualizar, ms))
  }
  window.addEventListener('resize', despues)
  // El alto de la ventana también puede cambiar sin «resize» (v0.43.0): solo el tamaño, sin medir más
  window.visualViewport?.addEventListener('resize', ponerTamanoVentana)
  window.addEventListener('orientationchange', despues)
  // Al volver de segundo plano, iOS puede haber cambiado el alto de la ventana (v0.42.1)
  window.addEventListener('pageshow', despues)
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && despues())
}
