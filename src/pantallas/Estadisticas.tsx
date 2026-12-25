/**
 * Estadísticas: tiempo jugado por periodo, por día o mes, por juego y por consola, a qué hora se
 * juega y récords. Un solo tono (el acento) para todas las marcas: lo que distingue juegos y consolas
 * es su nombre escrito, nunca el color. Pantalla apilada sobre el inicio.
 */
import { BarChart3, ChevronLeft, Clock, Flame, Gamepad2, Timer, Trophy } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useVolverDeslizando } from '../componentes/gestos'
import { Segmentado } from '../componentes/Interfaz'
import { listarCaratulas, listarJuegos, listarSesiones, type Juego } from '../lib/almacen'
import { ESTADOS, NOMBRE_ESTADO, resumenEstados, terminados } from '../lib/biblioteca'
import {
  columnas,
  delPeriodo,
  duracion,
  duracionCorta,
  franjaFavorita,
  juegosDeColumna,
  porConsola,
  porHora,
  porJuego,
  racha,
  records,
  total,
  type Columna,
  type FilaJuego,
  type Periodo,
  type SesionJuego,
} from '../lib/estadisticas'
import { cuandoCorto, plural } from '../lib/formato'
import { CONSOLAS, CONSOLAS_APP, consolaDe, SISTEMAS, type Consola } from '../lib/sistemas'

const PERIODOS: [Periodo, string][] = [
  ['semana', 'Semana'],
  ['mes', 'Mes'],
  ['ano', 'Año'],
  ['siempre', 'Siempre'],
]

const TEXTO_PERIODO: Record<Periodo, string> = {
  semana: 'en los últimos 7 días',
  mes: 'en los últimos 30 días',
  ano: 'en los últimos 12 meses',
  siempre: 'desde que usas la app',
}

function Tarjeta({ titulo, children, testid }: { titulo?: string; children: ReactNode; testid?: string }) {
  return (
    <section className="mb-5" data-testid={testid}>
      {titulo && <p className="cabecera-grupo">{titulo}</p>}
      <div className="lista p-4">{children}</div>
    </section>
  )
}

function Cifra({ icono: Icono, valor, texto }: { icono: typeof Clock; valor: string; texto: string }) {
  return (
    <div className="lista flex flex-col gap-1 p-3.5">
      <Icono size={18} className="text-acento dark:text-acento-oscuro" aria-hidden />
      <span className="texto-22 leading-tight font-bold tabular-nums">{valor}</span>
      <span className="texto-13 leading-tight text-zinc-500">{texto}</span>
    </div>
  )
}

/** La carátula de un juego en pequeño o, sin ella, las letras de su consola con su color. */
function Miniatura({ juego, imagen, numero }: { juego: FilaJuego; imagen?: string; numero?: number }) {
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
function GraficoColumnas({ datos, etiquetaCada = 1, resumen, juegosDe, caratulas }: { datos: Columna[]; etiquetaCada?: number; resumen: string; juegosDe: (clave: string) => FilaJuego[]; caratulas: Map<string, string> }) {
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
function FilaBarra({ izquierda, titulo, subtitulo, valor, proporcion }: { izquierda?: ReactNode; titulo: string; subtitulo?: string; valor: string; proporcion: number }) {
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

export function Estadisticas({ alVolver }: { alVolver: () => void }) {
  const pantalla = useRef<HTMLDivElement>(null)
  useVolverDeslizando(pantalla, alVolver)
  const [sesiones, setSesiones] = useState<SesionJuego[] | null>(null)
  const [caratulas, setCaratulas] = useState<Map<string, string>>(new Map())
  const [juegos, setJuegos] = useState<Juego[]>([])
  const [periodo, setPeriodo] = useState<Periodo>('semana')
  const [todos, setTodos] = useState(false)
  const ahora = useMemo(() => Date.now(), [])

  const cargar = useCallback(async () => {
    const [s, c, j] = await Promise.all([listarSesiones(), listarCaratulas(), listarJuegos()])
    setSesiones(s)
    setJuegos(j)
    setCaratulas((antes) => {
      antes.forEach((u) => URL.revokeObjectURL(u))
      return new Map(c.map((x) => [x.id, URL.createObjectURL(new Blob([x.datos], { type: 'image/jpeg' }))]))
    })
  }, [])

  useEffect(() => {
    void cargar()
  }, [cargar])

  const d = useMemo(() => {
    if (!sesiones) return null
    const del = delPeriodo(sesiones, periodo, ahora)
    const juegos = porJuego(del)
    // Game Boy y Game Boy Color cuentan juntas, como en el resto de la app
    const consolas = new Map<Consola, number>()
    for (const [s, ms] of porConsola(del)) consolas.set(consolaDe(s), (consolas.get(consolaDe(s)) ?? 0) + ms)
    const horas = porHora(del)
    const cols = columnas(sesiones, periodo, ahora)
    const t = total(del)
    const dias = cols.length
    return {
      total: t,
      // Los juegos de cada columna salen de las mismas partidas del periodo
      juegosDe: (clave: string) => juegosDeColumna(del, clave),
      sesiones: del.length,
      juegos,
      consolas,
      horas,
      cols,
      media: periodo === 'semana' || periodo === 'mes' ? t / dias : 0,
      racha: racha(sesiones, ahora),
      records: records(del),
      franja: franjaFavorita(horas),
    }
  }, [sesiones, periodo, ahora])

  const horasColumnas: Columna[] = useMemo(() => (d?.horas ?? []).map((ms, h) => ({ clave: String(h), etiqueta: String(h), titulo: `De ${h}:00 a ${h + 1}:00`, ms })), [d])
  const maxJuego = Math.max(...(d?.juegos.map((j) => j.ms) ?? [1]), 1)
  const maxConsola = Math.max(...(d ? [...d.consolas.values()] : [1]), 1)

  return (
    <div ref={pantalla} className="min-h-dvh bg-[#F2F2F7] dark:bg-black">
      <div className="mx-auto max-w-lg px-4" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 32px)' }}>
        <div className="cabecera-fija sticky top-0 z-10 -mx-4 mb-3 grid grid-cols-[1fr_auto_1fr] items-center gap-x-2 bg-[#F2F2F7]/85 px-2 backdrop-blur-xl dark:bg-black/85">
          <button className="boton-texto flex items-center justify-self-start" data-volver onClick={alVolver}>
            <ChevronLeft size={26} /> Consolas
          </button>
          <h1 className="texto-17 font-semibold">Estadísticas</h1>
        </div>

        <div className="mb-5">
          <Segmentado etiqueta="Periodo" valor={periodo} opciones={PERIODOS} alCambiar={setPeriodo} />
        </div>

        {d && sesiones && sesiones.length === 0 && (
          <div className="mt-16 flex flex-col items-center px-6 text-center">
            <BarChart3 size={56} strokeWidth={1.25} className="text-zinc-400" />
            <p className="mt-4 texto-20 font-semibold">Aún no hay partidas</p>
            <p className="mt-2 texto-15 text-zinc-500">Juega un rato y aquí verás cuánto tiempo llevas, a qué juegas más y cuándo.</p>
          </div>
        )}

        {d && sesiones && sesiones.length > 0 && (
          <>
            <section className="mb-5 px-1" data-testid="total">
              <p className="texto-40 leading-none font-bold tracking-tight tabular-nums">{d.total ? duracion(d.total) : '0 min'}</p>
              <p className="mt-1.5 texto-15 text-zinc-500">
                jugadas {TEXTO_PERIODO[periodo]}
                {d.media >= 60_000 ? `, unos ${duracion(d.media)} al día` : ''}
              </p>
            </section>

            <div className="mb-5 grid grid-cols-2 gap-3">
              <Cifra icono={Gamepad2} valor={String(d.sesiones)} texto={d.sesiones === 1 ? 'partida' : 'partidas'} />
              <Cifra icono={Timer} valor={d.sesiones ? duracionCorta(d.total / d.sesiones) : '0 min'} texto="de media por partida" />
              <Cifra icono={Flame} valor={plural(d.racha.actual, 'día', 'días')} texto={`seguidos jugando; tu récord, ${plural(d.racha.mejor, 'día', 'días')}`} />
              <Cifra icono={Trophy} valor={String(d.juegos.length)} texto={d.juegos.length === 1 ? 'juego distinto' : 'juegos distintos'} />
            </div>

            <Tarjeta titulo={periodo === 'semana' || periodo === 'mes' ? 'Tiempo por día' : 'Tiempo por mes'} testid="grafico-tiempo">
              <GraficoColumnas
                key={periodo}
                juegosDe={d.juegosDe}
                caratulas={caratulas}
                datos={d.cols}
                etiquetaCada={periodo === 'mes' ? 5 : 1}
                resumen={d.records.mejorDia ? `Tu mejor día: ${cuandoCorto(new Date(d.records.mejorDia.clave + 'T12:00').getTime(), ahora)}, ${duracion(d.records.mejorDia.ms)}` : 'Toca una barra para ver a qué jugaste'}
              />
            </Tarjeta>

            {d.juegos.length > 0 && (
              <Tarjeta titulo="Tus juegos" testid="tus-juegos">
                {(todos ? d.juegos : d.juegos.slice(0, 6)).map((j, i) => {
                  const info = SISTEMAS[j.sistema]
                  return (
                    <FilaBarra
                      key={j.juegoId}
                      izquierda={<Miniatura juego={j} imagen={caratulas.get(j.juegoId)} numero={i + 1} />}
                      titulo={j.nombre}
                      subtitulo={`${info.nombre}, ${plural(j.sesiones, 'partida', 'partidas')}, ${cuandoCorto(j.ultima, ahora)}`}
                      valor={duracion(j.ms)}
                      proporcion={j.ms / maxJuego}
                    />
                  )
                })}
                {d.juegos.length > 6 && (
                  <button className="boton-texto mt-1 texto-15" onClick={() => setTodos(!todos)}>
                    {todos ? 'Ver menos' : `Ver los ${d.juegos.length}`}
                  </button>
                )}
              </Tarjeta>
            )}

            {d.consolas.size > 0 && (
              <Tarjeta titulo="Por consola" testid="por-consola">
                {CONSOLAS
                  .filter((s) => d.consolas.get(s))
                  .sort((a, b) => (d.consolas.get(b) ?? 0) - (d.consolas.get(a) ?? 0))
                  .map((s) => {
                    const ms = d.consolas.get(s) ?? 0
                    return <FilaBarra key={s} titulo={CONSOLAS_APP[s].nombre} valor={duracion(ms)} subtitulo={`${Math.round((ms / Math.max(d.total, 1)) * 100)} % del tiempo`} proporcion={ms / maxConsola} />
                  })}
              </Tarjeta>
            )}

            <Tarjeta titulo="Cuándo juegas" testid="cuando-juegas">
              <GraficoColumnas key={periodo} juegosDe={d.juegosDe} caratulas={caratulas} datos={horasColumnas} etiquetaCada={6} resumen={d.franja ? `Juegas sobre todo ${d.franja}` : 'Toca una barra para ver a qué jugaste'} />
            </Tarjeta>

            <Tarjeta titulo="Récords">
              <div className="flex flex-col gap-3 texto-15">
                {d.records.sesionMasLarga && (
                  <div className="flex items-center justify-between gap-3">
                    <span className="min-w-0">
                      <span className="block">Partida más larga</span>
                      <span className="block truncate texto-13 text-zinc-500">
                        {d.records.sesionMasLarga.nombre}, {cuandoCorto(d.records.sesionMasLarga.inicio, ahora)}
                      </span>
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums">{duracion(d.records.sesionMasLarga.ms)}</span>
                  </div>
                )}
                {d.records.mejorDia && (
                  <div className="flex items-center justify-between gap-3">
                    <span>Día con más juego</span>
                    <span className="shrink-0 text-right">
                      <span className="block font-semibold tabular-nums">{duracion(d.records.mejorDia.ms)}</span>
                      <span className="block texto-13 text-zinc-500">{cuandoCorto(new Date(d.records.mejorDia.clave + 'T12:00').getTime(), ahora)}</span>
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between gap-3">
                  <span>Mejor racha</span>
                  <span className="font-semibold tabular-nums">{plural(d.racha.mejor, 'día', 'días')}</span>
                </div>
                {periodo !== 'siempre' && (
                  <div className="flex items-center justify-between gap-3">
                    <span>Desde que usas la app</span>
                    <span className="font-semibold tabular-nums">{duracion(total(sesiones))}</span>
                  </div>
                )}
              </div>
            </Tarjeta>
            <p className="pie-grupo">Cuenta el tiempo con el juego en marcha. Si pasas más de 10 minutos sin tocar un botón, el reloj se para hasta que vuelves a jugar.</p>
          </>
        )}

        {juegos.length > 0 && <TusJuegosPorEstado juegos={juegos} caratulas={caratulas} ahora={ahora} />}
      </div>
    </div>
  )
}

/** Tu colección por estado y los juegos terminados, con su fecha (v0.15.0). No depende del periodo. */
function TusJuegosPorEstado({ juegos, caratulas, ahora }: { juegos: Juego[]; caratulas: Map<string, string>; ahora: number }) {
  const r = resumenEstados(juegos)
  const fin = terminados(juegos)
  const año = new Date(ahora).getFullYear()
  const esteAño = fin.filter((j) => j.terminado && new Date(j.terminado).getFullYear() === año).length
  return (
    <div className="mt-6" data-testid="por-estado">
      <Tarjeta titulo="Tu colección">
        <div className="grid grid-cols-4 gap-2 text-center">
          {ESTADOS.map((e) => (
            <div key={e}>
              <p className="texto-22 font-bold tabular-nums">{r[e]}</p>
              <p className="texto-12 text-zinc-500">{NOMBRE_ESTADO[e]}</p>
            </div>
          ))}
        </div>
        {fin.length > 0 && (
          <>
            <p className="mt-4 mb-2 texto-15 font-semibold">
              Terminados{esteAño ? `: ${esteAño} este año` : ''}
            </p>
            <div className="space-y-2">
              {fin.slice(0, 10).map((j) => (
                <div key={j.id} className="flex items-center gap-3">
                  <span className="size-9 shrink-0 overflow-hidden rounded-md" style={{ background: SISTEMAS[j.sistema].color }}>
                    {caratulas.get(j.id) && <img decoding="sync" src={caratulas.get(j.id)} alt="" className="h-full w-full object-cover" />}
                  </span>
                  <span className="min-w-0 flex-1 truncate">{j.nombre}</span>
                  <span className="shrink-0 texto-13 text-zinc-500">{j.terminado ? cuandoCorto(j.terminado, ahora) : ''}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </Tarjeta>
      <p className="pie-grupo">El estado se cambia en las opciones de cada juego, en su biblioteca.</p>
    </div>
  )
}
