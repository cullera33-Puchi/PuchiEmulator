/**
 * Biblioteca de una consola: sus juegos en cuadrícula o en lista (v0.178.0), con búsqueda, seis órdenes en los dos sentidos
 * (`ORDENES`) y los favoritos primero (v0.14.0). El orden y la vista valen para todas las consolas.
 * Con `consola` a «todas» (v0.191.0), los juegos de todas las consolas juntos. La nota de Metacritic y las horas que dura cada
 * juego (`critica`), que el usuario pega desde el chat, sirven para ordenar y filtrar.
 * Es una pantalla apilada sobre el inicio («‹ Consolas» o deslizar desde el borde para volver).
 * Tocar un juego lo abre donde se dejó (si hay estado «auto»); mantenerlo pulsado o tocar «…» abre
 * sus opciones (`useOpcionesJuego`, las mismas que en el inicio desde la v0.86.0).
 */
import { EN_ORDENADOR } from '../lib/ordenador'
import { ArrowUpDown, Check, ChevronLeft, ChevronRight, Ellipsis, Gamepad2, Images, LayoutGrid, List, Plus, Search, Star, X } from 'lucide-react'
import { useCallback, useDeferredValue, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { DatosCortos } from '../componentes/Critica'
import { HojaLista, useListas } from '../componentes/Listas'
import { enLista as enLaLista, juegosDe } from '../lib/listas'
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
import { direccionesDeCaratulas, direccionesLeidas } from '../lib/urlsCaratulas'
import { hayEstado, listarCritica, listarDiario, listarJuegos, listarSesiones, type DatosCritica, type EstadoJuego, type Juego, type Ranura } from '../lib/almacen'
import { buscarDiscosSueltos, conNumerosGc, ESTADOS, estadoDe, juegosJugados, juntarDiscosSueltos, NOMBRE_ESTADO, ordenarConsolas, ORDENES, prepararBiblioteca, resumenEstados, type DiscosSueltos, type OrdenBiblioteca } from '../lib/biblioteca'
import { conAlgo, IMPACTOS, NOTAS_MINIMAS, TACTILES, TRAMOS, type FiltroCritica } from '../lib/critica'
import { duracion, duracionCorta, porJuego } from '../lib/estadisticas'
import { cuandoCorto, plural, tamano } from '../lib/formato'
import { registrar } from '../lib/registro'
import { CONSOLAS_APP, SISTEMAS, type Consola, type Sistema } from '../lib/sistemas'
import { useVistaMando } from '../lib/vistaMando'

/** Una consola o, desde la v0.191.0, todas juntas */
export type QueBiblioteca = Consola | 'todas'
const TODAS = { nombre: 'ninguna consola', titulo: 'Todos los juegos', sistemas: Object.keys(SISTEMAS) as Sistema[], extensiones: 'los de tus consolas' }

/** Lo elegido en «Todos los juegos» se queda mientras la app está abierta: al salir de un juego se sigue eligiendo */
let filtroDeTodas: FiltroCritica = {}
/** La lista que se está viendo (v0.229.0), también al pasar de una consola a otra */
let listaVista: string | null = null

interface Props {
  consola: QueBiblioteca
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

/** Estos órdenes necesitan los datos que se pegan desde el chat */
const DE_CRITICA: OrdenBiblioteca[] = ['critica', 'duracion', 'impacto']

function Ficha({ juego, caratula, tiempo, nota, critica, conConsola, alJugar, alOpciones, sinBoton }: { juego: Juego; caratula?: string; tiempo?: Tiempo; nota?: number; critica?: DatosCritica; conConsola: boolean; alJugar: () => void; alOpciones: () => void; sinBoton?: boolean }) {
  const s = SISTEMAS[juego.sistema]
  const larga = usePulsacionLarga(alOpciones)
  const { fueLarga, ...gestos } = larga
  return (
    <div className="ficha-juego min-w-0">
      <button
        {...gestos}
        className="block w-full touch-manipulation self-end rounded-xl text-left transition-transform active:scale-[0.97]"
        aria-label={`${juego.nombre}, ${s.nombre}${juego.enNube && !EN_ORDENADOR ? ', en iCloud' : ''}`}
        data-juego={juego.id}
        data-ayuda={juego.enNube && !EN_ORDENADOR ? 'Descargar' : 'Jugar'}
        onClick={() => {
          if (!fueLarga()) alJugar()
        }}
      >
        {/* Cada carátula con su forma, apoyada abajo como en una estantería (v0.194.0) */}
        <span className="caja-caratula">
          <span className="caratula-libre">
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
            <img decoding="sync" src={caratula} alt="" draggable={false} />
          ) : (
            <span className="sin-imagen flex flex-col justify-between p-2.5 text-white" style={{ background: `linear-gradient(160deg, ${s.color}, #1c1c1e)` }}>
              <span className="texto-11 font-bold opacity-80">{s.corto}</span>
              <span className="line-clamp-3 texto-13 leading-tight font-semibold">{juego.nombre}</span>
            </span>
          )}
          </span>
        </span>
      </button>
      <div className="min-w-0">
        <div className="flex items-start gap-0.5">
          <p className="line-clamp-2 min-w-0 flex-1 texto-13 leading-tight font-medium">{juego.nombre}</p>
          {!sinBoton && (
            <button className="-mt-2 -mr-2 -mb-3 grid size-10 shrink-0 place-items-center text-zinc-500 active:opacity-50" data-opciones aria-label={`Opciones de ${juego.nombre}`} onClick={alOpciones}>
              <Ellipsis size={18} />
            </button>
          )}
        </div>
        <DatosCortos critica={critica} mia={nota} className="my-1 !gap-x-1.5" />
        <p className="truncate texto-11 text-zinc-500">{conConsola ? `${s.corto}, ` : ''}{tiempo?.ms ? `${duracion(tiempo.ms)}${juego.ultimaVez ? `, ${cuandoCorto(juego.ultimaVez)}` : ''}` : juego.ultimaVez ? `Jugado ${cuandoCorto(juego.ultimaVez)}` : 'Sin jugar'}</p>
      </div>
    </div>
  )
}

/** Un juego en la vista de lista (v0.178.0): el nombre entero, el estado, las horas, la última vez y la nota */
function FilaJuego({ juego, caratula, tiempo, nota, critica, conConsola, conTamano, alJugar, alOpciones, sinBoton }: { juego: Juego; caratula?: string; tiempo?: Tiempo; nota?: number; critica?: DatosCritica; conConsola: boolean; conTamano: boolean; alJugar: () => void; alOpciones: () => void; sinBoton?: boolean }) {
  const s = SISTEMAS[juego.sistema]
  const { fueLarga, ...gestos } = usePulsacionLarga(alOpciones)
  const estado = estadoDe(juego)
  return (
    <div className="flex items-center" data-testid="fila-juego">
      <button
        {...gestos}
        className="flex min-w-0 flex-1 touch-manipulation items-center gap-3 py-2 pl-3 text-left active:bg-zinc-100 dark:active:bg-zinc-800"
        aria-label={`${juego.nombre}, ${s.nombre}${juego.enNube && !EN_ORDENADOR ? ', en iCloud' : ''}`}
        data-juego={juego.id}
        data-ayuda={juego.enNube && !EN_ORDENADOR ? 'Descargar' : 'Jugar'}
        onClick={() => {
          if (!fueLarga()) alJugar()
        }}
      >
        <span className="relative size-14 shrink-0 overflow-hidden rounded-lg" style={caratula ? undefined : { background: s.color }}>
          {juego.favorito && (
            <span className="absolute top-0.5 right-0.5 z-[1] grid size-4 place-items-center rounded-full bg-black/55 text-amber-300" aria-label="Favorito">
              <Star size={10} fill="currentColor" />
            </span>
          )}
          {caratula ? <img decoding="sync" src={caratula} alt="" className="h-full w-full object-contain" draggable={false} /> : <span className="grid h-full place-items-center texto-11 font-bold text-white">{s.corto}</span>}
        </span>
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 texto-16 leading-tight">{juego.nombre}</span>
          <span className="mt-0.5 block truncate texto-13 text-zinc-500">
            {[conConsola ? s.corto : '', NOMBRE_ESTADO[estado], tiempo?.ms ? duracionCorta(tiempo.ms) : '', juego.ultimaVez ? cuandoCorto(juego.ultimaVez) : '', conTamano ? tamano(juego.tam) : ''].filter(Boolean).join(', ')}
          </span>
          <DatosCortos critica={critica} mia={nota} className="mt-1" />
        </span>
        <NubeJuego juego={juego} suelta />
      </button>
      {sinBoton ? (
        <span className="w-3 shrink-0" />
      ) : (
        <button className="grid size-11 shrink-0 place-items-center text-zinc-500 active:opacity-50" data-opciones aria-label={`Opciones de ${juego.nombre}`} onClick={alOpciones}>
          <Ellipsis size={18} />
        </button>
      )}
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
  const [caratulas, setCaratulas] = useState<Map<string, string>>(direccionesLeidas)
  const [tiempos, setTiempos] = useState<Map<string, Tiempo>>(new Map())
  const [busqueda, setBusqueda] = useState('')
  // La letra sale al momento y la lista, detrás (v0.220.0), como en el buscador del inicio
  const textoDiferido = useDeferredValue(busqueda)
  const [filtro, setFiltro] = useState<EstadoJuego | 'todos'>('todos')
  const [notas, setNotas] = useState<Map<string, number>>(new Map())
  const [critica, setCritica] = useState<Map<string, DatosCritica>>(new Map())
  const [deCritica, setDeCritica] = useState<FiltroCritica>(consola === 'todas' ? filtroDeTodas : {})
  const { ordenBiblioteca: orden, ordenInverso, vistaBiblioteca } = useAjustes()
  const [ordenando, setOrdenando] = useState(false)
  const [listas, leerListas] = useListas()
  const [deLista, setDeLista] = useState<string | null>(listaVista)
  const [cambiandoLista, setCambiandoLista] = useState<string | null>(null)
  const enLista = vistaBiblioteca === 'lista'
  const pantalla = useRef<HTMLDivElement>(null)
  const vistaMando = useVistaMando()
  // Las consolas con juegos, en el orden del inicio, para pasar de una a otra (v0.95.0)
  const [vecinas, setVecinas] = useState<Consola[]>([])
  const [conBuscador, setConBuscador] = useState(false)
  const todas = consola === 'todas'
  const info = todas ? TODAS : CONSOLAS_APP[consola]
  useVolverDeslizando(pantalla, alVolver)

  // Si se cruzan dos recargas, solo vale la última (v0.220.0), como en el inicio
  const ultimaRecarga = useRef(0)
  const recargar = useCallback(async () => {
    const llamada = ++ultimaRecarga.current
    const todos = await listarJuegos()
    const lista = todos.filter((j) => info.sistemas.includes(j.sistema))
    // Sin leer los estados (v0.51.8): cada uno de N64 ocupa 16 MB y se leían todos en cada recarga
    const [estados, imagenes, sesiones, diario, notasCritica] = await Promise.all([Promise.all(lista.map((j) => hayEstado(j.id, 'auto'))), direccionesDeCaratulas(), listarSesiones(), listarDiario(), listarCritica()])
    if (llamada !== ultimaRecarga.current) return
    setCritica(new Map(notasCritica.map((c) => [c.id, c])))
    setVecinas(ordenarConsolas(todos, sesiones).conJuegos)
    setTiempos(new Map(porJuego(sesiones).map((f) => [f.juegoId, { ms: f.ms, sesiones: f.sesiones }])))
    setNotas(new Map(diario.flatMap((e) => (e.nota === undefined ? [] : [[e.id, e.nota] as const]))))
    setConEstado(new Set(lista.filter((_, i) => estados[i]).map((j) => j.id)))
    setCaratulas(imagenes)
    setJuegos(lista)
    void leerListas()
    if (!todas && (info.sistemas.includes('psx') || info.sistemas.includes('gc'))) setSueltos(buscarDiscosSueltos(await conNumerosGc(lista), await juegosJugados(lista)))
  }, [info, todas, leerListas])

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

  const anadir = useAnadirJuegos(recargar, consola === 'todas' ? undefined : consola)
  useJuegosCambiados(recargar)
  useFavoritoConMando(pantalla, recargar)
  const sitio = todas ? -1 : vecinas.indexOf(consola)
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
  const conPack = (todas ? null : juegos)?.filter((j) => consolaDePack(j.sistema) && j.disco) ?? []

  const recuento = juegos ? resumenEstados(juegos) : null
  const filtrar = (f: FiltroCritica) => {
    if (todas) filtroDeTodas = f
    setDeCritica(f)
  }
  // Sin ningún dato en esta biblioteca no se enseñan sus filtros, y uno que quedara puesto no puede dejarla vacía
  const hayCritica = !!juegos?.some((j) => conAlgo(critica.get(j.id)))
  // Los controles, aparte: se pueden haber pedido solos (v0.212.0)
  const hayTactil = !!juegos?.some((j) => critica.get(j.id)?.tactil !== undefined)
  // Mi nota, aparte: la hay sin haber pasado la lista a Claude (v0.196.0)
  const hayMias = !!juegos?.some((j) => notas.has(j.id))
  const filtroPuesto: FiltroCritica = { ...(hayCritica ? { ...deCritica, mia: undefined, tactil: undefined } : {}), ...(hayTactil && deCritica.tactil ? { tactil: deCritica.tactil } : {}), ...(hayMias && deCritica.mia ? { mia: deCritica.mia } : {}) }
  const textoFiltro = [filtroPuesto.tactil ? `sin mando, ${TACTILES.find(([n]) => n === filtroPuesto.tactil)?.[1].toLowerCase()}` : '', filtroPuesto.mia ? `mi nota ${filtroPuesto.mia} o más` : '', filtroPuesto.minima ? `Metacritic ${filtroPuesto.minima} o más` : '', filtroPuesto.impacto ? `impacto ${filtroPuesto.impacto}${filtroPuesto.impacto < 5 ? ' o más' : ''}` : '', TRAMOS.find((t) => t.tramo === filtroPuesto.tramo)?.nombre ?? ''].filter(Boolean).join(', ')
  // Las que tienen algún juego de esta biblioteca; en «Todos los juegos», también las vacías, para poder llenarlas
  const suyas = listas.flatMap((l) => {
    const n = juegos?.filter((j) => enLaLista(l, j.id)).length ?? 0
    return n || todas ? [{ l, n }] : []
  })
  const lista = suyas.find((x) => x.l.id === deLista)?.l
  const verLista = (id: string | null) => setDeLista((listaVista = id))
  const preparada = juegos ? prepararBiblioteca(lista ? juegos.filter((j) => enLaLista(lista, j.id)) : juegos, { critica, filtro: filtroPuesto, texto: textoDiferido, orden, inverso: ordenInverso, estado: filtro, notas, tiempos: new Map([...tiempos].map(([id, t]) => [id, t.ms])) }) : null
  // En la vista de consola, los favoritos van los primeros sin apartado propio: en horizontal ocupaba media pantalla (v0.95.0)
  const vista = preparada && vistaMando ? { favoritos: [], resto: [...preparada.favoritos, ...preparada.resto] } : preparada
  const ficha = (j: Juego) => (
    <Ficha key={j.id} juego={j} caratula={caratulas.get(j.id)} tiempo={tiempos.get(j.id)} nota={notas.get(j.id)} critica={critica.get(j.id)} conConsola={todas} alJugar={() => jugar(j, conEstado.has(j.id))} alOpciones={() => void opciones.abrir(j)} sinBoton={vistaMando} />
  )

  const grupo = (l: Juego[], conMargen = false) =>
    enLista ? (
      <div className={`lista-juegos ${conMargen ? 'mb-5' : ''} ${vistaMando ? '' : 'lista'}`}>
        {l.map((j, i) => (
          <div key={j.id}>
            {i > 0 && !vistaMando && <div className="separador" />}
            <FilaJuego juego={j} caratula={caratulas.get(j.id)} tiempo={tiempos.get(j.id)} nota={notas.get(j.id)} critica={critica.get(j.id)} conConsola={todas} conTamano={orden === 'tamano'} alJugar={() => jugar(j, conEstado.has(j.id))} alOpciones={() => void opciones.abrir(j)} sinBoton={vistaMando} />
          </div>
        ))}
      </div>
    ) : (
      <div className={`${conMargen ? 'mb-5' : ''} rejilla-juegos grid grid-cols-3 gap-x-3 gap-y-4 landscape:grid-cols-5 letra-grande:grid-cols-2 letra-grande:landscape:grid-cols-4`}>{l.map(ficha)}</div>
    )
  const elegido = ORDENES.find((o) => o.orden === orden) ?? ORDENES[0]
  // Tocar el que ya está puesto le da la vuelta, como en Archivos
  const ordenar = (o: OrdenBiblioteca) => cambiarAjustes(o === orden ? { ordenInverso: !ordenInverso } : { ordenBiblioteca: o, ordenInverso: false })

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
              <div className="ordenar flex min-w-0 items-center justify-between gap-2">
                <button className="boton-texto flex min-w-0 items-center gap-1.5 texto-15" aria-label={`Ordenar: ${elegido.nombre}, ${elegido.sentidos[ordenInverso ? 1 : 0].toLowerCase()}`} onClick={() => setOrdenando(true)}>
                  <ArrowUpDown size={17} className="shrink-0" />
                  <span className="truncate">{elegido.nombre}</span>
                </button>
                <button className="boton-icono" aria-label={enLista ? 'Ver en cuadrícula' : 'Ver en lista'} onClick={() => cambiarAjustes({ vistaBiblioteca: enLista ? 'cuadricula' : 'lista' })}>
                  {enLista ? <LayoutGrid size={21} /> : <List size={22} />}
                </button>
              </div>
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
            {suyas.length > 0 && (
              <div className={vistaMando ? 'sin-barra flex min-w-0 gap-2 overflow-x-auto' : '-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]'} role="group" aria-label="Tus listas" data-testid="listas">
                {suyas.map(({ l, n }) => (
                  <button
                    key={l.id}
                    aria-pressed={lista === l}
                    onClick={() => verLista(lista === l ? null : l.id)}
                    className={`flex min-h-8 max-w-[70vw] shrink-0 items-center gap-1.5 rounded-full px-3.5 texto-14 font-medium ${lista === l ? 'bg-acento text-white dark:bg-acento-oscuro' : 'bg-white text-zinc-700 dark:bg-zinc-900 dark:text-zinc-300'}`}
                  >
                    <List size={15} className="shrink-0" aria-hidden />
                    <span className="truncate">{l.nombre}</span> {n}
                  </button>
                ))}
                {lista && (
                  <button className="min-h-8 shrink-0 px-2 texto-14 font-medium text-acento dark:text-acento-oscuro" onClick={() => setCambiandoLista(lista.id)}>
                    Cambiar la lista
                  </button>
                )}
              </div>
            )}
          </div>

          {textoFiltro && (
            <button className="mb-4 flex min-h-9 max-w-full items-center gap-1.5 rounded-full bg-acento px-3.5 texto-14 font-medium text-white dark:bg-acento-oscuro" aria-label={`Quitar el filtro: ${textoFiltro}`} onClick={() => filtrar({})}>
              <span className="truncate">{textoFiltro}</span>
              <X size={15} strokeWidth={3} className="shrink-0" />
            </button>
          )}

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
                {grupo(vista.favoritos, true)}
                {vista.resto.length > 0 && <p className="cabecera-grupo">Todos los juegos</p>}
              </>
            )}
            {vista.resto.length > 0 && grupo(vista.resto)}
          </div>
          {!vista.favoritos.length && !vista.resto.length && (
            <p className="mt-10 text-center texto-15 text-zinc-500">
              {lista && !juegosDe(lista).length ? 'La lista está vacía' : textoFiltro ? 'Ningún juego cumple el filtro' : busqueda ? `Ningún juego coincide con «${busqueda}»` : `No hay juegos en «${filtro === 'todos' ? 'Todos' : NOMBRE_ESTADO[filtro]}»`}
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

      <Hoja abierta={ordenando} alCerrar={() => setOrdenando(false)} titulo={hayCritica || hayMias || hayTactil ? 'Ordenar y filtrar' : 'Ordenar los juegos'}>
        {hayTactil && (
          <div className="mb-5">
            <p className="cabecera-grupo">Para jugar sin mando</p>
            <Segmentado etiqueta="Para jugar sin mando" valor={filtroPuesto.tactil ?? 0} opciones={[[0, 'Todos'], ...TACTILES.map(([n, nombre]) => [n, nombre] as [number, string])]} alCambiar={(n) => filtrar({ ...filtroPuesto, tactil: n || undefined })} />
          </div>
        )}
        {hayMias && (
          <div className="mb-5">
            <p className="cabecera-grupo">Mi nota</p>
            <Segmentado etiqueta="Mi nota" valor={filtroPuesto.mia ?? 0} opciones={[[0, 'Todas'], ...[...NOTAS_MINIMAS].reverse().map((n) => [n, `${n} o más`] as [number, string])]} alCambiar={(n) => filtrar({ ...filtroPuesto, mia: n || undefined })} />
          </div>
        )}
        {hayCritica && (
          <div className="mb-5">
            <p className="cabecera-grupo">Nota de Metacritic</p>
            <Segmentado etiqueta="Nota de Metacritic" valor={filtroPuesto.minima ?? 0} opciones={[[0, 'Todas'], ...[...NOTAS_MINIMAS].reverse().map((n) => [n, `${n} o más`] as [number, string])]} alCambiar={(n) => filtrar({ ...filtroPuesto, minima: n || undefined })} />
            <p className="cabecera-grupo mt-4">Duración</p>
            <Segmentado etiqueta="Duración" valor={filtroPuesto.tramo ?? 'todas'} opciones={[['todas', 'Todas'], ['corto', 'Hasta 10 h'], ['medio', '10 a 30 h'], ['largo', 'Más de 30']]} alCambiar={(t) => filtrar({ ...filtroPuesto, tramo: t === 'todas' ? undefined : t })} />
            <p className="cabecera-grupo mt-4">Impacto histórico</p>
            <Segmentado etiqueta="Impacto histórico" valor={filtroPuesto.impacto ?? 0} opciones={[[0, 'Todos'], ...IMPACTOS.map((n) => [n, n < 5 ? `${n} o más` : 'Solo 5'] as [number, string])]} alCambiar={(n) => filtrar({ ...filtroPuesto, impacto: n || undefined })} />
            <p className="pie-grupo">Un juego sin el dato no sale al filtrar por él. La duración es la de la historia principal.</p>
          </div>
        )}
        {(hayCritica || hayMias || hayTactil) && <p className="cabecera-grupo">Orden</p>}
        <div className="lista" role="radiogroup" aria-label="Ordenar los juegos">
          {ORDENES.filter((o) => (o.orden === 'tactil' ? hayTactil : hayCritica || !DE_CRITICA.includes(o.orden))).map((o, i) => (
            <div key={o.orden}>
              {i > 0 && <div className="separador" />}
              <button className="fila" role="radio" aria-checked={o.orden === orden} aria-label={o.nombre} onClick={() => ordenar(o.orden)}>
                <span className="min-w-0 flex-1">
                  <span className="block">{o.nombre}</span>
                  {o.orden === orden && <span className="block texto-13 text-zinc-500">{o.sentidos[ordenInverso ? 1 : 0]}</span>}
                </span>
                {o.orden === orden && <Check size={20} strokeWidth={2.5} className="text-acento dark:text-acento-oscuro" aria-hidden />}
              </button>
            </div>
          ))}
        </div>
        <p className="pie-grupo">Toca otra vez el que está puesto para darle la vuelta. Los favoritos van siempre primero, y vale para todas las consolas.</p>
        {!hayCritica && <p className="pie-grupo">Para ordenar y filtrar por Metacritic, por duración y por impacto histórico, pon antes los datos en Ajustes, «Tu biblioteca y Claude».</p>}
      </Hoja>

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
      <HojaLista lista={listas.find((l) => l.id === cambiandoLista) ?? null} juegos={juegos ?? []} otros={!todas} caratulas={caratulas} alCerrar={() => setCambiandoLista(null)} alCambiar={recargar} alBorrar={() => (setCambiandoLista(null), verLista(null))} />
      {opciones.elementos}
    </div>
    </div>
  )
}
