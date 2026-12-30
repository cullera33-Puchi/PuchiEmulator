import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { Crc32 } from './crc32'
import { aplicarOrdenes, capasDeFichero, descomprimirCri, FicheroConCapa, finalDeCapas, leerTraduccion, MENSAJE_NO_ES, rehacerTraduccion } from './traduccionVita'

const b = (t: string) => new TextEncoder().encode(t)
const t = (d: Uint8Array) => new TextDecoder().decode(d)
const crc = (d: Uint8Array) => new Crc32().actualizar(d).resumen()

/** Un CRILAYLA sin repeticiones: cada byte va con su marca a 0, de atrás adelante */
function comprimir(d: Uint8Array, repite?: { desde: number; largo: number; atras: number }): Uint8Array {
  const bits: number[] = []
  const pon = (v: number, n: number) => { for (let i = n - 1; i >= 0; i--) bits.push((v >> i) & 1) }
  for (let o = d.length - 1; o >= 256; ) {
    if (repite && o === repite.desde) {
      pon(1, 1)
      pon(repite.atras - 3, 13)
      let n = repite.largo - 3
      let i = 0
      for (; i < 3; i++) {
        const max = (1 << [2, 3, 5][i]) - 1
        pon(Math.min(n, max), [2, 3, 5][i])
        n -= Math.min(n, max)
        if (n === 0 && i < 3) break
      }
      o -= repite.largo
      continue
    }
    pon(0, 1)
    pon(d[o--], 8)
  }
  while (bits.length % 8) bits.push(0)
  const c = new Uint8Array(bits.length / 8)
  for (let i = 0; i < c.length; i++) c[c.length - 1 - i] = bits.slice(i * 8, i * 8 + 8).reduce((v, x) => v * 2 + x, 0)
  const s = new Uint8Array(16 + c.length + 256)
  s.set(b('CRILAYLA'))
  new DataView(s.buffer).setUint32(8, d.length - 256, true)
  new DataView(s.buffer).setUint32(12, c.length, true)
  s.set(c, 16)
  s.set(d.subarray(0, 256), 16 + c.length)
  return s
}

const bola = (n: number) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + (i >> 3)) & 255)

function fichero(cabecera: unknown, ordenes: Uint8Array, version = 1): Blob {
  const j = b(JSON.stringify(cabecera))
  const d = new Uint8Array(16 + j.length + ordenes.length)
  d.set(b('PUCHTRAD'))
  new DataView(d.buffer).setUint32(8, version, true)
  new DataView(d.buffer).setUint32(12, j.length, true)
  d.set(j, 16)
  d.set(ordenes, 16 + j.length)
  return new Blob([new Uint8Array(gzipSync(d))])
}

describe('traducción de PS Vita', () => {
  it('un fichero mal hecho o que no cambia nada se dice con sus palabras (v0.195.0)', async () => {
    const base = { serie: 'PCSB00245', nombre: 'Prueba' }
    for (const ficheros of [[], [null], [{ ruta: 'a', antes: 1, tam: 1 }], [{ ruta: 'a', antes: 1, tam: 1, piezas: [3] }], [{ ruta: 'a', antes: '1', tam: 1, piezas: [] }]])
      await expect(leerTraduccion(fichero({ ...base, ficheros }, new Uint8Array()))).rejects.toThrow(MENSAJE_NO_ES)
  })

  it('descomprime CRILAYLA, también con una repetición', () => {
    const d = bola(700)
    expect(descomprimirCri(comprimir(d))).toEqual(d)
    // 9 bytes iguales a los que hay 40 más adelante
    const r = bola(700)
    r.copyWithin(500 - 8, 540 - 8, 541)
    expect(descomprimirCri(comprimir(r, { desde: 500, largo: 9, atras: 40 }))).toEqual(r)
    expect(() => descomprimirCri(b('esto no es nada de nada de nada'))).toThrow()
  })

  it('aplica las órdenes: literales y copias hacia delante y hacia atrás', () => {
    // «Hola » + copia «mundo» (de 6), « y » + copia «Hello» (de 0: atrás 11)
    const o = Uint8Array.from([5, ...b('Hola '), 5, 12, 3, ...b(' y '), 5, 21])
    expect(t(aplicarOrdenes(b('Hello mundo'), o, 18))).toBe('Hola mundo y Hello')
    expect(() => aplicarOrdenes(b('corto'), Uint8Array.from([0, 9, 0]), 9)).toThrow('otra versión')
  })

  it('rehace los ficheros de una copia y se leen encima del original', async () => {
    const original = bola(3000)
    const uno = b('Good morning'.padEnd(40, '.'))
    const comprimido = comprimir(bola(600))
    original.set(uno, 100)
    original.set(comprimido, 1000)
    const juego = new Uint8Array(3010).fill(7)
    juego.set(original, 10)
    const nuevoUno = b('Buenos dias')
    const nuevoDos = bola(600).slice()
    nuevoDos.set(b('hola'), 300)
    const oUno = Uint8Array.from([nuevoUno.length, ...nuevoUno])
    // 300 de copia, «hola», y el resto
    const oDos = Uint8Array.from([0, 172, 2, 0, 4, ...b('hola'), 168, 2, 8])
    const cab = {
      serie: 'PCSE00120', idioma: 'es', nombre: 'Español',
      ficheros: [{ ruta: 'data/data.cpk', antes: 3000, tam: 4096 + 2048 + 11, piezas: [
        [500, 500, 4, 0, 4, crc(b('HOLA')), 5],
        [4096, 1000, comprimido.length, 600, 600, crc(nuevoDos), oDos.length],
        [6144, 100, 40, 0, 11, crc(nuevoUno), oUno.length],
      ] }],
    }
    const f = fichero(cab, Uint8Array.from([4, ...b('HOLA'), ...oDos, ...oUno]))
    const trad = await leerTraduccion(f)
    const escrito: Uint8Array[] = []
    const paquete = new Blob([juego])
    const entradas = [{ ruta: 'data/data.cpk', desde: 10, tam: 3000 }]
    const capas = await rehacerTraduccion(trad, paquete, entradas, 'PCSE00120', (d) => escrito.push(d.slice()))
    // Lo de detrás del final queda en un solo trozo, con su relleno
    expect(capas).toEqual([{ ruta: 'data/data.cpk', antes: 3000, tam: 6155, trozos: [[500, 0, 4], [4096, 4, 2059]] }])
    const guardado = new Blob([...escrito, finalDeCapas(capas)] as BlobPart[])
    expect(await capasDeFichero(guardado)).toEqual(capas)
    const x = new FicheroConCapa(paquete.slice(10, 3010), guardado, capas[0])
    expect(x.size).toBe(6155)
    const leer = async (a: number, z: number) => new Uint8Array(await x.slice(a, z).arrayBuffer())
    expect(t(await leer(500, 504))).toBe('HOLA')
    expect(await leer(100, 140)).toEqual(uno)
    expect(await leer(490, 510)).toEqual(Uint8Array.from([...original.subarray(490, 500), ...b('HOLA'), ...original.subarray(504, 510)]))
    expect(await leer(2990, 3010)).toEqual(Uint8Array.from([...original.subarray(2990), ...new Uint8Array(10)]))
    expect(await leer(4096, 4696)).toEqual(nuevoDos)
    expect(t(await leer(6144, 7000))).toBe('Buenos dias')
  })

  it('no vale para otro juego ni para otra copia, y un fichero cualquiera se rechaza', async () => {
    const cab = { serie: 'PCSE00120', idioma: 'es', nombre: 'Español', ficheros: [{ ruta: 'eboot.bin', antes: 4, tam: 4, piezas: [[0, 0, 4, 0, 4, crc(b('hola')), 3]] }] }
    const trad = await leerTraduccion(fichero(cab, Uint8Array.from([0, 4, 0])))
    const con = (d: string, serie = 'PCSE00120') => rehacerTraduccion(trad, new Blob([d]), [{ ruta: 'eboot.bin', desde: 0, tam: d.length }], serie, () => undefined)
    await expect(con('hola')).resolves.toHaveLength(1)
    await expect(con('Hola')).rejects.toThrow('otra versión')
    await expect(con('holas')).rejects.toThrow('otra versión')
    await expect(con('hola', 'PCSB00245')).rejects.toThrow('otro juego')
    await expect(leerTraduccion(new Blob(['cualquier cosa']))).rejects.toThrow(MENSAJE_NO_ES)
    await expect(leerTraduccion(fichero(cab, Uint8Array.from([0, 4])))).rejects.toThrow('incompleto')
    await expect(leerTraduccion(fichero(cab, Uint8Array.from([0, 4, 0]), 2))).rejects.toThrow('versión más nueva')
    await expect(capasDeFichero(new Blob(['nada de nada, ni una capa']))).rejects.toThrow('incompleta')
  })
})
