import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Juego } from './almacen'
import { caratulasDe } from './capturas'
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
