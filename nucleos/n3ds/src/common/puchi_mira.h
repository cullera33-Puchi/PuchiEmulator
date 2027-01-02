// PuchiEmulator: mirar lo siguiente de un estado guardado sin sacarlo (v0.235.0), para leer de una vez las tiras de
// elementos iguales que Boost lee de uno en uno
#pragma once

#include <cstddef>
#include <span>

namespace Common::Compression {

struct PuchiMira {
    /// Lo que ya está descomprimido; vacío al final
    virtual std::span<const char> Mira() = 0;
    virtual void Salta(std::size_t n) = 0;

protected:
    ~PuchiMira() = default;
};

/// El estado que se está cargando, o nulo
extern PuchiMira* g_puchi_mira;

} // namespace Common::Compression
