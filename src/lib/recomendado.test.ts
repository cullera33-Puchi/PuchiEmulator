import { expect, it } from 'vitest'
import { decirRecomendado, type Recomendado } from './ordenador'

const r = (x: Partial<Recomendado>): Recomendado => ({ situacion: { tele: false, alto: 1080, hz: 120, enchufada: true, bateria: 80 }, donde: 'mano', imagen: { escala: 3 }, aprendido: { escala: 0 }, activos: true, ...x })

it('dice qué pone en «Auto» y por qué (v0.226.0)', () => {
  expect(decirRecomendado(r({}))).toBe('Ahora, en la mano y enchufada, «Auto» es x3. Se ajusta solo según vaya el juego en esta consola.')
  expect(decirRecomendado(r({ donde: 'tele', imagen: { escala: 2, mejora: 'nitida' }, aprendido: { escala: 2, grafica: 97, cambio: 'baja' } }))).toContain('es x2, imagen nítida. La última vez iba al límite (la gráfica, al 97 %), así que baja un paso.')
  expect(decirRecomendado(r({ donde: 'mano-bateria', aprendido: { escala: 2, grafica: 50, porHora: 20 } }))).toContain('te quedan unas 4 h y 0 min')
  // Lo elegido a mano no se cuenta como de la app
  expect(decirRecomendado(r({}), { escala: 2 })).toBe('')
  expect(decirRecomendado(r({ activos: false }))).toContain('como esté puesto en el emulador')
})
