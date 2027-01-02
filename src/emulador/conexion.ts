/**
 * Conexión con el motor de la partida (v0.31.0). Normalmente, un hilo aparte (`motor.worker.ts`), uno
 * solo para toda la app: así el núcleo que se prepara al abrirla ya está compilado allí. Si el hilo no
 * arranca o no contesta, el mismo motor en el hilo principal (como hasta la v0.30.0).
 */
import { registrar } from '../lib/registro'
import type { CorreccionFase } from './fasePantalla'
import { VistasPagina } from './imagenesVistas'
import { anotarRastroGc } from '../lib/cierreGc'
import type { NombreNucleo } from '../lib/sistemas'
import { Motor, type ConfigMotor, type InfoMotor, type MaterialAdelanto, type PeticionFotogramas, type ResultadoAdelanto, type ResultadoFotogramas } from './motor'
import { OPCION_ESCALA_PSX } from '../lib/resolucion'
import { prepararNucleo, type FicheroSombreadores, type ImagenReal } from './nucleo'
import type { PantallasDS, PrincipalDS } from './pantallasDS'
import type { Disposicion, Imagenes } from './pintor'
import { guardarCapturaDibujo } from '../lib/capturaPsx'
import { horaComun, type EntradaRitmo, type EventoRitmo, type MedidaRitmo, type MensajeCaptura, type MensajeRegistro } from './ritmoPropio'

/** El hilo no ha arrancado o ha dejado de contestar (no es un fallo del juego) */
export class ErrorHilo extends Error {}
/** El hilo se ha caído: un error suyo o de uno de los hilos de su núcleo (v0.129.1) */
export class HiloCaido extends ErrorHilo {}

/** La misma apertura con el núcleo de un solo hilo, o null si ya lo era */
export function conUnHilo(c: ConfigMotor): ConfigMotor | null {
  const clave = c.nucleo === 'play' ? 'play-hilos' : c.nucleo === 'dolphin' ? 'gc-hilos' : ''
  const valor = clave && c.opciones?.[clave]
  return valor && valor !== 'no' ? { ...c, opciones: { ...c.opciones, [clave]: 'no' } } : null
}

/** Lo que tarda como mucho en abrir un juego el hilo antes de darlo por perdido */
const ESPERA_CREAR_MS = 20_000
/**
 * Nintendo 64 con la lista de sombreadores (v0.43.0): el núcleo los prepara todos al abrir, y con una
 * lista larga en un iPhone puede pasar de 20 s; entonces se descartaba el hilo y se volvía a empezar
 * en el principal, con la app parada
 */
const ESPERA_CREAR_CON_SOMBREADORES_MS = 60_000

export interface ConexionMotor {
  readonly enHilo: boolean
  crear(c: ConfigMotor): Promise<InfoMotor>
  fotogramas(p: PeticionFotogramas): Promise<ResultadoFotogramas>
  partidaSiCambia(depaso?: boolean): Promise<{ datos: Uint8Array; rtc?: Uint8Array } | null>
  sombreadoresSiCambian(): Promise<FicheroSombreadores[] | null>
  /** Con `pocoAPoco`, sin parar el juego donde el núcleo sepa (v0.165.0) */
  guardarEstado(pocoAPoco?: boolean): Promise<{ datos: Uint8Array; captura?: ArrayBuffer } | null>
  cargarEstado(datos: Uint8Array): Promise<{ ok: boolean; imagenes: Imagenes | null; ms?: [number, number] }>
  deshacerCarga(): Promise<{ ok: boolean; imagenes: Imagenes | null }>
  irA(estado: Uint8Array, botones: number): Promise<Imagenes | null>
  ponerDisposicion(d: Disposicion): Promise<Imagenes | null>
  puntero(x: number | null, y: number, pantallas: PantallasDS, principal: PrincipalDS): Promise<void>
  opcion(clave: string, valor: string): Promise<void>
  /** Cómo se está dibujando la imagen de verdad (v0.129.0); null si el núcleo no lo dice */
  imagenReal(): Promise<ImagenReal | null>
  reiniciar(): Promise<void>
  /** Discos del juego y cambiar de disco (PlayStation, v0.38.0) */
  discos(): Promise<{ total: number; actual: number }>
  idDisco(): Promise<string>
  cambiarDisco(indice: number, ya?: boolean): Promise<boolean>
  ponerTrucos(codigos: string[]): Promise<number>
  /** La suma del ejecutable del disco (PlayStation 2, v0.181.0) o su revisión (GameCube), o '' */
  sumaDisco(): Promise<string>
  ponerMando(tipo: number): Promise<void>
  /** Adelantar la imagen para jugar en la tele (v0.83.0); la ROM, solo si la pide */
  ponerAdelanto(n: number, material?: MaterialAdelanto, sinLimite?: boolean): Promise<ResultadoAdelanto>
  /** Capturar fotograma (v0.61.0, PlayStation 2) */
  capturarFotograma(): Promise<boolean>
  recogerCaptura(): Promise<Uint8Array | null>
  descargar(): Promise<void>
  /** El motor tarda demasiado en contestar al cerrar (v0.220.0): el juego siguiente va en otro hilo */
  desechar?(): void
  /** No contesta: se termina su hilo tal como esté */
  terminar?(): void
  /** Ritmo propio (v0.33.0): solo en el hilo aparte */
  readonly ritmo?: RitmoConexion
}

/**
 * El bucle de fotogramas del hilo (`ritmoPropio.ts`), visto desde la página. Los avisos no esperan
 * respuesta: los botones tienen que llegar cuanto antes.
 */
export interface RitmoConexion {
  arrancar(entrada: EntradaRitmo, velocidad: number, limite30: boolean): void
  parar(): void
  entrada(e: EntradaRitmo): void
  /** Cuándo empieza la tanda siguiente (`horaComun`, v0.174.0); 0 si no se sabe */
  proxima(): number
  /** Cuánto tiene que correrse el reloj del hilo para que las imágenes lleguen a tiempo a la pantalla (v0.174.0) */
  fase(c: CorreccionFase): void
  /** Pulso de la pantalla (v0.41.0): los fotogramas que tocan en este refresco */
  pulso(n: number, ritmoReal: number): void
  velocidad(v: number): void
  limite30(activo: boolean): void
  /** Modo fresco (v0.134.0) */
  fresco(auto: boolean, mejor: number): void
  /** Canal directo al procesador de audio, con su frecuencia y la cola que se busca */
  sonido(puerto: MessagePort, frecuenciaSalida: number, objetivo: number, memoria?: SharedArrayBuffer | null): void
  vaciarSonido(): void
  medida(): Promise<MedidaRitmo>
  /** Imágenes nuevas y fallos que manda el hilo por su cuenta */
  alEvento(f: ((e: EventoRitmo) => void) | null): void
}

/** El motor en el hilo principal: las mismas llamadas, sin mensajes. */
class ConexionLocal implements ConexionMotor {
  readonly enHilo = false
  private motor: Motor | null = null

  private usar(): Motor {
    if (!this.motor) throw new Error('No hay ningún juego abierto en el motor')
    return this.motor
  }

  async crear(c: ConfigMotor): Promise<InfoMotor> {
    const { motor, info } = await Motor.crear(c)
    this.motor = motor
    return info
  }

  fotogramas = async (p: PeticionFotogramas) => this.usar().fotogramas(p)
  partidaSiCambia = async (depaso?: boolean) => this.usar().partidaSiCambia(depaso)
  sombreadoresSiCambian = async () => this.usar().sombreadoresSiCambian()
  guardarEstado = async (pocoAPoco?: boolean) => this.usar().guardarEstado(pocoAPoco)
  cargarEstado = async (datos: Uint8Array) => this.usar().cargarEstado(datos)
  deshacerCarga = async () => this.usar().deshacerCarga()
  irA = async (estado: Uint8Array, botones: number) => this.usar().irA(estado, botones)
  ponerDisposicion = async (d: Disposicion) => this.usar().ponerDisposicion(d)
  puntero = async (x: number | null, y: number, pantallas: PantallasDS, principal: PrincipalDS) => this.usar().puntero(x, y, pantallas, principal)
  opcion = async (clave: string, valor: string) => this.usar().opcion(clave, valor)
  imagenReal = async () => this.usar().imagenReal()
  reiniciar = async () => this.usar().reiniciar()
  discos = async () => this.usar().discos()
  idDisco = async () => this.usar().idDisco()
  cambiarDisco = async (indice: number, ya?: boolean) => this.usar().cambiarDisco(indice, ya)
  ponerTrucos = async (codigos: string[]) => this.usar().ponerTrucos(codigos)
  sumaDisco = async () => this.usar().sumaDisco()
  ponerMando = async (tipo: number) => this.usar().ponerMando(tipo)
  ponerAdelanto = async (n: number, material?: MaterialAdelanto, sinLimite?: boolean) => this.usar().ponerAdelanto(n, material, sinLimite)
  capturarFotograma = async () => this.usar().capturarFotograma()
  recogerCaptura = async () => this.usar().recogerCaptura()
  descargar = async () => {
    this.motor?.descargar()
    this.motor = null
  }
}

/**
 * Lo que se espera como mucho a que muera un hilo terminado antes de abrir otro juego (v0.129.0). `terminate()` no es
 * inmediato: con los hilos de un núcleo grande dentro, Chromium tarda unos 2 s, y mientras hay dos consolas en la memoria
 */
const MS_HILO_MUERTO = 3000
/** Y lo que se le deja después para soltar la memoria: en WebKitGTK, de 200 a 400 ms tras soltar su permiso */
const MS_SOLTAR_MEMORIA = 400
/** Hilos terminados que aún no han muerto */
const muriendo = new Set<Promise<void>>()
let hilosCreados = 0

/** El hilo, compartido por todas las partidas; se vuelve a crear si se cae. */
class Hilo {
  /** Lo tienen el hilo y los de su núcleo mientras viven (`candado.ts`) */
  private readonly candado = `puchi-motor-${Date.now()}-${++hilosCreados}`
  private readonly hilo: Worker
  private readonly vistas = VistasPagina.crear()
  private siguiente = 1
  private readonly pendientes = new Map<number, { resolver: (r: unknown) => void; rechazar: (e: unknown) => void }>()
  caido = false
  /**
   * Ha tenido dentro Play! con dos hilos, o un intento de abrirlo que ha fallado (v0.60.0): sus hilos y su
   * memoria no se liberan, así que no se vuelve a usar para otra partida y se termina al acabar la suya
   */
  desechable = false
  /** A quién se pasan los eventos del ritmo propio (imágenes y fallos) */
  alEvento: ((e: EventoRitmo) => void) | null = null

  constructor() {
    this.hilo = new Worker(new URL('./motor.worker.ts', import.meta.url), { type: 'module' })
    this.hilo.onmessage = (e: MessageEvent<{ id: number; r?: unknown; error?: string } | EventoRitmo | MensajeRegistro | MensajeCaptura>) => {
      if ('captura' in e.data) {
        guardarCapturaDibujo(e.data.captura)
        return
      }
      if ('registro' in e.data) {
        if (!e.data.soloRastro) registrar('info', e.data.registro, e.data.datos)
        // Por si la app se cierra sola con el juego abierto (v0.81.6)
        if (e.data.registro === 'Arranque de GameCube') anotarRastroGc(e.data.datos)
        return
      }
      if ('evento' in e.data) {
        if (this.alEvento) this.alEvento(e.data)
        else if (e.data.evento === 'imagen') {
          e.data.imagenes.imagen.close()
          e.data.imagenes.mini?.close()
        }
        // Recibida (enseñada o soltada): el hilo puede mandar la siguiente (v0.43.0). Sin mensaje si no lo espera (v0.138.0)
        if (e.data.evento === 'imagen' && (this.vistas?.sumar() ?? true)) this.avisar('ritmoImagenVista')
        return
      }
      const p = this.pendientes.get(e.data.id)
      if (!p) return
      this.pendientes.delete(e.data.id)
      if (e.data.error !== undefined) p.rechazar(new Error(e.data.error))
      else p.resolver(e.data.r)
    }
    const caer = (motivo: string) => {
      if (this.caido) return
      this.caido = true
      // Un hilo caído no se deja vivo (v0.43.0): seguía haciendo fotogramas sin recibir los botones, y el
      // siguiente juego abría otro hilo con otro núcleo en memoria. La partida se entera como de un fallo
      this.hilo.terminate()
      void this.alMorir()
      registrar('error', 'El hilo del motor se ha caído', { motivo })
      for (const p of this.pendientes.values()) p.rechazar(new HiloCaido(motivo))
      this.pendientes.clear()
      this.alEvento?.({ evento: 'fallo', mensaje: `El hilo del motor se ha caído: ${motivo}` })
    }
    this.avisar('candado', [this.candado])
    if (this.vistas) this.avisar('vistas', [this.vistas.memoria])
    // Un fichero que no se carga llega como un evento sin mensaje, y se leía «[object Event]» (v0.129.1)
    this.hilo.onerror = (e) => caer(!e.message || e.message.includes('[object ') ? 'No se ha podido cargar una parte de la app. Ciérrala del todo y vuelve a abrirla.' : e.message)
    this.hilo.onmessageerror = () => caer('Mensaje del hilo ilegible')
  }

  llamar<T>(metodo: string, args: unknown[] = [], transferir: Transferable[] = []): Promise<T> {
    if (this.caido) return Promise.reject(new ErrorHilo('El hilo del motor se ha caído'))
    const id = this.siguiente++
    return new Promise<T>((resolver, rechazar) => {
      this.pendientes.set(id, { resolver: resolver as (r: unknown) => void, rechazar })
      try {
        this.hilo.postMessage({ id, metodo, args }, transferir)
      } catch (e) {
        this.pendientes.delete(id)
        rechazar(new ErrorHilo((e as Error)?.message ?? 'No se ha podido hablar con el hilo'))
      }
    })
  }

  proxima(): number {
    return this.vistas?.proxima() ?? 0
  }

  /** Aviso sin respuesta (id 0). */
  avisar(metodo: string, args: unknown[] = [], transferir: Transferable[] = []): void {
    if (this.caido) return
    try {
      this.hilo.postMessage({ id: 0, metodo, args }, transferir)
    } catch {
      // si el hilo se ha caído, lo dirá la siguiente llamada
    }
  }

  /** Devuelve cuándo ha muerto de verdad: los ms que ha tardado, o null si no se sabe */
  terminar(): Promise<number | null> {
    this.caido = true
    this.hilo.terminate()
    // Lo que estuviera esperando respuesta no la va a tener (v0.60.0: antes se quedaba esperando siempre)
    for (const p of this.pendientes.values()) p.rechazar(new ErrorHilo('El hilo del motor se ha cerrado'))
    this.pendientes.clear()
    return this.alMorir()
  }

  /** El siguiente juego espera a esto antes de reservar su memoria (`abrirMotor`) */
  private alMorir(): Promise<number | null> {
    if (typeof navigator === 'undefined' || !navigator.locks) return Promise.resolve(null)
    const t0 = performance.now()
    const corte = new AbortController()
    const limite = setTimeout(() => corte.abort(), MS_HILO_MUERTO)
    const ms = navigator.locks
      .request(this.candado, { signal: corte.signal }, () => Math.round(performance.now() - t0))
      .catch(() => {
        void this.anotarTarde(t0)
        return null
      })
      .finally(() => clearTimeout(limite))
    const fin: Promise<void> = ms
      .then(() => new Promise((r) => setTimeout(r, MS_SOLTAR_MEMORIA)))
      .then(() => {
        muriendo.delete(fin)
      })
    muriendo.add(fin)
    return ms
  }

  /** No ha muerto a tiempo (en el iPhone, tras Gran Turismo 4): cuántos hilos quedaban y cuándo mueren (v0.135.0) */
  private async anotarTarde(t0: number): Promise<void> {
    const quedan = await navigator.locks.query().then((q) => (q.held ?? []).filter((l) => l.name === this.candado).length).catch(() => -1)
    const corte = new AbortController()
    const limite = setTimeout(() => corte.abort(), 60_000)
    const ms = await navigator.locks.request(this.candado, { signal: corte.signal }, () => Math.round(performance.now() - t0)).catch(() => null)
    clearTimeout(limite)
    registrar('info', 'Hilo del motor cerrado tarde', { quedan, ...(ms === null ? { sinSoltar: true } : { ms }) })
  }
}

/**
 * Núcleos que solo van en el hilo del motor (leen el disco con FileReaderSync): PlayStation 2 (Play!),
 * GameCube (Dolphin) y PS Vita (Vita3K). Tardan más en abrir y, si fallan, el hilo se descarta
 */
const soloEnHilo = (n: NombreNucleo) => n === 'play' || n === 'dolphin' || n === 'vita'

/**
 * Núcleos que reservan mucha memoria (v0.94.1): al cerrar el juego se termina el hilo, que se la lleva entera, en
 * lugar de esperar al recolector de Safari. GameCube y PS Vita, además, no se sueltan del todo por dentro. Desde la
 * v0.108.0, también la Nintendo 64 y la PlayStation en alta resolución: lo de la tarjeta gráfica se iba sumando al reabrir.
 */
const NUCLEOS_GRANDES: Partial<Record<NombreNucleo, string>> = { dolphin: 'GameCube', vita: 'PS Vita', azahar: 'Nintendo 3DS', ppsspp: 'PSP', flycast: 'Dreamcast', n64: 'Nintendo 64' }

/** Lo que se espera a que el motor suelte un juego */
const MS_DESCARGAR = 8000

let hilo: Hilo | null = null
/** Número de la última partida abierta en el hilo */
let partidas = 0

function hiloVivo(): Hilo {
  if (!hilo || hilo.caido || hilo.desechable) {
    hilo = new Hilo()
    // Los núcleos preparados eran del hilo de antes
    preparadosEnHilo.clear()
  }
  return hilo
}

class ConexionHilo implements ConexionMotor {
  readonly enHilo = true
  private readonly h = hiloVivo()

  /** Partida de este juego en el hilo (v0.43.0): un «descargar» tardío de la anterior no quita esta */
  private readonly partida = ++partidas

  /** El núcleo de esta partida (para el registro al cerrar) */
  private nucleo: NombreNucleo | null = null

  async crear(c: ConfigMotor): Promise<InfoMotor> {
    this.nucleo = c.nucleo
    let espera = 0
    const limite = new Promise<never>((_, rechazar) => {
      espera = window.setTimeout(() => rechazar(new ErrorHilo('El hilo del motor no contesta')), c.sombreadores?.length || c.disco || soloEnHilo(c.nucleo) ? ESPERA_CREAR_CON_SOMBREADORES_MS : ESPERA_CREAR_MS)
    })
    try {
      // La ROM viaja sin copiarse (v0.43.0): con una DS de 256 MB, la copia de la página y la del hilo
      // sumaban otro tanto a lo que ya ocupa el núcleo, y el iPhone se quedaba sin memoria
      const info = await Promise.race([this.h.llamar<InfoMotor>('crear', [c, this.partida], c.rom ? [c.rom] : []), limite])
      this.seTermina = (info.hilos ?? 1) > 1 || !!NUCLEOS_GRANDES[c.nucleo] || !!c.opciones?.[OPCION_ESCALA_PSX]
      if (this.seTermina) this.h.desechable = true
      return info
    } catch (e) {
      // Si no contesta, se descarta: la próxima vez se crea otro. Con PlayStation 2, también si falla:
      // Play! puede haber arrancado ya su hilo con toda su memoria, y reabrir el juego cargaría otro (v0.60.0)
      if (e instanceof ErrorHilo || soloEnHilo(c.nucleo) || NUCLEOS_GRANDES[c.nucleo]) {
        this.h.desechable = true
        void this.h.terminar()
      }
      throw e
    } finally {
      clearTimeout(espera)
    }
  }

  fotogramas = (p: PeticionFotogramas) => this.h.llamar<ResultadoFotogramas>('fotogramas', [p])
  partidaSiCambia = (depaso?: boolean) => this.h.llamar<{ datos: Uint8Array; rtc?: Uint8Array } | null>('partidaSiCambia', [depaso])
  sombreadoresSiCambian = () => this.h.llamar<FicheroSombreadores[] | null>('sombreadoresSiCambian')
  guardarEstado = (pocoAPoco?: boolean) => this.h.llamar<{ datos: Uint8Array; captura?: ArrayBuffer } | null>('guardarEstado', [pocoAPoco])
  cargarEstado = (datos: Uint8Array) => this.h.llamar<{ ok: boolean; imagenes: Imagenes | null; ms?: [number, number] }>('cargarEstado', [datos])
  deshacerCarga = () => this.h.llamar<{ ok: boolean; imagenes: Imagenes | null }>('deshacerCarga')
  irA = (estado: Uint8Array, botones: number) => this.h.llamar<Imagenes | null>('irA', [estado, botones], [estado.buffer as ArrayBuffer])
  ponerDisposicion = (d: Disposicion) => this.h.llamar<Imagenes | null>('ponerDisposicion', [d])
  puntero = (x: number | null, y: number, pantallas: PantallasDS, principal: PrincipalDS) => this.h.llamar<void>('puntero', [x, y, pantallas, principal])
  opcion = (clave: string, valor: string) => this.h.llamar<void>('opcion', [clave, valor])
  imagenReal = () => this.h.llamar<ImagenReal | null>('imagenReal')
  reiniciar = () => this.h.llamar<void>('reiniciar')
  discos = () => this.h.llamar<{ total: number; actual: number }>('discos')
  idDisco = () => this.h.llamar<string>('idDisco')
  cambiarDisco = (indice: number, ya?: boolean) => this.h.llamar<boolean>('cambiarDisco', [indice, ya])
  ponerTrucos = (codigos: string[]) => this.h.llamar<number>('ponerTrucos', [codigos])
  sumaDisco = () => this.h.llamar<string>('sumaDisco', [])
  ponerMando = (tipo: number) => this.h.llamar<void>('ponerMando', [tipo])
  // Todo viaja sin copiarse. En las pruebas de Neo Geo, la misma BIOS va dos veces: se transfiere una
  ponerAdelanto = (n: number, material?: MaterialAdelanto, sinLimite?: boolean) =>
    this.h.llamar<ResultadoAdelanto>('ponerAdelanto', [n, material, sinLimite], [...new Set([...(material?.rom ? [material.rom] : []), ...(material?.sistema ?? []).map((f) => f.datos)])])
  capturarFotograma = () => this.h.llamar<boolean>('capturarFotograma')
  recogerCaptura = () => this.h.llamar<Uint8Array | null>('recogerCaptura')
  /** El manejador de eventos de esta partida: al descargar se quita solo si sigue siendo el suyo */
  private miEvento: ((e: EventoRitmo) => void) | null = null
  /** Al cerrar el juego se termina el hilo: PlayStation 2 con dos hilos (v0.60.0) y los `NUCLEOS_GRANDES` */
  private seTermina = false
  descargar = async () => {
    if (this.h.alEvento === this.miEvento) this.h.alEvento = null
    // Colgado en `descargar`, el hilo se quedaba con toda la memoria del juego (v0.220.0)
    const limite = window.setTimeout(() => this.terminar(), MS_DESCARGAR)
    try {
      return await this.h.llamar<void>('descargar', [this.partida])
    } finally {
      clearTimeout(limite)
      // Los hilos de Play! viven dentro del hilo del motor con toda la memoria compartida del juego, y Play!
      // no se puede parar por dentro: se termina el hilo del motor. Nadie más lo usa (desechable): la
      // siguiente partida, aunque se abra antes de acabar este cierre, ya va en otro
      if ((this.seTermina || this.h.desechable) && !this.h.caido) {
        const que = !this.seTermina ? 'un cierre lento' : (this.nucleo && NUCLEOS_GRANDES[this.nucleo]) ?? (this.nucleo === 'psx' ? 'PlayStation en alta resolución' : 'PlayStation 2 con dos hilos')
        void this.h.terminar().then((ms) => registrar('info', `Hilo del motor cerrado tras ${que}`, ms === null ? { sinSoltar: true } : { ms }))
      }
    }
  }
  desechar = () => {
    this.h.desechable = true
  }
  terminar = () => {
    if (this.h.caido) return
    this.h.desechable = true
    registrar('aviso', 'El motor no contesta al cerrar: se termina su hilo', { nucleo: this.nucleo })
    void this.h.terminar()
  }
  readonly ritmo: RitmoConexion = {
    arrancar: (entrada, velocidad, limite30) => this.h.avisar('ritmoArrancar', [entrada, velocidad, limite30]),
    parar: () => this.h.avisar('ritmoParar'),
    entrada: (e) => this.h.avisar('ritmoEntrada', [e]),
    proxima: () => this.h.proxima(),
    fase: (c) => this.h.avisar('ritmoFase', [c]),
    pulso: (n, ritmoReal) => this.h.avisar('ritmoPulso', [n, ritmoReal, horaComun()]),
    velocidad: (v) => this.h.avisar('ritmoVelocidad', [v]),
    limite30: (activo) => this.h.avisar('ritmoLimite30', [activo]),
    fresco: (auto, mejor) => this.h.avisar('ritmoFresco', [auto, mejor]),
    sonido: (puerto, frecuenciaSalida, objetivo, memoria) => this.h.avisar('ritmoSonido', [puerto, frecuenciaSalida, objetivo, memoria], [puerto]),
    vaciarSonido: () => this.h.avisar('ritmoVaciarSonido'),
    medida: () => this.h.llamar<MedidaRitmo>('ritmoMedida'),
    alEvento: (f) => {
      this.h.alEvento = f
      this.miEvento = f
    },
  }
}

/**
 * Abre el juego en el motor: en el hilo aparte si se puede (y si no se ha desactivado en Ajustes); si
 * el hilo no arranca o no contesta, en el hilo principal. Un fallo del juego (ROM o núcleo) no cambia
 * de hilo: se devuelve tal cual.
 */
export async function abrirMotor(
  c: ConfigMotor,
  enHilo: boolean,
  releerRom?: () => Promise<ArrayBuffer | undefined>,
): Promise<{ conexion: ConexionMotor; info: InfoMotor; motivoLocal?: string }> {
  if (enHilo && typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined') {
    try {
      // Con el hilo del juego anterior aún vivo, dos consolas en la memoria (v0.129.0): se espera a que muera
      while (muriendo.size) await Promise.all(muriendo)
      const conexion = new ConexionHilo()
      try {
        return { conexion, info: await conexion.crear(c) }
      } catch (e) {
        // Si se cae al abrir con los dos hilos del núcleo, el juego se abre con uno: más despacio, pero se abre (v0.129.1)
        const uno = e instanceof HiloCaido ? conUnHilo(c) : null
        if (!uno) throw e
        registrar('aviso', 'No se puede abrir con dos hilos: se abre con uno', { nucleo: c.nucleo })
        while (muriendo.size) await Promise.all(muriendo)
        const otra = new ConexionHilo()
        return { conexion: otra, info: await otra.crear(uno) }
      }
    } catch (e) {
      // Los juegos en disco solo funcionan en el hilo aparte (se leen con FileReaderSync): sin él, el error del
      // hilo, no otro del principal (v0.60.0, PlayStation 2; v0.94.1, todos)
      if (!(e instanceof ErrorHilo) || soloEnHilo(c.nucleo) || c.disco) throw e
      // La ROM se fue al hilo (v0.43.0): se vuelve a leer para abrirlo aquí
      const rom = c.rom && c.rom.byteLength === 0 ? await releerRom?.() : c.rom
      const local = new ConexionLocal()
      return { conexion: local, info: await local.crear({ ...c, rom }), motivoLocal: e.message }
    }
  }
  const local = new ConexionLocal()
  return { conexion: local, info: await local.crear(c), motivoLocal: enHilo ? 'Sin hilos ni OffscreenCanvas' : 'Desactivado en Ajustes' }
}

/** Núcleos que ya están compilados en el hilo (para el registro de la apertura). */
const preparadosEnHilo = new Set<NombreNucleo>()
export const preparadoEnHilo = (n: NombreNucleo) => preparadosEnHilo.has(n)

/**
 * Deja compilado un núcleo donde se va a usar: en el hilo aparte o, si no, en el principal (v0.28.0,
 * en el hilo desde la v0.31.0).
 */
export async function prepararMotor(n: NombreNucleo, enHilo: boolean): Promise<'hilo' | 'principal'> {
  if (enHilo && typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined') {
    try {
      await hiloVivo().llamar('preparar', [n])
      preparadosEnHilo.add(n)
      return 'hilo'
    } catch (e) {
      if (!(e instanceof ErrorHilo)) throw e
    }
  }
  await prepararNucleo(n)
  return 'principal'
}
