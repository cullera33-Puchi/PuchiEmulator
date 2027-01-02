/* PuchiEmulator: dynarmic en WebAssembly.
 * SPDX-License-Identifier: GPL-2.0-or-later
 *
 * Intérprete de la forma compacta. Ejecuta el código frío, lo que el traductor
 * no hace (llamadas al sistema, coprocesador, cambios de modo) y cuenta las
 * veces que pasa por cada bloque para decidir qué se traduce.
 */

#include <bit>
#include <cmath>
#include <cstring>
#include <variant>

#ifdef __EMSCRIPTEN__
#    include <emscripten.h>
#endif

#include <mcl/assert.hpp>

#include "dynarmic/backend/wasm/ayudas.h"
#include "dynarmic/backend/wasm/espacio.h"
#include "dynarmic/backend/wasm/medidas.h"
#include "dynarmic/interface/A32/coprocessor.h"
#include "dynarmic/interface/halt_reason.h"

namespace Dynarmic::Backend::Wasm {

using IR::Opcode;

namespace {

using Traducida = u32 (*)(Estado*, u32);

template<class T>
inline T Lee(const u8* p) {
    T v;
    std::memcpy(&v, p, sizeof(T));
    return v;
}

template<class T>
inline void Deja(u8* p, T v) {
    std::memcpy(p, &v, sizeof(T));
}

bool Cumple(u32 nzcv, u8 cond) {
    const bool n = nzcv >> 31, z = (nzcv >> 30) & 1, c = (nzcv >> 29) & 1, v = (nzcv >> 28) & 1;
    bool r;
    switch (cond >> 1) {
    case 0:
        r = z;
        break;
    case 1:
        r = c;
        break;
    case 2:
        r = n;
        break;
    case 3:
        r = v;
        break;
    case 4:
        r = c && !z;
        break;
    case 5:
        r = n == v;
        break;
    case 6:
        r = n == v && !z;
        break;
    default:
        return true;
    }
    return r != ((cond & 1) != 0);
}

// ---- Coprocesador --------------------------------------------------------

struct InfoCop {
    std::array<u8, 8> i;
};

A32::Coprocessor* Cop(const Estado& e, const InfoCop& f) {
    return e.conf->coprocessors[f.i[0]].get();
}

A32::CoprocReg Cr(u8 v) {
    return static_cast<A32::CoprocReg>(v);
}

u64 LlamaCop(const A32::Coprocessor::Callback& cb, u32 a, u32 b) {
    return cb.function(cb.user_arg.value_or(nullptr), a, b);
}

void CopInterna(Estado& e, const InfoCop& f) {
    if (auto* c = Cop(e, f))
        if (const auto r = c->CompileInternalOperation(f.i[1] != 0, f.i[2], Cr(f.i[3]), Cr(f.i[4]), Cr(f.i[5]), f.i[6]))
            LlamaCop(*r, 0, 0);
}

void CopPon1(Estado& e, const InfoCop& f, u32 v) {
    auto* c = Cop(e, f);
    if (!c)
        return;
    const auto r = c->CompileSendOneWord(f.i[1] != 0, f.i[2], Cr(f.i[3]), Cr(f.i[4]), f.i[5]);
    if (const auto* cb = std::get_if<A32::Coprocessor::Callback>(&r))
        LlamaCop(*cb, v, 0);
    else if (const auto* p = std::get_if<u32*>(&r))
        **p = v;
}

void CopPon2(Estado& e, const InfoCop& f, u32 v, u32 w) {
    auto* c = Cop(e, f);
    if (!c)
        return;
    const auto r = c->CompileSendTwoWords(f.i[1] != 0, f.i[2], Cr(f.i[3]));
    if (const auto* cb = std::get_if<A32::Coprocessor::Callback>(&r)) {
        LlamaCop(*cb, v, w);
    } else if (const auto* p = std::get_if<std::array<u32*, 2>>(&r)) {
        *(*p)[0] = v;
        *(*p)[1] = w;
    }
}

u32 CopLee1(Estado& e, const InfoCop& f) {
    auto* c = Cop(e, f);
    if (!c)
        return 0;
    const auto r = c->CompileGetOneWord(f.i[1] != 0, f.i[2], Cr(f.i[3]), Cr(f.i[4]), f.i[5]);
    if (const auto* cb = std::get_if<A32::Coprocessor::Callback>(&r))
        return static_cast<u32>(LlamaCop(*cb, 0, 0));
    if (const auto* p = std::get_if<u32*>(&r))
        return **p;
    return 0;
}

u64 CopLee2(Estado& e, const InfoCop& f) {
    auto* c = Cop(e, f);
    if (!c)
        return 0;
    const auto r = c->CompileGetTwoWords(f.i[1] != 0, f.i[2], Cr(f.i[3]));
    if (const auto* cb = std::get_if<A32::Coprocessor::Callback>(&r))
        return LlamaCop(*cb, 0, 0);
    if (const auto* p = std::get_if<std::array<u32*, 2>>(&r))
        return u64(*(*p)[0]) | u64(*(*p)[1]) << 32;
    return 0;
}

void CopMemoria(Estado& e, const InfoCop& f, u32 dir, bool guarda) {
    auto* c = Cop(e, f);
    if (!c)
        return;
    std::optional<u8> opcion;
    if (f.i[4])
        opcion = f.i[5];
    const auto r = guarda ? c->CompileStoreWords(f.i[1] != 0, f.i[2] != 0, Cr(f.i[3]), opcion)
                          : c->CompileLoadWords(f.i[1] != 0, f.i[2] != 0, Cr(f.i[3]), opcion);
    if (r)
        LlamaCop(*r, dir, 0);
}

void Anfitrion(u32 n, u64 fn, u64 a, u64 b, u64 c) {
    const auto p = static_cast<std::uintptr_t>(fn);
    switch (n) {
    case 0:
        reinterpret_cast<void (*)()>(p)();
        break;
    case 1:
        reinterpret_cast<void (*)(u64)>(p)(a);
        break;
    case 2:
        reinterpret_cast<void (*)(u64, u64)>(p)(a, b);
        break;
    default:
        reinterpret_cast<void (*)(u64, u64, u64)>(p)(a, b, c);
        break;
    }
}

// ---- Accesos exclusivos --------------------------------------------------

u64 LeeMemoria(Estado& e, const u8* mem, u32 mascara, u32 dir, u32 tam) {
    if (mem) {
        u64 v = 0;
        std::memcpy(&v, mem + (dir & mascara), tam);
        return v;
    }
    switch (tam) {
    case 1:
        return e.cb->MemoryRead8(dir);
    case 2:
        return e.cb->MemoryRead16(dir);
    case 4:
        return e.cb->MemoryRead32(dir);
    default:
        return e.cb->MemoryRead64(dir);
    }
}

u64 CargaExclusiva(Estado& e, const u8* mem, u32 mascara, u32 dir, u32 tam) {
    const u64 v = LeeMemoria(e, mem, mascara, dir, tam);
    e.ex_tam = tam;
    e.ex_dir = dir;
    e.ex_valor = v;
    return v;
}

u32 GuardaExclusiva(Estado& e, u8* mem, u32 mascara, u32 dir, u32 tam, u64 v) {
    const u32 tenia = e.ex_tam;
    e.ex_tam = 0;
    if (tenia != tam || e.ex_dir != dir)
        return 1;
    if (mem) {
        u64 hay = 0;
        std::memcpy(&hay, mem + (dir & mascara), tam);
        if (hay != e.ex_valor)
            return 1;
        std::memcpy(mem + (dir & mascara), &v, tam);
        return 0;
    }
    switch (tam) {
    case 1:
        return e.cb->MemoryWriteExclusive8(dir, static_cast<u8>(v), static_cast<u8>(e.ex_valor)) ? 0 : 1;
    case 2:
        return e.cb->MemoryWriteExclusive16(dir, static_cast<u16>(v), static_cast<u16>(e.ex_valor)) ? 0 : 1;
    case 4:
        return e.cb->MemoryWriteExclusive32(dir, static_cast<u32>(v), static_cast<u32>(e.ex_valor)) ? 0 : 1;
    default:
        return e.cb->MemoryWriteExclusive64(dir, v, e.ex_valor) ? 0 : 1;
    }
}

// ---- Un bloque -----------------------------------------------------------

inline u32 MarcasSuma(u32 x, u32 y, u32 c) {
    const u64 s = u64(x) + y + c;
    const u32 r = static_cast<u32>(s);
    return (r & 0x80000000) | (r == 0 ? 0x40000000u : 0) | (static_cast<u32>(s >> 32) << 29) | (((~(x ^ y) & (x ^ r)) >> 31) << 28);
}

/// El NaN por defecto en lugar de cualquier otro. Con enteros: para el
/// compilador todos los NaN valen lo mismo y quitaría la comparación.
inline u32 NanFijo(float v) {
    return v != v ? 0x7FC00000 : std::bit_cast<u32>(v);
}
inline u64 NanFijo(double v) {
    return v != v ? 0x7FF8000000000000 : std::bit_cast<u64>(v);
}

Ayuda Con(u16 cod) {
    const Ayuda fn = cod < X_PRIMERA ? FichaDe(cod).fn : nullptr;
    ASSERT_MSG(fn, "Operación sin ayuda: {} ({})", IR::GetNameOf(static_cast<Opcode>(cod % kNumOps)), cod / kNumOps);
    return fn;
}

void Operaciones(Estado& e, const Bloque& b, u8* mem, u32 mascara) {
    // Los operandos salen del estado o de las constantes según el bit 15.
    const u8* const base[2] = {reinterpret_cast<const u8*>(&e), reinterpret_cast<const u8*>(b.consts)};
    u8* const est = reinterpret_cast<u8*>(&e);
#define DIR(x) (base[(x) >> 15] + ((x) & 0x7FFFu) * 4u)
#define DEST(x) (est + (x)*4u)
#define W(x) Lee<u32>(DIR(x))
#define L(x) Lee<u64>(DIR(x))
#define F4(x) Lee<float>(DIR(x))
#define F8(x) Lee<double>(DIR(x))
#define PON(v) Deja<u32>(DEST(o->d), (v))
#define PONL(v) Deja<u64>(DEST(o->d), (v))
#define PONF(v) Deja<u32>(DEST(o->d), NanFijo(static_cast<float>(v)))
#define PONFL(v) Deja<u64>(DEST(o->d), NanFijo(static_cast<double>(v)))
#define CASO(n) case static_cast<u16>(Opcode::n)

    const Op* o = b.ops;
    const Op* const fin = o + b.n_ops;
    for (; o != fin; o++) {
        switch (o->cod) {
        case X_MOV32:
            PON(W(o->a));
            break;
        case X_MOV64:
            PONL(L(o->a));
            break;
        case X_MOV128:
            std::memmove(DEST(o->d), DIR(o->a), 16);
            break;
        case X_MOV64Z: {
            const u64 v = L(o->a);
            Deja<u64>(DEST(o->d), v);
            Deja<u64>(DEST(o->d) + 8, 0);
            break;
        }
        case X_ADD:
            PON(W(o->a) + W(o->b));
            break;
        case X_SUB:
            PON(W(o->a) - W(o->b));
            break;
        case X_ADC:
            PON(W(o->a) + W(o->b) + (W(o->c) & 1));
            break;
        case X_SBC:
            PON(W(o->a) + ~W(o->b) + (W(o->c) & 1));
            break;
        CASO(And32):
            PON(W(o->a) & W(o->b));
            break;
        CASO(AndNot32):
            PON(W(o->a) & ~W(o->b));
            break;
        CASO(Or32):
            PON(W(o->a) | W(o->b));
            break;
        CASO(Eor32):
            PON(W(o->a) ^ W(o->b));
            break;
        CASO(Not32):
            PON(~W(o->a));
            break;
        CASO(Mul32):
            PON(W(o->a) * W(o->b));
            break;
        CASO(Mul64):
            PONL(L(o->a) * L(o->b));
            break;
        CASO(Add64):
            PONL(L(o->a) + L(o->b) + (W(o->c) & 1));
            break;
        CASO(SignExtendWordToLong):
            PONL(static_cast<u64>(static_cast<s64>(static_cast<s32>(W(o->a)))));
            break;
        CASO(ZeroExtendWordToLong):
            PONL(W(o->a));
            break;
        CASO(MostSignificantWord):
            PON(static_cast<u32>(L(o->a) >> 32));
            break;
        CASO(Pack2x32To1x64): {
            const u32 lo = W(o->a), hi = W(o->b);
            PONL(u64(lo) | u64(hi) << 32);
            break;
        }
        CASO(LeastSignificantByte):
            PON(W(o->a) & 0xFF);
            break;
        CASO(LeastSignificantHalf):
            PON(W(o->a) & 0xFFFF);
            break;
        CASO(SignExtendByteToWord):
            PON(static_cast<u32>(static_cast<s32>(static_cast<s8>(W(o->a)))));
            break;
        CASO(SignExtendHalfToWord):
            PON(static_cast<u32>(static_cast<s32>(static_cast<s16>(W(o->a)))));
            break;
        CASO(ZeroExtendByteToWord):
            PON(W(o->a) & 0xFF);
            break;
        CASO(ZeroExtendHalfToWord):
            PON(W(o->a) & 0xFFFF);
            break;
        CASO(MostSignificantBit):
            PON(W(o->a) >> 31);
            break;
        CASO(IsZero32):
            PON(W(o->a) == 0);
            break;
        CASO(CountLeadingZeros32):
            PON(static_cast<u32>(std::countl_zero(W(o->a))));
            break;
        case X_LSL_I:
            PON(W(o->a) << o->b);
            break;
        case X_LSR_I:
            PON(W(o->a) >> o->b);
            break;
        case X_ASR_I:
            PON(static_cast<u32>(static_cast<s32>(W(o->a)) >> o->b));
            break;
        case X_ROR_I:
            PON(std::rotr(W(o->a), o->b));
            break;
        case X_LSL: {
            const u32 n = W(o->b) & 0xFF;
            PON(n >= 32 ? 0 : W(o->a) << n);
            break;
        }
        case X_LSR: {
            const u32 n = W(o->b) & 0xFF;
            PON(n >= 32 ? 0 : W(o->a) >> n);
            break;
        }
        case X_ASR: {
            const u32 n = std::min<u32>(W(o->b) & 0xFF, 31);
            PON(static_cast<u32>(static_cast<s32>(W(o->a)) >> n));
            break;
        }
        case X_ROR:
            PON(std::rotr(W(o->a), static_cast<int>(W(o->b) & 31)));
            break;
        case X_RRX:
            PON((W(o->a) >> 1) | ((W(o->c ? o->c : o->b) & 1) << 31));
            break;

        // Acarreos de los desplazamientos: a, valor; b, cuánto; c, acarreo de entrada.
        case kOpDerivada + static_cast<u16>(Opcode::LogicalShiftLeft32): {
            const u32 n = W(o->b) & 0xFF;
            PON(n == 0 ? W(o->c) & 1 : n > 32 ? 0 : (W(o->a) >> (32 - n)) & 1);
            break;
        }
        case kOpDerivada + static_cast<u16>(Opcode::LogicalShiftRight32): {
            const u32 n = W(o->b) & 0xFF;
            PON(n == 0 ? W(o->c) & 1 : n > 32 ? 0 : (W(o->a) >> (n - 1)) & 1);
            break;
        }
        case kOpDerivada + static_cast<u16>(Opcode::ArithmeticShiftRight32): {
            const u32 n = W(o->b) & 0xFF;
            PON(n == 0 ? W(o->c) & 1 : (W(o->a) >> (std::min<u32>(n, 32) - 1)) & 1);
            break;
        }
        case kOpDerivada + static_cast<u16>(Opcode::RotateRight32): {
            const u32 n = W(o->b) & 0xFF;
            PON(n == 0 ? W(o->c) & 1 : std::rotr(W(o->a), static_cast<int>(n & 31)) >> 31);
            break;
        }
        case kOpDerivada + static_cast<u16>(Opcode::RotateRightExtended):
            PON(W(o->a) & 1);
            break;
        case kOpDerivada + static_cast<u16>(Opcode::MostSignificantWord):
            PON(W(o->a) >> 31);  // El bit que queda justo debajo.
            break;
        // Desbordes.
        case kOpDerivada + static_cast<u16>(Opcode::Add32):
            PON((MarcasSuma(W(o->a), W(o->b), W(o->c) & 1) >> 28) & 1);
            break;
        case kOpDerivada + static_cast<u16>(Opcode::Sub32):
            PON((MarcasSuma(W(o->a), ~W(o->b), W(o->c) & 1) >> 28) & 1);
            break;
        case kOpDerivada + static_cast<u16>(Opcode::SignedSaturatedAddWithFlag32): {
            const s64 v = s64(static_cast<s32>(W(o->a))) + static_cast<s32>(W(o->b));
            PON(v != static_cast<s32>(v));
            break;
        }
        case kOpDerivada + static_cast<u16>(Opcode::SignedSaturatedSubWithFlag32): {
            const s64 v = s64(static_cast<s32>(W(o->a))) - static_cast<s32>(W(o->b));
            PON(v != static_cast<s32>(v));
            break;
        }
        case kOpDerivada + static_cast<u16>(Opcode::SignedSaturation): {
            const s64 v = static_cast<s32>(W(o->a)), t = s64(1) << ((W(o->b) & 0xFF) - 1);
            PON(v < -t || v >= t);
            break;
        }
        case kOpDerivada + static_cast<u16>(Opcode::UnsignedSaturation): {
            const s64 v = static_cast<s32>(W(o->a)), t = s64(1) << (W(o->b) & 0xFF);
            PON(v < 0 || v >= t);
            break;
        }

        case X_NZ: {
            const u32 v = W(o->a);
            PON((v & 0x80000000) | (v == 0 ? 0x40000000u : 0));
            break;
        }
        case X_NZ64: {
            const u64 v = L(o->a);
            PON((static_cast<u32>(v >> 32) & 0x80000000) | (v == 0 ? 0x40000000u : 0));
            break;
        }
        case X_NZCV_ADD:
            PON(MarcasSuma(W(o->a), W(o->b), W(o->c) & 1));
            break;
        case X_NZCV_SUB:
            PON(MarcasSuma(W(o->a), ~W(o->b), W(o->c) & 1));
            break;
        case X_NZCV_CMP:
            PON(MarcasSuma(W(o->a), ~W(o->b), 1));
            break;
        case X_NZCV_CMN:
            PON(MarcasSuma(W(o->a), W(o->b), 0));
            break;
        case X_PON_NZ:
            e.cpsr.a = (e.cpsr.a & 0x30000000) | W(o->a);
            break;
        case X_PON_NZC:
            e.cpsr.a = (e.cpsr.a & 0x10000000) | W(o->a) | ((W(o->b) & 1) << 29);
            break;
        case X_PON_NZCVQ: {
            const u32 v = W(o->a);
            e.cpsr.a = v & 0xF0000000;
            e.q = (v >> 27) & 1;
            break;
        }
        case X_PON_NZCV_CRUDO:
            PON(W(o->a) & 0xF0000000);
            break;
        case X_LEE_C:
            PON((e.cpsr.a >> 29) & 1);
            break;
        case X_O_Q:
            e.q |= W(o->a) & 1;
            break;
        case X_PON_GEC: {
            const u32 v = W(o->a);
            e.ge = ((v & (1u << 19)) ? 0xFF000000u : 0) | ((v & (1u << 18)) ? 0x00FF0000u : 0) | ((v & (1u << 17)) ? 0x0000FF00u : 0) | ((v & (1u << 16)) ? 0x000000FFu : 0);
            break;
        }
        case X_BX: {
            const u32 v = W(o->a);
            e.regs[15] = v & ((v & 1) ? 0xFFFFFFFE : 0xFFFFFFFC);
            e.upper = o->b | (v & 1);
            break;
        }
        case X_UPPER:
            e.upper = o->d;
            break;
        case X_SVC:
            e.cb->CallSVC(W(o->a));
            break;
        case X_EXCEPCION:
            e.cb->ExceptionRaised(W(o->a), static_cast<A32::Exception>(L(o->b)));
            break;
        case X_ISB:
            e.cb->InstructionSynchronizationBarrierRaised();
            break;
        case X_LEE_CPSR:
            PON(e.Cpsr() & ~0x0600FC00u);  // Los bits de IT se leen como cero.
            break;
        case X_PON_CPSR: {
            // El juego cambia aquí las marcas; T e IT los lleva la posición.
            const u32 upper = e.upper;
            e.PonCpsr(W(o->a));
            e.upper = (upper & ~2u) | (e.upper & 2u);
            break;
        }
        case X_LEE_FPSCR:
            PON(e.Fpscr());
            break;
        case X_PON_FPSCR:
            e.PonFpscr(W(o->a));
            break;
        case X_ANFITRION:
            Anfitrion(o->d, L(o->a), o->d > 0 ? L(o->b) : 0, o->d > 1 ? L(o->c) : 0, o->d > 2 ? L(o->e) : 0);
            break;

        case X_LD8:
            PON(mem[W(o->a) & mascara]);
            break;
        case X_LD16:
            PON(Lee<u16>(mem + (W(o->a) & mascara)));
            break;
        case X_LD32:
            PON(Lee<u32>(mem + (W(o->a) & mascara)));
            break;
        case X_LD64:
            PONL(Lee<u64>(mem + (W(o->a) & mascara)));
            break;
        case X_ST8:
            mem[W(o->a) & mascara] = static_cast<u8>(W(o->b));
            break;
        case X_ST16:
            Deja<u16>(mem + (W(o->a) & mascara), static_cast<u16>(W(o->b)));
            break;
        case X_ST32:
            Deja<u32>(mem + (W(o->a) & mascara), W(o->b));
            break;
        case X_ST64:
            Deja<u64>(mem + (W(o->a) & mascara), L(o->b));
            break;
        case X_LDL8:
            PON(e.cb->MemoryRead8(W(o->a)));
            break;
        case X_LDL16:
            PON(e.cb->MemoryRead16(W(o->a)));
            break;
        case X_LDL32:
            PON(e.cb->MemoryRead32(W(o->a)));
            break;
        case X_LDL64:
            PONL(e.cb->MemoryRead64(W(o->a)));
            break;
        case X_STL8:
            e.cb->MemoryWrite8(W(o->a), static_cast<u8>(W(o->b)));
            break;
        case X_STL16:
            e.cb->MemoryWrite16(W(o->a), static_cast<u16>(W(o->b)));
            break;
        case X_STL32:
            e.cb->MemoryWrite32(W(o->a), W(o->b));
            break;
        case X_STL64:
            e.cb->MemoryWrite64(W(o->a), L(o->b));
            break;
        case X_LDEX: {
            const u64 v = CargaExclusiva(e, mem, mascara, W(o->a), o->b);
            if (o->b == 8)
                PONL(v);
            else
                PON(static_cast<u32>(v));
            break;
        }
        case X_STEX: {
            const u64 v = o->b == 8 ? L(o->c) : W(o->c);
            PON(GuardaExclusiva(e, mem, mascara, W(o->a), o->b, v));
            break;
        }
        case X_CLREX:
            e.ex_tam = 0;
            break;

        case X_COP_INTERNA:
            CopInterna(e, Lee<InfoCop>(DIR(o->a)));
            break;
        case X_COP_PON1:
            CopPon1(e, Lee<InfoCop>(DIR(o->a)), W(o->b));
            break;
        case X_COP_PON2:
            CopPon2(e, Lee<InfoCop>(DIR(o->a)), W(o->b), W(o->c));
            break;
        case X_COP_LEE1:
            PON(CopLee1(e, Lee<InfoCop>(DIR(o->a))));
            break;
        case X_COP_LEE2:
            PONL(CopLee2(e, Lee<InfoCop>(DIR(o->a))));
            break;
        case X_COP_CARGA:
            CopMemoria(e, Lee<InfoCop>(DIR(o->a)), W(o->b), false);
            break;
        case X_COP_GUARDA:
            CopMemoria(e, Lee<InfoCop>(DIR(o->a)), W(o->b), true);
            break;

        case X_ELIGE32:
            PON(Cumple(e.cpsr.a, static_cast<u8>(o->c)) ? W(o->a) : W(o->b));
            break;
        case X_ELIGE64:
            PONL(Cumple(e.cpsr.a, static_cast<u8>(o->c)) ? L(o->a) : L(o->b));
            break;
        case X_TABLA: {
            const u16 r[4] = {o->a, o->b, o->c, o->e};
            u64 t[4]{};
            for (int k = 0; k < 4; k++)
                if (r[k] != 0xFFFF)
                    t[k] = L(r[k]);
            std::memcpy(DEST(o->d), t, 32);
            break;
        }
        case X_BUSCA64: {
            u8 t[32], i[8], v[8];
            std::memcpy(v, DIR(o->a), 8);
            std::memcpy(t, DIR(o->b), 32);
            std::memcpy(i, DIR(o->c), 8);
            for (int k = 0; k < 8; k++)
                if (i[k] < o->e)
                    v[k] = t[i[k]];
            std::memcpy(DEST(o->d), v, 8);
            break;
        }

        CASO(FPAdd32):
            PONF(F4(o->a) + F4(o->b));
            break;
        CASO(FPSub32):
            PONF(F4(o->a) - F4(o->b));
            break;
        CASO(FPMul32):
            PONF(F4(o->a) * F4(o->b));
            break;
        CASO(FPDiv32):
            PONF(F4(o->a) / F4(o->b));
            break;
        CASO(FPSqrt32):
            PONF(std::sqrt(F4(o->a)));
            break;
        CASO(FPAdd64):
            PONFL(F8(o->a) + F8(o->b));
            break;
        CASO(FPSub64):
            PONFL(F8(o->a) - F8(o->b));
            break;
        CASO(FPMul64):
            PONFL(F8(o->a) * F8(o->b));
            break;
        CASO(FPDiv64):
            PONFL(F8(o->a) / F8(o->b));
            break;
        CASO(FPSingleToDouble):
            PONFL(static_cast<double>(F4(o->a)));
            break;
        CASO(FPNeg32):
            PON(W(o->a) ^ 0x80000000);
            break;
        CASO(FPAbs32):
            PON(W(o->a) & 0x7FFFFFFF);
            break;
        CASO(FPCompare32): {
            const float x = F4(o->a), y = F4(o->b);
            PON(x < y ? 0x80000000u : x == y ? 0x60000000u : x > y ? 0x20000000u : 0x30000000u);
            break;
        }

        default:
            Con(o->cod)(b.fpscr, DEST(o->d), DIR(o->a), DIR(o->b), DIR(o->c), DIR(o->e));
            break;
        }
    }
}

#undef CASO

/// Ejecuta un bloque y deja el PC y el estado listos para el siguiente. Devuelve
/// el destino si se conoce.
inline Destino* EjecutaBloque(Estado& e, Bloque& b, u8* mem, u32 mascara) {
    if (b.cond != static_cast<u8>(IR::Cond::AL) && !Cumple(e.cpsr.a, b.cond)) {
        puchi_presupuesto -= b.n_falla;
        puchi_medidas_arm.instrInterprete += b.n_falla;
        return &b.falla;
    }
    puchi_presupuesto -= b.n_inst;
    puchi_medidas_arm.instrInterprete += b.n_inst;
    Operaciones(e, b, mem, mascara);
    switch (b.fin) {
    case FIN_SALTO:
        return &b.si;
    case FIN_CONDICION:
        return Cumple(e.cpsr.a, b.cond_final) ? &b.si : &b.no;
    case FIN_COMPRUEBA:
        return e.comprueba ? &b.si : &b.no;
    case FIN_INTERPRETE:
        e.regs[15] = b.si.pc;
        e.upper = b.si.upper;
        e.cb->InterpreterFallback(b.si.pc, 1);
        return nullptr;
    default:
        return nullptr;
    }
}

}  // namespace

/// Un bloque que ya se ejecuta bastante: lo apunta para traducirlo y dice si
/// toca traducir. Se juntan unos cuantos por módulo, que cuesta menos, pero un
/// bucle no espera a que haya más.
static bool Toca(Espacio& esp, Bloque* b, u32 umbral) {
    if (b->banderas & BLOQUE_NO_TRADUCIBLE)
        return false;
    const u32 pide = (b->banderas & BLOQUE_DENTRO) ? umbral * 4 : umbral;
    if (b->veces < pide)
        return false;
    if (!(b->banderas & BLOQUE_PEDIDO)) {
        b->banderas |= BLOQUE_PEDIDO;
        esp.cola.push_back(b);
        if (esp.cola.size() >= static_cast<size_t>(std::max(1, puchi_ajustes_arm[PUCHI_ARM_LOTE])))
            return true;
    }
    return b->veces >= pide + static_cast<u32>(std::max(0, puchi_ajustes_arm[PUCHI_ARM_ESPERA])) && !esp.cola.empty();
}

/// Presupuesto desde el que se cuentan las instrucciones de código traducido.
static int desde = 0;

u32 Importa(Estado* ep, u32) {
    Estado& e = *ep;
    const u32 pc = e.regs[15] & ~3u;
    e.regs[15] = pc + 4;
    e.upper = 0;
    puchi_presupuesto--;
    puchi_medidas_arm.instrTraducido += static_cast<u32>(desde - puchi_presupuesto);
    puchi_medidas_arm.directas++;
    const u32 modo = e.fpscr_modo & kModoFpscr;
    *e.ejecutando = false;
    const bool sigue = puchi_importa(e.cb, false);
    *e.ejecutando = true;
    desde = puchi_presupuesto;
    // El modo del FPSCR puede cambiar si la consola ha llamado a una función del juego
    if (!sigue || e.halto || e.regs[15] != pc + 4 || e.upper || (e.fpscr_modo & kModoFpscr) != modo) [[unlikely]] {
        puchi_importa(e.cb, true);
        desde = puchi_presupuesto;
        return 1;
    }
    puchi_presupuesto--;
    const u32 lr = e.regs[14];
    return lr & 1 ? lr : lr & ~3u;
}

u32 Ejecuta(Estado& e, Espacio& esp) {
    u8* const mem = esp.mem;
    const u32 mascara = esp.mascara;
    A32::UserCallbacks* const cb = e.cb;
    const bool traductor = puchi_ajustes_arm[PUCHI_ARM_TRADUCTOR] && mem;
    const u32 umbral = static_cast<u32>(std::max(1, puchi_ajustes_arm[PUCHI_ARM_UMBRAL]));
#ifdef __EMSCRIPTEN__
    const bool medir = puchi_ajustes_arm[PUCHI_ARM_MEDIR_TIEMPOS] != 0;
    double hora = medir ? emscripten_get_now() : 0;
#endif

    const auto termina = [&]() -> u32 {
        const u32 h = e.halto;
        e.halto = 0;
        e.actual = nullptr;
        return h;
    };

    // Un cambio de modo del FPSCR (VMSR) solo puede llegar por el intérprete.
    u64 modo = u64(e.fpscr_modo & kModoFpscr) << 32;
    Bloque* b = esp.Busca(HazClave(e.regs[15], e.upper, e.fpscr_modo), cb);
    for (;;) {
        if (b->fn) {
#ifdef __EMSCRIPTEN__
            if (medir) {
                const double t = emscripten_get_now();
                puchi_medidas_arm.msInterprete += t - hora;
                hora = t;
            }
#endif
            // Código traducido: devuelve el siguiente PC con el bit de Thumb, o
            // 1 si ha dejado el PC y el estado escritos (a mitad de un IT).
            desde = puchi_presupuesto;
            const Salto* const saltos = esp.Saltos(static_cast<u32>(modo >> 32));
            Salto s{0, b->fn | (b->entrada << 24)};
            u32 sig = b->Pc() | b->Upper();
            for (;;) {
                puchi_medidas_arm.entradas++;
                e.regs[15] = sig;  // Para Importa.
                sig = reinterpret_cast<Traducida>(static_cast<std::uintptr_t>(s.fn & 0xFFFFFF))(&e, s.fn >> 24);
                if (puchi_presupuesto <= 0)
                    break;
                s = saltos[Espacio::IndiceSalto(sig)];
                if (s.pc == sig) [[likely]]
                    continue;
                if (!(sig & 1))
                    sig &= ~3u;  // BX a ARM: el código traducido no lo alinea.
                if (sig == 1) [[unlikely]]
                    b = esp.Busca(HazClave(e.regs[15], e.upper, e.fpscr_modo), cb);
                else
                    b = esp.Busca(modo | (u64(sig & 1) << 32) | (sig & ~1u), cb);
                if (!b->fn)
                    break;
                esp.PonSalto(b);
                s.fn = b->fn | (b->entrada << 24);
            }
            if (sig != 1) {
                if (!(sig & 1))
                    sig &= ~3u;
                e.regs[15] = sig & ~1u;
                e.upper = sig & 1;
            }
            puchi_medidas_arm.instrTraducido += static_cast<u32>(desde - puchi_presupuesto);
#ifdef __EMSCRIPTEN__
            if (medir) {
                const double t = emscripten_get_now();
                puchi_medidas_arm.msTraducido += t - hora;
                hora = t;
            }
#endif
            if (puchi_presupuesto <= 0)
                break;
        }

        puchi_medidas_arm.entradasInterprete++;
        if (e.cpsr.tipo != MARCAS_EMPAQUETADAS)
            e.cpsr.Lee();
        if (e.fpscr.tipo != MARCAS_EMPAQUETADAS)
            e.fpscr.Lee();
        do {
            if (++b->veces >= umbral && traductor) [[unlikely]] {
                if (Toca(esp, b, umbral)) {
                    e.regs[15] = b->Pc();
                    e.upper = b->Upper();
                    TraduceCola(esp, cb);
                    if (b->fn)
                        break;
                }
            }
            if (!(b->banderas & BLOQUE_LLAMA)) [[likely]] {
                // Nada de fuera puede cambiar la caché: se sigue por los
                // enlaces entre bloques.
                Destino* s = EjecutaBloque(e, *b, mem, mascara);
                if (s) {
                    Bloque* n = s->b;
                    if (!n || (n->banderas & BLOQUE_MUERTO)) [[unlikely]] {
                        n = esp.Busca((b->clave & (u64(0xFFFF0000) << 32)) | (u64(s->upper) << 32) | s->pc, cb);
                        s->b = n;
                    }
                    e.regs[15] = s->pc;
                    e.upper = s->upper;
                    b = n;
                } else {
                    if (b->fin == FIN_DINAMICO && !(b->banderas & BLOQUE_VUELTA) && e.upper < 2) {
                        if (!b->vistos)
                            b->vistos = new Destinos;
                        b->vistos->Ve(e.regs[15] | e.upper);
                    }
                    modo = u64(e.fpscr_modo & kModoFpscr) << 32;
                    b = esp.Busca(HazClave(e.regs[15], e.upper, e.fpscr_modo), cb);
                }
            } else {
                // Con llamadas de vuelta: el bloque puede quedar fuera de la
                // caché mientras se ejecuta, y pueden pedir parar.
                e.actual = b;
                e.regs[15] = b->Pc();
                if (const Destino* s = EjecutaBloque(e, *b, mem, mascara)) {
                    e.regs[15] = s->pc;
                    e.upper = s->upper;
                }
                e.actual = nullptr;
                if (e.halto) [[unlikely]]
                    return termina();
                modo = u64(e.fpscr_modo & kModoFpscr) << 32;
                b = esp.Busca(HazClave(e.regs[15], e.upper, e.fpscr_modo), cb);
            }
        } while (!b->fn && puchi_presupuesto > 0);
        if (puchi_presupuesto <= 0)
            break;
    }
    return termina() | static_cast<u32>(HaltReason::Presupuesto);
}

void Paso(Estado& e, Espacio& esp) {
    e.cpsr.Lee();
    e.fpscr.Lee();
    const u64 clave = HazClave(e.regs[15], e.upper, e.fpscr_modo);
    IR::Block ir = Decodifica(clave, e.cb, esp.op, true);
    Bloque* b = Compacta(ir, clave, esp.op);
    if (const Destino* s = EjecutaBloque(e, *b, esp.mem, esp.mascara)) {
        e.regs[15] = s->pc;
        e.upper = s->upper;
    }
    Libera(b);
}

}  // namespace Dynarmic::Backend::Wasm
