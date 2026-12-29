/**
 * Lectura de los ficheros de trucos de PlayStation 2, GameCube y Dreamcast (v0.181.0). Cada archivo público los escribe a su
 * manera; de aquí salen siempre nombre y código. Los de PSP son .cht con código, como los de las demás consolas (trucos.ts).
 */
export interface TrucoLeido {
  nombre: string
  codigo: string
}

/**
 * PlayStation 2, .pnach de PCSX2: «patch=1,EE,2037F610,extended,00000009» en secciones con el nombre entre corchetes. La colección
 * repite la sección en cada línea de un mismo truco, así que las seguidas con el mismo nombre son uno solo.
 */
export function leerPnach(texto: string): TrucoLeido[] {
  const r: (TrucoLeido & { lineas: string[]; mal: boolean })[] = []
  const TIPOS: Record<string, string> = { byte: '0', short: '1', word: '2' }
  for (const cruda of texto.split(/\r?\n/)) {
    const l = cruda.trim()
    const s = /^\[(.+)\]$/.exec(l)
    if (s) {
      const nombre = s[1].replace(/\\/g, ', ').trim()
      if (!r.length || r[r.length - 1].nombre !== nombre) r.push({ nombre, codigo: '', lineas: [], mal: false })
      continue
    }
    if (!/^patch\s*=/i.test(l) || !r.length) continue
    const t = r[r.length - 1]
    const m = /^patch\s*=\s*\d+\s*,\s*(\w+)\s*,\s*([0-9A-F]{1,8})\s*,\s*(\w+)\s*,\s*([0-9A-F]{1,16})\b/i.exec(l)
    // Una línea que no se entiende deja el truco a medias: entero o nada
    if (!m) {
      t.mal = true
      continue
    }
    const dir = m[2].padStart(8, '0')
    const tipo = m[3].toLowerCase()
    // Del otro procesador, o escrituras de ocho bytes: no se pueden poner
    if (m[1].toUpperCase() !== 'EE' || (tipo !== 'extended' && !TIPOS[tipo]) || m[4].length > 8) t.mal = true
    else t.lineas.push(`${tipo === 'extended' ? dir : TIPOS[tipo] + dir.slice(1)} ${m[4].padStart(8, '0')}`)
  }
  return r.filter((t) => t.lineas.length && !t.mal).map((t) => ({ nombre: t.nombre, codigo: t.lineas.join('+') }))
}

/** La base de datos de CheatDevicePS2: cada juego entre comillas, y dentro el nombre de cada truco y sus líneas */
export function leerBasePs2(texto: string, juego: string): TrucoLeido[] {
  const r: { nombre: string; lineas: string[] }[] = []
  let dentro = false
  for (const cruda of texto.split(/\r?\n/)) {
    const l = cruda.trim()
    if (l.startsWith('"')) {
      dentro = l.replace(/^"|"$/g, '') === juego
      continue
    }
    if (!dentro || !l || l.startsWith('//')) continue
    if (/^[0-9A-F]{8} [0-9A-FX?]{8}$/i.test(l)) {
      if (!r.length) r.push({ nombre: 'Enable Code', lineas: [] })
      r[r.length - 1].lineas.push(l)
    } else r.push({ nombre: l, lineas: [] })
  }
  return r.filter((t) => t.lineas.length).map((t) => ({ nombre: t.nombre, codigo: t.lineas.join('+') }))
}

/**
 * GameCube, los ajustes por juego de Dolphin (.ini): los trucos van en [ActionReplay] y en [Gecko], cada uno con su nombre detrás
 * de «$». Las dos escrituras se parecen y no significan lo mismo: el código lleva delante cuál es.
 */
export function leerIniDolphin(texto: string): TrucoLeido[] {
  const r: { nombre: string; tipo: string; lineas: string[]; mal: boolean }[] = []
  let tipo = ''
  for (const cruda of texto.split(/\r?\n/)) {
    const l = cruda.trim()
    if (l.startsWith('[')) {
      tipo = l === '[ActionReplay]' ? 'ar' : l === '[Gecko]' ? 'gecko' : ''
      continue
    }
    if (!tipo || !l || l.startsWith('*') || l.startsWith('#')) continue
    const n = /^\+?\$(.+)$/.exec(l)
    if (n) {
      // Los de Gecko llevan detrás quién lo hizo: «$16:9 Widescreen [gamemasterplc]»
      r.push({ nombre: n[1].replace(/\s*\[[^\]]*\]\s*$/, '').trim() || n[1], tipo, lineas: [], mal: false })
      continue
    }
    if (!r.length) continue
    const m = /^([0-9A-F]{8}) ([0-9A-F]{8})(?![0-9A-Z])/i.exec(l)
    if (m) r[r.length - 1].lineas.push(`${m[1]} ${m[2]}`)
    else r[r.length - 1].mal = true
  }
  return r.filter((t) => t.lineas.length && !t.mal).map((t) => ({ nombre: t.nombre, codigo: `${t.tipo}:${t.lineas.join('+')}` }))
}

const h8 = (n: number) => (n >>> 0).toString(16).toUpperCase().padStart(8, '0')

/**
 * Dreamcast: los .cht llevan dirección, valor y tamaño en lugar de un código, una entrada por escritura. Se pasan a Action Replay,
 * que es como se escriben a mano, y las entradas «(Continued)» se juntan con la suya; una condición vale para la siguiente, con todas sus
 * repeticiones.
 */
export function leerChtMemoria(texto: string): TrucoLeido[] {
  const datos = new Map<number, Record<string, string>>()
  for (const linea of texto.split(/\r?\n/)) {
    const m = /^\s*cheat(\d+)_(\w+)\s*=\s*"?([^"]*)"?\s*$/.exec(linea)
    if (!m) continue
    const n = Number(m[1])
    datos.set(n, { ...datos.get(n), [m[2]]: m[3] })
  }
  const r: { nombre: string; lineas: string[]; mal: boolean; condicion?: string }[] = []
  for (const [, d] of [...datos].sort((a, b) => a[0] - b[0])) {
    const nombre = (d.desc ?? '').replace(/\s*\((?:Continued?|cont'd)\)?.*$/i, '').trim() || 'Truco'
    let t = r[r.length - 1]
    // Los nombres largos vienen cortados: «… Needs 1 for 11 (Contin»
    const sigue = /\(Contin|\(cont'd/i.test(d.desc ?? '')
    if (!t || (t.nombre !== nombre && !sigue)) {
      t = { nombre, lineas: [], mal: false }
      r.push(t)
    }
    const [tipo, tam, dir, valor] = [d.cheat_type, d.memory_search_size, d.address, d.value].map(Number)
    const veces = Number(d.repeat_count ?? 1) || 1
    const salto = Number(d.repeat_add_to_address ?? 0)
    const suma = Number(d.repeat_add_to_value ?? 0)
    const bytes = { 3: 1, 4: 2, 5: 4 }[tam]
    if (d.handler !== '1' || !bytes || !(dir >= 0 && dir < 0x1000000) || !Number.isFinite(valor) || veces > 2048) {
      t.mal = true
      continue
    }
    if (tipo === 1) {
      // La condición de Action Replay es de una sola línea: delante de cada una
      for (let i = 0; i < veces; i++) t.lineas.push(...(i && t.condicion ? [t.condicion] : []), `${h8(((tam - 3) << 24) | ((dir + salto * bytes * i) & 0xffffff))} ${h8(valor + suma * i)}`)
      t.condicion = undefined
    } else if (tipo >= 4 && tipo <= 7 && bytes === 2) {
      t.condicion = `${h8(0x0d000000 | dir)} ${h8(((tipo - 4) << 16) | (valor & 0xffff))}`
      t.lineas.push(t.condicion)
    } else t.mal = true
  }
  return r.filter((t) => t.lineas.length && !t.mal).map((t) => ({ nombre: t.nombre, codigo: t.lineas.join('+') }))
}
