// PuchiEmulator: la resolución interna con decimales (x1,25, x1,5 y x1,75). Azahar solo sabe multiplicar por enteros
#pragma once

#include <compare>
#include <type_traits>
#include "common/common_types.h"
#include "common/math_util.h"

namespace Common {

/// Las veces que se dibuja más grande que la consola, en cuartos. Los bordes de una zona se redondean cada uno por su lado,
/// así que su tamaño es siempre la diferencia de los dos. Todo lo que mide un múltiplo de 8 puntos, como casi todas las imágenes de
/// la consola, sale exacto; y dividir lo multiplicado da siempre lo de antes
struct PuchiEscala {
    u32 cuartos = 4;

    constexpr PuchiEscala() = default;
    template <typename T>
        requires std::is_integral_v<T>
    constexpr PuchiEscala(T veces) : cuartos(static_cast<u32>(veces) * 4) {}

    static constexpr PuchiEscala DeCuartos(u32 n) {
        PuchiEscala e;
        e.cuartos = n;
        return e;
    }

    constexpr auto operator<=>(const PuchiEscala&) const = default;

    constexpr float Veces() const {
        return static_cast<float>(cuartos) / 4.0f;
    }
    /// Para lo que solo admite enteros (los avisos y el visor de Azahar)
    constexpr u32 Entera() const {
        return (cuartos + 3) / 4;
    }
};

template <typename T>
    requires std::is_integral_v<T>
constexpr T operator*(T n, PuchiEscala e) {
    return static_cast<T>((static_cast<s64>(n) * e.cuartos + 2) >> 2);
}
template <typename T>
    requires std::is_integral_v<T>
constexpr T operator/(T n, PuchiEscala e) {
    return static_cast<T>((static_cast<s64>(n) * 4 + e.cuartos / 2) / e.cuartos);
}
template <typename T>
constexpr Rectangle<T> operator*(const Rectangle<T>& r, PuchiEscala e) {
    return Rectangle<T>{r.left * e, r.top * e, r.right * e, r.bottom * e};
}
template <typename T>
constexpr Rectangle<T> operator/(const Rectangle<T>& r, PuchiEscala e) {
    return Rectangle<T>{r.left / e, r.top / e, r.right / e, r.bottom / e};
}

/// La que se ha elegido (`citra_resolution_factor`, con decimales)
inline PuchiEscala puchi_escala;

} // namespace Common
