import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { guardarCaratula, type Juego } from './almacen'
import { bajarCapturas, caratulasDe, leerCapturas, olvidarSiNoHay } from './capturas'
import { bajarImagen } from './caratulas'

const BASE = 'https://raw.githubusercontent.com/libretro-thumbnails/Sony_-_PlayStation/master/Named_Boxarts/'
const indice = { repo: 'Sony_-_PlayStation', nombres: ['Prueba (USA) (Disc 1)', 'Prueba (Spain) (Disc 1)', 'Prueba (Japan)', 'Prueba 2 (Europe)', 'Otra cosa (Europe)'] }
const nombre = (u: string) => decodeURIComponent(u.slice(u.lastIndexOf('/') + 1))
const juego = (n: string) => ({ id: 'a', nombre: n, sistema: 'psx' }) as Juego

afterEach(() => vi.unstubAllGlobals())

describe('capturas de un juego', () => {
  it('la edición segura primero y después las demás con el mismo título', async () => {
    vi.stubGlobal('fetch', async () => Response.json(indice))
    const r = await caratulasDe(juego('Prueba (USA)'))
    expect(nombre(r[0])).toBe('Prueba (USA) (Disc 1).png')
    expect(r.map(nombre).sort()).toEqual(['Prueba (Japan).png', 'Prueba (Spain) (Disc 1).png', 'Prueba (USA) (Disc 1).png'])
  })
  it('con la carátula elegida a mano, las suyas, aunque el juego se llame de otra forma', async () => {
    vi.stubGlobal('fetch', async () => Response.json(indice))
    const r = await caratulasDe(juego('SLES-00000'), `${BASE}${encodeURIComponent('Prueba 2 (Europe)')}.png`)
    expect(r.map(nombre)).toEqual(['Prueba 2 (Europe).png'])
    expect(await caratulasDe(juego('SLES-00000'), 'https://otro.sitio/x.png')).toEqual([])
  })
})

describe('bajar una imagen del archivo', () => {
  it('sigue los enlaces a otra edición y dice que no hay si falta', async () => {
    const pedidas: string[] = []
    const png = new Uint8Array(900).fill(137)
    vi.stubGlobal('fetch', async (u: string) => {
      pedidas.push(nombre(u))
      if (u.includes('Falta')) return new Response('404: Not Found', { status: 404 })
      return u.includes('Enlace') ? new Response('Juego & más (Europe).png') : new Response(png)
    })
    expect((await bajarImagen(`${BASE}Enlace.png`))!.size).toBe(900)
    expect(pedidas).toEqual(['Enlace.png', 'Juego & más (Europe).png'])
    expect(await bajarImagen(`${BASE}Falta.png`)).toBeNull()
  })
})

describe('las que se guardan (v0.218.0)', () => {
  const conCache = () => {
    const m = new Map<string, Response>()
    vi.stubGlobal('caches', { open: async () => ({ match: async (k: string) => m.get(k)?.clone(), put: async (k: string, r: Response) => void m.set(k, r), delete: async (k: string) => m.delete(k) }) })
  }
  it('si le ponen otra carátula mientras se bajan, valen las de la nueva', async () => {
    conCache()
    const caratula = (n: string) => guardarCaratula({ id: 'a', datos: new ArrayBuffer(1), origen: 'libretro', fecha: 1, de: `${BASE}${encodeURIComponent(n)}.png` })
    await caratula('Prueba (Japan)')
    vi.stubGlobal('fetch', async (u: string) => {
      if (!u.includes('/Named_')) return Response.json(indice)
      const n = nombre(u)
      if (n.includes('Japan')) await caratula('Otra cosa (Europe)')
      return new Response(new Uint8Array(n.includes('Otra') ? 700 : 900))
    })
    await bajarCapturas(juego('Prueba'))
    expect((await leerCapturas('a'))?.partida?.size).toBe(700)
    // Las que hay se quedan al cambiar el nombre
    await olvidarSiNoHay('a')
    expect(await leerCapturas('a')).not.toBeNull()
  })
  it('sin ninguna, al cambiar el nombre se vuelve a buscar', async () => {
    conCache()
    vi.stubGlobal('fetch', async () => Response.json(indice))
    expect(await bajarCapturas({ ...juego('No existe'), id: 'b' })).toEqual({})
    expect(await leerCapturas('b')).toEqual({})
    await olvidarSiNoHay('b')
    expect(await leerCapturas('b')).toBeNull()
  })
})
