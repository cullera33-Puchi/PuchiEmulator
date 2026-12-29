import { unzipSync, zlibSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { abrirLectorGc, conDibujoAparteGc, dibujoAparteGc, ErrorDiscoGc, extraerCodigo, hilosGc, listaDeFicheros, MAGIA_GC, MAGIA_WII, nombreDeCabecera, reconocerDiscoGc, tamDol } from './discoGc'
import { agruparDiscos, nombreDeDiscoGc, seLeeEntero } from './discos'

const fichero = (nombre: string, datos: Uint8Array) => new File([datos as BlobPart], nombre)
const ascii = (t: string) => new TextEncoder().encode(t)

/**
 * Un disco de GameCube de mentira, de 64 KB: cabecera con el código y el nombre, un main.dol con una
 * sección de código y la lista de ficheros (una carpeta con un .rel, un .bnr y un .sel).
 */
function discoGc(id = 'GFZE01', nombre: Uint8Array = ascii('F-ZERO GX')): { disco: Uint8Array; dol: Uint8Array; rel: Uint8Array; sel: Uint8Array } {
  const disco = new Uint8Array(0x10000)
  const dv = new DataView(disco.buffer)
  disco.set(ascii(id), 0)
  dv.setUint32(0x1c, MAGIA_GC)
  disco.set(nombre, 0x20)
  // main.dol en 0x2000: la sección 0 de código en 0x100, de 0x40 bytes
  const dol = new Uint8Array(0x140)
  const dd = new DataView(dol.buffer)
  dd.setUint32(0, 0x100)
  dd.setUint32(0x90, 0x40)
  for (let i = 0x100; i < 0x140; i++) dol[i] = i & 0xff
  disco.set(dol, 0x2000)
  dv.setUint32(0x420, 0x2000)
  // La lista de ficheros en 0x3000: raíz, carpeta «mod» (hasta la entrada 3), «mod/a.rel», «opening.bnr» y «x.sel»
  const nombres = ['mod', 'a.rel', 'opening.bnr', 'x.sel']
  const posNombres: number[] = []
  let cadenas = ''
  for (const n of nombres) {
    posNombres.push(cadenas.length)
    cadenas += n + '\0'
  }
  const rel = ascii('REL de prueba, con su código').slice()
  const bnr = new Uint8Array(0x60).fill(7)
  const sel = ascii('SEL').slice()
  const entradas: [number, number, number][] = [
    [0x01000000, 0, 5],
    [0x01000000 | posNombres[0], 0, 3],
    [posNombres[1], 0x5000, rel.length],
    [posNombres[2], 0x6000, bnr.length],
    [posNombres[3], 0x7000, sel.length],
  ]
  const fst = new Uint8Array(entradas.length * 12 + cadenas.length)
  const fv = new DataView(fst.buffer)
  entradas.forEach(([a, b, c], i) => {
    fv.setUint32(i * 12, a)
    fv.setUint32(i * 12 + 4, b)
    fv.setUint32(i * 12 + 8, c)
  })
  fst.set(ascii(cadenas), entradas.length * 12)
  disco.set(fst, 0x3000)
  dv.setUint32(0x424, 0x3000)
  dv.setUint32(0x428, fst.length)
  disco.set(rel, 0x5000)
  disco.set(bnr, 0x6000)
  disco.set(sel, 0x7000)
  return { disco, dol, rel, sel }
}

/** El mismo disco en CISO, con bloques de 4 KB; los que son todo ceros no se guardan */
function enCiso(disco: Uint8Array): Uint8Array {
  const bloque = 0x1000
  const n = disco.length / bloque
  const cab = new Uint8Array(0x8000)
  cab.set(ascii('CISO'), 0)
  new DataView(cab.buffer).setUint32(4, bloque, true)
  const guardados: Uint8Array[] = []
  for (let i = 0; i < n; i++) {
    const b = disco.subarray(i * bloque, (i + 1) * bloque)
    if (b.some((x) => x !== 0)) {
      cab[8 + i] = 1
      guardados.push(b)
    }
  }
  const salida = new Uint8Array(0x8000 + guardados.length * bloque)
  salida.set(cab, 0)
  guardados.forEach((b, i) => salida.set(b, 0x8000 + i * bloque))
  return salida
}

/** El mismo disco en GCZ, con bloques de 16 KB; el segundo, sin comprimir (el bit de arriba de su posición) */
function enGcz(disco: Uint8Array, subtipo = 0): Uint8Array {
  const tam = 0x4000
  const n = disco.length / tam
  const bloques: Uint8Array[] = []
  const posiciones: bigint[] = []
  let pos = 0
  for (let i = 0; i < n; i++) {
    const crudo = disco.subarray(i * tam, (i + 1) * tam)
    const b = i === 1 ? crudo : zlibSync(crudo)
    posiciones.push(BigInt(pos) | (i === 1 ? 1n << 63n : 0n))
    bloques.push(b)
    pos += b.length
  }
  const salida = new Uint8Array(32 + n * 12 + pos)
  const dv = new DataView(salida.buffer)
  dv.setUint32(0, 0xb10bc001, true)
  dv.setUint32(4, subtipo, true)
  dv.setBigUint64(8, BigInt(pos), true)
  dv.setBigUint64(16, BigInt(disco.length), true)
  dv.setUint32(24, tam, true)
  dv.setUint32(28, n, true)
  posiciones.forEach((p, i) => dv.setBigUint64(32 + i * 8, p, true))
  let k = 32 + n * 12
  for (const b of bloques) {
    salida.set(b, k)
    k += b.length
  }
  return salida
}

/** Solo la cabecera de un RVZ o un WIA: la magia, el tipo de disco en 0x48 y la cabecera del disco en 0x58 */
function enRvz(disco: Uint8Array, magia: 'RVZ' | 'WIA', tipo: number): Uint8Array {
  const salida = new Uint8Array(0x200)
  salida.set(ascii(magia), 0)
  salida[3] = 1
  new DataView(salida.buffer).setUint32(0x48, tipo)
  salida.set(disco.subarray(0, 0x80), 0x58)
  return salida
}

function discoWii(): Uint8Array {
  const d = new Uint8Array(0x1000)
  d.set(ascii('RSPE01'), 0)
  new DataView(d.buffer).setUint32(0x18, MAGIA_WII)
  d.set(ascii('WII SPORTS'), 0x20)
  return d
}

describe('discos de GameCube: reconocerlos por la cabecera', () => {
  it('ISO y GCM, con el código y el nombre del juego', async () => {
    const { disco } = discoGc()
    expect(await reconocerDiscoGc(fichero('juego.iso', disco))).toEqual({ formato: 'iso', consola: 'gc', id: 'GFZE01', nombre: 'F-ZERO GX', numero: 1 })
  })

  it('CISO, GCZ, RVZ y WIA', async () => {
    const { disco } = discoGc()
    expect(await reconocerDiscoGc(fichero('j.ciso', enCiso(disco)))).toMatchObject({ formato: 'ciso', consola: 'gc', id: 'GFZE01' })
    expect(await reconocerDiscoGc(fichero('j.gcz', enGcz(disco)))).toMatchObject({ formato: 'gcz', consola: 'gc', id: 'GFZE01', nombre: 'F-ZERO GX', numero: 1 })
    expect(await reconocerDiscoGc(fichero('j.rvz', enRvz(disco, 'RVZ', 1)))).toMatchObject({ formato: 'rvz', consola: 'gc', id: 'GFZE01' })
    expect(await reconocerDiscoGc(fichero('j.wia', enRvz(disco, 'WIA', 1)))).toMatchObject({ formato: 'wia', consola: 'gc' })
  })

  it('los de Wii se reconocen como de Wii, en cualquier formato', async () => {
    const wii = discoWii()
    expect((await reconocerDiscoGc(fichero('w.iso', wii)))?.consola).toBe('wii')
    expect((await reconocerDiscoGc(fichero('w.rvz', enRvz(wii, 'RVZ', 2))))?.consola).toBe('wii')
    const gcz = enGcz(discoGc().disco, 1)
    expect((await reconocerDiscoGc(fichero('w.gcz', gcz)))?.consola).toBe('wii')
  })

  it('lo que no es un disco de GameCube no se reconoce', async () => {
    expect(await reconocerDiscoGc(fichero('x.iso', new Uint8Array(0x8000)))).toBeNull()
    expect(await reconocerDiscoGc(fichero('x.iso', new Uint8Array(10)))).toBeNull()
    // Un RVZ con un tipo de disco raro
    expect(await reconocerDiscoGc(fichero('x.rvz', enRvz(discoGc().disco, 'RVZ', 7)))).toBeNull()
  })

  it('el nombre, en Shift-JIS en los japoneses y en Windows-1252 en el resto', () => {
    const cab = new Uint8Array(0x100)
    cab.set(ascii('GFZJ01'), 0)
    cab.set([0x83, 0x5b, 0x83, 0x8d], 0x20)
    expect(nombreDeCabecera(cab)).toBe('ゼロ')
    cab[3] = 0x50 // P, Europa
    cab.set([0x50, 0x6f, 0x6b, 0xe9, 0x6d, 0x6f, 0x6e, 0], 0x20)
    expect(nombreDeCabecera(cab)).toBe('Pokémon')
  })
})

describe('el código del juego (para mandarlo por el chat)', () => {
  it('tamaño del main.dol por su cabecera', () => {
    expect(tamDol(discoGc().dol)).toBe(0x140)
  })

  it('la lista de ficheros, con las carpetas en la ruta', async () => {
    const { disco } = discoGc()
    const d = await listaDeFicheros(await abrirLectorGc(fichero('j.iso', disco)))
    expect(d.id).toBe('GFZE01')
    expect(d.dol).toEqual({ ruta: 'main.dol', pos: 0x2000, tam: 0x140 })
    expect(d.ficheros.map((f) => f.ruta)).toEqual(['mod/a.rel', 'opening.bnr', 'x.sel'])
  })

  it('un .zip con el main.dol, los .rel y .sel con su ruta y la lista de ficheros; igual desde ISO, CISO y GCZ', async () => {
    const { disco, dol, rel, sel } = discoGc()
    for (const f of [fichero('j.iso', disco), fichero('j.ciso', enCiso(disco)), fichero('j.gcz', enGcz(disco))]) {
      const c = await extraerCodigo(f)
      expect(c.nombre).toBe('codigo-gc-GFZE01.zip')
      expect(c.modulos).toBe(1)
      const zip = unzipSync(c.datos)
      expect(Object.keys(zip).sort()).toEqual(['ficheros.txt', 'main.dol', 'mod/a.rel', 'x.sel'])
      expect(zip['main.dol']).toEqual(dol)
      expect(zip['mod/a.rel']).toEqual(rel)
      expect(zip['x.sel']).toEqual(sel)
      expect(new TextDecoder().decode(zip['ficheros.txt'])).toBe('GFZE01\tF-ZERO GX\nmod/a.rel\t' + rel.length + '\nopening.bnr\t96\nx.sel\t3\n')
    }
  })

  it('en RVZ y WIA explica que hace falta pasarlo a ISO', async () => {
    const { disco } = discoGc()
    await expect(extraerCodigo(fichero('j.rvz', enRvz(disco, 'RVZ', 1)))).rejects.toThrow(ErrorDiscoGc)
    await expect(extraerCodigo(fichero('j.wia', enRvz(disco, 'WIA', 1)))).rejects.toThrow(/WIA: sacar el código solo funciona con ISO, GCM, CISO o GCZ/)
  })

  it('un disco sin lista de ficheros (un programa casero): solo el main.dol', async () => {
    const { disco, dol } = discoGc()
    const sinFst = disco.slice()
    new DataView(sinFst.buffer).setUint32(0x428, 0)
    const c = await extraerCodigo(fichero('j.iso', sinFst))
    expect(c.modulos).toBe(0)
    const zip = unzipSync(c.datos)
    expect(Object.keys(zip).sort()).toEqual(['ficheros.txt', 'main.dol'])
    expect(zip['main.dol']).toEqual(dol)
  })

  it('un disco que no es de GameCube lo dice', async () => {
    await expect(extraerCodigo(fichero('x.iso', new Uint8Array(0x1000)))).rejects.toThrow('No parece un disco de GameCube')
  })
})

describe('añadir discos de GameCube a la biblioteca', () => {
  it('cada formato con su extensión, el nombre del fichero y el de la cabecera para buscarlo', async () => {
    const { disco } = discoGc()
    const r = await agruparDiscos([fichero('F-Zero GX (USA).iso', disco), fichero('Otro.gcm', disco), fichero('Comprimido.ciso', enCiso(disco)), fichero('Dolphin.rvz', enRvz(disco, 'RVZ', 1)), fichero('Dolphin.gcz', enGcz(disco))])
    expect(r.resto).toEqual([])
    expect(r.rechazados).toEqual([])
    expect(r.discos.map((g) => [g.sistema, g.nombre, g.principal, g.nombres])).toEqual([
      ['gc', 'F-Zero GX (USA)', 'disco.iso', ['disco.iso']],
      ['gc', 'Otro', 'disco.gcm', ['disco.gcm']],
      ['gc', 'Comprimido', 'disco.ciso', ['disco.ciso']],
      ['gc', 'Dolphin', 'disco.rvz', ['disco.rvz']],
      ['gc', 'Dolphin', 'disco.gcz', ['disco.gcz']],
    ])
    expect(r.discos[0]).toMatchObject({ titulo: 'F-ZERO GX', serie: 'GFZE01', dudosos: [] })
  })

  it('los de Wii no se añaden y se dice por qué', async () => {
    const r = await agruparDiscos([fichero('Wii Sports.iso', discoWii()), fichero('Wii Sports.rvz', enRvz(discoWii(), 'RVZ', 2))])
    expect(r.discos).toEqual([])
    expect(r.rechazados.map((x) => x.nombre)).toEqual(['Wii Sports.iso', 'Wii Sports.rvz'])
    expect(r.rechazados[0].motivo).toMatch(/Wii/)
  })

  it('un .rvz que no es un disco queda fuera; una ISO que no es de GameCube sigue siendo de PlayStation 2', async () => {
    const r = await agruparDiscos([fichero('raro.rvz', new Uint8Array(0x200)), fichero('otra.iso', new Uint8Array(40_000))])
    expect(r.resto.map((f) => f.name)).toEqual(['raro.rvz'])
    expect(r.discos.map((g) => g.sistema)).toEqual(['ps2'])
  })

  describe('juegos de dos discos (v0.175.0)', () => {
    const numero = (n: number) => {
      const d = discoGc().disco.slice()
      d[6] = n - 1
      return d
    }
    const resumen = (r: Awaited<ReturnType<typeof agruparDiscos>>) => r.discos.map((g) => [g.nombre, g.principal, g.nombres, g.numeros])

    it('van juntos por el código y el número de la cabecera, se llamen como se llamen y en cualquier formato', async () => {
      const juntos = ['discos.m3u', ['disco1.iso', 'disco2.iso'], [1, 2]]
      expect(resumen(await agruparDiscos([fichero('Aventura (Disc 2).iso', numero(2)), fichero('Aventura (Disc 1).iso', numero(1))]))).toEqual([['Aventura', ...juntos]])
      expect(resumen(await agruparDiscos([fichero('segundo.iso', numero(2)), fichero('Aventura (Europe).iso', numero(1))]))).toEqual([['Aventura (Europe)', ...juntos]])
      const r = await agruparDiscos([fichero('a.rvz', enRvz(numero(1), 'RVZ', 1)), fichero('b.gcz', enGcz(numero(2))), fichero('c.ciso', enCiso(numero(2)))])
      // Dos veces el segundo: uno queda aparte
      expect(r.discos.map((g) => [g.nombres, g.numeros])).toEqual(expect.arrayContaining([[['disco1.rvz', 'disco2.gcz'], [1, 2]], [['disco.ciso'], [2]]]))
      expect(r.discos.find((g) => g.discos === 2)!.textos).toEqual([{ nombre: 'discos.m3u', contenido: 'disco1.rvz\ndisco2.gcz\n' }])
    })

    it('si la cabecera no los distingue, por el número del nombre', async () => {
      const r = await agruparDiscos([fichero('Aventura (Disc 1).iso', numero(1)), fichero('Aventura (Disc 2).iso', numero(1))])
      expect(resumen(r)).toEqual([['Aventura', 'discos.m3u', ['disco1.iso', 'disco2.iso'], [1, 2]]])
    })

    it('un disco solo sigue igual, y si es el segundo se sabe que falta el primero', async () => {
      const [uno] = (await agruparDiscos([fichero('Demo Disc 5.iso', numero(1))])).discos
      expect(uno).toMatchObject({ nombre: 'Demo Disc 5', principal: 'disco.iso', numeros: [], base: null })
      const [dos] = (await agruparDiscos([fichero('Juego.iso', numero(2))])).discos
      expect(dos).toMatchObject({ principal: 'disco.iso', numeros: [2], base: 'gc:GFZE01' })
    })
  })

  it('el nombre de la cabecera si el del fichero no dice nada del juego', () => {
    const d = { titulo: 'F-ZERO GX', serie: 'GFZE01' }
    expect(nombreDeDiscoGc({ ...d, nombreFichero: 'GFZE01.iso' })).toBe('F-ZERO GX')
    expect(nombreDeDiscoGc({ ...d, nombreFichero: 'game.iso' })).toBe('F-ZERO GX')
    expect(nombreDeDiscoGc({ ...d, nombreFichero: 'disco 1.rvz' })).toBe('F-ZERO GX')
    expect(nombreDeDiscoGc({ ...d, nombreFichero: 'F-Zero GX (Europe).rvz' })).toBe('F-Zero GX (Europe)')
    expect(nombreDeDiscoGc({ nombreFichero: 'game.iso' })).toBe('game')
  })

  it('no se leen enteros al elegirlos', () => {
    for (const n of ['j.iso', 'j.gcm', 'j.ciso', 'j.rvz', 'j.wia', 'j.gcz']) expect(seLeeEntero(n, 1024)).toBe(false)
  })
})

describe('los hilos de Dolphin en cada juego (v0.95.1)', () => {
  it('F-Zero GX, con el dibujo en otro hilo mientras no se quite; los demás de un hilo, solo si se activa', () => {
    // Sin esperar al dibujo (v0.95.2), solo en los comprobados
    expect(hilosGc('GFZE01', {})).toBe('libre')
    expect(hilosGc('gfzp01', {})).toBe('libre')
    expect(hilosGc('GFZE01', { dibujoAparteGc: true })).toBe('libre')
    expect(hilosGc('GFZE01', { dibujoAparteGc: false })).toBe('no')
    // «Dos hilos» (en pruebas) no los cambia: sin ese orden fallan
    expect(hilosGc('GFZE01', { dibujoAparteGc: false, dosHilosGc: true })).toBe('no')
    expect(hilosGc('GM2E8P', { dosHilosGc: true })).toBe('no')
    expect(hilosGc('GM2E8P', { dibujoAparteGc: true })).toBe('orden')
    expect(dibujoAparteGc('GM2E8P', undefined)).toBe(false)
  })
  it('el resto, con «Dos hilos» o con uno', () => {
    expect(hilosGc('GZ2E01', {})).toBe('no')
    // Los de dos hilos comprobados (v0.123.0): en orden, esperando al dibujo; su ajuste es el otro
    expect(hilosGc('GFTP01', {})).toBe('orden')
    expect(hilosGc('GOME01', { dosHilosGc: true })).toBe('orden')
    expect(hilosGc('GOME01', { dibujoAparteGc: false, dosHilosGc: true })).toBe('no')
    expect(hilosGc('GGEE41', {})).toBe('orden')
    expect(hilosGc('GKYE01', {})).toBe('orden')
    expect([conDibujoAparteGc('GFTP01'), conDibujoAparteGc('GZ2E01'), conDibujoAparteGc(undefined)]).toEqual([true, false, false])
    expect(hilosGc('GZ2E01', { dosHilosGc: true })).toBe('si')
    expect(hilosGc('GZ2E01', { dibujoAparteGc: true })).toBe('no')
    expect(hilosGc(undefined, {})).toBe('no')
  })
})
