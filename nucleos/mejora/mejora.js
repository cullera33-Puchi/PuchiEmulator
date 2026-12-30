/**
 * «Mejorar imagen» (v0.126.0): lo último que se le hace a la imagen en PlayStation 2 y GameCube, dentro de la misma
 * tarjeta gráfica que la ha dibujado. Fuera del núcleo saldría caro: en Safari, llevar un ImageBitmap a una textura la
 * lee y la vuelve a subir por el procesador.
 *
 * Es una biblioteca de JavaScript de Emscripten (`--js-library`) para los núcleos `play`, `play2h`, `dolphin`,
 * `dolphin2h` y, desde la v0.154.0, `n64` y, desde la v0.177.0, `ppsspp`, y `azahar`, desde la v0.188.0. El núcleo dibuja su imagen terminada en una textura en lugar de en el lienzo
 * (`puchi_mejora_antes`; el de Nintendo 64 la dibuja en el lienzo y se copia de ahí, `puchi_mejora_del_lienzo`) y
 * después (`puchi_mejora_pasar`) se hacen las pasadas:
 *
 * 1. Bordes (modos 1 y 2): suaviza los dientes de sierra buscando los bordes por su brillo, como FXAA. El código es
 *    propio, a partir de la descripción del método de Timothy Lottes.
 * 2. Escalado a los puntos de la pantalla (modo 2): EASU, de AMD FidelityFX Super Resolution 1.0, con la nitidez en la
 *    misma pasada (v0.140.0). Hasta entonces eran dos a toda la pantalla, con una textura de su medida en medio y los
 *    doce puntos de EASU leídos en color. Ahora se leen cuatro de una vez, solo el brillo, que se junta antes en una
 *    pasada de la medida del juego.
 * 3. Nitidez sin escalado (modo 3, cuando la imagen ya mide más que la pantalla): RCAS, también de FSR 1.0.
 *
 * El escalado y la nitidez están adaptados a WebGL 2 desde ffx_fsr1.h:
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
 * Al volver, el contexto queda así, para que quien lleva la cuenta del estado (PuchiGl en Play!, PuchiCola en Dolphin,
 * PuchiGlN64 en Nintendo 64) lo sepa: sin programa ni conjunto de vértices, el framebuffer 0 puesto, la unidad 0 activa, la 0 y la 1 sin textura ni
 * muestreador, todos los colores activados y sin mezcla,
 * profundidad, recorte ni descarte de caras. El viewport cambia.
 */
var PuchiMejoraBiblioteca = {
  $PuchiMejora__deps: ['$GL'],
  $PuchiMejora: {
    VERTICES: '#version 300 es\nvoid main(){vec2 p=vec2(gl_VertexID&1,gl_VertexID>>1)*4.0-1.0;gl_Position=vec4(p,0.0,1.0);}',

    BORDES: `#version 300 es
precision mediump float;
uniform mediump sampler2D t;
uniform highp vec4 desde;   // dónde empieza la imagen en su textura y lo que se avanza en ella por punto
uniform highp vec4 limite;  // el centro del primer punto y el del último: lo de fuera no es suyo
out vec4 color;
vec4 sale(vec3 c) { return vec4(c, 1.0); }  // o con el brillo en el alfa, para AMPLIAR
float luz(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
vec3 toma(highp vec2 p) { return textureLod(t, clamp(p, limite.xy, limite.zw), 0.0).rgb; }
float en(highp vec2 p) { return luz(toma(p)); }
void main() {
  highp vec2 paso = desde.zw, uv = desde.xy + gl_FragCoord.xy * paso;
  vec3 cM = toma(uv);
  float m = luz(cM);
  float n = en(uv + vec2(0.0, paso.y)), s = en(uv - vec2(0.0, paso.y));
  float e = en(uv + vec2(paso.x, 0.0)), o = en(uv - vec2(paso.x, 0.0));
  float mayor = max(m, max(max(n, s), max(e, o))), menor = min(m, min(min(n, s), min(e, o)));
  float salto = mayor - menor;
  // Sin borde a la vista (lo normal en casi todos los puntos), se deja como está
  if (salto < max(0.04, mayor * 0.125)) { color = sale(cM); return; }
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
  vec3 c = toma(uv + hacia * max(borde, suelto * suelto * 0.6));
  color = sale(c);
}`,

    // El brillo de cada cuatro puntos en uno solo, para leer los dieciséis de alrededor con cinco tomas
    LUCES: `#version 300 es
precision mediump float;
uniform mediump sampler2D t;
uniform highp ivec2 fin;
out vec4 color;
float lee(highp ivec2 p) { return texelFetch(t, min(p, fin), 0).a; }
void main() {
  highp ivec2 p = ivec2(gl_FragCoord.xy);
  color = vec4(lee(p), lee(p + ivec2(1, 0)), lee(p + ivec2(0, 1)), lee(p + ivec2(1, 1)));
}`,

    // Escalado y nitidez de una vez (v0.140.0). Las cuentas de EASU se hacen solo con el brillo, y el color sale de la
    // imagen con filtro lineal, corregido con la diferencia. En lo que no tiene detalle, se queda la lineal
    AMPLIAR: `#version 300 es
precision mediump float;
uniform mediump sampler2D t;      // la imagen, con filtro lineal
uniform mediump sampler2D luces;  // el brillo de cada cuatro puntos
uniform highp vec4 con;
uniform highp vec4 medida;        // 1 / medida de la imagen y último punto
uniform float fuerza;
out vec4 color;
vec4 lee(highp ivec2 p) { return texelFetch(luces, clamp(p, ivec2(0), ivec2(medida.zw)), 0); }
void main() {
  highp vec2 pp = floor(gl_FragCoord.xy) * con.xy + con.zw;
  highp vec2 fp = floor(pp);
  vec2 q = vec2(pp - fp);
  vec3 cM = textureLod(t, (pp + 0.5) * medida.xy, 0.0).rgb;
  highp ivec2 f0 = ivec2(fp);
  vec4 C = lee(f0);                                   // f g j k
  vec2 menor2 = min(C.xy, C.zw), mayor2 = max(C.xy, C.zw);
  float menor = min(menor2.x, menor2.y), mayor = max(mayor2.x, mayor2.y);
  // Lo liso, de un tercio a dos tercios de la imagen, acaba aquí, antes de leer lo de alrededor (v0.145.0)
  if (mayor - menor < 0.012) { color = vec4(cM, 1.0); return; }
  vec4 A = lee(f0 + ivec2(-1, -1)), B = lee(f0 + ivec2(1, -1)); // a b e f   c d g h
  vec4 D = lee(f0 + ivec2(-1, 1)), E = lee(f0 + ivec2(1, 1));   // i j m n   k l o p
  vec4 izq = vec4(A.z, C.x, D.x, C.z), der = vec4(C.y, B.w, C.w, E.y);
  vec4 arr = vec4(A.y, B.x, C.x, C.y), aba = vec4(C.z, C.w, D.w, E.z);
  vec4 w = vec4((1.0 - q.x) * (1.0 - q.y), q.x * (1.0 - q.y), (1.0 - q.x) * q.y, q.x * q.y);
  float lM = dot(C, w);
  vec4 dc = abs(der - C), cb = abs(C - izq), dX = der - izq;
  vec4 lX = clamp(abs(dX) / max(max(dc, cb), vec4(1.0 / 1024.0)), 0.0, 1.0);
  vec4 ec = abs(aba - C), ca = abs(C - arr), dY = aba - arr;
  vec4 lY = clamp(abs(dY) / max(max(ec, ca), vec4(1.0 / 1024.0)), 0.0, 1.0);
  vec2 dir = vec2(dot(dX, w), dot(dY, w));
  float len = dot(lX * lX + lY * lY, w);
  float dirR = dot(dir, dir);
  dir = dirR < 1.0 / 4096.0 ? vec2(1.0, 0.0) : dir * inversesqrt(dirR);
  len *= 0.5;
  len *= len;
  float stretch = 1.0 / max(max(abs(dir.x), abs(dir.y)), 0.5);
  vec2 len2 = vec2(1.0 + (stretch - 1.0) * len, 1.0 - 0.5 * len);
  float lob = 0.5 - 0.29 * len, clp = 1.0 / lob;
  // Las doce tomas, de cuatro en cuatro
  vec2 dx = dir * len2.x, dy = vec2(-dir.y, dir.x) * len2.y;
  vec4 x0 = vec4(0.0, 1.0, 0.0, 1.0) - q.x, y0 = vec4(0.0, 0.0, 1.0, 1.0) - q.y;       // f g j k
  vec4 x1 = vec4(0.0, 1.0, 0.0, 1.0) - q.x, y1 = vec4(-1.0, -1.0, 2.0, 2.0) - q.y;     // b c n o
  vec4 x2 = vec4(-1.0, 2.0, -1.0, 2.0) - q.x, y2 = vec4(0.0, 0.0, 1.0, 1.0) - q.y;     // e h i l
  vec4 v0 = x0 * dx.x + y0 * dx.y, u0 = x0 * dy.x + y0 * dy.y;
  vec4 v1 = x1 * dx.x + y1 * dx.y, u1 = x1 * dy.x + y1 * dy.y;
  vec4 v2 = x2 * dx.x + y2 * dx.y, u2 = x2 * dy.x + y2 * dy.y;
  vec4 d0 = min(v0 * v0 + u0 * u0, clp), d1 = min(v1 * v1 + u1 * u1, clp), d2 = min(v2 * v2 + u2 * u2, clp);
  vec4 b0 = 0.4 * d0 - 1.0, b1 = 0.4 * d1 - 1.0, b2 = 0.4 * d2 - 1.0;
  vec4 a0 = lob * d0 - 1.0, a1 = lob * d1 - 1.0, a2 = lob * d2 - 1.0;
  vec4 w0 = (1.5625 * b0 * b0 - 0.5625) * a0 * a0, w1 = (1.5625 * b1 * b1 - 0.5625) * a1 * a1, w2 = (1.5625 * b2 * b2 - 0.5625) * a2 * a2;
  float suma = dot(w0, C) + dot(w1, vec4(A.y, B.x, D.w, E.z)) + dot(w2, vec4(A.z, B.w, D.x, E.y));
  float peso = dot(w0 + w1 + w2, vec4(1.0));
  float l = clamp(suma / peso, menor, mayor);
  // La nitidez: lo que el escalado añade a la imagen suavizada, reforzado, sin salirse de lo que hay alrededor
  float extra = l - lM;
  float n = clamp(l + extra * fuerza, menor - 0.15 * (mayor - menor), mayor + 0.15 * (mayor - menor));
  color = vec4(clamp(cM + (n - lM), 0.0, 1.0), 1.0);
}`,

    NITIDEZ: `#version 300 es
precision mediump float;
uniform mediump sampler2D t;
uniform highp ivec2 fin;
uniform highp ivec2 donde;  // dónde empieza su zona del lienzo
uniform float fuerza;
out vec4 color;
vec3 lee(highp ivec2 p) { return texelFetch(t, clamp(p, ivec2(0), fin), 0).rgb; }
float luz(vec3 c) { return c.b * 0.5 + (c.r * 0.5 + c.g); }
void main() {
  //    b
  //  d e f
  //    h
  highp ivec2 p = ivec2(gl_FragCoord.xy) - donde;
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

    // Lo suavizado, estirado con el filtro lineal: los bordes sin FSR cuando su zona no mide lo que la imagen (v0.189.0)
    ESTIRAR: `#version 300 es
precision mediump float;
uniform mediump sampler2D t;
uniform highp vec4 desde;
out vec4 color;
void main() { color = vec4(textureLod(t, desde.xy + gl_FragCoord.xy * desde.zw, 0.0).rgb, 1.0); }`,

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

    // Un muestreador con filtro lineal, para leer una textura del núcleo sin tocar los suyos
    lisa: function (gl, m) {
      if (m.liso) return;
      m.liso = gl.createSampler();
      gl.samplerParameteri(m.liso, 0x2800, 0x2601);
      gl.samplerParameteri(m.liso, 0x2801, 0x2601);
      gl.samplerParameteri(m.liso, 0x2802, 0x812F);
      gl.samplerParameteri(m.liso, 0x2803, 0x812F);
    },
    // El brillo de lo suavizado en el alfa, para lo que viene después
    brillo: function (codigo) {
      return codigo.replace('vec4(c, 1.0)', 'vec4(c, dot(c, vec3(0.25, 0.5, 0.25)))');
    },
    // La misma pasada con una textura de capas, como son todas las de Dolphin
    capas: function (codigo) {
      return codigo.replace('sampler2D t', 'sampler2DArray t').replace('clamp(p, limite.xy, limite.zw)', 'vec3(clamp(p, limite.xy, limite.zw), 0.0)');
    },

    // La misma pasada leyendo una imagen girada un cuarto de vuelta, como las pantallas de la 3DS (v0.202.0): `giro` dice dónde
    // empieza y cuánto mide en su textura, con los ejes cambiados
    girada: function (codigo) {
      return codigo.replace('uniform highp vec4 desde;', 'uniform highp vec4 giro;\nuniform highp vec4 desde;')
        .replace('textureLod(t, clamp(p, limite.xy, limite.zw), 0.0)', 'textureLod(t, giro.xy + clamp(p, limite.xy, limite.zw).yx * giro.zw, 0.0)');
    },

    // Una pasada: de la textura a ese framebuffer (null, el lienzo). Lo que hubiera antes no hace falta: al borrarlo, el
    // iPhone no tiene que leerlo de la memoria para volver a pintar encima
    pasada: function (gl, prog, de, a, w, h, x, y) {
      gl.bindFramebuffer(0x8D40, a);
      gl.viewport(x || 0, y || 0, w, h);
      gl.clear(0x4000);
      gl.useProgram(prog.p);
      gl.bindTexture(0x0DE1, de);
    },
  },

  /**
   * Antes de dibujar la imagen terminada, que mide w x h. Modo 0: nada (el núcleo dibuja en el lienzo, que vuelve a
   * medir w x h); 1, bordes, con el lienzo de w x h; 2, bordes y escalado a sw x sh. Devuelve el framebuffer donde
   * tiene que dibujarla, con su nombre de Emscripten, o 0 (el lienzo) si no hay que hacer nada o no se puede.
   */
  /**
   * La imagen terminada no ocupa todo el lienzo, sino esa zona, contando desde abajo a la izquierda (v0.189.0, Nintendo 3DS:
   * la pantalla principal; la otra la pinta el núcleo después). cw y ch, lo que mide el lienzo. Se llama antes que `antes`
   */
  puchi_mejora_zona__deps: ['$GL'],
  puchi_mejora_zona: function (x, y, w, h, cw, ch) {
    GLctx.puchiZona = { x: x, y: y, w: w, h: h, cw: cw, ch: ch };
  },

  puchi_mejora_antes__deps: ['$PuchiMejora', '$GL'],
  puchi_mejora_antes: function (modo, w, h, sw, sh) {
    var gl = GLctx, lienzo = gl.canvas, m = gl.puchiMejora;
    if (m && m.mal) modo = 0;
    var z = gl.puchiZona, iguales = z && z.w == w && z.h == h;
    if (z) {
      if (modo == 2 && (z.w < w || z.h < h || iguales)) modo = iguales ? 3 : 1;
      if (modo == 1 && !iguales) modo = 4;
      sw = z.cw; sh = z.ch;
    } else if (modo != 2 || sw < w || sh < h) { sw = w; sh = h; if (modo == 2) modo = 3; }
    if (lienzo.width != sw || lienzo.height != sh) { lienzo.width = sw; lienzo.height = sh; }
    if (!modo) {
      if (m && m.entrada) {
        m.entrada = PuchiMejora.soltar(gl, m.entrada);
        m.bordes = PuchiMejora.soltar(gl, m.bordes);
        m.luces = PuchiMejora.soltar(gl, m.luces);
        GL.framebuffers[m.nombre] = null;
        m.nombre = 0;
      }
      return 0;
    }
    if (!m) m = gl.puchiMejora = { nombre: 0, entrada: null, bordes: null, luces: null, vao: gl.createVertexArray() };
    m.modo = modo;
    var nuevo = !m.entrada || m.entrada.w != w || m.entrada.h != h;
    if (!nuevo && (modo == 1 ? m.pBordes : modo == 2 ? m.pAmpliar : modo == 3 ? m.pNitidez : m.pEstirar)) return m.nombre;
    // Solo al cambiar de medida o de modo: el estado se devuelve como estaba
    var unidad = gl.getParameter(0x84E0);
    gl.activeTexture(0x84C0);
    var textura = gl.getParameter(0x8069), dibujo = gl.getParameter(0x8CA6), lectura = gl.getParameter(0x8CAA);
    if ((modo == 1 || modo == 4) && !m.pBordes) m.pBordes = PuchiMejora.programa(gl, PuchiMejora.BORDES, ['t', 'desde', 'limite']);
    if ((modo == 2 || modo == 3) && !m.pBrillo) m.pBrillo = PuchiMejora.programa(gl, PuchiMejora.brillo(PuchiMejora.BORDES), ['t', 'desde', 'limite']);
    if (modo == 2 && !m.pAmpliar) {
      m.pLuces = PuchiMejora.programa(gl, PuchiMejora.LUCES, ['t', 'fin']);
      m.pAmpliar = PuchiMejora.programa(gl, PuchiMejora.AMPLIAR, ['t', 'luces', 'con', 'medida', 'fuerza']);
    }
    if (modo == 3 && !m.pNitidez) m.pNitidez = PuchiMejora.programa(gl, PuchiMejora.NITIDEZ, ['t', 'fin', 'donde', 'fuerza']);
    if (modo == 4 && !m.pEstirar) m.pEstirar = PuchiMejora.programa(gl, PuchiMejora.ESTIRAR, ['t', 'desde']);
    if (modo == 1 || modo == 4 ? !m.pBordes || (modo == 4 && !m.pEstirar) : !m.pBrillo || (modo == 2 ? !m.pLuces || !m.pAmpliar : !m.pNitidez)) m.mal = true;
    if (nuevo && !m.mal) {
      m.entrada = PuchiMejora.soltar(gl, m.entrada);
      m.bordes = PuchiMejora.soltar(gl, m.bordes);
      m.luces = PuchiMejora.soltar(gl, m.luces);
      m.entrada = PuchiMejora.destino(gl, w, h);
      if (!m.nombre) m.nombre = GL.getNewId(GL.framebuffers);
      m.entrada.fb.name = m.nombre;
      GL.framebuffers[m.nombre] = m.entrada.fb;
    }
    gl.bindTexture(0x0DE1, textura);
    gl.activeTexture(unidad);
    gl.bindFramebuffer(0x8CA9, dibujo);
    gl.bindFramebuffer(0x8CA8, lectura);
    if (m.mal) {
      if (!z && (lienzo.width != w || lienzo.height != h)) { lienzo.width = w; lienzo.height = h; }
      return 0;
    }
    return m.nombre;
  },

  /**
   * La imagen terminada, sin copiarla antes al framebuffer de `puchi_mejora_antes` (v0.142.0): la primera pasada la lee
   * de la textura del núcleo, en la que empieza en x, y y mide lo que se dijo. Con la fila 0 arriba. Hace falta que no
   * haya que estirarla ni cambiarle los colores. Es una pasada menos, con su lectura y su escritura en la memoria.
   */
  puchi_mejora_directa__deps: ['$PuchiMejora', '$GL'],
  puchi_mejora_directa: function (textura, capas, x, y, ancho, alto) {
    var gl = GLctx, m = gl.puchiMejora;
    if (!m || !m.entrada || m.mal || !GL.textures[textura]) return 0;
    var cual = (m.modo == 1 ? 'pBordes' : 'pBrillo') + (capas ? 'Capas' : '');
    if (!m[cual]) {
      var codigo = PuchiMejora.capas(PuchiMejora.BORDES);
      m[cual] = PuchiMejora.programa(gl, m.modo == 1 ? codigo : PuchiMejora.brillo(codigo), ['t', 'desde', 'limite']);
      if (!m[cual]) return 0;
    }
    PuchiMejora.lisa(gl, m);
    m.directa = { p: m[cual], t: GL.textures[textura], capas: capas, x: x, y: y, w: ancho, h: alto };
    return 1;
  },

  /**
   * Lo mismo con una imagen girada (v0.202.0, Nintendo 3DS): sus pantallas van de lado en la memoria, y girarlas antes era una
   * pasada solo para eso. Mide lo que se dijo en `puchi_mejora_antes`, punto por punto; con los ejes cambiados, empieza en gx, gy
   * de la textura y ocupa gw, gh (de 0 a 1, y en negativo si va al revés)
   */
  puchi_mejora_girada__deps: ['$PuchiMejora', '$GL'],
  puchi_mejora_girada: function (textura, gx, gy, gw, gh) {
    var gl = GLctx, m = gl.puchiMejora;
    if (!m || !m.entrada || m.mal || !GL.textures[textura]) return 0;
    var cual = m.modo == 1 || m.modo == 4 ? 'pBordesGiro' : 'pBrilloGiro';
    if (!m[cual]) {
      var codigo = PuchiMejora.girada(PuchiMejora.BORDES);
      m[cual] = PuchiMejora.programa(gl, cual == 'pBordesGiro' ? codigo : PuchiMejora.brillo(codigo), ['t', 'giro', 'desde', 'limite']);
      if (!m[cual]) return 0;
    }
    PuchiMejora.lisa(gl, m);
    m.directa = { p: m[cual], t: GL.textures[textura], giro: [gx, gy, gw, gh] };
    return 1;
  },

  /**
   * Para un núcleo que dibuja su imagen terminada en el lienzo y no sabe dibujarla en otro sitio (v0.154.0, Nintendo 64):
   * después de dibujarla, la copia al framebuffer que dio `puchi_mejora_antes`. La imagen mide lo que se dijo allí y
   * empieza en la esquina de abajo a la izquierda del lienzo, que con el escalado es más grande que ella. Con
   * `blitFramebuffer` y no con `copyTexSubImage2D`: el lienzo no tiene alfa y la textura sí, y esa copia no se admite.
   * Después va `puchi_mejora_pasar`, que deja el contexto como dice su aviso. Devuelve 1 si ha copiado y 0 si no hay
   * nada que hacer, sin tocar el contexto. La primera copia a una textura nueva se comprueba: si el navegador no la
   * admite, no hay más mejora, se dice y devuelve -1, con el contexto como lo deja `puchi_mejora_pasar` y la imagen del
   * lienzo sin filtrar (quien llama no la enseña).
   */
  puchi_mejora_del_lienzo__deps: ['$GL'],
  puchi_mejora_del_lienzo: function () {
    var gl = GLctx, m = gl.puchiMejora;
    if (!m || !m.entrada || m.mal) return 0;
    var e = m.entrada;
    // El recorte es lo único del dibujo que afecta a una copia así
    gl.disable(0x0C11);
    gl.bindFramebuffer(0x8CA8, null);
    gl.bindFramebuffer(0x8CA9, e.fb);
    // Los errores que hubiera de antes no son de esta copia
    if (!e.probada) for (var i = 0; i < 16 && gl.getError(); i++);
    gl.blitFramebuffer(0, 0, e.w, e.h, 0, 0, e.w, e.h, 0x4000, 0x2600);
    if (e.probada) return 1;
    e.probada = true;
    var fallo = gl.getError();
    if (!fallo) return 1;
    m.mal = true;
    err('mejora de la imagen: no se puede copiar del lienzo (' + fallo + ')');
    gl.disable(0x0BE2);
    gl.disable(0x0B71);
    gl.disable(0x0B44);
    gl.colorMask(true, true, true, true);
    gl.bindVertexArray(null);
    gl.useProgram(null);
    GLctx.currentProgram = null;
    gl.activeTexture(0x84C1);
    gl.bindTexture(0x0DE1, null);
    if (gl.bindSampler) gl.bindSampler(1, null);
    gl.activeTexture(0x84C0);
    gl.bindTexture(0x0DE1, null);
    if (gl.bindSampler) gl.bindSampler(0, null);
    gl.bindFramebuffer(0x8D40, null);
    return -1;
  },

  /** La imagen ya está en el framebuffer que dio `puchi_mejora_antes`: se pasa al lienzo con los filtros */
  puchi_mejora_pasar__deps: ['$PuchiMejora', '$GL'],
  puchi_mejora_pasar: function (fuerza, baja) {
    var gl = GLctx, m = gl.puchiMejora;
    if (!m || !m.entrada || m.mal) return;
    var e = m.entrada, lienzo = gl.canvas, z = gl.puchiZona, sw = z ? z.w : lienzo.width, sh = z ? z.h : lienzo.height;
    var zx = z ? z.x : 0, zy = z ? z.y : 0;
    gl.disable(0x0BE2);
    gl.disable(0x0B71);
    gl.disable(0x0C11);
    gl.disable(0x0B44);
    gl.colorMask(true, true, true, true);
    gl.bindVertexArray(m.vao);
    gl.activeTexture(0x84C0);
    if (gl.bindSampler) gl.bindSampler(0, null);
    var bordes = null, p = m.pBordes;
    if (m.modo != 1) {
      if (!m.bordes) m.bordes = PuchiMejora.destino(gl, e.w, e.h);
      if (m.modo == 2 && !m.luces) m.luces = PuchiMejora.destino(gl, e.w, e.h);
      bordes = m.bordes;
      if (m.modo != 4) p = m.pBrillo;
    }
    var d = m.directa;
    m.directa = null;
    if (d && d.giro) {
      p = d.p;
      PuchiMejora.pasada(gl, p, d.t, bordes && bordes.fb, e.w, e.h, bordes ? 0 : zx, bordes ? 0 : zy);
      gl.bindSampler(0, m.liso);
      gl.uniform4f(p.giro, d.giro[0], d.giro[1], d.giro[2], d.giro[3]);
      gl.uniform4f(p.desde, bordes ? 0 : -zx / e.w, bordes ? 0 : -zy / e.h, 1 / e.w, 1 / e.h);
      gl.uniform4f(p.limite, 0.5 / e.w, 0.5 / e.h, 1 - 0.5 / e.w, 1 - 0.5 / e.h);
    } else if (d) {
      p = d.p;
      PuchiMejora.pasada(gl, p, d.capas ? null : d.t, bordes && bordes.fb, e.w, e.h);
      if (d.capas) gl.bindTexture(0x8C1A, d.t);
      gl.bindSampler(0, m.liso);
      gl.uniform4f(p.desde, d.x / d.w, (d.y + e.h) / d.h, 1 / d.w, -1 / d.h);
      gl.uniform4f(p.limite, (d.x + 0.5) / d.w, (d.y + 0.5) / d.h, (d.x + e.w - 0.5) / d.w, (d.y + e.h - 0.5) / d.h);
    } else {
      PuchiMejora.pasada(gl, p, e.t, bordes && bordes.fb, e.w, e.h, bordes ? 0 : zx, bordes ? 0 : zy);
      gl.uniform4f(p.desde, bordes ? 0 : -zx / e.w, bordes ? 0 : -zy / e.h, 1 / e.w, 1 / e.h);
      gl.uniform4f(p.limite, 0.5 / e.w, 0.5 / e.h, 1 - 0.5 / e.w, 1 - 0.5 / e.h);
    }
    gl.uniform1i(p.t, 0);
    gl.drawArrays(4, 0, 3);
    if (d) {
      if (d.capas) gl.bindTexture(0x8C1A, null);
      gl.bindSampler(0, null);
    }
    // La 1, sin textura en todos los modos, para que los núcleos lo sepan
    gl.activeTexture(0x84C1);
    gl.bindTexture(0x0DE1, null);
    if (gl.bindSampler) gl.bindSampler(1, null);
    gl.activeTexture(0x84C0);
    if (m.modo == 2) {
      p = m.pLuces;
      PuchiMejora.pasada(gl, p, bordes.t, m.luces.fb, e.w, e.h);
      gl.uniform1i(p.t, 0);
      gl.uniform2i(p.fin, e.w - 1, e.h - 1);
      gl.drawArrays(4, 0, 3);
      p = m.pAmpliar;
      PuchiMejora.pasada(gl, p, bordes.t, null, sw, sh, zx, zy);
      gl.activeTexture(0x84C1);
      gl.bindTexture(0x0DE1, m.luces.t);
      gl.uniform1i(p.t, 0);
      gl.uniform1i(p.luces, 1);
      gl.uniform4f(p.con, e.w / sw, e.h / sh, (0.5 - zx) * e.w / sw - 0.5, (0.5 - zy) * e.h / sh - 0.5 + (baja || 0));
      gl.uniform4f(p.medida, 1 / e.w, 1 / e.h, e.w - 1, e.h - 1);
      // La misma nitidez que las dos pasadas de antes, medida con imágenes de los juegos
      gl.uniform1f(p.fuerza, fuerza * 1.5);
      gl.drawArrays(4, 0, 3);
      gl.bindTexture(0x0DE1, null);
      gl.activeTexture(0x84C0);
    } else if (m.modo == 3) {
      p = m.pNitidez;
      PuchiMejora.pasada(gl, p, bordes.t, null, sw, sh, zx, zy);
      gl.uniform1i(p.t, 0);
      gl.uniform2i(p.fin, sw - 1, sh - 1);
      gl.uniform2i(p.donde, zx, zy);
      gl.uniform1f(p.fuerza, fuerza);
      gl.drawArrays(4, 0, 3);
    } else if (m.modo == 4) {
      p = m.pEstirar;
      PuchiMejora.pasada(gl, p, bordes.t, null, sw, sh, zx, zy);
      gl.uniform1i(p.t, 0);
      gl.uniform4f(p.desde, -zx / sw, -zy / sh, 1 / sw, 1 / sh);
      gl.drawArrays(4, 0, 3);
    }
    gl.bindTexture(0x0DE1, null);
    gl.bindVertexArray(null);
    gl.useProgram(null);
    GLctx.currentProgram = null;
  },
};
addToLibrary(PuchiMejoraBiblioteca);
