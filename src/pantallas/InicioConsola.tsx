/**
 * El inicio del ordenador (v0.223.0), para la pantalla de la consola y para una tele: fondo negro del todo, la imagen del juego
 * marcado a la derecha fundida con el negro, su nombre en grande y dos filas, los juegos y las consolas.
 */
import { useEffect, useState } from 'react'
import { Star } from 'lucide-react'
import { BotonLargo } from '../componentes/BotonLargo'
import { DibujoConsola } from '../componentes/Consolas'
import { NubeJuego } from '../componentes/NubeJuego'
import { leerCapturas } from '../lib/capturas'
import { duracion } from '../lib/estadisticas'
import { cuando, plural } from '../lib/formato'
import { CONSOLAS_APP, SISTEMAS, type Consola } from '../lib/sistemas'
import type { InicioMandoProps } from './InicioMando'

/** La captura de la partida, si la app la tiene; si no, la carátula, que va desenfocada */
function useFondo(id: string | undefined, caratula: string | undefined): { url: string; captura: boolean } | null {
  const [f, setF] = useState<{ id: string; url: string } | null>(null)
  useEffect(() => {
    if (!id) return
    let vivo = true
    let url = ''
    // Al pasar deprisa por la fila no se lee la de cada juego
    const t = setTimeout(
      () =>
        void leerCapturas(id).then(
          (c) => {
            const b = c?.partida ?? c?.titulo
            if (!vivo || !b) return
            url = URL.createObjectURL(b)
            setF({ id, url })
          },
          () => undefined,
        ),
      120,
    )
    return () => {
      vivo = false
      clearTimeout(t)
      if (url) URL.revokeObjectURL(url)
    }
  }, [id])
  if (f && f.id === id) return { url: f.url, captura: true }
  return caratula ? { url: caratula, captura: false } : null
}

export function InicioConsola({ recientes, consolas, foto, cuantos, tiempoDe, alJugar, alOpciones, alAbrirConsola, alOpcionesConsola }: InicioMandoProps) {
  const [marcado, setMarcado] = useState<{ juego?: string; consola?: Consola }>({})
  const todas = [...consolas.conJuegos, ...consolas.sinJuegos]
  const r = recientes.find((x) => x.juego.id === marcado.juego) ?? (marcado.consola ? undefined : recientes[0])
  const c = r ? undefined : (marcado.consola ?? todas[0])
  const fondo = useFondo(r?.juego.id, r?.caratula)
  const ms = r ? tiempoDe(r.juego.id) : 0
  const n = c ? cuantos(c) : 0
  return (
    <div className="inicio-consola">
      <div className="fondo-consola" aria-hidden>
        {fondo && <img key={fondo.url} src={fondo.url} alt="" className={fondo.captura ? '' : 'borrosa'} />}
      </div>
      <div className="titular-consola" data-testid="detalle-mando">
        <p className="nombre">{r ? r.juego.nombre : c ? CONSOLAS_APP[c].nombre : ''}</p>
        <p className="datos">
          {r
            ? [SISTEMAS[r.juego.sistema].nombre, r.juego.ultimaVez ? cuando(r.juego.ultimaVez) : '', ms > 0 ? `${duracion(ms)} jugado` : ''].filter(Boolean).join(', ')
            : n
              ? plural(n, 'juego', 'juegos')
              : 'Sin juegos'}
        </p>
      </div>
      {recientes.length > 0 && (
        <div className="fila-mando sin-barra" data-fila data-testid="seguir-jugando" data-foco-inicial>
          {recientes.map((x, i) => (
            <BotonLargo
              key={x.juego.id}
              alMantener={() => alOpciones(x.juego)}
              className="caratula-mando"
              data-juego={x.juego.id}
              data-ayuda="Jugar"
              aria-label={i ? `${x.juego.nombre}, ${SISTEMAS[x.juego.sistema].nombre}: seguir` : `Seguir jugando a ${x.juego.nombre}`}
              onFocus={() => setMarcado({ juego: x.juego.id })}
              onClick={() => alJugar(x)}
            >
              {x.caratula ? (
                <img decoding="sync" src={x.caratula} alt="" draggable={false} />
              ) : (
                <span className="sin-caratula" style={{ background: `linear-gradient(160deg, ${SISTEMAS[x.juego.sistema].color}, #1c1c1e)` }}>
                  <span className="line-clamp-4">{x.juego.nombre}</span>
                </span>
              )}
              <NubeJuego juego={x.juego} />
              {x.juego.favorito && (
                <span className="absolute top-1.5 right-1.5 grid size-6 place-items-center rounded-full bg-black/55 text-amber-300">
                  <Star size={14} fill="currentColor" />
                </span>
              )}
            </BotonLargo>
          ))}
        </div>
      )}
      <div className="fila-mando sin-barra" data-fila data-testid="consolas" data-foco-inicial>
        {todas.map((x) => {
          const f = foto(x)
          return (
            <BotonLargo
              key={x}
              alMantener={() => alOpcionesConsola(x)}
              className={`consola-mando ${cuantos(x) ? '' : 'vacia'}`}
              data-ayuda="Abrir"
              data-con-opciones=""
              aria-label={`${CONSOLAS_APP[x].nombre}, ${cuantos(x) ? plural(cuantos(x), 'juego', 'juegos') : 'sin juegos'}`}
              onFocus={() => setMarcado({ consola: x })}
              onClick={() => alAbrirConsola(x)}
            >
              <span className="dibujo">{f ? <img decoding="sync" src={f} alt="" className="h-full w-full rounded-lg object-cover" /> : <DibujoConsola consola={x} />}</span>
              <span className="relative w-full truncate texto-12 font-semibold">{CONSOLAS_APP[x].titulo}</span>
            </BotonLargo>
          )
        })}
      </div>
    </div>
  )
}
