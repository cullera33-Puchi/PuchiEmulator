/**
 * Pantalla de juego a pantalla completa, en vertical u horizontal (la distribución la decide el CSS
 * según la orientación). El menú pausa el juego; al pasar la app a segundo plano también se pausa y
 * se guarda todo.
 */
import { BatteryMedium, History, LocateFixed, BedDouble, BookOpen, Check, ChevronRight, Disc, RotateCw, Wind, FastForward, Pencil, FolderOpen, Gamepad2, Menu, Monitor, Moon, NotebookPen, Palette, Play, Rewind, RotateCcw, Save, Upload, Volume1, Volume2, VolumeX, X, ScrollText, Sparkles, Camera, Share, FileCode, Gauge, Turtle, ArrowUpDown, Trash2, Tv } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BorrarEstados, elegibles } from '../componentes/BorrarEstados'
import { EstadosBorrados } from '../componentes/EstadosBorrados'
import { CapturaEstado } from '../componentes/CapturaEstado'
import { Mando } from '../componentes/Mando'
import { Hoja, Interruptor, Segmentado, useInterfaz } from '../componentes/Interfaz'
import { clavePsx, etiquetaFactor, factor3ds, factorDc, factorGc, factorPs2, OPCION_RESOLUCION_GC, OPCION_RESOLUCION_PS2, OPCION_RESOLUCION_PSP, OPCION_RESOLUCION_3DS, OPCION_SEGUNDA_3DS, OPCION_OJO_3DS, valorOjo3ds, segunda3ds, valorSegunda3ds, factorPsp, medidaPsp, medidaN64, OPCION_TRADUCTOR_N64, OPCION_TRADUCTOR_NDS, opciones3ds, opcionesDibujoN64, opcionesDc, opcionesGc, opcionesPsp, opcionesPsx, reduccionPsx } from '../lib/resolucion'
import { escalaMaxima } from '../lib/texturasPsp'
import { bit, TECLAS } from '../emulador/botones'
import { cargaAutoFallida, MANDO_DUALSHOCK, MANDO_SEIS, olvidarCargaAuto, Sesion, type EventoMando, type TiempoSesion } from '../emulador/sesion'
import { usandoMando, useNavegarConMando } from '../lib/navegarMando'
import { ponerUso } from '../lib/usoMando'
import { altavoz } from '../emulador/audio'
import { aplicarTema, cambiarAjustes, COLOR_NOCHE, leerAjustes, useAjustes } from '../lib/ajustes'
import { NOMBRE_BIOS_DC, NOMBRE_BIOS_SATURN, nombreBiosPsx } from '../lib/bios'
import { ficherosMcd, MCD_NO_CARGA } from '../lib/megacd'
import { EfectoRetro } from '../componentes/EfectoRetro'
import { conRetro, tipoRetro } from '../lib/retro'
import { ANCHO_PANORAMICO, OPCION_PANORAMICO_GC, opcionesPanoramicoN64, panoramicoDe } from '../lib/panoramico'
import { conMejora, OPCION_MEJORA, siempreSuave, textoImagenReal, valorMejora } from '../lib/mejora'
import { apartarAutos } from '../lib/apartar'
import { esDeNew3ds, OPCION_NEW3DS } from '../lib/consola3ds'
import { contarPapelera, hayEstado, leerEstado, modificarJuego, leerBiosDc, leerBiosPsx, leerBiosSaturn, leerJuego, leerTrucos, RANURAS_USUARIO, renombrarEstado, resumenEstados, type Ranura, type ResumenEstado } from '../lib/almacen'
import { cuando, plural, tamano } from '../lib/formato'
import { capturaDibujo } from '../lib/capturaPsx'
import { compartirFichero, compartirFicheros, enZip, partirZip, prepararEstadosPorPartes, sellarFecha } from '../lib/copias'
import { APP_VERSION } from '../lib/version'
import { conLibCrypt } from '../lib/libcrypt'
import { limiteTapaPx } from '../lib/tapa'
import { mantenerEncendida, teleDe } from '../lib/tele'
import { listaDeDiscos, nombreSbiPbp, tieneSbi } from '../lib/discos'
import { conPrestado, ficheroDelJuego, romDeJuego, siguePrestado } from '../lib/prestados'
import { conDibujoAparteGc, ErrorDiscoGc, extraerCodigo } from '../lib/discoGc'
import { duracion } from '../lib/estadisticas'
import { enviarTexto, registrar, textoRegistro } from '../lib/registro'
import { cambioDePlano, juegoAbierto, juegoCerrado } from '../lib/cierreApp'
import { olvidarRastroGc, sinModulosGc } from '../lib/cierreGc'
import { admiteSeis, serieN64, SISTEMAS, type Sistema } from '../lib/sistemas'
import { NO_ABRE, nucleoPreparado } from '../emulador/nucleo'
import { preparadoEnHilo } from '../emulador/conexion'
import { paletaPara, temaPara } from '../lib/temas'
import { SelectorTema } from '../componentes/SelectorTema'
import { EditorNotas } from '../componentes/Notas'
import { ContadorFps } from '../componentes/ContadorFps'
import { Trucos } from '../componentes/Trucos'
import { tieneTrucos } from '../lib/trucos'
import { AjustesMando, ESCALAS } from '../componentes/AjustesMando'
import { useVolante } from '../componentes/VolanteIPhone'
import { volante } from '../emulador/volante'
import { AjustesPantalla } from '../componentes/AjustesPantalla'
import { JugarEnLaTele } from '../componentes/JugarEnLaTele'
import { EditorMando } from '../componentes/EditorMando'
import { estiloPieza, type ClaveDisposicion, type DisposicionPiezas, type Orientacion, type Pieza } from '../lib/disposicionMando'
import { anotarModelo, mandoConectado, modeloDe, nombreEnConsola, repartoDe, soloImagenCon } from '../lib/mandoFisico'
import { ahorroCalorDe, bitCorrer, botonesCara, cambiarMandoJuego, claveImagen, conLapiz, controlesDe, extrasJrpg, mandoDe, mascaraTurbo, opcionesPs2 } from '../lib/mandoJuego'
import { disposicionSola, cambiaPrincipal, dosPantallas, esLibro, opcionesPantallas3ds, pasosDe, siguientePaso, alPasar, zonaTactil, type Pantallas3ds, type PantallasDS, type PrincipalDS } from '../emulador/pantallasDS'
import type { PuntoLapiz } from '../emulador/lapizMando'
import { siguienteVelocidad, textoVelocidad, VELOCIDADES, type Velocidad } from '../emulador/velocidad'
import { MiniaturaDS } from '../componentes/MiniaturaDS'
import { useTexturasHd } from '../componentes/TexturasHd'
import { admiteParches, consolaDePack } from '../lib/packsTexturas'
import { alAbrir } from '../lib/biblioteca'
import { ficherosNeoGeo, pruebasNeoGeo } from '../lib/neogeo'
import { estadoSueno, MINUTOS_SUENO, textoRestante } from '../lib/sueno'

interface Props {
  id: string
  reanudar: boolean
  /** Estado guardado con el que abrir (v0.86.0), elegido en las opciones del juego */
  cargar?: Ranura
  alSalir: () => void
}


/**
 * Para las pruebas (v0.81.14): «puchiemulator-gc-tr-aparte» en localStorage pasa la traducción de GameCube a este
 * hilo («no») o simula un hilo del traductor que no arranca («roto»)
 */
function pruebaTraductorGc(): Record<string, string> {
  try {
    const v = localStorage.getItem('puchiemulator-gc-tr-aparte')
    return v === 'no' || v === 'roto' ? { 'gc-tr-aparte': v } : {}
  } catch {
    return {}
  }
}

/** Los atajos se explican las tres primeras veces con cada mando (v0.95.0; antes, en cada juego): están en Menú, Mando */
function explicarAtajos(): boolean {
  const clave = 'puchiemulator-atajos-explicados'
  try {
    const modelo = leerAjustes().mandoFisico?.modelo ?? ''
    const { de, n } = JSON.parse(localStorage.getItem(clave) ?? '{}') as { de?: string; n?: number }
    const veces = de === modelo ? (n ?? 0) : 0
    if (veces >= 3) return false
    localStorage.setItem(clave, JSON.stringify({ de: modelo, n: veces + 1 }))
  } catch {
    // sin localStorage: se explican
  }
  return true
}

export function Juego({ id, reanudar, cargar, alSalir }: Props) {
  const ajustes = useAjustes()
  const { avisar, confirmar, quitarAviso } = useInterfaz()
  // Al entrar, fuera el aviso de la biblioteca (v0.46.0): su «Deshacer» (de importar una partida, de quitar
  // un juego) no vale con el juego en marcha, que pisaría lo deshecho al guardar
  useEffect(() => quitarAviso(), [quitarAviso])
  const lienzo = useRef<HTMLCanvasElement>(null)
  const zona = useRef<HTMLDivElement>(null)
  const imagen = useRef<HTMLSpanElement>(null)
  const sesion = useRef<Sesion | null>(null)
  // Reabrir con otra resolución o dibujo (v0.51.2): el estado del momento, lo que se abrió y cuántas veces
  const [reapertura, setReapertura] = useState(0)
  const estadoReabrir = useRef<{ datos: ArrayBuffer; sesion?: TiempoSesion } | null>(null)
  /** Con qué se abrió el juego: la clave de la imagen y si va con el dibujo rápido de N64 */
  const abiertoCon = useRef<{ sistema: Sistema; serie?: string; clave: string; rapido: boolean } | null>(null)
  // Pack de texturas en HD puesto con el juego abierto (PSP, v0.100.0; PlayStation, v0.104.0): al cerrar el menú se reabre en el mismo punto
  const [packNuevo, setPackNuevo] = useState<Awaited<ReturnType<typeof leerJuego>>>()
  const texturasHd = useTexturasHd((j) => {
    setPackNuevo(j)
    if (abiertoCon.current) abiertoCon.current = { ...abiertoCon.current, clave: 'otro pack' }
    if (controlesDe(ajustesRef.current, id).texturasPsp === 'no') cambiarMandoJuego(id, { texturasPsp: 'ajustadas' })
  }, true)
  /** Mientras se reabre (v0.51.8): un segundo «Seguir» reanudaba la sesión vieja bajo «Cargando…» */
  const reabriendo = useRef(false)
  /** La próxima apertura, sin el punto donde se dejó (v0.113.0) */
  const sinPunto = useRef(false)
  // Nintendo 3DS (v0.220.0): abierta como New 3DS porque lo ha elegido el usuario
  const new3dsAbierta = useRef(false)
  const [nombre, setNombre] = useState('')
  const [hombros, setHombros] = useState(false)
  const [cuatro, setCuatro] = useState(false)
  const [conRebobinado, setConRebobinado] = useState(false)
  const [esTactil, setEsTactil] = useState(false)
  const [nativo, setNativo] = useState({ ancho: 240, alto: 160 })
  /** Lo que ocupa la imagen, en puntos de la pantalla (v0.126.0) */
  const [enPantalla, setEnPantalla] = useState({ ancho: 0, alto: 0 })
  const [error, setError] = useState<string | null>(null)
  const errorRef = useRef(error)
  errorRef.current = error
  const [cargando, setCargando] = useState(true)
  const [menu, setMenu] = useState(false)
  const [pausaFondo, setPausaFondo] = useState(false)
  // Por qué está en pausa: al pasar a segundo plano o por no tocar nada
  const [motivoPausa, setMotivoPausa] = useState<'fondo' | 'inactividad'>('fondo')
  // Temporizador de sueño (v0.19.0): hora a la que se para y si ya se ha avisado
  const [finSueno, setFinSueno] = useState<number | null>(null)
  /** Minutos elegidos en el temporizador, para marcarlos en la hoja */
  const [minutosSueno, setMinutosSueno] = useState<number | null>(null)
  const avisadoSueno = useRef(false)
  const [hora, setHora] = useState(() => Date.now())
  const [dormir, setDormir] = useState(false)
  const dormirRef = useRef(dormir)
  dormirRef.current = dormir
  const [verSueno, setVerSueno] = useState(false)
  // Varios discos (PlayStation, v0.38.0): cuántos hay y cuál está puesto; se lee al abrir el menú
  const [discos, setDiscos] = useState<{ total: number; actual: number } | null>(null)
  const [verDiscos, setVerDiscos] = useState(false)
  const [saliendo, setSaliendo] = useState(false)

  // DS: soplar al micrófono (mientras se mantiene) y la tapa cerrada (v0.20.0)
  const [soplando, setSoplando] = useState(false)
  // Botones movibles (v0.20.0): orientación actual y, mientras se edita, el borrador
  const [orientacionIPhone, setOrientacion] = useState<Orientacion>(() => (matchMedia('(orientation: landscape)').matches ? 'horizontal' : 'vertical'))
  // Girada (v0.22.0): con el iPhone en vertical, el juego se coloca como en horizontal
  const girada = ajustes.girarPantalla !== 'no' && orientacionIPhone === 'vertical'
  const orientacion: Orientacion = girada ? 'horizontal' : orientacionIPhone
  const [borrador, setBorrador] = useState<{ orientacion: ClaveDisposicion; piezas: DisposicionPiezas } | null>(null)
  const [tapaCerrada, setTapaCerrada] = useState(false)
  const [estados, setEstados] = useState<ResumenEstado[] | null>(null)
  const [verEstados, setVerEstados] = useState(false)
  const [borrandoEstados, setBorrandoEstados] = useState(false)
  // La papelera de estados (v0.233.0)
  const [borrados, setBorrados] = useState(0)
  const [viendoBorrados, setViendoBorrados] = useState(false)
  const [velocidad, setVelocidad] = useState<Velocidad>(1)
  const [rebobinando, setRebobinando] = useState(false)
  const [hayRapido, setHayRapido] = useState(false)
  const [sistema, setSistema] = useState<Sistema>('gba')
  const [verTemas, setVerTemas] = useState(false)
  const [verMando, setVerMando] = useState(false)
  const [verPantalla, setVerPantalla] = useState(false)
  const [verTele, setVerTele] = useState(false)
  const [verNotas, setVerNotas] = useState(false)
  // Trucos (v0.48.0): la hoja y cuántos hay puestos
  const [verTrucos, setVerTrucos] = useState(false)
  const [trucosPuestos, setTrucosPuestos] = useState(0)
  const tema = temaPara(sistema, ajustes.temas[sistema])
  // Mando de este juego (modo JRPG) y correr fijo
  const mando = mandoDe(ajustes.mandos, id, sistema)
  // PlayStation 2 (v0.59.0) y GameCube: las dos palancas siempre, junto a la cruceta
  const palancasPsx = (!!SISTEMAS[sistema].psx && mando.palancas) || !!SISTEMAS[sistema].ps2 || !!SISTEMAS[sistema].gc || !!SISTEMAS[sistema].dc || !!SISTEMAS[sistema].psp || !!SISTEMAS[sistema].n3ds || !!SISTEMAS[sistema].vita
  const esMgba = SISTEMAS[sistema].nucleo === 'mgba'
  // Al activar o quitar las palancas con el juego abierto, el mando cambia en marcha (v0.38.0)
  useEffect(() => {
    void sesion.current?.ponerPalancasPsx(palancasPsx)
  }, [palancasPsx])
  // Mega Drive (v0.52.2): el mando de seis botones también cambia en marcha
  const seisBotones = admiteSeis(sistema) && mando.seis && !mando.jrpg
  useEffect(() => {
    void sesion.current?.ponerSeisBotones(admiteSeis(sistema) && mando.seis)
  }, [sistema, mando.seis])
  // Pantalla y botones de este juego (los suyos o los generales)
  const controles = controlesDe(ajustes, id)
  // Efecto retro (v0.205.0): cambiarlo con el juego abierto queda en el registro; «Juego abierto» solo dice el de al abrir
  const retro = controles.retro && conRetro(sistema)
  const retroAnotado = useRef<boolean | null>(null)
  useEffect(() => {
    if (retroAnotado.current !== null && retroAnotado.current !== retro) registrar('info', 'Efecto retro cambiado', { retro })
    retroAnotado.current = retro
  }, [retro])
  // Pantallas de DS (v0.17.0): en «libro», la columna de botones del modo una mano, en el lado libre
  // Las de 3DS (v0.89.0) las coloca el núcleo en su lienzo (`ponerPantallas3ds`); aquí, para el mando y los estilos
  // Qué mando es (v0.91.0) y qué hace cada botón en este juego. El Kishi y los que se enganchan al iPhone, con
  // la imagen sola: sin botones ni menú encima
  const modelo = useMemo(() => modeloDe(ajustes.mandoFisico?.modelo), [ajustes.mandoFisico?.modelo])
  const [hayMando, setHayMando] = useState(() => !!mandoConectado())
  // Con el mando enganchado, el iPhone va en horizontal y una pantalla encima de otra quedan pequeñas: si no se ha
  // elegido otra cosa, la DS va lado a lado y la 3DS, con «Intermedia» (v0.186.0; antes, «Grande y pequeña»)
  const enganchado = hayMando && orientacionIPhone === 'horizontal' && soloImagenCon(ajustes.mandoFisico?.soloImagen, modelo)
  const propias = ajustes.mandos[id]
  const pantallas =
    sistema === 'nds'
      ? (propias?.pantallasDS ?? disposicionSola(sistema, ajustes.pantallasDS, enganchado))
      : sistema === 'n3ds'
        ? (propias?.pantallas3ds ?? disposicionSola(sistema, ajustes.pantallas3ds, enganchado))
        : 'apiladas'
  const libro = esLibro(pantallas)
  const unaMano = libro || controles.modoMando === 'una-mano'
  const mano = libro ? (pantallas === 'libro-derecha' ? 'izquierda' : 'derecha') : controles.mano
  // En la DS manda la táctil; en la 3DS, la de arriba, que es más grande y donde pasa casi todo
  const principal: PrincipalDS = ajustes.mandos[id]?.principalDS ?? (sistema === 'n3ds' ? 'arriba' : 'abajo')
  const cambiarPrincipal = () => cambiarMandoJuego(id, { principalDS: principal === 'abajo' ? 'arriba' : 'abajo' })
  // La disposición siguiente (v0.187.0), entre las que se hayan elegido para este juego
  const cambiarDisposicion = () => {
    if (!dosPantallas(sistema)) return
    const paso = siguientePaso(pasosDe(sistema, propias?.pasosPantallas, orientacionIPhone === 'horizontal'), pantallas, principal)
    if (paso) cambiarMandoJuego(id, alPasar(sistema, paso, disposicionSola(sistema, sistema === 'nds' ? ajustes.pantallasDS : ajustes.pantallas3ds, enganchado)))
    else avisar('Elige entre qué disposiciones pasar en Menú, Pantalla')
  }
  // El botón de las flechas: con disposiciones elegidas para el juego pasa por ellas; si no, a la otra pantalla
  const conPasos = dosPantallas(sistema) && (propias?.pasosPantallas?.length ?? 0) > 1
  const botonPantallas = conPasos || pantallas === 'una' || (sistema === 'n3ds' && cambiaPrincipal(pantallas))
  const mini = useRef<HTMLCanvasElement>(null)
  const [corriendo, setCorriendo] = useState(false)
  const turbo = mascaraTurbo(ajustes.mandos, id, sistema)
  const ajustesRef = useRef(ajustes)
  ajustesRef.current = ajustes

  // Mientras se colocan los botones, el juego no se reanuda (v0.30.0): ni al volver de segundo plano
  // ni desde el aviso del temporizador
  const editandoRef = useRef(false)
  const seguir = useCallback(() => {
    if (editandoRef.current || reabriendo.current) return
    setMenu(false)
    setVerNotas(false)
    setVerPantalla(false)
    setVerTele(false)
    setVerSueno(false)
    setPausaFondo(false)
    setVerEstados(false)
    // También las hojas de dentro del menú (v0.43.2): si el temporizador de sueño lo cerraba con una
    // abierta, el siguiente toque en Menú abría esa hoja y no el menú
    setVerTemas(false)
    setVerMando(false)
    setVerDiscos(false)
    setVerTrucos(false)
    const s = sesion.current
    // La resolución o el dibujo han cambiado con el juego abierto (v0.51.2): se reabre con la opción
    // nueva y sigue en el mismo punto
    const abierto = abiertoCon.current
    if (s && abierto && claveImagen(ajustesRef.current, id, abierto.sistema, abierto.serie) !== abierto.clave) {
      reabrirEnElMismoPunto()
      return
    }
    void s?.jugar(ajustesRef.current.sonido, ajustesRef.current.sonarEnSilencio)
  }, [id])

  /** N64 con el dibujo rápido sin ninguna imagen en ese tiempo de juego (v0.51.3) */
  function sinImagenRapido(s: Sesion, ms: number): boolean {
    const abierto = abiertoCon.current
    return !!abierto && abierto.rapido && s.tiempoJugado >= ms && s.imagenesVistas <= 2
  }

  /** Ese juego pasa al dibujo con todos los efectos, para esta vez y las siguientes (v0.51.3) */
  function pasarATodosLosEfectos(s: Sesion) {
    registrar('aviso', 'Dibujo rápido sin imagen: el juego pasa a todos los efectos', { segundos: Math.round(s.tiempoJugado / 1000), imagenes: s.imagenesVistas })
    cambiarMandoJuego(id, { dibujoN64: 'completo' })
  }

  /**
   * Cierra el juego, con su partida guardada, y lo vuelve a abrir desde el principio (PS Vita, v0.94.0; en las demás, si el
   * punto donde se dejó no avanza, v0.113.0)
   */
  function reabrirDesdeElPrincipio() {
    if (reabriendo.current) return
    reabriendo.current = true
    sinPunto.current = true
    abiertoCon.current = null
    sesion.current?.pausar()
    setMenu(false)
    setCargando(true)
    setVelocidad(1)
    setCorriendo(false)
    setReapertura((n) => n + 1)
  }

  /** Cierra el juego y lo vuelve a abrir con los ajustes de ahora, en el mismo punto (v0.51.2) */
  function reabrirEnElMismoPunto() {
    const s = sesion.current
    const abierto = abiertoCon.current
    if (!s || !abierto || reabriendo.current) return
    const ahora = claveImagen(ajustesRef.current, id, abierto.sistema, abierto.serie)
    // Sin el estado del momento, no se reabre (v0.51.8): antes se volvía sin avisar al punto donde se
    // dejó, que podía ser de antes o de otra partida. El juego sigue como estaba y lo nuevo vale la
    // próxima vez que se abra. Tampoco con el juego que parece parado: su estado pisaría el bueno
    const seguirSinReabrir = (motivo: string) => {
      registrar('aviso', 'No se reabre con otra imagen; vale la próxima vez', { sistema: abierto.sistema, motivo })
      reabriendo.current = false
      abiertoCon.current = { ...abierto, clave: ahora, rapido: false }
      setCargando(false)
      avisar('El cambio se aplicará la próxima vez que abras el juego')
      if (!dormirRef.current) void s.jugar(ajustesRef.current.sonido, ajustesRef.current.sonarEnSilencio)
    }
    if (s.pareceParado) return seguirSinReabrir('parado')
    reabriendo.current = true
    abiertoCon.current = null
    s.pausar()
    setCargando(true)
    // Con un límite (v0.51.8): si el motor no contesta, «Cargando…» se quedaba para siempre
    const limite = new Promise<null>((resolver) => setTimeout(() => resolver(null), 8000))
    void Promise.race([s.estadoActual(), limite]).then(async (datos) => {
      if (!datos) return seguirSinReabrir('sin estado')
      // El tiempo jugado sigue en la misma partida de las estadísticas (v0.51.8)
      await s.guardarTiempo()
      estadoReabrir.current = { datos, sesion: s.tiempoSesion }
      registrar('info', 'Juego reabierto con otra imagen', { sistema: abierto.sistema, antes: abierto.clave, ahora, conEstado: true })
      // La sesión nueva empieza a velocidad normal y sin correr (v0.51.8): se veían puestos sin estarlo
      setVelocidad(1)
      setCorriendo(false)
      setReapertura((n) => n + 1)
    }).catch(() => seguirSinReabrir('sin estado'))
  }

  // Dibujo rápido de N64 sin imagen (v0.51.3): algunos juegos no entregan ninguna sin la emulación del
  // framebuffer y la pantalla se queda en negro o parpadea. Si en 3 s de juego (6 hasta la v0.51.4: el
  // usuario cerraba antes) no ha llegado ninguna, ese juego pasa a «Con todos los efectos» y se reabre en
  // el mismo punto
  useEffect(() => {
    if (cargando || sistema !== 'n64') return
    const t = setInterval(() => {
      const s = sesion.current
      const abierto = abiertoCon.current
      if (!s || !abierto || !abierto.rapido || !s.enMarcha || menuRef.current) return
      if (!sinImagenRapido(s, 3000)) return
      clearInterval(t)
      pasarATodosLosEfectos(s)
      avisar('Este juego no se ve con el dibujo rápido: se pasa a «Con todos los efectos»')
      reabrirEnElMismoPunto()
    }, 1000)
    return () => clearInterval(t)
  }, [cargando, sistema, id])

  // Arranque
  useEffect(() => {
    let cancelado = false
    let toque = new AbortController()
    let creada: Sesion | null = null
    // Al reabrir con otra resolución o dibujo (v0.51.2): el estado del momento (sin él, desde la v0.51.8
    // no se reabre)
    const reabrir = estadoReabrir.current
    estadoReabrir.current = null
    const inicial = reabrir?.datos
    const desdeAutoAlAbrir = reanudar && !sinPunto.current
    // «Empezar desde el principio»: tampoco el estado guardado con el que se abrió el juego (v0.115.0)
    const desdeElPrincipio = sinPunto.current
    sinPunto.current = false
    // Mega CD (v0.75.0): para explicar un disco que no carga (casi siempre, por la BIOS de su región)
    let esMcd = false
    ;(async () => {
      try {
        const t0 = performance.now()
        const [ficha, rom, bios, biosSaturn] = await Promise.all([leerJuego(id), romDeJuego(id), leerBiosPsx(), leerBiosSaturn()])
        // Desde iCloud (v0.136.0): el disco es el fichero elegido, sin copiarlo
        const juego = ficha && conPrestado(ficha)
        // Neo Geo (v0.53.0): la BIOS (obligatoria) y, en las versiones de otro juego, el ZIP del original
        const neogeo = juego?.sistema === 'neogeo' ? await ficherosNeoGeo(juego) : undefined
        // Mega CD (v0.75.0): la BIOS del usuario de la región del disco, obligatoria
        esMcd = juego?.sistema === 'mcd'
        const mcd = esMcd && juego ? await ficherosMcd(juego) : undefined
        // Dreamcast (v0.87.0): la BIOS del usuario, opcional
        const biosDc = juego?.sistema === 'dc' ? await leerBiosDc() : undefined
        const msLeer = Math.round(performance.now() - t0)
        const preparado = !!juego && (preparadoEnHilo(SISTEMAS[juego.sistema].nucleo) || nucleoPreparado(SISTEMAS[juego.sistema].nucleo))
        // Los discos (PlayStation) no tienen ROM guardada: los abre el motor desde los ficheros de la app
        if (!juego || (!rom && !juego.disco)) throw new Error('El juego ya no está en la biblioteca.')
        // Nintendo 64 (v0.84.0): el código del cartucho y su revisión, para sus trucos. Antes de abrir: la
        // ROM se va con el hilo del motor
        const serieCartucho = juego.sistema === 'n64' && rom ? serieN64(new Uint8Array(rom as ArrayBuffer | Uint8Array)) : undefined
        if (cancelado) return
        setNombre(juego.nombre)
        setSistema(juego.sistema)
        setHombros(SISTEMAS[juego.sistema].hombros)
        setCuatro(SISTEMAS[juego.sistema].cuatroBotones)
        // Rebobinar, desactivado salvo que se active en los ajustes (v0.37.3)
        setConRebobinado(SISTEMAS[juego.sistema].rebobinado && ajustesRef.current.rebobinado)
        setEsTactil(SISTEMAS[juego.sistema].tactil)
        const temaJuego = temaPara(juego.sistema, ajustesRef.current.temas[juego.sistema])
        // Una sola lectura de los ajustes para las opciones del núcleo y la clave con que se abre (v0.51.8):
        // la clave se calculaba después de abrir, y abrir puede esperar al cierre del anterior
        const alAbrirAjustes = ajustesRef.current
        const c = controlesDe(alAbrirAjustes, juego.id)
        const clave = claveImagen(alAbrirAjustes, juego.id, juego.sistema, juego.serie)
        /*
         * Nintendo 3DS (v0.220.0): sin el lápiz en la palanca derecha, la consola es una New 3DS, que tiene segunda palanca. El punto
         * donde se dejó con la otra no vale: pasa a una ranura y el juego empieza con su partida. Sin ranura libre, sigue con la consola
         * de ese punto
         */
        let new3dsElegida = juego.sistema === 'n3ds' && !juego.new3ds && !mandoDe(alAbrirAjustes.mandos, juego.id, 'n3ds').lapiz
        let deOtraConsola = false
        if (juego.sistema === 'n3ds' && !juego.new3ds && desdeAutoAlAbrir && !inicial) {
          const auto = await leerEstado(juego.id, 'auto')
          if (auto && esDeNew3ds(auto.datos) !== new3dsElegida) {
            if ((await apartarAutos([juego.id], new3dsElegida ? 'Con la 3DS normal' : 'Con la New 3DS')).apartados) deOtraConsola = true
            else new3dsElegida = !new3dsElegida
            registrar('info', 'Punto donde se dejó de otra consola', { new3ds: new3dsElegida, apartado: deOtraConsola })
            avisar(deOtraConsola ? 'Consola cambiada: el juego empieza con su partida, y el punto donde lo dejaste está en sus estados' : 'No queda ninguna ranura libre para el punto donde lo dejaste: el juego sigue con la consola de antes')
          }
        }
        if (cancelado) return
        new3dsAbierta.current = new3dsElegida
        const abrir = (desdeAuto: boolean, estadoInicial?: ArrayBuffer) =>
          Sesion.iniciar({
            juego,
            rom,
            estadoInicial,
            // BIOS de PlayStation del usuario, si la ha añadido (v0.37.0); si no, la libre del núcleo. La
            // de Saturn (v0.54.0), igual: sin ella, la emulada de Yabause
            sistema:
              juego.sistema === 'psx' && bios
                ? [{ nombre: nombreBiosPsx(ajustesRef.current.biosPsx?.nombre), datos: bios }]
                : juego.sistema === 'saturn' && biosSaturn
                  ? [{ nombre: NOMBRE_BIOS_SATURN, datos: biosSaturn }]
                  : biosDc
                    ? [{ nombre: NOMBRE_BIOS_DC, datos: biosDc }]
                    : (neogeo ?? mcd),
            lienzo: lienzo.current!,
            reanudar: desdeAuto,
            // Al reabrir, el tiempo sigue en la misma partida de las estadísticas (v0.51.8)
            continuar: estadoInicial ? reabrir?.sesion : undefined,
            opciones: {
              // Van a todos los núcleos, aunque solo las lee mGBA: quitarlas en los demás (v0.43.0) cambia
              // la disposición de la memoria del de N64 y su carga de estados falla (fallo latente del
              // núcleo, que depende de esa disposición; ver CHANGELOG). Se dejan como estaban
              mgba_gb_colors: paletaPara(temaJuego, ajustesRef.current.paletaGb),
              mgba_color_correction: c.coloresConsola ? 'Auto' : 'OFF',
              // Nintendo 64 (v0.34.0): resolución con la que dibuja; el lienzo del núcleo se crea a esa medida
              // (desde la v0.50.0, de x1 a x3)
              ...(juego.sistema === 'n64'
                ? { 'mupen64plus-43screensize': medidaN64(c.resolucionN64), ...opcionesDibujoN64(c.dibujoN64), ...opcionesPanoramicoN64(panoramicoDe(c.panoramico, 'n64'), medidaN64(c.resolucionN64)), [OPCION_TRADUCTOR_N64]: c.traductorN64 === false ? 'no' : 'si' }
                : {}),
              ...(juego.sistema === 'nds' ? { [OPCION_TRADUCTOR_NDS]: c.traductorNds === false ? 'no' : 'si' } : {}),
              // PlayStation (v0.38.0): L1, R1 y Select a la vez hacen de botón ANALOG del DualShock; y la
              // resolución, la de la consola o el doble en 3D (v0.50.0); y el código del juego, traducido o en el
              // intérprete (v0.99.0)
              ...(juego.sistema === 'psx' ? { pcsx_rearmed_analog_combo: 'l1+r1+select', ...opcionesPsx(c), puchi_traductor: c.traductorPsx === false ? 'disabled' : 'enabled' } : {}),
              // PlayStation 2 (v0.59.4): redondeo como la consola, también en la geometría, y filtro de WebGL
              ...(juego.sistema === 'ps2' ? opcionesPs2(c) : {}),
              // PS Vita (v0.94.0): el código del juego, traducido o en el intérprete
              ...(juego.sistema === 'vita' ? { 'vita-traductor': c.traductorVita === false ? 'no' : 'si' } : {}),
              // GameCube: la resolución interna (el lienzo de Dolphin se crea a esa medida)
              ...(juego.sistema === 'gc' ? { ...opcionesGc(c, juego.serie), ...(sinModulosGc(juego.serie) ? { 'gc-modulos': 'no' } : {}), ...pruebaTraductorGc() } : {}),
              // Dreamcast (v0.87.0): la resolución (el lienzo del núcleo se crea a esa medida) y la BIOS
              ...(juego.sistema === 'dc' ? opcionesDc(c, !!biosDc) : {}),
              // PSP (v0.88.0): la resolución (el lienzo del núcleo se crea a esa medida)
              ...(juego.sistema === 'psp' ? opcionesPsp(c, !!juego.texturas) : {}),
              // Nintendo 3DS (v0.89.0): la resolución, las pantallas y la New 3DS en los juegos hechos para ella
              ...(juego.sistema === 'n3ds'
                ? { ...opciones3ds(c), ...opcionesPantallas3ds(c.pantallas3ds, alAbrirAjustes.mandos[juego.id]?.principalDS ?? 'arriba'), ...(juego.new3ds || new3dsElegida ? { citra_is_new_3ds: 'New 3DS' } : {}), ...(new3dsElegida ? { [OPCION_NEW3DS]: 'si' } : {}) }
                : {}),
              // Neo Geo en las pruebas (v0.53.0): la BIOS y el juego de prueba propios, con los nombres y
              // tamaños de los de verdad, desde la carpeta de romsets modificados (el núcleo no mira su contenido)
              ...(juego.sistema === 'neogeo' && pruebasNeoGeo() ? { 'fbneo-allow-patched-romsets': 'enabled' } : {}),
            },
            // PSP (v0.90.0): el pack de texturas en HD, reducido a lo que se ve con la resolución elegida.
            // PlayStation (v0.104.0): con el dibujo en alta resolución
            texturas:
              juego.sistema === 'psp' && juego.texturas && c.texturasPsp !== 'no'
                ? { fichero: juego.texturas.fichero, pack: juego.texturas, escala: escalaMaxima(c.texturasPsp, Number(factorPsp(c.resolucionPsp))) }
                : juego.sistema === 'psx' && juego.texturas && c.dibujoPsx === 'grafica' && c.texturasPsx
                  ? { fichero: juego.texturas.fichero, pack: juego.texturas, escala: 0 }
                  : // PlayStation 2 y GameCube (v0.133.0), con los que van encima
                    admiteParches(juego.sistema) && juego.texturas && c.texturasHd !== 'no'
                    ? {
                        fichero: juego.texturas.fichero,
                        parches: juego.texturas.parches?.map((p) => p.fichero),
                        pack: juego.texturas,
                        escala: escalaMaxima(c.texturasHd, Number(juego.sistema === 'ps2' ? factorPs2(c.resolucionPs2) : factorGc(c.resolucionGc))),
                        serie: juego.serie,
                      }
                    : undefined,
            // PlayStation de x1,25 a x1,75 (v0.51.8): dibuja al doble y el hilo reduce la imagen
            reduccion: juego.sistema === 'psx' && c.dibujoPsx !== 'grafica' ? reduccionPsx(c.resolucionPsx) : undefined,
            // Palancas analógicas de PlayStation, si el juego las tiene activadas (v0.38.0): mando DualShock
            mando:
              juego.sistema === 'psx' && mandoDe(ajustesRef.current.mandos, juego.id, juego.sistema).palancas
                ? MANDO_DUALSHOCK
                : admiteSeis(juego.sistema) && mandoDe(ajustesRef.current.mandos, juego.id, juego.sistema).seis
                  ? MANDO_SEIS
                  : undefined,
            alCambiarTamano: (ancho, alto) => setNativo({ ancho, alto }),
            // Mando Bluetooth (v0.50.0): atajos, L3 y R3, y ocultar los botones de la pantalla al usarlo
            alMando: (e) => alMandoRef.current(e),
            alLapiz: moverCursor,
            alInactividad: () => {
              if (cancelado) return
              setMotivoPausa('inactividad')
              setPausaFondo(true)
            },
            alPuntoParado: () => {
              if (!cancelado) avisar('El juego no avanza desde donde lo dejaste', { texto: 'Empezar desde el principio', fn: reabrirDesdeElPrincipio })
            },
            alFallarPartida: () => avisar('No se ha podido guardar la partida del juego en el iPhone. Mira si te queda espacio; se sigue intentando mientras el juego esté abierto'),
            alCambiarFresco: (activo) => {
              if (cancelado) return
              setFresco(activo)
              // Una vez por partida: después ya se sabe
              if (activo && !avisadoFresco.current) avisar('El iPhone se está calentando: el juego sigue a su velocidad con la mitad de imágenes. Se cambia en Menú, Ahorrar batería')
              if (activo) avisadoFresco.current = true
            },
            alNoServirAhorro: () => {
              if (cancelado) return
              const que = 'En este juego, «Ahorrar batería» enseña la mitad de imágenes, pero el iPhone trabaja lo mismo.'
              avisar(abiertoCon.current?.sistema === 'ps2' ? `${que} Prueba «La mitad» en Menú, Pantalla, Imágenes por segundo; si va a cámara lenta, vuelve a «Automático»` : `${que} Mejor quitarlo`)
            },
            alDejarDeAdelantar: () => avisar('Este juego no llega a su velocidad con la imagen adelantada: sigue sin adelantarla'),
            // La imagen en alta resolución se queda en negro (v0.107.0): el juego sigue por debajo, así que se reabre en el
            // mismo punto con el dibujo de siempre
            alAvisarDibujo: (que) => {
              if (que === 'sinPack') {
                avisar('Las texturas en HD dejaban la imagen en negro: el juego sigue sin ellas hasta que lo vuelvas a abrir')
                return
              }
              cambiarMandoJuego(juego.id, { dibujoPsx: 'procesador' })
              avisar('La imagen en alta resolución no se veía: el juego sigue con el dibujo de siempre. Puedes volver a probarla en Menú, Pantalla')
              if (!menuRef.current) setTimeout(() => reabrirEnElMismoPunto(), 0)
            },
            alFallar: () => {
              // Con el dibujo rápido de N64, algunos juegos hacen fallar al núcleo (v0.51.6): ese juego
              // pasa a todos los efectos para la próxima vez
              const rapido = !!abiertoCon.current?.rapido
              if (rapido) {
                registrar('aviso', 'Fallo con el dibujo rápido: el juego pasa a todos los efectos')
                cambiarMandoJuego(juego.id, { dibujoN64: 'completo' })
                // El fallo es del dibujo, no del punto donde se dejó: la próxima vez se sigue desde él
                // (v0.51.8; si no, el siguiente cierre lo pisaba)
                olvidarCargaAuto(juego.id)
              }
              if (!cancelado)
                setError(
                  rapido
                    ? 'El emulador ha fallado con el dibujo rápido. Lo guardado antes del fallo está a salvo: vuelve a abrir el juego, ya con todos los efectos.'
                    : 'El emulador ha fallado. Lo guardado antes del fallo está a salvo: vuelve a abrir el juego.',
                )
            },
          })
        // La última vez que se intentó seguir donde se dejó, la página se cayó: sin ese punto
        const saltarAuto = desdeAutoAlAbrir && !inicial && cargaAutoFallida(juego.id)
        if (saltarAuto) {
          registrar('aviso', 'La última vez no se pudo seguir donde se dejó; se abre con la partida guardada')
          avisar('No se ha podido seguir donde lo dejaste: se abre con la partida guardada')
        }
        try {
          creada = await abrir(!inicial && desdeAutoAlAbrir && !saltarAuto, inicial)
        } catch (e) {
          // El iPhone puede retirar el fichero de un juego que se lee desde Archivos (v0.136.0). El fallo no es del
          // punto donde se dejó: la próxima vez se sigue desde él
          if (juego.enNube && !(await siguePrestado(juego.id))) {
            olvidarCargaAuto(juego.id)
            throw new Error('El iPhone ha retirado el fichero de este juego. Vuelve a la biblioteca, tócalo y elígelo otra vez: tu partida y tus estados están a salvo.')
          }
          if (inicial && !cancelado) {
            // Si no carga el estado del momento al reabrir (v0.51.2), se sigue desde el punto donde se
            // dejó, que guardó el cierre
            registrar('aviso', 'No se pudo reabrir en el mismo punto; se sigue donde se dejó', (e as Error)?.message)
            creada = await abrir(true)
          } else {
            // Si no carga el punto donde se dejó (por ejemplo, guardado justo después de un fallo), se
            // abre con la partida guardada del juego, sin ese punto
            if (!desdeAutoAlAbrir || saltarAuto || cancelado) throw e
            registrar('aviso', 'No se pudo seguir donde se dejó; se abre con la partida guardada', (e as Error)?.message)
            creada = await abrir(false)
            avisar('No se ha podido seguir donde lo dejaste: se abre con la partida guardada')
          }
        }
        if (cancelado) {
          void creada.cerrar()
          return
        }
        sesion.current = creada
        abiertoCon.current = { sistema: juego.sistema, serie: juego.serie, clave, rapido: juego.sistema === 'n64' && c.dibujoN64 === 'rapido' }
        reabriendo.current = false
        // Lo que ha tardado en abrirse (v0.28.0): leer la ROM, el núcleo (compilarlo si no estaba
        // preparado), cargar el juego y su partida, y el estado donde se dejó
        // «Menos retraso» del sonido (v0.50.2), antes de que se cree el canal del sonido del hilo
        altavoz.ponerMenosRetraso(ajustesRef.current.sonidoRapido !== false)
        juegoAbierto({ sistema: juego.sistema, hilos: creada.hilosNucleo, ...(juego.sistema === 'ps2' ? { traductor: c.traductorPs2 !== false, traductorVu: c.traductorVuPs2 !== false } : {}), ...(juego.sistema === 'psx' ? { traductor: c.traductorPsx !== false } : {}), ...(juego.sistema === 'n64' ? { traductor: c.traductorN64 !== false } : {}) })
        registrar('info', 'Juego abierto', {
          sistema: juego.sistema,
          reanudar: desdeAutoAlAbrir,
          ...(reabrir ? { reabierto: true } : {}),
          nucleoPreparado: preparado,
          // De iCloud, sin copiarlo al iPhone (v0.219.0)
          ...(juego.enNube ? { sinCopiar: true } : {}),
          // Dónde va la emulación y con qué se pinta (v0.31.0)
          hilo: creada.enHilo,
          pintor: creada.pintor,
          // Quién marca el ritmo de los fotogramas: el hilo (Nintendo 64, v0.33.0) o la pantalla
          ritmo: creada.ritmoPropio ? (creada.alPulso ? 'propio-pulso' : 'propio') : 'pantalla',
          ...(creada.pintorMs ? { pintorMs: { webgl: Math.round(creada.pintorMs.webgl * 100) / 100, '2d': Math.round(creada.pintorMs['2d'] * 100) / 100 } } : {}),
          ...(creada.motivoLocal ? { motivo: creada.motivoLocal } : {}),
          // Nintendo 64: si había lista de sombreadores de la vez anterior (v0.40.0)
          ...(creada.juego.sistema === 'n64' || creada.juego.sistema === 'gc' || creada.juego.sistema === 'n3ds' || creada.juego.sistema === 'psp' || creada.juego.sistema === 'vita' ? { sombreadores: creada.sombreadoresAlAbrir > 0 } : {}),
          // Resolución de N64 y PlayStation (v0.50.0)
          ...(juego.sistema === 'n64' ? { resolucion: medidaN64(c.resolucionN64), dibujo: c.dibujoN64 === 'rapido' ? 'rapido' : 'completo', traductor: c.traductorN64 !== false } : {}),
          ...(juego.sistema === 'nds' ? { traductor: c.traductorNds !== false } : {}),
          ...(juego.sistema === 'psx' ? { resolucion: clavePsx(c), traductor: c.traductorPsx !== false, ...(juego.texturas ? { texturas: c.dibujoPsx === 'grafica' && c.texturasPsx, imagenesHd: juego.texturas.imagenes } : {}) } : {}),
          // GameCube: la resolución interna y el código del juego de la cabecera del disco
          ...(juego.sistema === 'gc' ? { resolucion: etiquetaFactor(factorGc(c.resolucionGc)), id: juego.serie ?? 'ninguno', hilos: creada.hilosNucleo, aislada: globalThis.crossOriginIsolated === true } : {}),
          // Dreamcast (v0.87.0): la resolución y si va con la BIOS del usuario
          ...(juego.sistema === 'dc' ? { resolucion: etiquetaFactor(factorDc(c.resolucionDc)), bios: biosDc ? 'propia' : 'imitada' } : {}),
          // PSP (v0.88.0): la resolución
          ...(juego.sistema === 'psp' ? { resolucion: etiquetaFactor(factorPsp(c.resolucionPsp)), ...(juego.texturas ? { texturas: c.texturasPsp, imagenesHd: juego.texturas.imagenes } : {}) } : {}),
          // Nintendo 3DS (v0.89.0): la resolución, las pantallas, el código del juego y si es de New 3DS
          ...(juego.sistema === 'n3ds' ? { new3ds: juego.new3ds === true || new3dsElegida, resolucion: etiquetaFactor(factor3ds(c.resolucion3ds)), segunda: segunda3ds(c.segunda3ds), dosOjos: c.dosOjos3ds === true, hiloDibujo: c.hiloDibujo3ds === true, pantallas: c.pantallas3ds, id: juego.serie ?? 'ninguno', formato: juego.disco?.principal.split('.').pop(), ...(juego.new3ds ? { new3ds: true } : {}) } : {}),
          // Ajustes de emulación de PlayStation 2 (v0.59.4)
          // y los hilos con que ha abierto de verdad (v0.60.0): uno si la app no está aislada
          ...(juego.sistema === 'ps2' ? { resolucion: etiquetaFactor(factorPs2(c.resolucionPs2)), ps2: opcionesPs2(c), hilos: creada.hilosNucleo, aislada: globalThis.crossOriginIsolated === true } : {}),
          // Texturas en HD de PlayStation 2 y GameCube (v0.133.0)
          ...(admiteParches(juego.sistema) && juego.texturas ? { texturas: c.texturasHd, imagenesHd: juego.texturas.imagenes, ...(juego.texturas.parches ? { parches: juego.texturas.parches.length } : {}) } : {}),
          // PlayStation 2 y GameCube (v0.126.0)
          ...(conMejora(juego.sistema) ? { mejora: c.mejoraImagen } : {}),
          // Panorámico (v0.180.0)
          ...(panoramicoDe(c.panoramico, juego.sistema) !== 'no' ? { panoramico: panoramicoDe(c.panoramico, juego.sistema) } : {}),
          ...(conRetro(juego.sistema) ? { retro: c.retro } : {}),
          // Saturn (v0.54.0): con la BIOS del usuario o con la emulada, que falla en muchos juegos
          ...(juego.sistema === 'saturn' ? { bios: biosSaturn ? 'propia' : 'emulada' } : {}),
          // Mega CD (v0.75.0): la región del disco y las BIOS que hay
          ...(juego.sistema === 'mcd' ? { region: juego.region ?? 'desconocida', bios: (mcd ?? []).length } : {}),
          ms: { leer: msLeer, ...creada.tiempos, total: Math.round(performance.now() - t0) },
          // Retraso del sonido: la cola de la app y la salida del iPhone (v0.50.1)
          ...(altavoz.latencias() ? { sonidoMs: altavoz.latencias() } : {}),
        })
        if (creada.motivoLocal && ajustesRef.current.emulacionEnHilo !== false) registrar('aviso', 'La emulación va en el hilo principal', creada.motivoLocal)
        // PlayStation (v0.51.0): el código del disco, para elegir los trucos de esa versión
        if (juego.sistema === 'psx')
          void creada.idDisco().then(async (serie) => {
            if (cancelado) return
            if (serie) setSerie(serie)
            registrar('info', 'Código del disco', { serie: serie || 'ninguno' })
            // Disco con LibCrypt sin su .sbi (v0.51.5): no arranca o se cuelga, y la pantalla se queda negra.
            // Desde la v0.51.8, se miran todos los discos del juego (los protegidos lo están en todos) y no
            // se repite al reabrir con otra imagen. En un PBP (v0.51.9), el del disco puesto, con el nombre
            // que busca el núcleo («disco.sbi» o «disco_N.sbi»)
            const d = juego.disco
            let sinSbi = 0
            let varios = false
            if (d && !reabrir && conLibCrypt(serie)) {
              if (d.principal.endsWith('.pbp')) {
                const { total, actual } = await creada!.discos().catch(() => ({ total: 1, actual: 0 }))
                varios = total > 1
                sinSbi = d.ficheros.includes(nombreSbiPbp(d.principal, total, actual)) ? 0 : 1
              } else {
                varios = listaDeDiscos(d).length > 1
                sinSbi = listaDeDiscos(d).filter((f) => !tieneSbi(d, f)).length
              }
            }
            if (sinSbi && !cancelado) {
              registrar('aviso', 'Disco con LibCrypt sin su .sbi', { serie, discos: sinSbi })
              avisar(
                !varios
                  ? 'Este disco lleva protección LibCrypt. Si se queda en negro o se cuelga, le falta su fichero .sbi: añádelo con «+» en la biblioteca, con el mismo nombre que el disco.'
                  : `Este juego lleva protección LibCrypt. Si se queda en negro o se cuelga, ${sinSbi === 1 ? 'a uno de sus discos le falta su fichero .sbi' : `a ${sinSbi} de sus discos les falta su fichero .sbi`}: añádelos con «+» en la biblioteca, con el nombre del juego y el número de cada disco.`,
                { texto: 'Vale', fn: () => undefined },
              )
            }
            // Leída y escrita de una vez (v0.51.9): con la ficha del arranque se podían pisar cambios de en medio
            await modificarJuego(juego.id, (j) => ({ ...alAbrir(j), ...(serie ? { serie } : {}) }))
          })
        else if (juego.sistema === 'saturn' || juego.sistema === 'dc' || juego.sistema === 'psp' || juego.sistema === 'ps2')
          // Saturn (v0.84.0): el código del disco y su región, también para sus trucos; Dreamcast (v0.87.0), PSP (v0.88.0) y PlayStation 2 (v0.133.0), para el registro
          void creada.idDisco().then(async (serie) => {
            if (cancelado) return
            if (serie) setSerie(serie)
            registrar('info', 'Código del disco', { serie: serie || 'ninguno' })
            await modificarJuego(juego.id, (j) => ({ ...alAbrir(j), ...(serie ? { serie } : {}) }))
          })
        else void modificarJuego(juego.id, (j) => ({ ...alAbrir(j), ...(serieCartucho ? { serie: serieCartucho } : {}) }))
        if (serieCartucho) setSerie(serieCartucho)
        void hayEstado(juego.id, 'rapida').then((hay) => !cancelado && setHayRapido(hay))
        // Los trucos que estaban puestos la vez anterior (v0.48.0)
        if (tieneTrucos(juego.sistema)) {
          const guardados = await leerTrucos(juego.id).catch(() => undefined)
          if (!cancelado && guardados?.trucos.some((t) => t.activo)) {
            // Un fallo al ponerlos no deja el juego sin abrir (v0.181.0)
            await creada.ponerTrucos(guardados.trucos).then(
              () => setTrucosPuestos(guardados.trucos.filter((t) => t.activo).length),
              (e: unknown) => registrar('error', 'No se pudieron poner los trucos al abrir', e instanceof Error ? e.message : String(e)),
            )
          }
        }
        // Abierto con uno de sus estados (v0.86.0): se carga encima, con el juego aún parado, y «Deshacer»
        // vuelve a donde se dejó
        if (cargar && !reabrir && !desdeElPrincipio && !cancelado) {
          const abierta = creada
          const ok = await conAviso('abrir con un estado', () => abierta.cargarEstado(cargar))
          if (cancelado) return
          if (ok) avisar(cargar === 'rapida' ? 'Guardado rápido cargado' : 'Estado cargado', { fn: () => void abierta.deshacerCarga() })
          else avisar(await porQueNoCarga(cargar))
        }
        setCargando(false)
        // Si la app ha pasado a segundo plano mientras cargaba (v0.43.2), no arranca sola: el hilo
        // seguiría con su reloj sin que nadie lo viera. Se queda en pausa, con su aviso
        if (document.visibilityState === 'hidden') {
          setMotivoPausa('fondo')
          setPausaFondo(true)
          // Con «Hora de dormir» (que pudo saltar mientras se reabría) o un error delante, no arranca
          // por detrás (v0.51.8)
        } else if (!dormirRef.current && !errorRef.current) await creada.jugar(ajustesRef.current.sonido, ajustesRef.current.sonarEnSilencio)
        // Abierto con el mando sin haber tocado antes la pantalla (v0.85.0): el iPhone no deja sonar
        const pedirToque = () => {
          if (cancelado || !usandoMando() || !ajustesRef.current.sonido || !altavoz.esperaToque || document.visibilityState === 'hidden') return
          registrar('info', 'Sonido a la espera de un toque')
          avisar('Toca la pantalla una vez para oír el juego', { texto: 'Vale', fn: () => undefined })
          // Una vez, sea cual sea el toque, y solo con este juego abierto (v0.220.0)
          toque.abort()
          toque = new AbortController()
          const activar = () => {
            toque.abort()
            void altavoz.activar(ajustesRef.current.sonarEnSilencio)
          }
          for (const t of ['click', 'touchend']) window.addEventListener(t, activar, { capture: true, signal: toque.signal })
        }
        if (usandoMando()) setTimeout(pedirToque, 1200)
        altavoz.alNecesitarToque = pedirToque
      } catch (e) {
        reabriendo.current = false
        registrar('error', 'No se pudo abrir el juego', (e as Error).message)
        const mensaje = esMcd && (e as Error).message === NO_ABRE ? MCD_NO_CARGA : (e as Error).message
        if (!cancelado) setError(mensaje || 'No se ha podido abrir el juego.')
      }
    })()
    return () => {
      cancelado = true
      toque.abort()
      altavoz.alNecesitarToque = undefined
      sesion.current = null
      void creada?.cerrar()
    }
  }, [id, reanudar, reapertura])

  // Los avisos van arriba para no tapar los botones
  useEffect(() => {
    document.body.classList.add('en-juego')
    return () => {
      document.body.classList.remove('en-juego')
      document.documentElement.style.background = ''
      document.body.style.background = ''
      aplicarTema()
    }
  }, [])

  // La barra de estado toma el color de arriba del tema; la paleta de Game Boy sigue al tema
  useEffect(() => {
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', tema.arriba))
    // En la app instalada, iOS deja a veces una franja abajo con el fondo de la página: del color del tema
    document.documentElement.style.background = tema.abajo
    document.body.style.background = tema.abajo
    // Solo a mGBA: en otro núcleo, una opción que no es suya le hace releer todas en mitad de la partida
    // (v0.40.0; antes el puente no la guardaba porque su lista estaba llena)
    if (esMgba) sesion.current?.opcion('mgba_gb_colors', paletaPara(tema, ajustes.paletaGb))
  }, [tema, ajustes.paletaGb, esMgba])

  useEffect(() => {
    if (esMgba) sesion.current?.opcion('mgba_color_correction', controles.coloresConsola ? 'Auto' : 'OFF')
  }, [controles.coloresConsola, esMgba])

  // Segundo plano: pausa y guardado
  useEffect(() => {
    const alOcultar = () => {
      cambioDePlano(document.visibilityState !== 'hidden')
      const s = sesion.current
      if (!s) return
      if (document.visibilityState === 'hidden') {
        if (s.enMarcha) {
          setMotivoPausa('fondo')
          setPausaFondo(true)
        }
        s.pausar()
        // «Soplar» se suelta (v0.43.2): si el dedo estaba puesto, al volver seguía soplando
        s.ponerExtra('SOPLAR', false)
        setSoplando(false)
        void s.guardarTodo()
      }
    }
    const alSalirPagina = () => void sesion.current?.guardarTodo()
    document.addEventListener('visibilitychange', alOcultar)
    window.addEventListener('pagehide', alSalirPagina)
    return () => {
      document.removeEventListener('visibilitychange', alOcultar)
      window.removeEventListener('pagehide', alSalirPagina)
    }
  }, [])

  // Teclado
  useEffect(() => {
    let m = 0
    const tecla = (abajo: boolean) => (e: KeyboardEvent) => {
      const b = TECLAS[e.code]
      if (!b) return
      // Escribiendo una nota, las teclas son para el texto
      if ((e.target as HTMLElement | null)?.closest?.('textarea, input')) return
      e.preventDefault()
      m = abajo ? m | bit(b) : m & ~bit(b)
      sesion.current?.ponerBotonesTeclado(m)
    }
    const bajar = tecla(true)
    const subir = tecla(false)
    // Al perder la app de vista, la tecla que se suelte ya no llega (v0.220.0)
    const soltar = () => {
      m = 0
      sesion.current?.ponerBotonesTeclado(0)
    }
    window.addEventListener('keydown', bajar)
    window.addEventListener('keyup', subir)
    window.addEventListener('blur', soltar)
    document.addEventListener('visibilitychange', soltar)
    return () => {
      window.removeEventListener('blur', soltar)
      document.removeEventListener('visibilitychange', soltar)
      window.removeEventListener('keydown', bajar)
      window.removeEventListener('keyup', subir)
    }
  }, [])

  const abrirMenu = () => {
    sesion.current?.pausar()
    void sesion.current?.guardarPartidaSiCambia()
    setMenu(true)
    if (SISTEMAS[sistema].psx || SISTEMAS[sistema].saturn || SISTEMAS[sistema].mcd || SISTEMAS[sistema].dc || sistema === 'gc') void sesion.current?.discos().then(setDiscos)
  }

  const cambiarDisco = async (indice: number) => {
    setVerDiscos(false)
    const ok = await sesion.current?.cambiarDisco(indice)
    if (ok) {
      setDiscos((d) => (d ? { ...d, actual: indice } : d))
      avisar(`Disco ${indice + 1} puesto`)
    } else avisar('No se ha podido cambiar de disco')
  }

  const cargarListaEstados = async () => {
    setEstados(await resumenEstados(id))
    setBorrados(await contarPapelera(id))
  }

  const abrirEstados = () => {
    setVerEstados(true)
    setBorrandoEstados(false)
    setViendoBorrados(false)
    void cargarListaEstados()
  }

  // Con varios discos, en qué disco se guardó cada estado (v0.47.0)
  const discoDe = (e: ResumenEstado) => {
    const n = sesion.current?.numeroDelDisco(e.disco)
    return n ? `, disco ${n}` : ''
  }
  const nombreRanura = (r: Ranura) => estadoDe(r)?.nombre ?? `Ranura ${r}`

  const guardarEn = async (r: Ranura) => {
    const ok = await conAviso('guardar un estado', async () => sesion.current?.guardarEstado(r))
    registrar(ok ? 'info' : 'aviso', ok ? 'Estado guardado' : 'No se pudo guardar el estado', { ranura: r })
    avisar(ok ? `Guardado en «${nombreRanura(r)}»` : 'No se ha podido guardar el estado')
    await cargarListaEstados()
  }

  // Un fallo al guardar o cargar (sin sitio en el iPhone, el hilo caído) se dice y se apunta (v0.43.2):
  // antes no salía ningún aviso
  const conAviso = async (que: string, f: () => Promise<boolean | undefined>): Promise<boolean> => {
    try {
      return !!(await f())
    } catch (e) {
      registrar('error', `Fallo al ${que}`, (e as Error)?.message)
      return false
    }
  }

  // Nintendo 3DS (v0.220.0): un estado de la otra consola (con o sin segunda palanca) no vale en esta
  const porQueNoCarga = async (r: Ranura): Promise<string> => {
    if (sistema === 'n3ds') {
      const e = await leerEstado(id, r).catch(() => null)
      if (e && esDeNew3ds(e.datos) !== new3dsAbierta.current) {
        return esDeNew3ds(e.datos) ? 'Ese estado es de la New 3DS: quita «Palanca derecha como lápiz» en Mando y vuelve a abrir el juego' : 'Ese estado es de la 3DS normal: activa «Palanca derecha como lápiz» en Mando y vuelve a abrir el juego'
      }
    }
    return r === 'rapida' ? 'No se ha podido cargar el guardado rápido' : 'No se ha podido cargar el estado'
  }

  const cargarDe = async (r: Ranura) => {
    const ok = await conAviso('cargar un estado', async () => sesion.current?.cargarEstado(r))
    if (ok) {
      avisar(`«${nombreRanura(r)}» cargado`)
      seguir()
    } else avisar(await porQueNoCarga(r))
  }

  // Nombre de una ranura (v0.19.0): «Antes del jefe», «Tienda del pueblo»…
  const renombrar = async (r: Ranura) => {
    const e = estadoDe(r)
    if (!e) return
    const nombre = window.prompt('Nombre de la ranura', e.nombre ?? '')
    if (nombre === null) return
    await renombrarEstado(id, r, nombre.slice(0, 60))
    registrar('info', 'Ranura renombrada', { ranura: r })
    await cargarListaEstados()
  }

  // Si algo va mal, el registro de esta partida sin salir del juego (v0.43.3): con la medida de ahora
  const enviarRegistro = async () => {
    await sesion.current?.medirAhora()
    const r = await enviarTexto(textoRegistro('', true))
    if (r === 'copiado') avisar('Registro de esta partida copiado')
    else if (r === 'fallo') avisar('No se ha podido enviar')
  }

  // Los estados de este juego en un fichero (v0.79.0): para mandarlos por el chat sin la copia de todos
  // los juegos (cientos de MB). Es la copia de partidas de un solo juego (se recupera igual, en Ajustes,
  // Copia de partidas), metida en un .zip sin comprimir para que el chat la acepte. Desde la v0.81.9, en
  // partes de 24 MB como mucho (una copia por estado): con los de GameCube pasaba de los 30 MB del chat
  const [enviandoEstados, setEnviandoEstados] = useState(false)
  const enviarEstados = async () => {
    if (enviandoEstados) return
    setEnviandoEstados(true)
    try {
      const captura = capturaDibujo(id)
      // El momento en que está el juego y su registro (v0.125.0): si se ha quedado parado, es lo que hace falta
      const s = sesion.current
      await s?.medirAhora()
      const momento = await s?.momento()
      const c = await prepararEstadosPorPartes(id, APP_VERSION, undefined, undefined, captura, { momento, registro: textoRegistro('', true) })
      if (!c) {
        avisar(SISTEMAS[sistema].sinEstados ? 'Este juego aún no tiene partida: guarda antes dentro del juego' : 'Este juego no tiene estados ni partida guardada')
        return
      }
      registrar('info', 'Estados del juego preparados', { estados: c.estados, partidas: c.partidas, ficheros: c.ficheros.length, momento: !!momento, kb: Math.round(c.bytes / 1024), ...(captura ? { dibujo: Math.round(captura.length / 1024) } : {}) })
      const partes = c.ficheros.length > 1 ? `, ${c.ficheros.length} ficheros` : ''
      const ofrecer = () =>
        // La PS Vita no tiene estados: va la partida guardada dentro del juego (v0.219.0)
        avisar(c.estados ? `Estados listos (${plural(c.estados, 'estado', 'estados')}${partes}, ${tamano(c.bytes)})` : `Partida lista (${tamano(c.bytes)}${partes})`, {
          texto: 'Guardar',
          fn: () =>
            void compartirFicheros(c.ficheros, { sinPermiso: true }).then((r) => {
              if (r === 'sin-permiso') ofrecer()
              else if (r !== 'cancelado') registrar('info', 'Estados del juego enviados', { resultado: r, ficheros: c.ficheros.length })
            }),
        })
      ofrecer()
    } catch (e) {
      registrar('error', 'No se pudieron preparar los estados del juego', (e as Error).message)
      avisar('No se han podido preparar los estados')
    } finally {
      setEnviandoEstados(false)
    }
  }

  // GameCube: el código del juego (main.dol y los módulos .rel del disco, con la lista de ficheros) en un
  // .zip para mandarlo por el chat y estudiar fuera dónde se va el tiempo. Se lee del disco copiado en el
  // iPhone sin cargarlo entero; el disco no sale del iPhone. En RVZ y WIA no se puede (`abrirLectorGc`)
  const [enviandoCodigo, setEnviandoCodigo] = useState(false)
  const enviarCodigo = async () => {
    const j = sesion.current?.juego
    if (enviandoCodigo || !j?.disco) return
    setEnviandoCodigo(true)
    try {
      const c = await extraerCodigo(await ficheroDelJuego(j.id, j.disco, listaDeDiscos(j.disco)[j.disco.actual ?? 0]))
      registrar('info', 'Código del juego preparado', { modulos: c.modulos, kb: Math.round(c.datos.length / 1024) })
      const ofrecer = () =>
        avisar(`Código del juego listo (${plural(c.modulos, 'módulo', 'módulos')}, ${tamano(c.datos.length)})`, {
          texto: 'Guardar',
          fn: () =>
            void compartirFichero(c.datos as Uint8Array<ArrayBuffer>, c.nombre, 'application/zip', { sinPermiso: true }).then((r) => {
              if (r === 'sin-permiso') ofrecer()
              else if (r !== 'cancelado') registrar('info', 'Código del juego enviado', { resultado: r })
            }),
        })
      ofrecer()
    } catch (e) {
      registrar('error', 'No se pudo sacar el código del juego', (e as Error).message)
      // Los mensajes de `discoGc.ts` ya están escritos para el usuario (RVZ y WIA, disco que no se reconoce)
      avisar(e instanceof ErrorDiscoGc ? e.message : 'No se ha podido sacar el código del juego')
    } finally {
      setEnviandoCodigo(false)
    }
  }

  // Capturar fotograma (v0.61.0, PlayStation 2; v0.81.9, GameCube): para reproducir fuera un fotograma que se
  // dibuja mal. El juego tiene que seguir para que Play! o Dolphin lo graben: se cierra el menú y se ofrece
  // guardarlo al terminar
  const capturarFotograma = async () => {
    const s = sesion.current
    if (!s) return
    seguir()
    avisar('Capturando el fotograma…')
    registrar('info', 'Capturar fotograma')
    let datos: Uint8Array | null = null
    try {
      datos = await s.capturarFotograma()
      // El de PlayStation (v0.109.0) no viene en un .zip
      if (datos && sistema === 'psx') datos = enZip('PuchiEmulator-dibujo.gz', datos)
    } catch (e) {
      registrar('aviso', 'Fotograma sin capturar', (e as Error).message)
    }
    if (!datos) {
      avisar('No se ha podido capturar el fotograma')
      return
    }
    const tam = datos.length
    // En trozos de 24 MB como mucho (v0.81.9): uno de GameCube en plena carrera puede pasar de los 30 MB
    // que acepta el chat
    const ficheros = partirZip(datos, `PuchiEmulator-fotograma-${sellarFecha()}`)
    registrar('info', 'Fotograma capturado', { kb: Math.round(tam / 1024), ficheros: ficheros.length })
    const partes = ficheros.length > 1 ? `, ${ficheros.length} ficheros` : ''
    // GameCube con dos hilos (v0.81.15): Dolphin graba lo que lee el hilo de dibujo mientras el procesador
    // sigue, y la grabación puede salir mal aunque el juego se vea bien (la de Eternal Darkness salía con basura).
    // Con el dibujo aparte y en orden (F-Zero GX, v0.95.1), lo que se lee no cambia: sale bien
    const dosHilos = sistema === 'gc' && s.hilosNucleo > 1 && !conDibujoAparteGc(abiertoCon.current?.serie) ? '; con dos hilos puede salir mal, mejor sin ellos' : ''
    // Con un toque: la hoja de compartir del iPhone lo pide
    const ofrecer = () =>
      avisar(`Fotograma capturado (${tamano(tam)}${partes}${dosHilos})`, {
        texto: 'Guardar',
        fn: () =>
          void compartirFicheros(ficheros, { sinPermiso: true }).then((r) => {
            if (r === 'sin-permiso') ofrecer()
            else if (r !== 'cancelado') registrar('info', 'Fotograma guardado', { resultado: r, ficheros: ficheros.length })
          }),
      })
    ofrecer()
  }

  const reiniciar = async () => {
    if (!(await confirmar({ titulo: '¿Reiniciar el juego?', mensaje: 'Se pierde lo que no hayas guardado dentro del juego.', aceptar: 'Reiniciar', destructivo: true }))) return
    // PS Vita (v0.94.0): se cierra la consola entera y se vuelve a abrir el juego
    if (sinEstados) return reabrirDesdeElPrincipio()
    sesion.current?.reiniciar()
    seguir()
  }

  const guardarRapido = async () => {
    const ok = await conAviso('guardar rápido', async () => sesion.current?.guardarEstado('rapida'))
    registrar(ok ? 'info' : 'aviso', ok ? 'Guardado rápido' : 'No se pudo hacer el guardado rápido')
    if (ok) setHayRapido(true)
    avisar(ok ? 'Guardado rápido' : 'No se ha podido guardar')
  }

  const cargarRapido = async () => {
    const s = sesion.current
    if (!s) return
    if (!(await conAviso('cargar rápido', () => s.cargarEstado('rapida')))) {
      // El botón solo se activa con un guardado rápido: si no carga, es que el núcleo no lo ha aceptado
      avisar(await porQueNoCarga('rapida'))
      return
    }
    avisar('Guardado rápido cargado', { fn: () => void s.deshacerCarga() })
  }

  // Pantallas de DS: se aplican al abrir el juego y al cambiarlas
  useEffect(() => {
    if (cargando) return
    // En la 3DS (v0.89.0) las coloca el núcleo, y la segunda de «grande» va en la misma imagen
    if (sistema === 'n3ds') sesion.current?.ponerPantallas3ds(pantallas as Pantallas3ds, principal)
    else sesion.current?.ponerPantallas(pantallas as PantallasDS, principal, pantallas === 'grande' ? mini.current : null)
  }, [pantallas, principal, cargando, sistema])
  // El lápiz del mando (v0.111.0): la palanca derecha, en la pantalla táctil
  const cursor = useRef<HTMLSpanElement>(null)
  const cursorMini = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!cargando && conLapiz(sistema)) sesion.current?.ponerLapiz(mando.lapiz, zonaTactil(sistema, pantallas, principal))
  }, [pantallas, principal, cargando, sistema, mando.lapiz])
  const moverCursor = (p: PuntoLapiz | null) => {
    for (const [el, suyo] of [[cursor.current, !!p && !p.mini], [cursorMini.current, !!p?.mini]] as const) {
      if (!el) continue
      el.hidden = !suyo
      if (!p || !suyo) continue
      el.style.left = `${p.x * 100}%`
      el.style.top = `${p.y * 100}%`
      el.classList.toggle('tocando', p.tocando)
    }
  }
  // El traductor de la Nintendo 64 (v0.143.0)
  useEffect(() => {
    if (!cargando && sistema === 'n64') sesion.current?.opcion(OPCION_TRADUCTOR_N64, controles.traductorN64 === false ? 'no' : 'si')
  }, [controles.traductorN64, cargando, sistema])

  // El del ARM9 de la Nintendo DS (v0.158.0)
  useEffect(() => {
    if (!cargando && sistema === 'nds') sesion.current?.opcion(OPCION_TRADUCTOR_NDS, controles.traductorNds === false ? 'no' : 'si')
  }, [controles.traductorNds, cargando, sistema])

  // El panorámico forzado de GameCube (v0.180.0); en Nintendo 64 y Dreamcast, el juego se reabre (`claveImagen`)
  const anchoGc = sistema === 'gc' && panoramicoDe(controles.panoramico, sistema) === 'forzado'
  useEffect(() => {
    if (!cargando && sistema === 'gc') sesion.current?.opcion(OPCION_PANORAMICO_GC, anchoGc ? 'si' : 'no')
  }, [anchoGc, cargando, sistema])

  // «Mejorar imagen» (v0.126.0), con el juego en marcha: el núcleo escala la imagen a los puntos que ocupa en la pantalla
  const mejora = conMejora(sistema) ? controles.mejoraImagen : 'no'
  useEffect(() => {
    if (cargando || !conMejora(sistema)) return
    // Sin mejora, la medida da igual: que girar el iPhone no mande nada
    sesion.current?.opcion(OPCION_MEJORA, mejora === 'no' ? valorMejora('no', 0, 0) : valorMejora(mejora, enPantalla.ancho, enPantalla.alto, ajustes.tele.activo, sistema))
  }, [mejora, enPantalla, cargando, sistema, ajustes.tele.activo])
  // La resolución de PlayStation 2, de GameCube, de Nintendo 3DS y de PSP (v0.177.0), también en marcha (v0.129.0): volver a abrir el juego ponía dos consolas a la vez en
  // la memoria del iPhone, que llegó a cerrar la app
  const enMarcha = sistema === 'ps2' ? factorPs2(controles.resolucionPs2) : sistema === 'gc' ? factorGc(controles.resolucionGc) : sistema === 'psp' ? factorPsp(controles.resolucionPsp) : sistema === 'n3ds' ? factor3ds(controles.resolucion3ds) : ''
  useEffect(() => {
    if (cargando || !enMarcha) return
    if (sistema === 'psp') sesion.current?.opcion(OPCION_RESOLUCION_PSP, medidaPsp(enMarcha))
    else sesion.current?.opcion(sistema === 'gc' ? OPCION_RESOLUCION_GC : sistema === 'n3ds' ? OPCION_RESOLUCION_3DS : OPCION_RESOLUCION_PS2, enMarcha)
  }, [enMarcha, cargando, sistema])
  // La de la segunda pantalla de la 3DS (v0.189.0), también en marcha
  const segunda = sistema === 'n3ds' ? valorSegunda3ds(controles.segunda3ds) : ''
  useEffect(() => {
    if (!cargando && segunda) sesion.current?.opcion(OPCION_SEGUNDA_3DS, segunda)
  }, [segunda, cargando])
  // Y la imagen del ojo derecho (v0.198.0)
  const ojo = sistema === 'n3ds' ? valorOjo3ds(controles.dosOjos3ds) : ''
  useEffect(() => {
    if (!cargando && ojo) sesion.current?.opcion(OPCION_OJO_3DS, ojo)
  }, [ojo, cargando])
  // Y al seguir jugando, cómo se está dibujando de verdad: lo que dice el núcleo, no lo que se ha elegido
  const imagenElegida = conMejora(sistema) ? `${enMarcha}|${mejora}` : ''
  const imagenDicha = useRef<string | null>(null)
  useEffect(() => {
    if (cargando || !imagenElegida) return
    if (imagenDicha.current === null) imagenDicha.current = imagenElegida
    if (menu || imagenDicha.current === imagenElegida) return
    let t = 0
    let vale = true
    // El cambio llega con la siguiente imagen del juego: si va lento, se le da tiempo antes de decir lo que hay
    const mirar = async (veces: number) => {
      const r = await sesion.current?.imagenReal()
      if (!vale || !r?.escala) return
      // En Nintendo 64 la resolución no cambia en marcha (el juego se vuelve a abrir): solo se espera a la mejora
      const llegado = enMarcha ? r.escala === Number(enMarcha) : r.mejora === (mejora === 'no' ? 0 : mejora === 'bordes' ? 1 : 2)
      if (!llegado && veces > 0) {
        t = window.setTimeout(() => void mirar(veces - 1), 300)
        return
      }
      registrar('info', 'Imagen cambiada en marcha', { sistema, antes: imagenDicha.current, ahora: imagenElegida, escala: r.escala, mejora: r.mejora, lienzo: `${lienzo.current?.width}x${lienzo.current?.height}` })
      imagenDicha.current = imagenElegida
      avisar(textoImagenReal(r))
    }
    t = window.setTimeout(() => void mirar(10), 700)
    return () => {
      vale = false
      clearTimeout(t)
    }
  }, [imagenElegida, enMarcha, mejora, cargando, menu, sistema, avisar])
  const mejoraAnotada = useRef('')
  useEffect(() => {
    if (mejoraAnotada.current && mejoraAnotada.current !== mejora) registrar('info', 'Mejorar imagen cambiado', { mejora, medida: `${enPantalla.ancho}x${enPantalla.alto}` })
    mejoraAnotada.current = mejora
  }, [mejora, enPantalla])

  // Temporizador de sueño: aviso a 5 minutos y, al acabar, pausa con todo guardado
  useEffect(() => {
    if (finSueno === null) return
    const mirar = () => {
      const ahora = Date.now()
      // Solo con el menú abierto, que es donde se ve (v0.30.0): si no, se redibujaba todo el juego cada
      // 5 s mientras se juega
      if (menuRef.current) setHora(ahora)
      const e = estadoSueno(finSueno, ahora, avisadoSueno.current)
      if (e.avisar) {
        avisadoSueno.current = true
        avisar('Quedan 5 minutos: busca dónde guardar')
      }
      if (e.terminado) {
        setFinSueno(null)
        sesion.current?.pausar()
        void sesion.current?.guardarTodo()
        registrar('info', 'Temporizador de sueño terminado')
        setMenu(false)
        setPausaFondo(false)
        setDormir(true)
      }
    }
    mirar()
    const t = window.setInterval(mirar, 5000)
    return () => clearInterval(t)
  }, [finSueno, avisar])

  // Al abrir el menú, el tiempo que queda, al día
  const menuRef = useRef(false)
  const avisadoFresco = useRef(false)
  menuRef.current = menu
  useEffect(() => {
    if (menu) setHora(Date.now())
  }, [menu])

  const ponerSueno = (minutos: number | null) => {
    setMinutosSueno(minutos)
    setHora(Date.now())
    avisadoSueno.current = false
    setFinSueno(minutos ? Date.now() + minutos * 60_000 : null)
    setVerSueno(false)
    if (minutos) {
      registrar('info', 'Temporizador de sueño', { minutos })
      avisar(`Te avisaré 5 minutos antes de los ${minutos} minutos`)
    }
  }

  const soplar = (activo: boolean) => {
    setSoplando(activo)
    sesion.current?.ponerExtra('SOPLAR', activo)
  }

  const cambiarTapa = (cerrada: boolean) => {
    setTapaCerrada(cerrada)
    sesion.current?.ponerExtra('TAPA', cerrada)
    registrar('info', cerrada ? 'Tapa de DS cerrada' : 'Tapa de DS abierta')
  }

  useEffect(() => {
    const m = matchMedia('(orientation: landscape)')
    const cambio = () => setOrientacion(m.matches ? 'horizontal' : 'vertical')
    m.addEventListener('change', cambio)
    return () => m.removeEventListener('change', cambio)
  }, [])

  editandoRef.current = !!borrador
  // Los botones para conducir (v0.160.0), con el volante puesto y en horizontal; lo que se mueve en ellos se guarda aparte
  const conducir = mando.volante && mando.conducir && orientacion === 'horizontal'
  const deQue: ClaveDisposicion = conducir ? 'conducir' : orientacion

  // Si se gira el iPhone mientras se colocan los botones, se guarda lo hecho en la orientación de
  // antes y se sigue con la de ahora (v0.30.0): antes se guardaba en la de partida lo que se veía en la otra
  useEffect(() => {
    if (!borrador || borrador.orientacion === deQue) return
    const anterior = leerAjustes().mandos[id]?.disposicion ?? {}
    cambiarMandoJuego(id, { disposicion: { ...anterior, [borrador.orientacion]: borrador.piezas } })
    setBorrador({ orientacion: deQue, piezas: anterior[deQue] ?? {} })
  }, [deQue, borrador, id])

  const colocaciones = borrador?.piezas ?? ajustes.mandos[id]?.disposicion?.[deQue]
  /** Las herramientas también se mueven (v0.35.0): su nombre para el editor y, si se han movido, su sitio */
  const piezaHerramienta = (p: Pieza) => ({ 'data-pieza': p, style: colocaciones?.[p] ? (estiloPieza(colocaciones[p]!, orientacion) as React.CSSProperties) : undefined })

  const centrarVolante = () => {
    if (mando.volante) avisar(volante.centrar() ? 'Volante centrado' : 'El iPhone no está dando su movimiento')
    else avisar('El volante se activa en Menú, Mando')
  }

  const editarBotones = () => {
    setVerMando(false)
    setMenu(false)
    setBorrador({ orientacion: deQue, piezas: ajustes.mandos[id]?.disposicion?.[deQue] ?? {} })
    registrar('info', 'Editar los botones', { orientacion: deQue })
  }

  const terminarEdicion = () => {
    if (!borrador) return
    const anterior = ajustes.mandos[id]?.disposicion ?? {}
    cambiarMandoJuego(id, { disposicion: { ...anterior, [borrador.orientacion]: borrador.piezas } })
    registrar('info', 'Botones colocados', { piezas: Object.keys(borrador.piezas).length, orientacion: borrador.orientacion })
    setBorrador(null)
    editandoRef.current = false
    seguir()
  }

  useEffect(() => {
    sesion.current?.altavoz.ponerVolumen(ajustes.volumen)
  }, [ajustes.volumen, cargando])

  // 30 imágenes por segundo (v0.28.0): al abrir el juego y al cambiarlo; o en todos los juegos (v0.42.0)
  useEffect(() => {
    if (!cargando) sesion.current?.ponerLimite30(ajustes.ahorroTodos || controles.limite30, ajustes.ahorroTodos ? 'todos' : 'juego')
  }, [controles.limite30, ajustes.ahorroTodos, cargando])

  // Ahorro automático por el calor del iPhone (v0.134.0), en las dos consolas que más lo calientan
  const conAhorroCalor = sistema === 'ps2' || sistema === 'gc'
  const ahorroCalor = conAhorroCalor && ahorroCalorDe(ajustes, { id, nombre })
  const [fresco, setFresco] = useState(false)
  const textoAhorro = ajustes.ahorroTodos
    ? 'Activado para todos los juegos en Ajustes, Pantalla'
    : !conAhorroCalor
      ? '30 imágenes por segundo'
      : controles.limite30
        ? 'La mitad de imágenes, para que el iPhone se caliente menos'
        : !ahorroCalor
          ? 'Siempre todas las imágenes'
          : fresco
            ? 'Ahora, la mitad de imágenes: el iPhone está caliente'
            : 'La mitad de imágenes solo si el iPhone se calienta'
  useEffect(() => {
    if (!cargando && conAhorroCalor) sesion.current?.ponerFresco(ahorroCalor)
  }, [conAhorroCalor, ahorroCalor, cargando])

  // Turbo: al abrir el juego y al cambiarlo
  useEffect(() => {
    if (!cargando) sesion.current?.ponerTurbo(turbo)
  }, [turbo, cargando])

  // Al cambiar el modo o el botón de correr, se suelta
  useEffect(() => {
    setCorriendo(false)
    sesion.current?.ponerCorrer(0)
  }, [mando.jrpg, mando.correr, mando.aceptar])

  const cambiarCorrer = () => {
    const activo = !corriendo
    setCorriendo(activo)
    sesion.current?.ponerCorrer(activo ? bitCorrer(mando.correr) : 0)
  }

  const ponerVelocidad = (v: Velocidad) => {
    if (v < 1 !== velocidad < 1) registrar('info', 'Cámara lenta', { velocidad: v })
    setVelocidad(v)
    sesion.current?.ponerVelocidad(v)
  }

  // Mando Bluetooth (v0.50.0). Al usarlo, los botones de la pantalla se ocultan (si está activado en
  // Ajustes, Mando) y vuelven al tocar la pantalla
  const [mandoEnUso, setMandoEnUso] = useState(false)
  // Qué hace cada botón del mando en este juego (v0.91.0)
  const reparto = useMemo(() => repartoDe(ajustes, id, sistema, modelo), [ajustes, id, sistema, modelo])
  useEffect(() => sesion.current?.ponerReparto(reparto), [reparto, cargando])
  useEffect(() => sesion.current?.ponerGatillosPs2(mando.gatillos), [mando.gatillos, cargando])
  useVolante(sesion, mando.volante && !cargando, mando.gradosVolante, avisar)
  // Código del disco de PlayStation (v0.51.0), para sus trucos
  const [serie, setSerie] = useState<string | undefined>(undefined)
  const avisoMando = useRef(false)
  // Jugar en la tele (v0.83.0): con el mando, solo la imagen
  const tele = teleDe(ajustes)
  // Al mover los botones se ven, aunque se haya abierto con el mando (v0.94.1)
  const soloImagen = mandoEnUso && !borrador && (tele.activo || soloImagenCon(ajustes.mandoFisico?.soloImagen, modelo))
  const conMando = mandoEnUso && !borrador && (soloImagen || ajustes.mandoFisico?.ocultarBotones !== false)
  // Mando que tapa la parte de abajo de la pantalla (v0.52.0, GameSir Pocket Taco): solo con el iPhone en
  // vertical y sin «Girar la pantalla». La imagen va a todo lo ancho entre la isla y el mando
  const tapado = !!ajustes.mandoFisico?.tapa && orientacionIPhone === 'vertical' && !girada
  // Contador de FPS, en las consolas donde se mira la velocidad (v0.81.18, petición del usuario)
  // PS Vita (v0.94.0): sin estados guardados; solo la partida que se guarda dentro del juego
  const sinEstados = !!SISTEMAS[sistema].sinEstados
  const conContadorFps = sistema === 'ps2' || sistema === 'gc' || sistema === 'dc' || sistema === 'psp' || sistema === 'n3ds' || sistema === 'vita'
  // La imagen adelantada y el sonido retrasado, al abrir el juego y al cambiarlos. Con el deslizador, cuando
  // se para un momento: cada cambio obliga a copiar el juego en el segundo núcleo
  useEffect(() => {
    if (cargando) return
    const t = setTimeout(() => void sesion.current?.ponerAdelanto(tele.activo ? tele.imagenMs : 0), 200)
    return () => clearTimeout(t)
  }, [tele.activo, tele.imagenMs, cargando])
  useEffect(() => {
    altavoz.ponerRetraso(tele.activo ? tele.sonidoMs : 0)
    return () => altavoz.ponerRetraso(0)
  }, [tele.activo, tele.sonidoMs])
  // Con el mando no se toca la pantalla y el iPhone la apagaría a su hora
  useEffect(() => {
    mantenerEncendida((tele.activo || mandoEnUso) && !cargando && !error && !menu && !pausaFondo && !dormir)
    return () => mantenerEncendida(false)
  }, [tele.activo, mandoEnUso, cargando, error, menu, pausaFondo, dormir])
  const alMandoRef = useRef<(e: EventoMando) => void>(() => undefined)
  // La velocidad que había al empezar a mantener el avance rápido
  const avanceMantenido = useRef<Velocidad | null>(null)
  alMandoRef.current = (e) => {
    if (e.tipo === 'uso') {
      // Para que el menú se abra con lo primero ya marcado y con la ayuda de los botones (v0.95.0)
      ponerUso(true)
      setMandoEnUso(true)
      setHayMando(true)
      anotarModelo()
      if (!avisoMando.current) {
        avisoMando.current = true
        if (explicarAtajos()) avisar(sinEstados ? 'Mando conectado. Select y Start: menú' : 'Mando conectado. Select y Start: menú; Select y L: guardar; Select y R: cargar')
      }
    } else if (e.tipo === 'atajo') {
      if (editandoRef.current) return
      if (e.atajo === 'menu') abrirMenu()
      else if (sinEstados && (e.atajo === 'guardar' || e.atajo === 'cargar')) avisar('La PS Vita no tiene guardado rápido: guarda dentro del juego')
      else if (e.atajo === 'guardar') void guardarRapido()
      else if (e.atajo === 'cargar') {
        if (hayRapido) void cargarRapido()
        else avisar('Aún no hay guardado rápido')
      } else if (e.atajo === 'disposicion') cambiarDisposicion()
      else if (e.atajo === 'lenta' && mando.volante) centrarVolante()
      else if (e.atajo === 'lenta') ponerVelocidad(velocidad < 1 ? 1 : 0.5)
      else ponerVelocidad(siguienteVelocidad(velocidad))
    } else {
      // Algo de la app en un botón suelto (v0.91.0): L3 y R3 de siempre y lo que elija el usuario. Al soltar, siempre:
      // si no, el avance rápido se quedaría puesto
      if (editandoRef.current && e.pulsado) return
      const f = e.funcion
      if (f === 'soplar') soplar(e.pulsado)
      else if (f === 'avance-mantener') {
        if (e.pulsado) {
          avanceMantenido.current = velocidad
          ponerVelocidad(4)
        } else if (avanceMantenido.current !== null) {
          ponerVelocidad(avanceMantenido.current)
          avanceMantenido.current = null
        }
      } else if (!e.pulsado) return
      else if (f === 'menu') abrirMenu()
      else if (f === 'guardar') void guardarRapido()
      else if (f === 'cargar') {
        if (hayRapido) void cargarRapido()
        else avisar('Aún no hay guardado rápido')
      } else if (f === 'avance') ponerVelocidad(siguienteVelocidad(velocidad))
      else if (f === 'lenta') ponerVelocidad(velocidad < 1 ? 1 : 0.5)
      else if (f === 'pantalla') {
        if (cambiaPrincipal(pantallas)) cambiarPrincipal()
        else avisar(`Cambiar de pantalla es para ${sistema === 'n3ds' ? '«Intermedia», ' : ''}«Grande y pequeña» y «Solo una» (Menú, Pantalla)`)
      }
      else if (f === 'disposicion') cambiarDisposicion()
      else if (f === 'centrar') centrarVolante()
      else if (mando.jrpg) cambiarCorrer()
    }
  }
  // Conectar y desconectar, al registro
  useEffect(() => {
    const conectado = (e: GamepadEvent) => {
      setHayMando(true)
      anotarModelo(e.gamepad.id)
      registrar('info', 'Mando conectado', { modelo: e.gamepad.id.slice(0, 80), estandar: e.gamepad.mapping === 'standard', botones: e.gamepad.buttons.length, ejes: e.gamepad.axes.length, vibra: !!(e.gamepad as Gamepad & { vibrationActuator?: unknown }).vibrationActuator })
    }
    const desconectado = () => {
      registrar('info', 'Mando desconectado')
      let quedan = false
      try {
        quedan = (navigator.getGamepads?.() ?? []).some(Boolean)
      } catch {
        // sin mandos
      }
      if (!quedan) {
        setMandoEnUso(false)
        setHayMando(false)
      }
    }
    window.addEventListener('gamepadconnected', conectado)
    window.addEventListener('gamepaddisconnected', desconectado)
    return () => {
      window.removeEventListener('gamepadconnected', conectado)
      window.removeEventListener('gamepaddisconnected', desconectado)
    }
  }, [])
  // Con el menú abierto, el mando lo maneja: cruceta, A, B y Start
  // y también lo que tapa la partida: en pausa, un error, la tapa de la DS o «Hora de dormir» (v0.85.0)
  useNavegarConMando(menu || pausaFondo || !!error || dormir || tapaCerrada, seguir)

  const rebobinar = (activo: boolean) => {
    setRebobinando(activo)
    sesion.current?.rebobinar(activo)
  }

  const salir = async () => {
    // Con el tiempo de avance rápido de la partida (v0.42.0)
    registrar('info', 'Juego cerrado', { avanceSeg: sesion.current?.segundosAvance ?? 0 })
    olvidarRastroGc()
    juegoCerrado()
    setMenu(false)
    // Mientras guarda y cierra, la pantalla no se puede tocar (v0.43.2); y como mucho 8 segundos: si el
    // hilo no contesta, se sale igual (la partida ya se guardó al abrir el menú)
    setSaliendo(true)
    const s = sesion.current
    // Si se sale con la N64 en negro antes del cambio automático (v0.51.4), la próxima vez ya abre con
    // todos los efectos
    if (s && sinImagenRapido(s, 1500)) pasarATodosLosEfectos(s)
    sesion.current = null
    await Promise.race([s?.cerrar().catch(() => undefined), new Promise((r) => setTimeout(r, 8000))])
    alSalir()
    if (s?.autoDescartado) avisar('El juego parecía parado: la próxima vez seguirás desde el punto anterior')
  }

  const estadoDe = (r: Ranura) => estados?.find((e) => e.ranura === r)

  // Proporción de la imagen: la del núcleo; en Super Nintendo, la de la televisión (4:3) salvo que
  // se elija el píxel exacto. 256 x 224 a 4:3 ocupa en horizontal un 17 % más de ancho. PlayStation,
  // siempre 4:3 (v0.42.3): sus juegos cambian de resolución en marcha (320 x 240, 512 x 240, 368 x 480…)
  // y con la proporción de cada una la imagen se estrechaba o encogía; en la tele, siempre 4:3
  // Con el panorámico (v0.180.0), a 16:9: el juego la manda estrechada, o el núcleo con más escena a los lados
  const panoramico = panoramicoDe(controles.panoramico, sistema)
  const aspecto = panoramico !== 'no' ? ANCHO_PANORAMICO : (sistema === 'snes' && controles.snesAspecto === 'tv') || sistema === 'psx' || sistema === 'ps2' || sistema === 'saturn' || sistema === 'gc' || sistema === 'dc' ? 4 / 3 : nativo.ancho / nativo.alto
  const proporcion = 1 / aspecto

  // El lienzo se dimensiona a mano para poder estirar la imagen a otra proporción; ocupa lo máximo que
  // cabe en su zona y queda centrado (o pegado a un lado en el modo una mano, por CSS)
  useEffect(() => {
    const z = zona.current
    const c = lienzo.current
    if (!z || !c) return
    const ajustar = () => {
      const estilo = getComputedStyle(z)
      const ancho = z.clientWidth - parseFloat(estilo.paddingLeft) - parseFloat(estilo.paddingRight)
      const alto = z.clientHeight - parseFloat(estilo.paddingTop) - parseFloat(estilo.paddingBottom)
      if (ancho <= 0 || alto <= 0) return
      const w = Math.floor(Math.min(ancho, alto * aspecto))
      const h = Math.floor(w / aspecto)
      c.style.width = `${w}px`
      c.style.height = `${h}px`
      const puntos = window.devicePixelRatio || 1
      setEnPantalla((p) => (p.ancho === Math.round(w * puntos) && p.alto === Math.round(h * puntos) ? p : { ancho: Math.round(w * puntos), alto: Math.round(h * puntos) }))
    }
    ajustar()
    const ro = new ResizeObserver(ajustar)
    ro.observe(z)
    return () => ro.disconnect()
  }, [aspecto, nativo.ancho, nativo.alto])

  return (
    <div className={`giro ${girada ? `girada ${ajustes.girarPantalla}` : ''}`} data-giro={girada ? (ajustes.girarPantalla === 'derecha' ? 90 : -90) : 0}>
    <div
      className={`juego ${controles.nitido && !siempreSuave(sistema, controles) && !(retro && tipoRetro(sistema) === 'tele') ? '' : 'suave'} ${unaMano && !conducir ? 'una-mano' : ''} ${conducir ? 'conducir' : ''} ${controles.pantallaGrande ? 'grande' : ''} ${mando.jrpg && !conducir ? 'jrpg' : ''} ${conMando ? 'con-mando' : ''} ${tapado ? 'tapado' : ''} ${soloImagen ? 'solo-imagen' : ''}`}
      onPointerDownCapture={(e) => {
        // En la DS y la 3DS, la imagen es la pantalla táctil y se toca para jugar (v0.51.8): solo fuera de ella. Se
        // mira el sitio y no lo tocado (v0.91.0), porque la capa de los botones está encima de la imagen
        if (!conMando) return
        const r = esTactil ? lienzo.current?.getBoundingClientRect() : undefined
        if (!r || e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) setMandoEnUso(false)
      }}
      data-tema={tema.id}
      data-mano={mano}
      data-sistema={sistema}
      // «Intermedia» lleva los botones de la pantalla como «Lado a lado»: en una franja debajo
      data-disposicion={pantallas === 'intermedia' ? 'lado' : pantallas}
      data-pantallas={pantallas}
      data-cambia={botonPantallas ? '' : undefined}
      style={{ ...tema.vars, '--proporcion': proporcion, '--opacidad-horizontal': controles.opacidadMando, '--escala': controles.escalaMando, '--limite-tapa': `${limiteTapaPx(ajustes.mandoFisico?.limiteTapa)}px` } as React.CSSProperties}
      data-testid="juego"
    >
      <div ref={zona} className="zona-pantalla">
        <span ref={imagen} className="imagen">
          <canvas ref={lienzo} width={240} height={160} aria-label="Pantalla del juego" data-testid="pantalla" />
          {retro && <EfectoRetro sistema={sistema} enPantalla={enPantalla} nativo={nativo} />}
          {/* Avance rápido a la vista (v0.46.0): con ratos largos, que no se quede puesto sin darse cuenta */}
          {/* Con el mando que tapa la pantalla, el menú en la esquina de la imagen (v0.52.0) */}
          {tapado && (
            <button className="menu-esquina" aria-label="Menú" data-testid="menu-esquina" onClick={abrirMenu}>
              <Menu size={18} />
            </button>
          )}
          {conLapiz(sistema) && <span ref={cursor} className="cursor-lapiz" data-testid="cursor-lapiz" hidden aria-hidden />}
          {velocidad !== 1 && (
            <span className="marca-avance" data-testid="marca-avance" aria-hidden>
              {velocidad > 1 ? <FastForward size={13} fill="currentColor" /> : <Turtle size={14} />}
              {textoVelocidad(velocidad)}
            </span>
          )}
          {/* Contador de imágenes por segundo (v0.81.18), con su interruptor arriba del menú */}
          {conContadorFps && ajustes.contadorFps && <ContadorFps sesion={sesion} />}
        </span>
      </div>

      {sistema === 'nds' && pantallas === 'grande' && (
        <MiniaturaDS
          ref={mini}
          posicion={ajustes.mandos[id]?.miniDS}
          alMover={(miniDS) => cambiarMandoJuego(id, { miniDS })}
          alTocar={cambiarPrincipal}
          tamano={controles.tamanoMiniDS}
        >
          <span ref={cursorMini} className="cursor-lapiz" data-testid="cursor-lapiz-mini" hidden aria-hidden />
        </MiniaturaDS>
      )}

      <Mando
        hombros={hombros}
        cuatro={cuatro}
        conducir={
          conducir
            ? {
                acelerar: [mando.acelerar, nombreEnConsola(sistema, mando.acelerar)],
                frenar: [mando.frenar, nombreEnConsola(sistema, mando.frenar)],
                otros: botonesCara(sistema)
                  .filter((b) => b !== mando.acelerar && b !== mando.frenar)
                  .map((b) => [b, nombreEnConsola(sistema, b)]),
              }
            : undefined
        }
        jrpg={mando.jrpg && !conducir ? { menu: mando.menu, extras: extrasJrpg(sistema, mando.menu, mando.aceptar), grande: mando.aceptar } : undefined}
        cuatroDirecciones={mando.jrpg && mando.direcciones === 4}
        turbo={turbo}
        tres={SISTEMAS[sistema].tresBotones}
        seis={seisBotones}
        neogeo={SISTEMAS[sistema].neogeo}
        arcade={mando.arcade}
        saturn={SISTEMAS[sistema].saturn}
        etiquetas={SISTEMAS[sistema].etiquetas}
        sinSelect={SISTEMAS[sistema].sinSelect && !seisBotones}
        n64={SISTEMAS[sistema].n64 ? { alPalanca: (x, y) => sesion.current?.ponerPalanca(x, y) } : undefined}
        psx={SISTEMAS[sistema].psx || SISTEMAS[sistema].ps2}
        ps2={SISTEMAS[sistema].ps2}
        gc={SISTEMAS[sistema].gc}
        dc={SISTEMAS[sistema].dc}
        psp={SISTEMAS[sistema].psp}
        n3ds={SISTEMAS[sistema].n3ds}
        vita={SISTEMAS[sistema].vita}
        palancasPsx={palancasPsx ? { alMover: (lado, x, y) => sesion.current?.ponerPalanca(x, y, lado) } : undefined}
        colocaciones={colocaciones}
        orientacion={orientacion}
        editando={!!borrador}
        correr={mando.jrpg && !conducir ? { activo: corriendo, boton: mando.correr, alCambiar: cambiarCorrer } : undefined}
        tactil={esTactil ? { lienzo, alTocar: (x, y) => sesion.current?.ponerPuntero(x, y) } : undefined}
        alCambiar={(m) => sesion.current?.ponerBotonesTactil(m)} alToque={() => {
        // Safari solo deja sonar después de un toque: se reintenta en cada uno hasta que suena
        if (!sesion.current?.altavoz.activo) void sesion.current?.altavoz.activar(ajustesRef.current.sonarEnSilencio)
      }} />

      {!sinEstados && (
      <div className="herramientas izquierda" {...piezaHerramienta('guardar')}>
        <button className="herramienta" aria-label="Guardar rápido" onClick={() => void guardarRapido()}>
          <Save size={20} />
        </button>
        <button className="herramienta" aria-label="Cargar rápido" disabled={!hayRapido} onClick={() => void cargarRapido()}>
          <FolderOpen size={20} />
        </button>
      </div>
      )}
      <button className="boton-menu herramienta" aria-label="Menú" onClick={abrirMenu} {...piezaHerramienta('menu')}>
        <Menu size={22} />
      </button>
      <div className="herramientas derecha" {...piezaHerramienta('herramientas')}>
        {conducir && (
          <button className="herramienta centrar-volante" aria-label="Centrar el volante" onClick={centrarVolante}>
            <LocateFixed size={20} />
          </button>
        )}
        {conRebobinado && (
        <button
          className={`herramienta ${rebobinando ? 'activa' : ''}`}
          aria-label="Rebobinar (mantén pulsado)"
          onPointerDown={(e) => {
            try {
              e.currentTarget.setPointerCapture(e.pointerId)
            } catch {
              // sin captura: basta con soltar encima
            }
            rebobinar(true)
          }}
          onPointerUp={() => rebobinar(false)}
          onPointerCancel={() => rebobinar(false)}
          onContextMenu={(e) => e.preventDefault()}
        >
          <Rewind size={20} />
        </button>
        )}
        {sistema === 'nds' && (
          <button
            className={`herramienta ${soplando ? 'activa' : ''}`}
            aria-label="Soplar al micrófono (mantén pulsado)"
            onPointerDown={(e) => {
              try {
                e.currentTarget.setPointerCapture(e.pointerId)
              } catch {
                // sin captura: basta con soltar encima
              }
              soplar(true)
            }}
            onPointerUp={() => soplar(false)}
            onPointerCancel={() => soplar(false)}
            onContextMenu={(e) => e.preventDefault()}
          >
            <Wind size={20} />
          </button>
        )}
        {botonPantallas && (
          <button
            className="herramienta"
            aria-label={conPasos ? 'Cambiar de disposición' : `Cambiar a la pantalla de ${principal === 'abajo' ? 'arriba' : 'abajo'}`}
            onClick={conPasos ? cambiarDisposicion : cambiarPrincipal}
          >
            <ArrowUpDown size={20} />
          </button>
        )}
        <button
          className={`herramienta avance ${velocidad !== 1 ? 'activa' : ''}`}
          aria-label={velocidad < 1 ? `Cámara lenta (${textoVelocidad(velocidad)}): volver a la velocidad normal` : `Avance rápido (${velocidad > 1 ? textoVelocidad(velocidad) : 'desactivado'})`}
          onClick={() => ponerVelocidad(siguienteVelocidad(velocidad))}
        >
          {velocidad !== 1 ? <span className={`${velocidad < 1 ? 'texto-12' : 'texto-14'} font-bold`}>{textoVelocidad(velocidad)}</span> : <FastForward size={20} />}
        </button>
      </div>

      {ajustes.modoNoche && <div className="capa-noche" style={{ background: COLOR_NOCHE[ajustes.intensidadNoche] }} data-testid="modo-noche" aria-hidden />}

      {(cargando || error) && (
        <div className="absolute inset-0 z-10 grid place-items-center bg-black/80 p-8 text-center" data-capa-mando={error ? '' : undefined}>
          {error ? (
            <div>
              <p className="texto-17 font-semibold">{cargando ? 'No se ha podido abrir el juego' : 'El juego se ha parado'}</p>
              <p className="mt-2 texto-15 text-zinc-400">{error}</p>
              {/* Quita también la marca de «juego abierto» (v0.105.0): el registro decía después que la app se había cerrado sola */}
              <button className="boton-lleno mt-6" onClick={() => (olvidarRastroGc(), juegoCerrado(), alSalir())}>
                Volver a la biblioteca
              </button>
            </div>
          ) : (
            <p className="texto-15 text-zinc-400">Cargando…</p>
          )}
        </div>
      )}

      {saliendo && (
        <div className="absolute inset-0 z-20 grid place-items-center bg-black/60" data-testid="saliendo">
          <p className="texto-15 text-zinc-300">Guardando…</p>
        </div>
      )}

      {pausaFondo && !menu && (
        <button className="absolute inset-0 z-10 grid place-items-center bg-black/70" data-capa-mando onClick={seguir} aria-label="Seguir jugando">
          <span className="flex flex-col items-center gap-3">
            <span className="grid size-16 place-items-center rounded-full bg-white/15">
              <Play size={30} />
            </span>
            <span className="texto-17 font-semibold">En pausa</span>
            {motivoPausa === 'inactividad' && (
              <span className="max-w-64 text-center texto-13 text-zinc-400">Llevabas {ajustes.pausaSinTocar} minutos sin tocar nada. La partida está guardada.</span>
            )}
            <span className="texto-13 text-zinc-400">Toca para seguir</span>
          </span>
        </button>
      )}

      {borrador && (
        <EditorMando
          colocaciones={borrador.piezas}
          orientacion={orientacion}
          alCambiar={(piezas) => setBorrador({ ...borrador, piezas })}
          alRestablecer={() => setBorrador({ ...borrador, piezas: {} })}
          alListo={terminarEdicion}
        />
      )}

      {tapaCerrada && !menu && (
        <button className="absolute inset-0 z-10 grid place-items-center bg-black/85 p-8 text-center" onClick={() => cambiarTapa(false)} data-capa-mando data-testid="tapa-cerrada">
          <span className="flex flex-col items-center gap-3">
            <BookOpen size={40} strokeWidth={1.5} className="text-zinc-400" />
            <span className="texto-17 font-semibold">Tapa cerrada</span>
            <span className="texto-13 text-zinc-400">Toca para abrirla</span>
          </span>
        </button>
      )}

      {dormir && (
        <div className="absolute inset-0 z-20 grid place-items-center bg-black p-8 text-center" data-capa-mando data-testid="hora-de-dormir">
          <div className="flex flex-col items-center gap-3">
            <BedDouble size={44} strokeWidth={1.5} className="text-zinc-400" />
            <p className="texto-20 font-semibold">Hora de dormir</p>
            <p className="texto-15 text-zinc-400">La partida está guardada. Mañana sigues donde lo dejaste.</p>
            <button
              className="boton-texto mt-4 py-2"
              onClick={() => {
                setDormir(false)
                ponerSueno(10)
                seguir()
              }}
            >
              Seguir 10 minutos más
            </button>
            <button className="boton-lleno mt-1" onClick={() => void salir()}>
              Salir del juego
            </button>
          </div>
        </div>
      )}

      {menu && verTemas && <SelectorTema oscura sistema={sistema} alCerrar={() => setVerTemas(false)} />}

      <Hoja oscura abierta={menu && verTrucos} alCerrar={() => setVerTrucos(false)} titulo="Trucos">
        {menu && verTrucos && (
          <Trucos
            juego={{
              id,
              nombre: sesion.current?.juego.nombre ?? '',
              sistema,
              serie: serie ?? sesion.current?.juego.serie,
              region: sesion.current?.juego.region,
              romset: sistema === 'neogeo' ? sesion.current?.juego.nombreFichero.replace(/\.zip$/i, '') : undefined,
            }}
            suma={sistema === 'ps2' || sistema === 'gc' ? async () => (await sesion.current?.sumaDisco()) ?? '' : undefined}
            alPoner={async (t) => {
              const r = (await sesion.current?.ponerTrucos(t)) ?? { puestos: 0, fuera: [] }
              setTrucosPuestos(t.filter((x) => x.activo && !r.fuera.includes(x)).length)
              return r
            }}
            alVolver={() => setVerTrucos(false)}
          />
        )}
      </Hoja>

      <Hoja oscura abierta={menu && verNotas} alCerrar={() => setVerNotas(false)} titulo="Notas">
        <EditorNotas juegoId={id} oscura />
        <button className="boton-texto mt-2 w-full py-2" onClick={() => setVerNotas(false)}>
          Volver al menú
        </button>
      </Hoja>

      <Hoja oscura abierta={menu && verSueno} alCerrar={() => setVerSueno(false)} titulo="Temporizador de sueño">
        <div className="lista" role="radiogroup" aria-label="Minutos del temporizador">
          {[...MINUTOS_SUENO, null].map((m, i) => (
            <div key={m ?? 'apagado'}>
              {i > 0 && <div className="separador" />}
              <button className="fila" role="radio" aria-checked={m === null ? !finSueno : !!finSueno && minutosSueno === m} onClick={() => ponerSueno(m)}>
                <span className="flex-1">{m ? `${m} minutos` : 'Apagado'}</span>
              </button>
            </div>
          ))}
        </div>
        <p className="pie-grupo">
          {finSueno ? `${textoRestante(finSueno - hora)}. ` : ''}Cinco minutos antes te aviso para que busques dónde guardar; al acabar, el juego se pausa y se guarda todo.
        </p>
        <button className="boton-texto mt-2 w-full py-2" onClick={() => setVerSueno(false)}>
          Volver al menú
        </button>
      </Hoja>

      {texturasHd.elementos}
      <Hoja oscura abierta={menu && verPantalla} alCerrar={() => setVerPantalla(false)} titulo="Pantalla">
        {/* Lo que estaba suelto en el menú (v0.124.0; el modo noche, v0.124.1) */}
        <div className="lista">
          {conContadorFps && (
            <>
              <div className="fila justify-between">
                <span className="flex flex-1 items-center gap-3">
                  <Gauge size={20} className="text-acento dark:text-acento-oscuro" /> Contador de FPS
                </span>
                <Interruptor
                  etiqueta="Contador de FPS"
                  activo={ajustes.contadorFps}
                  alCambiar={(v) => {
                    cambiarAjustes({ contadorFps: v })
                    registrar('info', 'Contador de FPS', { sistema, activo: v ? 1 : 0 })
                  }}
                />
              </div>
              <div className="separador" />
            </>
          )}
          <div className="fila flex-col items-stretch gap-2 py-3">
            <span className="flex items-center gap-3">
              <FastForward size={20} className="text-acento dark:text-acento-oscuro" /> Velocidad
            </span>
            <Segmentado etiqueta="Velocidad" valor={velocidad} opciones={VELOCIDADES} alCambiar={ponerVelocidad} />
          </div>
          <div className="separador" />
          <div className="fila justify-between">
            <span className="flex flex-1 items-center gap-3">
              <Moon size={20} className="text-acento dark:text-acento-oscuro" /> Modo noche
            </span>
            <Interruptor etiqueta="Modo noche" activo={ajustes.modoNoche} alCambiar={(v) => cambiarAjustes({ modoNoche: v })} />
          </div>
          {/* Solo sirve con el iPhone en vertical (v0.95.0: en horizontal no sale) */}
          {orientacionIPhone === 'vertical' && (
            <>
              <div className="separador" />
              <div className="fila flex-col items-stretch gap-2 py-3">
                <span className="flex items-center gap-3">
                  <RotateCw size={20} className="text-acento dark:text-acento-oscuro" /> Girar la pantalla
                </span>
                <Segmentado
                  etiqueta="Girar la pantalla"
                  valor={ajustes.girarPantalla}
                  opciones={[
                    ['no', 'No'],
                    ['izquierda', 'A la izquierda'],
                    ['derecha', 'A la derecha'],
                  ]}
                  alCambiar={(v) => cambiarAjustes({ girarPantalla: v })}
                />
              </div>
            </>
          )}
        </div>
        <AjustesPantalla juego={{ id, sistema, serie: serie ?? sesion.current?.juego.serie, texturas: (packNuevo ?? sesion.current?.juego)?.texturas, alElegirTexturas: consolaDePack(sistema) && sesion.current?.juego.disco && !sesion.current.juego.enNube ? () => sesion.current && texturasHd.elegir(packNuevo ?? sesion.current.juego) : undefined, pantallas }} />
        <button className="boton-texto mt-4 w-full py-2" onClick={() => setVerPantalla(false)}>
          Volver al menú
        </button>
      </Hoja>

      <Hoja oscura abierta={menu && verTele} alCerrar={() => setVerTele(false)} titulo="Jugar en la tele">
        <JugarEnLaTele sistema={sistema} />
        <button className="boton-texto mt-4 w-full py-2" onClick={() => setVerTele(false)}>
          Volver al menú
        </button>
      </Hoja>

      <Hoja oscura abierta={menu && verMando} alCerrar={() => setVerMando(false)} titulo="Mando" ancha={hayMando}>
        <AjustesMando juego={{ id, sistema }} alEditar={editarBotones} />
        <button className="boton-texto mt-4 w-full py-2" onClick={() => setVerMando(false)}>
          Volver al menú
        </button>
      </Hoja>

      <Hoja oscura abierta={menu && verDiscos} alCerrar={() => setVerDiscos(false)} titulo="Disco">
        {discos && (
          <div className="lista" role="radiogroup" aria-label="Disco">
            {Array.from({ length: discos.total }, (_, i) => (
              <div key={i}>
                {i > 0 && <div className="separador" />}
                <button className="fila" role="radio" aria-checked={discos.actual === i} onClick={() => void cambiarDisco(i)}>
                  <Disc size={20} className="text-acento dark:text-acento-oscuro" />
                  <span className="flex-1">Disco {i + 1}</span>
                  {discos.actual === i && <Check size={20} className="text-acento dark:text-acento-oscuro" />}
                </button>
              </div>
            ))}
          </div>
        )}
        <p className="pie-grupo">{sistema === 'gc' ? 'Cuando el juego pide el otro disco, se pone solo. Si no lo hace, cámbialo aquí y vuelve al juego.' : 'Cámbialo cuando el juego te pida el siguiente disco. Se recuerda: al seguir donde lo dejaste, se pone ese disco.'}</p>
        <button className="boton-texto mt-4 w-full py-2" onClick={() => setVerDiscos(false)}>
          Volver al menú
        </button>
      </Hoja>

      <Hoja oscura abierta={menu && !verEstados && !verTemas && !verMando && !verPantalla && !verTele && !verSueno && !verDiscos} alCerrar={seguir} titulo={nombre} ancha>
        <div className="lista menu-dos-columnas">
          <button className="fila font-semibold text-acento dark:text-acento-oscuro" onClick={seguir}>
            <Play size={20} /> Seguir jugando
          </button>
          <div className="separador" />
          {/* Arriba del todo, por petición del usuario (v0.124.0 y v0.124.1): el ahorro de batería, Pantalla, Mando y la tele */}
          <div className="fila justify-between">
            <span className="flex min-w-0 flex-1 items-center gap-3">
              <BatteryMedium size={20} className="shrink-0 text-acento dark:text-acento-oscuro" />
              <span className="min-w-0">
                <span className="block">Ahorrar batería</span>
                <span className="block texto-13 text-zinc-500">{textoAhorro}</span>
              </span>
            </span>
            {(!conAhorroCalor || ajustes.ahorroTodos) && (
              <Interruptor
                etiqueta="Ahorrar batería (30 imágenes por segundo)"
                activo={controles.limite30 || ajustes.ahorroTodos}
                desactivado={ajustes.ahorroTodos}
                alCambiar={(v) => cambiarMandoJuego(id, { limite30: v })}
              />
            )}
          </div>
          {conAhorroCalor && !ajustes.ahorroTodos && (
            <div className="px-4 pb-3 [break-before:avoid]">
              <Segmentado
                etiqueta="Ahorrar batería"
                valor={controles.limite30 ? 'siempre' : ahorroCalor ? 'auto' : 'nunca'}
                opciones={[
                  ['auto', 'Automático'],
                  ['nunca', 'Nunca'],
                  ['siempre', 'Siempre'],
                ]}
                alCambiar={(v) => cambiarMandoJuego(id, v === 'siempre' ? { limite30: true } : { limite30: false, ahorroCalor: v === 'auto' })}
              />
            </div>
          )}
          <div className="separador" />
          <button className="fila" onClick={() => setVerPantalla(true)}>
            <Monitor size={20} className="text-acento dark:text-acento-oscuro" />
            <span className="flex-1">Pantalla</span>
            {velocidad !== 1 && <span className="text-zinc-500">{textoVelocidad(velocidad)}</span>}
            <ChevronRight size={18} className="text-zinc-400" />
          </button>
          <div className="separador" />
          <button className="fila" onClick={() => setVerMando(true)}>
            <Gamepad2 size={20} className="text-acento dark:text-acento-oscuro" />
            <span className="flex-1">Mando</span>
            <span className="text-zinc-500">
              {hayMando && modelo.nombre ? modelo.nombre : `${controles.modoMando === 'una-mano' ? 'Una mano' : 'Dos manos'}, ${ESCALAS.find(([v]) => v === controles.escalaMando)?.[1].toLowerCase() ?? 'normales'}`}
            </span>
          </button>
          <div className="separador" />
          <button className="fila" onClick={() => setVerTele(true)}>
            <Tv size={20} className="text-acento dark:text-acento-oscuro" />
            <span className="flex-1">Jugar en la tele</span>
            {tele.activo && <span className="text-zinc-500">Activado</span>}
            <ChevronRight size={18} className="text-zinc-400" />
          </button>
          <div className="separador" />
          {!sinEstados && (
            <>
              <button className="fila" onClick={abrirEstados}>
                <Save size={20} className="text-acento dark:text-acento-oscuro" /> Estados guardados
              </button>
              <div className="separador" />
            </>
          )}
          <button className="fila" onClick={() => setVerNotas(true)}>
            <NotebookPen size={20} className="text-acento dark:text-acento-oscuro" /> Notas
          </button>
          <div className="separador" />
          {tieneTrucos(sistema) && (
            <>
              <button className="fila" onClick={() => setVerTrucos(true)}>
                <Sparkles size={20} className="text-acento dark:text-acento-oscuro" />
                <span className="flex-1">Trucos</span>
                {trucosPuestos > 0 && <span className="text-zinc-500">{trucosPuestos === 1 ? '1 puesto' : `${trucosPuestos} puestos`}</span>}
                <ChevronRight size={18} className="text-zinc-400" />
              </button>
              <div className="separador" />
            </>
          )}
          {discos && discos.total > 1 && (
            <>
              <button className="fila" onClick={() => setVerDiscos(true)}>
                <Disc size={20} className="text-acento dark:text-acento-oscuro" />
                <span className="flex-1">Disco</span>
                <span className="text-zinc-500">
                  {discos.actual + 1} de {discos.total}
                </span>
                <ChevronRight size={18} className="text-zinc-400" />
              </button>
              <div className="separador" />
            </>
          )}
          {sistema === 'nds' && (
            <>
              <div className="fila justify-between">
                <span className="flex flex-1 items-center gap-3">
                  <BookOpen size={20} className="text-acento dark:text-acento-oscuro" /> Cerrar la tapa
                </span>
                <Interruptor etiqueta="Cerrar la tapa" activo={tapaCerrada} alCambiar={cambiarTapa} />
              </div>
              <div className="separador" />
            </>
          )}
          <button className="fila" onClick={() => setVerTemas(true)}>
            <Palette size={20} className="text-acento dark:text-acento-oscuro" />
            <span className="flex-1">Tema</span>
            <span className="text-zinc-500">{tema.nombre}</span>
          </button>
          <div className="separador" />
          <button className="fila" onClick={reiniciar}>
            <RotateCcw size={20} className="text-acento dark:text-acento-oscuro" /> Reiniciar
          </button>
          <div className="separador" />
          <button className="fila" onClick={() => void enviarRegistro()}>
            <ScrollText size={20} className="text-acento dark:text-acento-oscuro" /> Enviar registro de esta partida
          </button>
          <div className="separador" />
          <button className="fila" disabled={enviandoEstados} onClick={() => void enviarEstados()}>
            <Share size={20} className="text-acento dark:text-acento-oscuro" /> {sinEstados ? (enviandoEstados ? 'Preparando la partida…' : 'Enviar la partida de este juego') : enviandoEstados ? 'Preparando los estados…' : 'Enviar los estados de este juego'}
          </button>
          {sistema === 'gc' && (
            <>
              <div className="separador" />
              <button className="fila" disabled={enviandoCodigo} onClick={() => void enviarCodigo()}>
                <FileCode size={20} className="text-acento dark:text-acento-oscuro" /> {enviandoCodigo ? 'Sacando el código del juego…' : 'Enviar el código del juego'}
              </button>
            </>
          )}
          {(sistema === 'ps2' || sistema === 'gc' || (sistema === 'psx' && controles.dibujoPsx === 'grafica')) && (
            <>
              <div className="separador" />
              <button className="fila" onClick={() => void capturarFotograma()}>
                <Camera size={20} className="text-acento dark:text-acento-oscuro" /> Capturar fotograma
              </button>
            </>
          )}
          <div className="separador" />
          {/* Lo que menos se usa, al final (v0.124.1) */}
          <button className="fila" onClick={() => cambiarAjustes({ sonido: !ajustes.sonido })}>
            {ajustes.sonido ? <Volume2 size={20} className="text-acento dark:text-acento-oscuro" /> : <VolumeX size={20} className="text-zinc-400" />}
            <span className="flex-1">Sonido</span>
            <span className="text-zinc-500">{ajustes.sonido ? 'Activado' : 'Desactivado'}</span>
          </button>
          <div className="separador" />
          <div className="fila gap-3">
            <Volume1 size={20} className="shrink-0 text-acento dark:text-acento-oscuro" />
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={Math.round(ajustes.volumen * 100)}
              onChange={(e) => cambiarAjustes({ volumen: Number(e.target.value) / 100 })}
              aria-label="Volumen del juego"
              className="deslizador flex-1"
            />
            <span className="min-w-14 shrink-0 whitespace-nowrap text-right text-zinc-500 tabular-nums">{Math.round(ajustes.volumen * 100)} %</span>
          </div>
          <div className="separador" />
          <button className="fila" onClick={() => setVerSueno(true)}>
            <BedDouble size={20} className="text-acento dark:text-acento-oscuro" />
            <span className="flex-1">Temporizador de sueño</span>
            <span className="text-zinc-500">{finSueno ? textoRestante(finSueno - hora) : 'Apagado'}</span>
          </button>
        </div>
        <p className="pie-grupo">
          {menu && (sesion.current?.tiempoJugado ?? 0) >= 1000 ? `Llevas ${duracion(sesion.current?.tiempoJugado ?? 0)} en esta partida. ` : ''}
          La partida que guardas dentro del juego se guarda sola en el iPhone.
        </p>
        <div className="lista mt-4">
          <button className="fila text-red-600 dark:text-red-500" onClick={salir}>
            <X size={20} /> Salir a la biblioteca
          </button>
        </div>
      </Hoja>

      <Hoja oscura abierta={menu && verEstados} alCerrar={() => setVerEstados(false)} titulo={viendoBorrados ? 'Borrados hace poco' : borrandoEstados ? 'Borrar estados' : 'Estados guardados'}>
        {viendoBorrados ? (
          <EstadosBorrados
            id={id}
            alCambiar={async () => {
              await cargarListaEstados()
              setHayRapido(await hayEstado(id, 'rapida'))
            }}
            alTerminar={() => setViendoBorrados(false)}
          />
        ) : borrandoEstados ? (
          <BorrarEstados
            estados={elegibles(estados ?? [])}
            alCambiar={async () => {
              await cargarListaEstados()
              setHayRapido(await hayEstado(id, 'rapida'))
            }}
            alTerminar={() => setBorrandoEstados(false)}
          />
        ) : (
        <>
        <p className="pie-grupo mb-2">Un estado guarda el momento exacto del juego. Hay nueve ranuras por juego y puedes ponerles nombre con el lápiz; al salir se guarda otro aparte para seguir donde lo dejaste.</p>
        <div className="lista">
          {RANURAS_USUARIO.map((r, i) => {
            const e = estadoDe(r)
            return (
              <div key={r}>
                {i > 0 && <div className="separador" />}
                <div className="fila">
                  <CapturaEstado estado={e} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate">{e?.nombre ?? `Ranura ${r}`}</p>
                    <p className="truncate texto-13 text-zinc-500">{e ? `${e.nombre ? `Ranura ${r}, ` : ''}${cuando(e.fecha)}${discoDe(e)}` : 'Vacía'}</p>
                  </div>
                  {e && (
                    <button className="boton-icono" aria-label={`Poner nombre a la ranura ${r}`} onClick={() => void renombrar(r)}>
                      <Pencil size={18} />
                    </button>
                  )}
                  <button className="boton-icono" aria-label={`Guardar en la ranura ${r}`} onClick={() => void guardarEn(r)}>
                    <Save size={20} />
                  </button>
                  <button className="boton-icono" aria-label={`Cargar la ranura ${r}`} disabled={!e} onClick={() => void cargarDe(r)}>
                    <Upload size={20} />
                  </button>
                </div>
              </div>
            )
          })}
        </div>
        {elegibles(estados ?? []).length > 0 && (
          <div className="lista mt-4">
            <button className="fila text-red-600 dark:text-red-500" onClick={() => setBorrandoEstados(true)}>
              <Trash2 size={20} /> Borrar estados…
            </button>
          </div>
        )}
        {borrados > 0 && (
          <div className="lista mt-4">
            <button className="fila" onClick={() => setViendoBorrados(true)}>
              <History size={20} className="text-acento dark:text-acento-oscuro" />
              <span className="flex-1">Borrados hace poco</span>
              <span className="texto-15 text-zinc-500">{borrados}</span>
              <ChevronRight size={18} className="text-zinc-400" />
            </button>
          </div>
        )}
        <button className="boton-texto mt-4 w-full py-2" onClick={() => setVerEstados(false)}>
          Volver al menú
        </button>
        </>
        )}
      </Hoja>
    </div>
    </div>
  )
}
