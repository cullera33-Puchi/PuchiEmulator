import { afterEach, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { leerConLector, LectorDisco, repartir } from './lectorDisco'
import { esperarPeticion, leerUno, leerUnoSinParar, queridos } from './lectorDisco.worker'
import { C, CABECERA, SITIOS, TAMANO, TROZO } from './lectorMemoria'

/** Un fichero cuyo contenido se sabe por la posición */
const byte = (semilla: number, pos: number) => (Math.imul(pos ^ (pos >>> 11), 2654435761) + semilla * 97) & 0xff
const fichero = (nombre: string, tamano: number) => ({ name: nombre, size: tamano }) as File

function montar(tamanos: number[]) {
  const ficheros = tamanos.map((t, i) => fichero(`disco${i}.iso`, t))
  const { sitios, trozos } = repartir(ficheros)
  const memoria = new SharedArrayBuffer(TAMANO)
  const c = new Int32Array(memoria, 0, CABECERA / 4)
  c[C.urgente] = c[C.visto] = -1
  c[C.trozos] = trozos
  c.fill(-1, C.trozo, C.trozo + SITIOS)
  let lecturas = 0
  const leer = (trozo: number, destino: Uint8Array) => {
    lecturas++
    const k = sitios.findLastIndex((s) => s.base <= trozo)
    const desde = (trozo - sitios[k].base) * TROZO
    const n = Math.max(0, Math.min(TROZO, tamanos[k] - desde))
    for (let i = 0; i < n; i++) destino[i] = byte(k, desde + i)
    return n
  }
  return { ficheros, sitios, memoria, c, uno: () => leerUno(memoria, c, leer), lecturas: () => lecturas }
}

const espera = Atomics.wait
/** En lugar de dormir, el lector hace su parte */
const dormirLeyendo = (uno: () => boolean) => {
  Atomics.wait = (() => (uno(), 'ok')) as unknown as typeof Atomics.wait
}
afterEach(() => {
  Atomics.wait = espera
})

/** La versión del hilo de la PlayStation 2, sacada de su fichero */
function lectorDelNucleo(): (lector: object, nombre: string, pos: number, destino: Uint8Array) => number {
  const yo = { addEventListener() {} } as Record<string, unknown>
  new Function('self', 'Module', readFileSync('nucleos/ps2/pre.js', 'utf8'))(yo, {})
  return yo.puchiLeerTrozo as ReturnType<typeof lectorDelNucleo>
}

const TAMANOS = [5 * TROZO + 123_456, 777, 3 * TROZO]

describe('el disco leído por adelantado (v0.133.0)', () => {
  const formas: [string, (m: ReturnType<typeof montar>) => (k: number, pos: number, d: Uint8Array) => number][] = [
    ['en la app', (m) => ((l) => (k, pos, d) => l.leer(l.baseDe(m.ficheros[k]), pos, d))(new LectorDisco(m.memoria, m.sitios, 'acceso'))],
    [
      'en el hilo de la PlayStation 2',
      (m) => {
        const leer = lectorDelNucleo()
        const l = { memoria: m.memoria, bases: Object.fromEntries(m.sitios.map((s) => [s.fichero.name, s.base])) }
        return (k, pos, d) => leer(l, m.ficheros[k].name, pos, d)
      },
    ],
  ]
  for (const [nombre, hacer] of formas) {
    it(`${nombre}: da lo mismo que el fichero, salte donde salte`, () => {
      const m = montar(TAMANOS)
      const leer = hacer(m)
      dormirLeyendo(m.uno)
      let azar = 7
      const n = (t: number) => (azar = (Math.imul(azar, 1103515245) + 12345) >>> 0) % t
      for (let v = 0; v < 400; v++) {
        const k = n(3)
        const pos = n(TAMANOS[k])
        const d = new Uint8Array(1 + n(5000))
        const hechos = leer(k, pos, d)
        // Hasta el final del trozo o del fichero, sin pasarse
        expect(hechos).toBe(Math.min(d.length, TROZO - (pos % TROZO), TAMANOS[k] - pos))
        for (let i = 0; i < d.length; i += 97) if (i < hechos) expect(d[i]).toBe(byte(k, pos + i))
        expect(hechos === d.length || d[hechos] === 0).toBe(true)
        if (n(3)) m.uno()
      }
      expect(Atomics.load(m.c, C.urgente)).toBe(-1)
      expect(Atomics.load(m.c, C.propias)).toBe(0)
      // Ningún sitio se queda cogido
      for (let i = 0; i < SITIOS; i++) expect([0, 2]).toContain(m.c[C.estado + i])
    })

    it(`${nombre}: leyendo seguido no espera nunca, salvo al primer trozo`, () => {
      const m = montar([40 * TROZO])
      const leer = hacer(m)
      dormirLeyendo(m.uno)
      const d = new Uint8Array(65_536)
      for (let pos = 0; pos < 40 * TROZO; pos += d.length) {
        expect(leer(0, pos, d)).toBe(d.length)
        while (m.uno());
      }
      expect(m.c[C.esperas]).toBe(1)
      // Y cada trozo se lee una vez
      expect(m.lecturas()).toBe(40)
    })

    it(`${nombre}: si el lector se rompe, lee quien llama`, () => {
      const m = montar(TAMANOS)
      const leer = hacer(m)
      Atomics.store(m.c, C.roto, 1)
      expect(leer(0, 0, new Uint8Array(16))).toBe(-1)
      expect(m.c[C.propias]).toBe(1)
    })
  }

  it('va dos trozos por delante, sin salirse del disco, y tras un salto manda lo que se espera', () => {
    const { c } = montar([5 * TROZO])
    expect(queridos(c)).toEqual([])
    c[C.visto] = 1
    expect(queridos(c)).toEqual([1, 2, 3])
    c[C.visto] = 4
    expect(queridos(c)).toEqual([4])
    c[C.urgente] = 0
    expect(queridos(c)).toEqual([0, 1, 2, 4])
  })

  it('de iCloud, sin parar el hilo: mientras llega un trozo se atienden otras cosas, y da lo mismo (v0.219.0)', async () => {
    const m = montar([6 * TROZO + 99])
    let otras = 0
    const reloj = setInterval(() => otras++, 1)
    const leer = async (trozo: number) => {
      await new Promise((r) => setTimeout(r, 15))
      return Uint8Array.from({ length: Math.min(TROZO, 6 * TROZO + 99 - trozo * TROZO) }, (_, i) => byte(0, trozo * TROZO + i))
    }
    m.c[C.urgente] = 5
    while (await leerUnoSinParar(m.memoria, m.c, leer));
    clearInterval(reloj)
    expect(otras).toBeGreaterThan(3)
    const d = new Uint8Array(300)
    const l = new LectorDisco(m.memoria, m.sitios, 'fichero')
    expect(l.leer(0, 6 * TROZO - 200, d)).toBe(200)
    expect(l.leer(0, 6 * TROZO, d)).toBe(99)
    expect(d[98]).toBe(byte(0, 6 * TROZO + 98))
    expect(m.c[C.esperas]).toBe(0)
  })

  it('de iCloud, espera una petición devolviendo el hilo, también sin waitAsync', async () => {
    const { c } = montar([TROZO])
    const suyo = Object.getOwnPropertyDescriptor(Atomics, 'waitAsync')
    for (const con of [true, false]) {
      if (!con) Object.defineProperty(Atomics, 'waitAsync', { value: undefined, configurable: true })
      const visto = Atomics.load(c, C.pide)
      setTimeout(() => {
        Atomics.add(c, C.pide, 1)
        Atomics.notify(c, C.pide)
      }, 20)
      const t = performance.now()
      await esperarPeticion(c, visto)
      expect(performance.now() - t).toBeGreaterThan(10)
      expect(performance.now() - t).toBeLessThan(300)
    }
    if (suyo) Object.defineProperty(Atomics, 'waitAsync', suyo)
  })

  it('en WORKERFS, el disco pasa por él y lo demás, como siempre', () => {
    const m = montar(TAMANOS)
    dormirLeyendo(m.uno)
    const pasadas: number[] = []
    const antes = (_f: unknown, b: Uint8Array, o: number, l: number, p: number) => (pasadas.push(p), b.fill(9, o, o + l), l)
    const w = { stream_ops: { read: antes } }
    leerConLector(w, new LectorDisco(m.memoria, m.sitios, 'acceso'))
    const leer = w.stream_ops.read
    const b = new Uint8Array(3 * TROZO)
    // De un trozo a otro, y pidiendo más de lo que queda
    const desde = 3 * TROZO - 10
    expect(leer({ node: { contents: m.ficheros[0], size: TAMANOS[0] } }, b, 5, b.length - 5, desde)).toBe(TAMANOS[0] - desde)
    for (let i = 0; i < TAMANOS[0] - desde; i += 1013) expect(b[5 + i]).toBe(byte(0, desde + i))
    expect(pasadas).toEqual([])
    expect(leer({ node: { contents: fichero('pack.zip', 99), size: 99 } }, b, 0, 99, 0)).toBe(99)
    expect(pasadas).toEqual([0])
    // Con el lector roto a mitad, lo que falta lo lee WORKERFS
    Atomics.store(m.c, C.roto, 1)
    expect(leer({ node: { contents: m.ficheros[2], size: TAMANOS[2] } }, b, 0, 100, 50)).toBe(100)
    expect(pasadas).toEqual([0, 50])
  })
})
