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
} // Anonymous namespace

void BlitHelper::PuchiIniciar() {
    puchi_a_color.Create(TRIANGULO, A_COLOR);
    puchi_bit.Create(TRIANGULO, UN_BIT);
    puchi_a_profundidad.Create(TRIANGULO, A_PROFUNDIDAD);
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
