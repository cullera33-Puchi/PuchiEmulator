// PuchiEmulator: «Ahorrar batería» en los juegos a 60 imágenes por segundo. De cada dos imágenes se dibuja una; la otra se queda sin
// dibujar y la pantalla sigue enseñando la anterior. La consola no se entera: los tiempos y los avisos son los mismos
#pragma once

#include <array>
#include <memory>
#include <vector>
#include "common/common_types.h"
#include "video_core/pica/regs_external.h"

namespace Pica {
class PicaCore;
struct RegsInternal;
} // namespace Pica

namespace VideoCore {
class RasterizerInterface;

/// Solo se saltan los dibujos en una imagen que acaba en una pantalla, si el juego la borra y la dibuja entera casi en cada refresco
/// y no la usa para nada más. Si después de una saltada el juego no hace otra (una pausa, una pantalla fija), se dibuja entonces
/// con las órdenes, que se guardan. Las imágenes que no van a la pantalla (sombras, reflejos) se dibujan siempre
class PuchiAhorro {
public:
    PuchiAhorro();
    ~PuchiAhorro();

    void Pide(bool si) {
        pedido = si;
        if (si && !activo) {
            Olvida();
            activo = true;
        }
    }
    void Olvida();

    bool activo = false;      ///< Hay que preguntar: pedido, o queda alguna imagen por dibujar
    bool rehaciendo = false;  ///< Dibujando una de las saltadas
    u32 saltadas = 0, dibujosSaltados = 0, rehechas = 0;
    bool en_lista = false;    ///< Haciendo las órdenes de una lista (gpu.cpp): ahí no se puede rehacer ninguna
    u32 ojos = 0; ///< Dibujos del ojo derecho que se han saltado (RightEyeDisabler)

    /// Antes de una lista de órdenes
    void Lista(Pica::PicaCore& pica, PAddr dir, u32 bytes);
    /// Las órdenes de una lista: se guarda una copia o, al rehacer, se da la guardada
    const u8* Cabeza(const u8* datos, u32 bytes);
    /// Un dibujo: true, si se salta
    bool Dibujo(const Pica::RegsInternal& regs);
    void Relleno(const Pica::MemoryFillConfig& c);
    /// La copia de una imagen a la memoria de una pantalla: true, si no hay que hacerla
    bool Envio(const Pica::DisplayTransferConfig& c);
    /// El juego lee o escribe esa memoria por otro camino
    void Lee(PAddr desde, u32 bytes);
    void Escribe(PAddr desde, u32 bytes);
    /// Una pantalla pasa a enseñar esa memoria: true, si hay una imagen nueva
    bool Cambia(PAddr dir);
    /// La memoria que hay que enseñar de verdad
    PAddr Ensenada(PAddr dir) const;
    /// En cada refresco: true, si se ha dibujado alguna de las pendientes
    bool Campo(Pica::PicaCore& pica, RasterizerInterface& rasterizer);

private:
    struct Foto;
    struct Imagen {
        PAddr color = 0, color_fin = 0, prof = 0, prof_fin = 0;
        u32 alto = 0;
        std::array<u32, 32> copias{}; ///< Los refrescos de sus últimas copias
        u32 n = 0;
        u32 vuelta = 0;               ///< La de su última copia
        u32 leida = 0, castigo = 300; ///< Cuándo la usó el juego para otra cosa y cuánto se espera desde entonces
        u32 limpia = 0;
        u32 saltada = 0;      ///< El refresco de la que falta por dibujar
        PAddr buena = 0;      ///< Dónde está la última que se dibujó
        bool empezada = false, saltando = false, debe = false, rehacer = false;
        /// Lo que se ha borrado en ella desde su última copia: ya es de la siguiente, y al rehacerla se borra otra vez
        std::vector<Pica::MemoryFillConfig> borrados;
    };
    struct Orden {
        enum { Dibujar, Rellenar, Enviar } tipo;
        PAddr dir = 0;
        u32 bytes = 0;
        Pica::MemoryFillConfig relleno{};
        Pica::DisplayTransferConfig envio{};
    };
    struct Trozo {
        std::size_t desde;
        u32 bytes;
    };
    /// Lo que manda el juego hasta la copia de una imagen a su pantalla
    struct Tanda {
        std::unique_ptr<Foto> foto;
        std::vector<Orden> ordenes;
        std::vector<Trozo> trozos;
        std::vector<u8> datos;
        void Vacia();
    };
    struct Sustituta {
        PAddr desde = 0, hasta = 0;
        u32 imagen = 0;
    };

    Imagen* Busca(PAddr dir, u32 alto);
    Imagen* Alta(PAddr dir, u32 alto, u32 bytes);
    bool Vale(const Imagen& i) const;
    bool SePuede(const Imagen& i) const;
    void Rehaz();
    void NuevaVuelta();
    bool Apunta() const {
        return !rehaciendo && (!salta || registro_abierto);
    }

    bool pedido = false;
    bool salta = false;            ///< La vuelta de ahora se está saltando
    bool registro_abierto = false; ///< Y sus órdenes se están guardando
    u32 campo = 100000, desde_campo = 100000, vuelta = 1;
    std::array<Imagen, 6> imagenes{};
    u32 siguiente = 0;
    std::array<PAddr, 12> salidas{};
    u32 salida = 0;
    std::vector<Sustituta> sustitutas;
    Tanda previa;
    std::vector<Tanda> registro;
    std::size_t n_registro = 0;
    PAddr no_pantalla = 0;
    u32 no_pantalla_alto = 0, no_pantalla_campo = 0;
    Pica::PicaCore* la_pica = nullptr;
    RasterizerInterface* el_dibujo = nullptr;
    const Tanda* leyendo = nullptr;
    std::size_t trozo = 0;
};
inline PuchiAhorro puchi_ahorro;

} // namespace VideoCore
