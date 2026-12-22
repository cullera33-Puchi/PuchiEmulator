import { useEffect, useRef, type RefObject } from 'react'
import { modificarJuego } from '../lib/almacen'
import { registrar } from '../lib/registro'
import { useInterfaz } from './Interfaz'

/** Con el mando, Y pone y quita de favoritos el juego marcado (v0.95.0; lo pide `navegarMando.ts`) */
export function useFavoritoConMando(pantalla: RefObject<HTMLElement | null>, alCambiar: () => void | Promise<void>): void {
  const { avisar } = useInterfaz()
  const ref = useRef(alCambiar)
  ref.current = alCambiar
  useEffect(() => {
    const e = pantalla.current
    if (!e) return
    const cambiar = async (ev: Event) => {
      const id = (ev as CustomEvent<string>).detail
      const alternar = () => modificarJuego(id, (x) => ({ ...x, favorito: !x.favorito }))
      const j = await alternar()
      if (!j) return
      registrar('info', 'Favorito con el mando', { puesto: j.favorito ? 1 : 0 })
      await ref.current()
      avisar(j.favorito ? `«${j.nombre}», en favoritos` : `«${j.nombre}», fuera de favoritos`)
    }
    const f = (ev: Event) => void cambiar(ev)
    e.addEventListener('favorito', f)
    return () => e.removeEventListener('favorito', f)
  }, [pantalla])
}
