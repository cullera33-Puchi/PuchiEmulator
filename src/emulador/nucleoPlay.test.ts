import { PasoImagenes } from './pasoImagenes'
import { describe, expect, it, vi } from 'vitest'
import { BOTON } from './botones'

const b = (...nombres: (keyof typeof BOTON)[]) => nombres.reduce((m, n) => m | (1 << BOTON[n]), 0)
import { aPs2, desempaquetarTarjeta, ejePs2, ejeVolante, empaquetarTarjeta, juntarSombreadores, NucleoPlay, presionPs2, seriePs2, topePresion, volantePs2 } from './nucleoPlay'
import { MS_TARJETA_VACIA } from './tarjetaCarpeta'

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

  it('los gatillos, como la presión de ✕ y □ del mando de la consola (v0.131.0)', () => {
    // El dedo apoyado no acelera; a medias, a medias; y al tope un poco antes del final
    expect([0, 0.05, 0.06].map((v) => presionPs2(v))).toEqual([0, 0, 0])
    expect(presionPs2(0.07)).toBeGreaterThan(0)
    expect(presionPs2(0.505)).toBe(128)
    expect([0.95, 1].map((v) => presionPs2(v))).toEqual([255, 255])
    const mandado: number[][] = []
    const nucleo = Object.assign(Object.create(NucleoPlay.prototype), {
      ejes: [128, 128, 128, 128],
      presion: [0, 0],
      topePresion: 255,
      volante: 0,
      m: { _ps2_presion: (e: number, c: number) => mandado.push([e, c]), _ps2_mando: (m: number) => mandado.push([m]) },
    }) as NucleoPlay
    // Medio gatillo derecho: ✕ con la mitad de la presión
    nucleo.gatillos(0, 0.505)
    nucleo.botones(0)
    expect(mandado.splice(0)).toEqual([[128, 0], [1 << 13]])
    // Con el botón ✕ pulsado, del todo, aunque el gatillo vaya a medias; y □ con el izquierdo
    nucleo.gatillos(1, 0.505)
    nucleo.botones(b('B'))
    expect(mandado.splice(0)).toEqual([[0, 255], [(1 << 13) | (1 << 10)]])
    nucleo.gatillos(0, 0)
    nucleo.botones(0)
    expect(mandado).toEqual([[0, 0], [0]])
    // Gran Turismo 4 va a fondo con 48 de 255: todo el recorrido del gatillo se reparte hasta ahí
    expect(topePresion('SCES_517.19;1')).toBe(48)
    expect(topePresion('SCUS_973.28')).toBe(48)
    expect(topePresion('SLES_532.82;1')).toBe(255)
    expect(topePresion('')).toBe(255)
    expect([0.07, 0.505, 0.95].map((v) => presionPs2(v, 48))).toEqual([1, 24, 48])
  })

  it('el volante de Gran Turismo 4 gira desde el principio de la palanca (v0.133.0)', () => {
    const m = volantePs2('SCES_517.19;1')
    expect(m).toBeGreaterThan(0)
    expect(volantePs2('SLES_532.82;1')).toBe(0)
    // La carpeta del pack de texturas (v0.133.0)
    expect(seriePs2('SCES_517.19;1')).toBe('SCES51719')
    expect(seriePs2('MAIN.ELF;1')).toBe('')
    expect(ejeVolante(0, m)).toBe(128)
    // El juego no hace nada entre 90 y 165: lo más pequeño ya sale de ahí, y a fondo llega al final
    expect(ejeVolante(0.02, m)).toBeGreaterThanOrEqual(165)
    expect(ejeVolante(0.02, m)).toBeLessThan(168)
    expect(ejeVolante(-0.02, m)).toBeLessThanOrEqual(90)
    expect(ejeVolante(-0.02, m)).toBeGreaterThan(87)
    expect([ejeVolante(1, m), ejeVolante(-1, m)]).toEqual([255, 0])
    const n = Array.from({ length: 101 }, (_, i) => ejeVolante(i / 100, m))
    expect(n.slice(1).every((v, i) => v >= n[i])).toBe(true)
    // En los demás juegos, lo de siempre
    expect(ejeVolante(0.5, 0)).toBe(ejePs2(0.5))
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
  it('cuenta el código traducido (lo cuenta el núcleo) y dice qué ha pasado en cada fotograma lento', () => {
    let reloj = 0
    vi.spyOn(performance, 'now').mockImplementation(() => reloj)
    // Cada fotograma: [ms que tarda, bloques que traduce, KB leídos del disco]
    const guion: [number, number, number][] = [
      [10, 0, 0],
      [40, 3, 0],
      [45, 0, 64],
      [50, 0, 0],
      [12, 1, 0],
    ]
    let i = 0
    let kb = 0
    let bloques = 100
    let usBloques = 5000
    const pedidos: number[] = []
    const m = {
      HEAPU8: new Uint8Array(16),
      _malloc: () => 8,
      _free: () => undefined,
      UTF8ToString: () => '/tarjetas',
      _ps2_carpeta_tarjetas: () => 0,
      _ps2_fotograma: (maxMs: number) => {
        pedidos.push(maxMs)
        const [ms, b, leido] = guion[i++]
        bloques += b
        usBloques += b * 2000
        kb = leido
        reloj += ms
        return 0
      },
      _ps2_presentadas: () => 1,
      _ps2_disco_kb: () => kb,
      _ps2_bloques: () => bloques,
      _ps2_us_bloques: () => usBloques,
      _ps2_ejecutados: () => 0,
      _ps2_ms_gs: () => 25,
      puchiMsGl: 10,
      _ps2_dibujos: () => 500,
      _ps2_ciclos: (cual: number) => [1000, 250, 0, 0][cual],
      _ps2_ms_vu1: () => 15,
      _ps2_ms_procesador: () => 60,
    }
    const lienzo = { addEventListener: () => undefined, removeEventListener: () => undefined, getContext: () => null }
    const Clase = NucleoPlay as unknown as new (m: unknown, lienzo: unknown, hilos: 1 | 2) => NucleoPlay
    const original = WebAssembly.Module
    const n = new Clase(m, lienzo, 1)
    // Ya no se toca WebAssembly.Module del hilo (v0.60.0): los bloques los cuenta el núcleo
    expect(WebAssembly.Module).toBe(original)
    expect(n.nombre).toBe('play')
    for (let f = 0; f < guion.length; f++) n.fotograma()
    // Con un hilo, sin espera
    expect(pedidos.every((x) => x === 0)).toBe(true)
    const d = n.medida()
    // La primera medida cuenta desde el arranque del núcleo
    expect(d).toMatchObject({ hilos: 1, bloques: 104, msBloques: 13, paronCodigo: 1, paronDisco: 1, paronOtros: 1, paronGraficos: 0, msParonMax: 50, discoKb: 64 })
    expect(d).toMatchObject({ msGs: 5, msVu1: 3, dibujos: 100, eeOcupado: 75 })
    // Las órdenes de WebGL de los lotes (v0.152.0): 10 ms en 5 fotogramas, y la suma empieza de cero
    expect(d.msGl).toBe(2)
    expect(n.medida().msGl).toBe(0)
    expect(d.msProcesador).toBeUndefined()
    // La siguiente empieza de cero
    expect(n.medida()).toMatchObject({ bloques: 0, msBloques: 0, paronCodigo: 0, discoKb: 0 })
    n.descargar()

    // Con dos hilos: espera como mucho dos fotogramas de la consola y mide lo que tarda el procesador
    i = 0
    pedidos.length = 0
    const n2 = new Clase(m, lienzo, 2)
    expect(n2.nombre).toBe('play2h')
    n2.fotograma()
    expect(pedidos[0]).toBeCloseTo(2000 / 60)
    expect(n2.medida()).toMatchObject({ hilos: 2, msProcesador: 60 })
    vi.restoreAllMocks()
  })
})

describe('PlayStation 2: tarjetas de memoria (v0.59.5)', () => {
  /** Un sistema de ficheros mínimo, como el de Emscripten */
  function sistemaFicheros() {
    const ficheros = new Map<string, Uint8Array>()
    const horas = new Map<string, number>()
    const carpetas = new Set<string>(['/'])
    const padre = (r: string) => r.slice(0, r.lastIndexOf('/')) || '/'
    const fs = {
      mkdirTree: (r: string) => {
        for (let p = r; p && p !== '/'; p = padre(p)) carpetas.add(p)
      },
      writeFile: (r: string, d: Uint8Array) => {
        if (!carpetas.has(padre(r))) throw new Error(`sin carpeta ${padre(r)}`)
        ficheros.set(r, d.slice())
        horas.set(r, Date.now())
      },
      readFile: (r: string) => ficheros.get(r)!,
      readdir: (r: string) => ['.', '..', ...[...carpetas, ...ficheros.keys()].filter((x) => x !== r && padre(x) === r).map((x) => x.slice(r.length + 1))],
      unlink: (r: string) => void ficheros.delete(r),
      analyzePath: (r: string) => ({ exists: carpetas.has(r) || ficheros.has(r) }),
      stat: (r: string) => ({ mode: carpetas.has(r) ? 1 : 0, size: ficheros.get(r)?.length ?? 0, mtime: horas.get(r) ?? 0 }),
      isDir: (modo: number) => modo === 1,
    }
    return { fs, ficheros, carpetas }
  }

  it('cada segundo, si nada ha cambiado en las tarjetas ni se leen ni se espera al procesador (v0.138.0)', () => {
    vi.useFakeTimers()
    vi.stubGlobal('FileReaderSync', class {})
    const { fs, carpetas } = sistemaFicheros()
    const RAIZ = '/home/web_user/vfs'
    carpetas.add(`${RAIZ}/mc0`).add(`${RAIZ}/mc1`)
    let esperas = 0
    let quieto = 1
    const m = {
      HEAPU8: new Uint8Array(16),
      FS: fs,
      _malloc: () => 8,
      _free: () => undefined,
      UTF8ToString: (p: number) => (p === 1 ? RAIZ : ''),
      _ps2_carpeta_tarjetas: () => 1,
      _ps2_esperar_quieto: () => (esperas++, quieto),
      _ps2_esperar_arranque: () => 1,
      puchiDiscos: () => undefined,
      ccall: () => 0,
      _ps2_hz: () => 50,
      _ps2_frecuencia: () => 48_000,
      _ps2_bloques: () => 0,
      _ps2_us_bloques: () => 0,
      _ps2_ejecutados: () => 0,
      _ps2_ms_vu1: () => 0,
      _ps2_descargar: () => undefined,
    }
    const lienzo = { addEventListener: () => undefined, removeEventListener: () => undefined, getContext: () => null }
    const Clase = NucleoPlay as unknown as new (m: unknown, lienzo: unknown, hilos: 1 | 2) => NucleoPlay
    const n = new Clase(m, lienzo, 2)
    n.cargarDisco([], 'juego.iso')
    const rutas = (p: { datos: Uint8Array } | null) => p && desempaquetarTarjeta(p.datos).filter((e) => e.datos).map((e) => `${e.ruta}:${e.datos}`)
    const cadaSegundo = () => {
      vi.advanceTimersByTime(1000)
      return n.leerPartida(true)
    }
    // Sin partida: se mira una vez entera y ya no se vuelve a esperar
    expect(cadaSegundo()).toBeNull()
    expect(esperas).toBe(1)
    for (let i = 0; i < 5; i++) expect(cadaSegundo()).toBeNull()
    expect(esperas).toBe(1)
    // El juego guarda: se lee entera, y las siguientes son la misma
    fs.mkdirTree(`${RAIZ}/mc0/BES`)
    fs.writeFile(`${RAIZ}/mc0/BES/partida`, new Uint8Array([1]))
    const primera = cadaSegundo()
    expect(rutas(primera)).toEqual(['mc0/BES/partida:1'])
    expect(esperas).toBe(2)
    expect(cadaSegundo()?.datos).toBe(primera!.datos)
    expect(esperas).toBe(2)
    // Otra vez, del mismo tamaño, justo después de leer: la siguiente la ve
    fs.writeFile(`${RAIZ}/mc0/BES/partida`, new Uint8Array([2]))
    expect(rutas(cadaSegundo())).toEqual(['mc0/BES/partida:2'])
    // Escrita en el mismo momento de leer: se vuelve a mirar, por si no estaba entera
    fs.writeFile(`${RAIZ}/mc0/BES/partida`, new Uint8Array([3]))
    expect(rutas(n.leerPartida(true))).toEqual(['mc0/BES/partida:3'])
    const antes = esperas
    expect(rutas(cadaSegundo())).toEqual(['mc0/BES/partida:3'])
    expect(esperas).toBe(antes + 1)
    cadaSegundo()
    expect(esperas).toBe(antes + 1)
    // Con el procesador a mitad de un fotograma largo no se da por leída
    fs.writeFile(`${RAIZ}/mc0/BES/partida`, new Uint8Array([4]))
    quieto = 0
    expect(cadaSegundo()).toBeNull()
    quieto = 1
    expect(rutas(cadaSegundo())).toEqual(['mc0/BES/partida:4'])
    // Al cerrar o pausar, siempre entera
    const fin = esperas
    expect(rutas(n.leerPartida())).toEqual(['mc0/BES/partida:4'])
    expect(esperas).toBe(fin + 1)
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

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
      _ps2_ejecutados: () => 0,
      _ps2_ms_vu1: () => 0,
      _ps2_descargar: () => undefined,
    }
    const lienzo = { addEventListener: () => undefined, removeEventListener: () => undefined, getContext: () => null }
    const Clase = NucleoPlay as unknown as new (m: unknown, lienzo: unknown, hilos: 1 | 2) => NucleoPlay
    vi.stubGlobal('FileReaderSync', class {})
    const n = new Clase(m, lienzo, 1)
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
    // Vacía un momento, mientras el juego borra su partida para escribir la nueva: aún no es la partida (v0.106.0)
    vi.useFakeTimers()
    const antes = new Map(ficheros)
    ficheros.clear()
    expect(n.leerPartida()).toBeNull()
    vi.advanceTimersByTime(1000)
    expect(n.leerPartida()).toBeNull()
    for (const [ruta, datos] of antes) ficheros.set(ruta, datos)
    expect(desempaquetarTarjeta(n.leerPartida()!.datos).filter((e) => e.datos)).toHaveLength(2)
    // Y si borra todas desde el juego, la tarjeta vacía también se guarda (no vuelven al abrirlo)
    ficheros.clear()
    expect(n.leerPartida()).toBeNull()
    vi.advanceTimersByTime(MS_TARJETA_VACIA)
    expect(desempaquetarTarjeta(n.leerPartida()!.datos).some((e) => e.datos)).toBe(false)
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('lo aprendido del código del juego se deja antes de arrancar y se recoge cuando el procesador lo ha sacado (v0.115.0)', () => {
    const pasos: string[] = []
    let sacado = false
    const m = {
      HEAPU8: new Uint8Array(64),
      _malloc: () => 32,
      _free: (p: number) => void pasos.push(`libera ${p}`),
      _ps2_traductor: () => 0,
      _ps2_aprende: (p: number, n: number) => void pasos.push(`aprende ${[...m.HEAPU8.slice(p, p + n)].join()}`),
      _ps2_aprendido: (cual: number) => (cual === 0 ? 8 : sacado ? 14 : 12),
      ccall: (nombre: string, _r: string, _t: string[], [tipo]: number[]) => {
        pasos.push(`${nombre} ${tipo}`)
        m.HEAPU8.set([1, 2, 3], 8)
        return 0
      },
      _ps2_estado_resultado: () => 0,
    }
    const lienzo = { addEventListener: () => undefined, removeEventListener: () => undefined, getContext: () => null }
    const Clase = NucleoPlay as unknown as new (m: unknown, lienzo: unknown, hilos: 1 | 2) => NucleoPlay & { traductor: boolean }
    const n = new Clase(m, lienzo, 1)
    // Con el traductor de Play!, no hay nada que aprender
    n.traductor = false
    n.ponerAprendido(new Uint8Array([7]))
    expect(n.leerAprendido()).toBeNull()
    expect(pasos).toEqual([])
    n.traductor = true
    n.ponerAprendido(new Uint8Array([9, 8]))
    expect(pasos).toEqual(['aprende 9,8', 'libera 32'])
    // Solo la cabecera: nada que guardar
    expect(n.leerAprendido()).toBeNull()
    sacado = true
    const datos = n.leerAprendido()!
    expect(pasos.at(-1)).toBe('ps2_estado_pedir 4')
    expect(datos).toHaveLength(14)
    expect([...datos.slice(0, 3)]).toEqual([1, 2, 3])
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
    const Clase = NucleoPlay as unknown as new (m: unknown, lienzo: unknown, hilos: 1 | 2) => NucleoPlay
    vi.stubGlobal('FileReaderSync', class {})
    expect(() => new Clase(m, lienzo, 1).cargarDisco([], 'juego.iso')).toThrow(/tarjetas de memoria/)
    vi.unstubAllGlobals()
  })
})

describe('PlayStation 2: copiar lo dibujado (v0.60.0, freno de la v0.60.1)', () => {
  it('se apaga solo si por la copia el juego no llega a su velocidad 6 s seguidos; la carga y los picos no cuentan', () => {
    let reloj = 0
    vi.spyOn(performance, 'now').mockImplementation(() => reloj)
    let us = 0
    const ajustes: [number, number][] = []
    const m = {
      HEAPU8: new Uint8Array(16),
      _malloc: () => 8,
      _ps2_ajuste: (c: number, v: number) => ajustes.push([c, v]),
      _ps2_fotograma: () => 0,
      _ps2_presentadas: () => 1,
      _ps2_disco_kb: () => 0,
      _ps2_bloques: () => 0,
      _ps2_ciclos: () => 0,
      _ps2_dibujado: (cual: number) => [3, 7, us, 2, 1, 0x13000402][cual],
      _ps2_us_bloques: () => 0,
      _ps2_ejecutados: () => 0,
      _ps2_ms_vu1: () => 0,
      _ps2_ms_gs: () => 0,
      _ps2_dibujos: () => 0,
    }
    const lienzo = { addEventListener: () => undefined, getContext: () => null }
    const Clase = NucleoPlay as unknown as new (m: unknown, lienzo: unknown, hilos: 1 | 2) => NucleoPlay
    const n = new Clase(m, lienzo, 1)
    ;(n as unknown as { dibujadoActivo: boolean; hz: number }).dibujadoActivo = true
    ;(n as unknown as { hz: number }).hz = 50
    // Cada fotograma: lo que tarda en total y lo que se va en la copia (a 50 Hz da 20 ms; el 95 %, 19)
    const imagenes = (cuantas: number, msTotal: number, msCopia: number) => {
      for (let i = 0; i < cuantas; i++) {
        m._ps2_fotograma = () => {
          reloj += msTotal
          us += msCopia * 1000
          return 0
        }
        n.fotograma()
      }
    }
    // La carga (los primeros 10 s), muy lenta y con mucha copia: no cuenta
    imagenes(500, 40, 10)
    expect(ajustes).toEqual([])
    // Llega a su velocidad aunque la copia cueste 6 ms: sigue
    imagenes(600, 18, 6)
    // No llega, pero sin la copia tampoco (procesador cargado): sigue
    imagenes(600, 30, 3)
    // No llega por la copia, 4 s, y vuelve a llegar: sigue
    imagenes(240, 24, 8)
    imagenes(120, 16, 2)
    expect(ajustes).toEqual([])
    // No llega por la copia 6 s seguidos: se apaga, y el registro lo dice con los formatos vistos
    imagenes(360, 24, 8)
    expect(ajustes).toEqual([[4, 0]])
    expect(n.medida()).toMatchObject({ lecturas: 7, dibujadoApagado: 1, dibMismoFormato: 2, dibOtroFormato: 1, dibTextura: 1904, dibFramebuffer: 2 })
    vi.restoreAllMocks()
  })
})

describe('PlayStation 2 con dos hilos: tarjetas y estados (v0.60.0)', () => {
  it('antes de leer la tarjeta espera a que el procesador acabe su fotograma; un estado sin terminar a tiempo para el juego', () => {
    const llamadas: string[] = []
    let estado = 0
    const m = {
      HEAPU8: new Uint8Array(16),
      _malloc: () => 8,
      FS: { readdir: () => ['.', '..'], analyzePath: () => ({ exists: false }) },
      UTF8ToString: () => '/vfs',
      _ps2_carpeta_tarjetas: () => 1,
      puchiDiscos: () => undefined,
      ccall: () => 0,
      _ps2_esperar_arranque: () => 1,
      _ps2_hz: () => 60,
      _ps2_frecuencia: () => 48_000,
      _ps2_esperar_quieto: (ms: number) => (llamadas.push(`quieto ${ms}`), 1),
      _ps2_estado_pedir: () => 0,
      _ps2_esperar_estado: () => estado,
      _ps2_error: () => 0,
    }
    const lienzo = { addEventListener: () => undefined, getContext: () => null }
    const Clase = NucleoPlay as unknown as new (m: unknown, lienzo: unknown, hilos: 1 | 2) => NucleoPlay
    vi.stubGlobal('FileReaderSync', class {})
    const n = new Clase(m, lienzo, 2)
    n.cargarDisco([], 'juego.iso')
    expect(n.leerPartida()).toBeNull()
    expect(llamadas).toEqual(['quieto 500'])
    // Sin acabar a tiempo (3), no se sigue con el estado a medias
    estado = 3
    expect(() => n.guardarEstado()).toThrow(/a tiempo/)
    vi.unstubAllGlobals()
  })

  it('un estado se copia de una vez y se comprime a ratos; otro que llega en medio no lo estropea (v0.165.0)', () => {
    const HEAPU8 = new Uint8Array(3 << 20)
    const pasos: string[] = []
    let faltan = 0
    let total = 0
    const llenar = (tam: number, valor: number) => {
      total = tam
      HEAPU8.fill(valor, 1 << 20, 3 << 20)
    }
    const m = {
      HEAPU8,
      _malloc: () => 8,
      _ps2_error: () => 0,
      _ps2_estado_resultado: () => 0,
      ccall: (nombre: string, _r: string, _t: string[], [a, b]: [number, number]) => {
        if (nombre === 'ps2_estado_pedir') {
          pasos.push(`pedir ${a}`)
          if (a === 5) faltan = 3
          if (a === 1) llenar(10, 1)
          return 0
        }
        if (a === 0) return total
        if (a === 1) return b < 2 ? (b + 1) << 20 : 0
        if (a === 5) {
          // Sin prisa, un rato cada vez; si otro estado espera, entero
          faltan = b > 1000 ? 0 : faltan - 1
          if (faltan > 0) return 0
          llenar((1 << 20) + 5, 7)
          return 1
        }
        if (a === 2) total = 0
        return 0
      },
    }
    const Clase = NucleoPlay as unknown as new (m: unknown, lienzo: unknown, hilos: 1 | 2) => NucleoPlay
    const n = new Clase(m, { addEventListener: () => undefined, getContext: () => null }, 1)
    expect(n.copiarEstado()).toBe(true)
    expect([n.seguirEstado(3), n.seguirEstado(3)]).toEqual([undefined, undefined])
    const uno = n.seguirEstado(3)
    expect([uno?.length, uno?.[0], uno?.[(1 << 20) + 4]]).toEqual([(1 << 20) + 5, 7, 7])
    // Otro estado de una vez con la copia a medias: los dos salen enteros
    expect(n.copiarEstado()).toBe(true)
    expect(n.seguirEstado(3)).toBeUndefined()
    expect(n.guardarEstado()).toEqual(new Uint8Array(10).fill(1))
    expect(n.seguirEstado(3)?.length).toBe((1 << 20) + 5)
    expect(pasos).toEqual(['pedir 5', 'pedir 5', 'pedir 1'])
  })

  it('el ahorro por el calor no sirve en un juego que espera a la pantalla (v0.165.0)', () => {
    const Clase = NucleoPlay as unknown as new (m: unknown, lienzo: unknown, hilos: 1 | 2) => NucleoPlay
    const n = new Clase({ HEAPU8: new Uint8Array(8), _malloc: () => 8, _ps2_error: () => 0, _ps2_ajuste: () => undefined }, { addEventListener: () => undefined, getContext: () => null }, 1)
    expect(n.ahorroSirve()).toBeUndefined()
    const paso = new PasoImagenes()
    Object.assign(n, { pasoAuto: paso })
    for (let i = 0; i < 5; i++) paso.tanda({ imagenes: 100, repetidas: 0, carga: 0.7 })
    expect(n.ahorroSirve()).toBe(false)
    paso.adaptable = true
    expect(n.ahorroSirve()).toBe(true)
    paso.adaptable = false
    for (let i = 0; i < 5; i++) paso.tanda({ imagenes: 200, repetidas: 100, carga: 0.7 })
    expect(n.ahorroSirve()).toBe(true)
  })

  it('los sombreadores del juego se guardan y se piden al abrirlo la vez siguiente (v0.147.0)', async () => {
    const uno = (n: number) => [n, 0, 0, 0, 0, 0, 0, 1]
    const de = (...n: number[]) => new Uint8Array(n.flatMap(uno))
    // Primero los de esta sesión y detrás los de antes que no han salido, sin repetir y con un tope
    expect([...juntarSombreadores(de(3, 4), de(1, 3), 7)]).toEqual([7, 0, 0, 0, 0, 0, 0, 0, ...de(3, 4, 1)])
    expect(juntarSombreadores(new Uint8Array(8 * 400).map((_, i) => (i % 8 < 2 ? (i >> 3) >> (8 * (i % 8)) : 0)), de(1), 7).length).toBe(8 + 256 * 8)

    const HEAPU8 = new Uint8Array(4096)
    HEAPU8.set(de(3, 4), 1000)
    const pedidos: number[][] = []
    let faltan = 2
    const m = {
      HEAPU8,
      _malloc: () => 2000,
      _free: () => undefined,
      _ps2_sombreadores_usados: (cual: number) => [1000, 2, 7, 2, 1, 0][cual],
      _ps2_sombreadores: (p: number, n: number) => {
        if (n) pedidos.push([...HEAPU8.slice(p, p + n * 8)])
        return faltan > 0 ? faltan-- : 0
      },
    }
    const nucleo = Object.assign(Object.create(NucleoPlay.prototype), { m, sombPrevios: new Uint8Array(0) }) as NucleoPlay
    // La primera vez no hay nada que pedir
    await nucleo.prepararSombreadores()
    expect(pedidos).toEqual([])
    // Una lista de otra versión de los sombreadores no vale
    nucleo.escribirSombreadores([{ nombre: 'ps2-sombreadores', datos: juntarSombreadores(de(1), de(), 6) }])
    await nucleo.prepararSombreadores()
    expect(pedidos).toEqual([])
    nucleo.escribirSombreadores([{ nombre: 'ps2-sombreadores', datos: juntarSombreadores(de(1, 3), de(), 7) }])
    await nucleo.prepararSombreadores()
    expect(pedidos).toEqual([[...de(1, 3)]])
    expect(faltan).toBe(0)
    expect([...nucleo.leerSombreadores()[0].datos.slice(8)]).toEqual([...de(3, 4, 1)])
  })
})
