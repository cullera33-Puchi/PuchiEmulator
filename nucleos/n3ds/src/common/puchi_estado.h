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

/// El estado sin comprimir, copiado por páginas y sin las que están a cero (v0.235.0): es lo único que tiene que esperar el juego.
/// Seguir lo comprime después a ratos, y da lo mismo que PuchiSalidaZstd
class PuchiCopiaEstado final : public std::streambuf {
public:
    /// Durante `ms` como mucho; true cuando está entero en `destino`
    bool Seguir(double ms);
    void Soltar();
    std::vector<u8> destino;

protected:
    int_type overflow(int_type c) override;
    std::streamsize xsputn(const char* s, std::streamsize n) override;

private:
    static constexpr std::size_t PAGINA = 64 * 1024;
    std::vector<std::unique_ptr<char[]>> paginas;
    std::size_t tam = 0;
    std::size_t hecho = 0;
    std::unique_ptr<PuchiSalidaZstd> salida;
};

/// Si no es nulo, System::SaveStateBuffer escribe aquí y devuelve solo la cabecera
extern std::streambuf* g_puchi_estado_a;

} // namespace Common::Compression
