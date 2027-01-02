import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  _reiniciarConexion,
  contarPapelera,
  DIAS_PAPELERA,
  guardarEstado,
  leerEstado,
  limpiarPapelera,
  listarPapelera,
  pesoPapelera,
  ponerEstado,
  recuperarEstado,
  resumenEstados,
  tirarEstados,
  vaciarPapelera,
  type Ranura,
} from './almacen'
import { prepararCopia } from './copias'

const MIN = 60_000
const DIA = 86_400_000
const A = 'a'.repeat(40)
const B = 'b'.repeat(40)
const AHORA = new Date(2027, 0, 2, 12).getTime()
const datos = (n: number, largo = 4) => new Uint8Array(largo).fill(n).buffer
const poner = (id: string, ranura: Ranura, n: number, fecha = AHORA, nombre?: string) => ponerEstado({ clave: `${id}:${ranura}`, id, ranura, datos: datos(n), fecha, nombre })
const ranuras = async (id: string) => (await resumenEstados(id)).map((e) => e.ranura).sort()

beforeEach(
  () =>
    new Promise<void>((resolver) => {
      _reiniciarConexion()
      const p = indexedDB.deleteDatabase('puchiemulator')
      p.onsuccess = p.onerror = p.onblocked = () => resolver()
    }),
)

describe('papelera de estados (v0.233.0)', () => {
  it('borrar uno lo pasa a la papelera, y recuperarlo lo deja como estaba', async () => {
    await poner(A, '3', 7, AHORA, 'Antes del jefe')
    await poner(A, '4', 8)
    await poner(B, '3', 9)
    const [clave] = await tirarEstados(A, ['3'], AHORA)
    expect(await ranuras(A)).toEqual(['4'])
    expect(await ranuras(B)).toEqual(['3'])
    expect(await listarPapelera(A)).toMatchObject([{ ranura: '3', nombre: 'Antes del jefe', motivo: 'borrado', tirado: AHORA, bytes: 4 }])
    expect([await contarPapelera(A), await contarPapelera(B), await pesoPapelera()]).toEqual([1, 0, 4])
    expect(await recuperarEstado(clave)).toBe('3')
    const e = (await leerEstado(A, '3'))!
    expect(e).toEqual({ clave: `${A}:3`, id: A, ranura: '3', datos: datos(7), fecha: AHORA, nombre: 'Antes del jefe' })
    expect(await contarPapelera(A)).toBe(0)
    expect(await recuperarEstado(clave)).toBeUndefined()
  })

  it('con su ranura ocupada va a una libre, con un nombre que dice de dónde viene; sin sitio, se queda en la papelera', async () => {
    await poner(A, 'rapida', 1)
    await poner(A, 'auto', 2)
    const claves = await tirarEstados(A, undefined, AHORA)
    expect(claves).toHaveLength(2)
    await poner(A, 'rapida', 3)
    expect(await recuperarEstado(claves.find((k) => k.includes(':rapida:'))!)).toBe('1')
    expect(await recuperarEstado(claves.find((k) => k.includes(':auto:'))!)).toBe('2')
    expect((await leerEstado(A, '1'))?.nombre).toBe('Guardado rápido de antes')
    expect((await leerEstado(A, '2'))?.nombre).toBe('Donde lo dejaste')
    expect(await leerEstado(A, 'auto')).toBeUndefined()
    const [k] = await tirarEstados(A, ['1'], AHORA)
    for (const r of ['1', '3', '4', '5', '6', '7', '8', '9'] as const) await poner(A, r, 5)
    expect(await recuperarEstado(k)).toBeNull()
    expect(await contarPapelera(A)).toBe(1)
  })

  it('guardar encima aparta el de antes solo si era de hace rato, y como mucho tres por juego', async () => {
    const guardar = (n: number, t: number, ranura: Ranura = 'rapida') => guardarEstado({ id: A, ranura, datos: datos(n), fecha: t })
    await guardar(1, AHORA)
    await guardar(2, AHORA + 5 * MIN)
    expect(await contarPapelera(A)).toBe(0)
    await guardar(3, AHORA + 60 * MIN)
    expect((await listarPapelera(A)).map((e) => [e.motivo, e.fecha])).toEqual([['pisado', AHORA + 5 * MIN]])
    for (let i = 2; i < 7; i++) await guardar(i + 2, AHORA + i * 60 * MIN)
    expect((await listarPapelera(A)).map((e) => e.fecha)).toEqual([5, 4, 3].map((h) => AHORA + h * 60 * MIN))
    // El punto donde se deja el juego se guarda a cada rato: ese no
    await guardar(1, AHORA, 'auto')
    await guardar(2, AHORA + DIA, 'auto')
    expect((await listarPapelera(A)).every((e) => e.ranura === 'rapida')).toBe(true)
  })

  it('a los siete días se van solos, y al llenarse, lo más antiguo', async () => {
    await poner(A, '1', 1)
    await tirarEstados(A, ['1'], AHORA)
    expect(await limpiarPapelera(AHORA + DIAS_PAPELERA * DIA)).toBe(0)
    expect(await limpiarPapelera(AHORA + DIAS_PAPELERA * DIA + 1)).toBe(1)
    // 150 MB cada uno: caben dos
    const grande = new ArrayBuffer(150e6)
    for (const [i, r] of (['1', '2', '3'] as const).entries()) {
      await ponerEstado({ clave: `${A}:${r}`, id: A, ranura: r, datos: grande, fecha: AHORA })
      await tirarEstados(A, [r], AHORA + i)
    }
    expect((await listarPapelera(A)).map((e) => e.ranura)).toEqual(['3', '2'])
    await vaciarPapelera(B)
    expect(await contarPapelera(A)).toBe(2)
    await vaciarPapelera()
    expect(await pesoPapelera()).toBe(0)
  })

  it('dos recuperados a la vez van cada uno a su ranura', async () => {
    await poner(A, 'rapida', 1)
    await poner(A, '3', 2)
    const claves = await tirarEstados(A, undefined, AHORA)
    await poner(A, 'rapida', 8)
    await poner(A, '3', 9)
    expect((await Promise.all(claves.map(recuperarEstado))).sort()).toEqual(['1', '2'])
    expect(await ranuras(A)).toEqual(['1', '2', '3', 'rapida'])
    expect(await contarPapelera(A)).toBe(0)
  })

  it('si no caben todos los borrados de una vez, se quedan los guardados más tarde', async () => {
    const grande = new ArrayBuffer(150e6)
    for (const [i, r] of (['rapida', '1', '2', '9'] as const).entries()) await ponerEstado({ clave: `${A}:${r}`, id: A, ranura: r, datos: grande, fecha: AHORA - i })
    await tirarEstados(A, undefined, AHORA)
    expect((await listarPapelera(A)).map((e) => e.ranura).sort()).toEqual(['1', 'rapida'])
  })

  it('con el iPhone lleno, una partida o un estado nuevos mandan sobre la papelera', async () => {
    await poner(A, '1', 1)
    await tirarEstados(A, ['1'], AHORA)
    await poner(A, 'rapida', 2, AHORA - DIA)
    const put = IDBObjectStore.prototype.put
    let veces = 0
    // No cabe nada mientras haya algo en la papelera
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, v: unknown, k?: IDBValidKey) {
      if (veces++ < 2) throw new DOMException('x', 'QuotaExceededError')
      return put.call(this, v, k)
    }
    try {
      await guardarEstado({ id: A, ranura: 'rapida', datos: datos(3), fecha: AHORA })
    } finally {
      IDBObjectStore.prototype.put = put
    }
    expect(new Uint8Array((await leerEstado(A, 'rapida'))!.datos)[0]).toBe(3)
    expect(await contarPapelera(A)).toBe(0)
  })

  it('no va en la copia: lo borrado no vuelve al recuperarla', async () => {
    await poner(A, '1', 1)
    await poner(A, '2', 2)
    await tirarEstados(A, ['1'], AHORA)
    expect((await prepararCopia(true, 'x'))!.estados).toBe(1)
  })
})
