import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { _reiniciarConexion, guardarJuego, listarFuera, listarPlan, ponerFuera, ponerPlan, type DatosCritica, type Juego, type JuegoFuera, type JuegoPlan } from './almacen'
import { importarCopia, prepararCopia } from './copias'
import { cambiarEstado } from './diario'
import { anadirAlPlan, apuntarFuera, guardarDelPlan, terminarDelPlan } from './enElPlan'
import { pasarALaApp, pendientesEnLaApp } from './pendientes'
import { anoDelPlan, mover, pasarDeAno, planificar, ritmoReal, ritmoValido, textoAlDia, textoDia, textoHorasPlan, type DatosPlan } from './plan'

const id = (c: string) => c.repeat(40)
const dia = (a: number, m: number, d: number, h = 0) => new Date(a, m - 1, d, h).getTime()
const p = (c: string, x: Partial<JuegoPlan> = {}): JuegoPlan => ({ clave: `${x.ano ?? 2027}:${id(c)}`, ano: 2027, id: id(c), nombre: c.toUpperCase(), sistema: 'psx', orden: c.charCodeAt(0), anadido: dia(2026, 12, 31), cambiado: 1, ...x })
const horas = (o: Record<string, number>) => new Map(Object.entries(o).map(([c, historia]): [string, DatosCritica] => [id(c), { id: id(c), fecha: 1, historia }]))
const base = (x: Partial<DatosPlan>): DatosPlan => ({ plan: [], ano: 2027, ritmo: { semana: 1, finde: 1 }, juegos: [], fuera: [], diario: [], critica: new Map(), sesiones: [], ahora: dia(2026, 12, 31, 12), ...x })
const juego = (c: string, x: Partial<Juego> = {}): Juego => ({ id: id(c), nombre: c.toUpperCase(), sistema: 'psx', titulo: '', nombreFichero: 'x', tam: 1, anadido: 1, ...x }) as Juego

describe('el reparto por meses', () => {
  it('uno detrás de otro, y el que no cabe en un mes sigue en el siguiente', () => {
    const r = planificar(base({ plan: [p('a'), p('b')], critica: horas({ a: 40, b: 10 }) }))
    expect(r.meses[0]).toMatchObject({ horas: 31, disponibles: 31, estado: 'futuro' })
    expect(r.meses[0].partes.map((x) => [x.juego.p.nombre, x.horas, x.empieza, x.acaba])).toEqual([['A', 31, true, false]])
    expect(r.meses[1].partes.map((x) => [x.juego.p.nombre, x.horas, x.empieza, x.acaba])).toEqual([['A', 9, false, true], ['B', 10, true, true]])
    expect(r.todos.map((j) => textoDia(j.acaba!, 2027))).toEqual(['9 de febrero', '19 de febrero'])
    expect([r.faltan, r.disponibles, r.libres, r.noCaben.length]).toEqual([50, 365, 315, 0])
  })

  it('las horas de entre semana y las del fin de semana', () => {
    // El 1 de enero de 2027 es viernes
    const r = planificar(base({ plan: [p('a')], critica: horas({ a: 6 }), ritmo: { semana: 0, finde: 2 } }))
    expect([textoDia(r.todos[0].empieza!, 2027), textoDia(r.todos[0].acaba!, 2027)]).toEqual(['2 de enero', '9 de enero'])
    expect(r.meses[0].disponibles).toBe(20)
  })

  it('el que tiene mes no empieza antes, y los demás llenan el hueco', () => {
    const r = planificar(base({ plan: [p('a', { mes: 3 }), p('b'), p('c', { mes: 11 })], critica: horas({ a: 10, b: 20, c: 5 }) }))
    expect(r.todos.map((j) => textoDia(j.empieza!, 2027))).toEqual(['1 de marzo', '1 de enero', '1 de noviembre'])
    expect(r.meses.map((m) => m.partes.length)).toEqual([1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0])
  })

  it('lo que no da tiempo, con cuándo se acabaría', () => {
    const r = planificar(base({ plan: [p('a'), p('b')], critica: horas({ a: 300, b: 100 }) }))
    expect(r.noCaben.map((j) => [j.p.nombre, textoDia(j.acaba!, 2027)])).toEqual([['B', '4 de febrero de 2028']])
    expect(r.libres).toBeCloseTo(0)
    expect(r.harianFalta).toBeCloseTo(400 / 365)
    // Uno que no se acabaría nunca no se queda contando
    expect(planificar(base({ plan: [p('a', { horas: 2000 })], ritmo: { semana: 0.25, finde: 0 } })).noCaben[0].acaba).toBeUndefined()
  })

  it('en mitad del año cuenta desde hoy, y descuenta lo jugado', () => {
    const r = planificar(base({ plan: [p('a')], critica: horas({ a: 10 }), ahora: dia(2027, 6, 21, 22), juegos: [juego('a')], sesiones: [{ juegoId: id('a'), nombre: 'A', sistema: 'psx', inicio: 1, fin: 2, ms: 4 * 3_600_000 }] }))
    expect(r.todos[0]).toMatchObject({ jugadas: 4, faltan: 6 })
    expect([textoDia(r.todos[0].empieza!, 2027), textoDia(r.todos[0].acaba!, 2027)]).toEqual(['21 de junio', '26 de junio'])
    expect(r.meses.map((m) => m.estado).slice(4, 7)).toEqual(['pasado', 'en curso', 'futuro'])
    expect(r.meses[5].disponibles).toBe(10)
  })

  it('sin horas, sin ritmo y con más jugado de lo que dura', () => {
    const r = planificar(base({ plan: [p('a'), p('b', { horas: 5 })], fuera: [{ id: id('b'), nombre: 'Be', estado: 'jugando', horas: 9, anadido: 1, cambiado: 1 }] }))
    expect(r.sinHoras.map((j) => j.p.nombre)).toEqual(['A'])
    expect(r.meses[0].partes[0]).toMatchObject({ horas: 0, acaba: true, juego: { p: { nombre: 'Be' }, jugadas: 9 } })
    expect(planificar(base({ plan: [p('a')], critica: horas({ a: 5 }), ritmo: { semana: 0, finde: 0 } })).noCaben).toHaveLength(1)
  })

  it('los terminados salen en su mes y ya no ocupan; uno que ya lo estaba se vuelve a jugar', () => {
    const plan = [p('a'), p('b', { otraVez: true }), p('c', { otraVez: true, hecho: dia(2027, 5, 2) })]
    const diario = [{ id: id('a'), nombre: 'A', sistema: 'psx' as const, estado: 'terminado' as const, fecha: dia(2027, 2, 3) }, { id: id('b'), nombre: 'B', sistema: 'psx' as const, estado: 'terminado' as const, fecha: dia(2020, 2, 3) }]
    const r = planificar(base({ plan, diario, critica: horas({ a: 5, b: 5, c: 5 }), ahora: dia(2027, 6, 1) }))
    expect(r.todos.map((j) => j.estado)).toEqual(['terminado', 'por jugar', 'terminado'])
    expect([r.meses[1].hechos.length, r.meses[4].hechos.length, r.faltan]).toEqual([1, 1, 5])
  })

  it('un año que ya ha pasado no reparte nada', () => {
    const r = planificar(base({ plan: [p('a')], critica: horas({ a: 5 }), ahora: dia(2028, 1, 1) }))
    expect([r.pasado, r.disponibles, r.harianFalta, r.meses.some((m) => m.partes.length > 0)]).toEqual([true, 0, 0, false])
  })
})

it('el orden, el paso de año y el año que se abre', () => {
  const plan = [p('a'), p('b'), p('c', { mes: 2 }), p('d')]
  const todos = new Set(plan.map((x) => x.clave))
  const [x, y] = mover(plan, plan[3].clave, -1, todos, 9)
  // Entre los que no tienen mes: pasa por delante de B, no de C
  expect([x.nombre, x.orden, y.nombre, y.orden]).toEqual(['D', plan[1].orden, 'B', plan[3].orden])
  expect(mover(plan, plan[0].clave, -1, todos, 9)).toEqual([])
  const r = planificar(base({ plan, critica: horas({ a: 500, c: 300 }) }))
  const { poner, quitar } = pasarDeAno(r.noCaben, plan, 2028, 9)
  expect(quitar).toHaveLength(2)
  expect(poner.map((j) => [j.clave, j.mes, j.orden])).toEqual([[`2028:${id('a')}`, undefined, 1], [`2028:${id('c')}`, undefined, 2]])
  expect([anoDelPlan([], dia(2026, 12, 31)), anoDelPlan([p('a', { ano: 2026 })], dia(2026, 12, 31)), anoDelPlan([], dia(2027, 3, 1))]).toEqual([2027, 2026, 2027])
})

it('lo que se juega de verdad y los textos', () => {
  const ahora = dia(2027, 1, 31, 12)
  const s = (d: number, h: number) => ({ juegoId: id('a'), nombre: 'A', sistema: 'psx' as const, inicio: dia(2027, 1, d, 20), fin: dia(2027, 1, d, 23), ms: h * 3_600_000 })
  // Del 1 al 30 de enero de 2027 hay 21 días de lunes a viernes y 9 de fin de semana
  expect(ritmoReal([s(4, 21), s(9, 18), s(31, 50)], ahora)).toEqual({ semana: 1, finde: 2 })
  expect(ritmoReal([], ahora)).toBeNull()
  expect(ritmoValido({ semana: NaN, finde: 40 })).toEqual({ semana: 1, finde: 12 })
  expect([textoAlDia(1.25), textoAlDia(0.5), textoAlDia(2), textoAlDia(0)]).toEqual(['1 h 15 min', '30 min', '2 h', 'Nada'])
  expect([textoHorasPlan(7.5), textoHorasPlan(38.2), textoHorasPlan(0.5), textoHorasPlan(0)]).toEqual(['7,5 h', '38 h', '30 min', '0 h'])
})

describe('lo que se guarda', () => {
  beforeEach(
    () =>
      new Promise<void>((resolver) => {
        _reiniciarConexion()
        const q = indexedDB.deleteDatabase('puchiemulator')
        q.onsuccess = q.onerror = q.onblocked = () => resolver()
      }),
  )
  const fuera: JuegoFuera = { id: id('f'), nombre: 'Xenogears', estado: 'pendiente', anadido: 1, cambiado: 1 }

  it('se añade una vez, se termina y se deshace', async () => {
    await guardarJuego(juego('a'))
    await anadirAlPlan([juego('a')], 2027)
    await anadirAlPlan([juego('a')], 2027)
    const [uno] = await listarPlan()
    expect(await listarPlan()).toHaveLength(1)
    await Promise.all([guardarDelPlan(uno, { mes: 3 })])
    await guardarDelPlan(uno, { horas: 7 })
    expect((await listarPlan())[0]).toMatchObject({ mes: 3, horas: 7 })
    const previsto = { p: uno, jugadas: 0, faltan: 1, estado: 'por jugar' as const, cabe: true }
    const deshacer = await terminarDelPlan(previsto, juego('a'), undefined)
    expect((await cambiarEstado(id('a'), 'terminado')).entrada).toBeTruthy()
    await deshacer()
    await ponerFuera([fuera])
    await (await terminarDelPlan({ ...previsto, p: p('f') }, undefined, fuera))()
    expect(await listarFuera()).toEqual([fuera])
  })

  it('un pendiente de fuera que pasa a la app sigue en el plan', async () => {
    await ponerFuera([fuera])
    await anadirAlPlan([fuera], 2027)
    const suyo = juego('a', { nombre: 'Xenogears' })
    const deshacer = await pasarALaApp(pendientesEnLaApp([fuera], [suyo]).seguros)
    expect(await listarPlan()).toMatchObject([{ clave: `2027:${id('a')}`, id: id('a'), sistema: 'psx' }])
    await deshacer()
    expect(await listarPlan()).toMatchObject([{ clave: `2027:${id('f')}`, id: id('f') }])
  })

  it('los de la app apuntados fuera no se quitan por estar en los dos sitios', async () => {
    const { puestos, deshacer } = await apuntarFuera([juego('a')], undefined, 'pendiente')
    expect(puestos).toMatchObject([{ nombre: 'A', plataforma: 'PlayStation', tambienEnApp: true }])
    expect(pendientesEnLaApp(puestos, [juego('a')])).toEqual({ seguros: [], dudosos: [] })
    await deshacer()
    expect(await listarFuera()).toEqual([])
  })

  it('va en la copia de toda la app, y manda lo más nuevo', async () => {
    await ponerPlan([p('a', { horas: 9, mes: 2, cambiado: 5 }), p('b', { cambiado: 5 })])
    const copia = (await prepararCopia(true, 'x'))!.fichero
    await ponerPlan([p('b', { cambiado: 9, mes: 8 })], [p('a').clave])
    const r = await importarCopia(copia)
    expect((await listarPlan()).map((x) => [x.nombre, x.mes, x.horas])).toEqual([['A', 2, 9], ['B', 8, undefined]])
    await r.deshacerEstadosYNotas()
    expect(await listarPlan()).toHaveLength(1)
  })
})
