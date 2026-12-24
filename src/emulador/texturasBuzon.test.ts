import { describe, expect, it } from 'vitest'
import { TexturasBuzon, type ModuloConBuzon, type OrdenBuzon, type RespuestaBuzon } from './texturasBuzon'

/** Un núcleo y dos hilos de mentira */
function montar() {
  const pedidos: string[] = []
  const memoria = new Uint8Array(4096)
  const listas: [number, number, number][] = []
  const olvidadas = new Set<number>()
  const m: ModuloConBuzon = {
    HEAPU8: memoria,
    _puchi_texturas_activa: () => undefined,
    _puchi_textura_pide: () => {
      const t = pedidos.shift() ?? ''
      memoria.set([...t].map((c) => c.charCodeAt(0)), 100)
      memoria[100 + t.length] = 0
      return 100
    },
    _puchi_textura_sitio: (_id, nivel) => 2000 + nivel * 100,
    _puchi_textura_sigue: (id) => (olvidadas.has(id) ? 0 : 1),
    _puchi_textura_lista: (id, niveles, fallo) => void listas.push([id, niveles, fallo]),
    _puchi_texturas: () => 0,
  }
  const hilos: { recibidas: OrdenBuzon[]; di: (r: RespuestaBuzon) => void; falla: () => void; terminado: boolean }[] = []
  const crear = () => {
    const recibidas: OrdenBuzon[] = []
    const w = { onmessage: null as ((e: { data: RespuestaBuzon }) => void) | null, onerror: null as ((e: { message: string; preventDefault(): void }) => void) | null, postMessage: (o: OrdenBuzon) => void recibidas.push(o), terminate: () => void (h.terminado = true) }
    const h = { recibidas, di: (r: RespuestaBuzon) => w.onmessage?.({ data: r }), falla: () => w.onerror?.({ message: 'roto', preventDefault: () => undefined }), terminado: false }
    hilos.push(h)
    return w as unknown as Worker
  }
  const buzon = new TexturasBuzon(m, { ficheros: [], consola: 'ps2', serie: 'SLUS00001', escala: 4 }, 1, '/', crear)
  const trabajos = () => hilos.flatMap((h) => h.recibidas.filter((o) => 'clave' in o))
  return { buzon, pedidos, listas, olvidadas, hilos, memoria, trabajos }
}
const lista = (id: number, bytes = [1, 2, 3]): RespuestaBuzon => ({ id, formato: 1, ms: 5, niveles: [{ w: 4, h: 4, datos: new Uint8Array(bytes).buffer }] })

describe('buzón de texturas en HD (v0.133.0)', () => {
  it('pide a los hilos solo lo que lleva el pack y contesta enseguida lo que no', () => {
    const { buzon, pedidos, listas, hilos, memoria, trabajos } = montar()
    pedidos.push('1|64|aa|bb', '2|32|cc')
    buzon.poner()
    // Sin el índice aún no se sabe
    expect(listas).toEqual([])
    hilos[0].di({ listo: true, claves: ['bb'] })
    hilos[1].di({ listo: true })
    buzon.poner()
    expect(listas).toEqual([[2, 0, 0]])
    // De los nombres que puede tener, el que está
    expect(trabajos()).toEqual([{ id: 1, clave: 'bb', ancho: 64 }])
    for (const h of hilos) if (h.recibidas.some((o) => 'clave' in o)) h.di(lista(1))
    buzon.poner()
    expect([...memoria.slice(2000, 2003)]).toEqual([1, 2, 3])
    expect(listas).toEqual([[2, 0, 0], [1, 1, 0]])
  })

  it('dice al núcleo si no se ha podido leer, y si los niveles son dibujos distintos (v0.134.0)', () => {
    const { buzon, pedidos, listas, hilos } = montar()
    hilos[0].di({ listo: true, claves: ['a'] })
    hilos[1].di({ listo: true })
    pedidos.push('1|64|a', '2|64|a')
    buzon.poner()
    hilos[0].di({ ...lista(1), propios: true } as RespuestaBuzon)
    hilos[1].di({ id: 2, formato: 0, niveles: [], ms: 1, error: 'png: roto' })
    buzon.poner()
    expect(listas).toEqual([[1, 1, 2], [2, 0, 1]])
    expect(buzon.medida().hdFallo).toBe('png: roto')
  })

  it('no manda más de dos a la vez a cada hilo, y se olvida de las que ya no hacen falta', () => {
    const { buzon, pedidos, hilos, olvidadas, trabajos } = montar()
    hilos[0].di({ listo: true, claves: ['a'] })
    hilos[1].di({ listo: true })
    for (let i = 1; i <= 7; i++) pedidos.push(`${i}|64|a`)
    buzon.poner()
    expect(trabajos()).toHaveLength(4)
    olvidadas.add(5)
    hilos[0].di(lista(1))
    buzon.poner()
    expect(trabajos().map((o) => ('id' in o ? o.id : 0)).sort()).toEqual([1, 2, 3, 4, 6])
  })

  it('si un hilo no arranca, el juego sigue con sus texturas', () => {
    const { buzon, pedidos, listas, hilos } = montar()
    pedidos.push('1|64|a')
    buzon.poner()
    hilos[0].falla()
    pedidos.push('2|64|a')
    buzon.poner()
    expect(listas).toEqual([[1, 0, 0], [2, 0, 0]])
    expect(buzon.medida().hdFallo).toBe('roto')
    buzon.cerrar()
    expect(hilos.every((h) => h.terminado)).toBe(true)
  })
})
