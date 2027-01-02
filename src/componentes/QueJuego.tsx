/** «¿A qué juego ahora?» (v0.229.0): una propuesta grande con sus porqués, «Otro» y dos más debajo. Tocar una carátula abre su ficha (v0.236.0). Las cuentas, en `queJuego.ts` */
import { Play, Shuffle } from 'lucide-react'
import { useEffect, useMemo, useState, type MouseEvent } from 'react'
import { altavoz } from '../emulador/audio'
import { leerAjustes } from '../lib/ajustes'
import { hayEstado, listarCritica, listarDiario, listarFuera, listarJuegos, listarPlan, listarSesiones, type DatosCritica, type Juego } from '../lib/almacen'
import { horasDe } from '../lib/critica'
import { duracion, type SesionJuego } from '../lib/estadisticas'
import { mandoConectado } from '../lib/mandoFisico'
import { DEL_ORDENADOR, EN_ORDENADOR } from '../lib/ordenador'
import { planificar, ratosSueltos, ritmoValido, type PlanAno, type RatoSuelto } from '../lib/plan'
import { proponer, RATOS, sinDuracion, type Propuesta, type Rato } from '../lib/queJuego'
import { plural } from '../lib/formato'
import { registrar } from '../lib/registro'
import { SISTEMAS, soloOrdenador } from '../lib/sistemas'
import { direccionesDeCaratulas } from '../lib/urlsCaratulas'
import { Hoja, Segmentado } from './Interfaz'
import { NubeJuego } from './NubeJuego'

interface Datos {
  juegos: Juego[]
  sesiones: SesionJuego[]
  critica: Map<string, DatosCritica>
  plan?: PlanAno
  sueltos: RatoSuelto[]
  caratulas: Map<string, string>
  ahora: number
}

async function leerDatos(): Promise<Datos> {
  const ahora = Date.now()
  const ano = new Date(ahora).getFullYear()
  const [todos, sesiones, lista, fuera, diario, deCritica, caratulas] = await Promise.all([listarJuegos(), listarSesiones(), listarPlan(), listarFuera(), listarDiario(), listarCritica(), direccionesDeCaratulas()])
  // Solo los que se pueden abrir en este aparato
  const juegos = todos.filter((j) => (EN_ORDENADOR ? DEL_ORDENADOR.includes(j.sistema) : !soloOrdenador(j.sistema)))
  const critica = new Map(deCritica.map((c) => [c.id, c]))
  const delAno = { plan: lista, ano, juegos: todos, fuera, sesiones, ahora }
  return { juegos, sesiones, critica, caratulas, ahora, sueltos: ratosSueltos(delAno), plan: lista.some((p) => p.ano === ano) ? planificar({ ...delAno, ritmo: ritmoValido(leerAjustes().ritmoPlan), diario, critica }) : undefined }
}

interface Props {
  abierta: boolean
  /** Los de la biblioteca: si cambian con la hoja abierta (desde la ficha de uno), se vuelve a proponer */
  juegos: Juego[] | null
  alCerrar: () => void
  alJugar: (juego: Juego, reanudar: boolean) => void
  alVerFicha: (juego: Juego) => void
}

export function HojaQueJuego({ abierta, juegos, alCerrar, alJugar, alVerFicha }: Props) {
  const [datos, setDatos] = useState<Datos | null>(null)
  const [rato, setRato] = useState<Rato>('medio')
  const [mando, setMando] = useState(EN_ORDENADOR)
  // El que se ve, por su identificador: al volver de la ficha sigue siendo el mismo aunque cambie el orden
  const [visto, setVisto] = useState('')
  useEffect(() => {
    if (!abierta) return
    setVisto('')
    if (!EN_ORDENADOR) setMando(!!mandoConectado())
  }, [abierta])
  useEffect(() => {
    if (!abierta) return
    let vivo = true
    void leerDatos().then((d) => vivo && setDatos(d), (e: Error) => registrar('error', 'Sin propuestas de juego', e.message))
    return () => {
      vivo = false
    }
  }, [abierta, juegos])
  const lista = useMemo(() => (datos ? proponer({ ...datos, rato, mando }) : []), [datos, rato, mando])
  const va = Math.max(0, lista.findIndex((p) => p.juego.id === visto))
  // Al acabar la lista se vuelve a empezar
  const de = (n: number): Propuesta | undefined => (n < Math.min(3, lista.length) ? lista[(va + n) % lista.length] : undefined)
  const uno = de(0)
  const jugar = (j: Juego) => {
    // El sonido de Safari se desbloquea en este mismo toque
    void altavoz.activar(leerAjustes().sonarEnSilencio)
    registrar('info', 'Juego propuesto abierto', { puesto: va, rato, mando })
    alCerrar()
    void hayEstado(j.id, 'auto').then((hay) => alJugar(j, hay))
  }
  const tiempo = (j: Juego) => datos?.sesiones.reduce((n, s) => n + (s.juegoId === j.id ? s.ms : 0), 0) ?? 0
  const dura = (j: Juego) => {
    const h = horasDe(datos?.critica.get(j.id))
    return h === undefined ? '' : `unas ${Math.max(1, Math.round(h))} h`
  }
  const sinHoras = datos && rato !== 'largo' ? sinDuracion(datos.juegos, datos.critica) : 0
  const imagen = (j: Juego, clase: string) => (
    <span className={`relative block shrink-0 overflow-hidden ${clase}`} style={datos?.caratulas.get(j.id) ? undefined : { background: SISTEMAS[j.sistema].color }}>
      {datos?.caratulas.get(j.id) ? <img src={datos.caratulas.get(j.id)} alt="" className="h-full w-full object-contain" /> : <span className="grid h-full place-items-center texto-13 font-bold text-white">{SISTEMAS[j.sistema].corto}</span>}
      <NubeJuego juego={j} />
    </span>
  )
  // Con X o Y del mando, también desde «Jugar» y «Otro» (y desde las filas, por su carátula)
  const conX = (j: Juego) => (e: MouseEvent) => {
    e.preventDefault()
    alVerFicha(j)
  }
  return (
    <Hoja abierta={abierta} alCerrar={alCerrar} titulo="¿A qué juego ahora?">
      {/* Con los datos ya leídos: si no, el mando marcaba lo primero que había y no «Jugar» */}
      {datos && (
      <div data-testid="que-juego">
        <div className="space-y-2">
          <Segmentado etiqueta="Cuánto tiempo tienes" valor={rato} opciones={RATOS} alCambiar={(r) => (setRato(r), setVisto(''))} />
          {!EN_ORDENADOR && (
            <Segmentado
              etiqueta="Con qué juegas"
              valor={mando ? 'si' : 'no'}
              opciones={[
                ['no', 'Sin mando'],
                ['si', 'Con mando'],
              ]}
              alCambiar={(v) => (setMando(v === 'si'), setVisto(''))}
            />
          )}
        </div>
        {!uno && <p className="mt-8 mb-4 text-center texto-15 text-zinc-500">{datos.juegos.length ? 'Ningún juego encaja. Prueba con otra cosa.' : 'Añade juegos y te propongo uno.'}</p>}
        {uno && (
          <>
            {/* Entera, y no solo la carátula: así el mando llega a ella subiendo desde «Jugar» (v0.236.0) */}
            <button className="mt-4 flex w-full items-start gap-4 rounded-2xl text-left active:opacity-60" data-testid="propuesta" data-ayuda="Ver la ficha" onClick={() => alVerFicha(uno.juego)}>
              {imagen(uno.juego, 'size-32 rounded-2xl')}
              <span className="min-w-0 flex-1">
                <span className="line-clamp-3 texto-20 leading-tight font-bold">{uno.juego.nombre}</span>
                <span className="mt-1 block texto-13 text-zinc-500">{[SISTEMAS[uno.juego.sistema].nombre, dura(uno.juego), tiempo(uno.juego) >= 60_000 ? `${duracion(tiempo(uno.juego))} jugado` : ''].filter(Boolean).join(', ')}</span>
                <span className="mt-2 block space-y-0.5 texto-15">
                  {uno.razones.map((r) => (
                    <span key={r} className="block">
                      {r}
                    </span>
                  ))}
                </span>
              </span>
            </button>
            <div className="mt-4 grid grid-cols-2 gap-2" onContextMenu={conX(uno.juego)}>
              <button className="flex h-12 items-center justify-center gap-2 rounded-xl bg-zinc-200 texto-17 font-semibold disabled:opacity-40 dark:bg-zinc-800" disabled={lista.length < 2} data-con-opciones="Ficha" onClick={() => setVisto(lista[(va + 1) % lista.length].juego.id)}>
                <Shuffle size={19} /> Otro
              </button>
              <button className="boton-lleno" data-foco-inicial data-con-opciones="Ficha" onClick={() => jugar(uno.juego)}>
                <Play size={19} fill="currentColor" /> Jugar
              </button>
            </div>
            {de(1) && (
              <>
                <p className="cabecera-grupo mt-5">O también</p>
                <div className="lista">
                  {[de(1), de(2)].map(
                    (p, i) =>
                      p && (
                        <div key={p.juego.id}>
                          {i > 0 && <div className="separador" />}
                          <div className="flex items-center">
                            <button className="shrink-0 py-2 pl-4 active:opacity-60" data-opciones aria-label={`Ficha de ${p.juego.nombre}`} onClick={() => alVerFicha(p.juego)}>
                              {imagen(p.juego, 'size-11 rounded-lg')}
                            </button>
                            <button className="fila min-w-0 flex-1 gap-3 py-2 pl-3" data-ayuda="Jugar" data-con-opciones="Ficha" onClick={() => jugar(p.juego)}>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate">{p.juego.nombre}</span>
                                <span className="block truncate texto-13 text-zinc-500">{[p.razones[0], p.razones[0].includes(' h') ? '' : dura(p.juego)].filter(Boolean).join(', ')}</span>
                              </span>
                              <Play size={18} className="shrink-0 text-acento dark:text-acento-oscuro" fill="currentColor" />
                            </button>
                          </div>
                        </div>
                      ),
                  )}
                </div>
              </>
            )}
            <p className="pie-grupo">Toca una carátula para ver su ficha. Las propuestas salen de toda tu biblioteca: lo que tienes en «Jugando», tu plan, tus ratos sueltos, lo que dura cada juego y su nota. Haberlo probado no cuenta.</p>
          </>
        )}
        {sinHoras > 0 && (
          <p className="pie-grupo">
            De {plural(sinHoras, 'juego no se sabe cuánto dura, y sale', 'juegos no se sabe cuánto duran, y salen')} detrás. Se rellena en Ajustes, Tu biblioteca y Claude.
          </p>
        )}
      </div>
      )}
    </Hoja>
  )
}
