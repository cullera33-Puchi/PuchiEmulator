import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { _reiniciarConexion, guardarNota, leerCritica, leerNota, listarFuera, ponerCritica, ponerFuera, type JuegoFuera } from './almacen'
import { idNuevo } from './fuera'
import { pasarALaApp, pendientesEnLaApp } from './pendientes'
import type { Sistema } from './sistemas'

const f = (nombre: string, plataforma?: string, p: Partial<JuegoFuera> = {}): JuegoFuera => ({ id: idNuevo(), nombre, plataforma, estado: 'pendiente', anadido: 1, cambiado: 1, ...p })
const j = (nombre: string, sistema: Sistema = 'gc') => ({ id: idNuevo(), nombre, sistema })
const como = (fuera: JuegoFuera, juego: ReturnType<typeof j>) => {
  const r = pendientesEnLaApp([fuera], [juego])
  return r.seguros.length ? 'seguro' : r.dudosos.length ? 'dudoso' : 'no'
}

describe('qué pendiente es el juego que se ha añadido', () => {
  it('el mismo nombre, escrito como en los ficheros', () => {
    expect(como(f('The Legend of Zelda: Twilight Princess'), j('Legend of Zelda, The - Twilight Princess (Europe) (En,Fr,De,Es,It)'))).toBe('seguro')
    expect(como(f('Final Fantasy VII', 'PlayStation'), j('Final Fantasy 7 (Spain)', 'psx'))).toBe('seguro')
    expect(como(f('Ōkami', 'PlayStation 2'), j('Okami (Europe)', 'ps2'))).toBe('seguro')
    expect(como(f('Pokémon Edición Esmeralda', 'Game Boy Advance'), j('Pokemon - Edicion Esmeralda (Spain)', 'gba'))).toBe('seguro')
    expect(como(f('ペルソナ4'), j('ペルソナ4 (Japan)', 'ps2'))).toBe('seguro')
  })
  it('apuntado en otra plataforma, se pregunta', () => {
    expect(como(f('Resident Evil 4', 'PlayStation 5'), j('Resident Evil 4 (Europe)'))).toBe('dudoso')
    expect(como(f('Resident Evil 4', 'GameCube'), j('Resident Evil 4 (Europe)'))).toBe('seguro')
  })
  it('con el nombre a medias, se pregunta', () => {
    expect(como(f('Metal Gear Solid 3'), j('Metal Gear Solid 3 - Snake Eater (Europe)', 'ps2'))).toBe('dudoso')
    expect(como(f('Twilight Princess'), j('Legend of Zelda, The - Twilight Princess (Europe)'))).toBe('dudoso')
    expect(como(f('Zelda: Twilight Princess'), j('Legend of Zelda, The - Twilight Princess (Europe)'))).toBe('dudoso')
  })
  it('otro juego de la serie, no', () => {
    expect(como(f('Mega Man 10'), j('Mega Man X (Europe)', 'snes'))).toBe('no')
    expect(como(f('Final Fantasy'), j('Final Fantasy VII (Spain)', 'psx'))).toBe('no')
    expect(como(f('Final Fantasy'), j('Final Fantasy Tactics', 'psx'))).toBe('no')
    expect(como(f('Resident Evil 2'), j('Resident Evil 4'))).toBe('no')
    expect(como(f('Kingdom Hearts'), j('Kingdom Hearts - Birth by Sleep', 'psp'))).toBe('no')
    expect(como(f('Metal Gear Solid 3', 'PlayStation 5'), j('Metal Gear Solid 3 - Snake Eater', 'ps2'))).toBe('no')
    expect(como(f('ペルソナ4'), j('4 (Japan)', 'ps2'))).toBe('no')
    expect(como(f('逆転裁判'), j('大神', 'ps2'))).toBe('no')
  })
  it('lo que se juega, se ha terminado o se ha dejado fuera no se toca', () => {
    for (const estado of ['jugando', 'terminado', 'abandonado'] as const) expect(como(f('Okami', undefined, { estado }), j('Okami', 'ps2'))).toBe('no')
  })
})

describe('sacarlo de los pendientes', () => {
  beforeEach(async () => {
    await _reiniciarConexion()
    await new Promise<void>((bien) => {
      const p = indexedDB.deleteDatabase('puchiemulator')
      p.onsuccess = p.onerror = p.onblocked = () => bien()
    })
  })

  it('pasa el comentario y la nota de la crítica, y se puede devolver', async () => {
    const [uno, otro, juego] = [f('Okami'), f('Hades', 'PC'), j('Okami (Europe)', 'ps2')]
    await ponerFuera([uno, otro])
    await guardarNota(uno.id, 'Me lo recomendó Marta')
    await ponerCritica([{ id: uno.id, fecha: 5, nota: 93 }])
    const deshacer = await pasarALaApp(pendientesEnLaApp(await listarFuera(), [juego]).seguros)
    expect((await listarFuera()).map((x) => x.nombre)).toEqual(['Hades'])
    expect((await leerNota(juego.id))?.texto).toBe('Me lo recomendó Marta')
    expect(await leerCritica(juego.id)).toEqual({ id: juego.id, fecha: 5, nota: 93 })
    await deshacer()
    expect((await listarFuera()).map((x) => x.nombre).sort()).toEqual(['Hades', 'Okami'])
    expect(await leerNota(juego.id)).toBeUndefined()
    expect(await leerCritica(juego.id)).toBeUndefined()
    expect((await leerNota(uno.id))?.texto).toBe('Me lo recomendó Marta')
  })

  it('no pisa lo que ya había en la app, ni al devolverlo lo escrito después', async () => {
    const [uno, juego] = [f('Okami'), j('Okami', 'ps2')]
    await ponerFuera([uno])
    await guardarNota(uno.id, 'De fuera')
    await guardarNota(juego.id, 'De la app')
    await ponerCritica([{ id: uno.id, fecha: 5, nota: 93 }, { id: juego.id, fecha: 9, nota: 90 }])
    const deshacer = await pasarALaApp([{ fuera: uno, juego }])
    expect((await leerNota(juego.id))?.texto).toBe('De la app\n\nDe fuera')
    expect((await leerCritica(juego.id))?.nota).toBe(90)
    await guardarNota(juego.id, 'Otra cosa')
    await deshacer()
    expect((await leerNota(juego.id))?.texto).toBe('Otra cosa')
    expect((await leerCritica(juego.id))?.nota).toBe(90)
  })

  it('si mientras tanto ha dejado de estar pendiente, se queda', async () => {
    const uno = f('Okami')
    await ponerFuera([{ ...uno, estado: 'terminado' }])
    await pasarALaApp([{ fuera: uno, juego: j('Okami', 'ps2') }])
    expect((await listarFuera())[0].estado).toBe('terminado')
  })
})
