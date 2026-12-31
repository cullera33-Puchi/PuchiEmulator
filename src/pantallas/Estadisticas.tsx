/**
 * Estadísticas: tiempo jugado por periodo, por día o mes, por juego y por consola, a qué hora se
 * juega y récords. Un solo tono (el acento) para todas las marcas: lo que distingue juegos y consolas
 * es su nombre escrito, nunca el color. Pantalla apilada sobre el inicio. En cinco vistas: el tiempo jugado, el resumen de
 * cada mes y de cada año (`Resumen`, v0.178.0) y «Mis juegos» (`MisJuegos`, v0.153.0: los que se juegan de verdad, el diario
 * de terminados y abandonados, y la colección). Y «Explorar» (v0.194.0): todos los juegos por impacto, notas o duración. «Plan» (v0.207.0): los que va a jugar cada año, por meses.
 */
import { BarChart3, ChevronLeft, Flame, Gamepad2, Timer, Trophy } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { MisJuegos } from '../componentes/Diario'
import { Cifra, FilaBarra, GraficoColumnas, Miniatura, Tarjeta } from '../componentes/Graficos'
import { useVolverDeslizando } from '../componentes/gestos'
import { Segmentado } from '../componentes/Interfaz'
import { Explorar } from '../componentes/Explorar'
import { Plan } from '../componentes/Plan'
import { Resumen } from '../componentes/Resumen'
import { listarCaratulas, listarCritica, listarDiario, listarFuera, listarJuegos, listarSesiones, type DatosCritica, type EntradaDiario, type Juego, type JuegoFuera, type Ranura } from '../lib/almacen'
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

type Vista = 'tiempo' | 'resumen' | 'plan' | 'juegos' | 'explorar'
const VISTAS: [Vista, string][] = [
  ['tiempo', 'Tiempo'],
  ['resumen', 'Resumen'],
  ['plan', 'Plan'],
  ['juegos', 'Mis juegos'],
  ['explorar', 'Explorar'],
]

const TEXTO_PERIODO: Record<Periodo, string> = {
  semana: 'en los últimos 7 días',
  mes: 'en los últimos 30 días',
  ano: 'en los últimos 12 meses',
  siempre: 'desde que usas la app',
}

export function Estadisticas({ alJugar, alVolver }: { alJugar: (juego: Juego, reanudar: boolean, cargar?: Ranura) => void; alVolver: () => void }) {
  const pantalla = useRef<HTMLDivElement>(null)
  useVolverDeslizando(pantalla, alVolver)
  const [sesiones, setSesiones] = useState<SesionJuego[] | null>(null)
  const [caratulas, setCaratulas] = useState<Map<string, string>>(new Map())
  const [juegos, setJuegos] = useState<Juego[]>([])
  const [diario, setDiario] = useState<EntradaDiario[]>([])
  const [fuera, setFuera] = useState<JuegoFuera[]>([])
  const [critica, setCritica] = useState<DatosCritica[]>([])
  const [vista, setVista] = useState<Vista>('tiempo')
  const [periodo, setPeriodo] = useState<Periodo>('semana')
  const [todos, setTodos] = useState(false)
  const [ahora, setAhora] = useState(Date.now)

  const cargar = useCallback(async () => {
    const [s, c, j, dia, f, cr] = await Promise.all([listarSesiones(), listarCaratulas(), listarJuegos(), listarDiario(), listarFuera(), listarCritica()])
    setSesiones(s)
    setCritica(cr)
    setJuegos(j)
    setDiario(dia)
    setFuera(f)
    setCaratulas((antes) => {
      antes.forEach((u) => URL.revokeObjectURL(u))
      return new Map(c.map((x) => [x.id, URL.createObjectURL(new Blob([x.datos], { type: 'image/jpeg' }))]))
    })
  }, [])

  useEffect(() => {
    void cargar()
  }, [cargar])

  // iOS deja la app en la memoria: al volver otro día (o al empezar el año), todo se mira desde hoy (v0.214.0)
  useEffect(() => {
    const alVolverAVer = () => {
      if (document.visibilityState === 'visible') setAhora((antes) => (new Date(antes).toDateString() === new Date().toDateString() ? antes : Date.now()))
    }
    document.addEventListener('visibilitychange', alVolverAVer)
    return () => document.removeEventListener('visibilitychange', alVolverAVer)
  }, [])

  // Al marcar un juego o ponerle nota solo cambian los juegos y el diario: las carátulas se quedan como están
  const recargarJuegos = useCallback(async () => {
    // Lo que dura un juego puede cambiar de sitio al pasar un pendiente a la app
    const [j, dia, f, cr] = await Promise.all([listarJuegos(), listarDiario(), listarFuera(), listarCritica()])
    setCritica(cr)
    setJuegos(j)
    setDiario(dia)
    setFuera(f)
  }, [])
  const deCritica = useMemo(() => new Map(critica.map((c) => [c.id, c])), [critica])
  const tiempos = useMemo(() => new Map(porJuego(sesiones ?? []).map((f) => [f.juegoId, f.ms])), [sesiones])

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

        <div className="mb-4">
          <Segmentado etiqueta="Qué se ve" valor={vista} opciones={VISTAS} alCambiar={setVista} />
        </div>

        {vista === 'resumen' && sesiones && <Resumen sesiones={sesiones} juegos={juegos} diario={diario} fuera={fuera} critica={deCritica} caratulas={caratulas} ahora={ahora} alCambiar={recargarJuegos} alCambiarCaratulas={cargar} />}

        {vista === 'juegos' && <MisJuegos juegos={juegos} diario={diario} fuera={fuera} critica={deCritica} caratulas={caratulas} tiempos={tiempos} ahora={ahora} alCambiar={recargarJuegos} alCambiarCaratulas={cargar} />}

        {vista === 'plan' && sesiones && <Plan juegos={juegos} fuera={fuera} critica={critica} diario={diario} sesiones={sesiones} caratulas={caratulas} ahora={ahora} alJugar={alJugar} alCambiar={recargarJuegos} alCambiarCaratulas={cargar} />}

        {vista === 'explorar' && sesiones && <Explorar juegos={juegos} fuera={fuera} critica={critica} diario={diario} caratulas={caratulas} alJugar={alJugar} alCambiar={recargarJuegos} alCambiarCaratulas={cargar} />}

        {vista === 'tiempo' && (
          <div className="mb-5">
            <Segmentado etiqueta="Periodo" valor={periodo} opciones={PERIODOS} alCambiar={setPeriodo} />
          </div>
        )}

        {vista === 'tiempo' && d && sesiones && sesiones.length === 0 && (
          <div className="mt-16 flex flex-col items-center px-6 text-center">
            <BarChart3 size={56} strokeWidth={1.25} className="text-zinc-400" />
            <p className="mt-4 texto-20 font-semibold">Aún no hay partidas</p>
            <p className="mt-2 texto-15 text-zinc-500">Juega un rato y aquí verás cuánto tiempo llevas, a qué juegas más y cuándo.</p>
          </div>
        )}

        {vista === 'tiempo' && d && sesiones && sesiones.length > 0 && (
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
      </div>
    </div>
  )
}
