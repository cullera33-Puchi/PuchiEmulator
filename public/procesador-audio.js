/**
 * Procesador de sonido (AudioWorklet). Recibe bloques estéreo intercalados ya remuestreados a la
 * frecuencia del iPhone y los reproduce desde una cola circular. Cada 50 ms avisa de cuánto queda
 * en la cola para que el emulador ajuste el ritmo y no haya cortes ni retraso creciente.
 *
 * Ritmo propio (v0.33.0): la página puede pasar un canal (`puerto`) por el que el hilo del motor
 * manda las muestras directamente; mientras exista, los avisos van por ese canal.
 *
 * Cortes (v0.49.0): si la cola se vacía, el sonido se apaga en unas 64 muestras desde la última en
 * lugar de caer a cero de golpe (eso es el chasquido), y vuelve igual de suave.
 *
 * Alargar y acortar (v0.94.2). Cuando la cola está a punto de vaciarse, el sonido vuelve atrás de 8 a
 * 28 ms, al punto de lo ya oído que mejor encaja con lo que viene, y se funde con él en 5 ms: el tono no
 * cambia y la cola gana ese tiempo. Con el juego más lento que la consola pasa unas cuantas veces por
 * segundo; con un parón suelto, una o dos. Y si sobra cola (el juego ha recuperado de golpe), se salta un
 * trozo del mismo modo. Hasta la v0.94.1 se decidía por la velocidad media del último segundo: entre el
 * 95 y el 99 % de la velocidad, o al cambiar de una zona a otra, no se estiraba a tiempo y la cola se
 * vaciaba decenas de veces (F-Zero GX: de 40 a 50 cortes cada 30 s, el sonido «rascaba»).
 *
 * El aviso es `[lleno, cortes, estirado, anadido, valle]`: lo que queda en cola, las veces que se ha
 * vaciado, los pares que han sonado con el sonido alargándose, los añadidos, y el valle: lo menos que
 * habría quedado en la cola sin alargar ni acortar, contado desde la última vez que se vació a propósito
 * (puede ser negativo; null si no ha sonado). De él saca el emulador cuánta cola hace falta (`ControlRitmo`).
 */
const RAMPA = 1 / 64
/** Fundido de cada salto, lo que se compara además hacia atrás y lo que se salta, en segundos */
const FUNDIDO = 0.005
const CONTEXTO = 0.005
const SALTO_MINIMO = 0.008
const SALTO_MAXIMO = 0.028
/** Sin que llegue nada, se sigue alargando hasta este tiempo, apagándose desde el primero: después, silencio */
const APAGAR_DESDE = 0.06
const APAGAR_HASTA = 0.12
/** Cada cuánto se mira si sobra cola, y cuánto tiene que sobrar además del salto */
const TRAMO_SOBRA = 0.4
const MARGEN_SOBRA = 0.004
/** Cola con la que se empieza a sonar y lo más que se espera a tenerla */
const COLA_ARRANQUE = 0.02
const ESPERA_ARRANQUE = 0.06

class ProcesadorAudio extends AudioWorkletProcessor {
  constructor() {
    super()
    const sr = sampleRate
    this.capacidad = sr // pares estéreo: un segundo como máximo
    this.cola = new Float32Array(this.capacidad * 2)
    this.lectura = 0
    this.escritura = 0
    this.lleno = 0
    this.maximo = this.capacidad >> 1
    this.limite = Math.round(this.capacidad * 0.9)
    this.cuentaAviso = 0
    this.ganancia = 0
    this.ultimaI = 0
    this.ultimaD = 0
    this.sonando = false
    this.cortes = 0
    this.externo = null
    // Alargar y acortar (v0.94.2)
    this.permitirEstirar = true
    this.fundido = Math.round(FUNDIDO * sr)
    this.contexto = Math.round(CONTEXTO * sr)
    this.saltoMinimo = Math.round(SALTO_MINIMO * sr)
    this.saltoMaximo = Math.round(SALTO_MAXIMO * sr)
    this.ventana = new Float32Array(this.fundido)
    for (let i = 0; i < this.fundido; i++) this.ventana[i] = 0.5 - 0.5 * Math.cos((Math.PI * (i + 0.5)) / this.fundido)
    this.referencia = new Float32Array(this.contexto + this.fundido)
    this.mono = new Float32Array(this.saltoMaximo + this.contexto + this.fundido)
    this.energia = new Float64Array(this.mono.length + 1)
    /** Pares ya oídos que siguen en la cola circular, detrás de la lectura */
    this.historia = 0
    /** Fundido en marcha: lo que queda, dónde está lo que se apaga respecto a la lectura y su parecido */
    this.quedaFundido = 0
    this.desfase = 0
    this.parecido = 0
    /** Lo que se busca que quede en la cola antes de cada bloque: lo manda el emulador con las muestras */
    this.objetivo = 0
    this.sinLlegar = 0
    this.desdeAlargado = Infinity
    this.estirado = 0
    this.anadido = 0
    /** Añadido menos quitado desde la última vez que se vació a propósito */
    this.saldo = 0
    this.valle = Infinity
    this.valleSobra = Infinity
    this.cuentaSobra = 0
    this.arrancando = true
    this.esperado = 0
    this.port.onmessage = (e) => this.mensaje(e.data)
  }

  mensaje(d) {
    if (d.tipo === 'muestras') {
      if (d.objetivo > 0) this.objetivo = d.objetivo
      this.encolar(d.muestras)
    } else if (d.tipo === 'vaciar') {
      // Vaciar a propósito (pausa, cargar un estado) no es un corte
      this.vaciarTodo()
    } else if (d.tipo === 'maximo') this.maximo = Math.min(this.capacidad >> 1, d.pares)
    else if (d.tipo === 'estirar') this.permitirEstirar = !!d.activo
    else if (d.tipo === 'puerto') {
      this.soltar()
      this.idExterno = d.id
      this.externo = d.puerto
      this.externo.onmessage = (e) => this.mensaje(e.data)
      this.vaciarTodo()
    } else if (d.tipo === 'soltar' && d.id === this.idExterno) this.soltar()
  }

  vaciarTodo() {
    this.lectura = this.escritura = this.lleno = 0
    this.historia = 0
    this.quedaFundido = 0
    this.sonando = false
    this.saldo = 0
    this.valle = Infinity
    this.objetivo = 0
    this.desdeAlargado = Infinity
    this.medirSobra()
    this.arrancar()
  }

  /** Lo siguiente que llegue espera a tener algo de cola (al empezar y tras un rato sin sonido) */
  arrancar() {
    this.arrancando = true
    this.esperado = 0
  }

  medirSobra() {
    this.valleSobra = Infinity
    this.cuentaSobra = 0
  }

  soltar() {
    if (!this.externo) return
    this.externo.onmessage = null
    this.externo.close()
    this.externo = null
  }

  encolar(muestras) {
    const pares = muestras.length >> 1
    this.sinLlegar = 0
    for (let i = 0; i < pares; i++) {
      // Más de lo que cabe sin pisar lo ya oído: se descarta lo más antiguo (de lo que pasa del máximo se
      // encarga `recortar`, sin que se note)
      if (this.lleno >= this.limite) this.avanzar()
      this.cola[this.escritura * 2] = muestras[i * 2]
      this.cola[this.escritura * 2 + 1] = muestras[i * 2 + 1]
      this.escritura = (this.escritura + 1) % this.capacidad
      this.lleno++
    }
  }

  avanzar() {
    this.lectura = (this.lectura + 1) % this.capacidad
    this.lleno--
    if (this.historia < this.saltoMaximo + this.contexto) this.historia++
  }

  /** Índice en la cola circular del par `k`, contando desde la lectura (negativo: lo ya oído) */
  indice(k) {
    return (((this.lectura + k) % this.capacidad) + this.capacidad) % this.capacidad
  }

  /**
   * Busca, entre `desde` y `hasta` pares desde la lectura, el punto que mejor encaja con lo que va a sonar
   * (y con lo último que ha sonado). Devuelve el punto y su parecido, de -1 a 1
   */
  buscarEncaje(desde, hasta) {
    const antes = Math.min(this.contexto, this.historia, this.historia + desde)
    const largo = antes + this.fundido
    let eRef = 0
    for (let i = 0; i < largo; i++) {
      const p = this.indice(i - antes) * 2
      const v = this.cola[p] + this.cola[p + 1]
      this.referencia[i] = v
      eRef += v * v
    }
    const total = hasta - desde + largo
    for (let k = 0; k < total; k++) {
      const p = this.indice(desde - antes + k) * 2
      const v = this.cola[p] + this.cola[p + 1]
      this.mono[k] = v
      this.energia[k + 1] = this.energia[k] + v * v
    }
    const valor = (k, paso) => {
      let suma = 0
      for (let i = 0; i < largo; i += paso) suma += this.referencia[i] * this.mono[k + i]
      return (suma * paso) / Math.sqrt((this.energia[k + largo] - this.energia[k]) * eRef + 1e-9)
    }
    // Entre dos que encajan casi igual, el salto más largo: menos fundidos por segundo
    const n = hasta - desde
    const atras = desde < 0
    const nota = (k, v) => v + (0.03 * (atras ? n - k : k)) / (n + 1)
    let mejor = 0
    let mejorNota = -Infinity
    for (let k = 0; k <= n; k += 4) {
      const v = nota(k, valor(k, 4))
      if (v > mejorNota) {
        mejorNota = v
        mejor = k
      }
    }
    const centro = mejor
    let parecido = 0
    mejorNota = -Infinity
    for (let k = Math.max(0, centro - 3); k <= Math.min(n, centro + 3); k++) {
      const r = valor(k, 1)
      const v = nota(k, r)
      if (v > mejorNota) {
        mejorNota = v
        mejor = k
        parecido = r
      }
    }
    return { punto: desde + mejor, parecido: Math.max(-0.5, Math.min(1, parecido)) }
  }

  /** La lectura pasa a `punto` (desde ella) y lo que iba a sonar se apaga mientras entra lo de allí */
  saltar({ punto, parecido }) {
    this.lectura = this.indice(punto)
    this.lleno -= punto
    this.historia = Math.max(0, Math.min(this.saltoMaximo + this.contexto, this.historia + punto))
    this.desfase = -punto
    this.parecido = parecido
    this.quedaFundido = this.fundido
    this.saldo -= punto
    this.medirSobra()
  }

  /** La cola se va a vaciar: se vuelve atrás, si hay de dónde y el juego no lleva parado demasiado */
  alargar() {
    const maximo = Math.min(this.saltoMaximo, this.historia)
    if (maximo < this.saltoMinimo || this.sinLlegar > APAGAR_HASTA * sampleRate) return
    const e = this.buscarEncaje(-maximo, -this.saltoMinimo)
    this.saltar(e)
    this.anadido -= e.punto
    this.desdeAlargado = 0
  }

  /** Sobra cola desde hace un rato: se salta un trozo, sin bajar de lo que se busca */
  acortar() {
    const sobra = this.valleSobra - this.objetivo - MARGEN_SOBRA * sampleRate
    this.medirSobra()
    const maximo = Math.min(this.saltoMaximo, sobra, this.lleno - this.fundido)
    if (!(this.objetivo > 0) || maximo < this.saltoMinimo) return
    this.saltar(this.buscarEncaje(this.saltoMinimo, Math.floor(maximo)))
  }

  /** Cola por encima del máximo (el juego ha llegado de golpe): se salta lo que sobra, con su fundido */
  recortar() {
    const sobra = this.lleno - this.maximo
    this.saltar(this.buscarEncaje(sobra, sobra + this.saltoMinimo))
  }

  process(_entradas, salidas) {
    const salida = salidas[0]
    const izquierda = salida[0]
    const derecha = salida[1] ?? salida[0]
    const n = izquierda.length
    const sr = sampleRate
    if (this.arrancando && this.lleno > 0) {
      this.esperado += n
      if (this.lleno >= COLA_ARRANQUE * sr || this.esperado > ESPERA_ARRANQUE * sr) this.arrancando = false
    }
    if (!this.arrancando) {
      if (this.lleno < this.valleSobra) this.valleSobra = this.lleno
      this.cuentaSobra += n
      const virtual = this.lleno - this.saldo
      if (virtual < this.valle) this.valle = virtual
      if (this.quedaFundido === 0 && this.lleno > this.maximo) this.recortar()
      else if (this.permitirEstirar && this.quedaFundido === 0) {
        if (this.lleno < n + this.fundido && this.lleno >= this.fundido) this.alargar()
        else if (this.cuentaSobra >= TRAMO_SOBRA * sr) this.acortar()
      }
    }
    // Sin nada nuevo desde hace un rato, lo repetido se va apagando
    const apagado = (this.sinLlegar / sr - APAGAR_DESDE) / (APAGAR_HASTA - APAGAR_DESDE)
    const meta = this.permitirEstirar && apagado > 0 ? Math.max(0, 1 - apagado) : 1
    for (let i = 0; i < n; i++) {
      if (!this.arrancando && this.lleno > 0) {
        let p = this.lectura * 2
        let izq = this.cola[p]
        let der = this.cola[p + 1]
        if (this.quedaFundido > 0) {
          // Lo que entra y lo que se apaga, con el mismo volumen durante el fundido aunque no se parezcan
          const b = this.ventana[this.fundido - this.quedaFundido]
          const a = 1 - b
          const g = 1 / Math.sqrt(a * a + b * b + 2 * a * b * this.parecido)
          p = this.indice(this.desfase) * 2
          izq = (izq * b + this.cola[p] * a) * g
          der = (der * b + this.cola[p + 1] * a) * g
          this.quedaFundido--
        }
        this.ultimaI = izq
        this.ultimaD = der
        this.avanzar()
        this.ganancia = this.ganancia < meta ? Math.min(meta, this.ganancia + RAMPA) : Math.max(meta, this.ganancia - RAMPA)
        this.sonando = true
      } else {
        // Sin muestras: se apaga suave desde la última. Se cuenta un corte si estaba sonando
        if (this.sonando) {
          this.sonando = false
          this.cortes++
        }
        if (this.ganancia > 0) this.ganancia = Math.max(0, this.ganancia - RAMPA)
      }
      izquierda[i] = this.ultimaI * this.ganancia
      derecha[i] = this.ultimaD * this.ganancia
    }
    // Suena estirado mientras no pase un cuarto de segundo sin alargar
    if (this.desdeAlargado < sr / 4) {
      this.desdeAlargado += n
      this.estirado += n
    }
    this.sinLlegar += n
    // Si no llega nada en 200 ms, el juego está parado (menú, avance rápido sin sonido o una carga)
    if (this.sinLlegar > sr / 5 && this.lleno === 0) this.arrancar()
    this.cuentaAviso += n
    if (this.cuentaAviso >= sr / 20) {
      this.cuentaAviso = 0
      ;(this.externo ?? this.port).postMessage([this.lleno, this.cortes, this.estirado, this.anadido, this.sonando && this.valle < Infinity ? this.valle : null])
      this.valle = Infinity
      this.cortes = 0
      this.estirado = 0
      this.anadido = 0
    }
    return true
  }
}

registerProcessor('procesador-audio', ProcesadorAudio)
