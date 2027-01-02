/* PuchiEmulator: dynarmic en WebAssembly.
 * SPDX-License-Identifier: GPL-2.0-or-later
 *
 * Forma compacta de un bloque de la representación intermedia: la que guarda
 * la caché y ejecuta el intérprete. IR::Block ocupa mucho más y se tira en
 * cuanto se ha pasado a esta forma.
 */

#pragma once

#include <cstddef>

#include <mcl/stdint.hpp>

#include "dynarmic/backend/wasm/estado.h"
#include "dynarmic/interface/A32/config.h"
#include "dynarmic/ir/basic_block.h"
#include "dynarmic/ir/cond.h"
#include "dynarmic/ir/opcodes.h"

namespace Dynarmic::Backend::Wasm {

/// Una operación. Los operandos van en unidades de 4 bytes desde el principio
/// del Estado o, con el bit 15, desde las constantes del bloque: así un
/// registro del juego o una constante se usan sin copiarlos antes.
struct Op {
    u16 cod;
    u16 d;
    u16 a;
    u16 b;
    u16 c;
    u16 e;
};
static_assert(sizeof(Op) == 12);

constexpr u16 kConstante = 0x8000;

/// Las operaciones de dynarmic conservan su número; detrás van las que leen
/// el acarreo, el desborde o GE de otra, y detrás las propias.
constexpr u16 kNumOps = static_cast<u16>(IR::OpcodeCount);
constexpr u16 kOpDerivada = kNumOps;

enum OpPropia : u16 {
    X_PRIMERA = 2 * kNumOps,
    X_MOV32,
    X_MOV64,
    X_MOV128,
    X_MOV64Z,  ///< 8 bytes y la mitad de arriba a cero.
    X_ADD,
    X_SUB,
    X_ADC,
    X_SBC,
    X_LSL_I,
    X_LSR_I,
    X_ASR_I,
    X_ROR_I,
    X_LSL,
    X_LSR,
    X_ASR,
    X_ROR,
    X_RRX,
    X_NZ,
    X_NZ64,
    X_NZCV_ADD,
    X_NZCV_SUB,
    X_NZCV_CMP,
    X_NZCV_CMN,
    X_PON_NZ,
    X_PON_NZC,
    X_PON_NZCVQ,
    X_PON_NZCV_CRUDO,
    X_LEE_C,
    X_O_Q,
    X_PON_GEC,
    X_BX,
    X_UPPER,
    X_SVC,
    X_EXCEPCION,
    X_ISB,
    X_LEE_CPSR,
    X_PON_CPSR,
    X_LEE_FPSCR,
    X_PON_FPSCR,
    X_ANFITRION,
    X_LD8,
    X_LD16,
    X_LD32,
    X_LD64,
    X_ST8,
    X_ST16,
    X_ST32,
    X_ST64,
    X_LDL8,  ///< Lo mismo, por las funciones de vuelta.
    X_LDL16,
    X_LDL32,
    X_LDL64,
    X_STL8,
    X_STL16,
    X_STL32,
    X_STL64,
    X_LDEX,
    X_STEX,
    X_CLREX,
    X_COP_INTERNA,
    X_COP_PON1,
    X_COP_PON2,
    X_COP_LEE1,
    X_COP_LEE2,
    X_COP_CARGA,
    X_COP_GUARDA,
    X_ELIGE32,
    X_ELIGE64,
    X_TABLA,
    X_BUSCA64,
    X_FIN,
};

enum TipoFinal : u8 {
    FIN_DINAMICO,    ///< A donde digan el PC y el estado.
    FIN_SALTO,       ///< A `si`.
    FIN_CONDICION,   ///< A `si` si se cumple `cond_final`; si no, a `no`.
    FIN_COMPRUEBA,   ///< A `si` si `comprueba` no es cero; si no, a `no`.
    FIN_INTERPRETE,  ///< Instrucción que dynarmic no sabe traducir.
};

struct Bloque;

/// Destino conocido de un salto, con el bloque ya encontrado si lo hay.
struct Destino {
    u32 pc = 0;
    u32 upper = 0;
    Bloque* b = nullptr;
};

enum BanderasBloque : u8 {
    BLOQUE_LLAMA = 1,          ///< Llama a funciones de fuera: hay que mirar si alguien ha pedido parar.
    BLOQUE_NO_TRADUCIBLE = 2,  ///< Solo lo ejecuta el intérprete.
    BLOQUE_MUERTO = 4,         ///< Quitado de la caché; la memoria se libera más tarde.
    BLOQUE_PEDIDO = 8,         ///< Ya está en la cola del traductor o se ha traducido.
    BLOQUE_LLAMADA = 16,       ///< Acaba en una llamada a función.
    BLOQUE_VUELTA = 32,        ///< Acaba volviendo de una función (bx lr, pop {pc}).
    BLOQUE_DIRECTO = 128,      ///< Trampolín de una llamada a la consola que se hace sin salir (puchi_importa).
    BLOQUE_DENTRO = 64,        ///< Ya está en una región, detrás de una llamada: solo se entra en él si la llamada se corta.
};

/// Destinos vistos de un salto dinámico, con el bit de Thumb.
struct Destinos {
    static constexpr u32 kMax = 8;
    u32 n = 0;
    struct {
        u32 pc, veces;
    } d[kMax];

    void Ve(u32 pc) {
        for (u32 i = 0; i < n; i++) {
            if (d[i].pc == pc) {
                d[i].veces++;
                return;
            }
        }
        if (n < kMax)
            d[n++] = {pc, 1};
    }
};

struct Bloque {
    u64 clave = 0;  ///< pc | upper << 32 | modo del FPSCR.
    Op* ops = nullptr;
    const u32* consts = nullptr;
    u32 veces = 0;
    u32 fn = 0;       ///< Casilla de la función traducida; 0, no la hay.
    u32 entrada = 0;  ///< Por dónde se entra en ella.
    u32 fpscr = 0;
    u16 n_ops = 0;
    u16 n_inst = 0;
    u16 n_falla = 0;
    u8 cond = static_cast<u8>(IR::Cond::AL);
    u8 cond_final = 0;
    TipoFinal fin = FIN_DINAMICO;
    u8 banderas = 0;
    u16 tam = 0;       ///< Bytes de código del juego.
    u32 vuelta = 0;    ///< Si acaba en una llamada, a dónde vuelve (con el bit de Thumb).
    Destinos* vistos = nullptr;  ///< Lo que se ha visto de un salto dinámico que no es una vuelta.
    Destino si, no, falla;

    u32 Pc() const { return static_cast<u32>(clave); }
    u32 Upper() const { return static_cast<u32>(clave >> 32) & 0xFFFF; }
    u32 Bytes() const;
};

/// Lo que cambia la traducción de un mismo código.
struct OpcionesA32 {
    A32::ArchVersion version = A32::ArchVersion::v7;
    bool impredecible = false;
    bool avisos = false;  ///< PLD, PLI, YIELD, SEV y WFE avisan con ExceptionRaised.
    bool wfi = false;     ///< WFI, también: Vita3K vuelve con ella de las funciones que llama.
    bool isb = false;
    bool siempre_le = false;
    bool memoria_directa = false;

    bool operator==(const OpcionesA32&) const = default;
};

/// Decodifica y optimiza el bloque que empieza en `clave`.
IR::Block Decodifica(u64 clave, A32::UserCallbacks* cb, const OpcionesA32& op, bool un_paso);

/// Lo pasa a la forma compacta.
Bloque* Compacta(IR::Block& ir, u64 clave, const OpcionesA32& op);

void Libera(Bloque* b);

inline u64 HazClave(u32 pc, u32 upper, u32 modo) {
    return u64(pc) | (u64((upper & 0xFFFF) | (modo & kModoFpscr)) << 32);
}

/// Información de un acceso al coprocesador, como la da la representación intermedia.
/// Devuelve 1 si es TPIDRURO, 2 si es TPIDRURW y 0 si es otro.
int RegistroDeHilo(const IR::Value::CoprocessorInfo& info);

}  // namespace Dynarmic::Backend::Wasm
