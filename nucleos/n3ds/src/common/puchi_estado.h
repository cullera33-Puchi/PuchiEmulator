// PuchiEmulator: los estados guardados, comprimidos según se escriben. Azahar junta antes el estado entero en
// memoria (más de 128 MB) y lo copia dos veces, y en el iPhone la página se cierra por memoria.
#pragma once

#include <memory>
#include <streambuf>
#include <vector>
#include "common/common_types.h"

namespace Common::Compression {

class PuchiSalidaZstd final : public std::streambuf {
public:
    explicit PuchiSalidaZstd(std::vector<u8>& destino);
    ~PuchiSalidaZstd() override;
    /// Cierra el estado: después no se puede escribir más
    void Terminar();

protected:
    int_type overflow(int_type c) override;
    std::streamsize xsputn(const char* s, std::streamsize n) override;

private:
    void Vaciar();
    void Comprimir(const void* datos, std::size_t n, bool fin);
    struct Interior;
    std::unique_ptr<Interior> interior;
    std::vector<u8>& destino;
    std::vector<char> cola;
};

} // namespace Common::Compression
