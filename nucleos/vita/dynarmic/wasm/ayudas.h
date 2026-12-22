/* PuchiEmulator: dynarmic en WebAssembly.
 * SPDX-License-Identifier: GPL-2.0-or-later
 *
 * Semántica de cada operación de la representación intermedia de dynarmic, en
 * C++ portable. La usan el intérprete (para lo poco habitual) y el traductor
 * (para las operaciones que no tienen una instrucción de WebAssembly).
 */

#pragma once

#include <cstddef>

#include <mcl/stdint.hpp>

namespace Dynarmic::Backend::Wasm {

/// Argumentos por dirección. Los valores de 1, 8 y 16 bits se guardan en 32,
/// limpios; los de 128, en 16 bytes. `fpscr` son los bits de modo del bloque.
using Ayuda = void (*)(u32 fpscr, void* d, const void* a, const void* b, const void* c, const void* e);

struct FichaOp {
    Ayuda fn = nullptr;
    /// Bytes que escribe en `d`: 4, 8 o 16.
    u8 salida = 0;
};

/// Ficha de una operación (`IR::Opcode` como número). `fn` nula: no se calcula
/// con una ayuda (accesos al estado, memoria, llamadas).
const FichaOp& FichaDe(std::size_t op);

}  // namespace Dynarmic::Backend::Wasm
