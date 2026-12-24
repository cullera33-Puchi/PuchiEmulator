/**
 * Los hilos de los núcleos con dos (v0.129.1). En la v0.129.0 los creaba un fichero aparte que importaba el núcleo, y Safari
 * no lo cargaba pasados diez minutos desde la actualización: no abría ningún juego de PlayStation 2.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const NUCLEOS = 'public/nucleos/'

describe('ficheros de los núcleos con hilos', () => {
  for (const n of ['play2h', 'dolphin2h'])
    it(`${n} crea sus hilos con su propio fichero y toma el permiso`, () => {
      const t = readFileSync(`${NUCLEOS}${n}.js`, 'utf8')
      expect(t.split('name:Module["puchiHilo"]||"em-pthread"').length).toBe(3)
      expect(t).toContain(`new Worker(new URL("${n}.js",import.meta.url)`)
      expect(t).toContain("self.name.startsWith('em-pthread-')) navigator.locks?.request(self.name.slice(11)")
      // Un hilo que importe otro fichero se queda sin las cabeceras que aíslan la app
      expect(t).not.toMatch(/^import /m)
    })
  it('no hay ficheros aparte para los hilos', () => {
    expect(readdirSync(NUCLEOS).filter((f) => f.startsWith('hilo-'))).toEqual([])
  })
})

describe('abrir con dos hilos que no cargan', () => {
  /** Cada hilo creado, con lo que se le pide */
  let hilos: HiloFalso[] = []
  let responde: (h: HiloFalso, opciones: Record<string, string>) => void
  class HiloFalso {
    onmessage: ((e: { data: unknown }) => void) | null = null
    onerror: ((e: { message?: string }) => void) | null = null
    onmessageerror: (() => void) | null = null
    pedido: { id: number; metodo: string; args: { opciones: Record<string, string> }[] } | null = null
    terminado = false
    constructor() {
      hilos.push(this)
    }
    postMessage(m: { id: number; metodo: string; args: { opciones: Record<string, string> }[] }) {
      if (m.metodo !== 'crear') return
      this.pedido = m
      queueMicrotask(() => responde(this, m.args[0].opciones))
    }
    terminate() {
      this.terminado = true
    }
  }
  beforeEach(() => {
    hilos = []
    vi.stubGlobal('Worker', HiloFalso)
    vi.stubGlobal('OffscreenCanvas', class {})
    vi.stubGlobal('window', globalThis)
    vi.resetModules()
  })
  afterEach(() => void vi.unstubAllGlobals())
  const abre = async (nucleo: string, opciones: Record<string, string>) => {
    const { abrirMotor } = await import('./conexion')
    return abrirMotor({ nucleo, opciones, disco: {} } as never, true)
  }
  const bien = (h: HiloFalso) => h.onmessage?.({ data: { id: h.pedido!.id, r: { hilos: 1 } } })

  it('se abre con uno', async () => {
    responde = (h, o) => (o['play-hilos'] === 'si' ? h.onerror?.({ message: '[object Event]' }) : bien(h))
    const { info } = await abre('play', { 'play-hilos': 'si', 'play-lotes': 'si' })
    expect(info).toEqual({ hilos: 1 })
    expect(hilos.map((h) => h.terminado)).toEqual([true, false])
    expect(hilos[1].pedido!.args[0].opciones).toEqual({ 'play-hilos': 'no', 'play-lotes': 'si' })
  })
  it('y en GameCube, igual', async () => {
    responde = (h, o) => (o['gc-hilos'] === 'libre' ? h.onerror?.({ message: '' }) : bien(h))
    await abre('dolphin', { 'gc-hilos': 'libre' })
    expect(hilos[1].pedido!.args[0].opciones).toEqual({ 'gc-hilos': 'no' })
  })
  it('un fallo del juego no se vuelve a intentar', async () => {
    responde = (h) => h.onmessage?.({ data: { id: h.pedido!.id, error: 'No se ha podido abrir el disco' } })
    await expect(abre('play', { 'play-hilos': 'si' })).rejects.toThrow('No se ha podido abrir el disco')
    expect(hilos.length).toBe(1)
  })
  it('y con un hilo ya, el error se entiende', async () => {
    responde = (h) => h.onerror?.({ message: 'Uncaught [object Event]' })
    await expect(abre('play', { 'play-hilos': 'no' })).rejects.toThrow('No se ha podido cargar una parte de la app')
    expect(hilos.length).toBe(1)
  })
})
