// PuchiEmulator: copias y lecturas de texturas en WebGL 2. Se incluye en gl_texture_runtime.cpp

void TextureRuntime::PuchiCopiar(Surface& source, Surface& dest,
                                 std::span<const VideoCore::TextureCopy> copias) {
    puchi_sombra = 0;
    puchiGl.copias++;
    // Dentro de la misma textura no se puede copiar: se pasa por su duplicado
    const bool misma = &source == &dest;
    const GLuint duplicado = misma ? source.CopyHandle() : 0;

    OpenGLState state = OpenGLState::GetCurState();
    state.scissor.enabled = false;
    state.draw.read_framebuffer = read_fbos[FboIndex(source.type)].handle;
    state.draw.draw_framebuffer = draw_fbos[FboIndex(dest.type)].handle;
    state.Apply();
    const GLbitfield que = MakeBufferMask(source.type);
    for (const auto& c : copias) {
        if (misma) {
            const GLenum sitio = source.type == SurfaceType::Depth          ? GL_DEPTH_ATTACHMENT
                                 : source.type == SurfaceType::DepthStencil ? GL_DEPTH_STENCIL_ATTACHMENT
                                                                            : GL_COLOR_ATTACHMENT0;
            glFramebufferTexture2D(GL_READ_FRAMEBUFFER, sitio, GL_TEXTURE_2D, duplicado, c.src_level);
        } else {
            source.Attach(GL_READ_FRAMEBUFFER, c.src_level, c.src_layer);
        }
        dest.Attach(GL_DRAW_FRAMEBUFFER, c.dst_level, c.dst_layer);
        glBlitFramebuffer(c.src_offset.x, c.src_offset.y, c.src_offset.x + c.extent.width,
                          c.src_offset.y + c.extent.height, c.dst_offset.x, c.dst_offset.y,
                          c.dst_offset.x + c.extent.width, c.dst_offset.y + c.extent.height, que,
                          GL_NEAREST);
    }
}

void TextureRuntime::PuchiDuplicar(Surface& surface, GLuint destino) {
    puchiGl.copias++;
    const GLenum sitio = surface.type == SurfaceType::Depth          ? GL_DEPTH_ATTACHMENT
                         : surface.type == SurfaceType::DepthStencil ? GL_DEPTH_STENCIL_ATTACHMENT
                                                                     : GL_COLOR_ATTACHMENT0;
    const OpenGLState antes = OpenGLState::GetCurState();
    OpenGLState state = antes;
    state.scissor.enabled = false;
    state.draw.read_framebuffer = read_fbos[FboIndex(surface.type)].handle;
    state.draw.draw_framebuffer = draw_fbos[FboIndex(surface.type)].handle;
    state.Apply();
    for (u32 nivel = 0; nivel < surface.levels; nivel++) {
        const u32 ancho = std::max(surface.GetScaledWidth() >> nivel, 1u);
        const u32 alto = std::max(surface.GetScaledHeight() >> nivel, 1u);
        surface.Attach(GL_READ_FRAMEBUFFER, nivel, 0);
        glFramebufferTexture2D(GL_DRAW_FRAMEBUFFER, sitio, GL_TEXTURE_2D, destino, nivel);
        glBlitFramebuffer(0, 0, ancho, alto, 0, 0, ancho, alto, MakeBufferMask(surface.type),
                          GL_NEAREST);
    }
    antes.Apply();
}

void TextureRuntime::PuchiPrepararSombra(Surface& surface, GLuint fbo) {
    blit_helper.PuchiSombra(surface.Handle(), fbo, surface.GetScaledWidth(),
                            surface.GetScaledHeight());
    puchi_sombra = fbo;
}

void Surface::PuchiDescargar(const VideoCore::BufferTextureCopy& download,
                             const VideoCore::StagingData& staging) {
    const double t0 = emscripten_get_now();
    const auto& r = download.texture_rect;
    const u32 ancho = r.GetWidth(), alto = r.GetHeight(), n = ancho * alto;
    const bool profundidad = type == SurfaceType::Depth || type == SurfaceType::DepthStencil;
    const bool directa = !profundidad && GetInternalBytesPerPixel() == 4;
    static std::vector<u8> temporal;
    u8* rgba = staging.mapped.data();
    if (!directa) {
        temporal.resize(n * 4);
        rgba = temporal.data();
    }
    const OpenGLState antes = OpenGLState::GetCurState();
    if (profundidad) {
        const u32 nivel = download.texture_level;
        runtime->blit_helper.PuchiProfundidad(Handle(0), nivel, std::max(width >> nivel, 1u),
                                              std::max(height >> nivel, 1u),
                                              type == SurfaceType::DepthStencil);
    } else {
        OpenGLState state = antes;
        state.scissor.enabled = false;
        state.draw.read_framebuffer = runtime->read_fbos[FboIndex(type)].handle;
        state.Apply();
        Attach(GL_READ_FRAMEBUFFER, download.texture_level, 0, 0);
    }
    glReadPixels(r.left, r.bottom, ancho, alto, GL_RGBA, GL_UNSIGNED_BYTE, rgba);
    antes.Apply();
    puchiGl.lecturas++;
    puchiGl.msLecturas += emscripten_get_now() - t0;
    Puchi::ApuntarLectura(ancho, alto, VideoCore::PixelFormatAsString(pixel_format), addr);
    if (directa)
        return;

    u16* d16 = reinterpret_cast<u16*>(staging.mapped.data());
    u32* d32 = reinterpret_cast<u32*>(staging.mapped.data());
    float* f32_ = reinterpret_cast<float*>(staging.mapped.data());
    const auto c5 = [](u32 v) { return (v * 31 + 127) / 255; };
    const auto c6 = [](u32 v) { return (v * 63 + 127) / 255; };
    const auto c4 = [](u32 v) { return (v * 15 + 127) / 255; };
    for (u32 i = 0; i < n; i++) {
        const u32 a = rgba[i * 4], b = rgba[i * 4 + 1], c = rgba[i * 4 + 2], d = rgba[i * 4 + 3];
        const u32 z = b << 16 | c << 8 | d;
        switch (pixel_format) {
        case PixelFormat::RGB565: d16[i] = static_cast<u16>(c5(a) << 11 | c6(b) << 5 | c5(c)); break;
        case PixelFormat::RGB5A1: d16[i] = static_cast<u16>(c5(a) << 11 | c5(b) << 6 | c5(c) << 1 | (d >> 7)); break;
        case PixelFormat::RGBA4: d16[i] = static_cast<u16>(c4(a) << 12 | c4(b) << 8 | c4(c) << 4 | c4(d)); break;
        case PixelFormat::D16: d16[i] = static_cast<u16>((static_cast<u64>(z) * 65535 + 8388607) / 16777215); break;
        case PixelFormat::D24: f32_[i] = static_cast<float>(z) / 16777215.f; break;
        case PixelFormat::D24S8: d32[i] = z << 8 | a; break;
        default: d32[i] = a | b << 8 | c << 16 | d << 24; break;
        }
    }
}
