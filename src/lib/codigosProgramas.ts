/**
 * Códigos de PlayStation 2, PSP, Dreamcast y GameCube traducidos a programas para el motor `nucleos/trucos_prog.h` (v0.181.0).
 * Llevan condiciones que valen para varias líneas, punteros, copias y código nuevo. Cada orden es letra, tamaño, «p» si va desde
 * el puntero y hasta cuatro números en hexadecimal (dirección, valor, máscara y salto).
 *
 * Un código que no se entiende entero da null: ni se enseña ni se manda. Poner solo una parte es lo que deja un juego a medias.
 */

const h = (n: number) => (n >>> 0).toString(16).toUpperCase()

/** Como mucho, por truco. El motor admite 32.768 entre todos */
const MAX_ORDENES = 8192

/** Una orden; en las condiciones, `hasta` es la línea del código en la que se sigue si no se cumplen (Infinity: el final) */
interface Orden {
  op: string
  tam: number
  dir: number
  valor?: number
  mascara?: number
  puntero?: boolean
  hasta?: number
  /** En los códigos Gecko el final de una condición es una línea que se conoce después: el índice de la orden */
  orden?: number
}

type Linea = [number, number]

class Programa {
  readonly ordenes: Orden[] = []
  /** Orden con la que empieza cada línea del código */
  private readonly inicio: number[] = []

  linea(n: number): void {
    this.inicio[n] = this.ordenes.length
  }

  pon(op: string, tam: number, dir: number, valor = 0, extra: Partial<Orden> = {}): void {
    this.ordenes.push({ op, tam, dir, valor, ...extra })
  }

  /** Varias escrituras seguidas. False si son demasiadas */
  rellena(veces: number, tam: number, dir: number, salto: number, valor: number, suma: number, puntero = false): boolean {
    if (this.ordenes.length + veces > MAX_ORDENES) return false
    for (let i = 0; i < veces; i++) this.pon('w', tam, dir + salto * i, valor + suma * i, { puntero })
    return true
  }

  texto(lineas: number): string[] | null {
    const n = this.ordenes.length
    this.inicio[lineas] = n
    if (!n || n > MAX_ORDENES || !this.ordenes.some((o) => /[wusodxch]/.test(o.op))) return null
    const r: string[] = []
    for (let i = 0; i < n; i++) {
      const o = this.ordenes[i]
      let salto = 0
      if (o.hasta !== undefined || o.orden !== undefined) {
        // Un salto a la mitad de un código de dos líneas no se puede hacer bien
        const fin = o.orden ?? (o.hasta! >= lineas ? n : this.inicio[o.hasta!])
        if (fin === undefined) return null
        salto = fin - i - 1
      }
      const valor = o.tam === 1 ? (o.valor ?? 0) & 0xff : o.tam === 2 ? (o.valor ?? 0) & 0xffff : (o.valor ?? 0)
      const campos = [o.dir, valor, o.mascara ?? 0, salto].map(h)
      while (campos.length > 1 && campos[campos.length - 1] === '0') campos.pop()
      r.push(`${o.op}${o.tam}${o.puntero ? 'p' : ''}:${campos.join(':')}`)
    }
    return r
  }
}

/** Los números de un código, de ocho cifras y por parejas. Con otra cosa (cifrado, o con el valor por elegir), null */
function lineasDe(codigo: string): Linea[] | null {
  const trozos = codigo
    .replace(/_L\b/gi, ' ')
    .replace(/\b0x/gi, '')
    .split(/[^0-9A-Za-z?-]+/)
    .filter(Boolean)
    // Pegados: «20123456000003E7»
    .flatMap((t) => (/^[0-9A-F]{16}$/i.test(t) ? [t.slice(0, 8), t.slice(8)] : [t]))
  if (!trozos.length || trozos.length % 2 || trozos.some((t) => !/^[0-9A-F]{8}$/i.test(t))) return null
  const r: Linea[] = []
  for (let i = 0; i < trozos.length; i += 2) r.push([parseInt(trozos[i], 16), parseInt(trozos[i + 1], 16)])
  return r
}

const conSigno8 = (n: number) => (n << 24) >> 24
const conSigno16 = (n: number) => (n << 16) >> 16

/** Las condiciones de una cifra, comunes a PlayStation 2 y PSP: igual, distinto, menor y mayor */
const COMPARA = ['e', 'n', 'm', 'g']

/**
 * PlayStation 2: los códigos sin cifrar de CodeBreaker y PS2rd, que son los que llevan los ficheros .pnach. Los de una línea que
 * empieza por 9 solo dicen dónde se engancha el cartucho y aquí no hacen falta. Una dirección fuera de la memoria o que no es
 * múltiplo de lo que se escribe es de un código sin descifrar: escribiría en cualquier sitio.
 */
export function programaPs2(codigo: string): string[] | null {
  const l = lineasDe(codigo)
  if (!l) return null
  const fuera = (n: number, tam: number) => (n & 0x0e000000) !== 0 || n % tam !== 0
  const p = new Programa()
  const condicion = (i: number, dir: number, bits: number, lineas: number, byte: boolean): boolean => {
    const tipo = (bits >> 4) & 7
    const op = [...COMPARA, 'z', 'a'][tipo]
    if (!op || fuera(dir, byte ? 1 : 2)) return false
    p.pon(op, byte ? 1 : 2, dir & 0x1ffffff, bits >>> 16, { hasta: i + 1 + Math.max(1, lineas) })
    return true
  }
  for (let i = 0; i < l.length; i++) {
    p.linea(i)
    const [a, b] = l[i]
    const dir = a & 0x1ffffff
    const sig = l[i + 1]
    const clase = a >>> 28
    // Los demás llevan la dirección en otro sitio, o ninguna
    if (![3, 9, 0xe].includes(clase) && fuera(a, [2, 4, 6, 0xc].includes(clase) ? 4 : clase === 1 || (clase === 7 && (b >> 20) & 1) ? 2 : 1)) return null
    switch (clase) {
      case 0x0:
        p.pon('w', 1, dir, b)
        break
      case 0x1:
        p.pon('w', 2, dir & ~1, b)
        break
      case 0x2:
        p.pon('w', 4, dir & ~3, b)
        break
      case 0x3: {
        const que = (a >> 20) & 0xf
        const d = b & 0x1ffffff
        if (fuera(b, que <= 1 ? 1 : que <= 3 ? 2 : 4)) return null
        if (que <= 1) p.pon('s', 1, d, que ? -(a & 0xff) : a & 0xff)
        else if (que <= 3) p.pon('s', 2, d, que === 3 ? -(a & 0xffff) : a & 0xffff)
        else if (que <= 5 && sig) {
          p.pon('s', 4, d, que === 5 ? -sig[0] : sig[0])
          i++
        } else return null
        break
      }
      case 0x4:
        if (!sig || !p.rellena(b >>> 16, 4, dir & ~3, (b & 0xffff) * 4, sig[0], sig[1])) return null
        i++
        break
      case 0x5:
        if (!sig || !b || b > 4096 || fuera(sig[0], 1)) return null
        p.pon('c', 0, dir, sig[0] & 0x1ffffff, { mascara: b })
        i++
        break
      case 0x6: {
        // Un solo nivel de puntero
        if (!sig || (sig[0] & 0xffff) > 1 || sig[0] >>> 16 > 2) return null
        p.pon('l', 0, dir & ~3)
        p.pon('w', 1 << (sig[0] >>> 16), sig[1], b, { puntero: true })
        i++
        break
      }
      case 0x7: {
        const op = ['o', 'd', 'x'][(b >> 21) & 7]
        if (!op) return null
        const dos = ((b >> 20) & 1) === 1
        p.pon(op, dos ? 2 : 1, dos ? dir & ~1 : dir, b)
        break
      }
      case 0x9:
        break
      case 0xc:
        p.pon('e', 4, dir & ~3, b, { hasta: Infinity })
        break
      case 0xd:
        // aaaaaaaa nntzvvvv: líneas, qué se compara y si es de un byte
        if (!condicion(i, dir, ((b & 0xffff) << 16) | (((b >> 20) & 0xf) << 4), b >>> 24, ((b >> 16) & 1) === 1)) return null
        break
      case 0xe:
        if (!condicion(i, b, ((a & 0xffff) << 16) | ((b >>> 28) << 4), (a >> 16) & 0xff, ((a >> 24) & 1) === 1)) return null
        break
      default:
        return null
    }
  }
  return p.texto(l.length)
}

/** PSP: CWCheat. Las direcciones se cuentan desde donde empieza la memoria del juego */
export function programaPsp(codigo: string): string[] | null {
  const l = lineasDe(codigo.replace(/0x([0-9A-F]{1,8})\b/gi, (_, n: string) => n.padStart(8, '0')))
  if (!l) return null
  const p = new Programa()
  const sitio = (n: number) => 0x08800000 + (n & 0x0fffffff)
  for (let i = 0; i < l.length; i++) {
    p.linea(i)
    const [a, b] = l[i]
    const sig = l[i + 1]
    switch (a >>> 28) {
      case 0x0:
        // El tamaño lo dice el valor
        p.pon('w', b & 0xffff0000 ? 4 : b & 0xff00 ? 2 : 1, sitio(a), b)
        break
      case 0x1:
        p.pon('w', 2, sitio(a), b)
        break
      case 0x2:
        p.pon('w', 4, sitio(a), b)
        break
      case 0x3: {
        const que = (a >> 20) & 0xf
        if (que < 1 || que > 6) return null
        const resta = que % 2 === 0
        const tam = que <= 2 ? 1 : que <= 4 ? 2 : 4
        if (tam === 4 && !sig) return null
        const n = tam === 4 ? sig[0] : a & (tam === 1 ? 0xff : 0xffff)
        p.pon('s', tam, sitio(b), resta ? -n : n)
        if (tam === 4) i++
        break
      }
      case 0x4:
        if (!sig || !p.rellena(b >>> 16, 4, sitio(a), (b & 0xffff) * 4, sig[0], sig[1])) return null
        i++
        break
      case 0x5:
        if (!sig || !b || b > 4096) return null
        p.pon('c', 0, sitio(a), sitio(sig[0]), { mascara: b })
        i++
        break
      case 0x6: {
        if (!sig) return null
        const mas = Math.max(0, (sig[0] & 0xffff) - 1)
        const tipo = (sig[0] >> 16) & 0xf
        if (tipo > 5 || i + 1 + mas >= l.length) return null
        p.pon('l', 0, sitio(a) + (sig[0] >> 20) * 4)
        for (let k = 0; k < mas; k++) {
          const [c, d] = l[i + 2 + k]
          if (c >>> 28 !== 2 && c >>> 28 !== 3) return null
          p.pon('L', 0, c >>> 28 === 2 ? c & 0x0fffffff : -(c & 0x0fffffff))
          if (d >>> 28 === 2 || d >>> 28 === 3) p.pon('L', 0, d >>> 28 === 2 ? d & 0x0fffffff : -(d & 0x0fffffff))
        }
        p.pon('w', 1 << tipo % 3, tipo > 2 ? -sig[1] : sig[1], b, { puntero: true })
        i += 1 + mas
        break
      }
      case 0x7: {
        const op = ['o', 'd', 'x'][b >>> 17]
        if (!op) return null
        p.pon(op, (b >> 16) & 1 ? 2 : 1, sitio(a), b)
        break
      }
      case 0x8: {
        if (!sig) return null
        const tam = sig[0] >>> 16 ? 2 : 1
        if (!p.rellena(b >>> 16, tam, sitio(a), (b & 0xffff) * tam, sig[0], sig[1])) return null
        i++
        break
      }
      case 0xb:
        // Una espera entre códigos del aparato
        break
      case 0xc:
        p.pon('e', 4, sitio(a), b, { hasta: Infinity })
        break
      case 0xd: {
        const que = b >>> 28
        if (que === 0 || que === 2) {
          const op = COMPARA[(b >> 20) & 0xf]
          if (!op) return null
          p.pon(op, que === 2 ? 1 : 2, sitio(a), b, { hasta: i + 2 })
        } else if (que === 1 || que === 3) p.pon(que === 1 ? 'b' : 'B', 0, 0, b & 0x0fffffff, { hasta: i + 2 + (a & 0xff) })
        else return null
        break
      }
      case 0xe: {
        const op = COMPARA[b >>> 28]
        if (!op) return null
        const byte = a >>> 24 === 0xe1
        p.pon(op, byte ? 1 : 2, sitio(b), a, { hasta: i + 1 + ((a >> 16) & (byte ? 0xff : 0xfff)) })
        break
      }
      default:
        return null
    }
  }
  return p.texto(l.length)
}

/** Dreamcast: Action Replay sin cifrar. Es una lista de números: cada código ocupa los que necesita */
export function programaDc(codigo: string): string[] | null {
  const trozos = codigo.split(/[^0-9A-Za-z?]+/).filter(Boolean)
  if (trozos.length < 2 || trozos.some((t) => !/^[0-9A-F]{8}$/i.test(t))) return null
  const n = trozos.map((t) => parseInt(t, 16))
  const p = new Programa()
  const sitio = (v: number) => 0x0c000000 + (v & 0xffffff)
  // Aquí la «línea» es cada número: los códigos no van siempre de dos en dos, y las condiciones cuentan números
  for (let i = 0; i < n.length; i++) {
    p.linea(i)
    const a = n[i]
    const queda = n.length - i - 1
    if (!queda) return null
    switch (a >>> 24) {
      case 0x00:
      case 0x01:
      case 0x02:
        p.pon('w', 1 << (a >>> 24), sitio(a), n[++i])
        break
      case 0x03: {
        const que = (a >> 16) & 0xff
        if (que === 0) {
          const veces = a & 0xffff
          if (queda < veces + 1 || !veces) return null
          const dir = sitio(n[++i])
          for (let k = 0; k < veces; k++) p.pon('w', 4, dir + k * 4, n[++i])
          break
        }
        if (que > 6) return null
        const tam = que <= 2 ? 1 : que <= 4 ? 2 : 4
        if (tam === 4 && queda < 2) return null
        const dir = sitio(n[++i])
        const v = tam === 4 ? n[++i] : a & (tam === 1 ? 0xff : 0xffff)
        p.pon('s', tam, dir, que % 2 ? v : -v)
        break
      }
      case 0x04:
        if (queda < 2 || !p.rellena(n[i + 1] >>> 16, 4, sitio(a), (n[i + 1] & 0xffff) * 4, n[i + 2], 0)) return null
        i += 2
        break
      case 0x05:
        if (queda < 2 || !n[i + 2] || n[i + 2] > 4096) return null
        p.pon('c', 0, sitio(a), sitio(n[i + 1]), { mascara: n[i + 2] })
        i += 2
        break
      case 0x0d: {
        // Vale para el código siguiente, que puede ocupar más de dos números
        const op = COMPARA[n[i + 1] >>> 16]
        if (!op) return null
        const sig = n[i + 2]
        if (sig === undefined) return null
        const c = sig >>> 24
        const largo = c === 0x04 || c === 0x05 ? 3 : c === 0x03 ? (((sig >> 16) & 0xff) === 0 ? 2 + (sig & 0xffff) : ((sig >> 16) & 0xff) > 4 ? 3 : 2) : 2
        p.pon(op, 2, sitio(a), n[i + 1], { hasta: i + 2 + largo })
        i++
        break
      }
      case 0x0e: {
        const op = COMPARA[n[i + 1] >>> 24]
        if (!op) return null
        p.pon(op, 2, sitio(n[i + 1]), a, { hasta: i + 2 + ((a >> 16) & 0xff) })
        i++
        break
      }
      default:
        return null
    }
  }
  return p.texto(n.length)
}

/** Dirección de GameCube de un código: los 25 bits de abajo */
const deGc = (n: number) => 0x80000000 + (n & 0x01ffffff)

/** GameCube, Action Replay: como lo hace Dolphin */
function actionReplay(l: Linea[]): string[] | null {
  const p = new Programa()
  /** Condiciones que duran hasta la línea «00000000 40000000» */
  const abiertas: Orden[] = []
  for (let i = 0; i < l.length; i++) {
    p.linea(i)
    const [a, b] = l[i]
    const sig = l[i + 1]
    if (a === 0) {
      const que = b >>> 29
      if (que === 0) {
        // Fin del código
        for (const o of abiertas) o.hasta = Infinity
        return p.texto(i)
      }
      if (que === 2) {
        for (const o of abiertas.splice(0)) o.hasta = i + 1
        continue
      }
      if (que !== 4 || !sig) return null
      const tam = (b >> 25) & 3
      i++
      if (tam === 3) {
        // Copia, sin punteros
        const cuantos = sig[1] & 0x7fff
        if (sig[1] >>> 15 || !cuantos || cuantos > 4096) return null
        p.pon('c', 0, deGc(sig[0]), deGc(b), { mascara: cuantos })
      } else {
        const bytes = 1 << tam
        if (!p.rellena((sig[1] >> 16) & 0xff, bytes, deGc(b), conSigno16(sig[1]) * bytes, sig[0], conSigno8(sig[1] >>> 24))) return null
      }
      continue
    }
    // Los que cambian el propio aparato, y los cifrados que parecen direcciones
    if (a >= 0x2000 && a < 0x3000) return null
    const dir = deGc(a)
    const tam = [1, 2, 4, 4][(a >> 25) & 3]
    const tipo = (a >> 27) & 7
    const sub = a >>> 30
    if (tipo) {
      const op = ['', 'e', 'n', tam === 4 ? 'M' : 'm', tam === 4 ? 'G' : 'g', 'm', 'g', 'a'][tipo]
      p.pon(op, tam, dir, b, { hasta: sub < 2 ? i + 2 + sub : Infinity })
      if (sub === 2) abiertas.push(p.ordenes[p.ordenes.length - 1])
      continue
    }
    if (sub === 0) {
      if (!p.rellena(tam === 4 ? 1 : 1 + (b >>> (tam === 1 ? 8 : 16)), tam, dir, tam, b, 0)) return null
    } else if (sub === 1) {
      p.pon('l', 0, dir)
      p.pon('w', tam, tam === 1 ? b >>> 8 : tam === 2 ? (b >>> 16) * 2 : 0, b, { puntero: true })
    } else if (sub === 2 && ((a >> 25) & 3) !== 3) p.pon('s', tam, dir, b)
    else return null
  }
  return p.texto(l.length)
}

/** GameCube, Gecko: escrituras, punteros, condiciones y código nuevo (C2) */
function gecko(l: Linea[]): string[] | null {
  const p = new Programa()
  const abiertas: Orden[] = []
  // El puntero («po») vale 80000000 al empezar. Si se usa, se pone lo primero: dentro de una condición podría no ponerse
  for (let i = 0; i < l.length; i++) {
    const t = (l[i][0] >>> 24) & 0xfe
    if ((t < 0x40 && t & 0x10) || t === 0x4a || t === 0xde) {
      p.pon('P', 0, 0x80000000)
      break
    }
    // Las líneas que son datos de la anterior
    if (t === 0xc2) i += l[i][1]
    else if (t === 0x06) i += Math.ceil(l[i][1] / 8)
    else if (t === 0x08) i++
  }
  const cierra = (n: number) => {
    for (const o of abiertas.splice(Math.max(0, abiertas.length - n))) o.orden = p.ordenes.length
  }
  const abre = () => abiertas.push(p.ordenes[p.ordenes.length - 1])
  for (let i = 0; i < l.length; i++) {
    p.linea(i)
    const [a, b] = l[i]
    const sig = l[i + 1]
    const tipo = (a >>> 24) & 0xfe
    const po = (tipo & 0x10) !== 0 && tipo < 0x40
    const dir = po ? a & 0x01ffffff : deGc(a)
    const extra = { puntero: po }
    switch (tipo & (tipo < 0x40 ? 0xee : 0xfe)) {
      case 0x00:
        if (!p.rellena(1 + (b >>> 16), 1, dir, 1, b, 0, po)) return null
        break
      case 0x02:
        if (!p.rellena(1 + (b >>> 16), 2, dir, 2, b, 0, po)) return null
        break
      case 0x04:
        p.pon('w', 4, dir, b, extra)
        break
      case 0x06: {
        const filas = Math.ceil(b / 8)
        if (!b || i + filas >= l.length) return null
        for (let k = 0; k < b; k++) {
          const palabra = l[i + 1 + (k >> 3)][(k >> 2) & 1]
          if (k % 4 === 0 && b - k >= 4) {
            p.pon('w', 4, dir + k, palabra, extra)
            k += 3
          } else p.pon('w', 1, dir + k, palabra >>> (24 - 8 * (k % 4)), extra)
        }
        i += filas
        break
      }
      case 0x08: {
        if (!sig) return null
        const tam = 1 << (sig[0] >>> 28)
        if (tam > 4 || !p.rellena(1 + ((sig[0] >> 16) & 0xfff), tam, dir, sig[0] & 0xffff, b, sig[1], po)) return null
        i++
        break
      }
      case 0x20:
      case 0x22:
      case 0x24:
      case 0x26:
      case 0x28:
      case 0x2a:
      case 0x2c:
      case 0x2e: {
        // Con el último bit de la dirección a uno, antes se cierra la condición anterior
        if (a & 1) cierra(1)
        const cual = (tipo >> 1) & 7
        const op = ['e', 'n', 'g', 'm'][cual & 3]
        if (cual < 4) p.pon(op, 4, dir & ~1, b, extra)
        else p.pon(op, 2, dir & ~1, b, { ...extra, mascara: b >>> 16 })
        abre()
        break
      }
      case 0x42:
        // La base de las direcciones: solo la de siempre
        if (a & 0xffffff || b >>> 24 !== 0x80) return null
        break
      case 0x48:
        if (a === 0x48000000) p.pon('l', 0, b)
        else return null
        break
      case 0x4a:
        if (a === 0x4a000000) p.pon('P', 0, b)
        else if (a === 0x4a100000) {
          p.pon('A', 0, b)
        } else return null
        break
      case 0xc2:
      case 0xd2: {
        if (tipo === 0xd2) return null
        if (!b || i + b >= l.length || b > 200) return null
        p.pon('h', 4, dir, b * 2)
        for (let k = 1; k <= b; k++) for (const v of l[i + k]) p.pon('i', 4, 0, v)
        i += b
        break
      }
      case 0xc6:
        p.pon('w', 4, dir, 0x48000000 | ((b - dir) & 0x03fffffc))
        break
      case 0xde:
        if (a !== 0xde000000) return null
        if ((a & 1) === 1) cierra(1)
        p.pon('R', 0, b & 0xffff0000, b << 16)
        abre()
        break
      case 0xe0:
      case 0xe2: {
        if (tipo === 0xe2 && a & 0x00ffff00) return null
        cierra(tipo === 0xe0 ? abiertas.length : a & 0xff)
        if (b >>> 16 && b >>> 16 !== 0x8000) return null
        if (b & 0xffff) p.pon('P', 0, b << 16)
        break
      }
      case 0xf0:
        cierra(abiertas.length)
        return p.texto(i)
      default:
        return null
    }
  }
  cierra(abiertas.length)
  return p.texto(l.length)
}

/**
 * GameCube. Los códigos Gecko y los de Action Replay se escriben igual y no significan lo mismo: los de Dolphin vienen cada uno en
 * su sección, y la app les pone delante «gecko» o «ar». Sin nada, Gecko si lleva algo que solo existe ahí y Action Replay si no.
 */
export function programaGc(codigo: string): string[] | null {
  const t = conTipoGc(codigo)
  return t && (t.tipo === 'gecko' ? gecko(t.l) : actionReplay(t.l))
}

function conTipoGc(codigo: string): { tipo: 'gecko' | 'ar'; l: NonNullable<ReturnType<typeof lineasDe>> } | null {
  const m = /^\s*(gecko|ar)\s*[:+ ]/i.exec(codigo)
  const l = lineasDe(m ? codigo.slice(m[0].length) : codigo)
  if (!l) return null
  if (m) return { tipo: m[1].toLowerCase() as 'gecko' | 'ar', l }
  const soloGecko = l.some(([a, b]) => (a >>> 25 === 0x61 && b < 200) || a === 0xe0000000 || a >>> 24 === 0xe2 || a >>> 24 === 0x48 || a >>> 24 === 0xde)
  return { tipo: soloGecko || !actionReplay(l) ? 'gecko' : 'ar', l }
}

/** El mismo código, con su tipo delante y sus líneas limpias: para Dolphin en el ordenador (v0.223.0) */
export function codigoParaDolphin(codigo: string): string | null {
  const t = conTipoGc(codigo)
  const h = (n: number) => (n >>> 0).toString(16).toUpperCase().padStart(8, '0')
  return t && `${t.tipo}:${t.l.map(([a, b]) => `${h(a)} ${h(b)}`).join('+')}`
}
