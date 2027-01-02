/**
 * Ajustes, en el orden de la guía de usabilidad (apartado 16): opciones de la app, datos, copias de
 * seguridad, registro, aspecto y versión. Es una pantalla apilada: «‹ Juegos» o deslizar desde el
 * borde izquierdo para volver.
 */
import { Enlace } from '../componentes/Enlace'
import { ArchiveRestore, ChevronLeft, ChevronRight, Disc, FolderOpen, Gamepad2, HardDrive, Joystick, Image as ImageIcon, Info, Laptop, Lightbulb, ListChecks, Monitor, Moon, Palette, ScrollText, SunMoon, Tv, Volume2, type LucideIcon } from 'lucide-react'
import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useVolverDeslizando } from '../componentes/gestos'
import { SelectorTema } from '../componentes/SelectorTema'
import { AjustesMando } from '../componentes/AjustesMando'
import { MandoBluetooth } from '../componentes/MandoBluetooth'
import { AjustesPantalla } from '../componentes/AjustesPantalla'
import { CapturasDeTodos } from '../componentes/CapturasJuego'
import { HojaNube } from '../componentes/BibliotecaNube'
import { useCopiaPorPartes } from '../componentes/copiaPorPartes'
import { HojaPasar } from '../componentes/JuegosEnNube'
import { JugarEnLaTele } from '../componentes/JugarEnLaTele'
import { SISTEMAS, type Sistema } from '../lib/sistemas'
import { temaPara } from '../lib/temas'
import { Hoja, Interruptor, Segmentado, useInterfaz } from '../componentes/Interfaz'
import { aplicarTema, cambiarAjustes, leerAjustes, useAjustes, type Ajustes as TipoAjustes } from '../lib/ajustes'
import { NOMBRE_REGION_MCD, problemaBiosNeoGeo, problemaBiosPsx, validarBiosDc, validarBiosMcd, validarBiosSaturn } from '../lib/bios'
import { quitarDeLaBiblioteca } from '../lib/biblioteca'
import { calcularSobrante, guardadoSinJuego, ocupacionPorJuego, type JuegoQuitado, type OcupacionJuego } from '../lib/ocupacion'
import { aplicarLetra } from '../lib/letra'
import { type Juego, contarPapelera, DIAS_PAPELERA, pesoPapelera, vaciarPapelera, borrarEstadosDe, borrarProgreso, espacioUsado, estadosCopiados, liberarEspacio, listarSesiones, moverRomsAFicheros, olvidarCopiados, OtraVentana, pesoDelResto, guardarBiosDc, guardarBiosMcd, guardarBiosNeoGeo, guardarBiosPsx, guardarBiosSaturn, listarFuera, listarJuegos, ocupacionGuardada, listarPartidas, pedirPersistencia } from '../lib/almacen'
import { ErrorArchivo, importarCopias, mirarCopia } from '../lib/copias'
import { cuando, cuandoCorto, plural, tamano } from '../lib/formato'
import { borrarRegistro, copiarTexto, enviarTexto, leerRegistro, registrar, suscribirRegistro, textoRegistro } from '../lib/registro'
import { buscarCaratulasPendientes } from '../lib/caratulasAuto'
import { borrarCopia, borrarTodasLasCopias, crearCopia, listarCopias, restaurarCopia, tamanoCopias, type MetaCopia } from '../lib/seguridad'
import { APP_VERSION, cargarNovedades, type Novedad } from '../lib/version'
import { Comprobacion, useResumenComprobacion } from '../componentes/Comprobacion'
import { DatosN3ds } from '../componentes/DatosN3ds'
import { DatosVita } from '../componentes/DatosVita'
import { ParaRecomendar } from '../componentes/ParaRecomendar'
import { PartidasWindows } from '../componentes/PartidasWindows'
import { actualizar, EsteOrdenador } from '../componentes/Ordenador'
import { EN_ORDENADOR, versionNueva } from '../lib/ordenador'
import { aplicarActualizacion, buscarActualizacion, useActualizacionPendiente } from '../lib/actualizacion'

function useRegistro() {
  const [n, setN] = useState(leerRegistro().length)
  useEffect(() => suscribirRegistro(() => setN(leerRegistro().length)), [])
  return n
}

const MOTIVOS: Record<MetaCopia['motivo'], string> = { diaria: 'Diaria', manual: 'Manual', previa: 'Antes de recuperar' }

/** Apartados de Ajustes (v0.25.0): una lista corta, como en los Ajustes del iPhone, y una pantalla por apartado. */
type Apartado = 'sonido' | 'pantalla' | 'mando' | 'tele' | 'cama' | 'temas' | 'caratulas' | 'bios' | 'partidas' | 'ordenador' | 'windows' | 'copias' | 'almacenamiento' | 'aspecto' | 'recomendar' | 'n3ds' | 'vita' | 'comprobacion' | 'registro' | 'acerca'

/** Consolas, núcleo, licencia y código fuente. */
const NUCLEOS: [string, string, string, string][] = [
  ['Game Boy, Game Boy Color y Game Boy Advance', 'mGBA', 'MPL 2.0', 'https://github.com/libretro/mgba'],
  ['NES', 'FCEUmm', 'GPLv2', 'https://github.com/libretro/libretro-fceumm'],
  ['Super Nintendo', 'Snes9x', 'No comercial', 'https://github.com/libretro/snes9x'],
  ['Nintendo DS', 'melonDS', 'GPLv3', 'https://github.com/libretro/melonDS'],
  ['Mega Drive, Mega CD, Master System y Game Gear', 'Genesis Plus GX', 'No comercial', 'https://github.com/libretro/Genesis-Plus-GX'],
  ['Nintendo 64', 'Mupen64Plus-Next', 'GPLv2', 'https://github.com/libretro/mupen64plus-libretro-nx'],
  ['GameCube', 'Dolphin', 'GPLv2', 'https://github.com/dolphin-emu/dolphin'],
  ['PlayStation', 'PCSX ReARMed', 'GPLv2', 'https://github.com/libretro/pcsx_rearmed'],
  ['PlayStation 2', 'Play!', 'BSD', 'https://github.com/jpd002/Play-'],
  ['PSP', 'PPSSPP', 'GPLv2', 'https://github.com/hrydgard/ppsspp'],
  ['PS Vita', 'Vita3K', 'GPLv2', 'https://github.com/Vita3K/Vita3K'],
  ['Nintendo 3DS', 'Azahar', 'GPLv2', 'https://github.com/azahar-emu/azahar'],
  ['Saturn', 'Yabause', 'GPLv2', 'https://github.com/libretro/yabause'],
  ['Dreamcast', 'Flycast', 'GPLv2', 'https://github.com/flyinghead/flycast'],
  ['Neo Geo', 'FinalBurn Neo', 'No comercial', 'https://github.com/libretro/FBNeo'],
  ['Packs de texturas en .rar y .7z', 'libarchive', 'BSD', 'https://github.com/libarchive/libarchive'],
  ['Texturas en HD comprimidas', 'etcpak', 'BSD', 'https://github.com/wolfpld/etcpak'],
]

/**
 * Pantalla de un apartado, encima de la lista (que se queda montada debajo y conserva su posición):
 * entra desde la derecha y vuelve con «‹ Ajustes» o deslizando desde el borde, con la lista detrás.
 */
/** Valor de la fila de las BIOS (v0.54.0): las consolas que tienen la del usuario */
function valorBios(a: { biosPsx?: unknown; biosSaturn?: unknown; biosDc?: unknown; biosNeoGeo?: unknown; biosMcd?: Record<string, unknown> }): string | undefined {
  const mcd = !!a.biosMcd && Object.values(a.biosMcd).some(Boolean)
  const con = [a.biosPsx && 'PlayStation', mcd && 'Mega CD', a.biosSaturn && 'Saturn', a.biosDc && 'Dreamcast', a.biosNeoGeo && 'Neo Geo'].filter((x): x is string => !!x)
  if (con.length === 5) return 'Las cinco'
  return con.length > 1 ? `${con.slice(0, -1).join(', ')} y ${con[con.length - 1]}` : con[0]
}

const REGIONES_MCD = ['U', 'E', 'J'] as const

function PaginaApartado({ saliendo, alVolverDeslizando, fondo, children }: { saliendo: boolean; alVolverDeslizando: () => void; fondo: () => HTMLElement | null; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const mover = useCallback(() => ref.current, [])
  useVolverDeslizando(ref, alVolverDeslizando, { mover, fondo })
  return (
    <div ref={ref} data-pagina={saliendo ? undefined : ''} className={`${saliendo ? 'apartado-sale' : 'apartado-entra'} fixed inset-0 z-20 overflow-y-auto overscroll-contain bg-[#F2F2F7] dark:bg-black`}>
      <div className="mx-auto max-w-lg px-4" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 32px)' }}>
        {children}
      </div>
    </div>
  )
}

export function Ajustes({ alVolver }: { alVolver: () => void }) {
  const a = useAjustes()
  const { avisar, confirmar, elegir } = useInterfaz()
  const pantalla = useRef<HTMLDivElement>(null)
  const [conEstados, setConEstados] = useState(true)
  // Copia de partidas en marcha (v0.60.0): con muchos estados tarda, y se enseña cómo va
  const [progresoCopia, setProgresoCopia] = useState<string | null>(null)
  const [espacio, setEspacio] = useState<{ usado: number; cuota: number } | null>(null)
  const [persistente, setPersistente] = useState<boolean | null>(null)
  const [copias, setCopias] = useState<MetaCopia[] | null>(null)
  const [copiaElegida, setCopiaElegida] = useState<MetaCopia | null>(null)
  // Almacenamiento por juego (v0.38.0): se calcula al abrir el apartado
  const [papelera, setPapelera] = useState(0)
  const [ocupacion, setOcupacion] = useState<{ juegos: OcupacionJuego[]; sinJuego: JuegoQuitado[] } | null>(null)
  // Lo de los juegos quitados y los huecos de lo ya borrado (v0.82.0)
  const [verQuitados, setVerQuitados] = useState(false)
  // Juegos que se quedan en iCloud (v0.125.0)
  const [verNube, setVerNube] = useState(false)
  const [sobrante, setSobrante] = useState<{ bytes: number; enBase: number } | null>(null)
  const [liberando, setLiberando] = useState<string | null>(null)
  const [ocupacionElegida, setOcupacionElegida] = useState<OcupacionJuego | null>(null)
  const [verRegistro, setVerRegistro] = useState(false)
  // Versión nueva (v0.45.0): se puede aplicar aquí aunque se haya pasado el aviso, o buscar a mano
  const actualizacionPendiente = useActualizacionPendiente()
  const [buscando, setBuscando] = useState(false)
  const buscar = async () => {
    setBuscando(true)
    if (EN_ORDENADOR) {
      // El programa de Windows lleva la app dentro: se actualizan juntos (v0.233.0)
      try {
        const v = await versionNueva()
        if (v.hay) avisar(`Hay una versión nueva, la ${v.version}`, { texto: 'Actualizar', fn: () => void actualizar().catch((e: Error) => avisar(e.message)) })
        else avisar(`Tienes la última versión (${APP_VERSION})`)
      } catch (e) {
        avisar((e as Error).message)
      } finally {
        setBuscando(false)
      }
      return
    }
    const r = await buscarActualizacion()
    setBuscando(false)
    registrar('info', 'Buscar actualización', { resultado: r })
    if (r === 'al-dia') avisar(`Tienes la última versión (${APP_VERSION})`)
    else if (r === 'descargando') avisar('Hay una versión nueva y se está descargando: la app avisa cuando esté')
    else if (r === 'sin-conexion') avisar('No se ha podido buscar: mira la conexión')
  }
  const resumenComprobacion = useResumenComprobacion()
  const [novedades, setNovedades] = useState<Novedad[] | null>(null)
  const [temaDe, setTemaDe] = useState<Sistema | null>(null)
  const [buscandoCaratulas, setBuscandoCaratulas] = useState(false)
  const entradas = useRegistro()
  const selector = useRef<HTMLInputElement>(null)
  const [apartado, setApartado] = useState<Apartado | null>(null)
  // Al cerrar con «‹ Ajustes», el apartado sale hacia la derecha y la lista vuelve (500 ms)
  const [saliendo, setSaliendo] = useState(false)
  const temporizadorSalida = useRef(0)

  const abrirApartado = (ap: Apartado) => {
    window.clearTimeout(temporizadorSalida.current)
    setSaliendo(false)
    setApartado(ap)
  }

  const cerrarApartado = useCallback(() => {
    let reducir = false
    try {
      reducir = matchMedia('(prefers-reduced-motion: reduce)').matches
    } catch {
      reducir = false
    }
    if (reducir) {
      setApartado(null)
      return
    }
    setSaliendo(true)
    temporizadorSalida.current = window.setTimeout(() => {
      setSaliendo(false)
      setApartado(null)
    }, 500)
  }, [])

  // Deslizando, el gesto ya ha hecho la animación
  const cerrarDeslizando = useCallback(() => setApartado(null), [])
  const fondoApartado = useCallback(() => pantalla.current, [])

  useVolverDeslizando(pantalla, alVolver)

  const recargarCopias = useCallback(() => void listarCopias().then(setCopias, () => setCopias([])), [])

  useEffect(() => {
    void espacioUsado().then(setEspacio)
    void navigator.storage?.persisted?.().then(setPersistente, () => setPersistente(null))
    recargarCopias()
  }, [recargarCopias])

  const cambiar = (c: Partial<TipoAjustes>) => {
    cambiarAjustes(c)
    if (c.tema) aplicarTema(c.tema)
  }

  /* ---- Carátulas ---- */

  const buscarFaltan = async () => {
    setBuscandoCaratulas(true)
    try {
      const r = await buscarCaratulasPendientes(true)
      const partes: string[] = []
      if (r.puestas) partes.push(plural(r.puestas, 'carátula puesta', 'carátulas puestas'))
      if (r.sinCoincidencia) partes.push(`${r.sinCoincidencia} sin coincidencia segura`)
      if (r.fallidas) partes.push(`${r.fallidas} sin conexión`)
      avisar(partes.length ? partes.join(', ').replace(/^./, (c) => c.toUpperCase()) : 'No falta ninguna carátula')
    } finally {
      setBuscandoCaratulas(false)
    }
  }

  /* ---- Datos ---- */

  const resumenCopia = (partidas: number, estados: number, deFuera = 0) => {
    const partes = [partidas || !estados ? plural(partidas, 'partida', 'partidas') : '', estados ? plural(estados, 'estado', 'estados') : '', deFuera ? `${plural(deFuera, 'juego', 'juegos')} de fuera de la app` : ''].filter(Boolean)
    return partes.length > 1 ? `${partes.slice(0, -1).join(', ')} y ${partes[partes.length - 1]}` : partes[0]
  }
  // Por partes (v0.192.1): con todos los estados en un fichero, la hoja del iPhone cerraba la app
  const { copia: copiaToda, parte: parteCopia, guardar: guardarToda, dejar: dejarCopia } = useCopiaPorPartes((c) => `Copia lista: ${resumenCopia(c.partidas, c.estados, c.deFuera)}`, conEstados)
  const preparandoCopia = typeof copiaToda === 'string'
  const cambiarConEstados = (v: boolean) => {
    dejarCopia()
    setConEstados(v)
  }
  const guardarOtraVez = () => {
    olvidarCopiados()
    void guardarToda()
  }

  const alElegirCopia = async (lista: FileList | null) => {
    const ficheros = [...(lista ?? [])]
    if (selector.current) selector.current.value = ''
    if (!ficheros.length || progresoCopia || preparandoCopia) return
    setProgresoCopia('Recuperando la copia…')
    try {
      // La copia de toda la app (v0.192.0): con la app recién instalada, todo; si ya se usa, se pregunta
      const mirada = await mirarCopia(ficheros)
      const [antes, juegos, deFuera] = await Promise.all([listarPartidas(), listarJuegos(), listarFuera()])
      let conTodo = !!mirada
      if (mirada && (antes.length || juegos.length || deFuera.length)) {
        const cual = await elegir({
          titulo: '¿Qué quieres recuperar?',
          mensaje: `Las partidas y los estados de la copia sustituyen a los de esos juegos. Del diario, las notas, los favoritos, los juegos de fuera de la app y el plan se queda lo más nuevo.${mirada.juegosQueFaltan ? ` La copia tiene ${plural(mirada.juegosQueFaltan, 'juego que no está', 'juegos que no están')} en este iPhone: volverían a la biblioteca, y al abrirlos se elige su fichero.` : ''}`,
          opciones: ['Todo, también los ajustes', 'Sin los ajustes ni la lista de juegos'],
        })
        if (cual === null) return
        conTodo = cual === 0
      }
      await crearCopia('previa')
      const r = await importarCopias(ficheros, (i, hechos, total) => total && setProgresoCopia(`Recuperando ${ficheros.length > 1 ? `el fichero ${i + 1} de ${ficheros.length}` : 'la copia'}: ${hechos} de ${plural(total, 'estado', 'estados')}`), conTodo)
      registrar('info', 'Copia de partidas recuperada', { partidas: r.partidas, estados: r.estados, sesiones: r.sesiones, notas: r.notas, fuera: r.fuera, juegos: r.juegos, conTodo, ficheros: ficheros.length, mb: Math.round(ficheros.reduce((n, f) => n + f.size, 0) / 1e5) / 10 })
      recargarCopias()
      avisar(`Recuperado: ${resumenCopia(r.partidas, r.estados, r.fuera)}`, {
        fn: () =>
          void r.deshacerEstadosYNotas().then(
            () => registrar('info', 'Recuperar copia deshecho'),
            (e) => registrar('error', 'No se pudo deshacer la copia recuperada', (e as Error).message),
          ),
      })
    } catch (e) {
      registrar('aviso', 'Copia de partidas no válida', (e as Error).message)
      avisar(e instanceof ErrorArchivo ? e.message : 'No se ha podido leer la copia')
    } finally {
      setProgresoCopia(null)
    }
  }

  /* ---- Copias de seguridad ---- */

  const crearAhora = async () => {
    try {
      const m = await crearCopia('manual')
      recargarCopias()
      avisar(`Copia creada: ${plural(m.partidas, 'partida', 'partidas')}`)
    } catch {
      avisar('No se ha podido crear la copia')
    }
  }

  const calcularOcupacion = useCallback(async () => {
    const [juegos, guardado, sesiones] = await Promise.all([listarJuegos(), ocupacionGuardada(), listarSesiones()])
    setOcupacion({ juegos: ocupacionPorJuego(juegos, guardado), sinJuego: guardadoSinJuego(juegos, guardado, sesiones) })
    const [uso, resto, copiasBytes] = await Promise.all([espacioUsado(), pesoDelResto(), tamanoCopias().catch(() => 0)])
    const tirados = await pesoPapelera()
    setEspacio(uso)
    setPapelera(tirados)
    if (!uso) return
    const enBase = [...guardado.values()].reduce((s, g) => s + g.bytesEstados + g.partida, resto + tirados)
    setSobrante({ bytes: await calcularSobrante(uso.usado, enBase + copiasBytes), enBase })
  }, [])
  useEffect(() => {
    if (apartado === 'almacenamiento') void calcularOcupacion()
  }, [apartado, calcularOcupacion])

  // Pasar un juego a iCloud (v0.136.0)
  const [pasarNube, setPasarNube] = useState<Juego | null>(null)

  const borrarEstadosDeJuego = async (o: OcupacionJuego) => {
    const ok = await confirmar({
      titulo: `¿Borrar los estados guardados de «${o.juego.nombre}»?`,
      mensaje: `La partida del juego no se toca. Los estados no se pueden recuperar después${(await contarPapelera(o.juego.id)) ? ', tampoco los que borraste hace poco' : ''}.`,
      aceptar: 'Borrar estados',
      destructivo: true,
    })
    if (!ok) return
    setOcupacionElegida(null)
    // Aquí se borra para hacer sitio: sin pasar por la papelera
    const borrados = await borrarEstadosDe(o.juego.id)
    await vaciarPapelera(o.juego.id)
    registrar('info', 'Estados de un juego borrados', { estados: borrados })
    await calcularOcupacion()
    void espacioUsado().then(setEspacio)
    avisar(plural(borrados, 'estado borrado', 'estados borrados'))
  }

  // Lo de los juegos quitados (v0.82.0): antes de borrar, una copia de las partidas; los estados no vuelven
  const borrarQuitados = async (lista: JuegoQuitado[]) => {
    const bytes = lista.reduce((s, q) => s + q.bytes, 0)
    const uno = lista.length === 1
    const ok = await confirmar({
      titulo: uno ? `¿Borrar lo guardado de «${lista[0].nombre ?? 'juego sin nombre'}»?` : `¿Borrar lo guardado de los ${lista.length} juegos quitados?`,
      mensaje: `Son ${tamano(bytes)} de partidas y estados. Los estados no se pueden recuperar; de las partidas se hace antes una copia en «Copias en este iPhone».`,
      aceptar: 'Borrar',
      destructivo: true,
    })
    if (!ok) return
    try {
      if (lista.some((q) => q.hayPartida)) await crearCopia('previa')
      for (const q of lista) {
        await borrarProgreso(q.id)
        await vaciarPapelera(q.id)
      }
      registrar('info', 'Borrado lo guardado de juegos quitados', { juegos: lista.length, mb: Math.round(bytes / 1e6) })
      recargarCopias()
      if (lista.length === ocupacion?.sinJuego.length) setVerQuitados(false)
      avisar(`${tamano(bytes)} borrados`)
    } catch (e) {
      registrar('error', 'No se pudo borrar lo de los juegos quitados', (e as Error).message)
      avisar('No se ha podido borrar')
    }
    await calcularOcupacion()
  }

  const vaciarBorrados = async () => {
    if (!(await confirmar({ titulo: '¿Borrar del todo los estados borrados?', mensaje: `Son ${tamano(papelera)}. Si no haces nada, se borran solos a los ${DIAS_PAPELERA} días.`, aceptar: 'Borrar del todo', destructivo: true }))) return
    try {
      await vaciarPapelera()
      registrar('info', 'Papelera de estados vaciada', { mb: Math.round(papelera / 1e6) })
      avisar(`${tamano(papelera)} borrados`)
    } catch (e) {
      registrar('error', 'No se pudo vaciar la papelera de estados', (e as Error)?.message)
      avisar('No se ha podido borrar')
    }
    await calcularOcupacion()
  }

  // Devolver al iPhone lo ya borrado (v0.82.0): Safari no encoge su base de datos, así que se copia a una nueva
  const liberar = async () => {
    const antes = await espacioUsado()
    const necesita = sobrante?.enBase ?? 0
    if (antes && antes.cuota - antes.usado < necesita * 1.1) {
      avisar(`No hay sitio: hacen falta ${tamano(necesita)} libres mientras se copia`)
      return
    }
    const ok = await confirmar({
      titulo: '¿Liberar espacio?',
      mensaje: `Devuelve al iPhone lo que ocupaba lo que ya has borrado. Tus juegos, partidas y estados no cambian. Puede tardar unos minutos y necesita ${tamano(necesita)} libres mientras dura: deja la app abierta hasta que termine.`,
      aceptar: 'Liberar espacio',
    })
    if (!ok) return
    const inicio = performance.now()
    setLiberando('Preparando…')
    try {
      await moverRomsAFicheros()
      await liberarEspacio((hechos, total) => setLiberando(`${hechos} de ${total}`))
      const despues = await espacioUsado()
      const mb = antes && despues ? Math.round((antes.usado - despues.usado) / 1e5) / 10 : null
      registrar('info', 'Espacio liberado', { mb, segundos: Math.round((performance.now() - inicio) / 1000) })
      avisar(mb !== null && mb >= 1 ? `Espacio liberado: ${tamano(antes!.usado - despues!.usado)}` : 'Hecho. El espacio usado puede tardar en bajar')
    } catch (e) {
      registrar('error', 'No se pudo liberar espacio', (e as Error).message)
      avisar(e instanceof OtraVentana ? 'Cierra las demás ventanas de la app y vuelve a intentarlo' : 'No se ha podido liberar espacio. Todo sigue como estaba')
    } finally {
      setLiberando(null)
      await calcularOcupacion().catch(() => undefined)
    }
  }

  const quitarJuegoDeAqui = async (o: OcupacionJuego) => {
    setOcupacionElegida(null)
    const deshacer = await quitarDeLaBiblioteca(o.juego)
    await calcularOcupacion()
    avisar('Juego quitado. La partida se conserva', {
      fn: async () => {
        await deshacer()
        await calcularOcupacion()
      },
    })
  }

  // BIOS de PlayStation (v0.37.0): opcional, solo en el iPhone
  const selectorBios = useRef<HTMLInputElement>(null)
  const alElegirBios = async (f: File | undefined) => {
    if (selectorBios.current) selectorBios.current.value = ''
    if (!f) return
    const problema = problemaBiosPsx(f.size)
    if (problema) {
      avisar(problema)
      return
    }
    await guardarBiosPsx(await f.arrayBuffer())
    cambiar({ biosPsx: { nombre: f.name, tam: f.size } })
    registrar('info', 'BIOS de PlayStation añadida')
    avisar('BIOS añadida: se usa al abrir el siguiente juego de PlayStation')
  }
  const quitarBios = async () => {
    const ok = await confirmar({ titulo: '¿Quitar la BIOS?', mensaje: 'Los juegos de PlayStation pasan a usar la BIOS libre del núcleo. Las partidas no cambian.', aceptar: 'Quitar', destructivo: true })
    if (!ok) return
    await guardarBiosPsx(null)
    cambiar({ biosPsx: undefined })
    registrar('info', 'BIOS de PlayStation quitada')
    avisar('BIOS quitada')
  }

  // BIOS de Saturn (v0.54.0): opcional, el .bin de 512 KB o un ZIP que lo lleve
  const selectorBiosSaturn = useRef<HTMLInputElement>(null)
  const alElegirBiosSaturn = async (f: File | undefined) => {
    if (selectorBiosSaturn.current) selectorBiosSaturn.current.value = ''
    if (!f) return
    const bios = validarBiosSaturn(new Uint8Array(await f.arrayBuffer()))
    if (typeof bios === 'string') {
      avisar(bios)
      return
    }
    await guardarBiosSaturn(bios.slice().buffer)
    cambiar({ biosSaturn: { nombre: f.name, tam: bios.length } })
    registrar('info', 'BIOS de Saturn añadida')
    avisar('BIOS añadida: se usa al abrir el siguiente juego de Saturn')
  }
  const quitarBiosSaturn = async () => {
    const ok = await confirmar({ titulo: '¿Quitar la BIOS de Saturn?', mensaje: 'Los juegos de Saturn pasan a usar la BIOS emulada del núcleo. Las partidas no cambian.', aceptar: 'Quitar', destructivo: true })
    if (!ok) return
    await guardarBiosSaturn(null)
    cambiar({ biosSaturn: undefined })
    registrar('info', 'BIOS de Saturn quitada')
    avisar('BIOS de Saturn quitada')
  }

  // BIOS de Dreamcast (v0.87.0): opcional, el .bin de 2 MB o un ZIP que lo lleve
  const selectorBiosDc = useRef<HTMLInputElement>(null)
  const alElegirBiosDc = async (f: File | undefined) => {
    if (selectorBiosDc.current) selectorBiosDc.current.value = ''
    if (!f) return
    const bios = validarBiosDc(new Uint8Array(await f.arrayBuffer()))
    if (typeof bios === 'string') {
      avisar(bios)
      return
    }
    await guardarBiosDc(bios.slice().buffer)
    cambiar({ biosDc: { nombre: f.name, tam: bios.length } })
    registrar('info', 'BIOS de Dreamcast añadida')
    avisar('BIOS añadida: se usa al abrir el siguiente juego de Dreamcast')
  }
  const quitarBiosDc = async () => {
    const ok = await confirmar({ titulo: '¿Quitar la BIOS de Dreamcast?', mensaje: 'Los juegos de Dreamcast pasan a usar la BIOS imitada del núcleo. Las partidas no cambian.', aceptar: 'Quitar', destructivo: true })
    if (!ok) return
    await guardarBiosDc(null)
    cambiar({ biosDc: undefined })
    registrar('info', 'BIOS de Dreamcast quitada')
    avisar('BIOS de Dreamcast quitada')
  }

  // BIOS del Mega CD (v0.75.0): obligatorias, una por región (la del disco), el .bin de 128 KB o un ZIP
  const selectorBiosMcd = useRef<HTMLInputElement>(null)
  const regionBiosMcd = useRef<'U' | 'E' | 'J'>('U')
  const elegirBiosMcd = (region: 'U' | 'E' | 'J') => {
    regionBiosMcd.current = region
    selectorBiosMcd.current?.click()
  }
  const alElegirBiosMcd = async (f: File | undefined) => {
    if (selectorBiosMcd.current) selectorBiosMcd.current.value = ''
    if (!f) return
    const region = regionBiosMcd.current
    const bios = validarBiosMcd(new Uint8Array(await f.arrayBuffer()))
    if (typeof bios === 'string') {
      avisar(bios)
      return
    }
    await guardarBiosMcd(region, bios.slice().buffer)
    cambiar({ biosMcd: { ...leerAjustes().biosMcd, [region]: { nombre: f.name, tam: bios.length } } })
    registrar('info', 'BIOS del Mega CD añadida', { region })
    avisar(`BIOS de ${NOMBRE_REGION_MCD[region]} añadida: ya puedes jugar a los discos de esa región`)
  }
  const quitarBiosMcd = async (region: 'U' | 'E' | 'J') => {
    const ok = await confirmar({
      titulo: `¿Quitar la BIOS de ${NOMBRE_REGION_MCD[region]}?`,
      mensaje: 'Sin ella, los discos de Mega CD de esa región no se pueden abrir. Las partidas no cambian.',
      aceptar: 'Quitar',
      destructivo: true,
    })
    if (!ok) return
    await guardarBiosMcd(region, null)
    const resto = { ...leerAjustes().biosMcd }
    delete resto[region]
    cambiar({ biosMcd: resto })
    registrar('info', 'BIOS del Mega CD quitada', { region })
    avisar(`BIOS de ${NOMBRE_REGION_MCD[region]} quitada`)
  }

  // BIOS de Neo Geo (v0.53.0): obligatoria, el neogeo.zip entero
  const selectorBiosNeoGeo = useRef<HTMLInputElement>(null)
  const alElegirBiosNeoGeo = async (f: File | undefined) => {
    if (selectorBiosNeoGeo.current) selectorBiosNeoGeo.current.value = ''
    if (!f) return
    const datos = await f.arrayBuffer()
    const problema = problemaBiosNeoGeo(new Uint8Array(datos))
    if (problema) {
      avisar(problema)
      return
    }
    await guardarBiosNeoGeo(datos)
    cambiar({ biosNeoGeo: { nombre: f.name, tam: f.size } })
    registrar('info', 'BIOS de Neo Geo añadida', { desde: 'ajustes' })
    avisar('BIOS de Neo Geo añadida: ya puedes jugar a sus juegos')
  }
  const quitarBiosNeoGeo = async () => {
    const ok = await confirmar({ titulo: '¿Quitar la BIOS de Neo Geo?', mensaje: 'Sin ella, los juegos de Neo Geo no se pueden abrir. Las partidas no cambian.', aceptar: 'Quitar', destructivo: true })
    if (!ok) return
    await guardarBiosNeoGeo(null)
    cambiar({ biosNeoGeo: undefined })
    registrar('info', 'BIOS de Neo Geo quitada')
    avisar('BIOS de Neo Geo quitada')
  }

  const restaurar = async (c: MetaCopia) => {
    setCopiaElegida(null)
    const ok = await confirmar({
      titulo: `¿Restaurar la copia ${cuando(c.creada)}?`,
      mensaje: `Las partidas guardadas de este iPhone se sustituyen por las ${plural(c.partidas, 'partida', 'partidas')} de la copia. En los juegos que cambien, el punto donde lo dejaste pasa a una ranura libre de sus estados. Podrás deshacerlo durante unos segundos.`,
      aceptar: 'Restaurar',
    })
    if (!ok) return
    try {
      const r = await restaurarCopia(c.fecha)
      recargarCopias()
      avisar(r.sinSitio ? `Copia restaurada. En ${plural(r.sinSitio, 'juego', 'juegos')} sin ranuras libres, empieza desde el principio y no donde lo dejaste` : 'Copia restaurada', {
        fn: () => void r.deshacer().then(() => registrar('info', 'Restaurar copia deshecho')),
      })
    } catch (e) {
      avisar((e as Error).message || 'No se ha podido restaurar')
    }
  }

  const borrarUna = async (c: MetaCopia) => {
    setCopiaElegida(null)
    const ok = await confirmar({
      titulo: '¿Borrar esta copia?',
      mensaje: `La copia ${cuando(c.creada)} (${plural(c.partidas, 'partida', 'partidas')}) se borrará de este iPhone. No se puede deshacer.`,
      aceptar: 'Borrar',
      destructivo: true,
    })
    if (!ok) return
    await borrarCopia(c.fecha)
    recargarCopias()
  }

  const borrarTodas = async () => {
    const ok = await confirmar({
      titulo: '¿Borrar todas las copias?',
      mensaje: `Las ${plural(copias?.length ?? 0, 'copia', 'copias')} de seguridad se borrarán de este iPhone. Las partidas no se tocan. No se puede deshacer.`,
      aceptar: 'Borrar todas',
      destructivo: true,
    })
    if (!ok) return
    await borrarTodasLasCopias()
    recargarCopias()
  }

  /* ---- Registro ---- */

  const recuentos = async () => {
    const [j, p] = await Promise.all([listarJuegos(), listarPartidas()])
    return `juegos ${j.length}, partidas ${p.length}`
  }

  const copiarRegistro = async () => {
    const ok = await copiarTexto(textoRegistro(await recuentos()))
    avisar(ok ? 'Registro copiado' : 'No se ha podido copiar')
  }

  const enviarUltimaPartida = async () => {
    const r = await enviarTexto(textoRegistro(await recuentos(), true))
    if (r === 'copiado') avisar('Registro de la última partida copiado')
    else if (r === 'fallo') avisar('No se ha podido enviar')
  }

  const compartirRegistro = async () => {
    try {
      await navigator.share({ text: textoRegistro(await recuentos()) })
    } catch {
      // cancelado
    }
  }

  const borrarElRegistro = async () => {
    const ok = await confirmar({
      titulo: '¿Borrar el registro?',
      mensaje: `Las ${plural(entradas, 'entrada', 'entradas')} del registro de este iPhone se borrarán. Podrás deshacerlo durante unos segundos.`,
      aceptar: 'Borrar',
      destructivo: true,
    })
    if (!ok) return
    const deshacer = borrarRegistro()
    setVerRegistro(false)
    avisar('Registro borrado', { fn: deshacer })
  }

  const proteger = async () => {
    const ok = await pedirPersistencia()
    setPersistente(ok)
    registrar('info', 'Persistencia pedida', { concedida: ok })
    avisar(ok ? 'Datos protegidos' : 'Safari no lo ha permitido. Instala la app en la pantalla de inicio')
  }

  const abrirNovedades = async () => {
    const lista = await cargarNovedades()
    if (!lista) avisar('Sin conexión: no se pueden ver las novedades')
    else setNovedades(lista)
  }

  const cabecera = (titulo: string, atras: string, alAtras: () => void) => (
    <div className="cabecera-fija sticky top-0 z-10 -mx-4 mb-3 grid grid-cols-[1fr_auto_1fr] items-center gap-x-2 bg-[#F2F2F7]/85 px-2 backdrop-blur-xl dark:bg-black/85">
      <button className="boton-texto flex items-center justify-self-start" data-volver onClick={alAtras}>
        <ChevronLeft size={26} /> {atras}
      </button>
      <h1 className="texto-17 font-semibold">{titulo}</h1>
    </div>
  )

  const NOMBRE_TEMA = { auto: 'Automático', claro: 'Claro', oscuro: 'Oscuro' } as const

  /** Cada apartado: título, icono, color de la baldosa y valor que se ve a la derecha en la lista. */
  const APARTADOS: Record<Apartado, { titulo: string; icono: LucideIcon; color: string; valor?: string }> = {
    sonido: { titulo: 'Sonido', icono: Volume2, color: '#FF2D55', valor: a.sonido ? 'Activado' : 'Desactivado' },
    pantalla: { titulo: 'Pantalla', icono: Monitor, color: '#007AFF' },
    mando: { titulo: 'Mando', icono: Gamepad2, color: '#34C759' },
    tele: { titulo: 'Jugar en la tele', icono: Tv, color: '#FF3B30', valor: a.tele?.activo ? 'Activado' : undefined },
    cama: { titulo: 'Para jugar en la cama', icono: Moon, color: '#5856D6' },
    temas: { titulo: 'Temas del juego', icono: Palette, color: '#FF9500' },
    caratulas: { titulo: 'Carátulas', icono: ImageIcon, color: '#AF52DE', valor: a.caratulasAuto ? 'Automáticas' : 'A mano' },
    bios: { titulo: 'BIOS', icono: Disc, color: '#8A8A93', valor: valorBios(a) },
    partidas: { titulo: 'Copia de toda la app', valor: a.ultimaCopia ? cuandoCorto(a.ultimaCopia) : 'Sin copia', icono: FolderOpen, color: '#007AFF' },
    ordenador: { titulo: 'Este ordenador', icono: Laptop, color: '#5856D6' },
    windows: { titulo: 'Sincronizar con el ordenador', icono: Laptop, color: '#5856D6' },
    copias: { titulo: 'Copias en este iPhone', icono: ArchiveRestore, color: '#34C759', valor: copias ? String(copias.length) : undefined },
    almacenamiento: { titulo: 'Almacenamiento', icono: HardDrive, color: '#8E8E93', valor: espacio ? tamano(espacio.usado) : undefined },
    aspecto: { titulo: 'Aspecto', icono: SunMoon, color: '#007AFF', valor: NOMBRE_TEMA[a.tema] },
    recomendar: { titulo: 'Tu biblioteca y Claude', icono: Lightbulb, color: '#FF9500' },
    n3ds: { titulo: 'Juego de Nintendo 3DS', icono: Joystick, color: '#C2185B' },
    vita: { titulo: 'Juego de PS Vita', icono: Joystick, color: '#0A3D91' },
    comprobacion: { titulo: 'Comprobación en el iPhone', icono: ListChecks, color: '#34C759', valor: resumenComprobacion },
    registro: { titulo: 'Registro', icono: ScrollText, color: '#8E8E93', valor: String(entradas) },
    acerca: { titulo: 'Acerca de', icono: Info, color: '#8E8E93', valor: APP_VERSION },
  }

  // En el ordenador (v0.222.0), sin lo que es del iPhone o de sus emuladores
  const GRUPOS: Apartado[][] = EN_ORDENADOR ? [['ordenador'], ['caratulas', 'aspecto'], ['recomendar', 'registro', 'acerca']] : [
    ['sonido', 'pantalla', 'mando', 'tele', 'cama', 'temas', 'caratulas', 'bios'],
    ['partidas', 'windows', 'copias', 'almacenamiento'],
    ['aspecto'],
    ['recomendar', 'n3ds', 'vita', 'comprobacion', 'registro', 'acerca'],
  ]

  const contenido = (ap: Apartado) => {
    switch (ap) {
      case 'sonido':
        return (
          <>
            <div className="lista">
              <div className="fila justify-between">
                <span>Sonido</span>
                <Interruptor etiqueta="Sonido" activo={a.sonido} alCambiar={(v) => cambiar({ sonido: v })} />
              </div>
              <div className="separador" />
              <div className="fila justify-between">
                <span>Sonar con el iPhone en silencio</span>
                <Interruptor etiqueta="Sonar con el iPhone en silencio" activo={a.sonarEnSilencio} alCambiar={(v) => cambiar({ sonarEnSilencio: v })} />
              </div>
              <div className="separador" />
              <div className="fila justify-between">
                <span>Menos retraso</span>
                <Interruptor etiqueta="Menos retraso del sonido" activo={a.sonidoRapido !== false} alCambiar={(v) => cambiar({ sonidoRapido: v })} />
              </div>
              <div className="separador" />
              <div className="fila justify-between">
                <span>Estirar si el juego va lento</span>
                <Interruptor etiqueta="Estirar el sonido si el juego va lento" activo={a.estirarSonido !== false} alCambiar={(v) => cambiar({ estirarSonido: v })} />
              </div>
            </div>
            <p className="pie-grupo">Si «Sonar con el iPhone en silencio» está desactivado, el juego no suena con el interruptor de silencio puesto, como el resto de juegos del iPhone. «Menos retraso»: el sonido va más pegado a la imagen; si notas cortes, desactívalo. Se aplica al abrir el siguiente juego. «Estirar si el juego va lento»: cuando un juego no llega a su velocidad (algunos de PlayStation 2), el sonido se estira con el tono de siempre en lugar de sonar a trozos; va algo más retrasado mientras dura. Con auriculares Bluetooth el retraso es suyo y no cambia. El volumen del juego se cambia en el menú de cada partida.</p>
          </>
        )
      case 'pantalla':
        return (
          <>
            <AjustesPantalla />
          </>
        )
      case 'mando': {
        // Con un mando ya conocido, lo suyo va antes que los botones de la pantalla (v0.95.0)
        const conocido = !!a.mandoFisico?.modelo
        const mandoFisico = <MandoBluetooth />
        return (
          <>
            {conocido && mandoFisico}
            <p className={`cabecera-grupo ${conocido ? 'mt-6' : ''}`}>Botones de la pantalla</p>
            <div className="lista mb-3">
              <div className="fila justify-between">
                <span>Vibrar al pulsar</span>
                <Interruptor etiqueta="Vibrar al pulsar" activo={a.vibracion} alCambiar={(v) => cambiar({ vibracion: v })} />
              </div>
            </div>
            <AjustesMando />
            {!conocido && mandoFisico}
            <p className="pie-grupo">También funcionan un teclado y los mandos de PlayStation, Xbox o MFi conectados al iPhone.</p>
          </>
        )
      }
      case 'tele':
        return <JugarEnLaTele />
      case 'cama':
        return (
          <>
            <div className="lista">
              <div className="fila flex-col items-stretch gap-2 py-3">
                <span>Modo noche</span>
                <Segmentado
                  etiqueta="Intensidad del modo noche"
                  valor={a.intensidadNoche}
                  opciones={[
                    ['suave', 'Suave'],
                    ['media', 'Media'],
                    ['fuerte', 'Muy oscuro'],
                  ]}
                  alCambiar={(v) => cambiar({ intensidadNoche: v })}
                />
              </div>
              <div className="separador" />
              <div className="fila flex-col items-stretch gap-2 py-3">
                <span>Pausar si no tocas nada</span>
                <Segmentado
                  etiqueta="Pausar si no tocas nada"
                  valor={a.pausaSinTocar}
                  opciones={[
                    [0, 'Nunca'],
                    [3, '3 min'],
                    [5, '5 min'],
                    [10, '10 min'],
                  ]}
                  alCambiar={(v) => cambiar({ pausaSinTocar: v })}
                />
              </div>
            </div>
            <p className="pie-grupo">
              El temporizador de sueño se enciende en el menú de cada partida, y el modo noche, ahí mismo, en Pantalla. El modo noche oscurece la pantalla más que el brillo mínimo del iPhone, la vuelve más cálida y quita la vibración. Si te duermes jugando, el juego se pausa y se guarda tras los minutos elegidos sin tocar nada (el lápiz de DS también cuenta).
            </p>
          </>
        )
      case 'temas':
        return (
          <>
            <div className="lista">
              {(Object.keys(SISTEMAS) as Sistema[]).map((s, i) => (
                <div key={s}>
                  {i > 0 && <div className="separador" />}
                  <button className="fila" onClick={() => setTemaDe(s)}>
                    <span className="flex-1">{SISTEMAS[s].nombre}</span>
                    <span className="text-zinc-500">{(a.temas[s] ?? 'auto') === 'auto' ? `Según la consola` : temaPara(s, a.temas[s]).nombre}</span>
                    <ChevronRight size={18} className="text-zinc-400" />
                  </button>
                </div>
              ))}
            </div>
            <p className="pie-grupo">Fondo, marco de la pantalla y botones mientras juegas. También se cambia desde el menú del juego.</p>
          </>
        )
      case 'caratulas':
        return (
          <>
            <div className="lista">
              <div className="fila justify-between">
                <span>Poner la carátula al añadir un juego</span>
                <Interruptor etiqueta="Poner la carátula al añadir un juego" activo={a.caratulasAuto} alCambiar={(v) => cambiar({ caratulasAuto: v })} />
              </div>
              <div className="separador" />
              <button className="fila text-acento disabled:opacity-40 dark:text-acento-oscuro" disabled={buscandoCaratulas} onClick={() => void buscarFaltan()}>
                {buscandoCaratulas ? 'Buscando…' : 'Buscar ahora las que faltan'}
              </button>
            </div>
            <p className="pie-grupo">La app busca la carátula en el archivo de libretro la primera vez y solo la pone si el nombre coincide con seguridad; si no, la eliges tú desde el juego. Se descarga la imagen elegida; nada más sale del iPhone.</p>
            <CapturasDeTodos />
          </>
        )
      case 'bios':
        return (
          <>
            <p className="cabecera-grupo">PlayStation</p>
            <div className="lista" data-testid="bios">
              <div className="fila justify-between">
                <span>BIOS</span>
                <span className="text-zinc-500">{a.biosPsx ? `${a.biosPsx.nombre}, ${tamano(a.biosPsx.tam)}` : 'La libre del núcleo'}</span>
              </div>
              <div className="separador" />
              <button className="fila text-acento dark:text-acento-oscuro" onClick={() => selectorBios.current?.click()}>
                {a.biosPsx ? 'Cambiar por otra desde Archivos' : 'Añadir una BIOS desde Archivos'}
              </button>
              {a.biosPsx && (
                <>
                  <div className="separador" />
                  <button className="fila text-red-600 dark:text-red-500" onClick={() => void quitarBios()}>
                    Quitar la BIOS
                  </button>
                </>
              )}
            </div>
            <p className="pie-grupo">
              No hace falta: sin BIOS, los juegos usan la libre del núcleo, con la que funcionan casi todos. Con la de tu consola, algunos funcionan mejor (por ejemplo, la tarjeta de memoria desde el menú de la consola). Se guarda solo en este iPhone: no va en las copias de partidas.
            </p>
            <input ref={selectorBios} type="file" className="hidden" data-testid="selector-bios" onChange={(e) => void alElegirBios(e.target.files?.[0])} />
            <p className="cabecera-grupo mt-5">Mega CD</p>
            <div className="lista" data-testid="bios-mcd">
              {REGIONES_MCD.map((r, i) => {
                const bios = a.biosMcd?.[r]
                return (
                  <Fragment key={r}>
                    {i > 0 && <div className="separador" />}
                    <button className="fila justify-between" data-testid={`bios-mcd-${r}`} onClick={() => elegirBiosMcd(r)}>
                      <span>{NOMBRE_REGION_MCD[r]}</span>
                      <span className="text-zinc-500">{bios ? `${bios.nombre}, ${tamano(bios.tam)}` : 'Añadir'}</span>
                    </button>
                  </Fragment>
                )
              })}
              {REGIONES_MCD.filter((r) => a.biosMcd?.[r]).map((r) => (
                <Fragment key={`quitar-${r}`}>
                  <div className="separador" />
                  <button className="fila text-red-600 dark:text-red-500" onClick={() => void quitarBiosMcd(r)}>
                    Quitar la BIOS de {NOMBRE_REGION_MCD[r]}
                  </button>
                </Fragment>
              ))}
            </div>
            <p className="pie-grupo">
              Hace falta para jugar al Mega CD: la de la región de cada disco (un disco de Estados Unidos necesita la de Estados Unidos). Toca la región para elegir su BIOS. Vale el .bin de 128 KB o un .zip que lo lleve. Se guarda solo en este iPhone: no va en las copias de partidas.
            </p>
            <input ref={selectorBiosMcd} type="file" className="hidden" data-testid="selector-bios-mcd" onChange={(e) => void alElegirBiosMcd(e.target.files?.[0])} />
            <p className="cabecera-grupo mt-5">Saturn</p>
            <div className="lista" data-testid="bios-saturn">
              <div className="fila justify-between">
                <span>BIOS</span>
                <span className="text-zinc-500">{a.biosSaturn ? `${a.biosSaturn.nombre}, ${tamano(a.biosSaturn.tam)}` : 'La emulada del núcleo'}</span>
              </div>
              <div className="separador" />
              <button className="fila text-acento dark:text-acento-oscuro" onClick={() => selectorBiosSaturn.current?.click()}>
                {a.biosSaturn ? 'Cambiar por otra desde Archivos' : 'Añadir una BIOS desde Archivos'}
              </button>
              {a.biosSaturn && (
                <>
                  <div className="separador" />
                  <button className="fila text-red-600 dark:text-red-500" onClick={() => void quitarBiosSaturn()}>
                    Quitar la BIOS de Saturn
                  </button>
                </>
              )}
            </div>
            <p className="pie-grupo">
              Recomendada: sin ella, los juegos usan una BIOS emulada con la que muchos fallan o no arrancan. Con la de tu consola funcionan más juegos, se guarda desde el menú de la consola y se puede cambiar de disco. Vale el .bin de 512 KB o un .zip que lo lleve. Se guarda solo en este iPhone: no va en las copias de partidas.
            </p>
            <input ref={selectorBiosSaturn} type="file" className="hidden" data-testid="selector-bios-saturn" onChange={(e) => void alElegirBiosSaturn(e.target.files?.[0])} />
            <p className="cabecera-grupo mt-5">Dreamcast</p>
            <div className="lista" data-testid="bios-dc">
              <div className="fila justify-between">
                <span>BIOS</span>
                <span className="text-zinc-500">{a.biosDc ? `${a.biosDc.nombre}, ${tamano(a.biosDc.tam)}` : 'La imitada del núcleo'}</span>
              </div>
              <div className="separador" />
              <button className="fila text-acento dark:text-acento-oscuro" onClick={() => selectorBiosDc.current?.click()}>
                {a.biosDc ? 'Cambiar por otra desde Archivos' : 'Añadir una BIOS desde Archivos'}
              </button>
              {a.biosDc && (
                <>
                  <div className="separador" />
                  <button className="fila text-red-600 dark:text-red-500" onClick={() => void quitarBiosDc()}>
                    Quitar la BIOS de Dreamcast
                  </button>
                </>
              )}
            </div>
            <p className="pie-grupo">
              Opcional: sin ella, los juegos usan una BIOS imitada, sin el arranque de la consola. Con la tuya (dc_boot.bin) pueden funcionar algunos juegos más. Vale el .bin de 2 MB o un .zip que lo lleve. Se guarda solo en este iPhone: no va en las copias de partidas.
            </p>
            <input ref={selectorBiosDc} type="file" className="hidden" data-testid="selector-bios-dc" onChange={(e) => void alElegirBiosDc(e.target.files?.[0])} />
            <p className="cabecera-grupo mt-5">Neo Geo</p>
            <div className="lista" data-testid="bios-neogeo">
              <div className="fila justify-between">
                <span>BIOS</span>
                <span className="text-zinc-500">{a.biosNeoGeo ? `${a.biosNeoGeo.nombre}, ${tamano(a.biosNeoGeo.tam)}` : 'Sin BIOS'}</span>
              </div>
              <div className="separador" />
              <button className="fila text-acento dark:text-acento-oscuro" onClick={() => selectorBiosNeoGeo.current?.click()}>
                {a.biosNeoGeo ? 'Cambiar por otra desde Archivos' : 'Añadir la BIOS desde Archivos'}
              </button>
              {a.biosNeoGeo && (
                <>
                  <div className="separador" />
                  <button className="fila text-red-600 dark:text-red-500" onClick={() => void quitarBiosNeoGeo()}>
                    Quitar la BIOS de Neo Geo
                  </button>
                </>
              )}
            </div>
            <p className="pie-grupo">
              Hace falta para jugar a Neo Geo: es el neogeo.zip de FinalBurn Neo o de MAME, entero. También se guarda si lo eliges con «+» en la biblioteca. Los juegos arrancan como en la consola de casa. Se guarda solo en este iPhone: no va en las copias de partidas.
            </p>
            <input ref={selectorBiosNeoGeo} type="file" className="hidden" data-testid="selector-bios-neogeo" onChange={(e) => void alElegirBiosNeoGeo(e.target.files?.[0])} />
          </>
        )
      case 'partidas':
        return (
          <>
            <div className="lista">
              <div className="fila justify-between">
                <span>Incluir los estados guardados</span>
                <Interruptor etiqueta="Incluir los estados guardados" activo={conEstados} alCambiar={cambiarConEstados} />
              </div>
              <div className="separador" />
              <button className="fila text-acento disabled:opacity-40 dark:text-acento-oscuro" disabled={!!progresoCopia || preparandoCopia} onClick={() => void guardarToda()}>
                {copiaToda && !preparandoCopia ? `${parteCopia > 1 ? `Ya está lista la parte ${parteCopia}` : 'Ya está lista'}, ${tamano(copiaToda.fichero.size)}: toca para guardarla` : 'Guardar una copia en iCloud'}
              </button>
              <div className="separador" />
              <button className="fila text-acento disabled:opacity-40 dark:text-acento-oscuro" disabled={!!progresoCopia || preparandoCopia} onClick={() => selector.current?.click()}>
                Recuperar una copia
              </button>
              {conEstados && !copiaToda && estadosCopiados().size > 0 && (
                <>
                  <div className="separador" />
                  <button className="fila text-acento disabled:opacity-40 dark:text-acento-oscuro" disabled={!!progresoCopia} onClick={guardarOtraVez}>
                    Guardar otra vez todos los estados
                  </button>
                </>
              )}
              {(progresoCopia || preparandoCopia) && (
                <>
                  <div className="separador" />
                  <p className="fila text-zinc-500" role="status" data-testid="progreso-copia">
                    {progresoCopia ?? (copiaToda as string)}
                  </p>
                </>
              )}
            </div>
            {parteCopia > 1 && (
              <p className="pie-grupo" data-testid="falta-copia">
                Lo importante ya está guardado. {copiaToda && !preparandoCopia && copiaToda.sinCopiar ? `Después de esta parte quedarán ${plural(copiaToda.sinCopiar, 'estado', 'estados')}.` : 'Faltan estados, que van en otros ficheros.'} Si lo dejas aquí, irán en la copia siguiente.
              </p>
            )}
            <p className="pie-grupo">Todo lo tuyo: partidas y estados guardados, tiempo jugado, diario y notas, juegos de fuera de la app, el plan de cada año, carátulas, trucos, ajustes y la lista de tus juegos. En la hoja que sale, elige «Guardar en Archivos» y una carpeta de iCloud Drive. No lleva los juegos ni las BIOS, que se vuelven a elegir. Con muchos estados, van en varios ficheros y cada copia añade los nuevos: no borres los anteriores. {a.ultimaCopia ? `La última es de ${cuando(a.ultimaCopia).toLowerCase()}.` : 'Aún no has guardado ninguna.'}</p>
            <p className="pie-grupo">Actualizar la app no borra nada de esto; la copia es por si se borra la app o cambias de iPhone. Al recuperarla, elige todos sus ficheros a la vez: sustituye las partidas de los juegos que lleva y no quita nada más.</p>
          </>
        )
      case 'ordenador':
        return <EsteOrdenador />
      case 'windows':
        return <PartidasWindows />
      case 'copias':
        return (
          <>
            <div className="lista" data-testid="copias">
              {copias && copias.length === 0 && <p className="fila text-zinc-500">Todavía ninguna</p>}
              {copias?.map((c, i) => (
                <div key={c.fecha}>
                  {i > 0 && <div className="separador" />}
                  <button className="fila" onClick={() => setCopiaElegida(c)}>
                    <span className="min-w-0 flex-1">
                      <span className="block">{cuando(c.creada)}</span>
                      <span className="block texto-13 text-zinc-500">
                        {MOTIVOS[c.motivo]}, {plural(c.partidas, 'partida', 'partidas')}
                      </span>
                    </span>
                    <ChevronRight size={18} className="text-zinc-400" />
                  </button>
                </div>
              ))}
              <div className="separador" />
              <button className="fila text-acento dark:text-acento-oscuro" onClick={() => void crearAhora()}>
                Crear copia ahora
              </button>
              {!!copias?.length && (
                <>
                  <div className="separador" />
                  <button className="fila text-red-600 dark:text-red-500" onClick={() => void borrarTodas()}>
                    Borrar todas las copias
                  </button>
                </>
              )}
            </div>
            <p className="pie-grupo">Una copia de las partidas al día, en este iPhone, y otra antes de recuperar o restaurar. Se guardan las 7 más recientes.</p>
          </>
        )
      case 'almacenamiento':
        return (
          <>
            <div className="lista">
              <div className="fila justify-between">
                <span>Espacio usado</span>
                <span className="text-zinc-500">{espacio ? tamano(espacio.usado) : 'No disponible'}</span>
              </div>
              <div className="separador" />
              <button className="fila justify-between" disabled={!sobrante} onClick={() => void liberar()}>
                <span className="text-acento dark:text-acento-oscuro">Liberar espacio</span>
                <span className="text-zinc-500">{!sobrante ? 'Calculando…' : sobrante.bytes > 5e6 ? `Unos ${tamano(sobrante.bytes)}` : 'Poco o nada'}</span>
              </button>
              <div className="separador" />
              <button className="fila justify-between" onClick={() => setVerNube(true)}>
                <span>Juegos en iCloud</span>
                <span className="flex items-center gap-1 text-zinc-500">
                  {ocupacion ? ocupacion.juegos.filter((o) => o.juego.enNube).length || 'Ninguno' : ''}
                  <ChevronRight size={18} className="text-zinc-400" />
                </span>
              </button>
              {papelera > 0 && (
                <>
                  <div className="separador" />
                  <button className="fila justify-between" onClick={() => void vaciarBorrados()}>
                    <span>Estados borrados hace poco</span>
                    <span className="text-zinc-500">{tamano(papelera)}</span>
                  </button>
                </>
              )}
              {!!ocupacion?.sinJuego.length && (
                <>
                  <div className="separador" />
                  <button className="fila justify-between" onClick={() => setVerQuitados(true)}>
                    <span>Juegos quitados</span>
                    <span className="flex items-center gap-1 text-zinc-500">
                      {tamano(ocupacion.sinJuego.reduce((s, q) => s + q.bytes, 0))}
                      <ChevronRight size={18} className="text-zinc-400" />
                    </span>
                  </button>
                </>
              )}
              <div className="separador" />
              <div className="fila justify-between">
                <span>Datos protegidos</span>
                {persistente ? (
                  <span className="text-zinc-500">Sí</span>
                ) : (
                  <button className="boton-texto" onClick={() => void proteger()}>
                    Proteger
                  </button>
                )}
              </div>
            </div>
            <p className="pie-grupo">«Liberar espacio» devuelve al iPhone lo que ocupaban los estados y juegos que ya has borrado.{ocupacion?.sinJuego.length ? ' De los juegos quitados se conservan la partida y los estados, por si los vuelves a añadir.' : ''}</p>
            <p className="pie-grupo">Instala la app en la pantalla de inicio (Compartir, Añadir a pantalla de inicio): así Safari no borra los datos aunque pases semanas sin jugar.</p>

            <p className="cabecera-grupo mt-8">Por juego</p>
            <div className="lista" data-testid="ocupacion">
              {!ocupacion && <p className="fila text-zinc-500">Calculando…</p>}
              {ocupacion?.juegos.length === 0 && <p className="fila text-zinc-500">Ningún juego</p>}
              {ocupacion?.juegos.map((o, i) => (
                <div key={o.juego.id}>
                  {i > 0 && <div className="separador" />}
                  <button className="fila gap-3" onClick={() => setOcupacionElegida(o)} aria-label={`${o.juego.nombre}, ${SISTEMAS[o.juego.sistema].nombre}, ${tamano(o.total)}`}>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{o.juego.nombre}</span>
                      <span className="block texto-13 text-zinc-500">
                        {SISTEMAS[o.juego.sistema].nombre}
                        {o.juego.enNube ? ', en iCloud' : ''}
                        {o.estados ? `, ${plural(o.estados, 'estado', 'estados')}` : ''}
                      </span>
                    </span>
                    <span className="text-zinc-500">{tamano(o.total)}</span>
                    <ChevronRight size={18} className="text-zinc-400" />
                  </button>
                </div>
              ))}
            </div>
            <p className="pie-grupo">Lo que ocupa cada juego: el juego, sus estados guardados y su partida.</p>
          </>
        )
      case 'aspecto':
        return (
          <>
            <div className="lista">
              <div className="fila flex-col items-stretch gap-2 py-3">
                <span>Tema</span>
                <Segmentado
                  etiqueta="Tema"
                  valor={a.tema}
                  opciones={[
                    ['auto', 'Automático'],
                    ['claro', 'Claro'],
                    ['oscuro', 'Oscuro'],
                  ]}
                  alCambiar={(v) => cambiar({ tema: v })}
                />
              </div>
            </div>
            <p className="pie-grupo">Colores de las pantallas de la app. Los del juego se eligen en Temas del juego.</p>
            <div className="lista mt-5">
              <div className="fila justify-between">
                <span>Tamaño de letra del iPhone</span>
                <Interruptor
                  etiqueta="Tamaño de letra del iPhone"
                  activo={a.letraIphone !== false}
                  alCambiar={(v) => {
                    cambiar({ letraIphone: v })
                    aplicarLetra(v)
                  }}
                />
              </div>
            </div>
            <p className="pie-grupo">La app usa el tamaño que tengas en Ajustes del iPhone, Pantalla y brillo, Tamaño del texto. Los botones del juego no cambian.</p>
          </>
        )
      case 'registro':
        return (
          <>
            <div className="lista">
              <button className="fila" onClick={() => setVerRegistro(true)}>
                <span className="flex-1 text-acento dark:text-acento-oscuro">Ver registro</span>
                <span className="text-zinc-500">{entradas}</span>
                <ChevronRight size={18} className="text-zinc-400" />
              </button>
              <div className="separador" />
              <button className="fila text-acento dark:text-acento-oscuro" onClick={() => void enviarUltimaPartida()}>
                Enviar la última partida
              </button>
              <div className="separador" />
              <button className="fila text-acento dark:text-acento-oscuro" onClick={() => void copiarRegistro()}>
                Copiar registro
              </button>
              {entradas > 0 && (
                <>
                  <div className="separador" />
                  <button className="fila text-red-600 dark:text-red-500" onClick={() => void borrarElRegistro()}>
                    Borrar registro
                  </button>
                </>
              )}
            </div>
            <p className="pie-grupo">Si algo falla, envía la última partida (o copia el registro entero) y pégalo en el chat. No lleva nombres de juegos ni partidas.</p>
          </>
        )
      case 'recomendar':
        return <ParaRecomendar />
      case 'n3ds':
        return <DatosN3ds />
      case 'vita':
        return <DatosVita />
      case 'comprobacion':
        return <Comprobacion recuentos={recuentos} />
      case 'acerca':
        return (
          <>
            <div className="lista">
              <div className="fila justify-between">
                <span>Versión</span>
                <span className="text-zinc-500">{APP_VERSION}</span>
              </div>
              <div className="separador" />
              <button className="fila" onClick={() => void abrirNovedades()}>
                <span className="flex-1 text-acento dark:text-acento-oscuro">Novedades</span>
                <ChevronRight size={18} className="text-zinc-400" />
              </button>
              <div className="separador" />
              {actualizacionPendiente ? (
                <button className="fila font-semibold text-acento dark:text-acento-oscuro" onClick={aplicarActualizacion}>
                  Actualizar a la versión nueva
                </button>
              ) : (
                <button className="fila text-acento dark:text-acento-oscuro" disabled={buscando} onClick={() => void buscar()}>
                  {buscando ? 'Buscando…' : 'Buscar actualización'}
                </button>
              )}
            </div>
            {!EN_ORDENADOR && (
              <>
            <div className="lista mt-6">
              <div className="fila justify-between">
                <span>Emulación en un hilo aparte</span>
                <Interruptor etiqueta="Emulación en un hilo aparte" activo={a.emulacionEnHilo !== false} alCambiar={(v) => cambiar({ emulacionEnHilo: v })} />
              </div>
            </div>
            <p className="pie-grupo">Déjalo activado: el juego va en su propio hilo y no compite con la app. Desactívalo solo si un juego no se ve o va peor que antes; vuelve a ir como hasta la versión 0.30. Cuenta al abrir el siguiente juego.</p>
              </>
            )}
            <p className="cabecera-grupo mt-6">Núcleos de emulación</p>
            <div className="lista">
              {NUCLEOS.map(([consolas, nombre, licencia, url], i) => (
                <div key={nombre}>
                  {i > 0 && <div className="separador" />}
                  <Enlace className="fila justify-between gap-3" href={url}>
                    <span className="min-w-0">
                      <span className="block">{nombre}</span>
                      <span className="block texto-13 text-zinc-500">{consolas}</span>
                    </span>
                    <span className="shrink-0 text-zinc-500">{licencia}</span>
                  </Enlace>
                </div>
              ))}
              <div className="separador" />
              <Enlace className="fila justify-between" href="https://github.com/libretro-thumbnails/libretro-thumbnails">
                <span>Carátulas</span>
                <span className="text-zinc-500">libretro-thumbnails</span>
              </Enlace>
              <div className="separador" />
              <Enlace className="fila justify-between gap-3" href="https://github.com/libretro/retroarch-assets">
                <span className="min-w-0">
                  <span className="block">Iconos de las consolas</span>
                  <span className="block texto-13 text-zinc-500">Tema Systematic, de baxysquare y colaboradores</span>
                </span>
                <span className="shrink-0 text-zinc-500">CC BY 4.0</span>
              </Enlace>
              <div className="separador" />
              <Enlace className="fila justify-between gap-3" href="https://github.com/dolphin-emu/dolphin/tree/master/Data/Sys/GC">
                <span className="min-w-0">
                  <span className="block">Letra del sistema de GameCube</span>
                  <span className="block texto-13 text-zinc-500">De Dolphin, basada en Droid Sans de Google</span>
                </span>
                <span className="shrink-0 text-zinc-500">Apache 2.0</span>
              </Enlace>
              <div className="separador" />
              <Enlace className="fila justify-between gap-3" href="https://github.com/GPUOpen-Effects/FidelityFX-FSR">
                <span className="min-w-0">
                  <span className="block">Escalado de la imagen</span>
                  <span className="block texto-13 text-zinc-500">FidelityFX Super Resolution 1.0, de AMD</span>
                </span>
                <span className="shrink-0 text-zinc-500">MIT</span>
              </Enlace>
              <div className="separador" />
              <Enlace className="fila justify-between" href="https://github.com/libretro/libretro-database">
                <span>Trucos</span>
                <span className="text-zinc-500">libretro-database, CC BY-SA 4.0</span>
              </Enlace>
              {EN_ORDENADOR && (
                <>
                  <div className="separador" />
                  <Enlace className="fila justify-between" href="https://github.com/libsdl-org/SDL">
                    <span>Mandos por Bluetooth</span>
                    <span className="text-zinc-500">SDL 3, zlib</span>
                  </Enlace>
                </>
              )}
            </div>
            <p className="pie-grupo">La app no incluye juegos ni BIOS. Usa copias de tus propios cartuchos.</p>
          </>
        )
    }
  }

  return (
    <>
        <div ref={pantalla} className={`lista-ajustes min-h-dvh bg-[#F2F2F7] dark:bg-black ${saliendo ? 'apartado-vuelve' : apartado ? 'oculto-detras' : ''}`}>
          <div className="mx-auto max-w-lg px-4" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 32px)' }}>
            {cabecera('Ajustes', 'Consolas', alVolver)}
            {GRUPOS.map((grupo, g) => (
              <div key={g} className={`lista ${g > 0 ? 'mt-8' : ''}`}>
                {grupo.map((ap, i) => {
                  const { titulo, icono: Icono, color, valor } = APARTADOS[ap]
                  return (
                    <div key={ap}>
                      {i > 0 && <div className="separador ml-[52px]" />}
                      <button className="fila gap-3" onClick={() => abrirApartado(ap)}>
                        <span className="grid size-[29px] shrink-0 place-items-center rounded-[7px] text-white" style={{ background: color }} aria-hidden>
                          <Icono size={18} strokeWidth={2} />
                        </span>
                        <span className="min-w-0 flex-1 truncate letra-grande:whitespace-normal">{titulo}</span>
                        {valor && <span className="shrink-0 text-zinc-500">{valor}</span>}
                        <ChevronRight size={18} className="shrink-0 text-zinc-400" />
                      </button>
                    </div>
                  )
                })}
              </div>
            ))}
          </div>
        </div>
      {apartado && (
        <PaginaApartado key={apartado} saliendo={saliendo} alVolverDeslizando={cerrarDeslizando} fondo={fondoApartado}>
          {cabecera(APARTADOS[apartado].titulo, 'Ajustes', cerrarApartado)}
          {contenido(apartado)}
        </PaginaApartado>
      )}
      <input ref={selector} type="file" multiple className="hidden" data-testid="selector-copia" onChange={(e) => void alElegirCopia(e.target.files)} />

      <SelectorTema sistema={temaDe} alCerrar={() => setTemaDe(null)} />

      <Hoja abierta={!!copiaElegida} alCerrar={() => setCopiaElegida(null)} titulo={copiaElegida ? `Copia ${cuando(copiaElegida.creada)}` : undefined}>
        {copiaElegida && (
          <div className="lista">
            <button className="fila text-acento dark:text-acento-oscuro" onClick={() => void restaurar(copiaElegida)}>
              Restaurar esta copia
            </button>
            <div className="separador" />
            <button className="fila text-red-600 dark:text-red-500" onClick={() => void borrarUna(copiaElegida)}>
              Borrar esta copia
            </button>
          </div>
        )}
      </Hoja>

      <Hoja abierta={!!ocupacionElegida} alCerrar={() => setOcupacionElegida(null)} titulo={ocupacionElegida?.juego.nombre}>
        {ocupacionElegida && (
          <>
            <div className="lista" data-testid="ocupacion-juego">
              <div className="fila justify-between">
                <span>{ocupacionElegida.juego.disco ? 'Disco' : 'Juego'}</span>
                <span className="text-zinc-500">{ocupacionElegida.juego.enNube ? 'En iCloud' : tamano(ocupacionElegida.bytesJuego)}</span>
              </div>
              {ocupacionElegida.bytesTraduccion > 0 && (
                <>
                  <div className="separador" />
                  <div className="fila justify-between">
                    <span>Traducción</span>
                    <span className="text-zinc-500">{tamano(ocupacionElegida.bytesTraduccion)}</span>
                  </div>
                </>
              )}
              {ocupacionElegida.bytesTexturas > 0 && (
                <>
                  <div className="separador" />
                  <div className="fila justify-between">
                    <span>Texturas en HD</span>
                    <span className="text-zinc-500">{tamano(ocupacionElegida.bytesTexturas)}</span>
                  </div>
                </>
              )}
              <div className="separador" />
              <div className="fila justify-between">
                <span>Estados guardados</span>
                <span className="text-zinc-500">{ocupacionElegida.estados ? `${plural(ocupacionElegida.estados, 'estado', 'estados')}, ${tamano(ocupacionElegida.bytesEstados)}` : 'Ninguno'}</span>
              </div>
              <div className="separador" />
              <div className="fila justify-between">
                <span>Partida</span>
                <span className="text-zinc-500">{ocupacionElegida.bytesPartida ? tamano(ocupacionElegida.bytesPartida) : 'Ninguna'}</span>
              </div>
            </div>
            {!ocupacionElegida.juego.enNube && (
              <>
                <div className="lista mt-6">
                  <button className="fila text-acento dark:text-acento-oscuro" onClick={() => setPasarNube(ocupacionElegida.juego)}>
                    Pasar a iCloud
                  </button>
                </div>
                <p className="pie-grupo">El juego sigue en la biblioteca y su fichero se queda en Archivos. La partida y los estados se quedan aquí.</p>
              </>
            )}
            <div className="lista mt-6">
              {ocupacionElegida.estados > 0 && (
                <>
                  <button className="fila text-red-600 dark:text-red-500" onClick={() => void borrarEstadosDeJuego(ocupacionElegida)}>
                    Borrar los estados guardados
                  </button>
                  <div className="separador" />
                </>
              )}
              <button className="fila text-red-600 dark:text-red-500" onClick={() => void quitarJuegoDeAqui(ocupacionElegida)}>
                Quitar de la biblioteca
              </button>
            </div>
            <p className="pie-grupo">Quitar el juego conserva su partida y sus estados: si lo vuelves a añadir, los encuentra.</p>
          </>
        )}
      </Hoja>

      <HojaNube abierta={verNube} alCerrar={() => setVerNube(false)} alCambiar={calcularOcupacion} />
      <HojaPasar
        juego={pasarNube}
        alCerrar={() => setPasarNube(null)}
        alCambiar={async (j) => {
          if (j.enNube) setOcupacionElegida(null)
          await calcularOcupacion()
        }}
      />

      <Hoja abierta={verQuitados} alCerrar={() => setVerQuitados(false)} titulo="Juegos quitados">
        <div className="lista" data-testid="juegos-quitados">
          {ocupacion?.sinJuego.map((q, i) => (
            <div key={q.id}>
              {i > 0 && <div className="separador" />}
              <button className="fila gap-3" onClick={() => void borrarQuitados([q])}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{q.nombre ?? 'Juego sin nombre'}</span>
                  <span className="block texto-13 text-zinc-500">
                    {[q.sistema && SISTEMAS[q.sistema]?.nombre, q.hayPartida && 'partida', q.estados && plural(q.estados, 'estado', 'estados')].filter(Boolean).join(', ')}
                  </span>
                </span>
                <span className="text-zinc-500">{tamano(q.bytes)}</span>
              </button>
            </div>
          ))}
        </div>
        <p className="pie-grupo">Toca uno para borrar solo lo suyo. Si vuelves a añadir el juego, encuentra lo que siga aquí.</p>
        {(ocupacion?.sinJuego.length ?? 0) > 1 && (
          <div className="lista mt-6">
            <button className="fila text-red-600 dark:text-red-500" onClick={() => void borrarQuitados(ocupacion!.sinJuego)}>
              Borrar todo
            </button>
          </div>
        )}
      </Hoja>

      {liberando &&
        createPortal(
          <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 px-8" role="alertdialog" aria-label="Liberando espacio">
            <div className="w-full max-w-xs rounded-2xl bg-white p-5 text-center dark:bg-zinc-900">
              <p className="texto-17 font-semibold">Liberando espacio</p>
              <p className="mt-1 texto-15 text-zinc-500">{liberando}</p>
              <p className="mt-3 texto-13 text-zinc-500">No cierres la app hasta que termine.</p>
            </div>
          </div>,
          document.body,
        )}

      <Hoja abierta={verRegistro} alCerrar={() => setVerRegistro(false)} titulo={`Registro (${entradas})`}>
        <textarea
          readOnly
          value={verRegistro ? textoRegistro() : ''}
          className="h-[50dvh] w-full resize-none rounded-xl bg-white p-3 font-mono texto-12 leading-snug dark:bg-zinc-900"
          style={{ fontSize: 12 }}
          aria-label="Registro"
        />
        <div className="mt-3 grid grid-cols-3 gap-2">
          <button className="boton-lleno texto-15" onClick={() => void copiarRegistro()}>
            Copiar
          </button>
          <button className="boton-lleno texto-15" disabled={typeof navigator.share !== 'function'} onClick={() => void compartirRegistro()}>
            Compartir
          </button>
          <button className="boton-lleno bg-red-600 texto-15 dark:bg-red-600" disabled={!entradas} onClick={() => void borrarElRegistro()}>
            Borrar
          </button>
        </div>
      </Hoja>

      <Hoja abierta={!!novedades} alCerrar={() => setNovedades(null)} titulo="Novedades">
        {novedades?.map((n) => (
          <div key={n.version} className="mb-4">
            <p className="cabecera-grupo">
              Versión {n.version}, {n.fecha}
              {n.version === APP_VERSION ? ' (instalada)' : ''}
            </p>
            <ul className="lista list-none px-4 py-2 texto-15">
              {n.cambios.map((c) => (
                <li key={c} className="py-1">
                  {c}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </Hoja>
    </>
  )
}
