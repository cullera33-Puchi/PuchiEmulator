/**
 * El permiso de Google Drive (v0.222.0, petición del usuario: sincronizar las partidas por ahí, como en su app de libros). Solo
 * `drive.file`: la app ve los ficheros que ha creado ella y ninguno más. El permiso dura una hora y no hay servidor que lo renueve, así que
 * cada vez que caduca se abre la ventana de Google, que se cierra sola si ya se había aceptado.
 *
 * No se usa la ventana de Google Identity Services: la app va aislada (COOP, por los hilos de los emuladores) y esa ventana no podría
 * contestarle. Google vuelve a `conectar.html`, que es de la app y le deja el permiso en este mismo aparato.
 */
import { registrar } from './registro'

const CLIENTE = '166734125487-5qi549lvfhalgvb5hppnilkvl99u707f.apps.googleusercontent.com'
const VUELTA_A = 'https://cullera33-puchi.github.io/PuchiEmulator/conectar.html'
const PERMISO = 'https://www.googleapis.com/auth/drive.file'
const SESION = 'puchiemulator-google'
const PEDIDO = 'puchiemulator-google-pedido'
const VUELTA = 'puchiemulator-google-vuelta'
/** Con menos de esto por delante se pide otro: una sincronización no se puede quedar a medias */
const MARGEN_MS = 5 * 60_000
const ESPERA_MS = 3 * 60_000

interface Sesion {
  token: string
  caduca: number
  cuenta?: string
  /** Permiso nuevo: puede ser de otra cuenta */
  porMirar?: boolean
}

export class ErrorGoogle extends Error {
  /** La ventana no se ha podido abrir: en la misma sí */
  enLaMisma = false
}

function leer(): Sesion | null {
  try {
    return JSON.parse(localStorage.getItem(SESION) ?? 'null') as Sesion | null
  } catch {
    return null
  }
}
const guardar = (s: Sesion) => localStorage.setItem(SESION, JSON.stringify(s))

/** Ya se ha conectado alguna vez, aunque el permiso haya caducado */
export const conectado = (): boolean => !!leer()
export const cuentaGoogle = (): string | undefined => leer()?.cuenta
export const permisoVigente = (): string | null => {
  const s = leer()
  return s?.token && Date.now() < s.caduca - MARGEN_MS ? s.token : null
}

export function ponerCuenta(cuenta: string): void {
  const s = leer()
  if (s) guardar({ token: s.token, caduca: s.caduca, cuenta })
}

/** Falta saber de qué cuenta es el permiso (v0.232.0): al pedirlo otra vez se puede haber elegido otra */
export const faltaCuenta = (): boolean => {
  const s = leer()
  return !!s && (!s.cuenta || !!s.porMirar)
}

/** Google ya no lo acepta: la próxima vez se pide otro */
export function caducar(): void {
  const s = leer()
  if (s) guardar({ ...s, caduca: 0 })
}

/** Solo se olvida aquí. No se retira el permiso en Google, que es el mismo de la app de libros */
export function desconectar(): void {
  for (const k of [SESION, PEDIDO, VUELTA]) localStorage.removeItem(k)
}

function direccion(modo: 'ventana' | 'misma' | 'ordenador', solo = false): string {
  const estado = `${modo}.${[...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('')}`
  localStorage.setItem(PEDIDO, estado)
  localStorage.removeItem(VUELTA)
  const cuenta = cuentaGoogle()
  return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ client_id: CLIENTE, redirect_uri: VUELTA_A, response_type: 'token', scope: PERMISO, state: estado, ...(cuenta ? { login_hint: cuenta } : {}), ...(solo ? { prompt: 'none' } : {}) })}`
}

// Con «prompt=none» Google contesta al momento, sin enseñar nada: o da el permiso o dice que hace falta el usuario (v0.233.0)
const ENTRA = 'Google pide que entres otra vez con tu cuenta: toca «Sincronizar ahora».'
const MOTIVOS: Record<string, string> = { interaction_required: ENTRA, login_required: ENTRA, consent_required: ENTRA, account_selection_required: ENTRA, access_denied: 'No has dado permiso a la app en Google. Vuelve a intentarlo y acepta.' }

/** Lo que ha dejado `conectar.html`, si es la respuesta a lo que se ha pedido. null, si aún no hay nada */
export function recogerPermiso(): string | null {
  const t = localStorage.getItem(VUELTA)
  if (t === null) return null
  const p = new URLSearchParams(t)
  localStorage.removeItem(VUELTA)
  const pedido = localStorage.getItem(PEDIDO)
  if (!pedido || p.get('state') !== pedido) return null
  localStorage.removeItem(PEDIDO)
  const error = p.get('error')
  if (error) {
    registrar('aviso', 'Google no ha dado permiso', error)
    throw new ErrorGoogle(MOTIVOS[error] ?? 'No se ha podido conectar con Google. Inténtalo otra vez.')
  }
  const token = p.get('access_token')
  if (!token || !(p.get('scope') ?? '').split(' ').includes(PERMISO)) throw new ErrorGoogle('Falta el permiso de Google Drive: al entrar, deja marcada su casilla.')
  const { cuenta } = leer() ?? {}
  guardar({ token, caduca: Date.now() + (Number(p.get('expires_in')) || 3600) * 1000, ...(cuenta ? { cuenta, porMirar: true } : {}) })
  registrar('info', 'Google Drive conectado')
  return token
}

let cerrarVentana: (() => void) | null = null
/** Deja de esperar a la ventana de Google */
export const dejarDeEsperar = () => cerrarVentana?.()

/**
 * Un permiso que valga. Si hay que pedirlo abre la ventana de Google, así que tiene que llamarse en el mismo toque, sin ninguna espera antes.
 * `solo`, sin que nadie lo haya pedido: espera poco, y si Google quiere algo del usuario lo deja
 */
export function pedirPermiso({ ordenador = false, solo = false } = {}): Promise<string> {
  const vale = permisoVigente()
  if (vale) return Promise.resolve(vale)
  const v = window.open(direccion(ordenador ? 'ordenador' : 'ventana', solo), 'puchiemulator-google', 'popup,width=520,height=680')
  if (!v) {
    const e = new ErrorGoogle('No se ha podido abrir la ventana de Google.')
    e.enLaMisma = true
    return Promise.reject(e)
  }
  return new Promise((bien, mal) => {
    let canal: BroadcastChannel | undefined
    const fin = () => {
      clearInterval(reloj)
      clearTimeout(tope)
      canal?.close()
      cerrarVentana = null
      try {
        v.close()
      } catch {
        // Con la app aislada, la ventana ya no es suya: se cierra ella
      }
    }
    const mirar = () => {
      try {
        // O lo ha recogido otra petición que estaba a medias
        const t = recogerPermiso() ?? permisoVigente()
        if (!t) return
        fin()
        bien(t)
      } catch (e) {
        fin()
        mal(e as Error)
      }
    }
    const reloj = setInterval(mirar, 400)
    const rendirse = (por: string) => {
      fin()
      const e = new ErrorGoogle(por)
      e.enLaMisma = true
      mal(e)
    }
    const tope = setTimeout(() => rendirse('Google no ha contestado.'), solo ? 20_000 : ESPERA_MS)
    cerrarVentana = () => rendirse('Cancelado')
    try {
      canal = new BroadcastChannel('puchiemulator-google')
      canal.onmessage = mirar
    } catch {
      // Sin canal, con el reloj
    }
  })
}

/** Sin ventana aparte: la app se va a Google y vuelve. `recogerPermiso` lo encuentra al abrirse */
export const pedirEnLaMisma = (): void => location.assign(direccion('misma'))
