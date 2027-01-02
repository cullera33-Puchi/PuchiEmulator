import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { _reiniciarConexion, guardarJuego, leerNota, listarFuera, listarPlan, ponerFuera, ponerPlan, type DatosCritica, type Juego, type JuegoFuera, type JuegoPlan } from './almacen'
import { importarCopia, prepararCopia } from './copias'
import { cambiarEstado } from './diario'
import { anadirAlPlan, apuntarFuera, cambiarASuelto, crearParaPlan, guardarDeFuera, guardarDelPlan, seguirConRatos, terminarDelPlan } from './enElPlan'
import type { SesionJuego } from './estadisticas'
import { conHorasPuestas, horasDelMes } from './fuera'
import { pasarALaApp, pendientesEnLaApp } from './pendientes'
import { anoDelPlan, leTocan, mover, pasarDeAno, planificar, porPlataforma, ratosSueltos, ritmoReal, ritmoValido, textoAlDia, textoDia, textoHorasPlan, type DatosPlan } from './plan'

const id = (c: string) => c.repeat(40)
const dia = (a: number, m: number, d: number, h = 0) => new Date(a, m - 1, d, h).getTime()
const p = (c: string, x: Partial<JuegoPlan> = {}): JuegoPlan => ({ clave: `${x.ano ?? 2027}:${id(c)}`, ano: 2027, id: id(c), nombre: c.toUpperCase(), sistema: 'psx', orden: c.charCodeAt(0), anadido: dia(2026, 12, 31), cambiado: 1, ...x })
const horas = (o: Record<string, number>) => new Map(Object.entries(o).map(([c, historia]): [string, DatosCritica] => [id(c), { id: id(c), fecha: 1, historia }]))
const base = (x: Partial<DatosPlan>): DatosPlan => ({ plan: [], ano: 2027, ritmo: { semana: 1, finde: 1, aLaVez: 1 }, juegos: [], fuera: [], diario: [], critica: new Map(), sesiones: [], ahora: dia(2026, 12, 31, 12), ...x })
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

  it('dos a la vez, a partes iguales, y al acabar uno entra el siguiente', () => {
    const r = planificar(base({ plan: [p('a'), p('b'), p('c')], critica: horas({ a: 5, b: 20, c: 10 }), ritmo: { semana: 1, finde: 1, aLaVez: 2 } }))
    // A y B, media hora cada uno: A acaba el día 10 y C empieza el 11
    expect(r.todos.map((j) => [textoDia(j.empieza!, 2027), textoDia(j.acaba!, 2027)])).toEqual([['1 de enero', '10 de enero'], ['1 de enero', '4 de febrero'], ['11 de enero', '30 de enero']])
    expect(r.meses[0].partes.map((x) => [x.juego.p.nombre, x.horas, x.empieza, x.acaba])).toEqual([['A', 5, true, true], ['B', 16, true, false], ['C', 10, true, true]])
    expect(r.meses[1].partes.map((x) => [x.juego.p.nombre, x.horas, x.empieza, x.acaba])).toEqual([['B', 4, false, true]])
    expect([r.meses[0].horas, r.meses[1].horas, r.libres]).toEqual([31, 4, 330])
  })

  it('a la vez: lo que sobra de un día es para el otro, y nunca más horas de las que hay', () => {
    const r = planificar(base({ plan: [p('a'), p('b'), p('c'), p('d', { mes: 1 })], critica: horas({ a: 1, b: 1.5, c: 0.25, d: 40 }), ritmo: { semana: 3, finde: 3, aLaVez: 3 } }))
    // El de enero entra el primero. Una hora cada uno; al acabar A, C entra al día siguiente
    expect(r.todos.map((j) => textoDia(j.empieza!, 2027))).toEqual(['1 de enero', '1 de enero', '2 de enero', '1 de enero'])
    expect(r.todos.map((j) => textoDia(j.acaba!, 2027))).toEqual(['1 de enero', '2 de enero', '2 de enero', '15 de enero'])
    expect(r.meses[0].horas).toBeCloseTo(42.75)
    // El que tiene mes entra ese mes, y B espera a que acabe para no ir a tres: mientras, A lleva sus horas
    const q = planificar(base({ plan: [p('a'), p('b'), p('c', { mes: 2 })], critica: horas({ a: 40, b: 60, c: 5 }), ritmo: { semana: 1, finde: 1, aLaVez: 2 } }))
    expect(q.todos.map((j) => [textoDia(j.empieza!, 2027), textoDia(j.acaba!, 2027)])).toEqual([['1 de enero', '18 de febrero'], ['11 de febrero', '15 de abril'], ['1 de febrero', '10 de febrero']])
    expect(q.meses[1].partes.map((x) => [x.juego.p.nombre, Math.round(x.horas)])).toEqual([['A', 9], ['C', 5], ['B', 14]])
    // Con uno detrás de otro, el que ya va comparte los días con los de un mes, que se esperan entre ellos
    const u = planificar(base({ plan: [p('a'), p('b', { mes: 2 }), p('c', { mes: 2 })], critica: horas({ a: 100, b: 10, c: 10 }) }))
    expect(u.todos.map((j) => [textoDia(j.empieza!, 2027), textoDia(j.acaba!, 2027)])).toEqual([['1 de enero', '30 de abril'], ['1 de febrero', '20 de febrero'], ['21 de febrero', '12 de marzo']])
    // Lo mismo en total, vayan como vayan
    for (const aLaVez of [1, 2, 3]) {
      const x = planificar(base({ plan: ['a', 'b', 'c', 'd', 'e'].map((c) => p(c)), critica: horas({ a: 33.3, b: 7.1, c: 81, d: 0.4, e: 250 }), ritmo: { semana: 0.75, finde: 2.25, aLaVez } }))
      expect(Math.max(...x.todos.map((j) => j.acaba!))).toBe(dia(2027, 11, 12))
      expect(x.meses.reduce((n, m) => n + m.horas, 0)).toBeCloseTo(371.8)
      for (const m of x.meses) expect(m.horas).toBeLessThanOrEqual(m.disponibles + 1e-6)
    }
  })

  it('a final de mes no empieza uno para un rato: las horas son para el que ya va o se quedan libres', () => {
    const dos = { semana: 1, finde: 1, aLaVez: 2 }
    // A y B, media hora cada uno: A acaba el 28 y a C le tocarían 1,5 h en enero
    const r = planificar(base({ plan: [p('a'), p('b'), p('c')], critica: horas({ a: 14, b: 40, c: 10 }), ritmo: dos }))
    expect(r.meses[0].partes.map((x) => [x.juego.p.nombre, x.horas])).toEqual([['A', 14], ['B', 17]])
    expect(textoDia(r.todos[2].empieza!, 2027)).toBe('1 de febrero')
    // Con 3 h o más, sí empieza
    expect(planificar(base({ plan: [p('a'), p('b'), p('c')], critica: horas({ a: 12.5, b: 40, c: 10 }), ritmo: dos })).meses[0].partes.map((x) => [x.juego.p.nombre, x.horas])).toEqual([['A', 12.5], ['B', 15.5], ['C', 3]])
    // Sin otro que las aproveche, el hueco se queda libre; uno que se acaba en él sí entra
    const s = planificar(base({ plan: [p('a'), p('b')], critica: horas({ a: 29, b: 10 }) }))
    expect(s.meses[0]).toMatchObject({ horas: 29, disponibles: 31 })
    expect([textoDia(s.todos[1].empieza!, 2027), s.libres]).toEqual(['1 de febrero', 326])
    expect(planificar(base({ plan: [p('a'), p('b')], critica: horas({ a: 29, b: 2 }) })).meses[0].partes).toHaveLength(2)
    // El que el usuario ha puesto en ese mes empieza ese mes
    expect(planificar(base({ plan: [p('a', { mes: 1 }), p('b', { mes: 1 })], critica: horas({ a: 29, b: 10 }) })).meses[0].partes.map((x) => x.horas)).toEqual([29, 2])
    // Lo que ya se está jugando no espera, aunque hoy sea casi final de mes, y con muy pocas horas al mes también se empieza
    expect(planificar(base({ plan: [p('a')], critica: horas({ a: 20 }), ahora: dia(2027, 1, 30, 9) })).meses[0].partes.map((x) => x.horas)).toEqual([2])
    expect(planificar(base({ plan: [p('a'), p('b')], critica: horas({ a: 3, b: 3 }), ritmo: { semana: 0, finde: 0.25, aLaVez: 1 } })).noCaben).toHaveLength(0)
    expect([leTocan(10, 20, []), leTocan(10, 20, [40]), leTocan(10, 20, [1, 40]), leTocan(10, 2, [40])]).toEqual([10, 5, 4.5, 2])
  })

  it('ningún juego se queda con un rato suelto en un mes ni se corta, con planes al azar', () => {
    let s = 7
    const azar = (n: number) => {
      s = (s + 0x6d2b79f5) | 0
      let t = Math.imul(s ^ (s >>> 15), 1 | s)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) % n
    }
    for (let v = 0; v < 150; v++) {
      const c = [...'abcdefghij'].slice(0, 3 + azar(8))
      const r = planificar(base({ plan: c.map((x) => p(x, azar(3) ? {} : { mes: 1 + azar(12) })), critica: horas(Object.fromEntries(c.map((x) => [x, 1 + azar(60)]))), ritmo: { semana: 1 + azar(3) * 0.5, finde: 1 + azar(3), aLaVez: 1 + azar(3) } }))
      for (const m of r.meses) {
        expect(m.horas).toBeLessThan(m.disponibles + 1e-6)
        // Solo el que se acaba, el que viene de antes o el del mes elegido
        for (const x of m.partes) if (x.empieza && !x.acaba && !x.juego.p.mes) expect(x.horas).toBeGreaterThan(3 - 1e-6)
      }
      for (const j of r.todos) {
        const suyos = r.meses.filter((m) => m.partes.some((x) => x.juego === j)).map((m) => m.mes)
        if (suyos.length) expect(suyos).toEqual(Array.from({ length: suyos.at(-1)! - suyos[0] + 1 }, (_, i) => suyos[0] + i))
      }
      for (const j of r.todos) if (j.cabe) expect(r.meses.flatMap((m) => m.partes).reduce((n, x) => (x.juego === j ? n + x.horas : n), 0)).toBeCloseTo(j.faltan, 5)
    }
  })

  it('del tirón: uno que empieza no se queda un mes sin jugar', () => {
    const dos = { semana: 1, finde: 1, aLaVez: 2 }
    // Lo que vio el usuario: uno largo empezaba en mayo, los de junio lo echaban y acababa en julio
    const plan = [p('z', { mes: 5 }), p('w'), p('v'), p('m', { mes: 6 }), p('n', { mes: 6 })]
    const r = planificar(base({ plan, critica: horas({ z: 15, w: 29, v: 9, m: 14, n: 14 }), ritmo: dos, ahora: dia(2027, 5, 1) }))
    const de = (n: string) => r.meses.filter((m) => m.partes.some((x) => x.juego.p.nombre === n)).map((m) => m.mes)
    // V, que es corto, cabe en el hueco de mayo; W espera a julio
    expect(['Z', 'V', 'M', 'N', 'W'].map(de)).toEqual([[5], [5], [6], [6], [7]])
    // Con los de un mes ocupando los dos sitios todo el año, empieza igual y durante ese tiempo van tres
    const todos = Array.from({ length: 22 }, (_, i) => p(String.fromCharCode(97 + i), { mes: 2 + (i >> 1) }))
    const q = planificar(base({ plan: [p('z'), ...todos], critica: horas({ z: 60, ...Object.fromEntries(todos.map((x) => [x.nombre.toLowerCase(), 13])) }), ritmo: dos }))
    expect(q.todos.map((j) => j.p.nombre).at(-1)).toBe('Z')
    expect(textoDia(q.todos.at(-1)!.empieza!, 2027)).toBe('1 de enero')
    expect(q.meses[1].partes.map((x) => x.juego.p.nombre)).toEqual(['Z', 'A', 'B'])
    // Uno al que le quedan unos días acaba antes de que entre el de ese mes
    const u = planificar(base({ plan: [p('a'), p('b', { mes: 2 })], critica: horas({ a: 34, b: 10 }) }))
    expect(u.todos.map((j) => [textoDia(j.empieza!, 2027), textoDia(j.acaba!, 2027)])).toEqual([['1 de enero', '3 de febrero'], ['4 de febrero', '13 de febrero']])
  })

  it('las horas de cada mes y las del año, por plataforma', () => {
    const plan = [p('a'), p('b', { sistema: undefined, plataforma: 'PC' }), p('c', { sistema: 'gb' }), p('d', { sistema: 'gbc' })]
    const r = planificar(base({ plan, critica: horas({ a: 4, b: 20, c: 3, d: 2 }), diario: [{ id: id('d'), nombre: 'D', sistema: 'gbc', estado: 'terminado', fecha: dia(2027, 1, 2) }], sesiones: [{ juegoId: id('d'), nombre: 'D', sistema: 'gbc', inicio: 1, fin: 2, ms: 1.5 * 3_600_000 }] }))
    expect(porPlataforma(r.meses.slice(0, 1))).toEqual([{ nombre: 'PC', horas: 20 }, { nombre: 'Game Boy y Game Boy Color', horas: 4.5 }, { nombre: 'PlayStation', horas: 4 }])
    expect(porPlataforma(r.meses.slice(1))).toEqual([])
  })

  it('las del año por plataforma cuentan también lo ya jugado de los que siguen a medias, solo de ese año (v0.214.0)', () => {
    const s = (c: string, inicio: number, h: number) => ({ juegoId: id(c), nombre: c, sistema: 'psx' as const, inicio, fin: inicio + h * 3_600_000, ms: h * 3_600_000 })
    const r = planificar(base({ plan: [p('a')], critica: horas({ a: 100 }), sesiones: [s('a', dia(2026, 5, 1), 10), s('a', dia(2027, 2, 1), 60)], ahora: dia(2027, 6, 1) }))
    expect(porPlataforma(r.meses, r.todos)).toEqual([{ nombre: 'PlayStation', horas: 90 }])
  })

  it('de fuera y sin fecha, volver a jugarlo no se da por hecho al retocar su ficha (v0.214.0)', () => {
    const x: JuegoFuera = { id: id('a'), nombre: 'A', estado: 'terminado', anadido: 1, cambiado: dia(2027, 1, 2) }
    const con = (f: Partial<JuegoFuera>) => planificar(base({ plan: [p('a', { sistema: undefined, otraVez: true })], fuera: [{ ...x, ...f }], critica: horas({ a: 20 }), ahora: dia(2027, 1, 5) })).todos[0]
    expect(con({})).toMatchObject({ estado: 'por jugar', faltan: 20 })
    expect(con({ fecha: dia(2027, 1, 4) }).estado).toBe('terminado')
  })

  it('las horas de entre semana y las del fin de semana', () => {
    // El 1 de enero de 2027 es viernes
    const r = planificar(base({ plan: [p('a')], critica: horas({ a: 6 }), ritmo: { semana: 0, finde: 2, aLaVez: 1 } }))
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
    expect(planificar(base({ plan: [p('a', { horas: 2000 })], ritmo: { semana: 0.25, finde: 0, aLaVez: 1 } })).noCaben[0].acaba).toBeUndefined()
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
    expect(planificar(base({ plan: [p('a')], critica: horas({ a: 5 }), ritmo: { semana: 0, finde: 0, aLaVez: 1 } })).noCaben).toHaveLength(1)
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
  const r = planificar(base({ plan, critica: horas({ a: 500, c: 340 }) }))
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
  expect(ritmoValido({ semana: NaN, finde: 40 })).toEqual({ semana: 1, finde: 12, aLaVez: 2 })
  expect([0, 2.6, 9, NaN].map((aLaVez) => ritmoValido({ aLaVez }).aLaVez)).toEqual([1, 3, 3, 2])
  expect([textoAlDia(1.25), textoAlDia(0.5), textoAlDia(2), textoAlDia(0)]).toEqual(['1 h 15 min', '30 min', '2 h', 'Nada'])
  expect([textoHorasPlan(7.5), textoHorasPlan(38.2), textoHorasPlan(0.5), textoHorasPlan(0)]).toEqual(['7,5 h', '38 h', '30 min', '0 h'])
})

describe('cómo va el mes en curso (v0.211.0)', () => {
  const jugada = (c: string, d: number, h: number): SesionJuego => ({ juegoId: id(c), nombre: 'x', sistema: 'psx', inicio: dia(2027, 1, d, 20), fin: dia(2027, 1, d, 20) + 1, ms: h * 3_600_000 })
  const ritmo = { semana: 1, finde: 1, aLaVez: 1 }
  const marcha = (x: Partial<DatosPlan>) => planificar(base({ ritmo, plan: [p('a'), p('b')], critica: horas({ a: 20, b: 40 }), ahora: dia(2027, 1, 11, 12), ...x })).meses[0].marcha!

  it('lo jugado frente a lo que tocaba hasta ayer: por detrás, al día y por delante', () => {
    const detras = marcha({ sesiones: [jugada('a', 2, 4)] })
    // Del 1 al 10 tocaban diez horas de A; en todo el mes, 20 de A y 11 de B
    expect([detras.meta, detras.tocaban, detras.jugadas, detras.ventaja]).toEqual([31, 10, 4, -6])
    expect(detras.juegos.get(`2027:${id('a')}`)).toEqual({ meta: 20, tocaban: 10, jugadas: 4 })
    expect(detras.juegos.get(`2027:${id('b')}`)).toEqual({ meta: 11, tocaban: 0, jugadas: 0 })
    // Un día de menos es ir al día, y lo de antes de enero no cuenta
    expect(marcha({ sesiones: [jugada('a', 2, 9)] }).ventaja).toBe(0)
    expect(marcha({ sesiones: [jugada('a', 2, 15)] }).ventaja).toBe(5)
    const antes = marcha({ sesiones: [{ ...jugada('a', 1, 5), inicio: dia(2026, 12, 20) }, jugada('a', 3, 10)] })
    expect(antes.juegos.get(`2027:${id('a')}`)).toEqual({ meta: 15, tocaban: 10, jugadas: 10 })
  })

  it('el que se acaba antes de tiempo ahorra lo que le quedaba, y pasarse de lo que dura no adelanta', () => {
    const acabado = marcha({ sesiones: [jugada('a', 5, 12)], diario: [{ id: id('a'), nombre: 'A', sistema: 'psx', estado: 'terminado', fecha: dia(2027, 1, 9) }] })
    // 12 horas de las 20: van 10 días y es como haber hecho 20
    expect([acabado.meta, acabado.jugadas, acabado.ventaja]).toEqual([23, 12, 10])
    expect(marcha({ sesiones: [jugada('a', 5, 30)] })).toMatchObject({ jugadas: 20, ventaja: 10 })
  })

  it('el que se pone a mitad de mes no va con retraso, ni tampoco un plan que empieza ese día', () => {
    const tarde = marcha({ plan: [p('a', { mes: 1, anadido: dia(2027, 1, 9) }), p('b')], sesiones: [jugada('b', 4, 8)] })
    // Hasta el 9, B solo; desde ese día, a medias
    expect(tarde.juegos.get(`2027:${id('a')}`)).toMatchObject({ tocaban: 1 })
    expect(tarde.juegos.get(`2027:${id('b')}`)).toMatchObject({ tocaban: 9 })
    const nuevo = marcha({ plan: [p('a', { anadido: dia(2027, 1, 11, 9) })] })
    expect(nuevo).toMatchObject({ meta: 20, tocaban: 0, ventaja: 0 })
  })

  it('solo en el mes en curso y si había algo que jugar', () => {
    const r = planificar(base({ plan: [p('a')], critica: horas({ a: 20 }), ahora: dia(2027, 2, 3) }))
    expect(r.meses.map((m) => !!m.marcha)).toEqual([false, true, ...Array<boolean>(10).fill(false)])
    expect(planificar(base({ plan: [p('a')], ahora: dia(2027, 2, 3) })).meses[1].marcha).toBeUndefined()
    expect(planificar(base({ plan: [p('a')], critica: horas({ a: 20 }) })).meses.every((m) => !m.marcha)).toBe(true)
  })

  it('de fuera, lo que suben las horas puestas este mes', () => {
    const j: JuegoFuera = { id: id('a'), nombre: 'A', plataforma: 'Nintendo Switch 2', estado: 'jugando', horas: 5, anadido: 1, cambiado: 1 }
    // Se escribe cifra a cifra, y pasa por vacío
    let x = conHorasPuestas(j, undefined, dia(2027, 1, 6))
    for (const n of [1, 11, 13]) x = conHorasPuestas(x, n, dia(2027, 1, 10))
    expect([x.horas, horasDelMes(x, dia(2027, 1, 11)), horasDelMes(x, dia(2027, 2, 1))]).toEqual([13, 8, 0])
    expect(horasDelMes(conHorasPuestas(x, 15, dia(2027, 2, 2)), dia(2027, 2, 3))).toBe(2)
    // Las que se ponen al añadirlo son las de antes
    expect(horasDelMes(conHorasPuestas({ ...j, horas: undefined, anadido: dia(2027, 1, 10) }, 30, dia(2027, 1, 10, 5)), dia(2027, 1, 11))).toBe(0)
    const m = marcha({ plan: [p('a', { sistema: undefined })], fuera: [x], critica: horas({ a: 35 }) })
    expect(m.juegos.get(`2027:${id('a')}`)).toEqual({ meta: 30, tocaban: 10, jugadas: 8 })
    // Puesto en el plan el mismo día 11 con 13 h: lo de antes no cuenta como adelantado (v0.214.0)
    const tarde = planificar(base({ plan: [p('a', { sistema: undefined, anadido: dia(2027, 1, 11), llevaba: 13 })], fuera: [conHorasPuestas(x, 15, dia(2027, 1, 12))], critica: horas({ a: 35 }), ahora: dia(2027, 1, 13) }))
    expect(tarde.meses[0].marcha!.juegos.get(`2027:${id('a')}`)!.jugadas).toBe(2)
  })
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
    const previsto = { p: uno, jugadas: 0, jugadasAno: 0, faltan: 1, estado: 'por jugar' as const, cabe: true }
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
    // Con 12 horas jugadas fuera, y ya terminado una vez en la app
    await ponerFuera([{ ...fuera, horas: 12 }])
    const suyo = juego('a', { nombre: 'Xenogears' })
    const deshacer = await pasarALaApp(pendientesEnLaApp([fuera], [suyo]).seguros)
    expect(await listarPlan()).toMatchObject([{ clave: `2027:${id('a')}`, id: id('a'), sistema: 'psx', horasFuera: 12 }])
    expect(planificar(base({ plan: await listarPlan(), critica: horas({ a: 40 }) })).todos[0]).toMatchObject({ jugadas: 12, faltan: 28 })
    expect((await leerNota(id('a')))?.texto).toBe('Jugado fuera de la app: 12 h')
    await deshacer()
    expect(await listarPlan()).toMatchObject([{ clave: `2027:${id('f')}`, id: id('f') }])
  })

  it('si ya estaba terminado en la app, en el plan es volver a jugarlo (v0.214.0)', async () => {
    await guardarJuego(juego('a', { nombre: 'Xenogears' }))
    await cambiarEstado(id('a'), 'terminado', dia(2025, 3, 3))
    await ponerFuera([fuera])
    await anadirAlPlan([fuera], 2027, dia(2026, 12, 31))
    await pasarALaApp([{ fuera, juego: juego('a', { nombre: 'Xenogears' }) }])
    expect(await listarPlan()).toMatchObject([{ id: id('a'), otraVez: true }])
    // Con nota puesta, se pregunta
    expect(pendientesEnLaApp([{ ...fuera, nota: 8 }], [juego('a', { nombre: 'Xenogears' })])).toMatchObject({ seguros: [], dudosos: [{}] })
  })

  it('los de la app apuntados fuera no se quitan por estar en los dos sitios', async () => {
    const { puestos, deshacer } = await apuntarFuera([juego('a')], undefined, 'pendiente')
    expect(puestos).toMatchObject([{ nombre: 'A', plataforma: 'PlayStation', tambienEnApp: true }])
    expect(pendientesEnLaApp(puestos, [juego('a')])).toEqual({ seguros: [], dudosos: [] })
    await deshacer()
    expect(await listarFuera()).toEqual([])
  })

  it('de ratos sueltos al plan y vuelta, y sigue ahí en la copia (v0.214.0)', async () => {
    await guardarJuego(juego('a'))
    await guardarJuego(juego('f'))
    await anadirAlPlan([juego('a')], 2027)
    await anadirAlPlan([juego('f')], 2027, Date.now(), true)
    const f = async () => (await listarPlan()).find((x) => x.id === id('f'))!
    const copia = (await prepararCopia(true, 'x'))!.fichero
    const deshacer = await cambiarASuelto(await f(), false)
    expect((await f()).suelto).toBeUndefined()
    expect(planificar(base({ plan: await listarPlan() })).todos.map((j) => j.p.nombre)).toEqual(['A', 'F'])
    await deshacer()
    expect(await f()).toMatchObject({ suelto: true })
    await ponerPlan([], (await listarPlan()).map((x) => x.clave))
    await importarCopia(copia)
    expect(await f()).toMatchObject({ suelto: true })
  })

  it('a ratos sueltos solo van las horas del año, también uno puesto antes de saberlas o creado con las suyas (v0.218.0)', async () => {
    const ver = async (ahora: number) => ratosSueltos({ plan: await listarPlan(), ano: 2027, juegos: [juego('a')], fuera: await listarFuera(), sesiones: [], ahora }).map((x) => [x.ano, x.total])
    const ahora = dia(2027, 3, 20)
    const b: JuegoFuera = { id: id('b'), nombre: 'B', estado: 'pendiente', horas: 123, antesDelMes: { mes: '2027-03', horas: 120 }, anadido: 1, cambiado: 1 }
    await ponerFuera([b])
    // Puesto con una versión que no apuntaba las que llevaba
    await ponerPlan([p('b', { sistema: undefined })])
    await cambiarASuelto((await listarPlan())[0], true, ahora)
    expect(await ver(ahora)).toEqual([[3, 123]])
    // Al pasarlo a la app, las de este año siguen siendo de este año
    const deshacer = await pasarALaApp([{ fuera: b, juego: juego('a') }])
    expect(await ver(ahora)).toEqual([[3, 123]])
    await deshacer()
    await ponerPlan([], (await listarPlan()).map((x) => x.clave))
    await ponerFuera([], [b.id])
    // Creado aquí: las que se ponen ese día son las de antes; las de después, del año
    const c = await crearParaPlan('Forza', 2027, ahora, true)
    await guardarDeFuera(conHorasPuestas(c, 150, ahora), ahora)
    expect(await ver(ahora)).toEqual([[0, 150]])
    await guardarDeFuera(conHorasPuestas((await listarFuera())[0], 152, dia(2027, 3, 25)), dia(2027, 3, 25))
    expect(await ver(dia(2027, 3, 25))).toEqual([[2, 152]])
  })

  it('seguir con los ratos sueltos del año anterior: cada año, con sus horas (v0.233.0)', async () => {
    const ahora = dia(2028, 1, 10)
    const b: JuegoFuera = { id: id('b'), nombre: 'B', estado: 'jugando', horas: 30, antesDelMes: { mes: '2028-01', horas: 28 }, anadido: 1, cambiado: 1 }
    await ponerFuera([b])
    await guardarJuego(juego('a'))
    // A, de la app; B, de fuera, con 20 h al ponerlo; C ya no está en ningún sitio; D es del plan y no de ratos sueltos
    const eran = [p('a', { suelto: true }), p('b', { suelto: true, sistema: undefined, llevaba: 20 }), p('c', { suelto: true }), p('d')]
    await ponerPlan(eran)
    const sesiones = [
      { juegoId: id('a'), nombre: 'A', sistema: 'psx' as const, inicio: dia(2027, 5, 1), fin: dia(2027, 5, 1, 4), ms: 4 * 3_600_000 },
      { juegoId: id('a'), nombre: 'A', sistema: 'psx' as const, inicio: dia(2028, 1, 5), fin: dia(2028, 1, 5, 1), ms: 3_600_000 },
    ]
    const ver = async (ano: number, t = ahora) => Object.fromEntries(ratosSueltos({ plan: await listarPlan(), ano, juegos: [juego('a')], fuera: await listarFuera(), sesiones, ahora: t }).map((x) => [x.p.nombre, x.ano]))
    const deshacer = await seguirConRatos(2028, ahora)
    expect(await ver(2027)).toEqual({ A: 4, B: 8, C: 0 })
    expect(await ver(2028)).toEqual({ A: 1, B: 2 })
    // Lo que se juega después solo suma en el año nuevo, también tras pasar por una copia
    await ponerFuera([conHorasPuestas(b, 35, dia(2028, 3, 1))])
    const copia = (await prepararCopia(true, 'x'))!.fichero
    await ponerPlan([], (await listarPlan()).map((x) => x.clave))
    await importarCopia(copia)
    expect([(await ver(2027, dia(2028, 3, 1))).B, (await ver(2028, dia(2028, 3, 1))).B]).toEqual([8, 7])
    // Otra vez no añade nada, y al deshacerlo queda como estaba
    await (await seguirConRatos(2028, ahora))()
    expect(Object.keys(await ver(2028))).toEqual(['B', 'A'])
    await deshacer()
    expect((await listarPlan()).sort((x, y) => x.orden - y.orden)).toEqual(eran)
  })

  it('de ratos sueltos al plan a mitad de mes, no va con retraso ese día (v0.218.0)', async () => {
    const ahora = dia(2027, 3, 20)
    await ponerPlan([p('a', { suelto: true, anadido: dia(2027, 1, 1) })])
    await cambiarASuelto((await listarPlan())[0], false, ahora)
    const d = (x: Partial<DatosPlan>) => base({ plan: [], critica: horas({ a: 40, b: 40 }), juegos: [juego('a'), juego('b')], ahora, ...x })
    expect(planificar(d({ plan: await listarPlan() })).meses[2].marcha).toMatchObject({ tocaban: 0, ventaja: 0 })
    const copia = (await prepararCopia(true, 'x'))!.fichero
    await ponerPlan([], (await listarPlan()).map((x) => x.clave))
    await importarCopia(copia)
    expect(await listarPlan()).toMatchObject([{ entra: ahora }])
    // Uno suelto de antes no adelanta el día desde el que se cuenta
    const s: SesionJuego = { juegoId: id('b'), nombre: 'B', sistema: 'psx', inicio: dia(2027, 3, 5), fin: dia(2027, 3, 5) + 36e6, ms: 36e6 }
    const q = [p('b', { anadido: ahora }), p('f', { suelto: true, anadido: dia(2027, 1, 1) })]
    expect(planificar(d({ plan: q, sesiones: [s] })).meses[2].marcha).toMatchObject({ jugadas: 0, ventaja: 0 })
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

describe('ratos sueltos (v0.214.0)', () => {
  const H = 3_600_000
  const s = (c: string, inicio: number, h: number): SesionJuego => ({ juegoId: id(c), nombre: c, sistema: 'gc', inicio, fin: inicio + h * H, ms: h * H })
  it('suman lo jugado en el año y no entran en el reparto', () => {
    const plan = [p('a'), p('f', { suelto: true }), p('b', { suelto: true, sistema: undefined, llevaba: 10 }), p('c', { suelto: true })]
    const d = base({
      plan,
      critica: horas({ a: 40, f: 15, c: 5 }),
      juegos: [juego('a'), juego('f', { nombre: 'F-Zero GX', sistema: 'gc' }), juego('c')],
      fuera: [{ id: id('b'), nombre: 'Burnout', plataforma: 'PC', estado: 'jugando', horas: 12, anadido: 1, cambiado: 1 }],
      sesiones: [s('f', dia(2026, 12, 30), 5), s('f', dia(2027, 1, 5), 2), s('f', dia(2027, 2, 3), 1.5)],
      ahora: dia(2027, 2, 10),
    })
    expect(ratosSueltos(d).map((x) => [x.p.nombre, x.ano, x.mes, x.total])).toEqual([['F-Zero GX', 3.5, 1.5, 8.5], ['Burnout', 2, 0, 12], ['C', 0, 0, 0]])
    const r = planificar(d)
    expect(r.todos.map((j) => j.p.nombre)).toEqual(['A'])
    expect([r.faltan, r.sinHoras.length]).toEqual([40, 0])
    // Solo con ratos sueltos, en diciembre se abre el año que viene igual
    expect(anoDelPlan([p('f', { suelto: true, ano: 2026 })], dia(2026, 12, 31))).toBe(2027)
  })
})
