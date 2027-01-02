import { describe, expect, it } from 'vitest'
import { Motor } from './motor'

/** PlayStation 2 de mentira: un solo sitio para la copia a medias, como el núcleo, y los mismos pasos que `NucleoPlay` */
class Consola {
  nombre = 'play'
  fps = 50
  valor = 1
  sitio: { valor: number; faltan: number } | null = null
  copiando = false
  copia: Uint8Array | null | undefined
  deUnaVez = 0
  falla = false
  deshacerARatos = true
  /** La copia se hace, pero no se puede comprimir */
  sinCopia = false
  copiarEstado() {
    this.acabar()
    this.sitio = { valor: this.valor, faltan: 4 }
    this.copia = undefined
    this.copiando = true
    return true
  }
  seguirEstado(ms: number): Uint8Array | null | undefined {
    if (!this.copiando) {
      const hecha = this.copia ?? null
      this.copia = undefined
      return hecha
    }
    if (ms < 1000 && --this.sitio!.faltan > 0) return undefined
    this.copiando = false
    if (this.sinCopia) return null
    const datos = bytes(this.sitio!.valor)
    this.sitio = null
    return datos
  }
  soltarCopia() {
    this.sitio = null
    this.copiando = false
    this.copia = undefined
  }
  private acabar() {
    if (this.copiando) this.copia = this.seguirEstado(60_000)
  }
  guardarEstado() {
    this.acabar()
    this.deUnaVez++
    return bytes(this.valor)
  }
  cargarEstado(d: Uint8Array) {
    const v = de(d)
    if (this.falla && v < 0) {
      this.valor = 999_999
      return false
    }
    this.valor = v
    return true
  }
  video() {
    return null
  }
  descargar() {}
}
const bytes = (v: number) => new Uint8Array(new Int32Array([v]).buffer.slice(0))
const de = (d: Uint8Array) => new Int32Array(d.slice().buffer)[0]
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const crear = (c: Consola): Motor => new (Motor as any)(c, { tipo: '2d', descargar() {}, soltar() {}, captura: async () => undefined }, { nucleo: 'play', extension: 'iso', opciones: {}, disposicion: {}, conRebobinado: false })
const rato = (n = 1) => new Promise((r) => setTimeout(r, n))

describe('cargar un estado sin esperar a la copia de «Deshacer» (v0.235.0)', () => {
  it('la copia se comprime después, y deshacer vuelve al momento de antes, haya acabado o no', async () => {
    for (const espera of [0, 1, 60]) {
      const c = new Consola()
      const m = crear(c)
      c.valor = 7
      expect(m.cargarEstado(bytes(3)).ok).toBe(true)
      expect(c.deUnaVez).toBe(0)
      c.valor = 4
      if (espera) await rato(espera)
      expect(m.deshacerCarga().ok).toBe(true)
      expect(c.valor).toBe(7)
      expect(m.deshacerCarga().ok).toBe(false)
      await rato(20)
      expect(m.deshacerCarga().ok).toBe(false)
    }
  })

  it('si el estado no vale, sigue donde estaba', () => {
    const c = new Consola()
    c.falla = true
    c.valor = 12
    const m = crear(c)
    expect(m.cargarEstado(bytes(-1)).ok).toBe(false)
    expect(c.valor).toBe(12)
    expect(m.deshacerCarga().ok).toBe(false)
  })

  it('con guardados, cargas y «Deshacer» mezclados en cualquier orden, cada uno tiene lo suyo', async () => {
    let semilla = 5
    const azar = (n: number) => (semilla = (semilla * 48271) % 2147483647) % n
    for (let vuelta = 0; vuelta < 60; vuelta++) {
      const c = new Consola()
      const m = crear(c)
      let antes: number | null = null
      const pendientes: Promise<void>[] = []
      for (let k = 0; k < 25; k++) {
        c.valor = 1000 + vuelta * 100 + k
        const q = azar(6)
        if (q === 0) {
          // A ratos, también con otro a medias: siempre el momento en que se pide
          const esperado = c.valor
          pendientes.push(m.guardarEstado(true).then((r) => expect(de(r!.datos)).toBe(esperado)))
        } else if (q === 1) {
          const esperado = c.valor
          pendientes.push(m.guardarEstado().then((r) => expect(de(r!.datos)).toBe(esperado)))
        } else if (q === 2 || q === 3) {
          antes = c.valor
          expect(m.cargarEstado(bytes(k + 1)).ok).toBe(true)
          expect(c.valor).toBe(k + 1)
        } else if (q === 4) {
          const r = m.deshacerCarga()
          expect(r.ok).toBe(antes !== null)
          if (antes !== null) expect(c.valor).toBe(antes)
          antes = null
        } else await rato(azar(4))
      }
      await Promise.all(pendientes)
    }
  })

  it('si no se puede cargar ni volver, falla: lo que queda no se guarda', () => {
    const c = new Consola()
    c.falla = true
    c.sinCopia = true
    const m = crear(c)
    expect(() => m.cargarEstado(bytes(-1))).toThrow(/volver/)
  })

  it('guardar justo después de cargar coge ese momento, sin esperar a lo de «Deshacer»', async () => {
    const c = new Consola()
    const m = crear(c)
    c.valor = 20
    m.cargarEstado(bytes(3))
    c.valor = 4
    const g = m.guardarEstado(true)
    await rato()
    c.valor = 5
    expect(de((await g)!.datos)).toBe(4)
    expect(m.deshacerCarga().ok).toBe(true)
    expect(c.valor).toBe(20)
  })

  it('al quitar el juego a medias no se recoge nada', async () => {
    const c = new Consola()
    const m = crear(c)
    m.cargarEstado(bytes(3))
    const g = m.guardarEstado(true)
    m.descargar()
    expect(await g).toBeNull()
  })
})
