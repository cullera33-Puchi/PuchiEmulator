// PuchiEmulator: traductor de ARM11 a WebAssembly sobre el intérprete FastInterp de Azahar (GPLv2 o posterior)
//
// - Lo frío lo hace FastInterp, que cuenta las veces que pasa por cada bloque. Cuando uno se repite, se
//   traduce una región: ese bloque y los que alcanza con saltos fijos (también las funciones que llama y su
//   vuelta) y ya se han ejecutado, en una sola función con los registros en variables locales.
// - Los bucles sin entradas a mitad son bucles de verdad; el resto de saltos hacia atrás pasa por el reparto
//   del principio (br_table). Los saltos a una dirección que no se sabe (vueltas de función, tablas) miran si
//   está en la región con una tabla pequeña y, si no, salen.
// - La función nunca llama a otra región: devuelve los ciclos que le quedan, con la dirección en r15.
// - Los indicadores (NZCV) no se calculan al vuelo: se guarda de qué operación salen y se usan al preguntar.
#include "common/puchi_reloj.h"
#include "core/arm/fastinterp/puchi_wasm.h"

#if defined(__EMSCRIPTEN__)
#include <algorithm>
#include <bit>
#include <cstddef>
#include <cstring>
#include <map>
#include <string>
#include <emscripten.h>

#include "common/hash.h"
#include "common/logging/log.h"
#include "core/arm/dynarmic/arm_tick_counts.h"
#include "core/arm/fastinterp/fastinterp.h"
#include "core/memory.h"

PuchiMedidas3ds puchiMedidas;
double puchiPresupuesto = 0;
// 0: traducir, 1: veces, 2: bloques por región, 3: instrucciones por región, 4: tope de código (MB), 5: salir en los accesos raros,
// 6: una comprobación por base, 7: reserva; 8 (v0.200.0): 1, no repetir en una región lo que ya tiene otra al llamar a una función, 2,
// salvo las pequeñas (9: bloques y 10: instrucciones como mucho), 4, no mezclar módulos con el código fijo, y 8, tampoco dentro de la
// misma función; 11 (v0.200.0): ms por fotograma para traducir (0, sin tope); 12 (v0.202.0): MB de código que se guardan entre sesiones; 13: los filtros
// leen la pantalla girada, sin pintarla antes
int puchiAjustes[16] = {1, 60, 96, 3000, 72, 1, 1, 1, 15, 6, 60, 6, 16, 1, 1, 1};
std::vector<u32> puchiUsos;
u32 puchiAhora = 0;
u32 puchiSalida = 0;

EM_JS_DEPS(puchi_traductor, "$wasmTable");
EM_JS(void, puchiQuitarFunciones, (const u32* p, int n), {
    for (let i = 0; i < n; i++) wasmTable.set(HEAPU32[(p >> 2) + i], null);
});
// Lo de la vez anterior (v0.202.0): se compila aparte, sin parar el juego, y `estado` pasa a 1 cuando está o a 2 si no vale
EM_JS(void, puchiInstanciarLuego, (const u8* p, int n, const u32* ayudas, int nAyudas, int tabla, int* estado), {
    if (!Module.puchiImporta) {
        const e = { m: wasmMemory, t: wasmTable };
        for (let i = 0; i < nAyudas; i++) e['f' + i] = wasmTable.get(HEAPU32[(ayudas >> 2) + i]);
        Module.puchiImporta = { e };
    }
    WebAssembly.compile(HEAPU8.slice(p, p + n)).then((m) => {
        if (wasmTable.length < tabla) wasmTable.grow(tabla - wasmTable.length + 8192);
        new WebAssembly.Instance(m, Module.puchiImporta);
        HEAP32[estado >> 2] = 1;
    }).catch((x) => {
        err('[traductor] código de la vez anterior: ' + x);
        HEAP32[estado >> 2] = 2;
    });
});
EM_JS(int, puchiInstanciar, (const u8* p, int n, const u32* ayudas, int nAyudas, int tabla), {
    try {
        if (wasmTable.length < tabla) wasmTable.grow(tabla - wasmTable.length + 8192);
        if (!Module.puchiImporta) {
            const e = { m: wasmMemory, t: wasmTable };
            for (let i = 0; i < nAyudas; i++) e['f' + i] = wasmTable.get(HEAPU32[(ayudas >> 2) + i]);
            Module.puchiImporta = { e };
        }
        new WebAssembly.Instance(new WebAssembly.Module(HEAPU8.slice(p, p + n)), Module.puchiImporta);
        return 1;
    } catch (x) {
        err('[traductor] ' + x);
        if (Module.puchiModuloMalo) Module.puchiModuloMalo(HEAPU8.slice(p, p + n));
        return 0;
    }
});
EM_JS(int, puchiTamTabla, (), { return wasmTable.length; });

namespace Core::FastInterp {
namespace {
using O = Opcode;
Memory::MemorySystem* memoria = nullptr;

// ---- Funciones que llama el código traducido ----

extern "C" {
u32 hL8(u32 a) {
    return memoria->Read8(a);
}
u32 hL16(u32 a) {
    return memoria->Read16(a);
}
u32 hL32(u32 a) {
    return memoria->Read32(a);
}
void hE8(u32 a, u32 v) {
    memoria->Write8(a, static_cast<u8>(v));
}
void hE16(u32 a, u32 v) {
    memoria->Write16(a, static_cast<u16>(v));
}
void hE32(u32 a, u32 v) {
    memoria->Write32(a, v);
}
void hPaso(u32 estado, u32 bloque) {
    puchiMedidas.pasos++;
    ARM_FastInterp::PuchiPaso(reinterpret_cast<InterpreterState*>(estado), reinterpret_cast<BasicBlock*>(bloque));
}
}

enum Ayuda { H_L8, H_L16, H_L32, H_E8, H_E16, H_E32, H_PASO, H_TOTAL };
// Tipos del módulo: 0 (i32 i32 i32) i32 [las regiones], 1 (i32) i32, 2 (i32 i32)
const u8 tipoAyuda[H_TOTAL] = {1, 1, 1, 2, 2, 2, 2};

// ---- Emisor de WebAssembly ----

enum Tipo : u8 { I32 = 0x7F, I64 = 0x7E, F32 = 0x7D, F64 = 0x7C };

struct Codigo {
    std::vector<u8> b;
    void op(u8 o) {
        b.push_back(o);
    }
    void u(u32 v) {
        do {
            u8 x = v & 0x7F;
            v >>= 7;
            b.push_back(v ? x | 0x80 : x);
        } while (v);
    }
    void s(s64 v) {
        for (;;) {
            u8 x = v & 0x7F;
            v >>= 7;
            if ((v == 0 && !(x & 0x40)) || (v == -1 && (x & 0x40))) {
                b.push_back(x);
                return;
            }
            b.push_back(x | 0x80);
        }
    }
    void op(u8 o, u32 v) {
        op(o);
        u(v);
    }
    void i32(u32 v) {
        op(0x41);
        s(static_cast<s32>(v));
    }
    // Siempre de cinco bytes, para poder cambiarla después sin mover nada
    void i32Fijo(u32 v) {
        op(0x41);
        for (int i = 0; i < 5; i++)
            b.push_back(0);
        poner(b.data() + b.size() - 5, v);
    }
    static void poner(u8* p, u32 v) {
        for (int i = 0; i < 4; i++)
            p[i] = static_cast<u8>((v >> (7 * i)) | 0x80);
        p[4] = static_cast<u8>((static_cast<s32>(v) >> 28) & 0x7F);
    }
    void i64(s64 v) {
        op(0x42);
        s(v);
    }
    void f32(u32 bits) {
        op(0x43);
        for (int i = 0; i < 4; i++)
            b.push_back(bits >> (8 * i));
    }
    void f64(u64 bits) {
        op(0x44);
        for (int i = 0; i < 8; i++)
            b.push_back(static_cast<u8>(bits >> (8 * i)));
    }
    void mem(u8 o, u32 alin, u32 dir) {
        op(o);
        u(alin);
        u(dir);
    }
    void bloque(const Codigo& c) {
        u(c.b.size());
        b.insert(b.end(), c.b.begin(), c.b.end());
    }
};

enum : u8 {
    LGET = 0x20, LSET = 0x21, LTEE = 0x22, CALL = 0x10, BR = 0x0C, BRIF = 0x0D, BRTABLE = 0x0E,
    SI = 0x04, SINO = 0x05, FIN = 0x0B, BLOQUE = 0x02, BUCLE = 0x03, VACIO = 0x40, SELECT = 0x1B,
    DROP = 0x1A, UNREACH = 0x00,
    L32 = 0x28, L64 = 0x29, LF32 = 0x2A, L8S = 0x2C, L8U = 0x2D, L16S = 0x2E, L16U = 0x2F,
    E32 = 0x36, EF32 = 0x38, E8 = 0x3A, E16 = 0x3B,
    EQZ = 0x45, EQ = 0x46, NE = 0x47, LT_S = 0x48, LT_U = 0x49, GT_S = 0x4A, GT_U = 0x4B,
    LE_S = 0x4C, LE_U = 0x4D, GE_S = 0x4E, GE_U = 0x4F,
    FEQ = 0x5B, FNE = 0x5C, FLT = 0x5D, FGT = 0x5E, FLE = 0x5F, FGE = 0x60,
    DEQ = 0x61, DNE = 0x62, DLT = 0x63, DGT = 0x64, DLE = 0x65, DGE = 0x66,
    CLZ = 0x67, ADD = 0x6A, SUB = 0x6B, MUL = 0x6C, AND = 0x71, OR = 0x72, XOR = 0x73, SHL = 0x74,
    SHR_S = 0x75, SHR_U = 0x76, ROTR = 0x78,
    ADD64 = 0x7C, SUB64 = 0x7D, MUL64 = 0x7E, OR64 = 0x84, SHL64 = 0x86, SHR_S64 = 0x87, SHR_U64 = 0x88,
    FABS = 0x8B, FNEG = 0x8C, FSQRT = 0x91, FADD = 0x92, FSUB = 0x93, FMUL = 0x94, FDIV = 0x95,
    DABS = 0x99, DNEG = 0x9A, DSQRT = 0x9F, DADD = 0xA0, DSUB = 0xA1, DMUL = 0xA2, DDIV = 0xA3,
    WRAP = 0xA7, EXT_S = 0xAC, EXT_U = 0xAD, F_DE_S = 0xB2, F_DE_U = 0xB3, F_DE_D = 0xB6,
    D_DE_S = 0xB7, D_DE_U = 0xB8, D_DE_F = 0xBB, I_DE_F = 0xBC, L_DE_D = 0xBD, F_DE_I = 0xBE,
    D_DE_L = 0xBF, EXT8 = 0xC0, EXT16 = 0xC1, SAT = 0xFC
};

// ---- Lo que hay que saber de cada instrucción ----

constexpr u32 clave(u32 pc, bool thumb) {
    return (pc & ~1u) | (thumb ? 1 : 0);
}

bool conCondicion(const DecodedInst& d) {
    return d.cond < 0xE;
}

// ¿Escribe r15? (salto a una dirección que no se sabe)
bool saltaPorRegistro(const DecodedInst& d) {
    switch (d.opcode) {
    case O::And: case O::Eor: case O::Sub: case O::Rsb: case O::Add: case O::Adc: case O::Sbc: case O::Rsc:
    case O::Orr: case O::Mov: case O::Bic: case O::Mvn: case O::AndS: case O::EorS: case O::SubS: case O::RsbS:
    case O::AddS: case O::AdcS: case O::SbcS: case O::RscS: case O::OrrS: case O::MovS: case O::BicS: case O::MvnS:
    case O::Ldr: case O::LdrLit: case O::ThumbAddHi: case O::ThumbMovHi:
        return d.rd == 15;
    case O::Ldrd:
        return d.ls.rt2 == 15;
    case O::Ldm: case O::ThumbPop:
        return (d.lsm.reg_list >> 15) & 1;
    case O::Bx: case O::Blx: case O::ThumbBx: case O::ThumbBlxReg:
        return true;
    default:
        return false;
    }
}

// La vuelta de una función, tal como la escriben los compiladores
bool esVuelta(const DecodedInst& d) {
    switch (d.opcode) {
    case O::Bx: return d.branch.rm == 14;
    case O::ThumbBx: return d.dp.rm == 14;
    case O::Mov: return d.dp.rm == 14;
    case O::Ldm: return d.lsm.rn == 13;
    case O::Ldr: return d.ls.rn == 13;
    case O::ThumbPop: return true;
    default: return false;
    }
}

// Salto a una dirección fija: devuelve su clave, o 0
u32 saltoFijo(const DecodedInst& d, bool thumb) {
    switch (d.opcode) {
    case O::B: case O::Bl:
        return clave(d.branch.target, false);
    case O::BlxImm:
        return clave(d.branch.target, d.branch.rm != 0);
    case O::ThumbB: case O::ThumbBCond: case O::ThumbBl:
        return clave(d.branch.target, true);
    case O::ThumbBlxImm:
        return clave(d.branch.target, false);
    default:
        return 0;
    }
}

bool esLlamada(O o) {
    return o == O::Bl || o == O::Blx || o == O::BlxImm || o == O::ThumbBl || o == O::ThumbBlxImm || o == O::ThumbBlxReg;
}

// Las que hace FastInterp fuera de la región
bool nuncaTraducida(const DecodedInst& d) {
    switch (d.opcode) {
    case O::Invalid: case O::EndBlock: case O::Swi: case O::ThumbSwi: case O::Mrs: case O::Msr: case O::PcSetup:
        return true;
    case O::Mrc:
        return d.rd == 15;
    default:
        return d.opcode >= O::FusedSubsBcc && d.opcode <= O::ThumbUnrolledCmpLoop;
    }
}

enum : u32 { F_N = 1, F_Z = 2, F_C = 4, F_V = 8, F_NZCV = 15, F_FP = 16, F_TODO = 31 };

u32 leeCondicion(u8 cond) {
    static const u8 t[16] = {F_Z, F_Z, F_C, F_C, F_N, F_N, F_V, F_V, F_C | F_Z, F_C | F_Z, F_N | F_V, F_N | F_V,
                             F_N | F_Z | F_V, F_N | F_Z | F_V, 0, 0};
    return t[cond & 15];
}

bool usaAcarreoDesplazador(const DecodedInst& d) {
    // ¿Puede quedarse con el C de antes?
    if (d.dp.rm == 0xFF)
        return !(d.dp.flags & 1);
    if (d.dp.rs != 0xFF)
        return true;
    return d.dp.shift_imm == 0 && (d.dp.shift_type == ShiftType::LSL);
}
bool esRRX(const DecodedInst& d) {
    return d.dp.rm != 0xFF && d.dp.rs == 0xFF && d.dp.shift_type == ShiftType::ROR && d.dp.shift_imm == 0;
}

// Indicadores que lee (sin la condición) y que escribe
void indicadores(const DecodedInst& d, u32& lee, u32& pone) {
    lee = pone = 0;
    const O o = d.opcode;
    switch (o) {
    case O::And: case O::Eor: case O::Sub: case O::Rsb: case O::Add: case O::Orr: case O::Mov: case O::Bic: case O::Mvn:
        lee = esRRX(d) ? F_C : 0;
        break;
    case O::Adc: case O::Sbc: case O::Rsc:
        lee = F_C;
        break;
    case O::Cmp: case O::Cmn: case O::SubS: case O::RsbS: case O::AddS:
        lee = esRRX(d) ? F_C : 0;
        pone = F_NZCV;
        break;
    case O::AdcS: case O::SbcS: case O::RscS: case O::ThumbAdc: case O::ThumbSbc:
        lee = F_C;
        pone = F_NZCV;
        break;
    case O::Tst: case O::Teq: case O::AndS: case O::EorS: case O::OrrS: case O::MovS: case O::BicS: case O::MvnS:
        lee = usaAcarreoDesplazador(d) || esRRX(d) ? F_C : 0;
        pone = F_N | F_Z | F_C;
        break;
    case O::MulS: case O::MlaS: case O::UmullS: case O::UmlalS: case O::SmullS: case O::SmlalS: case O::ThumbMul:
    case O::ThumbMovImm8: case O::ThumbAnd: case O::ThumbEor: case O::ThumbTst: case O::ThumbOrr: case O::ThumbBic: case O::ThumbMvn:
        pone = F_N | F_Z;
        break;
    case O::ThumbLslImm: case O::ThumbLsrImm: case O::ThumbAsrImm:
        lee = o == O::ThumbLslImm && d.dp.shift_imm == 0 ? F_C : 0;
        pone = F_N | F_Z | F_C;
        break;
    case O::ThumbLslReg: case O::ThumbLsrReg: case O::ThumbAsrReg: case O::ThumbRor:
        lee = F_C;
        pone = F_N | F_Z | F_C;
        break;
    case O::ThumbAddReg3: case O::ThumbSubReg3: case O::ThumbAddImm3: case O::ThumbSubImm3: case O::ThumbCmpImm8: case O::ThumbAddImm8:
    case O::ThumbSubImm8: case O::ThumbNeg: case O::ThumbCmpReg: case O::ThumbCmn: case O::ThumbCmpHi:
        pone = F_NZCV;
        break;
    case O::VcmpS: case O::VcmpD: case O::VcmpzS: case O::VcmpzD:
        pone = F_FP;
        break;
    case O::Vmrs:
        lee = F_FP;
        pone = d.vfp.rt == 15 ? F_NZCV : 0;
        break;
    case O::Vmsr:
        pone = F_FP;
        break;
    default:
        break;
    }
}

constexpr u32 desp(std::size_t x) {
    return static_cast<u32>(x);
}
const u32 E_REGS = desp(offsetof(InterpreterState, regs));
const u32 E_PAGINAS = desp(offsetof(InterpreterState, page_pointers));
const u32 E_VFP = desp(offsetof(InterpreterState, vfp_regs));
const u32 E_FPSCR = desp(offsetof(InterpreterState, fpscr));
const u32 E_FPEXC = desp(offsetof(InterpreterState, fpexc));
const u32 E_OTROS = desp(offsetof(InterpreterState, cpsr_other));
const u32 E_THUMB = desp(offsetof(InterpreterState, thumb_mode));
const u32 E_UPRW = desp(offsetof(InterpreterState, cp15_thread_uprw));
const u32 E_URO = desp(offsetof(InterpreterState, cp15_thread_uro));
const u32 E_FLAGS = desp(offsetof(InterpreterState, lazy_flags));
const u32 E_FOP = E_FLAGS + desp(offsetof(LazyFlags, op));
const u32 E_FR = E_FLAGS + desp(offsetof(LazyFlags, result));
const u32 E_FA = E_FLAGS + desp(offsetof(LazyFlags, operand1));
const u32 E_FB = E_FLAGS + desp(offsetof(LazyFlags, operand2));
const u32 E_FNZCV = E_FLAGS + desp(offsetof(LazyFlags, nzcv));

// Un valor que no cambia: una constante o una variable local de un solo uso
struct Valor {
    bool fijo = true;
    u32 v = 0; // la constante o el número de la local
};

struct Traductor {
    PuchiEspacio::Region* region = nullptr;
    std::vector<PuchiBloque> bloques;
    std::map<u32, int> porClave;

    Codigo c;
    std::vector<u8> locales;
    int locR[16], locS[32];
    int lN, lZ, lC, lV, lFp, lA, lB, lP, lQ, lPc, lL, lTabla, lFuera;
    static constexpr int lEstado = 0, lEntrada = 1, lCiclos = 2;
    u32 usaR = 0, ponR = 0, usaS = 0, ponS = 0;
    bool usaFlags = false, ponFlags = false, usaFp = false;
    int hondo = 0, etqBucle = 0;
    std::vector<int> etqBloque, etqVuelta; // por bloque: etiqueta de su principio y de su bucle
    std::vector<u32> vivos;                // indicadores vivos al entrar en cada bloque
    std::vector<int> cierra;               // último bloque del bucle cerrado que empieza en cada uno, o -1
    std::vector<bool> entrada;             // ¿se puede entrar por él?
    u32 vivosTabla = 0;
    u32 forzada = 0; // clave de un bloque por el que hay que poder entrar
    u32 mascaraTabla = 0, multiplicador = 0;
    int actual = 0;
    bool thumb = false;

    // Locales de quita y pon, que se reutilizan de un bloque a otro
    std::vector<int> reserva[4];
    std::size_t enUso[4] = {0, 0, 0, 0};

    int local(Tipo t) {
        locales.push_back(t);
        return static_cast<int>(locales.size()) + 2; // detrás de los tres parámetros
    }
    int temporal(Tipo t = I32) {
        const int k = I32 - t;
        if (enUso[k] == reserva[k].size())
            reserva[k].push_back(local(t));
        return reserva[k][enUso[k]++];
    }
    void abrir(u8 o, u8 tipo = VACIO) {
        c.op(o);
        c.op(tipo);
        hondo++;
    }
    void sino() {
        c.op(SINO);
    }
    void cerrar() {
        c.op(FIN);
        hondo--;
    }
    // Las etiquetas se guardan como «hondo» justo después de abrirlas
    void br(int etq, u8 o = BR) {
        c.op(o, hondo - etq);
    }

    void get(int l) {
        c.op(LGET, l);
    }
    void set(int l) {
        c.op(LSET, l);
    }
    void tee(int l) {
        c.op(LTEE, l);
    }
    void val(const Valor& x) {
        if (x.fijo)
            c.i32(x.v);
        else
            get(x.v);
    }
    Valor guardarTmp() {
        const int t = temporal();
        set(t);
        return {false, static_cast<u32>(t)};
    }
    Valor cte(u32 v) {
        return {true, v};
    }

    // ---- Registros ----
    u32 tuberia = 0;
    void gr(int r) {
        if (r == 15)
            c.i32(tuberia);
        else {
            usaR |= 1u << r;
            get(locR[r]);
        }
    }
    void pr(int r) {
        if (r == 15)
            set(lPc);
        else {
            ponR |= 1u << r;
            bases[r].vale = false;
            set(locR[r]);
        }
    }
    Valor copia(int r) {
        if (r == 15)
            return cte(tuberia);
        gr(r);
        return guardarTmp();
    }
    void gs(int r) {
        usaS |= 1u << r;
        get(locS[r]);
    }
    void ps(int r) {
        ponS |= 1u << r;
        set(locS[r]);
    }
    void gsBits(int r) {
        gs(r);
        c.op(I_DE_F);
    }
    void psBits(int r) {
        c.op(F_DE_I);
        ps(r);
    }
    void gd(int r) {
        gsBits(r * 2 + 1);
        c.op(EXT_U);
        c.i64(32);
        c.op(SHL64);
        gsBits(r * 2);
        c.op(EXT_U);
        c.op(OR64);
        c.op(D_DE_L);
    }
    void pd(int r) {
        c.op(L_DE_D);
        tee(lL);
        c.op(WRAP);
        psBits(r * 2);
        get(lL);
        c.i64(32);
        c.op(SHR_U64);
        c.op(WRAP);
        psBits(r * 2 + 1);
    }

    // ---- Indicadores ----
    // De dónde sale cada uno. LOCAL: de lN (signo), lZ (cero si Z), lC y lV (0 o 1)
    enum Fuente : u8 { LOCAL, RESTA, SUMA, SUMA3, RES, TMP, REAL };
    struct Pieza {
        Fuente f = LOCAL;
        Valor a, b, r; // RESTA y SUMA: a, b y resultado; RES: r; TMP: r (0 o 1)
        int id = 0;    // de qué operación
        bool doble = false, cero = false; // REAL: comparación de coma flotante, a y b en locales f32 o f64
    };
    Pieza fNZ, fC, fV, fFP;
    int cuentaId = 0;

    void todoLocal() {
        fNZ = fC = fV = fFP = Pieza{};
    }

    void realA(const Pieza& p) {
        get(p.a.v);
    }
    void realB(const Pieza& p) {
        if (!p.cero)
            get(p.b.v);
        else if (p.doble)
            c.f64(0);
        else
            c.f32(0);
    }
    void real(const Pieza& p, u8 opF, u8 opD) {
        realA(p);
        realB(p);
        c.op(p.doble ? opD : opF);
    }
    void bN(const Pieza& p) { // 0 o 1
        switch (p.f) {
        case REAL:
            real(p, FLT, DLT);
            return;
        case LOCAL:
            get(lN);
            break;
        default:
            val(p.r);
            break;
        }
        c.i32(31);
        c.op(SHR_U);
    }
    void bZ(const Pieza& p) {
        switch (p.f) {
        case REAL:
            real(p, FEQ, DEQ);
            return;
        case LOCAL:
            get(lZ);
            c.op(EQZ);
            return;
        case RESTA:
            val(p.a);
            if (p.b.fijo && p.b.v == 0) {
                c.op(EQZ);
                return;
            }
            val(p.b);
            c.op(EQ);
            return;
        default:
            val(p.r);
            c.op(EQZ);
            return;
        }
    }
    void bC(const Pieza& p) {
        switch (p.f) {
        case REAL:
            real(p, FLT, DLT);
            c.op(EQZ);
            return;
        case LOCAL:
            get(lC);
            return;
        case RESTA:
            val(p.a);
            val(p.b);
            c.op(GE_U);
            return;
        case SUMA:
            val(p.r);
            val(p.a);
            c.op(LT_U);
            return;
        case SUMA3: // ((a & b) | ((a | b) & ~r)) >> 31
            val(p.a);
            val(p.b);
            c.op(AND);
            val(p.a);
            val(p.b);
            c.op(OR);
            val(p.r);
            c.i32(~0u);
            c.op(XOR);
            c.op(AND);
            c.op(OR);
            c.i32(31);
            c.op(SHR_U);
            return;
        default:
            val(p.r);
            return;
        }
    }
    void bV(const Pieza& p) {
        switch (p.f) {
        case REAL:
            realA(p);
            realA(p);
            c.op(p.doble ? DNE : FNE);
            if (!p.cero) {
                realB(p);
                realB(p);
                c.op(p.doble ? DNE : FNE);
                c.op(OR);
            }
            return;
        case LOCAL:
            get(lV);
            return;
        case RESTA:
            val(p.a);
            val(p.b);
            c.op(XOR);
            val(p.a);
            val(p.r);
            c.op(XOR);
            break;
        case SUMA:
        case SUMA3:
            val(p.a);
            val(p.r);
            c.op(XOR);
            val(p.b);
            val(p.r);
            c.op(XOR);
            break;
        default:
            val(p.r);
            return;
        }
        c.op(AND);
        c.i32(31);
        c.op(SHR_U);
    }
    // Deja en la pila si se cumple la condición
    void condicion(u8 cond) {
        const bool misma = fNZ.id && fNZ.id == fC.id && fNZ.id == fV.id;
        if (misma && fNZ.f == RESTA) {
            static const u8 ops[14] = {EQ, NE, GE_U, LT_U, 0, 0, 0, 0, GT_U, LE_U, GE_S, LT_S, GT_S, LE_S};
            if (ops[cond]) {
                val(fNZ.a);
                if (cond < 2 && fNZ.b.fijo && fNZ.b.v == 0) {
                    c.op(EQZ);
                    if (cond == 1)
                        c.op(EQZ);
                    return;
                }
                val(fNZ.b);
                c.op(ops[cond]);
                return;
            }
        }
        if (misma && fNZ.f == REAL) {
            switch (cond) {
            case 0x0: real(fNZ, FEQ, DEQ); return;
            case 0x1: real(fNZ, FNE, DNE); return;
            case 0x2: case 0x5: real(fNZ, FLT, DLT); c.op(EQZ); return;
            case 0x3: case 0x4: real(fNZ, FLT, DLT); return;
            case 0x8: real(fNZ, FLE, DLE); c.op(EQZ); return;
            case 0x9: real(fNZ, FLE, DLE); return;
            case 0xA: real(fNZ, FGE, DGE); return;
            case 0xB: real(fNZ, FGE, DGE); c.op(EQZ); return;
            case 0xC: real(fNZ, FGT, DGT); return;
            case 0xD: real(fNZ, FGT, DGT); c.op(EQZ); return;
            default: break;
            }
        }
        switch (cond) {
        case 0x0: bZ(fNZ); break;
        case 0x1: bZ(fNZ); c.op(EQZ); break;
        case 0x2: bC(fC); break;
        case 0x3: bC(fC); c.op(EQZ); break;
        case 0x4: bN(fNZ); break;
        case 0x5: bN(fNZ); c.op(EQZ); break;
        case 0x6: bV(fV); break;
        case 0x7: bV(fV); c.op(EQZ); break;
        case 0x8: bC(fC); bZ(fNZ); c.op(EQZ); c.op(AND); break;
        case 0x9: bC(fC); bZ(fNZ); c.op(EQZ); c.op(AND); c.op(EQZ); break;
        case 0xA: bN(fNZ); bV(fV); c.op(EQ); break;
        case 0xB: bN(fNZ); bV(fV); c.op(NE); break;
        case 0xC: bN(fNZ); bV(fV); c.op(EQ); bZ(fNZ); c.op(EQZ); c.op(AND); break;
        case 0xD: bN(fNZ); bV(fV); c.op(NE); bZ(fNZ); c.op(OR); break;
        default: c.i32(1); break;
        }
    }
    void bitsFp(const Pieza& p) { // los cuatro bits de arriba de FPSCR tras una comparación
        // sin orden 3, igual 6, menor 8, mayor 2
        c.i32(0x80000000);
        c.i32(0x60000000);
        c.i32(0x20000000);
        c.i32(0x30000000);
        real(p, FGT, DGT);
        c.op(SELECT);
        real(p, FEQ, DEQ);
        c.op(SELECT);
        real(p, FLT, DLT);
        c.op(SELECT);
    }
    // Pasa a las locales los que se piden
    void asentar(u32 que) {
        if ((que & (F_N | F_Z)) && fNZ.f != LOCAL) {
            if (fNZ.f == REAL) {
                bN(fNZ);
                c.i32(31);
                c.op(SHL);
                set(lN);
                bZ(fNZ);
                c.op(EQZ);
                set(lZ);
            } else {
                val(fNZ.r);
                tee(lN);
                set(lZ);
            }
            fNZ = Pieza{};
        }
        if ((que & F_C) && fC.f != LOCAL) {
            bC(fC);
            set(lC);
            fC = Pieza{};
        }
        if ((que & F_V) && fV.f != LOCAL) {
            bV(fV);
            set(lV);
            fV = Pieza{};
        }
        if ((que & F_FP) && fFP.f != LOCAL) {
            get(lFp);
            c.i32(0x0FFFFFFF);
            c.op(AND);
            bitsFp(fFP);
            c.op(OR);
            set(lFp);
            fFP = Pieza{};
        }
        ponFlags = true;
    }
    // Guarda los indicadores en el estado de FastInterp, sin cambiar lo que se sabe de ellos
    void guardarFlags() {
        if (usaFlags || fNZ.f != LOCAL || fC.f != LOCAL || fV.f != LOCAL) {
            if (fNZ.id && fNZ.id == fC.id && fNZ.id == fV.id && (fNZ.f == RESTA || fNZ.f == SUMA)) {
                get(lEstado);
                c.i32(static_cast<u32>(fNZ.f == RESTA ? FlagOp::Cmp : FlagOp::Cmn));
                c.mem(E8, 0, E_FOP);
                get(lEstado);
                val(fNZ.r);
                c.mem(E32, 2, E_FR);
                get(lEstado);
                val(fNZ.a);
                c.mem(E32, 2, E_FA);
                get(lEstado);
                val(fNZ.b);
                c.mem(E32, 2, E_FB);
            } else {
                get(lEstado);
                c.i32(0);
                c.mem(E8, 0, E_FOP);
                get(lEstado);
                bN(fNZ);
                c.i32(31);
                c.op(SHL);
                bZ(fNZ);
                c.i32(30);
                c.op(SHL);
                c.op(OR);
                bC(fC);
                c.i32(29);
                c.op(SHL);
                c.op(OR);
                bV(fV);
                c.i32(28);
                c.op(SHL);
                c.op(OR);
                c.mem(E32, 2, E_FNZCV);
            }
        }
        if (usaFp && fFP.f != LOCAL) {
            get(lFp);
            c.i32(0x0FFFFFFF);
            c.op(AND);
            bitsFp(fFP);
            c.op(OR);
            set(lFp);
            // las dos ramas siguientes no pueden contar con ello: fFP sigue valiendo lo mismo
        }
    }

    // Al poner indicadores. En una instrucción con condición van a las locales al momento
    bool condicional = false;
    void trasPoner(u32 que) {
        if (condicional)
            asentar(que);
    }
    void ponerResta(Valor a, Valor b, Valor r) {
        const int id = ++cuentaId;
        fNZ = fC = fV = Pieza{RESTA, a, b, r, id};
        trasPoner(F_NZCV);
    }
    void ponerSuma(Valor a, Valor b, Valor r) {
        const int id = ++cuentaId;
        fNZ = fC = fV = Pieza{SUMA, a, b, r, id};
        trasPoner(F_NZCV);
    }
    void ponerSuma3(Valor a, Valor b, Valor r) {
        const int id = ++cuentaId;
        fNZ = Pieza{RES, a, b, r, id};
        fC = fV = Pieza{SUMA3, a, b, r, id};
        trasPoner(F_NZCV);
    }
    void ponerNZ(Valor r) {
        fNZ = Pieza{RES, {}, {}, r, ++cuentaId};
        trasPoner(F_N | F_Z);
    }
    void ponerC(Valor v) {
        fC = Pieza{TMP, {}, {}, v, ++cuentaId};
        trasPoner(F_C);
    }

    // ---- Memoria ----
    // Con la dirección en la pila. pagina(): deja el puntero de la página en lP y la dirección en lA. La tabla va sumada y no en
    // el desplazamiento: Safari comprueba aparte los de más de 8 MB, con cinco o seis instrucciones más en cada acceso
    void pagina() {
        tee(lA);
        c.i32(12);
        c.op(SHR_U);
        c.i32(2);
        c.op(SHL);
        get(lTabla);
        c.op(ADD);
        c.mem(L32, 2, 0);
        tee(lP);
    }
    // Lo que no es memoria corriente (páginas que vigila la tarjeta gráfica, registros) no se puede hacer aquí (v0.190.0). Hasta la
    // v0.189.0 se llamaba a una función en medio, y con una llamada, aunque no se haga casi nunca, el compilador final de
    // Safari guarda en la pila casi todos los registros. Ahora la región se deja en esa instrucción y la hace el intérprete.
    // Las que salen a menudo (`PuchiEspacio::salida`) se rehacen con la llamada de antes
    const std::unordered_set<u32>* lentas = nullptr;
    u32 esta = 0, resto = 0; // la clave de la instrucción y los ciclos del bloque desde ella
    bool lenta = false, comprobada = false;
    void fuera() { // con «no se puede» en la pila
        abrir(SI);
        const Pieza guarda[4] = {fNZ, fC, fV, fFP};
        // Devolver los ciclos y avisar se hacen una sola vez, al final de la función: hay una de estas salidas en cada acceso
        c.i32(resto + 1);
        set(lFuera);
        aPcFijo(esta);
        salir();
        fNZ = guarda[0];
        fC = guarda[1];
        fV = guarda[2];
        fFP = guarda[3];
        cerrar();
    }
    void comprobar() { // con la dirección en la pila
        pagina();
        c.op(EQZ);
        fuera();
    }
    void comprobarVarias(int palabras) { // y se queda en lB
        tee(lB);
        pagina();
        c.op(EQZ);
        get(lB);
        get(lB);
        c.i32(palabras * 4 - 4);
        c.op(ADD);
        c.op(XOR);
        c.i32(12);
        c.op(SHR_U);
        c.op(OR);
        fuera();
        enPagina();
        set(lP);
    }
    void enPagina() {
        get(lP);
        get(lA);
        c.i32(0xFFF);
        c.op(AND);
        c.op(ADD);
    }
    // Deja el valor en la pila
    void leer(u8 op, int alin, int ayuda) {
        if (!lenta) {
            if (!comprobada)
                comprobar();
            enPagina();
            c.mem(op, 0, 0);
            return;
        }
        pagina();
        abrir(SI, I32);
        enPagina();
        c.mem(op, 0, 0);
        sino();
        get(lA);
        c.op(CALL, ayuda);
        if (op == L8S)
            c.op(EXT8);
        if (op == L16S)
            c.op(EXT16);
        cerrar();
        (void)alin;
    }
    void leerF() {
        if (!lenta) {
            comprobar();
            enPagina();
            c.mem(LF32, 0, 0);
            return;
        }
        pagina();
        abrir(SI, F32);
        enPagina();
        c.mem(LF32, 0, 0);
        sino();
        get(lA);
        c.op(CALL, H_L32);
        c.op(F_DE_I);
        cerrar();
    }
    // Dirección en la pila; el valor lo pone la función
    template <typename F>
    void escribir(u8 op, int ayuda, F valor) {
        if (!lenta) {
            if (!comprobada)
                comprobar();
            enPagina();
            valor();
            c.mem(op, 0, 0);
            return;
        }
        pagina();
        abrir(SI);
        enPagina();
        valor();
        c.mem(op, 0, 0);
        sino();
        get(lA);
        valor();
        c.op(CALL, ayuda);
        cerrar();
    }
    // Varias palabras seguidas desde lB. una(i, rapido): con la dirección en la pila si se lee o se escribe
    template <typename R, typename L>
    void serie(int palabras, R rapido, L lento) {
        // en la pila, la dirección
        if (!lenta) {
            if (!comprobada)
                comprobarVarias(palabras);
            for (int i = 0; i < palabras; i++)
                rapido(i);
            return;
        }
        tee(lB);
        pagina();
        c.op(EQZ);
        get(lB);
        get(lB);
        c.i32(palabras * 4 - 4);
        c.op(ADD);
        c.op(XOR);
        c.i32(12);
        c.op(SHR_U);
        c.op(OR);
        c.op(EQZ);
        abrir(SI);
        enPagina();
        set(lP);
        for (int i = 0; i < palabras; i++)
            rapido(i);
        sino();
        for (int i = 0; i < palabras; i++)
            lento(i);
        cerrar();
    }

    // ---- Una comprobación por base (v0.198.0) ----
    // Los accesos seguidos de un bloque con la misma base y desplazamientos fijos cercanos (los campos de una estructura, la pila)
    // se comprueban juntos en el primero, que deja dónde están en la memoria del iPhone; los demás son una sola instrucción.
    // Vale hasta que cambia la base. Qué accesos van juntos se mira antes (`mirarBases`) y es solo una pista: lo que decide es
    // `bases`, que apunta lo comprobado, y `pr`, que lo olvida
    struct Base {
        bool vale = false;
        int local = 0;
        s32 desde = 0, hasta = 0; // desplazamientos, sin contar el último
    };
    Base bases[16]; // la 15, para las constantes que van con el código: la página entera
    u32 paginaFija = 0;
    struct Junta {
        s32 desde, hasta;
        int nivel; // 0: en la misma página. 1: en páginas seguidas también en la memoria del iPhone
    };
    std::map<u32, Junta> juntas; // por la clave de la primera
    const std::unordered_map<u32, u8>* nivelJunta = nullptr;
    std::unordered_set<u32>* cabezas = nullptr;

    // El registro base y los bytes de un acceso con desplazamiento fijo que no cambia la base
    static bool accesoFijo(const DecodedInst& d, int& rn, s32& desde, s32& bytes) {
        switch (d.opcode) {
        case O::Ldr: case O::LdrImm: case O::Str: case O::StrImm: bytes = 4; break;
        case O::LdrB: case O::LdrBImm: case O::StrB: case O::StrBImm: case O::LdrSB: bytes = 1; break;
        case O::LdrH: case O::LdrHImm: case O::StrH: case O::StrHImm: case O::LdrSH: bytes = 2; break;
        case O::VldrS: case O::VstrS: case O::VldrD: case O::VstrD:
            bytes = d.opcode == O::VldrS || d.opcode == O::VstrS ? 4 : 8;
            rn = d.vfp.rn;
            desde = static_cast<s32>(d.vfp.offset);
            return true;
        default:
            return false;
        }
        rn = d.ls.rn;
        desde = d.ls.offset;
        return d.ls.rm == 0xFF && d.ls.mode == AddrMode::Offset;
    }
    // ¿Deja otra cosa en rn? Solo para acertar con las que van juntas
    static bool cambiaBase(const DecodedInst& d, int rn) {
        switch (d.opcode) {
        case O::Str: case O::StrImm: case O::StrB: case O::StrBImm: case O::StrH: case O::StrHImm: case O::Strd:
            return d.ls.rn == rn && d.ls.mode != AddrMode::Offset;
        case O::Ldr: case O::LdrImm: case O::LdrB: case O::LdrBImm: case O::LdrH: case O::LdrHImm: case O::LdrSB: case O::LdrSH:
            return d.rd == rn || (d.ls.rn == rn && d.ls.mode != AddrMode::Offset);
        case O::Ldrd:
            return d.rd == rn || d.ls.rt2 == rn || (d.ls.rn == rn && d.ls.mode != AddrMode::Offset);
        case O::ThumbPush: case O::ThumbPop:
            return rn == 13 || (d.opcode == O::ThumbPop && ((d.lsm.reg_list >> rn) & 1));
        case O::Ldm: case O::ThumbLdmia:
            return ((d.lsm.reg_list >> rn) & 1) || (d.lsm.rn == rn && (d.opcode == O::ThumbLdmia || (d.lsm.flags & 1)));
        case O::Stm: case O::ThumbStmia:
            return d.lsm.rn == rn && (d.opcode == O::ThumbStmia || (d.lsm.flags & 1));
        case O::VldrS: case O::VstrS: case O::VldrD: case O::VstrD:
            return false;
        case O::VldmS: case O::VstmS: case O::VldmD: case O::VstmD:
            return d.vfp.rn == rn && (d.vfp.flags & 1);
        default:
            return d.rd == rn;
        }
    }
    void mirarBases(const PuchiBloque& b) {
        juntas.clear();
        if (!puchiAjustes[6] || !puchiAjustes[5])
            return;
        const std::size_t n = b.ins.size();
        std::vector<bool> vista(n, false);
        for (std::size_t k = 0; k < n; k++) {
            int rn, otra;
            s32 d, bytes;
            const u32 mia = b.ins[k].pc | (b.clave & 1);
            if (vista[k] || conCondicion(b.ins[k].d) || !accesoFijo(b.ins[k].d, rn, d, bytes) || rn == 15 || (lentas && lentas->count(mia)))
                continue;
            Junta j{d, d + bytes, 0};
            int cuantas = 1;
            std::vector<std::size_t> suyas;
            if (nivelJunta) {
                const auto it = nivelJunta->find(mia);
                if (it != nivelJunta->end())
                    j.nivel = it->second;
            }
            for (std::size_t m = k; m < n; m++) {
                if (m > k && accesoFijo(b.ins[m].d, otra, d, bytes) && otra == rn && !(lentas && lentas->count(b.ins[m].pc | (b.clave & 1)))) {
                    const s32 desde = std::min(j.desde, d), hasta = std::max(j.hasta, d + bytes);
                    if (hasta - desde <= 1024) {
                        j.desde = desde;
                        j.hasta = hasta;
                        cuantas += conCondicion(b.ins[m].d) ? 0 : 1;
                        suyas.push_back(m);
                    }
                }
                if (cambiaBase(b.ins[m].d, rn))
                    break;
            }
            if (cuantas < 2 + j.nivel)
                continue;
            for (std::size_t m : suyas)
                vista[m] = true;
            juntas[mia] = j;
        }
    }
    // Deja en la pila dónde está [rn + d] y en `mas` lo que falta por sumar; false si va por el camino de siempre
    bool porBase(int rn, s32 d, s32 bytes, u32& mas) {
        if (rn == 15) {
            // Una constante que va con el código: se sabe la página
            const u32 dir = tuberia + static_cast<u32>(d);
            if (lenta || !puchiAjustes[6] || (dir & 0xFFF) + static_cast<u32>(bytes) > 0x1000)
                return false;
            Base& b = bases[15];
            if (!b.vale || paginaFija != dir >> 12) {
                const int l = temporal();
                get(lTabla);
                c.mem(L32, 2, (dir >> 12) * 4);
                tee(l);
                c.op(EQZ);
                fuera();
                if (condicional) {
                    get(l);
                    mas = dir & 0xFFF;
                    return true;
                }
                b = {true, l, 0, 0x1000};
                paginaFija = dir >> 12;
            }
            get(b.local);
            mas = dir & 0xFFF;
            return true;
        }
        Base& b = bases[rn];
        if (!b.vale || d < b.desde || d + bytes > b.hasta) {
            const auto it = juntas.find(esta);
            if (lenta || condicional || it == juntas.end())
                return false;
            const Junta& j = it->second;
            const int l = temporal(), alto = temporal();
            const auto suma = [&](s32 n) {
                gr(rn);
                if (n) {
                    c.i32(static_cast<u32>(n));
                    c.op(ADD);
                }
            };
            if (cabezas)
                cabezas->insert(esta);
            if (j.nivel == 0) {
                suma(j.desde);
                tee(l);
                pagina();
                c.op(EQZ);
                suma(j.hasta - 1);
                get(l);
                c.op(XOR);
                c.i32(12);
                c.op(SHR_U);
                c.op(OR);
                fuera();
                enPagina();
                set(l);
            } else {
                suma(j.hasta - 1);
                pagina();
                c.op(DROP);
                enPagina();
                set(alto);
                suma(j.desde);
                pagina();
                c.op(EQZ);
                get(alto);
                enPagina();
                tee(l);
                c.op(SUB);
                c.i32(static_cast<u32>(j.hasta - 1 - j.desde));
                c.op(NE);
                c.op(OR);
                fuera();
            }
            b = {true, l, j.desde, j.hasta};
        }
        get(b.local);
        mas = static_cast<u32>(d - b.desde);
        return true;
    }
    void olvidarBases() {
        for (Base& b : bases)
            b.vale = false;
    }

    // ---- Operandos ----
    void desplazarFijo(ShiftType t, u8 n) { // con el valor en la pila
        switch (t) {
        case ShiftType::LSL:
            if (n) {
                c.i32(n);
                c.op(SHL);
            }
            break;
        case ShiftType::LSR:
            if (n == 0) {
                c.op(DROP);
                c.i32(0);
            } else {
                c.i32(n);
                c.op(SHR_U);
            }
            break;
        case ShiftType::ASR:
            c.i32(n == 0 ? 31 : n);
            c.op(SHR_S);
            break;
        case ShiftType::ROR:
            if (n == 0) { // RRX
                c.i32(1);
                c.op(SHR_U);
                bC(fC);
                c.i32(31);
                c.op(SHL);
                c.op(OR);
            } else {
                c.i32(n);
                c.op(ROTR);
            }
            break;
        }
    }
    void bit(int r, int n) {
        gr(r);
        if (n) {
            c.i32(n);
            c.op(SHR_U);
        }
        if (n != 31) {
            c.i32(1);
            c.op(AND);
        }
    }
    // El segundo operando, como valor que no cambia. Con acarreo, pone C (acarreoPend, que se aplica después)
    bool hayC = false;
    Valor nuevoC;
    Valor op2(const DecodedInst& d, bool conAcarreo) {
        hayC = false;
        if (d.dp.rm == 0xFF) {
            if (conAcarreo && (d.dp.flags & 1)) {
                hayC = true;
                nuevoC = cte(((d.dp.imm >> 31) ^ (d.dp.flags >> 1)) & 1);
            }
            return cte(d.dp.imm);
        }
        const int rm = d.dp.rm;
        if (d.dp.rs == 0xFF) {
            const u8 n = d.dp.shift_imm;
            const ShiftType t = d.dp.shift_type;
            if (conAcarreo) {
                int cual = -1;
                if (t == ShiftType::LSL)
                    cual = n ? 32 - n : -1;
                else if (t == ShiftType::ROR)
                    cual = n ? n - 1 : 0;
                else
                    cual = n ? n - 1 : 31;
                if (cual >= 0) {
                    bit(rm, cual);
                    nuevoC = guardarTmp();
                    hayC = true;
                }
            }
            if (t == ShiftType::LSL && n == 0)
                return copia(rm);
            gr(rm);
            desplazarFijo(t, n);
            return guardarTmp();
        }
        return porRegistro(d.dp.shift_type, copia(rm), copia(d.dp.rs), conAcarreo);
    }
    Valor porRegistro(ShiftType t, Valor v, Valor rs, bool conAcarreo) {
        val(rs);
        c.i32(0xFF);
        c.op(AND);
        const Valor n = guardarTmp();
        Valor r;
        switch (t) {
        case ShiftType::LSL:
        case ShiftType::LSR:
            val(v);
            val(n);
            c.op(t == ShiftType::LSL ? SHL : SHR_U);
            c.i32(0);
            val(n);
            c.i32(32);
            c.op(LT_U);
            c.op(SELECT);
            r = guardarTmp();
            break;
        case ShiftType::ASR:
            val(v);
            val(n);
            c.i32(31);
            val(n);
            c.i32(31);
            c.op(LT_U);
            c.op(SELECT);
            c.op(SHR_S);
            r = guardarTmp();
            break;
        default:
            val(v);
            val(n);
            c.op(ROTR);
            r = guardarTmp();
            break;
        }
        if (conAcarreo) {
            switch (t) {
            case ShiftType::LSL: // bit 32 - n, hasta 32
                val(v);
                c.i32(32);
                val(n);
                c.op(SUB);
                c.op(SHR_U);
                c.i32(1);
                c.op(AND);
                c.i32(0);
                val(n);
                c.i32(32);
                c.op(LE_U);
                c.op(SELECT);
                break;
            case ShiftType::LSR:
                val(v);
                val(n);
                c.i32(1);
                c.op(SUB);
                c.op(SHR_U);
                c.i32(1);
                c.op(AND);
                c.i32(0);
                val(n);
                c.i32(32);
                c.op(LE_U);
                c.op(SELECT);
                break;
            case ShiftType::ASR:
                val(v);
                val(n);
                c.i32(1);
                c.op(SUB);
                c.i32(31);
                val(n);
                c.i32(32);
                c.op(LE_U);
                c.op(SELECT);
                c.op(SHR_U);
                c.i32(1);
                c.op(AND);
                break;
            default:
                val(r);
                c.i32(31);
                c.op(SHR_U);
                break;
            }
            bC(fC);
            val(n);
            c.op(SELECT);
            nuevoC = guardarTmp();
            hayC = true;
        }
        return r;
    }

    // ---- Salidas y saltos ----
    void aPcFijo(u32 k) {
        c.i32(k);
        set(lPc);
    }
    // Sale de la región hacia lPc (una clave)
    void salir() {
        guardarFlags();
        br(1);
    }
    void sinTiempo(u32 k) { // si se ha acabado el tramo, sale antes de saltar
        get(lCiclos);
        c.i32(0);
        c.op(LE_S);
        abrir(SI);
        aPcFijo(k);
        salir();
        cerrar();
    }
    // Salto a una clave conocida (siempre acaba en br)
    void saltar(u32 k) {
        const auto it = porClave.find(k);
        if (it == porClave.end()) {
            aPcFijo(k);
            salir();
            return;
        }
        const int j = it->second;
        if (j <= actual)
            sinTiempo(k);
        const Pieza guarda[4] = {fNZ, fC, fV, fFP};
        asentar(vivos[j]);
        if (j > actual && etqBloque[j] > 0)
            br(etqBloque[j]);
        else if (j <= actual && etqVuelta[j] > 0)
            br(etqVuelta[j]);
        else {
            c.i32(j);
            set(lEntrada);
            br(etqBucle);
        }
        fNZ = guarda[0];
        fC = guarda[1];
        fV = guarda[2];
        fFP = guarda[3];
    }
    // Salto a la clave que hay en lPc
    void saltarPorTabla() {
        if (mascaraTabla) {
            const Pieza guarda[4] = {fNZ, fC, fV, fFP};
            get(lPc);
            c.i32(multiplicador);
            c.op(MUL);
            c.i32(32 - std::popcount(mascaraTabla));
            c.op(SHR_U);
            c.i32(3);
            c.op(SHL);
            region->arreglos.push_back({static_cast<u32>(c.b.size()) + 1, 0});
            c.i32Fijo(dirTabla);
            c.op(ADD);
            tee(lA);
            c.mem(L32, 2, 0);
            get(lPc);
            c.op(EQ);
            get(lCiclos);
            c.i32(0);
            c.op(GT_S);
            c.op(AND);
            abrir(SI);
            asentar(vivosTabla);
            get(lA);
            c.mem(L32, 2, 4);
            set(lEntrada);
            br(etqBucle);
            cerrar();
            fNZ = guarda[0];
            fC = guarda[1];
            fV = guarda[2];
            fFP = guarda[3];
        }
        salir();
    }
    u32 dirTabla = 0;

    bool entero(const PuchiInstr& i);
    bool vfp(const PuchiInstr& i);
    void cargaGuarda(const PuchiInstr& i, u8 op, int ayuda, bool guarda);
    void paso(const PuchiInstr& i);
    // Devuelve false si detrás no sigue nada
    bool instruccion(const PuchiInstr& i);
    void terminal(const PuchiInstr& i);
    void bloque(int i);
    void rango(int desde, int hasta, bool esBucle);
    void usos();
    void vida();
    void bucles();
    void hacerTabla();
    Codigo funcion();
};

void Traductor::cargaGuarda(const PuchiInstr& i, u8 op, int ayuda, bool guarda) {
    const DecodedInst& d = i.d;
    const int rn = d.ls.rn;
    {
        int base;
        s32 desde, bytes;
        u32 mas;
        if (accesoFijo(d, base, desde, bytes) && porBase(base, desde, bytes, mas)) {
            if (guarda) {
                gr(d.rd);
                c.mem(op, 0, mas);
            } else {
                c.mem(op, 0, mas);
                pr(d.rd);
            }
            return;
        }
    }
    // La dirección se queda en una temporal: la base puede cambiar antes del acceso
    Valor efectiva;
    const bool par = d.opcode == O::Ldrd || d.opcode == O::Strd;
    if (d.ls.rm == 0xFF && d.ls.mode == AddrMode::Offset) {
        gr(rn);
        if (d.ls.offset) {
            c.i32(static_cast<u32>(d.ls.offset));
            c.op(ADD);
        }
        if (par)
            efectiva = guardarTmp();
    } else {
        auto desplazamiento = [&] {
            if (d.ls.rm == 0xFF) {
                c.i32(static_cast<u32>(d.ls.offset));
                return ADD;
            }
            gr(d.ls.rm);
            // Las de media palabra y las de dos no llevan desplazamiento
            switch (d.opcode) {
            case O::Ldr: case O::LdrB: case O::Str: case O::StrB:
                desplazarFijo(d.ls.shift_type, d.ls.shift_imm);
                break;
            default:
                break;
            }
            return (d.ls.flags & 1) ? ADD : SUB;
        };
        // Si hay que salir, los registros tienen que estar como antes de la instrucción
        const auto antesDeCambiar = [&] {
            if (lenta)
                return;
            val(efectiva);
            if (par)
                comprobarVarias(2);
            else
                comprobar();
            comprobada = true;
        };
        gr(rn);
        if (d.ls.mode == AddrMode::PostIndex) {
            efectiva = guardarTmp();
            antesDeCambiar();
            val(efectiva);
            c.op(desplazamiento());
            pr(rn);
        } else {
            c.op(desplazamiento());
            if (d.ls.mode == AddrMode::PreIndex) {
                efectiva = guardarTmp();
                antesDeCambiar();
                val(efectiva);
                pr(rn);
            } else if (par)
                efectiva = guardarTmp();
        }
        if (!efectiva.fijo && !par && !comprobada)
            val(efectiva);
    }
    if (par) {
        const int otro = d.ls.rt2;
        if (!comprobada)
            val(efectiva);
        serie(2,
              [&](int k) {
                  if (guarda) {
                      get(lP);
                      gr(k ? otro : d.rd);
                      c.mem(E32, 0, 4 * k);
                  } else {
                      get(lP);
                      c.mem(L32, 0, 4 * k);
                      pr(k ? otro : d.rd);
                  }
              },
              [&](int k) {
                  val(efectiva);
                  if (k) {
                      c.i32(4);
                      c.op(ADD);
                  }
                  if (guarda) {
                      gr(k ? otro : d.rd);
                      c.op(CALL, H_E32);
                  } else {
                      c.op(CALL, H_L32);
                      pr(k ? otro : d.rd);
                  }
              });
        return;
    }
    if (guarda)
        escribir(op, ayuda, [&] { gr(d.rd); });
    else {
        leer(op, 0, ayuda);
        pr(d.rd);
    }
}

void Traductor::paso(const PuchiInstr& i) {
    auto b = std::make_unique<BasicBlock>();
    std::memset(static_cast<void*>(b.get()), 0, sizeof(BasicBlock));
    int n = 0;
    DecodedInst d = i.d;
    d.cond = 0xE;
    if (d.dp.rn == 15 || d.dp.rm == 15 || d.rd == 15) {
        b->instructions[n].opcode = O::PcSetup;
        b->instructions[n].cond = 0xE;
        b->instructions[n++].imm32 = i.tuberia;
    }
    b->instructions[n++] = d;
    b->instructions[n].opcode = O::Invalid;
    b->instructions[n].cond = 0xE;
    b->inst_count = n + 1;
    b->start_pc = b->end_pc = 1; // no es la dirección de ningún bloque
    b->SetHot();
    std::vector<int> rs = {d.dp.rn, d.dp.rm, d.rd};
    if (d.opcode == O::Usada8)
        rs.push_back(d.dp.imm & 15);
    if (d.opcode == O::Strexd)
        rs.push_back(d.dp.rm + 1);
    if (d.opcode == O::Ldrexd)
        rs.push_back(d.rd + 1);
    std::sort(rs.begin(), rs.end());
    rs.erase(std::unique(rs.begin(), rs.end()), rs.end());
    for (int r : rs)
        if (r < 15) {
            get(lEstado);
            gr(r);
            c.mem(E32, 2, E_REGS + 4 * r);
        }
    get(lEstado);
    region->arreglos.push_back({static_cast<u32>(c.b.size()) + 1, static_cast<u32>(region->pasos.size()) + 1});
    c.i32Fijo(static_cast<u32>(reinterpret_cast<uintptr_t>(b.get())));
    c.op(CALL, H_PASO);
    for (int r : {static_cast<int>(d.rd), d.opcode == O::Ldrexd ? d.rd + 1 : 15})
        if (r < 15) {
            get(lEstado);
            c.mem(L32, 2, E_REGS + 4 * r);
            pr(r);
        }
    region->pasos.push_back(std::move(b));
}

// ---- Enteros ----

bool Traductor::entero(const PuchiInstr& i) {
    const DecodedInst& d = i.d;
    const O o = d.opcode;
    auto ponerQ = [&] { // con 0 o 1 en la pila
        abrir(SI);
        get(lEstado);
        get(lEstado);
        c.mem(L32, 2, E_OTROS);
        c.i32(1u << 27);
        c.op(OR);
        c.mem(E32, 2, E_OTROS);
        cerrar();
    };
    auto girado = [&](int r, u32 n) {
        gr(r);
        if (n & 31) {
            c.i32(n & 31);
            c.op(ROTR);
        }
    };
    // Aritmética con indicadores a partir de dos valores que no cambian
    auto suma = [&](Valor a, Valor b, int rd) {
        val(a);
        val(b);
        c.op(ADD);
        const Valor r = guardarTmp();
        if (rd >= 0) {
            val(r);
            pr(rd);
        }
        ponerSuma(a, b, r);
    };
    auto resta = [&](Valor a, Valor b, int rd) {
        val(a);
        val(b);
        c.op(SUB);
        const Valor r = guardarTmp();
        if (rd >= 0) {
            val(r);
            pr(rd);
        }
        ponerResta(a, b, r);
    };
    auto suma3 = [&](Valor a, Valor b, int rd) { // a + b + C
        val(a);
        val(b);
        c.op(ADD);
        bC(fC);
        c.op(ADD);
        const Valor r = guardarTmp();
        val(r);
        pr(rd);
        ponerSuma3(a, b, r);
    };
    auto negado = [&](Valor v) {
        if (v.fijo)
            return cte(~v.v);
        val(v);
        c.i32(~0u);
        c.op(XOR);
        return guardarTmp();
    };
    auto logica = [&](int rd) { // con el resultado en la pila y hayC, nuevoC puestos
        const Valor r = guardarTmp();
        if (rd >= 0) {
            val(r);
            pr(rd);
        }
        ponerNZ(r);
        if (hayC)
            ponerC(nuevoC);
    };
    auto media = [&](int r, bool alta) {
        gr(r);
        if (alta) {
            c.i32(16);
            c.op(SHR_S);
        } else
            c.op(EXT16);
    };

    switch (o) {
    case O::Nop:
        return true;
    // ---- Aritmética y lógica sin indicadores ----
    case O::And: case O::Eor: case O::Sub: case O::Rsb: case O::Add: case O::Adc: case O::Sbc: case O::Rsc:
    case O::Orr: case O::Mov: case O::Bic: case O::Mvn: {
        // Con el segundo operando sencillo, sin copias
        const bool sencillo = d.dp.rm == 0xFF || d.dp.rs == 0xFF;
        Valor b;
        if (!sencillo)
            b = op2(d, false);
        auto segundo = [&] {
            if (d.dp.rm == 0xFF)
                c.i32(d.dp.imm);
            else if (sencillo) {
                gr(d.dp.rm);
                desplazarFijo(d.dp.shift_type, d.dp.shift_imm);
            } else
                val(b);
        };
        switch (o) {
        case O::Mov: segundo(); break;
        case O::Mvn: segundo(); c.i32(~0u); c.op(XOR); break;
        case O::And: gr(d.dp.rn); segundo(); c.op(AND); break;
        case O::Eor: gr(d.dp.rn); segundo(); c.op(XOR); break;
        case O::Orr: gr(d.dp.rn); segundo(); c.op(OR); break;
        case O::Bic: gr(d.dp.rn); segundo(); c.i32(~0u); c.op(XOR); c.op(AND); break;
        case O::Add: gr(d.dp.rn); segundo(); c.op(ADD); break;
        case O::Sub: gr(d.dp.rn); segundo(); c.op(SUB); break;
        case O::Rsb: segundo(); gr(d.dp.rn); c.op(SUB); break;
        case O::Adc: gr(d.dp.rn); segundo(); c.op(ADD); bC(fC); c.op(ADD); break;
        case O::Sbc: gr(d.dp.rn); segundo(); c.op(SUB); bC(fC); c.op(EQZ); c.op(SUB); break;
        default: segundo(); gr(d.dp.rn); c.op(SUB); bC(fC); c.op(EQZ); c.op(SUB); break;
        }
        pr(d.rd);
        return true;
    }
    // ---- Con indicadores ----
    case O::Cmp: case O::SubS: {
        const Valor b = op2(d, false);
        resta(copia(d.dp.rn), b, o == O::Cmp ? -1 : d.rd);
        return true;
    }
    case O::Cmn: case O::AddS: {
        const Valor b = op2(d, false);
        suma(copia(d.dp.rn), b, o == O::Cmn ? -1 : d.rd);
        return true;
    }
    case O::RsbS: {
        const Valor b = op2(d, false);
        resta(b, copia(d.dp.rn), d.rd);
        return true;
    }
    case O::AdcS: {
        const Valor b = op2(d, false);
        suma3(copia(d.dp.rn), b, d.rd);
        return true;
    }
    case O::SbcS: {
        const Valor b = negado(op2(d, false));
        suma3(copia(d.dp.rn), b, d.rd);
        return true;
    }
    case O::RscS: {
        const Valor b = op2(d, false);
        suma3(b, negado(copia(d.dp.rn)), d.rd);
        return true;
    }
    case O::Tst: case O::Teq: case O::AndS: case O::EorS: case O::OrrS: case O::MovS: case O::BicS: case O::MvnS: {
        const Valor b = op2(d, true);
        switch (o) {
        case O::MovS: val(b); break;
        case O::MvnS: val(b); c.i32(~0u); c.op(XOR); break;
        case O::Tst: case O::AndS: gr(d.dp.rn); val(b); c.op(AND); break;
        case O::Teq: case O::EorS: gr(d.dp.rn); val(b); c.op(XOR); break;
        case O::OrrS: gr(d.dp.rn); val(b); c.op(OR); break;
        default: gr(d.dp.rn); val(b); c.i32(~0u); c.op(XOR); c.op(AND); break;
        }
        logica(o == O::Tst || o == O::Teq ? -1 : d.rd);
        return true;
    }
    // ---- Multiplicaciones ----
    case O::Mul: case O::MulS: case O::Mla: case O::MlaS:
        gr(d.mul.rm);
        gr(d.mul.rs);
        c.op(MUL);
        if (o == O::Mla || o == O::MlaS) {
            gr(d.mul.rn);
            c.op(ADD);
        }
        if (o == O::MulS || o == O::MlaS) {
            const Valor r = guardarTmp();
            val(r);
            pr(d.rd);
            ponerNZ(r);
        } else
            pr(d.rd);
        return true;
    case O::Umull: case O::UmullS: case O::Umlal: case O::UmlalS: case O::Smull: case O::SmullS: case O::Smlal: case O::SmlalS: case O::Smlalxy: {
        const bool sin = o == O::Umull || o == O::UmullS || o == O::Umlal || o == O::UmlalS;
        if (o == O::Smlalxy) {
            media(d.mul.rm, d.mul.flags & 1);
            media(d.mul.rs, d.mul.flags & 2);
            c.op(MUL);
            c.op(EXT_S);
        } else {
            gr(d.mul.rm);
            c.op(sin ? EXT_U : EXT_S);
            gr(d.mul.rs);
            c.op(sin ? EXT_U : EXT_S);
            c.op(MUL64);
        }
        if (o == O::Umlal || o == O::UmlalS || o == O::Smlal || o == O::SmlalS || o == O::Smlalxy) {
            gr(d.mul.rdhi);
            c.op(EXT_U);
            c.i64(32);
            c.op(SHL64);
            gr(d.rd);
            c.op(EXT_U);
            c.op(OR64);
            c.op(ADD64);
        }
        tee(lL);
        c.op(WRAP);
        pr(d.rd);
        get(lL);
        c.i64(32);
        c.op(SHR_U64);
        c.op(WRAP);
        pr(d.mul.rdhi);
        if (o == O::UmullS || o == O::UmlalS || o == O::SmullS || o == O::SmlalS) {
            get(lL);
            c.i64(32);
            c.op(SHR_U64);
            c.op(WRAP);
            get(lL);
            c.op(WRAP);
            c.i32(0);
            c.op(NE);
            c.op(OR);
            ponerNZ(guardarTmp());
        }
        return true;
    }
    case O::Smulxy:
        media(d.mul.rm, d.mul.flags & 1);
        media(d.mul.rs, d.mul.flags & 2);
        c.op(MUL);
        pr(d.rd);
        return true;
    case O::Smulwy: case O::Smlawy: case O::Smlaxy: {
        if (o == O::Smlaxy) {
            media(d.mul.rm, d.mul.flags & 1);
            media(d.mul.rs, d.mul.flags & 2);
            c.op(MUL);
        } else {
            gr(d.mul.rm);
            c.op(EXT_S);
            media(d.mul.rs, d.mul.flags & 2);
            c.op(EXT_S);
            c.op(MUL64);
            c.i64(16);
            c.op(SHR_S64);
            c.op(WRAP);
        }
        if (o == O::Smulwy) {
            pr(d.rd);
            return true;
        }
        const Valor p = guardarTmp();
        const Valor a = copia(d.mul.rn);
        val(p);
        val(a);
        c.op(ADD);
        const Valor r = guardarTmp();
        val(p);
        val(r);
        c.op(XOR);
        val(a);
        val(r);
        c.op(XOR);
        c.op(AND);
        c.i32(31);
        c.op(SHR_U);
        ponerQ();
        val(r);
        pr(d.rd);
        return true;
    }
    // ---- Memoria ----
    case O::Ldr: case O::LdrImm: cargaGuarda(i, L32, H_L32, false); return true;
    case O::LdrB: case O::LdrBImm: cargaGuarda(i, L8U, H_L8, false); return true;
    case O::LdrH: case O::LdrHImm: cargaGuarda(i, L16U, H_L16, false); return true;
    case O::LdrSB: cargaGuarda(i, L8S, H_L8, false); return true;
    case O::LdrSH: cargaGuarda(i, L16S, H_L16, false); return true;
    case O::Str: case O::StrImm: cargaGuarda(i, E32, H_E32, true); return true;
    case O::StrB: case O::StrBImm: cargaGuarda(i, E8, H_E8, true); return true;
    case O::StrH: case O::StrHImm: cargaGuarda(i, E16, H_E16, true); return true;
    case O::Ldrd: cargaGuarda(i, L32, H_L32, false); return true;
    case O::Strd: cargaGuarda(i, E32, H_E32, true); return true;
    case O::LdrLit:
        if (u32 mas; porBase(15, static_cast<s32>(static_cast<u32>(d.ls.offset) - tuberia), 4, mas)) {
            c.mem(L32, 0, mas);
            pr(d.rd);
            return true;
        }
        c.i32(static_cast<u32>(d.ls.offset));
        leer(L32, 0, H_L32);
        pr(d.rd);
        return true;
    case O::Ldm: case O::Stm: case O::ThumbPush: case O::ThumbPop: case O::ThumbLdmia: case O::ThumbStmia: {
        const bool guarda = o == O::Stm || o == O::ThumbPush || o == O::ThumbStmia;
        const int rn = o == O::ThumbPush || o == O::ThumbPop ? 13 : d.lsm.rn;
        bool vuelve = true;
        if (o == O::Ldm || o == O::Stm)
            vuelve = d.lsm.flags & 1;
        if (o == O::ThumbLdmia)
            vuelve = !((d.lsm.reg_list >> rn) & 1);
        const s32 antes = o == O::ThumbPop || o == O::ThumbLdmia || o == O::ThumbStmia ? 0 : d.lsm.base_off;
        std::vector<int> rs;
        for (int r = 0; r < 16; r++)
            if ((d.lsm.reg_list >> r) & 1)
                rs.push_back(r);
        const Valor base = copia(rn);
        if (o == O::ThumbPush) { // la base cambia antes
            if (!lenta && !rs.empty()) {
                val(base);
                c.i32(static_cast<u32>(antes));
                c.op(ADD);
                comprobarVarias(static_cast<int>(rs.size()));
                comprobada = true;
            }
            val(base);
            c.i32(static_cast<u32>(d.lsm.wb_delta));
            c.op(ADD);
            pr(13);
            vuelve = false;
        }
        if (!rs.empty()) {
            if (!comprobada) {
                val(base);
                if (antes) {
                    c.i32(static_cast<u32>(antes));
                    c.op(ADD);
                }
            }
            serie(static_cast<int>(rs.size()),
                  [&](int k) {
                      get(lP);
                      if (guarda) {
                          gr(rs[k]);
                          c.mem(E32, 0, 4 * k);
                      } else {
                          c.mem(L32, 0, 4 * k);
                          pr(rs[k]);
                      }
                  },
                  [&](int k) {
                      get(lB);
                      if (k) {
                          c.i32(4 * k);
                          c.op(ADD);
                      }
                      if (guarda) {
                          gr(rs[k]);
                          c.op(CALL, H_E32);
                      } else {
                          c.op(CALL, H_L32);
                          pr(rs[k]);
                      }
                  });
        }
        if (vuelve) {
            val(base);
            c.i32(static_cast<u32>(static_cast<s32>(d.lsm.wb_delta)));
            c.op(ADD);
            pr(rn);
        }
        return true;
    }
    // ---- Varias ----
    case O::Clz: gr(d.dp.rm); c.op(CLZ); pr(d.rd); return true;
    case O::Sxtb: girado(d.dp.rm, d.dp.shift_imm); c.op(EXT8); pr(d.rd); return true;
    case O::Sxth: girado(d.dp.rm, d.dp.shift_imm); c.op(EXT16); pr(d.rd); return true;
    case O::Uxtb: girado(d.dp.rm, d.dp.shift_imm); c.i32(0xFF); c.op(AND); pr(d.rd); return true;
    case O::Uxth: girado(d.dp.rm, d.dp.shift_imm); c.i32(0xFFFF); c.op(AND); pr(d.rd); return true;
    case O::Sxtab: girado(d.dp.rm, d.dp.shift_imm); c.op(EXT8); gr(d.dp.rn); c.op(ADD); pr(d.rd); return true;
    case O::Sxtah: girado(d.dp.rm, d.dp.shift_imm); c.op(EXT16); gr(d.dp.rn); c.op(ADD); pr(d.rd); return true;
    case O::Uxtab: girado(d.dp.rm, d.dp.shift_imm); c.i32(0xFF); c.op(AND); gr(d.dp.rn); c.op(ADD); pr(d.rd); return true;
    case O::Uxtah: girado(d.dp.rm, d.dp.shift_imm); c.i32(0xFFFF); c.op(AND); gr(d.dp.rn); c.op(ADD); pr(d.rd); return true;
    case O::Rev: case O::ThumbRev:
        gr(d.dp.rm); c.i32(8); c.op(ROTR); c.i32(0xFF00FF00); c.op(AND);
        gr(d.dp.rm); c.i32(24); c.op(ROTR); c.i32(0x00FF00FF); c.op(AND);
        c.op(OR); pr(d.rd);
        return true;
    case O::Rev16: case O::ThumbRev16:
        gr(d.dp.rm); c.i32(8); c.op(SHR_U); c.i32(0x00FF00FF); c.op(AND);
        gr(d.dp.rm); c.i32(0x00FF00FF); c.op(AND); c.i32(8); c.op(SHL);
        c.op(OR); pr(d.rd);
        return true;
    case O::Revsh: case O::ThumbRevsh:
        gr(d.dp.rm); c.i32(24); c.op(SHL); c.i32(16); c.op(SHR_S);
        gr(d.dp.rm); c.i32(8); c.op(SHR_U); c.i32(0xFF); c.op(AND);
        c.op(OR); pr(d.rd);
        return true;
    case O::Bfc: case O::Bfi: {
        const u32 m = (0xFFFFFFFFu >> (32 - d.dp.shift_imm)) << d.dp.imm;
        gr(d.rd); c.i32(~m); c.op(AND);
        if (o == O::Bfi) {
            gr(d.dp.rn); c.i32(d.dp.imm); c.op(SHL); c.i32(m); c.op(AND); c.op(OR);
        }
        pr(d.rd);
        return true;
    }
    case O::Ubfx: gr(d.dp.rn); c.i32(d.dp.imm); c.op(SHR_U); c.i32(0xFFFFFFFFu >> (32 - d.dp.shift_imm)); c.op(AND); pr(d.rd); return true;
    case O::Movt: gr(d.rd); c.i32(0xFFFF); c.op(AND); c.i32(d.dp.imm << 16); c.op(OR); pr(d.rd); return true;
    case O::Pkhbt:
        gr(d.dp.rn); c.i32(0xFFFF); c.op(AND);
        gr(d.dp.rm); c.i32(d.dp.shift_imm); c.op(SHL); c.i32(0xFFFF0000); c.op(AND); c.op(OR);
        pr(d.rd);
        return true;
    case O::Pkhtb:
        gr(d.dp.rn); c.i32(0xFFFF0000); c.op(AND);
        gr(d.dp.rm); c.i32(d.dp.shift_imm == 0 ? 31 : d.dp.shift_imm); c.op(SHR_S); c.i32(0xFFFF); c.op(AND); c.op(OR);
        pr(d.rd);
        return true;
    case O::Ssat: case O::Usat: {
        gr(d.dp.rm);
        if (d.dp.shift_type == ShiftType::ASR) {
            c.i32(d.dp.shift_imm == 0 ? 31 : d.dp.shift_imm);
            c.op(SHR_S);
        } else {
            c.i32(d.dp.shift_imm & 31);
            c.op(SHL);
        }
        const Valor v = guardarTmp();
        const s64 mayor = o == O::Ssat ? (s64(1) << (d.dp.imm - 1)) - 1 : (s64(1) << d.dp.imm) - 1;
        const s64 menor = o == O::Ssat ? -(s64(1) << (d.dp.imm - 1)) : 0;
        c.i32(static_cast<u32>(mayor));
        val(v);
        val(v);
        c.i32(static_cast<u32>(mayor));
        c.op(GT_S);
        c.op(SELECT);
        const Valor w = guardarTmp();
        c.i32(static_cast<u32>(menor));
        val(w);
        val(w);
        c.i32(static_cast<u32>(menor));
        c.op(LT_S);
        c.op(SELECT);
        const Valor x = guardarTmp();
        val(x);
        val(v);
        c.op(NE);
        ponerQ();
        val(x);
        pr(d.rd);
        return true;
    }
    case O::Mrc:
        if (d.dp.rn == 13 && d.dp.shift_imm == 0 && d.dp.rm == 0 && (d.dp.imm == 2 || d.dp.imm == 3)) {
            get(lEstado);
            c.mem(L32, 2, d.dp.imm == 2 ? E_UPRW : E_URO);
        } else
            c.i32(0);
        pr(d.rd);
        return true;
    case O::Mcr:
        if (d.dp.rn == 13 && d.dp.shift_imm == 0 && d.dp.rm == 0 && (d.dp.imm == 2 || d.dp.imm == 3)) {
            get(lEstado);
            gr(d.rd);
            c.mem(E32, 2, d.dp.imm == 2 ? E_UPRW : E_URO);
        }
        return true;
    // ---- Thumb ----
    case O::ThumbLslImm: case O::ThumbLsrImm: case O::ThumbAsrImm: {
        DecodedInst e = d;
        e.dp.rs = 0xFF;
        e.dp.shift_type = o == O::ThumbLslImm ? ShiftType::LSL : o == O::ThumbLsrImm ? ShiftType::LSR : ShiftType::ASR;
        val(op2(e, true));
        logica(d.rd);
        return true;
    }
    case O::ThumbLslReg: case O::ThumbLsrReg: case O::ThumbAsrReg: case O::ThumbRor:
        val(porRegistro(o == O::ThumbLslReg   ? ShiftType::LSL
                        : o == O::ThumbLsrReg ? ShiftType::LSR
                        : o == O::ThumbAsrReg ? ShiftType::ASR
                                              : ShiftType::ROR,
                        copia(d.rd), copia(d.dp.rm), true));
        logica(d.rd);
        return true;
    case O::ThumbAddReg3: suma(copia(d.dp.rn), copia(d.dp.rm), d.rd); return true;
    case O::ThumbSubReg3: resta(copia(d.dp.rn), copia(d.dp.rm), d.rd); return true;
    case O::ThumbAddImm3: suma(copia(d.dp.rn), cte(d.dp.imm), d.rd); return true;
    case O::ThumbSubImm3: resta(copia(d.dp.rn), cte(d.dp.imm), d.rd); return true;
    case O::ThumbAddImm8: suma(copia(d.rd), cte(d.dp.imm), d.rd); return true;
    case O::ThumbSubImm8: resta(copia(d.rd), cte(d.dp.imm), d.rd); return true;
    case O::ThumbCmpImm8: resta(copia(d.rd), cte(d.dp.imm), -1); return true;
    case O::ThumbCmpReg: case O::ThumbCmpHi: resta(copia(d.rd), copia(d.dp.rm), -1); return true;
    case O::ThumbCmn: suma(copia(d.rd), copia(d.dp.rm), -1); return true;
    case O::ThumbNeg: resta(cte(0), copia(d.dp.rm), d.rd); return true;
    case O::ThumbAdc: suma3(copia(d.rd), copia(d.dp.rm), d.rd); return true;
    case O::ThumbSbc: suma3(copia(d.rd), negado(copia(d.dp.rm)), d.rd); return true;
    case O::ThumbMovImm8: hayC = false; c.i32(d.dp.imm); logica(d.rd); return true;
    case O::ThumbAnd: case O::ThumbTst: case O::ThumbEor: case O::ThumbOrr: case O::ThumbMul: case O::ThumbBic:
        hayC = false;
        gr(d.rd);
        gr(d.dp.rm);
        if (o == O::ThumbBic) {
            c.i32(~0u);
            c.op(XOR);
        }
        c.op(o == O::ThumbEor ? XOR : o == O::ThumbOrr ? OR : o == O::ThumbMul ? MUL : AND);
        logica(o == O::ThumbTst ? -1 : d.rd);
        return true;
    case O::ThumbMvn: hayC = false; gr(d.dp.rm); c.i32(~0u); c.op(XOR); logica(d.rd); return true;
    case O::ThumbAddHi: gr(d.rd); gr(d.dp.rm); c.op(ADD); pr(d.rd); return true;
    case O::ThumbMovHi: gr(d.dp.rm); pr(d.rd); return true;
    case O::ThumbLdrReg: case O::ThumbLdrbReg: case O::ThumbLdrhReg: case O::ThumbLdrsb: case O::ThumbLdrsh:
        gr(d.dp.rn);
        gr(d.dp.rm);
        c.op(ADD);
        if (o == O::ThumbLdrReg) leer(L32, 0, H_L32);
        else if (o == O::ThumbLdrbReg) leer(L8U, 0, H_L8);
        else if (o == O::ThumbLdrhReg) leer(L16U, 0, H_L16);
        else if (o == O::ThumbLdrsb) leer(L8S, 0, H_L8);
        else leer(L16S, 0, H_L16);
        pr(d.rd);
        return true;
    case O::ThumbStrReg: case O::ThumbStrbReg: case O::ThumbStrhReg:
        gr(d.dp.rn);
        gr(d.dp.rm);
        c.op(ADD);
        escribir(o == O::ThumbStrReg ? E32 : o == O::ThumbStrbReg ? E8 : E16, o == O::ThumbStrReg ? H_E32 : o == O::ThumbStrbReg ? H_E8 : H_E16, [&] { gr(d.rd); });
        return true;
    case O::ThumbLdrImm5: case O::ThumbLdrbImm5: case O::ThumbLdrhImm5: case O::ThumbLdrSp: case O::ThumbLdrPc:
        if (o == O::ThumbLdrPc)
            c.i32(d.dp.imm);
        else {
            gr(o == O::ThumbLdrSp ? 13 : d.dp.rn);
            c.i32(d.dp.imm);
            c.op(ADD);
        }
        if (o == O::ThumbLdrbImm5) leer(L8U, 0, H_L8);
        else if (o == O::ThumbLdrhImm5) leer(L16U, 0, H_L16);
        else leer(L32, 0, H_L32);
        pr(d.rd);
        return true;
    case O::ThumbStrImm5: case O::ThumbStrbImm5: case O::ThumbStrhImm5: case O::ThumbStrSp:
        gr(o == O::ThumbStrSp ? 13 : d.dp.rn);
        c.i32(d.dp.imm);
        c.op(ADD);
        if (o == O::ThumbStrbImm5) escribir(E8, H_E8, [&] { gr(d.rd); });
        else if (o == O::ThumbStrhImm5) escribir(E16, H_E16, [&] { gr(d.rd); });
        else escribir(E32, H_E32, [&] { gr(d.rd); });
        return true;
    case O::ThumbAddPcImm: c.i32(d.dp.imm); pr(d.rd); return true;
    case O::ThumbAddSpImm: gr(13); c.i32(d.dp.imm); c.op(ADD); pr(d.rd); return true;
    case O::ThumbAddSpImm7: gr(13); c.i32(d.dp.imm); c.op(ADD); pr(13); return true;
    case O::ThumbSubSpImm7: gr(13); c.i32(d.dp.imm); c.op(SUB); pr(13); return true;
    case O::ThumbSxth: gr(d.dp.rm); c.op(EXT16); pr(d.rd); return true;
    case O::ThumbSxtb: gr(d.dp.rm); c.op(EXT8); pr(d.rd); return true;
    case O::ThumbUxth: gr(d.dp.rm); c.i32(0xFFFF); c.op(AND); pr(d.rd); return true;
    case O::ThumbUxtb: gr(d.dp.rm); c.i32(0xFF); c.op(AND); pr(d.rd); return true;
    default:
        return false;
    }
}

// ---- Coma flotante ----

bool Traductor::vfp(const PuchiInstr& i) {
    const DecodedInst& d = i.d;
    const O o = d.opcode;
    const int sd = d.vfp.sd, sn = d.vfp.sn, sm = d.vfp.sm;
    auto dirV = [&] {
        gr(d.vfp.rn);
        if (d.vfp.offset) {
            c.i32(static_cast<u32>(static_cast<s32>(d.vfp.offset)));
            c.op(ADD);
        }
    };
    if (o == O::VldrS || o == O::VstrS || o == O::VldrD || o == O::VstrD) {
        const bool doble = o == O::VldrD || o == O::VstrD, guarda = o == O::VstrS || o == O::VstrD;
        const int primero = doble ? sd * 2 : sd;
        u32 mas;
        if (porBase(d.vfp.rn, static_cast<s32>(d.vfp.offset), doble ? 8 : 4, mas)) {
            const int l = doble ? temporal() : 0;
            if (doble)
                set(l);
            for (int k = 0; k < (doble ? 2 : 1); k++) {
                if (doble)
                    get(l);
                if (guarda) {
                    gs(primero + k);
                    c.mem(EF32, 0, mas + 4 * k);
                } else {
                    c.mem(LF32, 0, mas + 4 * k);
                    ps(primero + k);
                }
            }
            return true;
        }
    }
    switch (o) {
    case O::VmovArmToS: gr(d.vfp.rt); psBits(sd); return true;
    case O::VmovSToArm: gsBits(sd); pr(d.vfp.rt); return true;
    case O::VmovArmToD: gr(d.vfp.rt); psBits(sd * 2); gr(d.vfp.rt2); psBits(sd * 2 + 1); return true;
    case O::VmovDToArm: gsBits(sd * 2); pr(d.vfp.rt); gsBits(sd * 2 + 1); pr(d.vfp.rt2); return true;
    case O::Vmrs:
        if (d.vfp.rt == 15) {
            if (fFP.f != LOCAL) {
                fNZ = fFP;
                fNZ.id = ++cuentaId;
                fC = fV = fNZ;
                trasPoner(F_NZCV);
            } else {
                get(lFp);
                const Valor v = guardarTmp();
                auto bitDe = [&](int n) {
                    val(v);
                    c.i32(n);
                    c.op(SHR_U);
                    c.i32(1);
                    c.op(AND);
                    return guardarTmp();
                };
                // N y Z pueden venir juntos: van a las locales
                val(v);
                set(lN);
                val(v);
                c.i32(1u << 30);
                c.op(AND);
                c.op(EQZ);
                set(lZ);
                fNZ = Pieza{};
                fC = Pieza{TMP, {}, {}, bitDe(29), ++cuentaId};
                fV = Pieza{TMP, {}, {}, bitDe(28), ++cuentaId};
                trasPoner(F_NZCV);
            }
        } else {
            get(lFp);
            if (fFP.f != LOCAL) { // sin dejarlo asentado: puede ir dentro de una condición
                c.i32(0x0FFFFFFF);
                c.op(AND);
                bitsFp(fFP);
                c.op(OR);
            }
            pr(d.vfp.rt);
        }
        return true;
    case O::Vmsr:
        gr(d.vfp.rt);
        set(lFp);
        fFP = Pieza{};
        return true;
    case O::VaddS: gs(sn); gs(sm); c.op(FADD); ps(sd); return true;
    case O::VsubS: gs(sn); gs(sm); c.op(FSUB); ps(sd); return true;
    case O::VmulS: gs(sn); gs(sm); c.op(FMUL); ps(sd); return true;
    case O::VdivS: gs(sn); gs(sm); c.op(FDIV); ps(sd); return true;
    case O::VmlaS: gs(sd); gs(sn); gs(sm); c.op(FMUL); c.op(FADD); ps(sd); return true;
    case O::VmlsS: gs(sd); gs(sn); gs(sm); c.op(FMUL); c.op(FSUB); ps(sd); return true;
    case O::VnmlaS: gs(sd); c.op(FNEG); gs(sn); gs(sm); c.op(FMUL); c.op(FSUB); ps(sd); return true;
    case O::VnmlsS: gs(sd); c.op(FNEG); gs(sn); gs(sm); c.op(FMUL); c.op(FADD); ps(sd); return true;
    case O::VnmulS: gs(sn); gs(sm); c.op(FMUL); c.op(FNEG); ps(sd); return true;
    case O::VabsS: gs(sm); c.op(FABS); ps(sd); return true;
    case O::VnegS: gs(sm); c.op(FNEG); ps(sd); return true;
    case O::VsqrtS: gs(sm); c.op(FSQRT); ps(sd); return true;
    case O::VmovS: gs(sm); ps(sd); return true;
    case O::VmovImmS: c.f32(d.vimm.lo); ps(d.vimm.sd); return true;
    case O::VaddD: gd(sn); gd(sm); c.op(DADD); pd(sd); return true;
    case O::VsubD: gd(sn); gd(sm); c.op(DSUB); pd(sd); return true;
    case O::VmulD: gd(sn); gd(sm); c.op(DMUL); pd(sd); return true;
    case O::VdivD: gd(sn); gd(sm); c.op(DDIV); pd(sd); return true;
    case O::VmlaD: gd(sd); gd(sn); gd(sm); c.op(DMUL); c.op(DADD); pd(sd); return true;
    case O::VmlsD: gd(sd); gd(sn); gd(sm); c.op(DMUL); c.op(DSUB); pd(sd); return true;
    case O::VnmlaD: gd(sd); c.op(DNEG); gd(sn); gd(sm); c.op(DMUL); c.op(DSUB); pd(sd); return true;
    case O::VnmlsD: gd(sd); c.op(DNEG); gd(sn); gd(sm); c.op(DMUL); c.op(DADD); pd(sd); return true;
    case O::VnmulD: gd(sn); gd(sm); c.op(DMUL); c.op(DNEG); pd(sd); return true;
    case O::VabsD: gd(sm); c.op(DABS); pd(sd); return true;
    case O::VnegD: gd(sm); c.op(DNEG); pd(sd); return true;
    case O::VsqrtD: gd(sm); c.op(DSQRT); pd(sd); return true;
    case O::VmovD: gs(sm * 2); ps(sd * 2); gs(sm * 2 + 1); ps(sd * 2 + 1); return true;
    case O::VmovImmD: c.f32(d.vimm.lo); ps(d.vimm.sd * 2); c.f32(d.vimm.hi); ps(d.vimm.sd * 2 + 1); return true;
    case O::VcmpS: case O::VcmpzS: case O::VcmpD: case O::VcmpzD: {
        const bool doble = o == O::VcmpD || o == O::VcmpzD, cero = o == O::VcmpzS || o == O::VcmpzD;
        Pieza p;
        p.f = REAL;
        p.doble = doble;
        p.cero = cero;
        const int a = temporal(doble ? F64 : F32);
        if (doble) gd(sd); else gs(sd);
        set(a);
        p.a = {false, static_cast<u32>(a)};
        if (!cero) {
            const int b = temporal(doble ? F64 : F32);
            if (doble) gd(sm); else gs(sm);
            set(b);
            p.b = {false, static_cast<u32>(b)};
        }
        p.id = ++cuentaId;
        fFP = p;
        trasPoner(F_FP);
        return true;
    }
    case O::VcvtSToInt: gs(sm); c.op(SAT, (d.vfp.flags & 1) ? 1 : 0); psBits(sd); return true;
    case O::VcvtDToInt: gd(sm); c.op(SAT, (d.vfp.flags & 1) ? 3 : 2); psBits(sd); return true;
    case O::VcvtIntToS: gsBits(sm); c.op((d.vfp.flags & 1) ? F_DE_U : F_DE_S); ps(sd); return true;
    case O::VcvtIntToD: gsBits(sm); c.op((d.vfp.flags & 1) ? D_DE_U : D_DE_S); pd(sd); return true;
    case O::VcvtDToS: gd(sm); c.op(F_DE_D); ps(sd); return true;
    case O::VcvtSToD: gs(sm); c.op(D_DE_F); pd(sd); return true;
    case O::VldrS: dirV(); leerF(); ps(sd); return true;
    case O::VstrS:
        dirV();
        if (!lenta) {
            comprobar();
            enPagina();
            gs(sd);
            c.mem(EF32, 0, 0);
            return true;
        }
        pagina();
        abrir(SI);
        enPagina();
        gs(sd);
        c.mem(EF32, 0, 0);
        sino();
        get(lA);
        gsBits(sd);
        c.op(CALL, H_E32);
        cerrar();
        return true;
    case O::VldrD: case O::VstrD: case O::VldmS: case O::VstmS: case O::VldmD: case O::VstmD: {
        const bool guarda = o == O::VstrD || o == O::VstmS || o == O::VstmD;
        const bool doble = o != O::VldmS && o != O::VstmS;
        const bool varios = o != O::VldrD && o != O::VstrD;
        const int palabras = varios ? sn * (doble ? 2 : 1) : 2;
        const int primero = doble ? sd * 2 : sd;
        Valor base;
        const bool baja = varios && (d.vfp.flags & 2);
        if (varios) {
            base = copia(d.vfp.rn);
            val(base);
            if (baja) {
                c.i32(palabras * 4);
                c.op(SUB);
            }
        } else
            dirV();
        serie(palabras,
              [&](int k) {
                  get(lP);
                  if (guarda) {
                      gs(primero + k);
                      c.mem(EF32, 0, 4 * k);
                  } else {
                      c.mem(LF32, 0, 4 * k);
                      ps(primero + k);
                  }
              },
              [&](int k) {
                  get(lB);
                  if (k) {
                      c.i32(4 * k);
                      c.op(ADD);
                  }
                  if (guarda) {
                      gsBits(primero + k);
                      c.op(CALL, H_E32);
                  } else {
                      c.op(CALL, H_L32);
                      psBits(primero + k);
                  }
              });
        if (varios && (d.vfp.flags & 1)) {
            val(base);
            c.i32(palabras * 4);
            c.op(baja ? SUB : ADD);
            pr(d.vfp.rn);
        }
        return true;
    }
    default:
        return false;
    }
}

bool Traductor::instruccion(const PuchiInstr& i) {
    tuberia = i.tuberia;
    comprobada = false;
    if (!entero(i) && !vfp(i)) {
        paso(i);
        olvidarBases();
    }
    if (lenta)
        olvidarBases();
    return true;
}

// La última de un bloque que salta (dentro de su condición, si la tiene)
void Traductor::terminal(const PuchiInstr& i) {
    const DecodedInst& d = i.d;
    tuberia = i.tuberia;
    if (const u32 k = saltoFijo(d, thumb)) {
        if (esLlamada(d.opcode)) {
            c.i32(d.branch.lr);
            pr(14);
        }
        saltar(k);
        return;
    }
    switch (d.opcode) {
    case O::Bx: case O::Blx:
        gr(d.branch.rm);
        set(lPc);
        if (d.opcode == O::Blx) {
            c.i32(i.pc + 4);
            pr(14);
        }
        break;
    case O::ThumbBx: case O::ThumbBlxReg:
        gr(d.dp.rm);
        set(lPc);
        if (d.opcode == O::ThumbBlxReg) {
            c.i32((i.pc + 2) | 1);
            pr(14);
        }
        break;
    default:
        instruccion(i);
        if (d.opcode == O::ThumbAddHi || d.opcode == O::ThumbMovHi) {
            get(lPc);
            c.i32(1);
            c.op(OR);
            set(lPc);
        }
        break;
    }
    saltarPorTabla();
}

void Traductor::bloque(int n) {
    const PuchiBloque& b = bloques[n];
    actual = n;
    thumb = b.clave & 1;
    for (auto& x : enUso)
        x = 0;
    todoLocal();
    olvidarBases();
    mirarBases(b);
    condicional = false;
    if (b.ticks) {
        get(lCiclos);
        c.i32(b.ticks);
        c.op(SUB);
        set(lCiclos);
    }
    // Cada instrucción, dónde está y lo que queda del bloque desde ella
    resto = b.ticks;
    const auto apunta = [&](const PuchiInstr& i) {
        esta = i.pc | (thumb ? 1 : 0);
        lenta = !puchiAjustes[5] || (lentas && lentas->count(esta));
    };
    auto termina = [&](const PuchiInstr& i) { return saltoFijo(i.d, thumb) || saltaPorRegistro(i.d); };
    for (std::size_t k = 0; k < b.ins.size();) {
        const PuchiInstr& i = b.ins[k];
        if (!conCondicion(i.d)) {
            apunta(i);
            if (termina(i)) {
                terminal(i);
                return;
            }
            instruccion(i);
            resto -= i.d.ticks;
            k++;
            continue;
        }
        const u8 cond = i.d.cond;
        std::size_t m = k;
        u32 mascara = 0;
        bool fin = false;
        while (m < b.ins.size() && b.ins[m].d.cond == cond && !fin) {
            u32 lee, pone;
            indicadores(b.ins[m].d, lee, pone);
            mascara |= pone;
            fin = (pone & F_NZCV) || termina(b.ins[m]);
            m++;
        }
        condicion(cond);
        if (mascara)
            asentar(mascara);
        abrir(SI);
        condicional = true;
        for (; k < m; k++) {
            apunta(b.ins[k]);
            if (termina(b.ins[k]))
                terminal(b.ins[k]);
            else
                instruccion(b.ins[k]);
            resto -= b.ins[k].d.ticks;
        }
        condicional = false;
        cerrar();
    }
    saltar(b.siguiente);
}

// Los bloques [desde, hasta). Si es un bucle, su primer bloque es el principio del bucle
void Traductor::rango(int desde, int hasta, bool esBucle) {
    std::vector<int> partes;
    for (int i = desde; i < hasta;) {
        partes.push_back(i);
        i = (i == desde && esBucle) || cierra[i] < 0 ? i + 1 : cierra[i] + 1;
    }
    for (std::size_t k = partes.size(); k-- > (esBucle ? 1 : 0);) {
        abrir(BLOQUE);
        etqBloque[partes[k]] = hondo;
    }
    if (!esBucle) {
        get(lEntrada);
        c.op(BRTABLE);
        c.u(static_cast<u32>(bloques.size()) - 1);
        for (std::size_t i = 0; i < bloques.size(); i++)
            c.u(hondo - etqBloque[entrada[i] ? static_cast<int>(i) : partes[0]]);
    }
    for (std::size_t k = 0; k < partes.size(); k++) {
        const int p = partes[k];
        const bool cabeza = esBucle && k == 0;
        if (!cabeza) {
            cerrar();
            etqBloque[p] = 0;
        }
        if (!cabeza && cierra[p] >= 0) {
            abrir(BUCLE);
            etqVuelta[p] = hondo;
            rango(p, cierra[p] + 1, true);
            cerrar();
            c.op(UNREACH);
            etqVuelta[p] = 0;
        } else
            bloque(p);
    }
}

void Traductor::bucles() {
    const int n = static_cast<int>(bloques.size());
    cierra.assign(n, -1);
    entrada.assign(n, true);
    std::vector<std::pair<int, int>> saltos;
    std::vector<bool> vuelta(n, false); // se llega por una dirección que no se sabe
    for (int i = 0; i < n; i++) {
        const PuchiBloque& b = bloques[i];
        bool sigue = true;
        for (const PuchiInstr& x : b.ins) {
            const u32 k = saltoFijo(x.d, b.clave & 1);
            if (k) {
                const auto it = porClave.find(k);
                if (it != porClave.end())
                    saltos.push_back({i, it->second});
            }
            if (k || saltaPorRegistro(x.d)) {
                sigue = conCondicion(x.d);
                if (esLlamada(x.d.opcode)) {
                    const auto it = porClave.find(b.siguiente);
                    if (it != porClave.end())
                        vuelta[it->second] = true;
                }
            }
        }
        if (sigue) {
            const auto it = porClave.find(b.siguiente);
            if (it != porClave.end())
                saltos.push_back({i, it->second});
        }
    }
    for (const auto& [de, a] : saltos)
        if (a <= de)
            cierra[a] = std::max(cierra[a], de);
    for (int j = 0; j < n; j++) {
        if (cierra[j] < 0)
            continue;
        bool vale = true;
        for (const auto& [de, a] : saltos)
            if (a > j && a <= cierra[j] && (de < j || de > cierra[j]))
                vale = false;
        for (int k = j + 1; k <= cierra[j]; k++)
            if (vuelta[k] || bloques[k].clave == forzada)
                vale = false;
        if (!vale)
            cierra[j] = -1;
    }
    // Un salto hacia atrás dentro de un bucle tiene que ir al principio de otro
    for (bool cambia = true; cambia;) {
        cambia = false;
        for (int j = 0; j < n; j++)
            for (const auto& [de, a] : saltos)
                if (cierra[j] >= 0 && a <= de && a > j && a <= cierra[j] && cierra[a] < 0) {
                    cierra[j] = -1;
                    cambia = true;
                }
    }
    for (int j = 0; j < n; j++)
        for (int k = j + 1; k <= cierra[j]; k++)
            entrada[k] = false;
}

void Traductor::vida() {
    const std::size_t n = bloques.size();
    std::vector<u32> lee(n, 0), mata(n, 0);
    std::vector<std::vector<int>> sig(n);
    std::vector<bool> tabla(n, false);
    vivos.assign(n, 0);
    for (std::size_t i = 0; i < n; i++) {
        const PuchiBloque& b = bloques[i];
        bool sale = false, sigue = true;
        auto a = [&](u32 k) {
            const auto it = porClave.find(k);
            if (it == porClave.end())
                sale = true;
            else {
                sig[i].push_back(it->second);
                if (it->second <= static_cast<int>(i))
                    sale = true; // puede acabarse el tramo
            }
        };
        for (const PuchiInstr& x : b.ins) {
            u32 l, p;
            indicadores(x.d, l, p);
            if (conCondicion(x.d))
                l |= leeCondicion(x.d.cond);
            if (l || p)
                usaFlags = true;
            if ((l | p) & F_FP || x.d.opcode == O::Vmrs)
                usaFp = true;
            lee[i] |= l & ~mata[i];
            if (!conCondicion(x.d))
                mata[i] |= p;
            const u32 k = saltoFijo(x.d, b.clave & 1);
            if (k)
                a(k);
            if (saltaPorRegistro(x.d)) {
                sale = true;
                tabla[i] = true;
            }
            if (k || saltaPorRegistro(x.d))
                sigue = conCondicion(x.d);
        }
        if (sigue)
            a(b.siguiente);
        if (sale)
            lee[i] |= F_TODO & ~mata[i];
        vivos[i] = lee[i];
    }
    for (bool cambia = true; cambia;) {
        cambia = false;
        vivosTabla = 0;
        for (std::size_t i = 0; i < n; i++)
            if (entrada[i])
                vivosTabla |= vivos[i];
        for (std::size_t i = n; i-- > 0;) {
            u32 v = tabla[i] ? vivosTabla : 0;
            for (int s : sig[i])
                v |= vivos[s];
            v = lee[i] | (v & ~mata[i]);
            if (v != vivos[i]) {
                vivos[i] = v;
                cambia = true;
            }
        }
    }
}

void Traductor::hacerTabla() {
    bool hace = false;
    for (const PuchiBloque& b : bloques)
        for (const PuchiInstr& x : b.ins)
            hace |= saltaPorRegistro(x.d);
    if (!hace)
        return;
    std::vector<std::pair<u32, u32>> pares;
    for (std::size_t i = 0; i < bloques.size(); i++)
        if (entrada[i])
            pares.push_back({bloques[i].clave, static_cast<u32>(i)});
    u32 tam = std::bit_ceil(static_cast<u32>(std::max<std::size_t>(pares.size() * 2, 4)));
    u32 semilla = 0x9E3779B1;
    for (;; tam *= 2) {
        const int despl = 32 - std::countr_zero(tam);
        for (int intento = 0; intento < 400; intento++) {
            semilla = semilla * 1664525u + 1013904223u;
            const u32 m = semilla | 1;
            std::vector<bool> lleno(tam, false);
            bool bien = true;
            for (const auto& p : pares) {
                const u32 h = (p.first * m) >> despl;
                if (lleno[h]) {
                    bien = false;
                    break;
                }
                lleno[h] = true;
            }
            if (!bien)
                continue;
            region->tabla = std::make_unique<u32[]>(tam * 2);
            region->tamTabla = tam * 2;
            for (u32 i = 0; i < tam; i++)
                region->tabla[i * 2] = 0xFFFFFFFF;
            for (const auto& p : pares) {
                const u32 h = (p.first * m) >> despl;
                region->tabla[h * 2] = p.first;
                region->tabla[h * 2 + 1] = p.second;
            }
            mascaraTabla = tam - 1;
            multiplicador = m;
            dirTabla = static_cast<u32>(reinterpret_cast<uintptr_t>(region->tabla.get()));
            return;
        }
    }
}

Codigo Traductor::funcion() {
    bucles();
    vida();
    hacerTabla();
    for (int& l : locR)
        l = local(I32);
    for (int& l : locS)
        l = local(F32);
    lN = local(I32);
    lZ = local(I32);
    lC = local(I32);
    lV = local(I32);
    lFp = local(I32);
    lA = local(I32);
    lB = local(I32);
    lP = local(I32);
    lQ = local(I32);
    lTabla = local(I32);
    lFuera = local(I32);
    lPc = local(I32);
    lL = local(I64);
    etqBloque.assign(bloques.size(), 0);
    etqVuelta.assign(bloques.size(), 0);
    hondo = 0;
    abrir(BLOQUE); // 1: la salida
    abrir(BUCLE);  // 2: el reparto
    etqBucle = hondo;
    rango(0, static_cast<int>(bloques.size()), false);
    cerrar();
    c.op(UNREACH);
    cerrar();
    // Se ha dejado en un acceso que hará el intérprete
    c.op(LGET, lFuera);
    c.op(SI);
    c.op(VACIO);
    c.op(LGET, lCiclos);
    c.op(LGET, lFuera);
    c.op(ADD);
    c.i32(1);
    c.op(SUB);
    c.op(LSET, lCiclos);
    c.i32(static_cast<u32>(reinterpret_cast<uintptr_t>(&puchiSalida)));
    c.op(LGET, lPc);
    c.mem(E32, 2, 0);
    c.op(FIN);

    Codigo f, l;
    int grupos = 0;
    for (std::size_t i = 0; i < locales.size();) {
        std::size_t j = i;
        while (j < locales.size() && locales[j] == locales[i])
            j++;
        l.u(static_cast<u32>(j - i));
        l.op(locales[i]);
        grupos++;
        i = j;
    }
    f.u(grupos);
    f.b.insert(f.b.end(), l.b.begin(), l.b.end());
    auto lee = [&](u8 op, u32 d, int loc) {
        f.op(LGET, lEstado);
        f.mem(op, 2, d);
        f.op(LSET, loc);
    };
    auto pone = [&](u8 op, u32 d, int loc) {
        f.op(LGET, lEstado);
        f.op(LGET, loc);
        f.mem(op, 2, d);
    };
    f.op(LGET, lEstado);
    f.mem(L32, 2, E_PAGINAS);
    f.op(LSET, lTabla);
    for (int r = 0; r < 15; r++)
        if (((usaR | ponR) >> r) & 1)
            lee(L32, E_REGS + 4 * r, locR[r]);
    for (int r = 0; r < 32; r++)
        if (((usaS | ponS) >> r) & 1)
            lee(LF32, E_VFP + 4 * r, locS[r]);
    if (usaFp)
        lee(L32, E_FPSCR, lFp);
    if (usaFlags) {
        lee(L32, E_FNZCV, lN);
        f.op(LGET, lN);
        f.i32(~0u);
        f.op(XOR);
        f.i32(1u << 30);
        f.op(AND);
        f.op(LSET, lZ);
        for (const auto& [loc, n] : {std::pair{lC, 29}, {lV, 28}}) {
            f.op(LGET, lN);
            f.i32(n);
            f.op(SHR_U);
            f.i32(1);
            f.op(AND);
            f.op(LSET, loc);
        }
    }
    for (auto& a : region->arreglos)
        a.first += static_cast<u32>(f.b.size());
    f.b.insert(f.b.end(), c.b.begin(), c.b.end());
    for (int r = 0; r < 15; r++)
        if ((ponR >> r) & 1)
            pone(E32, E_REGS + 4 * r, locR[r]);
    for (int r = 0; r < 32; r++)
        if ((ponS >> r) & 1)
            pone(EF32, E_VFP + 4 * r, locS[r]);
    if (usaFp)
        pone(E32, E_FPSCR, lFp);
    f.op(LGET, lEstado);
    f.op(LGET, lPc);
    f.i32(~1u);
    f.op(AND);
    f.mem(E32, 2, E_REGS + 60);
    f.op(LGET, lEstado);
    f.op(LGET, lPc);
    f.i32(1);
    f.op(AND);
    f.mem(E8, 0, E_THUMB);
    f.op(LGET, lCiclos);
    f.op(FIN);
    return f;
}

// ---- Módulo con varias regiones ----

std::vector<u32> casillasLibres;

void seccion(Codigo& m, u8 id, const Codigo& c) {
    m.op(id);
    m.bloque(c);
}

u32 nuevaCasilla() {
    if (casillasLibres.empty()) {
        static u32 siguiente = 0;
        if (siguiente == 0)
            siguiente = puchiTamTabla();
        for (u32 i = 0; i < 256; i++)
            casillasLibres.push_back(siguiente + 255 - i);
        siguiente += 256;
        puchiUsos.resize(siguiente);
    }
    const u32 c = casillasLibres.back();
    casillasLibres.pop_back();
    puchiUsos[c] = puchiAhora;
    return c;
}

Codigo hacerModulo(const std::vector<Codigo>& cuerpos, const std::vector<u32>& casillas, u32& mayor) {
    Codigo m;
    static const u8 cabecera[8] = {0, 'a', 's', 'm', 1, 0, 0, 0};
    m.b.assign(cabecera, cabecera + 8);
    Codigo s;
    s.u(3);
    auto tipo = [&](std::initializer_list<u8> e, std::initializer_list<u8> r) {
        s.op(0x60);
        s.u(e.size());
        for (u8 x : e)
            s.op(x);
        s.u(r.size());
        for (u8 x : r)
            s.op(x);
    };
    tipo({I32, I32, I32}, {I32});
    tipo({I32}, {I32});
    tipo({I32, I32}, {});
    seccion(m, 1, s);
    s = {};
    s.u(H_TOTAL + 2);
    auto nombre = [&](const std::string& n) {
        s.u(1);
        s.op('e');
        s.u(n.size());
        for (char x : n)
            s.op(x);
    };
    for (int i = 0; i < H_TOTAL; i++) {
        nombre("f" + std::to_string(i));
        s.op(0);
        s.u(tipoAyuda[i]);
    }
    nombre("m");
    s.op(2);
    s.op(0);
    s.u(0);
    nombre("t");
    s.op(1);
    s.op(0x70);
    s.op(0);
    s.u(0);
    seccion(m, 2, s);
    s = {};
    s.u(cuerpos.size());
    for (std::size_t i = 0; i < cuerpos.size(); i++)
        s.u(0);
    seccion(m, 3, s);
    s = {};
    s.u(cuerpos.size());
    mayor = 0;
    for (std::size_t i = 0; i < cuerpos.size(); i++) {
        s.u(0);
        s.i32(casillas[i]);
        s.op(FIN);
        s.u(1);
        s.u(static_cast<u32>(H_TOTAL + i));
        mayor = std::max(mayor, casillas[i]);
    }
    seccion(m, 9, s);
    s = {};
    s.u(cuerpos.size());
    for (const Codigo& f : cuerpos)
        s.bloque(f);
    seccion(m, 10, s);
    return m;
}

const u32 ayudas[H_TOTAL] = {
    (u32)(uintptr_t)&hL8, (u32)(uintptr_t)&hL16, (u32)(uintptr_t)&hL32,  (u32)(uintptr_t)&hE8,
    (u32)(uintptr_t)&hE16, (u32)(uintptr_t)&hE32, (u32)(uintptr_t)&hPaso,
};

bool instanciar(const std::vector<Codigo>& cuerpos, const std::vector<u32>& casillas, u32& kb) {
    u32 mayor = 0;
    const Codigo m = hacerModulo(cuerpos, casillas, mayor);
    const bool bien = puchiInstanciar(m.b.data(), static_cast<int>(m.b.size()), ayudas, H_TOTAL, mayor + 1);
    puchiMedidas.modulos++;
    kb = static_cast<u32>(m.b.size() / 1024);
    return bien;
}
} // namespace

void PuchiMemoria(Memory::MemorySystem* m) {
    memoria = m;
}

// ---- Las regiones de un proceso ----

static std::vector<std::shared_ptr<PuchiEspacio>> espacios; // los dos últimos

// Un módulo de la vez anterior que se está compilando (v0.202.0)
struct Llegada {
    std::vector<std::unique_ptr<PuchiEspacio::Region>> regiones;
    u32 kb = 0;
    int estado = 0;
};
static std::vector<std::unique_ptr<Llegada>> llegadas;

std::shared_ptr<PuchiEspacio> PuchiEspacioDe(const std::shared_ptr<Memory::PageTable>& tabla) {
    if (!tabla) { // se cierra la consola
        // Lo que está llegando de la vez anterior sigue: también se pasa por aquí al cargar un estado
        espacios.clear();
        return nullptr;
    }
    for (const auto& e : espacios)
        if (e->tablaPaginas == tabla)
            return e;
    if (espacios.size() >= 2)
        espacios.erase(espacios.begin());
    espacios.push_back(std::make_shared<PuchiEspacio>());
    espacios.back()->tablaPaginas = tabla;
    return espacios.back();
}

PuchiEspacio::PuchiEspacio() : rapida(TAM / 4) {}

std::vector<std::unique_ptr<PuchiEspacio::Region>> PuchiEspacio::guardadas;
std::unordered_map<u32, std::vector<PuchiEspacio::Region*>> PuchiEspacio::reserva;
std::vector<u32> PuchiEspacio::muertas;

PuchiEspacio::~PuchiEspacio() {
    vaciar(true);
    enterrar();
}

u32 PuchiEspacio::buscarLento(u32 clave, Rapida& r) {
    const auto it = todas.find(clave);
    // También se apunta que no está, para no volver a buscarlo. Sale la que más lleva en el grupo
    for (u32 i = 3; i > 0; i--) {
        r.claves[i] = r.claves[i - 1];
        r.juntos[i] = r.juntos[i - 1];
    }
    r.claves[0] = clave;
    return r.juntos[0] = it == todas.end() ? 0 : it->second.casilla << 12 | it->second.numero;
}

void PuchiEspacio::olvidaRapida(u32 clave) {
    Rapida& r = rapida[hueco(clave)];
    for (u32 i = 0; i < 4; i++)
        if (r.claves[i] == clave) {
            r.claves[i] = 0xFFFFFFFF;
            r.juntos[i] = 0;
        }
}

void PuchiEspacio::anotarSalto(const BasicBlock& b, u32 clave) {
    if (b.inst_count == 0)
        return;
    const DecodedInst& d = b.instructions[b.inst_count - 1];
    if (!saltaPorRegistro(d) || esVuelta(d) || clave == (b.end_pc | (b.IsThumb() ? 1u : 0u)))
        return;
    auto& t = destinos[b.end_pc | (b.IsThumb() ? 1u : 0u)];
    for (u32& x : t) {
        if (x == clave)
            return;
        if (x == 0) {
            x = clave;
            return;
        }
    }
}

void PuchiEspacio::enterrar() {
    if (muertas.empty())
        return;
    puchiQuitarFunciones(muertas.data(), static_cast<int>(muertas.size()));
    casillasLibres.insert(casillasLibres.end(), muertas.begin(), muertas.end());
    muertas.clear();
}

void PuchiEspacio::soltar(Region& r) {
    if (--r.modulo->vivas == 0)
        puchiMedidas.kb -= r.modulo->kb;
}

void PuchiEspacio::vaciar(bool conReserva) {
    if (!conReserva)
        olvidar(guardadas.size());
    puchiMedidas.vivas -= static_cast<u32>(regiones.size());
    for (auto& r : regiones) {
        if (conReserva && !r->codigo.empty() && puchiAjustes[7]) {
            guardar(std::move(r));
            continue;
        }
        soltar(*r);
        muertas.push_back(r->casilla);
    }
    if (!regiones.empty())
        puchiMedidas.vaciados++;
    regiones.clear();
    porPagina.clear();
    todas.clear();
    calientes.clear();
    vistos.clear();
    veces.clear();
    tiradas.clear();
    destinos.clear();
    std::fill(rapida.begin(), rapida.end(), Rapida{});
}

// El código traducido no puede crecer sin fin (v0.94.1): en una partida larga, iOS podía cerrar la app. Hasta la v0.187.0, al
// pasar de aquí se tiraba todo; ahora, lo que lleva más tiempo sin usarse (`aligerar`)
bool PuchiEspacio::lleno() const {
    return puchiMedidas.kb > static_cast<u32>(puchiAjustes[4]) * 1024 || regiones.size() > 12000;
}

bool PuchiEspacio::aligerar() {
    // Primero lo que está en la reserva, empezando por lo que lleva más tiempo sin usarse
    if (!guardadas.empty()) {
        olvidar((guardadas.size() + 1) / 2);
        if (lleno())
            olvidar(guardadas.size());
        if (!lleno())
            return false;
    }
    std::unordered_map<Modulo*, u32> usos;
    for (const auto& r : regiones) {
        u32& u = usos[r->modulo.get()];
        u = std::max(u, puchiUsos[r->casilla]);
    }
    std::vector<std::pair<u32, Modulo*>> orden;
    for (const auto& [m, u] : usos)
        orden.push_back({u, m});
    std::sort(orden.begin(), orden.end());
    const u32 kb = static_cast<u32>(puchiAjustes[4]) * 1024 / 5 * 3;
    std::unordered_set<Modulo*> fuera;
    u32 quedanKb = 0;
    for (const auto& [m, u] : usos)
        quedanKb += m->kb;
    if (quedanKb <= kb && regiones.size() <= 7200) {
        // Lo que sobra es del otro proceso, que no se está usando
        for (const auto& e : espacios) {
            if (e.get() != this) {
                e->vaciar();
                e->generacion++;
            }
        }
        return true;
    }
    std::size_t quedan = regiones.size();
    for (const auto& [u, m] : orden) {
        if (quedanKb <= kb && quedan <= 7200)
            break;
        fuera.insert(m);
        quedanKb -= std::min(quedanKb, m->kb);
        quedan -= std::min<std::size_t>(quedan, m->vivas);
    }
    const u32 invalidadas = puchiMedidas.invalidadas;
    // De atrás adelante: quitar una pone la última en su sitio, que ya se ha mirado
    for (std::size_t i = regiones.size(); i-- > 0;) {
        Region& r = *regiones[i];
        if (!fuera.count(r.modulo.get()))
            continue;
        // No es código que cambie: se puede volver a traducir las veces que haga falta
        for (u32 k : r.entradas) {
            veces.erase(k);
            tiradas.erase(k);
        }
        quitar(r);
    }
    puchiMedidas.invalidadas = invalidadas;
    puchiMedidas.vaciados++;
    std::fill(rapida.begin(), rapida.end(), Rapida{});
    return true;
}

// ---- La reserva (v0.199.0) ----

static bool leerCodigo(Memory::PageTable& tabla, const std::vector<std::pair<u32, u32>>& rangos, std::vector<u8>& s) {
    s.clear();
    for (const auto& [a, b] : rangos)
        for (u32 p = a; p < b;) {
            const u8* pagina = tabla.GetPointerArray()[p >> 12];
            if (!pagina)
                return false;
            const u32 n = std::min(b - p, 0x1000 - (p & 0xFFF));
            s.insert(s.end(), pagina + (p & 0xFFF), pagina + (p & 0xFFF) + n);
            p += n;
        }
    return true;
}

static bool mismoCodigo(Memory::PageTable& tabla, const std::vector<std::pair<u32, u32>>& rangos, const std::vector<u8>& s) {
    std::size_t i = 0;
    for (const auto& [a, b] : rangos)
        for (u32 p = a; p < b;) {
            const u8* pagina = tabla.GetPointerArray()[p >> 12];
            const u32 n = std::min(b - p, 0x1000 - (p & 0xFFF));
            if (!pagina || std::memcmp(pagina + (p & 0xFFF), s.data() + i, n) != 0)
                return false;
            i += n;
            p += n;
        }
    return true;
}

void PuchiEspacio::guardar(std::unique_ptr<Region> r) {
    for (u32 k : r->entradas)
        reserva[k].push_back(r.get());
    const u32 k = r->primera;
    r->sitio = static_cast<u32>(guardadas.size());
    guardadas.push_back(std::move(r));
    // Un sitio por el que pasa código siempre distinto no la llena: de cada principio, las cuatro últimas
    Region* vieja = nullptr;
    u32 iguales = 0;
    for (Region* x : reserva[k])
        if (x->primera == k && iguales++ == 0)
            vieja = x;
    if (iguales > 4) {
        const auto suya = sacar(*vieja);
        soltar(*suya);
        muertas.push_back(suya->casilla);
    }
    if (guardadas.size() > 8000)
        olvidar(2000);
}

std::unique_ptr<PuchiEspacio::Region> PuchiEspacio::sacar(Region& r) {
    for (u32 k : r.entradas) {
        const auto it = reserva.find(k);
        if (it == reserva.end())
            continue;
        std::erase(it->second, &r);
        if (it->second.empty())
            reserva.erase(it);
    }
    const u32 sitio = r.sitio;
    if (sitio + 1 != guardadas.size()) {
        std::swap(guardadas[sitio], guardadas.back());
        guardadas[sitio]->sitio = sitio;
    }
    auto suya = std::move(guardadas.back());
    guardadas.pop_back();
    return suya;
}

// Las que llevan más tiempo sin usarse, fuera del todo
void PuchiEspacio::olvidar(std::size_t cuantas) {
    if (!cuantas)
        return;
    std::vector<Region*> orden;
    for (const auto& r : guardadas)
        orden.push_back(r.get());
    std::sort(orden.begin(), orden.end(), [](const Region* a, const Region* b) {
        const u32 x = puchiUsos[a->casilla], y = puchiUsos[b->casilla];
        return x != y ? x < y : a->casilla < b->casilla;
    });
    orden.resize(std::min(cuantas, orden.size()));
    for (Region* r : orden) {
        const auto suya = sacar(*r);
        soltar(*suya);
        muertas.push_back(suya->casilla);
    }
}

// La memoria vuelve a tener el código de una región guardada: a su sitio, sin traducir nada
bool PuchiEspacio::recuperar(u32 k) {
    const auto it = reserva.find(k);
    if (it == reserva.end() || todas.count(k))
        return false;
    Region* cual = nullptr;
    for (std::size_t i = it->second.size(); i-- > 0 && !cual;)
        if (mismoCodigo(*tablaPaginas, it->second[i]->rangos, it->second[i]->codigo))
            cual = it->second[i];
    if (!cual)
        return false;
    auto r = sacar(*cual);
    for (std::size_t i = 0; i < r->entradas.size(); i++) {
        const u32 e = r->entradas[i];
        todas.try_emplace(e, Entrada{e, r->casilla, r->numeros[i]});
        // Podía estar apuntado que no estaba
        olvidaRapida(e);
        vistos[e >> 12].insert(e);
    }
    r->nacida = emscripten_get_now();
    puchiMedidas.deAntesUsadas += r->deAntes;
    r->deAntes = false;
    r->sitio = static_cast<u32>(regiones.size());
    for (u32 p : r->paginas)
        porPagina[p].push_back(r.get());
    regiones.push_back(std::move(r));
    puchiMedidas.vivas++;
    puchiMedidas.vueltas++;
    return true;
}

// Quita una región; su casilla se libera más tarde (enterrar), o sigue suya si va a la reserva
void PuchiEspacio::quitar(Region& r, bool conReserva) {
    conReserva = conReserva && !r.codigo.empty() && puchiAjustes[7];
    puchiMedidas.invalidadas++;
    puchiMedidas.vivas--;
    if (!conReserva)
        soltar(r);
    for (u32 k : r.entradas) {
        const auto it = todas.find(k);
        if (it != todas.end() && it->second.casilla == r.casilla)
            todas.erase(it);
        olvidaRapida(k);
    }
    for (u32 p : r.paginas) {
        const auto it = porPagina.find(p);
        if (it == porPagina.end())
            continue;
        std::erase(it->second, &r);
        if (it->second.empty())
            porPagina.erase(it);
    }
    if (!conReserva)
        muertas.push_back(r.casilla);
    const u32 sitio = r.sitio;
    if (sitio + 1 != regiones.size()) {
        std::swap(regiones[sitio], regiones.back());
        regiones[sitio]->sitio = sitio;
    }
    auto suya = std::move(regiones.back());
    regiones.pop_back();
    if (conReserva)
        guardar(std::move(suya));
}

// Una región se ha dejado en un acceso que no era a la memoria corriente. A las dieciséis veces, esa instrucción se queda con su
// llamada
void PuchiEspacio::salida(u32 k) {
    puchiMedidas.salidas++;
    if (++salidas[k] < 16)
        return;
    // La primera de varias con la misma base: antes de la llamada se prueba con las que pasan de una página a la siguiente
    const auto cambiar = [&](u32 c) {
        if (cabezas.count(c) && !nivelJunta[c])
            nivelJunta[c] = 1;
        else
            lentas.insert(c);
        salidas.erase(c);
    };
    cambiar(k);
    puchiMedidas.rehechas++;
    const auto it = porPagina.find(k >> 12);
    if (it == porPagina.end())
        return;
    const u32 pc = k & ~1u;
    std::vector<Region*> suyas;
    for (Region* r : it->second)
        for (const auto& [a, b] : r->rangos)
            if (pc >= a && pc < b) {
                suyas.push_back(r);
                break;
            }
    for (Region* r : suyas) {
        // Las demás que ya han salido alguna vez de la misma región, de paso
        for (const auto& [a, b] : r->rangos)
            for (u32 p = a; p < b; p += 2)
                for (u32 t : {0u, 1u}) {
                    const auto s = salidas.find(p | t);
                    if (s != salidas.end() && s->second > 1)
                        cambiar(p | t);
                }
        // Todas sus entradas: las que ya pasaron de sus usos no se volverían a pedir. Las que entren con la primera no se repiten
        calientes.push_back(r->primera);
        for (u32 e : r->entradas) {
            veces.erase(e);
            if (e != r->primera)
                calientes.push_back(e);
        }
        quitar(*r);
    }
}

void PuchiEspacio::invalidar(u32 desde, u32 largo) {
    const u64 hasta = std::min<u64>(static_cast<u64>(desde) + largo, 1ull << 32);
    if (!largo)
        return;
    // Páginas enteras: es código que se carga o se descarga (un módulo .cro), no que se cambia a sí mismo
    const bool carga = largo >= 0x1000;
    const auto enPagina = [&](u32 p) {
        const auto it = porPagina.find(p);
        if (carga && (it != porPagina.end() || vistos.count(p)))
            movil.insert(p);
        if (it != porPagina.end()) {
            std::vector<Region*> tocadas;
            for (Region* r : it->second)
                for (const auto& [a, b] : r->rangos)
                    if (a < hasta && b > desde) {
                        tocadas.push_back(r);
                        break;
                    }
            const double ahora = tocadas.empty() ? 0 : emscripten_get_now();
            for (Region* r : tocadas) {
                // El freno (`veces` y `tiradas`) es para el código que cambia a cada momento. Si se ha cargado otro o
                // la región ha durado, se traduce otra vez como si fuera nueva (v0.94.1): antes, a la cuarta carga de
                // un módulo en el mismo sitio, su código se quedaba en el intérprete hasta cerrar el juego
                const bool deNuevo = carga || ahora - r->nacida > 5000;
                for (u32 k : r->entradas) {
                    if (deNuevo) {
                        veces.erase(k);
                        tiradas.erase(k);
                    } else
                        tiradas[k]++;
                }
                quitar(*r, true);
            }
        }
        const auto v = vistos.find(p);
        if (v != vistos.end()) {
            std::erase_if(v->second, [&](u32 k) { return k < hasta && k >= desde; });
            if (v->second.empty())
                vistos.erase(v);
        }
    };
    const u32 primera = desde >> 12, ultima = static_cast<u32>((hasta - 1) >> 12);
    if (ultima - primera < 4096) {
        for (u32 p = primera; p <= ultima; p++)
            enPagina(p);
    } else {
        // Un trozo enorme (toda la memoria): por las páginas que hay, no por las que podría haber
        std::vector<u32> hay;
        for (const auto& [p, _] : porPagina)
            hay.push_back(p);
        for (const auto& [p, _] : vistos)
            hay.push_back(p);
        for (u32 p : hay)
            if (p >= primera && p <= ultima)
                enPagina(p);
    }
    if (carga) {
        const auto dentro = [&](const auto& x) { return x.first < hasta && x.first >= desde; };
        std::erase_if(veces, dentro);
        std::erase_if(tiradas, dentro);
        std::erase_if(destinos, dentro);
        std::erase_if(salidas, dentro);
        std::erase_if(lentas, [&](u32 k) { return k < hasta && k >= desde; });
        std::erase_if(nivelJunta, [&](const auto& x) { return x.first < hasta && x.first >= desde; });
        std::erase_if(cabezas, [&](u32 k) { return k < hasta && k >= desde; });
    }
}

// Una función de unas pocas instrucciones, que vale la pena repetir dentro de quien la llama
bool PuchiEspacio::pequena(ARM_FastInterp& cpu, u32 k) {
    PuchiBloque b;
    u32 n = 0;
    for (int i = 0; i < puchiAjustes[9]; i++) {
        if (!cpu.PuchiDecodificar(k, b, nullptr) || b.ins.empty())
            return false;
        n += static_cast<u32>(b.ins.size());
        if (n > static_cast<u32>(puchiAjustes[10]))
            return false;
        const PuchiInstr& u = b.ins.back();
        if (saltaPorRegistro(u.d) && !esLlamada(u.d.opcode) && !conCondicion(u.d))
            return esVuelta(u.d);
        if (esLlamada(u.d.opcode))
            return false;
        k = b.siguiente;
    }
    return false;
}

void PuchiEspacio::traducir(ARM_FastInterp& cpu) {
    PUCHI_MIDE(Traducir);
    const double t0 = emscripten_get_now();
    std::vector<u32> lote;
    // Un módulo nuevo pide cientos de regiones de golpe: unas pocas en cada tanda, y en cada fotograma las que quepan en
    // `puchiPresupuesto` (v0.200.0). Lo que espera lo hace el intérprete
    if (calientes.size() > 16 && puchiAjustes[11]) {
        lote.assign(calientes.begin(), calientes.begin() + 16);
        calientes.erase(calientes.begin(), calientes.begin() + 16);
    } else
        lote.swap(calientes);
    std::vector<Codigo> cuerpos;
    std::vector<u32> casillas;
    std::vector<std::unique_ptr<Region>> nuevas;
    std::vector<u32> tocadas;
    for (u32 primera : lote) {
        if (todas.count(primera) || recuperar(primera))
            continue;
        const u32 intento = ++veces[primera];
        if (intento > 3)
            continue;
        // 1. Qué bloques: los que se alcanzan con saltos fijos y ya se han ejecutado
        std::map<u32, PuchiBloque> juntos;
        std::vector<u32> porMirar{primera};
        std::vector<u8> honda{0}; // cuántas llamadas hay desde la primera
        const auto mira = [&](u32 k, u8 h) {
            porMirar.push_back(k);
            honda.push_back(h);
        };
        u32 cuantas = 0;
        for (std::size_t i = 0; i < porMirar.size() && static_cast<int>(juntos.size()) < puchiAjustes[2] && cuantas < static_cast<u32>(puchiAjustes[3]); i++) {
            const u32 k = porMirar[i];
            if (juntos.count(k) || (k != primera && !visto(k)))
                continue;
            if (i > 0) {
                const auto it = tiradas.find(k);
                if (it != tiradas.end() && it->second > 2)
                    continue;
                // Lo que ya está traducido en otra región no se repite aquí, salvo que sea de la misma función (v0.200.0)
                const int modo = puchiAjustes[8];
                if (modo && (honda[i] || modo & 8) && todas.count(k) && !(modo & 2 && pequena(cpu, k)))
                    continue;
                // Ni se mezcla el código de un módulo que se carga y se descarga con el que está siempre
                if (modo & 4 && honda[i] && movil.count(k >> 12) != movil.count(primera >> 12))
                    continue;
            }
            PuchiBloque b;
            if (!cpu.PuchiDecodificar(k, b, nullptr) || b.ins.empty())
                continue;
            cuantas += static_cast<u32>(b.ins.size());
            bool sigue = true;
            for (const PuchiInstr& x : b.ins) {
                if (const u32 s = saltoFijo(x.d, k & 1)) {
                    mira(s, esLlamada(x.d.opcode) ? std::min<u8>(honda[i] + 1, 200) : honda[i]);
                    sigue = conCondicion(x.d) || esLlamada(x.d.opcode);
                } else if (saltaPorRegistro(x.d)) {
                    sigue = conCondicion(x.d) || esLlamada(x.d.opcode);
                    const auto it = destinos.find(b.siguiente);
                    if (it != destinos.end())
                        for (u32 s : it->second)
                            if (s)
                                mira(s, esLlamada(x.d.opcode) ? std::min<u8>(honda[i] + 1, 200) : honda[i]);
                }
            }
            if (sigue)
                mira(b.siguiente, honda[i]);
            juntos.emplace(k, std::move(b));
        }
        if (juntos.empty() || !juntos.count(primera))
            continue;
        // 2. Otra vez, cortando donde empieza otro
        Traductor t;
        for (auto& [k, b] : juntos) {
            PuchiBloque corto;
            cpu.PuchiDecodificar(k, corto, &juntos);
            t.porClave[k] = static_cast<int>(t.bloques.size());
            t.bloques.push_back(std::move(corto));
        }
        auto r = std::make_unique<Region>();
        t.region = r.get();
        t.lentas = &lentas;
        t.nivelJunta = &nivelJunta;
        t.cabezas = &cabezas;
        t.forzada = intento > 1 ? primera : 0;
        r->primera = primera;
        r->casilla = nuevaCasilla();
        cuerpos.push_back(t.funcion());
        casillas.push_back(r->casilla);
        if (puchiAjustes[12])
            r->cuerpo = cuerpos.back().b;
        for (std::size_t i = 0; i < t.bloques.size(); i++) {
            const PuchiBloque& b = t.bloques[i];
            const u32 pc = b.clave & ~1u;
            const PuchiInstr& u = b.ins.back();
            r->rangos.push_back({pc, u.pc + u.d.inst_size});
            for (u32 p = pc >> 12; p <= (u.pc + u.d.inst_size - 1) >> 12; p++)
                if (std::find(r->paginas.begin(), r->paginas.end(), p) == r->paginas.end())
                    r->paginas.push_back(p);
            puchiMedidas.instrucciones += static_cast<u32>(b.ins.size());
            if (!t.entrada[i])
                continue;
            r->entradas.push_back(b.clave);
            r->numeros.push_back(static_cast<u32>(i));
            todas.try_emplace(b.clave, Entrada{b.clave, r->casilla, static_cast<u32>(i)});
            tocadas.push_back(b.clave);
        }
        if (!leerCodigo(*tablaPaginas, r->rangos, r->codigo))
            r->codigo.clear();
        puchiMedidas.bloques += static_cast<u32>(t.bloques.size());
        nuevas.push_back(std::move(r));
    }
    if (!nuevas.empty()) {
        puchiMedidas.regiones += static_cast<u32>(nuevas.size());
        const auto modulo = std::make_shared<Modulo>();
        if (instanciar(cuerpos, casillas, modulo->kb)) {
            puchiMedidas.kb += modulo->kb;
            modulo->vivas = static_cast<u32>(nuevas.size());
            puchiMedidas.vivas += static_cast<u32>(nuevas.size());
            const double ahora = emscripten_get_now();
            for (auto& r : nuevas) {
                r->nacida = ahora;
                r->modulo = modulo;
                r->sitio = static_cast<u32>(regiones.size());
                for (u32 p : r->paginas)
                    porPagina[p].push_back(r.get());
                regiones.push_back(std::move(r));
            }
        } else {
            // No debería pasar. Ese código se queda en el intérprete
            puchiMedidas.rechazados++;
            LOG_ERROR(Core_ARM11, "Módulo rechazado: {} regiones, desde {:08x}", nuevas.size(), nuevas[0]->entradas.empty() ? 0 : nuevas[0]->entradas[0]);
            for (auto& r : nuevas) {
                for (u32 k : r->entradas) {
                    const auto it = todas.find(k);
                    if (it != todas.end() && it->second.casilla == r->casilla)
                        todas.erase(it);
                    veces[k] = 100;
                }
                casillasLibres.push_back(r->casilla);
            }
        }
        // De la tabla rápida, solo lo que ha cambiado (v0.200.0): vaciarla entera costaba miles de búsquedas lentas después
        for (u32 k : tocadas)
            olvidaRapida(k);
    }
    const double tarda = emscripten_get_now() - t0;
    puchiMedidas.ms += tarda;
    puchiPresupuesto -= tarda;
}

// ---- Lo traducido, guardado entre sesiones (v0.202.0) ----
//
// Cada región lleva el código del juego con el que se hizo, así que da igual de cuándo sea: va a la reserva y solo se usa si la
// memoria tiene lo mismo. Lo único que cambia de una vez a otra son las direcciones de su tabla y de sus pasos (`arreglos`).
// Lo escribe y lo lee el mismo núcleo: la app no da lo de otra versión, y aquí se comprueba además la suma de todo

namespace {
constexpr u32 MAGIA = 0x54433350; // «P3CT»
std::vector<u8> bodega;
u32 bodegaHasta = 0; // regiones traducidas cuando se guardó por última vez

u32 claveBodega() {
    u32 h = 0x811C9DC5;
    for (u32 x : {(u32)puchiAjustes[2], (u32)puchiAjustes[3], (u32)puchiAjustes[5], (u32)puchiAjustes[6], (u32)puchiAjustes[8],
                  (u32)sizeof(DecodedInst), (u32)(uintptr_t)&puchiSalida, E_VFP, E_PAGINAS, E_FNZCV})
        h = (h ^ x) * 0x01000193;
    return h;
}

struct Escritor {
    std::vector<u8>& b;
    void dato(const void* p, std::size_t n) {
        const std::size_t i = b.size();
        b.resize(i + n);
        if (n)
            std::memcpy(b.data() + i, p, n);
    }
    void u(u32 v) {
        dato(&v, 4);
    }
    template <typename T>
    void lista(const std::vector<T>& v) {
        u(static_cast<u32>(v.size()));
        dato(v.data(), v.size() * sizeof(T));
    }
};

struct Lector {
    const u8* p;
    const u8* fin;
    bool bien = true;
    void dato(void* d, std::size_t n) {
        if (static_cast<std::size_t>(fin - p) < n) {
            bien = false;
            p = fin;
            return;
        }
        if (n)
            std::memcpy(d, p, n);
        p += n;
    }
    u32 u() {
        u32 v = 0;
        dato(&v, 4);
        return v;
    }
    template <typename T>
    void lista(std::vector<T>& v) {
        const u32 n = u();
        if (n > static_cast<std::size_t>(fin - p) / sizeof(T)) {
            bien = false;
            return;
        }
        v.resize(n);
        dato(v.data(), n * sizeof(T));
    }
};

void escribirRegion(Escritor& e, const PuchiEspacio::Region& r) {
    e.u(r.primera);
    e.lista(r.entradas);
    e.lista(r.numeros);
    e.lista(r.rangos);
    e.lista(r.codigo);
    e.lista(r.cuerpo);
    e.lista(r.arreglos);
    e.u(r.tamTabla);
    e.dato(r.tabla.get(), r.tamTabla * 4);
    e.u(static_cast<u32>(r.pasos.size()));
    for (const auto& b : r.pasos) {
        e.u(b->inst_count);
        e.dato(b->instructions.data(), b->inst_count * sizeof(DecodedInst));
    }
}

std::unique_ptr<PuchiEspacio::Region> leerRegion(Lector& l) {
    auto r = std::make_unique<PuchiEspacio::Region>();
    r->primera = l.u();
    l.lista(r->entradas);
    l.lista(r->numeros);
    l.lista(r->rangos);
    l.lista(r->codigo);
    l.lista(r->cuerpo);
    l.lista(r->arreglos);
    r->tamTabla = l.u();
    if (!l.bien || r->entradas.empty() || r->entradas.size() != r->numeros.size() || r->cuerpo.empty() || r->tamTabla > 1u << 16)
        return nullptr;
    if (r->tamTabla) {
        r->tabla = std::make_unique<u32[]>(r->tamTabla);
        l.dato(r->tabla.get(), r->tamTabla * 4);
    }
    const u32 pasos = l.u();
    if (!l.bien || pasos > 4096)
        return nullptr;
    for (u32 i = 0; i < pasos; i++) {
        auto b = std::make_unique<BasicBlock>();
        std::memset(static_cast<void*>(b.get()), 0, sizeof(BasicBlock));
        const u32 n = l.u();
        if (!l.bien || !n || n > 8)
            return nullptr;
        l.dato(b->instructions.data(), n * sizeof(DecodedInst));
        b->inst_count = static_cast<u16>(n);
        b->start_pc = b->end_pc = 1;
        b->SetHot();
        r->pasos.push_back(std::move(b));
    }
    for (const auto& [donde, cual] : r->arreglos) {
        if (donde + 5 > r->cuerpo.size() || cual > pasos || (cual == 0 && !r->tabla))
            return nullptr;
        const void* d = cual ? static_cast<const void*>(r->pasos[cual - 1].get()) : r->tabla.get();
        Codigo::poner(r->cuerpo.data() + donde, static_cast<u32>(reinterpret_cast<uintptr_t>(d)));
    }
    for (const auto& [a, b] : r->rangos) {
        if (b <= a)
            return nullptr;
        for (u32 p = a >> 12; p <= (b - 1) >> 12; p++)
            if (std::find(r->paginas.begin(), r->paginas.end(), p) == r->paginas.end())
                r->paginas.push_back(p);
    }
    return l.bien ? std::move(r) : nullptr;
}

// Todo lo traducido, de lo último que se ha usado a lo más viejo, hasta el tope
void hacerBodega() {
    std::vector<const PuchiEspacio::Region*> todas;
    for (const auto& e : espacios)
        for (const auto& r : e->regiones)
            todas.push_back(r.get());
    for (const auto& r : PuchiEspacio::guardadas)
        todas.push_back(r.get());
    for (const auto& l : llegadas)
        for (const auto& r : l->regiones)
            todas.push_back(r.get());
    std::erase_if(todas, [](const auto* r) { return r->cuerpo.empty() || r->codigo.empty(); });
    std::stable_sort(todas.begin(), todas.end(), [](const auto* a, const auto* b) { return puchiUsos[a->casilla] > puchiUsos[b->casilla]; });
    bodega.clear();
    Escritor e{bodega};
    e.u(MAGIA);
    e.u(claveBodega());
    e.u(0);
    e.u(0);
    e.u(0);
    std::unordered_map<u64, bool> ya; // la misma región en dos procesos
    std::vector<const PuchiEspacio::Region*> van;
    std::size_t bytes = 0;
    for (const auto* r : todas) {
        if (bytes + r->cuerpo.size() > static_cast<std::size_t>(puchiAjustes[12]) << 20)
            break;
        const u64 k = Common::ComputeHash64(r->codigo.data(), r->codigo.size()) ^ (static_cast<u64>(r->primera) << 32 | r->rangos.size());
        if (!ya.try_emplace(k, true).second)
            continue;
        bytes += r->cuerpo.size();
        van.push_back(r);
    }
    // Juntas en el módulo las que están juntas en la memoria: las de un mismo trozo del juego se usan y se dejan de usar a la vez
    std::sort(van.begin(), van.end(), [](const auto* a, const auto* b) { return a->primera < b->primera; });
    for (const auto* r : van)
        escribirRegion(e, *r);
    const u32 n = static_cast<u32>(van.size());
    const u64 suma = Common::ComputeHash64(bodega.data() + 20, bodega.size() - 20);
    std::memcpy(bodega.data() + 8, &n, 4);
    std::memcpy(bodega.data() + 12, &suma, 8);
}
} // namespace

#ifdef PUCHI_PRUEBAS
static bool bodegaEnSeguida = false; // en las pruebas, sin esperar a que se compile
#endif

static u32 ponerBodega(const u8* p, u32 n) {
    u64 suma = 0;
    Lector l{p, p + n};
    if (n < 20 || l.u() != MAGIA || l.u() != claveBodega())
        return 0;
    const u32 cuantas = l.u();
    l.dato(&suma, 8);
    if (suma != Common::ComputeHash64(p + 20, n - 20))
        return 0;
    u32 puestas = 0;
    for (u32 i = 0; i < cuantas && l.bien;) {
        auto ll = std::make_unique<Llegada>();
        std::vector<Codigo> cuerpos;
        std::vector<u32> casillas;
        for (; i < cuantas && ll->regiones.size() < 48; i++) {
            auto r = leerRegion(l);
            if (!r) {
                l.bien = false;
                break;
            }
            r->casilla = nuevaCasilla();
            r->deAntes = true;
            casillas.push_back(r->casilla);
            cuerpos.emplace_back().b = r->cuerpo;
            ll->regiones.push_back(std::move(r));
        }
        if (cuerpos.empty())
            break;
        u32 mayor = 0;
        const Codigo m = hacerModulo(cuerpos, casillas, mayor);
        ll->kb = static_cast<u32>(m.b.size() / 1024);
        puestas += static_cast<u32>(cuerpos.size());
#ifdef PUCHI_PRUEBAS
        if (bodegaEnSeguida)
            ll->estado = puchiInstanciar(m.b.data(), static_cast<int>(m.b.size()), ayudas, H_TOTAL, static_cast<int>(mayor + 1)) ? 1 : 2;
        else
#endif
        puchiInstanciarLuego(m.b.data(), static_cast<int>(m.b.size()), ayudas, H_TOTAL, static_cast<int>(mayor + 1), &ll->estado);
        llegadas.push_back(std::move(ll));
    }
    return puestas;
}

void PuchiRecogerCodigo() {
    if (llegadas.empty())
        return;
    std::erase_if(llegadas, [](std::unique_ptr<Llegada>& l) {
        if (!l->estado)
            return false;
        if (l->estado == 1) {
            const auto modulo = std::make_shared<PuchiEspacio::Modulo>();
            modulo->kb = l->kb;
            modulo->vivas = static_cast<u32>(l->regiones.size());
            puchiMedidas.kb += modulo->kb;
            puchiMedidas.deAntes += modulo->vivas;
            for (auto& r : l->regiones) {
                r->modulo = modulo;
                PuchiEspacio::guardar(std::move(r));
            }
        } else {
            for (auto& r : l->regiones)
                casillasLibres.push_back(r->casilla);
        }
        return true;
    });
}

// ---- Lo que se añade a FastInterp ----

u8** ARM_FastInterp::PuchiPaginas() const {
    return state_.page_pointers;
}

void ARM_FastInterp::PuchiPaso(InterpreterState* estado, BasicBlock* bloque) {
    static_cast<ARM_FastInterp*>(estado->puchi_cpu)->ExecuteBlock(bloque);
}

// Las instrucciones desde una clave hasta un salto, algo que no se traduce u otro bloque de la región
bool ARM_FastInterp::PuchiDecodificar(u32 k, PuchiBloque& b, const std::map<u32, PuchiBloque>* cortes) {
    const bool thumb = k & 1, antes = state_.thumb_mode;
    state_.thumb_mode = thumb;
    b.clave = k;
    b.ins.clear();
    b.ticks = 0;
    u32 pc = k & ~1u;
    while (b.ins.size() < 400) {
        const u32 aqui = clave(pc, thumb);
        if (!state_.page_pointers[pc >> 12] || (aqui != k && cortes && cortes->count(aqui)))
            break;
        PuchiInstr i;
        std::memset(static_cast<void*>(&i), 0, sizeof(i));
        i.pc = pc;
        i.tuberia = pc + (thumb ? 4 : 8);
        if (thumb) {
            const u16 a = ReadMemory16(pc);
            if ((a & 0xE000) == 0xE000 && (a & 0x1800) != 0)
                DecodeThumb32((static_cast<u32>(a) << 16) | ReadMemory16(pc + 2), pc, i.d);
            else
                DecodeThumb16(a, pc, i.d);
            i.d.ticks = 1;
        } else {
            const u32 a = ReadMemory32(pc);
            DecodeARM(a, pc, i.d);
            i.d.ticks = static_cast<u8>(Core::TicksForInstruction(false, a));
        }
        if (nuncaTraducida(i.d))
            break;
        if (ReadsPcAsSource(i.d))
            FoldPcSources(i.d, i.tuberia);
        b.ticks += i.d.ticks;
        b.ins.push_back(i);
        pc += i.d.inst_size;
        if (saltoFijo(i.d, thumb) || saltaPorRegistro(i.d))
            break;
    }
    b.siguiente = clave(pc, thumb);
    state_.thumb_mode = antes;
    return true;
}
} // namespace Core::FastInterp

extern "C" __attribute__((used, export_name("puchi_medida"))) double puchi_medida(int i) {
    const PuchiMedidas3ds& m = puchiMedidas;
    const double v[] = {(double)m.regiones, (double)m.vivas, (double)m.bloques, (double)m.instrucciones, (double)m.invalidadas,
                        (double)m.modulos, (double)m.kb, m.ms, (double)m.entradas, (double)m.interpretados, (double)m.vaciados,
                        (double)m.pasos, (double)m.vectores, (double)m.rechazados, m.mTicksTraducido, m.mTicksInterprete,
                        (double)m.salidas, (double)m.rehechas, (double)m.vueltas, (double)m.deAntes, (double)m.deAntesUsadas};
    return i >= 0 && i < (int)std::size(v) ? v[i] : 0;
}
// Lo traducido para la próxima vez (v0.202.0). 0: lo prepara, si hay bastante nuevo, y dice cuánto ocupa; 1: dónde está; 2: lo suelta
extern "C" __attribute__((used, export_name("puchi_codigo"))) double puchi_codigo(int que) {
    using namespace Core::FastInterp;
    if (que == 1)
        return static_cast<double>(reinterpret_cast<uintptr_t>(bodega.data()));
    if (que == 2) {
        std::vector<u8>().swap(bodega);
        return 0;
    }
    if (!puchiAjustes[12] || puchiMedidas.regiones < bodegaHasta + 40)
        return 0;
    bodegaHasta = puchiMedidas.regiones;
    hacerBodega();
    return static_cast<double>(bodega.size());
}
extern "C" __attribute__((used, export_name("puchi_codigo_poner"))) int puchi_codigo_poner(const u8* p, int n) {
    return static_cast<int>(Core::FastInterp::ponerBodega(p, static_cast<u32>(n)));
}
extern "C" __attribute__((used, export_name("puchi_ajuste"))) void puchi_ajuste(int i, int v) {
    if (i >= 0 && i < (int)std::size(puchiAjustes))
        puchiAjustes[i] = v;
}

#ifdef PUCHI_PRUEBAS
#include "core/arm/fastinterp/prueba_arm.inc"
#endif
#endif
