/**
 * El inicio en la vista de consola (v0.95.0, `useVistaMando`): dos filas que se deslizan, los últimos juegos arriba con
 * su carátula entera y las consolas debajo, todo a la vista en un iPhone en horizontal. Debajo de los juegos, el nombre y
 * los datos del que está marcado.
 */
import { useState } from 'react'
import { LibraryBig, Star } from 'lucide-react'
import { BotonLargo } from '../componentes/BotonLargo'
import { DibujoConsola } from '../componentes/Consolas'
import { NubeJuego } from '../componentes/NubeJuego'
import type { Juego } from '../lib/almacen'
import { duracion } from '../lib/estadisticas'
import { cuando, plural } from '../lib/formato'
import { CONSOLAS_APP, SISTEMAS, type Consola } from '../lib/sistemas'

export interface Reciente {
  juego: Juego
  caratula?: string
  reanudar: boolean
}

export interface InicioMandoProps {
  recientes: Reciente[]
  consolas: { conJuegos: Consola[]; sinJuegos: Consola[] }
  foto: (c: Consola) => string | undefined
  cuantos: (c: Consola) => number
  tiempoDe: (id: string) => number
  alJugar: (r: Reciente) => void
  alOpciones: (j: Juego) => void
  alAbrirConsola: (c: Consola) => void
  alOpcionesConsola: (c: Consola) => void
  /** Los de todas las consolas, con sus filtros y las listas (v0.233.0) */
  alAbrirTodas: () => void
}

export function InicioMando({ recientes, consolas, foto, cuantos, tiempoDe, alJugar, alOpciones, alAbrirConsola, alOpcionesConsola, alAbrirTodas }: InicioMandoProps) {
  const [marcado, setMarcado] = useState<string | null>(null)
  const actual = (recientes.find((r) => r.juego.id === marcado) ?? recientes[0])?.juego
  const ms = actual ? tiempoDe(actual.id) : 0
  return (
    <>
      {actual && (
        <>
          <div className="fila-mando sin-barra" data-fila data-testid="seguir-jugando" data-foco-inicial>
            {recientes.map((r, i) => (
              <BotonLargo
                key={r.juego.id}
                alMantener={() => alOpciones(r.juego)}
                className="caratula-mando"
                data-juego={r.juego.id}
                data-ayuda={r.juego.enNube ? 'Descargar' : 'Jugar'}
                aria-label={i ? `${r.juego.nombre}, ${SISTEMAS[r.juego.sistema].nombre}: seguir${r.juego.enNube ? ', en iCloud' : ''}` : `Seguir jugando a ${r.juego.nombre}${r.juego.enNube ? ', en iCloud' : ''}`}
                onFocus={() => setMarcado(r.juego.id)}
                onClick={() => alJugar(r)}
              >
                {r.caratula ? (
                  <img decoding="sync" src={r.caratula} alt="" draggable={false} />
                ) : (
                  <span className="sin-caratula" style={{ background: `linear-gradient(160deg, ${SISTEMAS[r.juego.sistema].color}, #1c1c1e)` }}>
                    <span className="line-clamp-4">{r.juego.nombre}</span>
                  </span>
                )}
                <NubeJuego juego={r.juego} />
                {r.juego.favorito && (
                  <span className="absolute top-1.5 right-1.5 grid size-6 place-items-center rounded-full bg-black/55 text-amber-300">
                    <Star size={14} fill="currentColor" />
                  </span>
                )}
              </BotonLargo>
            ))}
          </div>
          <p className="mb-2 flex min-w-0 items-baseline gap-2.5" data-testid="detalle-mando">
            <span className="truncate texto-19 font-bold">{actual.nombre}</span>
            <span className="shrink-0 texto-13 text-zinc-500">
              {SISTEMAS[actual.sistema].nombre}
              {actual.ultimaVez ? `, ${cuando(actual.ultimaVez)}` : ''}
              {ms > 0 && `, ${duracion(ms)} jugado`}
            </span>
          </p>
        </>
      )}
      <div className="fila-mando sin-barra" data-fila data-testid="consolas" data-foco-inicial>
        {[...consolas.conJuegos, ...consolas.sinJuegos].map((c) => {
          const n = cuantos(c)
          const f = foto(c)
          return (
            <BotonLargo
              key={c}
              alMantener={() => alOpcionesConsola(c)}
              className={`consola-mando ${n ? '' : 'vacia'}`}
              data-ayuda="Abrir"
              data-con-opciones=""
              aria-label={`${CONSOLAS_APP[c].nombre}, ${n ? plural(n, 'juego', 'juegos') : 'sin juegos'}`}
              onClick={() => alAbrirConsola(c)}
            >
              <span className="absolute inset-0 opacity-20" style={{ background: `linear-gradient(160deg, transparent 30%, ${CONSOLAS_APP[c].color})` }} />
              <span className="dibujo">{f ? <img decoding="sync" src={f} alt="" className="h-full w-full rounded-lg object-cover" /> : <DibujoConsola consola={c} />}</span>
              <span className="relative w-full truncate texto-12 font-semibold">{CONSOLAS_APP[c].titulo}</span>
            </BotonLargo>
          )
        })}
        {consolas.conJuegos.length > 1 && (
          <button className="consola-mando" data-ayuda="Abrir" aria-label="Todos los juegos" onClick={alAbrirTodas}>
            <span className="dibujo grid place-items-center text-zinc-400">
              <LibraryBig size={40} strokeWidth={1.5} aria-hidden />
            </span>
            <span className="relative w-full truncate texto-12 font-semibold">Todos</span>
          </button>
        )}
      </div>
    </>
  )
}
