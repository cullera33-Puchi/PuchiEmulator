import { afterEach, describe, expect, it, vi } from 'vitest'
import { atenderPuerto, medirEnvios } from './pruebaEnvio'

type Pedido = { tipo: 'prepara'; ancho: number; alto: number; puerto?: unknown } | { tipo: 'manda'; forma: string }

/** Un hilo de mentira: contesta a cada pedido con lo que diga `contesta`, en otra vuelta */
class HiloFalso {
  onmessage: ((e: MessageEvent) => void) | null = null
  onerror: ((e: ErrorEvent) => void) | null = null
  terminado = false
  pedidos: Pedido[] = []
  constructor(private contesta: (pedido: Pedido, hilo: HiloFalso) => void) {}
  postMessage(pedido: Pedido) {
    this.pedidos.push(pedido)
    queueMicrotask(() => this.contesta(pedido, this))
  }
  dice(datos: unknown) {
    this.onmessage?.({ data: datos } as MessageEvent)
  }
  terminate() {
    this.terminado = true
  }
}

const ahora = () => performance.timeOrigin + performance.now()
/** Contesta como el hilo de verdad: la imagen mandada hace 2 ms, y después lo que ha tardado en sacarla y en mandarla */
const bueno =
  (cerradas: { n: number }, listo = { webgl: true, cuadro: false, pagina: false }) =>
  (p: Pedido, h: HiloFalso) => {
    if (p.tipo === 'prepara') return h.dice({ tipo: 'listo', ...listo })
    h.dice({ tipo: 'imagen', hora: ahora() - 2, ...(p.forma === 'nada' ? {} : { imagen: { close: () => cerradas.n++ } }) })
    h.dice({ tipo: 'enviado', saca: 1, envia: 3 })
  }

afterEach(() => vi.useRealTimers())

describe('medirEnvios', () => {
  it('mide cada forma en los dos tamaños, cierra las imágenes y termina el hilo', async () => {
    const cerradas = { n: 0 }
    const h = new HiloFalso(bueno(cerradas))
    const r = await medirEnvios(() => h as unknown as Worker, ['nada', 'padre', 'cuadro', 'pagina'])
    // Sin VideoFrame ni puerto a la página, esas dos formas no se miden y no es un fallo
    expect(Object.keys(r.medidas)).toEqual(['nada-640', 'padre-640', 'nada-960', 'padre-960'])
    expect(r.fallo).toBeUndefined()
    const m = r.medidas['padre-960']
    expect(m.saca).toBeCloseTo(1)
    expect(m.envia).toBeCloseTo(3)
    expect(m.llega).toBeGreaterThanOrEqual(2)
    expect(m.llega).toBeLessThan(50)
    expect(m.pinta).toBeUndefined()
    expect(h.terminado).toBe(true)
    const mandadas = h.pedidos.filter((p) => p.tipo === 'manda' && p.forma === 'padre').length
    expect(cerradas.n).toBe(mandadas)
    expect(h.pedidos.filter((p) => p.tipo === 'prepara').map((p) => p.tipo === 'prepara' && [p.ancho, p.alto])).toEqual([
      [640, 480],
      [960, 720],
    ])
  })

  it('si mide la página, pinta cada imagen que recibe y dice lo que tarda; sin imagen, no', async () => {
    const pintadas: [number, number][] = []
    const h = new HiloFalso(bueno({ n: 0 }))
    const r = await medirEnvios(
      () => h as unknown as Worker,
      ['nada', 'padre'],
      undefined,
      (_imagen, ancho, alto) => {
        pintadas.push([ancho, alto])
        return 0.5
      },
    )
    expect(r.medidas['padre-640'].pinta).toBeCloseTo(0.5)
    expect(r.medidas['nada-640'].pinta).toBeUndefined()
    expect(pintadas.some(([a, b]) => a === 640 && b === 480)).toBe(true)
    expect(pintadas.some(([a, b]) => a === 960 && b === 720)).toBe(true)
  })

  it('el puerto a la página va con el primer pedido, y lo que tarda en llegar lo dice el hilo', async () => {
    const h = new HiloFalso((p, hilo) => {
      if (p.tipo === 'prepara') return hilo.dice({ tipo: 'listo', webgl: true, cuadro: false, pagina: true })
      hilo.dice({ tipo: 'enviado', saca: 1, envia: 3, llega: 7 })
    })
    const puerto = {} as MessagePort
    const r = await medirEnvios(() => h as unknown as Worker, ['pagina'], puerto)
    expect(r.medidas['pagina-640'].llega).toBeCloseTo(7)
    const preparas = h.pedidos.filter((p) => p.tipo === 'prepara')
    expect(preparas[0].tipo === 'prepara' && preparas[0].puerto).toBe(puerto)
    expect(preparas[1].tipo === 'prepara' && preparas[1].puerto).toBeUndefined()
  })

  it('una forma que falla en el hilo se deja y las demás se miden', async () => {
    const normal = bueno({ n: 0 }, { webgl: true, cuadro: true, pagina: false })
    const h = new HiloFalso((p, hilo) => (p.tipo === 'manda' && p.forma === 'cuadro' ? hilo.dice({ tipo: 'enviado', fallo: 'no se puede' }) : normal(p, hilo)))
    const r = await medirEnvios(() => h as unknown as Worker, ['cuadro', 'padre'])
    expect(Object.keys(r.medidas)).toEqual(['padre-640', 'padre-960'])
    expect(r.fallo).toBe('cuadro: no se puede')
  })

  it('sin WebGL 2 en el hilo no mide nada y lo dice', async () => {
    const h = new HiloFalso(bueno({ n: 0 }, { webgl: false, cuadro: false, pagina: false }))
    const r = await medirEnvios(() => h as unknown as Worker, ['padre'])
    expect(r.medidas).toEqual({})
    expect(r.fallo).toBe('sin WebGL 2 en el hilo')
    expect(h.terminado).toBe(true)
  })

  it('si el hilo deja de contestar, se da por perdido a los 4 segundos y no se sigue pidiendo', async () => {
    vi.useFakeTimers()
    const normal = bueno({ n: 0 })
    let mandadas = 0
    const h = new HiloFalso((p, hilo) => {
      if (p.tipo === 'manda' && ++mandadas > 5) return
      normal(p, hilo)
    })
    const espera = medirEnvios(() => h as unknown as Worker, ['nada', 'padre'])
    await vi.advanceTimersByTimeAsync(4100)
    const r = await espera
    expect(r.medidas).toEqual({})
    expect(r.fallo).toBe('nada: no contesta')
    expect(mandadas).toBe(6)
    expect(h.terminado).toBe(true)
  })

  it('un error del hilo no deja la medida esperando', async () => {
    const h = new HiloFalso((_p, hilo) => hilo.onerror?.({ message: 'no carga', preventDefault() {} } as unknown as ErrorEvent))
    const r = await medirEnvios(() => h as unknown as Worker, ['padre'])
    expect(r.medidas).toEqual({})
    expect(r.fallo).toBe('no carga')
  })
})

describe('atenderPuerto', () => {
  it('contesta a cada imagen con lo que ha tardado en llegar y la cierra', () => {
    const dichos: { llega: number }[] = []
    const puerto = { onmessage: null as null | ((e: MessageEvent) => void), postMessage: (m: { llega: number }) => dichos.push(m) }
    atenderPuerto(puerto as unknown as MessagePort)
    let cerrada = false
    puerto.onmessage!({ data: { imagen: { close: () => (cerrada = true) }, hora: ahora() - 3 } } as MessageEvent)
    expect(cerrada).toBe(true)
    expect(dichos).toHaveLength(1)
    expect(dichos[0].llega).toBeGreaterThanOrEqual(3)
    expect(dichos[0].llega).toBeLessThan(50)
  })
})
