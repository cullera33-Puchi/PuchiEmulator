import { describe, expect, it } from 'vitest'
import { EstadoARatos } from './estadoARatos'
import { comprimirEstado, descomprimirEstado, montarEstado, ponerEstado } from './estadoComprimido'

/** Lo que hace el núcleo de GameCube (nucleos/gc/main.cpp): juntar las páginas con algo al principio de la misma memoria */
function juntar(datos: Uint8Array) {
  const mapa = new Uint8Array(Math.ceil(datos.length / 32768))
  let junto = 0
  for (let d = 0; d < datos.length; d += 4096) {
    const pagina = datos.subarray(d, Math.min(datos.length, d + 4096))
    if (!pagina.some((v) => v)) continue
    mapa[d >> 15] |= 1 << ((d >> 12) & 7)
    datos.copyWithin(junto, d, d + pagina.length)
    junto += pagina.length
  }
  return montarEstado(datos.length, mapa, datos.subarray(0, junto))
}

describe('estados en la memoria del núcleo (v0.235.0)', () => {
  let semilla = 3
  const azar = (n: number) => (semilla = (semilla * 48271) % 2147483647) % n
  const estado = () => {
    const d = new Uint8Array(azar(9 * 4096 * 8) + 1)
    for (let p = 0; p * 4096 < d.length; p++) if (azar(3)) d[Math.min(d.length - 1, p * 4096 + azar(4096))] = 1 + azar(255)
    return d
  }

  it('sale lo mismo que al comprimirlo en la app, y se vuelve a poner entero', () => {
    for (let k = 0; k < 120; k++) {
      const d = estado()
      const c = comprimirEstado(d)
      expect(juntar(d.slice())).toEqual(c)
      expect(descomprimirEstado(c)).toEqual(d)
      let memoria = new Uint8Array(0)
      expect(ponerEstado(c, (n) => (memoria = new Uint8Array(n).fill(0xaa)))).toBe(true)
      expect(memoria).toEqual(d)
    }
  }, 30_000)

  it('los de antes, sin comprimir, valen; los rotos no tocan nada', () => {
    const d = estado()
    let memoria: Uint8Array | null = null
    const sitio = (n: number) => (memoria = new Uint8Array(n))
    expect(ponerEstado(d, sitio)).toBe(true)
    expect(memoria).toEqual(d)
    memoria = null
    const c = comprimirEstado(new Uint8Array(20_000).fill(7))
    expect(ponerEstado(c.subarray(0, c.length - 1), sitio)).toBe(false)
    expect(ponerEstado(c.slice().fill(9, 4, 5), sitio)).toBe(false)
    expect(memoria).toBeNull()
    expect(ponerEstado(c, () => null)).toBe(false)
  })

  it('suelta la memoria del núcleo una vez, acabe bien, mal o se olvide', () => {
    let sueltas: boolean[] = []
    let r = 0
    const e = new EstadoARatos({ copiar: () => r !== 9, comprimir: () => r, recoger: () => new Uint8Array([1]), soltar: (m) => void sueltas.push(m) })
    expect(e.copiar()).toBe(true)
    expect(e.seguir(3)).toBeUndefined()
    r = 1
    expect(e.seguir(3)).toEqual(new Uint8Array([1]))
    expect(sueltas).toEqual([false])
    sueltas = []
    e.copiar()
    r = 2
    expect(e.seguir(3)).toBeNull()
    expect(sueltas).toEqual([false])
    sueltas = []
    r = 0
    e.copiar()
    e.olvidar()
    e.olvidar()
    expect(sueltas).toEqual([true])
    sueltas = []
    r = 9
    expect(e.copiar()).toBe(false)
    expect(sueltas).toEqual([true])
  })
})
