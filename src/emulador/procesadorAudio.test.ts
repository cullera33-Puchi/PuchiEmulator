import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * El procesador de audio (`public/procesador-audio.js`) se carga aquí con un AudioWorkletProcessor de
 * mentira, para probar sin navegador el sonido que se alarga con el tono normal cuando el juego no llega
 * (v0.73.0; desde la v0.94.2, justo cuando la cola se va a vaciar y no por la velocidad media).
 */
const SR = 48000
const BLOQUE = 128

type Procesador = {
  port: { onmessage: ((e: { data: unknown }) => void) | null; postMessage: (d: unknown) => void }
  process: (e: unknown, s: Float32Array[][]) => boolean
}

function crear(): { p: Procesador; avisos: number[][] } {
  const codigo = readFileSync(new URL('../../public/procesador-audio.js', import.meta.url), 'utf8')
  const avisos: number[][] = []
  class Base {
    port = { onmessage: null as ((e: { data: unknown }) => void) | null, postMessage: (d: unknown) => avisos.push(d as number[]) }
  }
  let Clase: (new () => Procesador) | null = null
  new Function('AudioWorkletProcessor', 'registerProcessor', 'sampleRate', codigo)(
    Base,
    (_: string, c: new () => Procesador) => (Clase = c),
    SR,
  )
  return { p: new Clase!(), avisos }
}

const mandar = (p: Procesador, d: unknown) => p.port.onmessage!({ data: d })

/** Tono puro estéreo de `pares` muestras, seguido desde la fase `inicio` */
function tono(frecuencia: number, inicio: number, pares: number): Float32Array {
  const m = new Float32Array(pares * 2)
  for (let i = 0; i < pares; i++) {
    const v = 0.5 * Math.sin((2 * Math.PI * frecuencia * (inicio + i)) / SR)
    m[i * 2] = v
    m[i * 2 + 1] = v
  }
  return m
}

/**
 * Simula un juego que da `velocidad` del sonido que tocaría, en tandas de 20 ms, durante `segundos`.
 * Devuelve el canal izquierdo de lo que suena.
 */
function simular(velocidad: number | ((t: number) => number), segundos: number, estirar = true): { salida: Float32Array; avisos: number[][] } {
  const { p, avisos } = crear()
  mandar(p, { tipo: 'maximo', pares: Math.round(SR * 0.16) })
  if (!estirar) mandar(p, { tipo: 'estirar', activo: false })
  const total = Math.round(segundos * SR)
  const salida = new Float32Array(total)
  const tanda = Math.round(SR * 0.02)
  const cadaTanda = (t: number) => tanda / (typeof velocidad === 'number' ? velocidad : velocidad(t / SR)) // muestras que suenan entre tanda y tanda
  // Como la app, con algo de cola al empezar
  mandar(p, { tipo: 'muestras', muestras: tono(440, 0, tanda * 2) })
  let enviado = tanda * 2
  let siguiente = 0
  for (let t = 0; t < total; t += BLOQUE) {
    while (t >= siguiente) {
      mandar(p, { tipo: 'muestras', muestras: tono(440, enviado, tanda) })
      enviado += tanda
      siguiente += cadaTanda(t)
    }
    const izq = new Float32Array(BLOQUE)
    const der = new Float32Array(BLOQUE)
    p.process([], [[izq, der]])
    salida.set(izq.subarray(0, Math.min(BLOQUE, total - t)), t)
  }
  return { salida, avisos }
}

/** Frecuencia por los cruces por cero de subida, en un tramo */
function frecuencia(s: Float32Array, desde: number, hasta: number): number {
  let cruces = 0
  let primero = -1
  let ultimo = -1
  for (let i = desde + 1; i < hasta; i++) {
    if (s[i - 1] < 0 && s[i] >= 0) {
      if (primero < 0) primero = i
      ultimo = i
      cruces++
    }
  }
  return ((cruces - 1) * SR) / (ultimo - primero)
}

const suma = (avisos: number[][], i: number) => avisos.reduce((t, a) => t + (a[i] ?? 0), 0)

describe('procesador de audio: sonido estirado con el tono normal (v0.73.0)', () => {
  it('con el juego a su velocidad suena tal cual, sin estirar', () => {
    const { salida, avisos } = simular(1, 3)
    expect(suma(avisos, 2)).toBe(0)
    expect(suma(avisos, 1)).toBe(0)
    expect(frecuencia(salida, SR, 3 * SR)).toBeCloseTo(440, 0)
  })

  it('con el juego al 80 %, sin estirar se corta muchas veces', () => {
    const { avisos } = simular(0.8, 4, false)
    expect(suma(avisos, 1)).toBeGreaterThan(20)
  })

  it('con el juego al 80 %, se estira sin un solo corte y el tono sigue siendo el mismo', () => {
    const { salida, avisos } = simular(0.8, 4)
    expect(suma(avisos, 1)).toBe(0)
    // Lo añadido es el 20 % que falta
    const anadido = avisos.slice(25).reduce((t, a) => t + a[3], 0)
    expect(anadido / (55 * SR * 0.05)).toBeGreaterThan(0.15)
    expect(anadido / (55 * SR * 0.05)).toBeLessThan(0.25)
    expect(frecuencia(salida, 2 * SR, 4 * SR)).toBeGreaterThan(436)
    expect(frecuencia(salida, 2 * SR, 4 * SR)).toBeLessThan(444)
  })

  // Del 95 al 99 % de la velocidad, hasta la v0.94.1 no se estiraba y la cola se vaciaba en cada bloque
  it.each([0.5, 0.9, 0.96, 0.985])('con el juego al %f de su velocidad, sin cortes, con el tono igual y poca cola', (velocidad) => {
    const { salida, avisos } = simular(velocidad, 5)
    expect(suma(avisos, 1)).toBe(0)
    expect(frecuencia(salida, 2 * SR, 5 * SR)).toBeGreaterThan(436)
    expect(frecuencia(salida, 2 * SR, 5 * SR)).toBeLessThan(444)
    const colaMedia = avisos.slice(30).reduce((t, a) => t + a[0], 0) / avisos.slice(30).length
    expect(colaMedia / SR).toBeLessThan(0.045)
  })

  it('si la velocidad cambia cada poco (una zona cargada y otra no), tampoco se corta', () => {
    const { salida, avisos } = simular((t) => (Math.floor(t / 2) % 2 ? 0.7 : 1), 12)
    expect(suma(avisos, 1)).toBe(0)
    expect(frecuencia(salida, 2 * SR, 12 * SR)).toBeGreaterThan(436)
    expect(frecuencia(salida, 2 * SR, 12 * SR)).toBeLessThan(444)
  })

  it('el sonido estirado no salta: entre muestra y muestra, como mucho lo que da el tono', () => {
    const { salida } = simular(0.7, 3)
    // Un tono de 440 Hz a 0,5 cambia como mucho 0,5·2π·440/48000 ≈ 0,029 por muestra
    let mayor = 0
    for (let i = SR + 1; i < 3 * SR; i++) mayor = Math.max(mayor, Math.abs(salida[i] - salida[i - 1]))
    expect(mayor).toBeLessThan(0.06)
  })

  it('cuando el juego vuelve a su velocidad deja de estirar y sigue sin saltos', () => {
    const { p, avisos } = crear()
    mandar(p, { tipo: 'maximo', pares: Math.round(SR * 0.16) })
    const tanda = Math.round(SR * 0.02)
    let enviado = 0
    let siguiente = 0
    let anterior = 0
    let mayor = 0
    const total = 8 * SR
    for (let t = 0; t < total; t += BLOQUE) {
      const velocidad = t < 3 * SR ? 0.75 : 1
      while (t >= siguiente) {
        mandar(p, { tipo: 'muestras', muestras: tono(440, enviado, tanda) })
        enviado += tanda
        siguiente += tanda / velocidad
      }
      const izq = new Float32Array(BLOQUE)
      p.process([], [[izq, new Float32Array(BLOQUE)]])
      for (let i = 0; i < BLOQUE; i++) {
        if (t > SR) mayor = Math.max(mayor, Math.abs(izq[i] - anterior))
        anterior = izq[i]
      }
    }
    expect(mayor).toBeLessThan(0.06)
    // En los últimos dos segundos ya no estira
    expect(avisos.slice(-40).reduce((t, a) => t + a[2], 0)).toBe(0)
  })

  /** Un parón de `ms` a los 2 s; al volver, llega de golpe todo lo que faltaba (como el ritmo propio) */
  function conParon(ms: number) {
    const { p, avisos } = crear()
    mandar(p, { tipo: 'maximo', pares: Math.round(SR * 0.16) })
    const tanda = Math.round(SR * 0.02)
    let enviado = 0
    let siguiente = 0
    const total = 6 * SR
    const salida = new Float32Array(total + BLOQUE)
    for (let t = 0; t < total; t += BLOQUE) {
      const parado = t >= 2 * SR && t < (2 + ms / 1000) * SR
      while (!parado && t >= siguiente) {
        mandar(p, { tipo: 'muestras', muestras: tono(440, enviado, tanda), objetivo: Math.round(SR * 0.012) })
        enviado += tanda
        siguiente += tanda
      }
      const izq = new Float32Array(BLOQUE)
      p.process([], [[izq, new Float32Array(BLOQUE)]])
      salida.set(izq, t)
    }
    return { salida, avisos }
  }

  it('un parón suelto se tapa sin corte, y lo que sobra después se quita sin saltos', () => {
    const { salida, avisos } = conParon(60)
    expect(suma(avisos, 1)).toBe(0)
    // Se ha alargado durante el parón y, al final, la cola vuelve a ser corta
    expect(suma(avisos, 3)).toBeGreaterThan(SR * 0.03)
    expect(avisos.slice(-20).reduce((t, a) => t + a[0], 0) / 20 / SR).toBeLessThan(0.05)
    let mayor = 0
    for (let i = SR + 1; i < 6 * SR; i++) mayor = Math.max(mayor, Math.abs(salida[i] - salida[i - 1]))
    expect(mayor).toBeLessThan(0.06)
  })

  it('un parón largo (una carga) no se queda repitiendo: se apaga y vuelve suave', () => {
    const { salida } = conParon(500)
    let fuerte = 0
    for (let i = Math.round(2.25 * SR); i < 2.45 * SR; i++) fuerte = Math.max(fuerte, Math.abs(salida[i]))
    expect(fuerte).toBeLessThan(0.001)
    let mayor = 0
    for (let i = SR + 1; i < 6 * SR; i++) mayor = Math.max(mayor, Math.abs(salida[i] - salida[i - 1]))
    expect(mayor).toBeLessThan(0.06)
  })

  it('el valle del aviso es lo que habría quedado en cola sin alargar', () => {
    const { avisos } = simular(0.8, 4)
    // Al 80 %, cada segundo faltan 200 ms: el valle baja a ese ritmo aunque la cola no se vacíe
    const a = avisos[30][4]
    const b = avisos[70][4]
    expect((a - b) / SR / 2).toBeGreaterThan(0.17)
    expect((a - b) / SR / 2).toBeLessThan(0.23)
  })

  it('tras un rato sin sonido (menú, avance rápido) lo que llega después suena seguido y casi sin alargar', () => {
    const { p, avisos } = crear()
    const tanda = Math.round(SR * 0.02)
    let enviado = 0
    // 1 s sin nada y después el juego a su velocidad
    for (let t = 0; t < 3 * SR; t += BLOQUE) {
      if (t >= SR && (t - SR) % tanda < BLOQUE) {
        mandar(p, { tipo: 'muestras', muestras: tono(440, enviado, tanda) })
        enviado += tanda
      }
      p.process([], [[new Float32Array(BLOQUE), new Float32Array(BLOQUE)]])
    }
    expect(suma(avisos, 1)).toBe(0)
    // Como mucho, un salto al empezar
    expect(suma(avisos, 3)).toBeLessThan(SR * 0.03)
  })

  it('los bloques copiados enteros suenan igual que muestra a muestra, también con parones y dando la vuelta a la cola (v0.138.0)', () => {
    type ConCaminos = Procesador & { copiar: (i: Float32Array, d: Float32Array, n: number) => void; mezclar: (i: Float32Array, d: Float32Array, n: number, meta: number) => void; ganancia: number }
    const { p: rapido, avisos } = crear()
    const { p: lento, avisos: avisosLento } = crear()
    const conCaminos = lento as ConCaminos
    conCaminos.copiar = (i, d, n) => conCaminos.mezclar(i, d, n, conCaminos.ganancia)
    let copiados = 0
    const copiar = (rapido as ConCaminos).copiar
    ;(rapido as ConCaminos).copiar = function (...a) {
      copiados++
      copiar.apply(this, a)
    }
    let enviado = 0
    let siguiente = 0
    let bloques = 0
    for (let t = 0; t < 12 * SR; t += BLOQUE) {
      while (t >= siguiente) {
        const pares = 700 + ((enviado * 7) % 900)
        for (const p of [rapido, lento]) mandar(p, { tipo: 'muestras', muestras: tono(440, enviado, pares), objetivo: 1200 })
        enviado += pares
        // Un 5 % lento y, cada 3 segundos, un parón de 200 ms
        siguiente += pares / 0.95 + (Math.floor(t / SR / 3) !== Math.floor((t + pares) / SR / 3) ? SR / 5 : 0)
      }
      const a = [new Float32Array(BLOQUE), new Float32Array(BLOQUE)]
      const b = [new Float32Array(BLOQUE), new Float32Array(BLOQUE)]
      rapido.process([], [a])
      lento.process([], [b])
      bloques++
      if (!a[0].every((v, i) => v === b[0][i] && a[1][i] === b[1][i])) throw new Error(`distinto en ${t}`)
    }
    expect(avisos).toEqual(avisosLento)
    // Y es lo normal, no la excepción
    expect(copiados / bloques).toBeGreaterThan(0.6)
  })
})
