import { describe, expect, it } from 'vitest'
import type { DatosCritica, Juego } from './almacen'
import type { PlanAno, RatoSuelto } from './plan'
import { proponer, textoOlvidado, type DatosQueJuego } from './queJuego'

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
    expect(proponer(d)[1].razones).toEqual(['Aún no lo has probado'])
  })

  it('dice cuánto hace que se dejó', () => {
    expect(proponer(base({ juegos: [j('a', { estado: 'jugando', ultimaVez: ahora - 36 * DIA })] }))[0].razones[0]).toBe('Lo dejaste a medias hace 5 semanas')
  })

  it('sin mando no salen los incómodos, y los fáciles suben', () => {
    const juegos = [j('dificil', { sistema: 'n64' }), j('sinDato', { sistema: 'ps2' }), j('facil', { sistema: 'ps2' })]
    const c = critica(['dificil', { tactil: 1, nota: 99 }], ['facil', { tactil: 5 }])
    expect(nombres(base({ juegos, critica: c, mando: false }))).toEqual(['facil', 'sinDato'])
    expect(nombres(base({ juegos, critica: c }))[0]).toBe('dificil')
  })

  it('con un rato, los de ratos sueltos, también los ya terminados', () => {
    const sueltos = [{ p: { id: 'carreras' } }] as unknown as RatoSuelto[]
    const juegos = [j('carreras', { estado: 'terminado' }), j('largo', { ultimaVez: ahora - DIA, estado: 'probando' })]
    expect(proponer(base({ juegos, sueltos, rato: 'corto' }))[0]).toMatchObject({ juego: { id: 'carreras' }, razones: ['De tus ratos sueltos'] })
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
