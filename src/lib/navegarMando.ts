/**
 * Moverse por las hojas con el mando Bluetooth (v0.50.0): con el menú del juego abierto, la cruceta
 * (o la palanca) recorre lo que se puede tocar en la hoja de arriba, A lo pulsa, B la cierra (como
 * tocar el fondo) y Start cierra el menú. A la izquierda y la derecha, un control segmentado cambia de
 * opción y un deslizador (el volumen) se mueve.
 *
 * A y B siguen la distribución del mando (Ajustes, Mando): por su sitio, como en Nintendo (A el de la
 * derecha), o por su nombre, como en Xbox (A el de abajo).
 */
import { useEffect, useRef } from 'react'
import { MANDO, pulsadosMando } from '../emulador/botones'
import { leerAjustes } from './ajustes'
import { registrar } from './registro'

const ARRIBA = 1 << 12
const ABAJO = 1 << 13
const IZQUIERDA = 1 << 14
const DERECHA = 1 << 15

/** Al mantener una dirección, empieza a repetirse a los 400 ms y sigue cada 120 */
const MS_REPETIR = 400
const MS_CADA = 120

const SELECTOR = 'button:not([disabled]), [role="radio"], [role="switch"], input[type="range"], a[href]'

/** Lo pulsado en todos los mandos, con la palanca izquierda como cruceta */
export function leerPulsados(mandos: readonly (Gamepad | null)[], tabla?: readonly number[]): number {
  let m = 0
  for (const mando of mandos) {
    if (!mando) continue
    m |= pulsadosMando(mando, tabla)
    const [x = 0, y = 0] = mando.axes
    if (y < -0.6) m |= ARRIBA
    if (y > 0.6) m |= ABAJO
    if (x < -0.6) m |= IZQUIERDA
    if (x > 0.6) m |= DERECHA
  }
  return m
}

/** Qué hace cada botón en las hojas: A pulsa y B cierra, según la distribución */
export function botonesHoja(porEtiqueta: boolean): { aceptar: number; volver: number } {
  return porEtiqueta ? { aceptar: MANDO.ABAJO, volver: MANDO.DERECHA } : { aceptar: MANDO.DERECHA, volver: MANDO.ABAJO }
}

/**
 * La capa de arriba: una confirmación o la última hoja abierta. La confirmación va siempre delante (v0.51.8):
 * una hoja abierta después queda al final de la página, pero se ve detrás
 */
function capaDeArriba(): HTMLElement | null {
  const dialogo = Array.from(document.querySelectorAll<HTMLElement>('[role="alertdialog"]')).at(-1)
  return dialogo ?? Array.from(document.querySelectorAll<HTMLElement>('.hoja-capa')).at(-1) ?? null
}

function elegibles(capa: HTMLElement): HTMLElement[] {
  const panel = capa.matches('[role="alertdialog"]') ? capa : (capa.querySelector<HTMLElement>('[role="dialog"]') ?? capa)
  return Array.from(panel.querySelectorAll<HTMLElement>(SELECTOR)).filter((e) => e.getClientRects().length > 0 && !e.closest('[aria-hidden="true"]'))
}

function marcar(el: HTMLElement | null): void {
  document.querySelectorAll('.foco-mando').forEach((e) => e.classList.remove('foco-mando'))
  if (!el) return
  el.classList.add('foco-mando')
  el.focus({ preventScroll: true })
  el.scrollIntoView({ block: 'nearest' })
}

/** Mueve un deslizador como si se arrastrara (React escucha el evento «input») */
function moverDeslizador(el: HTMLInputElement, sentido: number): void {
  const min = Number(el.min || 0)
  const max = Number(el.max || 100)
  const paso = Number(el.step) > 0 ? Math.max(Number(el.step), (max - min) / 20) : (max - min) / 20
  const valor = Math.min(max, Math.max(min, Number(el.value) + sentido * paso))
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(el, String(valor))
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new Event('change', { bubbles: true }))
}

/** Cierra la capa de arriba como si se tocara el fondo */
function cerrarCapa(capa: HTMLElement): void {
  if (capa.matches('[role="alertdialog"]')) capa.click()
  else capa.querySelector<HTMLElement>('.velo')?.click()
}

/**
 * Mientras `activo`, el mando maneja las hojas. `alCerrar` cierra todo (Start).
 */
export function useNavegarConMando(activo: boolean, alCerrar: () => void): void {
  const alCerrarRef = useRef(alCerrar)
  alCerrarRef.current = alCerrar
  useEffect(() => {
    if (!activo || typeof navigator.getGamepads !== 'function') return
    let peticion = 0
    // Lo que ya estaba pulsado al abrir (Select y Start del atajo) no cuenta hasta soltarlo
    let antes = -1
    let desde = 0
    let ultimaRepeticion = 0
    let foco: HTMLElement | null = null
    let usado = false
    const paso = (ahora: number) => {
      peticion = requestAnimationFrame(paso)
      let mandos: readonly (Gamepad | null)[] = []
      try {
        mandos = navigator.getGamepads()
      } catch {
        return
      }
      const fisico = leerAjustes().mandoFisico
      const pulsados = leerPulsados(mandos, fisico?.tabla)
      if (antes === -1) {
        antes = pulsados
        return
      }
      const nuevos = pulsados & ~antes
      const direcciones = pulsados & (ARRIBA | ABAJO | IZQUIERDA | DERECHA)
      let dir = nuevos & (ARRIBA | ABAJO | IZQUIERDA | DERECHA)
      if (dir) desde = ultimaRepeticion = ahora
      else if (direcciones && ahora - desde > MS_REPETIR && ahora - ultimaRepeticion > MS_CADA) {
        dir = direcciones
        ultimaRepeticion = ahora
      }
      antes = pulsados
      if (!dir && !nuevos) return
      // Midiendo el retraso de la tele (v0.83.0), las pulsaciones son para la prueba
      if (document.querySelector('[data-prueba-mando]')) return
      const capa = capaDeArriba()
      if (!capa) return
      if (!usado) {
        usado = true
        registrar('info', 'Menú con el mando')
      }
      const { aceptar, volver } = botonesHoja(!!fisico?.porEtiqueta)
      const confirmacion = capa.matches('[role="alertdialog"]')
      if (nuevos & MANDO.START) {
        marcar(null)
        // Con una confirmación delante, Start la cancela (v0.51.8): antes cerraba el menú y la dejaba
        if (confirmacion) cerrarCapa(capa)
        else alCerrarRef.current()
        return
      }
      if (nuevos & volver) {
        marcar(null)
        cerrarCapa(capa)
        return
      }
      const lista = elegibles(capa)
      if (!lista.length) return
      // El foco de antes, si sigue en la hoja de arriba. Si no, el primero, o «Cancelar» en una
      // confirmación; esa pulsación solo lo marca (v0.51.8: la A siguiente a la de «Reiniciar» aceptaba
      // la confirmación sin haberla visto)
      if (!foco || !lista.includes(foco)) {
        foco = confirmacion ? lista[lista.length - 1] : lista[0]
        marcar(foco)
        return
      }
      if (nuevos & aceptar) {
        foco.click()
        return
      }
      const i = lista.indexOf(foco)
      const lado = dir & IZQUIERDA ? -1 : dir & DERECHA ? 1 : 0
      if (lado && foco instanceof HTMLInputElement && foco.type === 'range') {
        moverDeslizador(foco, lado)
        return
      }
      if (lado && foco.getAttribute('role') === 'radio') {
        // En un control segmentado, a los lados se cambia de opción
        const grupo = foco.closest('[role="radiogroup"]')
        const radios = grupo ? Array.from(grupo.querySelectorAll<HTMLElement>('[role="radio"]')) : []
        const siguiente = radios[radios.indexOf(foco) + lado]
        if (siguiente) {
          foco = siguiente
          marcar(foco)
          foco.click()
        }
        return
      }
      const sentido = dir & (ARRIBA | IZQUIERDA) ? -1 : 1
      foco = lista[Math.min(lista.length - 1, Math.max(0, i + sentido))]
      marcar(foco)
    }
    peticion = requestAnimationFrame(paso)
    return () => {
      cancelAnimationFrame(peticion)
      marcar(null)
    }
  }, [activo])
}
