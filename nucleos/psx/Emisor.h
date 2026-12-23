/* PuchiEmulator: escritura de WebAssembly en binario, para el traductor propio de la PlayStation. */
#pragma once

#include <cstdint>
#include <vector>

namespace PuchiPsx {

typedef uint8_t u8;
typedef uint16_t u16;
typedef uint32_t u32;
typedef uint64_t u64;
typedef int8_t s8;
typedef int16_t s16;
typedef int32_t s32;
typedef int64_t s64;

enum TipoW : u8 { I32 = 0x7F, I64 = 0x7E };

enum OpW : u8 {
    W_INALCANZABLE = 0x00, W_BLOQUE = 0x02, W_BUCLE = 0x03, W_SI = 0x04, W_SINO = 0x05, W_FIN = 0x0B,
    W_BR = 0x0C, W_BR_SI = 0x0D, W_VUELVE = 0x0F, W_LLAMA = 0x10, W_LLAMA_IND = 0x11,
    W_TIRA = 0x1A, W_ELIGE = 0x1B, W_LEE = 0x20, W_PON = 0x21, W_PON_Y_LEE = 0x22,
    W_L32 = 0x28, W_L64 = 0x29, W_L8S = 0x2C, W_L8U = 0x2D, W_L16S = 0x2E, W_L16U = 0x2F,
    W_E32 = 0x36, W_E64 = 0x37, W_E8 = 0x3A, W_E16 = 0x3B,
    W_I32 = 0x41, W_I64 = 0x42,
    W_EQZ = 0x45, W_EQ = 0x46, W_NE = 0x47, W_LT_S = 0x48, W_LT_U = 0x49, W_GT_S = 0x4A, W_GT_U = 0x4B,
    W_LE_S = 0x4C, W_LE_U = 0x4D, W_GE_S = 0x4E, W_GE_U = 0x4F,
    W_LT_S64 = 0x53, W_GT_S64 = 0x55, W_GE_S64 = 0x59,
    W_CLZ = 0x67, W_SUMA = 0x6A, W_RESTA = 0x6B, W_MUL = 0x6C, W_DIV_S = 0x6D, W_DIV_U = 0x6E, W_RESTO_S = 0x6F, W_RESTO_U = 0x70,
    W_Y = 0x71, W_O = 0x72, W_OX = 0x73, W_SHL = 0x74, W_SHR_S = 0x75, W_SHR_U = 0x76,
    W_SUMA64 = 0x7C, W_RESTA64 = 0x7D, W_MUL64 = 0x7E, W_DIV_S64 = 0x7F, W_Y64 = 0x83, W_O64 = 0x84, W_SHL64 = 0x86, W_SHR_S64 = 0x87, W_SHR_U64 = 0x88,
    W_BAJA = 0xA7, W_EXT_S = 0xAC, W_EXT_U = 0xAD, W_EXT8_S = 0xC0, W_EXT16_S = 0xC1,
};

struct Codigo {
    std::vector<u8> b;

    void O(u8 o) { b.push_back(o); }
    void U(u32 v) {
        do {
            const u8 x = v & 0x7F;
            v >>= 7;
            b.push_back(v ? x | 0x80 : x);
        } while (v);
    }
    void S(s64 v) {
        for (;;) {
            const u8 x = v & 0x7F;
            v >>= 7;
            if ((v == 0 && !(x & 0x40)) || (v == -1 && (x & 0x40))) {
                b.push_back(x);
                return;
            }
            b.push_back(x | 0x80);
        }
    }
    void O(u8 o, u32 v) {
        O(o);
        U(v);
    }
    void I(u32 v) {
        O(W_I32);
        S(static_cast<s32>(v));
    }
    void L(s64 v) {
        O(W_I64);
        S(v);
    }
    /// Acceso a memoria. Sin prometer alineación. El motor de Safari paga aparte, en cada acceso, un desplazamiento
    /// que no cabe en la instrucción de ARM: en las lecturas, lo alto se suma a la dirección (una constante que
    /// comparten todos los accesos de la función); en las escrituras, lo hacen `Alta` y `Baja` antes del valor
    void M(u8 o, u32 desp) {
        if (o < W_E32 && desp >= PAGINA) {
            I(Alta(desp));
            O(W_SUMA);
            desp = Baja(desp);
        }
        O(o);
        O(0);
        U(desp);
    }
    static constexpr u32 PAGINA = 0x1000;
    static u32 Alta(u32 dir) { return dir & ~(PAGINA - 1); }
    static u32 Baja(u32 dir) { return dir & (PAGINA - 1); }
    void Lee(u32 local) { O(W_LEE, local); }
    void Pon(u32 local) { O(W_PON, local); }
    void PonYLee(u32 local) { O(W_PON_Y_LEE, local); }
    void Mete(const Codigo& c) { b.insert(b.end(), c.b.begin(), c.b.end()); }
    void Trozo(const Codigo& c) {
        U(static_cast<u32>(c.b.size()));
        Mete(c);
    }
    void Seccion(u8 id, const Codigo& c) {
        O(id);
        Trozo(c);
    }
    void Nombre(const char* s) {
        u32 n = 0;
        while (s[n])
            n++;
        U(n);
        for (u32 i = 0; i < n; i++)
            b.push_back(static_cast<u8>(s[i]));
    }
};

}
