/**
 * Juegos de fuera de la app (v0.192.0, pedido por el usuario), en «Mis juegos» de Estadísticas: los que juega en otras
 * plataformas, para tener el registro completo. Se añaden uno a uno o pegando una lista (los de otros años, que a veces
 * vienen sin plataforma), y cada uno tiene su ficha. Los terminados y los abandonados salen en el diario, con los de la app.
 */
import { EN_ORDENADOR } from '../lib/ordenador'
import { ChevronRight } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { guardarNota, leerCritica, leerNota, listarNotas, ponerFuera, type DatosCritica, type EntradaDiario, type EstadoFuera, type Juego, type JuegoFuera } from '../lib/almacen'
import { conAlgo } from '../lib/critica'
import { ajustarNota, esFinal } from '../lib/notaJuego'
import { claveDia } from '../lib/estadisticas'
import { plural } from '../lib/formato'
import { anadirAlPlan, apuntarFuera, guardarDeFuera, sitioEnElPlan } from '../lib/enElPlan'
import { juntarJuegos } from '../lib/explorar'
import { conHorasPuestas, ESTADOS_FUERA, idNuevo, leerListaFuera, lugarDe, MAXIMO_HORAS, MAXIMO_NOMBRE, MAXIMO_PLATAFORMA, PLATAFORMAS_APP, PLATAFORMAS_FUERA, PLATAFORMAS_HABITUALES, plataformaDe, repartirFuera, textoFecha } from '../lib/fuera'
import { pasarALaApp, pendientesEnLaApp } from '../lib/pendientes'
import { ponerPortadas, quitarPortadas } from '../lib/portadas'
import { registrar } from '../lib/registro'
import { DatosCortos, PanelCritica } from './Critica'
import { Caratula } from './Diario'
import { ElegirJuegos } from './ElegirJuegos'
import { HojaCaratula } from './HojaCaratula'
import { Hoja, Segmentado, useInterfaz } from './Interfaz'
import { SelectorNota } from './SelectorNota'

const A_LA_VISTA = 6
/** Lo que se espera a que se deje de escribir o de arrastrar antes de guardar */
const MS_GUARDAR = 400

const OTRA = '\u0000otra'

/** La plataforma: las habituales primero, el resto, las consolas de la app y otra escrita a mano */
function SelectorPlataforma({ valor, alCambiar, etiqueta = 'Plataforma', vacio = 'Elegir' }: { valor: string | undefined; /** Lo que dice sin elegir ninguna */ vacio?: string; alCambiar: (p: string | undefined) => void; etiqueta?: string }) {
  const [aMano, setAMano] = useState(false)
  const [texto, setTexto] = useState('')
  const conocida = !valor || PLATAFORMAS_FUERA.includes(valor) || PLATAFORMAS_APP.includes(valor)
  if (aMano) {
    const poner = () => {
      setAMano(false)
      const p = plataformaDe(texto)
      if (p) alCambiar(p)
    }
    return (
      <form
        className="min-w-0 flex-1"
        onSubmit={(e) => {
          e.preventDefault()
          poner()
        }}
      >
        <input autoFocus className="w-full bg-transparent text-right outline-none" aria-label={`${etiqueta}, escrita a mano`} placeholder="Nombre" maxLength={MAXIMO_PLATAFORMA} value={texto} onChange={(e) => setTexto(e.target.value)} onBlur={poner} />
      </form>
    )
  }
  const opciones = (lista: readonly string[]) => lista.map((p) => <option key={p}>{p}</option>)
  return (
    <select
      aria-label={etiqueta}
      className={`max-w-[60%] min-w-0 appearance-none truncate bg-transparent text-right outline-none ${valor ? 'text-zinc-500' : 'text-acento dark:text-acento-oscuro'}`}
      style={{ textAlignLast: 'right' }}
      value={valor ?? ''}
      onChange={(e) => {
        if (e.target.value !== OTRA) return alCambiar(e.target.value || undefined)
        setTexto(conocida ? '' : (valor ?? ''))
        setAMano(true)
      }}
    >
      <option value="">{vacio}</option>
      <optgroup label="Las que más usas">{opciones(PLATAFORMAS_HABITUALES)}</optgroup>
      <optgroup label="Otras">
        {!conocida && <option>{valor}</option>}
        {opciones(PLATAFORMAS_FUERA.slice(PLATAFORMAS_HABITUALES.length))}
        <option value={OTRA} data-sin-mando>Escribir otra…</option>
      </optgroup>
      <optgroup label="Las de la app, en su consola">{opciones(PLATAFORMAS_APP)}</optgroup>
    </select>
  )
}

const horasDeTexto = (t: string): number | undefined => {
  const n = Number(t.trim().replace(',', '.'))
  return t.trim() && Number.isFinite(n) && n > 0 ? Math.min(MAXIMO_HORAS, Math.round(n * 100) / 100) : undefined
}

function EditorFuera({ juego, nuevo, imagen, alCambiar, alAnadir, alCerrar, alCaratula }: { juego: JuegoFuera; nuevo: boolean; imagen?: string; alCambiar: () => void | Promise<void>; alAnadir: (j: JuegoFuera) => Promise<void>; alCerrar: () => void; alCaratula: () => void }) {
  const { avisar } = useInterfaz()
  const [j, setJ] = useState(juego)
  const [horas, setHoras] = useState(juego.horas === undefined ? '' : String(juego.horas).replace('.', ','))
  const [comentario, setComentario] = useState('')
  const [critica, setCritica] = useState<DatosCritica>()
  const [anadiendo, setAnadiendo] = useState(false)
  const [enPlan, setEnPlan] = useState<{ ano: number; esta: boolean; suelto?: boolean }>()
  const hoy = claveDia(Date.now())
  const final = esFinal(j.estado)

  useEffect(() => {
    if (nuevo) return
    void leerNota(juego.id).then((n) => n && setComentario((c) => c || n.texto))
    void leerCritica(juego.id).then(setCritica)
    void sitioEnElPlan(juego.id).then(setEnPlan)
  }, [juego.id, nuevo])

  // Se guarda solo, sin botón: al dejar de tocar y al cerrar la hoja
  const pendiente = useRef<{ juego?: JuegoFuera; comentario?: string }>({})
  const reloj = useRef<number | undefined>(undefined)
  const avisarCambio = useRef(alCambiar)
  avisarCambio.current = alCambiar
  const guardarYa = useRef(async () => {
    window.clearTimeout(reloj.current)
    const p = pendiente.current
    if (!p.juego && p.comentario === undefined) return
    pendiente.current = {}
    try {
      if (p.juego) await guardarDeFuera(p.juego)
      if (p.comentario !== undefined) await guardarNota(juego.id, p.comentario)
    } catch (e) {
      // Queda por guardar, con lo que se haya cambiado después encima: se vuelve a intentar con el siguiente cambio o al cerrar
      pendiente.current = { ...p, ...pendiente.current }
      registrar('error', 'No se ha podido guardar un juego de fuera', (e as Error)?.message)
      avisar('No se ha podido guardar')
    }
    await avisarCambio.current()
  })
  useEffect(() => {
    const guardar = guardarYa.current
    return () => void guardar()
  }, [])
  const dejarPendiente = (p: typeof pendiente.current) => {
    if (nuevo) return
    pendiente.current = { ...pendiente.current, ...p }
    window.clearTimeout(reloj.current)
    reloj.current = window.setTimeout(() => void guardarYa.current(), MS_GUARDAR)
  }

  const ultimoNombre = useRef(j.nombre)
  const cambiar = (parte: Partial<JuegoFuera>) => {
    const n = { ...j, ...parte, cambiado: Date.now() }
    setJ(n)
    // Un nombre a medio borrar no se guarda: se queda el de antes, y lo demás sí se guarda (v0.195.0)
    ultimoNombre.current = n.nombre.trim() || ultimoNombre.current
    if (ultimoNombre.current) dejarPendiente({ juego: { ...n, nombre: ultimoNombre.current } })
  }
  // Tocar el que ya está puesto no es terminarlo hoy: el día puede no saberse
  const cambiarEstado = (estado: EstadoFuera) => estado !== j.estado && cambiar({ estado, ...(esFinal(estado) && !final && !j.fecha ? { fecha: Date.now(), precision: undefined } : {}) })
  /** El día elegido, a mediodía. Vacío, no se sabe */
  const cambiarDia = (v: string) => {
    if (!v) return cambiar({ fecha: undefined, precision: undefined })
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v)
    if (!m || v > hoy || Number(m[1]) < 1980) return
    cambiar({ fecha: new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12).getTime(), precision: undefined })
  }

  const anadir = async () => {
    if (anadiendo || !j.nombre.trim()) return
    setAnadiendo(true)
    try {
      const suyo = { ...j, nombre: j.nombre.trim(), anadido: Date.now(), cambiado: Date.now() }
      await ponerFuera([suyo])
      setJ(suyo)
      if (comentario.trim()) await guardarNota(j.id, comentario)
      registrar('info', 'Juego de fuera añadido', { estado: j.estado, plataforma: j.plataforma ?? 'sin indicar' })
      await alAnadir(suyo)
    } catch (e) {
      registrar('error', 'No se ha podido añadir un juego de fuera', (e as Error)?.message)
      avisar('No se ha podido añadir')
      setAnadiendo(false)
    }
  }

  const quitar = async () => {
    // Lo último que se haya escrito, antes: el «Deshacer» lo trae de vuelta
    await guardarYa.current()
    pendiente.current = {}
    const antes = { ...j, nombre: j.nombre.trim() || juego.nombre }
    await ponerFuera([], [j.id])
    registrar('info', 'Juego de fuera quitado')
    alCerrar()
    await alCambiar()
    // La carátula y el comentario se quedan, por si se deshace
    avisar('Quitado del registro', { fn: () => void ponerFuera([antes]).then(() => avisarCambio.current()) })
  }

  return (
    <div className="pb-2" data-testid="editor-fuera">
      {(conAlgo(critica) || (j.nota !== undefined && esFinal(j.estado))) && (
        <div className="mb-5">
          <PanelCritica critica={critica} mia={esFinal(j.estado) ? j.nota : undefined} />
        </div>
      )}
      <div className="lista">
        <label className="fila gap-3">
          <span className="shrink-0">Nombre</span>
          <input className="min-w-0 flex-1 bg-transparent text-right outline-none" aria-label="Nombre" placeholder="Obligatorio" maxLength={MAXIMO_NOMBRE} autoCapitalize="words" value={j.nombre} onChange={(e) => cambiar({ nombre: e.target.value })} />
        </label>
        <div className="separador" />
        <div className="fila justify-between gap-3">
          <span className="shrink-0">Plataforma</span>
          <SelectorPlataforma valor={j.plataforma} alCambiar={(plataforma) => cambiar({ plataforma })} />
        </div>
        {!nuevo && (
          <>
            <div className="separador" />
            <button className="fila justify-between gap-3" onClick={alCaratula}>
              <span>Carátula</span>
              <span className="flex items-center gap-2 text-zinc-500">
                {imagen ? <Caratula plataforma={j.plataforma} imagen={imagen} /> : 'Buscar'}
                <ChevronRight size={18} className="text-zinc-400" />
              </span>
            </button>
          </>
        )}
      </div>

      <div className="mt-5">
        <Segmentado etiqueta="Estado" valor={j.estado} opciones={ESTADOS_FUERA} alCambiar={cambiarEstado} />
      </div>

      {esFinal(j.estado) && <SelectorNota nota={j.nota} alCambiar={(v) => cambiar({ nota: v === undefined ? undefined : ajustarNota(v) })} />}

      <div className="lista mt-6">
        {final && (
          <>
            <label className="fila justify-between gap-3">
              <span>{j.estado === 'terminado' ? 'Terminado el' : 'Abandonado el'}</span>
              <input type="date" value={j.fecha && !j.precision ? claveDia(j.fecha) : ''} max={hoy} onChange={(e) => cambiarDia(e.target.value)} aria-label="Fecha" className="min-w-0 bg-transparent text-right text-zinc-500 outline-none" />
            </label>
            <div className="separador" />
          </>
        )}
        <label className="fila justify-between gap-3">
          <span>Horas jugadas</span>
          <input
            className="w-24 bg-transparent text-right text-zinc-500 outline-none"
            aria-label="Horas jugadas"
            inputMode="decimal"
            placeholder="Sin poner"
            value={horas}
            onChange={(e) => {
              setHoras(e.target.value)
              const suyas = horasDeTexto(e.target.value)
              cambiar(nuevo ? { horas: suyas } : conHorasPuestas(j, suyas))
            }}
          />
        </label>
        {j.nota !== undefined && esFinal(j.estado) && (
          <>
            <div className="separador" />
            <button className="fila text-acento dark:text-acento-oscuro" onClick={() => cambiar({ nota: undefined })}>
              Quitar la nota
            </button>
          </>
        )}
      </div>
      {final && j.precision && <p className="pie-grupo">Solo se sabe {j.precision === 'ano' ? `el año, ${textoFecha(j)}` : `el mes, ${textoFecha(j)}`}. Si te acuerdas del día, ponlo.</p>}

      <div className="lista mt-3">
        <textarea
          aria-label="Comentario"
          className="block w-full resize-none bg-transparent px-4 py-3 texto-15 outline-none"
          rows={3}
          placeholder="Comentario"
          value={comentario}
          onChange={(e) => {
            setComentario(e.target.value)
            dejarPendiente({ comentario: e.target.value })
          }}
        />
      </div>

      {nuevo ? (
        <button className="boton-lleno mt-5 w-full disabled:opacity-40" disabled={!j.nombre.trim() || anadiendo} onClick={() => void anadir()}>
          Añadir
        </button>
      ) : (
        <div className="lista mt-5">
          {enPlan && (
            <>
              <button
                className="fila text-acento disabled:text-zinc-500 dark:text-acento-oscuro dark:disabled:text-zinc-500"
                disabled={enPlan.esta}
                onClick={() => {
                  setEnPlan({ ...enPlan, esta: true })
                  void anadirAlPlan([j], enPlan.ano).then(alCambiar, () => avisar('No se ha podido añadir'))
                }}
              >
                {enPlan.suelto ? `En ratos sueltos de ${enPlan.ano}` : enPlan.esta ? `En el plan de ${enPlan.ano}` : `Añadir al plan de ${enPlan.ano}`}
              </button>
              <div className="separador" />
            </>
          )}
          <button className="fila text-red-600 dark:text-red-500" onClick={() => void quitar()}>
            Quitar del registro
          </button>
        </div>
      )}
    </div>
  )
}

/** La ficha de un juego de fuera. `id` a «nuevo», para añadir uno; a null, cerrada */
export function HojaFuera({ id, fuera, caratulas, alCerrar, alAnadir, alCambiar, alCambiarCaratulas }: { id: string | null; fuera: JuegoFuera[]; caratulas: Map<string, string>; alCerrar: () => void; alAnadir?: (id: string) => void; alCambiar: () => void | Promise<void>; alCambiarCaratulas: () => void | Promise<void> }) {
  const { avisar } = useInterfaz()
  const [conCaratula, setConCaratula] = useState<JuegoFuera | null>(null)
  const nuevo = id === 'nuevo'
  // Una ficha en blanco cada vez que se abre
  const vacio = useMemo<JuegoFuera | null>(() => (nuevo ? { id: idNuevo(), nombre: '', estado: 'jugando', anadido: 0, cambiado: 0 } : null), [nuevo])
  const juego = vacio ?? fuera.find((j) => j.id === id) ?? null
  return (
    <>
      <Hoja abierta={!!juego && !conCaratula} alCerrar={alCerrar} titulo={nuevo ? 'Añadir un juego' : juego?.nombre}>
        {juego && (
          <EditorFuera
            key={juego.id}
            juego={juego}
            nuevo={nuevo}
            imagen={caratulas.get(juego.id)}
            alCambiar={alCambiar}
            alCerrar={alCerrar}
            alCaratula={() => setConCaratula(juego)}
            alAnadir={async (j) => {
              await alCambiar()
              alAnadir?.(j.id)
              avisar('Añadido')
              // Si hay una segura, se pone sola; si no, se busca en su ficha
              const { puestas } = await ponerPortadas([j], () => true)
              if (puestas.length) await alCambiarCaratulas()
            }}
          />
        )}
      </Hoja>
      <HojaCaratula juego={conCaratula} alCerrar={() => setConCaratula(null)} alCambiar={() => void alCambiarCaratulas()} />
    </>
  )
}

/** Elegir de los de la app los que también se han jugado, o se van a jugar, fuera (v0.207.0, pedido por el usuario) */
function DeLaApp({ juegos, critica, caratulas, alAceptar }: { juegos: Juego[]; critica: Map<string, DatosCritica>; caratulas: Map<string, string>; alAceptar: (j: Pick<Juego, 'id' | 'nombre' | 'sistema'>[], plataforma: string | undefined, estado: EstadoFuera) => Promise<void> }) {
  const [plataforma, setPlataforma] = useState<string | undefined>()
  const [estado, setEstado] = useState<EstadoFuera>('terminado')
  const lista = useMemo(() => juntarJuegos(juegos, [], [...critica.values()]), [juegos, critica])
  return (
    <ElegirJuegos
      juegos={lista}
      caratulas={caratulas}
      cabecera={
        <div className="mb-4">
          <div className="lista mb-3">
            <div className="fila justify-between gap-3">
              <span className="shrink-0">Plataforma</span>
              <SelectorPlataforma valor={plataforma} vacio="La de cada juego" alCambiar={setPlataforma} />
            </div>
          </div>
          <Segmentado etiqueta="Estado" valor={estado} opciones={ESTADOS_FUERA} alCambiar={setEstado} />
          <p className="pie-grupo">Vale para todos los que elijas. La nota, la fecha y las horas se ponen después en la ficha de cada uno. El juego de la app no cambia.</p>
        </div>
      }
      boton={(e) => (e.length ? `Apuntar ${plural(e.length, 'juego', 'juegos')} fuera de la app` : 'Elige uno o varios')}
      alAceptar={(e) => alAceptar(e as Pick<Juego, 'id' | 'nombre' | 'sistema'>[], plataforma, estado)}
    />
  )
}

const EJEMPLO = 'nombre | plataforma | estado | mi nota | fecha | horas | comentario'

function PegarLista({ juegos, fuera, diario, alCambiar, alCerrar, alAcabar }: { juegos: Juego[]; fuera: JuegoFuera[]; diario: EntradaDiario[]; alCambiar: () => void | Promise<void>; alCerrar: () => void; alAcabar: (sinPlataforma: number) => void }) {
  const { avisar } = useInterfaz()
  const [pegado, setPegado] = useState('')
  const [comentadas, setComentadas] = useState<Set<string>>(new Set())
  const [guardando, setGuardando] = useState(false)
  const selector = useRef<HTMLInputElement>(null)
  useEffect(() => void listarNotas().then((n) => setComentadas(new Set(n.map((x) => x.id)))), [])
  const r = useMemo(() => leerListaFuera(pegado, fuera, [...juegos, ...diario], comentadas, Date.now()), [pegado, fuera, juegos, diario, comentadas])
  const algo = r.nuevos.length + r.completados.length + r.comentarios.length > 0

  const guardar = async () => {
    if (guardando) return
    setGuardando(true)
    const antes = r.completados.flatMap((c) => fuera.find((j) => j.id === c.id) ?? [])
    try {
      await ponerFuera([...r.nuevos, ...r.completados])
      for (const c of r.comentarios) await guardarNota(c.id, c.texto)
    } catch (e) {
      registrar('error', 'No se ha podido guardar la lista de juegos de fuera', (e as Error)?.message)
      setGuardando(false)
      return avisar('No se ha podido guardar')
    }
    registrar('info', 'Lista de juegos de fuera pegada', { nuevos: r.nuevos.length, completados: r.completados.length, iguales: r.iguales, enApp: r.enApp.length, sinPlataforma: r.sinPlataforma, dudosas: r.dudosas, repetidos: r.repetidos.length, malas: r.malas })
    alCerrar()
    await alCambiar()
    avisar(r.nuevos.length ? plural(r.nuevos.length, 'juego añadido', 'juegos añadidos') : 'Datos completados', {
      fn: () =>
        void (async () => {
          await ponerFuera(antes, r.nuevos.map((j) => j.id))
          for (const c of r.comentarios) await guardarNota(c.id, '')
          await alCambiar()
        })(),
    })
    alAcabar(r.sinPlataforma)
  }

  const detalle = [
    r.sinPlataforma ? `${plural(r.sinPlataforma, 'viene', 'vienen')} sin plataforma: la pones después` : '',
    r.completados.length ? `${plural(r.completados.length, 'ya estaba y gana', 'ya estaban y ganan')} algún dato que le${r.completados.length === 1 ? '' : 's'} faltaba` : '',
    r.iguales ? `${plural(r.iguales, 'ya estaba y no cambia', 'ya estaban y no cambian')}` : '',
    r.enApp.length ? `${plural(r.enApp.length, 'está', 'están')} en la app y no se ${r.enApp.length === 1 ? 'toca' : 'tocan'}: ${r.enApp.slice(0, 5).join(', ')}${r.enApp.length > 5 ? '…' : ''}` : '',
    r.dudosas ? `${plural(r.dudosas, 'línea lleva', 'líneas llevan')} una nota, una fecha o unas horas que no se entienden, y eso se deja en blanco` : '',
    r.repetidos.length ? `${plural(r.repetidos.length, 'viene', 'vienen')} dos veces con datos distintos y se queda la primera: ${r.repetidos.slice(0, 5).join(', ')}${r.repetidos.length > 5 ? '…' : ''}` : '',
    r.malas ? `${plural(r.malas, 'línea no vale', 'líneas no valen')}: sin nombre, sin estado o con uno que no existe` : '',
  ].filter(Boolean)

  return (
    <div className="pb-2">
      <div className="lista">
        <textarea aria-label="Lista de juegos" className="block w-full resize-none bg-transparent px-4 py-3 font-mono texto-13 outline-none" rows={7} placeholder={`${EJEMPLO}\nHades | PC | terminado | 9,5 | 2021 | 60 | -`} autoCapitalize="off" autoCorrect="off" spellCheck={false} value={pegado} onChange={(e) => setPegado(e.target.value)} />
        {!EN_ORDENADOR && (
          <>
            <div className="separador" />
            <button className="fila text-acento dark:text-acento-oscuro" onClick={() => selector.current?.click()}>
              Elegir un fichero de texto
            </button>
          </>
        )}
      </div>
      <input
        ref={selector}
        type="file"
        className="hidden"
        data-testid="selector-lista-fuera"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f) return
          if (f.size > 5_000_000) return avisar('Ese fichero no es una lista de juegos')
          void f.text().then(setPegado, () => avisar('No se ha podido leer'))
        }}
      />
      {pegado.trim() ? (
        <div className="px-4 py-3 texto-13 text-zinc-500" data-testid="resumen-lista" aria-live="polite">
          <p className="texto-15 font-semibold text-black dark:text-white">{r.nuevos.length ? plural(r.nuevos.length, 'juego nuevo', 'juegos nuevos') : 'Ningún juego nuevo'}</p>
          {detalle.map((t) => (
            <p key={t} className="mt-1">
              {t}.
            </p>
          ))}
        </div>
      ) : (
        <p className="pie-grupo">Un juego por línea, con los datos separados por barras: {EJEMPLO}. Con los tres primeros basta, y un guion es que no lo sabes. El estado: pendiente, jugando, terminado o abandonado. La fecha puede ser solo el año. Lo que ya tengas puesto en la app no cambia.</p>
      )}
      <button className="boton-lleno mt-3 w-full disabled:opacity-40" disabled={!algo || guardando} onClick={() => void guardar()}>
        {r.nuevos.length ? `Añadir ${plural(r.nuevos.length, 'juego', 'juegos')}` : 'Guardar'}
      </button>
    </div>
  )
}

interface Props {
  juegos: Juego[]
  fuera: JuegoFuera[]
  diario: EntradaDiario[]
  /** Nota de la crítica, duración e impacto de cada juego (v0.197.0) */
  critica: Map<string, DatosCritica>
  caratulas: Map<string, string>
  alAbrir: (id: string) => void
  alCambiar: () => void | Promise<void>
  alCambiarCaratulas: () => void | Promise<void>
}

export function FueraDeLaApp({ juegos, fuera, diario, critica, caratulas, alAbrir, alCambiar, alCambiarCaratulas }: Props) {
  const { avisar } = useInterfaz()
  const [hoja, setHoja] = useState<'pegar' | 'plataformas' | 'app' | null>(null)
  // Los que estaban sin plataforma al abrir la hoja: no se van de la lista al ponérsela, por si hay que cambiarla
  const [porPoner, setPorPoner] = useState<string[]>([])
  const [todos, setTodos] = useState(false)
  const [buscando, setBuscando] = useState<string | null>(null)
  const montado = useRef(true)
  useEffect(() => {
    montado.current = true
    return () => void (montado.current = false)
  }, [])
  const { pendientes, sinPlataforma } = useMemo(() => repartirFuera(fuera), [fuera])
  // Los que ya estaban en los dos sitios antes de la v0.201.0, o han vuelto con una copia: los nuevos salen solos al añadirlos
  const enLaApp = useMemo(() => pendientesEnLaApp(fuera, juegos).seguros, [fuera, juegos])
  const quitarRepetidos = async () => {
    try {
      const deshacer = await pasarALaApp(enLaApp)
      await alCambiar()
      avisar(plural(enLaApp.length, 'quitado de pendientes', 'quitados de pendientes'), { fn: () => void deshacer().then(alCambiar) })
    } catch (e) {
      registrar('error', 'No se han podido quitar los pendientes que ya están en la app', (e as Error)?.message)
      avisar('No se han podido quitar')
    }
  }
  const sinCaratula = fuera.filter((j) => !caratulas.has(j.id))
  const visibles = todos ? pendientes : pendientes.slice(0, A_LA_VISTA)

  const abrirPlataformas = () => {
    setPorPoner(sinPlataforma.map((j) => j.id))
    setHoja('plataformas')
  }
  // Al acabar de pegar una lista, `fuera` llega después
  const [alLlegar, setAlLlegar] = useState(false)
  useEffect(() => {
    if (!alLlegar || !sinPlataforma.length) return
    setAlLlegar(false)
    abrirPlataformas()
  }, [alLlegar, sinPlataforma])

  const buscarCaratulas = async () => {
    if (buscando) return
    setBuscando('Buscando carátulas…')
    const r = await ponerPortadas(sinCaratula, (n) => {
      if (montado.current) setBuscando(`Buscando carátulas: ${n} de ${sinCaratula.length}`)
      return montado.current
    })
    registrar(r.fallos && !r.puestas.length ? 'aviso' : 'info', 'Carátulas de juegos de fuera', { buscadas: sinCaratula.length, puestas: r.puestas.length, fallos: r.fallos })
    if (!montado.current) return
    setBuscando(null)
    await alCambiarCaratulas()
    if (!r.puestas.length) return avisar(r.fallos ? 'No se ha podido buscar. Comprueba la conexión' : 'Ninguna segura. Búscalas en la ficha de cada juego')
    avisar(plural(r.puestas.length, 'carátula puesta', 'carátulas puestas'), { fn: () => void quitarPortadas(r.puestas).then(alCambiarCaratulas) })
  }

  return (
    <section className="mb-5" data-testid="fuera-de-la-app">
      <p className="cabecera-grupo">Fuera de la app</p>
      {pendientes.length > 0 && (
        <div className="lista mb-3 p-4">
          <p className="mb-1 texto-13 font-semibold text-zinc-500">Pendientes</p>
          {visibles.map((j) => (
            <button key={j.id} className="flex w-full items-center gap-3 py-2 text-left" data-testid="fila-pendiente-fuera" onClick={() => alAbrir(j.id)}>
              <Caratula plataforma={j.plataforma} imagen={caratulas.get(j.id)} />
              <span className="min-w-0 flex-1">
                <span className="block truncate texto-15">{j.nombre}</span>
                <span className="block truncate texto-12 text-zinc-500">{lugarDe(j)}</span>
                <DatosCortos critica={critica.get(j.id)} className="mt-1" />
              </span>
              <ChevronRight size={18} className="shrink-0 text-zinc-400" />
            </button>
          ))}
          {pendientes.length > A_LA_VISTA && (
            <button className="boton-texto mt-1" onClick={() => setTodos(!todos)}>
              {todos ? 'Ver menos' : `Ver los ${pendientes.length}`}
            </button>
          )}
        </div>
      )}
      <div className="lista">
        {enLaApp.length > 0 && (
          <>
            <button className="fila justify-between gap-3" onClick={() => void quitarRepetidos()}>
              <span className="text-acento dark:text-acento-oscuro">Quitar de pendientes los que ya tienes en la app</span>
              <span className="text-zinc-500">{enLaApp.length}</span>
            </button>
            <div className="separador" />
          </>
        )}
        <button className="fila text-acento dark:text-acento-oscuro" onClick={() => alAbrir('nuevo')}>
          Añadir un juego
        </button>
        <div className="separador" />
        {juegos.length > 0 && (
          <>
            <button className="fila text-acento dark:text-acento-oscuro" onClick={() => setHoja('app')}>
              Añadir de los que tengo en la app
            </button>
            <div className="separador" />
          </>
        )}
        <button className="fila text-acento dark:text-acento-oscuro" onClick={() => setHoja('pegar')}>
          Pegar una lista de juegos
        </button>
        {sinPlataforma.length > 0 && (
          <>
            <div className="separador" />
            <button className="fila justify-between gap-3" onClick={abrirPlataformas}>
              <span className="text-acento dark:text-acento-oscuro">Poner las plataformas</span>
              <span className="flex items-center gap-1 text-zinc-500">
                Faltan {sinPlataforma.length} <ChevronRight size={18} className="text-zinc-400" />
              </span>
            </button>
          </>
        )}
        {sinCaratula.length > 0 && (
          <>
            <div className="separador" />
            <button className="fila justify-between gap-3" disabled={!!buscando} onClick={() => void buscarCaratulas()}>
              <span className={buscando ? 'text-zinc-500' : 'text-acento dark:text-acento-oscuro'}>{buscando ?? 'Buscar las carátulas'}</span>
              {!buscando && <span className="text-zinc-500">Faltan {sinCaratula.length}</span>}
            </button>
          </>
        )}
      </div>
      <p className="pie-grupo">
        {fuera.length ? `${plural(fuera.length, 'juego', 'juegos')} en el registro. Los terminados y los abandonados salen en el diario y en los resúmenes, con los de la app.` : 'Los que juegas en Nintendo Switch 2, PlayStation 5, PC u otra plataforma: con su estado, su nota y sus horas, para tenerlo todo en el mismo sitio.'}
      </p>

      <Hoja abierta={hoja === 'pegar'} alCerrar={() => setHoja(null)} titulo="Pegar una lista">
        {hoja === 'pegar' && <PegarLista juegos={juegos} fuera={fuera} diario={diario} alCambiar={alCambiar} alCerrar={() => setHoja(null)} alAcabar={(n) => setAlLlegar(n > 0)} />}
      </Hoja>
      <Hoja abierta={hoja === 'app'} alCerrar={() => setHoja(null)} titulo="Juegos de la app">
        {hoja === 'app' && (
          <DeLaApp
            juegos={juegos}
            critica={critica}
            caratulas={caratulas}
            alAceptar={async (elegidos, plataforma, estado) => {
              try {
                const { puestos, deshacer } = await apuntarFuera(elegidos, plataforma, estado)
                setHoja(null)
                await alCambiarCaratulas()
                avisar(plural(puestos.length, 'juego apuntado', 'juegos apuntados'), { fn: () => void deshacer().then(alCambiarCaratulas) })
              } catch (e) {
                registrar('error', 'No se han podido apuntar fuera los juegos de la app', (e as Error)?.message)
                avisar('No se han podido añadir')
              }
            }}
          />
        )}
      </Hoja>
      <Hoja abierta={hoja === 'plataformas'} alCerrar={() => setHoja(null)} titulo="Plataformas">
        <div className="lista" data-testid="poner-plataformas">
          {porPoner.flatMap((id) => fuera.find((j) => j.id === id) ?? []).map((j, i) => (
            <div key={j.id}>
              {i > 0 && <div className="separador" />}
              <div className="fila justify-between gap-3">
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{j.nombre}</span>
                  {esFinal(j.estado) && !!j.fecha && <span className="block texto-12 text-zinc-500">{textoFecha(j)}</span>}
                </span>
                <SelectorPlataforma etiqueta={`Plataforma de ${j.nombre}`} valor={j.plataforma} alCambiar={(plataforma) => void ponerFuera([{ ...j, plataforma, cambiado: Date.now() }]).then(alCambiar, () => avisar('No se ha podido guardar'))} />
              </div>
            </div>
          ))}
        </div>
        <p className="pie-grupo">Se guarda al elegir. Los que dejes sin poner siguen aquí para otro día.</p>
      </Hoja>
    </section>
  )
}
