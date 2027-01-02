/**
 * PS Vita (v0.94.0) con Vita3K, compilada a WebAssembly con un traductor propio de ARM (nucleos/vita). No es un
 * núcleo de libretro: se maneja con unas pocas funciones `pv_*` y este adaptador le da al motor lo mismo que
 * `Nucleo` (ver `NucleoMotor`). Dos diferencias con los demás:
 * - Los hilos del juego se turnan en el del motor con las pilas de JSPI, así que cada fotograma es una promesa
 *   (`fotogramaAsync`), y esas pilas no se pueden guardar: no hay estados guardados, solo la partida del juego.
 * - El juego es una carpeta: se guarda en un solo fichero (`paqueteVita.ts`) y el núcleo lee cada trozo cuando le
 *   hace falta, con FileReaderSync.
 */
import { prepararNucleo, type FicheroSombreadores, type NucleoMotor } from './nucleo'
import type { MensajeRegistro } from './ritmoPropio'
import { desempaquetarTarjeta, empaquetarTarjeta, entradasDeCarpeta, firmaDeCarpeta, TarjetaVacia } from './tarjetaCarpeta'
import { leerSfo } from '../lib/discoPsp'
import { indiceDePaquete } from '../lib/paqueteVita'
import { capasDeFichero, FicheroConCapa } from '../lib/traduccionVita'

/** Solo existe en los hilos, y el proyecto lleva los tipos de una página */
declare const FileReaderSync: new () => { readAsArrayBuffer(b: Blob): ArrayBuffer }

type LeerWorkerfs = (s: { node: { size: number; contents: Pick<Blob, 'size' | 'slice'>; trozo?: { desde: number; datos: Uint8Array } } }, a: Uint8Array, en: number, largo: number, posicion: number) => number

/** Lo que se lee de una vez del fichero del juego: cada lectura con FileReaderSync cuesta casi lo mismo si es corta */
const TAM_LECTURA = 256 * 1024

/**
 * WORKERFS lee del fichero en cada petición, y un juego lee sus datos en trocitos: aquí se lee de `TAM_LECTURA` en
 * `TAM_LECTURA` y se guarda el último trozo de cada fichero abierto
 */
export const leerConTrozos: LeerWorkerfs = (s, a, en, largo, posicion) => {
  const n = s.node
  if (posicion >= n.size) return 0
  const hasta = Math.min(posicion + largo, n.size)
  let hechos = 0
  while (posicion + hechos < hasta) {
    const p = posicion + hechos
    let t = n.trozo
    if (!t || p < t.desde || p >= t.desde + t.datos.length) {
      const desde = p - (p % TAM_LECTURA)
      const datos = new Uint8Array(new FileReaderSync().readAsArrayBuffer(n.contents.slice(desde, Math.max(desde + TAM_LECTURA, hasta))))
      if (p - desde >= datos.length) break
      t = n.trozo = { desde, datos }
    }
    const parte = t.datos.subarray(p - t.desde, hasta - t.desde)
    a.set(parte, en + hechos)
    hechos += parte.length
    // Una lectura grande no se queda en la memoria
    if (t.datos.length > TAM_LECTURA) n.trozo = undefined
  }
  return hechos
}

interface ModuloVita {
  HEAPU8: Uint8Array
  HEAP16: Int16Array
  FS: {
    filesystems: { WORKERFS: { stream_ops: { read: LeerWorkerfs } } }
    mkdirTree(ruta: string): void
    mount(tipo: unknown, opciones: unknown, ruta: string): unknown
    writeFile(ruta: string, datos: Uint8Array): void
    readdir(ruta: string): string[]
    stat(ruta: string): { mode: number; size?: number; mtime?: Date | number }
    isDir(modo: number): boolean
    readFile(ruta: string): Uint8Array
    analyzePath(ruta: string): { exists: boolean }
  }
  specialHTMLTargets: Record<string, unknown>
  /** El núcleo la llama si se cae un hilo del juego (nucleos/vita/hilos/vita.js) */
  alCaer?: (e: unknown) => void
  getExceptionMessage?(e: unknown): [string, string]
  ccall(nombre: string, devuelve: string | null, tipos: string[], args: unknown[], opciones?: { async?: boolean }): Promise<number>
  _pv_fotograma(): Promise<number>
  _pv_sonido(n: number): number
  _pv_mando(botones: number, lx: number, ly: number, rx: number, ry: number): void
  _pv_tactil(atras: number, x: number, y: number): void
  _pv_medida(cual: number): number
  _pv_ajuste_arm(cual: number, valor: number): void
}

const RAIZ = '/r'
const PARTIDAS = `${RAIZ}/vita/ux0/user/00/savedata`
/** Lo que Vita3K apunta de los sombreadores: `<juego>/<programa>/hashs.dat` y un `gxp-….dat` por cada uno */
const SOMBREADORES = `${RAIZ}/cache/shaders`
const LISTA_SOMBREADORES = 'sombreadores.vita'
/**
 * Solo la lista y los sombreadores del propio juego. Los ya traducidos (`.vert` y `.frag`) no se guardan: ocupan diez
 * veces más y los de una versión anterior de la app podrían no valer
 */
const ES_DE_LA_LISTA = /^[\w.-]+\/[\w.-]+\/(?:(hashs|gxp-[0-9a-f]{64})\.dat|v\d+nm-side\.frag)$/

type FicherosVita = Parameters<typeof entradasDeCarpeta>[0] & Pick<ModuloVita['FS'], 'mkdirTree' | 'writeFile' | 'analyzePath'>

/** La lista de sombreadores del juego en un solo fichero (v0.184.0), o null si aún no hay */
export function leerListaVita(fs: FicherosVita): Uint8Array | null {
  if (!fs.analyzePath(SOMBREADORES).exists) return null
  const entradas = entradasDeCarpeta(fs, SOMBREADORES).filter((e) => e.datos && ES_DE_LA_LISTA.test(e.ruta))
  return entradas.some((e) => e.ruta.endsWith('/hashs.dat')) ? empaquetarTarjeta(entradas) : null
}

/** Las dos huellas (de 32 bytes) y las marcas de cada programa; la cabecera ocupa menos que una */
const POR_PROGRAMA = 68
/** Cuántos programas lleva la lista */
export function programasDeLista(datos: Uint8Array): number {
  const lista = desempaquetarTarjeta(datos).find((e) => e.ruta.endsWith('/hashs.dat'))?.datos
  return lista ? Math.floor(lista.length / POR_PROGRAMA) : 0
}

/** Deja la lista en su sitio antes de abrir el juego, para que los prepare de una vez */
export function ponerListaVita(fs: FicherosVita, datos: Uint8Array): void {
  for (const e of desempaquetarTarjeta(datos)) {
    if (!e.datos || !ES_DE_LA_LISTA.test(e.ruta)) continue
    const ruta = `${SOMBREADORES}/${e.ruta}`
    fs.mkdirTree(ruta.slice(0, ruta.lastIndexOf('/')))
    fs.writeFile(ruta, e.datos)
  }
}
const ANCHO = 960
const ALTO = 544
const FPS = 60
const FRECUENCIA = 48_000
const MS_PARON = 33

/** Botones de la app (bits de libretro) a los de la consola (`SceCtrlButtons`), con los sitios de la PlayStation */
const A_VITA: [number, number][] = [
  [0, 0x4000], // B: equis
  [1, 0x8000], // Y: cuadrado
  [2, 0x1], // Select
  [3, 0x8], // Start
  [4, 0x10], // arriba
  [5, 0x40], // abajo
  [6, 0x80], // izquierda
  [7, 0x20], // derecha
  [8, 0x2000], // A: círculo
  [9, 0x1000], // X: triángulo
  [10, 0x100], // L
  [11, 0x200], // R
]

export function aVita(mascara: number): number {
  let m = 0
  for (const [libretro, vita] of A_VITA) if (mascara & (1 << libretro)) m |= vita
  return m
}

/** Lo que falta siempre: el sistema de la consola (no hace falta) y filtros de imagen que no se usan */
const AVISOS_DE_SIEMPRE = /kd\/(bootimage|sysmodule)\.skprx|SMAA|FidelityFX/

/** JSPI: dejar una función de WebAssembly a medias y seguirla después (Safari 27, Chrome 137) */
export const hayJspi = () => typeof WebAssembly === 'object' && 'Suspending' in WebAssembly

const redondeo = (x: number, d = 1) => Math.round(x * 10 ** d) / 10 ** d
/** Lo que cuenta el núcleo del procesador: instrucciones del intérprete y traducidas, ms de traducir, regiones, entradas en lo traducido, regiones quitadas y llamadas a la consola sin salir de lo traducido */
const MEDIDAS_CPU = [10, 11, 12, 13, 16, 19, 22, 23]
/** Dibujos, lotes, órdenes a WebGL y dibujos unidos; ms de sombreadores nuevos (traducir y enlazar) y de texturas */
const MEDIDAS_DIBUJO = [40, 41, 42, 43, 44, 45, 46]
const cuentasVacias = () => ({ fotogramas: 0, ms: 0, maximo: 0, parones: 0, programas: 0, msProgramas: 0 })

/** Los avisos del núcleo que van al registro: los errores, sin repetir y sin rutas del iPhone */
const MAX_AVISOS = 40

export class NucleoVita implements NucleoMotor {
  readonly nombre = 'vita' as const
  readonly lienzoGL: OffscreenCanvas
  readonly imagenGL = true
  readonly fps = FPS
  readonly frecuenciaAudio = FRECUENCIA
  /** El hilo del motor se termina al cerrar el juego, que es la forma de soltar toda la memoria de la consola */
  readonly hilos = 2
  private readonly m: ModuloVita
  private readonly avisos: string[]
  private readonly caida: Promise<never>
  private mascara = 0
  private ejes: [number, number, number, number] = [0, 0, 0, 0]
  private contextoPerdido = false
  private cuentas = cuentasVacias()
  private cambiosAntes = 0
  private cpuAntes: number[] = []
  private dibujoAntes: number[] = []
  private programasLeidos = -1
  private listaLeida: FicheroSombreadores[] = []
  private tarjetaPuesta = false
  /** La traducción del juego ya rehecha, si la hay (v0.185.0): se pone antes de `cargarDisco` */
  traduccion: Blob | null = null
  /** Si el juego se ha abierto con ella */
  traducido = false
  private readonly vacia = new TarjetaVacia()
  private partidaLeida: { firma: string; cuando: number; datos: { datos: Uint8Array } | null } | null = null
  private muestras: Int16Array = new Int16Array(0)

  private constructor(m: ModuloVita, lienzo: OffscreenCanvas, avisos: string[], caida: Promise<never>) {
    this.m = m
    this.lienzoGL = lienzo
    this.avisos = avisos
    this.caida = caida
    lienzo.addEventListener('webglcontextlost', () => (this.contextoPerdido = true))
  }

  static async cargar(opciones: Record<string, string> = {}): Promise<NucleoVita> {
    if (!('FileReaderSync' in globalThis)) throw new Error('La PS Vita solo funciona con la emulación en un hilo aparte (Ajustes, Acerca de).')
    if (!hayJspi()) throw new Error('Este aparato no puede con la PS Vita: hace falta iOS 27 o posterior.')
    if (typeof OffscreenCanvas === 'undefined' || !new OffscreenCanvas(1, 1).getContext('webgl2')) throw new Error('Este aparato no puede dibujar la PS Vita (sin WebGL 2 en el hilo del juego).')
    const raiz = `${import.meta.env.BASE_URL}nucleos/`
    const { crear, modulo } = await prepararNucleo('vita')
    const avisos: string[] = []
    let fallo: (e: unknown) => void = () => undefined
    const fallado = new Promise<never>((_, rechazar) => (fallo = rechazar))
    let caer: (e: unknown) => void = () => undefined
    const caida = new Promise<never>((_, rechazar) => (caer = rechazar))
    caida.catch(() => undefined)
    const anotar = (t: string) => {
      const aviso = t.replace(/^\[[^\]]*\]\s*/, '').slice(0, 200)
      if (avisos.length >= MAX_AVISOS || avisos.includes(aviso) || AVISOS_DE_SIEMPRE.test(aviso)) return
      avisos.push(aviso)
      const mensaje: MensajeRegistro = { registro: 'Aviso de PS Vita', datos: { aviso } }
      ;(globalThis as unknown as Worker).postMessage(mensaje)
    }
    const creado = crear({
      locateFile: (ruta) => `${raiz}${ruta}`,
      print: () => undefined,
      printErr: anotar,
      instantiateWasm: (imports, exito) => {
        WebAssembly.instantiate(modulo, imports).then((instancia) => exito(instancia, modulo), fallo)
        return {}
      },
    })
    const m = (await Promise.race([creado, fallado])) as unknown as ModuloVita
    m.alCaer = (e) => caer(e instanceof Error ? e : new Error(String(e)))
    const lienzo = new OffscreenCanvas(ANCHO, ALTO)
    m.specialHTMLTargets['#vita'] = lienzo
    if (opciones['vita-traductor'] === 'no') m._pv_ajuste_arm(0, 0)
    const nivel = Number(opciones['vita-registro'] ?? 4)
    if (!(await m.ccall('pv_iniciar', 'number', ['string', 'number'], [RAIZ, nivel], { async: true }))) throw new Error('No se ha podido preparar la PS Vita.')
    return new NucleoVita(m, lienzo, avisos, caida)
  }

  cargarJuego(): boolean {
    throw new Error('La PS Vita solo abre sus propios juegos.')
  }

  /** Deja a la vista del núcleo los ficheros del juego, con su partida, y lo arranca */
  async cargarDisco(ficheros: File[], _principal?: string, _inicial?: unknown, partida?: { datos: Uint8Array }): Promise<boolean> {
    const { FS } = this.m
    const paquete = ficheros[0]
    const entradas = await indiceDePaquete(paquete)
    const sfo = entradas.find((e) => e.ruta.toLowerCase() === 'sce_sys/param.sfo')
    if (!sfo) throw new Error('A la copia del juego le falta «sce_sys/param.sfo».')
    const serie = String(leerSfo(new Uint8Array(await paquete.slice(sfo.desde, sfo.desde + sfo.tam).arrayBuffer())).TITLE_ID ?? 'PUCH00000')
    FS.mkdirTree(PARTIDAS)
    this.tarjetaPuesta = !!partida
    for (const e of partida ? desempaquetarTarjeta(partida.datos) : []) {
      const ruta = `${PARTIDAS}/${e.ruta}`
      FS.mkdirTree(e.datos ? ruta.slice(0, ruta.lastIndexOf('/')) : ruta)
      if (e.datos) FS.writeFile(ruta, e.datos)
    }
    const carpeta = `${RAIZ}/vita/ux0/app/${serie}`
    FS.mkdirTree(carpeta)
    FS.filesystems.WORKERFS.stream_ops.read = leerConTrozos
    // La traducción (v0.185.0) va encima de los ficheros que cambia; si no es para esta copia, el juego sigue en su idioma
    const capas = this.traduccion ? await capasDeFichero(this.traduccion).catch(() => []) : []
    const valen = capas.length > 0 && capas.every((c) => entradas.find((e) => e.ruta === c.ruta)?.tam === c.antes)
    this.traducido = valen
    if (this.traduccion) postMessage({ registro: 'Traducción del juego', datos: { traducido: valen ? 1 : 0, ficheros: capas.length } } satisfies MensajeRegistro)
    const datos = (e: (typeof entradas)[number]) => {
      const original = paquete.slice(e.desde, e.desde + e.tam)
      const capa = valen && capas.find((c) => c.ruta === e.ruta)
      return capa ? new FicheroConCapa(original, this.traduccion!, capa) : original
    }
    FS.mount(FS.filesystems.WORKERFS, { blobs: entradas.map((e) => ({ name: e.ruta, data: datos(e) })) }, carpeta)
    return (await this.esperar(this.m.ccall('pv_abrir', 'number', ['string'], [serie], { async: true }))) === 1
  }

  errorArranque(): string {
    return ''
  }

  private esperar<T>(p: Promise<T>): Promise<T> {
    return Promise.race([p, this.caida]).catch((e) => {
      let mensaje = e
      if (typeof WebAssembly.Exception === 'function' && e instanceof WebAssembly.Exception) mensaje = new Error(this.m.getExceptionMessage?.(e).join(': ') ?? 'Excepción del núcleo')
      throw mensaje
    })
  }

  fotograma(): boolean {
    throw new Error('Los fotogramas de la PS Vita son promesas')
  }

  async fotogramaAsync(): Promise<boolean> {
    if (this.contextoPerdido) throw new Error('El iPhone ha retirado la tarjeta gráfica al juego. Vuelve a abrirlo.')
    this.m._pv_mando(aVita(this.mascara), ...this.ejes)
    const t = performance.now()
    const nuevas = await this.esperar(this.m._pv_fotograma())
    const ms = performance.now() - t
    const c = this.cuentas
    c.fotogramas++
    c.ms += ms
    if (ms > c.maximo) c.maximo = ms
    if (ms > MS_PARON) c.parones++
    const p = this.m._pv_sonido(FRECUENCIA / FPS) >> 1
    this.muestras = this.m.HEAP16.subarray(p, p + (FRECUENCIA / FPS) * 2)
    return nuevas > 0
  }

  audio() {
    return this.muestras
  }

  avCambiado(): boolean {
    return false
  }

  botones(mascara: number): void {
    this.mascara = mascara
  }

  palanca(x: number, y: number): void {
    this.ejes[0] = x
    this.ejes[1] = y
  }

  palancaDerecha(x: number, y: number): void {
    this.ejes[2] = x
    this.ejes[3] = y
  }

  /** Un dedo en la pantalla, de 0 a 1, o null al soltar */
  puntero(x: number | null, y = 0): void {
    this.m._pv_tactil(0, x ?? -1, y)
  }

  /** La imagen no pasa por la memoria: sale del lienzo */
  video(): null {
    return null
  }

  leerPartida(): { datos: Uint8Array } | null {
    const { FS } = this.m
    try {
      if (!FS.analyzePath(PARTIDAS).exists) return null
      const firma = firmaDeCarpeta(FS, PARTIDAS)
      if (this.partidaLeida && firma.texto === this.partidaLeida.firma && firma.ultimo + 20 < this.partidaLeida.cuando) return this.partidaLeida.datos
      const cuando = Date.now()
      const entradas = entradasDeCarpeta(FS, PARTIDAS)
      if (this.vacia.reciente(entradas, this.tarjetaPuesta, cuando)) return null
      const datos = empaquetarTarjeta(entradas, this.tarjetaPuesta)
      if (datos) this.tarjetaPuesta = true
      const partida = datos ? { datos } : null
      this.partidaLeida = { firma: firma.texto, cuando, datos: partida }
      return partida
    } catch {
      return null
    }
  }

  /** Ya se dejó en su sitio antes de arrancar el juego */
  escribirPartida(): void {}

  guardarEstado(): Uint8Array | null {
    return null
  }

  cargarEstado(): boolean {
    return false
  }

  /** La página lo hace cerrando el juego y volviéndolo a abrir */
  reiniciar(): void {}

  medida(): Record<string, number | string> {
    const c = this.cuentas
    this.cuentas = cuentasVacias()
    const f = Math.max(1, c.fotogramas)
    const cambios = this.m._pv_medida(1)
    const nuevos = cambios - this.cambiosAntes
    this.cambiosAntes = cambios
    // El procesador desde la medida anterior: lo traducido, lo del intérprete, y lo que ha costado traducir
    const cpu = MEDIDAS_CPU.map((n) => this.m._pv_medida(n))
    const [interprete, traducido, msTraducir, regiones, entradas, invalidadas, directas, esperas] = cpu.map((v, i) => v - (this.cpuAntes[i] ?? 0))
    this.cpuAntes = cpu
    const dibujo = MEDIDAS_DIBUJO.map((n) => this.m._pv_medida(n))
    const [dibujos, lotes, ordenes, unidos, msSombTraducir, msSombEnlazar, msTexturas] = dibujo.map((v, i) => v - (this.dibujoAntes[i] ?? 0))
    this.dibujoAntes = dibujo
    return {
      msFotogramaVita: redondeo(c.ms / f),
      msMaximo: Math.round(c.maximo),
      parones: c.parones,
      cambiosHilo: Math.round(nuevos / f),
      millonesInstr: redondeo((interprete + traducido) / f / 1e6),
      traducidoPct: interprete + traducido ? Math.round((100 * traducido) / (interprete + traducido)) : 0,
      msTraducir: Math.round(msTraducir),
      regionesNuevas: regiones,
      regiones: this.m._pv_medida(14),
      kbTraducido: Math.round(this.m._pv_medida(15) / 1024),
      entradas: Math.round(entradas / f),
      directas: Math.round(directas / f),
      esperas: redondeo(esperas / f),
      invalidadas,
      fallosTraducir: this.m._pv_medida(20),
      glDibujos: Math.round(dibujos / f),
      glLotes: Math.round(lotes / f),
      glOrdenes: Math.round(ordenes / f),
      glUnidos: Math.round(unidos / f),
      msSombTraducir: Math.round(msSombTraducir),
      msSombEnlazar: Math.round(msSombEnlazar),
      msTexturas: Math.round(msTexturas),
      programas: this.m._pv_medida(47),
      progPreparados: this.m._pv_medida(48),
      hilosJuego: this.m._pv_medida(2),
      imagenes: this.m._pv_medida(4),
      memMb: Math.round(this.m.HEAPU8.length / 1048576),
      avisos: this.avisos.length,
    }
  }

  escribirSistema(): void {}
  /** Los sombreadores de la vez anterior (v0.184.0): sin ellos, cada zona nueva paraba el juego hasta 1,7 segundos */
  escribirSombreadores(lista: FicheroSombreadores[]): void {
    const f = lista.find((x) => x.nombre === LISTA_SOMBREADORES)
    if (!f) return
    try {
      ponerListaVita(this.m.FS, f.datos)
    } catch {
      /* una lista estropeada: el juego se abre sin ella */
    }
  }
  leerSombreadores(): FicheroSombreadores[] {
    // El número de programas de la lista solo crece: sin nada nuevo no hace falta volver a leerla
    const programas = this.m._pv_medida(47) + (this.m._pv_medida(49) ? 0.5 : 0)
    if (programas === this.programasLeidos) return this.copiaLista()
    const datos = leerListaVita(this.m.FS)
    // La consola la escribe al acabar la imagen: si aún no lleva los últimos, se vuelve a leer la próxima vez (v0.195.0)
    if (datos && programasDeLista(datos) >= Math.floor(programas)) this.programasLeidos = programas
    this.listaLeida = datos ? [{ nombre: LISTA_SOMBREADORES, datos }] : []
    return this.copiaLista()
  }
  /** Lo que sale del hilo se lleva su memoria: si fuera la lista guardada, la próxima vez estaría vacía (v0.219.0) */
  private copiaLista(): FicheroSombreadores[] {
    return this.listaLeida.map((f) => ({ ...f, datos: f.datos.slice() }))
  }
  opcion(): void {}
  ponerMando(): void {}
  ponerTrucos(): number {
    return 0
  }
  idDisco(): string {
    return ''
  }
  discos(): { total: number; actual: number } {
    return { total: 1, actual: 0 }
  }
  cambiarDisco(): boolean {
    return false
  }

  descargar(): void {
    this.lienzoGL.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext()
  }
}
