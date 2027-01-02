// PuchiEmulator: los estados guardados, comprimidos según se escriben (puchi_estado.h)
#include <algorithm>
#include <chrono>
#include <cstring>
#include <stdexcept>
#include <zstd.h>
#include "common/puchi_estado.h"
#include "common/puchi_mira.h"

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

std::streambuf* g_puchi_estado_a = nullptr;
PuchiMira* g_puchi_mira = nullptr;

PuchiCopiaEstado::int_type PuchiCopiaEstado::overflow(int_type c) {
    if (!traits_type::eq_int_type(c, traits_type::eof())) {
        const char uno = traits_type::to_char_type(c);
        xsputn(&uno, 1);
    }
    return traits_type::not_eof(c);
}

static bool Cero(const char* p, std::size_t n) {
    u64 algo = 0;
    for (std::size_t i = 0; i < n && !algo; i += 64) {
        u64 v[8];
        std::memcpy(v, p + i, 64);
        algo = v[0] | v[1] | v[2] | v[3] | v[4] | v[5] | v[6] | v[7];
    }
    return !algo;
}

std::streamsize PuchiCopiaEstado::xsputn(const char* s, std::streamsize n) {
    for (std::size_t k = static_cast<std::size_t>(n); k;) {
        const std::size_t en = tam % PAGINA, cabe = std::min(k, PAGINA - en);
        if (!en)
            paginas.emplace_back();
        if (cabe != PAGINA || !Cero(s, PAGINA)) {
            auto& pagina = paginas.back();
            // La primera vez entera: la última puede quedarse a medias, y solo se lee lo escrito
            if (!pagina)
                pagina = std::make_unique_for_overwrite<char[]>(PAGINA);
            std::memcpy(pagina.get() + en, s, cabe);
        }
        s += cabe;
        k -= cabe;
        tam += cabe;
    }
    return n;
}

bool PuchiCopiaEstado::Seguir(double ms) {
    static const char ceros[PAGINA] = {};
    const auto t0 = std::chrono::steady_clock::now();
    if (!salida)
        salida = std::make_unique<PuchiSalidaZstd>(destino);
    while (hecho < paginas.size()) {
        const char* p = paginas[hecho].get();
        salida->sputn(p ? p : ceros, static_cast<std::streamsize>(std::min(PAGINA, tam - hecho * PAGINA)));
        paginas[hecho++].reset();
        if (std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count() >= ms)
            return false;
    }
    salida->Terminar();
    salida.reset();
    return true;
}

void PuchiCopiaEstado::Soltar() {
    salida.reset();
    std::vector<std::unique_ptr<char[]>>().swap(paginas);
    std::vector<u8>().swap(destino);
    tam = hecho = 0;
}

} // namespace Common::Compression
