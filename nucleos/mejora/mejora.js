/**
 * «Mejorar imagen» (v0.126.0): lo último que se le hace a la imagen en PlayStation 2 y GameCube, dentro de la misma
 * tarjeta gráfica que la ha dibujado. Fuera del núcleo saldría caro: en Safari, llevar un ImageBitmap a una textura la
 * lee y la vuelve a subir por el procesador.
 *
 * Es una biblioteca de JavaScript de Emscripten (`--js-library`) para los núcleos `play`, `play2h`, `dolphin` y
 * `dolphin2h`. El núcleo dibuja su imagen terminada en una textura en lugar de en el lienzo (`puchi_mejora_antes`) y
 * después (`puchi_mejora_pasar`) se hacen hasta tres pasadas:
 *
 * 1. Bordes (modos 1 y 2): suaviza los dientes de sierra buscando los bordes por su brillo, como FXAA. El código es
 *    propio, a partir de la descripción del método de Timothy Lottes.
 * 2. Escalado a los puntos de la pantalla (modo 2): EASU, de AMD FidelityFX Super Resolution 1.0.
 * 3. Nitidez (modo 2): RCAS, también de FSR 1.0.
 *
 * Las pasadas 2 y 3 están adaptadas a WebGL 2 desde ffx_fsr1.h:
 *
 *   Copyright (c) 2021 Advanced Micro Devices, Inc. All rights reserved.
 *   Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
 *   documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
 *   rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to
 *   permit persons to whom the Software is furnished to do so, subject to the following conditions:
 *   The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
 *   Software.
 *   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
 *   WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
 *   COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
 *   OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 *
 * Al volver, el contexto queda así, para que quien lleva la cuenta del estado (PuchiGl en Play!, PuchiCola en Dolphin)
 * lo sepa: sin programa ni conjunto de vértices, el framebuffer 0 puesto, la unidad 0 activa y sin textura, todos los
 * colores activados y sin mezcla, profundidad, recorte ni descarte de caras. El viewport cambia.
 */
var PuchiMejoraBiblioteca = {
  $PuchiMejora__deps: ['$GL'],
  $PuchiMejora: {
    VERTICES: '#version 300 es\nvoid main(){vec2 p=vec2(gl_VertexID&1,gl_VertexID>>1)*4.0-1.0;gl_Position=vec4(p,0.0,1.0);}',

    BORDES: `#version 300 es
precision mediump float;
uniform mediump sampler2D t;
uniform highp vec2 paso;
out vec4 color;
float luz(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
float en(highp vec2 p) { return luz(textureLod(t, p, 0.0).rgb); }
void main() {
  highp vec2 uv = gl_FragCoord.xy * paso;
  vec3 cM = textureLod(t, uv, 0.0).rgb;
  float m = luz(cM);
  float n = en(uv + vec2(0.0, paso.y)), s = en(uv - vec2(0.0, paso.y));
  float e = en(uv + vec2(paso.x, 0.0)), o = en(uv - vec2(paso.x, 0.0));
  float mayor = max(m, max(max(n, s), max(e, o))), menor = min(m, min(min(n, s), min(e, o)));
  float salto = mayor - menor;
  // Sin borde a la vista (lo normal en casi todos los puntos), se deja como está
  if (salto < max(0.04, mayor * 0.125)) { color = vec4(cM, 1.0); return; }
  float ne = en(uv + paso), so = en(uv - paso);
  float no = en(uv + vec2(-paso.x, paso.y)), se = en(uv + vec2(paso.x, -paso.y));
  // El borde va en horizontal o en vertical, según hacia dónde cambia más el brillo
  float h = abs(no + so - 2.0 * o) + 2.0 * abs(n + s - 2.0 * m) + abs(ne + se - 2.0 * e);
  float v = abs(no + ne - 2.0 * n) + 2.0 * abs(e + o - 2.0 * m) + abs(so + se - 2.0 * s);
  bool horizontal = h >= v;
  float a = horizontal ? s : o, b = horizontal ? n : e;
  float ga = abs(a - m), gb = abs(b - m);
  float lado = ga >= gb ? -1.0 : 1.0;
  float mitad = 0.5 * ((ga >= gb ? a : b) + m);
  float tope = 0.25 * max(ga, gb);
  highp vec2 hacia = horizontal ? vec2(0.0, paso.y * lado) : vec2(paso.x * lado, 0.0);
  highp vec2 largo = horizontal ? vec2(paso.x, 0.0) : vec2(0.0, paso.y);
  // Se recorre el borde, a caballo entre las dos filas, hasta ver dónde acaba por cada lado
  highp vec2 base = uv + 0.5 * hacia;
  float dA = 1.0, dB = 1.0, eA = 0.0, eB = 0.0;
  bool finA = false, finB = false;
  for (int i = 0; i < 9; i++) {
    float avance = i < 4 ? 1.0 : i < 7 ? 2.0 : 4.0;
    if (!finA) { eA = en(base - largo * dA) - mitad; finA = abs(eA) >= tope; if (!finA) dA += avance; }
    if (!finB) { eB = en(base + largo * dB) - mitad; finB = abs(eB) >= tope; if (!finB) dB += avance; }
    if (finA && finB) break;
  }
  // Cuanto más cerca del final del escalón, más se mezcla con la fila de al lado
  float cerca = min(dA, dB), final = dA < dB ? eA : eB;
  float borde = (m - mitad < 0.0) != (final < 0.0) ? 0.5 - cerca / (dA + dB) : 0.0;
  // Y los puntos sueltos y las líneas de un punto, con sus vecinos
  float media = (2.0 * (n + s + e + o) + ne + no + se + so) / 12.0;
  float suelto = clamp(abs(media - m) / salto, 0.0, 1.0);
  suelto = suelto * suelto * (3.0 - 2.0 * suelto);
  color = vec4(textureLod(t, uv + hacia * max(borde, suelto * suelto * 0.6), 0.0).rgb, 1.0);
}`,

    ESCALAR: `#version 300 es
precision mediump float;
uniform mediump sampler2D t;
uniform highp vec4 con;   // puntos de la imagen por punto de la pantalla y su principio
uniform highp ivec2 fin;  // último punto de la imagen
out vec4 color;
vec3 lee(highp ivec2 p) { return texelFetch(t, clamp(p, ivec2(0), fin), 0).rgb; }
float luz(vec3 c) { return c.b * 0.5 + (c.r * 0.5 + c.g); }
void toma(inout vec3 aC, inout float aW, vec2 off, vec2 dir, vec2 len, float lob, float clp, vec3 c) {
  vec2 v = vec2(off.x * dir.x + off.y * dir.y, off.x * -dir.y + off.y * dir.x) * len;
  float d2 = min(v.x * v.x + v.y * v.y, clp);
  float wB = 2.0 / 5.0 * d2 - 1.0;
  float wA = lob * d2 - 1.0;
  wB *= wB;
  wA *= wA;
  wB = 25.0 / 16.0 * wB - (25.0 / 16.0 - 1.0);
  float w = wB * wA;
  aC += c * w;
  aW += w;
}
void rumbo(inout highp vec2 dir, inout highp float len, highp float w, highp float lA, highp float lB, highp float lC, highp float lD, highp float lE) {
  highp float dc = lD - lC, cb = lC - lB, dirX = lD - lB;
  highp float lenX = clamp(abs(dirX) / max(max(abs(dc), abs(cb)), 1.0 / 4096.0), 0.0, 1.0);
  dir.x += dirX * w;
  len += lenX * lenX * w;
  highp float ec = lE - lC, ca = lC - lA, dirY = lE - lA;
  highp float lenY = clamp(abs(dirY) / max(max(abs(ec), abs(ca)), 1.0 / 4096.0), 0.0, 1.0);
  dir.y += dirY * w;
  len += lenY * lenY * w;
}
void main() {
  highp vec2 pp = floor(gl_FragCoord.xy) * con.xy + con.zw;
  highp vec2 fp = floor(pp);
  pp -= fp;
  highp ivec2 f0 = ivec2(fp);
  //    b c
  //  e f g h
  //  i j k l
  //    n o
  vec3 b = lee(f0 + ivec2(0, -1)), c = lee(f0 + ivec2(1, -1));
  vec3 e = lee(f0 + ivec2(-1, 0)), f = lee(f0), g = lee(f0 + ivec2(1, 0)), h = lee(f0 + ivec2(2, 0));
  vec3 i = lee(f0 + ivec2(-1, 1)), j = lee(f0 + ivec2(0, 1)), k = lee(f0 + ivec2(1, 1)), l = lee(f0 + ivec2(2, 1));
  vec3 n = lee(f0 + ivec2(0, 2)), o = lee(f0 + ivec2(1, 2));
  float bL = luz(b), cL = luz(c), eL = luz(e), fL = luz(f), gL = luz(g), hL = luz(h);
  float iL = luz(i), jL = luz(j), kL = luz(k), lL = luz(l), nL = luz(n), oL = luz(o);
  highp vec2 dir = vec2(0.0);
  highp float len = 0.0;
  rumbo(dir, len, (1.0 - pp.x) * (1.0 - pp.y), bL, eL, fL, gL, jL);
  rumbo(dir, len, pp.x * (1.0 - pp.y), cL, fL, gL, hL, kL);
  rumbo(dir, len, (1.0 - pp.x) * pp.y, fL, iL, jL, kL, nL);
  rumbo(dir, len, pp.x * pp.y, gL, jL, kL, lL, oL);
  highp float dirR = dot(dir, dir);
  dir = dirR < 1.0 / 32768.0 ? vec2(1.0, 0.0) : dir * inversesqrt(dirR);
  len *= 0.5;
  len *= len;
  float stretch = 1.0 / max(max(abs(dir.x), abs(dir.y)), 0.5);
  vec2 len2 = vec2(1.0 + (stretch - 1.0) * len, 1.0 - 0.5 * len);
  float lob = 0.5 + ((1.0 / 4.0 - 0.04) - 0.5) * len;
  float clp = 1.0 / lob;
  vec3 menor = min(min(f, g), min(j, k)), mayor = max(max(f, g), max(j, k));
  vec3 aC = vec3(0.0);
  float aW = 0.0;
  vec2 q = pp, d = dir;
  toma(aC, aW, vec2(0.0, -1.0) - q, d, len2, lob, clp, b);
  toma(aC, aW, vec2(1.0, -1.0) - q, d, len2, lob, clp, c);
  toma(aC, aW, vec2(-1.0, 1.0) - q, d, len2, lob, clp, i);
  toma(aC, aW, vec2(0.0, 1.0) - q, d, len2, lob, clp, j);
  toma(aC, aW, vec2(0.0, 0.0) - q, d, len2, lob, clp, f);
  toma(aC, aW, vec2(-1.0, 0.0) - q, d, len2, lob, clp, e);
  toma(aC, aW, vec2(1.0, 1.0) - q, d, len2, lob, clp, k);
  toma(aC, aW, vec2(2.0, 1.0) - q, d, len2, lob, clp, l);
  toma(aC, aW, vec2(2.0, 0.0) - q, d, len2, lob, clp, h);
  toma(aC, aW, vec2(1.0, 0.0) - q, d, len2, lob, clp, g);
  toma(aC, aW, vec2(1.0, 2.0) - q, d, len2, lob, clp, o);
  toma(aC, aW, vec2(0.0, 2.0) - q, d, len2, lob, clp, n);
  color = vec4(clamp(aC / aW, menor, mayor), 1.0);
}`,

    NITIDEZ: `#version 300 es
precision mediump float;
uniform mediump sampler2D t;
uniform highp ivec2 fin;
uniform float fuerza;
out vec4 color;
vec3 lee(highp ivec2 p) { return texelFetch(t, clamp(p, ivec2(0), fin), 0).rgb; }
float luz(vec3 c) { return c.b * 0.5 + (c.r * 0.5 + c.g); }
void main() {
  //    b
  //  d e f
  //    h
  highp ivec2 p = ivec2(gl_FragCoord.xy);
  vec3 b = lee(p + ivec2(0, -1)), d = lee(p + ivec2(-1, 0)), e = lee(p), f = lee(p + ivec2(1, 0)), h = lee(p + ivec2(0, 1));
  float bL = luz(b), dL = luz(d), eL = luz(e), fL = luz(f), hL = luz(h);
  // Lo que parece ruido (la trama de los juegos de 16 bits de color) se afila la mitad
  float nz = 0.25 * (bL + dL + fL + hL) - eL;
  float alto = max(max(max(bL, dL), eL), max(fL, hL)), bajo = min(min(min(bL, dL), eL), min(fL, hL));
  nz = 1.0 - 0.5 * clamp(abs(nz) / max(alto - bajo, 1.0 / 1024.0), 0.0, 1.0);
  vec3 menor = min(min(b, d), min(f, h)), mayor = max(max(b, d), max(f, h));
  vec3 hitMin = min(menor, e) / max(4.0 * mayor, vec3(1.0 / 1024.0));
  vec3 hitMax = (1.0 - max(mayor, e)) / min(4.0 * menor - 4.0, vec3(-1.0 / 1024.0));
  vec3 lobo = max(-hitMin, hitMax);
  float lob = max(-(0.25 - 1.0 / 16.0), min(max(max(lobo.r, lobo.g), lobo.b), 0.0)) * fuerza * nz;
  color = vec4((lob * (b + d + h + f) + e) / (4.0 * lob + 1.0), 1.0);
}`,

    programa: function (gl, codigo, nombres) {
      var hacer = function (tipo, texto) {
        var s = gl.createShader(tipo);
        gl.shaderSource(s, texto);
        gl.compileShader(s);
        return s;
      };
      var v = hacer(0x8B31, PuchiMejora.VERTICES), f = hacer(0x8B30, codigo), p = gl.createProgram();
      gl.attachShader(p, v);
      gl.attachShader(p, f);
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, 0x8B82)) {
        err('mejora de la imagen: ' + (gl.getShaderInfoLog(f) || gl.getProgramInfoLog(p) || 'no enlaza'));
        return null;
      }
      gl.deleteShader(v);
      gl.deleteShader(f);
      var r = { p: p };
      nombres.forEach(function (n) { r[n] = gl.getUniformLocation(p, n); });
      return r;
    },

    // Una textura de esa medida con su framebuffer. La unidad 0 es la activa y se queda sin textura
    destino: function (gl, w, h) {
      var t = gl.createTexture(), fb = gl.createFramebuffer();
      gl.bindTexture(0x0DE1, t);
      gl.texStorage2D(0x0DE1, 1, 0x8058, w, h);
      gl.texParameteri(0x0DE1, 0x2801, 0x2601);
      gl.texParameteri(0x0DE1, 0x2800, 0x2601);
      gl.texParameteri(0x0DE1, 0x2802, 0x812F);
      gl.texParameteri(0x0DE1, 0x2803, 0x812F);
      gl.bindFramebuffer(0x8D40, fb);
      gl.framebufferTexture2D(0x8D40, 0x8CE0, 0x0DE1, t, 0);
      gl.bindTexture(0x0DE1, null);
      gl.bindFramebuffer(0x8D40, null);
      return { t: t, fb: fb, w: w, h: h };
    },
    soltar: function (gl, d) {
      if (!d) return null;
      gl.deleteFramebuffer(d.fb);
      gl.deleteTexture(d.t);
      return null;
    },

    // Una pasada: de la textura a ese framebuffer (null, el lienzo)
    pasada: function (gl, prog, de, a, w, h) {
      gl.bindFramebuffer(0x8D40, a);
      gl.viewport(0, 0, w, h);
      gl.useProgram(prog.p);
      gl.bindTexture(0x0DE1, de);
    },
  },

  /**
   * Antes de dibujar la imagen terminada, que mide w x h. Modo 0: nada (el núcleo dibuja en el lienzo, que vuelve a
   * medir w x h); 1, bordes, con el lienzo de w x h; 2, bordes y escalado a sw x sh. Devuelve el framebuffer donde
   * tiene que dibujarla, con su nombre de Emscripten, o 0 (el lienzo) si no hay que hacer nada o no se puede.
   */
  puchi_mejora_antes__deps: ['$PuchiMejora', '$GL'],
  puchi_mejora_antes: function (modo, w, h, sw, sh) {
    var gl = GLctx, lienzo = gl.canvas, m = gl.puchiMejora;
    if (m && m.mal) modo = 0;
    if (modo != 2 || sw < w || sh < h) { sw = w; sh = h; if (modo == 2) modo = 3; }
    if (lienzo.width != sw || lienzo.height != sh) { lienzo.width = sw; lienzo.height = sh; }
    if (!modo) {
      if (m && m.entrada) {
        m.entrada = PuchiMejora.soltar(gl, m.entrada);
        m.bordes = PuchiMejora.soltar(gl, m.bordes);
        m.escalada = PuchiMejora.soltar(gl, m.escalada);
        GL.framebuffers[m.nombre] = null;
        m.nombre = 0;
      }
      return 0;
    }
    if (!m) m = gl.puchiMejora = { nombre: 0, entrada: null, bordes: null, escalada: null, vao: gl.createVertexArray() };
    m.modo = modo;
    var nuevo = !m.entrada || m.entrada.w != w || m.entrada.h != h;
    var nuevaEscala = modo == 2 && (!m.escalada || m.escalada.w != sw || m.escalada.h != sh);
    if (!nuevo && !nuevaEscala && m.pBordes && (modo == 1 || m.pNitidez)) return m.nombre;
    // Solo al cambiar de medida: el estado se devuelve como estaba
    var unidad = gl.getParameter(0x84E0);
    gl.activeTexture(0x84C0);
    var textura = gl.getParameter(0x8069), dibujo = gl.getParameter(0x8CA6), lectura = gl.getParameter(0x8CAA);
    if (!m.pBordes) m.pBordes = PuchiMejora.programa(gl, PuchiMejora.BORDES, ['t', 'paso']);
    if (modo >= 2 && !m.pEscalar) {
      m.pEscalar = PuchiMejora.programa(gl, PuchiMejora.ESCALAR, ['t', 'con', 'fin']);
      m.pNitidez = PuchiMejora.programa(gl, PuchiMejora.NITIDEZ, ['t', 'fin', 'fuerza']);
    }
    if (!m.pBordes || (modo >= 2 && (!m.pEscalar || !m.pNitidez))) m.mal = true;
    if (nuevo && !m.mal) {
      m.entrada = PuchiMejora.soltar(gl, m.entrada);
      m.bordes = PuchiMejora.soltar(gl, m.bordes);
      m.entrada = PuchiMejora.destino(gl, w, h);
      if (!m.nombre) m.nombre = GL.getNewId(GL.framebuffers);
      m.entrada.fb.name = m.nombre;
      GL.framebuffers[m.nombre] = m.entrada.fb;
    }
    if (nuevaEscala && !m.mal) {
      m.escalada = PuchiMejora.soltar(gl, m.escalada);
      m.escalada = PuchiMejora.destino(gl, sw, sh);
    }
    gl.bindTexture(0x0DE1, textura);
    gl.activeTexture(unidad);
    gl.bindFramebuffer(0x8CA9, dibujo);
    gl.bindFramebuffer(0x8CA8, lectura);
    if (m.mal) {
      if (lienzo.width != w || lienzo.height != h) { lienzo.width = w; lienzo.height = h; }
      return 0;
    }
    return m.nombre;
  },

  /** La imagen ya está en el framebuffer que dio `puchi_mejora_antes`: se pasa al lienzo con los filtros */
  puchi_mejora_pasar__deps: ['$PuchiMejora', '$GL'],
  puchi_mejora_pasar: function (fuerza) {
    var gl = GLctx, m = gl.puchiMejora;
    if (!m || !m.entrada || m.mal) return;
    var e = m.entrada, lienzo = gl.canvas, sw = lienzo.width, sh = lienzo.height;
    gl.disable(0x0BE2);
    gl.disable(0x0B71);
    gl.disable(0x0C11);
    gl.disable(0x0B44);
    gl.colorMask(true, true, true, true);
    gl.bindVertexArray(m.vao);
    gl.activeTexture(0x84C0);
    if (gl.bindSampler) gl.bindSampler(0, null);
    var bordes = null;
    if (m.modo != 1) {
      if (!m.bordes) m.bordes = PuchiMejora.destino(gl, e.w, e.h);
      bordes = m.bordes;
    }
    PuchiMejora.pasada(gl, m.pBordes, e.t, bordes && bordes.fb, e.w, e.h);
    gl.uniform1i(m.pBordes.t, 0);
    gl.uniform2f(m.pBordes.paso, 1 / e.w, 1 / e.h);
    gl.drawArrays(4, 0, 3);
    if (bordes) {
      var de = bordes.t;
      if (m.modo == 2) {
        PuchiMejora.pasada(gl, m.pEscalar, de, m.escalada.fb, sw, sh);
        gl.uniform1i(m.pEscalar.t, 0);
        gl.uniform4f(m.pEscalar.con, e.w / sw, e.h / sh, 0.5 * e.w / sw - 0.5, 0.5 * e.h / sh - 0.5);
        gl.uniform2i(m.pEscalar.fin, e.w - 1, e.h - 1);
        gl.drawArrays(4, 0, 3);
        de = m.escalada.t;
      }
      PuchiMejora.pasada(gl, m.pNitidez, de, null, sw, sh);
      gl.uniform1i(m.pNitidez.t, 0);
      gl.uniform2i(m.pNitidez.fin, sw - 1, sh - 1);
      gl.uniform1f(m.pNitidez.fuerza, fuerza);
      gl.drawArrays(4, 0, 3);
    }
    gl.bindTexture(0x0DE1, null);
    gl.bindVertexArray(null);
    gl.useProgram(null);
    GLctx.currentProgram = null;
  },
};
addToLibrary(PuchiMejoraBiblioteca);
