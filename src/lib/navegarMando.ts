/**
 * Moverse por la app con el mando Bluetooth. En las hojas del juego (v0.50.0): con el menú del juego abierto, la cruceta
 * (o la palanca) recorre lo que se puede tocar en la hoja de arriba, A lo pulsa, B la cierra (como
 * tocar el fondo) y Start cierra el menú. A la izquierda y la derecha, un control segmentado cambia de
 * opción y un deslizador (el volumen) se mueve.
 *
 * A y B siguen las letras del mando que se usa (v0.95.0, `aceptaAbajo`): en un Kishi o en uno de Xbox, A es el de
 * abajo; con un mando que la app no conoce, lo que diga Ajustes, Mando (por su sitio, A el de la derecha).
 *
 * Fuera del juego (v0.85.0, `useMandoEnLaApp`), por el inicio, las bibliotecas, las estadísticas y los ajustes.
 *
 * Lo que hace cada botón en cada momento va a la barra de ayuda (`usoMando.ts`, v0.95.0). La palanca derecha desplaza
 * la pantalla.
 */
import { EN_ORDENADOR } from './ordenador'
import { useEffect, useRef } from 'react'
import { MANDO, pulsadosMando } from '../emulador/botones'
import { leerAjustes } from './ajustes'
import { aceptaAbajo, anotarUltimoMando } from './mandoFisico'
import { registrar } from './registro'
import { mantenerEncendida } from './tele'
import { ponerAyuda, ponerUso, usandoMando, type Ayuda } from './usoMando'

export { usandoMando } from './usoMando'

const ARRIBA = 1 << 12
const ABAJO = 1 << 13
const IZQUIERDA = 1 << 14
const DERECHA = 1 << 15

/** Por debajo de cualquier lista: el sitio del pie de una hoja para el mando */
const LEJOS = 1e6

/** Al mantener una dirección, empieza a repetirse a los 400 ms y sigue cada 120 */
const MS_REPETIR = 400
const MS_CADA = 120

/** En el ordenador (v0.222.0), también los campos de texto: se escribe con `TecladoMando` */
export const CAMPO_TEXTO = 'input:not([type]), input[type="text"], input[type="search"], input[type="number"], input[type="date"], textarea'
const SELECTOR = `button:not([disabled]), [role="radio"], [role="switch"], input[type="range"], select:not([disabled])${EN_ORDENADOR ? `, ${CAMPO_TEXTO}` : ', a[href]'}`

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

/** Qué hace cada botón en los menús: A acepta y B vuelve, según las letras del mando */
export function botonesMenu(): { aceptar: number; volver: number } {
  return aceptaAbajo(leerAjustes().mandoFisico) ? { aceptar: MANDO.ABAJO, volver: MANDO.DERECHA } : { aceptar: MANDO.DERECHA, volver: MANDO.ABAJO }
}

/** Botones que no se eligen pulsándolos en «Qué hace cada botón»: mueven el foco, aceptan o cierran */
const NO_SE_ELIGEN = ARRIBA | ABAJO | IZQUIERDA | DERECHA | MANDO.START | MANDO.SELECT | MANDO.CENTRAL

/**
 * En «Qué hace cada botón» (v0.95.0), pulsar un botón del mando lo elige, menos los que sirven para moverse por la
 * hoja (A, B y la cruceta), que se eligen con el foco. Así se encuentran también los traseros
 */
function eligeBoton(capa: HTMLElement, nuevos: number, aceptar: number, volver: number): boolean {
  const donde = capa.querySelector('[data-elige-boton]')
  const cuales = nuevos & ~(NO_SE_ELIGEN | aceptar | volver)
  if (!donde || !cuales) return false
  donde.dispatchEvent(new CustomEvent('boton-mando', { detail: 31 - Math.clz32(cuales & -cuales) }))
  return true
}

/** Lo que hacen los botones en una hoja, para la barra de ayuda */
/** Lo que cambia a los lados: deslizadores, controles segmentados y listas desplegables (v0.233.0), que un mando no puede abrir */
const deLado = (e: HTMLElement | null): boolean => e?.getAttribute('role') === 'radio' || (e instanceof HTMLInputElement && e.type === 'range') || e instanceof HTMLSelectElement

function ayudaDeHoja(capa: HTMLElement, foco: HTMLElement | null): Ayuda[] {
  const lados = deLado(foco)
  return [
    ...(lados ? [{ boton: 'cruceta', texto: 'Cambiar' } as const] : []),
    ...(foco instanceof HTMLSelectElement ? [] : [{ boton: 'aceptar', texto: foco?.dataset.ayuda ?? 'Elegir' } as const]),
    // En una hoja, lo que hacen X e Y con lo marcado, si lo dice (v0.236.0)
    ...(foco?.dataset.conOpciones ? [{ boton: 'opciones', texto: foco.dataset.conOpciones } as const] : []),
    { boton: 'volver', texto: capa.matches('[role="alertdialog"]') ? 'Cancelar' : 'Cerrar' },
  ]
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

/** Lo marcado: React quita la clase al volver a dibujar el elemento (al cambiar una opción), y se le vuelve a poner */
let marcado: HTMLElement | null = null

function marcar(el: HTMLElement | null): void {
  marcado = el
  document.querySelectorAll('.foco-mando').forEach((e) => e.classList.remove('foco-mando'))
  if (!el) return
  el.classList.add('foco-mando')
  el.focus({ preventScroll: true })
  // En una fila que se desliza (la vista de consola, v0.95.0), lo marcado va hacia el centro: se ve lo de los lados
  el.scrollIntoView({ block: 'nearest', inline: el.closest('[data-fila]') ? 'center' : 'nearest' })
  // El pie fijo de una hoja (v0.137.0) taparía lo marcado
  const pie = pieDe(el.closest('[role="dialog"]'))
  if (!pie || pie.contains(el)) return
  const tapado = el.getBoundingClientRect().bottom - pie.getBoundingClientRect().top
  if (tapado > 0) desplazable(el).scrollTop += tapado + 8
}

/** El pie de una hoja (`data-pie`, v0.137.0): su resumen y su botón, siempre a la vista. Para el mando, va detrás de todo lo demás */
const pieDe = (hoja: Element | null): HTMLElement | null => hoja?.querySelector<HTMLElement>('[data-pie]') ?? null

/** Escribe en un campo como si se tecleara: React no ve el valor puesto a mano */
export function escribirEn(c: HTMLInputElement | HTMLTextAreaElement, t: string): void {
  Object.getOwnPropertyDescriptor(c instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value')!.set!.call(c, t)
  c.dispatchEvent(new Event('input', { bubbles: true }))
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

/** Una vez por apertura de la app, al registro */
let usadoEnLaApp = false

/** Puntos por fotograma con la palanca derecha al fondo */
const PASO_DESPLAZAR = 16

/** La palanca derecha desplaza lo que se ve (v0.95.0), más deprisa cuanto más se inclina */
function desplazarConPalanca(mandos: readonly (Gamepad | null)[], donde: () => HTMLElement | null): boolean {
  let y = 0
  for (const m of mandos) if (Math.abs(m?.axes[3] ?? 0) > Math.abs(y)) y = m!.axes[3]
  if (Math.abs(y) < 0.2) return false
  const e = donde()
  if (e) e.scrollTop += Math.sign(y) * ((Math.abs(y) - 0.2) / 0.8) ** 1.5 * PASO_DESPLAZAR
  return true
}

/**
 * Lee los mandos en cada refresco y avisa de lo que se acaba de pulsar y de la dirección, que se repite al
 * mantenerla. Sin ningún mando, solo mira de vez en cuando (v0.85.0): el iPhone no los enseña hasta que se
 * pulsa un botón, y esa primera pulsación no cuenta.
 */
function escucharMandos(alPulsar: Pulsaciones, desplaza: () => HTMLElement | null, alFotograma?: (ahora: number) => void): () => void {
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
    // En el ordenador, con un juego delante, el mando es del juego (v0.222.0)
    if (EN_ORDENADOR && !document.hasFocus()) {
      // Lo que llegue pulsado al recuperarlo es del juego: con Select y Start aún abajo, el menú se cerraba nada más salir (v0.233.0)
      antes = -1
      return
    }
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
    // El botón de un aviso («Deshacer») no está en ninguna hoja: con Select (v0.233.0)
    const accion = nuevos & MANDO.SELECT ? document.querySelector<HTMLElement>('[data-accion-aviso]') : null
    if (accion) {
      ponerUso(true)
      accion.click()
      return
    }
    if (dir || nuevos) {
      anotarUltimoMando(mandos)
      alPulsar(nuevos, dir, ahora)
      ponerUso(true)
    }
    if (desplazarConPalanca(mandos, desplaza)) ponerUso(true)
    if (marcado?.isConnected && !marcado.classList.contains('foco-mando')) marcado.classList.add('foco-mando')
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
  if (foco instanceof HTMLSelectElement) {
    // La de escribirla a mano no: con el mando no hay teclado
    const valen = Array.from(foco.options).filter((o) => !o.disabled && (EN_ORDENADOR || o.dataset.sinMando === undefined))
    const o = valen[valen.indexOf(foco.selectedOptions[0]) + lado]
    if (!o) return foco
    foco.value = o.value
    foco.dispatchEvent(new Event('change', { bubbles: true }))
    return foco
  }
  if (foco instanceof HTMLInputElement && foco.type === 'date') {
    const [a, m, d] = (foco.value || foco.max).split('-').map(Number)
    if (!a) return foco
    const t = new Date(Date.UTC(a, m - 1, d + (foco.value ? lado : 0))).toISOString().slice(0, 10)
    if (!foco.max || t <= foco.max) escribirEn(foco, t)
    return foco
  }
  if (foco.getAttribute('role') !== 'radio') return null
  const grupo = foco.closest('[role="radiogroup"]')
  const radios = grupo ? Array.from(grupo.querySelectorAll<HTMLElement>('[role="radio"]')) : []
  const siguiente = radios[radios.indexOf(foco) + lado]
  if (!siguiente) return foco
  marcar(siguiente)
  // Donde pasar por encima ya cambia algo que no se quería tocar, solo con la A (v0.233.0)
  if (!grupo!.hasAttribute('data-solo-a')) siguiente.click()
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
    let columna: number | undefined
    let usado = false
    let revision = 0
    // Lo último marcado en cada hoja, mientras el menú sigue abierto (v0.95.0): al volver de «Pantalla» al menú se sigue ahí
    const recordado = new Map<string, { nombre: string; sitio: number }>()
    const claveDe = (capa: HTMLElement) => (capa.querySelector('[role="dialog"]') ?? capa).getAttribute('aria-label') ?? ''
    const poner = (el: HTMLElement, capa: HTMLElement, lista: HTMLElement[]) => {
      foco = el
      marcar(el)
      ponerAyuda(ayudaDeHoja(capa, el))
      recordado.set(claveDe(capa), { nombre: nombreDe(el), sitio: lista.indexOf(el) })
    }
    /** El primero, o «Cancelar» en una confirmación (v0.51.8: que una A de más no la acepte sin verla). En una lista de opciones, la primera (v0.225.0) */
    const inicial = (capa: HTMLElement, lista: HTMLElement[]) => {
      if (capa.matches('[role="alertdialog"]:not([data-varias])')) return lista[lista.length - 1]
      const antes = recordado.get(claveDe(capa))
      return (antes && (lista.find((e) => nombreDe(e) === antes.nombre) ?? lista[antes.sitio])) ?? lista[0]
    }
    const parar = escucharMandos((nuevos, dir) => {
      const capa = capaDeArriba()
      // La última es la que se ve encima (v0.94.1): con «Hora de dormir» sobre «En pausa», A reanudaba el juego por debajo
      const tapa = capa ? null : (Array.from(document.querySelectorAll<HTMLElement>('[data-capa-mando]')).at(-1) ?? null)
      if (!capa && !tapa) return
      if (!usado) {
        usado = true
        registrar('info', 'Menú con el mando')
      }
      const { aceptar, volver } = botonesMenu()
      if (!capa) {
        // Un aviso con un solo botón («En pausa»): A o Start lo pulsa, sin tener que marcarlo antes
        const lista = tapa!.matches('button') ? [tapa!] : Array.from(tapa!.querySelectorAll<HTMLElement>('button'))
        if (!lista.length) return
        ponerAyuda([{ boton: 'aceptar', texto: lista.length === 1 ? 'Seguir' : 'Elegir' }])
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
      if (eligeBoton(capa, nuevos, aceptar, volver)) return
      const lista = elegibles(capa)
      if (!lista.length) return
      // El foco de antes, si sigue en la hoja de arriba. Si no, esa pulsación solo marca
      if (!foco || !lista.includes(foco)) {
        columna = undefined
        poner(inicial(capa, lista), capa, lista)
        return
      }
      if (nuevos & aceptar) {
        poner(foco, capa, lista)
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
      // Por donde se ve (v0.95.0), que en horizontal el menú va en dos columnas; si por ahí no hay nada, el siguiente
      const vertical = !lado
      const actual = lista.indexOf(foco)
      const cajas = lista.map(cajaDe)
      let i = masCercano(cajas, actual, vertical ? (dir & ARRIBA ? 'arriba' : 'abajo') : lado < 0 ? 'izquierda' : 'derecha', vertical ? columna : undefined)
      columna = vertical && i >= 0 ? columnaTras(cajas[actual], cajas[i], columna) : undefined
      if (i < 0 && vertical) {
        i = Math.min(lista.length - 1, Math.max(0, actual + (dir & ARRIBA ? -1 : 1)))
      }
      if (i < 0) return
      poner(lista[i], capa, lista)
    }, () => {
      const capa = capaDeArriba()
      return capa && desplazable(capa.querySelector<HTMLElement>('[role="dialog"]') ?? capa)
    }, () => {
      // Hoja recién abierta, con el mando en uso: se marca sin esperar a otra pulsación (v0.95.0)
      if (!usandoMando() || ++revision % 8) return
      const capa = capaDeArriba()
      if (!capa) return
      const lista = elegibles(capa)
      if (!lista.length || (foco?.isConnected && lista.includes(foco))) return
      columna = undefined
      poner(inicial(capa, lista), capa, lista)
    })
    return () => {
      parar()
      marcar(null)
      ponerAyuda([])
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
    let centro = 0
    if (vertical) {
      lejos = dir === 'abajo' ? c.y - (a.y + a.alto) : a.y - (c.y + c.alto)
      // Hasta un cuarto de solape: las filas de una rejilla no siempre acaban a la misma altura
      if (lejos < -Math.min(a.alto, c.alto) / 4) return
      // Sin una columna por la que ir, lo que está justo debajo o encima de una parte de lo marcado no se desvía (v0.95.0):
      // desde una fila ancha se saltaba la siguiente si no llegaba al centro
      desvio = columna === undefined && Math.min(a.x + a.ancho, c.x + c.ancho) > Math.max(a.x, c.x) ? 0 : Math.max(0, c.x - cx, cx - (c.x + c.ancho))
      // Y de una ancha a varias estrechas, a la primera
      centro = columna === undefined && a.ancho > 2 * c.ancho ? Math.abs(c.x - a.x) : Math.abs(c.x + c.ancho / 2 - cx)
    } else {
      lejos = dir === 'derecha' ? c.x - (a.x + a.ancho) : a.x - (c.x + c.ancho)
      if (lejos < -Math.min(a.ancho, c.ancho) / 4) return
      const comun = Math.min(a.y + a.alto, c.y + c.alto) - Math.max(a.y, c.y)
      if (comun <= Math.min(a.alto, c.alto) / 4) return
      desvio = Math.abs(c.y + c.alto / 2 - (a.y + a.alto / 2))
    }
    // Vertical: primero la fila más cercana, y dentro de ella, la columna
    const puntos = Math.max(0, lejos) + desvio * (vertical ? 1.5 : 0.5) + centro * 0.01
    if (puntos < menor) {
      menor = puntos
      mejor = i
    }
  })
  return mejor
}

const cajaDe = (e: HTMLElement): Caja => {
  const r = e.getBoundingClientRect()
  return { x: r.x, y: r.y, ancho: r.width, alto: r.height }
}

/** La columna por la que se sigue bajando o subiendo después de pasar de `a` a `c`: la de `a`, o la de `c` si `a` es una fila ancha */
export const columnaTras = (a: Caja, c: Caja, columna?: number): number => columna ?? (a.ancho > 2 * c.ancho ? c.x + c.ancho / 2 : a.x + a.ancho / 2)

/** La página que se ve: la de un apartado de Ajustes, encima de su lista, o la de la pantalla */
function paginaDe(capa: HTMLElement): HTMLElement {
  return Array.from(capa.querySelectorAll<HTMLElement>('[data-pagina]')).at(-1) ?? capa
}

/** La que se desplaza: la propia capa o la página del apartado */
function desplazable(e: HTMLElement): HTMLElement {
  for (let p: HTMLElement | null = e; p; p = p.parentElement) if (p.scrollHeight > p.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(p).overflowY)) return p
  return e
}

/** Lo que la pantalla sigue encendida, fuera de un juego, tras la última pulsación */
const MS_DESPIERTA = 3 * 60_000

/** Lo marcado no se ve: ha quedado por encima de la cabecera o por debajo de la pantalla */
function fueraDeVista(e: HTMLElement): boolean {
  if (e.closest('.cabecera-fija')) return false
  const r = e.getBoundingClientRect()
  const centro = r.y + r.height / 2
  return centro < 40 || centro > window.innerHeight - 10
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
 * abre, B vuelve atrás, X enseña las opciones del juego o la consola marcada, Y pone el juego en favoritos, L1 y R1
 * pasan de una consola a otra dentro de una biblioteca y los gatillos saltan varias filas (v0.95.0).
 * `avisar`: para lo que Safari solo deja hacer con un toque.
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
    let dormir = 0
    let sinContenido = 0
    /** Por dónde se iba al pasar al pie de una hoja, para volver ahí al subir (v0.137.0) */
    let antesDelPie: HTMLElement | null = null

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
    /** Lo último marcado en cada hoja mientras sigue abierta (v0.95.0): al cerrar la de encima se vuelve a ello */
    const enHojas = new WeakMap<HTMLElement, { nombre: string; sitio: number }>()
    const recordar = (el: HTMLElement, capa: HTMLElement) => {
      const dato = { nombre: nombreDe(el), sitio: listaDe(capa).indexOf(el) }
      if (esHoja(capa)) enHojas.set(capa, dato)
      else recordados.set(claveDe(capa), dato)
    }
    /** Lo que hacen los botones con lo marcado, para la barra de ayuda (v0.95.0) */
    const explicarBotones = (el: HTMLElement, capa: HTMLElement) => {
      if (esHoja(capa)) return ponerAyuda(ayudaDeHoja(capa, el))
      const ayuda: Ayuda[] = [{ boton: 'aceptar', texto: el.dataset.ayuda ?? 'Elegir' }]
      if (deLado(el)) ayuda.unshift({ boton: 'cruceta', texto: 'Cambiar' })
      if (volverDe(capa)) ayuda.push({ boton: 'volver', texto: 'Volver' })
      if (el.dataset.juego || el.dataset.conOpciones !== undefined || conOpciones(el)) ayuda.push({ boton: 'opciones', texto: 'Opciones' })
      if (el.dataset.juego) ayuda.push({ boton: 'favorito', texto: 'Favorito' })
      if (hombro(capa, 'derecha') || hombro(capa, 'izquierda')) ayuda.push({ boton: 'hombros', texto: 'Otra consola' })
      ponerAyuda(ayuda)
    }
    const poner = (el: HTMLElement | null, capa: HTMLElement | null) => {
      foco = el
      capaDelFoco = capa
      marcar(el)
      if (el && capa) {
        recordar(el, capa)
        explicarBotones(el, capa)
      }
    }
    /** El botón «…» de lo marcado, que va a su lado */
    const conOpciones = (el: HTMLElement) => {
      const l = el.parentElement?.querySelectorAll<HTMLElement>('[data-opciones]')
      return l?.length === 1 ? l[0] : null
    }
    const volverDe = (capa: HTMLElement) =>
      Array.from(capa.querySelectorAll<HTMLElement>('[data-volver]'))
        .filter((e) => e.getClientRects().length > 0 && !e.closest('[aria-hidden="true"]'))
        .at(-1)
    /** Lo que hacen L1 y R1 en una pantalla: el botón que lo dice (la consola de antes o la siguiente) */
    const hombro = (capa: HTMLElement, lado: 'izquierda' | 'derecha') =>
      Array.from(capa.querySelectorAll<HTMLButtonElement>(`[data-hombro="${lado}"]`)).find((e) => !e.disabled && e.getClientRects().length > 0)
    /** Lo que se marca al llegar: lo de la última vez, lo que diga la pantalla o lo primero del contenido */
    const inicial = (capa: HTMLElement): HTMLElement | null => {
      const lista = listaDe(capa)
      if (capa.matches('[role="alertdialog"]')) return (capa.matches('[data-varias]') ? lista[0] : lista.at(-1)) ?? null
      const antes = esHoja(capa) ? enHojas.get(capa) : recordados.get(claveDe(capa))
      // En una hoja que cambia de contenido, su botón principal (v0.137.0)
      if (esHoja(capa)) return lista.find((e) => e.matches('[data-foco-inicial]')) ?? (antes && (lista.find((e) => nombreDe(e) === antes.nombre) ?? lista[antes.sitio])) ?? lista[0] ?? null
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
      const pie = esHoja(capa) ? pieDe(capa) : null
      const enPie = !!pie?.contains(foco)
      if (enPie && dir === 'arriba' && antesDelPie && lista.includes(antesDelPie)) {
        columna = undefined
        poner(antesDelPie, capa)
        return true
      }
      const cajas = lista.map((e) => {
        const r = e.getBoundingClientRect()
        // La cabecera está fija: cuenta como lo primero de la página, no donde se ve al bajar
        return { x: r.x, y: e.closest('.cabecera-fija') ? r.y - alto : pie?.contains(e) ? r.y + LEJOS : r.y, ancho: r.width, alto: r.height }
      })
      let i = masCercano(cajas, actual, dir, columna)
      // A la derecha del todo, el botón del pie: con cientos de juegos, bajar hasta él sería eterno
      if (i < 0 && dir === 'derecha' && pie && !enPie) i = lista.findIndex((e) => pie.contains(e))
      if (i < 0) return false
      if (!enPie && pie?.contains(lista[i])) antesDelPie = foco
      const vertical = dir === 'arriba' || dir === 'abajo'
      // Al bajar por una fila ancha se conserva la columna por la que se iba
      columna = vertical ? columnaTras(cajas[actual], cajas[i], columna) : undefined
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
        const primera = !usandoMando()
        if (!usadoEnLaApp) {
          usadoEnLaApp = true
          registrar('info', 'Moverse con el mando')
          explicar()
        }
        // La pantalla no se apaga mientras se busca un juego con el mando: el iPhone no lo cuenta como tocarla (v0.95.0)
        mantenerEncendida(true)
        clearTimeout(dormir)
        dormir = window.setTimeout(() => mantenerEncendida(false), MS_DESPIERTA)
        const { aceptar, volver } = botonesMenu()
        const hoja = esHoja(capa)
        if (nuevos & volver || (hoja && nuevos & MANDO.START)) {
          if (hoja) cerrarCapa(capa)
          else {
            const atras = volverDe(capa)
            if (atras) clic(atras)
          }
          return
        }
        if (hoja && eligeBoton(capa, nuevos, aceptar, volver)) return
        // Con la mano en el mando por primera vez, o si lo marcado ya no está, esa pulsación solo marca
        if (primera || !foco || capaDelFoco !== capa || !listaDe(capa).includes(foco)) {
          columna = undefined
          poner(inicial(capa), capa)
          return
        }
        // Tras desplazarse con la palanca derecha, lo marcado puede haber quedado fuera: se sigue desde lo que se ve
        if (dir && fueraDeVista(foco)) {
          const visible = listaDe(capa).find((e) => !e.closest('.cabecera-fija') && !fueraDeVista(e))
          if (visible) {
            columna = undefined
            poner(visible, capa)
            return
          }
        }
        if (nuevos & (aceptar | MANDO.START)) {
          recordar(foco, capa)
          clic(foco)
          return
        }
        // Y, en un juego: a favoritos o fuera de ellos (v0.95.0). Lo atiende la pantalla
        if (nuevos & MANDO.ARRIBA && foco.dataset.juego) {
          foco.dispatchEvent(new CustomEvent('favorito', { bubbles: true, detail: foco.dataset.juego }))
          return
        }
        if (nuevos & (MANDO.ARRIBA | MANDO.IZQUIERDA)) {
          const opciones = conOpciones(foco)
          if (opciones) return clic(opciones)
          // Sin botón «…» (las carátulas del inicio, v0.86.0): lo mismo que mantenerlo pulsado
          foco.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
          return
        }
        if (nuevos & (MANDO.L1 | MANDO.R1 | MANDO.L2 | MANDO.R2)) {
          const adelante = !!(nuevos & (MANDO.R1 | MANDO.R2))
          // L1 y R1, a la consola de antes o a la siguiente (v0.95.0), donde la pantalla lo ofrece
          if (nuevos & (MANDO.L1 | MANDO.R1)) {
            const b = hombro(capa, adelante ? 'derecha' : 'izquierda')
            if (b) return clic(b)
            if (hombro(capa, adelante ? 'izquierda' : 'derecha')) return
          }
          // Y si no, y con los gatillos, varias filas de golpe (o varios a los lados, en una fila que se desliza)
          const enFila = !!foco.closest('[data-fila]')
          for (let i = 0; i < 4; i++) if (!mover(capa, enFila ? (adelante ? 'derecha' : 'izquierda') : adelante ? 'abajo' : 'arriba')) break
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
        const capa = capaActual()
        return capa && desplazable(esHoja(capa) ? (capa.querySelector<HTMLElement>('[role="dialog"]') ?? capa) : capa)
      },
      () => {
        // Pantalla nueva (o lo marcado ha desaparecido): se marca sin esperar a otra pulsación
        if (!usandoMando() || ++revision % 8) return
        const capa = capaActual()
        if (!capa || (foco?.isConnected && capaDelFoco === capa && foco.getClientRects().length)) return
        const el = inicial(capa)
        // Los juegos de una biblioteca tardan un momento en salir (v0.95.0): sin esperarlos se marcaba «‹ Consolas». Hasta 1,5 s
        if (!esHoja(capa) && el?.closest('.cabecera-fija') && listaDe(capa).every((e) => e.closest('.cabecera-fija')) && ++sinContenido < 12) return
        sinContenido = 0
        columna = undefined
        poner(el, capa)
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
      avisarRef.current('Con el mando: abajo ves lo que hace cada botón, y la palanca derecha baja y sube la pantalla')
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
      clearTimeout(dormir)
      mantenerEncendida(false)
      marcar(null)
      ponerAyuda([])
    }
  }, [activo])
}
