// Prueba de PlayStation 2 (sin integrar en la app): mide en el iPhone los dos caminos.
// A: Play! traduciendo el código del EE en un hilo aparte, con programas de prueba propios.
// B: lo que pide un juego portado con ps2-web-recomp (aislamiento, hilos, JSPI, WebAssembly
//    moderno y WebGPU), más dos pruebas largas opcionales (un módulo grande y espacio en disco).
// ?rapida acorta las medidas (pruebas de navegador).

const rapida = new URLSearchParams(location.search).has('rapida')
const resultados = { aparato: [], a: [], b: [], largas: [] }

// --- Pintar filas ---------------------------------------------------------------------------

function fila(lista, id, nombre) {
  let el = document.getElementById(id)
  if (!el) {
    el = document.createElement('div')
    el.className = 'fila'
    el.id = id
    el.innerHTML = '<span class="nombre"><span class="titulo"></span><span class="detalle"></span></span><span class="valor"></span>'
    document.getElementById(lista).append(el)
  }
  const titulo = el.querySelector('.titulo')
  if (titulo.tagName !== 'BUTTON') titulo.textContent = nombre
  return el
}

// estado: 'bien', 'mal', 'aviso' o '' (neutro)
function poner(grupo, id, nombre, valor, detalle = '', estado = '') {
  const lista = { aparato: 'aparato', a: 'camino-a', b: 'camino-b', largas: 'largas' }[grupo]
  const el = fila(lista, id, nombre)
  const v = el.querySelector('.valor')
  v.textContent = valor
  v.className = `valor ${estado}`
  el.querySelector('.detalle').textContent = detalle
  el.dataset.estado = estado
  const r = resultados[grupo]
  const i = r.findIndex((x) => x.id === id)
  const dato = { id, nombre, valor, detalle }
  if (i >= 0) r[i] = dato
  else r.push(dato)
}

const siNo = (ok) => (ok ? 'Sí' : 'No')
const es = (n, dec = 1) => n.toLocaleString('es-ES', { minimumFractionDigits: dec, maximumFractionDigits: dec })
const mb = (bytes) => `${es(bytes / 1048576, 0)} MB`
const gb = (bytes) => `${es(bytes / 1073741824, 1)} GB`
const error = (e) => String(e && e.message ? e.message : e)

// --- Service worker propio: cabeceras COOP y COEP -------------------------------------------

function esPropio() {
  const c = navigator.serviceWorker && navigator.serviceWorker.controller
  return !!c && c.scriptURL.endsWith('/pruebas/ps2/sw.js')
}

function esperarActivo(registro) {
  if (registro.active) return Promise.resolve()
  const sw = registro.installing || registro.waiting
  return new Promise((resolver) => {
    if (!sw) return resolver()
    sw.addEventListener('statechange', () => {
      if (sw.state === 'activated') resolver()
    })
    setTimeout(resolver, 5000)
  })
}

// Devuelve false si la página se va a recargar
async function prepararAislamiento() {
  if (!('serviceWorker' in navigator)) return { recarga: false, estado: 'sin service worker' }
  if (esPropio()) return { recarga: false, estado: 'activo' }
  try {
    const registro = await navigator.serviceWorker.register('./sw.js', { scope: './' })
    await esperarActivo(registro)
    let recargas = 0
    try {
      recargas = Number(sessionStorage.getItem('ps2-recargas') || 0)
      sessionStorage.setItem('ps2-recargas', String(recargas + 1))
    } catch {
      recargas = 9
    }
    if (recargas < 1) {
      location.reload()
      return { recarga: true, estado: 'recargando' }
    }
    return { recarga: false, estado: 'registrado, pero no controla la página' }
  } catch (e) {
    return { recarga: false, estado: `no se registra: ${error(e)}` }
  }
}

// --- Este aparato -----------------------------------------------------------------------------

function aparato(estadoSw) {
  const ua = navigator.userAgent
  const ios = /OS (\d+)_(\d+)/.exec(ua)
  const safari = /Version\/([\d.]+)/.exec(ua)
  poner('aparato', 'sistema', 'Sistema', ios ? `iOS ${ios[1]}.${ios[2]}` : navigator.platform || 'otro', ua)
  poner('aparato', 'safari', 'Navegador', safari ? `Safari ${safari[1]}` : /Chrome\/(\d+)/.test(ua) ? `Chrome ${/Chrome\/(\d+)/.exec(ua)[1]}` : 'otro')
  const instalada = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true
  poner('aparato', 'modo', 'Abierta como', instalada ? 'App de la pantalla de inicio' : 'Pestaña del navegador')
  poner('aparato', 'nucleos', 'Núcleos del procesador', String(navigator.hardwareConcurrency || '?'))
  poner('aparato', 'sw', 'Service worker de la prueba', estadoSw)
}

// --- Camino B ---------------------------------------------------------------------------------

// Las mismas comprobaciones que hace ps2-web-recomp antes de arrancar (web/shell.html)
function aceptaWasm(cuerpo) {
  const cabecera = [0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 3, 2, 1, 0, 10]
  try {
    return WebAssembly.validate(new Uint8Array(cabecera.concat([cuerpo.length + 2, 1, cuerpo.length], cuerpo)))
  } catch {
    return false
  }
}

// JSPI de verdad: una función de WebAssembly que espera a una promesa de JavaScript
async function probarJspi() {
  if (typeof WebAssembly.Suspending !== 'function' || typeof WebAssembly.promising !== 'function') return { ok: false, detalle: 'WebAssembly.Suspending no existe' }
  const bytes = new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 0x60, 0, 1, 0x7f, 2, 7, 1, 1, 0x6d, 1, 0x66, 0, 0, 3, 2, 1, 0, 7, 5, 1, 1, 0x67, 0, 1, 10, 6, 1, 4, 0, 0x10, 0,
    0x0b,
  ])
  const modulo = await WebAssembly.compile(bytes)
  const esperar = new WebAssembly.Suspending(async () => {
    await new Promise((r) => setTimeout(r, 20))
    return 42
  })
  const instancia = await WebAssembly.instantiate(modulo, { m: { f: esperar } })
  const valor = await WebAssembly.promising(instancia.exports.g)()
  return { ok: valor === 42, detalle: valor === 42 ? 'suspende y sigue' : `devolvió ${valor}` }
}

async function probarHilos() {
  if (typeof SharedArrayBuffer !== 'function') return { ok: false, detalle: 'SharedArrayBuffer no existe' }
  let memoria = false
  try {
    memoria = new WebAssembly.Memory({ initial: 1, maximum: 2, shared: true }).buffer instanceof SharedArrayBuffer
  } catch {
    memoria = false
  }
  const compartida = new SharedArrayBuffer(16)
  const datos = new Int32Array(compartida)
  const hilo = new Worker('./hilo.worker.js')
  try {
    await new Promise((resolver, rechazar) => {
      hilo.onmessage = resolver
      hilo.onerror = () => rechazar(new Error('el hilo no arranca'))
      hilo.postMessage(compartida)
      setTimeout(() => rechazar(new Error('el hilo no contesta')), 5000)
    })
  } finally {
    hilo.terminate()
  }
  const ok = Atomics.load(datos, 0) === 1 && memoria
  return { ok, detalle: `memoria compartida con un hilo: ${siNo(Atomics.load(datos, 0) === 1)}; memoria de WebAssembly compartida: ${siNo(memoria)}` }
}

const WGSL = `
@group(0) @binding(0) var<storage, read_write> datos: array<u32>;
@group(0) @binding(1) var<storage, read_write> cuenta: atomic<u32>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) {
  datos[id.x] = id.x * 2u;
  atomicAdd(&cuenta, 1u);
}`

async function probarWebGpu() {
  if (!navigator.gpu) {
    poner('b', 'webgpu', 'WebGPU', 'No', 'navigator.gpu no existe', 'mal')
    return false
  }
  const adaptador = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })
  if (!adaptador) {
    poner('b', 'webgpu', 'WebGPU', 'No', 'sin adaptador', 'mal')
    return false
  }
  const info = adaptador.info || {}
  const l = adaptador.limits
  poner('b', 'webgpu', 'WebGPU', 'Sí', [info.vendor, info.architecture, info.description].filter(Boolean).join(', ') || 'adaptador sin nombre', 'bien')
  poner(
    'b',
    'limites',
    'Límites de WebGPU',
    mb(l.maxStorageBufferBindingSize),
    `búfer de almacenamiento ${mb(l.maxStorageBufferBindingSize)}, búfer ${mb(l.maxBufferSize)}, grupo de cálculo ${l.maxComputeInvocationsPerWorkgroup}, memoria de grupo ${es(l.maxComputeWorkgroupStorageSize / 1024, 0)} KB, marcas de tiempo: ${siNo(adaptador.features.has('timestamp-query'))}`,
  )
  try {
    const t0 = performance.now()
    const disp = await adaptador.requestDevice({
      requiredLimits: { maxStorageBufferBindingSize: l.maxStorageBufferBindingSize, maxBufferSize: l.maxBufferSize },
    })
    const tubo = disp.createComputePipeline({ layout: 'auto', compute: { module: disp.createShaderModule({ code: WGSL }), entryPoint: 'main' } })
    const datos = disp.createBuffer({ size: 1024, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC })
    const cuenta = disp.createBuffer({ size: 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC })
    const lectura = disp.createBuffer({ size: 1028, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST })
    const grupo = disp.createBindGroup({
      layout: tubo.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: datos } },
        { binding: 1, resource: { buffer: cuenta } },
      ],
    })
    const ordenes = disp.createCommandEncoder()
    const pase = ordenes.beginComputePass()
    pase.setPipeline(tubo)
    pase.setBindGroup(0, grupo)
    pase.dispatchWorkgroups(4)
    pase.end()
    ordenes.copyBufferToBuffer(datos, 0, lectura, 0, 1024)
    ordenes.copyBufferToBuffer(cuenta, 0, lectura, 1024, 4)
    disp.queue.submit([ordenes.finish()])
    await lectura.mapAsync(GPUMapMode.READ)
    const v = new Uint32Array(lectura.getMappedRange().slice(0))
    lectura.unmap()
    const ok = v[255] === 510 && v[256] === 256
    poner('b', 'calculo', 'WebGPU con sombreadores de cálculo', siNo(ok), ok ? `bien, en ${es(performance.now() - t0, 0)} ms` : `valores ${v[255]} y ${v[256]}`, ok ? 'bien' : 'mal')
    disp.destroy()
    return ok
  } catch (e) {
    poner('b', 'calculo', 'WebGPU con sombreadores de cálculo', 'No', error(e), 'mal')
    return false
  }
}

async function caminoB() {
  const aislada = window.crossOriginIsolated === true
  poner('b', 'aislamiento', 'Página aislada (COOP y COEP)', siNo(aislada), aislada ? 'con las cabeceras del service worker' : 'GitHub Pages no manda las cabeceras y el service worker no lo ha conseguido', aislada ? 'bien' : 'mal')

  let hilos = false
  try {
    const r = await probarHilos()
    hilos = r.ok
    poner('b', 'hilos', 'Hilos con memoria compartida', siNo(r.ok), r.detalle, r.ok ? 'bien' : 'mal')
  } catch (e) {
    poner('b', 'hilos', 'Hilos con memoria compartida', 'No', error(e), 'mal')
  }

  let jspi = false
  try {
    const r = await probarJspi()
    jspi = r.ok
    poner('b', 'jspi', 'JSPI (WebAssembly que espera a JavaScript)', siNo(r.ok), r.detalle, r.ok ? 'bien' : 'mal')
  } catch (e) {
    poner('b', 'jspi', 'JSPI (WebAssembly que espera a JavaScript)', 'No', error(e), 'mal')
  }

  const excepciones = aceptaWasm([0, 0x1f, 0x40, 0, 0x0b, 0x0b])
  poner('b', 'excepciones', 'Excepciones de WebAssembly (try_table)', siNo(excepciones), '', excepciones ? 'bien' : 'mal')
  const cola = aceptaWasm([0, 0x12, 0, 0x0b])
  poner('b', 'cola', 'Llamadas de cola', siNo(cola), '', cola ? 'bien' : 'mal')
  const simd = aceptaWasm([0, 0xfd, 0x0c].concat(new Array(16).fill(0), [0x1a, 0x0b]))
  poner('b', 'simd', 'SIMD de WebAssembly', siNo(simd), '', simd ? 'bien' : 'mal')

  let gpu = false
  try {
    gpu = await probarWebGpu()
  } catch (e) {
    poner('b', 'webgpu', 'WebGPU', 'No', error(e), 'mal')
  }

  const faltan = []
  if (!aislada) faltan.push('aislamiento')
  if (!hilos) faltan.push('hilos')
  if (!jspi) faltan.push('JSPI')
  if (!excepciones) faltan.push('excepciones')
  if (!cola) faltan.push('llamadas de cola')
  if (!simd) faltan.push('SIMD')
  poner(
    'b',
    'veredicto-b',
    'Resultado',
    faltan.length ? 'No arrancaría' : 'Arrancaría',
    faltan.length ? `falta: ${faltan.join(', ')}${gpu ? '' : '; además, sin WebGPU dibujaría por software (muy lento)'}` : gpu ? 'tiene todo lo que pide al arrancar, WebGPU incluido' : 'arrancaría, pero sin WebGPU dibujaría por software (muy lento)',
    faltan.length ? 'mal' : gpu ? 'bien' : 'aviso',
  )
}

// --- Camino A ---------------------------------------------------------------------------------

const PROGRAMAS = [
  { elf: '/ee_self.elf', id: 'a-bucle', nombre: 'Bucle corto' },
  { elf: '/ee_mix.elf', id: 'a-mezcla', nombre: 'Mezcla de instrucciones' },
  { elf: '/ee_nocall.elf', id: 'a-sin-llamadas', nombre: 'Sin llamadas a funciones' },
  { elf: '/ee_blocks500.elf', id: 'a-500', nombre: 'Código en 500 bloques' },
  { elf: '/ee_blocks3000.elf', id: 'a-3000', nombre: 'Código en 3.000 bloques' },
]

function medirPrograma(programa) {
  return new Promise((resolver) => {
    const hilo = new Worker('./medir.worker.js', { type: 'module' })
    const fin = (r) => {
      hilo.terminate()
      resolver(r)
    }
    const limite = setTimeout(() => fin({ error: 'no termina en 90 s' }), 90_000)
    hilo.onmessage = (e) => {
      if (e.data.tipo === 'avance') poner('a', programa.id, programa.nombre, 'Midiendo…')
      else {
        clearTimeout(limite)
        fin(e.data.tipo === 'fin' ? e.data.resultado : { error: e.data.texto })
      }
    }
    hilo.onerror = (e) => {
      clearTimeout(limite)
      fin({ error: e.message || 'el hilo no arranca' })
    }
    const muchos = programa.elf.includes('3000')
    hilo.postMessage({ elf: programa.elf, calentar: rapida ? 200 : muchos ? 3000 : 1500, medir: rapida ? 400 : muchos ? 5000 : 4000 })
  })
}

async function caminoA() {
  const boton = document.getElementById('medir-a')
  boton.disabled = true
  boton.textContent = 'Midiendo…'
  const medidos = {}
  for (const p of PROGRAMAS) {
    poner('a', p.id, p.nombre, 'Preparando…')
    const r = await medirPrograma(p)
    medidos[p.id] = r
    if (r.error) {
      poner('a', p.id, p.nombre, 'Falla', r.error, 'mal')
      continue
    }
    const estado = r.porcentaje >= 100 ? 'bien' : r.porcentaje >= 50 ? 'aviso' : 'mal'
    poner(
      'a',
      p.id,
      p.nombre,
      `${es(r.porcentaje, 0)} %`,
      `${es(r.millones)} millones de instrucciones por segundo; ${es(r.msFotograma)} ms por fotograma (peor ${es(r.peor)}); ${r.bloques} bloques traducidos, primer fotograma ${es(r.msPrimero, 0)} ms, ${es(r.msPorBloque, 2)} ms del navegador por bloque; carga ${r.msCarga} ms; memoria ${r.memoriaMB} MB`,
      estado,
    )
  }
  const sencillo = ['a-mezcla', 'a-sin-llamadas'].map((id) => medidos[id]).filter((r) => r && !r.error)
  const repartido = medidos['a-3000']
  if (sencillo.length) {
    const media = sencillo.reduce((s, r) => s + r.porcentaje, 0) / sencillo.length
    // Tirón por bloque nuevo: lo que tarda de más el primer fotograma del programa de 3.000 bloques
    // (Play! traduce y el navegador compila), repartido entre sus bloques
    const msBloque = repartido && !repartido.error && repartido.bloques ? Math.max(0, repartido.msPrimero - repartido.msFotograma) / repartido.bloques : 0
    poner(
      'a',
      'veredicto-a',
      'Resultado',
      `${es(media, 0)} %`,
      `código sencillo al ${es(media, 0)} % de la consola${repartido && !repartido.error ? `; repartido en 3.000 bloques, al ${es(repartido.porcentaje, 0)} %` : ''}${msBloque ? `; cada bloque de código nuevo cuesta ${es(msBloque, 2)} ms (tirones al llegar a zonas nuevas del juego)` : ''}`,
      media >= 100 ? 'bien' : media >= 50 ? 'aviso' : 'mal',
    )
  }
  boton.disabled = false
  boton.textContent = 'Medir otra vez'
}

// --- Pruebas largas -------------------------------------------------------------------------

function leb(n, salida) {
  do {
    let b = n & 0x7f
    n >>>= 7
    if (n) b |= 0x80
    salida.push(b)
  } while (n)
}

// Módulo de WebAssembly con muchas funciones de 1 KB (sumas y saltos), del tamaño de un módulo de
// código de un juego portado
function moduloGrande(funciones) {
  const cuerpo = [0]
  for (let i = 0; i < 75; i++) cuerpo.push(0x20, 0, 0x41, i & 63, 0x6a, 0x21, 0, 0x02, 0x40, 0x20, 0, 0x45, 0x0d, 0, 0x0b)
  cuerpo.push(0x20, 0, 0x0b)
  const tam = []
  leb(cuerpo.length, tam)
  const cabecera = [0, 97, 115, 109, 1, 0, 0, 0, 1, 6, 1, 0x60, 1, 0x7f, 1, 0x7f]
  const funcs = []
  leb(funciones, funcs)
  const seccionFuncs = [3]
  leb(funcs.length + funciones, seccionFuncs)
  // Exporta «a» (la primera) y «z» (la última)
  const ultima = []
  leb(funciones - 1, ultima)
  const exportaciones = [2, 1, 0x61, 0, 0, 1, 0x7a, 0, ...ultima]
  const seccionExp = [7, exportaciones.length, ...exportaciones]
  const cuenta = []
  leb(funciones, cuenta)
  const contenido = cuenta.length + funciones * (tam.length + cuerpo.length)
  const seccionCodigo = [10]
  leb(contenido, seccionCodigo)
  const total = cabecera.length + seccionFuncs.length + funcs.length + funciones + seccionExp.length + seccionCodigo.length + contenido
  const bytes = new Uint8Array(total)
  let p = 0
  const meter = (arr) => {
    bytes.set(arr, p)
    p += arr.length
  }
  meter(cabecera)
  meter(seccionFuncs)
  meter(funcs)
  p += funciones // índice de tipo 0 para cada función (ya a cero)
  meter(seccionExp)
  meter(seccionCodigo)
  meter(cuenta)
  const una = new Uint8Array([...tam, ...cuerpo])
  for (let i = 0; i < funciones; i++) meter(una)
  return bytes
}

async function probarModulo(boton) {
  boton.disabled = true
  poner('largas', 'modulo', 'Módulo de código de 20 MB', 'Compilando…')
  try {
    const bytes = moduloGrande(rapida ? 2000 : 18000)
    const t0 = performance.now()
    const modulo = await WebAssembly.compile(bytes)
    const t1 = performance.now()
    const instancia = await WebAssembly.instantiate(modulo)
    const t2 = performance.now()
    const ok = instancia.exports.a(1) === instancia.exports.z(1)
    const t3 = performance.now()
    poner(
      'largas',
      'modulo',
      `Módulo de código de ${mb(bytes.length)}`,
      ok ? (t3 - t0 >= 1000 ? `${es((t3 - t0) / 1000, 1)} s` : `${es(t3 - t0, 0)} ms`) : 'Falla',
      `${mb(bytes.length)}: compilar ${es(t1 - t0, 0)} ms, preparar ${es(t2 - t1, 0)} ms, primera llamada ${es(t3 - t2, 0)} ms`,
      ok ? 'bien' : 'mal',
    )
  } catch (e) {
    poner('largas', 'modulo', 'Módulo de código de 20 MB', 'Falla', error(e), 'mal')
  }
  boton.disabled = false
}

async function espacio() {
  try {
    const e = await navigator.storage.estimate()
    const persistente = navigator.storage.persisted ? await navigator.storage.persisted() : false
    poner('largas', 'cuota', 'Espacio para esta web', e.quota ? gb(e.quota) : '?', `usado ${mb(e.usage || 0)}; almacenamiento persistente: ${siNo(persistente)}`)
  } catch (e) {
    poner('largas', 'cuota', 'Espacio para esta web', '?', error(e))
  }
}

function probarEscritura(boton, bytes, id, nombre) {
  boton.disabled = true
  poner('largas', id, nombre, 'Escribiendo…')
  return new Promise((resolver) => {
    const hilo = new Worker('./espacio.worker.js')
    hilo.onmessage = async (e) => {
      const d = e.data
      if (d.tipo === 'avance') {
        poner('largas', id, nombre, `${es((100 * d.escritos) / bytes, 0)} %`)
        return
      }
      hilo.terminate()
      const velocidad = d.ms > 0 ? d.escritos / 1048576 / (d.ms / 1000) : 0
      if (d.tipo === 'fin') poner('largas', id, nombre, 'Bien', `${gb(d.escritos)} en ${es(d.ms / 1000, 1)} s (${es(velocidad, 0)} MB por segundo), ya borrado`, 'bien')
      else poner('largas', id, nombre, 'Falla', `${d.texto}; llegó a ${gb(d.escritos)}; borrado`, 'mal')
      boton.disabled = false
      await espacio()
      resolver()
    }
    hilo.onerror = (e) => {
      hilo.terminate()
      poner('largas', id, nombre, 'Falla', e.message || 'el hilo no arranca', 'mal')
      boton.disabled = false
      resolver()
    }
    hilo.postMessage({ bytes })
  })
}

// Fila con un botón como título: el resultado sale en la misma fila
function botonLargo(id, texto, accion) {
  const el = fila('largas', id, '')
  const boton = document.createElement('button')
  boton.className = 'titulo'
  boton.textContent = texto
  boton.addEventListener('click', () => void accion(boton))
  el.querySelector('.titulo').replaceWith(boton)
  return boton
}

// --- Copiar resultados ------------------------------------------------------------------------

function textoResultados() {
  const bloques = [
    ['Este aparato', resultados.aparato],
    ['Camino A (Play!)', resultados.a],
    ['Camino B (ps2-web-recomp)', resultados.b],
    ['Pruebas largas', resultados.largas],
  ]
  const lineas = [`Prueba de PlayStation 2, ${new Date().toLocaleString('es-ES')}`]
  for (const [titulo, filas] of bloques) {
    if (!filas.length) continue
    lineas.push('', titulo)
    for (const f of filas) lineas.push(`- ${f.nombre}: ${f.valor}${f.detalle ? ` (${f.detalle})` : ''}`)
  }
  return lineas.join('\n')
}

async function copiar() {
  const texto = textoResultados()
  const aviso = document.getElementById('copiado')
  try {
    await navigator.clipboard.writeText(texto)
    aviso.textContent = 'Copiado. Pégalo en el chat.'
  } catch {
    if (navigator.share) {
      try {
        await navigator.share({ text: texto })
        aviso.textContent = ''
        return
      } catch {
        // cancelado
      }
    }
    aviso.textContent = 'No se ha podido copiar.'
  }
}

// --- Arranque ---------------------------------------------------------------------------------

async function arrancar() {
  const sw = await prepararAislamiento()
  if (sw.recarga) return
  aparato(sw.estado)
  for (const p of PROGRAMAS) poner('a', p.id, p.nombre, 'Sin medir')
  document.getElementById('medir-a').addEventListener('click', () => void caminoA())
  document.getElementById('copiar').addEventListener('click', () => void copiar())

  poner('largas', 'cuota', 'Espacio para esta web', '…')
  botonLargo('modulo', 'Compilar un módulo de código de 20 MB', probarModulo)
  botonLargo('escribir-1', 'Escribir 1 GB en el almacenamiento', (b) => probarEscritura(b, rapida ? 64 * 1048576 : 1073741824, 'escribir-1', 'Escribir 1 GB'))
  botonLargo('escribir-45', 'Escribir 4,5 GB en el almacenamiento', (b) => probarEscritura(b, 4.5 * 1073741824, 'escribir-45', 'Escribir 4,5 GB'))
  if (navigator.storage && navigator.storage.persist) {
    botonLargo('persistir', 'Pedir almacenamiento persistente', async (b) => {
      b.disabled = true
      try {
        await navigator.storage.persist()
      } catch {
        // sin permiso
      }
      await espacio()
      b.disabled = false
    })
  }
  await espacio()
  await caminoB()
  document.body.dataset.listo = '1'
}

void arrancar()
