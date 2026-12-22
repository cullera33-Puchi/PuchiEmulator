/* PuchiEmulator: dynarmic en WebAssembly.
 * SPDX-License-Identifier: GPL-2.0-or-later
 */

#include "dynarmic/backend/wasm/estado.h"

#include <bit>

namespace Dynarmic::Backend::Wasm {

namespace {

template<class F>
u32 ComparaF(F x, F y) {
    return x < y ? 0x80000000u : x == y ? 0x60000000u : x > y ? 0x20000000u : 0x30000000u;
}

}  // namespace

u32 Marcas::Calcula() const {
    u32 v = Base();
    if (tipo & MARCAS_CON_NZ)
        v = (v & 0x30000000) | (r & 0x80000000) | (r == 0 ? 0x40000000u : 0);
    if (tipo & MARCAS_CON_C)
        v = (v & ~0x20000000u) | ((c & 1) << 29);
    return v;
}

u32 Marcas::Base() const {
    switch (tipo & MARCAS_BASE) {
    case MARCAS_RESTA: {
        const u32 r = a - b;
        return (r & 0x80000000) | (r == 0 ? 0x40000000u : 0) | (a >= b ? 0x20000000u : 0) | ((((a ^ b) & (a ^ r)) >> 31) << 28);
    }
    case MARCAS_SUMA: {
        const u32 r = a + b;
        return (r & 0x80000000) | (r == 0 ? 0x40000000u : 0) | (r < a ? 0x20000000u : 0) | (((~(a ^ b) & (a ^ r)) >> 31) << 28);
    }
    case MARCAS_F32:
        return ComparaF(std::bit_cast<float>(static_cast<u32>(fa)), std::bit_cast<float>(static_cast<u32>(fb)));
    case MARCAS_F64:
        return ComparaF(std::bit_cast<double>(fa), std::bit_cast<double>(fb));
    default:
        return a;
    }
}

u32 Estado::Cpsr() {
    u32 v = cpsr.Lee();
    v |= q ? 1u << 27 : 0;
    v |= (ge & 0x80000000) ? 1u << 19 : 0;
    v |= (ge & 0x00800000) ? 1u << 18 : 0;
    v |= (ge & 0x00008000) ? 1u << 17 : 0;
    v |= (ge & 0x00000080) ? 1u << 16 : 0;
    v |= (upper & 2) ? 1u << 9 : 0;
    v |= (upper & 1) ? 1u << 5 : 0;
    v |= upper & 0xFC00;
    v |= (upper & 0x0300) << 17;
    return v | jaifm;
}

void Estado::PonCpsr(u32 v) {
    cpsr.Pon(v);
    q = (v >> 27) & 1;
    ge = ((v & (1u << 19)) ? 0xFF000000u : 0) | ((v & (1u << 18)) ? 0x00FF0000u : 0) | ((v & (1u << 17)) ? 0x0000FF00u : 0) | ((v & (1u << 16)) ? 0x000000FFu : 0);
    upper = ((v & (1u << 9)) ? 2 : 0) | ((v & (1u << 5)) ? 1 : 0) | (v & 0xFC00) | ((v >> 17) & 0x0300);
    jaifm = v & 0x010001DF;
}

u32 Estado::Fpscr() {
    return fpscr_modo | fpscr.Lee() | fpscr_acum;
}

void Estado::PonFpscr(u32 v) {
    fpscr_modo = v & A32::LocationDescriptor::FPSCR_MODE_MASK;
    fpscr.Pon(v);
    fpscr_acum = v & 0x0800009F;
}

}  // namespace Dynarmic::Backend::Wasm
