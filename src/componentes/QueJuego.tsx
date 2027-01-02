/** «¿A qué juego ahora?» (v0.229.0): una propuesta grande con sus porqués, «Otro» y dos más debajo. Las cuentas, en `queJuego.ts` */
import { Play, Shuffle } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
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

export function HojaQueJuego({ abierta, alCerrar, alJugar }: { abierta: boolean; alCerrar: () => void; alJugar: (juego: Juego, reanudar: boolean) => void }) {
  const [datos, setDatos] = useState<Datos | null>(null)
  const [rato, setRato] = useState<Rato>('medio')
  const [mando, setMando] = useState(EN_ORDENADOR)
  const [va, setVa] = useState(0)
  useEffect(() => {
    if (!abierta) return
    let vivo = true
    setVa(0)
    if (!EN_ORDENADOR) setMando(!!mandoConectado())
    void leerDatos().then((d) => vivo && setDatos(d), (e: Error) => registrar('error', 'Sin propuestas de juego', e.message))
    return () => {
      vivo = false
    }
  }, [abierta])
  const lista = useMemo(() => (datos ? proponer({ ...datos, rato, mando }) : []), [datos, rato, mando])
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
  return (
    <Hoja abierta={abierta} alCerrar={alCerrar} titulo="¿A qué juego ahora?">
      {/* Con los datos ya leídos: si no, el mando marcaba lo primero que había y no «Jugar» */}
      {datos && (
      <div data-testid="que-juego">
        <div className="space-y-2">
          <Segmentado etiqueta="Cuánto tiempo tienes" valor={rato} opciones={RATOS} alCambiar={(r) => (setRato(r), setVa(0))} />
          {!EN_ORDENADOR && (
            <Segmentado
              etiqueta="Con qué juegas"
              valor={mando ? 'si' : 'no'}
              opciones={[
                ['no', 'Sin mando'],
                ['si', 'Con mando'],
              ]}
              alCambiar={(v) => (setMando(v === 'si'), setVa(0))}
            />
          )}
        </div>
        {!uno && <p className="mt-8 mb-4 text-center texto-15 text-zinc-500">{datos.juegos.length ? 'Ningún juego encaja. Prueba con otra cosa.' : 'Añade juegos y te propongo uno.'}</p>}
        {uno && (
          <>
            <div className="mt-4 flex gap-4" data-testid="propuesta">
              {imagen(uno.juego, 'size-32 rounded-2xl')}
              <div className="min-w-0 flex-1">
                <p className="line-clamp-3 texto-20 leading-tight font-bold">{uno.juego.nombre}</p>
                <p className="mt-1 texto-13 text-zinc-500">{[SISTEMAS[uno.juego.sistema].nombre, dura(uno.juego), tiempo(uno.juego) >= 60_000 ? `${duracion(tiempo(uno.juego))} jugado` : ''].filter(Boolean).join(', ')}</p>
                <ul className="mt-2 list-none space-y-0.5 texto-15">
                  {uno.razones.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              </div>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button className="flex h-12 items-center justify-center gap-2 rounded-xl bg-zinc-200 texto-17 font-semibold disabled:opacity-40 dark:bg-zinc-800" disabled={lista.length < 2} onClick={() => setVa((va + 1) % lista.length)}>
                <Shuffle size={19} /> Otro
              </button>
              <button className="boton-lleno" data-foco-inicial onClick={() => jugar(uno.juego)}>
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
                          <button className="fila gap-3 py-2" data-ayuda="Jugar" onClick={() => jugar(p.juego)}>
                            {imagen(p.juego, 'size-11 rounded-lg')}
                            <span className="min-w-0 flex-1">
                              <span className="block truncate">{p.juego.nombre}</span>
                              <span className="block truncate texto-13 text-zinc-500">{[p.razones[0], p.razones[0].includes(' h') ? '' : dura(p.juego)].filter(Boolean).join(', ')}</span>
                            </span>
                            <Play size={18} className="shrink-0 text-acento dark:text-acento-oscuro" fill="currentColor" />
                          </button>
                        </div>
                      ),
                  )}
                </div>
              </>
            )}
            <p className="pie-grupo">Sale de toda tu biblioteca: lo que tienes en «Jugando», tu plan, tus ratos sueltos, lo que dura cada juego y su nota. Haberlo probado no cuenta.</p>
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
