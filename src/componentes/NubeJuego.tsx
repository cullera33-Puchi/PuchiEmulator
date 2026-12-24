/**
 * La nube de la carátula (v0.128.0, petición del usuario: que se vea de un vistazo dónde está cada juego).
 * Llena, el juego está en iCloud y no en el iPhone; vacía, está en el iPhone, listo para jugar; y vacía con una marca,
 * en los dos sitios, con su copia comprobada (v0.137.0).
 */
import { Cloud, CloudCheck } from 'lucide-react'
import type { Juego } from '../lib/almacen'

export function NubeJuego({ juego }: { juego: Juego }) {
  const fuera = !!juego.enNube
  const Icono = !fuera && juego.copiaNube ? CloudCheck : Cloud
  return (
    <span className={`absolute top-1.5 left-1.5 z-[1] grid size-6 place-items-center rounded-full text-white ${fuera ? 'bg-acento dark:bg-acento-oscuro' : 'bg-black/55'}`} aria-hidden data-testid={fuera ? 'en-nube' : 'en-iphone'}>
      <Icono size={14} strokeWidth={2.25} fill={fuera ? 'currentColor' : 'none'} />
    </span>
  )
}

/** Qué quiere decir cada nube, para el pie de la biblioteca y la hoja de iCloud */
export function LeyendaNube() {
  return (
    <>
      <Cloud size={14} strokeWidth={2.25} fill="currentColor" className="inline align-[-2px]" aria-hidden /> Nube llena: está en iCloud y, al tocarlo, eliges su fichero.{' '}
      <Cloud size={14} strokeWidth={2.25} className="inline align-[-2px]" aria-hidden /> Nube vacía: está en el iPhone.{' '}
      <CloudCheck size={14} strokeWidth={2.25} className="inline align-[-2px]" aria-hidden /> Con marca: en los dos sitios.
    </>
  )
}
