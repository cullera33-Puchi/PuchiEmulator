/* PuchiEmulator: escritura de WebAssembly en binario, para el traductor propio del EE. */

#pragma once

#include <bit>
#include <initializer_list>
#include <vector>

#ifdef PUCHI_EMISOR_SUELTO
// Nintendo 64: sin nada de la PlayStation 2
#include <cstdint>
namespace PuchiEe {
typedef uint8_t u8;
typedef uint32_t u32;
typedef uint64_t u64;
typedef int16_t s16;
typedef int32_t s32;
typedef int64_t s64;
}
#else
#include "EeComun.h"
#endif

namespace PuchiEe {

enum TipoW : u8 {
    I32 = 0x7F,
    I64 = 0x7E,
    F32 = 0x7D,
    F64 = 0x7C,
    V128 = 0x7B,
};

enum OpW : u8 {
    W_INALCANZABLE = 0x00,
    W_BLOQUE = 0x02,
    W_BUCLE = 0x03,
    W_SI = 0x04,
    W_SINO = 0x05,
    W_FIN = 0x0B,
    W_BR = 0x0C,
    W_BR_SI = 0x0D,
    W_BR_TABLA = 0x0E,
    W_VUELVE = 0x0F,
    W_LLAMA = 0x10,
    W_LLAMA_IND = 0x11,
    W_TIRA = 0x1A,
    W_ELIGE = 0x1B,
    W_LEE = 0x20,
    W_LEE_GLOBAL = 0x23,
    W_PON = 0x21,
    W_PON_Y_LEE = 0x22,
    W_L32 = 0x28,
    W_L64 = 0x29,
    W_LF32 = 0x2A,
    W_LF64 = 0x2B,
    W_L8S = 0x2C,
    W_L8U = 0x2D,
    W_L16S = 0x2E,
    W_L16U = 0x2F,
    W_L64_32U = 0x35,
    W_E32 = 0x36,
    W_E64 = 0x37,
    W_EF32 = 0x38,
    W_EF64 = 0x39,
    W_E8 = 0x3A,
    W_E16 = 0x3B,
    W_L64_8S = 0x30,
    W_L64_8U = 0x31,
    W_L64_16S = 0x32,
    W_L64_16U = 0x33,
    W_L64_32S = 0x34,
    W_E64_32 = 0x3E,
    W_I32 = 0x41,
    W_I64 = 0x42,
    W_F32 = 0x43,
    W_F64 = 0x44,
    W_EQZ = 0x45,
    W_EQ = 0x46,
    W_NE = 0x47,
    W_LT_S = 0x48,
    W_LT_U = 0x49,
    W_GT_S = 0x4A,
    W_GT_U = 0x4B,
    W_LE_S = 0x4C,
    W_LE_U = 0x4D,
    W_GE_S = 0x4E,
    W_GE_U = 0x4F,
    W_EQZ64 = 0x50,
    W_EQ64 = 0x51,
    W_NE64 = 0x52,
    W_LT_S64 = 0x53,
    W_LT_U64 = 0x54,
    W_GT_S64 = 0x55,
    W_LE_S64 = 0x57,
    W_GE_S64 = 0x59,
    W_FEQ = 0x5B,
    W_FNE = 0x5C,
    W_FLT = 0x5D,
    W_FGT = 0x5E,
    W_FLE = 0x5F,
    W_FGE = 0x60,
    W_DEQ = 0x61,
    W_DNE = 0x62,
    W_DLT = 0x63,
    W_DGT = 0x64,
    W_DLE = 0x65,
    W_DGE = 0x66,
    W_CLZ = 0x67,
    W_SUMA = 0x6A,
    W_RESTA = 0x6B,
    W_MUL = 0x6C,
    W_DIV_S = 0x6D,
    W_DIV_U = 0x6E,
    W_RESTO_S = 0x6F,
    W_RESTO_U = 0x70,
    W_Y = 0x71,
    W_O = 0x72,
    W_OX = 0x73,
    W_SHL = 0x74,
    W_SHR_S = 0x75,
    W_SHR_U = 0x76,
    W_ROTL = 0x77,
    W_ROTR = 0x78,
    W_CLZ64 = 0x79,
    W_SUMA64 = 0x7C,
    W_RESTA64 = 0x7D,
    W_MUL64 = 0x7E,
    W_Y64 = 0x83,
    W_O64 = 0x84,
    W_OX64 = 0x85,
    W_SHL64 = 0x86,
    W_SHR_S64 = 0x87,
    W_SHR_U64 = 0x88,
    W_ROTR64 = 0x8A,
    W_FABS = 0x8B,
    W_FNEG = 0x8C,
    W_FARRIBA = 0x8D,
    W_FABAJO = 0x8E,
    W_FTRUNCA = 0x8F,
    W_FCERCA = 0x90,
    W_FRAIZ = 0x91,
    W_FSUMA = 0x92,
    W_FRESTA = 0x93,
    W_FMUL = 0x94,
    W_FDIV = 0x95,
    W_FMIN = 0x96,
    W_FMAX = 0x97,
    W_DABS = 0x99,
    W_DNEG = 0x9A,
    W_DARRIBA = 0x9B,
    W_DABAJO = 0x9C,
    W_DTRUNCA = 0x9D,
    W_DCERCA = 0x9E,
    W_DRAIZ = 0x9F,
    W_DSUMA = 0xA0,
    W_DRESTA = 0xA1,
    W_DMUL = 0xA2,
    W_DDIV = 0xA3,
    W_DMIN = 0xA4,
    W_DMAX = 0xA5,
    W_BAJA = 0xA7,        ///< i32.wrap_i64
    W_EXT_S = 0xAC,       ///< i64.extend_i32_s
    W_EXT_U = 0xAD,
    W_F_DE_I32S = 0xB2,
    W_F_DE_I32U = 0xB3,
    W_F_DE_F64 = 0xB6,
    W_D_DE_I32S = 0xB7,
    W_D_DE_I32U = 0xB8,
    W_D_DE_F32 = 0xBB,
    W_I_COMO_F = 0xBC,    ///< i32.reinterpret_f32
    W_L_COMO_D = 0xBD,
    W_F_COMO_I = 0xBE,
    W_D_COMO_L = 0xBF,
    W_EXT8_S = 0xC0,
    W_EXT16_S = 0xC1,
    W_EXT64_8S = 0xC2,
    W_EXT64_16S = 0xC3,
    W_EXT64_32S = 0xC4,
    W_VARIAS = 0xFC,
    W_SIMD = 0xFD,
};

/// Detrás de W_VARIAS.
enum OpSat : u8 {
    S_I32_DE_F32S = 0,
    S_I32_DE_F32U = 1,
    S_I32_DE_F64S = 2,
    S_I32_DE_F64U = 3,
};

/// Detrás de W_SIMD. Con el nombre del formato de texto de WebAssembly.
enum OpV : u32 {
    V_load = 0, V_load32_splat = 9, V_load64_splat = 10, V_store = 11, V_const = 12, V_shuffle = 13, V_swizzle = 14,
    V_i8x16_splat = 15, V_i16x8_splat = 16, V_i32x4_splat = 17, V_i64x2_splat = 18, V_f32x4_splat = 19, V_f64x2_splat = 20,
    V_i8x16_extract_u = 22, V_i8x16_replace = 23, V_i16x8_extract_u = 25, V_i16x8_replace = 26, V_i32x4_extract = 27, V_i32x4_replace = 28,
    V_i64x2_extract = 29, V_i64x2_replace = 30, V_f32x4_extract = 31, V_f32x4_replace = 32, V_f64x2_extract = 33, V_f64x2_replace = 34,
    V_i8x16_eq = 35, V_i8x16_gt_s = 39, V_i8x16_lt_u = 38, V_i8x16_ge_s = 43, V_i8x16_ge_u = 44,
    V_i16x8_lt_u = 48, V_i16x8_ge_s = 53, V_i16x8_ge_u = 54, V_i32x4_lt_u = 58, V_i32x4_all_true = 163,
    V_i16x8_eq = 45, V_i16x8_gt_s = 49,
    V_i32x4_eq = 55, V_i32x4_gt_s = 59,
    V_f32x4_eq = 65, V_f32x4_ne = 66, V_f32x4_gt = 68, V_f32x4_ge = 70,
    V_f64x2_eq = 71, V_f64x2_ne = 72, V_f64x2_gt = 74, V_f64x2_ge = 76,
    V_not = 77, V_and = 78, V_andnot = 79, V_or = 80, V_xor = 81, V_bitselect = 82,
    V_load32_lane = 86, V_load64_lane = 87, V_store32_lane = 90, V_store64_lane = 91, V_load32_zero = 92, V_load64_zero = 93,
    V_i8x16_abs = 96, V_popcnt = 98, V_i8x16_narrow_s = 101, V_i8x16_narrow_u = 102,
    V_f32x4_ceil = 103, V_f32x4_floor = 104, V_f32x4_trunc = 105, V_f32x4_nearest = 106,
    V_i8x16_shl = 107, V_i8x16_shr_s = 108, V_i8x16_shr_u = 109, V_i8x16_add = 110, V_i8x16_add_sat_s = 111, V_i8x16_add_sat_u = 112,
    V_i8x16_sub = 113, V_i8x16_sub_sat_s = 114, V_i8x16_sub_sat_u = 115,
    V_i8x16_min_s = 118, V_i8x16_min_u = 119, V_i8x16_max_s = 120, V_i8x16_max_u = 121, V_i8x16_avgr_u = 123,
    V_i16x8_extadd_s = 124, V_i16x8_extadd_u = 125, V_i32x4_extadd_s = 126, V_i32x4_extadd_u = 127,
    V_i16x8_abs = 128, V_i16x8_q15mulr = 130, V_i16x8_narrow_s = 133, V_i16x8_narrow_u = 134,
    V_i16x8_extend_low_s = 135, V_i16x8_extend_low_u = 137,
    V_i16x8_shl = 139, V_i16x8_shr_s = 140, V_i16x8_shr_u = 141, V_i16x8_add = 142, V_i16x8_add_sat_s = 143, V_i16x8_add_sat_u = 144,
    V_i16x8_sub = 145, V_i16x8_sub_sat_s = 146, V_i16x8_sub_sat_u = 147, V_i16x8_mul = 149,
    V_i16x8_min_s = 150, V_i16x8_min_u = 151, V_i16x8_max_s = 152, V_i16x8_max_u = 153, V_i16x8_avgr_u = 155,
    V_i16x8_extmul_low_s = 156, V_i16x8_extmul_high_s = 157, V_i16x8_extmul_low_u = 158, V_i16x8_extmul_high_u = 159,
    V_i32x4_abs = 160, V_i32x4_extend_low_s = 167, V_i32x4_extend_low_u = 169,
    V_i32x4_shl = 171, V_i32x4_shr_s = 172, V_i32x4_shr_u = 173, V_i32x4_add = 174, V_i32x4_sub = 177, V_i32x4_mul = 181,
    V_i32x4_min_s = 182, V_i32x4_min_u = 183, V_i32x4_max_s = 184, V_i32x4_max_u = 185,
    V_i32x4_extmul_low_s = 188, V_i32x4_extmul_high_s = 189, V_i32x4_extmul_low_u = 190, V_i32x4_extmul_high_u = 191,
    V_i64x2_abs = 192, V_i64x2_extend_low_s = 199, V_i64x2_extend_low_u = 201,
    V_i64x2_shl = 203, V_i64x2_shr_s = 204, V_i64x2_shr_u = 205, V_i64x2_add = 206, V_i64x2_sub = 209,
    V_i64x2_eq = 214, V_i64x2_gt_s = 217, V_i64x2_extmul_low_s = 220, V_i64x2_extmul_low_u = 222,
    V_f32x4_abs = 224, V_f32x4_neg = 225, V_f32x4_sqrt = 227, V_f32x4_add = 228, V_f32x4_sub = 229, V_f32x4_mul = 230, V_f32x4_div = 231,
    V_f32x4_min = 232, V_f32x4_max = 233,
    V_f64x2_lt = 73, V_demote_zero = 94, V_promote_low = 95, V_i32x4_bitmask = 164, V_i64x2_bitmask = 196,
    V_f32x4_lt = 67, V_f32x4_le = 69, V_f64x2_le = 75, V_f32x4_pmin = 234, V_f32x4_pmax = 235,
    V_f64x2_abs = 236, V_f64x2_neg = 237, V_f64x2_sqrt = 239, V_f64x2_add = 240, V_f64x2_sub = 241, V_f64x2_mul = 242, V_f64x2_div = 243,
    V_f64x2_min = 244, V_f64x2_max = 245, V_f64x2_pmin = 246, V_f64x2_pmax = 247,
    V_i32x4_trunc_sat_f64x2_s_zero = 252,
    V_i32x4_trunc_sat_s = 248, V_i32x4_trunc_sat_u = 249, V_f32x4_convert_s = 250, V_f32x4_convert_u = 251,
};

struct Codigo {
    std::vector<u8> b;

    /// Los saltos que casi nunca se toman (o casi siempre), para el motor (v0.132.0): dónde está cada `if` o `br_if` y
    /// hacia dónde va. Safari pone aparte el código de lo que casi nunca pasa y deja los registros para lo demás.
    std::vector<std::pair<u32, u8>> pistas;
    void CasiNunca() { pistas.emplace_back(static_cast<u32>(b.size()), u8(0)); }
    void CasiSiempre() { pistas.emplace_back(static_cast<u32>(b.size()), u8(1)); }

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

    void V(u32 o) {
        O(W_SIMD);
        U(o);
    }

    void VCarril(u32 o, u8 carril) {
        V(o);
        O(carril);
    }

    void I(u32 v) {
        if (v == estado && v != 0) {
            estadoUsado = true;
            O(W_LEE, localEstado);
            return;
        }
        O(W_I32);
        S(static_cast<s32>(v));
    }

    void L(u64 v) {
        O(W_I64);
        S(static_cast<s64>(v));
    }

    void F(u32 bits) {
        O(W_F32);
        for (int i = 0; i < 4; i++)
            b.push_back(static_cast<u8>(bits >> (8 * i)));
    }

    void D(u64 bits) {
        O(W_F64);
        for (int i = 0; i < 8; i++)
            b.push_back(static_cast<u8>(bits >> (8 * i)));
    }

    void Vector(u64 lo, u64 hi) {
        V(V_const);
        for (int i = 0; i < 8; i++)
            b.push_back(static_cast<u8>(lo >> (8 * i)));
        for (int i = 0; i < 8; i++)
            b.push_back(static_cast<u8>(hi >> (8 * i)));
    }

    /// Mezcla de bytes de dos vectores: 0 a 15, del primero; 16 a 31, del segundo.
    template<class Fn>
    void Mezcla(Fn&& f) {
        V(V_shuffle);
        for (int i = 0; i < 16; i++)
            b.push_back(static_cast<u8>(f(i)));
    }

    /// Acceso a memoria. Sin prometer alineación. El motor de Safari paga aparte, en cada acceso, un desplazamiento
    /// que no cabe en la instrucción de ARM: en las lecturas, lo alto se suma a la dirección (una constante que
    /// comparten todos los accesos de la función); en lo demás, lo hacen `Alta` y `Baja` antes del valor.
    void M(u8 o, u32 desp) {
        if (o < W_E32)
            desp = Cerca(desp);
        O(o);
        O(0);
        U(desp);
    }

    /// Las lecturas de un carril llevan el vector encima de la dirección: como las escrituras.
    void MV(u32 o, u32 desp) {
        if (o == V_load32_zero) {
            // Un número suelto: el motor de Safari lo lee y lo repite en dos instrucciones; poner los demás a cero le
            // cuesta cuatro (v0.135.0). Los otros tres nunca se miran.
            M(W_LF32, desp);
            V(V_f32x4_splat);
            return;
        }
        if (o < V_store || o == V_load64_zero)
            desp = Cerca(desp);
        V(o);
        O(0);
        U(desp);
    }

    /// Escribe un carril de un vector. El primero, como un número suelto: una instrucción de ARM en lugar de dos.
    void MVCarril(u32 o, u32 desp, u8 carril) {
        if (carril == 0 && (o == V_store32_lane || o == V_store64_lane)) {
            VCarril(o == V_store32_lane ? V_f32x4_extract : V_f64x2_extract, 0);
            M(o == V_store32_lane ? W_EF32 : W_EF64, desp);
            return;
        }
        MV(o, desp);
        O(carril);
    }

    static constexpr u32 PAGINA = 0x1000;
    /// La dirección del estado del procesador, en una variable (v0.144.0). Con una constante, el motor de Safari vuelve a
    /// sumarla al principio de la memoria en cada acceso; con una variable que no sabe lo que vale (la saca de un global al
    /// empezar la función), lo hace una vez. Mientras `estado` no es 0, lo que cae en sus 4 KB va desde ahí.
    static inline u32 estado = 0, localEstado = 0;
    static inline bool estadoUsado = false;
    static u32 Alta(u32 dir) { return dir - estado < PAGINA ? estado : dir & ~(PAGINA - 1); }
    static u32 Baja(u32 dir) { return dir - Alta(dir); }
    u32 Cerca(u32 desp) {
        if (desp < PAGINA)
            return desp;
        I(Alta(desp));
        O(W_SUMA);
        return Baja(desp);
    }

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

/// Con o sin pistas para el motor (v0.132.0, `ps2_ajuste` 54)
inline bool g_pistas = true;

/// La sección con las pistas de cada función, que va antes que el código. `f`: sus pistas y lo que va delante de su cuerpo
/// (las variables). Safari las busca por el número de la función sin contar las importadas, y la norma lo hace contándolas:
/// van con los dos números, que no coinciden mientras haya menos funciones que importadas.
inline void Pistas(Codigo& m, const std::vector<std::pair<const Codigo*, u32>>& f, u32 importadas) {
    if (!g_pistas)
        return;
    Codigo s;
    s.Nombre("metadata.code.branch_hint");
    const u32 n = static_cast<u32>(f.size()), veces = n <= importadas ? 2 : 1;
    s.U(n * veces);
    for (u32 v = 0; v < veces; v++)
        for (u32 i = 0; i < n; i++) {
            s.U(v * importadas + i);
            s.U(static_cast<u32>(f[i].first->pistas.size()));
            for (auto& [donde, valor] : f[i].first->pistas) {
                s.U(f[i].second + donde);
                s.U(1);
                s.O(valor);
            }
        }
    m.Seccion(0, s);
}

}
