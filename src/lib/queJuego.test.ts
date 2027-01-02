import { describe, expect, it } from 'vitest'
import type { DatosCritica, Juego } from './almacen'
import type { PlanAno, RatoSuelto } from './plan'
import { proponer, sinDuracion, textoOlvidado, type DatosQueJuego } from './queJuego'

const DIA = 86_400_000
const ahora = new Date(2027, 0, 15, 20).getTime()
const j = (id: string, x: Partial<Juego> = {}): Juego => ({ id, nombre: id, nombreFichero: `${id}.gba`, sistema: 'gba', tam: 1, anadido: 1, ...x }) as Juego
const base = (x: Partial<DatosQueJuego>): DatosQueJuego => ({ juegos: [], sesiones: [], critica: new Map(), rato: 'medio', mando: true, ahora, ...x })
const critica = (...l: [string, Partial<DatosCritica>][]) => new Map(l.map(([id, d]) => [id, { id, fecha: 1, ...d } as DatosCritica]))
const nombres = (d: DatosQueJuego) => proponer(d).map((p) => p.juego.id)

describe('¿a qué juego ahora?', () => {
  it('primero lo que está a medias; lo terminado y lo abandonado, no', () => {
    const d = base({ juegos: [j('nuevo'), j('medias', { estado: 'jugando', ultimaVez: ahora - 2 * DIA }), j('fin', { estado: 'terminado' }), j('no', { estado: 'abandonado' })] })
    expect(nombres(d)).toEqual(['medias', 'nuevo'])
    expect(proponer(d)[0].razones).toEqual(['Lo estás jugando'])
    expect(proponer(d)[1].razones).toEqual(['Está en tu biblioteca, sin empezar'])
  })

  it('dice cuánto hace que se dejó', () => {
    expect(proponer(base({ juegos: [j('a', { estado: 'jugando', ultimaVez: ahora - 36 * DIA })] }))[0].razones[0]).toBe('Lo dejaste a medias hace 5 semanas')
  })

  it('sin mando no salen los incómodos, y los fáciles suben', () => {
    const juegos = [j('dificil', { sistema: 'n64' }), j('sinDato', { sistema: 'ps2' }), j('facil', { sistema: 'ps2' })]
    const c = critica(['dificil', { tactil: 1, nota: 99 }], ['facil', { tactil: 5 }])
    expect(nombres(base({ juegos, critica: c, mando: false }))).toEqual(['facil'])
    expect(nombres(base({ juegos, critica: c }))[0]).toBe('dificil')
  })

  it('con un rato, los de ratos sueltos, también los ya terminados', () => {
    const sueltos = [{ p: { id: 'carreras' } }] as unknown as RatoSuelto[]
    const juegos = [j('carreras', { estado: 'terminado' }), j('largo', { ultimaVez: ahora - DIA, estado: 'probando' })]
    expect(proponer(base({ juegos, sueltos, rato: 'corto' }))[0]).toMatchObject({ juego: { id: 'carreras' }, razones: ['De tus ratos sueltos'] })
  })

  it('con un rato, nada de juegos largos; con una hora, detrás; sin prisa, sí', () => {
    const juegos = [j('rol60', { favorito: true }), j('corto'), j('medio'), j('nadie')]
    const c = critica(['rol60', { historia: 60, nota: 97 }], ['corto', { historia: 4, nota: 75 }], ['medio', { historia: 10, nota: 80 }])
    const de = (rato: 'corto' | 'medio' | 'largo') => nombres(base({ juegos, critica: c, rato }))
    expect(de('corto')).toEqual(['corto', 'medio', 'nadie'])
    expect(de('medio').indexOf('rol60')).toBeGreaterThan(de('medio').indexOf('medio'))
    expect(de('largo')[0]).toBe('rol60')
    // Tampoco el que se está jugando, salvo que se acabe hoy
    const jugando = [j('rol60', { estado: 'jugando', ultimaVez: ahora - DIA })]
    const sesion = (h: number) => [{ juegoId: 'rol60', nombre: 'rol60', sistema: 'gba' as const, inicio: 1, fin: 2, ms: h * 3_600_000 }]
    expect(nombres(base({ juegos: jugando, critica: c, rato: 'corto', sesiones: sesion(10) }))).toEqual([])
    expect(nombres(base({ juegos: jugando, critica: c, rato: 'corto', sesiones: sesion(59.7) }))).toEqual(['rol60'])
    expect(sinDuracion(juegos, c)).toBe(1)
  })

  it('haber probado uno no lo pone delante ni detrás', () => {
    const c = critica(['a', { historia: 5 }], ['b', { historia: 5 }])
    const sin = proponer(base({ juegos: [j('a'), j('b')], critica: c }))
    const sesiones = [{ juegoId: 'a', nombre: 'a', sistema: 'gba' as const, inicio: 1, fin: 2, ms: 3_600_000 }]
    expect(proponer(base({ juegos: [j('a', { estado: 'probando', ultimaVez: ahora - 1000 }), j('b')], critica: c, sesiones })).map((p) => [p.juego.id, p.puntos])).toEqual(sin.map((p) => [p.juego.id, p.puntos]))
  })

  it('entre los que empatan, cada día salen otros', () => {
    const juegos = Array.from({ length: 30 }, (_, i) => j(`juego${i}`))
    const primeros = new Set(Array.from({ length: 10 }, (_, d) => nombres(base({ juegos, ahora: ahora + d * DIA }))[0]))
    expect(primeros.size).toBeGreaterThan(4)
    expect(nombres(base({ juegos }))).toEqual(nombres(base({ juegos, ahora: ahora + 60_000 })))
  })

  it('el plan del mes, con lo que se va por detrás y si se acaba hoy', () => {
    const p = { id: 'rol', clave: '2027:rol' }
    const plan = { meses: [{ estado: 'en curso', partes: [{ juego: { p, faltan: 0.8 } }], marcha: { juegos: new Map([['2027:rol', { meta: 20, tocaban: 9, jugadas: 5 }]]) } }] } as unknown as PlanAno
    const d = base({ juegos: [j('rol'), j('otro', { favorito: true })], plan, sesiones: [{ juegoId: 'rol', nombre: 'rol', sistema: 'gba', inicio: 1, fin: 2, ms: 3_600_000 }] })
    expect(proponer(d)[0]).toMatchObject({ juego: { id: 'rol' }, razones: ['En el plan de este mes, y vas 4 h por detrás', 'Hoy lo puedes terminar'] })
  })

  it('siempre da alguna razón, y como mucho tres', () => {
    const c = critica(['a', { nota: 95, historia: 4, tactil: 5 }])
    for (const p of proponer(base({ juegos: [j('a', { favorito: true, estado: 'jugando', ultimaVez: ahora - 20 * DIA }), j('b')], critica: c, mando: false }))) {
      expect(p.razones.length).toBeGreaterThan(0)
      expect(p.razones.length).toBeLessThanOrEqual(3)
      expect(p.razones.every(Boolean)).toBe(true)
    }
  })

  it('cuánto hace de un juego olvidado', () => {
    expect(textoOlvidado(ahora - 15 * DIA, ahora)).toBe('Hace 2 semanas')
    expect(textoOlvidado(ahora - 100 * DIA, ahora)).toBe('Hace 3 meses')
  })
})
