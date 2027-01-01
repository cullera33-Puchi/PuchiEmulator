import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { beforeEach, describe, expect, it } from 'vitest'
import { _reiniciarConexion, listarListas, type ListaJuegos } from './almacen'
import { borrarLista, cambiarEnLista, crearLista, juegosDe, juntar, leerListas, queLlegan, renombrarLista, vivas } from './listas'

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
  _reiniciarConexion()
})
const l = (x: Partial<ListaJuegos>): ListaJuegos => ({ id: 'a', nombre: 'Cortos', juegos: {}, creada: 1, cambiada: 1, ...x })

describe('listas del usuario', () => {
  it('se crean, se cambian y se borran con vuelta atrás', async () => {
    const a = (await crearLista('  Para   el verano ', ['x'], 10))!
    expect(a.nombre).toBe('Para el verano')
    // Con el mismo nombre no sale otra
    expect((await crearLista('para el VERANO', ['y'], 11))!.id).toBe(a.id)
    expect(juegosDe(vivas(await listarListas())[0]).sort()).toEqual(['x', 'y'])
    await cambiarEnLista(a.id, ['x'], false, 12)
    await renombrarLista(a.id, 'Verano', 13)
    expect(vivas(await listarListas())[0]).toMatchObject({ nombre: 'Verano', juegos: { x: -12, y: 11 } })
    const volver = await borrarLista(a.id, 14)
    expect(vivas(await listarListas())).toEqual([])
    await volver()
    expect(juegosDe(vivas(await listarListas())[0])).toEqual(['y'])
    expect(await crearLista('   ')).toBeUndefined()
  })

  it('al juntar dos aparatos no se pierde lo de ninguno', () => {
    const aqui = l({ juegos: { x: 5, y: 5 }, nombre: 'Viejo', cambiada: 5 })
    const alli = l({ juegos: { x: -8, z: 7 }, nombre: 'Nuevo', cambiada: 9 })
    for (const r of [juntar(aqui, alli), juntar(alli, aqui)]) {
      expect(r.nombre).toBe('Nuevo')
      expect(juegosDe(r).sort()).toEqual(['y', 'z'])
    }
    // Borrada allí después: aquí también. Y una cambiada aquí después de borrarse allí, sigue
    expect(juntar(aqui, l({ borrada: true, cambiada: 9 }))).toMatchObject({ borrada: true, juegos: {} })
    expect(juntar(l({ cambiada: 12, juegos: { x: 5 } }), l({ borrada: true, cambiada: 9 }))).toMatchObject({ juegos: { x: 5 } })
  })

  it('lo que ya se tiene no cuenta como cambio', () => {
    const aqui = l({ juegos: { x: 5, y: 6 } })
    expect(queLlegan([aqui], [l({ juegos: { y: 6, x: 5 } })])).toEqual([])
    expect(queLlegan([aqui], [l({ id: 'b' })])).toHaveLength(1)
  })

  it('de una copia dañada, solo lo que vale', () => {
    const vale = (id: unknown) => typeof id === 'string' && id.length === 1
    expect(leerListas([{ id: 'a', nombre: ' A ', juegos: { x: 1, largo: 2, y: 'z' } }, { id: 'b', nombre: '' }, null, { id: '../c', nombre: 'c', juegos: {} }], vale)).toEqual([{ id: 'a', nombre: 'A', juegos: { x: 1 }, creada: 0, cambiada: 0 }])
    expect(leerListas('no', vale)).toEqual([])
  })
})
