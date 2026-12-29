/**
 * Códigos de trucos traducidos a las órdenes del motor de la app (v0.84.0, `nucleos/trucos.h`), para las
 * consolas cuyo núcleo no los deshace al quitarlos o no los entiende: Nintendo 64, Saturn, Mega CD y Neo
 * Geo, y los de memoria de la Mega Drive.
 *
 * Una orden es «letra tamaño:dirección:valor» en hexadecimal (`w2:FF1512:3E7`); van separadas por «;» y el
 * texto entero empieza por «#». Letras: w escribe siempre, u una vez, y e, n, m y g son condiciones para la
 * orden siguiente. Un código que no se entiende da null y no se manda.
 */
import { programaDc, programaGc, programaPs2, programaPsp } from './codigosProgramas'
import type { Sistema } from './sistemas'

const h = (n: number) => (n >>> 0).toString(16).toUpperCase()

/** Como mucho, lo que admite el motor por truco (los de repetición se extienden aquí) */
const MAX_ORDENES = 4096

/** Pares dirección y valor de un código de 8 y 4 cifras: «8033B21E 0008», «16054334+0009» o todo junto */
function pares(codigo: string): { dir: number; valor: number }[] | null {
  const trozos = codigo.split(/[^0-9A-Za-z?]+/).filter(Boolean)
  const lista: { dir: number; valor: number }[] = []
  for (let i = 0; i < trozos.length; i++) {
    let dir = trozos[i]
    let valor: string
    if (dir.length === 12) {
      valor = dir.slice(8)
      dir = dir.slice(0, 8)
    } else valor = trozos[++i] ?? ''
    // «????» o «XXXX»: hay que elegir el valor; ese código, tal cual, no sirve
    if (!/^[0-9A-F]{8}$/i.test(dir) || !/^[0-9A-F]{1,4}$/i.test(valor)) return null
    lista.push({ dir: parseInt(dir, 16), valor: parseInt(valor, 16) })
  }
  return lista.length ? lista : null
}

/**
 * GameShark de Nintendo 64. 80 y 81 (y A0, A1): escribir uno o dos bytes. D0 a D3: condiciones. 50: repetir
 * el siguiente. F0, F1 y EE: una vez, al arrancar. 88 y 89 piden el botón del cartucho, que aquí no hay.
 */
function nintendo64(codigo: string): string[] | null {
  const lista = pares(codigo)
  if (!lista) return null
  const r: string[] = []
  /** Una condición delante de algo que no se manda no puede quedarse para lo siguiente */
  const quitarCondiciones = () => {
    while (r.length && /^[en]/.test(r[r.length - 1])) r.pop()
  }
  const orden = (dir: number, valor: number): void => {
    const d = h(dir & 0xffffff)
    switch (dir >>> 24) {
      case 0x80:
      case 0xa0:
        r.push(`w1:${d}:${h(valor & 0xff)}`)
        break
      case 0x81:
      case 0xa1:
        r.push(`w2:${d}:${h(valor & 0xffff)}`)
        break
      case 0xd0:
        r.push(`e1:${d}:${h(valor & 0xff)}`)
        break
      case 0xd1:
        r.push(`e2:${d}:${h(valor)}`)
        break
      case 0xd2:
        r.push(`n1:${d}:${h(valor & 0xff)}`)
        break
      case 0xd3:
        r.push(`n2:${d}:${h(valor)}`)
        break
      case 0xf0:
        r.push(`u1:${d}:${h(valor & 0xff)}`)
        break
      case 0xf1:
        r.push(`u2:${d}:${h(valor)}`)
        break
      case 0xee:
        // Sin el Expansion Pak: el tamaño de la memoria que mira el juego al arrancar
        r.push('u2:318:40', 'u2:31A:0')
        break
      default:
        quitarCondiciones()
    }
  }
  for (let i = 0; i < lista.length && r.length <= MAX_ORDENES; i++) {
    const { dir, valor } = lista[i]
    if (dir >>> 16 === 0x5000 && lista[i + 1]) {
      const veces = (dir >> 8) & 0xff
      const salto = dir & 0xff
      const suma = (valor << 16) >> 16
      const sig = lista[++i]
      // La condición de delante vale para todas las repeticiones
      const antes: string[] = []
      while (r.length && /^[en]/.test(r[r.length - 1])) antes.unshift(r.pop()!)
      for (let k = 0; k < veces; k++) {
        r.push(...antes)
        orden(sig.dir + salto * k, (sig.valor + suma * k) & 0xffff)
      }
    } else orden(dir, valor)
  }
  quitarCondiciones()
  return r.length && r.length <= MAX_ORDENES ? r : null
}

/**
 * Action Replay de Saturn. 1: escribir dos bytes; 3: uno; 0: dos bytes una vez; D: condición de dos bytes.
 * F6 y B6 son los códigos maestros del cartucho («Must be on»): aquí no hacen falta.
 */
function saturn(codigo: string): string[] | null {
  const lista = pares(codigo)
  if (!lista) return null
  const r: string[] = []
  for (const { dir, valor } of lista) {
    const d = h(dir & 0x0fffffff)
    if (dir >>> 28 === 0x1) r.push(`w2:${d}:${h(valor)}`)
    else if (dir >>> 28 === 0x3) r.push(`w1:${d}:${h(valor & 0xff)}`)
    else if (dir >>> 28 === 0x0) r.push(`u2:${d}:${h(valor)}`)
    else if (dir >>> 28 === 0xd) r.push(`e2:${d}:${h(valor)}`)
  }
  while (r.length && r[r.length - 1].startsWith('e')) r.pop()
  return r.length ? r : null
}

/**
 * Una dirección de la memoria de la Mega Drive o del Mega CD, «FFFE20:00C8» o «FFD921:01». Con cuatro
 * cifras, dos bytes en una dirección par (también «00C8»: los anillos de Sonic, «FFFE20:00C8», son una
 * palabra) y uno en una impar, que en el 68000 solo puede ser un byte. Con dos cifras, ese byte.
 */
function memoriaSega(parte: string, megaCd: boolean): string | null {
  const m = /^([0-9A-F]{6}):?([0-9A-F]{4}|[0-9A-F]{2})(?![0-9A-F?])/i.exec(parte.trim())
  if (!m) return null
  const dir = parseInt(m[1], 16)
  const enMemoria = dir >= 0xe00000 || (megaCd && (dir < 0x80000 || (dir >= 0x200000 && dir < 0x240000)))
  if (!enMemoria) return null
  const valor = parseInt(m[2], 16)
  return m[2].length === 4 && (dir % 2 === 0 || valor > 0xff) ? `w2:${h(dir & ~1)}:${h(valor)}` : `w1:${h(dir)}:${h(valor)}`
}

/** Neo Geo: «10E3B7:05», un byte (dos cifras) o dos (cuatro) en esa dirección del 68000 */
function neoGeo(codigo: string): string[] | null {
  const r: string[] = []
  for (const parte of codigo.split('+')) {
    const m = /^(?:0x)?([0-9A-F]{1,6}):(?:0x)?([0-9A-F]{4}|[0-9A-F]{2})$/i.exec(parte.trim())
    if (!m) return null
    r.push(`w${m[2].length / 2}:${h(parseInt(m[1], 16))}:${h(parseInt(m[2], 16))}`)
  }
  return r.length ? r : null
}

/** Consolas con el motor de trucos con programa (v0.181.0, `nucleos/trucos_prog.h`; los códigos, en codigosProgramas.ts) */
export const conPrograma = (s: Sistema) => s === 'ps2' || s === 'gc' || s === 'psp' || s === 'dc'

/** Consolas en las que todos los códigos van al motor de la app */
export const conMotorPropio = (s: Sistema) => s === 'n64' || s === 'saturn' || s === 'mcd' || s === 'neogeo' || conPrograma(s)

/** Las órdenes de un código, o null si no se entiende o no hace nada (los maestros, los del botón) */
export function ordenesDe(codigo: string, sistema: Sistema): string[] | null {
  switch (sistema) {
    case 'n64':
      return nintendo64(codigo)
    case 'saturn':
      return saturn(codigo)
    case 'neogeo':
      return neoGeo(codigo)
    case 'mcd': {
      const partes = codigo.split('+').map((p) => memoriaSega(p, true))
      return partes.length && partes.every((p) => p !== null) ? (partes as string[]) : null
    }
    case 'ps2':
      return programaPs2(codigo)
    case 'gc':
      return programaGc(codigo)
    case 'psp':
      return programaPsp(codigo)
    case 'dc':
      return programaDc(codigo)
    default:
      return null
  }
}

/** El texto que se manda al puente */
export const textoOrdenes = (ordenes: string[]) => `#${ordenes.join(';')}`

/**
 * Mega Drive: las partes de memoria (RAM) van al motor de la app y las de la ROM (Game Genie y direcciones
 * del cartucho), al del núcleo. El del núcleo escribía los códigos de un byte en el byte de al lado.
 */
export function repartirMegaDrive(codigo: string): { ordenes: string[]; resto: string } {
  const ordenes: string[] = []
  const resto: string[] = []
  for (const p of codigo.split('+')) {
    const o = memoriaSega(p, false)
    if (o) ordenes.push(o)
    else resto.push(p)
  }
  return { ordenes, resto: resto.join('+') }
}

export interface TrucoIni {
  nombre: string
  codigo: string
}

/**
 * Trucos de Neo Geo en el formato de FinalBurn Neo (.ini): cada «cheat» lleva sus opciones, numeradas, con
 * procesador, dirección y valor de cada byte. Una opción por truco; las del procesador de sonido se dejan
 * fuera. `incluye`: otros ficheros que pide («include»).
 */
export function leerIniTrucos(texto: string): { trucos: TrucoIni[]; incluye: string[] } {
  const trucos: TrucoIni[] = []
  const incluye: string[] = []
  let nombre = ''
  let opciones: TrucoIni[] = []
  const cerrar = () => {
    for (const o of opciones) trucos.push({ nombre: opciones.length === 1 && /^(enabled?|on|yes)$/i.test(o.nombre) ? nombre : `${nombre}: ${o.nombre}`, codigo: o.codigo })
    opciones = []
  }
  for (const linea of texto.split(/\r?\n/)) {
    const l = linea.trim()
    let m = /^include\s+"([^"]+)"/i.exec(l)
    if (m) {
      incluye.push(m[1].replace(/\.(ini|dat)$/i, ''))
      continue
    }
    m = /^cheat\s+"([^"]*)"/i.exec(l)
    if (m) {
      cerrar()
      nombre = m[1].trim()
      continue
    }
    m = /^\d+\s+"([^"]*)"\s*,\s*(.+)$/.exec(l)
    if (!m || !nombre) continue
    const n = m[2].split(',').map((x) => Number(x.trim()))
    if (n.length < 3 || n.length % 3 || n.some((x) => !Number.isInteger(x) || x < 0)) continue
    const partes: string[] = []
    let sonido = false
    for (let i = 0; i < n.length; i += 3) {
      if (n[i] !== 0) sonido = true
      partes.push(`${h(n[i + 1]).padStart(6, '0')}:${h(n[i + 2] & 0xff).padStart(2, '0')}`)
    }
    if (!sonido) opciones.push({ nombre: m[1].trim(), codigo: partes.join('+') })
  }
  cerrar()
  return { trucos, incluye }
}
