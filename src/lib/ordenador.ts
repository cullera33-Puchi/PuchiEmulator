/**
 * La app dentro del programa de Windows (v0.222.0, `windows/`): la misma biblioteca, pero los juegos se abren en los emuladores del
 * ordenador. Aquí solo se habla con el programa, que es quien toca los ficheros.
 */
import { cambiarAjustes, leerAjustes } from './ajustes'
import { guardarJuego, guardarSesionJuego, leerJuego, leerTrucos, listarSesiones, ponerUltimaVez } from './almacen'
import { codigoParaDolphin } from './codigosProgramas'
import { importarCopia, prepararBiblioteca } from './copias'
import type { Juego } from './almacen'
import type { SesionJuego } from './estadisticas'
import { repartoEntero, ultimoMando } from './mandoFisico'
import { registrar } from './registro'
import { nombreDesdeFichero, type Sistema } from './sistemas'
import { APP_VERSION } from './version'

/** Se decide al compilar: en el iPhone nada de esto existe */
export const EN_ORDENADOR = import.meta.env.MODE === 'ordenador'

/** Las consolas que ya se juegan en el ordenador */
export const DEL_ORDENADOR: readonly Sistema[] = ['ps2', 'gc', 'psx', 'n64', 'wii', 'wiiu', 'x360', 'ps3', 'switch']
/** Sus emuladores no guardan un momento: en el menú del juego, seguir y cerrar, y lo que se cambie vale para la próxima vez */
export const SIN_RAPIDOS: readonly Sistema[] = ['wiiu', 'x360', 'ps3', 'switch']

export type Fase = 'buscando' | 'trayendo' | 'sacando' | 'partidas' | 'elegir' | 'jugando' | 'listo' | 'cerrado' | 'fallo'
export interface Marcha {
  id: string
  fase: Fase
  hecho: number
  error?: string
  emulador?: string
  ms: number
  /** El menú de la app está encima del juego */
  menu?: boolean
  fechaAlli?: number
  fechaAqui?: number
  avisos?: string[]
  /** Se ha tocado otro mando de Xbox, que aquí se llama igual que el del juego */
  otroMando?: boolean
  /** Ya se le ha pedido que se cierre */
  cerrando?: boolean
  /** El error es de no haber podido mirar Google Drive */
  sinMirar?: boolean
}
export interface EstadoPrograma {
  marcha: Marcha | null
  /** Por qué no se pudo poner la versión nueva la última vez */
  sinActualizar?: string
  jugadas: SesionJuego[]
  que: string
}
export interface ConsolaOrdenador {
  sistema: Sistema
  emulador: string
  listo: boolean
  falta?: 'emulador' | 'nucleo' | 'tarjeta' | 'bios'
  clave?: string
  /** El segundo emulador de la consola, que se elige por juego */
  otro?: 'eden'
}
export interface Equipo {
  consolas: ConsolaOrdenador[]
  icloud: boolean
  juegos: string
  instalado: boolean
  tamano: 'auto' | 'normal' | 'grande'
  /** Lo que está en «Auto» lo pone la app (v0.226.0) */
  recomendados: boolean
  /** La pantalla a 60 Hz y el máximo rendimiento, mientras se juega */
  pantalla: boolean
  /** El Visual C++ de Microsoft, sin el que varios emuladores no se abren (v0.227.0) */
  visual: boolean
  /** Los emuladores que ha puesto la app */
  puestos: EmuladorPuesto[]
  version: string
}
export interface EmuladorPuesto {
  clave: string
  nombre: string
  nueva?: boolean
  volver?: boolean
  error?: string
}
export type SitioOrdenador = 'aqui' | 'icloud'

export type MandoWii = 'clasico' | 'nunchuk' | 'horizontal' | 'real' | 'real-nunchuk'

/** Lo elegido para un juego en el ordenador. Lo que no esté, como tenga el emulador */
export interface ImagenOrdenador {
  escala?: 1 | 2 | 3 | 4
  mejora?: 'no' | 'bordes' | 'nitida'
  panoramico?: 'no' | 'juego' | 'forzado'
  /** Switch: como en la mano o como en la tele, que dibuja a más puntos */
  consola?: 'portatil' | 'tele'
  /** Switch: con Eden en lugar de Ryubing */
  emulador?: 'eden'
  /** Con su pack de texturas en HD */
  texturas?: boolean
  /** Con qué se juega en la Wii y, el de verdad, también en la Wii U (v0.233.0) */
  mandoWii?: MandoWii
}

const CLAVE = 'puchi-clave'
function clave(): string {
  const c = new URLSearchParams(location.search).get('c')
  if (c) {
    sessionStorage.setItem(CLAVE, c)
    history.replaceState(null, '', location.pathname)
  }
  return sessionStorage.getItem(CLAVE) ?? ''
}

async function pedirCrudo(que: string, cuerpo?: BodyInit): Promise<Response> {
  let r: Response
  try {
    r = await fetch(que, { method: 'POST', headers: { 'X-Clave': clave() }, body: cuerpo ?? '{}' })
  } catch {
    throw new Error('El programa se ha cerrado. Vuelve a abrirlo.')
  }
  if (r.status === 403) throw new Error('El programa se ha vuelto a abrir en otra ventana: usa esa.')
  if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? 'El programa no ha podido hacerlo.')
  return r
}

const pedir = async <T>(que: string, cuerpo: unknown = {}): Promise<T> => (await pedirCrudo(`app-api/${que}`, JSON.stringify(cuerpo))).json() as Promise<T>
/** Lo que ya hacía PuchiSincro */
export const pedirSincro = async <T>(que: string, cuerpo: unknown = {}): Promise<T> => (await pedirCrudo(`api/${que}`, JSON.stringify(cuerpo))).json() as Promise<T>

/** Sobre lo que haya en ese momento: mientras se pone un pack se puede haber cambiado otra cosa */
export function ponerImagen(id: string, c: Partial<ImagenOrdenador>): void {
  const todas = leerAjustes().imagenOrdenador
  cambiarAjustes({ imagenOrdenador: { ...todas, [id]: { ...todas?.[id], ...c } } })
}

const paraElPrograma = (j: Juego) => ({ id: j.id, nombre: j.nombre, sistema: j.sistema, fichero: j.nombreFichero, tam: j.tam, ...(j.copiaNube?.fichero ? { copia: j.copiaNube.fichero } : {}), ...(j.serie ? { serie: j.serie } : {}) })

export const estadoPrograma = () => pedir<EstadoPrograma>('marcha')
export const equipo = () => pedir<Equipo>('consolas')
async function loElegido(j: Juego) {
  const puestos = ((await leerTrucos(j.id).catch(() => undefined))?.trucos ?? []).filter((t) => t.activo)
  const trucos = puestos.map((t) => (j.sistema === 'gc' ? codigoParaDolphin(t.codigo) : t.codigo)).filter((t): t is string => !!t)
  return { imagen: leerAjustes().imagenOrdenador?.[j.id] ?? {}, botones: repartoEntero(leerAjustes(), j.id, j.sistema), trucos }
}
/** Qué versión es un juego, mirada en su disco, y si ya tiene texturas en HD */
export const discoDe = (j: Juego) => pedir<{ serie: string; suma: string; texturas: boolean }>('disco', { juego: paraElPrograma(j) })
export const packsDeTexturas = () => pedir<{ packs: { ruta: string; nombre: string; tam: number }[]; carpeta: string }>('packs')
export const ponerPack = (j: Juego, ruta: string) => pedir('poner-pack', { juego: paraElPrograma(j), ruta })
export const quitarPack = (j: Juego) => pedir('quitar-pack', { juego: paraElPrograma(j) })
export const jugarAqui = async (j: Juego, elegida: '' | 'iphone' | 'windows' | 'aqui' = '', soloBajar = false) => {
  mandoAbierto = ultimoMando()
  return pedir('jugar', { juego: paraElPrograma(j), elegida, soloBajar, mando: mandoAbierto, ...(await loElegido(j)) })
}
/** Lo que se toca en el menú con el juego abierto. «reabrir»: con la imagen y los botones de ahora, en el mismo punto */
export const enElJuego = async (j: Juego, que: 'seguir' | 'guardar' | 'cargar' | 'avance' | 'cerrar' | 'reabrir' | 'pantalla') => {
  const mando = ultimoMando()
  const r = await pedir('accion', { que, mando, ...(await loElegido(j)) })
  // Solo si se ha abierto otra vez: si no, el juego sigue escuchando al de antes
  if (que === 'reabrir') mandoAbierto = mando
  return r
}
/** Con qué mando se abrió el juego: el emulador solo escucha a ese */
let mandoAbierto = ''
export const otroMando = () => !!mandoAbierto && !!ultimoMando() && ultimoMando() !== mandoAbierto
export const firmaElegido = async (j: Juego) => JSON.stringify(await loElegido(j))
export const versionNueva = () => pedir<{ version: string; hay: boolean }>('version-nueva')
/** Baja la versión nueva, la instala y abre la app otra vez */
export const actualizarPrograma = () => pedir('actualizar')
/** Lo que pone la app en «Auto» según dónde se juega, y lo que ha aprendido de un juego en esta consola (v0.226.0) */
export interface Recomendado {
  situacion: { tele: boolean; alto: number; hz: number; enchufada: boolean; bateria: number }
  donde: 'mano-bateria' | 'mano' | 'tele'
  imagen: ImagenOrdenador
  aprendido: { escala: number; grafica?: number; porHora?: number; portatil?: boolean; cambio?: 'sube' | 'baja' }
  activos: boolean
  /** Wii: el mando con el que se empieza en ese juego */
  mandoWii?: MandoWii
}
export const recomendadoPara = (j: Juego) => pedir<Recomendado>('recomendado', { juego: paraElPrograma(j) })
/** Busca un mando de la Wii con el botón rojo pulsado, hasta medio minuto. «mirar»: solo dice si hay alguno conectado */
export const emparejarMandoWii = (solo?: 'mirar' | 'olvidar') => pedir<{ bluetooth: boolean; emparejados: number; conectados: number; recordados: number }>('mando-wii', { clave: solo ?? '' })
export const olvidarAprendido = (j: Juego) => pedir('olvidar-aprendido', { juego: paraElPrograma(j) })
export const ponerRecomendados = (que: 'imagen' | 'sin-imagen' | 'pantalla' | 'sin-pantalla') => pedir('recomendados', { clave: que })

const DONDE = { 'mano-bateria': 'en la mano y con batería', mano: 'en la mano y enchufada', tele: 'en la tele' }
/** Lo mismo, dicho en una o dos frases */
export function decirRecomendado(r: Recomendado, suya: ImagenOrdenador = {}): string {
  if (!r.activos) return '«Auto»: como esté puesto en el emulador. En Ajustes, Este ordenador, puedes activar los ajustes recomendados.'
  const que = [suya.escala ? '' : r.imagen.escala ? `x${r.imagen.escala}` : '', suya.mejora ? '' : r.imagen.mejora === 'nitida' ? 'imagen nítida' : '', suya.consola ? '' : r.imagen.consola === 'tele' ? 'como en la base' : r.imagen.consola ? 'como en la mano' : ''].filter(Boolean)
  const t = que.length ? [`Ahora, ${DONDE[r.donde]}, «Auto» es ${que.join(', ')}.`] : []
  const { grafica, cambio, porHora, portatil } = r.aprendido
  if (!suya.escala && grafica) t.push(cambio === 'sube' ? `La última vez fue muy sobrada (la gráfica, al ${grafica} %), así que sube un paso.` : cambio === 'baja' ? `La última vez iba al límite (la gráfica, al ${grafica} %), así que ${portatil && !suya.consola ? 'dibuja como en la mano, que pesa menos' : 'baja un paso'}.` : `La última vez la gráfica iba al ${grafica} %: se queda así.`)
  else if (!suya.escala) t.push('Se ajusta solo según vaya el juego en esta consola.')
  if (porHora && r.donde === 'mano-bateria') {
    const min = Math.round(((r.situacion.bateria > 0 ? r.situacion.bateria : 100) / porHora) * 60)
    t.push(`Gasta un ${porHora} % de batería por hora: te quedan unas ${Math.floor(min / 60)} h y ${Math.round((min % 60) / 10) * 10} min.`)
  }
  return t.join(' ')
}

/** La ventana de la app, otra vez con el tamaño de la pantalla de ahora. La de antes la cierra la página */
export const otraVentana = (tamano?: Equipo['tamano']) => pedir('otra-ventana', { clave: tamano ?? '' })
export const energia = (que: 'suspender' | 'apagar' | 'reiniciar') => pedir('energia', { clave: que })
export const pararJuego = () => pedir('parar')
export const liberarJuego = (j: Juego) => pedir('liberar', { juego: paraElPrograma(j) })
/** «+» en el ordenador: los juegos que ya están en su carpeta, sin elegir ficheros */
export const ANADIR_EN_ORDENADOR = 'anadir-en-ordenador'
export interface JuegoNuevo {
  ruta: string
  nombre: string
  titulo?: string
  sistema: Sistema
  tam: number
  serie?: string
}
export const juegosNuevos = (js: Juego[]) => pedir<JuegoNuevo[]>('nuevos', { juegos: js.map(paraElPrograma) })

/** Su ficha, con el mismo identificador que tendría en el iPhone. El fichero se queda donde está */
export async function anadirNuevo(n: JuegoNuevo): Promise<void> {
  const { id } = await pedir<{ id: string }>('identificar', { ruta: n.ruta })
  if (await leerJuego(id)) return
  await guardarJuego({ id, nombre: n.titulo || nombreDesdeFichero(n.nombre), sistema: n.sistema, titulo: '', nombreFichero: n.nombre, tam: n.tam, anadido: Date.now(), enNube: { fecha: Date.now() }, ...(n.serie ? { serie: n.serie } : {}) })
}

export const ponerVisual = () => pedir('poner-visual')
export const versionesDeEmuladores = () => pedir<EmuladorPuesto[]>('versiones')
export const actualizarEmulador = (clave: string) => pedir('al-dia', { clave })
export const volverVersion = (clave: string) => pedir('volver-version', { clave })
export const ponerEmulador = (sistema: Sistema | 'eden') => pedir('poner', { clave: sistema })
/** Las BIOS que ha encontrado el programa en las carpetas de juegos y en iCloud */
export const biosHalladas = (sistema: Sistema) => pedir<string[]>('bios-halladas', { clave: sistema })
export const ponerBios = (sistema: Sistema, ruta: string) => pedir('bios', { clave: sistema, ruta })
/** Las partidas de un juego que se guardaron al cerrarlo, de la más nueva a la más vieja */
export const partidasAnteriores = (j: Juego) => pedir<{ nombre: string; fecha: number; tam: number }[]>('anteriores', { juego: paraElPrograma(j) })
export const volverAPartida = (j: Juego, nombre: string) => pedir('volver-partida', { juego: paraElPrograma(j), nombre })
/** Lo que hay en una carpeta, para elegir una sin la ventana de Windows. Sin ruta, las unidades y los sitios habituales */
export const verCarpeta = (ruta: string) => pedir<{ ruta: string; arriba: string; carpetas: { nombre: string; ruta: string }[] }>('ver-carpeta', { ruta })
export const usarCarpeta = (clave: 'icloud' | 'juegos', ruta: string) => pedir('usar-carpeta', { clave, ruta })
export const sitiosDe = (js: Juego[]) => pedir<Record<string, SitioOrdenador>>('sitios', { juegos: js.filter((j) => DEL_ORDENADOR.includes(j.sistema)).map(paraElPrograma) })
export const prepararEnvio = (texto: string, j?: Juego, todo = false) => pedir<{ carpeta: string; ficheros: string[]; grandes: string[] }>('enviar', { texto, todo, ...(j ? { juego: paraElPrograma(j) } : {}) })

/* ---- Lo jugado ---- */

/** Pasa a las estadísticas lo que se ha jugado en los emuladores, y dice al programa que ya está */
export async function apuntarJugadas(l: SesionJuego[]): Promise<number> {
  if (!l.length) return 0
  const tengo = new Set((await listarSesiones()).map((s) => `${s.juegoId}:${s.inicio}`))
  const nuevas = l.filter((s) => !tengo.has(`${s.juegoId}:${s.inicio}`))
  for (const s of nuevas) await guardarSesionJuego({ juegoId: s.juegoId, nombre: s.nombre, sistema: s.sistema, inicio: s.inicio, fin: s.fin, ms: s.ms })
  await ponerUltimaVez(nuevas)
  await pedir('apuntadas', { inicios: l.map((s) => s.inicio) })
  return nuevas.length
}

/* ---- La biblioteca, igual que la del iPhone ---- */

const TRAIDA = 'puchiemulator-biblioteca-traida'
const LLEVADA = 'puchiemulator-biblioteca-llevada'

/** Trae lo último que ha dejado el iPhone en iCloud. Solo suma, y de cada cosa manda lo más nuevo. Dice si ha traído algo */
export async function traerBiblioteca(): Promise<{ sesiones: number; juegos: number; listas: number } | null> {
  const r = await pedirCrudo(`app-api/biblioteca-iphone?tiene=${encodeURIComponent(localStorage.getItem(TRAIDA) ?? '')}`)
  const nombre = decodeURIComponent(r.headers.get('X-Nombre') ?? '')
  if (!nombre) return null
  const b = await r.blob()
  // Un fichero de una versión de la app sin la biblioteca dentro: no hay nada que traer
  const x = b.size ? await importarCopia(b, undefined, true, undefined, true) : null
  localStorage.setItem(TRAIDA, nombre)
  if (!x) return null
  registrar('info', 'Biblioteca del iPhone traída', { sesiones: x.sesiones, juegos: x.juegos, notas: x.notas })
  return { sesiones: x.sesiones, juegos: x.juegos, listas: x.listas }
}

/** Deja la biblioteca de este ordenador para el iPhone, si ha cambiado desde la última vez */
export async function llevarBiblioteca(espera = false): Promise<boolean> {
  const b = await prepararBiblioteca(APP_VERSION)
  if (!b || b.firma === localStorage.getItem(LLEVADA)) return false
  await pedirCrudo(`app-api/biblioteca?firma=${b.firma}${espera ? '&espera=1' : ''}`, b.fichero)
  localStorage.setItem(LLEVADA, b.firma)
  return true
}

/** Lo que ha llegado del iPhone por Google Drive: el programa lo deja con lo que llega por iCloud */
export const recibirPaquete = async (b: Uint8Array<ArrayBuffer>) => void (await pedirCrudo('app-api/paquete', b))
/** Lo último que tiene preparado para el iPhone */
export async function sacarPaquete(): Promise<{ nombre: string; datos: Uint8Array<ArrayBuffer> } | null> {
  const r = await pedirCrudo('app-api/paquete-mio')
  const nombre = decodeURIComponent(r.headers.get('X-Nombre') ?? '')
  return nombre ? { nombre, datos: new Uint8Array(await r.arrayBuffer()) } : null
}

export interface CopiaEnNube {
  nombre: string
  tam: number
  fecha: number
}
export const copiasEnNube = () => pedir<CopiaEnNube[]>('copias')

/** La fecha y la hora que lleva el nombre de una copia, y su parte */
const delNombre = (n: string) => n.match(/(\d{4}-\d{2}-\d{2})-(\d{2}\.\d{2}\.\d{2})/)

/**
 * Las copias que hacen falta para empezar: la última que lleva la biblioteca entera. Las «parte 2» y siguientes solo llevan
 * guardados rápidos del iPhone, que en el ordenador no sirven
 */
export const copiaParaEmpezar = (l: CopiaEnNube[]): CopiaEnNube | undefined =>
  l.filter((c) => delNombre(c.nombre) && !/, parte ([2-9]|\d\d)/.test(c.nombre)).sort((a, b) => (delNombre(b.nombre)![0] < delNombre(a.nombre)![0] ? -1 : 1))[0]

export const bajarCopia = async (nombre: string): Promise<Blob> => (await pedirCrudo(`app-api/leer-copia?nombre=${encodeURIComponent(nombre)}`)).blob()
