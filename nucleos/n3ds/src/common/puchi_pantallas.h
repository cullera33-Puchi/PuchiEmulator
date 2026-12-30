// PuchiEmulator: a cuál de las dos pantallas va cada imagen que dibuja el juego, para darle la resolución de esa pantalla
#pragma once

#include <array>
#include <unordered_map>
#include "common/common_types.h"
#include "common/puchi_escala.h"

namespace Common {

/// La de la segunda pantalla, si no es la misma (`citra_puchi_segunda`). A 0 cuartos, la misma
inline PuchiEscala puchi_escala_segunda = PuchiEscala::DeCuartos(0);

/// El juego dibuja en una imagen y la consola la copia después a la memoria de una de las pantallas. Al enseñar una se mira de
/// qué imagen se copió, y desde entonces esa imagen se dibuja a la resolución de su pantalla. Lo que no se sabe (sombras,
/// reflejos, lo que se usa como textura) y lo que va a las dos, a la de la principal. Muchos juegos dibujan las dos en la misma
/// memoria, una después de otra: se distinguen también por el alto, 400 la de arriba y 320 la táctil
class PuchiPantallas {
public:
    /// Una copia de una imagen a otra parte de la memoria. El alto de la imagen, o 0 si no se sabe
    void Copia(PAddr origen, u32 alto, PAddr desde, PAddr hasta) {
        for (Envio& e : envios) {
            if (e.desde == desde && e.hasta == hasta) {
                e.origen = Clave(origen, alto);
                e.campo = campo;
                return;
            }
        }
        envios[siguiente++ % envios.size()] = {Clave(origen, alto), desde, hasta, campo};
    }

    /// La pantalla (0, la de arriba; 1, la táctil) enseña lo que hay en esa dirección
    void Ensena(PAddr dir, u32 pantalla) {
        const Envio* mejor = nullptr;
        for (const Envio& e : envios) {
            if (dir >= e.desde && dir < e.hasta && (!mejor || e.campo - mejor->campo < 0x80000000u))
                mejor = &e;
        }
        if (mejor)
            vistos[mejor->origen][pantalla] = campo;
    }

    /// Cuántas veces más grande se dibuja en esa imagen
    PuchiEscala Escala(PAddr color, u32 alto) {
        const PuchiEscala otra = oculta ? PuchiEscala{1} : puchi_escala_segunda;
        if (otra.cuartos == 0 || otra == puchi_escala)
            return puchi_escala;
        auto it = vistos.find(Clave(color, alto));
        if (it == vistos.end())
            it = vistos.find(Clave(color, 0));
        if (it == vistos.end())
            return puchi_escala;
        const u32 segunda = abajo_principal ? 0 : 1;
        const bool en_segunda = Reciente(it->second[segunda]), en_principal = Reciente(it->second[1 - segunda]);
        if (en_segunda && en_principal)
            compartidas++;
        return en_segunda && !en_principal ? otra : puchi_escala;
    }

    /// ¿Esa imagen es la de una de las pantallas?
    bool EsDePantalla(PAddr color, u32 alto) const {
        auto it = vistos.find(Clave(color, alto));
        if (it == vistos.end())
            it = vistos.find(Clave(color, 0));
        return it != vistos.end() && (Reciente(it->second[0]) || Reciente(it->second[1]));
    }

    void Campo() {
        campo++;
    }
    void Olvidar() {
        vistos.clear();
        envios.fill({});
    }

    bool abajo_principal = false; ///< La táctil es la principal
    bool oculta = false;          ///< Solo se ve una: la otra, a la resolución de la consola
    u32 compartidas = 0;          ///< Dibujos en imágenes que van a las dos

private:
    struct Envio {
        u64 origen = 0;
        PAddr desde = 0, hasta = 0;
        u32 campo = 0;
    };
    static u64 Clave(PAddr dir, u32 alto) {
        return static_cast<u64>(dir) << 16 | alto;
    }
    /// En los dos últimos segundos: los juegos cambian el reparto de su memoria al cambiar de escena
    bool Reciente(u32 c) const {
        return c != 0 && campo - c < 120;
    }
    std::array<Envio, 64> envios{};
    std::unordered_map<u64, std::array<u32, 2>> vistos;
    u32 siguiente = 0;
    u32 campo = 1;
};
inline PuchiPantallas puchi_pantallas;

} // namespace Common
