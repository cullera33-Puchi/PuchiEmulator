/**
 * GameCube: si la app se cierra sola con un juego abierto (v0.81.6). Cuando iOS cierra la página (por
 * memoria o por un fallo del motor de Safari), no queda error que recoger: la página vuelve a arrancar.
 * Cada línea del rastro del arranque se guarda aquí; al cerrar el juego se quita. Si al abrir la app sigue
 * ahí, el registro dice dónde estaba el juego la última vez que se supo de él.
 */
import { registrar } from './registro'
import { APP_VERSION } from './version'

const CLAVE = 'puchiemulator-gc-rastro'
/**
 * Juegos que no traducen sus módulos (v0.81.11): la app se cerró mientras se traducía uno. Hasta la
 * siguiente versión de la app, ese juego sigue con el ejecutable traducido y los módulos con Dolphin.
 */
const CLAVE_MODULOS = 'puchiemulator-gc-sin-modulos'

/** Si este juego (código del disco) no debe traducir sus módulos */
export function sinModulosGc(juego: string | undefined): boolean {
  if (!juego) return false
  try {
    const g = JSON.parse(localStorage.getItem(CLAVE_MODULOS) || 'null') as { version: string; juegos: string[] } | null
    return !!g && g.version === APP_VERSION && g.juegos.includes(juego)
  } catch {
    return false
  }
}

function marcarSinModulos(juego: string): void {
  try {
    const g = JSON.parse(localStorage.getItem(CLAVE_MODULOS) || 'null') as { version: string; juegos: string[] } | null
    const juegos = g && g.version === APP_VERSION ? g.juegos : []
    if (!juegos.includes(juego)) juegos.push(juego)
    localStorage.setItem(CLAVE_MODULOS, JSON.stringify({ version: APP_VERSION, juegos }))
  } catch {
    // sin almacenamiento
  }
}

/** La última línea del rastro del arranque de GameCube, con la hora */
export function anotarRastroGc(datos: unknown): void {
  try {
    localStorage.setItem(CLAVE, JSON.stringify({ hora: new Date().toISOString(), datos }))
  } catch {
    // sin almacenamiento
  }
}

/** El juego se ha cerrado bien */
export function olvidarRastroGc(): void {
  try {
    localStorage.removeItem(CLAVE)
  } catch {
    // sin almacenamiento
  }
}

/** Al abrir la app: si quedó un rastro, la app se cerró con la GameCube abierta (o iOS la quitó en segundo plano) */
export function revisarCierreGc(): void {
  let guardado: string | null = null
  try {
    guardado = localStorage.getItem(CLAVE)
  } catch {
    return
  }
  if (!guardado) return
  olvidarRastroGc()
  try {
    const { hora, datos } = JSON.parse(guardado) as { hora: string; datos: Record<string, unknown> }
    // Cerrada mientras traducía un módulo del juego: la próxima vez, sin traducir módulos
    const porModulo = datos?.paso === 'traduciendo módulo' && typeof datos.juego === 'string'
    if (porModulo) marcarSinModulos(datos.juego as string)
    registrar('aviso', 'La app se cerró con la GameCube abierta', { ultimoRastro: hora, ...datos, ...(porModulo ? { modulos: 'sin traducir hasta la próxima versión' } : {}) })
  } catch {
    // marca estropeada
  }
}
