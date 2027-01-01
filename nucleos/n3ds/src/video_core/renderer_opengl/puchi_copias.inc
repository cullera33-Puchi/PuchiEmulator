// PuchiEmulator: copias con sombreador para WebGL 2. Se incluye en gl_blit_helper.cpp

namespace {
constexpr std::string_view TRIANGULO = R"(
void main() {
    gl_Position = vec4(float((gl_VertexID & 1) << 2) - 1.0, float((gl_VertexID & 2) << 1) - 1.0, 0.0, 1.0);
}
)";
constexpr std::string_view A_COLOR = R"(
uniform sampler2D origen;
uniform vec2 nivel;
layout(location = 0) out vec4 salida;
void main() {
    uint z = uint(round(texelFetch(origen, ivec2(gl_FragCoord.xy), int(nivel.x)).x * 16777215.0));
    salida = vec4(0.0, vec3(float(z >> 16), float((z >> 8) & 0xFFu), float(z & 0xFFu)) / 255.0);
}
)";
constexpr std::string_view UN_BIT = R"(
uniform vec2 bit;
layout(location = 0) out vec4 salida;
void main() {
    salida = vec4(bit.x / 255.0, 0.0, 0.0, 0.0);
}
)";
constexpr std::string_view A_PROFUNDIDAD = R"(
uniform sampler2D origen;
void main() {
    vec4 c = round(texelFetch(origen, ivec2(gl_FragCoord.xy), 0) * 255.0);
    gl_FragDepth = (c.g + c.b * 256.0 + c.a * 65536.0) / 16777215.0;
}
)";
// Lo de una imagen de 32 bits puesto en otra que usa la misma memoria con otro ancho u otro formato (v0.221.0): de cada punto del
// destino sale su palabra de la memoria, y de ella el punto del origen. Con PROFUNDIDAD, a D24S8: la profundidad y, después, un
// dibujo por cada bit del estarcido. Un destino de 16 bits (v0.229.0) lleva dos puntos en cada palabra
constexpr std::string_view RECOLOCAR = R"(
uniform sampler2D origen;
uniform vec2 medidaD; // de la consola
uniform vec2 medidaO;
uniform vec2 escalas; // del destino y del origen
uniform vec2 tramo;   // de qué palabra a cuál, desde el principio del destino
uniform vec2 formato; // 0, de 32 bits; 1, RGB565; 2, RGB5A1; 3, RGBA4
uniform vec2 salto;   // las palabras que van del principio del origen al del destino, y el bit
#ifndef PROFUNDIDAD
layout(location = 0) out vec4 salida;
#endif
void main() {
    ivec2 d = ivec2(medidaD), o = ivec2(medidaO);
    ivec2 p = min(ivec2(gl_FragCoord.xy / escalas.x), d - 1);
    p.y = d.y - 1 - p.y;
    int w = ((p.y >> 3) * d.x + (p.x & ~7)) * 8 + ((p.x & 1) | (p.y & 1) << 1 | (p.x & 2) << 1 | (p.y & 2) << 2 | (p.x & 4) << 2 | (p.y & 4) << 3);
    if (w < int(tramo.x) || w >= int(tramo.y)) discard;
    int mitad = w & 1, f = int(formato.x);
    if (f != 0) w >>= 1;
    w += int(salto.x);
    if (w < 0 || w >= o.x * o.y) discard;
    int cuadro = w >> 6, filas = o.x >> 3;
    ivec2 q = ivec2(cuadro % filas, cuadro / filas) * 8 + ivec2((w & 1) | (w >> 1 & 2) | (w >> 2 & 4), (w >> 1 & 1) | (w >> 2 & 2) | (w >> 3 & 4));
    q.y = o.y - 1 - q.y;
    vec4 c = texelFetch(origen, ivec2((vec2(q) + 0.5) * escalas.y), 0);
#ifdef PROFUNDIDAD
    c = round(c * 255.0);
    int bit = int(salto.y);
    if (bit != 0 && (int(c.r) & bit) == 0) discard;
    // Entre 2^24 - 1, pero sin dividir: una división de la tarjeta gráfica se puede ir en el último bit
    float z = (c.a + c.b * 256.0 + c.g * 65536.0) * 5.9604644775390625e-8;
    gl_FragDepth = z + z * 5.9604644775390625e-8;
#else
    if (f != 0) {
        ivec4 b = ivec4(round(c * 255.0));
        int v = mitad == 0 ? b.a | b.b << 8 : b.g | b.r << 8;
        c = f == 1 ? vec4(float(v >> 11) / 31.0, float(v >> 5 & 63) / 63.0, float(v & 31) / 31.0, 1.0)
          : f == 2 ? vec4(vec3(float(v >> 11), float(v >> 6 & 31), float(v >> 1 & 31)) / 31.0, float(v & 1))
                   : vec4(float(v >> 12), float(v >> 8 & 15), float(v >> 4 & 15), float(v & 15)) / 15.0;
    }
    salida = c;
#endif
}
)";
} // Anonymous namespace

void BlitHelper::PuchiIniciar() {
    puchi_a_color.Create(TRIANGULO, A_COLOR);
    puchi_bit.Create(TRIANGULO, UN_BIT);
    puchi_a_profundidad.Create(TRIANGULO, A_PROFUNDIDAD);
    puchi_recoloca[0].Create(TRIANGULO, RECOLOCAR);
    puchi_recoloca[1].Create(TRIANGULO, "#define PROFUNDIDAD\n" + std::string{RECOLOCAR});
}

void BlitHelper::PuchiProfundidad(GLuint textura, u32 nivel, u32 ancho, u32 alto, bool estarcido) {
    if (ancho > puchi_medida.width || alto > puchi_medida.height) {
        puchi_medida = {std::max(ancho, puchi_medida.width), std::max(alto, puchi_medida.height)};
        puchi_temp.Release();
        puchi_temp.Create();
        glActiveTexture(GL_TEXTURE15);
        glBindTexture(GL_TEXTURE_2D, puchi_temp.handle);
        glTexStorage2D(GL_TEXTURE_2D, 1, GL_RGBA8, puchi_medida.width, puchi_medida.height);
        glBindTexture(GL_TEXTURE_2D, 0);
    }
    OpenGLState s;
    s.draw.vertex_array = vao.handle;
    s.draw.draw_framebuffer = draw_fbo.handle;
    s.draw.shader_program = puchi_a_color.handle;
    s.texture_units[0].texture_2d = textura;
    s.texture_units[0].target = GL_TEXTURE_2D;
    s.texture_units[0].sampler = nearest_sampler.handle;
    s.blend.enabled = false;
    s.depth.test_enabled = false;
    s.viewport = {0, 0, static_cast<GLsizei>(ancho), static_cast<GLsizei>(alto)};
    s.Apply();
    PuchiUniforme(puchi_a_color.handle, "nivel", static_cast<float>(nivel), 0.f);
    glFramebufferTexture2D(GL_DRAW_FRAMEBUFFER, GL_DEPTH_STENCIL_ATTACHMENT, GL_TEXTURE_2D, 0, 0);
    glFramebufferTexture2D(GL_DRAW_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, puchi_temp.handle, 0);
    glDrawArrays(GL_TRIANGLES, 0, 3);

    if (estarcido) {
        // WebGL 2 no deja leer el estarcido: un dibujo por bit, sumando en el rojo
        s.texture_units[0].texture_2d = 0;
        s.draw.shader_program = puchi_bit.handle;
        s.blend.enabled = true;
        s.blend.rgb_equation = s.blend.a_equation = GL_FUNC_ADD;
        s.blend.src_rgb_func = s.blend.dst_rgb_func = GL_ONE;
        s.blend.src_a_func = s.blend.dst_a_func = GL_ONE;
        s.stencil.test_enabled = true;
        s.stencil.test_func = GL_EQUAL;
        s.stencil.write_mask = 0;
        s.stencil.action_stencil_fail = s.stencil.action_depth_fail = s.stencil.action_depth_pass = GL_KEEP;
        glFramebufferTexture2D(GL_DRAW_FRAMEBUFFER, GL_DEPTH_STENCIL_ATTACHMENT, GL_TEXTURE_2D, textura, nivel);
        for (u32 bit = 1; bit < 256; bit <<= 1) {
            s.stencil.test_ref = static_cast<GLint>(bit);
            s.stencil.test_mask = bit;
            s.Apply();
            PuchiUniforme(puchi_bit.handle, "bit", static_cast<float>(bit), 0.f);
            glDrawArrays(GL_TRIANGLES, 0, 3);
        }
        glFramebufferTexture2D(GL_DRAW_FRAMEBUFFER, GL_DEPTH_STENCIL_ATTACHMENT, GL_TEXTURE_2D, 0, 0);
    }
    s.draw.read_framebuffer = read_fbo.handle;
    s.Apply();
    glFramebufferTexture2D(GL_READ_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, puchi_temp.handle, 0);
}

bool BlitHelper::PuchiConvertir(Surface& source, Surface& dest, const VideoCore::TextureCopy& copy) {
    PuchiProfundidad(source.Handle(1), 0, source.GetScaledWidth(), source.GetScaledHeight(), true);
    OpenGLState s = OpenGLState::GetCurState();
    s.scissor.enabled = false;
    s.draw.draw_framebuffer = draw_fbo.handle;
    s.Apply();
    glFramebufferTexture2D(GL_DRAW_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, dest.Handle(1), copy.dst_level);
    const auto destino = copy.dst_extent.width ? copy.dst_extent : copy.extent;
    glBlitFramebuffer(copy.src_offset.x, copy.src_offset.y, copy.src_offset.x + copy.extent.width,
                      copy.src_offset.y + copy.extent.height, copy.dst_offset.x, copy.dst_offset.y,
                      copy.dst_offset.x + destino.width, copy.dst_offset.y + destino.height,
                      GL_COLOR_BUFFER_BIT, GL_NEAREST);
    return true;
}

void BlitHelper::PuchiRecolocar(Surface& source, Surface& dest, u32 desde, u32 hasta) {
    const OpenGLState antes = OpenGLState::GetCurState();
    GLuint origen = source.Handle(1);
    if (source.pixel_format == VideoCore::PixelFormat::D24S8) {
        PuchiProfundidad(origen, 0, source.GetScaledWidth(), source.GetScaledHeight(), true);
        origen = puchi_temp.handle;
    }
    const bool fondo = dest.pixel_format == VideoCore::PixelFormat::D24S8;
    const GLuint programa = puchi_recoloca[fondo ? 1 : 0].handle;
    OpenGLState s;
    s.draw.vertex_array = vao.handle;
    s.draw.draw_framebuffer = draw_fbo.handle;
    s.draw.shader_program = programa;
    s.texture_units[0].texture_2d = origen;
    s.texture_units[0].target = GL_TEXTURE_2D;
    s.texture_units[0].sampler = nearest_sampler.handle;
    s.blend.enabled = false;
    s.depth.test_enabled = fondo;
    s.depth.test_func = GL_ALWAYS;
    s.depth.write_mask = GL_TRUE;
    s.stencil.test_enabled = fondo;
    s.stencil.test_func = GL_ALWAYS;
    s.stencil.test_ref = 0;
    s.stencil.test_mask = 0xFF;
    s.stencil.write_mask = 0xFF;
    s.stencil.action_stencil_fail = s.stencil.action_depth_fail = s.stencil.action_depth_pass = GL_REPLACE;
    s.viewport = {0, 0, static_cast<GLsizei>(dest.GetScaledWidth()), static_cast<GLsizei>(dest.GetScaledHeight())};
    s.Apply();
    glFramebufferTexture2D(GL_DRAW_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, fondo ? 0 : dest.Handle(1), 0);
    glFramebufferTexture2D(GL_DRAW_FRAMEBUFFER, GL_DEPTH_STENCIL_ATTACHMENT, GL_TEXTURE_2D, fondo ? dest.Handle(1) : 0, 0);
    const float salto = (static_cast<float>(dest.addr) - static_cast<float>(source.addr)) / 4.f;
    PuchiUniforme(programa, "medidaD", static_cast<float>(dest.width), static_cast<float>(dest.height));
    PuchiUniforme(programa, "medidaO", static_cast<float>(source.width), static_cast<float>(source.height));
    PuchiUniforme(programa, "escalas", dest.res_scale.Veces(), source.res_scale.Veces());
    using VideoCore::PixelFormat;
    const u32 bytes = dest.GetFormatBpp() / 8;
    const float formato = dest.pixel_format == PixelFormat::RGB565 ? 1.f : dest.pixel_format == PixelFormat::RGB5A1 ? 2.f : dest.pixel_format == PixelFormat::RGBA4 ? 3.f : 0.f;
    PuchiUniforme(programa, "formato", formato, 0.f);
    PuchiUniforme(programa, "tramo", static_cast<float>((desde - dest.addr) / bytes), static_cast<float>((hasta - dest.addr) / bytes));
    PuchiUniforme(programa, "salto", salto, 0.f);
    glDrawArrays(GL_TRIANGLES, 0, 3);
    if (fondo) {
        s.depth.write_mask = GL_FALSE;
        for (u32 bit = 1; bit < 256; bit <<= 1) {
            s.stencil.test_ref = static_cast<GLint>(bit);
            s.stencil.write_mask = bit;
            s.Apply();
            PuchiUniforme(programa, "salto", salto, static_cast<float>(bit));
            glDrawArrays(GL_TRIANGLES, 0, 3);
        }
    }
    glFramebufferTexture2D(GL_DRAW_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, 0, 0);
    glFramebufferTexture2D(GL_DRAW_FRAMEBUFFER, GL_DEPTH_STENCIL_ATTACHMENT, GL_TEXTURE_2D, 0, 0);
    antes.Apply();
}

void BlitHelper::PuchiSombra(GLuint color, GLuint fbo, u32 ancho, u32 alto) {
    const OpenGLState antes = OpenGLState::GetCurState();
    OpenGLState s;
    s.draw.vertex_array = vao.handle;
    // El mismo destino sin el color, que se está leyendo
    s.draw.draw_framebuffer = fbo;
    s.draw.shader_program = puchi_a_profundidad.handle;
    s.texture_units[0].texture_2d = color;
    s.texture_units[0].target = GL_TEXTURE_2D;
    s.texture_units[0].sampler = nearest_sampler.handle;
    s.blend.enabled = false;
    s.depth.test_enabled = true;
    s.depth.test_func = GL_ALWAYS;
    s.depth.write_mask = GL_TRUE;
    s.viewport = {0, 0, static_cast<GLsizei>(ancho), static_cast<GLsizei>(alto)};
    s.Apply();
    glFramebufferTexture2D(GL_DRAW_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, 0, 0);
    glDrawArrays(GL_TRIANGLES, 0, 3);
    glFramebufferTexture2D(GL_DRAW_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, color, 0);
    antes.Apply();
}
