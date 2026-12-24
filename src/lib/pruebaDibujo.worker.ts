/**
 * Prueba de dibujo (v0.134.0): la misma escena con WebGL 2 y con WebGPU, en un hilo como el del juego. Dice cuánto trabaja el hilo
 * para mandar cada imagen y cuántas salen por segundo sin esperar a la pantalla. Con esto se decide si compensa llevar el dibujo
 * de las consolas a WebGPU: aquí no hay una tarjeta gráfica como la del iPhone en la que medirlo.
 *
 * La escena se parece a una imagen de un juego de PlayStation 2 o de GameCube: 800 dibujos de 60 triángulos, con los vértices
 * nuevos en cada imagen, una textura cada dos dibujos, un bloque de parámetros por dibujo y cuatro mezclas distintas.
 */
const DIBUJOS = 800
const TRIANGULOS = 60
const TEXTURAS = 64
const ANCHO = 640
const ALTO = 448
const BYTES_VERTICE = 24
const PASO_PARAMETROS = 256
// Las banderas de WebGPU, por su número: TypeScript trae sus tipos, pero no estos nombres
const EN_VERTICES = 1
const EN_COLORES = 2
const USO_ESCRIBIR = 8
const USO_VERTICES = 32
const USO_PARAMETROS = 64
const TEXTURA_ESCRIBIR = 2
const TEXTURA_LEER = 4
const MS_CALENTAR = 700
const MS_MEDIR = 2500

export interface MedidaDibujo {
  /** Trabajo del hilo por imagen, en ms */
  hilo: number
  /** Imágenes por segundo, sin esperar a la pantalla */
  imagenes: number
}
export interface ResultadoDibujo {
  webgl: MedidaDibujo | null
  webgpu: MedidaDibujo | null
  /** Con las órdenes de dibujo grabadas una vez (render bundle), que WebGL no tiene */
  webgpuGrabado: MedidaDibujo | null
  /** Por qué no se ha podido */
  fallo?: string
}

const vertices = new Float32Array((DIBUJOS * TRIANGULOS * 3 * BYTES_VERTICE) / 4)
const colores = new Uint32Array(vertices.buffer)
const parametros = new Float32Array((DIBUJOS * PASO_PARAMETROS) / 4)

/** Los vértices y parámetros de la imagen `n`: lo que haría la consola, igual en las dos */
function prepara(n: number): void {
  let v = 0
  for (let d = 0; d < DIBUJOS; d++) {
    const x = ((d * 37) % 100) / 50 - 1
    const y = ((d * 61) % 100) / 50 - 1
    for (let t = 0; t < TRIANGULOS * 3; t++) {
      const a = t * 0.7 + n * 0.01
      vertices[v] = x + (t % 3 === 1 ? 0.05 : 0) + 0.02 * (a % 1)
      vertices[v + 1] = y + (t % 3 === 2 ? 0.05 : 0)
      vertices[v + 2] = 0.5
      vertices[v + 3] = (t % 3) * 0.5
      vertices[v + 4] = (t % 2) * 0.5
      colores[v + 5] = 0xff000000 | ((d * 7919) & 0xffffff)
      v += 6
    }
    parametros[(d * PASO_PARAMETROS) / 4] = 1 + (n % 7) * 0.001
  }
}

const imagenTextura = (k: number) => {
  const p = new Uint8Array(64 * 64 * 4)
  for (let i = 0; i < p.length; i += 4) p.set([(i + k * 40) & 255, (i >> 6) & 255, (k * 90) & 255, 255], i)
  return p
}

async function mide(imagen: (n: number) => void, espera: () => Promise<unknown>): Promise<MedidaDibujo> {
  let n = 0
  const tanda = async (ms: number): Promise<MedidaDibujo> => {
    let trabajo = 0
    const n0 = n
    const t0 = performance.now()
    while (performance.now() - t0 < ms) {
      prepara(n)
      const t = performance.now()
      imagen(n++)
      trabajo += performance.now() - t
      await espera()
    }
    return { hilo: trabajo / (n - n0), imagenes: ((n - n0) * 1000) / (performance.now() - t0) }
  }
  await tanda(MS_CALENTAR)
  return tanda(MS_MEDIR)
}

async function conWebgl(): Promise<MedidaDibujo> {
  const lienzo = new OffscreenCanvas(ANCHO, ALTO)
  const gl = lienzo.getContext('webgl2', { antialias: false, alpha: false })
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
  const texturas = Array.from({ length: TEXTURAS }, (_, k) => {
    const t = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, t)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 64, 64, 0, gl.RGBA, gl.UNSIGNED_BYTE, imagenTextura(k))
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    return t
  })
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
  gl.viewport(0, 0, ANCHO, ALTO)
  const mezclas = [
    [gl.ONE, gl.ZERO],
    [gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA],
    [gl.ONE, gl.ONE],
    [gl.DST_COLOR, gl.ZERO],
  ]
  const r = await mide(
    () => {
      gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STREAM_DRAW)
      gl.bindBuffer(gl.UNIFORM_BUFFER, bp)
      gl.bufferData(gl.UNIFORM_BUFFER, parametros, gl.STREAM_DRAW)
      gl.clear(gl.COLOR_BUFFER_BIT)
      for (let d = 0; d < DIBUJOS; d++) {
        if (!(d & 1)) gl.bindTexture(gl.TEXTURE_2D, texturas[(d >> 1) % TEXTURAS])
        if (!(d & 7)) {
          const m = mezclas[(d >> 3) & 3]
          if (m[1] === gl.ZERO && m[0] === gl.ONE) gl.disable(gl.BLEND)
          else {
            gl.enable(gl.BLEND)
            gl.blendFunc(m[0], m[1])
          }
        }
        gl.bindBufferRange(gl.UNIFORM_BUFFER, 0, bp, d * PASO_PARAMETROS, PASO_PARAMETROS)
        gl.drawArrays(gl.TRIANGLES, d * TRIANGULOS * 3, TRIANGULOS * 3)
      }
    },
    // Como la app: la imagen se saca del lienzo y se suelta. Una espera corta, para que salga
    async () => {
      const i = lienzo.transferToImageBitmap()
      const s = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)!
      gl.flush()
      const limite = performance.now() + 1000
      do await new Promise((x) => setTimeout(x, 0))
      while (gl.getSyncParameter(s, gl.SYNC_STATUS) !== gl.SIGNALED && performance.now() < limite)
      gl.deleteSync(s)
      i.close()
    },
  )
  gl.getExtension('WEBGL_lose_context')?.loseContext()
  return r
}

async function conWebgpu(grabado: boolean): Promise<MedidaDibujo> {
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
  const mezclas: (GPUBlendState | undefined)[] = [
    undefined,
    { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'zero' } },
    { color: { srcFactor: 'one', dstFactor: 'one' }, alpha: { srcFactor: 'one', dstFactor: 'one' } },
    { color: { srcFactor: 'dst', dstFactor: 'zero' }, alpha: { srcFactor: 'one', dstFactor: 'zero' } },
  ]
  const tuberias = mezclas.map((blend) =>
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
      fragment: { module: modulo, entryPoint: 'f', targets: [{ format: formato, blend }] },
      primitive: { topology: 'triangle-list' },
    }),
  )
  const bv = d.createBuffer({ size: vertices.byteLength, usage: USO_VERTICES | USO_ESCRIBIR })
  const bp = d.createBuffer({ size: parametros.byteLength, usage: USO_PARAMETROS | USO_ESCRIBIR })
  const muestreador = d.createSampler({ magFilter: 'linear', minFilter: 'linear' })
  const grupoP = d.createBindGroup({ layout: g0, entries: [{ binding: 0, resource: { buffer: bp, size: 256 } }] })
  const grupos = Array.from({ length: TEXTURAS }, (_, k) => {
    const t = d.createTexture({ size: [64, 64], format: 'rgba8unorm', usage: TEXTURA_LEER | TEXTURA_ESCRIBIR })
    d.queue.writeTexture({ texture: t }, imagenTextura(k), { bytesPerRow: 256 }, [64, 64])
    return d.createBindGroup({
      layout: g1,
      entries: [
        { binding: 0, resource: t.createView() },
        { binding: 1, resource: muestreador },
      ],
    })
  })
  const dibuja = (p: GPURenderPassEncoder | GPURenderBundleEncoder) => {
    p.setVertexBuffer(0, bv)
    for (let k = 0; k < DIBUJOS; k++) {
      if (!(k & 7)) p.setPipeline(tuberias[(k >> 3) & 3])
      if (!(k & 1)) p.setBindGroup(1, grupos[(k >> 1) % TEXTURAS])
      p.setBindGroup(0, grupoP, [k * PASO_PARAMETROS])
      p.draw(TRIANGULOS * 3, 1, k * TRIANGULOS * 3)
    }
  }
  let bundle: GPURenderBundle | null = null
  if (grabado) {
    const e = d.createRenderBundleEncoder({ colorFormats: [formato] })
    dibuja(e)
    bundle = e.finish()
  }
  const r = await mide(
    () => {
      d.queue.writeBuffer(bv, 0, vertices)
      d.queue.writeBuffer(bp, 0, parametros)
      const e = d.createCommandEncoder()
      const p = e.beginRenderPass({ colorAttachments: [{ view: contexto.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store' }] })
      if (bundle) p.executeBundles([bundle])
      else dibuja(p)
      p.end()
      d.queue.submit([e.finish()])
    },
    async () => {
      const i = lienzo.transferToImageBitmap()
      await d.queue.onSubmittedWorkDone()
      i.close()
    },
  )
  d.destroy()
  if (error) throw new Error(error)
  return r
}

self.onmessage = async () => {
  const fallos: string[] = []
  const prueba = async (nombre: string, f: () => Promise<MedidaDibujo>) => {
    try {
      return await f()
    } catch (e) {
      fallos.push(`${nombre}: ${(e as Error)?.message ?? e}`)
      return null
    }
  }
  const r: ResultadoDibujo = { webgl: await prueba('WebGL', conWebgl), webgpu: await prueba('WebGPU', () => conWebgpu(false)), webgpuGrabado: null }
  if (r.webgpu) r.webgpuGrabado = await prueba('WebGPU grabado', () => conWebgpu(true))
  if (fallos.length) r.fallo = fallos.join('; ').slice(0, 300)
  self.postMessage(r)
}
