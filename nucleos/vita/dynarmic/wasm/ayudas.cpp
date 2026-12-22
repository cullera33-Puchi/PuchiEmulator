/* PuchiEmulator: dynarmic en WebAssembly.
 * SPDX-License-Identifier: GPL-2.0-or-later
 *
 * Semántica de las operaciones intermedias. Sigue a los otros traductores de
 * dynarmic, sin las marcas acumuladas del FPSCR (QC y excepciones) y sin
 * llevar a cero los denormales.
 */

#include "dynarmic/backend/wasm/ayudas.h"
#include "dynarmic/backend/wasm/medidas.h"

#include <algorithm>
#include <array>
#include <bit>
#include <cmath>
#include <cstring>
#include <limits>
#include <type_traits>

#include "dynarmic/common/crypto/aes.h"
#include "dynarmic/common/crypto/crc32.h"
#include "dynarmic/common/fp/fpcr.h"
#include "dynarmic/common/fp/fpsr.h"
#include "dynarmic/common/fp/op.h"
#include "dynarmic/common/fp/rounding_mode.h"
#include "dynarmic/common/math_util.h"
#include "dynarmic/ir/opcodes.h"

namespace Dynarmic::Backend::Wasm {

namespace {

using IR::Opcode;

template<class T>
T Lee(const void* p) {
    T v;
    std::memcpy(&v, p, sizeof(T));
    return v;
}

template<class T>
void Deja(void* p, T v) {
    std::memcpy(p, &v, sizeof(T));
}

template<class T>
using Vec = std::array<T, 16 / sizeof(T)>;

template<class T>
constexpr int kBits = static_cast<int>(sizeof(T) * 8);

#define ARGS [[maybe_unused]] u32 fpscr, [[maybe_unused]] void *d, [[maybe_unused]] const void *a, [[maybe_unused]] const void *b, [[maybe_unused]] const void *c, [[maybe_unused]] const void *e

// Modo de coma flotante: sin FZ y con el NaN por defecto.
FP::FPCR Modo(u32 fpscr, bool controlado) {
    constexpr u32 AHP = 1u << 26, DN = 1u << 25, RMODO = 3u << 22;
    return FP::FPCR{(fpscr & (controlado ? (AHP | RMODO) : AHP)) | DN};
}

// ---- Escalares -----------------------------------------------------------

template<class D, class A, auto F>
void Esc1(ARGS) {
    Deja<D>(d, static_cast<D>(F(Lee<A>(a))));
}

template<class D, class A, class B, auto F>
void Esc2(ARGS) {
    Deja<D>(d, static_cast<D>(F(Lee<A>(a), Lee<B>(b))));
}

template<class D, class A, class B, class C, auto F>
void Esc3(ARGS) {
    Deja<D>(d, static_cast<D>(F(Lee<A>(a), Lee<B>(b), Lee<C>(c))));
}

template<class T>
T Satura(s64 v) {
    return static_cast<T>(std::clamp<s64>(v, std::numeric_limits<T>::min(), std::numeric_limits<T>::max()));
}

template<class T>
T SaturaSuma64(T x, T y) {
    T r;
    if (__builtin_add_overflow(x, y, &r))
        return std::is_signed_v<T> ? (x < 0 ? std::numeric_limits<T>::min() : std::numeric_limits<T>::max()) : std::numeric_limits<T>::max();
    return r;
}

template<class T>
T SaturaResta64(T x, T y) {
    T r;
    if (__builtin_sub_overflow(x, y, &r))
        return std::is_signed_v<T> ? (x < 0 ? std::numeric_limits<T>::min() : std::numeric_limits<T>::max()) : T(0);
    return r;
}

// ---- Vectores ------------------------------------------------------------

template<class D, class A, auto F>
void V1(ARGS) {
    const auto x = Lee<Vec<A>>(a);
    Vec<D> r{};
    for (size_t i = 0; i < r.size(); i++)
        r[i] = static_cast<D>(F(x[i]));
    Deja(d, r);
}

template<class D, class A, class B, auto F>
void V2(ARGS) {
    const auto x = Lee<Vec<A>>(a);
    const auto y = Lee<Vec<B>>(b);
    Vec<D> r{};
    for (size_t i = 0; i < r.size(); i++)
        r[i] = static_cast<D>(F(x[i], y[i]));
    Deja(d, r);
}

/// Desplazamiento por inmediato (el segundo operando es un byte).
template<class T, auto F>
void VImm(ARGS) {
    const auto x = Lee<Vec<T>>(a);
    const int n = Lee<u8>(b);
    Vec<T> r{};
    for (size_t i = 0; i < r.size(); i++)
        r[i] = static_cast<T>(F(x[i], n));
    Deja(d, r);
}

/// Ensancha la mitad de abajo.
template<class D, class A, auto F>
void Ancho1(ARGS) {
    const auto x = Lee<Vec<A>>(a);
    Vec<D> r{};
    for (size_t i = 0; i < r.size(); i++)
        r[i] = static_cast<D>(F(x[i]));
    Deja(d, r);
}

template<class D, class A, auto F>
void Ancho2(ARGS) {
    const auto x = Lee<Vec<A>>(a);
    const auto y = Lee<Vec<A>>(b);
    Vec<D> r{};
    for (size_t i = 0; i < r.size(); i++)
        r[i] = static_cast<D>(F(x[i], y[i]));
    Deja(d, r);
}

/// Estrecha a la mitad de abajo; la de arriba queda a cero.
template<class D, class A, auto F>
void Estrecho(ARGS) {
    const auto x = Lee<Vec<A>>(a);
    Vec<D> r{};
    for (size_t i = 0; i < x.size(); i++)
        r[i] = static_cast<D>(F(x[i]));
    Deja(d, r);
}

template<class T, auto F>
void Pares(ARGS) {
    const auto x = Lee<Vec<T>>(a);
    const auto y = Lee<Vec<T>>(b);
    Vec<T> r{};
    const size_t m = r.size() / 2;
    for (size_t i = 0; i < m; i++) {
        r[i] = static_cast<T>(F(x[2 * i], x[2 * i + 1]));
        r[m + i] = static_cast<T>(F(y[2 * i], y[2 * i + 1]));
    }
    Deja(d, r);
}

template<class T, auto F>
void ParesBajos(ARGS) {
    const auto x = Lee<Vec<T>>(a);
    const auto y = Lee<Vec<T>>(b);
    Vec<T> r{};
    const size_t m = r.size() / 4;
    for (size_t i = 0; i < m; i++) {
        r[i] = static_cast<T>(F(x[2 * i], x[2 * i + 1]));
        r[m + i] = static_cast<T>(F(y[2 * i], y[2 * i + 1]));
    }
    Deja(d, r);
}

template<class D, class A>
void ParesAncho(ARGS) {
    const auto x = Lee<Vec<A>>(a);
    Vec<D> r{};
    for (size_t i = 0; i < r.size(); i++)
        r[i] = static_cast<D>(static_cast<D>(x[2 * i]) + static_cast<D>(x[2 * i + 1]));
    Deja(d, r);
}

/// Baraja: F(i) da el índice del elemento, contando los de `b` detrás de los de `a`; -1, cero.
template<class T, auto F>
void Baraja(ARGS) {
    const auto x = Lee<Vec<T>>(a);
    const auto y = b ? Lee<Vec<T>>(b) : Vec<T>{};
    Vec<T> r{};
    constexpr int n = static_cast<int>(16 / sizeof(T));
    for (int i = 0; i < n; i++) {
        const int j = F(i, n);
        r[i] = j < 0 ? T(0) : j < n ? x[j] : y[j - n];
    }
    Deja(d, r);
}

template<class T>
T RedondeaIzq(T x, int s) {
    // Desplazamiento con signo y redondeo; negativo, a la derecha.
    using U = std::make_unsigned_t<T>;
    constexpr int n = kBits<T>;
    if (s >= 0)
        return s >= n ? T(0) : static_cast<T>(static_cast<U>(x) << s);
    if ((std::is_unsigned_v<T> && s < -n) || (std::is_signed_v<T> && s <= -n))
        return T(0);
    const int m = -s - 1;
    const T resto = static_cast<T>((static_cast<U>(x) >> m) & 1);
    return s == -n ? resto : static_cast<T>(static_cast<U>(x >> -s) + static_cast<U>(resto));
}

template<class T>
T DesplazaV(T x, int s) {
    using U = std::make_unsigned_t<T>;
    constexpr int n = kBits<T>;
    if (s >= 0)
        return s >= n ? T(0) : static_cast<T>(static_cast<U>(x) << s);
    if (s <= -n)
        return std::is_signed_v<T> && x < 0 ? static_cast<T>(-1) : T(0);
    return static_cast<T>(x >> -s);
}

template<class T>
T SaturaIzq(T x, int s) {
    using U = std::make_unsigned_t<T>;
    constexpr int n = kBits<T>;
    if (x == 0)
        return T(0);
    if (s < 0) {
        if (s <= -n)
            return std::is_signed_v<T> && x < 0 ? static_cast<T>(-1) : T(0);
        return static_cast<T>(x >> -s);
    }
    const T tope = std::is_signed_v<T> && x < 0 ? std::numeric_limits<T>::min() : std::numeric_limits<T>::max();
    if (s >= n)
        return tope;
    const T r = static_cast<T>(static_cast<U>(x) << s);
    return static_cast<T>(r >> s) != x ? tope : r;
}

template<class T>
T SaturaIzqSinSigno(T x, int s) {
    using U = std::make_unsigned_t<T>;
    if (x <= 0)
        return T(0);
    const U r = static_cast<U>(static_cast<U>(x) << s);
    return static_cast<U>(r >> s) != static_cast<U>(x) ? static_cast<T>(std::numeric_limits<U>::max()) : static_cast<T>(r);
}

template<class T, auto F>
void VDesp(ARGS) {
    const auto x = Lee<Vec<T>>(a);
    const auto y = Lee<Vec<std::make_unsigned_t<T>>>(b);
    Vec<T> r{};
    for (size_t i = 0; i < r.size(); i++)
        r[i] = F(x[i], static_cast<int>(static_cast<s8>(y[i] & 0xFF)));
    Deja(d, r);
}

template<class T>
void Transpone(ARGS) {
    const auto x = Lee<Vec<T>>(a);
    const auto y = Lee<Vec<T>>(b);
    const size_t parte = Lee<u8>(c) & 1;
    Vec<T> r{};
    for (size_t i = 0; i < r.size(); i += 2) {
        r[i] = x[i + parte];
        r[i + 1] = y[i + parte];
    }
    Deja(d, r);
}

template<class T>
void PonElemento(ARGS) {
    auto x = Lee<Vec<T>>(a);
    x[Lee<u8>(b)] = Lee<T>(c);
    Deja(d, x);
}

template<class D, class T>
void SacaElemento(ARGS) {
    const auto x = Lee<Vec<T>>(a);
    Deja<D>(d, x[Lee<u8>(b)]);
}

template<class T, bool Bajo>
void Repite(ARGS) {
    const T x = Lee<T>(a);
    Vec<T> r{};
    for (size_t i = 0; i < (Bajo ? r.size() / 2 : r.size()); i++)
        r[i] = x;
    Deja(d, r);
}

template<class T, bool Bajo>
void RepiteElemento(ARGS) {
    const T x = Lee<Vec<T>>(a)[Lee<u8>(b)];
    Vec<T> r{};
    for (size_t i = 0; i < (Bajo ? r.size() / 2 : r.size()); i++)
        r[i] = x;
    Deja(d, r);
}

template<bool Bajo>
void Extrae(ARGS) {
    std::array<u8, 32> t{};
    const size_t n = Bajo ? 8 : 16;
    std::memcpy(t.data(), a, n);
    std::memcpy(t.data() + n, b, n);
    const size_t p = Lee<u8>(c) / 8;
    std::array<u8, 16> r{};
    std::memcpy(r.data(), t.data() + p, n);
    Deja(d, r);
}

void GiraVector(ARGS) {
    const auto x = Lee<Vec<u8>>(a);
    const size_t p = Lee<u8>(b) / 8;
    Vec<u8> r{};
    for (size_t i = 0; i < 16; i++)
        r[i] = x[(i + p) & 15];
    Deja(d, r);
}

template<class T>
void SumaTodo(ARGS) {
    const auto x = Lee<Vec<T>>(a);
    Vec<T> r{};
    for (T v : x)
        r[0] = static_cast<T>(r[0] + v);
    Deja(d, r);
}

// ---- Coma flotante -------------------------------------------------------

/// Con enteros: para el compilador, un NaN vale lo mismo que otro y quitaría
/// la comparación.
template<class F>
F NanFijo(F v) {
    using U = std::conditional_t<sizeof(F) == 4, u32, u64>;
    U u = v != v ? static_cast<U>(sizeof(F) == 4 ? 0x7FC00000ull : 0x7FF8000000000000ull) : std::bit_cast<U>(v);
    __asm__("" : "+r"(u));
    return std::bit_cast<F>(u);
}

template<class F, auto Op>
void FEsc2(ARGS) {
    Deja<F>(d, NanFijo<F>(Op(Lee<F>(a), Lee<F>(b))));
}

template<class F, auto Op>
void FVec2(ARGS) {
    const auto x = Lee<Vec<F>>(a);
    const auto y = Lee<Vec<F>>(b);
    Vec<F> r{};
    for (size_t i = 0; i < r.size(); i++)
        r[i] = NanFijo<F>(Op(x[i], y[i]));
    Deja(d, r);
}

template<class F, class U, auto Op>
void FComp(ARGS) {
    const auto x = Lee<Vec<F>>(a);
    const auto y = Lee<Vec<F>>(b);
    Vec<U> r{};
    for (size_t i = 0; i < r.size(); i++)
        r[i] = Op(x[i], y[i]) ? static_cast<U>(-1) : U(0);
    Deja(d, r);
}

template<class F>
F Maximo(F x, F y) {
    if (x != x || y != y)
        return std::numeric_limits<F>::quiet_NaN();
    if (x == y)
        return std::signbit(x) ? y : x;
    return x > y ? x : y;
}

template<class F>
F Minimo(F x, F y) {
    if (x != x || y != y)
        return std::numeric_limits<F>::quiet_NaN();
    if (x == y)
        return std::signbit(x) ? x : y;
    return x < y ? x : y;
}

template<class F, class U, bool Max>
F Numerico(F x, F y) {
    const auto callado = [](F v) {
        constexpr U bit = sizeof(F) == 4 ? U(1) << 22 : static_cast<U>(u64(1) << 51);
        return v != v && (std::bit_cast<U>(v) & bit) != 0;
    };
    if (callado(x) && !(y != y))
        return y;
    if (callado(y) && !(x != x))
        return x;
    return Max ? Maximo(x, y) : Minimo(x, y);
}

template<class F>
void Compara(ARGS) {
    const F x = Lee<F>(a), y = Lee<F>(b);
    Deja<u32>(d, x < y ? 0x80000000u : x == y ? 0x60000000u : x > y ? 0x20000000u : 0x30000000u);
}

template<class U, class R = U>
void FMulSuma(ARGS) {
    FP::FPSR fpsr;
    Deja<R>(d, FP::FPMulAdd<U>(Lee<U>(a), Lee<U>(b), Lee<U>(c), Modo(fpscr, true), fpsr));
}

template<class U, class R = U>
void FMulResta(ARGS) {
    FP::FPSR fpsr;
    Deja<R>(d, FP::FPMulSub<U>(Lee<U>(a), Lee<U>(b), Lee<U>(c), Modo(fpscr, true), fpsr));
}

// FP::FPMulAdd de dynarmic se equivoca de exponente cuando la suma se cancela
// casi entera; std::fma es exacta.
template<class F, bool Resta>
void FMulSumaExacta(ARGS) {
    const F y = Lee<F>(b);
    Deja<F>(d, NanFijo<F>(std::fma(Resta ? -y : y, Lee<F>(c), Lee<F>(a))));
}

/// VRECPS: 2 - x*y. VRSQRTS: (3 - x*y) / 2. Con infinito por cero, el producto
/// cuenta como cero. En ARMv7 son dos redondeos; dynarmic lo hace con uno.
template<class F, bool Raiz>
F Paso(F x, F y) {
    constexpr F k = Raiz ? F(3) : F(2);
    if ((x == 0 && std::isinf(y)) || (y == 0 && std::isinf(x)))
        return Raiz ? F(1.5) : F(2);
    F r;
    if (puchi_ajustes_arm[PUCHI_ARM_PASO_EXACTO]) {
        r = std::fma(-x, y, k);
    } else {
        const F p = x * y;
        r = k - p;
    }
    return NanFijo<F>(Raiz ? r / 2 : r);
}

void VMulSuma32(ARGS) {
    const auto x = Lee<Vec<float>>(a);
    const auto y = Lee<Vec<float>>(b);
    const auto z = Lee<Vec<float>>(c);
    Vec<float> r{};
    for (size_t i = 0; i < 4; i++)
        r[i] = NanFijo(std::fma(y[i], z[i], x[i]));
    Deja(d, r);
}

void VMulSuma64(ARGS) {
    const auto x = Lee<Vec<double>>(a);
    const auto y = Lee<Vec<double>>(b);
    const auto z = Lee<Vec<double>>(c);
    Vec<double> r{};
    for (size_t i = 0; i < 2; i++)
        r[i] = NanFijo(std::fma(y[i], z[i], x[i]));
    Deja(d, r);
}

template<class U>
void VMulSuma16(ARGS) {
    const auto x = Lee<Vec<U>>(a);
    const auto y = Lee<Vec<U>>(b);
    const auto z = Lee<Vec<U>>(c);
    Vec<U> r{};
    FP::FPSR fpsr;
    for (size_t i = 0; i < r.size(); i++)
        r[i] = FP::FPMulAdd<U>(x[i], y[i], z[i], Modo(fpscr, false), fpsr);
    Deja(d, r);
}

template<class U, class R, auto Op>
void FEstima1(ARGS) {
    FP::FPSR fpsr;
    Deja<R>(d, static_cast<R>(Op(Lee<U>(a), Modo(fpscr, true), fpsr)));
}

template<class U, class R, auto Op>
void FPaso2(ARGS) {
    FP::FPSR fpsr;
    Deja<R>(d, static_cast<R>(Op(Lee<U>(a), Lee<U>(b), Modo(fpscr, true), fpsr)));
}

template<class U, auto Op>
void VEstima1(ARGS) {
    const auto x = Lee<Vec<U>>(a);
    Vec<U> r{};
    FP::FPSR fpsr;
    for (size_t i = 0; i < r.size(); i++)
        r[i] = Op(x[i], Modo(fpscr, false), fpsr);
    Deja(d, r);
}

template<class U, auto Op>
void VPaso2(ARGS) {
    const auto x = Lee<Vec<U>>(a);
    const auto y = Lee<Vec<U>>(b);
    Vec<U> r{};
    FP::FPSR fpsr;
    for (size_t i = 0; i < r.size(); i++)
        r[i] = Op(x[i], y[i], Modo(fpscr, false), fpsr);
    Deja(d, r);
}

FP::RoundingMode Redondeo(const void* p) {
    return static_cast<FP::RoundingMode>(Lee<u8>(p));
}

template<class U, class R>
void FRedondea(ARGS) {
    FP::FPSR fpsr;
    Deja<R>(d, static_cast<R>(FP::FPRoundInt<U>(Lee<U>(a), Modo(fpscr, true), Redondeo(b), (Lee<u8>(c) & 1) != 0, fpsr)));
}

template<class U>
void VRedondea(ARGS) {
    const auto x = Lee<Vec<U>>(a);
    Vec<U> r{};
    FP::FPSR fpsr;
    for (size_t i = 0; i < r.size(); i++)
        r[i] = static_cast<U>(FP::FPRoundInt<U>(x[i], Modo(fpscr, false), Redondeo(b), (Lee<u8>(c) & 1) != 0, fpsr));
    Deja(d, r);
}

template<class D, class A, class R>
void FConvierte(ARGS) {
    FP::FPSR fpsr;
    Deja<R>(d, static_cast<R>(FP::FPConvert<D, A>(Lee<A>(a), Modo(fpscr, true), Redondeo(b), fpsr)));
}

template<class A, size_t ibits, bool sin_signo, class R>
void FAFijo(ARGS) {
    FP::FPSR fpsr;
    Deja<R>(d, static_cast<R>(FP::FPToFixed<A>(ibits, Lee<A>(a), Lee<u8>(b), sin_signo, Modo(fpscr, true), Redondeo(c), fpsr)));
}

template<class U, bool sin_signo>
void VAFijo(ARGS) {
    const auto x = Lee<Vec<U>>(a);
    Vec<U> r{};
    FP::FPSR fpsr;
    for (size_t i = 0; i < r.size(); i++)
        r[i] = static_cast<U>(FP::FPToFixed<U>(kBits<U>, x[i], Lee<u8>(b), sin_signo, Modo(fpscr, false), Redondeo(c), fpsr));
    Deja(d, r);
}

/// De entero o coma fija a coma flotante, con el redondeo que se pide.
template<class F, class I>
F DeFijo(I v, int fbits, FP::RoundingMode modo) {
    F r = static_cast<F>(v);
    if constexpr (sizeof(I) * 8 > std::numeric_limits<F>::digits) {
        if (modo != FP::RoundingMode::ToNearest_TieEven && v != 0) {
            // Se corrige el redondeo al más cercano mirando si se pasó.
            const long double exacto = static_cast<long double>(v);
            const long double dado = static_cast<long double>(r);
            const F inf = std::numeric_limits<F>::infinity();
            switch (modo) {
            case FP::RoundingMode::TowardsPlusInfinity:
                if (dado < exacto)
                    r = std::nextafter(r, inf);
                break;
            case FP::RoundingMode::TowardsMinusInfinity:
                if (dado > exacto)
                    r = std::nextafter(r, -inf);
                break;
            case FP::RoundingMode::TowardsZero:
                if (v > 0 ? dado > exacto : dado < exacto)
                    r = std::nextafter(r, F(0));
                break;
            default:
                break;
            }
        }
    }
    return fbits == 0 ? r : std::ldexp(r, -fbits);
}

template<class F, class I>
void FDeFijo(ARGS) {
    Deja<F>(d, DeFijo<F, I>(Lee<I>(a), Lee<u8>(b), Redondeo(c)));
}

template<class F, class I>
void VDeFijo(ARGS) {
    const auto x = Lee<Vec<I>>(a);
    Vec<F> r{};
    for (size_t i = 0; i < r.size(); i++)
        r[i] = DeFijo<F, I>(x[i], Lee<u8>(b), Redondeo(c));
    Deja(d, r);
}

void VDeMedia(ARGS) {
    const auto x = Lee<Vec<u16>>(a);
    Vec<u32> r{};
    FP::FPSR fpsr;
    for (size_t i = 0; i < 4; i++)
        r[i] = FP::FPConvert<u32, u16>(x[i], Modo(fpscr, false), Redondeo(b), fpsr);
    Deja(d, r);
}

void VAMedia(ARGS) {
    const auto x = Lee<Vec<u32>>(a);
    Vec<u16> r{};
    FP::FPSR fpsr;
    for (size_t i = 0; i < 4; i++)
        r[i] = FP::FPConvert<u16, u32>(x[i], Modo(fpscr, false), Redondeo(b), fpsr);
    Deja(d, r);
}

// ---- Enteros empaquetados (ARMv6) ----------------------------------------

using B4 = std::array<u8, 4>;

/// Suma o resta por bytes; Modo 0: normal, 1: mitad, 2: saturada. Con GE en `Ge`.
template<class T, bool Resta, int M, bool Ge>
void Emp8(ARGS) {
    const auto x = Lee<std::array<T, 4>>(a);
    const auto y = Lee<std::array<T, 4>>(b);
    std::array<T, 4> r{};
    B4 ge{};
    for (size_t i = 0; i < 4; i++) {
        const int v = Resta ? int(x[i]) - int(y[i]) : int(x[i]) + int(y[i]);
        r[i] = M == 1 ? static_cast<T>(v >> 1) : M == 2 ? Satura<T>(v) : static_cast<T>(v);
        ge[i] = (std::is_signed_v<T> || Resta ? v >= 0 : v >= 0x100) ? 0xFF : 0;
    }
    if (Ge)
        Deja(d, ge);
    else
        Deja(d, r);
}

/// Por medias palabras. Forma 0: suma, 1: resta, 2: suma arriba y resta abajo cruzadas, 3: al revés.
template<class T, int Forma, int M, bool Ge>
void Emp16(ARGS) {
    const auto x = Lee<std::array<T, 2>>(a);
    const auto y = Lee<std::array<T, 2>>(b);
    std::array<T, 2> r{};
    std::array<u16, 2> ge{};
    for (size_t i = 0; i < 2; i++) {
        const bool resta = Forma == 1 || (Forma == 2 && i == 0) || (Forma == 3 && i == 1);
        const T z = Forma >= 2 ? y[1 - i] : y[i];
        const int v = resta ? int(x[i]) - int(z) : int(x[i]) + int(z);
        r[i] = M == 1 ? static_cast<T>(v >> 1) : M == 2 ? Satura<T>(v) : static_cast<T>(v);
        ge[i] = (std::is_signed_v<T> || resta ? v >= 0 : v >= 0x10000) ? 0xFFFF : 0;
    }
    if (Ge)
        Deja(d, ge);
    else
        Deja(d, r);
}

// ---- Varios --------------------------------------------------------------

void Sha256Vuelta(ARGS) {
    auto x = Lee<Vec<u32>>(a);
    auto y = Lee<Vec<u32>>(b);
    const auto w = Lee<Vec<u32>>(c);
    const bool parte1 = (Lee<u8>(e) & 1) != 0;
    for (size_t i = 0; i < 4; i++) {
        const u32 elige = ((y[1] ^ y[2]) & y[0]) ^ y[2];
        const u32 mayoria = (x[0] & x[1]) | ((x[0] | x[1]) & x[2]);
        const u32 s1 = std::rotr(y[0], 6) ^ std::rotr(y[0], 11) ^ std::rotr(y[0], 25);
        const u32 s0 = std::rotr(x[0], 2) ^ std::rotr(x[0], 13) ^ std::rotr(x[0], 22);
        const u32 t = y[3] + s1 + elige + w[i];
        const u32 nx = t + s0 + mayoria;
        const u32 ny = t + x[3];
        x = {nx, x[0], x[1], x[2]};
        y = {ny, y[0], y[1], y[2]};
    }
    Deja(d, parte1 ? x : y);
}

void Sha256Plan0(ARGS) {
    const auto x = Lee<Vec<u32>>(a);
    const auto y = Lee<Vec<u32>>(b);
    const Vec<u32> t{x[1], x[2], x[3], y[0]};
    Vec<u32> r{};
    for (size_t i = 0; i < 4; i++)
        r[i] = x[i] + (std::rotr(t[i], 7) ^ std::rotr(t[i], 18) ^ (t[i] >> 3));
    Deja(d, r);
}

void Sha256Plan1(ARGS) {
    const auto x = Lee<Vec<u32>>(a);
    const auto y = Lee<Vec<u32>>(b);
    const auto z = Lee<Vec<u32>>(c);
    const Vec<u32> t0{y[1], y[2], y[3], z[0]};
    const auto s = [](u32 v) { return std::rotr(v, 17) ^ std::rotr(v, 19) ^ (v >> 10); };
    Vec<u32> r{};
    r[0] = x[0] + t0[0] + s(z[2]);
    r[1] = x[1] + t0[1] + s(z[3]);
    r[2] = x[2] + t0[2] + s(r[0]);
    r[3] = x[3] + t0[3] + s(r[1]);
    Deja(d, r);
}

template<auto F>
void Aes(ARGS) {
    const auto x = Lee<Common::Crypto::AES::State>(a);
    Common::Crypto::AES::State r{};
    F(r, x);
    Deja(d, r);
}

template<bool Castagnoli, int bytes>
void Crc(ARGS) {
    const u64 v = bytes == 8 ? Lee<u64>(b) : Lee<u32>(b);
    Deja<u32>(d, Castagnoli ? Common::Crypto::CRC32::ComputeCRC32Castagnoli(Lee<u32>(a), v, bytes)
                            : Common::Crypto::CRC32::ComputeCRC32ISO(Lee<u32>(a), v, bytes));
}

u32 Polinomio8(u8 x, u8 y) {
    u32 r = 0;
    for (int i = 0; i < 8; i++)
        if ((y >> i) & 1)
            r ^= u32(x) << i;
    return r;
}

void Polinomio64(ARGS) {
    const u64 x = Lee<u64>(a), y = Lee<u64>(b);
    u64 lo = 0, hi = 0;
    for (int i = 0; i < 64; i++) {
        if ((y >> i) & 1) {
            lo ^= x << i;
            hi ^= i ? x >> (64 - i) : 0;
        }
    }
    Deja(d, Vec<u64>{lo, hi});
}

template<class D, class A, bool Redondea>
D DobleAlta(A x, A y) {
    const s64 p = 2 * (s64(x) * s64(y)) + (Redondea ? s64(1) << (kBits<A> - 1) : 0);
    if (x == std::numeric_limits<A>::min() && y == std::numeric_limits<A>::min())
        return std::numeric_limits<D>::max();
    return static_cast<D>(p >> kBits<A>);
}

template<class D, class A>
D DobleLarga(A x, A y) {
    if (x == std::numeric_limits<A>::min() && y == std::numeric_limits<A>::min())
        return std::numeric_limits<D>::max();
    return static_cast<D>(2 * (s64(x) * s64(y)));
}

u32 EstimaInversa(u32 v) {
    return (v & 0x80000000) == 0 ? 0xFFFFFFFFu : (0x100u | Common::RecipEstimate((v >> 23) & 0x1FF)) << 23;
}

u32 EstimaRaiz(u32 v) {
    return (v & 0xC0000000) == 0 ? 0xFFFFFFFFu : (0x100u | Common::RecipSqrtEstimate((v >> 23) & 0x1FF)) << 23;
}

template<class T>
T Invierte(T v) {
    T r = 0;
    for (int i = 0; i < kBits<T>; i++)
        r = static_cast<T>((r << 1) | ((v >> i) & 1));
    return r;
}

struct Fichas {
    std::array<FichaOp, 2 * IR::OpcodeCount> f{};

    void Pon(Opcode op, u8 salida, Ayuda fn) {
        f[static_cast<size_t>(op)] = {fn, salida};
    }

    Fichas() {
#define P4(op, ...) Pon(Opcode::op, 4, &__VA_ARGS__)
#define P8(op, ...) Pon(Opcode::op, 8, &__VA_ARGS__)
#define PV(op, ...) Pon(Opcode::op, 16, &__VA_ARGS__)

        // Empaquetar y partir.
        P8(Pack2x32To1x64, Esc2<u64, u32, u32, [](u32 x, u32 y) { return u64(x) | u64(y) << 32; }>);
        PV(Pack2x64To1x128, Esc2<Vec<u64>, u64, u64, [](u64 x, u64 y) { return Vec<u64>{x, y}; }>);
        P4(LeastSignificantWord, Esc1<u32, u64, [](u64 x) { return x; }>);
        P4(LeastSignificantHalf, Esc1<u32, u32, [](u32 x) { return x & 0xFFFF; }>);
        P4(LeastSignificantByte, Esc1<u32, u32, [](u32 x) { return x & 0xFF; }>);
        P4(MostSignificantWord, Esc1<u32, u64, [](u64 x) { return x >> 32; }>);
        P4(MostSignificantBit, Esc1<u32, u32, [](u32 x) { return x >> 31; }>);
        P4(IsZero32, Esc1<u32, u32, [](u32 x) { return x == 0; }>);
        P4(IsZero64, Esc1<u32, u64, [](u64 x) { return x == 0; }>);
        P4(TestBit, Esc2<u32, u64, u8, [](u64 x, u8 n) { return (x >> (n & 63)) & 1; }>);

        // Desplazamientos de 64 bits y con máscara.
        P8(LogicalShiftLeft64, Esc2<u64, u64, u8, [](u64 x, u8 n) { return n >= 64 ? 0 : x << n; }>);
        P8(LogicalShiftRight64, Esc2<u64, u64, u8, [](u64 x, u8 n) { return n >= 64 ? 0 : x >> n; }>);
        P8(ArithmeticShiftRight64, Esc2<u64, s64, u8, [](s64 x, u8 n) { return x >> std::min<int>(n, 63); }>);
        P8(RotateRight64, Esc2<u64, u64, u8, [](u64 x, u8 n) { return std::rotr(x, n & 63); }>);
        P4(LogicalShiftLeftMasked32, Esc2<u32, u32, u32, [](u32 x, u32 n) { return x << (n & 31); }>);
        P4(LogicalShiftRightMasked32, Esc2<u32, u32, u32, [](u32 x, u32 n) { return x >> (n & 31); }>);
        P4(ArithmeticShiftRightMasked32, Esc2<u32, s32, u32, [](s32 x, u32 n) { return x >> (n & 31); }>);
        P4(RotateRightMasked32, Esc2<u32, u32, u32, [](u32 x, u32 n) { return std::rotr(x, n & 31); }>);
        P8(LogicalShiftLeftMasked64, Esc2<u64, u64, u64, [](u64 x, u64 n) { return x << (n & 63); }>);
        P8(LogicalShiftRightMasked64, Esc2<u64, u64, u64, [](u64 x, u64 n) { return x >> (n & 63); }>);
        P8(ArithmeticShiftRightMasked64, Esc2<u64, s64, u64, [](s64 x, u64 n) { return x >> (n & 63); }>);
        P8(RotateRightMasked64, Esc2<u64, u64, u64, [](u64 x, u64 n) { return std::rotr(x, int(n & 63)); }>);

        // Aritmética y lógica.
        P4(Add32, Esc3<u32, u32, u32, u8, [](u32 x, u32 y, u8 z) { return x + y + (z & 1); }>);
        P8(Add64, Esc3<u64, u64, u64, u8, [](u64 x, u64 y, u8 z) { return x + y + (z & 1); }>);
        P4(Sub32, Esc3<u32, u32, u32, u8, [](u32 x, u32 y, u8 z) { return x + ~y + (z & 1); }>);
        P8(Sub64, Esc3<u64, u64, u64, u8, [](u64 x, u64 y, u8 z) { return x + ~y + (z & 1); }>);
        P4(Mul32, Esc2<u32, u32, u32, [](u32 x, u32 y) { return x * y; }>);
        P8(Mul64, Esc2<u64, u64, u64, [](u64 x, u64 y) { return x * y; }>);
        P4(UnsignedDiv32, Esc2<u32, u32, u32, [](u32 x, u32 y) { return y ? x / y : 0; }>);
        P8(UnsignedDiv64, Esc2<u64, u64, u64, [](u64 x, u64 y) { return y ? x / y : 0; }>);
        P4(SignedDiv32, Esc2<u32, s32, s32, [](s32 x, s32 y) { return y == 0 ? 0 : y == -1 ? s32(0u - u32(x)) : x / y; }>);
        P8(SignedDiv64, Esc2<u64, s64, s64, [](s64 x, s64 y) { return y == 0 ? 0 : y == -1 ? s64(0ull - u64(x)) : x / y; }>);
        P4(And32, Esc2<u32, u32, u32, [](u32 x, u32 y) { return x & y; }>);
        P4(AndNot32, Esc2<u32, u32, u32, [](u32 x, u32 y) { return x & ~y; }>);
        P4(Or32, Esc2<u32, u32, u32, [](u32 x, u32 y) { return x | y; }>);
        P4(Eor32, Esc2<u32, u32, u32, [](u32 x, u32 y) { return x ^ y; }>);
        P4(Not32, Esc1<u32, u32, [](u32 x) { return ~x; }>);
        P8(And64, Esc2<u64, u64, u64, [](u64 x, u64 y) { return x & y; }>);
        P8(AndNot64, Esc2<u64, u64, u64, [](u64 x, u64 y) { return x & ~y; }>);
        P8(Or64, Esc2<u64, u64, u64, [](u64 x, u64 y) { return x | y; }>);
        P8(Eor64, Esc2<u64, u64, u64, [](u64 x, u64 y) { return x ^ y; }>);
        P8(Not64, Esc1<u64, u64, [](u64 x) { return ~x; }>);

        // Extensiones.
        P4(SignExtendByteToWord, Esc1<u32, s8, [](s8 x) { return s32(x); }>);
        P4(SignExtendHalfToWord, Esc1<u32, s16, [](s16 x) { return s32(x); }>);
        P8(SignExtendByteToLong, Esc1<u64, s8, [](s8 x) { return s64(x); }>);
        P8(SignExtendHalfToLong, Esc1<u64, s16, [](s16 x) { return s64(x); }>);
        P8(SignExtendWordToLong, Esc1<u64, s32, [](s32 x) { return s64(x); }>);
        P4(ZeroExtendByteToWord, Esc1<u32, u8, [](u8 x) { return x; }>);
        P4(ZeroExtendHalfToWord, Esc1<u32, u16, [](u16 x) { return x; }>);
        P8(ZeroExtendByteToLong, Esc1<u64, u8, [](u8 x) { return x; }>);
        P8(ZeroExtendHalfToLong, Esc1<u64, u16, [](u16 x) { return x; }>);
        P8(ZeroExtendWordToLong, Esc1<u64, u32, [](u32 x) { return x; }>);
        PV(ZeroExtendLongToQuad, Esc1<Vec<u64>, u64, [](u64 x) { return Vec<u64>{x, 0}; }>);
        P4(ByteReverseWord, Esc1<u32, u32, [](u32 x) { return __builtin_bswap32(x); }>);
        P4(ByteReverseHalf, Esc1<u32, u16, [](u16 x) { return __builtin_bswap16(x); }>);
        P8(ByteReverseDual, Esc1<u64, u64, [](u64 x) { return __builtin_bswap64(x); }>);
        P4(CountLeadingZeros32, Esc1<u32, u32, [](u32 x) { return std::countl_zero(x); }>);
        P8(CountLeadingZeros64, Esc1<u64, u64, [](u64 x) { return std::countl_zero(x); }>);
        P4(ExtractRegister32, Esc3<u32, u32, u32, u8, [](u32 x, u32 y, u8 n) { return u32(((u64(y) << 32) | x) >> (n & 31)); }>);
        P8(ExtractRegister64, Esc3<u64, u64, u64, u8, [](u64 x, u64 y, u8 n) { return (n & 63) ? (x >> (n & 63)) | (y << (64 - (n & 63))) : x; }>);
        P4(ReplicateBit32, Esc2<u32, u32, u8, [](u32 x, u8 n) { return 0u - ((x >> (n & 31)) & 1); }>);
        P8(ReplicateBit64, Esc2<u64, u64, u8, [](u64 x, u8 n) { return u64(0) - ((x >> (n & 63)) & 1); }>);
        P4(MaxSigned32, Esc2<u32, s32, s32, [](s32 x, s32 y) { return std::max(x, y); }>);
        P4(MaxUnsigned32, Esc2<u32, u32, u32, [](u32 x, u32 y) { return std::max(x, y); }>);
        P4(MinSigned32, Esc2<u32, s32, s32, [](s32 x, s32 y) { return std::min(x, y); }>);
        P4(MinUnsigned32, Esc2<u32, u32, u32, [](u32 x, u32 y) { return std::min(x, y); }>);
        P8(MaxSigned64, Esc2<u64, s64, s64, [](s64 x, s64 y) { return std::max(x, y); }>);
        P8(MaxUnsigned64, Esc2<u64, u64, u64, [](u64 x, u64 y) { return std::max(x, y); }>);
        P8(MinSigned64, Esc2<u64, s64, s64, [](s64 x, s64 y) { return std::min(x, y); }>);
        P8(MinUnsigned64, Esc2<u64, u64, u64, [](u64 x, u64 y) { return std::min(x, y); }>);

        // Saturaciones escalares.
        P4(SignedSaturatedAddWithFlag32, Esc2<u32, s32, s32, [](s32 x, s32 y) { return Satura<s32>(s64(x) + y); }>);
        P4(SignedSaturatedSubWithFlag32, Esc2<u32, s32, s32, [](s32 x, s32 y) { return Satura<s32>(s64(x) - y); }>);
        P4(SignedSaturatedAdd32, Esc2<u32, s32, s32, [](s32 x, s32 y) { return Satura<s32>(s64(x) + y); }>);
        P4(SignedSaturatedSub32, Esc2<u32, s32, s32, [](s32 x, s32 y) { return Satura<s32>(s64(x) - y); }>);
        P4(SignedSaturatedAdd16, Esc2<u32, s16, s16, [](s16 x, s16 y) { return u16(Satura<s16>(s64(x) + y)); }>);
        P4(SignedSaturatedSub16, Esc2<u32, s16, s16, [](s16 x, s16 y) { return u16(Satura<s16>(s64(x) - y)); }>);
        P4(SignedSaturatedAdd8, Esc2<u32, s8, s8, [](s8 x, s8 y) { return u8(Satura<s8>(s64(x) + y)); }>);
        P4(SignedSaturatedSub8, Esc2<u32, s8, s8, [](s8 x, s8 y) { return u8(Satura<s8>(s64(x) - y)); }>);
        P8(SignedSaturatedAdd64, Esc2<u64, s64, s64, [](s64 x, s64 y) { return SaturaSuma64<s64>(x, y); }>);
        P8(SignedSaturatedSub64, Esc2<u64, s64, s64, [](s64 x, s64 y) { return SaturaResta64<s64>(x, y); }>);
        P4(UnsignedSaturatedAdd32, Esc2<u32, u32, u32, [](u32 x, u32 y) { return Satura<u32>(s64(x) + s64(y)); }>);
        P4(UnsignedSaturatedSub32, Esc2<u32, u32, u32, [](u32 x, u32 y) { return Satura<u32>(s64(x) - s64(y)); }>);
        P4(UnsignedSaturatedAdd16, Esc2<u32, u16, u16, [](u16 x, u16 y) { return Satura<u16>(s64(x) + y); }>);
        P4(UnsignedSaturatedSub16, Esc2<u32, u16, u16, [](u16 x, u16 y) { return Satura<u16>(s64(x) - y); }>);
        P4(UnsignedSaturatedAdd8, Esc2<u32, u8, u8, [](u8 x, u8 y) { return Satura<u8>(s64(x) + y); }>);
        P4(UnsignedSaturatedSub8, Esc2<u32, u8, u8, [](u8 x, u8 y) { return Satura<u8>(s64(x) - y); }>);
        P8(UnsignedSaturatedAdd64, Esc2<u64, u64, u64, [](u64 x, u64 y) { return SaturaSuma64<u64>(x, y); }>);
        P8(UnsignedSaturatedSub64, Esc2<u64, u64, u64, [](u64 x, u64 y) { return SaturaResta64<u64>(x, y); }>);
        P4(SignedSaturatedDoublingMultiplyReturnHigh16, Esc2<u32, s16, s16, [](s16 x, s16 y) { return u16(DobleAlta<s16, s16, false>(x, y)); }>);
        P4(SignedSaturatedDoublingMultiplyReturnHigh32, Esc2<u32, s32, s32, [](s32 x, s32 y) { return DobleAlta<s32, s32, false>(x, y); }>);
        P4(SignedSaturation, Esc2<u32, s32, u8, [](s32 x, u8 n) { return std::clamp<s64>(x, -(s64(1) << (n - 1)), (s64(1) << (n - 1)) - 1); }>);
        P4(UnsignedSaturation, Esc2<u32, s32, u8, [](s32 x, u8 n) { return std::clamp<s64>(x, 0, (s64(1) << n) - 1); }>);

        // Empaquetadas.
        P4(PackedAddU8, Emp8<u8, false, 0, false>);
        P4(PackedAddS8, Emp8<s8, false, 0, false>);
        P4(PackedSubU8, Emp8<u8, true, 0, false>);
        P4(PackedSubS8, Emp8<s8, true, 0, false>);
        P4(PackedHalvingAddU8, Emp8<u8, false, 1, false>);
        P4(PackedHalvingAddS8, Emp8<s8, false, 1, false>);
        P4(PackedHalvingSubU8, Emp8<u8, true, 1, false>);
        P4(PackedHalvingSubS8, Emp8<s8, true, 1, false>);
        P4(PackedSaturatedAddU8, Emp8<u8, false, 2, false>);
        P4(PackedSaturatedAddS8, Emp8<s8, false, 2, false>);
        P4(PackedSaturatedSubU8, Emp8<u8, true, 2, false>);
        P4(PackedSaturatedSubS8, Emp8<s8, true, 2, false>);
        P4(PackedAddU16, Emp16<u16, 0, 0, false>);
        P4(PackedAddS16, Emp16<s16, 0, 0, false>);
        P4(PackedSubU16, Emp16<u16, 1, 0, false>);
        P4(PackedSubS16, Emp16<s16, 1, 0, false>);
        P4(PackedAddSubU16, Emp16<u16, 2, 0, false>);
        P4(PackedAddSubS16, Emp16<s16, 2, 0, false>);
        P4(PackedSubAddU16, Emp16<u16, 3, 0, false>);
        P4(PackedSubAddS16, Emp16<s16, 3, 0, false>);
        P4(PackedHalvingAddU16, Emp16<u16, 0, 1, false>);
        P4(PackedHalvingAddS16, Emp16<s16, 0, 1, false>);
        P4(PackedHalvingSubU16, Emp16<u16, 1, 1, false>);
        P4(PackedHalvingSubS16, Emp16<s16, 1, 1, false>);
        P4(PackedHalvingAddSubU16, Emp16<u16, 2, 1, false>);
        P4(PackedHalvingAddSubS16, Emp16<s16, 2, 1, false>);
        P4(PackedHalvingSubAddU16, Emp16<u16, 3, 1, false>);
        P4(PackedHalvingSubAddS16, Emp16<s16, 3, 1, false>);
        P4(PackedSaturatedAddU16, Emp16<u16, 0, 2, false>);
        P4(PackedSaturatedAddS16, Emp16<s16, 0, 2, false>);
        P4(PackedSaturatedSubU16, Emp16<u16, 1, 2, false>);
        P4(PackedSaturatedSubS16, Emp16<s16, 1, 2, false>);

        // Las mismas, para GE: van detrás, en kOpDerivada + operación.
#define PGE(op, ...) f[IR::OpcodeCount + static_cast<std::size_t>(IR::Opcode::op)] = {&__VA_ARGS__, 4}
        PGE(PackedAddU8, Emp8<u8, false, 0, true>);
        PGE(PackedAddS8, Emp8<s8, false, 0, true>);
        PGE(PackedSubU8, Emp8<u8, true, 0, true>);
        PGE(PackedSubS8, Emp8<s8, true, 0, true>);
        PGE(PackedAddU16, Emp16<u16, 0, 0, true>);
        PGE(PackedAddS16, Emp16<s16, 0, 0, true>);
        PGE(PackedSubU16, Emp16<u16, 1, 0, true>);
        PGE(PackedSubS16, Emp16<s16, 1, 0, true>);
        PGE(PackedAddSubU16, Emp16<u16, 2, 0, true>);
        PGE(PackedAddSubS16, Emp16<s16, 2, 0, true>);
        PGE(PackedSubAddU16, Emp16<u16, 3, 0, true>);
        PGE(PackedSubAddS16, Emp16<s16, 3, 0, true>);
#undef PGE
        P4(PackedAbsDiffSumU8, Esc2<u32, B4, B4, [](B4 x, B4 y) { u32 r = 0; for (int i = 0; i < 4; i++) r += x[i] > y[i] ? x[i] - y[i] : y[i] - x[i]; return r; }>);
        P4(PackedSelect, Esc3<u32, u32, u32, u32, [](u32 ge, u32 x, u32 y) { return (y & ge) | (x & ~ge); }>);

        // CRC, AES y SHA.
        P4(CRC32Castagnoli8, Crc<true, 1>);
        P4(CRC32Castagnoli16, Crc<true, 2>);
        P4(CRC32Castagnoli32, Crc<true, 4>);
        P4(CRC32Castagnoli64, Crc<true, 8>);
        P4(CRC32ISO8, Crc<false, 1>);
        P4(CRC32ISO16, Crc<false, 2>);
        P4(CRC32ISO32, Crc<false, 4>);
        P4(CRC32ISO64, Crc<false, 8>);
        PV(AESDecryptSingleRound, Aes<Common::Crypto::AES::DecryptSingleRound>);
        PV(AESEncryptSingleRound, Aes<Common::Crypto::AES::EncryptSingleRound>);
        PV(AESInverseMixColumns, Aes<Common::Crypto::AES::InverseMixColumns>);
        PV(AESMixColumns, Aes<Common::Crypto::AES::MixColumns>);
        PV(SHA256Hash, Sha256Vuelta);
        PV(SHA256MessageSchedule0, Sha256Plan0);
        PV(SHA256MessageSchedule1, Sha256Plan1);

        // Elementos.
        P4(VectorGetElement8, SacaElemento<u32, u8>);
        P4(VectorGetElement16, SacaElemento<u32, u16>);
        P4(VectorGetElement32, SacaElemento<u32, u32>);
        P8(VectorGetElement64, SacaElemento<u64, u64>);
        PV(VectorSetElement8, PonElemento<u8>);
        PV(VectorSetElement16, PonElemento<u16>);
        PV(VectorSetElement32, PonElemento<u32>);
        PV(VectorSetElement64, PonElemento<u64>);
        PV(VectorBroadcastLower8, Repite<u8, true>);
        PV(VectorBroadcastLower16, Repite<u16, true>);
        PV(VectorBroadcastLower32, Repite<u32, true>);
        PV(VectorBroadcast8, Repite<u8, false>);
        PV(VectorBroadcast16, Repite<u16, false>);
        PV(VectorBroadcast32, Repite<u32, false>);
        PV(VectorBroadcast64, Repite<u64, false>);
        PV(VectorBroadcastElementLower8, RepiteElemento<u8, true>);
        PV(VectorBroadcastElementLower16, RepiteElemento<u16, true>);
        PV(VectorBroadcastElementLower32, RepiteElemento<u32, true>);
        PV(VectorBroadcastElement8, RepiteElemento<u8, false>);
        PV(VectorBroadcastElement16, RepiteElemento<u16, false>);
        PV(VectorBroadcastElement32, RepiteElemento<u32, false>);
        PV(VectorBroadcastElement64, RepiteElemento<u64, false>);

        // Aritmética por elementos.
#define PV_4(op, T8, T16, T32, T64, PLANTILLA, ...) \
    PV(op##8, PLANTILLA<T8, __VA_ARGS__>);          \
    PV(op##16, PLANTILLA<T16, __VA_ARGS__>);        \
    PV(op##32, PLANTILLA<T32, __VA_ARGS__>);        \
    PV(op##64, PLANTILLA<T64, __VA_ARGS__>);
#define PV_2A4(op, PRE, ...)                       \
    PV(op##8, V2<PRE##8, PRE##8, PRE##8, __VA_ARGS__>);     \
    PV(op##16, V2<PRE##16, PRE##16, PRE##16, __VA_ARGS__>); \
    PV(op##32, V2<PRE##32, PRE##32, PRE##32, __VA_ARGS__>); \
    PV(op##64, V2<PRE##64, PRE##64, PRE##64, __VA_ARGS__>);
#define PV_2A3(op, PRE, ...)                       \
    PV(op##8, V2<PRE##8, PRE##8, PRE##8, __VA_ARGS__>);     \
    PV(op##16, V2<PRE##16, PRE##16, PRE##16, __VA_ARGS__>); \
    PV(op##32, V2<PRE##32, PRE##32, PRE##32, __VA_ARGS__>);
#define PV_1A4(op, PRE, ...)               \
    PV(op##8, V1<PRE##8, PRE##8, __VA_ARGS__>);    \
    PV(op##16, V1<PRE##16, PRE##16, __VA_ARGS__>); \
    PV(op##32, V1<PRE##32, PRE##32, __VA_ARGS__>); \
    PV(op##64, V1<PRE##64, PRE##64, __VA_ARGS__>);
#define PV_IMM4(op, PRE, ...)            \
    PV(op##8, VImm<PRE##8, __VA_ARGS__>);   \
    PV(op##16, VImm<PRE##16, __VA_ARGS__>); \
    PV(op##32, VImm<PRE##32, __VA_ARGS__>); \
    PV(op##64, VImm<PRE##64, __VA_ARGS__>);

        PV_1A4(VectorAbs, s, [](auto x) { using U = std::make_unsigned_t<decltype(x)>; return x < 0 ? static_cast<U>(U(0) - U(x)) : static_cast<U>(x); });
        PV_2A4(VectorAdd, u, [](auto x, auto y) { return x + y; });
        PV_2A4(VectorSub, u, [](auto x, auto y) { return x - y; });
        PV(VectorAnd, V2<u64, u64, u64, [](u64 x, u64 y) { return x & y; }>);
        PV(VectorAndNot, V2<u64, u64, u64, [](u64 x, u64 y) { return x & ~y; }>);
        PV(VectorOr, V2<u64, u64, u64, [](u64 x, u64 y) { return x | y; }>);
        PV(VectorEor, V2<u64, u64, u64, [](u64 x, u64 y) { return x ^ y; }>);
        PV(VectorNot, V1<u64, u64, [](u64 x) { return ~x; }>);
        PV_2A4(VectorEqual, u, [](auto x, auto y) { return x == y ? -1 : 0; });
        PV_2A4(VectorGreaterS, s, [](auto x, auto y) { return x > y ? -1 : 0; });
        PV_2A4(VectorMaxS, s, [](auto x, auto y) { return std::max(x, y); });
        PV_2A4(VectorMaxU, u, [](auto x, auto y) { return std::max(x, y); });
        PV_2A4(VectorMinS, s, [](auto x, auto y) { return std::min(x, y); });
        PV_2A4(VectorMinU, u, [](auto x, auto y) { return std::min(x, y); });
        PV(VectorMultiply8, V2<u8, u8, u8, [](u8 x, u8 y) { return x * y; }>);
        PV(VectorMultiply16, V2<u16, u16, u16, [](u16 x, u16 y) { return u32(x) * u32(y); }>);
        PV(VectorMultiply32, V2<u32, u32, u32, [](u32 x, u32 y) { return x * y; }>);
        PV(VectorMultiply64, V2<u64, u64, u64, [](u64 x, u64 y) { return x * y; }>);
        PV_IMM4(VectorArithmeticShiftRight, s, [](auto x, int n) { return x >> std::min<int>(n, kBits<decltype(x)> - 1); });
        PV_IMM4(VectorLogicalShiftLeft, u, [](auto x, int n) { return n >= kBits<decltype(x)> ? decltype(x)(0) : static_cast<decltype(x)>(x << n); });
        PV_IMM4(VectorLogicalShiftRight, u, [](auto x, int n) { return n >= kBits<decltype(x)> ? decltype(x)(0) : static_cast<decltype(x)>(x >> n); });
        PV(VectorArithmeticVShift8, VDesp<s8, DesplazaV<s8>>);
        PV(VectorArithmeticVShift16, VDesp<s16, DesplazaV<s16>>);
        PV(VectorArithmeticVShift32, VDesp<s32, DesplazaV<s32>>);
        PV(VectorArithmeticVShift64, VDesp<s64, DesplazaV<s64>>);
        PV(VectorLogicalVShift8, VDesp<u8, DesplazaV<u8>>);
        PV(VectorLogicalVShift16, VDesp<u16, DesplazaV<u16>>);
        PV(VectorLogicalVShift32, VDesp<u32, DesplazaV<u32>>);
        PV(VectorLogicalVShift64, VDesp<u64, DesplazaV<u64>>);
        PV(VectorRoundingShiftLeftS8, VDesp<s8, RedondeaIzq<s8>>);
        PV(VectorRoundingShiftLeftS16, VDesp<s16, RedondeaIzq<s16>>);
        PV(VectorRoundingShiftLeftS32, VDesp<s32, RedondeaIzq<s32>>);
        PV(VectorRoundingShiftLeftS64, VDesp<s64, RedondeaIzq<s64>>);
        PV(VectorRoundingShiftLeftU8, VDesp<u8, RedondeaIzq<u8>>);
        PV(VectorRoundingShiftLeftU16, VDesp<u16, RedondeaIzq<u16>>);
        PV(VectorRoundingShiftLeftU32, VDesp<u32, RedondeaIzq<u32>>);
        PV(VectorRoundingShiftLeftU64, VDesp<u64, RedondeaIzq<u64>>);
        PV(VectorSignedSaturatedShiftLeft8, VDesp<s8, SaturaIzq<s8>>);
        PV(VectorSignedSaturatedShiftLeft16, VDesp<s16, SaturaIzq<s16>>);
        PV(VectorSignedSaturatedShiftLeft32, VDesp<s32, SaturaIzq<s32>>);
        PV(VectorSignedSaturatedShiftLeft64, VDesp<s64, SaturaIzq<s64>>);
        PV(VectorUnsignedSaturatedShiftLeft8, VDesp<u8, SaturaIzq<u8>>);
        PV(VectorUnsignedSaturatedShiftLeft16, VDesp<u16, SaturaIzq<u16>>);
        PV(VectorUnsignedSaturatedShiftLeft32, VDesp<u32, SaturaIzq<u32>>);
        PV(VectorUnsignedSaturatedShiftLeft64, VDesp<u64, SaturaIzq<u64>>);
        PV(VectorSignedSaturatedShiftLeftUnsigned8, VImm<s8, SaturaIzqSinSigno<s8>>);
        PV(VectorSignedSaturatedShiftLeftUnsigned16, VImm<s16, SaturaIzqSinSigno<s16>>);
        PV(VectorSignedSaturatedShiftLeftUnsigned32, VImm<s32, SaturaIzqSinSigno<s32>>);
        PV(VectorSignedSaturatedShiftLeftUnsigned64, VImm<s64, SaturaIzqSinSigno<s64>>);
        PV(VectorCountLeadingZeros8, V1<u8, u8, [](u8 x) { return std::countl_zero(x); }>);
        PV(VectorCountLeadingZeros16, V1<u16, u16, [](u16 x) { return std::countl_zero(x); }>);
        PV(VectorCountLeadingZeros32, V1<u32, u32, [](u32 x) { return std::countl_zero(x); }>);
        PV(VectorPopulationCount, V1<u8, u8, [](u8 x) { return std::popcount(x); }>);
        PV(VectorReverseBits, V1<u8, u8, Invierte<u8>>);
        PV_2A3(VectorHalvingAddS, s, [](auto x, auto y) { return (s64(x) + s64(y)) >> 1; });
        PV_2A3(VectorHalvingAddU, u, [](auto x, auto y) { return (u64(x) + u64(y)) >> 1; });
        PV_2A3(VectorHalvingSubS, s, [](auto x, auto y) { return (s64(x) - s64(y)) >> 1; });
        PV_2A3(VectorHalvingSubU, u, [](auto x, auto y) { return (s64(x) - s64(y)) >> 1; });
        PV_2A3(VectorRoundingHalvingAddS, s, [](auto x, auto y) { return (s64(x) + s64(y) + 1) >> 1; });
        PV_2A3(VectorRoundingHalvingAddU, u, [](auto x, auto y) { return (u64(x) + u64(y) + 1) >> 1; });
        PV_2A3(VectorSignedAbsoluteDifference, s, [](auto x, auto y) { return x > y ? s64(x) - s64(y) : s64(y) - s64(x); });
        PV_2A3(VectorUnsignedAbsoluteDifference, u, [](auto x, auto y) { return x > y ? x - y : y - x; });

        // Saturaciones por elementos.
        PV_2A3(VectorSignedSaturatedAdd, s, [](auto x, auto y) { return Satura<decltype(x)>(s64(x) + s64(y)); });
        PV_2A3(VectorSignedSaturatedSub, s, [](auto x, auto y) { return Satura<decltype(x)>(s64(x) - s64(y)); });
        PV_2A3(VectorUnsignedSaturatedAdd, u, [](auto x, auto y) { return Satura<decltype(x)>(s64(x) + s64(y)); });
        PV_2A3(VectorUnsignedSaturatedSub, u, [](auto x, auto y) { return Satura<decltype(x)>(s64(x) - s64(y)); });
        PV(VectorSignedSaturatedAdd64, V2<s64, s64, s64, SaturaSuma64<s64>>);
        PV(VectorSignedSaturatedSub64, V2<s64, s64, s64, SaturaResta64<s64>>);
        PV(VectorUnsignedSaturatedAdd64, V2<u64, u64, u64, SaturaSuma64<u64>>);
        PV(VectorUnsignedSaturatedSub64, V2<u64, u64, u64, SaturaResta64<u64>>);
        PV_1A4(VectorSignedSaturatedAbs, s, [](auto x) { using T = decltype(x); return x == std::numeric_limits<T>::min() ? std::numeric_limits<T>::max() : static_cast<T>(x < 0 ? -x : x); });
        PV_1A4(VectorSignedSaturatedNeg, s, [](auto x) { using T = decltype(x); return x == std::numeric_limits<T>::min() ? std::numeric_limits<T>::max() : static_cast<T>(-x); });
        PV(VectorSignedSaturatedAccumulateUnsigned8, V2<s8, s8, u8, [](s8 x, u8 y) { return Satura<s8>(s64(x) + y); }>);
        PV(VectorSignedSaturatedAccumulateUnsigned16, V2<s16, s16, u16, [](s16 x, u16 y) { return Satura<s16>(s64(x) + y); }>);
        PV(VectorSignedSaturatedAccumulateUnsigned32, V2<s32, s32, u32, [](s32 x, u32 y) { return Satura<s32>(s64(x) + y); }>);
        PV(VectorUnsignedSaturatedAccumulateSigned8, V2<u8, u8, s8, [](u8 x, s8 y) { return Satura<u8>(s64(x) + y); }>);
        PV(VectorUnsignedSaturatedAccumulateSigned16, V2<u16, u16, s16, [](u16 x, s16 y) { return Satura<u16>(s64(x) + y); }>);
        PV(VectorUnsignedSaturatedAccumulateSigned32, V2<u32, u32, s32, [](u32 x, s32 y) { return Satura<u32>(s64(x) + y); }>);
        PV(VectorSignedSaturatedDoublingMultiplyHigh16, V2<s16, s16, s16, DobleAlta<s16, s16, false>>);
        PV(VectorSignedSaturatedDoublingMultiplyHigh32, V2<s32, s32, s32, DobleAlta<s32, s32, false>>);
        PV(VectorSignedSaturatedDoublingMultiplyHighRounding16, V2<s16, s16, s16, DobleAlta<s16, s16, true>>);
        PV(VectorSignedSaturatedDoublingMultiplyHighRounding32, V2<s32, s32, s32, DobleAlta<s32, s32, true>>);
        PV(VectorSignedSaturatedDoublingMultiplyLong16, Ancho2<s32, s16, DobleLarga<s32, s16>>);
        PV(VectorSignedSaturatedDoublingMultiplyLong32, Ancho2<s64, s32, DobleLarga<s64, s32>>);

        // Ensanchar y estrechar.
        PV(VectorMultiplySignedWiden8, Ancho2<s16, s8, [](s8 x, s8 y) { return s32(x) * y; }>);
        PV(VectorMultiplySignedWiden16, Ancho2<s32, s16, [](s16 x, s16 y) { return s32(x) * y; }>);
        PV(VectorMultiplySignedWiden32, Ancho2<s64, s32, [](s32 x, s32 y) { return s64(x) * y; }>);
        PV(VectorMultiplyUnsignedWiden8, Ancho2<u16, u8, [](u8 x, u8 y) { return u32(x) * y; }>);
        PV(VectorMultiplyUnsignedWiden16, Ancho2<u32, u16, [](u16 x, u16 y) { return u32(x) * y; }>);
        PV(VectorMultiplyUnsignedWiden32, Ancho2<u64, u32, [](u32 x, u32 y) { return u64(x) * y; }>);
        PV(VectorNarrow16, Estrecho<u8, u16, [](u16 x) { return x; }>);
        PV(VectorNarrow32, Estrecho<u16, u32, [](u32 x) { return x; }>);
        PV(VectorNarrow64, Estrecho<u32, u64, [](u64 x) { return x; }>);
        PV(VectorSignedSaturatedNarrowToSigned16, Estrecho<s8, s16, [](s16 x) { return Satura<s8>(x); }>);
        PV(VectorSignedSaturatedNarrowToSigned32, Estrecho<s16, s32, [](s32 x) { return Satura<s16>(x); }>);
        PV(VectorSignedSaturatedNarrowToSigned64, Estrecho<s32, s64, [](s64 x) { return Satura<s32>(x); }>);
        PV(VectorSignedSaturatedNarrowToUnsigned16, Estrecho<u8, s16, [](s16 x) { return Satura<u8>(x); }>);
        PV(VectorSignedSaturatedNarrowToUnsigned32, Estrecho<u16, s32, [](s32 x) { return Satura<u16>(x); }>);
        PV(VectorSignedSaturatedNarrowToUnsigned64, Estrecho<u32, s64, [](s64 x) { return Satura<u32>(x); }>);
        PV(VectorUnsignedSaturatedNarrow16, Estrecho<u8, u16, [](u16 x) { return std::min<u16>(x, 0xFF); }>);
        PV(VectorUnsignedSaturatedNarrow32, Estrecho<u16, u32, [](u32 x) { return std::min<u32>(x, 0xFFFF); }>);
        PV(VectorUnsignedSaturatedNarrow64, Estrecho<u32, u64, [](u64 x) { return std::min<u64>(x, 0xFFFFFFFF); }>);
        PV(VectorSignExtend8, Ancho1<s16, s8, [](s8 x) { return x; }>);
        PV(VectorSignExtend16, Ancho1<s32, s16, [](s16 x) { return x; }>);
        PV(VectorSignExtend32, Ancho1<s64, s32, [](s32 x) { return x; }>);
        PV(VectorZeroExtend8, Ancho1<u16, u8, [](u8 x) { return x; }>);
        PV(VectorZeroExtend16, Ancho1<u32, u16, [](u16 x) { return x; }>);
        PV(VectorZeroExtend32, Ancho1<u64, u32, [](u32 x) { return x; }>);
        PV(VectorZeroExtend64, Esc1<Vec<u64>, u64, [](u64 x) { return Vec<u64>{x, 0}; }>);
        PV(VectorZeroUpper, Esc1<Vec<u64>, u64, [](u64 x) { return Vec<u64>{x, 0}; }>);
        PV(ZeroVector, Repite<u64, false>);

        // Pares.
        PV(VectorPairedAdd8, Pares<u8, [](u8 x, u8 y) { return x + y; }>);
        PV(VectorPairedAdd16, Pares<u16, [](u16 x, u16 y) { return x + y; }>);
        PV(VectorPairedAdd32, Pares<u32, [](u32 x, u32 y) { return x + y; }>);
        PV(VectorPairedAdd64, Pares<u64, [](u64 x, u64 y) { return x + y; }>);
        PV(VectorPairedAddLower8, ParesBajos<u8, [](u8 x, u8 y) { return x + y; }>);
        PV(VectorPairedAddLower16, ParesBajos<u16, [](u16 x, u16 y) { return x + y; }>);
        PV(VectorPairedAddLower32, ParesBajos<u32, [](u32 x, u32 y) { return x + y; }>);
        PV(VectorPairedAddSignedWiden8, ParesAncho<s16, s8>);
        PV(VectorPairedAddSignedWiden16, ParesAncho<s32, s16>);
        PV(VectorPairedAddSignedWiden32, ParesAncho<s64, s32>);
        PV(VectorPairedAddUnsignedWiden8, ParesAncho<u16, u8>);
        PV(VectorPairedAddUnsignedWiden16, ParesAncho<u32, u16>);
        PV(VectorPairedAddUnsignedWiden32, ParesAncho<u64, u32>);
#define PV_PARES(op, PLANTILLA, PRE, ...) \
    PV(op##8, PLANTILLA<PRE##8, __VA_ARGS__>);   \
    PV(op##16, PLANTILLA<PRE##16, __VA_ARGS__>); \
    PV(op##32, PLANTILLA<PRE##32, __VA_ARGS__>);
        PV_PARES(VectorPairedMaxS, Pares, s, [](auto x, auto y) { return std::max(x, y); });
        PV_PARES(VectorPairedMaxU, Pares, u, [](auto x, auto y) { return std::max(x, y); });
        PV_PARES(VectorPairedMinS, Pares, s, [](auto x, auto y) { return std::min(x, y); });
        PV_PARES(VectorPairedMinU, Pares, u, [](auto x, auto y) { return std::min(x, y); });
        PV_PARES(VectorPairedMaxLowerS, ParesBajos, s, [](auto x, auto y) { return std::max(x, y); });
        PV_PARES(VectorPairedMaxLowerU, ParesBajos, u, [](auto x, auto y) { return std::max(x, y); });
        PV_PARES(VectorPairedMinLowerS, ParesBajos, s, [](auto x, auto y) { return std::min(x, y); });
        PV_PARES(VectorPairedMinLowerU, ParesBajos, u, [](auto x, auto y) { return std::min(x, y); });
        PV(VectorReduceAdd8, SumaTodo<u8>);
        PV(VectorReduceAdd16, SumaTodo<u16>);
        PV(VectorReduceAdd32, SumaTodo<u32>);
        PV(VectorReduceAdd64, SumaTodo<u64>);

        // Barajas.
#define PV_BAR3(op, ...)           \
    PV(op##8, Baraja<u8, __VA_ARGS__>);   \
    PV(op##16, Baraja<u16, __VA_ARGS__>); \
    PV(op##32, Baraja<u32, __VA_ARGS__>);
#define PV_BAR4(op, ...)   \
    PV_BAR3(op, __VA_ARGS__); \
    PV(op##64, Baraja<u64, __VA_ARGS__>);
        PV_BAR4(VectorDeinterleaveEven, [](int i, int) { return 2 * i; });
        PV_BAR4(VectorDeinterleaveOdd, [](int i, int) { return 2 * i + 1; });
        PV_BAR3(VectorDeinterleaveEvenLower, [](int i, int n) { return i < n / 4 ? 2 * i : i < n / 2 ? n + 2 * (i - n / 4) : -1; });
        PV_BAR3(VectorDeinterleaveOddLower, [](int i, int n) { return i < n / 4 ? 2 * i + 1 : i < n / 2 ? n + 2 * (i - n / 4) + 1 : -1; });
        PV_BAR4(VectorInterleaveLower, [](int i, int n) { return i / 2 + (i & 1) * n; });
        PV_BAR4(VectorInterleaveUpper, [](int i, int n) { return n / 2 + i / 2 + (i & 1) * n; });
        PV(VectorReverseElementsInHalfGroups8, Baraja<u8, [](int i, int) { return i ^ 1; }>);
        PV(VectorReverseElementsInWordGroups8, Baraja<u8, [](int i, int) { return i ^ 3; }>);
        PV(VectorReverseElementsInWordGroups16, Baraja<u16, [](int i, int) { return i ^ 1; }>);
        PV(VectorReverseElementsInLongGroups8, Baraja<u8, [](int i, int) { return i ^ 7; }>);
        PV(VectorReverseElementsInLongGroups16, Baraja<u16, [](int i, int) { return i ^ 3; }>);
        PV(VectorReverseElementsInLongGroups32, Baraja<u32, [](int i, int) { return i ^ 1; }>);
        PV(VectorTranspose8, Transpone<u8>);
        PV(VectorTranspose16, Transpone<u16>);
        PV(VectorTranspose32, Transpone<u32>);
        PV(VectorTranspose64, Transpone<u64>);
        PV(VectorExtract, Extrae<false>);
        PV(VectorExtractLower, Extrae<true>);
        PV(VectorRotateWholeVectorRight, GiraVector);
        PV(VectorPolynomialMultiply8, V2<u8, u8, u8, Polinomio8>);
        PV(VectorPolynomialMultiplyLong8, Ancho2<u16, u8, Polinomio8>);
        PV(VectorPolynomialMultiplyLong64, Polinomio64);
        PV(VectorUnsignedRecipEstimate, V1<u32, u32, EstimaInversa>);
        PV(VectorUnsignedRecipSqrtEstimate, V1<u32, u32, EstimaRaiz>);

        // Coma flotante escalar.
        P4(FPAbs16, Esc1<u32, u16, [](u16 x) { return x & 0x7FFF; }>);
        P4(FPAbs32, Esc1<u32, u32, [](u32 x) { return x & 0x7FFFFFFF; }>);
        P8(FPAbs64, Esc1<u64, u64, [](u64 x) { return x & ~(u64(1) << 63); }>);
        P4(FPNeg16, Esc1<u32, u16, [](u16 x) { return x ^ 0x8000; }>);
        P4(FPNeg32, Esc1<u32, u32, [](u32 x) { return x ^ 0x80000000; }>);
        P8(FPNeg64, Esc1<u64, u64, [](u64 x) { return x ^ (u64(1) << 63); }>);
#define P_FES(op, ...)                      \
    P4(op##32, FEsc2<float, __VA_ARGS__>);  \
    P8(op##64, FEsc2<double, __VA_ARGS__>);
#define PV_FVEC(op, ...)                    \
    PV(op##32, FVec2<float, __VA_ARGS__>);  \
    PV(op##64, FVec2<double, __VA_ARGS__>);
        P_FES(FPAdd, [](auto x, auto y) { return x + y; });
        P_FES(FPSub, [](auto x, auto y) { return x - y; });
        P_FES(FPMul, [](auto x, auto y) { return x * y; });
        P_FES(FPDiv, [](auto x, auto y) { return x / y; });
        P_FES(FPMax, [](auto x, auto y) { return Maximo(x, y); });
        P_FES(FPMin, [](auto x, auto y) { return Minimo(x, y); });
        P4(FPMaxNumeric32, FEsc2<float, Numerico<float, u32, true>>);
        P8(FPMaxNumeric64, FEsc2<double, Numerico<double, u64, true>>);
        P4(FPMinNumeric32, FEsc2<float, Numerico<float, u32, false>>);
        P8(FPMinNumeric64, FEsc2<double, Numerico<double, u64, false>>);
        P4(FPSqrt32, Esc1<float, float, [](float x) { return NanFijo(std::sqrt(x)); }>);
        P8(FPSqrt64, Esc1<double, double, [](double x) { return NanFijo(std::sqrt(x)); }>);
        P4(FPCompare32, Compara<float>);
        P4(FPCompare64, Compara<double>);
        P4(FPMulAdd16, FMulSuma<u16, u32>);
        P4(FPMulAdd32, FMulSumaExacta<float, false>);
        P8(FPMulAdd64, FMulSumaExacta<double, false>);
        P4(FPMulSub16, FMulResta<u16, u32>);
        P4(FPMulSub32, FMulSumaExacta<float, true>);
        P8(FPMulSub64, FMulSumaExacta<double, true>);
        P4(FPRecipEstimate32, FEstima1<u32, u32, FP::FPRecipEstimate<u32>>);
        P8(FPRecipEstimate64, FEstima1<u64, u64, FP::FPRecipEstimate<u64>>);
        P4(FPRSqrtEstimate32, FEstima1<u32, u32, FP::FPRSqrtEstimate<u32>>);
        P8(FPRSqrtEstimate64, FEstima1<u64, u64, FP::FPRSqrtEstimate<u64>>);
        P4(FPRecipStepFused32, FPaso2<u32, u32, FP::FPRecipStepFused<u32>>);
        P8(FPRecipStepFused64, FPaso2<u64, u64, FP::FPRecipStepFused<u64>>);
        P4(FPRSqrtStepFused32, FPaso2<u32, u32, FP::FPRSqrtStepFused<u32>>);
        P8(FPRSqrtStepFused64, FPaso2<u64, u64, FP::FPRSqrtStepFused<u64>>);
        P4(FPRoundInt16, FRedondea<u16, u32>);
        P4(FPRoundInt32, FRedondea<u32, u32>);
        P8(FPRoundInt64, FRedondea<u64, u64>);
        P8(FPHalfToDouble, FConvierte<u64, u16, u64>);
        P4(FPHalfToSingle, FConvierte<u32, u16, u32>);
        P8(FPSingleToDouble, FConvierte<u64, u32, u64>);
        P4(FPSingleToHalf, FConvierte<u16, u32, u32>);
        P4(FPDoubleToHalf, FConvierte<u16, u64, u32>);
        P4(FPDoubleToSingle, FConvierte<u32, u64, u32>);
#define P_AFIJO(DE, A)                                   \
    P4(FP##DE##ToFixedS16, FAFijo<A, 16, false, u32>);   \
    P4(FP##DE##ToFixedS32, FAFijo<A, 32, false, u32>);   \
    P8(FP##DE##ToFixedS64, FAFijo<A, 64, false, u64>);   \
    P4(FP##DE##ToFixedU16, FAFijo<A, 16, true, u32>);    \
    P4(FP##DE##ToFixedU32, FAFijo<A, 32, true, u32>);    \
    P8(FP##DE##ToFixedU64, FAFijo<A, 64, true, u64>);
        P_AFIJO(Double, u64)
        P_AFIJO(Single, u32)
        P_AFIJO(Half, u16)
        P4(FPFixedU16ToSingle, FDeFijo<float, u16>);
        P4(FPFixedS16ToSingle, FDeFijo<float, s16>);
        P8(FPFixedU16ToDouble, FDeFijo<double, u16>);
        P8(FPFixedS16ToDouble, FDeFijo<double, s16>);
        P4(FPFixedU32ToSingle, FDeFijo<float, u32>);
        P4(FPFixedS32ToSingle, FDeFijo<float, s32>);
        P8(FPFixedU32ToDouble, FDeFijo<double, u32>);
        P8(FPFixedS32ToDouble, FDeFijo<double, s32>);
        P8(FPFixedU64ToDouble, FDeFijo<double, u64>);
        P4(FPFixedU64ToSingle, FDeFijo<float, u64>);
        P8(FPFixedS64ToDouble, FDeFijo<double, s64>);
        P4(FPFixedS64ToSingle, FDeFijo<float, s64>);

        // Coma flotante por elementos.
        PV(FPVectorAbs16, V1<u16, u16, [](u16 x) { return x & 0x7FFF; }>);
        PV(FPVectorAbs32, V1<u32, u32, [](u32 x) { return x & 0x7FFFFFFF; }>);
        PV(FPVectorAbs64, V1<u64, u64, [](u64 x) { return x & ~(u64(1) << 63); }>);
        PV(FPVectorNeg16, V1<u16, u16, [](u16 x) { return x ^ 0x8000; }>);
        PV(FPVectorNeg32, V1<u32, u32, [](u32 x) { return x ^ 0x80000000; }>);
        PV(FPVectorNeg64, V1<u64, u64, [](u64 x) { return x ^ (u64(1) << 63); }>);
        PV_FVEC(FPVectorAdd, [](auto x, auto y) { return x + y; });
        PV_FVEC(FPVectorSub, [](auto x, auto y) { return x - y; });
        PV_FVEC(FPVectorMul, [](auto x, auto y) { return x * y; });
        PV_FVEC(FPVectorDiv, [](auto x, auto y) { return x / y; });
        PV_FVEC(FPVectorMax, [](auto x, auto y) { return Maximo(x, y); });
        PV_FVEC(FPVectorMin, [](auto x, auto y) { return Minimo(x, y); });
        PV(FPVectorMaxNumeric32, FVec2<float, Numerico<float, u32, true>>);
        PV(FPVectorMaxNumeric64, FVec2<double, Numerico<double, u64, true>>);
        PV(FPVectorMinNumeric32, FVec2<float, Numerico<float, u32, false>>);
        PV(FPVectorMinNumeric64, FVec2<double, Numerico<double, u64, false>>);
        PV(FPVectorEqual32, FComp<float, u32, [](float x, float y) { return x == y; }>);
        PV(FPVectorEqual64, FComp<double, u64, [](double x, double y) { return x == y; }>);
        PV(FPVectorGreater32, FComp<float, u32, [](float x, float y) { return x > y; }>);
        PV(FPVectorGreater64, FComp<double, u64, [](double x, double y) { return x > y; }>);
        PV(FPVectorGreaterEqual32, FComp<float, u32, [](float x, float y) { return x >= y; }>);
        PV(FPVectorGreaterEqual64, FComp<double, u64, [](double x, double y) { return x >= y; }>);
        PV(FPVectorPairedAdd32, Pares<float, [](float x, float y) { return NanFijo(x + y); }>);
        PV(FPVectorPairedAdd64, Pares<double, [](double x, double y) { return NanFijo(x + y); }>);
        PV(FPVectorPairedAddLower32, ParesBajos<float, [](float x, float y) { return NanFijo(x + y); }>);
        PV(FPVectorSqrt32, V1<float, float, [](float x) { return NanFijo(std::sqrt(x)); }>);
        PV(FPVectorSqrt64, V1<double, double, [](double x) { return NanFijo(std::sqrt(x)); }>);
        PV(FPVectorMulAdd16, VMulSuma16<u16>);
        PV(FPVectorMulAdd32, VMulSuma32);
        PV(FPVectorMulAdd64, VMulSuma64);
        PV(FPVectorRecipEstimate16, VEstima1<u16, FP::FPRecipEstimate<u16>>);
        PV(FPVectorRecipEstimate32, VEstima1<u32, FP::FPRecipEstimate<u32>>);
        PV(FPVectorRecipEstimate64, VEstima1<u64, FP::FPRecipEstimate<u64>>);
        PV(FPVectorRSqrtEstimate16, VEstima1<u16, FP::FPRSqrtEstimate<u16>>);
        PV(FPVectorRSqrtEstimate32, VEstima1<u32, FP::FPRSqrtEstimate<u32>>);
        PV(FPVectorRSqrtEstimate64, VEstima1<u64, FP::FPRSqrtEstimate<u64>>);
        PV(FPVectorRecipStepFused16, VPaso2<u16, FP::FPRecipStepFused<u16>>);
        PV(FPVectorRecipStepFused32, FVec2<float, Paso<float, false>>);
        PV(FPVectorRecipStepFused64, VPaso2<u64, FP::FPRecipStepFused<u64>>);
        PV(FPVectorRSqrtStepFused16, VPaso2<u16, FP::FPRSqrtStepFused<u16>>);
        PV(FPVectorRSqrtStepFused32, FVec2<float, Paso<float, true>>);
        PV(FPVectorRSqrtStepFused64, VPaso2<u64, FP::FPRSqrtStepFused<u64>>);
        PV(FPVectorRoundInt16, VRedondea<u16>);
        PV(FPVectorRoundInt32, VRedondea<u32>);
        PV(FPVectorRoundInt64, VRedondea<u64>);
        PV(FPVectorToSignedFixed16, VAFijo<u16, false>);
        PV(FPVectorToSignedFixed32, VAFijo<u32, false>);
        PV(FPVectorToSignedFixed64, VAFijo<u64, false>);
        PV(FPVectorToUnsignedFixed16, VAFijo<u16, true>);
        PV(FPVectorToUnsignedFixed32, VAFijo<u32, true>);
        PV(FPVectorToUnsignedFixed64, VAFijo<u64, true>);
        PV(FPVectorFromSignedFixed32, VDeFijo<float, s32>);
        PV(FPVectorFromSignedFixed64, VDeFijo<double, s64>);
        PV(FPVectorFromUnsignedFixed32, VDeFijo<float, u32>);
        PV(FPVectorFromUnsignedFixed64, VDeFijo<double, u64>);
        PV(FPVectorFromHalf32, VDeMedia);
        PV(FPVectorToHalf32, VAMedia);
    }
};

}  // namespace

const FichaOp& FichaDe(std::size_t op) {
    static const Fichas fichas;
    return fichas.f[op];
}

}  // namespace Dynarmic::Backend::Wasm
