/**
 * Las partidas entre el iPhone y un ordenador con Windows (v0.164.0): un fichero para llevarlas, otro para traerlas y, antes
 * de cambiar nada, qué pasa con cada juego. Desde la v0.222.0 va también la biblioteca: horas, notas, diario, plan y lista de juegos. La otra mitad es el programa de Windows (`windows/`).
 */
import { useCallback, useRef, useState } from 'react'
import { cierreDelJuego } from '../emulador/sesion'
import { duracion } from '../lib/estadisticas'
import { cuando, plural } from '../lib/formato'
import { listarSesiones, type Juego } from '../lib/almacen'
import { guardarEnArchivos } from '../lib/nube'
import { DEL_ORDENADOR } from '../lib/ordenador'
import { registrar } from '../lib/registro'
import { CONSOLAS_APP, consolaDe } from '../lib/sistemas'
import { ErrorPaquete, TAM_MAXIMO_PAQUETE } from '../lib/sincro/paquete'
import { abrirPaquete, haEnviado, prepararLlevar, traerPartidas, type Llegada, type PaqueteAbierto, type ParaLlevar } from '../lib/sincro/sincro'
import { conectado } from '../lib/google'
import { Hoja, Segmentado, useInterfaz } from './Interfaz'
import { AjustesSincronizar, sincronizarSolo } from './Sincronizar'
import { avisarJuegosCambiados } from './JuegosEnNube'

type Eleccion = 'windows' | 'iphone' | 'luego'

const PROGRAMA = 'windows/'

function Lista<T extends { juego: Juego }>({ titulo, juegos, detalle }: { titulo: string; juegos: T[]; detalle: (l: T) => string }) {
  if (!juegos.length) return null
  return (
    <>
      <p className="cabecera-grupo mt-5">{titulo}</p>
      <div className="lista">
        {juegos.map((l, i) => (
          <div key={l.juego.id}>
            {i > 0 && <div className="separador" />}
            <div className="fila">
              <span className="min-w-0 flex-1">
                <span className="block truncate">{l.juego.nombre}</span>
                <span className="block texto-13 text-zinc-500">
                  {CONSOLAS_APP[consolaDe(l.juego.sistema)].nombre}, {detalle(l)}
                </span>
              </span>
            </div>
          </div>
        ))}
      </div>
    </>
  )
}

/**
 * Al salir de un juego que también se juega en el ordenador (v0.222.0), enviar lo nuevo con un toque. Solo si ya se ha enviado alguna vez
 * y se ha jugado un rato. Dice si lo ha ofrecido
 */
export function useEnviarAlSalir(sinJuego: () => boolean): (j: Pick<Juego, 'id' | 'sistema'>) => Promise<boolean> {
  const { avisar } = useInterfaz()
  return useCallback(
    async ({ id, sistema }) => {
      if (!DEL_ORDENADOR.includes(sistema) || (!haEnviado() && !conectado())) return false
      await cierreDelJuego()
      const ultima = (await listarSesiones()).filter((s) => s.juegoId === id).at(-1)
      if (!ultima || ultima.ms < 120_000 || Date.now() - ultima.fin > 120_000 || !sinJuego()) return false
      if (conectado()) {
        // Con el permiso de Google vigente, solo; si no, con un toque
        if (sincronizarSolo()) return false
        avisar('¿Sincronizar lo que has jugado?', { texto: 'Sincronizar', fn: () => window.dispatchEvent(new CustomEvent('sincronizar-drive', { detail: 'boton' })) })
        return true
      }
      const p = await prepararLlevar().catch(() => null)
      if (!p || !sinJuego()) return false
      const ofrecer = () =>
        avisar('¿Enviar lo que has jugado al ordenador?', {
          texto: 'Enviar',
          fn: () =>
            void guardarEnArchivos(p.fichero).then((r) => {
              if (r === 'sin-permiso') ofrecer()
              else if (r !== 'cancelado') avisar('Enviado al ordenador')
            }),
        })
      ofrecer()
      return true
    },
    [avisar, sinJuego],
  )
}

export function PartidasWindows() {
  const { avisar } = useInterfaz()
  const selector = useRef<HTMLInputElement>(null)
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [abierto, setAbierto] = useState<PaqueteAbierto | null>(null)
  const [verAbierto, setVerAbierto] = useState(false)
  const [preparado, setPreparado] = useState<ParaLlevar | null>(null)
  const [verPreparado, setVerPreparado] = useState(false)
  const [elecciones, setElecciones] = useState<Record<string, Eleccion>>({})

  const entregar = async (p: ParaLlevar) => {
    const r = await guardarEnArchivos(p.fichero)
    // El iPhone solo deja abrir la hoja justo después de un toque: con otro, ya está preparado
    if (r === 'sin-permiso') {
      avisar(`${plural(p.partidas, 'partida preparada', 'partidas preparadas')}`, { texto: 'Guardar', fn: () => void entregar(p) })
      return
    }
    if (r === 'cancelado') return
    const fuera = p.sinEntender.length ? ` No van ${plural(p.sinEntender.length, 'una que la app no entiende', 'que la app no entiende')}: ${p.sinEntender.join(', ')}.` : ''
    avisar(`Enviado al ordenador: ${p.partidas ? `${plural(p.partidas, 'partida', 'partidas')}, ` : ''}horas, notas y plan.${fuera}`)
  }

  const llevar = async () => {
    setOcupado('Preparando las partidas')
    try {
      const p = await prepararLlevar()
      if (p?.atrasadas.length) {
        setPreparado(p)
        setVerPreparado(true)
      } else if (p) await entregar(p)
      else avisar('Aún no hay nada que enviar')
    } catch (e) {
      registrar('error', 'No se pudieron preparar las partidas para Windows', (e as Error).message)
      avisar('No se ha podido preparar el envío')
    } finally {
      setOcupado(null)
    }
  }

  const abrir = async (f: File | undefined) => {
    if (selector.current) selector.current.value = ''
    if (!f) return
    if (f.size > TAM_MAXIMO_PAQUETE) {
      avisar('Es demasiado grande para ser un fichero de partidas')
      return
    }
    setOcupado('Leyendo el fichero')
    try {
      const p = await abrirPaquete(new Uint8Array(await f.arrayBuffer()), true)
      if (p.biblioteca) avisarJuegosCambiados()
      // Solo horas, notas o plan: no hay nada que elegir
      if (p.biblioteca && !p.llegadas.some((l) => l.decision === 'entra' || l.decision === 'choque')) {
        avisar(`Al día con el ordenador${p.biblioteca.sesiones ? `: ${plural(p.biblioteca.sesiones, 'rato de juego', 'ratos de juego')}` : ''}`)
        return
      }
      setElecciones({})
      setAbierto(p)
      setVerAbierto(true)
    } catch (e) {
      registrar('aviso', 'Fichero de partidas de Windows sin abrir', (e as Error).message)
      avisar(e instanceof ErrorPaquete ? e.message : 'No se ha podido leer el fichero. Si iCloud aún lo está bajando, espera un momento.')
    } finally {
      setOcupado(null)
    }
  }

  const de = (d: Llegada['decision']) => abierto?.llegadas.filter((l) => l.decision === d) ?? []
  const entran = de('entra')
  const choques = de('choque')
  const elegidas = [...entran, ...choques.filter((l) => elecciones[l.juego.id] === 'windows')]
  const seQuedan = [...de('igual'), ...choques.filter((l) => elecciones[l.juego.id] === 'iphone')]

  const traer = async () => {
    setOcupado('Guardando las partidas')
    try {
      const { puestas, fallos, apartados, sinSitio, deshacer } = await traerPartidas(elegidas, seQuedan)
      setVerAbierto(false)
      avisarJuegosCambiados()
      const resto =
        (fallos.length ? `. No se entiende la de ${fallos.join(', ')}` : '') +
        (sinSitio.length ? `. ${sinSitio.join(', ')}: has jugado después de guardar y no queda ninguna ranura libre para conservarlo` : '') +
        (apartados.length ? `. Lo que tenías sin guardar en ${apartados.join(', ')} está en sus estados guardados` : '')
      if (puestas)
        avisar(`${plural(puestas, 'partida actualizada', 'partidas actualizadas')}${resto}`, {
          texto: 'Deshacer',
          fn: () => void deshacer().then(avisarJuegosCambiados),
        })
      else avisar(`No ha cambiado ninguna partida${resto}`)
    } catch (e) {
      registrar('error', 'No se pudieron traer las partidas de Windows', (e as Error).message)
      avisar('No se ha cambiado nada: no se han podido guardar las partidas')
    } finally {
      setOcupado(null)
    }
  }

  const enviarEnlace = async () => {
    const url = new URL(PROGRAMA, document.baseURI).href
    try {
      if (navigator.share) await navigator.share({ title: 'PuchiEmulator para Windows', url })
      else {
        await navigator.clipboard.writeText(url)
        avisar('Enlace copiado')
      }
    } catch {
      /* cancelado */
    }
  }

  return (
    <>
      <AjustesSincronizar />
      <p className="cabecera-grupo mt-5">Sin Google Drive, con un fichero</p>
      <div className="lista">
        <button className="fila text-acento disabled:opacity-40 dark:text-acento-oscuro" disabled={!!ocupado} onClick={() => void llevar()}>
          Enviar al ordenador
        </button>
        <div className="separador" />
        <button className="fila text-acento disabled:opacity-40 dark:text-acento-oscuro" disabled={!!ocupado} onClick={() => selector.current?.click()}>
          Recibir del ordenador
        </button>
        {ocupado && !verAbierto && (
          <>
            <div className="separador" />
            <p className="fila text-zinc-500" role="status">
              {ocupado}…
            </p>
          </>
        )}
      </div>
      <input ref={selector} type="file" className="hidden" data-testid="selector-partidas-windows" onChange={(e) => void abrir(e.target.files?.[0])} />
      <p className="pie-grupo">
        Van las partidas guardadas dentro de cada juego, las horas, las notas, el diario, el plan y la lista de tus juegos. Los guardados rápidos no: antes de cambiar de aparato, guarda en el propio juego. Al enviar, elige la carpeta «Partidas» que crea el
        programa en iCloud Drive. Al recibir, elige en esa carpeta el fichero «Partidas de Windows» más reciente.
      </p>
      <p className="cabecera-grupo mt-5">En el ordenador</p>
      <div className="lista">
        <button className="fila text-acento dark:text-acento-oscuro" onClick={() => void enviarEnlace()}>
          Enviar el enlace del programa de Windows
        </button>
      </div>
      <p className="pie-grupo">Ábrelo en el ordenador para instalar PuchiEmulator: tu biblioteca, con los juegos en emuladores de Windows, y todo igual en los dos sitios. En los dos tiene que estar el mismo juego y de la misma región.</p>

      <Hoja abierta={verPreparado} alCerrar={() => setVerPreparado(false)} titulo="Antes de llevarlas">
        {preparado && (
          <div data-testid="partidas-atrasadas">
            <p className="texto-15 text-zinc-500">
              En estos juegos has seguido jugando después de guardar. Lo de los guardados rápidos no pasa a Windows: para seguir allí donde estás, abre el juego, guarda desde su propio menú y vuelve aquí.
            </p>
            <Lista titulo="Llegarán a un punto anterior" juegos={preparado.atrasadas.filter((a) => a.fecha)} detalle={(a) => `guardado ${cuando(a.fecha!)} y ${duracion(a.ms)} jugados después`} />
            <Lista titulo="No van: sin partida dentro del juego" juegos={preparado.atrasadas.filter((a) => !a.fecha)} detalle={(a) => `${duracion(a.ms)} jugados`} />
            <div data-pie className="pie-hoja -mx-4 mt-4 border-t border-zinc-300/70 bg-[#F2F2F7] px-4 pt-3 dark:border-zinc-700 dark:bg-zinc-950">
              <button
                className="boton-lleno w-full py-3"
                onClick={() => {
                  setVerPreparado(false)
                  void entregar(preparado)
                }}
              >
                Llevarlas así
              </button>
            </div>
          </div>
        )}
      </Hoja>

      <Hoja abierta={verAbierto} alCerrar={() => setVerAbierto(false)} titulo="Partidas de Windows">
        {abierto && (
          <div data-testid="partidas-windows">
            <p className="texto-15 text-zinc-500">
              {abierto.origen === 'iphone' ? 'Ojo: este fichero lo hizo un iPhone, no Windows. ' : ''}Guardadas {cuando(abierto.creado)}.
            </p>
            {!!choques.length && (
              <>
                <p className="cabecera-grupo mt-5">Has jugado en los dos sitios: elige</p>
                <div className="lista">
                  {choques.map((l, i) => (
                    <div key={l.juego.id}>
                      {i > 0 && <div className="separador" />}
                      <div className="fila flex-col items-stretch gap-2 py-3">
                        <span className="block truncate">{l.juego.nombre}</span>
                        <span className="block texto-13 text-zinc-500">
                          En Windows, {cuando(l.llega.fecha)}. En el iPhone, {l.fechaAqui ? cuando(l.fechaAqui) : 'sin fecha'}.
                        </span>
                        <Segmentado<Eleccion>
                          etiqueta={`Partida de ${l.juego.nombre}`}
                          valor={elecciones[l.juego.id] ?? 'luego'}
                          opciones={[
                            ['windows', 'Windows'],
                            ['iphone', 'iPhone'],
                            ['luego', 'Decidir luego'],
                          ]}
                          alCambiar={(v) => setElecciones((e) => ({ ...e, [l.juego.id]: v }))}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
            <Lista titulo="Se actualizan en el iPhone" juegos={entran} detalle={(l) => `jugado en Windows ${cuando(l.llega.fecha)}`} />
            <Lista titulo="El iPhone va por delante" juegos={de('queda')} detalle={() => 'no cambia'} />
            <Lista titulo="Ya eran iguales" juegos={de('igual')} detalle={() => 'no cambia'} />
            {!!abierto.sinJuego.length && <p className="pie-grupo">No están en la app: {abierto.sinJuego.join(', ')}.</p>}
            <div data-pie className="pie-hoja -mx-4 mt-4 border-t border-zinc-300/70 bg-[#F2F2F7] px-4 pt-3 dark:border-zinc-700 dark:bg-zinc-950">
              {!!elegidas.length && <p className="mb-2 texto-13 text-zinc-500">Antes se guarda una copia de todas las partidas. Los juegos que cambian se abrirán desde esa partida, no donde los dejaste en el iPhone.</p>}
              <button className="boton-lleno w-full py-3 disabled:opacity-40" disabled={!!ocupado} onClick={() => (elegidas.length || seQuedan.length ? void traer() : setVerAbierto(false))}>
                {ocupado ? `${ocupado}…` : elegidas.length ? `Actualizar ${plural(elegidas.length, 'partida', 'partidas')}` : 'Listo'}
              </button>
            </div>
          </div>
        )}
      </Hoja>
    </>
  )
}
