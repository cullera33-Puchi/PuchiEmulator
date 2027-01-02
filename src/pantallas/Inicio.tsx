/**
 * Pantalla de inicio: «Seguir jugando» en una fila deslizable y las consolas en dos columnas, de la
 * más jugada a la menos, con su dibujo o una foto del usuario y cuántos juegos tienen; las que no
 * tienen juegos, juntas al final (v0.26.0). Tocar una consola abre su biblioteca.
 */
import { BotonSincronizar } from '../componentes/Sincronizar'
import { EN_ORDENADOR } from '../lib/ordenador'
import { direccionesDeCaratulas, direccionesLeidas } from '../lib/urlsCaratulas'
import { BarChart3, ChevronRight, Dices, Ellipsis, Play, Plus, Search, Settings, ShieldCheck, X } from 'lucide-react'
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { useAnadirJuegos } from '../componentes/AnadirJuegos'
import { DibujoConsola } from '../componentes/Consolas'
import { BotonLargo } from '../componentes/BotonLargo'
import { useJuegosCambiados } from '../componentes/JuegosEnNube'
import { NubeJuego } from '../componentes/NubeJuego'
import { HojaQueJuego } from '../componentes/QueJuego'
import { useFavoritoConMando } from '../componentes/favoritoMando'
import { Hoja, useInterfaz } from '../componentes/Interfaz'
import { useOpcionesJuego } from '../componentes/OpcionesJuego'
import { altavoz } from '../emulador/audio'
import { leerAjustes, useAjustes } from '../lib/ajustes'
import { borrarCaratula, contarPartidas, guardarCaratula, hayEstado, leerCaratula, limpiarPapelera, listarJuegos, listarSesiones, type Juego, type Ranura } from '../lib/almacen'
import { duracion, type SesionJuego } from '../lib/estadisticas'
import { reducirImagen } from '../lib/caratulas'
import { limpiarDiscosQuitados, revisarRoms, ordenarConsolas, prepararBiblioteca, seguirJugando } from '../lib/biblioteca'
import { aplazarCopia, diasSinCopia, exportarCopia, guardarCopia, necesitaCopia } from '../lib/copias'
import { APP_VERSION } from '../lib/version'
import { buscarCaratulasPendientes } from '../lib/caratulasAuto'
import { cuando, plural } from '../lib/formato'
import { registrar } from '../lib/registro'
import { CONSOLAS_APP, SISTEMAS, type Consola, type NombreNucleo } from '../lib/sistemas'
import { prepararMotor } from '../emulador/conexion'
import { useVistaMando } from '../lib/vistaMando'
import { InicioMando } from './InicioMando'
import { BotonEnergia } from '../componentes/Ordenador'
import { InicioConsola } from './InicioConsola'

/** El ordenador tiene el suyo, pensado para una tele (v0.223.0) */
const InicioConMando = EN_ORDENADOR ? InicioConsola : InicioMando

interface Props {
  /** Falso mientras está debajo de otra pantalla (v0.26.1): al volver a ser la de arriba, se recarga */
  activa?: boolean
  alEstadisticas: () => void
  alAbrirConsola: (c: Consola) => void
  /** Los juegos de todas las consolas juntos (v0.191.0) */
  alAbrirTodas: () => void
  /** `cargar`: el estado guardado con el que abrir, en lugar de donde se dejó (v0.86.0) */
  alJugar: (juego: Juego, reanudar: boolean, cargar?: Ranura) => void
  alAjustes: () => void
}

/** Solo una vez por apertura de la app */
let nucleosPreparados = false

export const claveFotoConsola = (c: Consola) => `consola-${c}`

/** Los de «Seguir jugando»: cinco, o más en la vista de consola, donde la fila ocupa todo el ancho (v0.95.0) */
const RECIENTES = 5
const RECIENTES_MANDO = 14

/** La hora (v0.95.0): en horizontal, el iPhone no la enseña */
function Reloj() {
  const hora = () => new Date().toLocaleTimeString('es-ES', { hour: 'numeric', minute: '2-digit' })
  const [texto, setTexto] = useState(hora)
  useEffect(() => {
    const t = window.setInterval(() => setTexto(hora()), 5000)
    return () => window.clearInterval(t)
  }, [])
  return <span className="texto-15 font-semibold text-zinc-500 tabular-nums">{texto}</span>
}

export function Inicio({ activa = true, alEstadisticas, alAbrirConsola, alAbrirTodas, alJugar, alAjustes }: Props) {
  const { avisar } = useInterfaz()
  const [juegos, setJuegos] = useState<Juego[] | null>(null)
  const vistaMando = useVistaMando()
  const pantalla = useRef<HTMLDivElement>(null)
  // «Seguir jugando»: el último en grande y hasta cuatro más (v0.15.0)
  const [recientes, setRecientes] = useState<{ juego: Juego; caratula?: string; reanudar: boolean }[]>([])
  const ultimo = recientes[0] ?? null
  const [fotos, setFotos] = useState<Map<string, string>>(direccionesLeidas)
  const [opciones, setOpciones] = useState<Consola | null>(null)
  // «¿A qué juego ahora?» (v0.229.0)
  const [proponiendo, setProponiendo] = useState(false)
  const [sesiones, setSesiones] = useState<SesionJuego[]>([])
  const [partidas, setPartidas] = useState(0)
  const ajustes = useAjustes()
  const selectorFoto = useRef<HTMLInputElement>(null)

  // Si se cruzan dos recargas, solo vale la última (v0.30.0)
  const ultimaRecarga = useRef(0)
  const recargar = useCallback(async () => {
    const llamada = ++ultimaRecarga.current
    const [lista, ses, nPartidas] = await Promise.all([listarJuegos(), listarSesiones(), contarPartidas()])
    const ultimos = seguirJugando(lista, RECIENTES_MANDO)
    // Sin leer los estados (v0.51.8): solo hace falta saber si hay
    const autos = await Promise.all(ultimos.map((j) => hayEstado(j.id, 'auto')))
    // Los juegos, antes que sus imágenes (v0.220.0): al abrir la app, leerlas todas dejaba un momento las consolas como vacías
    const poner = (urls: Map<string, string>) => {
      if (llamada !== ultimaRecarga.current) return
      setSesiones(ses)
      setPartidas(nPartidas)
      setFotos(urls)
      setJuegos(lista)
      setRecientes(ultimos.map((j, i) => ({ juego: j, caratula: urls.get(j.id), reanudar: !!autos[i] })))
    }
    poner(direccionesLeidas())
    poner(await direccionesDeCaratulas())
  }, [])

  // Al desmontar, una recarga a medias ya no cuenta
  useEffect(() => {
    const ultima = ultimaRecarga
    return () => {
      ultima.current++
    }
  }, [])

  useEffect(() => {
    void recargar()
    // Discos de PlayStation de juegos quitados (v0.37.0): se borran al abrir la app
    void limpiarPapelera().catch((e) => registrar('aviso', 'No se pudo limpiar la papelera de estados', (e as Error)?.message))
    void limpiarDiscosQuitados().catch((e) => registrar('aviso', 'No se pudieron borrar los discos quitados', (e as Error)?.message))
    // Las que quedaron pendientes (por ejemplo, sin conexión al añadir)
    if (leerAjustes().caratulasAuto && navigator.onLine !== false) {
      void buscarCaratulasPendientes().then((r) => {
        if (r.puestas) void recargar()
      })
    }
  }, [recargar])

  // Se queda montada debajo de las pantallas apiladas: al volver, los recuentos y recientes se ponen al día
  const primeraVez = useRef(true)
  useEffect(() => {
    if (primeraVez.current) {
      primeraVez.current = false
      return
    }
    if (activa) void recargar()
  }, [activa, recargar])

  // Las ROMs que siguen en IndexedDB, a ficheros (v0.82.0): con la app quieta en el inicio
  useEffect(() => {
    if (!activa) return
    const sinJuego = () => !document.querySelector('.capa-juego')
    const t = window.setTimeout(() => void revisarRoms(sinJuego).catch((e) => registrar('aviso', 'No se pudieron pasar las ROMs a ficheros', (e as Error)?.message)), 4000)
    return () => window.clearTimeout(t)
  }, [activa])

  // Buscador de juegos de todas las consolas (v0.29.0)
  const [buscando, setBuscando] = useState(false)
  const [texto, setTexto] = useState('')
  const campoBusqueda = useRef<HTMLInputElement>(null)
  const textoDiferido = useDeferredValue(texto)
  const resultados = useMemo(() => {
    if (!buscando || !juegos || !textoDiferido.trim()) return []
    const { favoritos, resto } = prepararBiblioteca(juegos, { texto: textoDiferido, orden: 'reciente' })
    return [...favoritos, ...resto]
  }, [buscando, juegos, textoDiferido])

  const empezarBusqueda = () => {
    setBuscando(true)
    // En el mismo toque: así el iPhone saca el teclado
    campoBusqueda.current?.focus({ preventScroll: true })
  }

  const terminarBusqueda = () => {
    campoBusqueda.current?.blur()
    setBuscando(false)
    setTexto('')
  }

  const anadir = useAnadirJuegos(recargar)
  useJuegosCambiados(recargar)
  useFavoritoConMando(pantalla, recargar)
  // Mantener pulsada una carátula (v0.86.0): las mismas opciones que en la biblioteca
  const opcionesJuego = useOpcionesJuego({
    alJugar: (...que) => {
      // Desde la ficha de una propuesta (v0.236.0), la hoja de debajo se cierra también
      setProponiendo(false)
      alJugar(...que)
    },
    alCambiar: recargar,
  })

  const tiempoDe = (id: string) => sesiones.filter((x) => x.juegoId === id).reduce((a, x) => a + x.ms, 0)

  const orden = useMemo(() => ordenarConsolas(juegos ?? [], sesiones), [juegos, sesiones])

  // Al abrir la app (una vez), se deja compilado el núcleo del último juego y el de la consola que
  // más se juega (v0.28.0): abrirlos después cuesta menos. Con un respiro, para no frenar el arranque
  useEffect(() => {
    if (nucleosPreparados || !juegos?.length) return
    const nucleos = new Set<NombreNucleo>()
    if (ultimo) nucleos.add(SISTEMAS[ultimo.juego.sistema].nucleo)
    const masJugada = orden.conJuegos[0]
    if (masJugada) nucleos.add(SISTEMAS[CONSOLAS_APP[masJugada].sistemas[0]].nucleo)
    const t = window.setTimeout(() => {
      nucleosPreparados = true
      for (const n of nucleos) {
        const t0 = performance.now()
        // En el hilo del motor, que es donde se va a usar (v0.31.0)
        prepararMotor(n, leerAjustes().emulacionEnHilo !== false).then(
          (donde) => registrar('info', 'Núcleo preparado', { nucleo: n, donde, ms: Math.round(performance.now() - t0) }),
          (e) => registrar('aviso', 'No se pudo preparar el núcleo', { nucleo: n, error: (e as Error)?.message }),
        )
      }
    }, 1200)
    return () => window.clearTimeout(t)
  }, [juegos, ultimo, orden])

  const cuantos = (c: Consola) => juegos?.filter((j) => CONSOLAS_APP[c].sistemas.includes(j.sistema)).length ?? 0

  const ponerFoto = async (f: File | undefined) => {
    if (selectorFoto.current) selectorFoto.current.value = ''
    const s = opciones
    if (!f || !s) return
    setOpciones(null)
    try {
      const anterior = await leerCaratula(claveFotoConsola(s))
      await guardarCaratula({ id: claveFotoConsola(s), datos: await reducirImagen(f, 600), origen: 'propia', fecha: Date.now() })
      registrar('info', 'Foto de consola puesta', { sistema: s })
      await recargar()
      avisar('Foto puesta', { fn: () => void (anterior ? guardarCaratula(anterior) : borrarCaratula(claveFotoConsola(s))).then(recargar) })
    } catch {
      avisar('No se ha podido abrir la imagen')
    }
  }

  const quitarFoto = async (s: Consola) => {
    setOpciones(null)
    const anterior = await leerCaratula(claveFotoConsola(s))
    await borrarCaratula(claveFotoConsola(s))
    await recargar()
    if (anterior) avisar('Vuelve el dibujo', { fn: () => void guardarCaratula(anterior).then(recargar) })
  }

  return (
    <div ref={pantalla} className={`pantalla-ancha mx-auto min-h-dvh max-w-lg px-4 ${vistaMando ? 'vista-mando' : ''}`} style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 24px)' }}>
      <div className="cabecera-fija sticky top-0 z-10 -mx-4 mb-3 flex items-center justify-between bg-[#F2F2F7]/85 px-4 backdrop-blur-xl dark:bg-black/85">
        <h1 className="texto-22 font-bold">Consolas</h1>
        <div className="-mr-2 flex items-center">
          {vistaMando && <Reloj />}
          <BotonSincronizar />
          {/* En vertical va junto a «Seguir jugando», con su nombre */}
          {vistaMando && !!juegos?.length && (
            <button className="boton-icono" aria-label="¿A qué juego ahora?" onClick={() => setProponiendo(true)}>
              <Dices size={22} />
            </button>
          )}
          <button className="boton-icono" aria-label="Estadísticas" onClick={alEstadisticas}>
            <BarChart3 size={22} />
          </button>
          {!!juegos?.length && (
            <button className="boton-icono" aria-label="Buscar juegos" onClick={empezarBusqueda}>
              <Search size={22} />
            </button>
          )}
          <button className="boton-icono" aria-label="Añadir juegos" onClick={anadir.abrir}>
            <Plus size={24} />
          </button>
          <button className="boton-icono" aria-label="Ajustes" onClick={alAjustes}>
            <Settings size={22} />
          </button>
          {EN_ORDENADOR && <BotonEnergia />}
        </div>
      </div>
      {anadir.elementos}

      {/* Buscador (v0.29.0): el campo está siempre en la página, plegado, para poder enfocarlo en
          el mismo toque del icono (si no, el iPhone no saca el teclado) */}
      {!!juegos?.length && (
        <div className={`flex items-center gap-2 overflow-hidden transition-[height,margin] duration-200 ${buscando ? 'mb-4 h-9 letra-grande:h-11' : 'h-0'}`} aria-hidden={!buscando}>
          <label className="flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-[10px] bg-zinc-200/80 px-2 text-zinc-500 dark:bg-zinc-800">
            <Search size={17} className="shrink-0" />
            <input
              ref={campoBusqueda}
              type="search"
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              placeholder="Buscar en todas las consolas"
              aria-label="Buscar en todas las consolas"
              enterKeyHint="search"
              tabIndex={buscando ? 0 : -1}
              className="h-full min-w-0 flex-1 bg-transparent texto-17 text-black outline-none placeholder:text-zinc-500 dark:text-white [&::-webkit-search-cancel-button]:hidden"
            />
            {texto && (
              <button className="grid size-6 shrink-0 place-items-center rounded-full bg-zinc-400 text-white dark:bg-zinc-600" aria-label="Borrar la búsqueda" onClick={() => setTexto('')}>
                <X size={14} strokeWidth={3} />
              </button>
            )}
          </label>
          <button className="boton-texto shrink-0" tabIndex={buscando ? 0 : -1} data-volver onClick={terminarBusqueda}>
            Cancelar
          </button>
        </div>
      )}

      {buscando && (
        <div data-testid="resultados">
          {!texto.trim() ? (
            <p className="pie-grupo mt-2 text-center">Escribe el nombre de un juego de cualquier consola.</p>
          ) : resultados.length === 0 ? (
            <p className="pie-grupo mt-2 text-center">No hay ningún juego que se llame así.</p>
          ) : (
            <>
              <p className="cabecera-grupo">{plural(resultados.length, 'juego', 'juegos')}</p>
              <div className="lista">
                {resultados.map((j, i) => (
                  <div key={j.id}>
                    {i > 0 && <div className="separador ml-[68px]" />}
                    <BotonLargo
                      alMantener={() => void opcionesJuego.abrir(j)}
                      data-juego={j.id}
                      data-ayuda="Jugar"
                      className="fila gap-3 py-2 active:opacity-70"
                      aria-label={`${j.nombre}, ${SISTEMAS[j.sistema].nombre}: jugar`}
                      onClick={() => {
                        void altavoz.activar(leerAjustes().sonarEnSilencio)
                        void hayEstado(j.id, 'auto').then((hay) => alJugar(j, hay))
                      }}
                    >
                      <span className="size-11 shrink-0 overflow-hidden rounded-lg" style={{ background: SISTEMAS[j.sistema].color }}>
                        {fotos.get(j.id) && <img decoding="sync" src={fotos.get(j.id)} alt="" className="h-full w-full object-cover" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{j.nombre}</span>
                        <span className="block truncate texto-13 text-zinc-500">
                          {SISTEMAS[j.sistema].nombre}
                          {j.ultimaVez ? `, ${cuando(j.ultimaVez)}` : ''}
                        </span>
                      </span>
                      <Play size={18} className="shrink-0 text-acento dark:text-acento-oscuro" fill="currentColor" />
                    </BotonLargo>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {!buscando && (
        <>

      {!EN_ORDENADOR && necesitaCopia(partidas > 0, ajustes.ultimaCopia, ajustes.copiaAplazada) && (
        <AvisoCopia
          dias={diasSinCopia(ajustes.ultimaCopia)}
          partidas={partidas}
          alGuardar={async () => {
            try {
              const r = await exportarCopia(false, APP_VERSION)
              const copia = r.copia
              // Si el iPhone no deja abrir la hoja, se guarda con otro toque (v0.60.0)
              if (r.resultado === 'sin-permiso' && copia)
                avisar(`Copia preparada: ${plural(r.partidas, 'partida', 'partidas')}`, { texto: 'Guardar', fn: () => void guardarCopia(copia) })
              else if (r.resultado !== 'cancelado' && r.resultado !== 'vacia') avisar(`Copia lista: ${plural(r.partidas, 'partida', 'partidas')}`)
            } catch (e) {
              registrar('error', 'No se pudo exportar la copia', (e as Error).message)
              avisar('No se ha podido crear la copia')
            }
          }}
        />
      )}

      {vistaMando && juegos && (
        <InicioConMando
          recientes={recientes}
          consolas={orden}
          foto={(c) => fotos.get(claveFotoConsola(c))}
          cuantos={cuantos}
          tiempoDe={tiempoDe}
          alJugar={(r) => {
            void altavoz.activar(leerAjustes().sonarEnSilencio)
            alJugar(r.juego, r.reanudar)
          }}
          alOpciones={(j) => void opcionesJuego.abrir(j)}
          alAbrirConsola={alAbrirConsola}
          alAbrirTodas={alAbrirTodas}
          alOpcionesConsola={setOpciones}
        />
      )}

      {!vistaMando && !ultimo && !!juegos?.length && (
        <div className="lista mb-5">
          <button className="fila text-acento dark:text-acento-oscuro" onClick={() => setProponiendo(true)}>
            ¿A qué juego ahora?
          </button>
        </div>
      )}
      {!vistaMando && ultimo && (
        <>
          <div className="flex items-baseline justify-between gap-3">
            <p className="cabecera-grupo shrink-0">Seguir jugando</p>
            <button className="boton-texto min-w-0 truncate py-1 texto-15" onClick={() => setProponiendo(true)}>
              ¿A qué juego ahora?
            </button>
          </div>
          {/* Fila deslizable (v0.26.0): el último juego más grande, con su botón de jugar */}
          <div className="sin-barra -mx-4 -mt-1.5 mb-5 flex items-start snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pt-1.5 pb-1.5" data-testid="seguir-jugando" data-foco-inicial>
            <BotonLargo
              alMantener={() => void opcionesJuego.abrir(ultimo.juego)}
              data-juego={ultimo.juego.id}
              data-ayuda={ultimo.juego.enNube && !EN_ORDENADOR ? 'Descargar' : 'Jugar'}
              className="w-[150px] shrink-0 snap-start text-left active:opacity-70"
              aria-label={`Seguir jugando a ${ultimo.juego.nombre}${ultimo.juego.enNube && !EN_ORDENADOR ? ', en iCloud' : ''}`}
              onClick={() => {
                void altavoz.activar(leerAjustes().sonarEnSilencio)
                alJugar(ultimo.juego, ultimo.reanudar)
              }}
            >
              <span className="relative block size-[150px] overflow-hidden rounded-2xl shadow-sm" style={{ background: SISTEMAS[ultimo.juego.sistema].color }}>
                <NubeJuego juego={ultimo.juego} />
                {ultimo.caratula ? (
                  <img decoding="sync" src={ultimo.caratula} alt="" className="h-full w-full object-cover" />
                ) : (
                  <span className="flex h-full items-end p-2.5 pr-12 texto-14 leading-tight font-semibold text-white">{ultimo.juego.nombre}</span>
                )}
                <span className="absolute right-2 bottom-2 grid size-9 place-items-center rounded-full bg-acento text-white shadow-md dark:bg-acento-oscuro">
                  <Play size={17} fill="currentColor" />
                </span>
              </span>
              <span className="mt-1.5 block truncate texto-14 font-semibold">{ultimo.juego.nombre}</span>
              <span className="block truncate texto-12 text-zinc-500">{SISTEMAS[ultimo.juego.sistema].nombre}</span>
              <span className="block truncate texto-12 text-zinc-500">
                {cuando(ultimo.juego.ultimaVez ?? 0)}
                {tiempoDe(ultimo.juego.id) > 0 && `, ${duracion(tiempoDe(ultimo.juego.id))}`}
              </span>
            </BotonLargo>
            {recientes.length > 1 && (
              <div className="flex shrink-0 gap-3" data-testid="otros-recientes">
                {recientes.slice(1, RECIENTES).map((r) => (
                  <BotonLargo
                    key={r.juego.id}
                    alMantener={() => void opcionesJuego.abrir(r.juego)}
                    data-juego={r.juego.id}
                    data-ayuda={r.juego.enNube && !EN_ORDENADOR ? 'Descargar' : 'Jugar'}
                    className="w-24 shrink-0 snap-start text-left active:opacity-70"
                    aria-label={`${r.juego.nombre}, ${SISTEMAS[r.juego.sistema].nombre}: seguir${r.juego.enNube && !EN_ORDENADOR ? ', en iCloud' : ''}`}
                    onClick={() => {
                      void altavoz.activar(leerAjustes().sonarEnSilencio)
                      alJugar(r.juego, r.reanudar)
                    }}
                  >
                    <span className="relative block size-24 overflow-hidden rounded-xl shadow-sm" style={{ background: SISTEMAS[r.juego.sistema].color }}>
                      <NubeJuego juego={r.juego} />
                      {r.caratula ? (
                        <img decoding="sync" src={r.caratula} alt="" className="h-full w-full object-cover" />
                      ) : (
                        <span className="flex h-full items-end p-1.5 texto-11 leading-tight font-semibold text-white">{r.juego.nombre}</span>
                      )}
                    </span>
                    <span className="mt-1.5 block truncate texto-12 text-zinc-600 dark:text-zinc-400">{r.juego.nombre}</span>
                    <span className="block truncate texto-12 text-zinc-500">{cuando(r.juego.ultimaVez ?? 0)}</span>
                  </BotonLargo>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {/* Consolas en dos columnas (v0.26.0): las que tienen juegos, de la más jugada a la menos, y
          las vacías juntas al final. Sin ningún juego, todas como tarjeta. */}
      {!vistaMando && (
        <>
      {juegos && <p className="cabecera-grupo">{orden.conJuegos.length ? 'Tus consolas' : 'Consolas'}</p>}
      <div className="grid grid-cols-2 gap-3 landscape:grid-cols-4" data-testid="consolas" data-foco-inicial>
        {(!juegos ? [] : orden.conJuegos.length ? orden.conJuegos : orden.sinJuegos).map((s) => {
          const info = CONSOLAS_APP[s]
          const n = cuantos(s)
          const foto = fotos.get(claveFotoConsola(s))
          return (
            <div key={s} className="relative">
              <BotonLargo
                alMantener={() => setOpciones(s)}
                data-ayuda="Abrir"
                className="relative flex h-full min-h-[142px] w-full flex-col overflow-hidden rounded-2xl bg-white p-3 text-left shadow-sm transition-transform active:scale-[0.97] dark:bg-zinc-900"
                aria-label={`${info.nombre}, ${n ? plural(n, 'juego', 'juegos') : 'sin juegos'}`}
                onClick={() => alAbrirConsola(s)}
              >
                <span className="absolute inset-0 opacity-15" style={{ background: `linear-gradient(160deg, transparent 40%, ${info.color})` }} />
                <span className="relative z-[1] flex h-[78px] items-center justify-center px-5 [&_svg]:max-w-full">
                  {foto ? <img decoding="sync" src={foto} alt="" className="h-full w-full rounded-xl object-cover" /> : <DibujoConsola consola={s} />}
                </span>
                <span className="relative z-[1] mt-2 block texto-15 leading-tight font-semibold">{info.titulo}</span>
                <span className="relative z-[1] block texto-13 text-zinc-500">{n ? plural(n, 'juego', 'juegos') : 'Sin juegos'}</span>
              </BotonLargo>
              <button className="absolute top-1.5 right-1.5 z-[2] grid size-8 place-items-center rounded-full text-zinc-500 active:opacity-50 dark:text-zinc-400" data-opciones aria-label={`Opciones de ${info.nombre}`} onClick={() => setOpciones(s)}>
                <Ellipsis size={18} />
              </button>
            </div>
          )
        })}
        {orden.conJuegos.length > 0 && orden.sinJuegos.length > 0 && (
          <div className={`lista flex flex-col justify-center py-1 ${orden.conJuegos.length % 2 === 0 ? 'col-span-2' : ''} landscape:col-span-2`} data-testid="sin-juegos">
            <p className="px-3 pt-2 pb-1 texto-13 text-zinc-500">Sin juegos</p>
            {orden.sinJuegos.map((s) => (
              <button key={s} className="flex items-center gap-1 px-3 py-1.5 text-left texto-15 leading-tight active:opacity-50" aria-label={`${CONSOLAS_APP[s].nombre}, sin juegos`} onClick={() => alAbrirConsola(s)}>
                {/* Icono pequeño de la consola (v0.81.3) */}
                <span className="mr-2 flex h-7 w-10 shrink-0 items-center justify-center [&_svg]:max-w-full" aria-hidden>
                  <DibujoConsola consola={s} />
                </span>
                <span className="min-w-0 flex-1">{CONSOLAS_APP[s].titulo}</span>
                <ChevronRight size={16} className="shrink-0 text-zinc-400" />
              </button>
            ))}
          </div>
        )}
      </div>
      {orden.conJuegos.length > 1 && (
        <div className="lista mt-3">
          <button className="fila" aria-label="Todos los juegos" onClick={alAbrirTodas}>
            <span className="flex-1">Todos los juegos</span>
            <span className="text-zinc-500">{juegos?.length}</span>
            <ChevronRight size={18} className="text-zinc-400" />
          </button>
        </div>
      )}
        </>
      )}
      {juegos && juegos.length === 0 && <p className="pie-grupo mt-3 text-center">Añade tus juegos con «+». Cada uno va solo a su consola.</p>}
        </>
      )}

      <HojaQueJuego abierta={proponiendo} juegos={juegos} alCerrar={() => setProponiendo(false)} alJugar={alJugar} alVerFicha={(j) => void opcionesJuego.abrir(j)} />
      {opcionesJuego.elementos}
      <Hoja abierta={!!opciones} alCerrar={() => setOpciones(null)} titulo={opciones ? CONSOLAS_APP[opciones].nombre : undefined}>
        {opciones && (
          <>
            <div className="lista">
              {!EN_ORDENADOR && (
                <button className="fila text-acento dark:text-acento-oscuro" onClick={() => selectorFoto.current?.click()}>
                  {fotos.has(claveFotoConsola(opciones)) ? 'Cambiar la foto' : 'Poner una foto'}
                </button>
              )}
              {fotos.has(claveFotoConsola(opciones)) && (
                <>
                  {!EN_ORDENADOR && <div className="separador" />}
                  <button className="fila text-red-600 dark:text-red-500" onClick={() => void quitarFoto(opciones)}>
                    Volver al dibujo
                  </button>
                </>
              )}
            </div>
            <p className="pie-grupo">Por ejemplo, una foto de tu consola. Se guarda solo en este iPhone.</p>
          </>
        )}
      </Hoja>
      <input ref={selectorFoto} type="file" accept="image/*" className="hidden" data-testid="selector-foto-consola" onChange={(e) => void ponerFoto(e.target.files?.[0])} />
    </div>
  )
}

/**
 * Recordatorio de la copia de partidas (v0.14.0): si se borran los datos de la app o se cambia de
 * iPhone, lo único que queda es la copia guardada en Archivos.
 */
function AvisoCopia({ dias, partidas, alGuardar }: { dias: number | null; partidas: number; alGuardar: () => Promise<void> }) {
  return (
    <div className="lista mb-6 p-4" data-testid="aviso-copia">
      <div className="flex gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-acento/15 text-acento dark:bg-acento-oscuro/20 dark:text-acento-oscuro">
          <ShieldCheck size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="texto-15 font-semibold">Guarda una copia de tus partidas</p>
          <p className="mt-0.5 texto-13 text-zinc-500">
            {dias === null ? 'Aún no has guardado ninguna fuera del iPhone.' : `La última es de hace ${plural(dias, 'día', 'días')}.`} Si se borran los datos de la app o
            cambias de iPhone, la copia en Archivos es lo que te queda ({plural(partidas, 'partida', 'partidas')}).
          </p>
        </div>
      </div>
      <div className="mt-3 flex justify-end gap-2">
        <button className="boton-texto px-3 py-1.5" onClick={() => aplazarCopia()}>
          Más tarde
        </button>
        <button className="boton-lleno px-4 py-1.5" onClick={() => void alGuardar()}>
          Guardar copia
        </button>
      </div>
    </div>
  )
}
