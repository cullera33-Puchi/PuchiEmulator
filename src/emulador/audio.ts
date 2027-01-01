/**
 * Salida de sonido. El AudioContext se crea y se reanuda dentro de un toque del usuario (Safari no
 * deja sonar sin un gesto). Con «sonar en silencio», la sesión de audio de iOS pasa a reproducción
 * y suena aunque el interruptor de silencio esté activado.
 */
import { registrar } from '../lib/registro'
import { memoriaSonido } from './anilloSonido'
import { ControlRitmo, leerAviso, Remuestreador } from './remuestreo'

/** Lo más que se deja acumular en la cola de sonido (v0.52.3; antes, 0,28 s) */
export const MAXIMO_COLA_S = 0.16

type SesionAudio = { type: string }

export class Altavoz {
  private contexto: AudioContext | null = null
  private nodo: AudioWorkletNode | null = null
  private ganancia: GainNode | null = null
  private remuestreo = new Remuestreador()
  private objetivo = 0
  private ritmo: ControlRitmo | null = null
  private listo: Promise<void> | null = null
  silenciado = false
  /** Veces que la cola se ha quedado vacía, sin el ritmo propio (v0.49.0); se lee y se pone a 0 */
  cortes = 0
  /** Pares que han sonado estirados y los añadidos, sin el ritmo propio (v0.73.0); se leen y se ponen a 0 */
  estirado = 0
  anadido = 0
  /** Estirar el sonido con el tono normal si el juego va lento (v0.73.0, Ajustes, Sonido) */
  private estirar = true
  /** Volumen de 0 a 1 (v0.22.0) */
  volumen = 1

  /** Si tiene que sonar: entre `activar` y `pausar` */
  private quiere = false

  /** El iPhone ha parado el sonido y no lo deja seguir sin un toque (v0.220.0) */
  alNecesitarToque?: () => void

  /**
   * Una llamada, Siri o una alarma paran el sonido sin que la app pase a segundo plano (v0.220.0). Jugando con el mando nadie toca la
   * pantalla, así que al acabar se pide otra vez; si el iPhone no quiere, lo dice
   */
  private alCambiarEstado(ctx: AudioContext): void {
    if (this.contexto !== ctx || !this.quiere || ctx.state !== 'suspended') return
    ctx.resume().catch(() => undefined)
    window.setTimeout(() => {
      if (this.contexto !== ctx || !this.quiere || ctx.state !== 'suspended') return
      registrar('aviso', 'Sonido parado por el iPhone: hace falta un toque')
      this.alNecesitarToque?.()
    }, 1500)
  }

  /** Llamar dentro de un toque. */
  activar(sonarEnSilencio: boolean): Promise<void> {
    try {
      const sesion = (navigator as Navigator & { audioSession?: SesionAudio }).audioSession
      if (sesion) sesion.type = sonarEnSilencio ? 'playback' : 'ambient'
    } catch {
      // sin sesión de audio
    }
    if (!this.contexto) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      this.contexto = new Ctor({ latencyHint: 'interactive' })
      const ctx = this.contexto
      // Unos 70 ms en la cola, o 40 con «Menos retraso» (v0.50.2)
      this.objetivo = Math.round(ctx.sampleRate * this.segundosCola)
      this.ritmo = new ControlRitmo(ctx.sampleRate, this.objetivo)
      this.listo = ctx.audioWorklet
        .addModule(`${import.meta.env.BASE_URL}procesador-audio.js`)
        .then(() => {
          this.nodo = new AudioWorkletNode(ctx, 'procesador-audio', { numberOfInputs: 0, outputChannelCount: [2] })
          this.nodo.port.onmessage = (e) => {
            const aviso = leerAviso(e.data)
            const { lleno, cortes, estirado, anadido } = aviso
            this.ritmo?.aviso(lleno, performance.now(), aviso)
            this.cortes += cortes
            this.estirado += estirado
            this.anadido += anadido
          }
          this.nodo.port.postMessage({ tipo: 'estirar', activo: this.estirar })
          // Cola máxima: lo que pase de ahí se descarta, para que el sonido no se quede atrás. Era de
          // 280 ms; con el juego acelerado por una mala cuenta de los refrescos (v0.52.2) se llenó y el
          // sonido iba un cuarto de segundo tarde. Con 160 ms queda margen para la cola más grande
          // (unos 70 ms, o algo más si las muestras llegan espaciadas) y el retraso nunca se nota tanto
          this.nodo.port.postMessage({ tipo: 'maximo', pares: Math.round(ctx.sampleRate * MAXIMO_COLA_S) })
          this.ganancia = ctx.createGain()
          this.ganancia.gain.value = this.silenciado ? 0 : this.volumen
          this.ganancia.connect(ctx.destination)
          this.conectar()
        })
        .catch((e) => {
          // La próxima vez se empieza de nuevo (v0.220.0): antes no había sonido hasta cerrar la app, y el registro no lo decía
          registrar('error', 'Sin sonido: no se ha podido preparar', (e as Error)?.message)
          if (this.contexto !== ctx) return
          ctx.close().catch(() => undefined)
          this.contexto = this.nodo = this.listo = null
        })
      ctx.onstatechange = () => this.alCambiarEstado(ctx)
    }
    // Siempre (v0.220.0): justo después de pausar, el estado aún dice «running» y el sonido se quedaba parado
    this.quiere = true
    this.contexto.resume().catch(() => undefined)
    return this.listo ?? Promise.resolve()
  }

  /**
   * «Estirar el sonido si el juego va lento» (v0.73.0, Ajustes, Sonido): con el juego por debajo de su
   * velocidad, el procesador estira el sonido sin cambiar el tono en lugar de cortarlo a trozos.
   */
  ponerEstirar(activo: boolean): void {
    this.estirar = activo
    this.nodo?.port.postMessage({ tipo: 'estirar', activo })
  }

  /** Lo estirado y lo añadido desde la última vez, en ms (v0.73.0) */
  tomarEstirado(): { estiradoMs: number; anadidoMs: number } {
    const sr = this.contexto?.sampleRate || 48000
    const r = { estiradoMs: Math.round((this.estirado / sr) * 1000), anadidoMs: Math.round((this.anadido / sr) * 1000) }
    this.estirado = this.anadido = 0
    return r
  }

  /** Cola de sonido que se busca, en segundos: 0,07 o 0,04 con «Menos retraso» (v0.50.2) */
  private segundosCola = 0.07

  /**
   * «Menos retraso» (v0.50.2, Ajustes, Sonido): la cola baja de unos 70 a unos 40 ms. El sonido va
   * más pegado a la imagen, a cambio de algún corte más si el iPhone va cargado. Vale desde la próxima
   * partida (el canal del hilo se crea al empezar cada una).
   */
  ponerMenosRetraso(activo: boolean): void {
    const segundos = activo ? 0.04 : 0.07
    if (segundos === this.segundosCola) return
    this.segundosCola = segundos
    const c = this.contexto
    if (!c) return
    this.objetivo = Math.round(c.sampleRate * segundos)
    this.ritmo = new ControlRitmo(c.sampleRate, this.objetivo)
  }

  /**
   * Retrasos del sonido en ms (v0.50.1): la cola que busca la app y lo que tarda la salida del iPhone
   * (`baseLatency` y `outputLatency`; con auriculares Bluetooth, mucho más), para el registro
   */
  latencias(): { cola: number; base?: number; salida?: number } | null {
    const c = this.contexto
    if (!c) return null
    const ms = (s: number | undefined) => (typeof s === 'number' && s > 0 ? Math.round(s * 1000) : undefined)
    return { cola: Math.round((this.objetivo / c.sampleRate) * 1000), base: ms(c.baseLatency), salida: ms((c as AudioContext & { outputLatency?: number }).outputLatency) }
  }

  /**
   * Safari no ha dejado arrancar el sonido (v0.85.0): solo lo permite dentro de un toque en la pantalla, y
   * un juego abierto con el mando no lo es
   */
  get esperaToque(): boolean {
    return !!this.contexto && this.contexto.state !== 'running'
  }

  get activo(): boolean {
    return this.contexto?.state === 'running' && !!this.nodo
  }

  silenciar(silencio: boolean): void {
    this.silenciado = silencio
    if (this.ganancia) this.ganancia.gain.value = silencio ? 0 : this.volumen
  }

  /** Volumen del juego, de 0 a 1, sin tocar el del iPhone. */
  ponerVolumen(v: number): void {
    this.volumen = Math.min(1, Math.max(0, v))
    if (this.ganancia && !this.silenciado) this.ganancia.gain.value = this.volumen
  }

  /**
   * Muestras de un fotograma. `frecuencia` es la del núcleo multiplicada por lo rápido que va de
   * verdad (avance rápido, o el ajuste a la pantalla cuando va sincronizado).
   */
  enviar(muestras: Int16Array, frecuencia: number): void {
    if (!this.nodo || !this.contexto || !this.ritmo || muestras.length === 0) return
    const paso = frecuencia / this.contexto.sampleRate / this.ritmo.siguiente(performance.now())
    const salida = this.remuestreo.procesar(muestras, paso)
    if (salida.length) {
      this.ritmo.enviado(salida.length >> 1)
      this.nodo.port.postMessage({ tipo: 'muestras', muestras: salida, objetivo: this.ritmo.objetivoActual }, [salida.buffer])
    }
  }

  /**
   * Canal directo para el ritmo propio (v0.33.0): el hilo del motor manda las muestras al procesador
   * sin pasar por la página. Devuelve la otra punta del canal, la frecuencia del iPhone y la cola que se
   * busca; null si el sonido aún no está listo (Safari lo activa con un toque). Con la app aislada, también la memoria
   * compartida por la que van las muestras sin mensajes (v0.138.0, `anilloSonido.ts`)
   */
  canalParaHilo(): { id: number; puerto: MessagePort; frecuencia: number; objetivo: number; memoria: SharedArrayBuffer | null } | null {
    if (!this.nodo || !this.contexto) return null
    const canal = new MessageChannel()
    const id = ++this.ultimoCanal
    this.nodo.port.postMessage({ tipo: 'puerto', puerto: canal.port1, id }, [canal.port1])
    // En un mensaje aparte: si el procesador no pudiera recibirla, el puerto ya lo tiene
    let memoria = localStorage.getItem('puchiemulator-sonido') === 'mensajes' ? null : memoriaSonido()
    try {
      if (memoria) this.nodo.port.postMessage({ tipo: 'memoria', memoria, id })
    } catch {
      memoria = null
    }
    return { id, puerto: canal.port2, frecuencia: this.contexto.sampleRate, objetivo: this.objetivo, memoria }
  }

  /**
   * El procesador deja de escuchar al hilo y vuelve a avisar a la página, si el canal sigue siendo ese
   * (v0.36.0: el cierre de una partida anterior no suelta el de la nueva).
   */
  soltarCanalHilo(id: number): void {
    this.nodo?.port.postMessage({ tipo: 'soltar', id })
  }

  private ultimoCanal = 0

  /** Retraso añadido al sonido, en ms (v0.83.0, para jugar en la tele): 0, sin nodo de retraso */
  private msRetraso = 0
  private retraso: DelayNode | null = null

  /**
   * Retrasar el sonido `ms` milisegundos (v0.83.0): si la tele o los altavoces lo dan antes que la imagen.
   * Va a la salida, después de la cola, así que no cambia el ritmo del juego ni sus cortes.
   */
  ponerRetraso(ms: number): void {
    const nuevo = Math.min(1000, Math.max(0, ms || 0))
    if (nuevo === this.msRetraso) return
    this.msRetraso = nuevo
    this.conectar()
  }

  /** Lo que hay entre el procesador y la salida: con retraso, un nodo nuevo (vacío de lo anterior) */
  private conectar(): void {
    const { contexto, nodo, ganancia } = this
    if (!contexto || !nodo || !ganancia) return
    nodo.disconnect()
    this.retraso?.disconnect()
    this.retraso = null
    if (this.msRetraso > 0) {
      this.retraso = contexto.createDelay(1.1)
      this.retraso.delayTime.value = this.msRetraso / 1000
      nodo.connect(this.retraso).connect(ganancia)
    } else nodo.connect(ganancia)
  }

  vaciar(): void {
    if (this.retraso) this.conectar()
    this.remuestreo.reiniciar()
    this.ritmo?.reiniciar()
    this.nodo?.port.postMessage({ tipo: 'vaciar' })
  }

  pausar(): void {
    this.quiere = false
    this.vaciar()
    this.contexto?.suspend().catch(() => undefined)
  }

  cerrar(): void {
    this.quiere = false
    this.nodo?.disconnect()
    this.contexto?.close().catch(() => undefined)
    this.contexto = null
    this.nodo = null
    this.retraso = null
    this.listo = null
  }
}

/** Un único altavoz para toda la app: se activa en el toque que abre el juego. */
export const altavoz = new Altavoz()
