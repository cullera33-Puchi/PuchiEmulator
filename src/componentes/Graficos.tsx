/** Piezas de los gráficos y las cifras de Estadísticas, que usan «Tiempo» y «Resumen» (separadas en la v0.178.0). */
import type { Clock } from 'lucide-react'
import { useMemo, useRef, useState, type ReactNode } from 'react'
import { duracion, duracionCorta, type Columna, type FilaJuego } from '../lib/estadisticas'
import { plural } from '../lib/formato'
import { SISTEMAS } from '../lib/sistemas'

export function Tarjeta({ titulo, children, testid }: { titulo?: string; children: ReactNode; testid?: string }) {
  return (
    <section className="mb-5" data-testid={testid}>
      {titulo && <p className="cabecera-grupo">{titulo}</p>}
      <div className="lista p-4">{children}</div>
    </section>
  )
}

export function Cifra({ icono: Icono, valor, texto }: { icono: typeof Clock; valor: string; texto: string }) {
  return (
    <div className="lista flex flex-col gap-1 p-3.5">
      <Icono size={18} className="text-acento dark:text-acento-oscuro" aria-hidden />
      <span className="texto-22 leading-tight font-bold tabular-nums">{valor}</span>
      <span className="texto-13 leading-tight text-zinc-500">{texto}</span>
    </div>
  )
}

/** La carátula de un juego en pequeño o, sin ella, las letras de su consola con su color. */
export function Miniatura({ juego, imagen, numero }: { juego: Pick<FilaJuego, 'sistema'>; imagen?: string; numero?: number }) {
  const info = SISTEMAS[juego.sistema]
  return (
    <span className="relative size-11 shrink-0 overflow-hidden rounded-lg" style={{ background: info.color }}>
      {imagen ? <img decoding="sync" src={imagen} alt="" className="h-full w-full object-cover" /> : <span className="grid h-full place-items-center texto-10 font-bold text-white">{info.corto}</span>}
      {numero !== undefined && <span className="absolute top-0.5 left-0.5 grid size-4 place-items-center rounded-full bg-black/55 texto-10 font-bold text-white">{numero}</span>}
    </span>
  )
}

/** Cuántos juegos se ven debajo del gráfico antes de «Ver los N». */
const JUEGOS_COLUMNA = 5

/**
 * Columnas de un solo tono. Al tocar una, su tiempo encima y, debajo, los juegos de ese día, mes u hora (v0.144.0, petición del
 * usuario). Con el ratón, pasar por encima enseña el tiempo y el clic deja fija la columna, con sus juegos.
 */
export function GraficoColumnas({ datos, etiquetaCada = 1, resumen, juegosDe, caratulas }: { datos: Columna[]; etiquetaCada?: number; resumen: string; juegosDe: (clave: string) => FilaJuego[]; caratulas: Map<string, string> }) {
  const [elegida, setElegida] = useState<number | null>(null)
  const [fija, setFija] = useState<number | null>(null)
  const [todos, setTodos] = useState(false)
  const tipoToque = useRef('')
  const max = Math.max(...datos.map((d) => d.ms), 1)
  const detalle = elegida !== null ? datos[elegida] : null
  const juegos = useMemo(() => (fija !== null && datos[fija] ? juegosDe(datos[fija].clave) : []), [fija, datos, juegosDe])
  const maxJuego = Math.max(juegos[0]?.ms ?? 1, 1)
  const tocar = (i: number) => {
    setTodos(false)
    // Con el dedo, tocar la elegida la quita; con el ratón sigue debajo del cursor (v0.41.0, visto con WebKit)
    setElegida(fija === i && tipoToque.current !== 'mouse' ? null : i)
    setFija(fija === i ? null : i)
  }
  return (
    <div>
      <p className="mb-2 min-h-5 texto-15" aria-live="polite">
        {detalle ? (
          <>
            <span>{detalle.titulo.charAt(0).toUpperCase() + detalle.titulo.slice(1)}</span>: <span className="font-semibold tabular-nums">{detalle.ms ? duracion(detalle.ms) : 'sin jugar'}</span>
          </>
        ) : (
          <span className="text-zinc-500">{resumen}</span>
        )}
      </p>
      {/* En su propia línea: encima de la raya, la primera columna la tapaba (v0.144.0) */}
      <p className="mb-0.5 texto-11 text-zinc-400 tabular-nums" aria-hidden data-testid="maximo">
        {duracionCorta(max)}
      </p>
      <div className="relative h-36" role="group" aria-label={resumen} onPointerLeave={(e) => e.pointerType === 'mouse' && setElegida(fija)}>
        {/* Referencia: el máximo, con una línea fina y recesiva */}
        <span className="absolute top-0 right-0 left-0 border-t border-zinc-200 dark:border-zinc-800" aria-hidden />
        <div className="absolute inset-0 flex items-end gap-[2px] border-b border-zinc-300 dark:border-zinc-700">
          {datos.map((d, i) => (
            <button
              key={d.clave}
              className="flex h-full min-w-0 flex-1 items-end justify-center"
              aria-label={`${d.titulo}: ${d.ms ? duracion(d.ms) : 'sin jugar'}`}
              onPointerEnter={(e) => e.pointerType === 'mouse' && setElegida(i)}
              onPointerDown={(e) => (tipoToque.current = e.pointerType)}
              aria-pressed={fija === i}
              onClick={() => tocar(i)}
            >
              <span
                className={`block w-full max-w-6 rounded-t-[4px] transition-opacity ${elegida === null || elegida === i ? 'opacity-100' : 'opacity-40'} bg-acento dark:bg-acento-oscuro`}
                style={{ height: d.ms ? `max(3px, ${(d.ms / max) * 100}%)` : 0 }}
              />
            </button>
          ))}
        </div>
      </div>
      <div className="mt-1 flex gap-[2px]" aria-hidden>
        {datos.map((d, i) => (
          <span key={d.clave} className="min-w-0 flex-1 text-center texto-11 text-zinc-500">
            {i % etiquetaCada === 0 || i === datos.length - 1 ? d.etiqueta : ''}
          </span>
        ))}
      </div>
      {juegos.length > 0 && (
        <div className="mt-3 border-t border-zinc-200 pt-1 dark:border-zinc-800" data-testid="juegos-columna">
          {(todos ? juegos : juegos.slice(0, JUEGOS_COLUMNA)).map((j) => (
            <FilaBarra key={j.juegoId} izquierda={<Miniatura juego={j} imagen={caratulas.get(j.juegoId)} />} titulo={j.nombre} subtitulo={`${SISTEMAS[j.sistema].nombre}, ${plural(j.sesiones, 'partida', 'partidas')}`} valor={duracion(j.ms)} proporcion={j.ms / maxJuego} />
          ))}
          {juegos.length > JUEGOS_COLUMNA && (
            <button className="boton-texto mt-1 texto-15" onClick={() => setTodos(!todos)}>
              {todos ? 'Ver menos' : `Ver los ${juegos.length}`}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/** Fila con nombre, barra horizontal del acento y valor a la derecha. */
export function FilaBarra({ izquierda, titulo, subtitulo, valor, proporcion }: { izquierda?: ReactNode; titulo: string; subtitulo?: string; valor: string; proporcion: number }) {
  return (
    <div className="flex items-center gap-3 py-2">
      {izquierda}
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="truncate texto-15">{titulo}</span>
          <span className="shrink-0 texto-15 font-semibold tabular-nums">{valor}</span>
        </div>
        <div className="mt-1 h-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800">
          <div className="h-full rounded-full bg-acento dark:bg-acento-oscuro" style={{ width: `${Math.max(2, proporcion * 100)}%` }} />
        </div>
        {subtitulo && <p className="mt-1 truncate texto-12 text-zinc-500">{subtitulo}</p>}
      </div>
    </div>
  )
}
