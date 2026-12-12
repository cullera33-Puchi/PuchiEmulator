import { describe, expect, it, vi } from 'vitest'
import { BOTON } from './botones'

const b = (...nombres: (keyof typeof BOTON)[]) => nombres.reduce((m, n) => m | (1 << BOTON[n]), 0)
import { aPs2, desempaquetarTarjeta, ejePs2, empaquetarTarjeta, NucleoPlay } from './nucleoPlay'

describe('PlayStation 2 con Play! (v0.59.0)', () => {
  it('los botones de la app van a los de Play!: X triángulo, A círculo, B equis e Y cuadrado', () => {
    expect(aPs2(b('B'))).toBe(1 << 13)
    expect(aPs2(b('A'))).toBe(1 << 12)
    expect(aPs2(b('X'))).toBe(1 << 11)
    expect(aPs2(b('Y'))).toBe(1 << 10)
    expect(aPs2(b('ARRIBA', 'DERECHA'))).toBe((1 << 4) | (1 << 7))
    expect(aPs2(b('L'))).toBe(1 << 14)
    expect(aPs2(b('L2'))).toBe(1 << 15)
    expect(aPs2(b('R'))).toBe(1 << 17)
    expect(aPs2(b('R2'))).toBe(1 << 18)
    expect(aPs2(b('L3', 'R3'))).toBe((1 << 16) | (1 << 19))
    expect(aPs2(b('SELECT', 'START'))).toBe((1 << 8) | (1 << 9))
    expect(aPs2(0)).toBe(0)
  })

  it('las palancas van de 0 a 255, con 128 en el centro', () => {
    expect(ejePs2(0)).toBe(128)
    expect(ejePs2(-1)).toBe(1)
    expect(ejePs2(1)).toBe(255)
    expect(ejePs2(5)).toBe(255)
  })

  it('las tarjetas de memoria se empaquetan y vuelven igual; sin ficheros, no hay partida', () => {
    expect(empaquetarTarjeta([{ ruta: 'mc0' }, { ruta: 'mc1' }])).toBeNull()
    const entradas = [
      { ruta: 'mc0' },
      { ruta: 'mc0/BESLES-12345' },
      { ruta: 'mc0/BESLES-12345/icon.sys', datos: new Uint8Array([1, 2, 3]) },
      { ruta: 'mc0/BESLES-12345/partida', datos: new Uint8Array(70_000).map((_, i) => i & 0xff) },
      { ruta: 'mc1' },
    ]
    const datos = empaquetarTarjeta(entradas)!
    expect(String.fromCharCode(...datos.subarray(0, 4))).toBe('P2MC')
    expect(desempaquetarTarjeta(datos)).toEqual(entradas)
  })

  it('no deja escribir fuera de la carpeta de las tarjetas ni lee basura', () => {
    expect(desempaquetarTarjeta(new Uint8Array([1, 2, 3]))).toEqual([])
    const malo = empaquetarTarjeta([{ ruta: '../fuera', datos: new Uint8Array([1]) }])!
    expect(desempaquetarTarjeta(malo)).toEqual([])
    const cortado = empaquetarTarjeta([{ ruta: 'mc0/a', datos: new Uint8Array(100) }])!.slice(0, 30)
    expect(desempaquetarTarjeta(cortado)).toEqual([])
  })
})

describe('PlayStation 2: medidas para el registro (v0.59.3)', () => {
  it('cuenta el código traducido y dice qué ha pasado en cada fotograma lento; al descargar, WebAssembly vuelve a ser el de siempre', () => {
    const original = WebAssembly.Module
    // Un módulo de WebAssembly vacío: lo que hace Play! al traducir un bloque del juego
    const vacio = new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0])
    let reloj = 0
    vi.spyOn(performance, 'now').mockImplementation(() => reloj)
    // Cada fotograma: [ms que tarda, traduce un bloque, KB leídos del disco]
    const guion: [number, boolean, number][] = [
      [10, false, 0],
      [40, true, 0],
      [45, false, 64],
      [50, false, 0],
      [12, true, 0],
    ]
    let i = 0
    let kb = 0
    const m = {
      HEAPU8: new Uint8Array(16),
      _malloc: () => 8,
      _free: () => undefined,
      UTF8ToString: () => '/tarjetas',
      _ps2_carpeta_tarjetas: () => 0,
      _ps2_fotograma: () => {
        const [ms, bloque, leido] = guion[i++]
        if (bloque) new WebAssembly.Module(vacio)
        kb = leido
        reloj += ms
        return 0
      },
      _ps2_presentadas: () => 1,
      _ps2_disco_kb: () => kb,
      _ps2_ms_gs: () => 25,
      _ps2_dibujos: () => 500,
      _ps2_ciclos: (cual: number) => [1000, 250, 0, 0][cual],
      _ps2_ms_vu1: () => 15,
    }
    const lienzo = { addEventListener: () => undefined, removeEventListener: () => undefined, getContext: () => null }
    const Clase = NucleoPlay as unknown as new (m: unknown, lienzo: unknown) => NucleoPlay
    const n = new Clase(m, lienzo)
    expect(WebAssembly.Module).not.toBe(original)
    for (let f = 0; f < guion.length; f++) n.fotograma()
    const d = n.medida()
    expect(d).toMatchObject({ bloques: 2, paronCodigo: 1, paronDisco: 1, paronOtros: 1, paronGraficos: 0, msParonMax: 50, discoKb: 64 })
    expect(d).toMatchObject({ msGs: 5, msVu1: 3, dibujos: 100, eeOcupado: 75 })
    // La siguiente medida empieza de cero
    expect(n.medida()).toMatchObject({ bloques: 0, paronCodigo: 0, discoKb: 0 })
    n.descargar()
    expect(WebAssembly.Module).toBe(original)
    vi.restoreAllMocks()
  })
})

describe('PlayStation 2: tarjetas de memoria (v0.59.5)', () => {
  /** Un sistema de ficheros mínimo, como el de Emscripten */
  function sistemaFicheros() {
    const ficheros = new Map<string, Uint8Array>()
    const carpetas = new Set<string>(['/'])
    const padre = (r: string) => r.slice(0, r.lastIndexOf('/')) || '/'
    const fs = {
      mkdirTree: (r: string) => {
        for (let p = r; p && p !== '/'; p = padre(p)) carpetas.add(p)
      },
      writeFile: (r: string, d: Uint8Array) => {
        if (!carpetas.has(padre(r))) throw new Error(`sin carpeta ${padre(r)}`)
        ficheros.set(r, d.slice())
      },
      readFile: (r: string) => ficheros.get(r)!,
      readdir: (r: string) => ['.', '..', ...[...carpetas, ...ficheros.keys()].filter((x) => x !== r && padre(x) === r).map((x) => x.slice(r.length + 1))],
      unlink: (r: string) => void ficheros.delete(r),
      analyzePath: (r: string) => ({ exists: carpetas.has(r) || ficheros.has(r) }),
      stat: (r: string) => ({ mode: carpetas.has(r) ? 1 : 0 }),
      isDir: (modo: number) => modo === 1,
    }
    return { fs, ficheros, carpetas }
  }

  it('la partida va a la carpeta que Play! da al arrancar, y lo que el juego guarda vuelve a la app', () => {
    const { fs, ficheros, carpetas } = sistemaFicheros()
    // Play! registra la carpeta al crear la consola, al arrancar el disco: antes la da vacía
    let carpeta = ''
    const m = {
      HEAPU8: new Uint8Array(16),
      FS: fs,
      _malloc: () => 8,
      _free: () => undefined,
      UTF8ToString: (p: number) => (p === 1 ? carpeta : ''),
      _ps2_carpeta_tarjetas: () => 1,
      puchiDiscos: () => undefined,
      ccall: () => {
        carpeta = '/home/web_user/vfs'
        carpetas.add('/home/web_user/vfs/mc0').add('/home/web_user/vfs/mc1')
        return 0
      },
      _ps2_hz: () => 50,
      _ps2_frecuencia: () => 48_000,
      _ps2_bloques: () => 0,
      _ps2_us_bloques: () => 0,
      _ps2_ms_vu1: () => 0,
      _ps2_descargar: () => undefined,
    }
    const lienzo = { addEventListener: () => undefined, removeEventListener: () => undefined, getContext: () => null }
    const Clase = NucleoPlay as unknown as new (m: unknown, lienzo: unknown, filtroGl: boolean) => NucleoPlay
    vi.stubGlobal('FileReaderSync', class {})
    const n = new Clase(m, lienzo, false)
    // Antes de arrancar no hay carpeta: ni se lee ni se escribe en otro sitio
    expect(n.leerPartida()).toBeNull()
    const guardada = empaquetarTarjeta([{ ruta: 'mc0' }, { ruta: 'mc0/BESLES-1' }, { ruta: 'mc0/BESLES-1/partida', datos: new Uint8Array([1, 2]) }, { ruta: 'mc1' }])!
    expect(() => n.escribirPartida(guardada)).toThrow()
    n.cargarDisco([], 'juego.iso')
    n.escribirPartida(guardada)
    expect([...ficheros.keys()]).toEqual(['/home/web_user/vfs/mc0/BESLES-1/partida'])
    expect(n.leerPartida()?.datos).toEqual(guardada)
    // El juego guarda otra partida en su tarjeta: la app la lee
    fs.mkdirTree('/home/web_user/vfs/mc0/BESLES-2')
    fs.writeFile('/home/web_user/vfs/mc0/BESLES-2/partida', new Uint8Array([3]))
    expect(desempaquetarTarjeta(n.leerPartida()!.datos).filter((e) => e.datos).map((e) => e.ruta)).toEqual(['mc0/BESLES-1/partida', 'mc0/BESLES-2/partida'])
    // Y si borra todas desde el juego, la tarjeta vacía también se guarda (no vuelven al abrirlo)
    ficheros.clear()
    expect(desempaquetarTarjeta(n.leerPartida()!.datos).some((e) => e.datos)).toBe(false)
    vi.unstubAllGlobals()
  })

  it('sin la carpeta de Play!, el juego no se abre (no se perderían las partidas en silencio)', () => {
    const m = {
      HEAPU8: new Uint8Array(16),
      _malloc: () => 8,
      UTF8ToString: () => '',
      _ps2_carpeta_tarjetas: () => 0,
      puchiDiscos: () => undefined,
      ccall: () => 0,
    }
    const lienzo = { addEventListener: () => undefined, getContext: () => null }
    const Clase = NucleoPlay as unknown as new (m: unknown, lienzo: unknown, filtroGl: boolean) => NucleoPlay
    vi.stubGlobal('FileReaderSync', class {})
    expect(() => new Clase(m, lienzo, false).cargarDisco([], 'juego.iso')).toThrow(/tarjetas de memoria/)
    vi.unstubAllGlobals()
  })
})
