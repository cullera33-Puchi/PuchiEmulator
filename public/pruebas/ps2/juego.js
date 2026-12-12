// Prueba de PlayStation 2, fase 1: la página del juego. Elige el disco en Archivos, pasa el lienzo y el
// fichero al hilo de Play! (juego.worker.js), suena lo que manda, lleva el mando (táctil, Bluetooth o
// teclado) y guarda las medidas de cada segundo para copiarlas al chat.

const $ = (id) => document.getElementById(id)
const es = (n, d = 1) => n.toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d })

let hilo = null
let audio = null
let nodo = null
let sonido = { cortes: 0, colaMs: 0 }
let disco = null
let msArranque = 0
let hilos = 1
let filtro = true
let vertices = false
let medirGl = false
let redondeo = true
const medidas = []
// Guardar y cargar estado, para las medidas copiadas
const estados = []
let error = ''
let lineasPlay = []

// --- Mando --------------------------------------------------------------------------------------

// Bits como PS2::CControllerInfo: 4 arriba, 5 abajo, 6 izquierda, 7 derecha, 8 select, 9 start,
// 10 cuadrado, 11 triángulo, 12 círculo, 13 equis, 14 L1, 15 L2, 16 L3, 17 R1, 18 R2, 19 R3
let tactil = 0
const palancas = [
  [128, 128],
  [128, 128],
]
const dedos = new Map()
let enviado = ''

function enviarMando(fisico) {
  const botones = tactil | fisico.botones
  const ejes = fisico.ejes ?? [palancas[0][0], palancas[0][1], palancas[1][0], palancas[1][1]]
  const clave = `${botones}|${ejes.join(',')}`
  if (clave === enviado || !hilo) return
  enviado = clave
  hilo.postMessage({ tipo: 'mando', botones, ejes })
}

function recalcularTactil() {
  let mascara = 0
  for (const d of dedos.values()) if (d.boton !== undefined) mascara |= 1 << d.boton
  tactil = mascara
  for (const b of document.querySelectorAll('[data-boton]')) b.classList.toggle('on', (tactil >> Number(b.dataset.boton)) & 1)
}

function moverPalanca(d, x, y) {
  const r = d.el.getBoundingClientRect()
  const radio = r.width / 2
  let dx = (x - d.cx) / (radio * 0.75)
  let dy = (y - d.cy) / (radio * 0.75)
  const largo = Math.hypot(dx, dy)
  if (largo > 1) {
    dx /= largo
    dy /= largo
  }
  palancas[d.palanca] = [Math.round(128 + dx * 127), Math.round(128 + dy * 127)]
  d.el.querySelector('.pomo').style.transform = `translate(${dx * radio * 0.55}px, ${dy * radio * 0.55}px)`
}

function tocar(e) {
  e.preventDefault()
  for (const t of e.changedTouches) {
    if (e.type === 'touchend' || e.type === 'touchcancel') {
      const d = dedos.get(t.identifier)
      if (d?.palanca !== undefined) {
        palancas[d.palanca] = [128, 128]
        d.el.querySelector('.pomo').style.transform = ''
        // Toque corto sin mover: L3 o R3
        if (performance.now() - d.desde < 180 && !d.movida) {
          tactil |= 1 << d.clic
          setTimeout(() => recalcularTactil(), 90)
        }
      }
      dedos.delete(t.identifier)
      continue
    }
    let d = dedos.get(t.identifier)
    if (!d) {
      const el = document.elementFromPoint(t.clientX, t.clientY)?.closest('[data-palanca],[data-boton]')
      if (el?.dataset.palanca !== undefined) {
        const r = el.getBoundingClientRect()
        d = { el, palanca: Number(el.dataset.palanca), clic: Number(el.dataset.clic), cx: r.left + r.width / 2, cy: r.top + r.height / 2, desde: performance.now(), movida: false }
      } else d = {}
      dedos.set(t.identifier, d)
    }
    if (d.palanca !== undefined) {
      if (Math.hypot(t.clientX - d.cx, t.clientY - d.cy) > 12) d.movida = true
      moverPalanca(d, t.clientX, t.clientY)
    } else {
      const el = document.elementFromPoint(t.clientX, t.clientY)?.closest('[data-boton]')
      d.boton = el ? Number(el.dataset.boton) : undefined
    }
  }
  recalcularTactil()
  enviarMando(leerFisico())
}

// Mando Bluetooth (distribución estándar) y teclado
const TECLAS = { ArrowUp: 4, ArrowDown: 5, ArrowLeft: 6, ArrowRight: 7, Backspace: 8, Enter: 9, KeyA: 10, KeyS: 11, KeyX: 12, KeyZ: 13, KeyQ: 14, Digit1: 15, KeyW: 17, Digit2: 18 }
const ESTANDAR = [13, 12, 10, 11, 14, 17, 15, 18, 8, 9, 16, 19, 4, 5, 6, 7]
let teclado = 0
function leerFisico() {
  let botones = teclado
  let ejes = null
  for (const m of navigator.getGamepads?.() ?? []) {
    if (!m) continue
    m.buttons.forEach((b, i) => {
      if (b.pressed && ESTANDAR[i] !== undefined) botones |= 1 << ESTANDAR[i]
    })
    const eje = (v) => (Math.abs(v) < 0.12 ? 128 : Math.round(128 + Math.max(-1, Math.min(1, v)) * 127))
    if (m.axes.length >= 4 && m.axes.some((v) => Math.abs(v) >= 0.12)) ejes = [eje(m.axes[0]), eje(m.axes[1]), eje(m.axes[2]), eje(m.axes[3])]
  }
  return { botones, ejes }
}
addEventListener('keydown', (e) => {
  if (TECLAS[e.code] === undefined) return
  teclado |= 1 << TECLAS[e.code]
  enviarMando(leerFisico())
})
addEventListener('keyup', (e) => {
  if (TECLAS[e.code] === undefined) return
  teclado &= ~(1 << TECLAS[e.code])
  enviarMando(leerFisico())
})
function sondearMandos() {
  if (hilo) enviarMando(leerFisico())
  requestAnimationFrame(sondearMandos)
}

// --- Juego --------------------------------------------------------------------------------------

async function prepararSonido() {
  try {
    audio = new AudioContext({ latencyHint: 'interactive' })
    await audio.audioWorklet.addModule('sonido.worklet.js')
    nodo = new AudioWorkletNode(audio, 'sonido-ps2', { outputChannelCount: [2] })
    nodo.connect(audio.destination)
    nodo.port.onmessage = (e) => (sonido = e.data)
    await audio.resume()
  } catch {
    audio = null
  }
}

// El fichero que se arranca: el CUE si lo hay (con sus BIN al lado); si no, la imagen del disco
function principalDe(ficheros) {
  const ext = (f) => (f.name.split('.').pop() || '').toLowerCase()
  return ficheros.find((f) => ext(f) === 'cue') ?? ficheros.find((f) => ['chd', 'iso', 'cso', 'isz', 'mds'].includes(ext(f))) ?? ficheros[0]
}

function empezar(ficheros) {
  const fichero = principalDe(ficheros)
  disco = { tam: ficheros.reduce((s, f) => s + f.size, 0), formato: (fichero.name.split('.').pop() || '').toLowerCase() }
  $('inicio').style.display = 'none'
  $('juego').classList.add('activo')
  const lienzo = $('lienzo').transferControlToOffscreen()
  hilo = new Worker('./juego.worker.js', { type: 'module' })
  const t0 = performance.now()
  hilo.onmessage = (e) => {
    const d = e.data
    if (d.tipo === 'listo') {
      msArranque = Math.round(performance.now() - t0)
      hilos = d.hilos
      $('aviso').textContent = ''
    } else if (d.tipo === 'sonido') {
      nodo?.port.postMessage({ sonido: d.sonido, frecuencia: d.frecuencia }, [d.sonido.buffer])
    } else if (d.tipo === 'medida') {
      d.cortes = sonido.cortes
      d.colaMs = sonido.colaMs
      medidas.push(d)
      if (medidas.length > 600) medidas.shift()
      const velocidad = (100 * d.fotogramasSeg) / d.hz
      // Con dos hilos, el procesador y la GS van a la vez: se ven sus ms por separado
      const ms = d.hilos === 2 ? `CPU ${es(d.msFotograma)} ms  GS ${es(d.msGs)} ms` : `${es(d.msFotograma)} ms (GS ${es(d.msGs)})`
      $('medidas').textContent = `${es(velocidad, 0)} %  ${ms}  dibujos ${es(d.dibujosSeg / Math.max(d.fotogramasSeg, 1), 0)}`
    } else if (d.tipo === 'error') {
      error = d.texto
      lineasPlay = d.lineas || []
      $('aviso').textContent = `Play! se ha parado: ${d.texto}`
    } else if (d.tipo === 'lineas') {
      lineasPlay = d.lineas
    } else if (d.tipo === 'estado') {
      // Guardar y cargar estado (v0.58.4)
      const hecho = d.accion === 'guardar' ? 'guardado' : 'cargado'
      const texto = d.error ? d.error : `Estado ${hecho} (${es(d.mb, d.mb < 10 ? 1 : 0)} MB, ${es(d.ms / 1000)} s)`
      estados.push(`${d.accion}: ${texto}`)
      nota(texto)
    }
  }
  hilo.onerror = (e) => {
    error = e.message || 'el hilo de Play! no arranca'
    $('aviso').textContent = error
  }
  filtro = $('filtro').checked
  // Vértices en un búfer grande (v0.58.1): retirado en la v0.58.2, en el iPhone no se veía nada
  vertices = false
  medirGl = $('medir-gl').checked
  redondeo = $('redondeo').checked
  hilo.postMessage({ tipo: 'iniciar', lienzo, ficheros, principal: fichero.name, hilos: $('hilos').checked, filtro, vertices, medirGl, redondeo }, [lienzo])
  requestAnimationFrame(sondearMandos)
}

let temporizadorNota = 0
function nota(texto) {
  const el = $('nota')
  el.textContent = texto
  el.classList.add('visible')
  clearTimeout(temporizadorNota)
  temporizadorNota = setTimeout(() => el.classList.remove('visible'), 3000)
}

function pedirEstado(accion) {
  if (!hilo) return
  nota(accion === 'guardar' ? 'Guardando…' : 'Cargando…')
  hilo.postMessage({ tipo: accion })
}

function salir() {
  hilo?.postMessage({ tipo: 'lineas' })
  setTimeout(() => {
    hilo?.terminate()
    hilo = null
    audio?.close()
    $('juego').classList.remove('activo')
    $('inicio').style.display = ''
    $('elegir').hidden = true
    $('copiar-inicio').hidden = false
    $('error').textContent = error ? `Play! se paró: ${error}` : ''
  }, 300)
}

// --- Medidas para el chat -------------------------------------------------------------------------

function hex(n) {
  return (n >>> 0).toString(16).toUpperCase().padStart(8, '0')
}

function media(lista, clave) {
  return lista.length ? lista.reduce((s, m) => s + m[clave], 0) / lista.length : 0
}

function textoMedidas() {
  const ua = navigator.userAgent
  const lineas = [`Juego de PlayStation 2 (prueba, fase 1), ${new Date().toLocaleString('es-ES')}`, ua]
  if (disco) lineas.push(`Disco: ${disco.formato}, ${es(disco.tam / 1073741824, 2)} GB; arranque ${msArranque} ms; ${hilos === 2 ? 'dos hilos (los ms son del procesador; la GS va a la vez)' : 'un hilo (los ms son del fotograma entero, con la GS)'}; filtro de WebGL: ${filtro ? 'sí' : 'no'}; redondeo como la consola: ${redondeo ? 'sí' : 'no'}${medirGl ? '; midiendo el tiempo de WebGL' : ''}`)
  if (error) lineas.push(`Play! se paró: ${error}`)
  // Sin los primeros 5 s (arranque y traducción del código); en ratos cortos, sin el primero
  const utiles = medidas.length > 6 ? medidas.slice(5) : medidas.length > 1 ? medidas.slice(1) : medidas
  if (utiles.length) {
    const hz = utiles[utiles.length - 1].hz
    lineas.push(
      `Media de ${utiles.length} s: velocidad ${es((100 * media(utiles, 'fotogramasSeg')) / hz, 0)} % (${es(media(utiles, 'fotogramasSeg'))} de ${hz} fotogramas por segundo), ${es(media(utiles, 'msFotograma'))} ms por fotograma, de ellos ${es(media(utiles, 'msGs'))} de la GS, ${es(media(utiles, 'gl'), 0)} llamadas a WebGL por imagen (${es(media(utiles, 'glEvitadas'), 0)} evitadas${medirGl ? `, ${es(media(utiles, 'msGl'))} ms dentro de WebGL` : ''}), ${es(media(utiles, 'bloques'), 0)} bloques nuevos por segundo`,
      `Procesador de la consola (EE) ocupado ${es(media(utiles, 'eeOcupado'), 0)} % e IOP ${es(media(utiles, 'iopOcupado'), 0)} %; la VU1 (geometría) ${es(media(utiles, 'msVu1'))} ms por fotograma${hilos === 2 ? `; el EE pasa ${es(media(utiles, 'msEspera'))} ms por fotograma dando trabajo a la GS o esperándola` : ''}; código reescrito: ${medidas.reduce((n, m) => n + (m.codigo || 0), 0)} páginas invalidadas`,
    )
    const lentos = utiles.filter((m) => m.fotogramasSeg < m.hz * 0.95).length
    lineas.push(`Segundos por debajo del 95 %: ${lentos} de ${utiles.length}; cortes de sonido: ${utiles[utiles.length - 1].cortes}`)
  }
  lineas.push('', 's | velocidad | ms (peor) | ms GS | dibujos por imagen | WebGL por imagen | bloques (ms) | perdidos | sonido | cola ms | tamaño | EE % | IOP % | VU1 ms | espera ms | código | PC del EE | PC del IOP | llamadas al sistema por segundo | interrupciones por segundo | disco KB/s')
  medidas.forEach((m, i) => {
    lineas.push(
      `${i + 1} | ${es((100 * m.fotogramasSeg) / m.hz, 0)} % | ${es(m.msFotograma)} (${es(m.peor, 0)}) | ${es(m.msGs)} | ${es(m.dibujosSeg / Math.max(m.fotogramasSeg, 1), 0)} | ${es(m.gl, 0)} | ${m.bloques} (${es(m.msBloques, 0)}) | ${m.perdidos} | ${es(m.sonidoSeg, 0)} | ${es(m.colaMs, 0)} | ${m.ancho}x${m.alto} | ${es(m.eeOcupado, 0)} | ${es(m.iopOcupado, 0)} | ${es(m.msVu1)} | ${es(m.msEspera)} | ${m.codigo} | ${hex(m.pcEe)} | ${hex(m.pcIop)} | ${m.llamadas || ''} | ${m.interrupciones || ''} | ${es(m.discoKb ?? 0, 0)}`,
    )
  })
  if (estados.length) lineas.push('', 'Estados', ...estados)
  if (lineasPlay.length) lineas.push('', 'Últimas líneas y avisos de Play!', ...lineasPlay.slice(-120))
  return lineas.join('\n')
}

async function copiar() {
  const texto = textoMedidas()
  try {
    await navigator.clipboard.writeText(texto)
    $('copiado').textContent = 'Copiado. Pégalo en el chat.'
  } catch {
    try {
      await navigator.share({ text: texto })
    } catch {
      $('copiado').textContent = 'No se ha podido copiar.'
    }
  }
}

// --- Arranque -----------------------------------------------------------------------------------

// Página aislada (COOP y COEP) con el service worker de esta carpeta, como la prueba: sin aislamiento no
// hay memoria compartida y solo se puede usar un hilo. La primera vez se recarga sola una vez
async function aislar() {
  if (self.crossOriginIsolated || !('serviceWorker' in navigator)) return
  try {
    const registro = await navigator.serviceWorker.register('./sw.js', { scope: './' })
    if (!registro.active) {
      const sw = registro.installing || registro.waiting
      await new Promise((r) => {
        sw?.addEventListener('statechange', () => sw.state === 'activated' && r())
        setTimeout(r, 5000)
      })
    }
    if (!sessionStorage.getItem('ps2-juego-recargada')) {
      sessionStorage.setItem('ps2-juego-recargada', '1')
      location.reload()
    }
  } catch {
    // sin service worker: un hilo
  }
}
void aislar()
if (!self.crossOriginIsolated || typeof SharedArrayBuffer !== 'function') {
  $('hilos').checked = false
  $('hilos').disabled = true
}
$('elegir').addEventListener('click', () => {
  void prepararSonido()
  $('fichero').click()
})
$('fichero').addEventListener('change', () => {
  const f = [...($('fichero').files ?? [])]
  if (f.length) empezar(f)
})
$('salir').addEventListener('click', salir)
$('guardar').addEventListener('click', () => pedirEstado('guardar'))
$('cargar').addEventListener('click', () => pedirEstado('cargar'))
$('copiar').addEventListener('click', () => {
  hilo?.postMessage({ tipo: 'lineas' })
  setTimeout(() => void copiar(), 200)
})
$('copiar-inicio').addEventListener('click', () => void copiar())
const mando = $('mando')
for (const tipo of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) mando.addEventListener(tipo, tocar, { passive: false })
document.addEventListener('visibilitychange', () => hilo?.postMessage({ tipo: document.hidden ? 'pausa' : 'seguir' }))
