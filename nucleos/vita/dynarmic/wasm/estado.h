/* PuchiEmulator: dynarmic en WebAssembly.
 * SPDX-License-Identifier: GPL-2.0-or-later
 *
 * Estado de una instancia de Jit (un hilo del juego). El intérprete y el
 * código traducido trabajan directamente sobre esta estructura: el traductor
 * depende de los desplazamientos de sus campos.
 */

#pragma once

#include <array>
#include <cstddef>

#include <mcl/stdint.hpp>

#include "dynarmic/frontend/A32/a32_location_descriptor.h"

namespace Dynarmic::A32 {
struct UserCallbacks;
struct UserConfig;
class Jit;
}  // namespace Dynarmic::A32

namespace Dynarmic::Backend::Wasm {

struct Bloque;

/// Cómo están guardadas las marcas NZCV. El código traducido deja los dos
/// operandos de la última comparación y solo se calculan si alguien las lee.
enum TipoMarcas : u32 {
    MARCAS_EMPAQUETADAS = 0,  ///< a: NZCV en los bits 31 a 28.
    MARCAS_RESTA = 1,         ///< Las de a - b.
    MARCAS_SUMA = 2,          ///< Las de a + b.
    MARCAS_INTACTAS = 3,      ///< Solo dentro de una región: las que ya hay en el Estado.
    MARCAS_F32 = 4,           ///< Comparación de fa con fb, de 32 bits.
    MARCAS_F64 = 5,           ///< Lo mismo, de 64.
    MARCAS_BASE = 15,
    MARCAS_CON_NZ = 16,  ///< N y Z son las de r.
    MARCAS_CON_C = 32,   ///< C es el bit 0 de c.
};

struct Marcas {
    u32 tipo = MARCAS_EMPAQUETADAS;
    u32 a = 0;
    u32 b = 0;
    u32 r = 0;
    u32 c = 0;
    u32 hueco = 0;
    u64 fa = 0;
    u64 fb = 0;

    u32 Calcula() const;
    u32 Base() const;

    u32 Lee() {
        if (tipo != MARCAS_EMPAQUETADAS) {
            a = Calcula();
            tipo = MARCAS_EMPAQUETADAS;
        }
        return a;
    }

    void Pon(u32 nzcv) {
        a = nzcv & 0xF0000000;
        tipo = MARCAS_EMPAQUETADAS;
    }
};

constexpr std::size_t kRanuras = 512;  ///< Valores intermedios a la vez, de 16 bytes.

struct alignas(16) Estado {
    std::array<u32, 16> regs{};
    alignas(16) std::array<u32, 64> ext{};
    Marcas cpsr{};
    Marcas fpscr{};  ///< Solo NZCV.
    Marcas mezcla{};  ///< Para el código traducido, cuando no sabe de qué tipo son.
    u32 q = 0;
    u32 ge = 0;     ///< Un byte por marca, 0 o 0xFF.
    u32 jaifm = 0;
    u32 upper = 0;  ///< T (bit 0), E (bit 1) e IT (bits 8 a 15).
    u32 fpscr_modo = 0;
    u32 fpscr_acum = 0;  ///< QC y excepciones acumuladas: lo que escribe el juego.
    u32 comprueba = 0;   ///< Resultado de SetCheckBit.
    volatile u32 halto = 0;
    // Reserva de los accesos exclusivos.
    u32 ex_tam = 0;  ///< Bytes; 0, sin reserva.
    u32 ex_dir = 0;
    u64 ex_valor = 0;
    // CP15.
    u32 tpidruro = 0;
    u32 tpidrurw = 0;

    A32::UserCallbacks* cb = nullptr;
    const A32::UserConfig* conf = nullptr;
    bool* ejecutando = nullptr;  ///< El aviso de Jit de que está en marcha: una llamada directa puede volver a entrar.
    Bloque* actual = nullptr;  ///< Bloque que está ejecutando el intérprete.

    /// Valores intermedios del intérprete. Van en la instancia porque una
    /// llamada de vuelta puede poner en marcha a otra.
    alignas(16) std::array<u8, kRanuras * 16> ranuras;

    u32 Cpsr();
    void PonCpsr(u32 v);
    u32 Fpscr();
    void PonFpscr(u32 v);
};

/// Bits de modo del FPSCR que cambian el código: sin DN ni FZ, que no se imitan.
constexpr u32 kModoFpscr = A32::LocationDescriptor::FPSCR_MODE_MASK & ~((1u << 25) | (1u << 24));

}  // namespace Dynarmic::Backend::Wasm
