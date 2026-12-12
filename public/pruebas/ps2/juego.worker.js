// Prueba de PlayStation 2: Play! completo. La GS dibuja con WebGL 2 en el OffscreenCanvas de la página;
// el disco elegido en Archivos se monta con WORKERFS y se lee a trozos, sin copiarlo; el sonido va a la
// página; el mando llega de la página. Dos formas (v0.58.0):
// - un hilo (play2.js): este hilo hace cada fotograma de la consola, GS incluida, con su reloj;
// - dos hilos (play2h.js): el procesador de la consola va en un hilo de Emscripten con su reloj y este
//   hilo atiende la GS (ps2_bombear) y cede en cuanto hay una imagen nueva, para que se vea.

import { filtrarWebGl } from './filtro-webgl.js'

let play = null
let dosHilos = false
let saltadasWebGl = () => 0
let saltadasAntes = 0
let sonidoPtr = 0
const MAX_SONIDO = 96000
let corriendo = false
let hz = 60
let inicio = 0
let hechos = 0
const lineas = []

// Medidas de cada segundo
let medida = nuevaMedida()
let codigoAntes = 0
let esperaAntes = 0
let vu1Antes = 0
// Llamadas al sistema e interrupciones (v0.58.4), para ver en qué se le va el tiempo al procesador
let contadoresPtr = 0
const N_LLAMADAS = 0x81
const LLAMADAS = {
  0x02: 'GsSetCrt', 0x10: 'AddIntcHandler', 0x12: 'AddDmacHandler', 0x14: 'EnableIntc', 0x15: 'DisableIntc',
  0x16: 'EnableDmac', 0x17: 'DisableDmac', 0x1a: 'iEnableIntc', 0x1b: 'iDisableIntc', 0x1c: 'iEnableDmac',
  0x1d: 'iDisableDmac', 0x20: 'CreateThread', 0x22: 'StartThread', 0x29: 'ChangeThreadPriority',
  0x2b: 'RotateThreadReadyQueue', 0x2f: 'GetThreadId', 0x30: 'ReferThreadStatus', 0x32: 'SleepThread',
  0x33: 'WakeupThread', 0x34: 'iWakeupThread', 0x37: 'SuspendThread', 0x39: 'ResumeThread', 0x40: 'CreateSema',
  0x42: 'SignalSema', 0x43: 'iSignalSema', 0x44: 'WaitSema', 0x45: 'PollSema', 0x46: 'iPollSema',
  0x47: 'ReferSemaStatus', 0x64: 'FlushCache', 0x68: 'iFlushCache', 0x70: 'GsGetIMR', 0x71: 'GsPutIMR',
  0x76: 'SifDmaStat', 0x77: 'SifSetDma', 0x78: 'SifSetDChain', 0x79: 'SifSetReg', 0x7a: 'SifGetReg', 0x80: 'propias de Play!',
}
const INTERRUPCIONES = ['GS', 'SBUS', 'inicio de vblank', 'fin de vblank', 'VIF0', 'VIF1', 'VU0', 'VU1', 'IPU', 'reloj 0', 'reloj 1', 'reloj 2', 'reloj 3', 'SFIFO', 'VU0 WD', '15']

// Los tres más frecuentes, por segundo
function masFrecuentes(valores, nombre, s) {
  return valores
    .map((n, i) => [i, n])
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([i, n]) => `${nombre(i)} ${Math.round(n / s)}`)
    .join(', ')
}
function nuevaMedida() {
  return { desde: performance.now(), fotogramas: 0, ms: 0, peor: 0, perdidos: 0, bloques: 0, msBloques: 0, muestras: 0, msGs: 0, gl: 0, msGl: 0 }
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
// Llamadas por función desde el arranque, para ver cuáles pesan (van con las medidas copiadas)
const porFuncion = new Map()
const tiempoPorFuncion = new Map()
let medirTiempoGl = false
let fotogramasTotales = 0
function llamadasPorFuncion() {
  const lista = [...porFuncion.entries()].sort((a, b) => b[1] - a[1]).slice(0, 16)
  const n = Math.max(fotogramasTotales, 1)
  const salida = ['Llamadas a WebGL por imagen, por función:', ...lista.map(([f, c]) => `${f}: ${(c / n).toFixed(1)}`)]
  if (medirTiempoGl) {
    const tiempos = [...tiempoPorFuncion.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12)
    salida.push('Tiempo en WebGL por imagen (ms), por función:', ...tiempos.map(([f, t]) => `${f}: ${(t / n).toFixed(2)}`))
  }
  return salida
}

function contarWebGl() {
  const proto = self.WebGL2RenderingContext?.prototype
  if (!proto) return
  for (const nombre of Object.getOwnPropertyNames(proto)) {
    const d = Object.getOwnPropertyDescriptor(proto, nombre)
    if (!d || typeof d.value !== 'function' || nombre === 'constructor') continue
    const original = d.value
    proto[nombre] = function (...args) {
      medida.gl++
      porFuncion.set(nombre, (porFuncion.get(nombre) || 0) + 1)
      if (!medirTiempoGl) return original.apply(this, args)
      // Tiempo de cada llamada (v0.58.1, opcional): con el reloj del navegador, poco preciso por llamada,
      // pero la suma de miles de llamadas sale bien
      const t0 = performance.now()
      const r = original.apply(this, args)
      const ms = performance.now() - t0
      medida.msGl += ms
      tiempoPorFuncion.set(nombre, (tiempoPorFuncion.get(nombre) || 0) + ms)
      return r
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
  recogerSonido()
  enviarMedida(ahora)
  programar()
}

function recogerSonido() {
  const n = play._ps2_audio_copiar(sonidoPtr, MAX_SONIDO)
  if (n > 0) {
    const sonido = play.HEAP16.slice(sonidoPtr >> 1, (sonidoPtr >> 1) + n)
    medida.muestras += n / 2
    self.postMessage({ tipo: 'sonido', sonido, frecuencia: play._ps2_frecuencia() }, [sonido.buffer])
  }
}

function enviarMedida(ahora) {
  if (ahora - medida.desde < 1000) return
  const s = (ahora - medida.desde) / 1000
  const tam = play._ps2_tamano()
  hz = play._ps2_hz() || 60
  if (dosHilos) {
    // El hilo del procesador lleva sus cuentas: fotogramas, ms, el peor y los perdidos
    medida.fotogramas = play._ps2_fotogramas()
    medida.ms = play._ps2_ms_procesador()
    medida.peor = play._ps2_peor_procesador()
    medida.perdidos = play._ps2_perdidos()
  }
  fotogramasTotales += medida.fotogramas
  const evitadas = saltadasWebGl()
  // Diagnóstico (v0.58.3): ocupación del EE y del IOP, código reescrito y dónde está cada procesador
  const ee = play._ps2_ciclos(0) >>> 0
  const eeLibre = play._ps2_ciclos(1) >>> 0
  const iop = play._ps2_ciclos(2) >>> 0
  const iopLibre = play._ps2_ciclos(3) >>> 0
  const codigo = play._ps2_codigo() >>> 0
  const espera = dosHilos ? play._ps2_ms_espera() : 0
  const vu1 = play._ps2_ms_vu1()
  play._ps2_contadores(contadoresPtr)
  const cuentas = new Uint32Array(play.HEAPU8.buffer, contadoresPtr, N_LLAMADAS + 16).slice()
  const llamadas = masFrecuentes(Array.from(cuentas.subarray(0, N_LLAMADAS)), (i) => LLAMADAS[i] || `0x${i.toString(16).toUpperCase()}`, s)
  const interrupciones = masFrecuentes(Array.from(cuentas.subarray(N_LLAMADAS)), (i) => INTERRUPCIONES[i], s)
  self.postMessage({
    tipo: 'medida',
    hz,
    hilos: dosHilos ? 2 : 1,
    fotogramasSeg: medida.fotogramas / s,
    imagenesSeg: play._ps2_imagenes() / s,
    // Por fotograma: ms de la GS (dibujo y transferencias) y llamadas a WebGL
    msGs: play._ps2_ms_gs() / Math.max(medida.fotogramas, 1),
    gl: medida.gl / Math.max(medida.fotogramas, 1),
    glEvitadas: (saltadasWebGl() - saltadasAntes) / Math.max(medida.fotogramas, 1),
    msGl: medida.msGl / Math.max(medida.fotogramas, 1),
    dibujosSeg: play._ps2_dibujos() / s,
    // Con un hilo, el fotograma entero; con dos, solo el procesador (la GS va a la vez)
    msFotograma: medida.fotogramas ? medida.ms / medida.fotogramas : 0,
    peor: medida.peor,
    perdidos: medida.perdidos,
    bloques: medida.bloques,
    msBloques: medida.msBloques,
    sonidoSeg: medida.muestras / s,
    eeOcupado: ee ? (100 * Math.max(ee - eeLibre, 0)) / ee : 0,
    iopOcupado: iop ? (100 * Math.max(iop - iopLibre, 0)) / iop : 0,
    codigo: codigo - codigoAntes,
    msEspera: dosHilos ? (espera - esperaAntes) / Math.max(medida.fotogramas, 1) : 0,
    msVu1: (vu1 - vu1Antes) / Math.max(medida.fotogramas, 1),
    llamadas,
    interrupciones,
    discoKb: play._ps2_disco_kb() / s,
    pcEe: play._ps2_pc(0) >>> 0,
    pcIop: play._ps2_pc(1) >>> 0,
    ancho: tam >>> 16,
    alto: tam & 0xffff,
  })
  saltadasAntes = evitadas
  codigoAntes = codigo
  esperaAntes = espera
  vu1Antes = vu1
  medida = nuevaMedida()
}

// Dos hilos: atiende la GS hasta que hay una imagen nueva (o 8 ms) y cede con un mensaje (sin la espera
// mínima de setTimeout), para que el navegador enseñe la imagen y lleguen los mensajes de la página
const canal = new MessageChannel()
canal.port1.onmessage = bombear
function bombear() {
  if (!corriendo) return
  const r = play._ps2_bombear(8)
  if (r < 0) return fallo(play.UTF8ToString(play._ps2_error()))
  recogerSonido()
  enviarMedida(performance.now())
  canal.port2.postMessage(0)
}

// --- Estados (v0.58.4) -------------------------------------------------------------------------------
// Uno por disco, en el almacenamiento privado del navegador (OPFS), con el nombre del disco y su tamaño.
// Play! escribe y lee el fichero en su sistema de ficheros (/estado.p2s); aquí se copia a OPFS y de OPFS
const RUTA_ESTADO = '/estado.p2s'
let claveEstado = ''
let estadoOcupado = false

function claveDe(principal, ficheros) {
  const f = ficheros.find((x) => x.name === principal)
  return `${principal.replace(/[^A-Za-z0-9._-]/g, '_')}-${f ? f.size : 0}.p2s`
}

async function ficheroEstado(crear) {
  const raiz = await navigator.storage.getDirectory()
  const carpeta = await raiz.getDirectoryHandle('ps2-estados', { create: true })
  return carpeta.getFileHandle(claveEstado, { create: crear })
}

// Espera a que el núcleo acabe (con dos hilos lo hace el hilo del procesador entre fotogramas)
async function esperarEstado() {
  const limite = performance.now() + 60000
  for (;;) {
    const r = play._ps2_estado_resultado()
    if (r >= 0) return r
    if (performance.now() > limite) return 3
    await new Promise((listo) => setTimeout(listo, 20))
  }
}

async function estado(accion) {
  if (!play || estadoOcupado) return
  estadoOcupado = true
  const t0 = performance.now()
  try {
    if (accion === 'guardar') {
      if (play.ccall('ps2_estado_pedir', 'number', ['number', 'string'], [1, RUTA_ESTADO]) !== 0) throw new Error('Play! está ocupado')
      const r = await esperarEstado()
      if (r !== 0) throw new Error(`Play! no ha podido guardarlo (${r}) ${play.UTF8ToString(play._ps2_error())}`)
      const datos = play.FS.readFile(RUTA_ESTADO)
      play.FS.unlink(RUTA_ESTADO)
      const acceso = await (await ficheroEstado(true)).createSyncAccessHandle()
      try {
        acceso.truncate(0)
        acceso.write(datos, { at: 0 })
        acceso.flush()
      } finally {
        acceso.close()
      }
      self.postMessage({ tipo: 'estado', accion, mb: datos.length / 1048576, ms: Math.round(performance.now() - t0) })
    } else {
      let fichero
      try {
        fichero = await (await ficheroEstado(false)).getFile()
      } catch {
        throw new Error('No hay ningún estado guardado de este juego')
      }
      const datos = new Uint8Array(await fichero.arrayBuffer())
      play.FS.writeFile(RUTA_ESTADO, datos)
      if (play.ccall('ps2_estado_pedir', 'number', ['number', 'string'], [2, RUTA_ESTADO]) !== 0) throw new Error('Play! está ocupado')
      const r = await esperarEstado()
      play.FS.unlink(RUTA_ESTADO)
      if (r !== 0) throw new Error(`Play! no ha podido cargarlo (${r}) ${play.UTF8ToString(play._ps2_error())}`)
      // Lo que ha tardado no se recupera después
      inicio = performance.now()
      hechos = 0
      self.postMessage({ tipo: 'estado', accion, mb: datos.length / 1048576, ms: Math.round(performance.now() - t0) })
    }
  } catch (error) {
    self.postMessage({ tipo: 'estado', accion, error: String(error && error.message ? error.message : error) })
  } finally {
    estadoOcupado = false
  }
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
      dosHilos = d.hilos === true && self.crossOriginIsolated === true
      // Filtro de llamadas a WebGL repetidas (v0.58.0), encima del contador: se cuentan las que pasan
      if (d.filtro !== false && self.WebGL2RenderingContext) saltadasWebGl = filtrarWebGl(self.WebGL2RenderingContext.prototype)
      const { default: crear } = await import(dosHilos ? './play2h.js' : './play2.js')
      play = await crear({ print: anotar, printErr: anotar })
      sonidoPtr = play._malloc(MAX_SONIDO * 2)
      contadoresPtr = play._malloc((N_LLAMADAS + 16) * 4)
      claveEstado = claveDe(d.principal, d.ficheros)
      play.specialHTMLTargets['!lienzo'] = d.lienzo
      play.FS.mkdir('/work')
      // Los ficheros elegidos (v0.58.1): el lector del núcleo los lee directamente, en el hilo que los usa
      const discos = {}
      for (const f of d.ficheros) discos[f.name] = f
      play.puchiDiscos(discos)
      medirTiempoGl = d.medirGl === true
      play._ps2_ajuste(1, d.vertices ? 1 : 0)
      play._ps2_ajuste(2, d.redondeo === false ? 0 : 1)
      if (play._ps2_iniciar(d.lienzo.width, d.lienzo.height) !== 0) return fallo(play.UTF8ToString(play._ps2_error()))
      WebAssembly.Module = ModuloContado
      if (play.ccall('ps2_arrancar', 'number', ['string'], [`/puchi/${d.principal}`]) !== 0) return fallo(play.UTF8ToString(play._ps2_error()))
      hz = play._ps2_hz() || 60
      self.postMessage({ tipo: 'listo', ms: Math.round(performance.now() - t0), hilos: dosHilos ? 2 : 1 })
      corriendo = true
      inicio = performance.now()
      hechos = 0
      medida = nuevaMedida()
      if (dosHilos) bombear()
      else programar()
    } else if (d.tipo === 'mando') {
      play?._ps2_mando(d.botones, d.ejes[0], d.ejes[1], d.ejes[2], d.ejes[3])
    } else if (d.tipo === 'pausa') {
      if (dosHilos) play?._ps2_pausa(1)
      else corriendo = false
    } else if (d.tipo === 'seguir') {
      if (dosHilos) play?._ps2_pausa(0)
      else if (!corriendo && play) {
        corriendo = true
        inicio = performance.now()
        hechos = 0
        programar()
      }
    } else if (d.tipo === 'guardar' || d.tipo === 'cargar') {
      estado(d.tipo)
    } else if (d.tipo === 'lineas') {
      self.postMessage({ tipo: 'lineas', lineas: [...lineas.slice(-40), ...avisosPlay(), ...llamadasPorFuncion()] })
    }
  } catch (error) {
    fallo(String(error && error.message ? error.message : error))
  }
}
