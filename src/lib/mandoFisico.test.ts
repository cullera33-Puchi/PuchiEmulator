import { describe, expect, it } from 'vitest'
import { leerAjustes, type Ajustes } from './ajustes'
import { aceptaAbajo, ajustePalancas, loFijo, CAMBIABLES, destinosDe, deSiempre, modeloDe, repartoEntero, nombreFisico, repartoBase, repartoDe, soloImagenCon, textoDestino } from './mandoFisico'
import { mandoDe } from './mandoJuego'
import { CONSOLAS_APP, SISTEMAS, type Sistema } from './sistemas'
import { quiereVistaMando } from './vistaMando'

const KISHI = modeloDe('Razer Kishi V3 Extended Gamepad')
const XBOX = modeloDe('Xbox Wireless Controller Extended Gamepad')
const normal = { jrpg: false, palancas: false, seis: false }
const ajustes = (c: Partial<Ajustes> = {}): Ajustes => ({ ...leerAjustes(), ...c })
const fisico = (repartos: NonNullable<Ajustes['mandoFisico']['repartos']>) => ({ porEtiqueta: false, ocultarBotones: true, repartos })

describe('qué mando es (v0.91.0)', () => {
  it('reconoce el Kishi y los que se enganchan al iPhone por el nombre que da Safari', () => {
    expect(KISHI).toEqual({ acoplado: true, kishi: true, conocido: true, letras: 'xbox', nombre: 'Razer Kishi V3' })
    expect(modeloDe('Razer Kishi V3 Pro (STANDARD GAMEPAD Vendor: 1532 Product: 0721)').nombre).toBe('Razer Kishi V3 Pro')
    expect(modeloDe('Backbone One Extended Gamepad')).toMatchObject({ acoplado: true, kishi: false })
    expect(XBOX).toMatchObject({ acoplado: false, letras: 'xbox', nombre: 'Xbox Wireless Controller' })
    expect(modeloDe(undefined)).toMatchObject({ acoplado: false, kishi: false, nombre: '' })
  })

  it('los botones, por el nombre que llevan en cada mando', () => {
    expect(nombreFisico(0, KISHI)).toBe('A, el de abajo')
    expect(nombreFisico(0, modeloDe('DualSense Wireless Controller Extended Gamepad'))).toBe('✕, el de abajo')
    expect(nombreFisico(0, modeloDe('Pro Controller Extended Gamepad'))).toBe('B, el de abajo')
    expect(nombreFisico(11, KISHI)).toBe('R3, pulsar la palanca derecha')
  })

  it('solo la imagen: en automático, con los que se enganchan; se puede forzar o quitar', () => {
    expect(soloImagenCon(undefined, KISHI)).toBe(true)
    expect(soloImagenCon('auto', XBOX)).toBe(false)
    expect(soloImagenCon('si', XBOX)).toBe(true)
    expect(soloImagenCon('no', KISHI)).toBe(false)
  })
})

describe('el Kishi a su medida (v0.95.0)', () => {
  const con = (modelo?: string, porEtiqueta = false) => ({ porEtiqueta, modelo })

  it('en los menús acepta el que lleva la A (o la ✕); con un mando desconocido, lo elegido en Ajustes', () => {
    expect(aceptaAbajo(con('Razer Kishi V3 Extended Gamepad'))).toBe(true)
    expect(aceptaAbajo(con('Xbox Wireless Controller Extended Gamepad'))).toBe(true)
    expect(aceptaAbajo(con('DualSense Wireless Controller Extended Gamepad'))).toBe(true)
    expect(aceptaAbajo(con('Pro Controller Extended Gamepad'))).toBe(false)
    expect(aceptaAbajo(con('Un mando cualquiera'))).toBe(false)
    expect(aceptaAbajo(con('Un mando cualquiera', true))).toBe(true)
    expect(aceptaAbajo(undefined)).toBe(false)
  })

  it('zona muerta pequeña con el Kishi en automático, y la elegida con cualquiera', () => {
    const kishi = 'Razer Kishi V3 Extended Gamepad'
    expect(ajustePalancas({ modelo: kishi })).toEqual({ zona: 0.02, curva: 1 })
    expect(ajustePalancas(undefined)).toEqual({ zona: 0.15, curva: 1 })
    expect(ajustePalancas({ modelo: kishi, zonaMuerta: 'grande', respuesta: 'precisa' })).toEqual({ zona: 0.25, curva: 1.6 })
  })

  it('las palancas y la cruceta, por consola', () => {
    expect(loFijo('gba', normal)).toEqual({ cruceta: 'Cruceta', izquierda: 'Como la cruceta', derecha: 'Nada' })
    expect(loFijo('gc', normal).derecha).toBe('Palanca C')
    expect(loFijo('psx', normal).derecha).toBe('Nada')
    expect(loFijo('psx', { palancas: true }).derecha).toBe('Palanca derecha')
    expect(loFijo('n64', normal)).toMatchObject({ izquierda: 'Palanca', derecha: 'Botones C' })
  })

  it('la vista de consola, con los que se enganchan o jugando en la tele, si no se quita', () => {
    const tele = { activo: false, imagenMs: 0, sonidoMs: 0 }
    const f = (c: object) => ({ porEtiqueta: false, ocultarBotones: true, ...c })
    expect(quiereVistaMando({ mandoFisico: f({ modelo: 'Razer Kishi V3 Extended Gamepad' }), tele })).toBe(true)
    expect(quiereVistaMando({ mandoFisico: f({ modelo: 'Razer Kishi V3 Extended Gamepad', vista: false }), tele })).toBe(false)
    expect(quiereVistaMando({ mandoFisico: f({ modelo: 'Xbox Wireless Controller' }), tele })).toBe(false)
    expect(quiereVistaMando({ mandoFisico: f({}), tele: { ...tele, activo: true } })).toBe(true)
  })
})

describe('qué hace cada botón (v0.91.0)', () => {
  it('con el Kishi, L3 y R3 son avance rápido y menú; donde el juego los usa, son del juego', () => {
    expect(repartoBase('gba', normal, KISHI)).toEqual({ 10: 'app:avance-mantener', 11: 'app:menu' })
    expect(repartoBase('gc', { ...normal, palancas: true }, KISHI)).toEqual({ 10: 'app:avance-mantener', 11: 'app:menu' })
    expect(repartoBase('psx', normal, KISHI)).toEqual({ 10: 'app:avance-mantener', 11: 'app:menu' })
    expect(repartoBase('psx', { ...normal, palancas: true }, KISHI)).toEqual({})
    expect(repartoBase('ps2', { ...normal, palancas: true }, KISHI)).toEqual({})
    // Con los gatillos de acelerador y freno (v0.131.0), L2 y R2 van en L3 y R3, y los gatillos no son botones aunque se
    // hubieran cambiado antes
    const coches = ajustes({ mandos: { j: { gatillos: true, reparto: { 7: 'L', 10: 'R' } } } })
    expect(repartoDe(coches, 'j', 'ps2', KISHI)).toEqual({ 6: 'nada', 7: 'nada', 10: 'R', 11: 'R2' })
    expect(repartoDe(ajustes(), 'j', 'ps2', KISHI)).toEqual({})
    expect(mandoDe({ j: { gatillos: true } }, 'j', 'psx').gatillos).toBe(false)
    expect(repartoBase('gba', normal, XBOX)).toEqual({})
  })

  it('soplar, cambiar de pantalla y correr siguen en L3 y R3, con cualquier mando', () => {
    expect(repartoBase('nds', normal, XBOX)).toEqual({ 10: 'app:soplar', 11: 'app:pantalla' })
    expect(repartoBase('n3ds', { ...normal, palancas: true }, XBOX)).toEqual({ 11: 'app:pantalla' })
    expect(repartoBase('snes', { ...normal, jrpg: true }, XBOX)).toEqual({ 11: 'app:correr' })
    expect(repartoBase('snes', { ...normal, jrpg: true }, KISHI)).toEqual({ 10: 'app:avance-mantener', 11: 'app:correr' })
  })

  it('lo de la consola manda sobre lo de siempre, y lo del juego sobre lo de la consola', () => {
    const a = ajustes({
      mandoFisico: fisico({ snes: { 6: 'app:guardar', 7: 'turbo:B' } }),
      mandos: { zelda: { reparto: { 7: 'nada', 10: 'X' } } },
    })
    expect(repartoDe(a, 'otro', 'snes', KISHI)).toEqual({ 6: 'app:guardar', 7: 'turbo:B', 10: 'app:avance-mantener', 11: 'app:menu' })
    expect(repartoDe(a, 'zelda', 'snes', KISHI)).toEqual({ 6: 'app:guardar', 7: 'nada', 10: 'X', 11: 'app:menu' })
    expect(repartoDe(a, 'otro', 'gba', XBOX)).toEqual({})
  })

  it('Game Boy y Game Boy Color comparten el reparto, como en la biblioteca', () => {
    const a = ajustes({ mandoFisico: fisico({ gb: { 2: 'turbo:A' } }) })
    expect(repartoDe(a, 'x', 'gbc', XBOX)).toEqual({ 2: 'turbo:A' })
  })

  it('lo que no vale para la consola, o para un botón que no se cambia, no se usa', () => {
    const a = ajustes({ mandoFisico: fisico({ gba: { 0: 'X', 1: 'app:soplar', 9: 'A', 3: 'L' } }) })
    expect(repartoDe(a, 'x', 'gba', XBOX)).toEqual({ 3: 'L' })
  })

  it('en todas las consolas, los destinos no se repiten y tienen nombre', () => {
    for (const s of Object.keys(SISTEMAS) as Sistema[]) {
      const c = mandoDe({}, 'x', s)
      const todos = destinosDe(s, c).flatMap((g) => g.opciones)
      expect(new Set(todos.map(([d]) => d)).size, s).toBe(todos.length)
      expect(new Set(todos.map(([, t]) => t)).size, s).toBe(todos.length)
      for (const [d, t] of todos) expect(textoDestino(s, d, c), `${s} ${d}`).toBe(t)
      for (const i of CAMBIABLES) expect(deSiempre(s, i, c, false), `${s} ${i}`).toBeTruthy()
    }
    expect(Object.keys(CONSOLAS_APP).length).toBe(23)
  })

  it('el reparto entero, para el emulador del ordenador (v0.222.0)', () => {
    const a = { ...leerAjustes(), mandoFisico: undefined, mandos: {} }
    expect(repartoEntero(a, 'x', 'ps2')).toMatchObject({ B: [0], A: [1], Y: [2], X: [3], L: [4], R: [5], L2: [6], R2: [7], SELECT: [8], START: [9] })
    expect(repartoEntero(a, 'x', 'gc')).toMatchObject({ A: [0], X: [1], B: [2], Y: [3], Z: [4, 5], L: [6], R: [7], START: [9] })
    const suyo = repartoEntero({ ...a, mandos: { x: { reparto: { 0: 'nada', 10: 'B', 11: 'app:menu' } } } } as unknown as typeof a, 'x', 'ps2')
    expect(suyo.B).toEqual([10])
    expect(suyo['app:menu']).toEqual([11])
  })

  it('lo de siempre sale con el nombre del botón en la consola', () => {
    expect(deSiempre('gba', 1, normal, false)).toBe('A')
    expect(deSiempre('gba', 0, normal, false)).toBe('B')
    expect(deSiempre('gba', 0, normal, true)).toBe('A')
    expect(deSiempre('gba', 3, normal, false)).toBe('A con turbo')
    expect(deSiempre('nes', 3, normal, false)).toBe('Nada')
    expect(deSiempre('psx', 0, normal, false)).toBe('✕')
    expect(deSiempre('psx', 6, normal, false)).toBe('L2')
    expect(deSiempre('psx', 4, normal, false)).toBe('L1')
    expect(deSiempre('ps2', 10, { ...normal, palancas: true }, false)).toBe('L3')
    expect(deSiempre('n3ds', 6, { ...normal, palancas: true }, false)).toBe('ZL')
    expect(deSiempre('n64', 6, normal, false)).toBe('Z')
    expect(deSiempre('gc', 0, { ...normal, palancas: true }, false)).toBe('A')
    expect(deSiempre('neogeo', 0, normal, false)).toBe('A')
  })
})
