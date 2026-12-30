import type { IndicePsx } from '../lib/packsPsx'
import { MS_REPETIR } from './imagenRepetida'
import { BYTES_BLOQUE, DETALLE, PAGINAS, TexturasPsx, type FotoTexturas, type SitiosPsx, type SumasPsx } from './texturasPsx'

/**
 * El dibujo de la PlayStation, otra vez, con WebGL 2 (v0.103.0): a más resolución que la consola y, si el juego tiene un
 * pack, con sus texturas en HD. El dibujo por software de siempre sigue debajo y es el que manda para el juego: aquí solo
 * se repite, para enseñarlo, lo que apunta el núcleo en cada fotograma (nucleos/psx/Hd.h).
 *
 * Dos copias de la memoria de vídeo (1024 x 512 puntos de 16 bits): `vram`, tal cual, de donde salen las texturas y las
 * paletas; y `fb`, en color y a `escala` veces más puntos, donde se dibuja. Lo que envía el juego va a las dos. Lo
 * dibujado solo está en `fb` hasta que el juego lo usa como textura: entonces pasa a `vram`, por cuadros de 16 x 16.
 */
const ANCHO = 1024
const ALTO = 512
/** Cuadros de 16 x 16 en los que se lleva la cuenta de lo que solo está en `fb` */
const CX = ANCHO / 16
const CY = ALTO / 16
const EN_FB = 1
const EN_VRAM = 2
const BYTES_VERTICE = 24
const VERTICES = 16384
/** Tramos de un lote: lo normal, lo que resta con puntos opacos (dos pasadas) y lo que solo resta */
const NORMAL = 0
const RESTA = 1
const SOLO_RESTA = 2
const TRAMOS = 512
/** Envíos que esperan a que alguien los lea, como mucho */
const PENDIENTES = 64

const LISTA = 1
const ENVIO = 2
const COPIA = 3
const TODO = 4
const PANTALLA = 5
/** Puntos de la imagen que se manda a la pantalla, como mucho */
const MAX_PUNTOS = 1280 * 960
/** Texturas en HD: capas de 256 x 256 puntos de la consola, con 16 bloques de 64 x 64 cada una. A x4, 128 MB */
const CAPAS = 32
const CAPAS_AL_ABRIR = 8
/** Partes de la muestra con la que se comprueba que la imagen sale como la de siempre (v0.107.0; por partes, v0.109.0) */
export const MUESTRA = [20, 15] as const
/** Paletas que se miran con cada muestra (v0.112.0) */
const PALETAS_MUESTRA = 4
/** Hojas para llevar datos a `vram` (v0.112.0), de 1 MB cada una. Con una o dos basta */
const MAX_HOJAS = 6

const VS = `#version 300 es
layout(location=0) in vec2 pos;
layout(location=1) in vec4 col;
layout(location=2) in vec2 uv;
layout(location=3) in uvec4 lim;
layout(location=4) in uvec2 pag;
layout(location=5) in uvec4 ven;
out vec3 v_col;
out vec2 v_uv;
flat out uvec4 v_lim;
flat out uvec2 v_pag;
flat out uvec4 v_ven;
flat out uint v_hd;
void main() {
  gl_Position = vec4(pos.x / 512.0 - 1.0, pos.y / 256.0 - 1.0, 0.0, 1.0);
  v_col = col.rgb;
  v_uv = uv;
  v_lim = lim;
  v_pag = pag;
  v_ven = ven;
  v_hd = uint(col.a * 255.0 + 0.5);
}`

/**
 * De la dirección de un punto de la textura a su color de 16 bits o, con un pack, al de su imagen en HD: `tabla` dice en
 * qué sitio de `hd` está cada bloque de 64 x 64 de cada página. En `hd`, alfa 0 es transparente, 128 es un punto
 * semitransparente si el dibujo lo es, y 255, uno opaco
 */
const sombreador = (conHd: boolean) => `#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;
precision highp sampler2DArray;
uniform usampler2D vram;
uniform usampler2D tabla;
uniform sampler2DArray hd;
uniform int paso;
in vec3 v_col;
in vec2 v_uv;
flat in uvec4 v_lim;
flat in uvec2 v_pag;
flat in uvec4 v_ven;
flat in uint v_hd;
out vec4 sale;
void main() {
  uint p = v_pag.x;
  vec3 c = v_col;
  bool semi = (p & 1024u) != 0u;
  if ((p & 512u) != 0u) {
    ivec2 t0 = clamp(ivec2(floor(v_uv)), ivec2(v_lim.xy), ivec2(v_lim.zw));
    ivec2 t = t0 & 255;
    ivec2 m = ivec2(v_ven.xy) * 8;
    t = (t & ~m) | ((ivec2(v_ven.zw) * 8) & m);
    vec3 x;
    bool marcado;
    ${
      conHd
        ? `uint q = v_hd == 0u ? 0u : texelFetch(tabla, ivec2((t.y >> 6) * 4 + (t.x >> 6), int(v_hd) - 1), 0).r;
    if (q != 0u) {
      q -= 1u;
      vec2 b = vec2(t & ~63);
      vec2 p = vec2(t & 63) + clamp(v_uv - vec2(t0), 0.0, 1.0);
      const float medio = 0.5 / ${DETALLE}.0;
      vec2 a = vec2(medio), z = vec2(64.0 - medio);
      // Sin suavizar con lo que hay fuera del trozo que usa la pieza
      if (v_ven.x == 0u && v_ven.y == 0u) {
        a = max(a, vec2(v_lim.xy) - b + medio);
        z = min(z, vec2(v_lim.zw) + 1.0 - b - medio);
      }
      p = clamp(p, a, z);
      vec4 h = textureLod(hd, vec3((vec2(q & 3u, (q >> 2) & 3u) * 64.0 + p) / 256.0, float(q >> 4)), 0.0);
      if (h.a < 0.25) discard;
      x = h.rgb;
      marcado = h.a < 0.75;
    } else`
        : ''
    } {
    int modo = int((p >> 5) & 3u);
    ivec2 b = ivec2(int(p & 15u) * 64, int((p >> 4) & 1u) * 256 + t.y);
    uint w;
    if (modo == 2) w = texelFetch(vram, ivec2((b.x + t.x) & 1023, b.y), 0).r;
    else {
      int s = 2 - modo;
      uint q = texelFetch(vram, ivec2((b.x + (t.x >> s)) & 1023, b.y), 0).r;
      uint i = modo == 0 ? (q >> uint((t.x & 3) * 4)) & 15u : (q >> uint((t.x & 1) * 8)) & 255u;
      w = texelFetch(vram, ivec2((int(v_pag.y & 63u) * 16 + int(i)) & 1023, int(v_pag.y >> 6)), 0).r;
    }
    if (w == 0u) discard;
    x = vec3(uvec3(w, w >> 5, w >> 10) & 31u) / 31.0;
    marcado = w >= 0x8000u;
    }
    if (paso == 3 && !marcado) discard;
    c = (p & 256u) != 0u ? x : min(x * v_col * (255.0 / 128.0), 1.0);
    semi = semi && marcado;
  }
  else if (paso == 3) discard;
  uint mezcla = (p >> 11) & 3u;
  if (paso == 1 && semi) discard;
  if (paso == 2 && !semi) discard;
  if (!semi) sale = vec4(c, 0.0);
  else if (mezcla == 0u) sale = vec4(c * 0.5, 0.5);
  else if (mezcla == 3u) sale = vec4(c * 0.25, 1.0);
  else sale = vec4(c, 1.0);
}`

/** Un rectángulo entero, en puntos del destino */
const VS_CAJA = `#version 300 es
uniform vec4 caja;
uniform vec2 destino;
void main() {
  vec2 q = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  gl_Position = vec4((caja.xy + q * caja.zw) / destino * 2.0 - 1.0, 0.0, 1.0);
}`

/** Un trozo de una imagen, tal cual, en otra del mismo tipo. `desde` es lo que hay del destino al origen */
const copiaTal = (entera: boolean) => `#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;
uniform ${entera ? 'usampler2D vram' : 'sampler2D fb'};
uniform ivec2 desde;
out ${entera ? 'uvec4' : 'vec4'} sale;
void main() { sale = texelFetch(${entera ? 'vram' : 'fb'}, ivec2(gl_FragCoord.xy) + desde, 0); }`

/** De `vram` a `fb`. El bit de arriba va en el alfa, para que lo que no se dibuja vuelva igual; lo dibujado lo deja a 0 */
const FS_SUBE = `#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;
uniform usampler2D vram;
uniform int escala;
uniform int soloMascara;
out vec4 sale;
void main() {
  uint w = texelFetch(vram, ivec2(gl_FragCoord.xy) / escala, 0).r;
  if (soloMascara == 1 && w < 0x8000u) discard;
  sale = vec4(vec3(uvec3(w, w >> 5, w >> 10) & 31u) / 31.0, float(w >> 15));
}`

/** De `fb` a `vram`: el punto del centro */
const FS_BAJA = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D fb;
uniform int escala;
out uvec4 sale;
void main() {
  vec4 p = texelFetch(fb, ivec2(gl_FragCoord.xy) * escala + escala / 2, 0);
  uvec3 c = uvec3(p.rgb * 31.0 + 0.5);
  sale = uvec4(c.r | (c.g << 5) | (c.b << 10) | (p.a > 0.5 ? 0x8000u : 0u), 0u, 0u, 1u);
}`

/** A la pantalla, con la primera fila arriba. En color de 24 bits (vídeos), directamente de `vram` */
const FS_PANTALLA = `#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;
uniform sampler2D fb;
uniform usampler2D vram;
uniform int factor;
uniform int color24;
uniform ivec2 origen;
uniform ivec2 caja0;
uniform int alto;
out vec4 sale;
int octeto(int x, int y) {
  uint w = texelFetch(vram, ivec2((origen.x + (x >> 1)) & 1023, y), 0).r;
  return int((x & 1) == 0 ? w & 255u : w >> 8);
}
void main() {
  ivec2 p = ivec2(gl_FragCoord.x, alto - 1 - int(gl_FragCoord.y)) - caja0;
  if (color24 != 0) {
    ivec2 q = p / factor;
    int y = (origen.y + q.y) & 511;
    sale = vec4(vec3(octeto(q.x * 3, y), octeto(q.x * 3 + 1, y), octeto(q.x * 3 + 2, y)) / 255.0, 1.0);
    return;
  }
  sale = vec4(texture(fb, (vec2(origen) + (vec2(p) + 0.5) / float(factor)) / vec2(1024.0, 512.0)).rgb, 1.0);
}`

type Imagen = [WebGLTexture, WebGLFramebuffer]
interface Foto {
  fb: Imagen
  vram: Imagen
  espejo: Uint16Array
  estado: Uint8Array
  fino: Uint8Array
  ajeno: Uint8Array
  registros: number[]
  hd?: FotoTexturas
  /** Los puntos protegidos (E6), solo en los juegos que los usan */
  plantilla?: WebGLRenderbuffer
}

const s11 = (v: number) => (v << 21) >> 21

export class DibujoPsx {
  readonly lienzo: OffscreenCanvas
  readonly escala: number
  private readonly gl: WebGL2RenderingContext
  private readonly texVram: WebGLTexture
  private readonly texFb: WebGLTexture
  private readonly fboVram: WebGLFramebuffer
  private readonly fboFb: WebGLFramebuffer
  private readonly filtrada: WebGLSampler
  /** Para copiar de un sitio a otro de la misma memoria: se hacen la primera vez que hacen falta */
  private copiaFb: Imagen | null = null
  private copiaVram: Imagen | null = null
  private fotos: (Foto | undefined)[] = []
  private pDibujo: WebGLProgram
  private readonly pSube: WebGLProgram
  private readonly pBaja: WebGLProgram
  /** Copias tal cual, de `fb` y de `vram` */
  private readonly pCopias: WebGLProgram[]
  private readonly pPantalla: WebGLProgram
  private readonly uniformes = new Map<WebGLProgram, Record<string, WebGLUniformLocation | null>>()
  private readonly buf: WebGLBuffer
  /** La memoria de vídeo sin lo dibujado: para las paletas y las sumas. Con un pack está en la memoria del núcleo, que las hace */
  private readonly sumas: SumasPsx | null
  private readonly propio: Uint16Array | null
  get espejo(): Uint16Array {
    return this.propio ?? this.sumas!.espejo()
  }
  /** Texturas en HD (v0.104.0) */
  private hd: TexturasPsx | null = null
  private texHd: WebGLTexture | null = null
  /** La tabla de dónde está cada textura, varias veces: cada cambio va a la siguiente, por lo mismo que en `subir` */
  private tablas: WebGLTexture[] = []
  private tabla = 0
  /**
   * Cada cuadro de 16 x 16: 0, igual en `vram` y en `fb`; EN_FB, lo último está en `fb`; EN_VRAM, en `vram`. Casi todo lo
   * que envía el juego son texturas, que nunca hacen falta en `fb`, y casi nada de lo dibujado se usa como textura: cada
   * paso de una a otra corta el dibujo, y en la tarjeta gráfica del iPhone eso cuesta más que dibujar
   */
  private readonly estado = new Uint8Array(CX * CY)
  /** 1, el cuadro tiene en `fb` algo dibujado con más detalle del que cabe en `vram` */
  private readonly fino = new Uint8Array(CX * CY)
  /** 1, lo que hay de verdad en el cuadro lo ha dibujado el juego y no está en `espejo` (v0.139.0) */
  private readonly ajeno = new Uint8Array(CX * CY)
  /** 1, dibujar otra vez en el cuadro no cambia ninguna cuenta mientras siga en EN_FB (v0.139.0) */
  private readonly firme = new Uint8Array(CX * CY)
  /** 1, puede haber algo solo en `fb` en ese trozo de 64 x 256, como las páginas de texturas (v0.139.0) */
  private readonly quizas = new Uint8Array(32)
  private readonly u32 = new Uint32Array((VERTICES * BYTES_VERTICE) / 4)
  private n = 0
  /** Los tramos del lote: de qué son y en qué vértice empiezan (v0.139.0) */
  private readonly tipos = new Uint8Array(TRAMOS)
  private readonly desde = new Uint32Array(TRAMOS)
  private nTramos = 0
  /** Lo que ocupa cada pieza del tramo que resta en dos pasadas */
  private readonly cajas = new Int16Array(256 * 4)
  private nCajas = 0
  /** Registros E1 a E6 */
  private e1 = 0
  private ventana = 0
  private x0 = 0
  private y0 = 0
  private x1 = 0
  private y1 = 0
  private dx = 0
  private dy = 0
  /** E6: 1, lo que se dibuja queda protegido; 2, lo protegido no se pisa */
  private mascara = 0
  private plantilla = false
  /** El juego mira alguna vez lo protegido: hay que llevar también el de las texturas y los envíos */
  private comprueba = false
  /** Hay una imagen nueva en el lienzo */
  nueva = false
  /** Desde que se abrió, para el registro */
  dibujos = 0
  piezas = 0

  constructor(escala: number, lienzo = new OffscreenCanvas(320, 240), sumas: SumasPsx | null = null) {
    this.escala = escala
    this.sumas = sumas
    this.propio = sumas ? null : new Uint16Array(ANCHO * ALTO)
    this.lienzo = lienzo
    const gl = lienzo.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' }) as WebGL2RenderingContext | null
    if (!gl) throw new Error('Sin WebGL 2')
    this.gl = gl
    ;[this.texVram, this.fboVram] = this.textura(gl.R16UI, ANCHO, ALTO)
    ;[this.texFb, this.fboFb] = this.textura(gl.RGBA8, ANCHO * escala, ALTO * escala)
    this.filtrada = gl.createSampler()!
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.samplerParameteri(this.filtrada, k, gl.LINEAR)
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.samplerParameteri(this.filtrada, k, gl.REPEAT)
    this.pDibujo = this.programa(VS, sombreador(false), ['vram', 'paso'])
    this.pSube = this.programa(VS_CAJA, FS_SUBE, ['vram', 'escala', 'soloMascara', 'caja', 'destino'])
    this.pBaja = this.programa(VS_CAJA, FS_BAJA, ['fb', 'escala', 'caja', 'destino'])
    this.pCopias = [this.programa(VS_CAJA, copiaTal(false), ['fb', 'desde', 'caja', 'destino']), this.programa(VS_CAJA, copiaTal(true), ['vram', 'desde', 'caja', 'destino'])]
    this.pPantalla = this.programa(VS_CAJA, FS_PANTALLA, ['fb', 'vram', 'factor', 'caja', 'destino', 'color24', 'origen', 'caja0', 'alto'])
    // Se quedan puestos: los demás programas no leen vértices (v0.139.0)
    this.buf = gl.createBuffer()!
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf)
    gl.vertexAttribPointer(0, 2, gl.SHORT, false, BYTES_VERTICE, 0)
    gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, true, BYTES_VERTICE, 4)
    gl.vertexAttribPointer(2, 2, gl.SHORT, false, BYTES_VERTICE, 8)
    gl.vertexAttribIPointer(3, 4, gl.UNSIGNED_BYTE, BYTES_VERTICE, 12)
    gl.vertexAttribIPointer(4, 2, gl.UNSIGNED_SHORT, BYTES_VERTICE, 16)
    gl.vertexAttribIPointer(5, 4, gl.UNSIGNED_BYTE, BYTES_VERTICE, 20)
    for (let i = 0; i < 6; i++) gl.enableVertexAttribArray(i)
    gl.disable(gl.DEPTH_TEST)
    gl.disable(gl.DITHER)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    // Solo lo mira la pantalla: los demás programas leen `fb` punto a punto
    gl.bindSampler(1, this.filtrada)
    gl.blendFuncSeparate(gl.ONE, gl.SRC_ALPHA, gl.ZERO, gl.ZERO)
    // Lo que es de toda la pieza va igual en todos sus vértices. Por defecto manda el último, y en el iPhone (ANGLE con
    // Metal) eso cuesta un programa de cálculo por dibujo, que hace los índices al revés (v0.139.0)
    const primero = gl.getExtension('WEBGL_provoking_vertex') as { FIRST_VERTEX_CONVENTION_WEBGL: number; provokingVertexWEBGL(modo: number): void } | null
    primero?.provokingVertexWEBGL(primero.FIRST_VERTEX_CONVENTION_WEBGL)
    this.empezada = true
  }
  private empezada = false

  // ---- Lo que hay puesto en WebGL (v0.139.0): solo se manda lo que cambia ----

  /** Lo que cambia algo por su cuenta llama a `olvidar` al acabar; `undefined`, no se sabe */
  private aqui: WebGLFramebuffer | null | undefined = undefined
  private vistaW = 0
  private vistaH = 0
  private recorta = -1
  private tijera = [-1, -1, -1, -1]
  private mezclado = -1
  private restando = -1
  private puesto: WebGLProgram | null = null
  private activa = -1
  private readonly unidades: (WebGLTexture | undefined)[] = [undefined, undefined]

  private olvidar(): void {
    this.aqui = undefined
    this.vistaW = this.vistaH = 0
    this.recorta = this.mezclado = this.restando = this.activa = this.tijera[0] = -1
    this.puesto = null
    this.unidades[0] = this.unidades[1] = undefined
  }

  private en(f: WebGLFramebuffer | null, w: number, h: number): void {
    const gl = this.gl
    if (this.aqui !== f) gl.bindFramebuffer(gl.FRAMEBUFFER, (this.aqui = f))
    if (this.vistaW !== w || this.vistaH !== h) gl.viewport(0, 0, (this.vistaW = w), (this.vistaH = h))
  }

  private sinRecorte(): void {
    if (this.recorta !== 0) this.gl.disable(this.gl.SCISSOR_TEST)
    this.recorta = 0
  }

  private recortar(x: number, y: number, w: number, h: number): void {
    const { gl, tijera: t } = this
    if (this.recorta !== 1) gl.enable(gl.SCISSOR_TEST)
    this.recorta = 1
    if (t[0] === x && t[1] === y && t[2] === w && t[3] === h) return
    gl.scissor((t[0] = x), (t[1] = y), (t[2] = w), (t[3] = h))
  }

  private mezclar(si: number): void {
    const gl = this.gl
    if (this.mezclado !== si) (si ? gl.enable : gl.disable).call(gl, gl.BLEND)
    this.mezclado = si
  }

  private usar(p: WebGLProgram): void {
    if (this.puesto !== p) this.gl.useProgram((this.puesto = p))
  }

  private activar(u: number): void {
    if (this.activa !== u) this.gl.activeTexture(this.gl.TEXTURE0 + (this.activa = u))
  }

  /** `t` en la unidad 0 (lo que se lee de `vram`) o en la 1 (de `fb`). La otra no la mira el programa que se va a usar */
  private leerDe(u: 0 | 1, t: WebGLTexture): void {
    if (this.unidades[u] === t) return
    this.activar(u)
    this.gl.bindTexture(this.gl.TEXTURE_2D, (this.unidades[u] = t))
  }

  private readonly valores = new Map<WebGLUniformLocation, number[]>()
  /** Un parámetro de uno, dos o cuatro números. `real`, con decimales */
  private poner(p: WebGLProgram, nombre: string, real: boolean, a: number, b = 0, c = 0, d = 0, cuantos = 1): void {
    const u = this.uniformes.get(p)![nombre]
    if (!u) return
    let v = this.valores.get(u)
    if (!v) this.valores.set(u, (v = [NaN, 0, 0, 0]))
    else if (v[0] === a && v[1] === b && v[2] === c && v[3] === d) return
    v[0] = a
    v[1] = b
    v[2] = c
    v[3] = d
    const gl = this.gl
    this.usar(p)
    if (cuantos === 4) gl.uniform4f(u, a, b, c, d)
    else if (cuantos === 2) (real ? gl.uniform2f : gl.uniform2i).call(gl, u, a, b)
    else gl.uniform1i(u, a)
  }

  /** Lo que hay que borrar al cerrar */
  private readonly texturasMias = new Set<WebGLTexture>()
  private readonly plantillas: (WebGLRenderbuffer | null)[] = []
  private mia(t: WebGLTexture): WebGLTexture {
    this.texturasMias.add(t)
    return t
  }

  private textura(formato: number, w: number, h: number): Imagen {
    const gl = this.gl
    const t = this.mia(gl.createTexture()!)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, t)
    gl.texStorage2D(gl.TEXTURE_2D, 1, formato, w, h)
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST)
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE)
    const f = gl.createFramebuffer()!
    gl.bindFramebuffer(gl.FRAMEBUFFER, f)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0)
    // Sin tarjeta gráfica (el iPhone la retira cuando quiere, también a mitad de un fotograma) nada está completo, y no es
    // un fallo: `Nucleo.mirarTarjeta` sigue con otra en el siguiente. Al empezar sí, para que no se quede con una perdida (v0.112.0)
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE && !(this.empezada && gl.isContextLost())) throw new Error('La tarjeta gráfica no puede con esa resolución')
    if (this.empezada) this.olvidar()
    return [t, f]
  }

  private programa(vs: string, fs: string, nombres: string[]): WebGLProgram {
    const gl = this.gl
    const p = gl.createProgram()!
    for (const [tipo, texto] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
      const s = gl.createShader(tipo)!
      gl.shaderSource(s, texto)
      gl.compileShader(s)
      gl.attachShader(p, s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'sombreador')
    }
    gl.linkProgram(p)
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'programa')
    this.uniformes.set(p, Object.fromEntries(nombres.map((n) => [n, gl.getUniformLocation(p, n)])))
    gl.useProgram(p)
    const u = this.uniformes.get(p)!
    if (u.vram) gl.uniform1i(u.vram, 0)
    if (u.fb) gl.uniform1i(u.fb, 1)
    if (u.escala) gl.uniform1i(u.escala, this.escala)
    if (this.empezada) this.olvidar()
    return p
  }

  /**
   * Pone un pack de texturas en HD (v0.104.0). Quien lo pone mira `texturas.siguiente()`, prepara esas imágenes y las da
   * con `texturas.llega()`. Cada capa son 4 MB de la tarjeta gráfica: empieza con pocas y crece hasta `maximo` (v0.108.0)
   */
  ponerPack(ind: IndicePsx, maximo = CAPAS): TexturasPsx {
    if (!this.sumas) throw new Error('Este núcleo no sabe sumar las texturas')
    const gl = this.gl
    let capas = CAPAS_AL_ABRIR
    this.texHd = this.atlas(capas)
    gl.activeTexture(gl.TEXTURE3)
    this.tablas = Array.from({ length: 8 }, () => {
      const t = this.mia(gl.createTexture()!)
      gl.bindTexture(gl.TEXTURE_2D, t)
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R16UI, 16, PAGINAS)
      for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST)
      return t
    })
    if (gl.getError() === gl.OUT_OF_MEMORY) throw new Error('No hay memoria para las texturas en HD')
    this.pDibujo = this.programa(VS, sombreador(true), ['vram', 'paso', 'hd', 'tabla'])
    const u = this.uniformes.get(this.pDibujo)!
    gl.uniform1i(u.hd, 2)
    gl.uniform1i(u.tabla, 3)
    this.olvidar()
    const trozo = 64 * DETALLE
    const sitios: SitiosPsx = {
      get cuantos() {
        return capas * 16
      },
      maximo: maximo * 16,
      crecer: () => {
        // Lo que está por dibujar lleva la de antes
        this.vaciar()
        if (!this.crecerAtlas(capas, capas * 2)) {
          sitios.maximo = capas * 16
          this.olvidar()
          return false
        }
        capas *= 2
        this.mbPack = capas * 4
        this.olvidar()
        return true
      },
      vaciar: () => this.vaciar(),
      poner: (sitio, datos) => {
        this.activar(2)
        gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, (sitio & 3) * trozo, ((sitio >> 2) & 3) * trozo, sitio >> 4, trozo, trozo, 1, gl.RGBA, gl.UNSIGNED_BYTE, datos.subarray(0, BYTES_BLOQUE))
      },
    }
    this.mbPack = capas * 4
    this.hd = new TexturasPsx(ind, this.sumas, sitios)
    return this.hd
  }

  /** Lo que ocupan las texturas del pack en la tarjeta gráfica, para el registro */
  mbPack = 0

  private atlas(capas: number): WebGLTexture {
    const gl = this.gl
    const t = this.mia(gl.createTexture()!)
    gl.activeTexture(gl.TEXTURE2)
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, t)
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, 256 * DETALLE, 256 * DETALLE, capas)
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, gl.LINEAR)
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, gl.CLAMP_TO_EDGE)
    return t
  }

  /** Otra más grande con lo que había. Sin memoria, se queda la de antes */
  private crecerAtlas(capas: number, otras: number): boolean {
    const gl = this.gl
    const antes = this.texHd
    while (gl.getError() !== gl.NO_ERROR && !gl.isContextLost());
    const t = this.atlas(otras)
    if (gl.getError() !== gl.NO_ERROR) {
      gl.deleteTexture(t)
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, antes)
      return false
    }
    const f = gl.createFramebuffer()
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, f)
    for (let i = 0; i < capas; i++) {
      gl.framebufferTextureLayer(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, antes, 0, i)
      gl.copyTexSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, 0, 0, 256 * DETALLE, 256 * DETALLE)
    }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null)
    gl.deleteFramebuffer(f)
    gl.deleteTexture(antes)
    this.texHd = t
    return true
  }

  /** Sin las texturas del pack desde el fotograma siguiente, que tiene que empezar con la memoria de vídeo entera (v0.107.0) */
  quitarPack(): void {
    const gl = this.gl
    this.hd = null
    for (const f of this.fotos) if (f) f.hd = undefined
    gl.deleteTexture(this.texHd)
    for (const t of this.tablas) gl.deleteTexture(t)
    this.texHd = null
    this.tablas = []
    this.pDibujo = this.programa(VS, sombreador(false), ['vram', 'paso'])
  }

  /** Lo que ha apuntado el núcleo en un fotograma */
  leer(d: Uint32Array, igual = false): void {
    this.igual = igual
    if (!igual) this.otraImagen = true
    // Entre un fotograma y otro el navegador se lleva la imagen: mejor no fiarse de cómo deja el contexto
    this.olvidar()
    this.hd?.empezar()
    this.cuentas.fill(0)
    for (let i = 0; i < d.length; ) {
      const tipo = d[i] & 255
      const n = d[i] >>> 8
      const q = d.subarray(i + 1, i + 1 + n)
      if (tipo !== PANTALLA) this.sumar(tipo, q)
      if (tipo === LISTA) this.lista(q)
      else if (tipo === ENVIO) this.envio(q)
      else if (tipo === COPIA) this.copia(q)
      else if (tipo === TODO) this.todo(q)
      else if (tipo === PANTALLA) this.pantalla(q)
      i += n + 1
    }
    this.vaciar()
  }

  // ---- La memoria de vídeo ----

  private todo(q: Uint32Array): void {
    this.sinRepetir()
    this.sustos++
    this.n = this.nTramos = this.nPendientes = 0
    this.tarde = false
    this.esperan.fill(0)
    this.espejo.set(new Uint16Array(q.buffer, q.byteOffset + 32, ANCHO * ALTO))
    this.subir(0, 0, ANCHO, ALTO, this.espejo)
    this.estado.fill(EN_VRAM)
    for (const c of [this.fino, this.ajeno, this.firme, this.quizas]) c.fill(0)
    // Lo protegido de antes no vale (v0.105.0); lo de ahora sale de `vram` al subirlo
    this.desproteger(0, 0, ANCHO, ALTO)
    if (this.hd) {
      this.hd.todo()
      this.hd.recuperar(q.subarray(8 + (ANCHO * ALTO) / 2))
    }
    for (let i = 1; i < 7; i++) this.registro(q[i])
  }

  /**
   * Datos a `vram`, por una hoja y dibujando (v0.112.0). En Xenogears, las paletas del personaje y de la brújula acababan
   * en el iPhone con un trozo de la textura que se mandaba detrás. Es lo que sale si lo que se sube directamente a `vram`
   * se adelanta a una copia que ya estaba pedida. Un dibujo espera su turno, y el sitio de la hoja no se vuelve a usar
   * hasta que la tarjeta gráfica ha acabado con él
   */
  private subir(x: number, y: number, w: number, h: number, datos: Uint16Array): void {
    if (!this.cabe(w, h)) this.otraHoja()
    this.aHoja(w, h, datos)
    this.tal(true, this.hoja!.imagen[0], this.fboVram, 1, this.sx, this.sy, x, y, w, h)
  }
  private hojas: { imagen: Imagen; acaba: WebGLSync | null }[] = []
  private hoja: { imagen: Imagen; acaba: WebGLSync | null } | null = null
  /** Por filas: dónde va lo siguiente y lo más alto de la fila */
  private hojaX = 0
  private hojaY = 0
  private hojaAlto = 0
  /** Dónde ha quedado lo último */
  private sx = 0
  private sy = 0

  private cabe(w: number, h: number): boolean {
    return !!this.hoja && (this.hojaX + w > ANCHO ? this.hojaY + this.hojaAlto : this.hojaY) + h <= ALTO
  }

  private aHoja(w: number, h: number, datos: Uint16Array): void {
    const gl = this.gl
    if (this.hojaX + w > ANCHO) {
      this.hojaY += this.hojaAlto
      this.hojaX = this.hojaAlto = 0
    }
    this.sx = this.hojaX
    this.sy = this.hojaY
    this.hojaX += w
    this.hojaAlto = Math.max(this.hojaAlto, h)
    this.leerDe(0, this.hoja!.imagen[0])
    this.activar(0)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, this.sx, this.sy, w, h, gl.RED_INTEGER, gl.UNSIGNED_SHORT, datos)
  }

  private otraHoja(): void {
    const gl = this.gl
    if (this.hoja) this.hoja.acaba = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
    let libre = this.hojas.find((h) => h !== this.hoja && h.acaba && gl.getSyncParameter(h.acaba, gl.SYNC_STATUS) === gl.SIGNALED)
    if (!libre && this.hojas.length >= MAX_HOJAS) {
      // No debería pasar: son varias veces la memoria de vídeo en un momento
      gl.finish()
      libre = this.hojas.find((h) => h !== this.hoja)
    }
    if (libre) {
      gl.deleteSync(libre.acaba)
      libre.acaba = null
    } else this.hojas.push((libre = { imagen: this.textura(gl.R16UI, ANCHO, ALTO), acaba: null }))
    this.hoja = libre
    this.hojaX = this.hojaY = this.hojaAlto = 0
  }

  // Lo que manda el juego espera en `espejo` a que alguien lo lea (v0.139.0): subirlo corta el dibujo, y así va todo junto
  // y lo que se vuelve a mandar igual no se sube. Un cuadro que espera está siempre en EN_VRAM

  /** x, y, ancho y alto de cada trozo */
  private readonly pendientes = new Int16Array(PENDIENTES * 4)
  private nPendientes = 0
  /** Cuadros con algo que espera */
  private readonly esperan = new Uint8Array(CX * CY)
  private readonly sitios = new Int16Array(PENDIENTES * 2)
  private paquete = new Uint16Array(4096)

  private aplazar(x: number, y: number, w: number, h: number): void {
    const p = this.pendientes
    if (this.n) this.tarde = true
    const cx1 = (x + w - 1) >> 4
    for (let cy = y >> 4; cy <= (y + h - 1) >> 4; cy++) this.esperan.fill(1, cy * CX + (x >> 4), cy * CX + cx1 + 1)
    // Pegado al anterior o encima, con él: los juegos mandan las cosas a tiras
    if (this.nPendientes) {
      const k = (this.nPendientes - 1) * 4
      const [a, b, c, d] = [p[k], p[k + 1], p[k + 2], p[k + 3]]
      if (a === x && c === w && y <= b + d && y + h >= b) {
        p[k + 1] = Math.min(b, y)
        p[k + 3] = Math.max(b + d, y + h) - p[k + 1]
        return
      }
      if (b === y && d === h && x <= a + c && x + w >= a) {
        p[k] = Math.min(a, x)
        p[k + 2] = Math.max(a + c, x + w) - p[k]
        return
      }
    }
    if (this.nPendientes === PENDIENTES) {
      this.subirPendientes()
      // Este también espera
      for (let cy = y >> 4; cy <= (y + h - 1) >> 4; cy++) this.esperan.fill(1, cy * CX + (x >> 4), cy * CX + cx1 + 1)
    }
    p.set([x, y, w, h], this.nPendientes++ * 4)
  }

  /** Antes de leer `vram`. Lo que está por dibujar va antes: contaba con lo que había */
  private subirPendientes(): void {
    if (!this.nPendientes) return
    this.vaciar()
    this.subirYa()
  }

  /** Antes de empezar a dibujar en `fb`, si no hay nada por dibujar de antes de esos envíos: a mitad, cortarían el dibujo */
  private adelantarPendientes(): void {
    if (this.nPendientes && !this.tarde && this.aqui !== this.fboFb) this.subirYa()
  }
  /** Alguno de los que esperan llegó con piezas por dibujar */
  private tarde = false

  private subirYa(): void {
    const n = this.nPendientes
    if (!n) return
    this.nPendientes = 0
    this.tarde = false
    this.esperan.fill(0)
    const { pendientes: p, sitios, espejo } = this
    const dibujar = (i: number, hasta: number) => {
      for (; i < hasta; i++) this.tal(true, this.hoja!.imagen[0], this.fboVram, 1, sitios[i * 2], sitios[i * 2 + 1], p[i * 4], p[i * 4 + 1], p[i * 4 + 2], p[i * 4 + 3])
    }
    let hechos = 0
    for (let i = 0; i < n; i++) {
      const [x, y, w, h] = p.subarray(i * 4, i * 4 + 4)
      if (!this.cabe(w, h)) {
        dibujar(hechos, i)
        hechos = i
        this.otraHoja()
      }
      if (this.paquete.length < w * h) this.paquete = new Uint16Array(w * h)
      for (let j = 0; j < h; j++) {
        const o = (y + j) * ANCHO + x
        if (w > 16) this.paquete.set(espejo.subarray(o, o + w), j * w)
        else for (let k = 0; k < w; k++) this.paquete[j * w + k] = espejo[o + k]
      }
      // Justo lo que ocupa: hay navegadores que copian entero lo que se les da
      this.aHoja(w, h, this.paquete.subarray(0, w * h))
      sitios[i * 2] = this.sx
      sitios[i * 2 + 1] = this.sy
    }
    dibujar(hechos, n)
  }

  private porSubir(x: number, y: number, w: number, h: number): boolean {
    return this.nPendientes > 0 && this.hayEn(this.esperan, 1, x, y, w, h)
  }

  private caja(p: WebGLProgram, f: WebGLFramebuffer | null, w: number, h: number, x: number, y: number, cw: number, ch: number): void {
    const gl = this.gl
    this.en(f, w, h)
    this.sinRecorte()
    this.mezclar(0)
    this.usar(p)
    this.poner(p, 'caja', true, x, y, cw, ch, 4)
    this.poner(p, 'destino', true, w, h, 0, 0, 2)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }

  private aFb(x: number, y: number, w: number, h: number): void {
    const gl = this.gl
    const s = this.escala
    this.leerDe(0, this.texVram)
    this.poner(this.pSube, 'soloMascara', false, 0)
    this.caja(this.pSube, this.fboFb, ANCHO * s, ALTO * s, x * s, y * s, w * s, h * s)
    if (!this.comprueba) return
    // Lo que llega ya protegido (el bit de arriba de cada punto)
    this.desproteger(x, y, w, h)
    this.poner(this.pSube, 'soloMascara', false, 1)
    gl.colorMask(false, false, false, false)
    gl.enable(gl.STENCIL_TEST)
    gl.stencilFunc(gl.ALWAYS, 1, 1)
    this.caja(this.pSube, this.fboFb, ANCHO * s, ALTO * s, x * s, y * s, w * s, h * s)
    gl.disable(gl.STENCIL_TEST)
    gl.colorMask(true, true, true, true)
  }

  /**
   * Los puntos protegidos (E6), en la plantilla de `fb`: pocos juegos lo usan, y solo se crea si uno lo pide. Lo de
   * antes de pedirlo no se sabe, y se da por no protegido
   */
  private ponerPlantilla(): void {
    if (!this.mascara || this.plantilla) {
      this.comprueba ||= this.plantilla && (this.mascara & 2) !== 0
      return
    }
    const gl = this.gl
    const b = gl.createRenderbuffer()
    this.plantillas.push(b)
    gl.bindRenderbuffer(gl.RENDERBUFFER, b)
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH24_STENCIL8, ANCHO * this.escala, ALTO * this.escala)
    this.en(this.fboFb, ANCHO * this.escala, ALTO * this.escala)
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, b)
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE)
    this.plantilla = true
    this.comprueba = (this.mascara & 2) !== 0
    this.desproteger(0, 0, ANCHO, ALTO)
  }

  private desproteger(x: number, y: number, w: number, h: number): void {
    if (!this.plantilla) return
    const gl = this.gl
    const s = this.escala
    this.en(this.fboFb, ANCHO * s, ALTO * s)
    this.recortar(x * s, y * s, w * s, h * s)
    gl.clearStencil(0)
    gl.clear(gl.STENCIL_BUFFER_BIT)
  }

  /**
   * Los cuadros de esa zona que estén en `estado`, por rectángulos. Con `tapado`, los que se van a tapar enteros no hacen
   * falta. Quedan iguales en los dos sitios
   */
  private cuadros(x: number, y: number, w: number, h: number, estado: number, tapado: boolean): number[][] {
    const cx0 = x >> 4
    const cx1 = Math.min(CX - 1, (x + w - 1) >> 4)
    const cy1 = Math.min(CY - 1, (y + h - 1) >> 4)
    const salen: number[][] = []
    let abiertos: number[][] = []
    for (let cy = y >> 4; cy <= cy1; cy++) {
      const fila: number[][] = []
      for (let cx = cx0; cx <= cx1; cx++) {
        const k = cy * CX + cx
        if (this.estado[k] !== estado) continue
        this.estado[k] = 0
        if (tapado && cx * 16 >= x && cx * 16 + 16 <= x + w && cy * 16 >= y && cy * 16 + 16 <= y + h) continue
        const u = fila[fila.length - 1]
        if (u && u[2] === cx) u[2] = cx + 1
        else fila.push([cx, cy, cx + 1, cy + 1])
      }
      // Seguidos hacia abajo con el mismo ancho, en el mismo rectángulo
      abiertos = fila.map((f) => {
        const a = abiertos.find((a) => a[0] === f[0] && a[2] === f[2])
        if (a) {
          a[3] = f[3]
          return a
        }
        salen.push(f)
        return f
      })
    }
    return salen
  }

  /** Lo dibujado en esa zona, a `vram` */
  private bajar(x: number, y: number, w: number, h: number, tapado = false): void {
    // Lo normal es que en las páginas de texturas no se haya dibujado nunca
    let quizas = 0
    for (let f = y >> 8; f <= Math.min(1, (y + h - 1) >> 8); f++) for (let c = x >> 6; c <= Math.min(15, (x + w - 1) >> 6); c++) quizas |= this.quizas[f * 16 + c]
    if (!quizas || !this.hayEn(this.estado, EN_FB, x, y, w, h)) return
    this.bajadas++
    const l = this.cuadros(x, y, w, h, EN_FB, tapado)
    if (!l.length) return
    this.vaciar()
    this.leerDe(1, this.texFb)
    for (const [a, b, c, d] of l) this.caja(this.pBaja, this.fboVram, ANCHO, ALTO, a * 16, b * 16, (c - a) * 16, (d - b) * 16)
  }
  private bajadas = 0

  /** Lo que está solo en `vram` de esa zona, a `fb`. Lo que hay por dibujar no lo pisa: si no, ya estaría en `fb` */
  private alzar(x: number, y: number, w: number, h: number, tapado = false): void {
    if (!this.hayEn(this.estado, EN_VRAM, x, y, w, h)) return
    // También con otros que esperan: lo que está por dibujar puede ser de antes de que el juego mandara eso
    this.subirPendientes()
    for (const [a, b, c, d] of this.cuadros(x, y, w, h, EN_VRAM, tapado)) {
      this.aFb(a * 16, b * 16, (c - a) * 16, (d - b) * 16)
      for (let cy = b; cy < d; cy++) this.fino.fill(0, cy * CX + a, cy * CX + c)
    }
  }

  private hayEn(cuadros: Uint8Array, valor: number, x: number, y: number, w: number, h: number): boolean {
    const cx0 = x >> 4
    const cx1 = Math.min(CX - 1, (x + w - 1) >> 4)
    const cy1 = Math.min(CY - 1, (y + h - 1) >> 4)
    for (let cy = y >> 4; cy <= cy1; cy++) for (let k = cy * CX + cx0; k <= cy * CX + cx1; k++) if (cuadros[k] === valor) return true
    return false
  }

  /** La zona de la pieza dentro de la de dibujo */
  private zx0 = 0
  private zy0 = 0
  private zx1 = -1
  private zy1 = -1

  /**
   * Se va a dibujar en esa zona (dentro de la de dibujo): lo que haya que subir a `fb` va debajo de la pieza. True si no
   * hace falta `ensuciar` después: ya se había dibujado en todos sus cuadros (v0.139.0)
   */
  private debajo(x0: number, y0: number, x1: number, y1: number): boolean {
    this.zx0 = x0 = Math.max(x0, this.x0)
    this.zy0 = y0 = Math.max(y0, this.y0)
    this.zx1 = x1 = Math.min(x1, this.x1)
    this.zy1 = y1 = Math.min(y1, this.y1)
    if (x1 < x0 || y1 < y0) return true
    const { estado, firme } = this
    const cx0 = x0 >> 4
    const cx1 = x1 >> 4
    for (let cy = y0 >> 4; cy <= y1 >> 4; cy++)
      for (let k = cy * CX + cx0; k <= cy * CX + cx1; k++)
        if (estado[k] !== EN_FB || !firme[k]) {
          this.alzar(x0, y0, x1 - x0 + 1, y1 - y0 + 1)
          return false
        }
    return true
  }

  /**
   * La pieza, ya en el lote: lo último de esa zona queda en `fb`. Después de `preparar` (v0.105.0), que baja su textura: si
   * la pieza lee la misma zona en la que dibuja, la bajada la daba por igual en los dos sitios
   */
  private ensuciar(): void {
    const { zx0: x0, zy0: y0, zx1: x1, zy1: y1, estado, fino, ajeno, firme, quizas, hd } = this
    if (x1 < x0 || y1 < y0) return
    hd?.dibujado(x0, y0, x1 - x0 + 1, y1 - y0 + 1)
    // Con algo del pack al lado, la siguiente pieza lo tiene que mirar otra vez
    const quieto = hd?.quedaEnvio(x0, y0, x1 - x0 + 1, y1 - y0 + 1) ? 0 : 1
    for (let cy = y0 >> 4; cy <= y1 >> 4; cy++)
      for (let k = cy * CX + (x0 >> 4); k <= cy * CX + (x1 >> 4); k++) {
        estado[k] = EN_FB
        fino[k] = ajeno[k] = 1
        firme[k] = quieto
      }
    for (let f = y0 >> 8; f <= y1 >> 8; f++) for (let c = x0 >> 6; c <= x1 >> 6; c++) quizas[f * 16 + c] = 1
  }

  /** Esa zona de `vram` acaba de cambiar. Donde había algo con más detalle y solo se tapa una parte, se sube ya lo justo */
  private cambiada(x: number, y: number, w: number, h: number): void {
    let resto = false
    const cx1 = Math.min(CX - 1, (x + w - 1) >> 4)
    const cy1 = Math.min(CY - 1, (y + h - 1) >> 4)
    for (let cy = y >> 4; cy <= cy1; cy++)
      for (let cx = x >> 4; cx <= cx1; cx++) {
        const k = cy * CX + cx
        const entero = cx * 16 >= x && cx * 16 + 16 <= x + w && cy * 16 >= y && cy * 16 + 16 <= y + h
        if (this.fino[k] && !entero && this.estado[k] === 0) resto = true
        else {
          this.estado[k] = EN_VRAM
          this.fino[k] = 0
        }
      }
    if (!resto) return
    this.subirPendientes()
    this.aFb(x, y, w, h)
  }

  /** Lo que hay en esa zona es lo de `espejo` (en los cuadros que tapa enteros) o, con `si`, algo dibujado (v0.139.0) */
  private deQuien(x: number, y: number, w: number, h: number, si: boolean): void {
    const cx1 = Math.min(CX - 1, (x + w - 1) >> 4)
    const cy1 = Math.min(CY - 1, (y + h - 1) >> 4)
    for (let cy = y >> 4; cy <= cy1; cy++)
      for (let cx = x >> 4; cx <= cx1; cx++) {
        const k = cy * CX + cx
        this.firme[k] = 0
        if (si) this.ajeno[k] = 1
        else if (cx * 16 >= x && cx * 16 + 16 <= x + w && cy * 16 >= y && cy * 16 + 16 <= y + h) this.ajeno[k] = 0
      }
  }

  /** El juego manda lo que ya había. Xenogears envía la misma paleta en cada imagen, a mitad del dibujo (v0.139.0) */
  private yaEsta(x: number, y: number, w: number, h: number, d: Uint16Array): boolean {
    if (this.hayEn(this.ajeno, 1, x, y, w, h)) return false
    const espejo = this.espejo
    for (let j = 0, i = 0; j < h; j++) for (let o = (y + j) * ANCHO + x, fin = o + w; o < fin; o++, i++) if (espejo[o] !== d[i]) return false
    return true
  }

  private iguales = 0
  private envio(q: Uint32Array): void {
    this.cuentas[0xa0]++
    if (this.comprueba) this.vaciar()
    const x = q[0] & 0xffff
    const y = q[0] >>> 16
    const w = q[1] & 0xffff
    const h = q[1] >>> 16
    const p = new Uint16Array(q.buffer, q.byteOffset + 16, w * h)
    // Puede dar la vuelta por abajo
    const h1 = Math.min(h, ALTO - y)
    for (const [yy, hh, de] of [[y, h1, 0], [0, h - h1, h1]]) {
      if (hh <= 0) continue
      const trozo = p.subarray(de * w, (de + hh) * w)
      // Uno de cada tantos se sube de todas formas: lo que se estropeara en la tarjeta gráfica no se queda así
      if (!this.comprueba && this.yaEsta(x, yy, w, hh, trozo) && ++this.iguales % 61) {
        if (!this.hd || (hh === h && this.hd.yaEnviado(x, y, w, h, q[3], q[2]))) continue
      } else {
        this.bajar(x, yy, w, hh, true)
        const espejo = this.espejo
        for (let i = 0; i < hh; i++) espejo.set(trozo.subarray(i * w, (i + 1) * w), (yy + i) * ANCHO + x)
        this.aplazar(x, yy, w, hh)
        this.cambiada(x, yy, w, hh)
        this.deQuien(x, yy, w, hh, false)
        // Con los protegidos a la vista, nada espera: subirlo después partiría un lote, y cada lote cuenta con los de antes
        if (this.comprueba) this.subirYa()
      }
      if (hh < h) this.hd?.cambia(x, yy, w, hh)
      else this.hd?.envio(x, y, w, h, q[3], q[2])
    }
  }

  private copia(q: Uint32Array): void {
    this.cuentas[0x80]++
    this.sustos++
    this.vaciar()
    this.subirPendientes()
    const sx = q[0] & 1023
    const sy = (q[0] >>> 16) & 511
    const dx = q[1] & 1023
    const dy = (q[1] >>> 16) & 511
    const ancho = (((q[2] & 0xffff) - 1) & 1023) + 1
    const alto = (((q[2] >>> 16) - 1) & 511) + 1
    // Puede dar la vuelta por la derecha y por abajo, en el origen y en el destino (v0.105.0): por trozos
    for (let y = 0, h = 0; y < alto; y += h) {
      const [ay, by] = [(sy + y) & 511, (dy + y) & 511]
      h = Math.min(alto - y, ALTO - ay, ALTO - by)
      for (let x = 0, w = 0; x < ancho; x += w) {
        const [ax, bx] = [(sx + x) & 1023, (dx + x) & 1023]
        w = Math.min(ancho - x, ANCHO - ax, ANCHO - bx)
        this.copiaTrozo(ax, ay, bx, by, w, h)
      }
    }
  }
  /** Copias que ha pedido el juego y veces que ha llegado la memoria entera, para que `VigiaDibujo` mire más */
  sustos = 0

  private copiaTrozo(sx: number, sy: number, dx: number, dy: number, w: number, h: number): void {
    // Si lo que se copia tiene más detalle en `fb`, también allí
    const fina = this.hayEn(this.fino, 1, sx, sy, w, h)
    const ajeno = this.hayEn(this.ajeno, 1, sx, sy, w, h)
    this.bajar(sx, sy, w, h)
    this.bajar(dx, dy, w, h, !fina)
    const gl = this.gl
    // Por otra textura: el origen y el destino están en la misma
    const pasa = (entera: boolean, de: Imagen, por: Imagen, k: number) => {
      this.tal(entera, de[0], por[1], k, sx, sy, sx, sy, w, h)
      this.tal(entera, por[0], de[1], k, sx, sy, dx, dy, w, h)
    }
    this.copiaVram ??= this.textura(gl.R16UI, ANCHO, ALTO)
    pasa(true, [this.texVram, this.fboVram], this.copiaVram, 1)
    if (fina) {
      this.alzar(sx, sy, w, h)
      this.alzar(dx, dy, w, h)
      this.desproteger(dx, dy, w, h)
      this.copiaFb ??= this.textura(gl.RGBA8, ANCHO * this.escala, ALTO * this.escala)
      pasa(false, [this.texFb, this.fboFb], this.copiaFb, this.escala)
      for (let cy = dy >> 4; cy <= (dy + h - 1) >> 4; cy++) this.fino.fill(1, cy * CX + (dx >> 4), cy * CX + ((dx + w - 1) >> 4) + 1)
    } else this.cambiada(dx, dy, w, h)
    this.deQuien(dx, dy, w, h, ajeno)
    const espejo = this.espejo
    const filas = Array.from({ length: h }, (_, i) => espejo.slice((sy + i) * ANCHO + sx, (sy + i) * ANCHO + sx + w))
    filas.forEach((f, i) => espejo.set(f, (dy + i) * ANCHO + dx))
    this.hd?.copia(sx, sy, dx, dy, w, h)
  }

  /**
   * Un trozo de una imagen en otra, dibujando (v0.110.0; `entera`, de `vram`) y no con `blitFramebuffer`: en el iPhone, lo que se dibujaba
   * encima justo después de copiar no llegaba a verse. Xenogears oscurece así la escena en su menú, y salía sin oscurecer
   */
  private tal(entera: boolean, de: WebGLTexture, a: WebGLFramebuffer, k: number, sx: number, sy: number, dx: number, dy: number, w: number, h: number): void {
    const p = this.pCopias[entera ? 1 : 0]
    this.leerDe(entera ? 0 : 1, de)
    this.poner(p, 'desde', false, (sx - dx) * k, (sy - dy) * k, 0, 0, 2)
    this.caja(p, a, ANCHO * k, ALTO * k, dx * k, dy * k, w * k, h * k)
  }

  // ---- Órdenes de dibujo ----

  private registro(v: number): void {
    switch (v >>> 24) {
      case 0xe1:
        this.e1 = v & 0xffffff
        break
      case 0xe2:
        // máscara x, máscara y, desplazamiento x, desplazamiento y, un octeto cada uno
        this.ventana = (v & 31) | (((v >> 5) & 31) << 8) | (((v >> 10) & 31) << 16) | (((v >> 15) & 31) << 24)
        break
      case 0xe3:
        // Los juegos la repiten sin cambiarla. Con los protegidos a la vista cada lote cuenta con los de antes
        if (!this.comprueba && (v & 1023) === this.x0 && ((v >> 10) & 511) === this.y0) break
        this.vaciar()
        this.x0 = v & 1023
        this.y0 = (v >> 10) & 511
        break
      case 0xe4:
        if (!this.comprueba && (v & 1023) === this.x1 && ((v >> 10) & 511) === this.y1) break
        this.vaciar()
        this.x1 = v & 1023
        this.y1 = (v >> 10) & 511
        break
      case 0xe5:
        this.dx = s11(v)
        this.dy = s11(v >> 11)
        break
      case 0xe6:
        if ((v & 3) === this.mascara) break
        this.vaciar()
        this.mascara = v & 3
        this.ponerPlantilla()
        if (this.comprueba) this.subirYa()
    }
  }

  private lista(d: Uint32Array): void {
    for (let i = 0; i < d.length; ) {
      const v = d[i]
      const c = v >>> 24
      this.cuentas[c]++
      if (c >= 0x20 && c < 0x40) i += this.poligono(d, i, c)
      else if (c >= 0x60 && c < 0x80) i += this.rectangulo(d, i, c)
      else if (c >= 0x40 && c < 0x60) i += this.linea(d, i, c)
      else if (c === 0x02) {
        this.relleno(d, i)
        i += 3
      } else {
        if (c >= 0xe1 && c < 0xe7) this.registro(v)
        i++
      }
    }
  }

  private relleno(d: Uint32Array, i: number): void {
    this.vaciar()
    const x = d[i + 1] & 0x3f0
    const y = (d[i + 1] >>> 16) & 511
    const w = ((d[i + 2] & 1023) + 15) & ~15
    const h = (d[i + 2] >>> 16) & 511
    // Puede dar la vuelta por la derecha y por abajo (v0.105.0)
    for (const [yy, hh] of [[y, Math.min(h, ALTO - y)], [0, y + h - ALTO]]) for (const [xx, ww] of [[x, Math.min(w, ANCHO - x)], [0, x + w - ANCHO]]) if (ww > 0 && hh > 0) this.rellenar(xx, yy, ww, hh, d[i])
  }

  private rellenar(x: number, y: number, w: number, h: number, color24: number): void {
    const gl = this.gl
    const s = this.escala
    const r = (color24 >> 3) & 31
    const g = (color24 >> 11) & 31
    const b = (color24 >> 19) & 31
    // Lo que se tapa ya no espera
    if (this.porSubir(x, y, w, h)) this.subirPendientes()
    this.adelantarPendientes()
    // Solo en `fb`: si algo de ahí se usa como textura, bajará
    this.alzar(x, y, w, h, true)
    for (let cy = y >> 4; cy <= (y + h - 1) >> 4; cy++) this.estado.fill(EN_FB, cy * CX + (x >> 4), cy * CX + ((x + w - 1) >> 4) + 1)
    for (let f = y >> 8; f <= (y + h - 1) >> 8; f++) this.quizas.fill(1, f * 16 + (x >> 6), f * 16 + ((x + w - 1) >> 6) + 1)
    this.deQuien(x, y, w, h, false)
    this.desproteger(x, y, w, h)
    this.en(this.fboFb, ANCHO * s, ALTO * s)
    this.recortar(x * s, y * s, w * s, h * s)
    gl.clearColor(r / 31, g / 31, b / 31, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    const color = r | (g << 5) | (b << 10)
    const espejo = this.espejo
    for (let k = 0; k < h; k++) espejo.fill(color, (y + k) * ANCHO + x, (y + k) * ANCHO + x + w)
    this.hd?.cambia(x, y, w, h)
  }

  /** Lo que se va a leer de `vram`, al día */
  private paraLeer(x: number, y: number, w: number, h: number): void {
    if (this.porSubir(x, y, w, h)) this.subirPendientes()
    this.bajar(x, y, w, h)
  }

  /** Ningún color opaco en la paleta: todos llevan el bit de arriba o son transparentes */
  private sinOpacos(modo: number, clut: number): boolean {
    const x = (clut & 63) * 16
    const y = (clut >> 6) & 511
    const n = modo ? 256 : 16
    // Lo dibujado no está en `espejo`
    if (x + n > ANCHO || this.hayEn(this.ajeno, 1, x, y, n, 1)) return false
    const espejo = this.espejo
    for (let k = y * ANCHO + x, fin = k + n; k < fin; k++) if (espejo[k] && espejo[k] < 0x8000) return false
    return true
  }

  /**
   * Antes de cada pieza: sitio en el lote, la mezcla que toca y, si usa algo dibujado como textura, que esté en `vram`.
   * Devuelve su fila de texturas en HD, o 0
   */
  private preparar(xa: number, ya: number, xb: number, yb: number, mezcla: number, semi: boolean, textura: number, clut: number, u0: number, v0: number, u1: number, v1: number): number {
    let hd = 0
    const resta = semi && mezcla === 2
    let tipo = resta ? SOLO_RESTA : NORMAL
    if (textura >= 0) {
      const modo = Math.min(2, (textura >> 7) & 3)
      const s = 2 - modo
      const px = (textura & 15) * 64
      const py = ((textura >> 4) & 1) * 256
      if (this.ventana) {
        u0 = v0 = 0
        u1 = v1 = 255
      }
      const x = (px + (u0 >> s)) & 1023
      const w = (u1 >> s) - (u0 >> s) + 1
      this.paraLeer(x, py + v0, w, v1 - v0 + 1)
      // Las últimas páginas y paletas siguen por la izquierda (v0.105.0)
      if (x + w > ANCHO) this.paraLeer(0, py + v0, x + w - ANCHO, v1 - v0 + 1)
      if (modo < 2) {
        const cx = (clut & 63) * 16
        const cy = (clut >> 6) & 511
        const cw = modo ? 256 : 16
        this.paraLeer(cx, cy, cw, 1)
        this.paletas[this.nPaletas++ & 63] = clut
        if (cx + cw > ANCHO) this.paraLeer(0, cy, cx + cw - ANCHO, 1)
      }
      if (this.hd) hd = this.hd.fila(textura, clut, u0, v0, u1, v1)
      if (resta && (modo === 2 || (hd && this.hd!.conOpacos) || !this.sinOpacos(modo, clut))) tipo = RESTA
    }
    // Con los protegidos a la vista, todo lo que resta va como lo que lleva opacos
    if (resta && this.comprueba) tipo = RESTA
    if (this.n + 6 > VERTICES || this.nTramos === TRAMOS) this.vaciar()
    let otro = !this.nTramos || this.tipos[this.nTramos - 1] !== tipo
    if (tipo === RESTA) {
      // La resta va en dos pasadas (lo opaco de las texturas y lo que resta): lo que se pisa, en tramos distintos
      const c = this.cajas
      if (this.nCajas === 256) otro = true
      if (!otro && textura >= 0)
        for (let k = this.nCajas * 4 - 4; k >= 0; k -= 4)
          if (xa <= c[k + 2] && xb >= c[k] && ya <= c[k + 3] && yb >= c[k + 1]) {
            otro = true
            break
          }
      if (otro) this.nCajas = 0
      const k = this.nCajas++ * 4
      c[k] = xa
      c[k + 1] = ya
      c[k + 2] = xb
      c[k + 3] = yb
    }
    if (otro) {
      this.tipos[this.nTramos] = tipo
      this.desde[this.nTramos++] = this.n
    }
    return hd
  }

  /** `sitio`, x e y en 16 bits; `color`, con la fila de texturas en HD arriba; `pag`, la página y la paleta */
  private vertice(sitio: number, color: number, uv: number, lim: number, pag: number): void {
    const u = this.u32
    const q = this.n++ * 6
    u[q] = sitio
    u[q + 1] = color
    u[q + 2] = uv
    u[q + 3] = lim
    u[q + 4] = pag
    u[q + 5] = this.ventana
  }

  private readonly vx = [0, 0, 0, 0]
  private readonly vy = [0, 0, 0, 0]
  private readonly vc = [0, 0, 0, 0]
  private readonly vu = [0, 0, 0, 0]
  private readonly vv = [0, 0, 0, 0]

  /** Página, modo y banderas, como las lee el sombreador */
  private pagina(c: number, textura: boolean): number {
    const modo = Math.min(2, (this.e1 >> 7) & 3)
    return (this.e1 & 31) | (modo << 5) | (textura ? 512 | ((c & 1) << 8) : 0) | (c & 2 ? 1024 : 0) | (((this.e1 >> 5) & 3) << 11)
  }

  private poligono(d: Uint32Array, i: number, c: number): number {
    const { vx, vy, vc, vu, vv } = this
    const n = c & 8 ? 4 : 3
    const tex = (c & 4) !== 0
    let k = i + 1
    let clut = 0
    for (let j = 0; j < n; j++) {
      vc[j] = c & 16 && j ? d[k++] : d[i]
      const p = d[k++]
      vx[j] = s11(p) + this.dx
      vy[j] = s11(p >> 16) + this.dy
      if (tex) {
        const t = d[k++]
        vu[j] = t & 255
        vv[j] = (t >> 8) & 255
        if (j === 0) clut = (t >>> 16) & 0x7fff
        else if (j === 1) this.e1 = (this.e1 & ~0x1ff) | ((t >>> 16) & 0x1ff)
      }
    }
    // Lo de los tres primeros vértices, y con el cuarto
    const xm = Math.min(vx[1], vx[2])
    const xM = Math.max(vx[1], vx[2])
    const ym = Math.min(vy[1], vy[2])
    const yM = Math.max(vy[1], vy[2])
    const xa0 = Math.min(vx[0], xm)
    const xb0 = Math.max(vx[0], xM)
    const ya0 = Math.min(vy[0], ym)
    const yb0 = Math.max(vy[0], yM)
    const xa = n > 3 ? Math.min(xa0, vx[3]) : xa0
    const xb = n > 3 ? Math.max(xb0, vx[3]) : xb0
    const ya = n > 3 ? Math.min(ya0, vy[3]) : ya0
    const yb = n > 3 ? Math.max(yb0, vy[3]) : yb0
    if (xb < this.x0 || xa > this.x1 || yb < this.y0 || ya > this.y1) return k - i
    // La consola no dibuja los triángulos muy grandes
    const uno = xb0 - xa0 < 1024 && yb0 - ya0 < 512
    const dos = n > 3 && Math.max(xM, vx[3]) - Math.min(xm, vx[3]) < 1024 && Math.max(yM, vy[3]) - Math.min(ym, vy[3]) < 512
    if (!uno && !dos) return k - i
    const firme = this.debajo(xa, ya, xb, yb)
    const bajadas = this.bajadas
    let lim = 0
    let hd = 0
    if (tex) {
      let u0 = Math.min(vu[0], vu[1], vu[2])
      let u1 = Math.max(vu[0], vu[1], vu[2])
      let v0 = Math.min(vv[0], vv[1], vv[2])
      let v1 = Math.max(vv[0], vv[1], vv[2])
      if (n > 3) {
        u0 = Math.min(u0, vu[3])
        u1 = Math.max(u1, vu[3])
        v0 = Math.min(v0, vv[3])
        v1 = Math.max(v1, vv[3])
        // Un dibujo plano al revés (de derecha a izquierda): la consola empieza en el punto de la izquierda, y no a mitad
        const recto = (vx[0] === vx[2] && vx[1] === vx[3] && vy[0] === vy[1] && vy[2] === vy[3]) || (vy[0] === vy[2] && vy[1] === vy[3] && vx[0] === vx[1] && vx[2] === vx[3])
        if (recto) {
          const a = vx[0] === vx[2] ? 1 : 2
          const du = (vu[a] - vu[0]) * (vx[a] - vx[0])
          const b = 3 - a
          const dv = (vv[b] - vv[0]) * (vy[b] - vy[0])
          if (vv[a] === vv[0] && vu[b] === vu[0]) {
            if (du < 0) for (let j = 0; j < 4; j++) vu[j]++
            else if (u1 - u0 === xb - xa) u1--
            if (dv < 0) for (let j = 0; j < 4; j++) vv[j]++
            else if (v1 - v0 === yb - ya) v1--
          }
        }
      }
      if (u1 < u0) u1 = u0
      if (v1 < v0) v1 = v0
      lim = u0 | (v0 << 8) | (u1 << 16) | (v1 << 24)
      // La última columna y la última fila no se pintan: dos seguidos no se pisan
      const fuera = this.comprueba ? 0 : 1
      hd = this.preparar(xa, ya, xb - fuera, yb - fuera, (this.e1 >> 5) & 3, (c & 2) !== 0, this.e1, clut, u0, v0, u1, v1)
    } else this.preparar(xa, ya, xb - 1, yb - 1, (this.e1 >> 5) & 3, (c & 2) !== 0, -1, 0, 0, 0, 0, 0)
    const pag = this.pagina(c, tex) | (clut << 16)
    for (let t = uno ? 0 : 1; t < (dos ? 2 : 1); t++)
      for (let v = t; v < t + 3; v++) this.vertice((vx[v] & 0xffff) | (vy[v] << 16), (vc[v] & 0xffffff) | (hd << 24), tex ? vu[v] | (vv[v] << 16) : 0, lim, pag)
    if (!firme || bajadas !== this.bajadas) this.ensuciar()
    return k - i
  }

  private rectangulo(d: Uint32Array, i: number, c: number): number {
    let k = i + 1
    const p = d[k++]
    const x = s11(p) + this.dx
    const y = s11(p >> 16) + this.dy
    const tex = (c & 4) !== 0
    const t = tex ? d[k++] : 0
    const tam = (c >> 3) & 3
    let w = tam === 1 ? 1 : tam === 2 ? 8 : 16
    let h = w
    if (!tam) {
      w = d[k] & 1023
      h = (d[k++] >>> 16) & 511
    }
    if (!w || !h || x > this.x1 || y > this.y1 || x + w <= this.x0 || y + h <= this.y0) return k - i
    const firme = this.debajo(x, y, x + w - 1, y + h - 1)
    const bajadas = this.bajadas
    const clut = (t >>> 16) & 0x7fff
    const pag = this.pagina(c, tex) | (clut << 16)
    const semi = (c & 2) !== 0
    const mezcla = (this.e1 >> 5) & 3
    // La textura da la vuelta cada 256 puntos: por trozos, para que los límites sigan valiendo
    const v0 = (t >> 8) & 255
    for (let yy = 0, v = v0; yy < h; v = 0) {
      const hh = tex ? Math.min(h - yy, 256 - v) : h
      for (let xx = 0, u = t & 255; xx < w; u = 0) {
        const ww = tex ? Math.min(w - xx, 256 - u) : w
        const u1 = u + ww
        const v1 = v + hh
        const xa = x + xx
        const ya = y + yy
        const hd = this.preparar(xa, ya, xa + ww - 1, ya + hh - 1, mezcla, semi, tex ? this.e1 : -1, clut, u, v, u1 - 1, v1 - 1)
        const lim = tex ? u | (v << 8) | ((u1 - 1) << 16) | ((v1 - 1) << 24) : 0
        const color = (d[i] & 0xffffff) | (hd << 24)
        const [bx, by] = [((xa + ww) & 0xffff) | (ya << 16), (xa & 0xffff) | ((ya + hh) << 16)]
        this.vertice((xa & 0xffff) | (ya << 16), color, u | (v << 16), lim, pag)
        for (let j = 0; j < 2; j++) {
          this.vertice(bx, color, u1 | (v << 16), lim, pag)
          this.vertice(by, color, u | (v1 << 16), lim, pag)
        }
        this.vertice(((xa + ww) & 0xffff) | ((ya + hh) << 16), color, u1 | (v1 << 16), lim, pag)
        xx += ww
      }
      yy += hh
    }
    if (!firme || bajadas !== this.bajadas) this.ensuciar()
    return k - i
  }

  private linea(d: Uint32Array, i: number, c: number): number {
    const pag = this.pagina(c, false)
    let k = i + 1
    let color = d[i]
    let x = s11(d[k]) + this.dx
    let y = s11(d[k++] >> 16) + this.dy
    const varias = (c & 8) !== 0
    for (let j = 1; varias || j < 2; j++) {
      if (k >= d.length) break
      if (varias && (d[k] & 0xf000f000) === 0x50005000) {
        k++
        break
      }
      const color2 = c & 16 ? d[k++] : color
      const x2 = s11(d[k]) + this.dx
      const y2 = s11(d[k++] >> 16) + this.dy
      const ax = Math.abs(x2 - x)
      const ay = Math.abs(y2 - y)
      if (ax < 1024 && ay < 512) {
        const [x0, y0, x1, y1] = [Math.min(x, x2), Math.min(y, y2), Math.max(x, x2), Math.max(y, y2)]
        const firme = this.debajo(x0, y0, x1, y1)
        this.preparar(x0, y0, x1, y1, (this.e1 >> 5) & 3, (c & 2) !== 0, -1, 0, 0, 0, 0, 0)
        // Un punto de la consola de grueso, con los dos extremos incluidos
        const ancha = ax >= ay
        const alReves = ancha ? x2 < x : y2 < y
        const [xa, ya, ca, xb, yb, cb] = alReves ? [x2, y2, color2, x, y, color] : [x, y, color, x2, y2, color2]
        const [fx, fy, gx, gy] = ancha ? [1, 0, 0, 1] : [0, 1, 1, 0]
        const punto = (x: number, y: number, c: number) => this.vertice((x & 0xffff) | (y << 16), c & 0xffffff, 0, 0, pag)
        punto(xa, ya, ca)
        for (let j = 0; j < 2; j++) {
          punto(xb + fx, yb + fy, cb)
          punto(xa + gx, ya + gy, ca)
        }
        punto(xb + fx + gx, yb + fy + gy, cb)
        if (!firme) this.ensuciar()
      }
      x = x2
      y = y2
      color = color2
    }
    return k - i
  }

  private vaciar(): void {
    const { n, nTramos } = this
    if (!n) return
    this.n = this.nTramos = this.nCajas = 0
    const gl = this.gl
    const s = this.escala
    const w = this.x1 - this.x0 + 1
    const h = this.y1 - this.y0 + 1
    if (w <= 0 || h <= 0) return
    if (this.hd?.tablaCambiada) {
      this.activar(3)
      gl.bindTexture(gl.TEXTURE_2D, this.tablas[++this.tabla & 7])
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 16, PAGINAS, gl.RED_INTEGER, gl.UNSIGNED_SHORT, this.hd.tabla)
      this.hd.tablaCambiada = false
    }
    this.adelantarPendientes()
    this.tarde = false
    const p = this.pDibujo
    this.leerDe(0, this.texVram)
    this.en(this.fboFb, ANCHO * s, ALTO * s)
    this.recortar(this.x0 * s, this.y0 * s, w * s, h * s)
    this.mezclar(1)
    this.usar(p)
    gl.bufferData(gl.ARRAY_BUFFER, this.u32, gl.STREAM_DRAW, 0, (n * BYTES_VERTICE) / 4)
    // Con lo protegido a la vista, solo pasa lo que no lo está; lo que se dibuja queda protegido o no
    const pone = this.mascara & 1
    if (this.plantilla) gl.enable(gl.STENCIL_TEST)
    for (let t = 0; t < nTramos; t++) {
      const de = this.desde[t]
      const cuantos = (t + 1 < nTramos ? this.desde[t + 1] : n) - de
      if (this.plantilla) gl.stencilFunc(this.mascara & 2 ? (pone ? gl.NOTEQUAL : gl.EQUAL) : gl.ALWAYS, pone, 1)
      if (this.tipos[t] === RESTA) {
        this.pasada(1, false, de, cuantos)
        this.pasada(2, true, de, cuantos)
      } else this.pasada(0, this.tipos[t] === SOLO_RESTA, de, cuantos)
      if (this.comprueba && !pone) {
        // Los puntos de la textura con el bit de arriba quedan protegidos aunque el juego no lo pida. Los que no han
        // pasado ya lo estaban
        gl.stencilFunc(gl.ALWAYS, 1, 1)
        gl.colorMask(false, false, false, false)
        this.pasada(3, false, de, cuantos)
        gl.colorMask(true, true, true, true)
      }
    }
    if (this.plantilla) gl.disable(gl.STENCIL_TEST)
    this.dibujos += nTramos
    this.piezas += n / 6
  }

  /**
   * Un tramo del lote. La cuenta de la mezcla es la misma en todas: lo que suma lleva en el alfa lo que queda de lo de
   * debajo (0 si es opaco), y lo que resta, 1 (v0.139.0)
   */
  private pasada(paso: number, resta: boolean, de: number, cuantos: number): void {
    const gl = this.gl
    this.poner(this.pDibujo, 'paso', false, paso)
    if (this.restando !== +resta) gl.blendEquation(resta ? gl.FUNC_REVERSE_SUBTRACT : gl.FUNC_ADD)
    this.restando = +resta
    gl.drawArrays(gl.TRIANGLES, de, cuantos)
  }

  // ---- Imágenes repetidas (v0.206.0, ver imagenRepetida.ts) ----

  /** La pantalla que se acaba de pedir es la que ya estaba: ni se dibuja ni se manda */
  repetida = false
  /** La imagen por software ha cambiado desde la última que se dibujó aquí */
  private otraImagen = true
  private igual = false
  private suma = 0
  private readonly anteriores = [0, 0]
  /** Veces seguidas que el juego ha mandado lo mismo que dos pantallas antes: dibuja por turnos en dos sitios */
  private seguidas = 0
  private horaPantalla = 0

  /**
   * Las órdenes de una imagen, en una cifra. Sin los registros del sitio (E3 a E5), que cambian de una a otra: los juegos
   * dibujan por turnos en dos sitios
   */
  private sumar(tipo: number, q: Uint32Array): void {
    let s = Math.imul(this.suma ^ tipo, 16777619)
    if (tipo === LISTA) {
      for (let i = 0; i < q.length; i++) {
        const c = q[i] >>> 24
        if (c < 0xe3 || c > 0xe5) s = Math.imul(s ^ q[i], 16777619)
      }
    } else for (let i = 0; i < q.length && i < 4; i++) s = Math.imul(s ^ q[i], 16777619)
    this.suma = s
  }

  /**
   * La imagen por software es idéntica punto por punto y las órdenes de las cuatro últimas también, comparadas con las del
   * mismo sitio: lo que se enseña ahora se dibujó hace una o dos. A más resolución puede cambiar algo que en la de siempre no se ve, y por eso no
   * basta con la primera. Las texturas del pack llegan cuando están: con una nueva, tampoco
   */
  private esLaMisma(q: Uint32Array): boolean {
    const suma = this.suma ^ Math.imul(this.hd?.puestas ?? 0, 2654435761)
    this.suma = 0
    this.seguidas = suma === this.anteriores[0] ? this.seguidas + 1 : 0
    this.anteriores.shift()
    this.anteriores.push(suma)
    const u = this.ultimaPantalla
    const ahora = performance.now()
    if (this.igual && !this.otraImagen && this.seguidas >= 3 && q[0] === u[0] && q[1] === u[1] && q[2] === u[2] && q[3] === u[3] && ahora - this.horaPantalla < MS_REPETIR) return true
    this.otraImagen = false
    this.horaPantalla = ahora
    return false
  }

  /** La siguiente se dibuja, pase lo que pase */
  sinRepetir(): void {
    this.otraImagen = true
    this.seguidas = 0
  }

  // ---- La pantalla ----

  private pantalla(q: Uint32Array): void {
    this.vaciar()
    if (this.esLaMisma(q)) {
      this.ultimaPantalla.set(q.subarray(0, 5))
      this.repetida = true
      return
    }
    const gl = this.gl
    const ancho0 = q[3] & 0xffff
    const alto0 = q[3] >>> 16
    if (!ancho0 || !alto0) return
    this.ultimaPantalla.set(q.subarray(0, 5))
    // Las imágenes de 480 líneas ya son grandes: más de 1.280 x 960 puntos no se ven y cuestan de llevar a la pantalla
    let k = this.escala
    while (k > 1 && ancho0 * alto0 * k * k > MAX_PUNTOS) k--
    const ancho = ancho0 * k
    const alto = alto0 * k
    if (this.lienzo.width !== ancho || this.lienzo.height !== alto) {
      this.lienzo.width = ancho
      this.lienzo.height = alto
    }
    this.nueva = true
    const x = ((q[1] << 16) >> 16) * k
    const y = (q[1] >> 16) * k
    const w = q[0] & 1 ? 0 : Math.min((q[2] & 0xffff) * k, ancho - x)
    const h = Math.min((q[2] >>> 16) * k, alto - y)
    const color24 = (q[0] >> 1) & 1
    const [vx, vy] = [q[4] & 0xffff, q[4] >>> 16]
    const [vw, vh] = [color24 ? Math.ceil(((q[2] & 0xffff) * 3) / 2) + 1 : q[2] & 0xffff, q[2] >>> 16]
    if (w > 0 && h > 0) {
      if (color24) this.subirPendientes()
      // Puede dar la vuelta por la derecha y por abajo
      for (const [a, b] of vx + vw > ANCHO ? [[vx, ANCHO - vx], [0, vx + vw - ANCHO]] : [[vx, vw]])
        for (const [c, d] of vy + vh > ALTO ? [[vy, ALTO - vy], [0, vy + vh - ALTO]] : [[vy, vh]])
          if (color24) this.bajar(a, c, b, d)
          else this.alzar(a, c, b, d)
    }
    this.en(null, ancho, alto)
    this.sinRecorte()
    gl.clearColor(0, 0, 0, 1)
    gl.clear(gl.COLOR_BUFFER_BIT)
    if (w <= 0 || h <= 0) return
    const p = this.pPantalla
    this.leerDe(0, this.texVram)
    this.leerDe(1, this.texFb)
    this.poner(p, 'factor', false, k)
    this.poner(p, 'color24', false, color24)
    this.poner(p, 'origen', false, vx, vy, 0, 0, 2)
    this.poner(p, 'caja0', false, x, y, 0, 0, 2)
    this.poner(p, 'alto', false, alto)
    this.caja(p, null, ancho, alto, x, alto - y - h, w, h)
  }

  // ---- Comprobación (v0.107.0) ----

  /** De la imagen entera a la muestra, a la mitad cada vez: así cada punto es la media de su parte (v0.109.0) */
  private minis: { w: number; h: number; imagen: Imagen }[] = []
  private paso: WebGLBuffer | null = null
  private espera: WebGLSync | null = null
  /** Las últimas paletas usadas, y cuándo se ha mirado cada una y las veces que ha salido mal (v0.112.0) */
  private readonly paletas = new Uint16Array(64)
  private nPaletas = 0
  private readonly miradas = new Map<number, { cuando: number; malas: number }>()
  private nMiradas = 0
  private mirando: { clut: number; debe: Uint16Array }[] = []
  /** De la última muestra: una paleta que en la tarjeta gráfica no es la que ha mandado el juego */
  paletaMala: { x: number; y: number; esta: string; debe: string } | null = null

  /**
   * Pide una muestra de la imagen que se acaba de dibujar en el lienzo, sin esperar a la tarjeta gráfica: la da `muestra`
   * unos fotogramas después. Si la tarjeta gráfica no hace la copia o la lectura, la muestra queda en blanco y no en negro
   */
  pedirMuestra(): void {
    if (this.espera) return
    this.subirPendientes()
    const gl = this.gl
    const [w, h] = MUESTRA
    if (!this.minis.length) for (let k = 16; k >= 1; k /= 2) this.minis.push({ w: w * k, h: h * k, imagen: this.textura(gl.RGBA8, w * k, h * k) })
    gl.disable(gl.SCISSOR_TEST)
    gl.clearColor(1, 1, 1, 1)
    let [de, dw, dh]: [WebGLFramebuffer | null, number, number] = [null, this.lienzo.width, this.lienzo.height]
    for (const m of this.minis) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, m.imagen[1])
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, de)
      gl.blitFramebuffer(0, 0, dw, dh, 0, 0, m.w, m.h, gl.COLOR_BUFFER_BIT, gl.LINEAR)
      ;[de, dw, dh] = [m.imagen[1], m.w, m.h]
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, de)
    this.paso ??= gl.createBuffer()
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.paso)
    gl.bufferData(gl.PIXEL_PACK_BUFFER, new Uint8Array(w * h * 4 + PALETAS_MUESTRA * 256).fill(255), gl.STREAM_READ)
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, 0)
    this.pedirPaletas(w * h * 4)
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)
    this.espera = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
    gl.flush()
    this.olvidar()
  }

  /**
   * Con cada muestra, unas pocas de las paletas en uso, de la que hace más que no se mira: una mala deja un personaje con
   * otros colores y en la imagen entera no se nota (v0.112.0)
   */
  private pedirPaletas(desde: number): void {
    const gl = this.gl
    const usadas = [...new Set(this.paletas.subarray(0, Math.min(64, this.nPaletas)))]
    const cuando = (c: number) => this.miradas.get(c)?.cuando ?? -1
    this.mirando = usadas
      // La que sale mal después de repetirlo todo es que la dibuja el juego, y `espejo` no lleva lo dibujado
      .filter((c) => c >> 6 < ALTO && this.estado[(c >> 10) * CX + (c & 63)] !== EN_FB && (this.miradas.get(c)?.malas ?? 0) < 2)
      .sort((a, b) => cuando(a) - cuando(b))
      .slice(0, PALETAS_MUESTRA)
      .map((clut) => {
        const o = (clut >> 6) * ANCHO + (clut & 63) * 16
        return { clut, debe: this.espejo.slice(o, o + 16) }
      })
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboVram)
    this.mirando.forEach(({ clut }, i) => {
      this.miradas.set(clut, { cuando: this.nMiradas++, malas: this.miradas.get(clut)?.malas ?? 0 })
      gl.readPixels((clut & 63) * 16, clut >> 6, 16, 1, gl.RGBA_INTEGER, gl.UNSIGNED_INT, desde + i * 256)
    })
    this.nPaletas = 0
  }

  private mirarPaletas(d: Uint32Array): void {
    this.paletaMala = null
    this.mirando.forEach(({ clut, debe }, i) => {
      const esta = Uint16Array.from(debe, (_, k) => d[i * 64 + k * 4])
      // Sin leer (todo a unos), no dice nada
      if (d[i * 64] === 0xffffffff || esta.every((v, k) => v === debe[k])) return
      this.miradas.get(clut)!.malas++
      const letras = (p: Uint16Array) => Array.from(p, (v) => v.toString(16)).join(' ')
      this.paletaMala ??= { x: (clut & 63) * 16, y: clut >> 6, esta: letras(esta), debe: letras(debe) }
    })
    this.mirando = []
  }

  /** La muestra pedida: puntos de `MUESTRA` en RGBA, o null si aún no está */
  muestra(): Uint8Array | null {
    const gl = this.gl
    if (!this.espera || gl.getSyncParameter(this.espera, gl.SYNC_STATUS) !== gl.SIGNALED) return null
    gl.deleteSync(this.espera)
    this.espera = null
    const d = new Uint8Array(MUESTRA[0] * MUESTRA[1] * 4)
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.paso)
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, d)
    const paletas = new Uint32Array(PALETAS_MUESTRA * 64)
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, d.length, paletas)
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)
    this.mirarPaletas(paletas)
    return d
  }

  /** La muestra no llega: la siguiente, desde cero (v0.108.0) */
  olvidarMuestra(): void {
    if (this.espera) this.gl.deleteSync(this.espera)
    this.espera = null
  }

  /** El iPhone se ha llevado la tarjeta gráfica: nada de lo que se dibuje se verá (v0.108.0) */
  get perdida(): boolean {
    return this.gl.isContextLost()
  }

  /** Cómo está todo, para el registro cuando la imagen sale mal */
  diagnostico(): Record<string, number | string> {
    const gl = this.gl
    const q = this.ultimaPantalla
    const [vx, vy, w, h] = [q[4] & 0xffff, q[4] >>> 16, q[2] & 0xffff, q[2] >>> 16]
    const cuadros = [0, 0, 0]
    let finos = 0
    for (let cy = vy >> 4; cy <= Math.min(CY - 1, (vy + h - 1) >> 4); cy++)
      for (let cx = vx >> 4; cx <= Math.min(CX - 1, (vx + w - 1) >> 4); cx++) {
        cuadros[this.estado[cy * CX + cx]]++
        finos += this.fino[cy * CX + cx]
      }
    return {
      glError: gl.getError(),
      perdido: gl.isContextLost() ? 1 : 0,
      pantalla: `${vx},${vy} ${w}x${h}${q[0] & 1 ? ' apagada' : ''}${q[0] & 2 ? ' 24 bits' : ''}`,
      zona: `${this.x0},${this.y0} ${this.x1},${this.y1}`,
      protege: `${this.mascara}${this.plantilla ? ' plantilla' : ''}${this.comprueba ? ' comprueba' : ''}`,
      cuadros: cuadros.join(' '),
      finos,
      copias: `${this.copiaVram ? 1 : 0} ${this.copiaFb ? 1 : 0}`,
      ordenes: [...this.cuentas].flatMap((n, c) => (n && c ? [`${c.toString(16)}:${n}`] : [])).slice(0, 24).join(' '),
      fotos: this.fotos.length,
    }
  }
  private readonly ultimaPantalla = new Uint32Array(5)
  /** Órdenes de cada tipo en el último fotograma, para `diagnostico` */
  private readonly cuentas = new Uint32Array(256)

  // ---- Captura de un dibujo que no cuadra (v0.109.0) ----

  /** Con fotos (el modo tele), los fotogramas van y vuelven: no se puede seguir desde fuera */
  get capturable(): boolean {
    return !this.fotos.length && !this.perdida
  }

  /**
   * Todo lo que hay antes de un fotograma, para seguir este dibujo en otro sitio: las dos memorias de vídeo (`fb`, a la
   * medida de la consola), los registros y las texturas en HD que se están usando. Espera a la tarjeta gráfica
   */
  volcar(): { datos: Record<string, unknown>; trozos: Record<string, Uint8Array> } {
    this.vaciar()
    this.subirPendientes()
    const gl = this.gl
    const s = this.escala
    const fb = new Uint8Array(ANCHO * ALTO * 4)
    this.copiaFb ??= this.textura(gl.RGBA8, ANCHO * s, ALTO * s)
    gl.disable(gl.SCISSOR_TEST)
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.fboFb)
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.copiaFb[1])
    gl.blitFramebuffer(0, 0, ANCHO * s, ALTO * s, 0, 0, ANCHO, ALTO, gl.COLOR_BUFFER_BIT, gl.NEAREST)
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.copiaFb[1])
    gl.readPixels(0, 0, ANCHO, ALTO, gl.RGBA, gl.UNSIGNED_BYTE, fb)
    const grande = new Uint32Array(ANCHO * ALTO * 4)
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboVram)
    gl.readPixels(0, 0, ANCHO, ALTO, gl.RGBA_INTEGER, gl.UNSIGNED_INT, grande)
    const vram = Uint16Array.from({ length: ANCHO * ALTO }, (_, i) => grande[i * 4])
    const hd = this.hd?.volcar((sitio) => this.leerSitio(sitio))
    this.olvidar()
    return {
      datos: {
        escala: s,
        registros: { e1: this.e1, ventana: this.ventana, x0: this.x0, y0: this.y0, x1: this.x1, y1: this.y1, dx: this.dx, dy: this.dy, mascara: this.mascara },
        pantalla: [...this.ultimaPantalla],
        ...hd?.datos,
      },
      trozos: { fb, vram: new Uint8Array(vram.buffer), espejo: new Uint8Array(this.espejo.slice().buffer), estado: this.estado.slice(), fino: this.fino.slice(), ...hd?.trozos },
    }
  }

  /** Un bloque de las texturas en HD, como está en la tarjeta gráfica */
  private leerSitio(sitio: number): Uint8Array {
    const gl = this.gl
    const lado = 64 * DETALLE
    const d = new Uint8Array(BYTES_BLOQUE)
    const f = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, f)
    gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, this.texHd, 0, sitio >> 4)
    gl.readPixels((sitio & 3) * lado, ((sitio >> 2) & 3) * lado, lado, lado, gl.RGBA, gl.UNSIGNED_BYTE, d)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.deleteFramebuffer(f)
    return d
  }

  /** La imagen del lienzo, con la primera fila abajo. Espera a la tarjeta gráfica */
  leerLienzo(): { w: number; h: number; d: Uint8Array } {
    const gl = this.gl
    const { width: w, height: h } = this.lienzo
    const d = new Uint8Array(w * h * 4)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, d)
    this.olvidar()
    return { w, h, d }
  }

  // ---- Fotos, para volver atrás al adelantar la imagen en la tele ----

  sacarFoto(i: number): void {
    const gl = this.gl
    const f = (this.fotos[i] ??= { fb: this.textura(gl.RGBA8, ANCHO * this.escala, ALTO * this.escala), vram: this.textura(gl.R16UI, ANCHO, ALTO), espejo: new Uint16Array(ANCHO * ALTO), estado: new Uint8Array(CX * CY), fino: new Uint8Array(CX * CY), ajeno: new Uint8Array(CX * CY), registros: [] })
    this.subirPendientes()
    if (this.plantilla && !f.plantilla) {
      f.plantilla = gl.createRenderbuffer()!
      gl.bindRenderbuffer(gl.RENDERBUFFER, f.plantilla)
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH24_STENCIL8, ANCHO * this.escala, ALTO * this.escala)
      gl.bindFramebuffer(gl.FRAMEBUFFER, f.fb[1])
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, f.plantilla)
      this.olvidar()
    }
    this.tal(false, this.texFb, f.fb[1], this.escala, 0, 0, 0, 0, ANCHO, ALTO)
    if (f.plantilla) this.copiarPlantilla(this.fboFb, f.fb[1])
    this.tal(true, this.texVram, f.vram[1], 1, 0, 0, 0, 0, ANCHO, ALTO)
    f.espejo.set(this.espejo)
    f.estado.set(this.estado)
    f.fino.set(this.fino)
    f.ajeno.set(this.ajeno)
    f.hd = this.hd?.sacarFoto()
    f.registros = [this.e1, this.ventana, this.x0, this.y0, this.x1, this.y1, this.dx, this.dy, this.mascara]
  }

  /** False si no hay foto: hay que empezar con la memoria de vídeo entera */
  volverAFoto(i: number): boolean {
    const f = this.fotos[i]
    if (!f) return false
    this.n = this.nTramos = this.nPendientes = 0
    this.tarde = false
    this.esperan.fill(0)
    this.tal(false, f.fb[0], this.fboFb, this.escala, 0, 0, 0, 0, ANCHO, ALTO)
    // Después de la imagen, y con otra pasada detrás: en el iPhone se pierde lo que se dibuja tras una copia en el mismo
    // sitio (v0.115.0)
    if (f.plantilla) this.copiarPlantilla(f.fb[1], this.fboFb)
    // Los protegidos que se han empezado a usar después de la foto
    if (!f.plantilla) this.desproteger(0, 0, ANCHO, ALTO)
    this.tal(true, f.vram[0], this.fboVram, 1, 0, 0, 0, 0, ANCHO, ALTO)
    this.espejo.set(f.espejo)
    if (f.hd) this.hd?.volverAFoto(f.hd)
    this.estado.set(f.estado)
    this.fino.set(f.fino)
    this.ajeno.set(f.ajeno)
    this.firme.fill(0)
    this.quizas.fill(1)
    ;[this.e1, this.ventana, this.x0, this.y0, this.x1, this.y1, this.dx, this.dy, this.mascara] = f.registros
    return true
  }

  soltarFotos(): void {
    for (const f of this.fotos) {
      for (const [t, b] of f ? [f.fb, f.vram] : []) {
        this.gl.deleteFramebuffer(b)
        this.gl.deleteTexture(t)
      }
      if (f?.plantilla) this.gl.deleteRenderbuffer(f.plantilla)
    }
    this.fotos = []
  }

  private copiarPlantilla(de: WebGLFramebuffer, a: WebGLFramebuffer): void {
    const gl = this.gl
    const s = this.escala
    gl.disable(gl.SCISSOR_TEST)
    for (const u of [gl.TEXTURE1, gl.TEXTURE0]) {
      gl.activeTexture(u)
      gl.bindTexture(gl.TEXTURE_2D, null)
    }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, de)
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, a)
    gl.blitFramebuffer(0, 0, ANCHO * s, ALTO * s, 0, 0, ANCHO * s, ALTO * s, gl.STENCIL_BUFFER_BIT, gl.NEAREST)
    this.olvidar()
  }

  /**
   * Suelta la tarjeta gráfica. Borrándolo todo antes (v0.108.0): Safari no suelta la memoria al perder el contexto, sino
   * cuando su recolector se lleva el lienzo, y reabrir el juego varias veces la iba sumando
   */
  cerrar(): void {
    const { gl } = this
    this.soltarFotos()
    for (const t of this.texturasMias) gl.deleteTexture(t)
    for (const f of [this.fboVram, this.fboFb, this.copiaFb?.[1] ?? null, this.copiaVram?.[1] ?? null, ...this.minis.map((m) => m.imagen[1]), ...this.hojas.map((h) => h.imagen[1])]) gl.deleteFramebuffer(f)
    for (const h of this.hojas) gl.deleteSync(h.acaba)
    for (const b of [this.buf, this.paso]) gl.deleteBuffer(b)
    for (const r of this.plantillas) gl.deleteRenderbuffer(r)
    this.lienzo.width = this.lienzo.height = 1
    gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}
