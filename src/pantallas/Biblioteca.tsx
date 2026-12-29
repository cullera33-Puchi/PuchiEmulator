/**
 * Biblioteca de una consola: sus juegos en cuadrícula con las carátulas, con búsqueda, orden
 * (recientes, nombre o más jugados) y los favoritos primero (v0.14.0).
 * Es una pantalla apilada sobre el inicio («‹ Consolas» o deslizar desde el borde para volver).
 * Tocar un juego lo abre donde se dejó (si hay estado «auto»); mantenerlo pulsado o tocar «…» abre
 * sus opciones (`useOpcionesJuego`, las mismas que en el inicio desde la v0.86.0).
 */
import { Check, ChevronLeft, ChevronRight, Ellipsis, Gamepad2, Images, Plus, Search, Star, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useAnadirJuegos } from '../componentes/AnadirJuegos'
import { useFavoritoConMando } from '../componentes/favoritoMando'
import { usePulsacionLarga, useVolverDeslizando } from '../componentes/gestos'
import { Hoja, Segmentado, useInterfaz } from '../componentes/Interfaz'
import { useJuegosCambiados } from '../componentes/JuegosEnNube'
import { LeyendaNube, NubeJuego } from '../componentes/NubeJuego'
import { useOpcionesJuego } from '../componentes/OpcionesJuego'
import { useTexturasHd } from '../componentes/TexturasHd'
import { admiteParches, consolaDePack } from '../lib/packsTexturas'
import { altavoz } from '../emulador/audio'
import { cambiarAjustes, leerAjustes, useAjustes } from '../lib/ajustes'
import { hayEstado, listarCaratulas, listarJuegos, listarSesiones, type EstadoJuego, type Juego, type Ranura } from '../lib/almacen'
import { buscarDiscosSueltos, conNumerosGc, ESTADOS, estadoDe, juegosJugados, juntarDiscosSueltos, NOMBRE_ESTADO, ordenarConsolas, prepararBiblioteca, resumenEstados, type DiscosSueltos, type OrdenBiblioteca } from '../lib/biblioteca'
import { duracion, porJuego } from '../lib/estadisticas'
import { cuandoCorto, plural, tamano } from '../lib/formato'
import { registrar } from '../lib/registro'
import { CONSOLAS_APP, SISTEMAS, type Consola } from '../lib/sistemas'
import { useVistaMando } from '../lib/vistaMando'

interface Props {
  consola: Consola
  /** `cargar`: el estado guardado con el que abrir, en lugar de donde se dejó (v0.86.0) */
  alJugar: (juego: Juego, reanudar: boolean, cargar?: Ranura) => void
  alVolver: () => void
  /** A la biblioteca de otra consola (v0.95.0): en la vista de consola, con L1 y R1 o las flechas de la cabecera */
  alCambiarConsola: (c: Consola) => void
}

interface Tiempo {
  ms: number
  sesiones: number
}

function Ficha({ juego, caratula, tiempo, alJugar, alOpciones, sinBoton }: { juego: Juego; caratula?: string; tiempo?: Tiempo; alJugar: () => void; alOpciones: () => void; sinBoton?: boolean }) {
  const s = SISTEMAS[juego.sistema]
  const larga = usePulsacionLarga(alOpciones)
  const { fueLarga, ...gestos } = larga
  return (
    <div className="min-w-0">
      <button
        {...gestos}
        className="block w-full touch-manipulation rounded-xl text-left transition-transform active:scale-[0.97]"
        aria-label={`${juego.nombre}, ${s.nombre}${juego.enNube ? ', en iCloud' : ''}`}
        data-juego={juego.id}
        data-ayuda={juego.enNube ? 'Descargar' : 'Jugar'}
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
          <NubeJuego juego={juego} />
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
        {!sinBoton && (
          <button className="-mt-2 -mr-2 grid size-10 shrink-0 place-items-center text-zinc-500 active:opacity-50" data-opciones aria-label={`Opciones de ${juego.nombre}`} onClick={alOpciones}>
            <Ellipsis size={18} />
          </button>
        )}
      </div>
    </div>
  )
}

export function Biblioteca({ consola, alJugar, alVolver, alCambiarConsola }: Props) {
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
  const vistaMando = useVistaMando()
  // Las consolas con juegos, en el orden del inicio, para pasar de una a otra (v0.95.0)
  const [vecinas, setVecinas] = useState<Consola[]>([])
  const [conBuscador, setConBuscador] = useState(false)
  const info = CONSOLAS_APP[consola]
  useVolverDeslizando(pantalla, alVolver)

  const recargar = useCallback(async () => {
    const todos = await listarJuegos()
    const lista = todos.filter((j) => info.sistemas.includes(j.sistema))
    // Sin leer los estados (v0.51.8): cada uno de N64 ocupa 16 MB y se leían todos en cada recarga
    const [estados, imagenes, sesiones] = await Promise.all([Promise.all(lista.map((j) => hayEstado(j.id, 'auto'))), listarCaratulas(), listarSesiones()])
    setVecinas(ordenarConsolas(todos, sesiones).conJuegos)
    setTiempos(new Map(porJuego(sesiones).map((f) => [f.juegoId, { ms: f.ms, sesiones: f.sesiones }])))
    setConEstado(new Set(lista.filter((_, i) => estados[i]).map((j) => j.id)))
    setCaratulas((antes) => {
      antes.forEach((u) => URL.revokeObjectURL(u))
      return new Map(imagenes.map((c) => [c.id, URL.createObjectURL(new Blob([c.datos], { type: 'image/jpeg' }))]))
    })
    setJuegos(lista)
    if (info.sistemas.includes('psx') || info.sistemas.includes('gc')) setSueltos(buscarDiscosSueltos(await conNumerosGc(lista), await juegosJugados(lista)))
  }, [info])

  const juntarSueltos = async () => {
    const resumen = sueltos.map((g) => `${g.nombre}: ${g.sueltos.length === 1 ? 'un disco' : `${g.sueltos.length} discos`}`).join('; ')
    const jugados = sueltos.flatMap((g) => g.jugados)
    const ok = await confirmar({
      titulo: '¿Juntar los discos?',
      mensaje: `${resumen}. Cada juego queda con todos sus discos y se cambian desde el menú del juego. Se copian dentro del iPhone: puede tardar unos minutos.${jugados.length ? ` ${jugados.length === 1 ? 'Un disco que ya has jugado, o que tiene texturas en HD, se queda aparte' : `${jugados.length} discos que ya has jugado, o que tienen texturas en HD, se quedan aparte`}, para no perder nada.` : ''}`,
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
  useJuegosCambiados(recargar)
  useFavoritoConMando(pantalla, recargar)
  const sitio = vecinas.indexOf(consola)
  const vecina = (lado: -1 | 1) => (sitio < 0 ? undefined : vecinas[sitio + lado])

  const jugar = (j: Juego, reanudar: boolean) => {
    // El sonido de Safari se desbloquea en este mismo toque
    void altavoz.activar(leerAjustes().sonarEnSilencio)
    alJugar(j, reanudar)
  }

  // Las opciones de un juego, las mismas que en el inicio (v0.86.0)
  const opciones = useOpcionesJuego({ alJugar, alCambiar: recargar })

  // Packs de texturas en HD de PSP y, desde la v0.104.0, de PlayStation, a la vista (v0.100.0): el usuario no encontraba desde dónde se añaden
  const texturasHd = useTexturasHd(recargar)
  const [verTexturas, setVerTexturas] = useState(false)
  const conPack = juegos?.filter((j) => consolaDePack(j.sistema) && j.disco) ?? []

  const recuento = juegos ? resumenEstados(juegos) : null
  const preparada = juegos ? prepararBiblioteca(juegos, { texto: busqueda, orden, estado: filtro, tiempos: new Map([...tiempos].map(([id, t]) => [id, t.ms])) }) : null
  // En la vista de consola, los favoritos van los primeros sin apartado propio: en horizontal ocupaba media pantalla (v0.95.0)
  const vista = preparada && vistaMando ? { favoritos: [], resto: [...preparada.favoritos, ...preparada.resto] } : preparada
  const ficha = (j: Juego) => (
    <Ficha key={j.id} juego={j} caratula={caratulas.get(j.id)} tiempo={tiempos.get(j.id)} alJugar={() => jugar(j, conEstado.has(j.id))} alOpciones={() => void opciones.abrir(j)} sinBoton={vistaMando} />
  )

  return (
    <div ref={pantalla} className="min-h-dvh bg-[#F2F2F7] dark:bg-black">
    <div className={`pantalla-ancha mx-auto min-h-dvh max-w-lg px-4 ${vistaMando ? 'vista-mando' : ''}`} style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 24px)' }}>
      <div className="cabecera-fija sticky top-0 z-10 -mx-4 mb-3 grid grid-cols-[1fr_auto_1fr] items-center gap-x-2 bg-[#F2F2F7]/85 px-2 backdrop-blur-xl dark:bg-black/85">
        <button className="boton-texto flex items-center justify-self-start" data-volver onClick={alVolver}>
          <ChevronLeft size={26} /> Consolas
        </button>
        {vistaMando ? (
          <div className="flex min-w-0 items-center gap-1">
            {([-1, 1] as const).map((lado) => {
              const c = vecina(lado)
              const Flecha = lado < 0 ? ChevronLeft : ChevronRight
              return (
                <button
                  key={lado}
                  className={`boton-icono ${lado < 0 ? '' : 'order-1'} disabled:opacity-25`}
                  data-hombro={lado < 0 ? 'izquierda' : 'derecha'}
                  tabIndex={-1}
                  disabled={!c}
                  aria-label={c ? CONSOLAS_APP[c].nombre : lado < 0 ? 'No hay ninguna antes' : 'No hay más'}
                  onClick={() => c && alCambiarConsola(c)}
                >
                  <Flecha size={22} />
                </button>
              )
            })}
            <h1 className="truncate texto-19 font-bold">{info.titulo}</h1>
          </div>
        ) : (
          <h1 className="truncate texto-17 font-semibold">{info.titulo}</h1>
        )}
        <div className="flex items-center justify-self-end">
          {vistaMando && !!juegos?.length && (
            <button className="boton-icono" aria-label={conBuscador || busqueda ? 'Quitar el buscador' : 'Buscar'} onClick={() => (setConBuscador(!conBuscador && !busqueda), setBusqueda(''))}>
              {conBuscador || busqueda ? <X size={22} /> : <Search size={22} />}
            </button>
          )}
          {vistaMando && conPack.length > 0 && (
            <button className="boton-icono" aria-label="Texturas en HD" onClick={() => setVerTexturas(true)}>
              <Images size={22} />
            </button>
          )}
          <button className="boton-icono" aria-label="Añadir juegos" onClick={anadir.abrir}>
            <Plus size={24} />
          </button>
        </div>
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
          <div className={vistaMando ? 'barra-biblioteca' : 'mb-4 space-y-2'}>
            {(!vistaMando || conBuscador || busqueda) && (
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
            )}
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
              <div className={vistaMando ? 'sin-barra flex min-w-0 gap-2 overflow-x-auto' : '-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]'} role="radiogroup" aria-label="Ver los juegos">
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

          {!vistaMando && !busqueda && conPack.length > 0 && (
            <div className="lista mb-4">
              <button className="fila" onClick={() => setVerTexturas(true)}>
                <Images size={20} className="text-acento dark:text-acento-oscuro" />
                <span className="flex-1">Texturas en HD</span>
                <span className="texto-15 text-zinc-500">{conPack.some((j) => j.texturas) ? plural(conPack.filter((j) => j.texturas).length, 'juego', 'juegos') : 'Añadir'}</span>
                <ChevronRight size={18} className="text-zinc-400" />
              </button>
            </div>
          )}

          <div data-testid="biblioteca" data-foco-inicial>
            {vista.favoritos.length > 0 && (
              <>
                <p className="cabecera-grupo">Favoritos</p>
                <div className="mb-5 rejilla-juegos grid grid-cols-3 gap-x-3 gap-y-4 landscape:grid-cols-5 letra-grande:grid-cols-2 letra-grande:landscape:grid-cols-4">{vista.favoritos.map(ficha)}</div>
                {vista.resto.length > 0 && <p className="cabecera-grupo">Todos los juegos</p>}
              </>
            )}
            <div className="rejilla-juegos grid grid-cols-3 gap-x-3 gap-y-4 landscape:grid-cols-5 letra-grande:grid-cols-2 letra-grande:landscape:grid-cols-4">{vista.resto.map(ficha)}</div>
          </div>
          {!vista.favoritos.length && !vista.resto.length && (
            <p className="mt-10 text-center texto-15 text-zinc-500">
              {busqueda ? `Ningún juego coincide con «${busqueda}»` : `No hay juegos en «${filtro === 'todos' ? 'Todos' : NOMBRE_ESTADO[filtro]}»`}
            </p>
          )}
          {!busqueda && !vistaMando && <p className="pie-grupo mt-4 text-center">Toca un juego para seguir donde lo dejaste. Mantén pulsado para ver sus opciones.</p>}
          {!busqueda && !vistaMando && (
            <p className="pie-grupo mt-2 text-center">
              <LeyendaNube />
            </p>
          )}
        </>
      )}

      <Hoja abierta={verTexturas} alCerrar={() => setVerTexturas(false)} titulo="Texturas en HD">
        <p className="cabecera-grupo">Elige el juego y después su pack</p>
        <div className="lista" data-testid="packs-hd">
          {conPack.map((j, i) => (
            <div key={j.id}>
              {i > 0 && <div className="separador" />}
              <button className="fila" onClick={() => texturasHd.elegir(j)}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{j.nombre}</span>
                  <span className="block truncate texto-13 text-zinc-500">
                    {j.texturas ? `${j.texturas.nombre}, ${plural(j.texturas.imagenes, 'imagen', 'imágenes')}, ${tamano(j.texturas.tam)}` : 'Sin pack'}
                  </span>
                </span>
                <span className="text-acento dark:text-acento-oscuro">{j.texturas ? 'Cambiar' : 'Añadir'}</span>
              </button>
            </div>
          ))}
        </div>
        <p className="pie-grupo">
          Un .zip, un .rar o un .7z, tal como lo descargaste. Si viene en varias partes, elígelas todas a la vez. Para quitar un pack, mantén pulsada la carátula del juego.
          {conPack.some((j) => j.sistema === 'ps2') && ' En PlayStation 2 valen los de PCSX2.'}
          {conPack.some((j) => j.sistema === 'gc') && ' En GameCube valen los de Dolphin.'}
          {conPack.some((j) => admiteParches(j.sistema)) && ' Si el pack tiene actualizaciones, elígelas con él o añádelas después.'}
          {conPack.some((j) => j.sistema === 'psx') && ' En PlayStation valen los de DuckStation y se ven con el dibujo en alta resolución, que se pone solo. Uno grande tarda unos minutos en copiarse: deja la app abierta mientras.'}
        </p>
      </Hoja>
      {texturasHd.elementos}
      {opciones.elementos}
    </div>
    </div>
  )
}
