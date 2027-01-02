/**
 * Vista de consola (v0.95.0): el inicio y las bibliotecas pensados para un mando que se engancha a los lados del iPhone
 * (el Razer Kishi V3 del usuario) o para la tele. Con el iPhone en horizontal, los juegos y las consolas van en filas
 * que se deslizan, todo a la vista y sin bajar, y abajo se ve lo que hace cada botón.
 */
import { EN_ORDENADOR } from './ordenador'
import { useSyncExternalStore } from 'react'
import { useAjustes, type Ajustes } from './ajustes'
import { modeloDe } from './mandoFisico'

const HORIZONTAL = '(orientation: landscape)'

function suscribir(f: () => void): () => void {
  const m = matchMedia(HORIZONTAL)
  m.addEventListener('change', f)
  return () => m.removeEventListener('change', f)
}

export const useHorizontal = (): boolean =>
  useSyncExternalStore(
    suscribir,
    () => matchMedia(HORIZONTAL).matches,
    () => false,
  )

/** Con un mando de los que se enganchan, o jugando en la tele, salvo que el usuario la haya quitado */
export const quiereVistaMando = (a: Pick<Ajustes, 'mandoFisico' | 'tele'>): boolean => EN_ORDENADOR || (a.mandoFisico?.vista !== false && (modeloDe(a.mandoFisico?.modelo).acoplado || !!a.tele?.activo))

export function useVistaMando(): boolean {
  const a = useAjustes()
  return useHorizontal() && quiereVistaMando(a)
}
