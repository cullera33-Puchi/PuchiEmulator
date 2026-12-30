import 'fake-indexeddb/auto'
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { actualizarJuego, esSinEspacio, guardarJuego, guardarPartida, leerJuego, leerPartida, type Juego } from './almacen'
import { anadirDisco, anadirJuegoVita } from './biblioteca'
import { agruparDiscos, limpiarSobrasDeDiscos } from './discos'
import { abrirJuegoVita } from './juegoVita'
import { idDeVita } from './paqueteVita'
import { crearCopia } from './seguridad'

/** El hilo que copia los discos, de mentira: apunta lo que se le pide y responde al momento */
const copiados: string[] = []
const borradas: string[] = []
let sha = 'c'.repeat(40)
class HiloFalso {
  onmessage: ((e: unknown) => void) | null = null
  onerror = null
  postMessage(o: { orden: string; carpeta: string }) {
    copiados.push(o.carpeta)
    queueMicrotask(() => this.onmessage?.({ data: { hecho: { sha1: sha, tam: copiados.length } } }))
  }
  terminate() {}
}
vi.stubGlobal('Worker', HiloFalso)
vi.stubGlobal('navigator', {
  storage: {
    getDirectory: async () => ({
      getDirectoryHandle: async () => ({
        removeEntry: async (n: string) => {
          borradas.push(n)
        },
      }),
    }),
  },
})

const fixture = (n: string, nombre = n) => new File([readFileSync(new URL(`../../tests/fixtures/${n}`, import.meta.url)) as unknown as BlobPart], nombre)

beforeEach(() => {
  copiados.length = 0
  borradas.length = 0
})

describe('juego que ya está en la biblioteca (v0.94.1)', () => {
  it('un disco que está en otra consola se puede pasar a esta, con su nombre y sin su código de antes', async () => {
    const enPs2 = (await agruparDiscos([fixture('prueba-psp.chd', 'Mi juego.chd')])).discos[0]
    expect(enPs2).toMatchObject({ sistema: 'ps2', ps2OPsp: true })
    const antes = await anadirDisco(enPs2)
    expect(antes.tipo).toBe('nuevo')
    await guardarJuego({ ...(antes as { juego: Juego }).juego, nombre: 'Con otro nombre', serie: 'SLUS' })
    const enPsp = (await agruparDiscos([fixture('prueba-psp.chd', 'Mi juego.chd')], 'psp')).discos[0]
    expect(enPsp).toMatchObject({ sistema: 'psp' })
    expect(enPsp.ps2OPsp).toBeUndefined()
    // Sin preguntar, o si se dice que no, se queda donde estaba y se borra la copia nueva
    expect((await anadirDisco(enPsp, undefined, async () => false)).tipo).toBe('repetido')
    expect(borradas).toEqual([copiados[1]])
    expect((await leerJuego(sha))?.sistema).toBe('ps2')
    const r = await anadirDisco(enPsp, undefined, async (j) => j.sistema === 'ps2')
    expect(r.tipo).toBe('sustituido')
    const j = await leerJuego(sha)
    expect(j).toMatchObject({ sistema: 'psp', nombre: 'Con otro nombre', disco: { carpeta: copiados[2] } })
    expect(j?.serie).toBeUndefined()
    // Se borra la copia de antes, no la nueva
    expect(borradas).toEqual([copiados[1], copiados[0]])
  })

  it('desde la biblioteca de PlayStation 2 no se pregunta la consola', async () => {
    const g = (await agruparDiscos([fixture('prueba-psp.chd')], 'ps2')).discos[0]
    expect(g).toMatchObject({ sistema: 'ps2' })
    expect(g.ps2OPsp).toBeUndefined()
  })

  it('PS Vita: se sabe antes de copiar, y la copia se cambia solo si se dice que sí; la partida se queda', async () => {
    const juego = () => [fixture('prueba-vita.zip')]
    // El hilo da el mismo identificador que se calcula aquí sin copiar
    sha = idDeVita(await abrirJuegoVita(juego()))
    expect((await anadirJuegoVita(juego(), 'mala.zip')).tipo).toBe('nuevo')
    await guardarPartida({ id: sha, datos: new Uint8Array([1, 2]).buffer, fecha: 1 })
    expect((await anadirJuegoVita(juego(), 'buena.zip', undefined, async () => false)).tipo).toBe('repetido')
    expect(copiados).toHaveLength(1)
    expect((await anadirJuegoVita(juego(), 'buena.zip', undefined, async () => true)).tipo).toBe('sustituido')
    expect(copiados).toHaveLength(2)
    expect(borradas).toEqual([copiados[0]])
    expect(await leerJuego(sha)).toMatchObject({ sistema: 'vita', nombreFichero: 'buena.zip', disco: { carpeta: copiados[1] } })
    expect(new Uint8Array((await leerPartida(sha))!.datos)).toEqual(new Uint8Array([1, 2]))
    // La traducción estaba en la carpeta de antes: la ficha no puede decir que sigue puesta (v0.195.0)
    await guardarJuego({ ...(await leerJuego(sha))!, traduccion: { fichero: 't.bin', nombre: 'Español', tam: 3 } as Juego['traduccion'] })
    expect(await anadirJuegoVita(juego(), 'otra.zip', undefined, async () => true)).toMatchObject({ tipo: 'sustituido', sinTraduccion: true })
    expect((await leerJuego(sha))?.traduccion).toBeUndefined()
  })
})

describe('sin espacio en el iPhone (v0.94.1)', () => {
  /** Una escritura que falla en la petición, como en WebKit: la transacción aún no sabe el motivo */
  const alFallar = async (almacen: string, fn: () => Promise<unknown>): Promise<unknown> => {
    const original = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, v: unknown, k?: IDBValidKey) {
      const r = original.call(this, v, k)
      return this.name === almacen ? this.add(v, k) : r
    } as typeof original
    try {
      await fn()
      return null
    } catch (e) {
      return e
    } finally {
      IDBObjectStore.prototype.put = original
    }
  }

  it('el fallo llega siempre con su motivo, y no vacío', async () => {
    const j = { id: 'a'.repeat(40), nombre: 'x', sistema: 'gba', titulo: '', nombreFichero: 'x.gba', tam: 1, anadido: 1 } as Juego
    const e = await alFallar('juegos', () => actualizarJuego(j))
    expect((e as Error).message).toEqual(expect.any(String))
    await guardarPartida({ id: j.id, datos: new ArrayBuffer(8), fecha: 1 })
    expect(((await alFallar('copias', () => crearCopia('previa'))) as Error).message).toEqual(expect.any(String))
    // Y la siguiente, ya con sitio, va bien
    await crearCopia('previa')
  })

  it('se reconoce que es por el espacio, venga de IndexedDB o de los ficheros', () => {
    expect(esSinEspacio(new DOMException('x', 'QuotaExceededError'))).toBe(true)
    expect(esSinEspacio(new Error('No cabe en el iPhone: libera espacio y vuelve a intentarlo.'))).toBe(true)
    expect(esSinEspacio(new Error('otra cosa'))).toBe(false)
    expect(esSinEspacio(null)).toBe(false)
  })
})

describe('copias a medias en la carpeta de un juego (v0.94.1)', () => {
  it('se borra lo que no es del juego y lleva más de una hora, y nada si la carpeta no se parece a su ficha', async () => {
    const hora = 3_600_000
    const carpetas: Record<string, Record<string, number>> = {
      buena: { 'disco.iso': 0, 'texturas-ok.zip': 0, 'texturas-vieja.zip': 0, 'texturas-nueva.zip': 10 * hora, 'aprendido-ps2.bin': 0 },
      rara: { 'otra.iso': 0 },
    }
    vi.stubGlobal('navigator', {
      storage: {
        getDirectory: async () => ({
          getDirectoryHandle: async () => ({
            getDirectoryHandle: async (n: string) => {
              const c = carpetas[n]
              if (!c) throw new DOMException('no está', 'NotFoundError')
              return {
                async *entries() {
                  for (const [f, cuando] of Object.entries(c)) yield [f, { kind: 'file', getFile: async () => ({ lastModified: cuando }) }]
                },
                removeEntry: async (f: string) => {
                  delete c[f]
                },
              }
            },
          }),
        }),
      },
    })
    const n = await limpiarSobrasDeDiscos([{ carpeta: 'buena', ficheros: ['disco.iso', 'texturas-ok.zip'] }, { carpeta: 'rara', ficheros: ['disco.iso'] }, { carpeta: 'no-esta', ficheros: ['x'] }], 10 * hora)
    expect(n).toBe(1)
    expect(Object.keys(carpetas.buena)).toEqual(['disco.iso', 'texturas-ok.zip', 'texturas-nueva.zip', 'aprendido-ps2.bin'])
    expect(Object.keys(carpetas.rara)).toEqual(['otra.iso'])
  })
})
