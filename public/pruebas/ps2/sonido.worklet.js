// Prueba de PlayStation 2: suena lo que manda el núcleo (estéreo de 16 bits a su frecuencia), con una
// cola de unos 120 ms y paso a la frecuencia del iPhone por interpolación lineal. Si la cola se pasa de
// 300 ms, se descarta lo más viejo; si se vacía, silencio y se cuenta el corte.
class SonidoPs2 extends AudioWorkletProcessor {
  constructor() {
    super()
    this.trozos = []
    this.pos = 0
    this.cola = 0
    this.paso = 1
    this.cortes = 0
    this.sonando = false
    this.port.onmessage = (e) => {
      const { sonido, frecuencia } = e.data
      this.paso = frecuencia / sampleRate
      this.trozos.push(sonido)
      this.cola += sonido.length / 2
      while (this.cola > frecuencia * 0.3 && this.trozos.length > 1) {
        this.cola -= (this.trozos.shift().length - this.pos * 2) / 2
        this.pos = 0
      }
    }
  }
  muestra(i) {
    // Muestra estéreo i (desde la posición actual) en la cola de trozos
    let idx = this.pos + i
    for (const t of this.trozos) {
      const n = t.length / 2
      if (idx < n) return [t[idx * 2] / 32768, t[idx * 2 + 1] / 32768]
      idx -= n
    }
    return null
  }
  process(_entradas, salidas) {
    const [izq, der] = salidas[0]
    const minimo = (sampleRate * 0.12) * this.paso
    if (!this.sonando && this.cola >= minimo) this.sonando = true
    let fraccion = this.fraccion || 0
    for (let i = 0; i < izq.length; i++) {
      if (!this.sonando || this.cola < 2) {
        if (this.sonando) {
          this.sonando = false
          this.cortes++
        }
        izq[i] = 0
        if (der) der[i] = 0
        continue
      }
      const a = this.muestra(0)
      const b = this.muestra(1) || a
      izq[i] = a[0] + (b[0] - a[0]) * fraccion
      if (der) der[i] = a[1] + (b[1] - a[1]) * fraccion
      fraccion += this.paso
      while (fraccion >= 1) {
        fraccion -= 1
        this.pos++
        this.cola--
        if (this.trozos.length && this.pos >= this.trozos[0].length / 2) {
          this.pos -= this.trozos[0].length / 2
          this.trozos.shift()
        }
      }
    }
    this.fraccion = fraccion
    if (currentFrame % (sampleRate * 2) < 128) this.port.postMessage({ cortes: this.cortes, colaMs: (this.cola / (sampleRate * this.paso)) * 1000 })
    return true
  }
}
registerProcessor('sonido-ps2', SonidoPs2)
