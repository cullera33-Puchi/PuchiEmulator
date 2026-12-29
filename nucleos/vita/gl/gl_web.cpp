// El dibujo de Vita3K está escrito para OpenGL 4.3 de escritorio. Aquí está lo que le falta a WebGL 2: cada función
// que el navegador no tiene (o que en Safari cuesta una espera a la tarjeta gráfica) se hace con las que sí tiene, y
// el estado se lleva en la app para no preguntarlo ni repetirlo.
#define GL_GLEXT_PROTOTYPES
#include "gl_web.h"

#include <tuple>
#include <set>
#include <GLES3/gl3.h>
#include <GLES2/gl2ext.h>
#include <emscripten.h>
#include <emscripten/html5.h>

#include <algorithm>
#include <array>
#include <bit>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <string_view>
#include <unordered_map>
#include <unordered_set>
#include <vector>

PvGlCuentas pv_gl;

namespace {
// Constantes de escritorio que no están en las cabeceras de ES
constexpr GLenum TEXTURE_LOD_BIAS = 0x8501, TEXTURE_SWIZZLE_RGBA = 0x8E46, TEXTURE_SRGB_DECODE = 0x8A48;
constexpr GLenum TEXTURE_BORDER_COLOR = 0x1004, POLYGON_MODE = 0x0B40, FRAMEBUFFER_SRGB = 0x8DB9;
constexpr GLenum SHADER_STORAGE_BUFFER = 0x90D2, TEXTURE_IMMUTABLE = 0x912F, SAMPLES_PASSED = 0x8914;
constexpr GLenum CLAMP_TO_BORDER = 0x812D, MIRROR_CLAMP_TO_EDGE = 0x8743, GL_CLAMP_ANTIGUO = 0x2900;
constexpr GLenum BGRA = 0x80E1, INT_8888_REV = 0x8367, INT_8888 = 0x8035, SHORT_1555_REV = 0x8366, SHORT_4444_REV = 0x8365;
constexpr GLenum R16 = 0x822A, RG16 = 0x822C, RGBA16 = 0x805B, R16_SNORM = 0x8F98, RG16_SNORM = 0x8F99, RGBA16_SNORM = 0x8F9B;
constexpr int UNIDADES = 32;

struct Textura {
    GLenum destino = 0, interno = 0;
    GLsizei ancho = 0, alto = 0;
    int niveles = 1;
    bool inmutable = false;
    GLint canales[4] = { GL_RED, GL_GREEN, GL_BLUE, GL_ALPHA };
    GLint min = GL_NEAREST_MIPMAP_LINEAR, mag = GL_LINEAR, s = GL_REPEAT, t = GL_REPEAT, max_nivel = 1000, srgb = 0x8A49, lod_min = -1000;
    GLfloat aniso = 1;
};
struct Mapa {
    void *datos = nullptr;
    GLintptr desde = 0;
    GLsizeiptr tam = 0;
    GLbitfield acceso = 0;
};
struct Muestra {
    GLint donde = -1; // uniform con el orden de los canales
    int unidad = 0;
    int hueco = 0; // de qué clase es: 0, 2D; 1, cubo; 2, 2D por capas
    GLint puesto[4] = { -1, -1, -1, -1 };
};
struct Programa {
    bool preparado = false;
    bool numera = false; // usa el número del vértice: no se puede sumar nada a los índices
    std::vector<Muestra> muestras;
};

std::unordered_map<GLuint, Textura> texturas;
std::unordered_map<GLuint, Programa> programas;
std::unordered_map<GLuint, std::string> notas; // sombreador -> lo que apunta su cabecera
std::unordered_map<GLuint, std::vector<GLuint>> pegados; // programa -> sombreadores
std::unordered_map<GLenum, Mapa> mapas;
std::unordered_map<GLenum, GLuint> bufers;
std::unordered_map<GLuint, GLuint> indices_de_vao;
std::unordered_map<GLenum, bool> encendido;
std::unordered_map<GLenum, GLint> almacen;
std::array<std::array<GLuint, 4>, UNIDADES> puestas{};
std::array<GLuint, UNIDADES> muestreadores{};
GLuint unidad = 0, programa = 0, vao = 0, fb_dibujo = 0, fb_lectura = 0;
GLint vista[4] = { 0, 0, 0, 0 }, recorte[4] = { 0, 0, 0, 0 };
GLboolean mascara[4] = { 1, 1, 1, 1 }, mascara_z = 1;
GLuint fb_a = 0, fb_b = 0; // para copiar y leer texturas
bool norma16 = false;
std::unordered_set<GLuint> rellenos; // las profundidades de las escenas que no llevan ninguna: no hay nada que conservar

int hueco(GLenum destino) {
    switch (destino) {
    case GL_TEXTURE_2D: return 0;
    case GL_TEXTURE_CUBE_MAP: return 1;
    case GL_TEXTURE_2D_ARRAY: return 2;
    default: return 3;
    }
}
GLenum destino_de_cara(GLenum d) {
    return d >= GL_TEXTURE_CUBE_MAP_POSITIVE_X && d <= GL_TEXTURE_CUBE_MAP_NEGATIVE_Z ? GL_TEXTURE_CUBE_MAP : d;
}
Textura &actual(GLenum destino) { return texturas[puestas[unidad][hueco(destino_de_cara(destino))]]; }

void avisa(const char *que, unsigned v = 0) {
    static std::unordered_set<std::string> dichos;
    char b[160];
    snprintf(b, sizeof b, "[gl] %s %#x", que, v);
    if (dichos.insert(b).second)
        fprintf(stderr, "%s\n", b);
}

// Formatos: WebGL 2 pide el formato interno con tamaño y la pareja exacta de formato y tipo
bool es_profundidad(GLenum f) {
    return f == GL_DEPTH_STENCIL || f == GL_DEPTH24_STENCIL8 || f == GL_DEPTH32F_STENCIL8 || f == GL_DEPTH_COMPONENT || f == GL_DEPTH_COMPONENT16
        || f == GL_DEPTH_COMPONENT24 || f == GL_DEPTH_COMPONENT32F;
}
bool es_comprimido(GLenum f) {
    return (f >= 0x83F0 && f <= 0x83F3) || (f >= 0x8C4C && f <= 0x8C4F) || (f >= 0x9270 && f <= 0x9279) || (f >= 0x93B0 && f <= 0x93DD) || (f >= 0x8DBB && f <= 0x8DBE) || (f >= 0x8E8C && f <= 0x8E8F);
}
bool es_srgb(GLenum f) { return f == GL_SRGB8_ALPHA8 || f == GL_SRGB8; }
struct Pareja {
    GLenum formato, tipo;
    int bytes;
};
Pareja pareja(GLenum interno) {
    switch (interno) {
    case GL_R8: return { GL_RED, GL_UNSIGNED_BYTE, 1 };
    case GL_R8_SNORM: return { GL_RED, GL_BYTE, 1 };
    case GL_RG8: return { GL_RG, GL_UNSIGNED_BYTE, 2 };
    case GL_RG8_SNORM: return { GL_RG, GL_BYTE, 2 };
    case GL_RGB8:
    case GL_SRGB8: return { GL_RGB, GL_UNSIGNED_BYTE, 3 };
    case GL_RGB565: return { GL_RGB, GL_UNSIGNED_SHORT_5_6_5, 2 };
    case GL_RGBA4: return { GL_RGBA, GL_UNSIGNED_SHORT_4_4_4_4, 2 };
    case GL_RGB5_A1: return { GL_RGBA, GL_UNSIGNED_SHORT_5_5_5_1, 2 };
    case GL_RGB10_A2: return { GL_RGBA, GL_UNSIGNED_INT_2_10_10_10_REV, 4 };
    case GL_RGBA8_SNORM: return { GL_RGBA, GL_BYTE, 4 };
    case GL_R11F_G11F_B10F: return { GL_RGB, GL_UNSIGNED_INT_10F_11F_11F_REV, 4 };
    case GL_R16F: return { GL_RED, GL_HALF_FLOAT, 2 };
    case GL_RG16F: return { GL_RG, GL_HALF_FLOAT, 4 };
    case GL_RGB16F: return { GL_RGB, GL_HALF_FLOAT, 6 };
    case GL_RGBA16F: return { GL_RGBA, GL_HALF_FLOAT, 8 };
    case GL_R32F: return { GL_RED, GL_FLOAT, 4 };
    case GL_RG32F: return { GL_RG, GL_FLOAT, 8 };
    case GL_RGBA32F: return { GL_RGBA, GL_FLOAT, 16 };
    case GL_R32UI: return { GL_RED_INTEGER, GL_UNSIGNED_INT, 4 };
    case GL_R32I: return { GL_RED_INTEGER, GL_INT, 4 };
    case GL_RG32UI: return { GL_RG_INTEGER, GL_UNSIGNED_INT, 8 };
    case GL_RGBA16UI: return { GL_RGBA_INTEGER, GL_UNSIGNED_SHORT, 8 };
    case GL_DEPTH24_STENCIL8: return { GL_DEPTH_STENCIL, GL_UNSIGNED_INT_24_8, 4 };
    case GL_DEPTH32F_STENCIL8: return { GL_DEPTH_STENCIL, GL_FLOAT_32_UNSIGNED_INT_24_8_REV, 8 };
    case GL_DEPTH_COMPONENT32F: return { GL_DEPTH_COMPONENT, GL_FLOAT, 4 };
    case GL_DEPTH_COMPONENT24: return { GL_DEPTH_COMPONENT, GL_UNSIGNED_INT, 4 };
    default: return { GL_RGBA, GL_UNSIGNED_BYTE, 4 };
    }
}
GLenum con_tamano(GLenum interno, GLenum formato, GLenum tipo) {
    switch (interno) {
    case GL_RGBA:
        if (tipo == GL_UNSIGNED_SHORT_4_4_4_4 || tipo == SHORT_4444_REV)
            return GL_RGBA4;
        if (tipo == GL_UNSIGNED_SHORT_5_5_5_1 || tipo == SHORT_1555_REV)
            return GL_RGB5_A1;
        return GL_RGBA8;
    case GL_RGB: return tipo == GL_UNSIGNED_SHORT_5_6_5 ? GL_RGB565 : GL_RGB8;
    case GL_RED: return GL_R8;
    case GL_RG: return GL_RG8;
    case GL_DEPTH_STENCIL: return GL_DEPTH24_STENCIL8;
    case GL_DEPTH_COMPONENT: return GL_DEPTH_COMPONENT24;
    // Sin la extensión de 16 bits, coma flotante de 16
    case R16:
    case R16_SNORM: return GL_R16F;
    case RG16:
    case RG16_SNORM: return GL_RG16F;
    case RGBA16:
    case RGBA16_SNORM: return GL_RGBA16F;
    default: return interno;
    }
    (void)formato;
}
int componentes(GLenum formato) {
    switch (formato) {
    case GL_RED:
    case GL_RED_INTEGER: return 1;
    case GL_RG:
    case GL_RG_INTEGER: return 2;
    case GL_RGB: return 3;
    default: return 4;
    }
}
int bytes_de(GLenum formato, GLenum tipo) {
    switch (tipo) {
    case GL_UNSIGNED_BYTE:
    case GL_BYTE: return componentes(formato);
    case GL_UNSIGNED_SHORT:
    case GL_SHORT:
    case GL_HALF_FLOAT: return 2 * componentes(formato);
    case GL_UNSIGNED_SHORT_4_4_4_4:
    case GL_UNSIGNED_SHORT_5_5_5_1:
    case GL_UNSIGNED_SHORT_5_6_5:
    case SHORT_1555_REV:
    case SHORT_4444_REV: return 2;
    case GL_FLOAT:
    case GL_UNSIGNED_INT:
    case GL_INT: return 4 * componentes(formato);
    case GL_FLOAT_32_UNSIGNED_INT_24_8_REV: return 8;
    default: return 4;
    }
}
uint16_t a_medio(float v) {
    uint32_t x;
    memcpy(&x, &v, 4);
    const uint32_t s = (x >> 16) & 0x8000;
    int e = static_cast<int>((x >> 23) & 0xFF) - 112;
    const uint32_t m = x & 0x7FFFFF;
    if (e <= 0)
        return static_cast<uint16_t>(e < -10 ? s : s | (((m | 0x800000) >> (1 - e)) + 0x1000) >> 13);
    if (e >= 31)
        return static_cast<uint16_t>(s | 0x7C00);
    return static_cast<uint16_t>(s | (((static_cast<uint32_t>(e) << 23 | m) + 0x1000) >> 13));
}

struct Atado { // deja la textura en su unidad y vuelve a poner la que había
    GLenum destino;
    GLuint antes;
    Atado(GLenum d, GLuint t)
        : destino(d)
        , antes(puestas[unidad][hueco(d)]) {
        if (antes != t)
            glBindTexture(d, t);
        cual = t;
    }
    ~Atado() {
        if (antes != cual)
            glBindTexture(destino, antes);
    }
    GLuint cual;
};
struct Lectura { // marco de lectura propio
    GLuint antes = fb_lectura;
    bool profundo;
    Lectura(GLuint textura, GLint nivel = 0)
        : profundo(es_profundidad(texturas[textura].interno)) {
        if (!fb_a)
            glGenFramebuffers(1, &fb_a);
        glBindFramebuffer(GL_READ_FRAMEBUFFER, fb_a);
        glFramebufferTexture2D(GL_READ_FRAMEBUFFER, profundo ? GL_DEPTH_STENCIL_ATTACHMENT : GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, textura, nivel);
    }
    ~Lectura() {
        glFramebufferTexture2D(GL_READ_FRAMEBUFFER, profundo ? GL_DEPTH_STENCIL_ATTACHMENT : GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, 0, 0);
        glBindFramebuffer(GL_READ_FRAMEBUFFER, antes);
    }
};
} // namespace

// ------------------------------------------------------------------ estado
static const GLubyte *w_GetString(GLenum n) {
    if (n == GL_VERSION)
        return reinterpret_cast<const GLubyte *>("4.3.0 WebGL 2");
    if (n == GL_SHADING_LANGUAGE_VERSION)
        return reinterpret_cast<const GLubyte *>("4.30");
    return glGetString(n);
}

// Los nombres de las extensiones de WebGL no son los de OpenGL
static std::vector<std::string> &extensiones() {
    static std::vector<std::string> lista;
    if (lista.empty()) {
        GLint n = 0;
        glGetIntegerv(GL_NUM_EXTENSIONS, &n);
        for (GLint i = 0; i < n; i++)
            lista.emplace_back(reinterpret_cast<const char *>(glGetStringi(GL_EXTENSIONS, i)));
        const auto tiene = [&](const char *e) { return std::find(lista.begin(), lista.end(), e) != lista.end(); };
        if (tiene("GL_WEBGL_compressed_texture_s3tc") && !tiene("GL_EXT_texture_compression_s3tc"))
            lista.emplace_back("GL_EXT_texture_compression_s3tc");
        if (tiene("GL_WEBGL_compressed_texture_astc") && !tiene("GL_KHR_texture_compression_astc_ldr"))
            lista.emplace_back("GL_KHR_texture_compression_astc_ldr");
        if (tiene("GL_WEBGL_compressed_texture_etc"))
            lista.emplace_back("GL_ARB_ES3_compatibility");
        norma16 = tiene("GL_EXT_texture_norm16");
        // Lo que no se puede usar aunque se anuncie
        std::erase_if(lista, [](const std::string &e) { return e == "GL_EXT_clip_control" || e == "GL_ARB_clip_control" || e == "GL_EXT_shader_framebuffer_fetch"; });
        if (lista.empty())
            lista.emplace_back("GL_PUCHI");
    }
    return lista;
}
static const GLubyte *w_GetStringi(GLenum n, GLuint i) {
    if (n != GL_EXTENSIONS)
        return glGetStringi(n, i);
    auto &l = extensiones();
    return i < l.size() ? reinterpret_cast<const GLubyte *>(l[i].c_str()) : nullptr;
}

static void w_GetIntegerv(GLenum n, GLint *v) {
    switch (n) {
    case GL_NUM_EXTENSIONS: *v = static_cast<GLint>(extensiones().size()); return;
    case GL_MAJOR_VERSION: *v = 4; return;
    case GL_MINOR_VERSION: *v = 3; return;
    case POLYGON_MODE: v[0] = v[1] = 0x1B02; return;
    case GL_ACTIVE_TEXTURE: *v = static_cast<GLint>(GL_TEXTURE0 + unidad); return;
    case GL_CURRENT_PROGRAM: *v = static_cast<GLint>(programa); return;
    case GL_TEXTURE_BINDING_2D: *v = static_cast<GLint>(puestas[unidad][0]); return;
    case GL_TEXTURE_BINDING_CUBE_MAP: *v = static_cast<GLint>(puestas[unidad][1]); return;
    case GL_TEXTURE_BINDING_2D_ARRAY: *v = static_cast<GLint>(puestas[unidad][2]); return;
    case GL_SAMPLER_BINDING: *v = static_cast<GLint>(muestreadores[unidad]); return;
    case GL_VERTEX_ARRAY_BINDING: *v = static_cast<GLint>(vao); return;
    case GL_DRAW_FRAMEBUFFER_BINDING: *v = static_cast<GLint>(fb_dibujo); return;
    case GL_READ_FRAMEBUFFER_BINDING: *v = static_cast<GLint>(fb_lectura); return;
    case GL_ARRAY_BUFFER_BINDING: *v = static_cast<GLint>(bufers[GL_ARRAY_BUFFER]); return;
    case GL_ELEMENT_ARRAY_BUFFER_BINDING: *v = static_cast<GLint>(indices_de_vao[vao]); return;
    case GL_PIXEL_PACK_BUFFER_BINDING: *v = static_cast<GLint>(bufers[GL_PIXEL_PACK_BUFFER]); return;
    case GL_PIXEL_UNPACK_BUFFER_BINDING: *v = static_cast<GLint>(bufers[GL_PIXEL_UNPACK_BUFFER]); return;
    case GL_UNIFORM_BUFFER_BINDING: *v = static_cast<GLint>(bufers[GL_UNIFORM_BUFFER]); return;
    case GL_VIEWPORT: memcpy(v, vista, sizeof vista); return;
    case GL_SCISSOR_BOX: memcpy(v, recorte, sizeof recorte); return;
    case GL_PACK_ALIGNMENT:
    case GL_UNPACK_ALIGNMENT: {
        auto it = almacen.find(n);
        *v = it == almacen.end() ? 4 : it->second;
        return;
    }
    case GL_PACK_ROW_LENGTH:
    case GL_UNPACK_ROW_LENGTH:
    case GL_UNPACK_SKIP_PIXELS:
    case GL_UNPACK_SKIP_ROWS:
    case GL_PACK_SKIP_PIXELS:
    case GL_PACK_SKIP_ROWS: *v = almacen[n]; return;
    case 0x90DF: *v = 256; return; // alineación de los bloques de datos
    case 0x90DE: *v = 65536; return;
    default: pv_gl.preguntas++; glGetIntegerv(n, v);
    }
}
static void w_GetBooleanv(GLenum n, GLboolean *v) {
    if (n == GL_COLOR_WRITEMASK)
        memcpy(v, mascara, 4);
    else if (n == GL_DEPTH_WRITEMASK)
        *v = mascara_z;
    else {
        pv_gl.preguntas++;
        glGetBooleanv(n, v);
    }
}
static bool capacidad_web(GLenum c) {
    switch (c) {
    case GL_BLEND:
    case GL_CULL_FACE:
    case GL_DEPTH_TEST:
    case GL_DITHER:
    case GL_POLYGON_OFFSET_FILL:
    case GL_SAMPLE_ALPHA_TO_COVERAGE:
    case GL_SAMPLE_COVERAGE:
    case GL_SCISSOR_TEST:
    case GL_STENCIL_TEST:
    case GL_RASTERIZER_DISCARD: return true;
    default: return false;
    }
}
static void w_Enable(GLenum c) {
    bool &e = encendido[c];
    if (!e && capacidad_web(c))
        glEnable(c);
    e = true;
}
static void w_Disable(GLenum c) {
    bool &e = encendido[c];
    if (e && capacidad_web(c))
        glDisable(c);
    e = false;
}
static GLboolean w_IsEnabled(GLenum c) { return encendido[c]; }
static void w_Viewport(GLint x, GLint y, GLsizei a, GLsizei b) {
    const GLint v[4] = { x, y, a, b };
    if (memcmp(v, vista, sizeof v)) {
        memcpy(vista, v, sizeof v);
        glViewport(x, y, a, b);
    }
}
static void w_Scissor(GLint x, GLint y, GLsizei a, GLsizei b) {
    const GLint v[4] = { x, y, a, b };
    if (memcmp(v, recorte, sizeof v)) {
        memcpy(recorte, v, sizeof v);
        glScissor(x, y, a, b);
    }
}
static void w_ColorMask(GLboolean r, GLboolean g, GLboolean b, GLboolean a) {
    const GLboolean m[4] = { r, g, b, a };
    if (memcmp(m, mascara, 4)) {
        memcpy(mascara, m, 4);
        glColorMask(r, g, b, a);
    }
}
static void w_DepthMask(GLboolean z) {
    if (mascara_z != z)
        glDepthMask(z);
    mascara_z = z;
}
static void w_PixelStorei(GLenum n, GLint v) {
    switch (n) {
    case GL_PACK_ALIGNMENT:
    case GL_UNPACK_ALIGNMENT:
    case GL_PACK_ROW_LENGTH:
    case GL_UNPACK_ROW_LENGTH:
    case GL_UNPACK_SKIP_PIXELS:
    case GL_UNPACK_SKIP_ROWS:
    case GL_PACK_SKIP_PIXELS:
    case GL_PACK_SKIP_ROWS:
    case GL_UNPACK_IMAGE_HEIGHT:
    case GL_UNPACK_SKIP_IMAGES: break;
    default: almacen[n] = v; return; // los de bloques comprimidos los usa la copia de abajo
    }
    auto it = almacen.find(n);
    if (it != almacen.end() && it->second == v)
        return;
    almacen[n] = v;
    glPixelStorei(n, v);
}

// ------------------------------------------------------------------ objetos
static void w_ActiveTexture(GLenum u) {
    if (unidad != u - GL_TEXTURE0) {
        unidad = u - GL_TEXTURE0;
        glActiveTexture(u);
    }
}
static void w_BindTexture(GLenum d, GLuint t) {
    GLuint &p = puestas[unidad][hueco(d)];
    if (p == t)
        return;
    p = t;
    glBindTexture(d, t);
    if (t) {
        Textura &x = texturas[t];
        if (!x.destino)
            x.destino = d;
    }
}
static void w_DeleteTextures(GLsizei n, const GLuint *t) {
    for (GLsizei i = 0; i < n; i++) {
        texturas.erase(t[i]);
        rellenos.erase(t[i]);
        for (auto &u : puestas)
            for (GLuint &p : u)
                if (p == t[i])
                    p = 0;
    }
    glDeleteTextures(n, t);
}
static void w_BindSampler(GLuint u, GLuint s) {
    if (muestreadores[u] != s) {
        muestreadores[u] = s;
        glBindSampler(u, s);
    }
}
// WebGL no dibuja en una imagen y una profundidad de tamaños distintos, que en la consola son normales (una imagen
// pequeña con la profundidad de la pantalla). Ese marco lleva una profundidad propia del tamaño de la imagen: la del juego
// se copia en ella al empezar a dibujar y vuelve al acabar
struct Marco {
    GLuint imagen = 0, fondo = 0, propia = 0;
    GLsizei ancho = 0, alto = 0;
    GLenum interno = 0;
};
static std::unordered_map<GLuint, Marco> marcos;
void pv_gl_relleno(GLuint t) { rellenos.insert(t); }
static void w_CopyImageSubData(GLuint o, GLenum, GLint no, GLint xo, GLint yo, GLint, GLuint s, GLenum, GLint ns, GLint xs, GLint ys, GLint, GLsizei a, GLsizei h, GLsizei);

static void copia_fondo(GLuint de, GLuint a) {
    const Textura &x = texturas[de], &y = texturas[a];
    w_CopyImageSubData(de, GL_TEXTURE_2D, 0, 0, 0, 0, a, GL_TEXTURE_2D, 0, 0, 0, 0, std::min(x.ancho, y.ancho), std::min(x.alto, y.alto), 1);
}
static void deja_marco(GLuint f) {
    const auto m = marcos.find(f);
    if (m != marcos.end() && m->second.propia && !rellenos.contains(m->second.fondo))
        copia_fondo(m->second.propia, m->second.fondo);
}
// Con el marco ya puesto para dibujar
static void toma_marco(GLuint f) {
    const auto it = marcos.find(f);
    if (it == marcos.end() || !it->second.imagen || !it->second.fondo)
        return;
    Marco &m = it->second;
    const Textura ti = texturas[m.imagen], tf = texturas[m.fondo];
    const bool cuadra = ti.ancho == tf.ancho && ti.alto == tf.alto;
    if (cuadra && !m.propia)
        return;
    if (cuadra || m.ancho != ti.ancho || m.alto != ti.alto || m.interno != tf.interno) {
        if (m.propia) {
            texturas.erase(m.propia);
            glDeleteTextures(1, &m.propia);
            m.propia = 0;
        }
        if (!cuadra) {
            avisa("imagen y profundidad de tamaños distintos", (ti.ancho << 16) | ti.alto);
            avisa("  la profundidad", (tf.ancho << 16) | tf.alto);
            m.ancho = ti.ancho;
            m.alto = ti.alto;
            m.interno = tf.interno;
            glGenTextures(1, &m.propia);
            glBindTexture(GL_TEXTURE_2D, m.propia);
            glTexStorage2D(GL_TEXTURE_2D, 1, m.interno, m.ancho, m.alto);
            glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_NEAREST);
            glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_NEAREST);
            glBindTexture(GL_TEXTURE_2D, puestas[unidad][0]);
            Textura &tp = texturas[m.propia];
            tp.destino = GL_TEXTURE_2D;
            tp.interno = m.interno;
            tp.ancho = m.ancho;
            tp.alto = m.alto;
        }
        glFramebufferTexture2D(GL_DRAW_FRAMEBUFFER, GL_DEPTH_STENCIL_ATTACHMENT, GL_TEXTURE_2D, cuadra ? m.fondo : m.propia, 0);
    }
    if (!cuadra && !rellenos.contains(m.fondo))
        copia_fondo(m.fondo, m.propia);
}

static void w_BindFramebuffer(GLenum d, GLuint f) {
    const GLuint antes = fb_dibujo;
    if (d == GL_FRAMEBUFFER) {
        if (fb_dibujo == f && fb_lectura == f)
            return;
        fb_dibujo = fb_lectura = f;
    } else {
        GLuint &p = d == GL_DRAW_FRAMEBUFFER ? fb_dibujo : fb_lectura;
        if (p == f)
            return;
        p = f;
    }
    if (antes != fb_dibujo)
        deja_marco(antes);
    glBindFramebuffer(d, f);
    if (antes != fb_dibujo)
        toma_marco(f);
}
static void w_DeleteFramebuffers(GLsizei n, const GLuint *f) {
    for (GLsizei i = 0; i < n; i++) {
        if (fb_dibujo == f[i])
            fb_dibujo = 0;
        if (fb_lectura == f[i])
            fb_lectura = 0;
        const auto m = marcos.find(f[i]);
        if (m != marcos.end()) {
            if (m->second.propia) {
                texturas.erase(m->second.propia);
                glDeleteTextures(1, &m->second.propia);
            }
            marcos.erase(m);
        }
    }
    glDeleteFramebuffers(n, f);
}
static GLenum bufer_web(GLenum d) { return d == SHADER_STORAGE_BUFFER ? GL_UNIFORM_BUFFER : d; }
static void w_BindBuffer(GLenum d, GLuint b) {
    d = bufer_web(d);
    if (d == GL_ELEMENT_ARRAY_BUFFER) {
        GLuint &p = indices_de_vao[vao];
        if (p == b)
            return;
        p = b;
    } else {
        GLuint &p = bufers[d];
        if (p == b)
            return;
        p = b;
    }
    glBindBuffer(d, b);
}
static void w_BindBufferRange(GLenum d, GLuint i, GLuint b, GLintptr o, GLsizeiptr t) {
    d = bufer_web(d);
    bufers[d] = b;
    if (t <= 0)
        return;
    glBindBufferRange(d, i, b, o, (t + 15) & ~15);
}
static void w_BindBufferBase(GLenum d, GLuint i, GLuint b) {
    d = bufer_web(d);
    bufers[d] = b;
    glBindBufferBase(d, i, b);
}
static void w_DeleteBuffers(GLsizei n, const GLuint *b) {
    for (GLsizei i = 0; i < n; i++) {
        for (auto &p : bufers)
            if (p.second == b[i])
                p.second = 0;
        for (auto &p : indices_de_vao)
            if (p.second == b[i])
                p.second = 0;
    }
    glDeleteBuffers(n, b);
}
static void w_BufferData(GLenum d, GLsizeiptr t, const void *p, GLenum u) {
    if (p)
        pv_gl.bytes += t;
    glBufferData(bufer_web(d), t, p, u);
}
static void w_BufferSubData(GLenum d, GLintptr o, GLsizeiptr t, const void *p) {
    pv_gl.bytes += t;
    glBufferSubData(bufer_web(d), o, t, p);
}
static void w_BufferStorage(GLenum d, GLsizeiptr t, const void *p, GLbitfield) { glBufferData(bufer_web(d), t, p, GL_DYNAMIC_DRAW); }
static void *w_MapBufferRange(GLenum d, GLintptr o, GLsizeiptr t, GLbitfield a) {
    Mapa &m = mapas[d];
    m = { malloc(t ? t : 1), o, t, a };
    if (a & GL_MAP_READ_BIT) {
        pv_gl.lecturas++;
        emscripten_glGetBufferSubData_puchi(bufer_web(d), o, t, m.datos);
    }
    return m.datos;
}
static GLboolean w_UnmapBuffer(GLenum d) {
    Mapa &m = mapas[d];
    if (m.datos && (m.acceso & GL_MAP_WRITE_BIT))
        glBufferSubData(bufer_web(d), m.desde, m.tam, m.datos);
    free(m.datos);
    m.datos = nullptr;
    return GL_TRUE;
}
static void w_GetBufferSubData(GLenum d, GLintptr o, GLsizeiptr t, void *p) {
    pv_gl.lecturas++;
    emscripten_glGetBufferSubData_puchi(bufer_web(d), o, t, p);
}
static void w_BindVertexArray(GLuint v) {
    if (vao != v) {
        vao = v;
        glBindVertexArray(v);
    }
}
static void w_DeleteVertexArrays(GLsizei n, const GLuint *v) {
    for (GLsizei i = 0; i < n; i++) {
        indices_de_vao.erase(v[i]);
        if (vao == v[i])
            vao = 0;
    }
    glDeleteVertexArrays(n, v);
}

// Todo va en un hilo y cada dibujo lleva sus datos: no hay nada que esperar
static int marca;
static GLsync w_FenceSync(GLenum, GLbitfield) { return reinterpret_cast<GLsync>(&marca); }
static GLenum w_ClientWaitSync(GLsync, GLbitfield, GLuint64) { return GL_ALREADY_SIGNALED; }
static void w_DeleteSync(GLsync) {}
static void w_GetSynciv(GLsync, GLenum, GLsizei, GLsizei *l, GLint *v) {
    if (l)
        *l = 1;
    if (v)
        *v = GL_SIGNALED;
}
static void w_Finish() {}
static void w_BeginQuery(GLenum d, GLuint q) { glBeginQuery(d == SAMPLES_PASSED ? GL_ANY_SAMPLES_PASSED : d, q); }
static void w_EndQuery(GLenum d) { glEndQuery(d == SAMPLES_PASSED ? GL_ANY_SAMPLES_PASSED : d); }
// WebGL solo da el resultado de una consulta cuando la página ha vuelto a su bucle: preguntado antes, dice 0 («no se
// ve»). El parche de Vita3K (complete_readbacks) espera al siguiente fotograma; aquí, si se pregunta antes, «se ve»
static void w_GetQueryObjectuiv(GLuint q, GLenum que, GLuint *v) {
    if (que == GL_QUERY_RESULT) {
        GLuint lista = 0;
        glGetQueryObjectuiv(q, GL_QUERY_RESULT_AVAILABLE, &lista);
        if (!lista) {
            *v = 1;
            return;
        }
    }
    glGetQueryObjectuiv(q, que, v);
}

// ------------------------------------------------------------------ texturas
static GLint envoltura(GLint v) {
    if (v == static_cast<GLint>(CLAMP_TO_BORDER) || v == static_cast<GLint>(GL_CLAMP_ANTIGUO))
        return GL_CLAMP_TO_EDGE;
    if (v == static_cast<GLint>(MIRROR_CLAMP_TO_EDGE))
        return GL_MIRRORED_REPEAT;
    return v;
}
static void w_TexParameteri(GLenum d, GLenum n, GLint v) {
    Textura &t = actual(d);
    GLint *sitio = nullptr;
    switch (n) {
    case GL_TEXTURE_SWIZZLE_R:
    case GL_TEXTURE_SWIZZLE_G:
    case GL_TEXTURE_SWIZZLE_B:
    case GL_TEXTURE_SWIZZLE_A: t.canales[n - GL_TEXTURE_SWIZZLE_R] = v; return;
    case TEXTURE_SRGB_DECODE: t.srgb = v; return;
    case TEXTURE_LOD_BIAS: return;
    case GL_TEXTURE_WRAP_S: sitio = &t.s; v = envoltura(v); break;
    case GL_TEXTURE_WRAP_T: sitio = &t.t; v = envoltura(v); break;
    case GL_TEXTURE_MIN_FILTER: sitio = &t.min; break;
    case GL_TEXTURE_MAG_FILTER: sitio = &t.mag; break;
    case GL_TEXTURE_MAX_LEVEL: sitio = &t.max_nivel; break;
    case GL_TEXTURE_MIN_LOD: sitio = &t.lod_min; break;
    default: break;
    }
    if (sitio) {
        if (*sitio == v)
            return;
        *sitio = v;
    }
    glTexParameteri(d, n, v);
}
static void w_TexParameterf(GLenum d, GLenum n, GLfloat v) {
    if (n == TEXTURE_LOD_BIAS)
        return;
    if (n == GL_TEXTURE_MAX_ANISOTROPY_EXT) {
        GLfloat &a = actual(d).aniso;
        if (a == v)
            return;
        a = v;
    }
    glTexParameterf(d, n, v);
}
static void w_TexParameteriv(GLenum d, GLenum n, const GLint *v) {
    if (n == TEXTURE_SWIZZLE_RGBA)
        memcpy(actual(d).canales, v, 4 * sizeof(GLint));
    else if (n != TEXTURE_BORDER_COLOR)
        w_TexParameteri(d, n, *v);
}
static void w_GetTexParameteriv(GLenum d, GLenum n, GLint *v) {
    const Textura &t = actual(d);
    switch (n) {
    case GL_TEXTURE_SWIZZLE_R:
    case GL_TEXTURE_SWIZZLE_G:
    case GL_TEXTURE_SWIZZLE_B:
    case GL_TEXTURE_SWIZZLE_A: *v = t.canales[n - GL_TEXTURE_SWIZZLE_R]; break;
    case TEXTURE_SWIZZLE_RGBA: memcpy(v, t.canales, sizeof t.canales); break;
    case TEXTURE_SRGB_DECODE: *v = t.srgb; break;
    case TEXTURE_IMMUTABLE: *v = t.inmutable; break;
    case GL_TEXTURE_WRAP_S: *v = t.s; break;
    case GL_TEXTURE_WRAP_T: *v = t.t; break;
    case GL_TEXTURE_MIN_FILTER: *v = t.min; break;
    case GL_TEXTURE_MAG_FILTER: *v = t.mag; break;
    case GL_TEXTURE_MAX_LEVEL: *v = t.max_nivel; break;
    default: pv_gl.preguntas++; glGetTexParameteriv(d, n, v);
    }
}
static void w_GetTexLevelParameteriv(GLenum d, GLint nivel, GLenum n, GLint *v) {
    const Textura &t = actual(d);
    switch (n) {
    case 0x1000: *v = std::max(1, t.ancho >> nivel); break;
    case 0x1001: *v = std::max(1, t.alto >> nivel); break;
    case 0x1003: *v = static_cast<GLint>(t.interno); break;
    default: avisa("glGetTexLevelParameteriv", n); *v = 0;
    }
}
static bool filtro_muestra(GLenum n) { return n == TEXTURE_LOD_BIAS || n == TEXTURE_SRGB_DECODE || n == TEXTURE_BORDER_COLOR; }
static void w_SamplerParameteri(GLuint s, GLenum n, GLint v) {
    if (!filtro_muestra(n))
        glSamplerParameteri(s, n, n == GL_TEXTURE_WRAP_S || n == GL_TEXTURE_WRAP_T ? envoltura(v) : v);
}

// Los datos en la pareja de formato y tipo que admite el formato interno. Devuelve null si ya valen
static std::vector<uint8_t> apoyo;
static const void *a_pareja(const Pareja &p, GLenum formato, GLenum tipo, GLsizei a, GLsizei h, const void *datos) {
    if (!datos || (p.formato == formato && p.tipo == tipo))
        return nullptr;
    const int be = bytes_de(formato, tipo), bs = p.bytes;
    int fila = almacen[GL_UNPACK_ROW_LENGTH];
    if (!fila)
        fila = a;
    auto it = almacen.find(GL_UNPACK_ALIGNMENT);
    const int alin = it == almacen.end() ? 4 : it->second;
    const size_t paso = (static_cast<size_t>(fila) * be + alin - 1) / alin * alin;
    apoyo.resize(static_cast<size_t>(a) * h * bs);
    const int n = componentes(p.formato);
    for (GLsizei y = 0; y < h; y++) {
        const uint8_t *o = static_cast<const uint8_t *>(datos) + y * paso;
        uint8_t *s = apoyo.data() + static_cast<size_t>(y) * a * bs;
        if (tipo == GL_BYTE && p.tipo == GL_UNSIGNED_BYTE && be == bs) {
            memcpy(s, o, static_cast<size_t>(a) * bs); // los de paleta y PVRTC llegan ya en RGBA8 con el tipo cambiado
        } else if ((tipo == INT_8888_REV || tipo == GL_UNSIGNED_BYTE) && p.formato == GL_RGB && p.tipo == GL_UNSIGNED_BYTE) {
            for (GLsizei x = 0; x < a; x++, o += be, s += 3)
                memcpy(s, o, 3);
        } else if (formato == BGRA && p.tipo == GL_UNSIGNED_BYTE) {
            for (GLsizei x = 0; x < a; x++, o += 4, s += 4) {
                s[0] = o[2];
                s[1] = o[1];
                s[2] = o[0];
                s[3] = o[3];
            }
        } else if (p.tipo == GL_HALF_FLOAT && (tipo == GL_UNSIGNED_SHORT || tipo == GL_SHORT)) {
            auto *d = reinterpret_cast<uint16_t *>(s);
            for (GLsizei x = 0; x < a * n; x++) {
                uint16_t v;
                memcpy(&v, o + x * 2, 2);
                d[x] = a_medio(tipo == GL_SHORT ? std::max(-1.f, static_cast<int16_t>(v) / 32767.f) : v / 65535.f);
            }
        } else if (be == bs) {
            memcpy(s, o, static_cast<size_t>(a) * bs);
            avisa("pareja sin conversión", tipo);
        } else {
            memset(s, 0, static_cast<size_t>(a) * bs);
            avisa("pareja desconocida", tipo);
        }
    }
    return apoyo.data();
}
struct SinPaso { // los datos convertidos van seguidos
    GLint fila = almacen[GL_UNPACK_ROW_LENGTH], alin;
    SinPaso() {
        auto it = almacen.find(GL_UNPACK_ALIGNMENT);
        alin = it == almacen.end() ? 4 : it->second;
        w_PixelStorei(GL_UNPACK_ROW_LENGTH, 0);
        w_PixelStorei(GL_UNPACK_ALIGNMENT, 1);
    }
    ~SinPaso() {
        w_PixelStorei(GL_UNPACK_ROW_LENGTH, fila);
        w_PixelStorei(GL_UNPACK_ALIGNMENT, alin);
    }
};
static void anota(GLenum d, GLint nivel, GLenum interno, GLsizei a, GLsizei h) {
    Textura &t = actual(d);
    if (!nivel) {
        t.interno = interno;
        t.ancho = a;
        t.alto = h;
        t.niveles = 1;
    } else
        t.niveles = std::max(t.niveles, nivel + 1);
}
static void w_TexImage2D(GLenum d, GLint nivel, GLint interno, GLsizei a, GLsizei h, GLint borde, GLenum formato, GLenum tipo, const void *datos) {
    const GLenum f = con_tamano(interno, formato, tipo);
    const Pareja p = pareja(f);
    anota(d, nivel, f, a, h);
    if (datos)
        pv_gl.texturas++, pv_gl.bytes += static_cast<uint64_t>(a) * h * p.bytes;
    if (bufers[GL_PIXEL_UNPACK_BUFFER] && p.bytes == bytes_de(formato, tipo)) {
        glTexImage2D(d, nivel, f, a, h, borde, p.formato, p.tipo, datos);
        return;
    }
    if (const void *c = a_pareja(p, formato, tipo, a, h, datos)) {
        SinPaso sp;
        glTexImage2D(d, nivel, f, a, h, borde, p.formato, p.tipo, c);
    } else
        glTexImage2D(d, nivel, f, a, h, borde, p.formato, p.tipo, datos);
}
static void w_TexSubImage2D(GLenum d, GLint nivel, GLint x, GLint y, GLsizei a, GLsizei h, GLenum formato, GLenum tipo, const void *datos) {
    const Pareja p = pareja(actual(d).interno);
    pv_gl.texturas++, pv_gl.bytes += static_cast<uint64_t>(a) * h * p.bytes;
    if (bufers[GL_PIXEL_UNPACK_BUFFER]) {
        if (p.bytes == bytes_de(formato, tipo)) {
            glTexSubImage2D(d, nivel, x, y, a, h, p.formato, p.tipo, datos);
            return;
        }
        avisa("textura desde un búfer con otro formato", formato);
        return;
    }
    if (const void *c = a_pareja(p, formato, tipo, a, h, datos)) {
        SinPaso sp;
        glTexSubImage2D(d, nivel, x, y, a, h, p.formato, p.tipo, c);
    } else
        glTexSubImage2D(d, nivel, x, y, a, h, p.formato, p.tipo, datos);
}
static void w_TexStorage2D(GLenum d, GLsizei niveles, GLenum interno, GLsizei a, GLsizei h) {
    const GLenum f = con_tamano(interno, 0, 0);
    glTexStorage2D(d, niveles, f, a, h);
    Textura &t = actual(d);
    t.interno = f;
    t.ancho = a;
    t.alto = h;
    t.niveles = niveles;
    t.inmutable = true;
}
static void w_CompressedTexImage2D(GLenum d, GLint nivel, GLenum f, GLsizei a, GLsizei h, GLint borde, GLsizei t, const void *datos) {
    anota(d, nivel, f, a, h);
    if (datos) {
        pv_gl.texturas++, pv_gl.bytes += t;
        glCompressedTexImage2D(d, nivel, f, a, h, borde, t, datos);
        return;
    }
    // WebGL no admite reservar sin datos: se guarda a cero
    static std::vector<uint8_t> cero;
    if (cero.size() < static_cast<size_t>(t))
        cero.resize(t);
    glCompressedTexImage2D(d, nivel, f, a, h, borde, t, cero.data());
}
static void w_CompressedTexSubImage2D(GLenum d, GLint nivel, GLint x, GLint y, GLsizei a, GLsizei h, GLenum f, GLsizei t, const void *datos) {
    pv_gl.texturas++, pv_gl.bytes += t;
    const int fila = almacen[GL_UNPACK_ROW_LENGTH], bloque = almacen[0x912A], ba = almacen[0x9127], bh = almacen[0x9128];
    if (fila && bloque && ba && bh && fila > a) {
        // los bloques vienen con un paso mayor que la imagen
        const int na = (a + ba - 1) / ba, nh = (h + bh - 1) / bh, nf = (fila + ba - 1) / ba;
        if (nf > na) {
            apoyo.resize(static_cast<size_t>(na) * nh * bloque);
            for (int j = 0; j < nh; j++)
                memcpy(apoyo.data() + static_cast<size_t>(j) * na * bloque, static_cast<const uint8_t *>(datos) + static_cast<size_t>(j) * nf * bloque, static_cast<size_t>(na) * bloque);
            datos = apoyo.data();
            t = na * nh * bloque;
        }
    }
    const GLint antes = almacen[GL_UNPACK_ROW_LENGTH];
    w_PixelStorei(GL_UNPACK_ROW_LENGTH, 0);
    glCompressedTexSubImage2D(d, nivel, x, y, a, h, f, t, datos);
    w_PixelStorei(GL_UNPACK_ROW_LENGTH, antes);
}

static void w_ReadPixels(GLint x, GLint y, GLsizei a, GLsizei h, GLenum formato, GLenum tipo, void *datos) {
    pv_gl.lecturas++;
    if (tipo == INT_8888_REV)
        tipo = GL_UNSIGNED_BYTE;
    glReadPixels(x, y, a, h, formato, tipo, datos);
}
// Lee de una textura: directo si WebGL deja esa pareja y, si no, en RGBA y pasado al formato pedido
static void leer(GLuint t, GLint nivel, GLint x, GLint y, GLsizei a, GLsizei h, GLenum formato, GLenum tipo, void *datos) {
    pv_gl.lecturas++;
    Lectura marco(t, nivel);
    if (marco.profundo) {
        avisa("lectura de la profundidad");
        return;
    }
    const Pareja p = pareja(texturas[t].interno);
    if (tipo == INT_8888_REV)
        tipo = GL_UNSIGNED_BYTE;
    // WebGL lee en bytes lo de bytes y en coma flotante lo de coma flotante: lo cruzado se convierte (v0.94.1)
    const bool flota = p.tipo == GL_HALF_FLOAT || p.tipo == GL_FLOAT || p.tipo == GL_UNSIGNED_INT_10F_11F_11F_REV;
    const bool cruzada = flota ? tipo == GL_UNSIGNED_BYTE : p.tipo == GL_UNSIGNED_BYTE && (tipo == GL_FLOAT || tipo == GL_HALF_FLOAT);
    if (!cruzada && formato == GL_RGBA && (tipo == GL_UNSIGNED_BYTE || tipo == GL_FLOAT)) {
        glReadPixels(x, y, a, h, formato, tipo, datos);
        return;
    }
    if (formato == p.formato && tipo == p.tipo) {
        GLint f = 0, ti = 0;
        glGetIntegerv(GL_IMPLEMENTATION_COLOR_READ_FORMAT, &f);
        glGetIntegerv(GL_IMPLEMENTATION_COLOR_READ_TYPE, &ti);
        if (static_cast<GLenum>(f) == formato && static_cast<GLenum>(ti) == tipo) {
            glReadPixels(x, y, a, h, formato, tipo, datos);
            return;
        }
    }
    const int n = componentes(formato), bytes = bytes_de(formato, tipo);
    std::vector<uint8_t> sal(static_cast<size_t>(a) * h * bytes);
    const GLuint pbo = bufers[GL_PIXEL_PACK_BUFFER];
    if (pbo)
        glBindBuffer(GL_PIXEL_PACK_BUFFER, 0);
    if (cruzada && flota) {
        std::vector<float> v(static_cast<size_t>(a) * h * 4);
        glReadPixels(x, y, a, h, GL_RGBA, GL_FLOAT, v.data());
        for (size_t i = 0; i < static_cast<size_t>(a) * h; i++)
            for (int c = 0; c < n; c++)
                sal[i * n + c] = static_cast<uint8_t>(std::clamp(v[i * 4 + c], 0.f, 1.f) * 255.f + 0.5f);
    } else if (tipo == GL_UNSIGNED_BYTE) {
        std::vector<uint8_t> v(static_cast<size_t>(a) * h * 4);
        glReadPixels(x, y, a, h, GL_RGBA, GL_UNSIGNED_BYTE, v.data());
        for (size_t i = 0; i < static_cast<size_t>(a) * h; i++)
            memcpy(&sal[i * n], &v[i * 4], n);
    } else {
        std::vector<float> v(static_cast<size_t>(a) * h * 4);
        if (cruzada) {
            std::vector<uint8_t> b(v.size());
            glReadPixels(x, y, a, h, GL_RGBA, GL_UNSIGNED_BYTE, b.data());
            for (size_t i = 0; i < b.size(); i++)
                v[i] = b[i] / 255.f;
        } else
            glReadPixels(x, y, a, h, GL_RGBA, GL_FLOAT, v.data());
        for (size_t i = 0; i < static_cast<size_t>(a) * h; i++)
            for (int c = 0; c < n; c++) {
                if (tipo == GL_FLOAT)
                    memcpy(&sal[(i * n + c) * 4], &v[i * 4 + c], 4);
                else if (tipo == GL_HALF_FLOAT) {
                    const uint16_t m = a_medio(v[i * 4 + c]);
                    memcpy(&sal[(i * n + c) * 2], &m, 2);
                } else
                    avisa("lectura con otro tipo", tipo);
            }
    }
    if (pbo) {
        glBindBuffer(GL_PIXEL_PACK_BUFFER, pbo);
        glBufferSubData(GL_PIXEL_PACK_BUFFER, reinterpret_cast<GLintptr>(datos), sal.size(), sal.data());
    } else
        memcpy(datos, sal.data(), sal.size());
}
static void w_GetTexImage(GLenum d, GLint nivel, GLenum formato, GLenum tipo, void *datos) {
    const GLuint t = puestas[unidad][hueco(d)];
    const Textura &x = texturas[t];
    leer(t, nivel, 0, 0, std::max(1, x.ancho >> nivel), std::max(1, x.alto >> nivel), formato, tipo, datos);
}
static void w_GetTextureSubImage(GLuint t, GLint nivel, GLint x, GLint y, GLint, GLsizei a, GLsizei h, GLsizei, GLenum formato, GLenum tipo, GLsizei, void *datos) {
    leer(t, nivel, x, y, a, h, formato, tipo, datos);
}
static void w_GetTextureLevelParameteriv(GLuint t, GLint nivel, GLenum n, GLint *v) {
    const Textura &x = texturas[t];
    *v = n == 0x1000 ? std::max(1, x.ancho >> nivel) : n == 0x1001 ? std::max(1, x.alto >> nivel) : static_cast<GLint>(x.interno);
}

static void w_CopyImageSubData(GLuint o, GLenum, GLint no, GLint xo, GLint yo, GLint, GLuint s, GLenum, GLint ns, GLint xs, GLint ys, GLint, GLsizei a, GLsizei h, GLsizei) {
    pv_gl.copias++;
    const Textura &to = texturas[o], &ts = texturas[s];
    if (es_profundidad(to.interno)) {
        const bool corta = encendido[GL_SCISSOR_TEST];
        if (corta)
            glDisable(GL_SCISSOR_TEST);
        {
            Lectura marco(o, no);
            if (!fb_b)
                glGenFramebuffers(1, &fb_b);
            glBindFramebuffer(GL_DRAW_FRAMEBUFFER, fb_b);
            glFramebufferTexture2D(GL_DRAW_FRAMEBUFFER, GL_DEPTH_STENCIL_ATTACHMENT, GL_TEXTURE_2D, s, ns);
            glBlitFramebuffer(xo, yo, xo + a, yo + h, xs, ys, xs + a, ys + h, GL_DEPTH_BUFFER_BIT | GL_STENCIL_BUFFER_BIT, GL_NEAREST);
            glFramebufferTexture2D(GL_DRAW_FRAMEBUFFER, GL_DEPTH_STENCIL_ATTACHMENT, GL_TEXTURE_2D, 0, 0);
            glBindFramebuffer(GL_DRAW_FRAMEBUFFER, fb_dibujo);
        }
        if (corta)
            glEnable(GL_SCISSOR_TEST);
        return;
    }
    const Pareja po = pareja(to.interno), ps = pareja(ts.interno);
    const bool iguales = po.formato == ps.formato && po.tipo == ps.tipo && !es_comprimido(to.interno);
    if (iguales && es_srgb(to.interno) != es_srgb(ts.interno)) {
        // WebGL no deja copiar entre una imagen normal y una sRGB (v0.94.1): los mismos bytes por un búfer de la
        // tarjeta gráfica, sin pasar por la memoria
        static GLuint paso = 0;
        static GLsizeiptr hay = 0;
        const GLsizeiptr hace = static_cast<GLsizeiptr>(a) * h * po.bytes;
        const GLuint pp = bufers[GL_PIXEL_PACK_BUFFER], pu = bufers[GL_PIXEL_UNPACK_BUFFER];
        if (!paso)
            glGenBuffers(1, &paso);
        w_BindBuffer(GL_PIXEL_PACK_BUFFER, paso);
        if (hay < hace) {
            glBufferData(GL_PIXEL_PACK_BUFFER, hace, nullptr, GL_STREAM_COPY);
            hay = hace;
        }
        {
            Lectura marco(o, no);
            glReadPixels(xo, yo, a, h, po.formato, po.tipo, nullptr);
        }
        w_BindBuffer(GL_PIXEL_PACK_BUFFER, pp);
        w_BindBuffer(GL_PIXEL_UNPACK_BUFFER, paso);
        {
            SinPaso sp;
            Atado at(GL_TEXTURE_2D, s);
            glTexSubImage2D(GL_TEXTURE_2D, ns, xs, ys, a, h, ps.formato, ps.tipo, nullptr);
        }
        w_BindBuffer(GL_PIXEL_UNPACK_BUFFER, pu);
        return;
    }
    if (iguales) {
        Lectura marco(o, no);
        Atado at(GL_TEXTURE_2D, s);
        glCopyTexSubImage2D(GL_TEXTURE_2D, ns, xs, ys, xo, yo, a, h);
        return;
    }
    if (po.bytes != ps.bytes || es_comprimido(to.interno)) {
        avisa("copia entre formatos distintos", to.interno);
        return;
    }
    // Mismo tamaño y otro formato: los bits tal cual, por la memoria
    std::vector<uint8_t> v(static_cast<size_t>(a) * h * po.bytes);
    const GLuint pp = bufers[GL_PIXEL_PACK_BUFFER], pu = bufers[GL_PIXEL_UNPACK_BUFFER];
    w_BindBuffer(GL_PIXEL_PACK_BUFFER, 0);
    w_BindBuffer(GL_PIXEL_UNPACK_BUFFER, 0);
    leer(o, no, xo, yo, a, h, po.formato, po.tipo, v.data());
    {
        SinPaso sp;
        Atado at(GL_TEXTURE_2D, s);
        glTexSubImage2D(GL_TEXTURE_2D, ns, xs, ys, a, h, ps.formato, ps.tipo, v.data());
    }
    w_BindBuffer(GL_PIXEL_PACK_BUFFER, pp);
    w_BindBuffer(GL_PIXEL_UNPACK_BUFFER, pu);
}
static void w_ClearTexSubImage(GLuint t, GLint nivel, GLint x, GLint y, GLint, GLsizei a, GLsizei h, GLsizei, GLenum formato, GLenum tipo, const void *dato) {
    const Pareja p = pareja(texturas[t].interno);
    std::vector<uint8_t> v(static_cast<size_t>(a) * h * p.bytes);
    if (dato && bytes_de(formato, tipo) == p.bytes)
        for (size_t i = 0; i < v.size(); i += p.bytes)
            memcpy(&v[i], dato, p.bytes);
    const GLuint pu = bufers[GL_PIXEL_UNPACK_BUFFER];
    w_BindBuffer(GL_PIXEL_UNPACK_BUFFER, 0);
    {
        SinPaso sp;
        Atado at(GL_TEXTURE_2D, t);
        glTexSubImage2D(GL_TEXTURE_2D, nivel, x, y, a, h, p.formato, p.tipo, v.data());
    }
    w_BindBuffer(GL_PIXEL_UNPACK_BUFFER, pu);
}
static void w_ClearTexImage(GLuint t, GLint nivel, GLenum formato, GLenum tipo, const void *dato) {
    const Textura &x = texturas[t];
    w_ClearTexSubImage(t, nivel, 0, 0, 0, std::max(1, x.ancho >> nivel), std::max(1, x.alto >> nivel), 1, formato, tipo, dato);
}
static void w_FramebufferTexture(GLenum d, GLenum pieza, GLuint t, GLint nivel) {
    glFramebufferTexture2D(d, pieza, GL_TEXTURE_2D, t, nivel);
    if (d != GL_FRAMEBUFFER || !fb_dibujo)
        return;
    Marco &m = marcos[fb_dibujo];
    if (pieza == GL_DEPTH_STENCIL_ATTACHMENT) {
        m.fondo = t;
        toma_marco(fb_dibujo);
    } else
        m.imagen = t;
}

// ------------------------------------------------------------------ sombreadores
static bool letra(char c) { return isalnum(static_cast<unsigned char>(c)) || c == '_'; }

// GLSL de escritorio o de SPIRV-Cross a GLSL ES 3.00, con el orden de los canales de cada textura (WebGL no lo tiene)
static std::string a_es(std::string f, bool fragmentos, std::string &nota) {
    const size_t v = f.find("#version");
    if (v != std::string::npos)
        f.erase(v, f.find('\n', v) - v);
    for (const char *q : { "#extension GL_ARB", "#extension GL_EXT_shader_image", "#extension GL_AMD", "#extension GL_EXT_texture_query_lod" })
        for (size_t i; (i = f.find(q)) != std::string::npos;)
            f.erase(i, f.find('\n', i) - i);

    std::string orden;
    if (fragmentos) {
        std::vector<std::string> nombres;
        for (size_t i = 0; (i = f.find("uniform ", i)) != std::string::npos; i += 8) {
            const size_t fin = f.find(';', i);
            const std::string_view linea(f.data() + i, fin - i);
            if (linea.find('\n') != std::string_view::npos || linea.find("sampler") == std::string_view::npos || linea.find("isampler") != std::string_view::npos
                || linea.find("usampler") != std::string_view::npos || linea.find('[') != std::string_view::npos)
                continue;
            nombres.emplace_back(linea.substr(linea.rfind(' ') + 1));
        }
        for (const std::string &n : nombres) {
            bool usado = false;
            for (const char *fn : { "texture", "textureLod", "textureGrad", "textureProj", "textureProjLod", "textureProjGrad", "textureOffset", "textureLodOffset" }) {
                const std::string busca = std::string(fn) + "(" + n;
                for (size_t i = 0; (i = f.find(busca, i)) != std::string::npos;) {
                    if ((i && letra(f[i - 1])) || letra(f[i + busca.size()])) {
                        i += busca.size();
                        continue;
                    }
                    size_t j = i + strlen(fn);
                    int prof = 0;
                    for (; j < f.size(); j++) {
                        if (f[j] == '(')
                            prof++;
                        else if (f[j] == ')' && !--prof)
                            break;
                    }
                    f.insert(j + 1, ", pv_o_" + n + ")");
                    f.insert(i, "pv_orden(");
                    i += busca.size() + 9;
                    usado = true;
                }
            }
            if (usado) {
                orden += "uniform highp ivec4 pv_o_" + n + ";\n";
                nota += "o " + n + "\n";
            }
        }
        if (!orden.empty())
            orden = "highp vec4 pv_orden(highp vec4 c, highp ivec4 o) {\n"
                    "\tif (o == ivec4(0, 1, 2, 3)) return c;\n"
                    "\thighp float v[6] = float[6](c.x, c.y, c.z, c.w, 0.0, 1.0);\n"
                    "\treturn vec4(v[o.x], v[o.y], v[o.z], v[o.w]);\n}\n"
                + orden;
    }
    // El nivel de una textura, con las derivadas como lo calcula la tarjeta gráfica
    if (fragmentos && f.find("textureQueryLOD(") != std::string::npos)
        orden = "highp vec2 pv_nivel(highp vec2 c) {\n"
                "\thighp vec2 x = dFdx(c), y = dFdy(c);\n"
                "\thighp float n = 0.5 * log2(max(max(dot(x, x), dot(y, y)), 1e-12));\n"
                "\treturn vec2(max(n, 0.0), n);\n}\n"
                "#define textureQueryLOD(s, c) pv_nivel((c) * vec2(textureSize(s, 0)))\n"
            + orden;
    // Los campos de bits (formatos de 8 y 16 bits de la consola), que en WebGL no están
    if (f.find("bitfieldExtract(") != std::string::npos)
        orden = "highp int bitfieldExtract(highp int v, int o, int b) { return b == 0 ? 0 : (v << (32 - o - b)) >> (32 - b); }\n"
                "highp uint bitfieldExtract(highp uint v, int o, int b) { return b == 0 ? 0u : (v << (32 - o - b)) >> (32 - b); }\n"
            + orden;
    if (f.find("bitfieldInsert(") != std::string::npos)
        orden = "highp uint pv_mascara(int o, int b) { return b == 32 ? 0xFFFFFFFFu : ((1u << b) - 1u) << o; }\n"
                "highp uint bitfieldInsert(highp uint v, highp uint n, int o, int b) { highp uint m = pv_mascara(o, b); return (v & ~m) | ((n << o) & m); }\n"
                "highp int bitfieldInsert(highp int v, highp int n, int o, int b) { return int(bitfieldInsert(uint(v), uint(n), o, b)); }\n"
            + orden;
    std::string cabeza = "#version 300 es\n";
    if (f.find("texture2D(") != std::string::npos)
        cabeza += "#define texture2D texture\n";
    // las líneas de extensiones tienen que ir antes de todo lo demás
    for (size_t i; (i = f.find("#extension")) != std::string::npos;) {
        const size_t fin = f.find('\n', i);
        cabeza += f.substr(i, fin - i) + "\n";
        f.erase(i, fin - i);
    }
    cabeza += "precision highp float;\nprecision highp int;\nprecision highp sampler2D;\nprecision highp samplerCube;\nprecision highp sampler2DArray;\nprecision highp usampler2D;\nprecision highp isampler2D;\n";
    return cabeza + orden + f;
}

// Los sombreadores traducidos llevan todos los registros de la consola (más de cien vectores) aunque usen tres. Cada uno
// que se usa pasa a ser una variable suelta: menos que compilar y nada que poner a cero en cada punto
static std::string suelta_registros(std::string f) {
    if (f.find("// Shader Name:") == std::string::npos)
        return f;
    // Los bucles que ponen a cero las salidas o copian un búfer, desenrollados: sin ellos, todos los índices son números
    for (size_t i = 0; (i = f.find("    int i", i)) != std::string::npos;) {
        const size_t igual = f.find(" = 0;\n    while (", i);
        if (igual == std::string::npos || igual - i > 16) {
            i += 9;
            continue;
        }
        const std::string v = f.substr(i + 8, igual - i - 8), cabeza = "    int " + v + " = 0;\n    while (" + v + " < ", mitad = ")\n    {\n        ", pie = ";\n        " + v + "++;\n    }\n";
        char *tras = nullptr;
        const size_t n = f.compare(i, cabeza.size(), cabeza) ? 0 : strtoul(f.c_str() + i + cabeza.size(), &tras, 10);
        const size_t cuerpo = tras ? tras - f.c_str() : 0, fin = n ? f.find(pie, cuerpo) : std::string::npos;
        if (!n || n > 64 || fin == std::string::npos || f.compare(cuerpo, mitad.size(), mitad)) {
            i += 9;
            continue;
        }
        const std::string linea = f.substr(cuerpo + mitad.size(), fin - cuerpo - mitad.size());
        std::string todas;
        bool vale = linea.find('\n') == std::string::npos;
        for (size_t k = 0; vale && k < n; k++) {
            std::string l = linea;
            for (size_t j = 0; vale && (j = l.find("[" + v, j)) != std::string::npos; j++) {
                const size_t d = j + 1 + v.size();
                size_t mas = 0, c = d;
                if (!l.compare(d, 3, " + ")) {
                    char *z = nullptr;
                    mas = strtoul(l.c_str() + d + 3, &z, 10);
                    c = z - l.c_str();
                }
                vale = c < l.size() && l[c] == ']';
                if (vale)
                    l.replace(j + 1, c - j - 1, std::to_string(k + mas));
            }
            todas += "    " + l + ";\n";
        }
        if (vale) {
            f.replace(i, fin + pie.size() - i, todas);
            i += todas.size();
        } else
            i += 9;
    }
    const auto letra = [](char c) { return isalnum(static_cast<unsigned char>(c)) || c == '_'; };
    for (const auto &[tipo, nombre, cero] : { std::tuple{ "vec4", "pa", "vec4(0.0)" }, { "vec4", "sa", "vec4(0.0)" }, { "vec4", "r", "vec4(0.0)" }, { "vec4", "outs", "vec4(0.0)" }, { "vec4", "internals", "vec4(0.0)" }, { "bool", "p", "false" }, { "int", "idx", "0" } }) {
        const std::string n = nombre, declara = std::string("\n") + tipo + " " + n + "[";
        const size_t d = f.find(declara);
        if (d == std::string::npos || f.find(declara, d + 1) != std::string::npos)
            continue;
        const size_t fin = f.find(";\n", d);
        std::set<unsigned long> usados;
        std::string g = f.substr(0, d + 1), resto;
        bool vale = true;
        // Lo de antes de la declaración no los usa
        for (size_t i = fin + 1; i < f.size() && vale;) {
            const size_t j = f.find(n, i);
            if (j == std::string::npos) {
                resto.append(f, i);
                break;
            }
            resto.append(f, i, j - i);
            i = j + n.size();
            if (letra(f[j - 1]) || f[j - 1] == '.' || letra(f[i])) {
                resto += n;
                continue;
            }
            char *z = nullptr;
            const unsigned long k = f[i] == '[' && isdigit(static_cast<unsigned char>(f[i + 1])) ? strtoul(f.c_str() + i + 1, &z, 10) : 0;
            vale = z && *z == ']';
            if (vale) {
                usados.insert(k);
                resto += "pv_" + n + "_" + std::to_string(k);
                i = z - f.c_str() + 1;
            }
        }
        if (!vale)
            continue;
        for (const unsigned long k : usados)
            g += std::string(tipo) + " pv_" + n + "_" + std::to_string(k) + " = " + cero + ";\n";
        f = g + resto.substr(resto.starts_with("\n") ? 1 : 0);
    }
    return f;
}

static std::unordered_map<GLuint, GLenum> tipos;
static std::unordered_map<GLuint, std::string> fuentes;
static GLuint w_CreateShader(GLenum t) {
    const GLuint s = glCreateShader(t);
    tipos[s] = t;
    return s;
}
static void w_DeleteShader(GLuint s) {
    fuentes.erase(s);
    glDeleteShader(s);
}
static void w_ShaderSource(GLuint s, GLsizei n, const GLchar *const *t, const GLint *l) {
    std::string f;
    for (GLsizei i = 0; i < n; i++)
        f.append(t[i], l && l[i] >= 0 ? static_cast<size_t>(l[i]) : strlen(t[i]));
    std::string nota;
    // «//pv s nombre unidad» y «//pv b nombre bloque», de quien ha generado el sombreador
    for (size_t i = 0; (i = f.find("//pv ", i)) != std::string::npos; i += 5)
        nota += f.substr(i + 5, f.find('\n', i) - i - 5) + "\n";
    f = suelta_registros(a_es(std::move(f), tipos[s] == GL_FRAGMENT_SHADER, nota));
    notas[s] = nota;
    fuentes[s] = f;
    const char *p = f.c_str();
    glShaderSource(s, 1, &p, nullptr);
    pv_gl.sombreadores++;
}
static void w_GetShaderiv(GLuint s, GLenum n, GLint *v) {
    glGetShaderiv(s, n, v);
    if (n == GL_COMPILE_STATUS && !*v) {
        char b[2048] = "";
        GLint t = 0;
        glGetShaderInfoLog(s, sizeof b, nullptr, b);
        glGetShaderiv(s, GL_SHADER_SOURCE_LENGTH, &t);
        std::string f(t + 1, 0);
        glGetShaderSource(s, t + 1, nullptr, f.data());
        fprintf(stderr, "[gl] sombreador que no compila: %s\n", b);
        if (pv_gl.volcar)
            fprintf(stderr, "%s\n", f.c_str());
    }
}
static void w_AttachShader(GLuint p, GLuint s) {
    pegados[p].push_back(s);
    glAttachShader(p, s);
}
// Los pares que pasa un sombreador al otro: «out vec4 pv_v5;» o «in vec4 pv_v5;»
static std::vector<std::string> pares(const std::string &f, const char *de) {
    std::vector<std::string> r;
    for (size_t i = 0; (i = f.find("vec4 pv_v", i)) != std::string::npos; i += 9) {
        const size_t linea = f.rfind('\n', i) + 1, fin = f.find(';', i);
        const std::string antes = f.substr(linea, i - linea);
        if (fin != std::string::npos && fin - i < 14 && (antes == de || antes.starts_with(std::string(de))) && antes.find('(') == std::string::npos)
            r.push_back(f.substr(i + 5, fin - i - 5));
    }
    return r;
}
// Si el de fragmentos lee un par que el de vértices no escribe, WebGL no enlaza y se pierde el dibujo (en OpenGL se lee
// cualquier cosa): el de vértices se cambia por uno que lo da a cero
static std::pair<GLuint, GLuint> completa_pares(GLuint p) {
    GLuint v = 0, d = 0;
    for (const GLuint s : pegados[p])
        (tipos[s] == GL_VERTEX_SHADER ? v : d) = s;
    if (!v || !d || !fuentes.contains(v) || !fuentes.contains(d))
        return {};
    const auto da = pares(fuentes[v], "out "), pide = pares(fuentes[d], "in ");
    std::string declara, pone;
    for (const std::string &x : pide)
        if (std::find(da.begin(), da.end(), x) == da.end()) {
            declara += "out highp vec4 " + x + ";\n";
            pone += "\n    " + x + " = vec4(0.0, 0.0, 0.0, 1.0);";
        }
    if (declara.empty())
        return {};
    std::string f = fuentes[v];
    const size_t m = f.find("void main()"), llave = f.find('{', m);
    if (m == std::string::npos || llave == std::string::npos)
        return {};
    f.insert(llave + 1, pone);
    f.insert(m, declara);
    const GLuint n = glCreateShader(GL_VERTEX_SHADER);
    const char *t = f.c_str();
    glShaderSource(n, 1, &t, nullptr);
    glCompileShader(n);
    glDetachShader(p, v);
    glAttachShader(p, n);
    pv_gl.completados++;
    return { v, n };
}
static void w_LinkProgram(GLuint p) {
    const auto [suyo, puesto] = completa_pares(p);
    programas[p] = {};
    glLinkProgram(p);
    if (puesto) {
        glDetachShader(p, puesto);
        glDeleteShader(puesto);
        glAttachShader(p, suyo);
    }
}
static void w_DeleteProgram(GLuint p) {
    programas.erase(p);
    pegados.erase(p);
    if (programa == p)
        programa = 0;
    glDeleteProgram(p);
}
static void prepara(GLuint p) {
    Programa &x = programas[p];
    x.preparado = true;
    std::unordered_map<std::string, int> unidades;
    std::vector<std::string> ordenes;
    for (const GLuint s : pegados[p]) {
        x.numera |= fuentes[s].find("gl_VertexID") != std::string::npos;
        const std::string &n = notas[s];
        for (size_t i = 0; i < n.size();) {
            const size_t fin = n.find('\n', i);
            char clase = n[i], nombre[128] = "";
            int numero = 0;
            sscanf(n.substr(i + 1, fin - i - 1).c_str(), "%127s %d", nombre, &numero);
            if (clase == 's') {
                const GLint u = glGetUniformLocation(p, nombre);
                if (u >= 0)
                    glUniform1i(u, numero);
                unidades[nombre] = numero;
            } else if (clase == 'b') {
                const GLuint b = glGetUniformBlockIndex(p, nombre);
                if (b != GL_INVALID_INDEX)
                    glUniformBlockBinding(p, b, numero);
            } else if (clase == 'o')
                ordenes.emplace_back(nombre);
            i = fin + 1;
        }
    }
    for (const std::string &o : ordenes) {
        Muestra m;
        m.donde = glGetUniformLocation(p, ("pv_o_" + o).c_str());
        auto it = unidades.find(o);
        m.unidad = it == unidades.end() ? -1 : it->second;
        if (m.unidad < 0) { // sombreador de la app: la unidad la pone él
            const GLint u = glGetUniformLocation(p, o.c_str());
            GLint v = 0;
            if (u >= 0)
                glGetUniformiv(p, u, &v);
            m.unidad = v;
        }
        const char *nombre = o.c_str();
        GLuint indice = GL_INVALID_INDEX;
        glGetUniformIndices(p, 1, &nombre, &indice);
        if (indice != GL_INVALID_INDEX) {
            GLint clase = 0;
            glGetActiveUniformsiv(p, 1, &indice, GL_UNIFORM_TYPE, &clase);
            m.hueco = clase == GL_SAMPLER_CUBE ? 1 : clase == GL_SAMPLER_2D_ARRAY ? 2 : 0;
        }
        if (m.donde >= 0)
            x.muestras.push_back(m);
    }
}
static void w_UseProgram(GLuint p) {
    if (programa == p)
        return;
    programa = p;
    glUseProgram(p);
    if (p && !programas[p].preparado)
        prepara(p);
}

// ------------------------------------------------------------------ dibujo
#include "cola.inc"

static void w_PolygonMode(GLenum, GLenum m) {
    if (m != 0x1B02)
        avisa("líneas o puntos en lugar de triángulos", m);
}
static void w_PointSize(GLfloat) {}
static void w_LineWidth(GLfloat) {}

namespace {
struct Funcion {
    const char *nombre;
    void *f;
};
// C, apuntada; S, no toca lo que se dibuja; W, de aquí, con la cola vacía; D, de WebGL, con la cola vacía
#define C(n) { "gl" #n, reinterpret_cast<void *>(c_##n) }
#define S(n) { "gl" #n, reinterpret_cast<void *>(w_##n) }
#define G(n) { "gl" #n, reinterpret_cast<void *>(gl##n) }
#define W(n) { "gl" #n, reinterpret_cast<void *>(Directa<w_##n>::f) }
#define D(n) { "gl" #n, reinterpret_cast<void *>(Directa<gl##n>::f) }
const Funcion FUNCIONES[] = {
    C(Enable), C(Disable), C(IsEnabled), C(Viewport), C(Scissor), C(ColorMask), C(DepthMask), C(DepthFunc), C(CullFace), C(FrontFace), C(PolygonOffset),
    C(BlendFuncSeparate), C(BlendFunc), C(BlendEquationSeparate), C(BlendEquation), C(StencilFuncSeparate), C(StencilOpSeparate), C(StencilMaskSeparate),
    C(StencilMask), C(StencilFunc), C(StencilOp), C(ActiveTexture), C(BindTexture), C(BindSampler), C(UseProgram), C(BindBuffer), C(BindBufferRange),
    C(BufferData), C(BufferSubData), C(BufferStorage), C(MapBufferRange), C(UnmapBuffer), C(GetBufferSubData), C(DeleteBuffers), C(BindVertexArray),
    C(DeleteVertexArrays), C(VertexAttribPointer), C(VertexAttribIPointer), C(EnableVertexAttribArray), C(DisableVertexAttribArray), C(VertexAttribDivisor),
    C(VertexAttrib4fv), C(VertexAttribI4iv), C(VertexAttribI4uiv), C(DrawElements), C(DrawElementsBaseVertex), C(DrawElementsInstancedBaseVertex),
    C(DrawArrays), C(MultiDrawArrays), C(DeleteTextures), C(DeleteProgram), C(GetIntegerv), C(GetBooleanv),
    S(GetString), S(GetStringi), S(PixelStorei), S(FenceSync), S(ClientWaitSync), S(DeleteSync), S(GetSynciv), S(PolygonMode), S(PointSize), S(LineWidth),
    S(CreateShader), S(DeleteShader), S(ShaderSource), S(GetShaderiv), S(AttachShader), S(LinkProgram),
    G(GenTextures), G(GenBuffers), G(GenFramebuffers), G(GenVertexArrays), G(GenSamplers), G(GenQueries), G(CreateProgram), G(CompileShader), G(DetachShader),
    G(GetShaderInfoLog), G(GetProgramInfoLog), G(GetProgramiv), G(GetUniformLocation), G(GetAttribLocation), G(GetError),
    W(BindBufferBase), W(BindFramebuffer), W(DeleteFramebuffers), W(Finish), W(BeginQuery), W(EndQuery), W(GetQueryObjectuiv), C(TexParameteri),
    C(TexParameterf), C(TexParameteriv), W(GetTexParameteriv), W(GetTexLevelParameteriv), W(SamplerParameteri), W(TexImage2D), W(TexSubImage2D),
    W(TexStorage2D), W(CompressedTexImage2D), W(CompressedTexSubImage2D), W(ReadPixels), W(GetTexImage), W(GetTextureSubImage),
    W(GetTextureLevelParameteriv), W(CopyImageSubData), W(ClearTexSubImage), W(ClearTexImage), W(FramebufferTexture),
    D(Clear), D(ClearColor), D(ClearDepthf), D(ClearStencil), D(ClearBufferfv), D(BlitFramebuffer), D(FramebufferTexture2D), D(CheckFramebufferStatus),
    D(DrawBuffers), D(ReadBuffer), D(DepthRangef), D(GenerateMipmap), D(TexStorage3D), D(TexSubImage3D), D(DeleteSamplers), D(DeleteQueries),
    D(GetFloatv), D(Uniform1i), D(Uniform1ui), D(Uniform1f), D(Uniform2f), D(Uniform3f), D(Uniform4f), D(Uniform4fv), D(UniformMatrix4fv), D(Uniform4i),
    D(SamplerParameterf), D(SamplerParameterfv), D(TexParameterfv), D(Flush), D(InvalidateFramebuffer), D(BlendColor),
};
#undef C
#undef S
#undef G
#undef W
#undef D
// Lo que Vita3K comprueba antes de usar y aquí no hay
const char *const SIN[] = { "glTextureView", "glTextureBarrier", "glClipControl", "glBindImageTexture", "glMemoryBarrier", "glVertexAttribFormat", "glVertexAttribIFormat",
    "glVertexAttribBinding", "glVertexBindingDivisor", "glBindVertexBuffer", "glDebugMessageCallback", "glShaderBinary", "glSpecializeShader",
    "glSpecializeShaderARB", "glClearDepthdNV", "glMaxShaderCompilerThreadsARB", "glMaxShaderCompilerThreadsKHR" };
} // namespace

extern "C" void *pv_gl_funcion(const char *nombre) {
    static const auto tabla = [] {
        std::unordered_map<std::string_view, void *> t;
        for (const Funcion &f : FUNCIONES)
            t[f.nombre] = f.f;
        for (const char *n : SIN)
            t[n] = nullptr;
        return t;
    }();
    const auto it = tabla.find(nombre);
    if (it != tabla.end())
        return it->second;
    // Una que falta en la tabla: iría a WebGL sin vaciar la cola
    if (void *f = reinterpret_cast<void *>(emscripten_webgl_get_proc_address(nombre))) {
        static std::unordered_set<std::string> faltan;
        if (faltan.insert(nombre).second && getenv("PV_FALTAN"))
            fprintf(stderr, "[gl] fuera de la cola: %s\n", nombre);
        return f;
    }
    return nullptr;
}
