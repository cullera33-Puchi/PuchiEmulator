/**
 * Moverse por la app con el mando Bluetooth. En las hojas del juego (v0.50.0): con el menú del juego abierto, la cruceta
 * (o la palanca) recorre lo que se puede tocar en la hoja de arriba, A lo pulsa, B la cierra (como
 * tocar el fondo) y Start cierra el menú. A la izquierda y la derecha, un control segmentado cambia de
 * opción y un deslizador (el volumen) se mueve.
 *
 * A y B siguen la distribución del mando (Ajustes, Mando): por su sitio, como en Nintendo (A el de la
 * derecha), o por su nombre, como en Xbox (A el de abajo).
 *
 * Fuera del juego (v0.85.0, `useMandoEnLaApp`), por el inicio, las bibliotecas, las estadísticas y los ajustes.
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

type Pulsaciones = (nuevos: number, dir: number, ahora: number) => void

/**
 * Lo último que se ha usado es el mando (v0.85.0): al llegar a una pantalla, o al salir de un juego, ya hay
 * algo marcado sin tener que pulsar. Un toque en la pantalla lo quita
 */
let conMando = false
/** Una vez por apertura de la app, al registro */
let usadoEnLaApp = false
if (typeof window !== 'undefined') window.addEventListener('pointerdown', () => (conMando = false), true)
export const usandoMando = () => conMando

/**
 * Lee los mandos en cada refresco y avisa de lo que se acaba de pulsar y de la dirección, que se repite al
 * mantenerla. Sin ningún mando, solo mira de vez en cuando (v0.85.0): el iPhone no los enseña hasta que se
 * pulsa un botón, y esa primera pulsación no cuenta.
 */
function escucharMandos(alPulsar: Pulsaciones, alFotograma?: (ahora: number) => void): () => void {
  let peticion = 0
  let espera = 0
  // Lo que ya estaba pulsado al empezar (Select y Start del atajo) no cuenta hasta soltarlo
  let antes = -1
  let desde = 0
  let ultimaRepeticion = 0
  // Con un mando, en cada refresco de la pantalla; si no llega en 50 ms, igual (v0.90.0): con la página quieta, Safari
  // puede dejar de pedirlos (en su versión de Linux, casi no llega ninguno) y una pulsación corta se perdía
  const siguiente = (hay: boolean) => {
    if (hay) peticion = requestAnimationFrame(paso)
    espera = window.setTimeout(() => paso(performance.now()), hay ? 50 : 400)
  }
  const paso = (ahora: number) => {
    cancelAnimationFrame(peticion)
    clearTimeout(espera)
    let mandos: readonly (Gamepad | null)[] = []
    try {
      mandos = navigator.getGamepads()
    } catch {
      return
    }
    const hay = mandos.some(Boolean)
    siguiente(hay)
    if (!hay) {
      antes = -1
      return
    }
    const pulsados = leerPulsados(mandos, leerAjustes().mandoFisico?.tabla)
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
    // Midiendo el retraso de la tele (v0.83.0) o configurando los botones, las pulsaciones son para eso
    if (document.querySelector('[data-prueba-mando]')) return
    if (dir || nuevos) {
      alPulsar(nuevos, dir, ahora)
      conMando = true
    }
    alFotograma?.(ahora)
  }
  siguiente(true)
  return () => {
    cancelAnimationFrame(peticion)
    clearTimeout(espera)
  }
}

/** A los lados: un deslizador se mueve y un control segmentado cambia de opción. Devuelve el foco nuevo, o null si no es uno de ellos */
function alLado(foco: HTMLElement, lado: number): HTMLElement | null {
  if (foco instanceof HTMLInputElement && foco.type === 'range') {
    moverDeslizador(foco, lado)
    return foco
  }
  if (foco.getAttribute('role') !== 'radio') return null
  const grupo = foco.closest('[role="radiogroup"]')
  const radios = grupo ? Array.from(grupo.querySelectorAll<HTMLElement>('[role="radio"]')) : []
  const siguiente = radios[radios.indexOf(foco) + lado]
  if (!siguiente) return foco
  marcar(siguiente)
  siguiente.click()
  return siguiente
}

/**
 * Mientras `activo`, el mando maneja las hojas del juego y los avisos que tapan la partida (en pausa, un
 * error, «Hora de dormir»: `data-capa-mando`, v0.85.0). `alCerrar` cierra todo (Start).
 */
export function useNavegarConMando(activo: boolean, alCerrar: () => void): void {
  const alCerrarRef = useRef(alCerrar)
  alCerrarRef.current = alCerrar
  useEffect(() => {
    if (!activo || typeof navigator.getGamepads !== 'function') return
    let foco: HTMLElement | null = null
    let usado = false
    const parar = escucharMandos((nuevos, dir) => {
      const capa = capaDeArriba()
      // La última es la que se ve encima (v0.94.1): con «Hora de dormir» sobre «En pausa», A reanudaba el juego por debajo
      const tapa = capa ? null : (Array.from(document.querySelectorAll<HTMLElement>('[data-capa-mando]')).at(-1) ?? null)
      if (!capa && !tapa) return
      if (!usado) {
        usado = true
        registrar('info', 'Menú con el mando')
      }
      const { aceptar, volver } = botonesHoja(!!leerAjustes().mandoFisico?.porEtiqueta)
      if (!capa) {
        // Un aviso con un solo botón («En pausa»): A o Start lo pulsa, sin tener que marcarlo antes
        const lista = tapa!.matches('button') ? [tapa!] : Array.from(tapa!.querySelectorAll<HTMLElement>('button'))
        if (!lista.length) return
        if (lista.length === 1) {
          if (nuevos & (aceptar | MANDO.START)) lista[0].click()
          return
        }
        if (!foco || !lista.includes(foco)) foco = lista[0]
        else if (nuevos & (aceptar | MANDO.START)) {
          foco.click()
          return
        } else if (dir) foco = lista[Math.min(lista.length - 1, Math.max(0, lista.indexOf(foco) + (dir & (ARRIBA | IZQUIERDA) ? -1 : 1)))]
        marcar(foco)
        return
      }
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
      const lado = dir & IZQUIERDA ? -1 : dir & DERECHA ? 1 : 0
      const otro = lado ? alLado(foco, lado) : null
      if (otro) {
        foco = otro
        return
      }
      if (!dir) return
      const sentido = dir & (ARRIBA | IZQUIERDA) ? -1 : 1
      foco = lista[Math.min(lista.length - 1, Math.max(0, lista.indexOf(foco) + sentido))]
      marcar(foco)
    })
    return () => {
      parar()
      marcar(null)
    }
  }, [activo])
}

/* ---- Fuera del juego (v0.85.0): inicio, bibliotecas, estadísticas y ajustes ---- */

export interface Caja {
  x: number
  y: number
  ancho: number
  alto: number
}

export type Direccion = 'arriba' | 'abajo' | 'izquierda' | 'derecha'

/**
 * El elemento más cercano en una dirección, o -1. Hacia arriba y abajo, el de la fila siguiente que esté más
 * cerca de la columna por la que se va (`columna`); a los lados, solo los de la misma fila.
 */
export function masCercano(cajas: readonly Caja[], actual: number, dir: Direccion, columna?: number): number {
  const a = cajas[actual]
  if (!a) return -1
  const vertical = dir === 'arriba' || dir === 'abajo'
  const cx = columna ?? a.x + a.ancho / 2
  let mejor = -1
  let menor = Infinity
  cajas.forEach((c, i) => {
    if (i === actual) return
    let lejos: number
    let desvio: number
    if (vertical) {
      lejos = dir === 'abajo' ? c.y - (a.y + a.alto) : a.y - (c.y + c.alto)
      // Hasta un cuarto de solape: las filas de una rejilla no siempre acaban a la misma altura
      if (lejos < -Math.min(a.alto, c.alto) / 4) return
      desvio = Math.max(0, c.x - cx, cx - (c.x + c.ancho))
    } else {
      lejos = dir === 'derecha' ? c.x - (a.x + a.ancho) : a.x - (c.x + c.ancho)
      if (lejos < -Math.min(a.ancho, c.ancho) / 4) return
      const comun = Math.min(a.y + a.alto, c.y + c.alto) - Math.max(a.y, c.y)
      if (comun <= Math.min(a.alto, c.alto) / 4) return
      desvio = Math.abs(c.y + c.alto / 2 - (a.y + a.alto / 2))
    }
    // Vertical: primero la fila más cercana, y dentro de ella, la columna
    const puntos = Math.max(0, lejos) + desvio * (vertical ? 1.5 : 0.5) + (vertical ? Math.abs(c.x + c.ancho / 2 - cx) * 0.01 : 0)
    if (puntos < menor) {
      menor = puntos
      mejor = i
    }
  })
  return mejor
}

/** La página que se ve: la de un apartado de Ajustes, encima de su lista, o la de la pantalla */
function paginaDe(capa: HTMLElement): HTMLElement {
  return Array.from(capa.querySelectorAll<HTMLElement>('[data-pagina]')).at(-1) ?? capa
}

/** La que se desplaza: la propia capa o la página del apartado */
function desplazable(e: HTMLElement): HTMLElement {
  for (let p: HTMLElement | null = e; p; p = p.parentElement) if (p.scrollHeight > p.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(p).overflowY)) return p
  return e
}

/** Los botones, la primera vez que se usa el mando fuera de un juego en este iPhone */
const CLAVE_EXPLICADO = 'puchiemulator-aviso-mando'

/** Un nombre para volver a encontrar lo marcado cuando la pantalla se dibuja otra vez */
const nombreDe = (e: HTMLElement) => (e.getAttribute('aria-label') ?? e.textContent ?? '').trim().slice(0, 60)

/**
 * Lo último marcado en cada pantalla, para volver a ello al salir de un juego o de una biblioteca: por su
 * nombre o, si ha cambiado (en Ajustes lleva el valor), por su sitio
 */
const recordados = new Map<string, { nombre: string; sitio: number }>()

/**
 * El mando por toda la app, menos en el juego: la cruceta o la palanca van de un elemento a otro, A lo
 * abre, B vuelve atrás, X o Y enseñan las opciones del juego o la consola marcada y L y R saltan varias
 * filas. `avisar`: para lo que Safari solo deja hacer con un toque.
 */
export function useMandoEnLaApp(activo: boolean, avisar: (texto: string) => void): void {
  const avisarRef = useRef(avisar)
  avisarRef.current = avisar
  useEffect(() => {
    if (!activo || typeof navigator.getGamepads !== 'function') return
    let foco: HTMLElement | null = null
    let capaDelFoco: HTMLElement | null = null
    let columna: number | undefined
    let revision = 0
    let clicDelMando = false

    const capaActual = (): HTMLElement | null => {
      const hoja = capaDeArriba()
      if (hoja) return hoja
      const capa = document.querySelector<HTMLElement>('.capa:not(.fondo):not([data-saliendo])')
      return capa && paginaDe(capa)
    }
    const esHoja = (capa: HTMLElement) => capa.matches('[role="alertdialog"], .hoja-capa')
    const claveDe = (capa: HTMLElement) => {
      const pantalla = capa.closest<HTMLElement>('.capa')
      const tipo = Array.from(pantalla?.classList ?? []).find((c) => c.startsWith('capa-')) ?? ''
      return `${tipo}:${capa.querySelector('h1')?.textContent ?? ''}`
    }
    const listaDe = (capa: HTMLElement) => elegibles(capa).filter((e) => e.tabIndex >= 0 && !e.hasAttribute('data-opciones'))
    const recordar = (el: HTMLElement, capa: HTMLElement) => {
      if (!esHoja(capa)) recordados.set(claveDe(capa), { nombre: nombreDe(el), sitio: listaDe(capa).indexOf(el) })
    }
    const poner = (el: HTMLElement | null, capa: HTMLElement | null) => {
      foco = el
      capaDelFoco = capa
      marcar(el)
      if (el && capa) recordar(el, capa)
    }
    /** Lo que se marca al llegar: lo de la última vez, lo que diga la pantalla o lo primero del contenido */
    const inicial = (capa: HTMLElement): HTMLElement | null => {
      const lista = listaDe(capa)
      if (capa.matches('[role="alertdialog"]')) return lista.at(-1) ?? null
      if (esHoja(capa)) return lista[0] ?? null
      const antes = recordados.get(claveDe(capa))
      return (
        (antes ? (lista.find((e) => nombreDe(e) === antes.nombre) ?? lista[antes.sitio]) : undefined) ??
        lista.find((e) => e.closest('[data-foco-inicial]')) ??
        lista.find((e) => !e.closest('.cabecera-fija')) ??
        lista[0] ??
        null
      )
    }
    const mover = (capa: HTMLElement, dir: Direccion): boolean => {
      const lista = listaDe(capa)
      const actual = foco ? lista.indexOf(foco) : -1
      if (actual < 0) return false
      const alto = desplazable(foco!).scrollTop
      const cajas = lista.map((e) => {
        const r = e.getBoundingClientRect()
        // La cabecera está fija: cuenta como lo primero de la página, no donde se ve al bajar
        return { x: r.x, y: e.closest('.cabecera-fija') ? r.y - alto : r.y, ancho: r.width, alto: r.height }
      })
      const i = masCercano(cajas, actual, dir, columna)
      if (i < 0) return false
      const vertical = dir === 'arriba' || dir === 'abajo'
      // Al bajar por una fila ancha se conserva la columna por la que se iba
      if (!vertical) columna = undefined
      else columna ??= cajas[actual].x + cajas[actual].ancho / 2
      poner(lista[i], capa)
      return true
    }
    const clic = (e: HTMLElement) => {
      clicDelMando = true
      try {
        e.click()
      } finally {
        clicDelMando = false
      }
    }
    const parar = escucharMandos(
      (nuevos, dir) => {
        const capa = capaActual()
        if (!capa) return
        const primera = !conMando
        if (!usadoEnLaApp) {
          usadoEnLaApp = true
          registrar('info', 'Moverse con el mando')
          explicar()
        }
        const { aceptar, volver } = botonesHoja(!!leerAjustes().mandoFisico?.porEtiqueta)
        const hoja = esHoja(capa)
        if (nuevos & volver || (hoja && nuevos & MANDO.START)) {
          if (hoja) cerrarCapa(capa)
          else {
            const atras = Array.from(capa.querySelectorAll<HTMLElement>('[data-volver]'))
              .filter((e) => e.getClientRects().length > 0 && !e.closest('[aria-hidden="true"]'))
              .at(-1)
            if (atras) clic(atras)
          }
          return
        }
        // Con la mano en el mando por primera vez, o si lo marcado ya no está, esa pulsación solo marca
        if (primera || !foco || capaDelFoco !== capa || !listaDe(capa).includes(foco)) {
          columna = undefined
          poner(inicial(capa), capa)
          return
        }
        if (nuevos & (aceptar | MANDO.START)) {
          recordar(foco, capa)
          clic(foco)
          return
        }
        if (nuevos & (MANDO.ARRIBA | MANDO.IZQUIERDA)) {
          // El botón «…» del mismo juego o de la misma consola, que va a su lado
          const opciones = foco.parentElement?.querySelectorAll<HTMLElement>('[data-opciones]')
          if (opciones?.length === 1) return clic(opciones[0])
          // Sin botón «…» (las carátulas del inicio, v0.86.0): lo mismo que mantenerlo pulsado
          foco.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
          return
        }
        if (nuevos & (MANDO.L1 | MANDO.R1)) {
          for (let i = 0; i < 4; i++) if (!mover(capa, nuevos & MANDO.R1 ? 'abajo' : 'arriba')) break
          return
        }
        const lado = dir & IZQUIERDA ? -1 : dir & DERECHA ? 1 : 0
        if (lado) {
          const otro = alLado(foco, lado)
          if (otro) poner(otro, capa)
          else mover(capa, lado < 0 ? 'izquierda' : 'derecha')
        } else if (dir) mover(capa, dir & ARRIBA ? 'arriba' : 'abajo')
      },
      () => {
        // Pantalla nueva (o lo marcado ha desaparecido): se marca sin esperar a otra pulsación
        if (!conMando || ++revision % 8) return
        const capa = capaActual()
        if (!capa || (foco?.isConnected && capaDelFoco === capa && foco.getClientRects().length)) return
        columna = undefined
        poner(inicial(capa), capa)
      },
    )
    const alTocar = () => foco && poner(null, null)
    function explicar() {
      try {
        if (localStorage.getItem(CLAVE_EXPLICADO)) return
        localStorage.setItem(CLAVE_EXPLICADO, '1')
      } catch {
        return
      }
      avisarRef.current('Con el mando: A abre, B vuelve, X o Y enseñan las opciones y L y R bajan y suben más deprisa')
    }
    // Safari solo abre Archivos y Fotos con un toque en la pantalla
    const alPedirFichero = (e: Event) => {
      if (clicDelMando && e.target instanceof HTMLInputElement && e.target.type === 'file') avisarRef.current('Para elegir un fichero, toca la pantalla: con el mando, el iPhone no lo permite')
    }
    window.addEventListener('pointerdown', alTocar, true)
    document.addEventListener('click', alPedirFichero, true)
    return () => {
      parar()
      window.removeEventListener('pointerdown', alTocar, true)
      document.removeEventListener('click', alPedirFichero, true)
      marcar(null)
    }
  }, [activo])
}
