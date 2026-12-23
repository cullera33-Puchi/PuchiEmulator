import { describe, expect, it } from 'vitest'
import { AdelantoUnico, MAX_ADELANTO, type NucleoConFotos, type Palancas } from './adelanto'
import { Motor } from './motor'

/** Consola de mentira que sabe volver atrás: cada fotograma depende de lo pulsado y de todo lo de antes */
class Consola {
  nombre = 'psx'
  fps = 60
  frecuenciaAudio = 44100
  memoriaMb = 64
  conFotos = true
  valor = 1
  /** La tarjeta de memoria: no va en el estado. Con el botón 8 pulsado, el juego escribe en ella */
  tarjeta = 0
  pulsado = 0
  hechos = 0
  vueltas = 0
  /** Fotos que caben; las demás fallan, como sin memoria */
  caben = Infinity
  disco = 0
  trucos: string[] = []
  oculto = false
  preparadas = 0
  sacadas = 0
  fotos = new Map<number, { valor: number; tarjeta: number }>()
  ejes = [0, 0, 0, 0]
  botones(m: number) {
    this.pulsado = m
  }
  palanca(x: number, y: number) {
    this.ejes[0] = x
    this.ejes[1] = y
  }
  palancaDerecha(x: number, y: number) {
    this.ejes[2] = x
    this.ejes[3] = y
  }
  fotograma() {
    this.hechos++
    if (!this.oculto) this.preparadas++
    this.valor = (Math.imul(this.valor, 31) + this.pulsado + 7 + this.disco * 5 + this.trucos.length * 11 + this.ejes.reduce((t, v, i) => t + Math.round(v * 100) * (i + 3), 0)) | 0
    if (this.pulsado & 8) this.tarjeta = this.valor
    return true
  }
  video() {
    return null
  }
  audio() {
    return new Int16Array(400).fill(this.valor & 0x3fff)
  }
  sinVer(si: boolean) {
    this.oculto = si
  }
  sacarFoto(i: number) {
    if (this.caben-- <= 0) return false
    this.sacadas++
    this.fotos.set(i, { valor: this.valor, tarjeta: this.tarjeta })
    return true
  }
  volverAFoto(i: number) {
    this.vueltas++
    Object.assign(this, this.fotos.get(i)!)
  }
  soltarFotos() {
    this.fotos.clear()
  }
  leerPartida() {
    return { datos: bytes(this.tarjeta) }
  }
  guardarEstado() {
    return bytes(this.valor)
  }
  cargarEstado(d: Uint8Array) {
    this.valor = de(d)
    return true
  }
  reiniciar() {
    this.valor = 1
  }
  ponerTrucos(t: string[]) {
    this.trucos = t
    return t.length
  }
  cambiarDisco(i: number) {
    this.disco = i
    return true
  }
  avCambiado() {
    return false
  }
  opcion() {}
  ponerMando() {}
  descargar() {}
}
const bytes = (v: number) => new Uint8Array(new Int32Array([v]).buffer.slice(0))
const de = (d: Uint8Array) => new Int32Array(d.slice().buffer)[0]
const unico = (c: Consola, n: number) => new AdelantoUnico(c as unknown as NucleoConFotos, n)

/** Botones de `n` fotogramas: varios cambios, seguidos y separados, y alguno que escribe en la tarjeta */
const partida = (n: number) => Array.from({ length: n }, (_, t) => (t > 20 && t < 60 ? 1 : t > 90 && t < 93 ? 10 : t > 150 && t < 170 ? t & 3 : t >= 170 ? 4 : 0))
/** Lo que haría la consola sin adelantar nada */
function deVerdad(botones: number[]) {
  const c = new Consola()
  return botones.map((b) => (c.botones(b), c.fotograma(), { valor: c.valor, tarjeta: c.tarjeta }))
}

describe('adelantar la imagen con una sola consola (v0.99.1)', () => {
  it('enseña la imagen de dentro de N fotogramas y, al parar en cualquier momento, queda en el de verdad', () => {
    const botones = partida(240)
    const verdad = deVerdad(botones)
    for (const n of [1, 2, 3, 4, 7, MAX_ADELANTO])
      for (let hasta = 1; hasta < 200; hasta += hasta < 40 ? 1 : 7) {
        const c = new Consola()
        const a = unico(c, n)
        for (let t = 0; t < hasta; t++) {
          expect(a.paso(botones[t], () => botones[t]).hayImagen).toBe(true)
          if (Array.from({ length: n }, (_, k) => k + 1).every((k) => botones[t + k] === botones[t])) expect(c.valor).toBe(verdad[t + n].valor)
        }
        a.quitar()
        // También la tarjeta de memoria, que no va en el estado
        expect({ valor: c.valor, tarjeta: c.tarjeta }).toEqual(verdad[hasta - 1])
        expect(c.fotos.size).toBe(0)
      }
  })

  it('mientras acierta, cada fotograma cuesta uno y se saca una foto de cada tres; al tocar un botón, los adelantados y poco más', () => {
    const c = new Consola()
    const a = unico(c, 5)
    for (let t = 0; t < 100; t++) a.paso(t < 50 ? 0 : 1, () => (t < 50 ? 0 : 1))
    expect(a.correcciones).toBe(2)
    // Dos correcciones de 5 y el de verdad, y como mucho dos desde la última foto
    expect(c.hechos).toBeGreaterThanOrEqual(98 + 2 * 6)
    expect(c.hechos).toBeLessThanOrEqual(98 + 2 * 6 + 2)
    expect(c.sacadas).toBeLessThan(40)
    // De los que se rehacen, solo se prepara la imagen del último
    expect(c.preparadas).toBe(100)
    // La primera vez no hay a dónde volver
    expect(c.vueltas).toBe(1)
  })

  it('con turbo, supone el turbo', () => {
    const c = new Consola()
    const a = unico(c, 6)
    const turbo = (t: number) => (Math.floor(t / 3) % 2 ? 0 : 1)
    for (let t = 0; t < 100; t++) a.paso(turbo(t), (k) => turbo(t + k))
    expect(a.correcciones).toBe(1)
  })

  it('cambiar los fotogramas que se adelantan no pierde el momento de verdad', () => {
    const c = new Consola()
    const a = unico(c, 6)
    const botones = partida(200)
    const verdad = deVerdad(botones)
    for (let t = 0; t < 190; t++) {
      if (t % 17 === 5) a.ponerFotogramas(1 + (t % 9))
      a.paso(botones[t], () => botones[t])
      if (t % 13 === 0) {
        a.asentar()
        expect(c.valor).toBe(verdad[t].valor)
      }
    }
  })

  it('sin memoria para otra foto, vuelve al momento de verdad y lo dice', () => {
    for (let caben = 0; caben < 60; caben++) {
      const c = new Consola()
      c.caben = caben
      const a = unico(c, 5)
      const botones = partida(300).map((_, t) => (t > 12 ? 3 : 0))
      const verdad = deVerdad(botones)
      let t = 0
      for (; !a.sinMemoria; t++) a.paso(botones[t], () => botones[t])
      a.quitar()
      expect({ valor: c.valor, tarjeta: c.tarjeta }).toEqual(verdad[t - 1])
      expect(c.oculto).toBe(false)
    }
  })

  it('una palanca que no para no corrige en cada fotograma, y al quedarse quieta se corrige', () => {
    const c = new Consola()
    const a = unico(c, 5)
    let p: Palancas = [0, 0, 0, 0]
    for (let t = 0; t < 40; t++) a.paso(0, () => 0, p)
    const antes = a.correcciones
    for (let t = 0; t < 60; t++) a.paso(0, () => 0, (p = [t / 60, 0, 0, 0]))
    expect(a.correcciones - antes).toBeLessThanOrEqual(7)
    for (let t = 0; t < 20; t++) a.paso(0, () => 0, p)
    // Quieta: lo adelantado lleva ya la palanca de ahora
    const quieta = a.correcciones
    for (let t = 0; t < 40; t++) a.paso(0, () => 0, p)
    expect(a.correcciones).toBe(quieta)
  })

  it('al volver a la foto, lo que ya pasó se repite con las palancas de cada momento', () => {
    for (let hasta = 1; hasta < 60; hasta++) {
      const c = new Consola()
      const a = unico(c, 4)
      const quietas: Palancas = [0, 0, 0, 0]
      const movida: Palancas = [0.5, -0.5, 0, 0]
      // La palanca se mueve en el fotograma 20: el juego la recibe entonces, o lo que tarde en corregirse
      for (let t = 0; t < hasta; t++) a.paso(0, () => 0, t < 20 ? quietas : movida)
      a.asentar()
      const casos = Array.from({ length: 8 }, (_, tarde) => {
        const r = new Consola()
        for (let t = 0; t < hasta; t++) {
          if (t >= 20 + tarde) r.palanca(0.5, -0.5)
          r.fotograma()
        }
        return r.valor
      })
      expect(casos).toContain(c.valor)
      expect(c.ejes).toEqual(hasta > 20 ? [...movida] : [0, 0, 0, 0])
    }
  })
})

describe('el motor con una sola consola por delante (v0.99.1)', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const crear = (c: Consola): Motor => new (Motor as any)(c, { tipo: '2d', descargar() {}, captura: async () => undefined }, { nucleo: 'psx', extension: 'cue', opciones: {}, disposicion: {}, conRebobinado: false })
  const pedir = (m: Motor, mascara: number, n = 1, mas = {}) => m.fotogramas({ n, mascara, turbo: 0, correr: 0, extra: 0, ...mas })

  it('no pide la ROM ni la BIOS, y todo lo que se guarda es de verdad', async () => {
    const c = new Consola()
    const m = crear(c)
    pedir(m, 0, 10)
    expect(await m.ponerAdelanto(6, undefined, true)).toEqual({ fotogramas: 6, unaConsola: true, memMb: 64 })
    const botones = partida(120)
    const verdad = deVerdad([...Array(10).fill(0), ...botones]).slice(10)
    for (let t = 0; t < 120; t++) {
      pedir(m, botones[t])
      const guardada = m.partidaSiCambia()
      if (guardada) expect(de(guardada.datos)).toBe(verdad[t].tarjeta)
      if (t % 7 === 0) expect(de((await m.guardarEstado())!.datos)).toBe(verdad[t].valor)
    }
    expect(m.medidaAdelanto()).toMatchObject({ adelanto: 6, unaConsola: true, desajustes: 0 })
    // Con avance rápido no se adelanta: sigue desde el momento de verdad
    pedir(m, 0, 1, { sinAdelanto: true })
    const otra = deVerdad([...Array(10).fill(0), ...botones, 0])
    expect(c.valor).toBe(otra.at(-1)!.valor)
    pedir(m, 0)
    expect(await m.ponerAdelanto(0)).toEqual({ fotogramas: 0 })
    expect(c.valor).toBe(deVerdad([...Array(10).fill(0), ...botones, 0, 0]).at(-1)!.valor)
  })

  it('cargar un estado, deshacerlo, los trucos, el disco y reiniciar parten del momento de verdad', async () => {
    const c = new Consola()
    const m = crear(c)
    await m.ponerAdelanto(5, undefined, true)
    const ref = new Consola()
    const paso = (b: number) => {
      pedir(m, b)
      ref.botones(b)
      ref.fotograma()
    }
    const igual = async () => expect(de((await m.guardarEstado())!.datos)).toBe(ref.valor)
    for (let t = 0; t < 30; t++) paso(t > 9 ? 1 : 0)
    const guardado = (await m.guardarEstado())!.datos
    for (let t = 0; t < 30; t++) paso(2)
    const antes = ref.valor
    expect(m.cargarEstado(guardado).ok).toBe(true)
    ref.valor = de(guardado)
    await igual()
    for (let t = 0; t < 8; t++) paso(4)
    await igual()
    expect(m.deshacerCarga().ok).toBe(true)
    ref.valor = antes
    for (let t = 0; t < 8; t++) paso(4)
    await igual()
    m.ponerTrucos(['uno', 'dos'])
    ref.trucos = ['uno', 'dos']
    for (let t = 0; t < 8; t++) paso(0)
    m.cambiarDisco(1)
    ref.disco = 1
    for (let t = 0; t < 8; t++) paso(0)
    await igual()
    m.reiniciar()
    ref.valor = 1
    for (let t = 0; t < 8; t++) paso(0)
    await igual()
  })
})
