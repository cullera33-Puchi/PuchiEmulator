/**
 * Un juego de Nintendo 3DS del usuario, por dentro (v0.186.0): si está cifrado o no, parte por parte, y sus ficheros,
 * para sacar los textos y lo que haga falta en .zip que admite el chat, como con los de PS Vita (`juegoVita.ts`). Vale
 * también con actualizaciones y contenidos adicionales, que la app no abre pero llevan textos. No descifra nada: lo
 * cifrado se dice, y no hay claves de la consola. Nada sale del aparato salvo los .zip que guarda el usuario.
 */
import { NO_ES_3DS, reconocer3ds, tituloDeFicha } from './disco3ds'
import { ErrorJuegoVita, sacar, type AvanceVita, type FicheroVita, type Pedido } from './juegoVita'

/** `null`: esa parte no lleva programa (o datos) */
export type Estado3ds = 'descifrado' | 'cifrado' | null

export interface Parte3ds {
  nombre: string
  programa: Estado3ds
  datos: Estado3ds
}

export interface Contenido3ds {
  titulo: string
  serie: string
  /** El identificador del título, en hexadecimal: dice si es un juego, una actualización o un contenido adicional */
  id: string
  clase: 'juego' | 'demo' | 'actualización' | 'contenido adicional' | 'otro'
  tam: number
  partes: Parte3ds[]
  ficheros: FicheroVita[]
  /** Los que parecen llevar textos o letras */
  textos: FicheroVita[]
  /** Idiomas que se ven en los nombres de los ficheros */
  idiomas: string[]
  /** Por qué no se puede abrir en la app, o '' si se puede */
  motivo: string
  /** Comprimido por Azahar: vale para jugar, pero no se puede mirar por dentro */
  comprimido: boolean
}

const texto = (b: Uint8Array, desde = 0, largo = b.length - desde) => String.fromCharCode(...b.subarray(desde, desde + largo))
const vista = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength)
const leer = async (f: Blob, desde: number, n: number) => new Uint8Array(await f.slice(desde, desde + n).arrayBuffer())
const alinear = (n: number, a: number) => Math.ceil(n / a) * a

/** Las tablas de nombres de un juego grande ocupan unos megas */
const MAX_TABLA = 64_000_000
const MAX_FICHEROS = 200_000
/** De los demás se miran los primeros bytes para saber si son textos, hasta aquí */
const MAX_MIRADOS = 4000
/** Lo que se manda de los ficheros pequeños y de los textos, en total */
const MAX_SUELTOS = 8_000_000
const MAX_TEXTOS = 200_000_000
const NADA = 0xffffffff

const INCOMPLETO = 'Está incompleto: vuelve a copiarlo.'

/** Los ficheros de un RomFS, sin leer sus datos. Lanza si las tablas no cuadran */
export async function ficherosDelRomfs(f: Blob, desde: number, tam: number, prefijo: string): Promise<FicheroVita[]> {
  const cab = vista(await leer(f, desde, 0x60))
  // El tercer nivel (los ficheros) va detrás de la cabecera y de los resúmenes, alineado a su bloque
  const nivel3 = desde + alinear(0x60 + cab.getUint32(8, true), 2 ** cab.getUint32(0x4c, true))
  const c = vista(await leer(f, nivel3, 0x28))
  if (c.byteLength < 0x28 || c.getUint32(0, true) !== 0x28) throw new ErrorJuegoVita('No se pueden leer los datos del juego.')
  const [dirs, tamDirs, fichs, tamFichs, datos] = [12, 16, 28, 32, 36].map((i) => c.getUint32(i, true))
  if (tamDirs > MAX_TABLA || tamFichs > MAX_TABLA) throw new ErrorJuegoVita('No se pueden leer los datos del juego.')
  const td = await leer(f, nivel3 + dirs, tamDirs)
  const tf = await leer(f, nivel3 + fichs, tamFichs)
  const [vd, vf] = [vista(td), vista(tf)]
  const utf16 = new TextDecoder('utf-16le')
  const salida: FicheroVita[] = []
  // Carpetas por mirar, con su ruta. Cada una apunta a su hermana, a su primera hija y a su primer fichero
  const pila: [number, string][] = [[0, prefijo]]
  const vistas = new Set<number>()
  while (pila.length) {
    const [d, ruta] = pila.pop()!
    if (vistas.has(d) || d + 0x18 > td.length) continue
    vistas.add(d)
    const nombre = utf16.decode(td.subarray(d + 0x18, d + 0x18 + vd.getUint32(d + 0x14, true)))
    const aqui = d === 0 ? ruta : `${ruta}${nombre}/`
    if (vd.getUint32(d + 4, true) !== NADA) pila.push([vd.getUint32(d + 4, true), ruta])
    if (vd.getUint32(d + 8, true) !== NADA) pila.push([vd.getUint32(d + 8, true), aqui])
    for (let i = vd.getUint32(d + 12, true); i !== NADA && i + 0x20 <= tf.length && salida.length < MAX_FICHEROS; i = vf.getUint32(i + 4, true)) {
      const en = nivel3 + datos + Number(vf.getBigUint64(i + 8, true))
      const largo = Number(vf.getBigUint64(i + 16, true))
      if (en + largo > desde + tam + 0x1000 || en + largo > f.size) throw new ErrorJuegoVita(INCOMPLETO)
      salida.push(trozo(f, `${aqui}${utf16.decode(tf.subarray(i + 0x20, i + 0x20 + vf.getUint32(i + 0x1c, true)))}`, en, largo))
    }
  }
  return salida
}

/** Un fichero que es un trozo del grande */
const trozo = (f: Blob, ruta: string, en: number, tam: number): FicheroVita => ({
  ruta,
  tam,
  async leer(rangos, alLeer) {
    for (const r of rangos) await alLeer(await leer(f, en + r.desde, Math.min(r.largo, tam - r.desde)), r)
  },
})

const igual = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i])

/** Un programa o unos datos (NCCH): si se pueden leer y qué lleva */
async function mirarParte(f: Blob, desde: number, nombre: string, prefijo: string): Promise<{ parte: Parte3ds; ficheros: FicheroVita[]; titulo?: string; serie: string; id: string }> {
  const c = await leer(f, desde, 0x200)
  if (c.length < 0x200 || texto(c, 0x100, 4) !== 'NCCH') return { parte: { nombre, programa: 'cifrado', datos: 'cifrado' }, ficheros: [], serie: '', id: '' }
  const v = vista(c)
  const marcado = (c[0x18f] & 4) !== 0
  const unidad = 0x200 * 2 ** c[0x18e]
  const [exefs, tamExefs, romfs, tamRomfs] = [0x1a0, 0x1a4, 0x1b0, 0x1b4].map((i) => v.getUint32(i, true) * unidad)
  const parte: Parte3ds = { nombre, programa: null, datos: null }
  const ficheros: FicheroVita[] = []
  let titulo: string | undefined
  if (tamExefs) {
    const e = await leer(f, desde + exefs, 0x200)
    if (e.length < 0x200) throw new ErrorJuegoVita(INCOMPLETO)
    const dentro = Array.from({ length: 10 }, (_, i) => ({ i, nombre: texto(e, i * 16, 8).replace(/\0+$/, ''), en: vista(e).getUint32(i * 16 + 8, true), tam: vista(e).getUint32(i * 16 + 12, true) })).filter((x) => x.nombre)
    const claro = dentro.length > 0 && dentro.every((x) => /^[.\w-]+$/.test(x.nombre) && x.en + x.tam <= tamExefs)
    parte.programa = claro ? 'descifrado' : 'cifrado'
    for (const x of claro ? dentro : []) {
      const en = desde + exefs + 0x200 + x.en
      if (en + x.tam > f.size) throw new ErrorJuegoVita(INCOMPLETO)
      if (x.nombre === 'icon') titulo = tituloDeFicha(await leer(f, en, 0x2040))
      // Los juegos nuevos cifran el código con otra clave que el resto: la cabecera lleva su resumen y dice si está
      // bien. Sin la marca de «sin cifrar» y con otro resumen, sigue cifrado (con ella, es un programa retocado)
      if (x.nombre === '.code' && !marcado && !igual(new Uint8Array(await crypto.subtle.digest('SHA-256', await f.slice(en, en + x.tam).arrayBuffer())), e.subarray(0xc0 + (9 - x.i) * 32, 0xe0 + (9 - x.i) * 32))) {
        parte.programa = 'cifrado'
        continue
      }
      ficheros.push(trozo(f, `${prefijo}exefs/${x.nombre.replace(/^\./, '')}.bin`, en, x.tam))
    }
    if (parte.programa === 'descifrado' && v.getUint32(0x180, true)) ficheros.push(trozo(f, `${prefijo}exheader.bin`, desde + 0x200, 0x800))
  }
  if (tamRomfs) {
    parte.datos = texto(await leer(f, desde + romfs, 4)) === 'IVFC' ? 'descifrado' : 'cifrado'
    if (parte.datos === 'descifrado') ficheros.push(...(await ficherosDelRomfs(f, desde + romfs, tamRomfs, `${prefijo}romfs/`)))
  }
  const serie = texto(c, 0x150, 16).split('\0')[0].trim()
  return { parte, ficheros, titulo, serie: /^[A-Z0-9-]{4,16}$/.test(serie) ? serie : '', id: v.getBigUint64(0x118, true).toString(16).padStart(16, '0') }
}

const claseDe = (id: string): Contenido3ds['clase'] => (({ '00040000': 'juego', '00040002': 'demo', '0004000e': 'actualización', '0004008c': 'contenido adicional' }) as Record<string, Contenido3ds['clase']>)[id.slice(0, 8)] ?? 'otro'

/** Las partes de un paquete de la tienda (.cia): dónde empieza cada una y si el paquete la lleva cifrada */
async function partesDelCia(f: File): Promise<{ id: string; partes: { desde: number; indice: number }[] } | null> {
  const c = await leer(f, 0, 0x2020)
  if (c.length < 0x2020 || vista(c).getUint32(0, true) !== 0x2020) return null
  const v = vista(c)
  const tmdEn = alinear(0x2020, 64) + alinear(v.getUint32(8, true), 64) + alinear(v.getUint32(12, true), 64)
  const tamTmd = v.getUint32(16, true)
  if (tamTmd > 4_000_000 || tmdEn + tamTmd > f.size) return null
  const tmd = await leer(f, tmdEn, tamTmd)
  const t = vista(tmd)
  const firma = ({ 0x10003: 0x240, 0x10004: 0x140, 0x10005: 0x80 } as Record<number, number>)[tmd.length > 4 ? t.getUint32(0) : 0]
  const lista = (firma ?? 0) + 0xc4 + 64 * 0x24
  if (!firma || tmd.length < lista) return null
  const partes: { desde: number; indice: number }[] = []
  let desde = tmdEn + alinear(tamTmd, 64)
  for (let i = 0, n = t.getUint16(firma + 0x9e); i < n && lista + (i + 1) * 0x30 <= tmd.length; i++) {
    const r = lista + i * 0x30
    const indice = t.getUint16(r + 4)
    // La cabecera lleva un bit por contenido: un paquete puede traer solo algunos
    if (!(c[0x20 + (indice >> 3)] & (0x80 >> (indice & 7)))) continue
    const tam = Number(t.getBigUint64(r + 8))
    if (desde + tam > f.size) throw new ErrorJuegoVita(INCOMPLETO)
    partes.push({ desde, indice })
    desde += alinear(tam, 64)
  }
  return partes.length ? { id: t.getBigUint64(firma + 0x4c).toString(16).padStart(16, '0'), partes } : null
}

const NOMBRES = ['Juego', 'Manual', 'Modo descarga']
const PREFIJOS = ['', 'manual/', 'descarga/']

// Por el nombre o la extensión: los formatos de texto y de letras de la consola y las carpetas donde suelen ir
const EXT_TEXTO = /\.(msbt|msbp|bmg|mbm|gmd|txt|csv|tsv|json|xml|msg|mes|str|lng|loc|btxt|bcfnt|bffnt|fnt)(\.(lz|lz4|gz|cmp|zlib))?$/i
const RUTA_TEXTO = /(^|[/_.\-\d])(text|texts|txt|messages?|msg|mes|scripts?|strings?|lang|langs|languages?|locale|locali[sz]e|dialog(ue)?s?|talk|scenario|story|fonts?)(?=[/_.\-\d]|$)/i
const EXT_OTRO = /\.(bcstm|bcwav|bcsar|cwav|cstm|moflex|mods|bch|bcres|cgfx|bcmdl|bctex|ctpk|bclim|bflim|png|jpg|tga|aac|ogg|adx|hca|dsp|shbin)$/i
const MAGIA_TEXTO = /^(MsgStdBn|MsgPrjBn|MESGbmg1|GMD\0|CFNT|CFNU|FFNT|MSG2)|^....MSG2/s

/** Los idiomas que dicen los nombres. Los códigos de dos letras solo cuentan si hay al menos dos distintos */
export function idiomasDe(rutas: readonly string[]): string[] {
  const IDIOMAS: [string, string, string][] = [
    ['español', 'spanish|espanol|spa|esp|eues|eusp|uses|ussp|euspanish|usspanish', 'es|sp'],
    ['inglés', 'english|eng|euen|usen|euenglish|usenglish', 'en|uk|us'],
    ['francés', 'french|fra|fre|eufr|usfr|eufrench|usfrench', 'fr'],
    ['alemán', 'german|ger|deu|eude|euge|eugerman', 'de|ge'],
    ['italiano', 'italian|ita|euit|euitalian', 'it'],
    ['portugués', 'portuguese|por|uspt|eupt', 'pt'],
    ['neerlandés', 'dutch|nld|eunl|eudutch', 'nl|du'],
    ['ruso', 'russian|rus|euru|eurussian', 'ru'],
    ['japonés', 'japanese|jpn|jpja|jpjp|jpjapanese', 'ja|jp'],
    ['coreano', 'korean|kor|krko', 'ko|kr'],
    ['chino', 'chinese|chn|zho', 'zh|cn|tw'],
  ]
  // Cada palabra del nombre y también las dos de «EU_Spanish» juntas
  const palabras = new Set<string>()
  for (const r of rutas) {
    const p = r.toLowerCase().split(/[^a-z]+/)
    p.forEach((x, i) => (palabras.add(x), i && palabras.add(p[i - 1] + x)))
  }
  const con = (lista: string) => lista.split('|').some((x) => palabras.has(x))
  const largos = IDIOMAS.filter(([, l]) => con(l)).map(([n]) => n)
  const cortos = IDIOMAS.filter(([, , c]) => con(c)).map(([n]) => n)
  const todos = new Set([...largos, ...(cortos.length > 1 ? cortos : [])])
  return IDIOMAS.map(([n]) => n).filter((n) => todos.has(n))
}

/** Los ficheros con textos: por el nombre y, si no lo dice, por sus primeros bytes */
async function buscarTextos(ficheros: readonly FicheroVita[], alAvanzar?: AvanceVita): Promise<FicheroVita[]> {
  const delJuego = ficheros.filter((f) => f.tam > 0 && /(^|\/)romfs\//.test(f.ruta) && !f.ruta.startsWith('manual/'))
  const si = new Set(delJuego.filter((f) => !EXT_OTRO.test(f.ruta) && (EXT_TEXTO.test(f.ruta) || RUTA_TEXTO.test(f.ruta.replace(/^.*?romfs\//, '')))))
  const dudosos = delJuego.filter((f) => !si.has(f) && !EXT_OTRO.test(f.ruta) && f.tam > 16).slice(0, MAX_MIRADOS)
  for (let i = 0; i < dudosos.length; i += 16) {
    await Promise.all(dudosos.slice(i, i + 16).map((f) => f.leer([{ desde: 0, largo: 16 }], (b) => void (MAGIA_TEXTO.test(texto(b)) && si.add(f)))))
    alAvanzar?.(i, dudosos.length)
  }
  return delJuego.filter((f) => si.has(f))
}

/** Mira por dentro un juego, una actualización o un contenido de 3DS */
export async function abrirJuego3ds(f: File, alAvanzar?: AvanceVita): Promise<Contenido3ds> {
  const c = await leer(f, 0, 0x200)
  const inicio = texto(c, 0, 4)
  if (inicio.startsWith('PK')) throw new ErrorJuegoVita('Es un .zip. Descomprímelo antes (en Archivos, tócalo) y elige el juego que lleva dentro.')
  const r = await reconocer3ds(f)
  const motivo = !r ? NO_ES_3DS : 'motivo' in r ? r.motivo : ''
  const base = { titulo: r && 'titulo' in r ? (r.titulo ?? '') : '', serie: r && 'serie' in r ? (r.serie ?? '') : '', id: '', clase: 'juego' as Contenido3ds['clase'], tam: f.size, textos: [], idiomas: [], motivo, comprimido: false }
  if (inicio === 'Z3DS') return { ...base, comprimido: true, partes: [], ficheros: [] }
  if (inicio === '3DSX') return { ...base, clase: 'otro', partes: [{ nombre: 'Programa', programa: 'descifrado', datos: null }], ficheros: [trozo(f, 'programa.3dsx', 0, f.size)] }

  let donde: { desde: number; nombre: string; prefijo: string }[]
  let id = ''
  if (c.length === 0x200 && texto(c, 0x100, 4) === 'NCSD') {
    // Las partes 6 y 7 son la actualización de la consola que lleva el cartucho: no son del juego
    const v = vista(c)
    donde = [0, 1, 2].map((i) => ({ desde: v.getUint32(0x120 + i * 8, true) * 0x200, tam: v.getUint32(0x124 + i * 8, true), nombre: NOMBRES[i], prefijo: PREFIJOS[i] })).filter((p) => p.tam)
    if (donde.some((p) => p.desde >= f.size)) throw new ErrorJuegoVita(INCOMPLETO)
    id = v.getBigUint64(0x108, true).toString(16).padStart(16, '0')
  } else if (c.length === 0x200 && texto(c, 0x100, 4) === 'NCCH') donde = [{ desde: 0, nombre: NOMBRES[0], prefijo: '' }]
  else {
    const cia = await partesDelCia(f)
    if (!cia) throw new ErrorJuegoVita(`«${f.name}» ${NO_ES_3DS}.`)
    id = cia.id
    const extra = claseDe(id) === 'contenido adicional'
    donde = cia.partes.map((p) => ({ desde: p.desde, nombre: extra ? `Contenido ${p.indice}` : (NOMBRES[p.indice] ?? `Parte ${p.indice}`), prefijo: extra ? `contenido-${p.indice}/` : (PREFIJOS[p.indice] ?? `parte-${p.indice}/`) }))
  }
  const partes: Parte3ds[] = []
  const ficheros: FicheroVita[] = []
  let { titulo, serie } = base
  for (const d of donde) {
    const p = await mirarParte(f, d.desde, d.nombre, d.prefijo)
    partes.push(p.parte)
    ficheros.push(...p.ficheros)
    titulo ||= p.titulo ?? ''
    serie ||= p.serie
    id ||= p.id
  }
  ficheros.sort((a, b) => (a.ruta < b.ruta ? -1 : 1))
  const textos = await buscarTextos(ficheros, alAvanzar)
  const clase = claseDe(id)
  // Con el nombre a la vista y el código o los datos cifrados, el fichero parece bueno y no arrancaría
  const aMedias = !motivo && partes.length > 0 && (partes[0].programa === 'cifrado' || partes[0].datos === 'cifrado')
  return { ...base, titulo, serie, id, clase, partes, ficheros, textos, idiomas: idiomasDe(ficheros.filter((x) => !x.ruta.startsWith('manual/')).map((x) => x.ruta.replace(/^.*?romfs\//, ''))), motivo: aMedias ? 'está descifrado a medias: vuelve a descifrarlo entero en tu 3DS con GodMode9' : motivo }
}

/** El estado de todo el fichero, para decirlo en una palabra */
export function estadoDe(j: Contenido3ds): 'descifrado' | 'cifrado' | 'a medias' {
  const todos = j.partes.flatMap((p) => [p.programa, p.datos]).filter((e) => e !== null)
  const cifrados = todos.filter((e) => e === 'cifrado').length
  return !cifrados ? 'descifrado' : cifrados === todos.length ? 'cifrado' : 'a medias'
}

/** La lista de ficheros, con su tamaño y sus primeros bytes, para saber de qué es cada uno */
async function listaDeFicheros(j: Contenido3ds, fuera: readonly FicheroVita[] = []): Promise<Uint8Array> {
  const lineas = [`# ${j.titulo} (${j.serie}) ${j.id} ${j.clase}`, ...j.partes.map((p) => `# ${p.nombre}: programa ${p.programa ?? 'no lleva'}, datos ${p.datos ?? 'no lleva'}`), `# idiomas: ${j.idiomas.join(', ') || 'sin pistas'}`]
  if (fuera.length) lineas.push(`# textos que no caben: ${fuera.map((f) => f.ruta).join(', ')}`)
  const cabezas = new Map<FicheroVita, string>()
  const mirar = j.ficheros.slice(0, MAX_MIRADOS)
  for (let i = 0; i < mirar.length; i += 16)
    await Promise.all(mirar.slice(i, i + 16).map((f) => f.leer([{ desde: 0, largo: Math.min(16, f.tam) }], (b) => void cabezas.set(f, Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')))))
  for (const f of j.ficheros) lineas.push(`${f.tam}\t${cabezas.get(f) ?? ''}\t${f.ruta}`)
  return new TextEncoder().encode(lineas.join('\n') + '\n')
}

const entero = (f: FicheroVita): Pedido => ({ fichero: f, rangos: [{ desde: 0, largo: f.tam }] })

/** Los textos y las letras del juego, con la lista de ficheros. Si no caben todos, los más pequeños antes */
export async function sacarTextos3ds(j: Contenido3ds, base: string, alAvanzar?: AvanceVita): Promise<File[]> {
  let suma = 0
  const caben = new Set([...j.textos].sort((a, b) => a.tam - b.tam).filter((f) => (suma += f.tam) <= MAX_TEXTOS))
  return sacar(j.textos.filter((f) => caben.has(f)).map(entero), base, alAvanzar, await listaDeFicheros(j, j.textos.filter((f) => !caben.has(f))))
}

/** El programa, la lista de ficheros y los pequeños: para saber cómo está hecho el juego */
export async function sacarDatos3ds(j: Contenido3ds, base: string, alAvanzar?: AvanceVita): Promise<File[]> {
  let suma = 0
  const pedidos = j.ficheros.filter((f) => f.tam > 0 && !/^(manual|descarga)\//.test(f.ruta) && (!f.ruta.includes('romfs/') || (f.tam <= 65536 && !EXT_OTRO.test(f.ruta) && (suma += f.tam) < MAX_SUELTOS)))
  return sacar(pedidos.map(entero), base, alAvanzar, await listaDeFicheros(j))
}
