import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AnilloSonido, AVISOS, CASILLA, memoriaSonido, PARES, POR_AVISO, SIN_VALLE } from './anilloSonido'
import type { AvisoCola } from './remuestreo'
import { SonidoHilo } from './ritmoPropio'

/**
 * El sonido por la memoria compartida (v0.138.0), con el procesador de verdad (`public/procesador-audio.js`): tiene que
 * sonar lo mismo que con mensajes.
 */
const SR = 48000
const BLOQUE = 128
const CODIGO = readFileSync(new URL('../../public/procesador-audio.js', import.meta.url), 'utf8')

interface Puerto {
  onmessage: ((e: { data: unknown }) => void) | null
  postMessage(d: unknown): void
  close(): void
}
type Procesador = { port: Puerto; process: (e: unknown, s: Float32Array[][]) => boolean }

/** Dos puntas de un canal; lo mandado llega al momento y se cuenta */
function canal(): { hilo: Puerto; audio: Puerto; mandados: unknown[]; avisos: unknown[] } {
  const mandados: unknown[] = []
  const avisos: unknown[] = []
  const hilo: Puerto = { onmessage: null, postMessage: (d) => (mandados.push(d), audio.onmessage?.({ data: d })), close: () => undefined }
  const audio: Puerto = { onmessage: null, postMessage: (d) => (avisos.push(d), hilo.onmessage?.({ data: d })), close: () => undefined }
  return { hilo, audio, mandados, avisos }
}

function crear(): Procesador {
  class Base {
    port: Puerto = { onmessage: null, postMessage: () => undefined, close: () => undefined }
  }
  let Clase: (new () => Procesador) | null = null
  new Function('AudioWorkletProcessor', 'registerProcessor', 'sampleRate', CODIGO)(Base, (_: string, c: new () => Procesador) => (Clase = c), SR)
  const p = new Clase!()
  p.port.onmessage!({ data: { tipo: 'maximo', pares: Math.round(SR * 0.16) } })
  return p
}

function conectar(conMemoria: boolean) {
  const p = crear()
  const c = canal()
  p.port.onmessage!({ data: { tipo: 'puerto', puerto: c.audio, id: 7 } })
  const memoria = conMemoria ? memoriaSonido()! : null
  if (memoria) p.port.onmessage!({ data: { tipo: 'memoria', memoria, id: 7 } })
  return { p, memoria, ...c }
}

const sonar = (p: Procesador, bloques: number): number[] => {
  const s: number[] = []
  for (let i = 0; i < bloques; i++) {
    const izq = new Float32Array(BLOQUE)
    p.process([], [[izq, new Float32Array(BLOQUE)]])
    s.push(...izq)
  }
  return s
}

let fase = 0
const trozo = (pares: number): Float32Array => {
  const m = new Float32Array(pares * 2)
  for (let i = 0; i < pares; i++, fase++) m[i * 2] = m[i * 2 + 1] = Math.sin(fase * 0.05) * 0.5
  return m
}

afterEach(() => vi.restoreAllMocks())

describe('sonido por la memoria compartida (v0.138.0)', () => {
  it('los números de las casillas son los del procesador', () => {
    const suyos = { LISTO: CASILLA.listo, ESCRITO: CASILLA.escrito, DESDE: CASILLA.desde, VACIADOS: CASILLA.vaciados, OBJETIVO: CASILLA.objetivo, LEIDO: CASILLA.leido, SONADO: CASILLA.sonado, AVISOS: CASILLA.avisos, PRIMER_AVISO: CASILLA.primerAviso, AVISOS_GUARDADOS: AVISOS, POR_AVISO, PARES_ANILLO: PARES }
    for (const [nombre, valor] of Object.entries(suyos)) expect(CODIGO).toContain(`const ${nombre} = ${valor}\n`)
    expect(CODIGO).toContain(`const SIN_VALLE = -0x${(-SIN_VALLE).toString(16)}\n`)
  })

  it('suena lo mismo, muestra a muestra, y con los mismos avisos que con mensajes', () => {
    const salida = (conMemoria: boolean) => {
      fase = 0
      const c = conectar(conMemoria)
      const anillo = c.memoria && new AnilloSonido(c.memoria)
      if (anillo) {
        expect(anillo.listo).toBe(true)
        c.hilo.postMessage({ tipo: 'anillo' })
      }
      const suena: number[] = []
      const avisos: AvisoCola[] = []
      // Bloques desiguales, un parón en el que se alarga y se corta, y un vaciado a mitad: más de dos vueltas al anillo
      for (let t = 0; t < 160; t++) {
        const lento = t > 60 && t < 90
        if (!lento || t % 3 === 0) {
          const m = trozo(700 + ((t * 37) % 200))
          if (anillo) anillo.escribir(m, 900)
          else c.hilo.postMessage({ tipo: 'muestras', muestras: m, objetivo: 900 })
        }
        if (t === 120) {
          if (anillo) anillo.vaciar()
          else c.hilo.postMessage({ tipo: 'vaciar' })
        }
        suena.push(...sonar(c.p, t % 4 ? 6 : 7))
        anillo?.leerAvisos((a) => avisos.push(a))
      }
      if (!anillo) for (const a of c.avisos as (number | null)[][]) avisos.push({ lleno: a[0]!, cortes: a[1]!, estirado: a[2]!, anadido: a[3]!, valle: a[4] })
      return { suena, avisos }
    }
    const mensajes = salida(false)
    const memoria = salida(true)
    expect(memoria.suena.length).toBeGreaterThan(PARES * 2)
    expect(memoria.suena).toEqual(mensajes.suena)
    expect(memoria.avisos).toEqual(mensajes.avisos)
    expect(memoria.avisos.reduce((t, a) => t + a.anadido, 0)).toBeGreaterThan(0)
  })

  it('con el sonido parado no crece ni suena lo viejo: al volver, solo lo último', () => {
    fase = 0
    const c = conectar(true)
    const anillo = new AnilloSonido(c.memoria!)
    c.hilo.postMessage({ tipo: 'anillo' })
    for (let i = 0; i < 100; i++) anillo.escribir(trozo(800), 900)
    expect(anillo.pendientes).toBeLessThanOrEqual(100 * 800)
    sonar(c.p, 1)
    expect(anillo.pendientes).toBeLessThanOrEqual(PARES)
    const s = sonar(c.p, 200)
    expect(Math.max(...s)).toBeLessThanOrEqual(0.51)
  })

  it('las cuentas dan la vuelta a los 32 bits sin perder nada', () => {
    fase = 0
    const c = conectar(true)
    const v = new Int32Array(c.memoria!, 0, 8)
    // Unas 12 horas de sonido
    const cerca = 0x7fffffff - 1000
    for (const i of [CASILLA.escrito, CASILLA.desde, CASILLA.leido, CASILLA.sonado]) v[i] = cerca
    const anillo = new AnilloSonido(c.memoria!)
    Object.assign(anillo, { escrito: cerca, desde: cerca, hecho: cerca })
    Object.assign(c.p, { leido: cerca })
    c.hilo.postMessage({ tipo: 'anillo' })
    for (let i = 0; i < 10; i++) {
      anillo.escribir(trozo(800), 900)
      sonar(c.p, 6)
    }
    expect(v[CASILLA.escrito]).toBeLessThan(0)
    expect(anillo.pendientes).toBe((c.p as unknown as { lleno: number }).lleno)
    expect(v[CASILLA.leido]).toBe(v[CASILLA.escrito])
  })
})

/** Un juego a `velocidad` durante `segundos`: lo que dice el hilo y los mensajes que han pasado por el canal */
function partida(conMemoria: boolean, velocidad: number, segundos: number) {
  let ahora = 1000
  vi.spyOn(performance, 'now').mockImplementation(() => ahora)
  const c = conectar(conMemoria)
  const s = new SonidoHilo(c.hilo as unknown as MessagePort, SR, SR * 0.04, c.memoria)
  const audio = new Int16Array(534 * 2) // 32 kHz a 60 por segundo
  const paso = 1000 / 60 / velocidad
  let tanda = ahora
  let suena = ahora
  let n = 0
  while (ahora < 1000 + segundos * 1000) {
    if (tanda <= suena) {
      ahora = tanda
      for (let i = 0; i < 534; i++, n++) audio[i * 2] = audio[i * 2 + 1] = Math.sin(n * 0.08) * 12000
      s.atender()
      s.enviar(audio, 32040)
      tanda += paso
    } else {
      ahora = suena
      sonar(c.p, 1)
      suena += (BLOQUE / SR) * 1000
    }
  }
  return { medida: s.tomarMedida(), mandados: c.mandados, avisos: c.avisos, s, c }
}

describe('SonidoHilo (v0.138.0)', () => {
  it.each([1, 0.97, 0.8])('con el juego al %f de su velocidad, sin mensajes, sin cortes y con la misma cola', (velocidad) => {
    const con = partida(true, velocidad, 12)
    const sin = partida(false, velocidad, 12)
    expect(con.medida.via).toBe('memoria')
    expect(sin.medida.via).toBe('mensajes')
    // Solo el de empezar a usar la memoria; antes, uno por tanda y 20 avisos por segundo de vuelta
    expect(con.mandados).toEqual([{ tipo: 'anillo' }])
    expect(con.avisos).toHaveLength(0)
    expect(sin.mandados.length + sin.avisos.length).toBeGreaterThan(12 * 60 * velocidad)
    expect(con.medida.cortes).toBe(sin.medida.cortes)
    expect(con.medida.cortes).toBe(0)
    expect(Math.abs(con.medida.colaMs - sin.medida.colaMs)).toBeLessThanOrEqual(3)
    expect(Math.abs(con.medida.anadidoMs - sin.medida.anadidoMs)).toBeLessThan(120)
  })

  it('si el procesador no llega a recibir la memoria, sigue con mensajes', () => {
    vi.spyOn(performance, 'now').mockReturnValue(1000)
    const c = conectar(false)
    const s = new SonidoHilo(c.hilo as unknown as MessagePort, SR, SR * 0.04, memoriaSonido())
    s.enviar(new Int16Array(1068), 32040)
    s.vaciar()
    expect(c.mandados.map((m) => (m as { tipo: string }).tipo)).toEqual(['muestras', 'vaciar'])
    expect(s.tomarMedida().via).toBe('mensajes')
  })

  it('al vaciar, los avisos de antes no cuentan para lo que empieza y no queda nada pendiente', () => {
    const { s, c } = partida(true, 1, 3)
    // Suena un rato más sin que el hilo lo mire (la página en pausa)
    sonar(c.p, 60)
    s.vaciar()
    const { ritmo, anillo } = s as unknown as { ritmo: { valle: number | null; momento: number }; anillo: AnilloSonido }
    // Aunque el procesador no haya dado ni un bloque desde entonces (el sonido parado)
    expect(anillo.pendientes).toBe(0)
    s.atender()
    expect(ritmo.valle).toBeNull()
    expect(ritmo.momento).toBe(0)
    s.enviar(new Int16Array(1068), 32040)
    expect(anillo.pendientes).toBeGreaterThan(780)
    expect(anillo.pendientes).toBeLessThan(810)
    sonar(c.p, 1)
    expect(anillo.pendientes).toBe((c.p as unknown as { lleno: number }).lleno)
  })

  it('un canal nuevo empieza de cero: lo que quede del anterior no se oye', () => {
    const { p, memoria, hilo } = conectar(true)
    const viejo = new AnilloSonido(memoria!)
    hilo.postMessage({ tipo: 'anillo' })
    viejo.escribir(trozo(3000), 900)
    sonar(p, 2)
    const c = canal()
    p.port.onmessage!({ data: { tipo: 'puerto', puerto: c.audio, id: 8 } })
    viejo.escribir(trozo(3000), 900)
    // Lo que sonaba se apaga en dos bloques, sin chasquido
    expect(sonar(p, 20).slice(2 * BLOQUE).every((v) => v === 0)).toBe(true)
    // Y la memoria del anterior, si llega tarde, tampoco se toma
    p.port.onmessage!({ data: { tipo: 'memoria', memoria, id: 7 } })
    c.hilo.postMessage({ tipo: 'anillo' })
    expect(sonar(p, 20).every((v) => v === 0)).toBe(true)
  })
})
