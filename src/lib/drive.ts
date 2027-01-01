/** Lo justo de la API de Google Drive (v0.222.0): una carpeta de la app con un fichero por aparato */
import { caducar } from './google'

const API = 'https://www.googleapis.com/drive/v3/files'
const SUBIDA = 'https://www.googleapis.com/upload/drive/v3/files'
const CARPETA = 'application/vnd.google-apps.folder'
const CAMPOS = 'id,name,size,modifiedTime,md5Checksum,appProperties'
/** Por encima, Google pide subirlo en dos pasos */
const DE_UNA_VEZ = 4 * 1024 * 1024

export interface FicheroDrive {
  id: string
  name: string
  size?: string
  modifiedTime: string
  md5Checksum?: string
  appProperties?: Record<string, string>
}

export class ErrorDrive extends Error {}

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function pedir(token: string, url: string, o: RequestInit & { ms?: number } = {}): Promise<Response> {
  for (let intento = 1; ; intento++) {
    let r: Response
    try {
      r = await fetch(url, { ...o, cache: 'no-store', signal: AbortSignal.timeout(o.ms ?? 30_000), headers: { ...o.headers, Authorization: `Bearer ${token}` } })
    } catch (e) {
      throw new ErrorDrive(!navigator.onLine ? 'Sin conexión.' : (e as Error).name === 'TimeoutError' ? 'Google Drive tarda demasiado en contestar.' : 'No se ha podido hablar con Google Drive.')
    }
    if (r.ok) return r
    const motivo = ((await r.json().catch(() => null)) as { error?: { errors?: { reason?: string }[] } } | null)?.error?.errors?.[0]?.reason ?? ''
    const ocupado = r.status === 429 || r.status >= 500 || /rateLimitExceeded/i.test(motivo)
    if (ocupado && intento < 3) {
      await esperar(1000 * 2 ** (intento - 1))
      continue
    }
    if (r.status === 401) {
      caducar()
      throw new ErrorDrive('El permiso de Google ha caducado. Vuelve a pulsar «Sincronizar».')
    }
    if (motivo === 'storageQuotaExceeded') throw new ErrorDrive('Tu Google Drive está lleno.')
    if (ocupado) throw new ErrorDrive('Google Drive no contesta ahora mismo. Prueba en un rato.')
    throw new ErrorDrive(`Google Drive no ha dejado hacerlo (${r.status}${motivo ? `, ${motivo}` : ''}).`)
  }
}

async function buscar(token: string, q: string): Promise<FicheroDrive[]> {
  const r = await pedir(token, `${API}?${new URLSearchParams({ q, fields: `files(${CAMPOS})`, orderBy: 'createdTime', spaces: 'drive', pageSize: '100' })}`)
  return ((await r.json()) as { files?: FicheroDrive[] }).files ?? []
}

export async function cuentaDe(token: string): Promise<string | undefined> {
  const r = await pedir(token, 'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)')
  return ((await r.json()) as { user?: { emailAddress?: string } }).user?.emailAddress
}

/** La carpeta de la app; si no está, la crea. Con dos a la vez, todos usan la más antigua */
export async function carpetaDrive(token: string): Promise<string> {
  const q = `mimeType = '${CARPETA}' and appProperties has { key='app' and value='puchiemulator' } and trashed = false`
  const ya = (await buscar(token, q))[0]
  if (ya) return ya.id
  await pedir(token, `${API}?fields=id`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'PuchiEmulator', mimeType: CARPETA, appProperties: { app: 'puchiemulator' } }),
  })
  // Otra vez la búsqueda: si el otro aparato la acaba de crear también, los dos eligen la misma
  const id = (await buscar(token, q))[0]?.id
  if (!id) throw new ErrorDrive('Google Drive no ha creado la carpeta. Prueba en un rato.')
  return id
}

export const ficherosDe = (token: string, carpeta: string) => buscar(token, `'${carpeta}' in parents and trashed = false`)

export async function bajarDrive(token: string, f: FicheroDrive): Promise<Uint8Array<ArrayBuffer>> {
  const r = await pedir(token, `${API}/${encodeURIComponent(f.id)}?alt=media`, { ms: 5 * 60_000 })
  let b: Uint8Array<ArrayBuffer>
  try {
    b = new Uint8Array(await r.arrayBuffer())
  } catch {
    throw new ErrorDrive('Se ha cortado la conexión con Google Drive.')
  }
  if (f.size && Number(f.size) !== b.length) throw new ErrorDrive('Google Drive ha dado el fichero a medias. Prueba otra vez.')
  return b
}

/** Sube `datos` como el fichero `antes` o, si no lo hay, uno nuevo. Google guarda las versiones anteriores un mes */
export async function subirDrive(token: string, carpeta: string, nombre: string, datos: Uint8Array<ArrayBuffer>, propiedades: Record<string, string>, antes?: FicheroDrive): Promise<FicheroDrive> {
  const ficha = JSON.stringify({ name: nombre, mimeType: 'application/zip', appProperties: { app: 'puchiemulator', ...propiedades }, ...(antes ? {} : { parents: [carpeta] }) })
  const ruta = antes ? `${SUBIDA}/${encodeURIComponent(antes.id)}` : SUBIDA
  const method = antes ? 'PATCH' : 'POST'
  let r: Response
  if (datos.length <= DE_UNA_VEZ) {
    const corte = `puchi-${crypto.randomUUID()}`
    r = await pedir(token, `${ruta}?uploadType=multipart&fields=${CAMPOS}`, {
      method,
      headers: { 'Content-Type': `multipart/related; boundary=${corte}` },
      body: new Blob([`--${corte}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${ficha}\r\n--${corte}\r\nContent-Type: application/zip\r\n\r\n`, datos, `\r\n--${corte}--\r\n`]),
      ms: 2 * 60_000,
    })
  } else {
    const a = await pedir(token, `${ruta}?uploadType=resumable&fields=${CAMPOS}`, { method, headers: { 'Content-Type': 'application/json', 'X-Upload-Content-Type': 'application/zip', 'X-Upload-Content-Length': String(datos.length) }, body: ficha })
    const destino = a.headers.get('Location')
    if (!destino) throw new ErrorDrive('Google Drive no ha dejado subir el fichero.')
    r = await pedir(token, destino, { method: 'PUT', headers: { 'Content-Type': 'application/zip' }, body: datos, ms: 10 * 60_000 })
  }
  const f = (await r.json()) as FicheroDrive
  if (f.size && Number(f.size) !== datos.length) throw new ErrorDrive('El fichero ha llegado a medias a Google Drive. Prueba otra vez.')
  return f
}
