/**
 * GameCube: el código del juego traducido en otro hilo y guardado en el iPhone (v0.81.14).
 *
 * Igual que `activarTraductor` y `revisarModulos` (`traductorGc.ts`), pero sin parar el juego: el hilo del
 * traductor (`traductorGc.worker.ts`) hace el trabajo y aquí solo se compila y se pone lo que llega, entre
 * campo y campo. Mientras tanto, lo que falta lo hace el intérprete de Dolphin:
 * - El ejecutable (DOL): al arrancar, hasta que llega su traducción.
 * - Los módulos del juego (.rel): la carrera de F-Zero GX, unos 3 s de traducción, ya no para el juego.
 * - Las continuaciones: Dolphin pide la de una dirección (vuelta 2 de `puchi_tr_continuacion`, «pedida») y
 *   sigue con el intérprete hasta que está puesta. Antes, cada una paraba el juego de 2 a 11 ms.
 * Lo traducido se guarda en OPFS (`cacheGc.ts`) con una clave de todo lo que decide el resultado: la sesión
 * siguiente se pone al momento, sin traducir, y el hilo del traductor solo vuelve a analizarlo, sin prisa, para
 * las continuaciones (si el análisis no sale igual, se quita y se traduce otra vez).
 */
import type { MensajeAlTraductor, MensajeDelTraductor, PeticionModulo, TrozoRam } from './traductorGc.worker'
import {
  Casillas,
  casillaDe,
  claveModulo,
  entornoDolphin,
  modulosEnRam,
  ponerEnMapa,
  porCasilla,
  prepararTraductor,
  sumaTexto,
  textoCambiado,
  type CambioModulos,
  type InfoTraductor,
  type ModuloConTraductor,
  type ModuloRel,
  type PreparacionTr,
  type Traductor,
} from './traductorGc'

declare const __VERSION_TRADUCCION_GC__: string

/** Las medidas que lee «Rendimiento» (las de siempre y las de este modo) */
export interface MedidasAparte {
  traducidos: number
  quitados: number
  msTraducir: number
  kbModulo: number
  funciones: number
  fallidos: number
  msContinuaciones: number
  maxContinuacion: number
  reanudaciones: number
  entradasReanudacion: number
  /** Lotes de reanudaciones de la vez anterior (v0.81.17): cuántos, sus funciones y entradas, y lo que tardan */
  lotes: number
  loteFunciones: number
  loteEntradas: number
  msLotes: number
  /** Continuaciones pedidas al hilo, puestas y las que no tienen (acumulado) */
  pedidas: number
  puestas: number
  sinContinuacion: number
  /** Lo que tarda en llegar una continuación desde que se pide (la más larga desde la última lectura) */
  maxEsperaCont: number
  /** Pedidas que ya cubría una función traducida entera */
  cubiertas: number
  /** Lo que cuesta en este hilo poner las continuaciones (instanciarlas) */
  msPonerCont: number
  maxPonerCont: number
  /** De la caché: el ejecutable y los módulos que han salido de ella, y los que no encajaban */
  cacheDol: boolean
  cacheModulos: number
  cacheMal: number
}

interface ModuloPuesto {
  clave: string
  id: number
  base: number
  textos: { dir: number; tam: number }[]
  copias: Uint32Array[]
  depende: string[]
}

/** Lo que el hilo del motor necesita del módulo de Dolphin para este modo */
type ModuloAparte = ModuloConTraductor

export interface OpcionesAparte {
  hw?: boolean
  reloj?: boolean
  /** Sin caché (pruebas) */
  sinCache?: boolean
  /** Sin módulos (la app se cerró la vez anterior al traducir uno): no se piden al empezar */
  sinModulos?: boolean
  /** Crea el hilo del traductor (el arnés de pruebas pone el suyo) */
  crearHilo?: () => Worker
  /** La carpeta de los núcleos, para que el hilo cargue el traductor */
  raiz: string
  /** Para el registro: cuando se pone algo (el DOL, un módulo) o falla */
  alAviso?: (paso: string, datos: Record<string, number | string>) => void
}

/** Copia un trozo de la RAM de la consola */
function copiarRam(m: ModuloAparte, dir: number, tam: number): Uint8Array {
  const p = (m._gc_tr_ram() >>> 0) + ((dir >>> 0) & 0x01ffffff)
  return m.HEAPU8.slice(p, p + tam)
}

/** El código que manda el hilo: ya compilado o, si el navegador no deja mandarlo así, en bytes */
async function compilado(c: { compilado?: WebAssembly.Module; bytes?: Uint8Array }): Promise<WebAssembly.Module> {
  if (c.compilado) return c.compilado
  if (!c.bytes) throw new Error('sin código')
  return WebAssembly.compile(c.bytes as BufferSource)
}

export class TraductorAparte {
  readonly medidas: MedidasAparte = {
    traducidos: 0, quitados: 0, msTraducir: 0, kbModulo: 0, funciones: 0, fallidos: 0, msContinuaciones: 0, maxContinuacion: 0,
    reanudaciones: 0, entradasReanudacion: 0, lotes: 0, loteFunciones: 0, loteEntradas: 0, msLotes: 0, pedidas: 0, puestas: 0, sinContinuacion: 0, maxEsperaCont: 0, cubiertas: 0, msPonerCont: 0, maxPonerCont: 0, cacheDol: false, cacheModulos: 0, cacheMal: 0,
  }
  /** Lo del ejecutable, en cuanto está puesto (para «Rendimiento») */
  info: InfoTraductor | null = null
  error = ''
  readonly modulos: ModuloPuesto[] = []
  private readonly hilo: Worker
  private readonly prep: PreparacionTr
  private readonly version: string
  private readonly descripcion: string
  private tabla: WebAssembly.Table | null = null
  private casillas: Casillas | null = null
  private envModulo: Record<string, WebAssembly.ExportValue> | null = null
  /** Pedidas al hilo: cuándo y con qué módulos puestos (`generacion`) */
  private readonly pedidas = new Map<number, { t: number; gen: number }>()
  /**
   * Las que el hilo no sabe hacer con los módulos de ahora. Se olvidan al poner o quitar un módulo: una
   * dirección del módulo que no tenía continuación mientras no estaba puesto ya la tiene.
   */
  private readonly imposibles = new Set<number>()
  /** Sube cada vez que cambian los módulos puestos */
  private generacion = 0
  /** Módulos vistos sin traducir: su firma la vez anterior (se piden si no ha cambiado) */
  private readonly pendientes = new Map<string, number>()
  /** El módulo que se está traduciendo (uno a la vez) con sus copias del código, para ver si sigue igual */
  private enCurso: { clave: string; mod: ModuloRel; copias: Uint32Array[]; externas: string[]; t0: number } | null = null
  private readonly fallidos = new Set<string>()
  private colaRecibir: Promise<void> = Promise.resolve()
  /** Módulos (con la suma de su código) ya buscados en la caché al verlos por primera vez */
  private readonly probadosCache = new Set<string>()
  private cerrado = false
  private dolDesdeCache = false

  private readonly m: ModuloAparte
  private readonly GC: Traductor
  private readonly opciones: OpcionesAparte

  private constructor(m: ModuloAparte, GC: Traductor, opciones: OpcionesAparte) {
    this.m = m
    this.GC = GC
    this.opciones = opciones
    this.prep = prepararTraductor(m, GC, opciones)
    // La de lo que hace la traducción y no la de la app (v0.107.0, vite.config.ts)
    this.version = typeof __VERSION_TRADUCCION_GC__ === 'string' ? __VERSION_TRADUCCION_GC__ : 'pruebas'
    // Lo que decide el código traducido además del código: las direcciones de Dolphin y las opciones
    this.descripcion = JSON.stringify({ v: this.version, b: this.prep.bases, o: { hw: opciones.hw !== false, reloj: opciones.reloj !== false } })
    this.hilo = (opciones.crearHilo ?? (() => new Worker(new URL('./traductorGc.worker.ts', import.meta.url), { type: 'module' })))()
    // En orden: el ejecutable antes que un módulo que llegue detrás (necesita su tabla)
    this.hilo.onmessage = (e: MessageEvent<MensajeDelTraductor>) => {
      this.colaRecibir = this.colaRecibir.then(() => (this.cerrado ? undefined : this.recibir(e.data))).catch(() => undefined)
    }
    this.hilo.onerror = (e) => {
      // Que el error no suba al hilo del juego: sin esto, la app lo trata como un fallo del motor y el juego se para
      e.preventDefault()
      if (this.cerrado) return
      this.error = this.error || `el hilo del traductor ha fallado (${e.message || 'sin mensaje'})`
      this.opciones.alAviso?.('traductor sin hilo', { trError: this.error })
      // Sin hilo, las continuaciones ya no llegan: que Dolphin las marque y siga con su intérprete
      for (const pc of this.pedidas.keys()) this.imposibles.add(pc)
      this.pedidas.clear()
    }
    this.enviar({ tipo: 'iniciar', raiz: opciones.raiz, bases: this.prep.bases, version: this.version, descripcion: this.descripcion, sinCache: !!opciones.sinCache })
  }

  /** Empieza: prepara Dolphin, crea el hilo y pide (o saca de la caché) la traducción del ejecutable */
  static iniciar(m: ModuloAparte, GC: Traductor, opciones: OpcionesAparte): TraductorAparte {
    const t = new TraductorAparte(m, GC, opciones)
    t.pedirDol()
    // Los módulos que ya están (al seguir una partida): si están en la caché, llegan detrás del ejecutable
    if (!opciones.sinModulos) t.revisar()
    return t
  }

  private enviar(msg: MensajeAlTraductor, transferir: Transferable[] = []): void {
    this.hilo.postMessage(msg, transferir)
  }

  /** El hilo lo saca de la caché o lo traduce, y lo manda compilado */
  private pedirDol(): void {
    this.enviar({ tipo: 'dol', dol: this.prep.dol.slice() })
  }

  private async ponerDol(
    codigo: { compilado?: WebAssembly.Module; bytes?: Uint8Array; kb: number },
    mapa: [number, number][],
    estad: { funciones: number; instrucciones: number; noSoportadas: number; esperas?: number },
    ms: { analisis: number; generar: number; total: number },
    t0: number,
  ): Promise<void> {
    const m = this.m
    const modulo = await compilado(codigo)
    if (this.cerrado) return
    const t1 = performance.now()
    const env = entornoDolphin(m, this.GC, this.prep)
    const inst = new WebAssembly.Instance(modulo, { env })
    const x = inst.exports as Record<string, WebAssembly.ExportValue>
    this.tabla = x.tabla as WebAssembly.Table
    this.casillas = new Casillas(this.tabla)
    this.envModulo = { ...env, tabla: this.tabla, cvt: x.cvt, psqL: x.psqL, psqSt: x.psqSt, recip: x.recip, rsqrte: x.rsqrte, arregla: x.arregla, vacia: x.vacia, mmioL: x.hwL ?? env.mmioL, mmioE: x.hwE ?? env.mmioE }
    ponerEnMapa(m, mapa)
    m.puchiTraductor = { continuacion: (pc: number) => this.continuacion(pc) }
    m._gc_tr_activar(m.addFunction(x.correr as unknown as (...args: number[]) => number, 'ii'))
    this.info = {
      funciones: estad.funciones,
      esperas: estad.esperas ?? 0,
      instrucciones: estad.instrucciones,
      noSoportadas: estad.noSoportadas,
      kbTexto: Math.round(this.prep.len / 1024),
      kbModulo: codigo.kb,
      msAnalisis: Math.round(ms.analisis),
      msGenerar: Math.round(ms.generar),
      msCompilar: Math.round(t1 - t0),
      msTotal: Math.round(ms.total + (t1 - t0)),
    }
  }

  private cambiaronModulos(): void {
    this.generacion++
    this.imposibles.clear()
  }

  /** Dolphin pide la continuación de una dirección (desde su intérprete, en mitad del campo) */
  private continuacion(pc: number): number {
    pc >>>= 0
    if (this.imposibles.has(pc)) return 0
    if (this.cerrado) return 0
    if (!this.pedidas.has(pc)) {
      this.pedidas.set(pc, { t: performance.now(), gen: this.generacion })
      this.medidas.pedidas++
      this.enviar({ tipo: 'continuacion', pc, vigentes: this.vigentes().map((x) => x.clave) })
    }
    return 2
  }

  /** Los módulos puestos que siguen en su sitio (Dolphin quita la región en cuanto el juego invalida su código) */
  private vigentes(): ModuloPuesto[] {
    return this.modulos.filter((x) => x.textos.every((t) => this.m._gc_tr_region(t.dir, t.tam, 2) === 1))
  }

  private async recibir(msg: MensajeDelTraductor): Promise<void> {
    switch (msg.tipo) {
      case 'listo':
        return
      case 'cache':
        this.opciones.alAviso?.('caché', { trCacheFicheros: msg.ficheros, trCacheKb: msg.kb })
        return
      case 'guardado':
        if (msg.error) this.opciones.alAviso?.('caché sin guardar', { trQue: msg.que, trError: msg.error })
        else this.opciones.alAviso?.('caché guardada', { trQue: msg.que, trCacheKb: msg.kb ?? 0, trCacheMs: msg.ms })
        return
      case 'error':
        if (msg.donde === 'modulo' && msg.clave) {
          this.fallidos.add(msg.clave)
          this.medidas.fallidos++
          if (this.enCurso?.clave === msg.clave) this.enCurso = null
          this.opciones.alAviso?.('módulo sin traducir', { trError: msg.mensaje })
          return
        }
        if (msg.donde === 'dol' || msg.donde === 'iniciar') {
          this.error = msg.mensaje
          this.opciones.alAviso?.('sin traducir', { trError: msg.mensaje })
        }
        return
      case 'dol': {
        const t0 = performance.now()
        try {
          await this.ponerDol(msg, msg.mapa, msg.estad, msg.ms, t0)
          if (msg.desdeCache) {
            this.dolDesdeCache = true
            this.medidas.cacheDol = true
            this.opciones.alAviso?.('ejecutable de la caché', { trHuella: msg.huella ?? '', trFunciones: msg.estad.funciones, trKbModulo: msg.kb, trMsTotal: Math.round(msg.ms.total + performance.now() - t0) })
          } else {
            this.opciones.alAviso?.('traducido', { trHuella: msg.huella ?? '', trFunciones: msg.estad.funciones, trKbModulo: msg.kb, trMsTraducir: Math.round(msg.ms.total), trMsCompilar: Math.round(performance.now() - t0) })
          }
        } catch (e) {
          this.error = e instanceof Error ? e.message : String(e)
          this.opciones.alAviso?.('sin traducir', { trError: this.error })
        }
        return
      }
      case 'analizado': {
        if (msg.igual) return
        // Lo que salió de la caché no encaja con el análisis de ahora: se quita y se traduce otra vez
        this.medidas.cacheMal++
        if (msg.clave === 'dol') {
          // El ejecutable puesto sigue valiendo (su código es el bueno); sin su análisis no hay continuaciones
          this.opciones.alAviso?.('caché mal', { trCache: 'dol' })
          return
        }
        const i = this.modulos.findIndex((x) => x.clave === msg.clave)
        if (i >= 0) {
          const x = this.modulos[i]
          for (const t of x.textos) this.m._gc_tr_region(t.dir, t.tam, 0)
          this.casillas?.soltar(this.m, x.clave)
          this.modulos.splice(i, 1)
          this.cambiaronModulos()
          this.enviar({ tipo: 'quitar', claves: [x.clave] })
        }
        this.opciones.alAviso?.('caché mal', { trCache: msg.clave })
        return
      }
      case 'modulo': {
        const c = this.enCurso
        if (!c || c.clave !== msg.clave) {
          this.enviar({ tipo: 'quitar', claves: [msg.clave] })
          return
        }
        this.enCurso = null
        // ¿Sigue el módulo en su sitio y con el mismo código?
        const sigue = modulosEnRam(this.m).some((x) => claveModulo(x) === c.clave) && !textoCambiado(this.m, { textos: c.mod.textos, copias: c.copias })
        if (!sigue) {
          this.enviar({ tipo: 'quitar', claves: [msg.clave] })
          return
        }
        try {
          const t1 = performance.now()
          const base = await this.ponerModulo(c, msg, msg.mapa, msg.fuera)
          if (base < 0) {
            this.enviar({ tipo: 'quitar', claves: [msg.clave] })
            return
          }
          this.enviar({ tipo: 'instalado', clave: msg.clave, base })
          const datos = {
            trModulo: c.mod.id,
            trModuloKb: Math.round(c.mod.textos.reduce((a, t) => a + t.tam, 0) / 1024),
            trModuloFunciones: msg.funciones,
            trModuloKbWasm: msg.kb,
            trModuloMs: msg.msTraducir,
            trModuloMsPoner: Math.round(performance.now() - t1),
            trModuloMsTotal: Math.round(performance.now() - c.t0),
          }
          if (msg.desdeCache) {
            this.medidas.cacheModulos++
            this.opciones.alAviso?.('módulo de la caché', datos)
          } else {
            this.medidas.traducidos++
            this.medidas.msTraducir += msg.msTraducir
            this.medidas.kbModulo += msg.kb
            this.medidas.funciones += msg.funciones
            this.opciones.alAviso?.('módulo traducido', datos)
          }
        } catch (e) {
          this.medidas.fallidos++
          this.fallidos.add(c.clave)
          this.opciones.alAviso?.('módulo sin traducir', { trError: e instanceof Error ? e.message : String(e) })
        }
        return
      }
      case 'continuacion': {
        const pedida = this.pedidas.get(msg.pc)
        if (pedida !== undefined) {
          const espera = performance.now() - pedida.t
          if (espera > this.medidas.maxEsperaCont) this.medidas.maxEsperaCont = espera
        }
        this.medidas.msContinuaciones += msg.ms
        if (msg.ms > this.medidas.maxContinuacion) this.medidas.maxContinuacion = msg.ms
        try {
          if (!msg.compilado && !msg.bytes) {
            this.medidas.cubiertas++
            return
          }
          // Compilada en el otro hilo (o aquí, sin parar el juego); la petición sigue abierta hasta ponerla
          const modulo = await compilado(msg as { compilado?: WebAssembly.Module; bytes?: Uint8Array })
          const { tabla, casillas, envModulo: env } = this
          if (this.cerrado || !tabla || !casillas || !env) return
          if (msg.de !== 'dol' && !this.vigentes().some((x) => x.clave === msg.de)) return
          // Ya puesta por otra petición (una reanudación que la cubre)
          if (!msg.entradas && casillaDe(this.m, msg.pc)) return
          const t0 = performance.now()
          const inst = new WebAssembly.Instance(modulo, { env })
          if (msg.entradas) {
            const base = casillas.pedir(msg.entradas.length)
            if (msg.de !== 'dol') casillas.apuntar(msg.de, base, msg.entradas)
            msg.entradas.forEach((_, i) => tabla.set(base + i, inst.exports['e' + i] as unknown as (...a: unknown[]) => unknown))
            ponerEnMapa(this.m, msg.entradas.map((dir, i) => [dir, base + i] as [number, number]), true)
            this.medidas.reanudaciones++
            this.medidas.entradasReanudacion += msg.entradas.length
          } else {
            const slot = casillas.pedir(1)
            if (msg.de !== 'dol') casillas.apuntar(msg.de, slot, [msg.pc])
            tabla.set(slot, inst.exports.f as unknown as (...a: unknown[]) => unknown)
            ponerEnMapa(this.m, [[msg.pc, slot]])
          }
          const ms = performance.now() - t0
          this.medidas.msPonerCont += ms
          if (ms > this.medidas.maxPonerCont) this.medidas.maxPonerCont = ms
          this.medidas.puestas++
        } catch {
          this.imposibles.add(msg.pc)
        } finally {
          this.pedidas.delete(msg.pc)
        }
        return
      }
      case 'lote': {
        // Las reanudaciones de la vez anterior (v0.81.17): una entrada por bloque de cada función, sin pisar las
        // casillas que ya hay (las funciones principales y lo que ya llegó)
        const t0 = performance.now()
        try {
          const modulo = await compilado(msg)
          const { tabla, casillas, envModulo: env } = this
          if (this.cerrado || !tabla || !casillas || !env) return
          if (msg.de !== 'dol' && !this.vigentes().some((x) => x.clave === msg.de)) return
          const inst = new WebAssembly.Instance(modulo, { env })
          const base = casillas.pedir(msg.entradas.length)
          if (msg.de !== 'dol') casillas.apuntar(msg.de, base, msg.entradas)
          msg.entradas.forEach((_, i) => tabla.set(base + i, inst.exports['e' + i] as unknown as (...a: unknown[]) => unknown))
          ponerEnMapa(this.m, msg.entradas.map((dir, i) => [dir, base + i] as [number, number]), true)
          const ms = msg.ms + performance.now() - t0
          this.medidas.lotes++
          this.medidas.loteFunciones += msg.funciones
          this.medidas.loteEntradas += msg.entradas.length
          this.medidas.msLotes += ms
          this.opciones.alAviso?.('reanudaciones de la vez anterior', { trLote: msg.de === 'dol' ? 'dol' : (this.modulos.find((x) => x.clave === msg.de)?.id ?? -1), trLoteFunciones: msg.funciones, trLoteEntradas: msg.entradas.length, trLotePuntos: msg.puntos, trLoteKb: msg.kb, trLoteMs: Math.round(ms) })
        } catch (e) {
          this.opciones.alAviso?.('reanudaciones sin poner', { trError: e instanceof Error ? e.message : String(e) })
        }
        return
      }
      case 'noEnCache':
        // Visto por primera vez y sin traducir antes: se pedirá en la revisión siguiente si no cambia
        if (this.enCurso?.clave === msg.clave) this.enCurso = null
        return
      case 'sinContinuacion': {
        // Si entretanto han cambiado los módulos, se volverá a pedir con los de ahora
        const pedida = this.pedidas.get(msg.pc)
        this.pedidas.delete(msg.pc)
        if (!pedida || pedida.gen === this.generacion) this.imposibles.add(msg.pc)
        // Dolphin la marcó como pedida, y con la marca no vuelve a preguntar: se le quita (v0.95.3). Sin esto, lo que el
        // juego ejecutaba mientras se traducía su módulo se quedaba en el intérprete para toda la partida (la ordenación
        // de los coches de F-Zero GX: unas 19.000 vueltas del intérprete por campo)
        else this.m._gc_tr_region(msg.pc, 4, 3)
        this.medidas.sinContinuacion++
        return
      }
    }
  }

  /**
   * Pone un módulo traducido (del hilo o de la caché) en la tabla, desde la primera casilla libre, con sus
   * direcciones en el mapa. Devuelve la casilla base (o -1 si ya no hay tabla)
   */
  private async ponerModulo(c: { clave: string; mod: ModuloRel; copias: Uint32Array[]; externas: string[] }, codigo: { compilado?: WebAssembly.Module; bytes?: Uint8Array }, mapa: [number, number][], fuera: { dir: number; tam: number }[]): Promise<number> {
    const modulo = await compilado(codigo)
    const { casillas, envModulo: env } = this
    if (this.cerrado || !casillas || !env) return -1
    // Después de compilar (mientras tanto la tabla ha podido crecer con continuaciones)
    const base = casillas.pedir(mapa.length)
    casillas.apuntar(c.clave, base, porCasilla(mapa, 0, mapa.length))
    try {
      new WebAssembly.Instance(modulo, { env: { ...env, base } })
    } catch (e) {
      casillas.soltar(this.m, c.clave)
      throw e
    }
    const m = this.m
    // Primero la región (limpia lo que hubiera en esas direcciones), después las casillas
    for (const x of c.mod.textos) m._gc_tr_region(x.dir, x.tam, 1)
    ponerEnMapa(m, mapa.map(([a, k]) => [a, base + k] as [number, number]))
    // Las funciones de fuera que solo llama el módulo pierden las marcas de «sin traducción» (v0.81.12)
    for (const x of fuera) m._gc_tr_region(x.dir, x.tam, 3)
    this.modulos.push({ clave: c.clave, id: c.mod.id, base, textos: c.mod.textos, copias: c.copias, depende: c.externas })
    this.cambiaronModulos()
    return base
  }

  /**
   * Cada pocos campos (como `revisarModulos`): quita los módulos que ya no están o han cambiado y pide la
   * traducción de uno nuevo si su código no ha cambiado desde la revisión anterior. Devuelve lo quitado.
   */
  revisar(antesDeTraducir?: (mod: ModuloRel) => void): CambioModulos {
    const r: CambioModulos = { quitados: [] }
    if (this.cerrado) return r
    const m = this.m
    const lista = modulosEnRam(m)
    const claves = new Map(lista.map((x) => [claveModulo(x), x]))
    const quitar = new Set<string>()
    for (const t of this.modulos) {
      const sigue = claves.has(t.clave) && t.textos.every((x) => m._gc_tr_region(x.dir, x.tam, 2) === 1) && !textoCambiado(m, t)
      if (!sigue) quitar.add(t.clave)
    }
    for (let cambio = true; cambio; ) {
      cambio = false
      for (const t of this.modulos) if (!quitar.has(t.clave) && t.depende.some((d) => quitar.has(d))) quitar.add(t.clave), (cambio = true)
    }
    if (quitar.size) {
      for (const t of this.modulos) {
        if (!quitar.has(t.clave)) continue
        for (const x of t.textos) m._gc_tr_region(x.dir, x.tam, 0)
        this.casillas?.soltar(m, t.clave)
        r.quitados.push(t.id)
        this.medidas.quitados++
      }
      const quedan = this.modulos.filter((t) => !quitar.has(t.clave))
      this.modulos.length = 0
      this.modulos.push(...quedan)
      this.cambiaronModulos()
      this.enviar({ tipo: 'quitar', claves: [...quitar] })
    }
    if (this.enCurso) return r
    for (const [clave, mod] of claves) {
      if (this.modulos.some((t) => t.clave === clave) || this.fallidos.has(clave)) continue
      const suma = sumaTexto(m, mod.textos)
      const antes = this.pendientes.get(clave)
      this.pendientes.set(clave, suma)
      if (antes !== suma) {
        // Nuevo (o cambiado): si ya está traducido tal cual en la caché, se pone sin esperar a la revisión siguiente
        const probado = `${clave}:${suma}`
        if (!this.opciones.sinCache && !this.probadosCache.has(probado)) {
          this.probadosCache.add(probado)
          void this.pedirModulo(clave, mod, true)
          break
        }
        continue
      }
      this.pendientes.delete(clave)
      antesDeTraducir?.(mod)
      void this.pedirModulo(clave, mod)
      break
    }
    for (const k of [...this.pendientes.keys()]) if (!claves.has(k)) this.pendientes.delete(k)
    return r
  }

  /** Pide un módulo al hilo: de la caché o, si no está (y no es `soloCache`), traducido */
  private pedirModulo(clave: string, mod: ModuloRel, soloCache = false): void {
    const m = this.m
    // Solo con el DOL (v0.81.19): las llamadas a los otros módulos van por el mapa (`dinamicas` en el traductor). Antes
    // iban por sus casillas, y la traducción (y su clave en la caché) dependía de qué módulos ya estaban puestos y
    // dónde: con la caché, se ponen antes que la primera vez y Wind Waker volvía a traducir 18 de sus 19 módulos
    const externas: string[] = []
    // El código y los datos del módulo, y el código de fuera (el del DOL)
    const textos: TrozoRam[] = mod.textos.map((t) => ({ dir: t.dir, bytes: copiarRam(m, t.dir, t.tam & ~3) }))
    const copias = textos.map((t) => new Uint32Array(t.bytes.slice().buffer))
    const datos: TrozoRam[] = mod.datos.map((d) => ({ dir: d.dir, bytes: copiarRam(m, d.dir, d.tam & ~3) }))
    const otros: TrozoRam[] = this.prep.img.textos.map((t) => ({ dir: t.dir, bytes: copiarRam(m, t.dir, t.tam & ~3) }))
    this.enCurso = { clave, mod, copias, externas, t0: performance.now() }
    const p: PeticionModulo = { clave, id: mod.id, textos: mod.textos, datos: mod.datos.map((d) => ({ dir: d.dir, tam: d.tam & ~3 })), entradas: mod.entradas, trozos: [...textos, ...datos, ...otros], externas }
    this.enviar({ tipo: 'modulo', soloCache, ...p }, p.trozos.map((t) => t.bytes.buffer))
  }

  /** Para «Rendimiento»: lo que hay que contar desde la lectura anterior (y se pone a cero) */
  tomarMedidas(): Record<string, number | string> {
    const e = this.medidas
    const r: Record<string, number | string> = {}
    if (e.traducidos || e.fallidos || e.cacheModulos) {
      Object.assign(r, { trModulos: this.modulos.length, trModulosTraducidos: e.traducidos, trModulosFunciones: e.funciones, trModulosKbWasm: e.kbModulo, trModulosMs: Math.round(e.msTraducir) })
      if (e.quitados) r.trModulosQuitados = e.quitados
      if (e.fallidos) r.trModulosFallidos = e.fallidos
      if (e.cacheModulos) r.trModulosCache = e.cacheModulos
    }
    if (e.cacheDol) r.trCacheDol = 1
    if (e.cacheMal) r.trCacheMal = e.cacheMal
    if (e.pedidas) {
      // En el otro hilo: lo que ha trabajado y lo que ha tardado en llegar la que más
      r.trContPedidas = e.pedidas
      r.trContPuestas = e.puestas
      if (e.sinContinuacion) r.trContSin = e.sinContinuacion
      r.trMsContinuaciones = Math.round(e.msContinuaciones)
      r.trContinuacionMaxMs = Math.round(e.maxContinuacion * 10) / 10
      r.trContEsperaMaxMs = Math.round(e.maxEsperaCont)
      if (e.cubiertas) r.trContCubiertas = e.cubiertas
      r.trMsPonerCont = Math.round(e.msPonerCont)
      r.trPonerContMaxMs = Math.round(e.maxPonerCont * 10) / 10
      e.cubiertas = 0
      e.msPonerCont = 0
      e.maxPonerCont = 0
      e.pedidas = 0
      e.puestas = 0
      e.sinContinuacion = 0
      e.msContinuaciones = 0
      e.maxContinuacion = 0
      e.maxEsperaCont = 0
    }
    if (e.lotes) {
      r.trLotes = e.lotes
      r.trLoteFunciones = e.loteFunciones
      r.trLoteEntradas = e.loteEntradas
      r.trMsLotes = Math.round(e.msLotes)
      e.lotes = 0
      e.loteFunciones = 0
      e.loteEntradas = 0
      e.msLotes = 0
    }
    if (e.reanudaciones) {
      r.trReanudaciones = e.reanudaciones
      r.trEntradasReanudacion = e.entradasReanudacion
      e.reanudaciones = 0
      e.entradasReanudacion = 0
    }
    if (this.dolDesdeCache) r.trDolCache = 1
    return r
  }

  /** Al cerrar el juego: el hilo se termina (lo que llegue después se descarta) */
  cerrar(): void {
    this.cerrado = true
    this.hilo.terminate()
  }
}
