import { describe, expect, it } from 'vitest'
import { TexturasHd, type MensajeATexturas, type MensajeDeTexturas, type ModuloConTexturas } from './texturasHd'

/** Un núcleo con 4 KB y un hilo de mentira que apunta lo que le mandan */
function montar() {
  const lista: [number, number][] = []
  const vivas = new Set<number>()
  const m: ModuloConTexturas = {
    HEAPU8: new Uint8Array(4096),
    _puchi_textura_sitio: (id, nivel) => (vivas.has(id) ? 64 + nivel * 256 : 0),
    _puchi_textura_sigue: (id) => (vivas.has(id) ? 1 : 0),
    _puchi_textura_lista: (id, n) => void (vivas.delete(id), lista.push([id, n])),
    _puchi_texturas: () => 0,
  }
  const mandado: MensajeATexturas[] = []
  const hilo = { postMessage: (x: MensajeATexturas) => mandado.push(x), terminate: () => undefined } as unknown as Worker
  const t = new TexturasHd(m, { fichero: new File([], 'x.zip'), pack: { carpeta: 'p/', imagenes: 1, codigos: [] }, escala: 3 }, 'http://x/', () => hilo)
  const llega = (d: MensajeDeTexturas) => hilo.onmessage!({ data: d } as MessageEvent)
  const pedir = (id: number) => (vivas.add(id), m.puchiTexturas!.pedir(id, `t${id}.png|`, 64, 64))
  const ids = () => mandado.flatMap((x) => ('id' in x ? [x.id] : []))
  return { m, t, llega, pedir, ids, lista, vivas, hilo, mandado }
}
const nivel = (v: number, w = 2, h = 2) => ({ w, h, datos: new Uint8Array(w * h * 4).fill(v).buffer })

describe('texturas en HD, en el hilo del motor (v0.90.0)', () => {
  it('manda tres a la vez y copia lo que llega antes del siguiente fotograma, no en medio', () => {
    const x = montar()
    expect(x.mandado[0]).toMatchObject({ carpeta: 'p/', escala: 3 })
    for (const i of [1, 2, 3, 4, 5]) expect(x.pedir(i)).toBe(true)
    expect(x.ids()).toEqual([1, 2, 3])
    x.llega({ id: 1, niveles: [nivel(7), nivel(9, 1, 1)], ms: 4 })
    expect(x.lista).toEqual([])
    x.t.poner()
    expect(x.lista).toEqual([[1, 2]])
    expect([x.m.HEAPU8[64], x.m.HEAPU8[79], x.m.HEAPU8[80], x.m.HEAPU8[320], x.m.HEAPU8[324]]).toEqual([7, 7, 0, 9, 0])
    expect(x.ids()).toEqual([1, 2, 3, 4])
  })
  it('lo que el juego ya no usa no se prepara, y si llega no se copia', () => {
    const x = montar()
    for (const i of [1, 2, 3, 4, 5]) x.pedir(i)
    x.vivas.delete(4)
    x.vivas.delete(1)
    x.llega({ id: 1, niveles: [nivel(7)], ms: 1 })
    x.t.poner()
    expect(x.m.HEAPU8[64]).toBe(0)
    expect(x.ids()).toEqual([1, 2, 3, 5])
  })
  it('con muchas a la vez, reparte la copia entre fotogramas', () => {
    const x = montar()
    x.m.HEAPU8 = new Uint8Array(6 * 1048576)
    for (const i of [1, 2, 3]) x.pedir(i)
    for (const i of [1, 2, 3]) x.llega({ id: i, niveles: [nivel(i, 1024, 1024)], ms: 1 })
    x.t.poner()
    expect(x.lista.length).toBe(2)
    x.t.poner()
    expect(x.lista.length).toBe(3)
  })
  it('si el hilo falla, el juego sigue con sus texturas', () => {
    const x = montar()
    for (const i of [1, 2, 3, 4]) x.pedir(i)
    x.llega({ listo: false, error: 'el .zip no se puede leer' })
    expect(x.lista).toEqual([[1, 0], [2, 0], [3, 0], [4, 0]])
    x.pedir(9)
    x.t.poner()
    expect(x.lista).toContainEqual([9, 0])
    expect(x.t.medida()).toMatchObject({ hdFallo: 'el .zip no se puede leer' })
  })
  it('una imagen que no se entiende se queda como la del juego', () => {
    const x = montar()
    x.pedir(1)
    x.llega({ id: 1, niveles: [], ms: 1, error: 'png: medida' })
    x.t.poner()
    expect(x.lista).toEqual([[1, 0]])
  })
})
