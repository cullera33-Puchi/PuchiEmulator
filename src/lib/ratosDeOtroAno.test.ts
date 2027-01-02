import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { _reiniciarConexion, guardarJuego, listarFuera, listarListas, listarPlan, ponerFuera, ponerListas, type JuegoFuera } from './almacen'
import { anadirAlPlan, seguirConRatos } from './enElPlan'
import { conHorasPuestas } from './fuera'
import { borrarLista, crearLista, juntar, queLlegan, vivas } from './listas'
import { pasarALaApp } from './pendientes'
import { ratosDelAnterior, ratosSueltos } from './plan'

const A = 'a'.repeat(40)
const B = 'b'.repeat(40)
const d = (ano: number, mes: number, dia: number) => new Date(ano, mes - 1, dia, 12).getTime()
const horas = async (ano: number, t: number) => ratosSueltos({ plan: await listarPlan(), ano, juegos: [], fuera: await listarFuera(), sesiones: [], ahora: t }).map((x) => x.ano)
const jugar = async (h: number, t: number) => ponerFuera([conHorasPuestas((await listarFuera())[0], h, t)])

beforeEach(
  () =>
    new Promise<void>((resolver) => {
      _reiniciarConexion()
      const p = indexedDB.deleteDatabase('puchiemulator')
      p.onsuccess = p.onerror = p.onblocked = () => resolver()
    }),
)

/** Uno de fuera con 20 horas, en los ratos sueltos de 2027 y jugado 8 más ese año */
async function deFuera(estado: JuegoFuera['estado'] = 'jugando') {
  await ponerFuera([{ id: B, nombre: 'B', estado, horas: 20, anadido: 1, cambiado: 1 }])
  await anadirAlPlan([{ id: B, nombre: 'B' }], 2027, d(2027, 2, 1), true)
  await jugar(28, d(2027, 6, 1))
}

describe('ratos sueltos de un año a otro (v0.233.0)', () => {
  it('no se ofrece seguir en un año que no ha empezado', async () => {
    await deFuera()
    const datos = { plan: await listarPlan(), ano: 2028, juegos: [], fuera: await listarFuera() }
    expect(ratosDelAnterior({ ...datos, ahora: d(2027, 12, 20) }).poner).toEqual([])
    expect(ratosDelAnterior({ ...datos, ahora: d(2028, 1, 1) }).poner).toHaveLength(1)
  })

  it('puesto a mano en el año nuevo, el de antes deja de sumar', async () => {
    await deFuera()
    const deshacer = await anadirAlPlan([{ id: B, nombre: 'B' }], 2028, d(2028, 1, 3), true)
    await jugar(40, d(2028, 3, 1))
    expect([await horas(2027, d(2028, 3, 2)), await horas(2028, d(2028, 3, 2))]).toEqual([[8], [12]])
    await seguirConRatos(2028, d(2028, 3, 2))
    expect([await horas(2027, d(2028, 3, 2)), await horas(2028, d(2028, 3, 2))]).toEqual([[8], [12]])
    await deshacer()
    expect((await listarPlan()).map((p) => [p.ano, p.hasta])).toEqual([[2027, undefined]])
  })

  it('al pasar a la app uno ya cerrado, cada año sigue con sus horas', async () => {
    await deFuera('pendiente')
    await seguirConRatos(2028, d(2028, 1, 3))
    await jugar(40, d(2028, 3, 1))
    const juego = { id: A, nombre: 'B', sistema: 'psx' as const, titulo: '', nombreFichero: 'b', tam: 1, anadido: 1 }
    await guardarJuego(juego)
    await pasarALaApp([{ fuera: (await listarFuera())[0], juego }])
    expect([await horas(2027, d(2028, 3, 2)), await horas(2028, d(2028, 3, 2))]).toEqual([[8], [12]])
  })
})

it('una lista borrada no vuelve porque el otro aparato tenga la hora adelantada', async () => {
  const [MIN, T] = [60_000, 1_800_000_000_000]
  const l = (await crearLista('Verano', [], T))!
  const enOtro = { ...l, juegos: { [A]: T + 6 * MIN } }
  await ponerListas(queLlegan(await listarListas(), [enOtro], true, T + 2 * MIN))
  await borrarLista(l.id, T + 3 * MIN)
  const mia = (await listarListas())[0]
  expect(juntar(enOtro, mia).borrada).toBe(true)
  expect(vivas(queLlegan([mia], [juntar(enOtro, mia)], true))).toEqual([])
})
