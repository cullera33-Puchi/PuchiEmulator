/**
 * Registro para depurar desde el iPhone (guía de usabilidad, apartado 11). El usuario lo copia en
 * Ajustes y lo pega en el chat. 400 entradas como máximo, en localStorage.
 * Nunca se anotan nombres de juegos ni contenido de partidas: solo recuentos y lo que pasó.
 */
import { APP_VERSION } from './version'

export type Nivel = 'info' | 'aviso' | 'error'

export interface Entrada {
  t: string
  l: Nivel
  m: string
  x?: string
}

const CLAVE = 'puchiemulator-registro'
const MAXIMO = 400
let entradas: Entrada[] = leer()
const oyentes = new Set<() => void>()
const ultimas = new Map<string, number>()

function leer(): Entrada[] {
  try {
    const v = JSON.parse(localStorage.getItem(CLAVE) ?? '[]')
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

function escribir(): void {
  try {
    localStorage.setItem(CLAVE, JSON.stringify(entradas))
  } catch {
    // Almacenamiento lleno: se recorta y se reintenta una vez
    entradas = entradas.slice(-50)
    try {
      localStorage.setItem(CLAVE, JSON.stringify(entradas))
    } catch {
      // sin registro persistente
    }
  }
  oyentes.forEach((f) => f())
}

export function registrar(nivel: Nivel, mensaje: string, detalle?: unknown): void {
  // El mismo aviso, como mucho una vez por minuto
  const clave = `${nivel}|${mensaje}`
  const ahora = Date.now()
  if (nivel !== 'info' && ahora - (ultimas.get(clave) ?? 0) < 60_000) return
  ultimas.set(clave, ahora)
  const e: Entrada = { t: new Date(ahora).toISOString(), l: nivel, m: String(mensaje) }
  if (detalle !== undefined) {
    try {
      e.x = typeof detalle === 'string' ? detalle : JSON.stringify(detalle)
    } catch {
      e.x = String(detalle)
    }
  }
  entradas.push(e)
  if (entradas.length > MAXIMO) entradas = entradas.slice(-MAXIMO)
  escribir()
}

export function leerRegistro(): Entrada[] {
  return entradas
}

export function suscribirRegistro(f: () => void): () => void {
  oyentes.add(f)
  return () => oyentes.delete(f)
}

/** Borra el registro y devuelve una función para deshacerlo. */
export function borrarRegistro(): () => void {
  const antes = entradas
  entradas = []
  escribir()
  return () => {
    entradas = antes.concat(entradas).slice(-MAXIMO)
    escribir()
  }
}

export function modoApp(): 'instalada' | 'navegador' {
  try {
    if ((navigator as Navigator & { standalone?: boolean }).standalone || matchMedia('(display-mode: standalone)').matches) return 'instalada'
  } catch {
    // sin matchMedia
  }
  return 'navegador'
}

/**
 * Las entradas de la última partida (v0.43.3): desde la última vez que se abrió un juego hasta ahora,
 * con lo que pasara después (también si la app volvió a arrancar). Sin ningún juego abierto, todas. Un juego que se vuelve
 * a abrir solo por cambiar un ajuste es la misma partida (v0.129.0): se quedaba fuera todo lo de antes del cambio.
 */
export function entradasUltimaPartida(lista: Entrada[] = entradas): Entrada[] {
  for (let i = lista.length - 1; i >= 0; i--) {
    if (lista[i].m !== 'Juego abierto') continue
    if (/"reabierto":true/.test(lista[i].x ?? '') && lista.slice(0, i).some((e) => e.m === 'Juego abierto')) continue
    // Los pasos del arranque se anotan antes que «Juego abierto» (v0.105.0)
    while (i > 0 && lista[i - 1].m.startsWith('Arranque de ')) i--
    return lista.slice(i)
  }
  return lista
}

/**
 * El registro en texto, para pegarlo en el chat: entero, solo la última partida o, con `desde` (ms),
 * desde ese momento (la comprobación en el iPhone, v0.44.0)
 */
export function textoRegistro(recuentos = '', soloUltimaPartida = false, desde?: number): string {
  const cabecera = `PuchiEmulator v${APP_VERSION} | ${modoApp()} | ${navigator.userAgent} | ${new Date().toString()}${recuentos ? ` | ${recuentos}` : ''}${soloUltimaPartida ? ' | última partida' : ''}`
  const lista = desde !== undefined ? entradas.filter((e) => Date.parse(e.t) >= desde) : soloUltimaPartida ? entradasUltimaPartida() : entradas
  const lineas = lista.map((e) => `${e.t.replace('T', ' ').slice(5, 19)} [${e.l}] ${e.m}${e.x ? ` | ${e.x}` : ''}`)
  return `${cabecera}\n${lineas.length ? lineas.join('\n') : '(sin entradas)'}`
}

/**
 * Manda un texto con la hoja de compartir del iPhone (para pegarlo en el chat o enviarlo) y, si no
 * hay hoja, lo copia (v0.43.3).
 */
export async function enviarTexto(texto: string): Promise<'enviado' | 'copiado' | 'cancelado' | 'fallo'> {
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ text: texto })
      return 'enviado'
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') return 'cancelado'
    }
  }
  return (await copiarTexto(texto)) ? 'copiado' : 'fallo'
}

/** Errores no controlados, promesas rechazadas y console.error van al registro. */
export function capturarErrores(): void {
  window.addEventListener('error', (e) =>
    registrar('error', e.message || 'Error', `${(e.filename || '').split('/').pop()}:${e.lineno}:${e.colno}${e.error?.stack ? `\n${e.error.stack}` : ''}`),
  )
  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason as Error | undefined
    registrar('error', `Promesa rechazada: ${r?.message ?? String(e.reason)}`, r?.stack)
  })
  const original = console.error.bind(console)
  console.error = (...a: unknown[]) => {
    registrar('error', a.map((x) => (x as Error)?.message ?? String(x)).join(' '))
    original(...a)
  }
}

/** Copia al portapapeles, con el respaldo que necesita iOS. */
export async function copiarTexto(texto: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(texto)
    return true
  } catch {
    const ta = document.createElement('textarea')
    ta.value = texto
    ta.setAttribute('readonly', '')
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px;'
    document.body.appendChild(ta)
    ta.select()
    ta.setSelectionRange(0, texto.length)
    let ok = false
    try {
      ok = document.execCommand('copy')
    } catch {
      ok = false
    }
    ta.remove()
    return ok
  }
}
