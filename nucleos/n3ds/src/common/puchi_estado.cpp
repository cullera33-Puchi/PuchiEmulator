// PuchiEmulator: los estados guardados, comprimidos según se escriben (puchi_estado.h)
#include <algorithm>
#include <stdexcept>
#include <zstd.h>
#include "common/puchi_estado.h"

namespace Common::Compression {

struct PuchiSalidaZstd::Interior {
    ZSTD_CCtx* z = ZSTD_createCCtx();
    std::vector<char> trozo = std::vector<char>(ZSTD_CStreamOutSize());
    ~Interior() {
        ZSTD_freeCCtx(z);
    }
};

PuchiSalidaZstd::PuchiSalidaZstd(std::vector<u8>& destino_)
    : interior{std::make_unique<Interior>()}, destino{destino_}, cola(64 * 1024) {
    // Lo más rápido que comprime de verdad: guardar para el juego un momento
    ZSTD_CCtx_setParameter(interior->z, ZSTD_c_compressionLevel, 1);
    setp(cola.data(), cola.data() + cola.size());
}

PuchiSalidaZstd::~PuchiSalidaZstd() = default;

void PuchiSalidaZstd::Comprimir(const void* datos, std::size_t n, bool fin) {
    ZSTD_inBuffer entrada{datos, n, 0};
    for (;;) {
        ZSTD_outBuffer salida{interior->trozo.data(), interior->trozo.size(), 0};
        const std::size_t quedan = ZSTD_compressStream2(interior->z, &salida, &entrada, fin ? ZSTD_e_end : ZSTD_e_continue);
        if (ZSTD_isError(quedan))
            throw std::runtime_error(ZSTD_getErrorName(quedan));
        destino.insert(destino.end(), interior->trozo.data(), interior->trozo.data() + salida.pos);
        if (fin ? quedan == 0 : entrada.pos == entrada.size)
            return;
    }
}

void PuchiSalidaZstd::Vaciar() {
    if (pptr() != pbase())
        Comprimir(pbase(), static_cast<std::size_t>(pptr() - pbase()), false);
    setp(cola.data(), cola.data() + cola.size());
}

PuchiSalidaZstd::int_type PuchiSalidaZstd::overflow(int_type c) {
    Vaciar();
    if (!traits_type::eq_int_type(c, traits_type::eof()))
        sputc(traits_type::to_char_type(c));
    return traits_type::not_eof(c);
}

std::streamsize PuchiSalidaZstd::xsputn(const char* s, std::streamsize n) {
    if (n > epptr() - pptr())
        Vaciar();
    if (n > epptr() - pptr()) {
        Comprimir(s, static_cast<std::size_t>(n), false); // las memorias de la consola, sin copiarlas
    } else {
        std::copy(s, s + n, pptr());
        pbump(static_cast<int>(n));
    }
    return n;
}

void PuchiSalidaZstd::Terminar() {
    Vaciar();
    Comprimir(nullptr, 0, true);
}

} // namespace Common::Compression
