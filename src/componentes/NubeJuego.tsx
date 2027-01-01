/**
 * La nube de la carátula (v0.128.0, petición del usuario: que se vea de un vistazo dónde está cada juego).
 * Llena, el juego está en iCloud y no en el iPhone; vacía, está en el iPhone, listo para jugar; y vacía con una marca,
 * en los dos sitios, con su copia comprobada (v0.137.0).
 */
import { Cloud, CloudCheck, Monitor } from 'lucide-react'
import type { Juego } from '../lib/almacen'
import { DEL_ORDENADOR, EN_ORDENADOR } from '../lib/ordenador'
import { soloOrdenador } from '../lib/sistemas'
import { useSitio } from './Ordenador'

/** `suelta`: en su sitio de la fila y no encima de la carátula (vista de lista, v0.178.0) */
export function NubeJuego({ juego, suelta }: { juego: Juego; suelta?: boolean }) {
  const sitio = useSitio(juego.id)
  // En el ordenador (v0.222.0), lo que diga el programa; los de las consolas que aún no se juegan allí, sin nube
  if (EN_ORDENADOR && (!sitio || !DEL_ORDENADOR.includes(juego.sistema))) return null
  const fuera = EN_ORDENADOR ? sitio === 'icloud' : !!juego.enNube && !soloOrdenador(juego.sistema)
  const deAlli = !EN_ORDENADOR && soloOrdenador(juego.sistema)
  const Icono = deAlli ? Monitor : !EN_ORDENADOR && !fuera && juego.copiaNube ? CloudCheck : Cloud
  return (
    <span className={`grid place-items-center ${suelta ? `shrink-0 ${fuera ? 'text-acento dark:text-acento-oscuro' : 'text-zinc-400'}` : `absolute top-1.5 left-1.5 z-[1] size-6 rounded-full text-white ${fuera ? 'bg-acento dark:bg-acento-oscuro' : 'bg-black/55'}`}`} aria-hidden data-testid={deAlli ? 'en-ordenador' : fuera ? 'en-nube' : 'en-iphone'}>
      <Icono size={14} strokeWidth={2.25} fill={fuera && !deAlli ? 'currentColor' : 'none'} />
    </span>
  )
}

/** Qué quiere decir cada nube, para el pie de la biblioteca y la hoja de iCloud */
export function LeyendaNube() {
  if (EN_ORDENADOR)
    return (
      <>
        <Cloud size={14} strokeWidth={2.25} fill="currentColor" className="inline align-[-2px]" aria-hidden /> Nube llena: está en iCloud y se trae al tocarlo.{' '}
        <Cloud size={14} strokeWidth={2.25} className="inline align-[-2px]" aria-hidden /> Nube vacía: está en este ordenador.
      </>
    )
  return (
    <>
      <Cloud size={14} strokeWidth={2.25} fill="currentColor" className="inline align-[-2px]" aria-hidden /> Nube llena: está en iCloud y, al tocarlo, eliges su fichero.{' '}
      <Cloud size={14} strokeWidth={2.25} className="inline align-[-2px]" aria-hidden /> Nube vacía: está en el iPhone.{' '}
      <CloudCheck size={14} strokeWidth={2.25} className="inline align-[-2px]" aria-hidden /> Con marca: en los dos sitios.
    </>
  )
}
