/** Un Google de mentira para las pruebas: da el permiso al momento y guarda los ficheros de Drive en la memoria */
import type { BrowserContext } from '@playwright/test'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

interface Fichero {
  id: string
  name: string
  mimeType: string
  parents: string[]
  appProperties: Record<string, string>
  modifiedTime: string
  datos: Buffer
}

export class DriveFalso {
  ficheros: Fichero[] = []
  permisos = 0
  /** Sin conexión con Google */
  caido = false
  private n = 0
  private subidas = new Map<string, { id?: string; ficha: Partial<Fichero> }>()

  /** `vuelta`, la página a la que vuelve Google en ese aparato */
  async poner(c: BrowserContext, vuelta: string) {
    await c.route('https://accounts.google.com/**', (r) => {
      const q = new URL(r.request().url()).searchParams
      this.permisos++
      const hash = new URLSearchParams({ state: q.get('state')!, access_token: 'vale', token_type: 'Bearer', expires_in: '3599', scope: q.get('scope')! })
      return r.fulfill({ contentType: 'text/html', body: `<script>location.replace(${JSON.stringify(`${vuelta}#${hash}`)})</script>` })
    })
    await c.route('https://cullera33-puchi.github.io/PuchiEmulator/conectar.*', (r) => {
      const n = new URL(r.request().url()).pathname.split('/').pop()!
      return r.fulfill({ contentType: n.endsWith('.js') ? 'text/javascript' : n.endsWith('.css') ? 'text/css' : 'text/html', body: readFileSync(`public/${n}`) })
    })
    await c.route('https://www.googleapis.com/**', async (r) => {
      if (this.caido) return r.abort()
      const p = r.request()
      const u = new URL(p.url())
      const cabeceras = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*', 'Access-Control-Expose-Headers': '*' }
      const json = (x: unknown, mas = {}) => r.fulfill({ contentType: 'application/json', headers: { ...cabeceras, ...mas }, body: JSON.stringify(x) })
      if (p.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cabeceras })
      if (p.headers()['authorization'] !== 'Bearer vale') return r.fulfill({ status: 401, headers: cabeceras, contentType: 'application/json', body: '{}' })
      if (u.pathname.endsWith('/about')) return json({ user: { emailAddress: 'prueba@example.com' } })
      const cuerpo = p.postDataBuffer() ?? Buffer.alloc(0)
      const ultimo = u.pathname.split('/').pop()!
      const suyo = ultimo === 'files' ? undefined : ultimo
      if (p.method() === 'GET' && suyo) return r.fulfill({ headers: cabeceras, contentType: 'application/zip', body: this.ficheros.find((f) => f.id === suyo)!.datos })
      if (p.method() === 'GET') {
        const q = u.searchParams.get('q')!
        const padre = q.match(/^'([^']+)' in parents/)?.[1]
        return json({ files: this.ficheros.filter((f) => (padre ? f.parents.includes(padre) : f.mimeType.endsWith('.folder'))).map((f) => this.ficha(f)) })
      }
      const tipo = u.searchParams.get('uploadType')
      if (!tipo) return json(this.ficha(this.dejar(undefined, JSON.parse(cuerpo.toString()) as Partial<Fichero>, Buffer.alloc(0))))
      if (tipo === 'multipart') {
        const corte = Buffer.from(`--${p.headers()['content-type'].split('boundary=')[1]}`)
        const a = cuerpo.indexOf('\r\n\r\n') + 4
        const b = cuerpo.indexOf(corte, a)
        const c2 = cuerpo.indexOf('\r\n\r\n', b) + 4
        return json(this.ficha(this.dejar(suyo, JSON.parse(cuerpo.subarray(a, b - 2).toString()) as Partial<Fichero>, cuerpo.subarray(c2, cuerpo.lastIndexOf(corte) - 2))))
      }
      if (p.method() !== 'PUT') {
        const clave = `s${this.subidas.size}`
        this.subidas.set(clave, { id: suyo, ficha: JSON.parse(cuerpo.toString()) as Partial<Fichero> })
        return json({}, { Location: `https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&s=${clave}` })
      }
      const s = this.subidas.get(u.searchParams.get('s')!)!
      return json(this.ficha(this.dejar(s.id, s.ficha, cuerpo)))
    })
  }

  private dejar(id: string | undefined, f: Partial<Fichero>, datos: Buffer): Fichero {
    const antes = this.ficheros.find((x) => x.id === id)
    const nuevo = { parents: [], appProperties: {}, ...antes, ...f, id: id ?? `f${++this.n}`, datos, modifiedTime: new Date(Date.now() + ++this.n).toISOString() } as Fichero
    this.ficheros = [...this.ficheros.filter((x) => x.id !== id), nuevo]
    return nuevo
  }

  private ficha({ datos, ...f }: Fichero) {
    return { ...f, size: String(datos.length), md5Checksum: createHash('md5').update(datos).digest('hex') }
  }
}
