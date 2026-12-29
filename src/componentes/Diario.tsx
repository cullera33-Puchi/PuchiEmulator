/**
 * «Mis juegos» de Estadísticas (v0.153.0, pedido por el usuario): los juegos que juega de verdad, que marca él; el
 * diario de terminados y abandonados con su nota de 0 a 10, que se conserva aunque el juego se quite; y la colección
 * por estado. La hoja de la nota se usa también desde las opciones de cada juego.
 */
import { Minus, Plus, Star } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { EntradaDiario, Juego } from '../lib/almacen'
import { ESTADOS, NOMBRE_ESTADO, resumenEstados } from '../lib/biblioteca'
import {
  ajustarNota,
  cambiarFecha,
  cambiarFinal,
  jugandoAhora,
  marcarJugando,
  NOTA_MAXIMA,
  ordenarDiario,
  PASO_NOTA,
  ponerNota,
  quitarDelDiario,
  resumenDiario,
  textoMedia,
  textoNota,
  type FiltroDiario,
  type Final,
} from '../lib/diario'
import { claveDia, duracionCorta } from '../lib/estadisticas'
import { cuandoCorto, plural } from '../lib/formato'
import { registrar } from '../lib/registro'
import { CONSOLAS_APP, consolaDe, SISTEMAS, type Sistema } from '../lib/sistemas'
import { Hoja, Interruptor, Segmentado, useInterfaz } from './Interfaz'

const FINALES: [Final, string][] = [
  ['terminado', 'Terminado'],
  ['abandonado', 'Abandonado'],
]

/** La nota como se enseña en las listas: una estrella y el número */
export function EtiquetaNota({ nota }: { nota: number }) {
  return (
    <span className="flex shrink-0 items-center gap-1 texto-15 font-semibold tabular-nums" aria-label={`Nota: ${textoNota(nota)}`}>
      <Star size={15} fill="currentColor" className="text-acento dark:text-acento-oscuro" aria-hidden />
      {textoNota(nota)}
    </span>
  )
}

/** Lo que tarda en guardarse la nota mientras se arrastra: una escritura al soltar, no una por paso */
const MS_GUARDAR = 300

function EditorNota({ entrada, enBiblioteca, alCambiar, alCerrar }: { entrada: EntradaDiario; enBiblioteca: boolean; alCambiar: () => void | Promise<void>; alCerrar: () => void }) {
  const { avisar } = useInterfaz()
  const [nota, setNota] = useState<number | undefined>(entrada.nota)
  const [estado, setEstado] = useState<Final>(entrada.estado)
  const [dia, setDia] = useState(claveDia(entrada.fecha))
  const hoy = claveDia(Date.now())
  const pendiente = useRef<{ nota: number | undefined } | null>(null)
  const reloj = useRef<number | undefined>(undefined)
  const avisarCambio = useRef(alCambiar)
  avisarCambio.current = alCambiar

  const guardarYa = useRef(() => {
    window.clearTimeout(reloj.current)
    const p = pendiente.current
    if (!p) return
    pendiente.current = null
    void ponerNota(entrada.id, p.nota).then(() => {
      registrar('info', 'Nota del diario cambiada', { nota: p.nota ?? 'sin nota' })
      return avisarCambio.current()
    })
  })
  // Al cerrar la hoja, lo que quede por guardar
  useEffect(() => {
    const guardar = guardarYa.current
    return () => guardar()
  }, [])

  const poner = (v: number | undefined) => {
    const n = v === undefined ? undefined : ajustarNota(v)
    setNota(n)
    pendiente.current = { nota: n }
    window.clearTimeout(reloj.current)
    reloj.current = window.setTimeout(guardarYa.current, MS_GUARDAR)
  }

  const cambiarEstado = async (e: Final) => {
    setEstado(e)
    await cambiarFinal(entrada.id, e)
    registrar('info', 'Estado del juego cambiado', { estado: e, desde: 'diario' })
    await alCambiar()
  }

  /** El día elegido, a mediodía: un cambio de hora no lo lleva a otro día. Vacío o a medias, no se guarda */
  const cambiarDia = async (v: string) => {
    setDia(v)
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v)
    if (!m || v > hoy || Number(m[1]) < 1980) return
    await cambiarFecha(entrada.id, new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12).getTime())
    registrar('info', 'Fecha del diario cambiada')
    await alCambiar()
  }

  const quitar = async () => {
    pendiente.current = null
    window.clearTimeout(reloj.current)
    const deshacer = await quitarDelDiario(entrada.id)
    registrar('info', 'Juego quitado del diario', { enBiblioteca })
    alCerrar()
    await alCambiar()
    avisar('Quitado del diario', { fn: () => void deshacer().then(() => avisarCambio.current()) })
  }

  const valor = nota ?? 0
  return (
    <div className="pb-2" data-testid="editor-nota">
      <Segmentado etiqueta="Cómo lo dejaste" valor={estado} opciones={FINALES} alCambiar={(e) => void cambiarEstado(e)} />

      <div className="mt-6 flex items-baseline justify-center gap-2">
        <Star size={26} fill={nota === undefined ? 'none' : 'currentColor'} className="self-center text-acento dark:text-acento-oscuro" aria-hidden />
        <span className="texto-40 leading-none font-bold tabular-nums" data-testid="nota-elegida">
          {nota === undefined ? 'Sin nota' : textoNota(nota)}
        </span>
        {nota !== undefined && <span className="texto-17 text-zinc-500">de {NOTA_MAXIMA}</span>}
      </div>

      <div className="mt-5 flex items-center gap-2">
        <button className="boton-icono" aria-label="Un cuarto de punto menos" disabled={nota === undefined || valor <= 0} onClick={() => poner(valor - PASO_NOTA)}>
          <Minus size={20} />
        </button>
        <input
          type="range"
          min={0}
          max={NOTA_MAXIMA}
          step={PASO_NOTA}
          value={valor}
          onChange={(e) => poner(Number(e.target.value))}
          aria-label="Nota, de 0 a 10"
          aria-valuetext={nota === undefined ? 'Sin nota' : textoNota(nota)}
          className="deslizador min-w-0 flex-1"
        />
        <button className="boton-icono" aria-label="Un cuarto de punto más" disabled={valor >= NOTA_MAXIMA} onClick={() => poner(nota === undefined ? PASO_NOTA : valor + PASO_NOTA)}>
          <Plus size={20} />
        </button>
      </div>
      <p className="mt-2 text-center texto-13 text-zinc-500">De 0 a 10, de cuarto en cuarto de punto.</p>

      <div className="lista mt-6">
        <label className="fila justify-between gap-3">
          <span>{estado === 'terminado' ? 'Terminado el' : 'Abandonado el'}</span>
          <input type="date" value={dia} max={hoy} onChange={(e) => void cambiarDia(e.target.value)} aria-label="Fecha" className="min-w-0 bg-transparent text-right text-zinc-500 outline-none" />
        </label>
        <div className="separador" />
        <button className="fila text-acento disabled:opacity-40 dark:text-acento-oscuro" disabled={nota === undefined} onClick={() => poner(undefined)}>
          Quitar la nota
        </button>
        <div className="separador" />
        <button className="fila text-red-600 dark:text-red-500" onClick={() => void quitar()}>
          Quitar del diario
        </button>
      </div>
      <p className="pie-grupo">{enBiblioteca ? 'Al quitarlo del diario, el juego deja de estar terminado o abandonado.' : 'Este juego ya no está en la biblioteca: su nota y su carátula se conservan aquí.'}</p>
    </div>
  )
}

/** La hoja para poner la nota de un juego del diario. `entrada` a null la cierra. */
export function HojaNota({ entrada, enBiblioteca, alCerrar, alCambiar }: { entrada: EntradaDiario | null; enBiblioteca: boolean; alCerrar: () => void; alCambiar: () => void | Promise<void> }) {
  return (
    <Hoja abierta={!!entrada} alCerrar={alCerrar} titulo={entrada?.nombre}>
      {entrada && <EditorNota key={entrada.id} entrada={entrada} enBiblioteca={enBiblioteca} alCambiar={alCambiar} alCerrar={alCerrar} />}
    </Hoja>
  )
}

/** La carátula en pequeño o, sin ella, las letras de la consola con su color */
function Caratula({ sistema, imagen }: { sistema: Sistema; imagen?: string }) {
  const info = SISTEMAS[sistema]
  return (
    <span className="size-11 shrink-0 overflow-hidden rounded-lg" style={{ background: info.color }}>
      {imagen ? <img decoding="sync" src={imagen} alt="" className="h-full w-full object-cover" /> : <span className="grid h-full place-items-center texto-10 font-bold text-white">{info.corto}</span>}
    </span>
  )
}

export const nombreConsola = (s: Sistema) => CONSOLAS_APP[consolaDe(s)].nombre

/** Lo jugado a un juego para una línea: «32 h», o nada con menos de un minuto */
export const tiempo = (ms = 0) => (ms >= 60_000 ? duracionCorta(ms) : '')

/** Un juego terminado o abandonado, con su nota o «Poner nota»; al tocarlo se abre su hoja */
export function FilaAcabado({ entrada: e, imagen, detalle, alTocar }: { entrada: EntradaDiario; imagen?: string; detalle: string[]; alTocar: () => void }) {
  return (
    <button className="flex w-full items-center gap-3 py-2 text-left" data-testid="fila-diario" onClick={alTocar}>
      <Caratula sistema={e.sistema} imagen={imagen} />
      <span className="min-w-0 flex-1">
        <span className="block truncate texto-15">{e.nombre || 'Juego sin nombre'}</span>
        <span className="block truncate texto-12 text-zinc-500">{detalle.filter(Boolean).join(', ')}</span>
      </span>
      {e.nota === undefined ? <span className="shrink-0 texto-15 text-acento dark:text-acento-oscuro">Poner nota</span> : <EtiquetaNota nota={e.nota} />}
    </button>
  )
}

/** Cuántos de «Probando» y del diario se ven antes de «Ver los N» */
const A_LA_VISTA = 6

interface Props {
  juegos: Juego[]
  diario: EntradaDiario[]
  caratulas: Map<string, string>
  /** Tiempo jugado de cada juego, en ms */
  tiempos: Map<string, number>
  ahora: number
  /** Vuelve a leer los juegos y el diario */
  alCambiar: () => void | Promise<void>
}

function JugandoAhora({ juegos, caratulas, tiempos, ahora, alCambiar }: Omit<Props, 'diario'>) {
  const { jugando, probando } = useMemo(() => jugandoAhora(juegos), [juegos])
  const [todos, setTodos] = useState(false)
  const marcar = async (j: Juego, si: boolean) => {
    await marcarJugando(j.id, si)
    registrar('info', 'Estado del juego cambiado', { estado: si ? 'jugando' : 'probando', desde: 'estadisticas' })
    await alCambiar()
  }
  const fila = (j: Juego, marcado: boolean) => {
    const ms = tiempos.get(j.id) ?? 0
    return (
      <div key={j.id} className="flex items-center gap-3 py-2" data-testid={marcado ? 'fila-jugando' : 'fila-probando'}>
        <Caratula sistema={j.sistema} imagen={caratulas.get(j.id)} />
        <div className="min-w-0 flex-1">
          <p className="truncate texto-15">{j.nombre}</p>
          <p className="truncate texto-12 text-zinc-500">{[nombreConsola(j.sistema), tiempo(ms), j.ultimaVez ? cuandoCorto(j.ultimaVez, ahora) : 'sin abrir'].filter(Boolean).join(', ')}</p>
        </div>
        <Interruptor activo={marcado} alCambiar={(si) => void marcar(j, si)} etiqueta={`Jugando a ${j.nombre}`} />
      </div>
    )
  }
  const visibles = todos ? probando : probando.slice(0, A_LA_VISTA)
  return (
    <section className="mb-5" data-testid="jugando-ahora">
      <p className="cabecera-grupo">Jugando ahora</p>
      <div className="lista p-4">
        {jugando.length === 0 && <p className="texto-15 text-zinc-500">{probando.length ? 'Marca los juegos a los que juegas de verdad.' : 'Abre un juego y aparecerá aquí para marcarlo.'}</p>}
        {jugando.map((j) => fila(j, true))}
        {probando.length > 0 && (
          <>
            <p className="mt-4 mb-1 texto-13 font-semibold text-zinc-500">Probando</p>
            {visibles.map((j) => fila(j, false))}
            {probando.length > A_LA_VISTA && (
              <button className="boton-texto mt-1" onClick={() => setTodos(!todos)}>
                {todos ? 'Ver menos' : `Ver los ${probando.length}`}
              </button>
            )}
          </>
        )}
      </div>
      <p className="pie-grupo">Lo que abres queda en «Probando». Los que marcas aquí son los que salen en «Seguir jugando», en el inicio.</p>
    </section>
  )
}

const FILTROS: [FiltroDiario, string][] = [
  ['todos', 'Todos'],
  ['terminado', 'Terminados'],
  ['abandonado', 'Abandonados'],
]

function DiarioJuegos({ juegos, diario, caratulas, tiempos, ahora, alCambiar }: Props) {
  const [filtro, setFiltro] = useState<FiltroDiario>('todos')
  const [todos, setTodos] = useState(false)
  const [abierta, setAbierta] = useState<string | null>(null)
  const r = useMemo(() => resumenDiario(diario, ahora), [diario, ahora])
  const lista = useMemo(() => ordenarDiario(diario, filtro), [diario, filtro])
  const enBiblioteca = useMemo(() => new Set(juegos.map((j) => j.id)), [juegos])
  const visibles = todos ? lista : lista.slice(0, A_LA_VISTA)
  const entrada = abierta ? (diario.find((e) => e.id === abierta) ?? null) : null
  const resumen = [
    r.terminados ? plural(r.terminados, 'terminado', 'terminados') + (r.esteAño ? ` (${r.esteAño} este año)` : '') : '',
    r.abandonados ? plural(r.abandonados, 'abandonado', 'abandonados') : '',
    r.media === null ? '' : `nota media ${textoMedia(r.media)}`,
  ].filter(Boolean)
  return (
    <section className="mb-5" data-testid="diario">
      <p className="cabecera-grupo">Diario</p>
      <div className="lista p-4">
        {diario.length === 0 ? (
          <p className="texto-15 text-zinc-500">Cuando marques un juego como terminado o abandonado, quedará apuntado aquí y podrás ponerle nota.</p>
        ) : (
          <>
            <p className="mb-3 texto-15" data-testid="resumen-diario">
              {resumen.join(', ')}
            </p>
            {r.terminados > 0 && r.abandonados > 0 && (
              <div className="mb-2">
                <Segmentado etiqueta="Qué se ve del diario" valor={filtro} opciones={FILTROS} alCambiar={setFiltro} />
              </div>
            )}
            {visibles.map((e) => (
              <FilaAcabado
                key={e.id}
                entrada={e}
                imagen={caratulas.get(e.id)}
                detalle={[`${NOMBRE_ESTADO[e.estado]} ${cuandoCorto(e.fecha, ahora)}`, tiempo(tiempos.get(e.id)), nombreConsola(e.sistema), enBiblioteca.has(e.id) ? '' : 'ya no está en la biblioteca']}
                alTocar={() => setAbierta(e.id)}
              />
            ))}
            {lista.length > A_LA_VISTA && (
              <button className="boton-texto mt-1" onClick={() => setTodos(!todos)}>
                {todos ? 'Ver menos' : `Ver los ${lista.length}`}
              </button>
            )}
          </>
        )}
      </div>
      <p className="pie-grupo">Un juego se marca como terminado o abandonado en sus opciones, manteniendo pulsada su carátula. Si después lo quitas de la biblioteca, sigue aquí con su nota.</p>
      <HojaNota entrada={entrada} enBiblioteca={!!entrada && enBiblioteca.has(entrada.id)} alCerrar={() => setAbierta(null)} alCambiar={alCambiar} />
    </section>
  )
}

function Coleccion({ juegos }: { juegos: Juego[] }) {
  const r = resumenEstados(juegos)
  return (
    <section className="mb-5" data-testid="por-estado">
      <p className="cabecera-grupo">Tu colección</p>
      <div className="lista p-4">
        <div className="grid grid-cols-5 gap-1 text-center">
          {ESTADOS.map((e) => (
            <div key={e} className="min-w-0">
              <p className="texto-22 font-bold tabular-nums">{r[e]}</p>
              <p className="truncate texto-11 text-zinc-500">{NOMBRE_ESTADO[e]}</p>
            </div>
          ))}
        </div>
      </div>
      <p className="pie-grupo">El estado se cambia en las opciones de cada juego, en su biblioteca.</p>
    </section>
  )
}

export function MisJuegos(p: Props) {
  return (
    <div data-testid="mis-juegos">
      <JugandoAhora juegos={p.juegos} caratulas={p.caratulas} tiempos={p.tiempos} ahora={p.ahora} alCambiar={p.alCambiar} />
      <DiarioJuegos juegos={p.juegos} diario={p.diario} caratulas={p.caratulas} tiempos={p.tiempos} ahora={p.ahora} alCambiar={p.alCambiar} />
      {p.juegos.length > 0 && <Coleccion juegos={p.juegos} />}
    </div>
  )
}
