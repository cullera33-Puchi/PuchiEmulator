/**
 * Prueba de envío (v0.156.0): lo que cuesta pasar una imagen de un hilo a otro, que solo se puede medir en el iPhone.
 *
 * En GameCube con el dibujo en otro hilo, la imagen sale de un hilo creado dentro del hilo del motor: sacarla del lienzo tarda
 * unos 0,3 ms y mandarla al motor, unos 2. En PlayStation 2, donde la manda el propio hilo del motor a la página, unos 0,5.
 * Este hilo hace de hilo de dibujo: pinta una imagen, espera a la tarjeta gráfica como los núcleos y la manda de varias formas,
 * y dice lo que tarda en sacarla y en mandarla. Quien la recibe mide lo que tarda en llegar.
 *
 * No importa nada: lo crea la página o un hilo, y un hilo creado dentro de otro tiene que valerse solo.
 */
type Forma = 'nada' | 'padre' | 'cuadro' | 'pagina'
type Pedido = { tipo: 'prepara'; ancho: number; alto: number; puerto?: MessagePort } | { tipo: 'manda'; forma: Forma }

const TRIANGULOS = 240
const ahora = () => performance.timeOrigin + performance.now()
const alPadre = (m: unknown, pasar: Transferable[] = []) => (self as unknown as Worker).postMessage(m, pasar)
const VideoFrameSuyo = (self as unknown as { VideoFrame?: new (origen: OffscreenCanvas, datos: { timestamp: number }) => Transferable & { close(): void } }).VideoFrame

let lienzo: OffscreenCanvas | null = null
let gl: WebGL2RenderingContext | null = null
let puerto: MessagePort | null = null
let giro: WebGLUniformLocation | null = null
let imagenes = 0
const punto = new Uint8Array(4)
/** Lo que falta por decir de la imagen que ha ido a la página: lo dice ella al recibirla */
let pendiente: { saca: number; envia: number } | null = null

function prepara(ancho: number, alto: number) {
  if (!lienzo) {
    lienzo = new OffscreenCanvas(ancho, alto)
    gl = lienzo.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false })
    if (!gl) return false
    const programa = gl.createProgram()!
    const pon = (tipo: number, texto: string) => {
      const s = gl!.createShader(tipo)!
      gl!.shaderSource(s, texto)
      gl!.compileShader(s)
      gl!.attachShader(programa, s)
    }
    pon(gl.VERTEX_SHADER, '#version 300 es\nin vec2 p; in vec3 c; uniform float giro; out vec3 v;\nvoid main() { float s = sin(giro), k = cos(giro); gl_Position = vec4(p.x * k - p.y * s, p.x * s + p.y * k, 0.0, 1.0); v = c; }')
    pon(gl.FRAGMENT_SHADER, '#version 300 es\nprecision mediump float; in vec3 v; out vec4 o;\nvoid main() { o = vec4(v, 1.0); }')
    gl.bindAttribLocation(programa, 0, 'p')
    gl.bindAttribLocation(programa, 1, 'c')
    gl.linkProgram(programa)
    gl.useProgram(programa)
    giro = gl.getUniformLocation(programa, 'giro')
    // Triángulos de colores por toda la imagen: que no sea una imagen lisa
    const v = new Float32Array(TRIANGULOS * 3 * 5)
    for (let i = 0; i < TRIANGULOS * 3; i++) {
      const t = Math.floor(i / 3)
      const x = ((t * 37) % 100) / 50 - 1
      const y = ((t * 61) % 100) / 50 - 1
      v.set([x + (i % 3 === 1 ? 0.25 : 0), y + (i % 3 === 2 ? 0.25 : 0), (t % 7) / 6, (t % 5) / 4, (t % 3) / 2], i * 5)
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 20, 0)
    gl.enableVertexAttribArray(1)
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 20, 8)
  }
  if (!gl) return false
  lienzo.width = ancho
  lienzo.height = alto
  gl.viewport(0, 0, ancho, alto)
  return true
}

function manda(forma: Forma) {
  if (!lienzo || !gl) return alPadre({ tipo: 'enviado', fallo: 'sin WebGL 2' })
  imagenes++
  gl.clearColor(0.1, 0.1, ((imagenes * 7) % 100) / 100, 1)
  gl.clear(gl.COLOR_BUFFER_BIT)
  gl.uniform1f(giro, imagenes / 40)
  gl.drawArrays(gl.TRIANGLES, 0, TRIANGULOS * 3)
  // Como los núcleos: la tarjeta gráfica acaba antes de sacar la imagen
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, punto)
  const a = performance.now()
  let imagen: (Transferable & { close(): void }) | null = null
  try {
    if (forma === 'cuadro') {
      if (!VideoFrameSuyo) return alPadre({ tipo: 'enviado', fallo: 'sin VideoFrame' })
      imagen = new VideoFrameSuyo(lienzo, { timestamp: imagenes })
    } else {
      imagen = lienzo.transferToImageBitmap()
    }
  } catch (e) {
    return alPadre({ tipo: 'enviado', fallo: String((e as Error)?.message ?? e).slice(0, 80) })
  }
  const b = performance.now()
  const hora = ahora()
  if (forma === 'nada') alPadre({ tipo: 'imagen', hora })
  else if (forma === 'pagina' && puerto) puerto.postMessage({ tipo: 'imagen', imagen, hora }, [imagen])
  else alPadre({ tipo: 'imagen', imagen, hora }, [imagen])
  const medida = { saca: b - a, envia: performance.now() - b }
  if (forma === 'nada') imagen.close()
  if (forma === 'pagina' && puerto) pendiente = medida
  else alPadre({ tipo: 'enviado', ...medida })
}

self.onmessage = (e: MessageEvent<Pedido>) => {
  const p = e.data
  if (p.tipo === 'manda') return manda(p.forma)
  if (p.puerto) {
    puerto = p.puerto
    puerto.onmessage = (r: MessageEvent<{ llega: number }>) => {
      if (pendiente) alPadre({ tipo: 'enviado', ...pendiente, llega: r.data.llega })
      pendiente = null
    }
  }
  alPadre({ tipo: 'listo', webgl: prepara(p.ancho, p.alto), cuadro: !!VideoFrameSuyo, pagina: !!puerto })
}
