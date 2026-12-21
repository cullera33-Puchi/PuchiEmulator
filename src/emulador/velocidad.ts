/**
 * Velocidades del juego: avance rápido (x2 y x4) y, desde la v0.82.1, cámara lenta (x0,5 y x0,25). En cámara
 * lenta la consola hace menos fotogramas por segundo, todos con su imagen; el sonido sale más grave a x0,5
 * (como una cinta frenada, sin cortes) y a x0,25 se calla, igual que con el avance rápido.
 */
export type Velocidad = 0.25 | 0.5 | 1 | 2 | 4

export const VELOCIDADES: [Velocidad, string][] = [
  [0.25, 'x0,25'],
  [0.5, 'x0,5'],
  [1, 'Normal'],
  [2, 'x2'],
  [4, 'x4'],
]

export const textoVelocidad = (v: number): string => `x${String(v).replace('.', ',')}`

export const sinSonidoA = (v: number): boolean => v > 1 || v < 0.5

/** Para los topes de fotogramas seguidos, que se multiplican por la velocidad: en cámara lenta, los de siempre */
export const vecesDe = (v: number): number => Math.max(1, v)

/** El botón de avance rápido: normal, x2, x4 y otra vez normal; desde cámara lenta, a normal */
export const siguienteVelocidad = (v: Velocidad): Velocidad => (v === 1 ? 2 : v === 2 ? 4 : 1)
