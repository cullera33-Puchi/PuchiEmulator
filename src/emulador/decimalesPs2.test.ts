import { expect, it } from 'vitest'
import { decimalesEnteros } from './decimalesPs2'

it('las cuentas con todo el alcance de la consola, solo en los juegos que las necesitan', () => {
  expect(['SLES55495', 'SLES50490', 'SCES50490', 'PUCH00001'].map(decimalesEnteros)).toEqual([true, false, true, true])
  expect(['SCES51719', 'SLES53561', 'SLUS00001', ''].map(decimalesEnteros)).toEqual([false, true, false, false])
})
