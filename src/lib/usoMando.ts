/**
 * Si se está usando el mando y qué hace cada botón ahora mismo (v0.95.0). Lo escribe `navegarMando.ts` y lo lee la
 * barra de ayuda (`AyudaMando`), que solo se ve con el mando en uso: un toque en la pantalla la quita.
 */
import { useSyncExternalStore } from 'react'

/** Los botones de los que habla la ayuda, por lo que hacen y no por cómo se llaman (eso depende del mando) */
export type BotonAyuda = 'aceptar' | 'volver' | 'opciones' | 'favorito' | 'hombros' | 'cruceta' | 'empezar'
export interface Ayuda {
  boton: BotonAyuda
  texto: string
}

interface Uso {
  enUso: boolean
  ayuda: readonly Ayuda[]
}

let uso: Uso = { enUso: false, ayuda: [] }
const oyentes = new Set<() => void>()

function cambiar(nuevo: Uso): void {
  uso = nuevo
  oyentes.forEach((f) => f())
}

export const usandoMando = (): boolean => uso.enUso

export function ponerUso(enUso: boolean): void {
  if (enUso !== uso.enUso) cambiar({ ...uso, enUso })
}

export function ponerAyuda(ayuda: readonly Ayuda[]): void {
  const igual = ayuda.length === uso.ayuda.length && ayuda.every((a, i) => a.boton === uso.ayuda[i].boton && a.texto === uso.ayuda[i].texto)
  if (!igual) cambiar({ ...uso, ayuda })
}

if (typeof window !== 'undefined') window.addEventListener('pointerdown', () => ponerUso(false), true)

export const useUsoMando = (): Uso =>
  useSyncExternalStore(
    (f) => {
      oyentes.add(f)
      return () => oyentes.delete(f)
    },
    () => uso,
    () => uso,
  )
