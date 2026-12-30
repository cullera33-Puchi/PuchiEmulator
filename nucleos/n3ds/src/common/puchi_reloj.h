// PuchiEmulator: en qué se va el tiempo de cada fotograma, para el registro de la app («Rendimiento»)
#pragma once
#ifdef __EMSCRIPTEN__
#include <emscripten/emscripten.h>

namespace Common {

enum class PuchiEn { Resto, Procesador, Traducir, Sistema, Dibujo, Pantalla, Sonido, Total };

/// Se mide uno de cada 17 fotogramas: preguntar la hora miles de veces en cada uno también cuesta. Un número impar (v0.199.0): con
/// 16, en un juego que reparte su trabajo entre dos fotogramas salía siempre el ligero. Lo que se mide es lo propio
/// de cada parte, sin lo que llama por dentro
struct PuchiReloj {
    double ms[static_cast<int>(PuchiEn::Total)]{};
    double desde = 0;
    unsigned fotogramas = 0, medidos = 0, veces = 0;
    int en = 0;
    bool mide = false;

    void Empieza() {
        mide = ++fotogramas % 17 == 0;
        if (!mide)
            return;
        medidos++;
        en = 0;
        desde = emscripten_get_now();
    }
    int Pasa(int a) {
        veces++;
        const double t = emscripten_get_now();
        ms[en] += t - desde;
        desde = t;
        const int antes = en;
        en = a;
        return antes;
    }
    void Acaba() {
        if (mide)
            Pasa(0);
        mide = false;
    }
};
inline PuchiReloj puchi_reloj;

struct PuchiMide {
    explicit PuchiMide(PuchiEn a) : mide{puchi_reloj.mide} {
        if (mide)
            antes = puchi_reloj.Pasa(static_cast<int>(a));
    }
    ~PuchiMide() {
        if (mide)
            puchi_reloj.Pasa(antes);
    }
    PuchiMide(const PuchiMide&) = delete;
    bool mide;
    int antes = 0;
};

} // namespace Common

#define PUCHI_MIDE(a) const Common::PuchiMide puchi_mide_{Common::PuchiEn::a}
#else
#define PUCHI_MIDE(a)
#endif
