/**
 * «Explorar» de Estadísticas (v0.194.0, pedido por el usuario: buscar por impacto en todas las plataformas). Arriba, cuántos
 * juegos hay en cada tramo; tocar uno deja solo esos. Lo elegido en un eje se queda al pasar a otro, así que se combinan. Debajo,
 * los juegos en grupos, los de la app y los de fuera. Tocar uno abre su ficha.
 */
import { Check, ChevronDown, Search, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { DatosCritica, EntradaDiario, EstadoJuego, Juego, JuegoFuera, Ranura } from '../lib/almacen'
import { ESTADOS, NOMBRE_ESTADO } from '../lib/biblioteca'
import { explorar, hayDatos, juntarJuegos, lugaresDe, TRAMOS_DE, type Eje, type JuegoExplorado } from '../lib/explorar'
import { plural } from '../lib/formato'
import { BarrasImpacto, DatosCortos } from './Critica'
import { Caratula, HojaNota } from './Diario'
import { HojaFuera } from './Fuera'
import { Hoja, Segmentado } from './Interfaz'
import { useOpcionesJuego } from './OpcionesJuego'

const EJES: [Eje, string][] = [
  ['impacto', 'Impacto'],
  ['critica', 'Metacritic'],
  ['mia', 'Mi nota'],
  ['duracion', 'Duración'],
  ['tactil', 'Sin mando'],
]
const NOMBRE_EJE: Record<Eje, string> = { impacto: 'Impacto histórico', critica: 'Nota de Metacritic', mia: 'Mi nota', duracion: 'Lo que duran', tactil: 'Lo fácil que es sin mando' }
/** Cuántos de cada grupo se ven antes de «Ver los N» */
const A_LA_VISTA = 6

interface Props {
  juegos: Juego[]
  fuera: JuegoFuera[]
  critica: DatosCritica[]
  /** Mis notas, también las de los juegos que ya no están */
  diario: EntradaDiario[]
  caratulas: Map<string, string>
  alJugar: (juego: Juego, reanudar: boolean, cargar?: Ranura) => void
  alCambiar: () => Promise<void>
  alCambiarCaratulas: () => Promise<void>
}

function Filtro({ etiqueta, valor, todos, opciones, alCambiar }: { etiqueta: string; valor: string; todos: string; opciones: [string, string][]; alCambiar: (v: string) => void }) {
  const [abierta, setAbierta] = useState(false)
  const puesto = !!valor
  // Con una hoja y no con un desplegable: al del iPhone no se llega con el mando (v0.195.0)
  return (
    <>
    <button aria-label={`${etiqueta}: ${puesto ? (opciones.find(([v]) => v === valor)?.[1] ?? valor) : 'cualquiera'}`} onClick={() => setAbierta(true)} className={`flex text-left min-h-9 min-w-0 flex-1 items-center gap-1 rounded-[10px] px-3 texto-14 ${puesto ? 'bg-acento text-white dark:bg-acento-oscuro' : 'bg-white dark:bg-zinc-900'}`}>
      <span className="min-w-0 flex-1 truncate">{puesto ? (opciones.find(([v]) => v === valor)?.[1] ?? valor) : todos}</span>
      <ChevronDown size={16} className="shrink-0 opacity-60" aria-hidden />
    </button>
    <Hoja abierta={abierta} alCerrar={() => setAbierta(false)} titulo={etiqueta}>
      <div className="lista" role="radiogroup" aria-label={etiqueta}>
        {([['', 'Cualquiera'], ...opciones] as [string, string][]).map(([v, n], i) => (
          <div key={v}>
            {i > 0 && <div className="separador" />}
            <button
              className="fila"
              role="radio"
              aria-checked={v === valor}
              onClick={() => {
                alCambiar(v)
                setAbierta(false)
              }}
            >
              <span className="min-w-0 flex-1 truncate">{n}</span>
              {v === valor && <Check size={20} className="text-acento dark:text-acento-oscuro" />}
            </button>
          </div>
        ))}
      </div>
    </Hoja>
    </>
  )
}

function Fila({ juego: j, eje, imagen, alTocar }: { juego: JuegoExplorado; eje: Eje; imagen?: string; alTocar: () => void }) {
  return (
    <button className="flex w-full items-center gap-3 px-4 py-2.5 text-left active:bg-zinc-100 dark:active:bg-zinc-800" data-testid="fila-explorar" onClick={alTocar}>
      <Caratula sistema={j.sistema} plataforma={j.plataforma} imagen={imagen} />
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 texto-16 leading-tight">{j.nombre}</span>
        <span className="mt-0.5 block truncate texto-12 text-zinc-500">
          {j.lugar}, {NOMBRE_ESTADO[j.estado].toLowerCase()}
        </span>
        <DatosCortos critica={j.critica} mia={j.mia} className="mt-1" />
        {eje === 'tactil' && j.critica?.tactilPorque && <span className="mt-1 line-clamp-2 texto-13 leading-snug text-zinc-600 dark:text-zinc-400">{j.critica.tactilPorque}</span>}
        {eje === 'impacto' && j.critica?.porque && <span className="mt-1 line-clamp-2 texto-13 leading-snug text-zinc-600 dark:text-zinc-400">{j.critica.porque}</span>}
      </span>
    </button>
  )
}

export function Explorar({ juegos, fuera, critica, diario, caratulas, alJugar, alCambiar, alCambiarCaratulas }: Props) {
  const [eje, setEje] = useState<Eje>('impacto')
  const [tramos, setTramos] = useState<Partial<Record<Eje, number>>>({})
  const [texto, setTexto] = useState('')
  const [lugar, setLugar] = useState('')
  const [estado, setEstado] = useState('')
  const [enteros, setEnteros] = useState<Set<string>>(new Set())
  const [ficha, setFicha] = useState<string | null>(null)
  const [quitado, setQuitado] = useState<string | null>(null)
  const opciones = useOpcionesJuego({ alJugar, alCambiar: alCambiarCaratulas })

  const todos = useMemo(() => juntarJuegos(juegos, fuera, critica, diario), [juegos, fuera, critica, diario])
  const lugares = useMemo(() => lugaresDe(todos), [todos])
  const r = useMemo(() => explorar(todos, eje, { texto, lugar: lugar || undefined, estado: (estado || undefined) as EstadoJuego | undefined, tramos }), [todos, eje, texto, lugar, estado, tramos])
  const mayor = Math.max(1, ...r.barras.map((b) => b.cuantos))
  const elegir = (e: Eje, clave: number | undefined) => setTramos((t) => ({ ...t, [e]: clave }))
  const deOtros = EJES.filter(([e]) => e !== eje && tramos[e] !== undefined)

  const abrir = (j: JuegoExplorado) => {
    const suyo = j.sistema && juegos.find((x) => x.id === j.id)
    if (suyo) void opciones.abrir(suyo)
    else if (j.quitado) setQuitado(j.id)
    else setFicha(j.id)
  }

  if (!hayDatos(todos))
    return (
      <div className="mt-16 flex flex-col items-center px-6 text-center" data-testid="explorar-vacio">
        <BarrasImpacto impacto={3} grande />
        <p className="mt-4 texto-20 font-semibold">Aún no hay datos</p>
        <p className="mt-2 texto-15 text-zinc-500">Pon tu nota a los juegos que termines, y la de Metacritic, la duración y el impacto histórico en Ajustes, «Tu biblioteca y Claude». Aquí podrás buscar entre todos.</p>
      </div>
    )

  return (
    <div data-testid="explorar">
      <label className="mb-2 flex min-h-9 items-center gap-1.5 rounded-[10px] bg-zinc-200/80 px-2 text-zinc-500 dark:bg-zinc-800">
        <Search size={17} className="shrink-0" />
        <input
          type="search"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          placeholder={`Buscar en ${plural(todos.length, 'juego', 'juegos')}`}
          aria-label="Buscar en todos los juegos"
          enterKeyHint="search"
          className="h-full min-w-0 flex-1 bg-transparent texto-17 text-black outline-none placeholder:text-zinc-500 dark:text-white [&::-webkit-search-cancel-button]:hidden"
        />
        {texto && (
          <button className="grid size-6 place-items-center rounded-full bg-zinc-400 text-white dark:bg-zinc-600" aria-label="Borrar la búsqueda" onClick={() => setTexto('')}>
            <X size={14} strokeWidth={3} />
          </button>
        )}
      </label>
      <div className="mb-4 flex gap-2">
        <Filtro etiqueta="Plataforma" valor={lugar} todos="Plataforma: todas" opciones={lugares.map(([l, n]) => [l, `${l} (${n})`])} alCambiar={setLugar} />
        <Filtro etiqueta="Estado" valor={estado} todos="Estado: todos" opciones={ESTADOS.map((e) => [e, NOMBRE_ESTADO[e]])} alCambiar={setEstado} />
      </div>

      <Segmentado etiqueta="Ver por" valor={eje} opciones={EJES} alCambiar={setEje} />
      <div className="lista mt-3 mb-2 px-2 py-2" role="group" aria-label={NOMBRE_EJE[eje]}>
        {r.barras.map((b) => {
          const puesto = tramos[eje] === b.clave
          const apagado = tramos[eje] !== undefined && !puesto
          return (
            <button
              key={b.clave}
              className={`flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left disabled:opacity-40 ${puesto ? 'bg-acento/10 dark:bg-acento-oscuro/20' : ''}`}
              aria-pressed={puesto}
              aria-label={`${b.nombre}: ${plural(b.cuantos, 'juego', 'juegos')}`}
              disabled={!b.cuantos && !puesto}
              onClick={() => elegir(eje, puesto ? undefined : b.clave)}
            >
              {eje === 'impacto' && <span className="w-3 shrink-0 text-center texto-17 font-bold tabular-nums">{b.clave}</span>}
              <span className="min-w-0 flex-1">
                <span className="block truncate texto-14">{b.nombre}</span>
                <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                  <span className={`block h-full rounded-full ${eje === 'mia' ? 'bg-mia dark:bg-mia-oscuro' : 'bg-acento dark:bg-acento-oscuro'} ${apagado ? 'opacity-35' : ''}`} style={{ width: `${(100 * b.cuantos) / mayor}%` }} />
                </span>
              </span>
              <span className={`w-8 shrink-0 text-right texto-15 tabular-nums ${puesto ? 'font-semibold' : 'text-zinc-500'}`}>{b.cuantos}</span>
            </button>
          )
        })}
      </div>
      <p className="pie-grupo mb-4">
        Toca una línea para ver solo esos juegos, y se suma a lo que elijas en las otras vistas.
        {r.sinDato ? ` ${plural(r.sinDato, 'juego no tiene este dato y no sale', 'juegos no tienen este dato y no salen')}.` : ''}
      </p>

      {deOtros.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-2">
          {deOtros.map(([e, nombre]) => {
            const t = TRAMOS_DE[e].find((x) => x.clave === tramos[e])!
            const que = e === 'impacto' ? `${nombre} ${t.clave}` : `${nombre}: ${t.nombre.toLowerCase()}`
            return (
              <button key={e} className="flex min-h-8 items-center gap-1.5 rounded-full bg-acento px-3.5 texto-14 font-medium text-white dark:bg-acento-oscuro" aria-label={`Quitar ${que}`} onClick={() => elegir(e, undefined)}>
                {que}
                <X size={14} strokeWidth={3} aria-hidden />
              </button>
            )
          })}
        </div>
      )}

      <div data-foco-inicial>
        {r.grupos.map((g) => {
          const clave = `${eje}-${g.clave}`
          const entero = tramos[eje] !== undefined || enteros.has(clave)
          const vistos = entero ? g.juegos : g.juegos.slice(0, A_LA_VISTA)
          return (
            <section key={clave} className="mb-5" data-testid="grupo-explorar">
              <p className="cabecera-grupo">
                {eje === 'impacto' ? `Impacto ${g.clave}: ${g.nombre.toLowerCase()}` : g.nombre} <span className="tabular-nums">({g.juegos.length})</span>
              </p>
              <div className="lista">
                {vistos.map((j, i) => (
                  <div key={j.id}>
                    {i > 0 && <div className="separador" />}
                    <Fila juego={j} eje={eje} imagen={caratulas.get(j.id)} alTocar={() => abrir(j)} />
                  </div>
                ))}
                {g.juegos.length > vistos.length && (
                  <>
                    <div className="separador" />
                    <button className="fila text-acento dark:text-acento-oscuro" onClick={() => setEnteros((s) => new Set(s).add(clave))}>
                      Ver los {g.juegos.length}
                    </button>
                  </>
                )}
              </div>
            </section>
          )
        })}
      </div>
      {!r.total && <p className="mt-8 text-center texto-15 text-zinc-500">Ningún juego cumple todo a la vez</p>}

      {opciones.elementos}
      <HojaNota entrada={diario.find((e) => e.id === quitado) ?? null} enBiblioteca={false} alCerrar={() => setQuitado(null)} alCambiar={alCambiar} />
      <HojaFuera id={ficha} fuera={fuera} caratulas={caratulas} alCerrar={() => setFicha(null)} alCambiar={alCambiar} alCambiarCaratulas={alCambiarCaratulas} />
    </div>
  )
}
