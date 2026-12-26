/**
 * Prueba de dibujo (v0.134.0; rehecha en la v0.140.0): la misma escena con WebGL 2 y con WebGPU, en un hilo como el del juego.
 * Aquí no hay una tarjeta gráfica como la del iPhone en la que medirlo.
 *
 * La escena se parece a una imagen de un juego de PlayStation 2 o de GameCube: 800 dibujos de 60 triángulos en una imagen con
 * profundidad, con los vértices nuevos cada vez, una textura cada dos dibujos, un bloque de parámetros por dibujo y cuatro
 * mezclas; al final, la imagen pasa al lienzo. Sobre ella se mide lo que añaden, por separado, 40 cambios de destino (lo que
 * hace un juego al copiar lo dibujado) y 12 capas a toda pantalla: así se sabe qué cuesta de verdad en el iPhone.
 *
 * Las dos formas esperan a la tarjeta gráfica cada cuatro imágenes y sin temporizadores: WebGPU avisa y a WebGL se le pregunta
 * entre mensajes a uno mismo. Hasta la v0.139.0, WebGL esperaba con un temporizador de varios milisegundos y el total no se
 * podía comparar.
 *
 * Después, lo que cuesta «Mejorar imagen» (v0.140.0): la misma imagen llevada al lienzo tal cual, con los bordes suaves y con
 * FSR, a x1 y a x1,5, con el código de los núcleos (`nucleos/mejora/mejora.js`).
 *
 * Y lo que cuesta cada orden (v0.149.0): los mismos 800 dibujos cambiando solo una cosa entre uno y otro. Los núcleos mandan los
 * parámetros en bloques, y en Safari cada bloque que cambia monta una tabla nueva y avisa a Metal del recurso, en cada dibujo;
 * sueltos (`uniform4fv`), se copian y ya está. Cuánto es, solo se puede saber en el iPhone.
 *
 * Y lo que cuesta pasar la imagen de un hilo a otro (v0.156.0, `pruebaEnvio.worker.ts`): en F-Zero GX, el hilo de dibujo tarda
 * unos 2 ms en mandar cada imagen al del motor, y aquí no se puede saber por qué.
 */
import { FILTROS } from './filtrosPrueba'
import { FORMAS_ENVIO, medirEnvios, type MedidasEnvio } from './pruebaEnvio'

const DIBUJOS = 800
const TRIANGULOS = 60
const POR_DIBUJO = TRIANGULOS * 3
const TEXTURAS = 64
const ANCHO = 640
const ALTO = 480
const BYTES_VERTICE = 24
const PASO_PARAMETROS = 256
const DESTINOS = 40
const PEQUENOS = 8
const CAPAS = 12
const SEGUIDAS = 4
const MS_CALENTAR = 400
const MS_MEDIR = 1200
const MS_FILTRO = 600
const MS_ORDEN = 450
const MB_DATOS = 2
/** La imagen de la consola en el iPhone 17 en vertical, en puntos de la pantalla */
const SALIDA = [1206, 904] as const
const MS_ESPERA = 3000
// Las banderas de WebGPU, por su número: TypeScript trae sus tipos, pero no estos nombres
const EN_VERTICES = 1
const EN_COLORES = 2
const USO_ESCRIBIR = 8
const USO_VERTICES = 32
const USO_PARAMETROS = 64
const TEXTURA_ESCRIBIR = 2
const TEXTURA_LEER = 4
const TEXTURA_DESTINO = 16

export const ESCENAS = ['dibujos', 'destinos', 'capas'] as const
export type Escena = (typeof ESCENAS)[number]
export interface MedidaDibujo {
  /** Trabajo del hilo por imagen, en ms: dar las órdenes */
  manda: number
  /** Y sacar la imagen del lienzo, que puede esperar a la tarjeta gráfica */
  entrega: number
  /** Lo que pasa entre una imagen y la siguiente, sin esperar a la pantalla */
  total: number
}
export type MedidasDibujo = Record<Escena, MedidaDibujo>
export interface ResultadoDibujo {
  webgl: MedidasDibujo | null
  webgpu: MedidasDibujo | null
  /** ms de una imagen a otra, en el orden de `FILTROS` */
  filtros: number[] | null
  /** Cada orden, con WebGL: ms de una imagen a otra y, de ellos, los del hilo */
  ordenes: Record<Orden, MedidaDibujo> | null
  /** Pasar la imagen de un hilo a otro (v0.156.0): desde un hilo creado dentro de este, como el de dibujo de la GameCube, y, si lo mide la página, desde uno suyo */
  envios: { dentro: MedidasEnvio | null; fuera?: MedidasEnvio | null } | null
  /** Por qué no se ha podido */
  fallo?: string
}

/** Lo que cambia en cada dibujo: nada; un bloque de 256 bytes; uno para los vértices y otro para los colores; los mismos 256 bytes
 * sueltos; 768 sueltos; la textura; el programa; la mezcla; y nada, pero con 2 MB más de vértices por imagen, en trozos */
export const ORDENES = ['nada', 'bloque', 'bloques', 'sueltos', 'sueltos48', 'textura', 'programa', 'mezcla', 'datos'] as const
export type Orden = (typeof ORDENES)[number]

/** Los vértices de dos imágenes, que se turnan: lo que haría la consola, igual en las dos. Detrás, un cuadro a toda pantalla */
const VERTICES = DIBUJOS * POR_DIBUJO
const imagenes = [0, 1].map((n) => {
  const v = new Float32Array(((VERTICES + 6) * BYTES_VERTICE) / 4)
  const c = new Uint32Array(v.buffer)
  let i = 0
  const pon = (x: number, y: number, z: number, s: number, t: number, color: number) => {
    v.set([x, y, z, s, t], i)
    c[i + 5] = color
    i += 6
  }
  for (let d = 0; d < DIBUJOS; d++) {
    const x = ((d * 37) % 100) / 50 - 1
    const y = ((d * 61) % 100) / 50 - 1
    for (let t = 0; t < POR_DIBUJO; t++) {
      const a = t * 0.7 + n * 0.01
      pon(x + (t % 3 === 1 ? 0.05 : 0) + 0.02 * (a % 1), y + (t % 3 === 2 ? 0.05 : 0), 0.5, (t % 3) * 0.5, (t % 2) * 0.5, 0xff000000 | ((d * 7919) & 0xffffff))
    }
  }
  for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [-1, 1], [1, -1], [1, 1]]) pon(x, y, 0.4, (x + 1) / 2, (y + 1) / 2, 0x40ffffff)
  return v
})
const parametros = new Float32Array((DIBUJOS * PASO_PARAMETROS) / 4).fill(1)

const imagenTextura = (k: number) => {
  const p = new Uint8Array(64 * 64 * 4)
  for (let i = 0; i < p.length; i += 4) p.set([(i + k * 40) & 255, (i >> 6) & 255, (k * 90) & 255, 255], i)
  return p
}

/** Una vuelta por los mensajes del hilo, sin los milisegundos de un temporizador */
const canal = new MessageChannel()
let sigue: (() => void) | null = null
canal.port1.onmessage = () => sigue?.()
const vuelta = () =>
  new Promise<void>((x) => {
    sigue = x
    canal.port2.postMessage(0)
  })

/** `imagen` da las órdenes, `entrega` saca la imagen y `acaba` espera a que la tarjeta gráfica termine */
async function mide(imagen: (n: number) => void, entrega: () => void, acaba: () => Promise<unknown>, ms = MS_MEDIR): Promise<MedidaDibujo> {
  let n = 0
  const tanda = async (ms: number): Promise<MedidaDibujo> => {
    const m = { manda: 0, entrega: 0, total: 0 }
    const n0 = n
    const t0 = performance.now()
    while (performance.now() - t0 < ms) {
      for (let k = 0; k < SEGUIDAS; k++) {
        const a = performance.now()
        imagen(n++)
        const b = performance.now()
        entrega()
        m.manda += b - a
        m.entrega += performance.now() - b
      }
      await acaba()
    }
    m.total = performance.now() - t0
    for (const k of ['manda', 'entrega', 'total'] as const) m[k] /= n - n0
    return m
  }
  await tanda(MS_CALENTAR)
  return tanda(ms)
}

/** Espera a que la tarjeta gráfica acabe lo pedido hasta ahora */
async function acabaWebgl(gl: WebGL2RenderingContext) {
  const s = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)!
  gl.flush()
  const limite = performance.now() + MS_ESPERA
  do await vuelta()
  while (gl.getSyncParameter(s, gl.SYNC_STATUS) !== gl.SIGNALED && performance.now() < limite)
  gl.deleteSync(s)
}

async function lasTres(una: (e: Escena) => Promise<MedidaDibujo>): Promise<MedidasDibujo> {
  const r = {} as MedidasDibujo
  for (const e of ESCENAS) r[e] = await una(e)
  return r
}

async function conWebgl(): Promise<MedidasDibujo> {
  const lienzo = new OffscreenCanvas(ANCHO, ALTO)
  const gl = lienzo.getContext('webgl2', { antialias: false, alpha: false, depth: false })
  if (!gl) throw new Error('sin WebGL 2')
  const sombreador = (tipo: number, texto: string) => {
    const s = gl.createShader(tipo)!
    gl.shaderSource(s, `#version 300 es\nprecision highp float;\n${texto}`)
    gl.compileShader(s)
    return s
  }
  const programa = gl.createProgram()
  gl.attachShader(programa, sombreador(gl.VERTEX_SHADER, 'layout(location=0) in vec3 p; layout(location=1) in vec2 u; layout(location=2) in vec4 c; uniform P { vec4 k[16]; }; out vec2 vu; out vec4 vc; void main() { vu = u; vc = c; gl_Position = vec4(p * k[0].x, 1.0); }'))
  gl.attachShader(programa, sombreador(gl.FRAGMENT_SHADER, 'uniform sampler2D t; in vec2 vu; in vec4 vc; out vec4 s; void main() { s = texture(t, vu) * vc; }'))
  gl.linkProgram(programa)
  gl.useProgram(programa)
  gl.uniformBlockBinding(programa, gl.getUniformBlockIndex(programa, 'P'), 0)
  const textura = (ancho: number, alto: number, puntos: Uint8Array | null) => {
    const t = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, t)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, ancho, alto)
    if (puntos) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, ancho, alto, gl.RGBA, gl.UNSIGNED_BYTE, puntos)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    return t
  }
  const texturas = Array.from({ length: TEXTURAS }, (_, k) => textura(64, 64, imagenTextura(k)))
  const destino = (ancho: number, alto: number) => {
    const t = textura(ancho, alto, null)
    const f = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, f)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0)
    const z = gl.createRenderbuffer()
    gl.bindRenderbuffer(gl.RENDERBUFFER, z)
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT32F, ancho, alto)
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, z)
    return { t, f }
  }
  const grande = destino(ANCHO, ALTO)
  const pequenos = Array.from({ length: PEQUENOS }, () => destino(64, 64))
  const bv = gl.createBuffer()
  const bp = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, bv)
  for (const [i, n, tipo, normal, desp] of [
    [0, 3, gl.FLOAT, false, 0],
    [1, 2, gl.FLOAT, false, 12],
    [2, 4, gl.UNSIGNED_BYTE, true, 20],
  ] as const) {
    gl.enableVertexAttribArray(i)
    gl.vertexAttribPointer(i, n, tipo, normal, BYTES_VERTICE, desp)
  }
  const mezclas = [
    [gl.ONE, gl.ZERO],
    [gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA],
    [gl.ONE, gl.ONE],
    [gl.DST_COLOR, gl.ZERO],
  ]
  const mezcla = (k: number) => {
    const [a, b] = mezclas[k]
    if (!k) return gl.disable(gl.BLEND)
    gl.enable(gl.BLEND)
    gl.blendFunc(a, b)
  }
  const dibuja = (d: number) => {
    gl.bindBufferRange(gl.UNIFORM_BUFFER, 0, bp, d * PASO_PARAMETROS, PASO_PARAMETROS)
    gl.drawArrays(gl.TRIANGLES, d * POR_DIBUJO, POR_DIBUJO)
  }
  const r = await lasTres((escena) =>
    mide(
      (n) => {
        gl.bufferData(gl.ARRAY_BUFFER, imagenes[n & 1], gl.STREAM_DRAW)
        gl.bindBuffer(gl.UNIFORM_BUFFER, bp)
        gl.bufferData(gl.UNIFORM_BUFFER, parametros, gl.STREAM_DRAW)
        gl.bindFramebuffer(gl.FRAMEBUFFER, grande.f)
        gl.viewport(0, 0, ANCHO, ALTO)
        gl.enable(gl.DEPTH_TEST)
        gl.depthFunc(gl.LEQUAL)
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
        for (let d = 0; d < DIBUJOS; d++) {
          if (escena === 'destinos' && d % (DIBUJOS / DESTINOS) === 0) {
            gl.bindFramebuffer(gl.FRAMEBUFFER, pequenos[(d / (DIBUJOS / DESTINOS)) % PEQUENOS].f)
            gl.viewport(0, 0, 64, 64)
            gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
            gl.bindTexture(gl.TEXTURE_2D, texturas[0])
            dibuja(d)
            gl.bindFramebuffer(gl.FRAMEBUFFER, grande.f)
            gl.viewport(0, 0, ANCHO, ALTO)
          }
          if (!(d & 1)) gl.bindTexture(gl.TEXTURE_2D, texturas[(d >> 1) % TEXTURAS])
          if (!(d & 7)) mezcla((d >> 3) & 3)
          dibuja(d)
        }
        if (escena === 'capas') {
          mezcla(1)
          for (let k = 0; k < CAPAS; k++) {
            gl.bindTexture(gl.TEXTURE_2D, texturas[k])
            gl.drawArrays(gl.TRIANGLES, VERTICES, 6)
          }
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, null)
        mezcla(0)
        gl.disable(gl.DEPTH_TEST)
        gl.bindTexture(gl.TEXTURE_2D, grande.t)
        gl.drawArrays(gl.TRIANGLES, VERTICES, 6)
      },
      // Como la app: la imagen se saca del lienzo y se suelta
      () => lienzo.transferToImageBitmap().close(),
      () => acabaWebgl(gl),
    ),
  )
  const error = gl.getError()
  gl.getExtension('WEBGL_lose_context')?.loseContext()
  if (error) throw new Error(`error ${error}`)
  return r
}

async function conOrdenes(): Promise<Record<Orden, MedidaDibujo>> {
  const lienzo = new OffscreenCanvas(ANCHO, ALTO)
  const gl = lienzo.getContext('webgl2', { antialias: false, alpha: false, depth: false })
  if (!gl) throw new Error('sin WebGL 2')
  /** `v` y `f`, los parámetros que declara cada sombreador; `kv` y `kf`, por lo que multiplican */
  const programa = (v: string, kv: string, f = '', kf = '1.0') => {
    const p = gl.createProgram()
    for (const [tipo, texto] of [
      [gl.VERTEX_SHADER, `layout(location=0) in vec3 p; layout(location=1) in vec2 u; layout(location=2) in vec4 c; ${v} out vec2 vu; out vec4 vc; void main() { vu = u; vc = c; gl_Position = vec4(p * ${kv}, 1.0); }`],
      [gl.FRAGMENT_SHADER, `uniform sampler2D t; ${f} in vec2 vu; in vec4 vc; out vec4 s; void main() { s = texture(t, vu) * vc * ${kf}; }`],
    ] as const) {
      const s = gl.createShader(tipo)!
      gl.shaderSource(s, `#version 300 es\nprecision highp float;\n${texto}`)
      gl.compileShader(s)
      gl.attachShader(p, s)
    }
    gl.linkProgram(p)
    for (const [i, nombre] of ['P', 'Q'].entries()) {
      const b = gl.getUniformBlockIndex(p, nombre)
      if (b !== gl.INVALID_INDEX) gl.uniformBlockBinding(p, b, i)
    }
    return p
  }
  const pNada = programa('', '1.0')
  const pOtro = programa('', '1.0', '', '0.99')
  const pBloque = programa('uniform P { vec4 k[16]; };', 'k[0].x')
  const pBloques = programa('uniform P { vec4 k[16]; };', 'k[0].x', 'uniform Q { vec4 q[16]; };', 'q[1].x')
  const pSueltos = programa('uniform vec4 k[16];', '(k[0].x + k[15].x * 0.0)')
  const pSueltos48 = programa('uniform vec4 k[48];', '(k[0].x + k[47].x * 0.0)')
  const texturas = Array.from({ length: TEXTURAS }, (_, k) => {
    const t = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, t)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 64, 64)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 64, 64, gl.RGBA, gl.UNSIGNED_BYTE, imagenTextura(k))
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    return t
  })
  const bv = gl.createBuffer()
  const bp = gl.createBuffer()
  const otro = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, bv)
  gl.bufferData(gl.ARRAY_BUFFER, imagenes[0], gl.STATIC_DRAW)
  for (const [i, n, tipo, normal, desp] of [
    [0, 3, gl.FLOAT, false, 0],
    [1, 2, gl.FLOAT, false, 12],
    [2, 4, gl.UNSIGNED_BYTE, true, 20],
  ] as const) {
    gl.enableVertexAttribArray(i)
    gl.vertexAttribPointer(i, n, tipo, normal, BYTES_VERTICE, desp)
  }
  gl.bindBuffer(gl.UNIFORM_BUFFER, bp)
  gl.bufferData(gl.UNIFORM_BUFFER, parametros, gl.STATIC_DRAW)
  const trozo = new Uint8Array((MB_DATOS << 20) / 16)
  const sueltos = gl.getUniformLocation(pSueltos, 'k')
  const sueltos48 = gl.getUniformLocation(pSueltos48, 'k')
  const bloque = (n: number, d: number) => gl.bindBufferRange(gl.UNIFORM_BUFFER, n, bp, d * PASO_PARAMETROS, PASO_PARAMETROS)
  const cambia: Record<Orden, [WebGLProgram, (d: number) => void]> = {
    nada: [pNada, () => {}],
    bloque: [pBloque, (d) => bloque(0, d)],
    bloques: [pBloques, (d) => (bloque(0, d), bloque(1, DIBUJOS - 1 - d))],
    sueltos: [pSueltos, (d) => gl.uniform4fv(sueltos, parametros, d * 64, 64)],
    sueltos48: [pSueltos48, (d) => gl.uniform4fv(sueltos48, parametros, (d % (DIBUJOS - 2)) * 64, 192)],
    textura: [pNada, (d) => gl.bindTexture(gl.TEXTURE_2D, texturas[d % TEXTURAS])],
    programa: [pNada, (d) => gl.useProgram(d & 1 ? pOtro : pNada)],
    mezcla: [pNada, (d) => (d & 1 ? gl.blendFunc(gl.ONE, gl.ONE) : gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA))],
    datos: [pNada, (d) => {
      if (d % (DIBUJOS / 16)) return
      gl.bindBuffer(gl.COPY_WRITE_BUFFER, otro)
      gl.bufferData(gl.COPY_WRITE_BUFFER, trozo, gl.STREAM_DRAW)
    }],
  }
  const r = {} as Record<Orden, MedidaDibujo>
  gl.enable(gl.BLEND)
  for (const o of ORDENES) {
    const [p, cada] = cambia[o]
    r[o] = await mide(
      () => {
        gl.useProgram(p)
        gl.clear(gl.COLOR_BUFFER_BIT)
        for (let d = 0; d < DIBUJOS; d++) {
          cada(d)
          gl.drawArrays(gl.TRIANGLES, d * POR_DIBUJO, POR_DIBUJO)
        }
      },
      () => lienzo.transferToImageBitmap().close(),
      () => acabaWebgl(gl),
      MS_ORDEN,
    )
  }
  const error = gl.getError()
  gl.getExtension('WEBGL_lose_context')?.loseContext()
  if (error) throw new Error(`error ${error}`)
  return r
}

/** Lo que usan de la biblioteca de Emscripten las funciones de `mejora.js`, que las busca como globales */
interface Mejora {
  $PuchiMejora: unknown
  puchi_mejora_antes(modo: number, w: number, h: number, sw: number, sh: number): number
  puchi_mejora_directa(textura: number, capas: number, x: number, y: number, ancho: number, alto: number): number
  puchi_mejora_pasar(fuerza: number): void
}

async function conFiltros(): Promise<number[]> {
  const lienzo = new OffscreenCanvas(ANCHO, ALTO)
  const gl = lienzo.getContext('webgl2', { antialias: false, alpha: false, depth: false })
  if (!gl) throw new Error('sin WebGL 2')
  const framebuffers: (WebGLFramebuffer | null)[] = [null]
  const global = globalThis as unknown as Record<string, unknown>
  let mejora: Mejora | null = null
  global.addToLibrary = (b: Mejora) => (mejora = b)
  global.GLctx = gl
  const texturas: (WebGLTexture | null)[] = [null, null]
  global.GL = { framebuffers, textures: texturas, getNewId: (t: unknown[]) => t.push(null) - 1 }
  global.err = (t: string) => {
    throw new Error(t)
  }
  // @ts-expect-error: es una biblioteca de Emscripten, sin tipos
  await import('../../nucleos/mejora/mejora.js')
  const m = mejora as Mejora | null
  if (!m) throw new Error('sin la mejora de la imagen')
  global.PuchiMejora = m.$PuchiMejora
  const r: number[] = []
  for (const [escala, modo] of FILTROS) {
    const w = ANCHO * escala
    const h = ALTO * escala
    // Una imagen con bordes y detalle, como la de un juego: donde no los hay, los filtros casi no trabajan
    const puntos = new Uint8Array(w * h * 4)
    for (let i = 0, y = 0; y < h; y++)
      for (let x = 0; x < w; x++, i += 4) {
        const cuadro = (((x + (y >> 1)) >> 5) ^ (y >> 5)) & 3
        const fino = cuadro === 1 ? ((x * 7 + y * 13) & 15) * 6 : 0
        puntos.set([cuadro * 60 + fino, 40 + (y & 127) + fino, 200 - cuadro * 50, 255], i)
      }
    const t = gl.createTexture()
    const f = gl.createFramebuffer()
    gl.bindTexture(gl.TEXTURE_2D, t)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, puntos)
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, f)
    gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0)
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null)
    gl.bindTexture(gl.TEXTURE_2D, null)
    texturas[1] = t
    const una = await mide(
      () => {
        m.puchi_mejora_antes(modo, w, h, SALIDA[0], SALIDA[1])
        // Como los núcleos: los filtros leen la imagen del juego de su textura. Sin filtros, se copia al lienzo
        if (m.puchi_mejora_directa(1, 0, 0, 0, w, h)) m.puchi_mejora_pasar(0.7)
        else {
          gl.bindFramebuffer(gl.READ_FRAMEBUFFER, f)
          gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST)
          gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null)
        }
      },
      () => lienzo.transferToImageBitmap().close(),
      () => acabaWebgl(gl),
      MS_FILTRO,
    )
    r.push(una.total)
    gl.deleteFramebuffer(f)
    gl.deleteTexture(t)
  }
  const error = gl.getError()
  gl.getExtension('WEBGL_lose_context')?.loseContext()
  if (error) throw new Error(`error ${error}`)
  return r
}

async function conWebgpu(): Promise<MedidasDibujo> {
  const gpu = (navigator as Navigator & { gpu?: GPU }).gpu
  if (!gpu) throw new Error('sin WebGPU')
  const adaptador = await gpu.requestAdapter()
  if (!adaptador) throw new Error('sin adaptador de WebGPU')
  const d = await adaptador.requestDevice()
  let error = ''
  d.addEventListener('uncapturederror', (e) => (error ||= (e as GPUUncapturedErrorEvent).error.message))
  const lienzo = new OffscreenCanvas(ANCHO, ALTO)
  const contexto = lienzo.getContext('webgpu') as unknown as GPUCanvasContext | null
  if (!contexto) throw new Error('sin lienzo de WebGPU')
  const formato = gpu.getPreferredCanvasFormat()
  contexto.configure({ device: d, format: formato, alphaMode: 'opaque' })
  const modulo = d.createShaderModule({
    code: `struct P { k: array<vec4f, 16> }
      @group(0) @binding(0) var<uniform> p: P;
      @group(1) @binding(0) var t: texture_2d<f32>;
      @group(1) @binding(1) var s: sampler;
      struct V { @builtin(position) pos: vec4f, @location(0) u: vec2f, @location(1) c: vec4f }
      @vertex fn v(@location(0) a: vec3f, @location(1) u: vec2f, @location(2) c: vec4f) -> V { return V(vec4f(a * p.k[0].x, 1.0), u, c); }
      @fragment fn f(i: V) -> @location(0) vec4f { return textureSample(t, s, i.u) * i.c; }`,
  })
  const g0 = d.createBindGroupLayout({ entries: [{ binding: 0, visibility: EN_VERTICES, buffer: { type: 'uniform', hasDynamicOffset: true, minBindingSize: 256 } }] })
  const g1 = d.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: EN_COLORES, texture: {} },
      { binding: 1, visibility: EN_COLORES, sampler: {} },
    ],
  })
  const layout = d.createPipelineLayout({ bindGroupLayouts: [g0, g1] })
  const tuberia = (format: GPUTextureFormat, blend: GPUBlendState | undefined, depthStencil?: GPUDepthStencilState) =>
    d.createRenderPipeline({
      layout,
      vertex: {
        module: modulo,
        entryPoint: 'v',
        buffers: [
          {
            arrayStride: BYTES_VERTICE,
            attributes: [
              { shaderLocation: 0, offset: 0, format: 'float32x3' },
              { shaderLocation: 1, offset: 12, format: 'float32x2' },
              { shaderLocation: 2, offset: 20, format: 'unorm8x4' },
            ],
          },
        ],
      },
      fragment: { module: modulo, entryPoint: 'f', targets: [{ format, blend }] },
      primitive: { topology: 'triangle-list' },
      depthStencil,
    })
  const mezcla = (srcFactor: GPUBlendFactor, dstFactor: GPUBlendFactor): GPUBlendState => ({ color: { srcFactor, dstFactor }, alpha: { srcFactor, dstFactor } })
  const tuberias = [undefined, mezcla('src-alpha', 'one-minus-src-alpha'), mezcla('one', 'one'), mezcla('dst', 'zero')].map((m) =>
    tuberia('rgba8unorm', m, { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less-equal' }),
  )
  const alLienzo = tuberia(formato, undefined)
  const bv = d.createBuffer({ size: imagenes[0].byteLength, usage: USO_VERTICES | USO_ESCRIBIR })
  const bp = d.createBuffer({ size: parametros.byteLength, usage: USO_PARAMETROS | USO_ESCRIBIR })
  const muestreador = d.createSampler({ magFilter: 'linear', minFilter: 'linear' })
  const grupoP = d.createBindGroup({ layout: g0, entries: [{ binding: 0, resource: { buffer: bp, size: 256 } }] })
  const grupo = (t: GPUTexture) =>
    d.createBindGroup({
      layout: g1,
      entries: [
        { binding: 0, resource: t.createView() },
        { binding: 1, resource: muestreador },
      ],
    })
  const grupos = Array.from({ length: TEXTURAS }, (_, k) => {
    const t = d.createTexture({ size: [64, 64], format: 'rgba8unorm', usage: TEXTURA_LEER | TEXTURA_ESCRIBIR })
    d.queue.writeTexture({ texture: t }, imagenTextura(k), { bytesPerRow: 256 }, [64, 64])
    return grupo(t)
  })
  const destino = (ancho: number, alto: number) => {
    const t = d.createTexture({ size: [ancho, alto], format: 'rgba8unorm', usage: TEXTURA_LEER | TEXTURA_DESTINO })
    const z = d.createTexture({ size: [ancho, alto], format: 'depth32float', usage: TEXTURA_DESTINO })
    return { grupo: grupo(t), color: t.createView(), z: z.createView() }
  }
  const grande = destino(ANCHO, ALTO)
  const pequenos = Array.from({ length: PEQUENOS }, () => destino(64, 64))
  const r = await lasTres((escena) =>
    mide(
      (n) => {
        d.queue.writeBuffer(bv, 0, imagenes[n & 1])
        d.queue.writeBuffer(bp, 0, parametros)
        const e = d.createCommandEncoder()
        const pasada = (a: typeof grande, loadOp: GPULoadOp) => {
          const p = e.beginRenderPass({
            colorAttachments: [{ view: a.color, loadOp, storeOp: 'store' }],
            depthStencilAttachment: { view: a.z, depthLoadOp: loadOp, depthClearValue: 1, depthStoreOp: 'store' },
          })
          p.setVertexBuffer(0, bv)
          return p
        }
        const dibuja = (p: GPURenderPassEncoder, k: number) => {
          p.setBindGroup(0, grupoP, [k * PASO_PARAMETROS])
          p.draw(POR_DIBUJO, 1, k * POR_DIBUJO)
        }
        let p = pasada(grande, 'clear')
        for (let k = 0; k < DIBUJOS; k++) {
          if (escena === 'destinos' && k % (DIBUJOS / DESTINOS) === 0) {
            p.end()
            p = pasada(pequenos[(k / (DIBUJOS / DESTINOS)) % PEQUENOS], 'clear')
            p.setPipeline(tuberias[0])
            p.setBindGroup(1, grupos[0])
            dibuja(p, k)
            p.end()
            p = pasada(grande, 'load')
            p.setPipeline(tuberias[(k >> 3) & 3])
          }
          if (!(k & 7)) p.setPipeline(tuberias[(k >> 3) & 3])
          if (!(k & 1)) p.setBindGroup(1, grupos[(k >> 1) % TEXTURAS])
          dibuja(p, k)
        }
        if (escena === 'capas') {
          p.setPipeline(tuberias[1])
          for (let k = 0; k < CAPAS; k++) {
            p.setBindGroup(1, grupos[k])
            p.draw(6, 1, VERTICES)
          }
        }
        p.end()
        const f = e.beginRenderPass({ colorAttachments: [{ view: contexto.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store' }] })
        f.setPipeline(alLienzo)
        f.setVertexBuffer(0, bv)
        f.setBindGroup(0, grupoP, [0])
        f.setBindGroup(1, grande.grupo)
        f.draw(6, 1, VERTICES)
        f.end()
        d.queue.submit([e.finish()])
      },
      () => lienzo.transferToImageBitmap().close(),
      () => d.queue.onSubmittedWorkDone(),
    ),
  )
  d.destroy()
  if (error) throw new Error(error)
  return r
}

self.onmessage = async (e: MessageEvent<{ puerto?: MessagePort } | 0>) => {
  const puerto = (e.data || undefined)?.puerto
  const fallos: string[] = []
  const prueba = async <T>(nombre: string, f: () => Promise<T>) => {
    try {
      return await f()
    } catch (e) {
      fallos.push(`${nombre}: ${(e as Error)?.message ?? e}`)
      return null
    }
  }
  // El envío, lo primero: es lo más corto y lo que hace falta ahora
  const dentro = await prueba('Envío', async () => {
    const m = await medirEnvios(() => new Worker(new URL('./pruebaEnvio.worker.ts', import.meta.url), { type: 'module' }), FORMAS_ENVIO, puerto)
    if (m.fallo) fallos.push(`Envío: ${m.fallo}`)
    return m.medidas
  })
  const r: ResultadoDibujo = { webgl: await prueba('WebGL', conWebgl), webgpu: await prueba('WebGPU', conWebgpu), filtros: await prueba('Filtros', conFiltros), ordenes: await prueba('Órdenes', conOrdenes), envios: { dentro } }
  if (fallos.length) r.fallo = fallos.join('; ').slice(0, 300)
  self.postMessage(r)
}
