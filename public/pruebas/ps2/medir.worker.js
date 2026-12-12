// Prueba de PlayStation 2, camino A: Play! en un solo hilo, sin GS, en este hilo aparte (como el motor
// de la app). Arranca un programa de prueba propio, deja que Play! traduzca su código y mide cuántas
// instrucciones del EE hace por segundo. Un hilo nuevo por programa, que la página termina al acabar.
import crearPlay from './play.js'

// Instrucciones del EE en cada vuelta del bucle de cada programa (scripts/ps2_prueba)
const POR_VUELTA = {
  '/ee_self.elf': 3079,
  '/ee_mix.elf': 6023,
  '/ee_nocall.elf': 3719,
  '/ee_blocks500.elf': 3005,
  '/ee_blocks3000.elf': 18005,
}
// Instrucciones por segundo del EE de la consola (294,912 MHz)
const EE_CONSOLA = 294_912_000

// Cada bloque de código del juego que traduce Play! es un módulo de WebAssembly nuevo, que se compila,
// se instancia y se mete en la tabla de funciones: se cuentan y se mide lo que tarda todo eso
const Modulo = WebAssembly.Module
const Instancia = WebAssembly.Instance
const crecer = WebAssembly.Table.prototype.grow
let bloques = 0
let msTraducir = 0
function ModuloContado(bytes) {
  const t = performance.now()
  const m = new Modulo(bytes)
  msTraducir += performance.now() - t
  bloques++
  return m
}
ModuloContado.prototype = Modulo.prototype
ModuloContado.exports = Modulo.exports
ModuloContado.imports = Modulo.imports
ModuloContado.customSections = Modulo.customSections
function InstanciaContada(modulo, importaciones) {
  const t = performance.now()
  const i = new Instancia(modulo, importaciones)
  msTraducir += performance.now() - t
  return i
}
InstanciaContada.prototype = Instancia.prototype
function crecerContado(n, valor) {
  const t = performance.now()
  const r = arguments.length > 1 ? crecer.call(this, n, valor) : crecer.call(this, n)
  msTraducir += performance.now() - t
  return r
}

self.onmessage = async (e) => {
  const { elf, calentar, medir } = e.data
  try {
    const t0 = performance.now()
    const play = await crearPlay({ print: () => {}, printErr: () => {} })
    const msCarga = performance.now() - t0
    WebAssembly.Module = ModuloContado
    WebAssembly.Instance = InstanciaContada
    WebAssembly.Table.prototype.grow = crecerContado
    if (play.ccall('ps2_iniciar', 'number', ['string'], [elf]) !== 0) throw new Error('Play! no arranca el programa')

    // Calentar: Play! traduce el código y el navegador lo optimiza
    const tc = performance.now()
    let fotogramasCalentar = 0
    let msPrimero = 0
    while (fotogramasCalentar < 3 || performance.now() - tc < calentar) {
      const f0 = performance.now()
      if (play._ps2_fotograma() !== 0) throw new Error('Play! ha fallado')
      if (fotogramasCalentar === 0) msPrimero = performance.now() - f0
      fotogramasCalentar++
      if (fotogramasCalentar >= 300) break
    }
    const msCalentar = performance.now() - tc
    const bloquesCalentar = bloques
    const msTraducirCalentar = msTraducir
    self.postMessage({ tipo: 'avance', texto: 'midiendo' })

    // Medir
    const c0 = play._ps2_contador() >>> 0
    const bloques0 = bloques
    const t1 = performance.now()
    let fotogramas = 0
    let peor = 0
    for (;;) {
      const f0 = performance.now()
      if (play._ps2_fotograma() !== 0) throw new Error('Play! ha fallado')
      const f1 = performance.now()
      peor = Math.max(peor, f1 - f0)
      fotogramas++
      if (f1 - t1 >= medir) break
    }
    const ms = performance.now() - t1
    const vueltas = ((play._ps2_contador() >>> 0) - c0) >>> 0
    const instrSeg = (vueltas * POR_VUELTA[elf]) / (ms / 1000)
    self.postMessage({
      tipo: 'fin',
      resultado: {
        msCarga: Math.round(msCarga),
        msCalentar: Math.round(msCalentar),
        fotogramasCalentar,
        // El primer fotograma traduce casi todo el código: lo que tarda de más es el tirón de traducir
        msPrimero,
        bloques: bloquesCalentar,
        msPorBloque: bloquesCalentar ? msTraducirCalentar / bloquesCalentar : 0,
        bloquesMedida: bloques - bloques0,
        fotogramas,
        msFotograma: ms / fotogramas,
        peor,
        millones: instrSeg / 1e6,
        porcentaje: (100 * instrSeg) / EE_CONSOLA,
        memoriaMB: Math.round(play.HEAP8.length / 1048576),
      },
    })
  } catch (error) {
    self.postMessage({ tipo: 'error', texto: String(error && error.message ? error.message : error) })
  }
}
