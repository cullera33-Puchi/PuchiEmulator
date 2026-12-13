/**
 * Procesador de sonido (AudioWorklet). Recibe bloques estéreo intercalados ya remuestreados a la
 * frecuencia del iPhone y los reproduce desde una cola circular. Cada 50 ms avisa de cuánto queda
 * en la cola para que el emulador ajuste el ritmo y no haya cortes ni retraso creciente.
 *
 * Ritmo propio (v0.33.0): la página puede pasar un canal (`puerto`) por el que el hilo del motor
 * manda las muestras directamente; mientras exista, los avisos van por ese canal.
 *
 * Cortes (v0.49.0): si la cola se vacía, el sonido se apaga en unas 64 muestras desde la última en
 * lugar de caer a cero de golpe (eso es el chasquido), y vuelve igual de suave. El aviso lleva también
 * las veces que ha pasado, para el registro: `[lleno, cortes]`.
 *
 * Sonido estirado con el tono normal (v0.73.0): si el juego va más lento que la consola, llegan menos
 * muestras de las que suenan y la cola se vacía una y otra vez (cortes seguidos: sonido metálico y a
 * trozos). Entonces el sonido se estira sin cambiar el tono, repitiendo trozos de unos 30 ms que
 * encajan con lo anterior (WSOLA, como SoundTouch): cada trozo se busca en los 12 ms siguientes donde
 * la forma de la onda se parece más a la continuación natural y se funde con ella en 8 ms. Se activa
 * cuando llega menos del 95 % de lo que suena en dos medidas seguidas y se quita por encima del 98,5 %. El aviso lleva además
 * lo que ha sonado estirado y lo que se ha añadido: `[lleno, cortes, estirado, anadido]`.
 */
const RAMPA = 1 / 64
/** Llegada media por debajo de la que se estira y por encima de la que se deja de estirar */
const ESTIRAR_DESDE = 0.95
const ESTIRAR_HASTA = 0.985
/** Estirado máximo: 2,5 veces (el juego a un 40 % de su velocidad) */
const ESTIRADO_MAXIMO = 2.5

class ProcesadorAudio extends AudioWorkletProcessor {
  constructor() {
    super()
    this.capacidad = 48000 // pares estéreo: un segundo como máximo
    this.cola = new Float32Array(this.capacidad * 2)
    this.lectura = 0
    this.escritura = 0
    this.lleno = 0
    this.maximo = this.capacidad
    this.cuentaAviso = 0
    this.ganancia = 0
    this.ultimaI = 0
    this.ultimaD = 0
    this.sonando = false
    this.cortes = 0
    this.externo = null
    // Estirado (v0.73.0)
    const sr = sampleRate
    this.permitirEstirar = true
    this.secuencia = Math.round(0.03 * sr)
    this.solape = Math.round(0.008 * sr)
    this.busqueda = Math.round(0.012 * sr)
    this.necesario = this.secuencia + this.busqueda
    // Cola que se busca mientras se estira: lo necesario para un trozo y unos 24 ms de margen
    this.objetivoEstirado = this.necesario + Math.round(0.024 * sr)
    this.medio = new Float32Array(this.solape * 2)
    this.posMedio = 0
    this.fraccion = 0
    this.estirando = false
    this.salida = new Float32Array(4096 * 2)
    this.salidaInicio = 0
    this.salidaLleno = 0
    this.ventana = new Float32Array(this.solape)
    for (let i = 0; i < this.solape; i++) this.ventana[i] = 0.5 - 0.5 * Math.cos((Math.PI * (i + 0.5)) / this.solape)
    this.referencia = new Float32Array(this.solape)
    this.mono = new Float32Array(this.necesario)
    this.energia = new Float64Array(this.necesario + 1)
    // Llegada media: muestras que entran frente a las que suenan, por tramos de un cuarto de segundo
    this.llegadas = 0
    this.sonadas = 0
    this.llegada = -1
    // Tramos seguidos con la llegada media por debajo del 95 %: hacen falta dos para empezar a estirar,
    // para que un parón suelto del juego (que después recupera) no lo active
    this.tramosLentos = 0
    this.sinLlegar = 0
    this.estirado = 0
    this.anadido = 0
    this.port.onmessage = (e) => this.mensaje(e.data)
  }

  mensaje(d) {
    if (d.tipo === 'muestras') this.encolar(d.muestras)
    else if (d.tipo === 'vaciar') {
      // Vaciar a propósito (pausa, cargar un estado) no es un corte
      this.vaciarTodo()
    }
    else if (d.tipo === 'maximo') this.maximo = Math.min(this.capacidad, d.pares)
    else if (d.tipo === 'estirar') {
      this.permitirEstirar = !!d.activo
      if (!this.permitirEstirar) this.salirDeEstirado()
    } else if (d.tipo === 'puerto') {
      this.soltar()
      this.idExterno = d.id
      this.externo = d.puerto
      this.externo.onmessage = (e) => this.mensaje(e.data)
      this.vaciarTodo()
    } else if (d.tipo === 'soltar' && d.id === this.idExterno) this.soltar()
  }

  vaciarTodo() {
    this.lectura = this.escritura = this.lleno = 0
    this.sonando = false
    this.estirando = false
    this.salidaInicio = this.salidaLleno = 0
    this.llegadas = this.sonadas = 0
    this.llegada = -1
    this.tramosLentos = 0
  }

  soltar() {
    if (!this.externo) return
    this.externo.onmessage = null
    this.externo.close()
    this.externo = null
  }

  encolar(muestras) {
    const pares = muestras.length >> 1
    this.llegadas += pares
    this.sinLlegar = 0
    for (let i = 0; i < pares; i++) {
      if (this.lleno >= this.maximo) {
        // Cola llena (el emulador va adelantado): se descarta lo más antiguo
        this.lectura = (this.lectura + 1) % this.capacidad
        this.lleno--
        if (this.estirando && this.posMedio > 0) this.posMedio--
      }
      this.cola[this.escritura * 2] = muestras[i * 2]
      this.cola[this.escritura * 2 + 1] = muestras[i * 2 + 1]
      this.escritura = (this.escritura + 1) % this.capacidad
      this.lleno++
    }
  }

  /** Quita `n` pares del principio de la cola */
  consumir(n) {
    n = Math.min(n, this.lleno)
    this.lectura = (this.lectura + n) % this.capacidad
    this.lleno -= n
    return n
  }

  /** Par `k` de la cola, contando desde la lectura (canal 0 o 1) */
  muestra(k, canal) {
    return this.cola[((this.lectura + k) % this.capacidad) * 2 + canal]
  }

  ponerEnSalida(i, d) {
    const pos = ((this.salidaInicio + this.salidaLleno) % 4096) * 2
    this.salida[pos] = i
    this.salida[pos + 1] = d
    this.salidaLleno++
  }

  /** Empieza a estirar: la continuación natural de lo que ha sonado es el principio de la cola */
  entrarEnEstirado() {
    for (let i = 0; i < this.solape; i++) {
      this.medio[i * 2] = this.muestra(i, 0)
      this.medio[i * 2 + 1] = this.muestra(i, 1)
    }
    this.posMedio = 0
    this.fraccion = 0
    this.estirando = true
  }

  /**
   * Deja de estirar sin salto: suena el trozo pendiente (la continuación natural de lo último) y la
   * cola sigue justo después de él, que es donde estaba en lo que llegó del juego.
   */
  salirDeEstirado() {
    if (!this.estirando) return
    this.estirando = false
    for (let i = 0; i < this.solape; i++) this.ponerEnSalida(this.medio[i * 2], this.medio[i * 2 + 1])
    this.consumir(this.posMedio + this.solape)
  }

  /** Factor de estirado: lo que falta por llegar, corregido para que la cola vuelva a su objetivo */
  factorEstirado() {
    const r = Math.max(this.llegada, 1 / ESTIRADO_MAXIMO)
    const correccion = 1 + (0.5 * (this.objetivoEstirado - this.lleno)) / this.objetivoEstirado
    return Math.min(ESTIRADO_MAXIMO, Math.max(1, correccion / r))
  }

  /** Busca en la cola el punto, entre 0 y `busqueda`, que mejor continúa el trozo pendiente */
  buscarEncaje() {
    const sol = this.solape
    const total = this.busqueda + sol
    // Mezcla en mono de la zona de búsqueda y su energía acumulada, para normalizar
    for (let k = 0; k < total; k++) {
      const p = ((this.lectura + k) % this.capacidad) * 2
      this.mono[k] = this.cola[p] + this.cola[p + 1]
      this.energia[k + 1] = this.energia[k] + this.mono[k] * this.mono[k]
    }
    // Referencia: el trozo pendiente, con más peso en el centro (como SoundTouch)
    for (let i = 0; i < sol; i++) this.referencia[i] = (this.medio[i * 2] + this.medio[i * 2 + 1]) * i * (sol - i)
    const parecido = (k, paso) => {
      let suma = 0
      for (let i = 0; i < sol; i += paso) suma += this.referencia[i] * this.mono[k + i]
      const e = this.energia[k + sol] - this.energia[k]
      return suma / Math.sqrt(e + 1e-9)
    }
    // Primero de 4 en 4 y con la mitad de las muestras; después, fino alrededor del mejor
    let mejor = 0
    let mejorValor = -Infinity
    for (let k = 0; k < this.busqueda; k += 4) {
      const v = parecido(k, 2)
      if (v > mejorValor) {
        mejorValor = v
        mejor = k
      }
    }
    const centro = mejor
    mejorValor = -Infinity
    for (let k = Math.max(0, centro - 3); k <= Math.min(this.busqueda - 1, centro + 3); k++) {
      const v = parecido(k, 1)
      if (v > mejorValor) {
        mejorValor = v
        mejor = k
      }
    }
    return mejor
  }

  /** Un trozo estirado: fundido con el pendiente, el resto del trozo y el nuevo pendiente */
  estirarTrozo() {
    const sol = this.solape
    const desde = this.buscarEncaje()
    for (let i = 0; i < sol; i++) {
      const w = this.ventana[i]
      this.ponerEnSalida(
        this.medio[i * 2] * (1 - w) + this.muestra(desde + i, 0) * w,
        this.medio[i * 2 + 1] * (1 - w) + this.muestra(desde + i, 1) * w,
      )
    }
    const fin = this.secuencia - sol
    for (let k = desde + sol; k < desde + fin; k++) this.ponerEnSalida(this.muestra(k, 0), this.muestra(k, 1))
    for (let i = 0; i < sol; i++) {
      this.medio[i * 2] = this.muestra(desde + fin + i, 0)
      this.medio[i * 2 + 1] = this.muestra(desde + fin + i, 1)
    }
    // Se avanza en la cola menos de lo que ha sonado: eso es lo estirado
    this.fraccion += (this.secuencia - sol) / this.factorEstirado()
    const avance = Math.floor(this.fraccion)
    this.fraccion -= avance
    this.consumir(avance)
    this.posMedio = desde + fin - avance
    this.anadido += this.secuencia - sol - avance
  }

  /**
   * Siguiente par que suena; false si no hay. Con el juego lento, lo que llega suena en cuanto llega y
   * la cola nunca junta lo que hace falta para un trozo: se espera a tenerlo (un solo corte al empezar
   * a estirar, o tras un parón del juego) y desde ahí se estira.
   */
  tomar() {
    if (this.salidaLleno === 0) {
      const lento = this.permitirEstirar && this.llegada >= 0
      if (this.estirando) {
        if (lento && this.llegada < ESTIRAR_HASTA && this.lleno >= this.necesario) this.estirarTrozo()
        else this.salirDeEstirado()
      } else if (lento && this.tramosLentos >= 2) {
        if (this.lleno < this.necesario) return false
        this.entrarEnEstirado()
        this.estirarTrozo()
      }
    }
    if (this.salidaLleno > 0) {
      const p = this.salidaInicio * 2
      this.ultimaI = this.salida[p]
      this.ultimaD = this.salida[p + 1]
      this.salidaInicio = (this.salidaInicio + 1) % 4096
      this.salidaLleno--
      if (this.estirando) this.estirado++
      return true
    }
    if (this.lleno > 0) {
      this.ultimaI = this.cola[this.lectura * 2]
      this.ultimaD = this.cola[this.lectura * 2 + 1]
      this.lectura = (this.lectura + 1) % this.capacidad
      this.lleno--
      return true
    }
    return false
  }

  process(_entradas, salidas) {
    const salida = salidas[0]
    const izquierda = salida[0]
    const derecha = salida[1] ?? salida[0]
    const n = izquierda.length
    for (let i = 0; i < n; i++) {
      if (this.tomar()) {
        if (this.ganancia < 1) this.ganancia = Math.min(1, this.ganancia + RAMPA)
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
    // Llegada media: la parte de lo que suena que llega del juego, suavizada en torno a un segundo.
    // Si no llega nada en 200 ms, el juego no va lento sino parado (menú, avance rápido sin sonido o una
    // carga): se empieza a medir de nuevo, para no estirar lo que llegue después
    this.sonadas += n
    this.sinLlegar += n
    if (this.sinLlegar > sampleRate / 5) {
      this.llegadas = this.sonadas = 0
      this.llegada = -1
      this.tramosLentos = 0
    } else if (this.sonadas >= sampleRate / 4) {
      const ahora = this.llegadas / this.sonadas
      this.llegada = this.llegada < 0 ? ahora : this.llegada + (ahora - this.llegada) * 0.35
      this.tramosLentos = this.llegada < ESTIRAR_DESDE ? this.tramosLentos + 1 : 0
      this.llegadas = this.sonadas = 0
    }
    this.cuentaAviso += n
    if (this.cuentaAviso >= sampleRate / 20) {
      this.cuentaAviso = 0
      ;(this.externo ?? this.port).postMessage([this.lleno, this.cortes, this.estirado, this.anadido])
      this.cortes = 0
      this.estirado = 0
      this.anadido = 0
    }
    return true
  }
}

registerProcessor('procesador-audio', ProcesadorAudio)
