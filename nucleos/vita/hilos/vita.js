// Biblioteca de Emscripten: el cambio de hilo con JSPI y lo que le falta a su WebGL
addToLibrary({
  emscripten_glGetBufferSubData_puchi__deps: ['$GL'],
  emscripten_glGetBufferSubData_puchi: (destino, desde, bytes, datos) => {
    GLctx.getBufferSubData(destino, desde, HEAPU8, datos, bytes)
  },
  // Un hilo que se cae: se dice por qué y la llamada que esperaba el fotograma falla con lo mismo
  $pvHilos__deps: ['$getExceptionMessage'],
  $pvHilos: {
    siguen: [],
    caida: null,
    avisar: null,
    fallo: (e) => {
      if (e instanceof WebAssembly.Exception) try { e = new Error(getExceptionMessage(e).join(': ') + '\n' + e.stack) } catch {}
      pvHilos.caida = e
      err('Hilo caído: ' + (e.stack || e))
      pvHilos.avisar?.(e)
      Module['alCaer']?.(e)
    },
  },
  pv_js_cambiar__deps: ['$pvHilos', 'pv_js_despertar'],
  pv_js_cambiar__async: true,
  pv_js_cambiar: (yo, otro, empezar) => new Promise((seguir) => {
    pvHilos.siguen[yo] = seguir
    _pv_js_despertar(otro, empezar)
  }),
  pv_js_despertar__deps: ['$pvHilos'],
  pv_js_despertar: (otro, empezar) => {
    if (empezar) {
      Promise.resolve().then(() => wasmExports.pv_hilo_inicio(otro)).catch(pvHilos.fallo)
      return
    }
    const seguir = pvHilos.siguen[otro]
    pvHilos.siguen[otro] = undefined
    seguir()
  },
})
