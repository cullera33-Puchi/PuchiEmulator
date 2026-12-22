// PuchiEmulator: lo que cambia en el rasterizador para WebGL 2 (Safari). Se incluye en
// gl_rasterizer.cpp, dentro de su espacio de nombres

namespace {
constexpr int FILAS_TABLA = 1024;

template <GLenum formato_interno, GLenum formato>
OGLTexture CrearTabla(TextureUnits::TextureUnit unidad) {
    OGLTexture t;
    t.Create();
    glActiveTexture(unidad.Enum());
    glBindTexture(GL_TEXTURE_2D, t.handle);
    glTexStorage2D(GL_TEXTURE_2D, 1, formato_interno, 256, FILAS_TABLA);
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_NEAREST);
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_NEAREST);
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
    return t;
}
} // Anonymous namespace

void RasterizerOpenGL::PuchiIniciar() {
    texture_buffer_lut_lf = CrearTabla<GL_RG32F, GL_RG>(TextureUnits::TextureBufferLUT_LF);
    texture_buffer_lut_rgba = CrearTabla<GL_RGBA32F, GL_RGBA>(TextureUnits::TextureBufferLUT_RGBA);
    state.texture_buffer_lut_lf.texture_buffer = texture_buffer_lut_lf.handle;
    state.texture_buffer_lut_rg.texture_buffer = texture_buffer_lut_lf.handle;
    state.texture_buffer_lut_rgba.texture_buffer = texture_buffer_lut_rgba.handle;
    state.Apply();

    // Un búfer por bloque: solo se sube el que cambia
    constexpr std::array<std::size_t, 3> medidas{sizeof(VSPicaUniformData), sizeof(VSUniformData),
                                                 sizeof(FSUniformData)};
    for (u32 i = 0; i < 3; i++) {
        puchi_bloques[i].Create();
        glBindBuffer(GL_UNIFORM_BUFFER, puchi_bloques[i].handle);
        glBufferData(GL_UNIFORM_BUFFER, medidas[i], nullptr, GL_STREAM_DRAW);
        glBindBufferBase(GL_UNIFORM_BUFFER, i, puchi_bloques[i].handle);
    }
    puchi_cerca.Create();
    glSamplerParameteri(puchi_cerca.handle, GL_TEXTURE_MIN_FILTER, GL_NEAREST);
    glSamplerParameteri(puchi_cerca.handle, GL_TEXTURE_MAG_FILTER, GL_NEAREST);
    puchi_fijos.fill({0.0f, 0.0f, 0.0f, 1.0f});
    glEnable(GL_BLEND);
    Puchi::PrepararLista();
}

void RasterizerOpenGL::PuchiSombra(u32 cara, GLuint textura) {
    if (puchi_sombras[cara] == 0)
        glBindSampler(8 + cara, puchi_cerca.handle);
    // Sin fiarse de la última: la textura puede haberse borrado y vuelto a crear con su número
    puchi_sombras[cara] = textura;
    glActiveTexture(GL_TEXTURE8 + cara);
    glBindTexture(GL_TEXTURE_2D, textura);
}

void RasterizerOpenGL::PuchiVertices(PuchiVao& vao, u8* destino, u32 primero, u32 ultimo) {
    const auto& vertex_attributes = regs.pipeline.vertex_attributes;
    const PAddr base = vertex_attributes.GetPhysicalBaseAddress();
    u32 activos = 0;
    GLintptr donde = 0;

    for (const auto& loader : vertex_attributes.attribute_loaders) {
        if (loader.component_count == 0 || loader.byte_count == 0) {
            continue;
        }
        const u32 paso = loader.byte_count;
        const u32 nuevo = Common::AlignUp(paso, 4u);
        u32 offset = 0;
        for (u32 comp = 0; comp < loader.component_count && comp < 12; ++comp) {
            const u32 atributo = loader.GetComponent(comp);
            if (atributo >= 12) {
                offset = Common::AlignUp(offset, 4) + (atributo - 11) * 4;
                continue;
            }
            if (vertex_attributes.GetNumElements(atributo) == 0) {
                continue;
            }
            offset = Common::AlignUp(offset, vertex_attributes.GetElementSizeInBytes(atributo));
            const u32 reg = regs.vs.GetRegisterForAttribute(atributo);
            const PuchiAtributo a{static_cast<GLint>(vertex_attributes.GetNumElements(atributo)),
                                  MakeAttributeType(vertex_attributes.GetFormat(atributo)),
                                  static_cast<GLsizei>(nuevo), donde + static_cast<GLintptr>(offset)};
            auto& antes = vao.atributos[reg];
            if (a.n != antes.n || a.tipo != antes.tipo || a.paso != antes.paso ||
                a.donde != antes.donde) {
                antes = a;
                glVertexAttribPointer(reg, a.n, a.tipo, GL_FALSE, a.paso,
                                      reinterpret_cast<GLvoid*>(a.donde));
            }
            activos |= 1u << reg;
            offset += vertex_attributes.GetStride(atributo);
        }

        const PAddr desde = base + loader.data_offset + primero * paso;
        const u32 n = ultimo - primero + 1;
        const u8* datos = memory.GetPhysicalPointer(desde);
        if (datos == nullptr) {
            std::memset(destino, 0, nuevo * n);
        } else if (paso == nuevo) {
            std::memcpy(destino, datos, paso * n);
        } else {
            for (u32 i = 0; i < n; i++)
                std::memcpy(destino + i * nuevo, datos + i * paso, paso);
        }
        destino += nuevo * n;
        donde += nuevo * n;
    }

    for (u32 i = 0, cambia = activos ^ vao.activos; i < 16; ++i) {
        if (cambia >> i & 1) {
            if (activos >> i & 1)
                glEnableVertexAttribArray(i);
            else
                glDisableVertexAttribArray(i);
        }
    }
    vao.activos = activos;
}

void RasterizerOpenGL::PuchiFijos(u32 activos) {
    const auto& vertex_attributes = regs.pipeline.vertex_attributes;
    for (u32 i = 0; i < 12; ++i) {
        if (!vertex_attributes.IsDefaultAttribute(i))
            continue;
        const u32 reg = regs.vs.GetRegisterForAttribute(i);
        if (activos >> reg & 1)
            continue;
        const auto& attr = pica.input_default_attributes[i];
        const Common::Vec4f v{attr.x.ToFloat32(), attr.y.ToFloat32(), attr.z.ToFloat32(),
                              attr.w.ToFloat32()};
        auto& antes = puchi_fijos[reg];
        if (std::memcmp(&v, &antes, sizeof(v)) != 0) {
            antes = v;
            glVertexAttrib4f(reg, v.x, v.y, v.z, v.w);
        }
    }
}

/// Los índices, siempre de 16 bits y desde el primer vértice que se sube. Metal no tiene abanicos:
/// se pasan a triángulos sueltos. Devuelve cuántos son; 0, sin índices
u32 RasterizerOpenGL::PuchiIndices(bool con_indices, u32 primero, u16* destino) {
    const u32 n = regs.pipeline.num_vertices;
    const bool abanico =
        regs.pipeline.triangle_topology.Value() == Pica::PipelineRegs::TriangleTopology::Fan;
    if (!con_indices && !abanico)
        return 0;
    const auto poner = [&](auto indice) {
        if (abanico) {
            const u16 centro = indice(0);
            for (u32 i = 0; i + 2 < n; i++) {
                destino[i * 3] = centro;
                destino[i * 3 + 1] = indice(i + 1);
                destino[i * 3 + 2] = indice(i + 2);
            }
        } else {
            for (u32 i = 0; i < n; i++)
                destino[i] = indice(i);
        }
    };
    if (con_indices) {
        const u8* datos =
            memory.GetPhysicalPointer(regs.pipeline.vertex_attributes.GetPhysicalBaseAddress() +
                                      regs.pipeline.index_array.offset);
        if (regs.pipeline.index_array.format != 0) {
            const u16* d = reinterpret_cast<const u16*>(datos);
            poner([&](u32 i) { return static_cast<u16>(d[i] - primero); });
        } else {
            poner([&](u32 i) { return static_cast<u16>(datos[i] - primero); });
        }
    } else {
        poner([&](u32 i) { return static_cast<u16>(i); });
    }
    return abanico ? (n - 2) * 3 : n;
}

/// Todo lo que decide la malla: sus datos, sus índices y cómo se leen
u64 RasterizerOpenGL::PuchiClave(bool con_indices, const VertexArrayInfo& info) {
    const auto& va = regs.pipeline.vertex_attributes;
    const PAddr base = va.GetPhysicalBaseAddress();
    const u32 n = info.vs_input_index_max - info.vs_input_index_min + 1;
    std::array<u64, 48> d;
    u32 k = 0;
    d[k++] = static_cast<u64>(regs.pipeline.num_vertices) << 32 | n << 4 | (con_indices ? 8 : 0) |
             static_cast<u32>(regs.pipeline.triangle_topology.Value());
    d[k++] = static_cast<u64>(regs.vs.input_attribute_to_register_map_high) << 32 |
             regs.vs.input_attribute_to_register_map_low;
    for (u32 i = 0; i < 12; i++)
        d[2 + i / 6] = (i % 6 ? d[2 + i / 6] << 8 : 0) |
                       (va.GetNumElements(i) << 4 | static_cast<u32>(va.GetFormat(i)));
    k = 4;
    for (const auto& loader : va.attribute_loaders) {
        if (loader.component_count == 0 || loader.byte_count == 0)
            continue;
        const u32 paso = loader.byte_count;
        const PAddr desde = base + loader.data_offset + info.vs_input_index_min * paso;
        res_cache.FlushRegion(desde, paso * n);
        const u8* datos = memory.GetPhysicalPointer(desde);
        u64 componentes = 0;
        for (u32 c = 0; c < loader.component_count && c < 12; c++)
            componentes = componentes << 4 | loader.GetComponent(c);
        d[k++] = componentes << 12 | static_cast<u64>(loader.component_count) << 8 | paso;
        d[k++] = datos ? Common::ComputeHash64(datos, paso * n) : 0;
    }
    if (con_indices) {
        const bool u16s = regs.pipeline.index_array.format != 0;
        const u8* datos = memory.GetPhysicalPointer(base + regs.pipeline.index_array.offset);
        d[k++] = Common::ComputeHash64(datos, regs.pipeline.num_vertices << (u16s ? 1 : 0));
        d[k++] = static_cast<u64>(info.vs_input_index_min) << 1 | (u16s ? 1 : 0);
    }
    return Common::ComputeHash64(d.data(), k * sizeof(u64));
}

void RasterizerOpenGL::PuchiLimpiarMallas() {
    puchi_limpieza = puchiGl.campo + 60;
    puchi_vistas.clear();
    const u32 viejas = puchi_bytes > 48 * 1024 * 1024 ? 30 : 600;
    for (auto it = puchi_mallas.begin(); it != puchi_mallas.end();) {
        if (puchiGl.campo - it->second.ultima > viejas) {
            puchi_bytes -= it->second.bytes;
            it = puchi_mallas.erase(it);
        } else {
            ++it;
        }
    }
}

bool RasterizerOpenGL::PuchiMallaDibujar(bool con_indices, const VertexArrayInfo& info) {
    const u32 n = regs.pipeline.num_vertices;
    const auto topologia = regs.pipeline.triangle_topology.Value();
    const bool abanico = topologia == Pica::PipelineRegs::TriangleTopology::Fan;
    const bool tira = topologia == Pica::PipelineRegs::TriangleTopology::Strip;
    const GLenum modo = tira ? GL_TRIANGLE_STRIP : GL_TRIANGLES;
    if (n < 3)
        return true;
    for (const auto& loader : regs.pipeline.vertex_attributes.attribute_loaders) {
        if (loader.component_count != 0 && loader.byte_count > 252)
            return false; // WebGL no admite pasos de más de 255
    }
    puchiGl.dibujos++;
    puchiGl.triangulos += tira || abanico ? n - 2 : n / 3;
    if (puchiGl.campo >= puchi_limpieza)
        PuchiLimpiarMallas();

    const u32 max_indices = abanico ? (n - 2) * 3 : n;
    const u64 clave = PuchiClave(con_indices, info);
    auto it = puchi_mallas.find(clave);
    if (it == puchi_mallas.end() && ++puchi_vistas[clave] >= 2) {
        // Se repite: se deja en la tarjeta gráfica
        it = puchi_mallas.try_emplace(clave).first;
        auto& m = it->second;
        m.vao.Create();
        m.vertices.Create();
        state.draw.vertex_array = m.vao.handle;
        state.draw.vertex_buffer = m.vertices.handle;
        state.Apply();
        puchi_temporal.resize(info.vs_input_size);
        PuchiVertices(m.forma, puchi_temporal.data(), info.vs_input_index_min,
                      info.vs_input_index_max);
        glBufferData(GL_ARRAY_BUFFER, info.vs_input_size, puchi_temporal.data(), GL_STATIC_DRAW);
        puchi_indices.resize(max_indices);
        m.n = PuchiIndices(con_indices, info.vs_input_index_min, puchi_indices.data());
        if (m.n) {
            m.indices.Create();
            glBindBuffer(GL_ELEMENT_ARRAY_BUFFER, m.indices.handle);
            glBufferData(GL_ELEMENT_ARRAY_BUFFER, m.n * sizeof(u16), puchi_indices.data(),
                         GL_STATIC_DRAW);
        }
        m.bytes = info.vs_input_size + m.n * sizeof(u16);
        puchi_bytes += m.bytes;
        puchiGl.kb += m.bytes;
        puchiGl.mallas++;
    }

    u32 indices, activos;
    if (it != puchi_mallas.end()) {
        auto& m = it->second;
        m.ultima = puchiGl.campo;
        state.draw.vertex_array = m.vao.handle;
        indices = m.n;
        activos = m.forma.activos;
        puchiGl.repetidas++;
    } else {
        state.draw.vertex_array = hw_vao.handle;
        state.draw.vertex_buffer = vertex_buffer.GetHandle();
        state.Apply();
        auto [destino, _, __] = vertex_buffer.Map(info.vs_input_size, 4);
        PuchiVertices(puchi_vao, destino, info.vs_input_index_min, info.vs_input_index_max);
        vertex_buffer.Unmap(info.vs_input_size);
        activos = puchi_vao.activos;
        indices = 0;
        if (con_indices || abanico) {
            auto [d, ___, ____] = index_buffer.Map(max_indices * sizeof(u16), 4);
            indices = PuchiIndices(con_indices, info.vs_input_index_min, reinterpret_cast<u16*>(d));
            index_buffer.Unmap(indices * sizeof(u16));
        }
    }
    PuchiFijos(activos);
    curr_shader_manager->ApplyTo(state, accurate_mul);
    if (state.draw.shader_program == 0)
        return true; // aún se está preparando (o no vale)
    state.Apply();
    if (indices)
        glDrawElements(modo, indices, GL_UNSIGNED_SHORT, nullptr);
    else
        glDrawArrays(modo, 0, n);
    return true;
}

void RasterizerOpenGL::PuchiUniformes(bool acelerado) {
    const auto subir = [this](u32 cual, const void* datos, std::size_t n) {
        glBindBuffer(GL_UNIFORM_BUFFER, puchi_bloques[cual].handle);
        glBufferData(GL_UNIFORM_BUFFER, n, datos, GL_STREAM_DRAW);
        puchiGl.kb += n;
    };
    if (vs_data_dirty) {
        subir(UniformBindings::VSData, &vs_data, sizeof(vs_data));
        vs_data_dirty = false;
    }
    if (fs_data_dirty) {
        subir(UniformBindings::FSData, &fs_data, sizeof(fs_data));
        fs_data_dirty = false;
    }
    if (acelerado && pica.vs_setup.uniforms_dirty) {
        VSPicaUniformData vs_uniforms;
        vs_uniforms.SetFromRegs(pica.vs_setup);
        subir(UniformBindings::VSPicaData, &vs_uniforms, sizeof(vs_uniforms));
        pica.vs_setup.uniforms_dirty = false;
    }
}

int RasterizerOpenGL::PuchiFila(PuchiTablas& t, GLuint textura, u32 unidad, GLenum formato,
                                const float* datos, u32 n, u32 componentes) {
    const u64 clave = Common::ComputeHash64(datos, n * componentes * sizeof(float)) + n;
    if (const auto it = t.filas.find(clave); it != t.filas.end())
        return it->second * 256;
    if (t.libre >= FILAS_TABLA) {
        // Llena: se empieza de nuevo y las que se usan ahora vuelven a subir
        t.filas.clear();
        t.libre = 0;
        pica.lighting.lut_dirty = pica.lighting.LutAllDirty;
        pica.fog.lut_dirty = true;
        pica.proctex.table_dirty = pica.proctex.TableAllDirty;
    }
    const int fila = t.libre++;
    t.filas.emplace(clave, fila);
    glActiveTexture(GL_TEXTURE0 + unidad);
    glBindTexture(GL_TEXTURE_2D, textura);
    glTexSubImage2D(GL_TEXTURE_2D, 0, 0, fila, n, 1, formato, GL_FLOAT, datos);
    puchiGl.tablas++;
    return fila * 256;
}

void RasterizerOpenGL::PuchiTablasLuz() {
    std::array<Common::Vec2f, 256> datos;
    const auto subir = [&](const auto& tabla) {
        for (u32 i = 0; i < tabla.size(); i++)
            datos[i] = {tabla[i].ToFloat(), tabla[i].DiffToFloat()};
        return PuchiFila(puchi_rg, texture_buffer_lut_lf.handle, TextureUnits::TextureBufferLUT_LF.id,
                         GL_RG, &datos[0].x, static_cast<u32>(tabla.size()), 2);
    };
    // Si la textura se llena al subir la de la niebla, las de la luz vuelven a hacer falta (v0.94.1)
    while (pica.lighting.lut_dirty || pica.fog.lut_dirty) {
        while (pica.lighting.lut_dirty) {
            const u32 index = std::countr_zero(pica.lighting.lut_dirty);
            const int donde = subir(pica.lighting.luts[index]);
            pica.lighting.lut_dirty &= ~(1 << index);
            fs_data.lighting_lut_offset[index / 4][index % 4] = donde;
            fs_data_dirty = true;
        }
        if (pica.fog.lut_dirty) {
            fs_data.fog_lut_offset = subir(pica.fog.lut);
            fs_data_dirty = true;
            pica.fog.lut_dirty = false;
        }
    }
}

void RasterizerOpenGL::PuchiTablasProc() {
    std::array<Common::Vec2f, 256> rg;
    std::array<Common::Vec4f, 256> rgba;
    const auto valores = [&](const auto& tabla) {
        for (u32 i = 0; i < tabla.size(); i++)
            rg[i] = {tabla[i].ToFloat(), tabla[i].DiffToFloat()};
        return PuchiFila(puchi_rg, texture_buffer_lut_lf.handle, TextureUnits::TextureBufferLUT_LF.id,
                         GL_RG, &rg[0].x, static_cast<u32>(tabla.size()), 2);
    };
    const auto colores = [&](const auto& tabla) {
        for (u32 i = 0; i < tabla.size(); i++)
            rgba[i] = tabla[i].ToVector() / 255.0f;
        return PuchiFila(puchi_rgba, texture_buffer_lut_rgba.handle,
                         TextureUnits::TextureBufferLUT_RGBA.id, GL_RGBA, &rgba[0].x,
                         static_cast<u32>(tabla.size()), 4);
    };
    // Si la textura se llena a mitad, lo ya subido hay que subirlo otra vez (v0.94.1): PuchiFila lo deja marcado
    while (pica.proctex.table_dirty) {
        const bool ruido = pica.proctex.noise_lut_dirty, color = pica.proctex.color_map_dirty, alfa = pica.proctex.alpha_map_dirty,
                   tabla = pica.proctex.color_lut_dirty, diferencias = pica.proctex.color_diff_lut_dirty;
        pica.proctex.table_dirty = 0;
        if (ruido)
            fs_data.proctex_noise_lut_offset = valores(pica.proctex.noise_table);
        if (color)
            fs_data.proctex_color_map_offset = valores(pica.proctex.color_map_table);
        if (alfa)
            fs_data.proctex_alpha_map_offset = valores(pica.proctex.alpha_map_table);
        if (tabla)
            fs_data.proctex_lut_offset = colores(pica.proctex.color_table);
        if (diferencias)
            fs_data.proctex_diff_lut_offset = colores(pica.proctex.color_diff_table);
    }
    fs_data_dirty = true;
}
