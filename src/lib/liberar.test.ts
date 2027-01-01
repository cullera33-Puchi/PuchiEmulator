import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { _reiniciarConexion, borrarEstadosDe, borrarProgreso, estadosDe, guardarEstado, guardarJuego, guardarPartida, guardarSesionJuego, leerPartida, leerRomGuardada, liberarEspacio, listarClavesEstados, listarJuegos, listarSesiones, OtraVentana, type Juego } from './almacen'

/** Web Locks de mentira: compartidos y exclusivo con ifAvailable, que es lo que usa la app */
function candados() {
  let compartidos = 0
  return {
    otros: (n: number) => (compartidos += n),
    async request(_n: string, o: { mode?: string; ifAvailable?: boolean }, f: (l: unknown) => Promise<unknown>) {
      if (o.mode === 'shared') {
        compartidos++
        try {
          return await f({})
        } finally {
          // Como en el navegador: el candado se suelta un turno después
          await new Promise((r) => setTimeout(r, 5))
          compartidos--
        }
      }
      return f(compartidos ? null : {})
    },
  }
}

const id = 'c'.repeat(40)
const juego: Juego = { id, nombre: 'Juego', sistema: 'gba', titulo: '', nombreFichero: 'j.gba', tam: 4, anadido: 1 }
const datos = (n: number, tam = 5001) => Uint8Array.from({ length: tam }, (_, i) => (i * n) & 255).buffer
const bases = async () => (await indexedDB.databases()).map((b) => b.name).filter((n) => !n?.includes('copias')).sort()

let locks: ReturnType<typeof candados>

beforeEach(async () => {
  _reiniciarConexion()
  for (const n of ['puchiemulator', 'puchiemulator-b'])
    await new Promise<void>((r) => {
      const p = indexedDB.deleteDatabase(n)
      p.onsuccess = p.onerror = p.onblocked = () => r()
    })
  locks = candados()
  vi.stubGlobal('navigator', { locks })
})

async function llenar() {
  await guardarJuego(juego, datos(3))
  await guardarPartida({ id, datos: datos(5), rtc: datos(7, 8), fecha: 1 })
  await guardarEstado({ id, ranura: 'rapida', datos: datos(11), fecha: 2, nombre: 'Antes del jefe' })
  await guardarEstado({ id, ranura: '3', datos: datos(13), fecha: 3 })
  await guardarSesionJuego({ juegoId: id, nombre: 'Juego', sistema: 'gba', inicio: 1, fin: 2, ms: 1 })
}

async function comprobar() {
  expect(await listarJuegos()).toEqual([juego])
  expect(new Uint8Array((await leerRomGuardada(id))!)).toEqual(new Uint8Array(datos(3)))
  const p = await leerPartida(id)
  expect(new Uint8Array(p!.datos)).toEqual(new Uint8Array(datos(5)))
  expect(new Uint8Array(p!.rtc!)).toEqual(new Uint8Array(datos(7, 8)))
  const e = await estadosDe(id)
  expect(e.map((x) => x.ranura).sort()).toEqual(['3', 'rapida'])
  expect(e.find((x) => x.ranura === 'rapida')?.nombre).toBe('Antes del jefe')
}

describe('liberar espacio (v0.82.0)', () => {
  it('pasa todo a una base de datos nueva y borra la vieja, y a la siguiente vuelve al primer nombre', async () => {
    await llenar()
    const pasos: number[] = []
    await liberarEspacio((h, t) => pasos.push(h / t))
    expect(pasos.at(-1)).toBe(1)
    expect(await bases()).toEqual(['puchiemulator-b'])
    await comprobar()
    // Con la app cerrada y abierta otra vez
    _reiniciarConexion()
    await comprobar()
    // El contador de sesiones sigue: una nueva no pisa la que había
    await guardarSesionJuego({ juegoId: id, nombre: 'Juego', sistema: 'gba', inicio: 5, fin: 6, ms: 1 })
    expect(await listarSesiones()).toHaveLength(2)
    await liberarEspacio()
    expect(await bases()).toEqual(['puchiemulator'])
    await comprobar()
    expect(await listarSesiones()).toHaveLength(2)
  })

  it('si Safari no dice qué bases hay, se abre la de la última vez (v0.220.0)', async () => {
    const puestas = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (k: string) => puestas.get(k) ?? null, setItem: (k: string, v: string) => void puestas.set(k, v) })
    await llenar()
    await liberarEspacio()
    _reiniciarConexion()
    const fallo = vi.spyOn(indexedDB, 'databases').mockRejectedValueOnce(new Error('UnknownError'))
    await comprobar()
    _reiniciarConexion()
    fallo.mockResolvedValueOnce([])
    await comprobar()
    fallo.mockRestore()
    expect(await bases()).toEqual(['puchiemulator-b'])
    vi.unstubAllGlobals()
  })

  it('lo que se guarda mientras tanto espera y no se pierde', async () => {
    await llenar()
    const tarea = liberarEspacio()
    const otra = guardarPartida({ id: 'd'.repeat(40), datos: datos(2), fecha: 9 })
    await Promise.all([tarea, otra])
    expect((await leerPartida('d'.repeat(40)))?.fecha).toBe(9)
    await comprobar()
  })

  it('borrar los estados de un juego no los lee, y no toca la partida (v0.220.0)', async () => {
    await llenar()
    expect(await borrarEstadosDe(id)).toBe(2)
    expect(await estadosDe(id)).toHaveLength(0)
    expect(await leerPartida(id)).toBeTruthy()
  })

  it('si falla a medias, todo sigue como estaba', async () => {
    await llenar()
    await expect(
      liberarEspacio((h) => {
        if (h === 3) throw new Error('corte')
      }),
    ).rejects.toThrow('corte')
    await comprobar()
    expect(await bases()).toEqual(['puchiemulator'])
  })

  it('si la app se cerró a medias, manda la completa', async () => {
    await llenar()
    // Una copia sin terminar, como la deja un cierre a mitad
    await new Promise<void>((r) => {
      const p = indexedDB.open('puchiemulator-b', 5)
      p.onupgradeneeded = () => {
        for (const [n, k] of [['juegos', 'id'], ['roms', undefined], ['partidas', 'id'], ['estados', 'clave'], ['caratulas', 'id'], ['sesiones', 'id'], ['notas', 'id'], ['trucos', 'id']] as const) {
          const a = p.result.createObjectStore(n, k ? { keyPath: k } : undefined)
          if (n === 'estados') a.createIndex('id', 'id')
        }
        p.transaction!.objectStore('roms').put({ completa: false, n: 0 }, 'bd:marca')
        p.transaction!.objectStore('juegos').put({ ...juego, nombre: 'A medias' })
      }
      p.onsuccess = () => {
        p.result.close()
        r()
      }
    })
    _reiniciarConexion()
    await comprobar()
  })

  it('con la app abierta en otra ventana no empieza', async () => {
    await llenar()
    locks.otros(1)
    await expect(liberarEspacio()).rejects.toBeInstanceOf(OtraVentana)
    await comprobar()
  })

  it('borrar lo de un juego quitado se lleva la partida y sus estados, y nada más', async () => {
    await llenar()
    const otro = 'e'.repeat(40)
    await guardarEstado({ id: otro, ranura: 'auto', datos: datos(17), fecha: 1 })
    await borrarProgreso(id)
    expect(await leerPartida(id)).toBeUndefined()
    expect(await listarClavesEstados()).toEqual([{ id: otro, ranura: 'auto' }])
  })
})
