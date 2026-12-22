import { describe, expect, it } from 'vitest'
import { masCercano, type Caja } from './navegarMando'

const c = (x: number, y: number, ancho: number, alto: number): Caja => ({ x, y, ancho, alto })

describe('moverse con el mando por una pantalla (v0.85.0)', () => {
  // El inicio: dos iconos en la cabecera, una fila deslizable con un juego grande y dos pequeños, y cuatro
  // consolas en dos columnas
  const inicio = [c(300, 40, 40, 40), c(350, 40, 40, 40), c(16, 120, 150, 210), c(178, 120, 96, 140), c(286, 120, 96, 140), c(16, 380, 175, 142), c(203, 380, 175, 142), c(16, 534, 175, 142), c(203, 534, 175, 142)]

  it('a los lados, dentro de la fila', () => {
    expect(masCercano(inicio, 2, 'derecha')).toBe(3)
    expect(masCercano(inicio, 3, 'derecha')).toBe(4)
    expect(masCercano(inicio, 4, 'derecha')).toBe(-1)
    expect(masCercano(inicio, 3, 'izquierda')).toBe(2)
    expect(masCercano(inicio, 5, 'derecha')).toBe(6)
    expect(masCercano(inicio, 6, 'derecha')).toBe(-1)
    expect(masCercano(inicio, 0, 'derecha')).toBe(1)
  })

  it('arriba y abajo, a la fila siguiente por la misma columna', () => {
    expect(masCercano(inicio, 2, 'abajo')).toBe(5)
    expect(masCercano(inicio, 4, 'abajo')).toBe(6)
    expect(masCercano(inicio, 5, 'abajo')).toBe(7)
    expect(masCercano(inicio, 8, 'arriba')).toBe(6)
    expect(masCercano(inicio, 7, 'abajo')).toBe(-1)
    // A la cabecera solo se llega desde lo primero
    expect(masCercano(inicio, 6, 'arriba')).toBe(4)
    expect(masCercano(inicio, 4, 'arriba')).toBe(0)
    expect(masCercano(inicio, 2, 'arriba')).toBe(0)
  })

  it('al pasar por una fila ancha se conserva la columna', () => {
    const biblioteca = [c(16, 100, 110, 150), c(140, 100, 110, 150), c(264, 100, 110, 150), c(16, 270, 358, 44), c(16, 330, 110, 150), c(140, 330, 110, 150), c(264, 330, 110, 150)]
    expect(masCercano(biblioteca, 2, 'abajo')).toBe(3)
    expect(masCercano(biblioteca, 3, 'abajo', 319)).toBe(6)
    expect(masCercano(biblioteca, 3, 'arriba', 319)).toBe(2)
  })

  it('la última fila de una rejilla incompleta: a la carátula más cercana', () => {
    const rejilla = [c(16, 0, 110, 150), c(140, 0, 110, 150), c(264, 0, 110, 150), c(16, 170, 110, 150)]
    expect(masCercano(rejilla, 2, 'abajo')).toBe(3)
    expect(masCercano(rejilla, 3, 'derecha')).toBe(-1)
  })

  it('sin nada alrededor o con un índice que no existe, -1', () => {
    expect(masCercano([c(0, 0, 10, 10)], 0, 'abajo')).toBe(-1)
    expect(masCercano([], 0, 'abajo')).toBe(-1)
  })
})
