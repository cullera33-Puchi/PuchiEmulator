/* eslint-disable @typescript-eslint/no-explicit-any */
// @ts-nocheck: traído tal cual de la página de prueba (JavaScript), probado allí con los juegos del usuario
/**
 * Filtro entre Play! y WebGL 2 (v0.58.0 en la página de prueba; en la app desde la v0.59.4). El dibujo de
 * Play! vuelve a poner en cada dibujo estados que ya estaban puestos (el mismo programa, búfer, recorte,
 * máscaras, parámetros de textura...) y vuelve a subir los parámetros aunque no hayan cambiado. En Safari
 * cada llamada a WebGL viaja al proceso de la tarjeta gráfica, así que se salta aquí lo que no cambia nada:
 * - llamadas de estado con los mismos valores que ya tiene el contexto;
 * - bufferData de un búfer de parámetros (UNIFORM_BUFFER) con los mismos bytes que la última vez;
 * - bindBuffer de UNIFORM_BUFFER, que se aplica solo cuando algo lo usa.
 * Lo que borra un objeto deja de darse por sabido. Si una llamada no está en la lista, pasa tal cual.
 * Devuelve cuántas llamadas se ha saltado desde el principio.
 */
export function filtrarWebGl(gl: WebGL2RenderingContext): () => number {
  // Cada llamada se envuelve en el propio contexto: el resto de la app (otras consolas, el pintor) no cambia
  const proto = gl as unknown as Record<string, unknown>
  const base = Object.getPrototypeOf(gl) as object
  const estados = new WeakMap()
  const de = (gl) => {
    let e = estados.get(gl)
    if (!e) {
      e = {
        caps: new Map(),
        programa: undefined,
        vao: undefined,
        fbDibujo: undefined,
        fbLectura: undefined,
        buferes: new Map(),
        uniformDeseado: undefined,
        uniformReal: undefined,
        indexados: new Map(),
        viewport: '',
        scissor: '',
        colorMask: '',
        depthMask: undefined,
        depthFunc: undefined,
        blend: new Map(),
        unidad: undefined,
        texturas: new Map(),
        parametros: new WeakMap(),
        adjuntos: new WeakMap(),
        drawBuffers: new WeakMap(),
        datosUniform: new WeakMap(),
      }
      estados.set(gl, e)
    }
    return e
  }
  const original: Record<string, (...a: any[]) => any> = {}
  for (const n of Object.getOwnPropertyNames(base)) {
    const d = Object.getOwnPropertyDescriptor(base, n)
    if (d && typeof d.value === 'function') original[n] = d.value
  }
  const UNIFORM = 0x8a11
  const FRAMEBUFFER = 0x8d40
  const DRAW_FB = 0x8ca9
  const READ_FB = 0x8ca8
  const TEXTURE0 = 0x84c0
  let saltadas = 0

  // Aplica el bindBuffer de UNIFORM_BUFFER pendiente
  const aplicarUniform = (gl, e) => {
    if (e.uniformReal !== e.uniformDeseado) {
      original.bindBuffer.call(gl, UNIFORM, e.uniformDeseado ?? null)
      e.uniformReal = e.uniformDeseado
    }
  }
  const envolver = (n: string, f: (this: any, ...a: any[]) => any) => {
    if (original[n]) proto[n] = f
  }
  const igual = (valor, e, campo) => {
    if (e[campo] === valor) {
      saltadas++
      return true
    }
    e[campo] = valor
    return false
  }

  envolver('enable', function (cap) {
    const e = de(this)
    if (e.caps.get(cap) === true) return void saltadas++
    e.caps.set(cap, true)
    original.enable.call(this, cap)
  })
  envolver('disable', function (cap) {
    const e = de(this)
    if (e.caps.get(cap) === false) return void saltadas++
    e.caps.set(cap, false)
    original.disable.call(this, cap)
  })
  envolver('useProgram', function (p) {
    if (igual(p, de(this), 'programa')) return
    original.useProgram.call(this, p)
  })
  envolver('deleteProgram', function (p) {
    const e = de(this)
    if (e.programa === p) e.programa = undefined
    original.deleteProgram.call(this, p)
  })
  const ELEMENTOS = 0x8893
  envolver('bindVertexArray', function (v) {
    const e = de(this)
    if (igual(v, e, 'vao')) return
    // El búfer de índices es parte del VAO: con otro VAO, el enlazado es otro
    e.buferes.delete(ELEMENTOS)
    original.bindVertexArray.call(this, v)
  })
  envolver('deleteVertexArray', function (v) {
    const e = de(this)
    // Borrar el VAO enlazado deja el de siempre, con su propio búfer de índices
    if (e.vao === v) {
      e.vao = undefined
      e.buferes.delete(ELEMENTOS)
    }
    original.deleteVertexArray.call(this, v)
  })
  envolver('bindFramebuffer', function (t, f) {
    const e = de(this)
    if (t === FRAMEBUFFER) {
      if (e.fbDibujo === f && e.fbLectura === f) return void saltadas++
      e.fbDibujo = e.fbLectura = f
    } else if (t === DRAW_FB) {
      if (e.fbDibujo === f) return void saltadas++
      e.fbDibujo = f
    } else if (t === READ_FB) {
      if (e.fbLectura === f) return void saltadas++
      e.fbLectura = f
    }
    original.bindFramebuffer.call(this, t, f)
  })
  envolver('deleteFramebuffer', function (f) {
    const e = de(this)
    if (e.fbDibujo === f) e.fbDibujo = undefined
    if (e.fbLectura === f) e.fbLectura = undefined
    original.deleteFramebuffer.call(this, f)
  })
  // Adjuntos del framebuffer de dibujo (no se guardan los del de la pantalla)
  envolver('framebufferRenderbuffer', function (t, adjunto, tr, rb) {
    const e = de(this)
    const fb = t === READ_FB ? e.fbLectura : e.fbDibujo
    if (fb) {
      let m = e.adjuntos.get(fb)
      if (!m) e.adjuntos.set(fb, (m = new Map()))
      if (m.get(adjunto) === rb) return void saltadas++
      m.set(adjunto, rb)
    }
    original.framebufferRenderbuffer.call(this, t, adjunto, tr, rb)
  })
  for (const n of ['framebufferTexture2D', 'framebufferTextureLayer']) {
    envolver(n, function (t, adjunto, ...resto) {
      const e = de(this)
      const fb = t === READ_FB ? e.fbLectura : e.fbDibujo
      if (fb) e.adjuntos.get(fb)?.delete(adjunto)
      original[n].call(this, t, adjunto, ...resto)
    })
  }
  envolver('deleteRenderbuffer', function (rb) {
    de(this).adjuntos = new WeakMap()
    original.deleteRenderbuffer.call(this, rb)
  })
  envolver('drawBuffers', function (lista) {
    const e = de(this)
    const clave = Array.from(lista).join(',')
    const fb = e.fbDibujo ?? e
    if (e.drawBuffers.get(fb) === clave) return void saltadas++
    e.drawBuffers.set(fb, clave)
    original.drawBuffers.call(this, lista)
  })
  for (const [n, campo] of [
    ['viewport', 'viewport'],
    ['scissor', 'scissor'],
    ['colorMask', 'colorMask'],
  ]) {
    envolver(n, function (...a) {
      if (igual(a.join(','), de(this), campo)) return
      original[n].apply(this, a)
    })
  }
  envolver('depthMask', function (v) {
    if (igual(!!v, de(this), 'depthMask')) return
    original.depthMask.call(this, v)
  })
  envolver('depthFunc', function (v) {
    if (igual(v, de(this), 'depthFunc')) return
    original.depthFunc.call(this, v)
  })
  for (const n of ['blendFunc', 'blendFuncSeparate', 'blendEquation', 'blendEquationSeparate', 'blendColor']) {
    envolver(n, function (...a) {
      const e = de(this)
      const clave = a.join(',')
      // Las cuatro comparten estado: cambiar una deja de dar por sabidas las otras
      if (e.blend.get(n) === clave) return void saltadas++
      if (n.startsWith('blendFunc')) {
        e.blend.delete('blendFunc')
        e.blend.delete('blendFuncSeparate')
      } else if (n.startsWith('blendEquation')) {
        e.blend.delete('blendEquation')
        e.blend.delete('blendEquationSeparate')
      }
      e.blend.set(n, clave)
      original[n].apply(this, a)
    })
  }
  // Texturas: unidad activa, textura de cada unidad y parámetros de cada textura
  envolver('activeTexture', function (u) {
    if (igual(u, de(this), 'unidad')) return
    original.activeTexture.call(this, u)
  })
  envolver('bindTexture', function (t, tex) {
    const e = de(this)
    const clave = `${e.unidad ?? TEXTURE0}|${t}`
    if (e.texturas.has(clave) && e.texturas.get(clave) === tex) return void saltadas++
    e.texturas.set(clave, tex)
    original.bindTexture.call(this, t, tex)
  })
  envolver('deleteTexture', function (tex) {
    const e = de(this)
    for (const [k, v] of e.texturas) if (v === tex) e.texturas.delete(k)
    original.deleteTexture.call(this, tex)
  })
  const texturaActual = (e, t) => e.texturas.get(`${e.unidad ?? TEXTURE0}|${t}`)
  envolver('texParameteri', function (t, p, v) {
    const e = de(this)
    const tex = texturaActual(e, t)
    if (tex) {
      let m = e.parametros.get(tex)
      if (!m) e.parametros.set(tex, (m = new Map()))
      if (m.get(p) === v) return void saltadas++
      m.set(p, v)
    }
    original.texParameteri.call(this, t, p, v)
  })
  envolver('texParameterf', function (t, p, v) {
    const e = de(this)
    const tex = texturaActual(e, t)
    if (tex) e.parametros.get(tex)?.delete(p)
    original.texParameterf.call(this, t, p, v)
  })
  // Búferes: el de UNIFORM_BUFFER se enlaza cuando algo lo usa; los demás, al momento si cambian
  envolver('bindBuffer', function (t, b) {
    const e = de(this)
    if (t === UNIFORM) {
      e.uniformDeseado = b
      return
    }
    if (e.buferes.has(t) && e.buferes.get(t) === b) return void saltadas++
    e.buferes.set(t, b)
    original.bindBuffer.call(this, t, b)
  })
  for (const n of ['bindBufferBase', 'bindBufferRange']) {
    envolver(n, function (t, i, b, ...resto) {
      const e = de(this)
      const clave = `${t}|${i}`
      if (n === 'bindBufferBase' && e.indexados.get(clave) === b && (t === UNIFORM || e.buferes.get(t) === b)) {
        // El enlace general de UNIFORM_BUFFER se aplica cuando algo lo usa
        if (t === UNIFORM) e.uniformDeseado = b
        return void saltadas++
      }
      original[n].call(this, t, i, b, ...resto)
      // También cambia el enlace general de ese destino
      if (t === UNIFORM) e.uniformDeseado = e.uniformReal = b
      else e.buferes.set(t, b)
      if (n === 'bindBufferBase') e.indexados.set(clave, b)
      else e.indexados.delete(clave)
    })
  }
  envolver('deleteBuffer', function (b) {
    const e = de(this)
    for (const [k, v] of e.buferes) if (v === b) e.buferes.delete(k)
    for (const [k, v] of e.indexados) if (v === b) e.indexados.delete(k)
    if (e.uniformDeseado === b) e.uniformDeseado = null
    if (e.uniformReal === b) e.uniformReal = undefined
    original.deleteBuffer.call(this, b)
  })
  const bufferUniformActual = (e) => e.uniformDeseado
  envolver('bufferData', function (t, datos, ...resto) {
    const e = de(this)
    if (t === UNIFORM) {
      const b = bufferUniformActual(e)
      // Parámetros pequeños con los mismos bytes que la última vez: nada que subir. Emscripten usa la forma
      // de WebGL 2 con desplazamiento y largo sobre toda la memoria (datos, uso, desde, cuantos)
      let bytes = null
      if (b && ArrayBuffer.isView(datos)) {
        const tam = datos.BYTES_PER_ELEMENT || 1
        if (resto.length === 1) bytes = new Uint8Array(datos.buffer, datos.byteOffset, datos.byteLength)
        else if (resto.length === 3 && resto[2] > 0) bytes = new Uint8Array(datos.buffer, datos.byteOffset + resto[1] * tam, resto[2] * tam)
      }
      if (bytes && bytes.length <= 4096) {
        const antes = e.datosUniform.get(b)
        if (antes && antes.length === bytes.length && antes.every((x, i) => x === bytes[i])) return void saltadas++
        e.datosUniform.set(b, bytes.slice())
      } else if (b) e.datosUniform.delete(b)
      aplicarUniform(this, e)
    }
    original.bufferData.call(this, t, datos, ...resto)
  })
  for (const n of ['bufferSubData', 'getBufferSubData', 'getBufferParameter']) {
    envolver(n, function (t, ...resto) {
      const e = de(this)
      if (t === UNIFORM) {
        aplicarUniform(this, e)
        if (n === 'bufferSubData' && e.uniformDeseado) e.datosUniform.delete(e.uniformDeseado)
      }
      return original[n].call(this, t, ...resto)
    })
  }
  envolver('copyBufferSubData', function (origen, destino, ...resto) {
    const e = de(this)
    if (origen === UNIFORM || destino === UNIFORM) aplicarUniform(this, e)
    if (destino === UNIFORM && e.uniformDeseado) e.datosUniform.delete(e.uniformDeseado)
    original.copyBufferSubData.call(this, origen, destino, ...resto)
  })
  envolver('getParameter', function (p) {
    aplicarUniform(this, de(this))
    return original.getParameter.call(this, p)
  })
  return () => saltadas
}
