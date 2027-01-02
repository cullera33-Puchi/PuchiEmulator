/**
 * «Plan» de Estadísticas (v0.207.0, pedido por el usuario): los juegos que quiere jugar este año, de la app o de fuera, repartidos
 * por meses según lo que duran y lo que juega al día, para ver si le da tiempo. Las cuentas, en `src/lib/plan.ts`.
 */
import { CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, Minus, Play, Plus } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { listarPlan, ponerPlan, type DatosCritica, type EntradaDiario, type Juego, type JuegoFuera, type JuegoPlan, type Ranura } from '../lib/almacen'
import { cambiarAjustes, useAjustes } from '../lib/ajustes'
import { horasDe, textoHoras } from '../lib/critica'
import { anadirAlPlan, cambiarASuelto, crearParaPlan, guardarDeFuera, guardarDelPlan, seguirConRatos, terminarDelPlan } from '../lib/enElPlan'
import type { SesionJuego } from '../lib/estadisticas'
import { juntarJuegos } from '../lib/explorar'
import { plural } from '../lib/formato'
import { conHorasPuestas, lugarDe } from '../lib/fuera'
import {
  anoDelPlan,
  clavePlan,
  MAXIMO_DIA,
  MAXIMO_HORAS_PLAN,
  MESES,
  MESES_CORTOS,
  mover,
  PASO_DIA,
  pasarDeAno,
  planificar,
  porPlataforma,
  ratosDelAnterior,
  ratosSueltos,
  ritmoReal,
  ritmoValido,
  textoAlDia,
  textoDia,
  textoHorasPlan,
  type MesPlan,
  type PlanAno,
  type Marcha,
  type MarchaMes,
  type Previsto,
  type RitmoPlan,
} from '../lib/plan'
import { esFinal } from '../lib/notaJuego'
import { ponerPortadas } from '../lib/portadas'
import { registrar } from '../lib/registro'
import { Caratula, HojaNota } from './Diario'
import { ElegirJuegos } from './ElegirJuegos'
import { HojaFuera } from './Fuera'
import { FilaBarra, Tarjeta } from './Graficos'
import { Hoja, Segmentado, useInterfaz } from './Interfaz'
import { useOpcionesJuego } from './OpcionesJuego'
import { horasEscritas, HorasJugadas, RatosSueltos } from './RatosSueltos'

interface Props {
  juegos: Juego[]
  fuera: JuegoFuera[]
  critica: DatosCritica[]
  diario: EntradaDiario[]
  sesiones: SesionJuego[]
  caratulas: Map<string, string>
  ahora: number
  alJugar: (juego: Juego, reanudar: boolean, cargar?: Ranura) => void
  alCambiar: () => Promise<void>
  alCambiarCaratulas: () => Promise<void>
}

const conMayuscula = (t: string) => t[0].toUpperCase() + t.slice(1)
const h = textoHorasPlan
/** «8 de 20 h» */
const jugadasDe = (m: Marcha) => `${m.jugadas > 0 && m.jugadas < 1 ? h(m.jugadas) : h(m.jugadas).replace(' h', '')} de ${h(m.meta)}`

/** Lo que dice de verdad el plan, en una frase y con sus cuentas */
function veredicto(r: PlanAno): { titulo: string; detalle: string; bien: boolean } {
  const total = r.todos.length
  const porJugar = r.todos.filter((j) => j.estado === 'por jugar')
  if (r.pasado) return { titulo: `Terminaste ${r.terminados} de ${total}`, detalle: porJugar.length ? `${plural(porJugar.length, 'se quedó', 'se quedaron')} sin terminar.` : 'Todo lo que tenías en el plan.', bien: !porJugar.length }
  if (!porJugar.length) return { titulo: 'Plan completo', detalle: `${plural(r.terminados, 'juego terminado', 'juegos terminados')}. Puedes añadir más.`, bien: true }
  if (!r.disponibles) return { titulo: 'Pon cuánto juegas', detalle: 'Con las horas que juegas al día, la app reparte los juegos por meses.', bien: false }
  const conHoras = porJugar.filter((j) => j.dura)
  if (!conHoras.length) return { titulo: 'Falta lo que duran', detalle: 'Pon las horas de cada juego para repartirlos por meses.', bien: false }
  if (!r.noCaben.length) {
    const ultimo = Math.max(...conHoras.map((j) => j.acaba!))
    return { titulo: conHoras.length === 1 ? 'Te da tiempo' : `Te da tiempo a los ${conHoras.length}`, detalle: `${h(r.faltan)} por jugar. Acabarías hacia el ${textoDia(ultimo, r.ano)} y te sobrarían ${h(r.libres)} hasta fin de año.`, bien: true }
  }
  const titulo = r.noCaben.length === conHoras.length ? (conHoras.length === 1 ? 'No te da tiempo' : 'No te da tiempo a ninguno') : `No te da tiempo a ${r.noCaben.length} de ${conHoras.length}`
  // Cabrían, pero el mes elegido para alguno deja poco sitio detrás
  if (r.faltan <= r.disponibles) return { titulo, detalle: `Hay horas para todos (${h(r.disponibles)} y hacen falta ${h(r.faltan)}), pero alguno empieza demasiado tarde. Prueba a adelantar su mes.`, bien: false }
  return { titulo, detalle: `Faltan ${h(r.faltan)} y hasta fin de año tienes ${h(r.disponibles)}. Para acabarlos todos harían falta unas ${textoAlDia(r.harianFalta)} al día de media; ahora son ${textoAlDia(r.alDia)}.`, bien: false }
}

/** Los doce meses de un vistazo: lo ocupado de cada uno. Tocar uno lleva a él */
function VistaAno({ r }: { r: PlanAno }) {
  const mayor = Math.max(1, ...r.meses.map((m) => Math.max(m.disponibles, m.horas)))
  return (
    <div className="mt-4 grid grid-cols-12 gap-1" role="group" aria-label="Horas de cada mes">
      {r.meses.map((m) => (
        <button
          key={m.mes}
          className="flex min-w-0 flex-col items-center gap-1"
          aria-label={`${conMayuscula(MESES[m.mes - 1])}: ${m.estado === 'pasado' ? plural(m.hechos.length, 'juego hecho', 'juegos hechos') : `${h(m.horas)} de ${h(m.disponibles)}`}`}
          onClick={() => document.getElementById(`plan-mes-${m.mes}`)?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })}
        >
          <span className="flex h-16 w-full items-end justify-center" aria-hidden>
            <span className="relative w-full max-w-5 overflow-hidden rounded-[4px] bg-zinc-200 dark:bg-zinc-800" style={{ height: `max(4px, ${(100 * m.disponibles) / mayor}%)` }}>
              <span className="absolute inset-x-0 bottom-0 bg-acento dark:bg-acento-oscuro" style={{ height: m.disponibles ? `${Math.min(100, (100 * m.horas) / m.disponibles)}%` : 0 }} />
            </span>
          </span>
          <span className={`texto-10 ${m.estado === 'en curso' ? 'font-bold' : 'text-zinc-500'}`}>{MESES_CORTOS[m.mes - 1]}</span>
        </button>
      ))}
    </div>
  )
}

/** Los que el usuario ha marcado como «Jugando», en la app o fuera (v0.211.0, pedido por el usuario) */
function EtiquetaJugando() {
  return (
    <span className="mt-1 inline-flex w-fit items-center gap-1 rounded-full bg-acento px-2 py-0.5 texto-11 leading-snug font-semibold text-white">
      <Play size={9} fill="currentColor" strokeWidth={0} aria-hidden />
      Jugando
    </span>
  )
}

/** Lo que se retrasa un juego antes de decirlo: con dos a la vez, unos días va más uno que otro */
const HORAS_DETRAS = 2
const DETRAS = 'text-[#C93400] dark:text-[#FF9F0A]'

/** Cómo va el mes en curso (v0.211.0, pedido por el usuario): lo jugado de lo que tocaba, con una raya donde tendría que ir hoy */
function MarchaDelMes({ marcha: m }: { marcha: MarchaMes }) {
  const parte = (n: number) => `${Math.min(100, (100 * n) / m.meta)}%`
  const quedan = Math.max(0, m.meta - m.jugadas)
  const como = m.ventaja < 0 ? `Vas ${h(-m.ventaja)} por detrás` : m.ventaja > 0 ? `Vas ${h(m.ventaja)} por delante` : 'Vas al día'
  return (
    <div className="px-4 pt-3 pb-1.5" data-testid="plan-marcha">
      <div className="relative" aria-hidden>
        <div className="h-1.5 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
          <div className="h-full rounded-full bg-acento dark:bg-acento-oscuro" style={{ width: parte(m.jugadas) }} />
        </div>
        {m.tocaban > 0 && <span className="absolute -top-1 h-3.5 w-0.5 -translate-x-1/2 rounded-full bg-zinc-500 dark:bg-zinc-300" style={{ left: parte(m.tocaban) }} />}
      </div>
      <p className="mt-2 texto-13 leading-snug text-zinc-500 tabular-nums">
        {(m.tocaban > 0 || m.jugadas > 0) && <span className={`font-semibold ${m.ventaja < 0 ? DETRAS : 'text-[#248A3D] dark:text-[#30D158]'}`}>{como}. </span>}
        {quedan > 0 ? `Te quedan ${h(quedan)} este mes.` : 'Ya has jugado lo de este mes.'}
      </p>
    </div>
  )
}

/** El fondo de su fila, para verlos de un vistazo */
const FONDO_JUGANDO = 'bg-acento/8 dark:bg-acento-oscuro/15'

function Paso({ titulo, valor, alCambiar }: { titulo: string; valor: number; alCambiar: (v: number) => void }) {
  const boton = 'grid size-9 shrink-0 place-items-center rounded-full bg-zinc-100 text-acento disabled:opacity-35 dark:bg-zinc-800 dark:text-acento-oscuro'
  const poner = (v: number) => alCambiar(Math.min(MAXIMO_DIA, Math.max(0, Math.round(v / PASO_DIA) * PASO_DIA)))
  return (
    <div className="fila justify-between gap-2" role="group" aria-label={titulo}>
      <span className="min-w-0">{titulo}</span>
      <span className="flex shrink-0 items-center gap-1">
        <button className={boton} aria-label={`Menos, ${titulo.toLowerCase()}`} disabled={valor <= 0} onClick={() => poner(valor - PASO_DIA)}>
          <Minus size={18} strokeWidth={2.5} />
        </button>
        <span className="min-w-[5.6em] text-center texto-15 tabular-nums" aria-live="polite">
          {textoAlDia(valor)}
        </span>
        <button className={boton} aria-label={`Más, ${titulo.toLowerCase()}`} disabled={valor >= MAXIMO_DIA} onClick={() => poner(valor + PASO_DIA)}>
          <Plus size={18} strokeWidth={2.5} />
        </button>
      </span>
    </div>
  )
}

function Fila({ juego: { p, jugadas, dura, faltan }, imagen, detalle, derecha, hecho, jugando, marcha, alTocar }: { juego: Previsto; imagen?: string; detalle: string; derecha?: string; hecho?: boolean; marcha?: Marcha; jugando: boolean; alTocar: () => void }) {
  // En el mes en curso, si todo lo que lleva es de este mes, ya lo dice a la derecha
  const llevas = !hecho && jugadas > 0 && faltan > 0 && !(marcha && Math.abs(jugadas - marcha.jugadas) < 0.05)
  const detras = marcha && faltan > 0 && marcha.tocaban - marcha.jugadas >= HORAS_DETRAS ? `${h(marcha.tocaban - marcha.jugadas)} por detrás` : ''
  return (
    <button className={`flex w-full items-center gap-3 px-4 py-2 text-left active:bg-zinc-100 dark:active:bg-zinc-800 ${jugando ? FONDO_JUGANDO : ''}`} data-testid="fila-plan" onClick={alTocar}>
      <span className="relative grid shrink-0">
        <Caratula sistema={p.sistema} plataforma={p.plataforma} imagen={imagen} />
        {hecho && (
          <span className="absolute -right-1 -bottom-1 grid size-5 place-items-center rounded-full bg-[#34C759] text-white ring-2 ring-white dark:ring-zinc-900">
            <Check size={12} strokeWidth={4} aria-hidden />
          </span>
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 texto-16 leading-tight">{p.nombre}</span>
        {jugando && <EtiquetaJugando />}
        <span className="mt-0.5 block texto-12 leading-snug text-zinc-500">{detalle}</span>
        {(llevas || detras) && (
          <span className="block texto-12 leading-snug text-zinc-500 tabular-nums">
            {llevas && `Llevas ${h(jugadas)} de ${h(dura!)}${marcha ? ' en total' : ''}`}
            {llevas && detras && ', '}
            {detras && <span className={`font-medium ${DETRAS}`}>{detras}</span>}
          </span>
        )}
      </span>
      {derecha && <span className="shrink-0 texto-15 font-semibold tabular-nums">{derecha}</span>}
    </button>
  )
}

/** La fila al editar la lista (v0.208.0, pedido por el usuario): quitarlo con un toque y cambiarle el mes, sin abrirlo */
function FilaEditar({ juego: { p, estado }, imagen, jugando, alQuitar, alMes }: { juego: Previsto; imagen?: string; jugando: boolean; alQuitar: () => void; alMes?: () => void }) {
  return (
    <div className={`flex items-center gap-3 py-2 pr-3 pl-1 ${jugando ? FONDO_JUGANDO : ''}`} data-testid="fila-editar">
      <button className="grid size-11 shrink-0 place-items-center" aria-label={`Quitar ${p.nombre}`} onClick={alQuitar}>
        <span className="grid size-6 place-items-center rounded-full bg-[#FF3B30] text-white">
          <Minus size={16} strokeWidth={3.5} aria-hidden />
        </span>
      </button>
      <Caratula sistema={p.sistema} plataforma={p.plataforma} imagen={imagen} />
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 texto-16 leading-tight">{p.nombre}</span>
        {jugando && <EtiquetaJugando />}
      </span>
      {alMes && estado === 'por jugar' && (
        <button className="flex min-h-10 shrink-0 items-center gap-1 rounded-full bg-zinc-100 pr-2.5 pl-3.5 texto-15 font-medium text-acento dark:bg-zinc-800 dark:text-acento-oscuro" aria-label={`Mes de ${p.nombre}: ${p.mes ? MESES[p.mes - 1] : 'sin fijar'}`} onClick={alMes}>
          {p.mes ? conMayuscula(MESES[p.mes - 1]) : 'Mes'}
          <ChevronDown size={16} strokeWidth={2.5} aria-hidden />
        </button>
      )}
    </div>
  )
}

/** El mes en que se juega, o el que toque */
function ElegirMes({ mes, meses, alElegir }: { mes?: number; meses: MesPlan[]; alElegir: (mes: number | undefined) => void }) {
  const pastilla = (puesto: boolean) => `min-h-10 rounded-xl texto-15 font-medium disabled:opacity-35 ${puesto ? 'bg-acento text-white dark:bg-acento-oscuro' : 'bg-white dark:bg-zinc-900'}`
  return (
    <>
      <div role="radiogroup" aria-label="Cuándo lo juegas">
        <button role="radio" aria-checked={!mes} className={`${pastilla(!mes)} mb-2 w-full`} onClick={() => alElegir(undefined)}>
          Cuando toque
        </button>
        <div className="grid grid-cols-4 gap-2">
          {MESES_CORTOS.map((m, i) => (
            <button key={m} role="radio" aria-checked={mes === i + 1} aria-label={conMayuscula(MESES[i])} disabled={meses[i].estado === 'pasado' && mes !== i + 1} className={pastilla(mes === i + 1)} onClick={() => alElegir(i + 1)}>
              {m}
            </button>
          ))}
        </div>
      </div>
      <p className="pie-grupo">{mes ? `Empieza en ${MESES[mes - 1]}, por delante de los que no tienen mes.` : 'La app lo coloca detrás del anterior.'}</p>
    </>
  )
}

/** Todo lo que se puede cambiar de un juego del plan */
function EditorPlan({ juego: j, r, critica, plan, alGuardar, alPonerJugadas, alTerminar, alAbrirFicha, alMover, alSoltar, alQuitar }: {
  juego: Previsto
  r: PlanAno
  critica?: DatosCritica
  plan: JuegoPlan[]
  alGuardar: (cambio: Partial<JuegoPlan>) => void
  /** Solo en los de fuera: las de la app se cuentan solas */
  alPonerJugadas?: (horas: number | undefined) => void
  alTerminar: () => void
  alAbrirFicha?: () => void
  alMover: (hacia: -1 | 1) => void
  /** Pasarlo a ratos sueltos */
  alSoltar: () => void
  alQuitar: () => void
}) {
  const { p } = j
  const aMano = p.horas !== undefined && p.horas !== critica?.completo
  const [texto, setTexto] = useState(aMano ? String(p.horas).replace('.', ',') : '')
  const porJugar = useMemo(() => new Set(r.todos.filter((x) => x.estado === 'por jugar').map((x) => x.p.clave)), [r])
  const [antes, despues] = [mover(plan, p.clave, -1, porJugar, 0).length > 0, mover(plan, p.clave, 1, porJugar, 0).length > 0]
  // Las que salen de sus datos: la historia es la de siempre, y al completo se guarda como puesta
  const deDatos: [string, number, number | undefined][] = [
    ...(critica?.historia ? [['La historia', critica.historia, undefined] as [string, number, undefined]] : []),
    ...(critica?.completo ? [['Al completo', critica.completo, critica.historia ? critica.completo : undefined] as [string, number, number | undefined]] : []),
  ]
  const estado = j.estado !== 'por jugar'
    ? `${j.estado === 'terminado' ? 'Terminado' : 'Abandonado'} el ${textoDia(j.hecho!, r.ano)}.`
    : [
        j.jugadas ? `Llevas ${h(j.jugadas)}${j.dura ? ` de ${h(j.dura)}` : ''}.` : p.otraVez ? 'Ya lo terminaste una vez: cuenta desde que lo pusiste en el plan.' : '',
        j.acaba ? `A este ritmo, del ${textoDia(j.empieza!, r.ano)} al ${textoDia(j.acaba, r.ano)}.` : '',
      ].filter(Boolean).join(' ')
  return (
    <div className="pb-2" data-testid="editor-plan">
      {estado && <p className="mb-4 px-1 texto-15 text-zinc-600 dark:text-zinc-400">{estado}</p>}
      {j.estado === 'por jugar' && (
        <>
          <p className="cabecera-grupo">Cuándo lo juegas</p>
          <ElegirMes mes={p.mes} meses={r.meses} alElegir={(mes) => alGuardar({ mes })} />

          <p className="cabecera-grupo mt-5">Lo que dura</p>
          <div className="lista" role="radiogroup" aria-label="Lo que dura">
            {deDatos.map(([nombre, horas, valor]) => {
              const puesto = !aMano && p.horas === valor
              return (
                <div key={nombre}>
                  <button
                    className="fila gap-3"
                    role="radio"
                    aria-checked={puesto}
                    onClick={() => {
                      setTexto('')
                      alGuardar({ horas: valor })
                    }}
                  >
                    <span className="flex-1">{nombre}</span>
                    <span className="text-zinc-500 tabular-nums">{textoHoras(horas)}</span>
                    <Check size={18} strokeWidth={3} className={puesto ? 'text-acento dark:text-acento-oscuro' : 'invisible'} aria-hidden />
                  </button>
                  <div className="separador" />
                </div>
              )
            })}
            <label className="fila justify-between gap-3">
              <span>{deDatos.length ? 'Otras horas' : 'Horas'}</span>
              <input
                className="w-24 bg-transparent text-right text-zinc-500 outline-none"
                aria-label="Horas que dura"
                inputMode="decimal"
                placeholder="Sin poner"
                value={texto}
                onChange={(e) => {
                  setTexto(e.target.value)
                  alGuardar({ horas: horasEscritas(e.target.value, MAXIMO_HORAS_PLAN) })
                }}
              />
            </label>
          </div>
          {!deDatos.length && <p className="pie-grupo">Ponlas a mano, o rellena las de todos tus juegos en Ajustes, «Tu biblioteca y Claude».</p>}

          {alPonerJugadas ? (
            <HorasJugadas valor={j.jugadas} pie="Se restan de lo que dura. Son las mismas de su ficha." alPoner={alPonerJugadas} />
          ) : (
            j.jugadas > 0 && <p className="pie-grupo">Lo que juegas en la app se resta solo: llevas {h(j.jugadas)}{j.dura ? ` y te quedan ${h(j.faltan)}` : ''}.</p>
          )}

          <div className="lista mt-5">
            {(antes || despues) && (
              <>
                <div className="grid grid-cols-2 divide-x divide-zinc-200 dark:divide-zinc-800">
                  <button className="fila justify-center text-acento disabled:opacity-35 dark:text-acento-oscuro" disabled={!antes} onClick={() => alMover(-1)}>
                    Jugarlo antes
                  </button>
                  <button className="fila justify-center text-acento disabled:opacity-35 dark:text-acento-oscuro" disabled={!despues} onClick={() => alMover(1)}>
                    Jugarlo después
                  </button>
                </div>
                <div className="separador" />
              </>
            )}
            <button className="fila text-acento dark:text-acento-oscuro" onClick={alTerminar}>
              Lo he terminado
            </button>
            <div className="separador" />
            <button className="fila text-acento dark:text-acento-oscuro" onClick={alSoltar}>
              Pasarlo a ratos sueltos
            </button>
          </div>
        </>
      )}
      <div className="lista mt-5">
        {p.hecho !== undefined && (
          <>
            <button className="fila text-acento dark:text-acento-oscuro" onClick={() => alGuardar({ hecho: undefined })}>
              Aún no lo he terminado
            </button>
            <div className="separador" />
          </>
        )}
        {alAbrirFicha && (
          <>
            <button className="fila" onClick={alAbrirFicha}>
              <span className="flex-1 text-acento dark:text-acento-oscuro">Ver su ficha</span>
              <ChevronRight size={18} className="text-zinc-400" />
            </button>
            <div className="separador" />
          </>
        )}
        <button className="fila text-red-600 dark:text-red-500" onClick={alQuitar}>
          Quitar del plan
        </button>
      </div>
    </div>
  )
}

/** Los meses que vienen sin nada, juntos: uno a uno alargan la lista */
function enTramos(meses: MesPlan[]): (MesPlan | MesPlan[])[] {
  const r: (MesPlan | MesPlan[])[] = []
  for (const m of meses) {
    if (m.partes.length || m.hechos.length) r.push(m)
    else if (m.estado !== 'pasado') {
      const ultimo = r[r.length - 1]
      if (Array.isArray(ultimo)) ultimo.push(m)
      else r.push([m])
    }
  }
  return r
}

export function Plan({ juegos, fuera, critica, diario, sesiones, caratulas, ahora, alJugar, alCambiar, alCambiarCaratulas }: Props) {
  const { avisar, confirmar } = useInterfaz()
  const ajustes = useAjustes()
  const ritmo = useMemo(() => ritmoValido(ajustes.ritmoPlan), [ajustes.ritmoPlan])
  const [plan, setPlan] = useState<JuegoPlan[] | null>(null)
  const [elegido, setAno] = useState<number | null>(null)
  const [abierto, setAbierto] = useState<string | null>(null)
  /** Para el plan o para ratos sueltos */
  const [eligiendo, setEligiendo] = useState<'plan' | 'suelto' | null>(null)
  const [ficha, setFicha] = useState<string | null>(null)
  const [nota, setNota] = useState<string | null>(null)
  const [editando, setEditando] = useState(false)
  const [moviendo, setMoviendo] = useState<string | null>(null)
  /** Al quitar uno, el de abajo ocupa su sitio: un segundo toque sin querer se llevaría otro */
  const ultimoQuitado = useRef(0)
  const leer = useCallback(async () => setPlan(await listarPlan()), [])
  useEffect(() => void leer(), [leer])
  const recargar = useCallback(async () => {
    await alCambiarCaratulas()
    await leer()
  }, [alCambiarCaratulas, leer])
  const opciones = useOpcionesJuego({ alJugar, alCambiar: recargar })

  const deCritica = useMemo(() => new Map(critica.map((c) => [c.id, c])), [critica])
  const ano = elegido ?? anoDelPlan(plan ?? [], ahora)
  const r = useMemo(() => planificar({ plan: plan ?? [], ano, ritmo, juegos, fuera, diario, critica: deCritica, sesiones, ahora }), [plan, ano, ritmo, juegos, fuera, diario, deCritica, sesiones, ahora])
  const ratos = useMemo(() => ratosSueltos({ plan: plan ?? [], ano, juegos, fuera, sesiones, ahora }), [plan, ano, juegos, fuera, sesiones, ahora])
  const deAntes = useMemo(() => ((ajustes.ratosSeguidos ?? 0) >= ano ? 0 : ratosDelAnterior({ plan: plan ?? [], ano, juegos, fuera, ahora }).poner.length), [ajustes.ratosSeguidos, plan, ano, juegos, fuera, ahora])
  // Lo de ratos sueltos no son horas del plan
  const real = useMemo(() => {
    // Los de este año, se mire el que se mire, y los del año de cada partida
    const aparte = new Set((plan ?? []).filter((p) => p.suelto).map((p) => p.clave))
    const esSuelto = (s: SesionJuego) => [ahora, s.inicio].some((t) => aparte.has(clavePlan(new Date(t).getFullYear(), s.juegoId)))
    return ritmoReal(sesiones.filter((s) => !esSuelto(s)), ahora)
  }, [sesiones, ahora, plan])
  const jugando = useMemo(() => new Set([...juegos, ...fuera].filter((j) => j.estado === 'jugando').map((j) => j.id)), [juegos, fuera])
  const paraElegir = useMemo(() => juntarJuegos(juegos, fuera, critica, diario).filter((j) => !j.quitado), [juegos, fuera, critica, diario])
  // Para decir al elegir lo que suman de verdad: lo que queda de cada uno
  const jugadas = useMemo(() => {
    const m = new Map(fuera.map((j) => [j.id, esFinal(j.estado) ? 0 : (j.horas ?? 0)]))
    const acabados = new Set(diario.map((e) => e.id))
    for (const s of sesiones) if (!acabados.has(s.juegoId)) m.set(s.juegoId, (m.get(s.juegoId) ?? 0) + s.ms / 3_600_000)
    return m
  }, [fuera, sesiones, diario])
  const enPlan = useMemo(() => new Set((plan ?? []).filter((p) => p.ano === ano).map((p) => p.id)), [plan, ano])
  if (!plan) return null

  const esteAno = new Date(ahora).getFullYear()
  const primero = Math.min(esteAno, ...plan.map((p) => p.ano))
  const juego = r.todos.find((j) => j.p.clave === abierto) ?? null
  const deMes = r.todos.find((j) => j.p.clave === moviendo) ?? null
  const editar = editando && r.todos.length > 0
  const v = veredicto(r)
  const fallo = (e: unknown) => {
    registrar('error', 'No se ha podido cambiar el plan', (e as Error)?.message)
    avisar('No se ha podido guardar')
  }
  /** Hace un cambio, lo vuelve a leer y, si se puede, ofrece deshacerlo */
  const hacer = async (que: () => Promise<void | (() => Promise<void>)>, texto?: string, conFichas = false) => {
    const todo = () => Promise.all([leer(), conFichas ? alCambiar() : undefined])
    try {
      const deshacer = await que()
      await todo()
      if (texto) avisar(texto, deshacer ? { fn: () => void deshacer().then(todo, fallo) } : undefined)
    } catch (e) {
      fallo(e)
    }
  }
  const ponerRitmo = (x: Partial<RitmoPlan>) => cambiarAjustes({ ritmoPlan: { ...ritmo, ...x } })
  const abrirFicha = (j: { p: JuegoPlan }) => {
    const suyo = juegos.find((x) => x.id === j.p.id)
    if (suyo) return () => void opciones.abrir(suyo)
    if (fuera.some((x) => x.id === j.p.id)) return () => setFicha(j.p.id)
    if (diario.some((x) => x.id === j.p.id)) return () => setNota(j.p.id)
    return undefined
  }
  const pasar = (lista: Previsto[]) =>
    void hacer(async () => {
      const { poner, quitar } = pasarDeAno(lista, plan, ano + 1, Date.now())
      await ponerPlan(poner, quitar)
      registrar('info', 'Juegos del plan pasados al año siguiente', { cuantos: lista.length })
      return () => ponerPlan(lista.map((j) => j.p), poner.map((p) => p.clave))
    }, `${plural(lista.length, 'juego pasado', 'juegos pasados')} a ${ano + 1}`)
  const sinTerminar = r.pasado ? r.todos.filter((j) => j.estado === 'por jugar') : r.noCaben
  const quitar = (lista: JuegoPlan[], texto: string) =>
    void hacer(async () => {
      await ponerPlan([], lista.map((p) => p.clave))
      registrar('info', 'Juegos quitados del plan', { cuantos: lista.length })
      return () => ponerPlan(lista)
    }, texto)
  const suMarcha = (m: MesPlan, j: Previsto) => {
    const x = m.marcha?.juegos.get(j.p.clave)
    return x && x.meta > 0 ? x : undefined
  }
  const fila = (j: Previsto, detalle: string, derecha?: string, hecho?: boolean, marcha?: Marcha) =>
    editar ? (
      <FilaEditar
        key={j.p.clave}
        juego={j}
        imagen={caratulas.get(j.p.id)}
        jugando={jugando.has(j.p.id)}
        alMes={r.pasado ? undefined : () => setMoviendo(j.p.clave)}
        alQuitar={() => {
          if (performance.now() - ultimoQuitado.current < 350) return
          ultimoQuitado.current = performance.now()
          quitar([j.p], `${j.p.nombre}, quitado del plan`)
        }}
      />
    ) : (
      <Fila key={j.p.clave} juego={j} imagen={caratulas.get(j.p.id)} detalle={detalle} derecha={derecha} hecho={hecho} jugando={!hecho && jugando.has(j.p.id)} marcha={marcha} alTocar={() => setAbierto(j.p.clave)} />
    )
  const delAno = porPlataforma(r.meses, r.todos)
  const flecha = 'grid size-10 place-items-center rounded-full text-acento disabled:opacity-25 dark:text-acento-oscuro'

  return (
    <div data-testid="plan">
      <div className="mb-3 flex items-center justify-between">
        <button className={flecha} aria-label="Año anterior" disabled={ano <= primero} onClick={() => setAno(ano - 1)}>
          <ChevronLeft size={24} />
        </button>
        <h2 className="texto-22 font-bold tabular-nums" aria-live="polite">
          {ano}
        </h2>
        <button className={flecha} aria-label="Año siguiente" disabled={ano >= esteAno + 5} onClick={() => setAno(ano + 1)}>
          <ChevronRight size={24} />
        </button>
      </div>

      {r.todos.length === 0 ? (
        <div className="lista mb-5 flex flex-col items-center px-6 py-7 text-center" data-testid="plan-vacio">
          <CalendarDays size={44} strokeWidth={1.4} className="text-acento dark:text-acento-oscuro" aria-hidden />
          <p className="mt-3 texto-20 font-semibold">{r.pasado ? `En ${ano} no había plan` : `¿A qué vas a jugar en ${ano}?`}</p>
          {!r.pasado && <p className="mt-2 texto-15 text-zinc-500">Elige los juegos, de la app o de fuera, y di cuánto juegas. La app los reparte por meses y te dice si te da tiempo.</p>}
        </div>
      ) : (
        <section className="lista mb-5 p-4" data-testid="plan-resumen">
          <p className={`texto-22 leading-tight font-bold ${v.bien ? 'text-[#1b7f3b] dark:text-[#4cc26f]' : ''}`}>{v.titulo}</p>
          <p className="mt-1.5 texto-15 leading-snug text-zinc-600 dark:text-zinc-400">{v.detalle}</p>
          {!r.pasado && <VistaAno r={r} />}
          {!r.pasado && r.terminados > 0 && <p className="mt-3 texto-13 text-zinc-500">{`${r.terminados} de ${plural(r.todos.length, 'juego terminado', 'juegos terminados')}.`}</p>}
        </section>
      )}

      <div className="mb-5 flex gap-2">
        {!r.pasado && (
          <button className="boton-lleno min-w-0 flex-1" data-foco-inicial onClick={() => setEligiendo('plan')}>
            Añadir juegos
          </button>
        )}
        {r.todos.length > 0 && (
          <button className={`min-h-12 min-w-28 rounded-xl bg-white px-5 font-semibold text-acento dark:bg-zinc-900 dark:text-acento-oscuro ${r.pasado ? 'flex-1' : ''}`} aria-pressed={editar} onClick={() => setEditando(!editar)}>
            {editar ? 'Listo' : 'Editar'}
          </button>
        )}
      </div>

      {!r.pasado && !editar && (
        <section className="mb-5" data-testid="plan-ritmo">
          <p className="cabecera-grupo">Cuánto juegas al día</p>
          <div className="lista">
            <Paso titulo="De lunes a viernes" valor={ritmo.semana} alCambiar={(semana) => ponerRitmo({ semana })} />
            <div className="separador" />
            <Paso titulo="Sábados y domingos" valor={ritmo.finde} alCambiar={(finde) => ponerRitmo({ finde })} />
            {real && (real.semana !== ritmo.semana || real.finde !== ritmo.finde) && real.semana + real.finde > 0 && (
              <>
                <div className="separador" />
                <button className="fila text-acento dark:text-acento-oscuro" onClick={() => ponerRitmo(real)}>
                  Usar lo que juego de verdad
                </button>
              </>
            )}
            <div className="separador" />
            <div className="px-4 py-3">
              <p className="mb-2">Juegos a la vez</p>
              <Segmentado etiqueta="Juegos a la vez" valor={String(ritmo.aLaVez)} opciones={[['1', 'Uno'], ['2', 'Dos'], ['3', 'Tres']]} alCambiar={(v) => ponerRitmo({ aLaVez: Number(v) })} />
            </div>
          </div>
          <p className="pie-grupo">{real ? `En los últimos 30 días, en la app: ${textoAlDia(real.semana).toLowerCase()} al día entre semana y ${textoAlDia(real.finde).toLowerCase()} los fines de semana${ratos.length ? ', sin los ratos sueltos' : ''}.` : 'Más o menos: puedes cambiarlo cuando quieras y el plan se recoloca.'}</p>
        </section>
      )}

      {r.sinHoras.length > 0 && (
        <section className="mb-5" data-testid="plan-sin-horas">
          <p className="cabecera-grupo">Falta lo que duran</p>
          <div className="lista">
            {r.sinHoras.map((j, i) => (
              <div key={j.p.clave}>
                {i > 0 && <div className="separador" />}
                {fila(j, lugarDe(j.p), 'Poner')}
              </div>
            ))}
          </div>
          <p className="pie-grupo">Hasta que no tengan horas no entran en ningún mes.</p>
        </section>
      )}

      {r.todos.length > 0 &&
        enTramos(r.meses).map((m) => {
          if (Array.isArray(m)) {
            const horas = m.reduce((n, x) => n + x.disponibles, 0)
            const nombre = m.length === 1 ? conMayuscula(MESES[m[0].mes - 1]) : `De ${MESES[m[0].mes - 1]} a ${MESES[m[m.length - 1].mes - 1]}`
            return (
              <div key={`libre-${m[0].mes}`} id={`plan-mes-${m[0].mes}`} className="mb-5 flex justify-between rounded-xl border border-dashed border-zinc-300 px-4 py-3 texto-15 text-zinc-500 dark:border-zinc-700">
                <span>
                  {m.slice(1).map((x) => (
                    <span key={x.mes} id={`plan-mes-${x.mes}`} />
                  ))}
                  {nombre}
                </span>
                <span className="tabular-nums">{h(horas)} libres</span>
              </div>
            )
          }
          return (
            <section key={m.mes} id={`plan-mes-${m.mes}`} className="mb-5" data-testid={`plan-mes-${m.mes}`}>
              <div className="cabecera-grupo flex items-baseline justify-between">
                <span>{conMayuscula(MESES[m.mes - 1])}</span>
                {m.marcha ? (
                  <span className="normal-case tabular-nums">{jugadasDe(m.marcha)}</span>
                ) : (
                  m.estado !== 'pasado' && (
                    <span className="normal-case tabular-nums">
                      {h(m.horas)} de {h(m.disponibles)}
                      {m.estado === 'en curso' ? ' que quedan' : ''}
                    </span>
                  )
                )}
              </div>
              <div className="lista">
                {m.marcha && <MarchaDelMes marcha={m.marcha} />}
                {!m.marcha && m.estado !== 'pasado' && m.horas > 0 && (
                  <div className="px-4 pt-3 pb-1" aria-hidden>
                    <div className="h-1.5 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                      <div className="h-full rounded-full bg-acento dark:bg-acento-oscuro" style={{ width: `${Math.min(100, (100 * m.horas) / m.disponibles)}%` }} />
                    </div>
                  </div>
                )}
                {m.hechos.map((j, i) => (
                  <div key={j.p.clave}>
                    {i > 0 && <div className="separador" />}
                    {fila(j, `${lugarDe(j.p)}, ${j.estado} el ${textoDia(j.hecho!, ano)}`, j.jugadas ? h(j.jugadas) : undefined, j.estado === 'terminado')}
                  </div>
                ))}
                {m.partes.map((x, i) => (
                  <div key={x.juego.p.clave}>
                    {(i > 0 || m.hechos.length > 0) && <div className="separador" />}
                    {fila(
                      x.juego,
                      `${lugarDe(x.juego.p)}, ${x.acaba ? (x.juego.faltan ? `lo acabas hacia el ${new Date(x.juego.acaba!).getDate()}` : 'ya llevas lo que dura') : `${x.empieza && !x.juego.jugadas ? 'lo empiezas y ' : ''}${m.mes < 12 ? 'sigue el mes que viene' : 'sigue el año que viene'}`}${x.empieza || !x.acaba ? '' : `, viene de ${m.mes > 1 ? MESES[m.mes - 2] : 'antes'}`}`,
                      x.juego.faltan ? (suMarcha(m, x.juego) ? jugadasDe(suMarcha(m, x.juego)!) : h(x.horas)) : '¿Terminado?',
                      false,
                      suMarcha(m, x.juego),
                    )}
                  </div>
                ))}
              </div>
            </section>
          )
        })}

      {!editar && delAno.length > 1 && (
        <Tarjeta titulo={`Horas de ${ano} por plataforma`} testid="plan-plataformas-ano">
          {delAno.map((x) => (
            <FilaBarra key={x.nombre} titulo={x.nombre} valor={h(x.horas)} proporcion={x.horas / delAno[0].horas} />
          ))}
        </Tarjeta>
      )}

      {sinTerminar.length > 0 && (
        <section className="mb-5" data-testid="plan-no-caben">
          <p className="cabecera-grupo">{r.pasado ? 'Sin terminar' : `No acabas en ${ano}`}</p>
          <div className="lista">
            {sinTerminar.map((j) => (
              <div key={j.p.clave}>
                {fila(j, `${lugarDe(j.p)}${r.pasado ? '' : j.acaba ? `, a este ritmo hacia el ${textoDia(j.acaba, ano)}` : ''}`, j.faltan ? h(j.faltan) : undefined)}
                <div className="separador" />
              </div>
            ))}
            <button className="fila text-acento dark:text-acento-oscuro" onClick={() => pasar(sinTerminar)}>
              {sinTerminar.length === 1 ? `Pasarlo a ${ano + 1}` : `Pasar los ${sinTerminar.length} a ${ano + 1}`}
            </button>
          </div>
        </section>
      )}

      {!editar && (
        <RatosSueltos
          key={ano}
          ratos={ratos}
          ano={ano}
          pasado={r.pasado}
          esEste={ano === esteAno}
          caratulas={caratulas}
          deAntes={deAntes}
          alSeguir={() =>
            void hacer(async () => {
              const deshacer = await seguirConRatos(ano)
              const eran = ajustes.ratosSeguidos
              cambiarAjustes({ ratosSeguidos: ano })
              return async () => {
                await deshacer()
                cambiarAjustes({ ratosSeguidos: eran })
              }
            }, `${plural(deAntes, 'juego', 'juegos')} de ${ano - 1}, en ratos sueltos`)
          }
          alAnadir={() => setEligiendo('suelto')}
          alPasarAlPlan={({ p }) => void hacer(() => cambiarASuelto(p, false), `${p.nombre}, en el plan`)}
          alQuitar={({ p }) => quitar([p], `${p.nombre}, quitado de ratos sueltos`)}
          abrirFicha={abrirFicha}
          ponerJugadas={({ p }) => {
            const suyo = fuera.find((x) => x.id === p.id)
            return suyo && p.hasta === undefined ? ((horas) => void hacer(() => guardarDeFuera({ ...conHorasPuestas(suyo, horas), cambiado: Date.now() }), undefined, true)) : undefined
          }}
        />
      )}

      {editar && (
        <button
          className="lista fila mb-5 justify-center text-red-600 dark:text-red-500"
          onClick={async () => {
            if (await confirmar({ titulo: `¿Vaciar el plan de ${ano}?`, mensaje: `Se quitan los ${r.todos.length} juegos del plan. Siguen en tu biblioteca y en tus listas.`, aceptar: 'Vaciar el plan', destructivo: true })) quitar(r.todos.map((j) => j.p), 'Plan vacío')
          }}
        >
          Quitar todos
        </button>
      )}
      {/* Con la lista larga, «Listo» de arriba queda lejos. Por encima del aviso con «Deshacer» */}
      {editar && (
        <div className="pointer-events-none sticky bottom-20 z-10 mb-4 flex justify-center">
          <button className="boton-lleno pointer-events-auto min-w-40 shadow-lg" onClick={() => setEditando(false)}>
            Listo
          </button>
        </div>
      )}

      <p className="pie-grupo mb-4">{r.todos.length > 0 && !editar ? 'Toca un juego para cambiarle el mes, las horas o el orden; con «Editar», quítalos y cámbialos de mes de un toque. ' : ''}{ritmo.aLaVez > 1 ? `Vas con ${ritmo.aLaVez === 2 ? 'dos' : 'tres'} juegos a la vez, en tu orden: las horas de cada día se reparten entre ellos y, cuando acabas uno, entra el siguiente. El que empiezas va del tirón hasta que lo acabas: si iba a chocar con los que has puesto en un mes, espera a que haya sitio. A final de mes no empieza ninguno para menos de 3 horas: ese rato es para los que ya llevas.` : 'Los juegos van uno detrás de otro, en tu orden y del tirón. A final de mes no empieza ninguno para menos de 3 horas.'} Lo que juegas en la app se resta solo; de los de fuera, las horas jugadas que pongas en cada uno. En el mes en curso, la raya de la barra es por dónde tendrías que ir hoy.</p>

      <Hoja abierta={!!eligiendo} alCerrar={() => setEligiendo(null)} titulo={eligiendo === 'suelto' ? 'Juegos para ratos sueltos' : `Juegos para ${ano}`}>
        {eligiendo && (
          <ElegirJuegos
            juegos={paraElegir}
            ya={enPlan}
            textoYa={ratos.length || eligiendo === 'suelto' ? 'ya está en el plan o en ratos sueltos' : 'ya está en el plan'}
            caratulas={caratulas}
            conFiltro
            boton={(e) => {
              const horas = eligiendo === 'suelto' ? 0 : e.reduce((n, j) => n + Math.max(0, (horasDe(j.critica) ?? 0) - (jugadas.get(j.id) ?? 0)), 0)
              return e.length ? `Añadir ${plural(e.length, 'juego', 'juegos')}${horas ? `, ${h(horas)}` : ''}` : 'Elige uno o varios'
            }}
            alAceptar={async (e) => {
              setEligiendo(null)
              await hacer(() => anadirAlPlan(e, ano, Date.now(), eligiendo === 'suelto'), plural(e.length, 'juego añadido', 'juegos añadidos'))
            }}
            alCrear={async (nombre) => {
              setEligiendo(null)
              await hacer(
                async () => {
                  const j = await crearParaPlan(nombre, ano, Date.now(), eligiendo === 'suelto')
                  void ponerPortadas([j], () => true).then(({ puestas }) => (puestas.length ? alCambiarCaratulas() : undefined), () => undefined)
                },
                eligiendo === 'suelto' ? 'Añadido a ratos sueltos y a tus pendientes de fuera' : 'Añadido al plan y a tus pendientes de fuera',
                true,
              )
            }}
          />
        )}
      </Hoja>

      <Hoja abierta={!!deMes} alCerrar={() => setMoviendo(null)} titulo={deMes?.p.nombre}>
        {deMes && (
          <div className="pb-2" data-testid="mover-de-mes">
            <ElegirMes
              mes={deMes.p.mes}
              meses={r.meses}
              alElegir={(mes) => {
                setMoviendo(null)
                void hacer(async () => {
                  await guardarDelPlan(deMes.p, { mes })
                  return () => guardarDelPlan(deMes.p, { mes: deMes.p.mes })
                }, mes ? `${deMes.p.nombre}, en ${MESES[mes - 1]}` : `${deMes.p.nombre}, cuando toque`)
              }}
            />
            <div className="lista mt-5">
              <button
                className="fila text-acento dark:text-acento-oscuro"
                onClick={() => {
                  setMoviendo(null)
                  pasar([deMes])
                }}
              >
                Pasarlo a {ano + 1}
              </button>
            </div>
          </div>
        )}
      </Hoja>

      <Hoja abierta={!!juego} alCerrar={() => setAbierto(null)} titulo={juego?.p.nombre}>
        {juego && (
          <EditorPlan
            key={juego.p.clave}
            juego={juego}
            r={r}
            critica={deCritica.get(juego.p.id)}
            plan={plan}
            alGuardar={(cambio) => void hacer(() => guardarDelPlan(juego.p, cambio))}
            alPonerJugadas={(() => {
              // Al volver a jugar uno, las de su ficha son las de la otra vez
              const suyo = juego.p.otraVez ? undefined : fuera.find((x) => x.id === juego.p.id)
              return suyo && ((horas) => void hacer(() => guardarDeFuera({ ...conHorasPuestas(suyo, horas), cambiado: Date.now() }), undefined, true))
            })()}
            alTerminar={() => {
              setAbierto(null)
              void hacer(() => terminarDelPlan(juego, juegos.find((x) => x.id === juego.p.id), fuera.find((x) => x.id === juego.p.id)), 'Terminado', true)
            }}
            alAbrirFicha={(() => {
              const abrir = abrirFicha(juego)
              return (
                abrir &&
                (() => {
                  setAbierto(null)
                  abrir()
                })
              )
            })()}
            alMover={(hacia) => void hacer(() => ponerPlan(mover(plan, juego.p.clave, hacia, new Set(r.todos.filter((x) => x.estado === 'por jugar').map((x) => x.p.clave)), Date.now())))}
            alSoltar={() => {
              setAbierto(null)
              void hacer(() => cambiarASuelto(juego.p, true), `${juego.p.nombre}, en ratos sueltos`)
            }}
            alQuitar={() => {
              setAbierto(null)
              quitar([juego.p], 'Quitado del plan')
            }}
          />
        )}
      </Hoja>

      {opciones.elementos}
      <HojaFuera id={ficha} fuera={fuera} caratulas={caratulas} alCerrar={() => setFicha(null)} alCambiar={async () => void (await Promise.all([alCambiar(), leer()]))} alCambiarCaratulas={alCambiarCaratulas} />
      <HojaNota entrada={diario.find((e) => e.id === nota) ?? null} enBiblioteca={false} alCerrar={() => setNota(null)} alCambiar={alCambiar} />
    </div>
  )
}
