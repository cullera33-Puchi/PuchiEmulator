import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * El procesador de audio (`public/procesador-audio.js`) se carga aquí con un AudioWorkletProcessor de
 * mentira, para probar el sonido estirado con el tono normal (v0.73.0) sin navegador.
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
function simular(velocidad: number, segundos: number, estirar = true): { salida: Float32Array; avisos: number[][] } {
  const { p, avisos } = crear()
  mandar(p, { tipo: 'maximo', pares: Math.round(SR * 0.16) })
  if (!estirar) mandar(p, { tipo: 'estirar', activo: false })
  const total = Math.round(segundos * SR)
  const salida = new Float32Array(total)
  const tanda = Math.round(SR * 0.02)
  const cadaTanda = tanda / velocidad // muestras que suenan entre tanda y tanda
  // Como la app, con algo de cola al empezar
  mandar(p, { tipo: 'muestras', muestras: tono(440, 0, tanda * 2) })
  let enviado = tanda * 2
  let siguiente = 0
  for (let t = 0; t < total; t += BLOQUE) {
    while (t >= siguiente) {
      mandar(p, { tipo: 'muestras', muestras: tono(440, enviado, tanda) })
      enviado += tanda
      siguiente += cadaTanda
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

  it('con el juego al 80 %, se estira sin cortes y el tono sigue siendo el mismo', () => {
    const { salida, avisos } = simular(0.8, 4)
    // Tras el primer segundo (lo que tarda en medir la llegada), sin cortes y con el tono de 440 Hz
    const cortesDespues = avisos.slice(25).reduce((t, a) => t + a[1], 0)
    expect(cortesDespues).toBe(0)
    expect(suma(avisos, 2)).toBeGreaterThan(SR)
    // Lo añadido es en torno al 20 % de lo que suena estirado
    const anadido = avisos.slice(25).reduce((t, a) => t + a[3], 0)
    const estirado = avisos.slice(25).reduce((t, a) => t + a[2], 0)
    expect(anadido / estirado).toBeGreaterThan(0.12)
    expect(anadido / estirado).toBeLessThan(0.3)
    expect(frecuencia(salida, 2 * SR, 4 * SR)).toBeGreaterThan(430)
    expect(frecuencia(salida, 2 * SR, 4 * SR)).toBeLessThan(450)
  })

  it('con el juego al 50 % también, y la cola se queda cerca de su objetivo', () => {
    const { salida, avisos } = simular(0.5, 4)
    expect(avisos.slice(30).reduce((t, a) => t + a[1], 0)).toBe(0)
    expect(frecuencia(salida, 2 * SR, 4 * SR)).toBeGreaterThan(430)
    expect(frecuencia(salida, 2 * SR, 4 * SR)).toBeLessThan(450)
    const colaMedia = avisos.slice(30).reduce((t, a) => t + a[0], 0) / avisos.slice(30).length
    expect(colaMedia / SR).toBeGreaterThan(0.03)
    expect(colaMedia / SR).toBeLessThan(0.12)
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

  it('un parón suelto del juego, que después recupera lo perdido, no hace estirar', () => {
    const { p, avisos } = crear()
    const tanda = Math.round(SR * 0.02)
    mandar(p, { tipo: 'muestras', muestras: tono(440, 0, tanda * 2) })
    let enviado = tanda * 2
    let siguiente = 0
    for (let t = 0; t < 4 * SR; t += BLOQUE) {
      // De 2,2 a 2,35 s no llega nada (a caballo entre dos tramos de la medida); al volver, llega todo lo que
      // faltaba de golpe (como el ritmo propio)
      const parado = t >= 2.2 * SR && t < 2.35 * SR
      while (!parado && t >= siguiente) {
        mandar(p, { tipo: 'muestras', muestras: tono(440, enviado, tanda) })
        enviado += tanda
        siguiente += tanda
      }
      p.process([], [[new Float32Array(BLOQUE), new Float32Array(BLOQUE)]])
    }
    expect(suma(avisos, 2)).toBe(0)
  })

  it('tras un rato sin sonido (menú, avance rápido) no estira lo que llega después', () => {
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
    expect(suma(avisos, 2)).toBe(0)
  })
})
