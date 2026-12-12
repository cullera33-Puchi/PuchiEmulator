// Prueba de PlayStation 2, fase 1: Play! completo en este hilo. La GS dibuja con WebGL 2 en el
// OffscreenCanvas de la página; el disco elegido en Archivos se monta con WORKERFS y se lee a trozos,
// sin copiarlo; el sonido va a la página después de cada fotograma; el mando llega de la página.
import crearPlay2 from './play2.js'

let play = null
let corriendo = false
let hz = 60
let inicio = 0
let hechos = 0
const lineas = []

// Medidas de cada segundo
let medida = nuevaMedida()
function nuevaMedida() {
  return { desde: performance.now(), fotogramas: 0, ms: 0, peor: 0, perdidos: 0, bloques: 0, msBloques: 0, muestras: 0, msGs: 0, gl: 0 }
}

// Bloques de código traducidos por Play!: cada uno es un módulo de WebAssembly nuevo
const Modulo = WebAssembly.Module
function ModuloContado(bytes) {
  const t = performance.now()
  const m = new Modulo(bytes)
  medida.msBloques += performance.now() - t
  medida.bloques++
  return m
}
ModuloContado.prototype = Modulo.prototype
ModuloContado.exports = Modulo.exports
ModuloContado.imports = Modulo.imports
ModuloContado.customSections = Modulo.customSections

// Llamadas a WebGL (v0.57.1): cada función del contexto cuenta una más. En Safari, cada llamada pasa al
// proceso de la tarjeta gráfica, así que cuántas hay por imagen es lo que más pesa en el dibujo
function contarWebGl() {
  const proto = self.WebGL2RenderingContext?.prototype
  if (!proto) return
  for (const nombre of Object.getOwnPropertyNames(proto)) {
    const d = Object.getOwnPropertyDescriptor(proto, nombre)
    if (!d || typeof d.value !== 'function' || nombre === 'constructor') continue
    const original = d.value
    proto[nombre] = function (...args) {
      medida.gl++
      return original.apply(this, args)
    }
  }
}
contarWebGl()

// Avisos de Play! (registro en ficheros del módulo): las últimas líneas de cada uno
const CARPETA_AVISOS = '/home/web_user/.local/share/Play Data Files/logs'
function avisosPlay() {
  const salida = []
  try {
    for (const nombre of play.FS.readdir(CARPETA_AVISOS)) {
      if (!nombre.endsWith('.log')) continue
      const texto = play.FS.readFile(`${CARPETA_AVISOS}/${nombre}`, { encoding: 'utf8' })
      const filas = texto.split('\n').filter(Boolean)
      salida.push(`[${nombre}] ${filas.length} líneas`, ...filas.slice(-15))
    }
  } catch {
    // sin avisos
  }
  return salida
}

function anotar(texto) {
  if (texto.startsWith('Registered function') || texto.startsWith('Creating import table')) return
  lineas.push(texto)
  if (lineas.length > 300) lineas.splice(0, lineas.length - 300)
}

function fallo(texto) {
  corriendo = false
  self.postMessage({ tipo: 'error', texto, lineas: [...lineas.slice(-40), ...avisosPlay()] })
}

// Un relevo de fotogramas: hace los que tocan por el reloj (como mucho 2 seguidos; si va más atrasado,
// se salta el tiempo y lo cuenta como perdidos) y devuelve el control al navegador, que enseña la imagen
function relevo() {
  if (!corriendo) return
  const ahora = performance.now()
  const intervalo = 1000 / hz
  let toca = Math.floor((ahora - inicio) / intervalo) - hechos
  if (toca > 2) {
    medida.perdidos += toca - 2
    hechos += toca - 2
    toca = 2
  }
  for (let i = 0; i < toca && corriendo; i++) {
    const t0 = performance.now()
    if (play._ps2_fotograma() !== 0) return fallo(play.UTF8ToString(play._ps2_error()))
    const ms = performance.now() - t0
    medida.fotogramas++
    medida.ms += ms
    medida.peor = Math.max(medida.peor, ms)
    hechos++
  }
  const muestras = play._ps2_audio_muestras()
  if (muestras > 0) {
    const sonido = play.HEAP16.slice(play._ps2_audio() >> 1, (play._ps2_audio() >> 1) + muestras)
    play._ps2_audio_vaciar()
    medida.muestras += muestras / 2
    self.postMessage({ tipo: 'sonido', sonido, frecuencia: play._ps2_frecuencia() }, [sonido.buffer])
  }
  if (ahora - medida.desde >= 1000) {
    const s = (ahora - medida.desde) / 1000
    const tam = play._ps2_tamano()
    hz = play._ps2_hz() || 60
    self.postMessage({
      tipo: 'medida',
      hz,
      fotogramasSeg: medida.fotogramas / s,
      imagenesSeg: play._ps2_imagenes() / s,
      // Por fotograma: ms de la GS (dibujo y transferencias) y llamadas a WebGL
      msGs: play._ps2_ms_gs() / Math.max(medida.fotogramas, 1),
      gl: medida.gl / Math.max(medida.fotogramas, 1),
      dibujosSeg: play._ps2_dibujos() / s,
      msFotograma: medida.fotogramas ? medida.ms / medida.fotogramas : 0,
      peor: medida.peor,
      perdidos: medida.perdidos,
      bloques: medida.bloques,
      msBloques: medida.msBloques,
      sonidoSeg: medida.muestras / s,
      ancho: tam >>> 16,
      alto: tam & 0xffff,
    })
    medida = nuevaMedida()
  }
  programar()
}

function programar() {
  if (typeof self.requestAnimationFrame === 'function') self.requestAnimationFrame(relevo)
  else setTimeout(relevo, 4)
}

self.onmessage = async (e) => {
  const d = e.data
  try {
    if (d.tipo === 'iniciar') {
      const t0 = performance.now()
      play = await crearPlay2({ print: anotar, printErr: anotar })
      play.specialHTMLTargets['!lienzo'] = d.lienzo
      play.FS.mkdir('/work')
      play.FS.mkdir('/disco')
      play.FS.mount(play.FS.filesystems.WORKERFS, { files: [d.fichero] }, '/disco')
      if (play._ps2_iniciar(d.lienzo.width, d.lienzo.height) !== 0) return fallo(play.UTF8ToString(play._ps2_error()))
      WebAssembly.Module = ModuloContado
      if (play.ccall('ps2_arrancar', 'number', ['string'], [`/disco/${d.fichero.name}`]) !== 0) return fallo(play.UTF8ToString(play._ps2_error()))
      hz = play._ps2_hz() || 60
      self.postMessage({ tipo: 'listo', ms: Math.round(performance.now() - t0) })
      corriendo = true
      inicio = performance.now()
      hechos = 0
      medida = nuevaMedida()
      programar()
    } else if (d.tipo === 'mando') {
      play?._ps2_mando(d.botones, d.ejes[0], d.ejes[1], d.ejes[2], d.ejes[3])
    } else if (d.tipo === 'pausa') {
      corriendo = false
    } else if (d.tipo === 'seguir') {
      if (!corriendo && play) {
        corriendo = true
        inicio = performance.now()
        hechos = 0
        programar()
      }
    } else if (d.tipo === 'lineas') {
      self.postMessage({ tipo: 'lineas', lineas: [...lineas.slice(-40), ...avisosPlay()] })
    }
  } catch (error) {
    fallo(String(error && error.message ? error.message : error))
  }
}
