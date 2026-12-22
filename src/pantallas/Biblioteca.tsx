/**
 * Biblioteca de una consola: sus juegos en cuadrícula con las carátulas, con búsqueda, orden
 * (recientes, nombre o más jugados) y los favoritos primero (v0.14.0).
 * Es una pantalla apilada sobre el inicio («‹ Consolas» o deslizar desde el borde para volver).
 * Tocar un juego lo abre donde se dejó (si hay estado «auto»); mantenerlo pulsado o tocar «…» abre
 * sus opciones (`useOpcionesJuego`, las mismas que en el inicio desde la v0.86.0).
 */
import { Check, ChevronLeft, Ellipsis, Gamepad2, Plus, Search, Star, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useAnadirJuegos } from '../componentes/AnadirJuegos'
import { usePulsacionLarga, useVolverDeslizando } from '../componentes/gestos'
import { Segmentado, useInterfaz } from '../componentes/Interfaz'
import { useOpcionesJuego } from '../componentes/OpcionesJuego'
import { altavoz } from '../emulador/audio'
import { cambiarAjustes, leerAjustes, useAjustes } from '../lib/ajustes'
import { hayEstado, listarCaratulas, listarJuegos, listarSesiones, type EstadoJuego, type Juego, type Ranura } from '../lib/almacen'
import { buscarDiscosSueltos, ESTADOS, estadoDe, juegosJugados, juntarDiscosSueltos, NOMBRE_ESTADO, prepararBiblioteca, resumenEstados, type DiscosSueltos, type OrdenBiblioteca } from '../lib/biblioteca'
import { duracion, porJuego } from '../lib/estadisticas'
import { cuandoCorto } from '../lib/formato'
import { registrar } from '../lib/registro'
import { CONSOLAS_APP, SISTEMAS, type Consola } from '../lib/sistemas'

interface Props {
  consola: Consola
  /** `cargar`: el estado guardado con el que abrir, en lugar de donde se dejó (v0.86.0) */
  alJugar: (juego: Juego, reanudar: boolean, cargar?: Ranura) => void
  alVolver: () => void
}

interface Tiempo {
  ms: number
  sesiones: number
}

function Ficha({ juego, caratula, tiempo, alJugar, alOpciones }: { juego: Juego; caratula?: string; tiempo?: Tiempo; alJugar: () => void; alOpciones: () => void }) {
  const s = SISTEMAS[juego.sistema]
  const larga = usePulsacionLarga(alOpciones)
  const { fueLarga, ...gestos } = larga
  return (
    <div className="min-w-0">
      <button
        {...gestos}
        className="block w-full touch-manipulation text-left transition-transform active:scale-[0.97]"
        aria-label={`${juego.nombre}, ${s.nombre}`}
        onClick={() => {
          if (!fueLarga()) alJugar()
        }}
      >
        <span className="relative block aspect-square overflow-hidden rounded-xl bg-white shadow-sm dark:bg-zinc-900">
          {estadoDe(juego) === 'terminado' && (
            <span className="absolute bottom-1.5 left-1.5 z-[1] flex h-5 items-center gap-0.5 rounded-full bg-black/60 pr-1.5 pl-1 texto-10 font-semibold text-white" aria-label="Terminado">
              <Check size={12} strokeWidth={3} className="text-green-400" /> Terminado
            </span>
          )}
          {juego.favorito && (
            <span className="absolute top-1.5 right-1.5 z-[1] grid size-6 place-items-center rounded-full bg-black/55 text-amber-300" aria-label="Favorito">
              <Star size={14} fill="currentColor" />
            </span>
          )}
          {caratula ? (
            <img decoding="sync" src={caratula} alt="" className="h-full w-full object-contain" draggable={false} />
          ) : (
            <span className="flex h-full w-full flex-col justify-between p-2.5 text-white" style={{ background: `linear-gradient(160deg, ${s.color}, #1c1c1e)` }}>
              <span className="texto-11 font-bold opacity-80">{s.corto}</span>
              <span className="line-clamp-3 texto-13 leading-tight font-semibold">{juego.nombre}</span>
            </span>
          )}
        </span>
      </button>
      <div className="mt-1.5 flex items-start gap-0.5">
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 texto-13 leading-tight">{juego.nombre}</p>
          <p className="truncate texto-11 text-zinc-500">{tiempo?.ms ? `${duracion(tiempo.ms)}${juego.ultimaVez ? `, ${cuandoCorto(juego.ultimaVez)}` : ''}` : juego.ultimaVez ? `Jugado ${cuandoCorto(juego.ultimaVez)}` : 'Sin jugar'}</p>
        </div>
        <button className="-mt-2 -mr-2 grid size-10 shrink-0 place-items-center text-zinc-500 active:opacity-50" data-opciones aria-label={`Opciones de ${juego.nombre}`} onClick={alOpciones}>
          <Ellipsis size={18} />
        </button>
      </div>
    </div>
  )
}

export function Biblioteca({ consola, alJugar, alVolver }: Props) {
  const { avisar, confirmar } = useInterfaz()
  const [juegos, setJuegos] = useState<Juego[] | null>(null)
  // Discos de un juego de PlayStation que están como juegos aparte (v0.50.0)
  const [sueltos, setSueltos] = useState<DiscosSueltos[]>([])
  const [juntando, setJuntando] = useState<string | null>(null)
  const [conEstado, setConEstado] = useState<Set<string>>(new Set())
  const [caratulas, setCaratulas] = useState<Map<string, string>>(new Map())
  const [tiempos, setTiempos] = useState<Map<string, Tiempo>>(new Map())
  const [busqueda, setBusqueda] = useState('')
  const [filtro, setFiltro] = useState<EstadoJuego | 'todos'>('todos')
  const orden = useAjustes().ordenBiblioteca
  const pantalla = useRef<HTMLDivElement>(null)
  const info = CONSOLAS_APP[consola]
  useVolverDeslizando(pantalla, alVolver)

  const recargar = useCallback(async () => {
    const lista = (await listarJuegos()).filter((j) => info.sistemas.includes(j.sistema))
    // Sin leer los estados (v0.51.8): cada uno de N64 ocupa 16 MB y se leían todos en cada recarga
    const [estados, imagenes, sesiones] = await Promise.all([Promise.all(lista.map((j) => hayEstado(j.id, 'auto'))), listarCaratulas(), listarSesiones()])
    setTiempos(new Map(porJuego(sesiones).map((f) => [f.juegoId, { ms: f.ms, sesiones: f.sesiones }])))
    setConEstado(new Set(lista.filter((_, i) => estados[i]).map((j) => j.id)))
    setCaratulas((antes) => {
      antes.forEach((u) => URL.revokeObjectURL(u))
      return new Map(imagenes.map((c) => [c.id, URL.createObjectURL(new Blob([c.datos], { type: 'image/jpeg' }))]))
    })
    setJuegos(lista)
    if (info.sistemas.includes('psx')) setSueltos(buscarDiscosSueltos(lista, await juegosJugados(lista)))
  }, [info])

  const juntarSueltos = async () => {
    const resumen = sueltos.map((g) => `${g.nombre}: ${g.sueltos.length === 1 ? 'un disco' : `${g.sueltos.length} discos`}`).join('; ')
    const jugados = sueltos.flatMap((g) => g.jugados)
    const ok = await confirmar({
      titulo: '¿Juntar los discos?',
      mensaje: `${resumen}. Cada juego queda con todos sus discos y se cambian desde el menú del juego. Se copian dentro del iPhone: puede tardar unos minutos.${jugados.length ? ` ${jugados.length === 1 ? 'Un disco que ya has jugado se queda aparte' : `${jugados.length} discos que ya has jugado se quedan aparte`}, para no perder su partida.` : ''}`,
      aceptar: 'Juntar',
    })
    if (!ok) return
    let juntados = 0
    try {
      for (const [i, g] of sueltos.entries()) {
        const cual = sueltos.length > 1 ? `${i + 1} de ${sueltos.length}: ` : ''
        setJuntando(`${cual}juntando los discos…`)
        juntados += await juntarDiscosSueltos(g, (f) => setJuntando(`${cual}juntando los discos, ${Math.floor(f * 100)} %`))
      }
      avisar(juntados === 1 ? 'Disco juntado con su juego' : `${juntados} discos juntados con su juego`)
    } catch (e) {
      const mensaje = (e as Error)?.message ?? ''
      registrar('error', 'No se pudieron juntar los discos', mensaje)
      avisar(/no cabe/i.test(mensaje) ? 'No queda espacio en el iPhone para juntar los discos' : 'No se han podido juntar todos los discos')
    } finally {
      setJuntando(null)
      await recargar()
    }
  }

  useEffect(() => {
    void recargar()
  }, [recargar])

  const anadir = useAnadirJuegos(recargar, consola)

  const jugar = (j: Juego, reanudar: boolean) => {
    // El sonido de Safari se desbloquea en este mismo toque
    void altavoz.activar(leerAjustes().sonarEnSilencio)
    alJugar(j, reanudar)
  }

  // Las opciones de un juego, las mismas que en el inicio (v0.86.0)
  const opciones = useOpcionesJuego({ alJugar, alCambiar: recargar })

  const recuento = juegos ? resumenEstados(juegos) : null
  const vista = juegos ? prepararBiblioteca(juegos, { texto: busqueda, orden, estado: filtro, tiempos: new Map([...tiempos].map(([id, t]) => [id, t.ms])) }) : null
  const ficha = (j: Juego) => (
    <Ficha key={j.id} juego={j} caratula={caratulas.get(j.id)} tiempo={tiempos.get(j.id)} alJugar={() => jugar(j, conEstado.has(j.id))} alOpciones={() => void opciones.abrir(j)} />
  )

  return (
    <div ref={pantalla} className="min-h-dvh bg-[#F2F2F7] dark:bg-black">
    <div className="pantalla-ancha mx-auto min-h-dvh max-w-lg px-4" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 24px)' }}>
      <div className="cabecera-fija sticky top-0 z-10 -mx-4 mb-3 grid grid-cols-[1fr_auto_1fr] items-center gap-x-2 bg-[#F2F2F7]/85 px-2 backdrop-blur-xl dark:bg-black/85">
        <button className="boton-texto flex items-center justify-self-start" data-volver onClick={alVolver}>
          <ChevronLeft size={26} /> Consolas
        </button>
        <h1 className="truncate texto-17 font-semibold">{info.titulo}</h1>
        <button className="boton-icono justify-self-end" aria-label="Añadir juegos" onClick={anadir.abrir}>
          <Plus size={24} />
        </button>
      </div>
      {anadir.elementos}

      {juegos && juegos.length === 0 && (
        <div className="mt-16 flex flex-col items-center px-6 text-center">
          <Gamepad2 size={56} strokeWidth={1.25} className="text-zinc-400" />
          <p className="mt-4 texto-20 font-semibold">Aún no hay juegos de {info.nombre}</p>
          <p className="mt-2 texto-15 text-zinc-500">Elige tus juegos en Archivos ({info.extensiones} o .zip). La app guarda una copia y el fichero original se queda donde está.</p>
          <button className="boton-lleno mt-6" onClick={anadir.abrir}>
            <Plus size={20} /> Añadir juegos
          </button>
        </div>
      )}

      {sueltos.length > 0 && (
        <div className="lista mb-4" data-testid="discos-sueltos">
          <div className="fila flex-col items-stretch gap-2 py-3">
            <span>
              {sueltos.length === 1 ? `Los discos de «${sueltos[0].nombre}» están por separado` : `Los discos de ${sueltos.length} juegos están por separado`}
            </span>
            <span className="texto-13 text-zinc-500">{sueltos.map((g) => g.nombre).join(', ')}</span>
            <button className="boton-lleno" onClick={() => void juntarSueltos()}>
              Juntar los discos
            </button>
          </div>
        </div>
      )}
      {juntando &&
        createPortal(
          <div className="velo fixed inset-0 z-50 grid place-items-center bg-black/40" role="alertdialog" aria-label="Juntando los discos">
            <p className="rounded-2xl bg-white px-6 py-4 texto-15 dark:bg-zinc-800">{juntando}</p>
          </div>,
          document.body,
        )}

      {juegos && juegos.length > 0 && vista && (
        <>
          <div className="mb-4 space-y-2">
            <label className="flex min-h-9 items-center gap-1.5 rounded-[10px] bg-zinc-200/80 px-2 text-zinc-500 dark:bg-zinc-800">
              <Search size={17} className="shrink-0" />
              <input
                type="search"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Buscar"
                aria-label="Buscar juegos"
                enterKeyHint="search"
                className="h-full min-w-0 flex-1 bg-transparent texto-17 text-black outline-none placeholder:text-zinc-500 dark:text-white [&::-webkit-search-cancel-button]:hidden"
              />
              {busqueda && (
                <button className="grid size-6 place-items-center rounded-full bg-zinc-400 text-white dark:bg-zinc-600" aria-label="Borrar la búsqueda" onClick={() => setBusqueda('')}>
                  <X size={14} strokeWidth={3} />
                </button>
              )}
            </label>
            {juegos.length > 1 && (
              <Segmentado
                etiqueta="Ordenar los juegos"
                valor={orden}
                opciones={[
                  ['reciente', 'Recientes'],
                  ['nombre', 'Nombre'],
                  ['tiempo', 'Más jugados'],
                ]}
                alCambiar={(v: OrdenBiblioteca) => cambiarAjustes({ ordenBiblioteca: v })}
              />
            )}
            {recuento && juegos.length > 1 && (
              <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]" role="radiogroup" aria-label="Ver los juegos">
                {(['todos', ...ESTADOS] as const)
                  .filter((e) => e === 'todos' || recuento[e] > 0 || filtro === e)
                  .map((e) => (
                    <button
                      key={e}
                      role="radio"
                      aria-checked={filtro === e}
                      onClick={() => setFiltro(e)}
                      className={`min-h-8 shrink-0 rounded-full px-3.5 texto-14 font-medium ${filtro === e ? 'bg-acento text-white dark:bg-acento-oscuro' : 'bg-white text-zinc-700 dark:bg-zinc-900 dark:text-zinc-300'}`}
                    >
                      {e === 'todos' ? `Todos ${juegos.length}` : `${NOMBRE_ESTADO[e]} ${recuento[e]}`}
                    </button>
                  ))}
              </div>
            )}
          </div>

          <div data-testid="biblioteca" data-foco-inicial>
            {vista.favoritos.length > 0 && (
              <>
                <p className="cabecera-grupo">Favoritos</p>
                <div className="mb-5 grid grid-cols-3 gap-x-3 gap-y-4 landscape:grid-cols-5 letra-grande:grid-cols-2 letra-grande:landscape:grid-cols-4">{vista.favoritos.map(ficha)}</div>
                {vista.resto.length > 0 && <p className="cabecera-grupo">Todos los juegos</p>}
              </>
            )}
            <div className="grid grid-cols-3 gap-x-3 gap-y-4 landscape:grid-cols-5 letra-grande:grid-cols-2 letra-grande:landscape:grid-cols-4">{vista.resto.map(ficha)}</div>
          </div>
          {!vista.favoritos.length && !vista.resto.length && (
            <p className="mt-10 text-center texto-15 text-zinc-500">
              {busqueda ? `Ningún juego coincide con «${busqueda}»` : `No hay juegos en «${filtro === 'todos' ? 'Todos' : NOMBRE_ESTADO[filtro]}»`}
            </p>
          )}
          {!busqueda && <p className="pie-grupo mt-4 text-center">Toca un juego para seguir donde lo dejaste. Mantén pulsado para ver sus opciones.</p>}
        </>
      )}

      {opciones.elementos}
    </div>
    </div>
  )
}
