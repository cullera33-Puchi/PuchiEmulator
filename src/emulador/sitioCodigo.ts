/**
 * El sitio de Safari para el código compilado (v0.230.0).
 *
 * Es fijo y lo comparten todos los hilos de la app. Los traductores de cada consola crean un módulo de WebAssembly por
 * trozo del juego, y los que se dejan de usar no dejan su sitio hasta que Safari hace limpieza. Si se llena, un módulo
 * nuevo falla («Out of executable memory») y ese trozo del juego se queda en el intérprete: Jak and Daxter, con muchas
 * cargas seguidas, acababa a tirones (registro del 1/1). La PlayStation 2 lo lleva su núcleo, que corre en su propio hilo;
 * aquí, las demás: al fallar se pide la limpieza y se prueba otra vez, sin que los núcleos se enteren.
 */

/** Lo que dura la limpieza, y la larga, si la corta no ha bastado */
const MS_LIMPIEZA = 150
const MS_LIMPIEZA_LARGA = 400
/** Lo menos entre una limpieza y otra, porque cada una para el juego un momento, y hasta cuánto crece si no sirven */
const ESPERA = 3000
const ESPERA_MAX = 12000
/** Creado desde la última limpieza para hacer otra al cargar un estado, con el juego ya parado */
const MB_AL_CARGAR = 12

const VACIO = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])

/**
 * Safari solo hace limpieza si se reserva mucha memoria: se reserva y se suelta, sin tocarla. Los objetos pequeños, porque
 * la limpieza va en otro hilo y espera a que este pida algo. Y al final, módulos vacíos, que no ocupan sitio: los objetos ya
 * recogidos se destruyen al crear otros de la misma clase, y un módulo que no cabe falla antes de llegar a serlo.
 */
export function limpiarSitio(ms: number, crear: (b: Uint8Array<ArrayBuffer>) => unknown, reloj: () => number = () => performance.now()): void {
  try {
    const t0 = reloj()
    let guardada: ArrayBuffer | null = new ArrayBuffer(96 << 20)
    let x: unknown = guardada
    for (let i = 0; reloj() - t0 < ms; i++) {
      if (i % 4 === 0) x = new ArrayBuffer(40 << 20)
      if (reloj() - t0 > ms / 2) guardada = null
      for (let k = 0; k < 5000; k++) x = [k]
    }
    void x
    void guardada
  } catch {
    // Sin memoria para reservar: lo que se haya recogido ya
  }
  try {
    for (let k = 0; k < 400; k++) crear(VACIO)
  } catch {
    // Ni para eso
  }
}

export const faltaSitio = (e: unknown): boolean => /executable memory/i.test(String(e))

export class SitioCodigo {
  /** Veces que no cabía, y las que ni con la limpieza */
  falta = 0
  sigue = 0
  /** La PlayStation 2 lo lleva su núcleo, también cuando va en este hilo */
  activo = true
  private bytes = 0
  private hasta = 0
  private limpiado = -1e9
  private espera = ESPERA

  private readonly limpiar: (ms: number) => void
  private readonly reloj: () => number

  constructor(limpiar: (ms: number) => void, reloj: () => number = () => performance.now()) {
    this.limpiar = limpiar
    this.reloj = reloj
  }

  /** Crea algo que necesita sitio; si no cabe, limpia y prueba otra vez */
  crear<T>(hacer: () => T, bytes = 0): T {
    this.bytes += bytes
    try {
      return hacer()
    } catch (e) {
      if (!this.haz(e, bytes)) throw e
      try {
        return hacer()
      } catch (otra) {
        this.niAsi(otra)
        throw otra
      }
    }
  }

  /** Lo mismo con lo que se crea sin esperar */
  async crearLuego<T>(hacer: () => Promise<T>, bytes = 0): Promise<T> {
    this.bytes += bytes
    try {
      return await hacer()
    } catch (e) {
      if (!this.haz(e, bytes)) throw e
      try {
        return await hacer()
      } catch (otra) {
        this.niAsi(otra)
        throw otra
      }
    }
  }

  /** Limpia, si es falta de sitio y toca. Con true, vale la pena intentarlo otra vez */
  private haz(e: unknown, bytes: number): boolean {
    const t = this.reloj()
    if (!this.activo || !faltaSitio(e) || t < this.hasta || t - this.limpiado < ESPERA) return false
    // Un buen rato sin que falte: como la primera vez
    if (t - this.limpiado > ESPERA_MAX * 4) this.espera = ESPERA
    this.falta++
    this.limpiar(this.espera > ESPERA ? MS_LIMPIEZA_LARGA : MS_LIMPIEZA)
    this.limpiado = this.reloj()
    this.bytes = bytes
    return true
  }

  private niAsi(e: unknown): void {
    if (!faltaSitio(e)) return
    this.sigue++
    this.hasta = this.reloj() + this.espera
    this.espera = Math.min(this.espera * 2, ESPERA_MAX)
  }

  /** Tras cargar un estado: varias consolas traducen el juego otra vez, y lo de antes sobra */
  alCargar(): void {
    const falta = this.reloj() < this.hasta
    if (!this.activo || (this.bytes < MB_AL_CARGAR << 20 && !falta)) return
    this.bytes = 0
    this.hasta = 0
    this.espera = ESPERA
    this.limpiar(falta ? MS_LIMPIEZA_LARGA : MS_LIMPIEZA)
    this.limpiado = this.reloj()
  }

  medida(): Record<string, number> {
    return this.falta ? { sinSitio: this.falta, sigueSinSitio: this.sigue } : {}
  }
}

let sitio: SitioCodigo | null = null

/** Pone la vigilancia en los módulos que se creen en este hilo. Una vez */
export function vigilarSitio(): SitioCodigo {
  if (sitio) return sitio
  const { Module, Instance } = WebAssembly
  const s = new SitioCodigo((ms) => limpiarSitio(ms, (b) => new Module(b)))
  sitio = s
  // Lo demás (`instanceof`, `Module.exports`…), el de siempre
  const vigila = <T extends typeof Module | typeof Instance>(clase: T): T =>
    new Proxy(clase, {
      construct: (c, args: [BufferSource | WebAssembly.Module, ...unknown[]]) => s.crear(() => Reflect.construct(c, args) as object, (args[0] as BufferSource)?.byteLength ?? 0),
    })
  for (const [nombre, clase] of [['Module', Module], ['Instance', Instance]] as const)
    Object.defineProperty(WebAssembly, nombre, { value: vigila(clase), configurable: true, writable: true })
  // La GameCube y el código guardado de la 3DS los crean sin esperar
  const { compile, instantiate } = WebAssembly
  const luego: [string, (...a: unknown[]) => Promise<unknown>][] = [
    ['compile', (...a) => s.crearLuego(() => Reflect.apply(compile, WebAssembly, a), (a[0] as BufferSource)?.byteLength ?? 0)],
    ['instantiate', (...a) => s.crearLuego(() => Reflect.apply(instantiate, WebAssembly, a))],
  ]
  for (const [nombre, value] of luego) Object.defineProperty(WebAssembly, nombre, { value, configurable: true, writable: true })
  return s
}

/** La de este hilo, si se ha puesto */
export const sitioCodigo = (): SitioCodigo | null => sitio
