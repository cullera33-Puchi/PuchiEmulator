import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { beforeEach, describe, expect, it } from 'vitest'
import { _reiniciarConexion, listarListas, type ListaJuegos } from './almacen'
import { borrarLista, cambiarEnLista, crearLista, juegosDe, juntar, leerListas, queLlegan, renombrarLista, unirIguales, vivas } from './listas'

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

  it('borrada en un aparato y con un juego puesto después en el otro, sigue en los dos', () => {
    const viva = l({ juegos: { x: 5, y: 20 } })
    const borrada = l({ borrada: true, cambiada: 10 })
    const r = juntar(viva, borrada)
    expect(r).toMatchObject({ cambiada: 11, juegos: { x: 5, y: 20 } })
    expect(r.borrada).toBeUndefined()
    expect(juntar(borrada, viva)).toEqual(r)
    // Y al que la borró le llega viva
    expect(queLlegan([borrada], [r])).toEqual([r])
  })

  it('dos con el mismo nombre, hechas en cada aparato, quedan en una, igual en los dos', async () => {
    const [a, b] = [l({ id: 'a', juegos: { x: 5 } }), l({ id: 'b', nombre: 'CORTOS', juegos: { y: 6 } })]
    for (const r of [queLlegan([a], [b]), queLlegan([b], [a])]) {
      const todas = new Map([a, b, ...r].map((x) => [x.id, x]))
      expect(vivas([...todas.values()])).toMatchObject([{ id: 'a', juegos: { x: 5, y: 6 } }])
      expect(todas.get('b')).toMatchObject({ borrada: true, juegos: {} })
    }
    expect(unirIguales([a, { ...b, nombre: 'Otra' }])).toEqual([a, { ...b, nombre: 'Otra' }])
    // También al ponerle a una el nombre de otra
    const [c, d] = [(await crearLista('Uno', ['x'], 1))!, (await crearLista('Dos', ['y'], 2))!]
    await renombrarLista(d.id, 'uno', 3)
    const quedan = vivas(await listarListas())
    expect(quedan).toHaveLength(1)
    expect([c.id, d.id]).toContain(quedan[0].id)
    expect(juegosDe(quedan[0]).sort()).toEqual(['x', 'y'])
  })

  it('con el reloj de un aparato adelantado, lo último que se hace aquí es lo que vale', async () => {
    const a = (await crearLista('Cortos', [], 1))!
    await cambiarEnLista(a.id, ['x'], true, 50)
    const r = (await cambiarEnLista(a.id, ['x'], false, 40))!
    expect(juegosDe(juntar(r, { ...r, juegos: { x: 50 } }))).toEqual([])
  })

  it('una copia elegida por el usuario devuelve la lista que se borró aquí; lo que llega del otro aparato, no', () => {
    const borrada = l({ borrada: true, cambiada: 30 })
    const copia = l({ juegos: { x: 5 } })
    expect(queLlegan([borrada], [copia])).toEqual([])
    expect(queLlegan([borrada], [copia], false, 40)).toEqual([{ ...copia, cambiada: 40 }])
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
