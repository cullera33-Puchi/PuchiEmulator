/**
 * Packs de texturas en HD de PlayStation (v0.101.0, petición del usuario para Xenogears), con los nombres que usa
 * DuckStation: cada imagen dice en su nombre la suma del envío de la textura a la memoria de vídeo, la de su paleta,
 * el tamaño del envío y qué trozo sustituye. De momento la app solo los mira y dice qué llevan, para preparar su dibujo.
 */

/** Lo que dice el nombre de una imagen */
export interface TexturaPsx {
  /** `envio`: lo que el juego manda de una vez; `pagina`: una página entera de texturas; `imagen`: un fondo, sin paleta */
  de: 'envio' | 'pagina' | 'imagen'
  /** P4, P8 o C16 (4, 8 o 16 bits por punto), con STP delante si también se dibuja semitransparente */
  modo: string
  suma: string
  paleta?: string
  /** Tamaño del envío y trozo que sustituye, en puntos de la textura */
  ancho: number
  alto: number
  x: number
  y: number
  w: number
  h: number
  /** Colores de la paleta que usa */
  desde?: number
  hasta?: number
}

const NOMBRE = /^(texupload|texpage)-(STP4|STP8|STC16|P4|P8|C16)-([0-9A-F]{16})(?:-([0-9A-F]{16}))?-(\d+)x(\d+)-(\d+)-(\d+)-(\d+)x(\d+)(?:-P(\d+)-(\d+))?$/i
const FONDO = /^vram-write-([0-9A-F]{32})$/i
const IMAGEN = /\.(png|jpe?g|webp|dds)$/i
const DE_MAC = /(^|\/)(__MACOSX|\.[^/]*)(\/|$)/

const partir = (ruta: string) => {
  const i = ruta.lastIndexOf('/') + 1
  return { carpeta: ruta.slice(0, i), fichero: ruta.slice(i) }
}

/** null si el nombre no es de una textura de DuckStation */
export function texturaPsx(ruta: string): TexturaPsx | null {
  const { fichero } = partir(ruta)
  if (!IMAGEN.test(fichero)) return null
  const n = fichero.replace(IMAGEN, '')
  const f = FONDO.exec(n)
  if (f) return { de: 'imagen', modo: 'C16', suma: f[1].toUpperCase(), ancho: 0, alto: 0, x: 0, y: 0, w: 0, h: 0 }
  const m = NOMBRE.exec(n)
  if (!m) return null
  const directo = /C16$/i.test(m[2])
  if (directo === !!m[4]) return null
  const [ancho, alto, x, y, w, h] = m.slice(5, 11).map(Number)
  return {
    de: m[1].toLowerCase() === 'texpage' ? 'pagina' : 'envio',
    modo: m[2].toUpperCase(),
    suma: m[3].toUpperCase(),
    ...(m[4] ? { paleta: m[4].toUpperCase() } : {}),
    ancho,
    alto,
    x,
    y,
    w,
    h,
    ...(m[11] ? { desde: Number(m[11]), hasta: Number(m[12]) } : {}),
  }
}

/** Ancho y alto de una imagen por sus primeros bytes (PNG, JPEG, WebP o DDS); null si no se sabe */
export function medidaImagen(b: Uint8Array): { w: number; h: number } | null {
  if (b.length < 30) return null
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  if (v.getUint32(0) === 0x89504e47) return { w: v.getUint32(16), h: v.getUint32(20) }
  if (v.getUint32(0) === 0x44445320) return { w: v.getUint32(16, true), h: v.getUint32(12, true) }
  if (v.getUint32(0) === 0x52494646 && v.getUint32(8) === 0x57454250) {
    const tipo = String.fromCharCode(...b.subarray(12, 16))
    if (tipo === 'VP8X') return { w: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), h: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) }
    if (tipo === 'VP8L') {
      const n = v.getUint32(21, true)
      return { w: 1 + (n & 0x3fff), h: 1 + ((n >>> 14) & 0x3fff) }
    }
    return tipo === 'VP8 ' ? { w: v.getUint16(26, true) & 0x3fff, h: v.getUint16(28, true) & 0x3fff } : null
  }
  if (v.getUint16(0) !== 0xffd8) return null
  // JPEG: se salta de marca en marca hasta la que lleva las medidas
  for (let i = 2; i + 9 < b.length && b[i] === 0xff; ) {
    const marca = b[i + 1]
    if (marca >= 0xc0 && marca <= 0xcf && marca !== 0xc4 && marca !== 0xc8 && marca !== 0xcc) return { w: v.getUint16(i + 7), h: v.getUint16(i + 5) }
    i += 2 + v.getUint16(i + 2)
  }
  return null
}

const mas = (m: Map<string, number>, k: string, n = 1) => m.set(k, (m.get(k) ?? 0) + n)
const lista = (m: Map<string, number>, tope: number) => {
  const l = [...m].sort((a, b) => b[1] - a[1])
  return l.slice(0, tope).map(([k, n]) => `${k}: ${n}`).join(', ') + (l.length > tope ? ` y ${l.length - tope} más` : '')
}
const megas = (n: number) => `${Math.round(n / 1048576)} MB`

/** Va juntando lo que hay en un pack, fichero a fichero, para contarlo en un texto corto */
export class ResumenPack {
  private ficheros = 0
  private tam = 0
  /** Las que se reconocen como de DuckStation */
  texturas = 0
  /** Si quedan ficheros por mirar porque se ha acabado el tiempo */
  cortado = false
  private readonly tipos = new Map<string, number>()
  private readonly carpetas = new Map<string, number>()
  private readonly extensiones = new Map<string, number>()
  private readonly escalas = new Map<string, number>()
  private readonly muestras = new Map<string, string[]>()
  private readonly textos: { nombre: string; texto: string }[] = []

  /** Dice qué más interesa del fichero: su texto entero, sus medidas o nada */
  anadir(ruta: string, tam: number): 'texto' | 'medidas' | null {
    if (DE_MAC.test(ruta)) return null
    this.ficheros++
    this.tam += tam
    const { carpeta, fichero } = partir(ruta)
    mas(this.carpetas, carpeta || '(raíz)')
    mas(this.extensiones, /\.([a-z0-9]{1,5})$/i.exec(fichero)?.[1].toLowerCase() ?? 'sin extensión')
    if (/\.(ya?ml|ini|txt|md)$/i.test(fichero)) return tam < 200_000 && this.textos.length < 6 ? 'texto' : null
    const t = texturaPsx(ruta)
    const tipo = t ? `${t.de} ${t.modo}` : IMAGEN.test(fichero) ? 'imagen con otro nombre' : ''
    if (!tipo) return null
    if (t) this.texturas++
    mas(this.tipos, tipo)
    const m = this.muestras.get(tipo) ?? []
    this.muestras.set(tipo, m)
    // De cada tipo, tres nombres repartidos: los primeros suelen ser casi iguales
    const cuantas = this.tipos.get(tipo)!
    if (cuantas === 1 || cuantas === 50 || cuantas === 1000) m.push(fichero)
    return t && cuantas <= 12 ? 'medidas' : null
  }

  texto(ruta: string, texto: string): void {
    this.textos.push({ nombre: ruta, texto: texto.slice(0, 3000) })
  }

  /** Las medidas de una imagen: dicen cuántas veces más grande es que la textura del juego */
  medidas(ruta: string, m: { w: number; h: number }): void {
    const t = texturaPsx(ruta)
    if (t) mas(this.escalas, t.w ? `x${Math.round((m.w / t.w) * 100) / 100}` : `${m.w} x ${m.h}`)
  }

  /** Para copiarlo en el chat */
  toString(): string {
    const l = [
      `Ficheros: ${this.ficheros} (${megas(this.tam)} sin comprimir)${this.cortado ? ', sin acabar de mirarlos todos' : ''}`,
      `Texturas de DuckStation: ${this.texturas}`,
      `Tipos: ${lista(this.tipos, 12) || 'ninguno'}`,
      `Aumento: ${lista(this.escalas, 8) || 'sin medir'}`,
      `Extensiones: ${lista(this.extensiones, 8)}`,
      `Carpetas: ${lista(this.carpetas, 12)}`,
    ]
    for (const [tipo, n] of this.muestras) l.push(`Ejemplos de ${tipo}: ${n.join(', ')}`)
    for (const t of this.textos) l.push(`--- ${t.nombre}`, t.texto.trim())
    return l.join('\n')
  }
}
