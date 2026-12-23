/* PuchiEmulator: traductor propio del procesador de la PlayStation (R3000A) a WebAssembly.
 *
 * Va por regiones, como el de la PlayStation 2 (nucleos/ps2/ee): la parte de una función del juego a la que se llega
 * con saltos fijos desde un bloque muy usado, en una función de WebAssembly con sus bucles y condiciones y con los
 * registros en variables. Las llamadas del juego son llamadas de WebAssembly por la tabla de funciones.
 *
 * Es exacto al ciclo respecto al intérprete de PCSX (sin la caché de instrucciones): el interruptor de cada salto, las
 * esperas de la multiplicación y del GTE y el retraso de las cargas son los mismos. Los ciclos van en una variable
 * de 64 bits, `d`: los que faltan para el siguiente suceso de la consola, en negativo y con 16 bits de fracción. Al
 * acabar cada bloque, si ya no faltan, la región sale y el bucle de fuera hace lo mismo que el intérprete. */
#include <algorithm>
#include <cstddef>
#include <cstdio>
#include <cstring>
#include <emscripten.h>
#include <functional>
#include <memory>
#include <unordered_map>
#include <vector>
#include "psxcommon.h"
#include "r3000a.h"
#include "psxmem.h"
#include "gte.h"
#include "psxbios.h"
#include "psxevents.h"
#include "psxhw.h"
#include "Emisor.h"
#include "Traductor.h"

extern "C" {
u8 puchi_marcas[0x200000 / 64];
int puchi_traductor = 1;
void psxBiosCheckBranch(void);
}

namespace PuchiPsx {

#define R psxRegs

struct Medidas {
    u32 regiones = 0, vivas = 0, quitadas = 0, fallidas = 0, instrucciones = 0;
    double kb = 0, ms = 0, msModulos = 0;
    u64 entradas = 0, interpretados = 0;
    u32 comprobadas = 0, conCodigo = 0;
};
static Medidas g_m;
static struct {
    u32 umbral = 1000, maxInstrucciones = 1200;
    bool presupuesto = true;
} g_o;

//---- Los ciclos ----

static inline void Suelta(s64 d) {
    R.cycle = R.next_interupt + static_cast<u32>(static_cast<s32>(d >> 16));
    R.subCycle = static_cast<u32>(d) & 0xFFFF;
}
static inline s64 Toma() { return static_cast<s64>(static_cast<s32>(R.cycle - R.next_interupt)) * 65536 + R.subCycle; }

/// Una región sale: 0, al acabar un bloque con su salto; 1, a mitad de un bloque; 2, en una instrucción que tiene que
/// hacer el intérprete; 3, como 0, con una carga que ve la instrucción siguiente. Salvo en 0, los ciclos llevan CORTE,
/// para que salgan también las funciones que la han llamado
static u32 g_salida = 0;
static u32 g_cambiosCop2 = 0;    //veces que el juego ha permitido o prohibido el GTE

//---- Funciones que llama el código traducido ----

static inline u32 Pendientes() { return psxHu32ref(0x1070) & psxHu32ref(0x1074); }
/// Tras tocar el hardware: si han cambiado las interrupciones pendientes, se miran en el siguiente salto
static inline s64 Mira(u32 antes) {
    if (Pendientes() != antes) R.next_interupt = R.cycle;
    //Los contadores no pasan por la lista de sucesos cuando el juego los cambia
    const u32 contador = R.psxNextsCounter + R.psxNextCounter;
    if (static_cast<s32>(R.next_interupt - contador) > 0) R.next_interupt = contador;
    return Toma();
}
static s64 g_d;    //los ciclos tras una lectura lenta, para no devolver dos valores
static u32 Ay_Lee8(u32 a, s64 d) {
    Suelta(d);
    const u32 p = Pendientes(), v = psxMemRead8(&R, a);
    g_d = Mira(p);
    return v;
}
static u32 Ay_Lee16(u32 a, s64 d) {
    Suelta(d);
    const u32 p = Pendientes(), v = psxMemRead16(&R, a);
    g_d = Mira(p);
    return v;
}
static u32 Ay_Lee32(u32 a, s64 d) {
    Suelta(d);
    const u32 p = Pendientes(), v = psxMemRead32(&R, a);
    g_d = Mira(p);
    return v;
}
static s64 Ay_G8(u32 a, u32 v, s64 d) {
    Suelta(d);
    const u32 p = Pendientes();
    psxMemWrite8(&R, a, v);
    return Mira(p);
}
static s64 Ay_G16(u32 a, u32 v, s64 d) {
    Suelta(d);
    const u32 p = Pendientes();
    psxMemWrite16(&R, a, v);
    return Mira(p);
}
static s64 Ay_G32(u32 a, u32 v, s64 d) {
    Suelta(d);
    const u32 p = Pendientes();
    psxMemWrite32(&R, a, v);
    return Mira(p);
}
/// Se ha escrito en una línea de la RAM con código traducido
static s64 Ay_Codigo(u32 a, u32, s64 d) {
    const u32 antes = g_m.quitadas;
    puchi_limpia(a & ~3u, 1);
    if (g_m.quitadas == antes) return d;
    Suelta(d);
    R.next_interupt = R.cycle;
    return Toma();
}
static s64 Ay_EsperaGte(u32 op, u32, s64 d) {
    Suelta(d);
    gteCheckStall(op & 0x3F);
    return Toma();
}
static u32 Ay_Mfc2(u32 r, s64) { return MFC2(&R.CP2, static_cast<int>(r)); }
static s64 Ay_Mtc2(u32 r, u32 v, s64 d) {
    MTC2(&R.CP2, v, static_cast<int>(r));
    return d;
}
static s64 Ay_Ctc2(u32 r, u32 v, s64 d) {
    CTC2(&R.CP2, v, static_cast<int>(r));
    return d;
}
static s64 Ay_Divide(u32 a, u32 b, s64 d) {
    if (!b) {
        R.GPR.r[33] = a;
        R.GPR.r[32] = a & 0x80000000 ? 1 : 0xFFFFFFFF;
    } else if (a == 0x80000000 && b == 0xFFFFFFFF) {
        R.GPR.r[32] = 0x80000000;
        R.GPR.r[33] = 0;
    } else {
        R.GPR.r[32] = static_cast<u32>(static_cast<s32>(a) / static_cast<s32>(b));
        R.GPR.r[33] = static_cast<u32>(static_cast<s32>(a) % static_cast<s32>(b));
    }
    return d;
}
static s64 Ay_DivideU(u32 a, u32 b, s64 d) {
    R.GPR.r[32] = b ? a / b : 0xFFFFFFFF;
    R.GPR.r[33] = b ? a % b : a;
    return d;
}
/// Una carga en el hueco de un salto a una dirección que no se sabía: 1 si la primera instrucción de allí ve el valor viejo
static s64 Ay_VeCarga(u32 r, u32 dir, s64);

/// Una instrucción que hace el intérprete: cambia de modo, excepciones y llamadas a la BIOS imitada. Acaba la región
static s64 Ay_Rara(u32 op, u32 pc, s64 d) {
    Suelta(d);
    R.pc = pc + 4;
    puchi_rara(&R, op);
    g_salida = 1;
    return Toma();
}

enum Ayuda : u32 { A_LEE8, A_LEE16, A_LEE32, A_G8, A_G16, A_G32, A_CODIGO, A_ESPERA, A_MFC2, A_MTC2, A_CTC2, A_DIV, A_DIVU, A_RARA, A_VECARGA, AYUDAS };
static const void* const g_ayudas[AYUDAS] = {
    (const void*)&Ay_Lee8, (const void*)&Ay_Lee16, (const void*)&Ay_Lee32, (const void*)&Ay_G8, (const void*)&Ay_G16, (const void*)&Ay_G32,
    (const void*)&Ay_Codigo, (const void*)&Ay_EsperaGte, (const void*)&Ay_Mfc2, (const void*)&Ay_Mtc2, (const void*)&Ay_Ctc2,
    (const void*)&Ay_Divide, (const void*)&Ay_DivideU, (const void*)&Ay_Rara, (const void*)&Ay_VeCarga};
/// Tipos: 0, región (ciclos, hondo) → ciclos; 1, lectura; 2, el resto
static const u8 g_tipos[AYUDAS] = {1, 1, 1, 2, 2, 2, 2, 2, 1, 2, 2, 2, 2, 2, 2};

/// Lo que hay en la casilla de una función sin traducir: quien llama ya ha dejado la dirección en regs->pc
static s64 Falta(s64 d, u32) { return d; }
static u32 Puntero(const volatile void* p) { return static_cast<u32>(reinterpret_cast<uintptr_t>(p)); }
static int DirFalta() { return static_cast<int>(reinterpret_cast<uintptr_t>(&Falta)); }

#ifdef PUCHI_PSX_DIAG
//Banco de pruebas: dónde se interpreta y por qué se sale de las regiones
static std::unordered_map<u32, u32> g_quien[5];
#define CUENTA(k, pc) g_quien[k][pc]++
static u32 g_parar = 0;    //hasta dónde va un programa de Azar.inc
#else
#define CUENTA(k, pc)
#endif

//---- Instrucciones ----

static inline u32 OP(u32 i) { return i >> 26; }
static inline u32 RS(u32 i) { return (i >> 21) & 31; }
static inline u32 RT(u32 i) { return (i >> 16) & 31; }
static inline u32 RD(u32 i) { return (i >> 11) & 31; }
static inline u32 SA(u32 i) { return (i >> 6) & 31; }
static inline u32 FN(u32 i) { return i & 63; }
static inline s32 IMM(u32 i) { return static_cast<s16>(i); }

constexpr u32 LO = 32, HI = 33, NR = 34;

struct Usos {
    u64 lee = 0, escribe = 0;
    bool conocida = true;    //la hace la región
    bool carga = false;      //escribe rt con el retraso de una carga
    bool mezcla = false;     //LWL y LWR: rt se lee con el valor nuevo
    bool salto = false;
};
static Usos UsosDe(u32 i) {
    Usos u;
    auto lee = [&](u32 r) { if (r) u.lee |= 1ull << r; };
    auto esc = [&](u32 r) { if (r) u.escribe |= 1ull << r; };
    switch (OP(i)) {
    case 0:
        switch (FN(i)) {
        case 0: case 2: case 3: lee(RT(i)); esc(RD(i)); break;
        case 4: case 6: case 7: case 32: case 33: case 34: case 35: case 36: case 37: case 38: case 39: case 42: case 43:
            lee(RS(i)); lee(RT(i)); esc(RD(i)); break;
        case 8: lee(RS(i)); u.salto = true; break;
        case 9: lee(RS(i)); esc(RD(i)); u.salto = true; break;
        case 16: lee(HI); esc(RD(i)); break;
        case 17: lee(RS(i)); esc(HI); break;
        case 18: lee(LO); esc(RD(i)); break;
        case 19: lee(RS(i)); esc(LO); break;
        case 24: case 25: case 26: case 27: lee(RS(i)); lee(RT(i)); esc(LO); esc(HI); break;
        default: u.conocida = false;
        }
        break;
    case 1: lee(RS(i)); u.salto = true; if (RT(i) == 16 || RT(i) == 17) esc(31); break;
    case 2: u.salto = true; break;
    case 3: esc(31); u.salto = true; break;
    case 4: case 5: lee(RS(i)); lee(RT(i)); u.salto = true; break;
    case 6: case 7: lee(RS(i)); u.salto = true; break;
    case 8: case 9: case 10: case 11: case 12: case 13: case 14: lee(RS(i)); esc(RT(i)); break;
    case 15: esc(RT(i)); break;
    case 16:
        //Solo MFC0 de los registros que se pueden leer
        if (RS(i) == 0 && !(0x417u >> RD(i) & 1)) { esc(RT(i)); u.carga = true; }
        else u.conocida = false;
        break;
    case 18:
        if (RS(i) & 16) break;
        if (RS(i) == 0 || RS(i) == 2) { esc(RT(i)); u.carga = true; }
        else if (RS(i) == 4 || RS(i) == 6) lee(RT(i));
        else u.conocida = false;
        break;
    case 32: case 33: case 35: case 36: case 37: lee(RS(i)); esc(RT(i)); u.carga = true; break;
    case 34: case 38: lee(RS(i)); lee(RT(i)); esc(RT(i)); u.carga = u.mezcla = true; break;
    case 40: case 41: case 42: case 43: case 46: lee(RS(i)); lee(RT(i)); break;
    case 50: case 58: lee(RS(i)); break;
    default: u.conocida = false;
    }
    return u;
}
static bool EsSalto(u32 i) { return (OP(i) >= 1 && OP(i) <= 7) || (i & 0xFC00003E) == 8; }
/// Si una instrucción ve el valor viejo de un registro que se acaba de cargar
static bool VeViejo(u32 i, u32 r) {
    const Usos u = UsosDe(i);
    if (!u.conocida) return true;
    if (u.carga && RT(i) == r) return true;    //otra carga del mismo registro anula la primera
    if (u.mezcla) return RS(i) == r;
    return (u.lee >> r) & 1;
}
static u32 Destino(u32 i, u32 pc) {
    if (OP(i) == 2 || OP(i) == 3) return ((pc + 4) & 0xF0000000) | ((i & 0x03FFFFFF) << 2);
    return pc + 4 + static_cast<u32>(IMM(i) * 4);
}

//---- El código del juego ----

/// Dónde está una dirección del programa, o nulo si no es RAM ni la BIOS
static const u32* Codigo_(u32 pc) {
    const u32 f = pc & 0x1FFFFFFF, seg = pc >> 29;
    if ((pc & 3) || (seg != 0 && seg != 4 && seg != 5)) return nullptr;
    if (f < 0x800000) return reinterpret_cast<const u32*>(R.ptrs.psxM + (f & 0x1FFFFF));
    if (f - 0x1FC00000 < 0x80000) return reinterpret_cast<const u32*>(R.ptrs.psxR + (f - 0x1FC00000));
    return nullptr;
}

struct Tramo {
    u32 ini, n;    //en la RAM, en palabras
    u32 desde;     //dónde está su copia en Region::copia
};
struct Region {
    u32 pc = 0, casilla = 0, instrucciones = 0;
    bool viva = true;
    std::vector<Tramo> tramos;
    std::vector<u32> copia;    //el código del que salió, para saber si ha cambiado
};
static std::vector<std::unique_ptr<Region>> g_regiones;
/// Las regiones que tienen código en cada página de 4 KB de la RAM
static std::vector<Region*> g_paginas[512];
/// Una palabra por instrucción de cada página: las veces que se ha ejecutado, o la casilla de su región
struct Pagina { u32 v[1024]; };
constexpr u32 REGION = 0x80000000, NUNCA = 0x40000000;
//Una dirección que no se pudo traducir se vuelve a probar tras estas veces
constexpr u32 REINTENTO = 100000;
static Pagina* g_usos[3 * (512 + 128)];
static std::unordered_map<u32, std::vector<u32>> g_saltos;

static u32* Uso(u32 pc) {
    const u32 f = pc & 0x1FFFFFFF, seg = pc >> 29;
    if ((pc & 3) || (seg != 0 && seg != 4 && seg != 5)) return nullptr;
    u32 p;
    if (f < 0x200000) p = f >> 12;
    else if (f - 0x1FC00000 < 0x80000) p = 512 + ((f - 0x1FC00000) >> 12);
    else return nullptr;
    Pagina*& q = g_usos[(seg ? seg - 3 : 0) * 640 + p];
    if (!q) q = new Pagina();
    return &q->v[(f & 0xFFF) >> 2];
}

//---- Tabla de funciones ----

EM_JS_DEPS(puchi_psx, "$wasmTable");
EM_JS(int, puchi_psx_reserva, (int n, int falta), {
    const base = wasmTable.length;
    wasmTable.grow(n);
    const f = wasmTable.get(falta);
    for (let i = 0; i < n; i++) wasmTable.set(base + i, f);
    return base;
});
EM_JS(void, puchi_psx_suelta, (int casilla, int falta), { wasmTable.set(casilla, wasmTable.get(falta)); });
EM_JS(int, puchi_psx_modulo, (const void* p, int n, const void* ayudas, int cuantas, int casilla), {
    try {
        let e = Module['puchiPsx'];
        if (!e) {
            e = Module['puchiPsx'] = { e: { m: wasmMemory, t: wasmTable } };
            for (let i = 0; i < cuantas; i++) e.e['a' + i] = wasmTable.get(HEAPU32[(ayudas >> 2) + i]);
        }
        const m = new WebAssembly.Module(HEAPU8.slice(p, p + n));
        wasmTable.set(casilla, new WebAssembly.Instance(m, e).exports.f);
        return 1;
    } catch (err) {
        console.error('traductor de PlayStation: ' + err);
        return 0;
    }
});

static std::unordered_map<u32, u32> g_casillas;
static u32 g_libre = 0, g_libres = 0;
/// Casillas de la RAM en 0x80000000, para los saltos por registro
static u32* g_mapa[512];
static u32 g_nada[1024];

static u32 CasillaDe(u32 pc) {
    auto it = g_casillas.find(pc);
    if (it != g_casillas.end()) return it->second;
    if (!g_libres) {
        g_libres = 512;
        g_libre = static_cast<u32>(puchi_psx_reserva(static_cast<int>(g_libres), DirFalta()));
    }
    g_libres--;
    const u32 n = g_libre++;
    g_casillas.emplace(pc, n);
    if (pc - 0x80000000 < 0x200000) {
        u32*& p = g_mapa[(pc - 0x80000000) >> 12];
        if (p == g_nada) {
            p = new u32[1024];
            memcpy(p, g_nada, sizeof(g_nada));
        }
        p[(pc & 0xFFF) >> 2] = n;
    }
    return n;
}

//---- La región ----

enum Final : u8 { F_CAE, F_SALTA, F_COND, F_LLAMA, F_LLAMA_R, F_REGISTRO, F_RARA };

/// Dónde está cada registro: en la memoria (gM), en su variable (gL) o es un número conocido (gK)
enum : u8 { gM = 1, gL = 2, gK = 4 };
struct Estado {
    u8 g[NR];
    u32 k[NR];
    void EnMemoria() {
        memset(g, gM, sizeof(g));
        memset(k, 0, sizeof(k));
    }
};

struct Nodo {
    u32 dir = 0;
    const u32* cod = nullptr;
    u32 n = 0;
    s32 salto = -1;
    bool fuera = false;
    Final fin = F_CAE;
    s32 cae = -1, salta = -1;
    std::vector<s32> casos, sig, ant, hijos;
    s32 orden = -1, idom = -1;
    u32 llegadas = 0;
    bool cabecera = false, encuentro = false, llama = false;
    u64 lee = 0, toca = 0, mata = 0, usados = 0;
    u64 bToca = 0, bUsa = 0;
    bool bandLee = false, bandMata = false, bandViva = false;    //las banderas del GTE
    bool bLlama = false, fija = false;
    std::vector<std::unique_ptr<Estado>> llegan, vuelven;
    std::unique_ptr<Estado> entrada;
};

struct Traduccion {
    std::vector<Nodo> n;
    std::vector<s32> rpo;
    u32 total = 0;
    s64 paso = 0;    //ciclos de una instrucción, con 16 bits de fracción
    Codigo cuerpo;
    Codigo* c = &cuerpo;
    std::vector<u8> tipos;
    int pasada = 1;
    Estado s;
    u32 pend = 0;    //instrucciones sin sumar todavía a los ciclos
    //La carga que aún no ha llegado a su registro
    u32 pr = 0, pl = 0;
    u32 turno = 0;
    u64 escritos = 0;
    u32 ram = 0, scratch = 0;
    bool esperas = true;    //las de la multiplicación y el GTE (Config.DisableStalls las quita)

    //---- Variables ----

    enum : u32 { V_D = 0, V_HONDO = 1 };
    u32 reg[NR];
    enum Temporal : u32 { T_DIR, T_VAL, T_CARGA0, T_CARGA1, T_COND, T_JR, T_AUX, T_LARGO, TEMPORALES };
    u32 temp[TEMPORALES];
    u32 Var(u32 r) {
        if (reg[r] == ~0u) {
            reg[r] = 2 + static_cast<u32>(tipos.size());
            tipos.push_back(I32);
        }
        return reg[r];
    }
    u32 Tmp(u32 t) {
        if (temp[t] == ~0u) {
            temp[t] = 2 + static_cast<u32>(tipos.size());
            tipos.push_back(t == T_LARGO ? I64 : I32);
        }
        return temp[t];
    }

    //---- Registros ----

    static u32 Dir(u32 r) { return Puntero(&R.GPR.r[r]); }
    bool EsK(u32 r) const { return !r || (s.g[r] & gK); }
    u32 K(u32 r) const { return r ? s.k[r] : 0; }
    void Lee(u32 r) {
        if (EsK(r)) { c->I(K(r)); return; }
        if (!(s.g[r] & gL)) {
            c->I(0);
            c->M(W_L32, Dir(r));
            c->PonYLee(Var(r));
            s.g[r] |= gL;
            return;
        }
        c->Lee(Var(r));
    }
    void Esc(u32 r) {
        if (!r) { c->O(W_TIRA); return; }
        c->Pon(Var(r));
        s.g[r] = gL;
        escritos |= 1ull << r;
    }
    void EscK(u32 r, u32 v) {
        if (!r) return;
        s.g[r] = gK;
        s.k[r] = v;
        escritos |= 1ull << r;
    }
    void Vuelca(u32 r) {
        if (!r || (s.g[r] & gM)) return;
        c->I(Codigo::Alta(Dir(r)));
        if (s.g[r] & gK) c->I(s.k[r]);
        else c->Lee(Var(r));
        c->M(W_E32, Codigo::Baja(Dir(r)));
        s.g[r] |= gM;
    }
    void VuelcaTodo() { for (u32 r = 1; r < NR; r++) Vuelca(r); }
    void OlvidaTodo() { for (u32 r = 1; r < NR; r++) s.g[r] = gM; }
    void PonMem(const volatile void* p, u32 v) {
        c->I(Codigo::Alta(Puntero(p)));
        c->I(v);
        c->M(W_E32, Codigo::Baja(Puntero(p)));
    }

    //---- Ciclos ----

    s64 Pendiente() const { return static_cast<s64>(pend) * paso; }
    void SumaCiclos() {
        if (!pend) return;
        c->Lee(V_D);
        c->L(Pendiente());
        c->O(W_SUMA64);
        c->Pon(V_D);
        pend = 0;
    }
    /// Los ciclos de verdad en este punto, contando la instrucción en curso
    void LeeD() {
        c->Lee(V_D);
        if (pend) { c->L(Pendiente()); c->O(W_SUMA64); }
    }
    void PonD() {
        if (pend) { c->L(Pendiente()); c->O(W_RESTA64); }
        c->Pon(V_D);
    }
    void Llama(u32 a) { c->O(W_LLAMA, a); }

    //---- Memoria ----

    /// La dirección de un acceso en T_DIR, o conocida
    bool Direccion(u32 i, u32& k) {
        const u32 rs = RS(i);
        if (EsK(rs)) { k = K(rs) + static_cast<u32>(IMM(i)); return true; }
        Lee(rs);
        if (IMM(i)) { c->I(static_cast<u32>(IMM(i))); c->O(W_SUMA); }
        c->Pon(Tmp(T_DIR));
        return false;
    }
    static bool EsRam(u32 a) { return !(a & 0x5F800000); }
    static bool EsScratch(u32 a) { return (a & 0x7FFFFC00) == 0x1F800000; }
    void PideRam() {
        c->Lee(Tmp(T_DIR));
        c->I(0x5F800000);
        c->O(W_Y);
        c->O(W_EQZ);
    }
    void PideScratch() {
        c->Lee(Tmp(T_DIR));
        c->I(0x7FFFFC00);
        c->O(W_Y);
        c->I(0x1F800000);
        c->O(W_EQ);
    }
    /// Deja en la pila lo leído. `m`: la parte de la dirección que el intérprete quita (alineación)
    void LeeMem(u8 op, Ayuda ay, u32 m, bool conocida, u32 k) {
        const u32 ma = ~m;
        if (conocida) {
            if (EsRam(k)) { c->I(0); c->M(op, ram + (k & 0x1FFFFF & ma)); return; }
            if (EsScratch(k)) { c->I(0); c->M(op, scratch + (k & 0x3FF & ma)); return; }
            c->I(k & ma);
            LeeLento(op, ay);
            return;
        }
        PideRam();
        c->O(W_SI, I32);
        c->Lee(Tmp(T_DIR));
        c->I(0x1FFFFF & ma);
        c->O(W_Y);
        c->M(op, ram);
        c->O(W_SINO);
        PideScratch();
        c->O(W_SI, I32);
        c->Lee(Tmp(T_DIR));
        c->I(0x3FF & ma);
        c->O(W_Y);
        c->M(op, scratch);
        c->O(W_SINO);
        c->Lee(Tmp(T_DIR));
        if (m) { c->I(ma); c->O(W_Y); }
        LeeLento(op, ay);
        c->O(W_FIN);
        c->O(W_FIN);
    }
    void LeeLento(u8 op, Ayuda ay) {
        LeeD();
        Llama(ay);
        if (op == W_L8S) c->O(W_EXT8_S);
        if (op == W_L16S) c->O(W_EXT16_S);
        c->I(0);
        c->M(W_L64, Puntero(&g_d));
        PonD();
    }
    void MiraCodigo(bool conocida, u32 k) {
        //¿Es una línea con código traducido?
        if (conocida) {
            c->I(0);
            c->M(W_L8U, Puntero(puchi_marcas) + ((k & 0x1FFFFF) >> 6));
        } else {
            c->Lee(Tmp(T_DIR));
            c->I(6);
            c->O(W_SHR_U);
            c->I(0x7FFF);
            c->O(W_Y);
            c->M(W_L8U, Puntero(puchi_marcas));
        }
        c->O(W_SI, 0x40);
        if (conocida) c->I(k);
        else c->Lee(Tmp(T_DIR));
        c->I(0);
        LeeD();
        Llama(A_CODIGO);
        PonD();
        c->O(W_FIN);
    }
    template<class Fn>
    void EscribeMem(u8 op, Ayuda ay, bool conocida, u32 k, Fn&& valor) {
        const u32 ms = op == W_E32 ? 0x3FC : op == W_E16 ? 0x3FE : 0x3FF;
        auto lento = [&]() {
            if (conocida) c->I(k);
            else c->Lee(Tmp(T_DIR));
            valor();
            LeeD();
            Llama(ay);
            PonD();
        };
        if (conocida) {
            if (EsRam(k)) { c->I(Codigo::Alta(ram + (k & 0x1FFFFF))); valor(); c->M(op, Codigo::Baja(ram + (k & 0x1FFFFF))); MiraCodigo(true, k); }
            else if (EsScratch(k)) { c->I(Codigo::Alta(scratch + (k & ms))); valor(); c->M(op, Codigo::Baja(scratch + (k & ms))); }
            else lento();
            return;
        }
        PideRam();
        c->O(W_SI, 0x40);
        c->Lee(Tmp(T_DIR));
        c->I(0x1FFFFF);
        c->O(W_Y);
        c->I(ram);
        c->O(W_SUMA);
        valor();
        c->M(op, 0);
        MiraCodigo(false, 0);
        c->O(W_SINO);
        PideScratch();
        c->O(W_SI, 0x40);
        c->Lee(Tmp(T_DIR));
        c->I(ms);
        c->O(W_Y);
        c->I(scratch);
        c->O(W_SUMA);
        valor();
        c->M(op, 0);
        c->O(W_SINO);
        lento();
        c->O(W_FIN);
        c->O(W_FIN);
    }

    //---- Retraso de las cargas ----

    /// Lo cargado, en la pila. `retrasa`: la instrucción siguiente ve todavía el valor viejo
    void Carga(u32 rt, bool retrasa) {
        if (!rt) { c->O(W_TIRA); return; }
        if (!retrasa) { Esc(rt); return; }
        turno ^= 1;
        npl = Tmp(T_CARGA0 + turno);
        npr = rt;
        c->Pon(npl);
    }
    u32 npr = 0, npl = 0;
    void LlegaCarga() {
        if (!pr) return;
        const u32 r = pr;
        pr = 0;
        c->Lee(pl);
        Esc(r);
    }
    /// La carga pendiente, como la deja el intérprete: antes de la instrucción siguiente (1) o ya dentro de ella (0)
    void CargaAlInterprete(u32 sitio) {
        c->I(Codigo::Alta(Puntero(&R.dloadReg[0])));
        c->I(pr << (8 * sitio));
        c->M(W_E16, Codigo::Baja(Puntero(&R.dloadReg[0])));
        c->I(Codigo::Alta(Puntero(&R.dloadVal[sitio])));
        c->Lee(pl);
        c->M(W_E32, Codigo::Baja(Puntero(&R.dloadVal[sitio])));
        c->I(Codigo::Alta(Puntero(&R.dloadSel)));
        c->I(0);
        c->M(W_E8, Codigo::Baja(Puntero(&R.dloadSel)));
    }

    //---- Esperas de la multiplicación ----

    void LeeCiclo() {
        c->I(0);
        c->M(W_L32, Puntero(&R.next_interupt));
        LeeD();
        c->L(16);
        c->O(W_SHR_S64);
        c->O(W_BAJA);
        c->O(W_SUMA);
    }
    void EsperaHiLo() {
        if (!esperas) return;
        c->I(0);
        c->M(W_L32, Puntero(&R.muldivBusyCycle));
        LeeCiclo();
        c->O(W_RESTA);
        c->PonYLee(Tmp(T_AUX));
        c->I(37);
        c->O(W_LE_U);
        c->O(W_SI, 0x40);
        c->Lee(V_D);
        c->Lee(Tmp(T_AUX));
        c->O(W_EXT_U);
        c->L(16);
        c->O(W_SHL64);
        c->O(W_SUMA64);
        c->Pon(V_D);
        c->O(W_FIN);
    }
    /// El ciclo en el que acaba: el de ahora más lo que haya en la pila
    void Ocupada() {
        c->Pon(Tmp(T_AUX));
        c->I(Codigo::Alta(Puntero(&R.muldivBusyCycle)));
        LeeCiclo();
        c->Lee(Tmp(T_AUX));
        c->O(W_SUMA);
        c->M(W_E32, Codigo::Baja(Puntero(&R.muldivBusyCycle)));
    }

    //---- Una instrucción ----

    void Bin(u8 op, u32 rd, u32 a, u32 b) {
        if (!rd) return;
        Lee(a);
        Lee(b);
        c->O(op);
        Esc(rd);
    }
    void Inmediato(u8 op, u32 rt, u32 rs, u32 k) {
        if (!rt) return;
        Lee(rs);
        c->I(k);
        c->O(op);
        Esc(rt);
    }
    void Mueve(u32 rd, u32 rs) {
        if (!rd || rd == rs) { if (rd) escritos |= 1ull << rd; return; }
        if (EsK(rs)) { EscK(rd, K(rs)); return; }
        Lee(rs);
        Esc(rd);
    }
    /// Una suma con desbordamiento es una excepción: la hace el intérprete
    void SumaConExcepcion(u32 pc, u32 rd, bool resta, bool hueco, const std::function<void()>& b, bool bK, u32 kb, u32 ra) {
        if (EsK(ra) && bK) {
            const s64 v = resta ? static_cast<s64>(static_cast<s32>(K(ra))) - static_cast<s32>(kb) : static_cast<s64>(static_cast<s32>(K(ra))) + static_cast<s32>(kb);
            if (v == static_cast<s32>(v) || hueco) { EscK(rd, static_cast<u32>(v)); return; }
        }
        Lee(ra);
        b();
        c->O(resta ? W_RESTA : W_SUMA);
        if (hueco) { Esc(rd); return; }
        const u32 t = Tmp(T_VAL);
        c->PonYLee(t);
        Lee(ra);
        c->O(W_OX);
        if (resta) { Lee(ra); b(); }
        else { c->Lee(t); b(); }
        c->O(W_OX);
        c->O(W_Y);
        c->I(0);
        c->O(W_LT_S);
        c->O(W_SI, 0x40);
        {
            const Estado copia = s;
            const u32 cp = pend;
            if (pr) CargaAlInterprete(1);
            VuelcaTodo();
            pend--;
            PonMem(&R.pc, pc);
            PonMem(&g_salida, 2);
            LeeD();
            c->L(CORTE);
            c->O(W_SUMA64);
            c->O(W_VUELVE);
            s = copia;
            pend = cp;
        }
        c->O(W_FIN);
        c->Lee(t);
        Esc(rd);
    }
    void Instruccion(u32 i, u32 pc, bool hueco, bool retrasa) {
        const u32 rs = RS(i), rt = RT(i), rd = RD(i), sa = SA(i);
        const u32 imm = static_cast<u32>(IMM(i)), uimm = i & 0xFFFF;
        switch (OP(i)) {
        case 0:
            switch (FN(i)) {
            case 0: case 2: case 3: {
                if (!rd) return;
                const u8 op = FN(i) == 0 ? W_SHL : FN(i) == 2 ? W_SHR_U : W_SHR_S;
                if (EsK(rt)) { const u32 v = K(rt); EscK(rd, op == W_SHL ? v << sa : op == W_SHR_U ? v >> sa : static_cast<u32>(static_cast<s32>(v) >> sa)); return; }
                if (!sa) { Mueve(rd, rt); return; }
                Inmediato(op, rd, rt, sa);
                return;
            }
            case 4: Bin(W_SHL, rd, rt, rs); return;
            case 6: Bin(W_SHR_U, rd, rt, rs); return;
            case 7: Bin(W_SHR_S, rd, rt, rs); return;
            case 16: case 18: EsperaHiLo(); Mueve(rd, FN(i) == 16 ? HI : LO); return;
            case 17: MueveHL(HI, rs); return;
            case 19: MueveHL(LO, rs); return;
            case 24: case 25: {
                const bool sig = FN(i) == 24;
                //7, 11 o 15 ciclos según los bits de rs
                if (sig) { Lee(rs); Lee(rs); c->I(21); c->O(W_SHR_S); c->O(W_OX); }
                else Lee(rs);
                c->I(1);
                c->O(W_O);
                c->O(W_CLZ);
                c->PonYLee(Tmp(T_AUX));
                c->I(11);
                c->O(W_LT_U);
                c->I(2);
                c->O(W_SHL);
                c->Lee(Tmp(T_AUX));
                c->I(22);
                c->O(W_LT_U);
                c->I(2);
                c->O(W_SHL);
                c->O(W_SUMA);
                c->I(7);
                c->O(W_SUMA);
                Ocupada();
                const u32 t = Tmp(T_LARGO);
                Lee(rs);
                c->O(sig ? W_EXT_S : W_EXT_U);
                Lee(rt);
                c->O(sig ? W_EXT_S : W_EXT_U);
                c->O(W_MUL64);
                c->PonYLee(t);
                c->O(W_BAJA);
                Esc(LO);
                c->Lee(t);
                c->L(32);
                c->O(W_SHR_U64);
                c->O(W_BAJA);
                Esc(HI);
                return;
            }
            case 26: case 27:
                c->I(37);
                Ocupada();
                Lee(rs);
                Lee(rt);
                c->Lee(V_D);
                Llama(FN(i) == 26 ? A_DIV : A_DIVU);
                c->Pon(V_D);
                s.g[LO] = s.g[HI] = gM;
                return;
            case 32: SumaConExcepcion(pc, rd, false, hueco, [&]() { Lee(rt); }, EsK(rt), EsK(rt) ? K(rt) : 0, rs); return;
            case 34: SumaConExcepcion(pc, rd, true, hueco, [&]() { Lee(rt); }, EsK(rt), EsK(rt) ? K(rt) : 0, rs); return;
            case 33:
                if (EsK(rs) && EsK(rt)) { EscK(rd, K(rs) + K(rt)); return; }
                if (!rt) { Mueve(rd, rs); return; }
                if (!rs) { Mueve(rd, rt); return; }
                Bin(W_SUMA, rd, rs, rt);
                return;
            case 35:
                if (EsK(rs) && EsK(rt)) { EscK(rd, K(rs) - K(rt)); return; }
                Bin(W_RESTA, rd, rs, rt);
                return;
            case 36:
                if (EsK(rs) && EsK(rt)) { EscK(rd, K(rs) & K(rt)); return; }
                Bin(W_Y, rd, rs, rt);
                return;
            case 37:
                if (EsK(rs) && EsK(rt)) { EscK(rd, K(rs) | K(rt)); return; }
                if (!rt) { Mueve(rd, rs); return; }
                if (!rs) { Mueve(rd, rt); return; }
                Bin(W_O, rd, rs, rt);
                return;
            case 38: Bin(W_OX, rd, rs, rt); return;
            case 39:
                if (!rd) return;
                Lee(rs);
                if (rt) { Lee(rt); c->O(W_O); }
                c->I(~0u);
                c->O(W_OX);
                Esc(rd);
                return;
            case 42: Bin(W_LT_S, rd, rs, rt); return;
            case 43: Bin(W_LT_U, rd, rs, rt); return;
            }
            return;
        case 8: SumaConExcepcion(pc, rt, false, hueco, [&]() { c->I(imm); }, true, imm, rs); return;
        case 9:
            if (EsK(rs)) { EscK(rt, K(rs) + imm); return; }
            if (!imm) { Mueve(rt, rs); return; }
            Inmediato(W_SUMA, rt, rs, imm);
            return;
        case 10: Inmediato(W_LT_S, rt, rs, imm); return;
        case 11: Inmediato(W_LT_U, rt, rs, imm); return;
        case 12: if (EsK(rs)) { EscK(rt, K(rs) & uimm); return; } Inmediato(W_Y, rt, rs, uimm); return;
        case 13: if (EsK(rs)) { EscK(rt, K(rs) | uimm); return; } if (!uimm) { Mueve(rt, rs); return; } Inmediato(W_O, rt, rs, uimm); return;
        case 14: if (EsK(rs)) { EscK(rt, K(rs) ^ uimm); return; } Inmediato(W_OX, rt, rs, uimm); return;
        case 15: EscK(rt, i << 16); return;
        case 16:
            c->I(0);
            c->M(W_L32, Puntero(&R.CP0.r[rd]));
            Carga(rt, retrasa);
            return;
        case 18: Gte(i, retrasa); return;
        case 32: case 33: case 35: case 36: case 37: {
            u32 k = 0;
            const bool con = Direccion(i, k);
            static const struct { u8 op; Ayuda ay; u32 m; } t[6] = {{W_L8S, A_LEE8, 0}, {W_L16S, A_LEE16, 1}, {}, {W_L32, A_LEE32, 3}, {W_L8U, A_LEE8, 0}, {W_L16U, A_LEE16, 1}};
            const auto& x = t[OP(i) - 32];
            LeeMem(x.op, x.ay, x.m, con, k);
            Carga(rt, retrasa);
            return;
        }
        case 34: case 38: {
            //LWL y LWR. rt, con el valor que se acaba de cargar si lo hay
            const bool izq = OP(i) == 34;
            u32 k = 0;
            const bool con = Direccion(i, k);
            LeeMem(W_L32, A_LEE32, 3, con, k);
            c->Pon(Tmp(T_VAL));
            auto cuanto = [&]() {
                if (con) c->I((k & 3) * 8);
                else { c->Lee(Tmp(T_DIR)); c->I(3); c->O(W_Y); c->I(3); c->O(W_SHL); }
            };
            auto viejo = [&]() { if (pr == rt && rt) c->Lee(pl); else Lee(rt); };
            viejo();
            if (izq) { c->I(0x00FFFFFF); cuanto(); c->O(W_SHR_U); }
            else { c->I(0xFFFFFF00); c->I(24); cuanto(); c->O(W_RESTA); c->O(W_SHL); }
            c->O(W_Y);
            c->Lee(Tmp(T_VAL));
            if (izq) { c->I(24); cuanto(); c->O(W_RESTA); c->O(W_SHL); }
            else { cuanto(); c->O(W_SHR_U); }
            c->O(W_O);
            Carga(rt, retrasa);
            return;
        }
        case 40: case 41: case 43: {
            u32 k = 0;
            const bool con = Direccion(i, k);
            if (!con) { Lee(rt); c->O(W_TIRA); }    //cargado ya: dentro de las condiciones no puede cambiar el estado
            EscribeMem(OP(i) == 40 ? W_E8 : OP(i) == 41 ? W_E16 : W_E32, OP(i) == 40 ? A_G8 : OP(i) == 41 ? A_G16 : A_G32, con, k, [&]() { Lee(rt); });
            return;
        }
        case 42: case 46: SinAlinear(i); return;
        case 50: {
            u32 k = 0;
            const bool con = Direccion(i, k);
            EsperaGte();
            LeeMem(W_L32, A_LEE32, 0, con, k);
            c->Pon(Tmp(T_VAL));
            AlGte(rt, [&]() { c->Lee(Tmp(T_VAL)); });
            return;
        }
        case 58: {
            u32 k = 0;
            const bool con = Direccion(i, k);
            EsperaGte();
            DelGte(rt);
            c->Pon(Tmp(T_VAL));
            EscribeMem(W_E32, A_G32, con, k, [&]() { c->Lee(Tmp(T_VAL)); });
            return;
        }
        }
    }
    void MueveHL(u32 r, u32 rs) {
        if (EsK(rs)) { EscK(r, K(rs)); return; }
        Lee(rs);
        Esc(r);
    }
    /// SWL y SWR: 1, 2 o 4 bytes según la dirección, en el mismo orden que el intérprete
    void SinAlinear(u32 i) {
        const bool izq = OP(i) == 42;
        const u32 rt = RT(i);
        u32 k = 0;
        const bool con = Direccion(i, k);
        if (con) { c->I(k); c->Pon(Tmp(T_DIR)); }
        Lee(rt);
        c->O(W_TIRA);
        const u32 base = Tmp(T_COND);
        c->Lee(Tmp(T_DIR));
        c->Pon(base);
        auto pieza = [&](u32 desp, u8 op, Ayuda ay, u32 der) {
            c->Lee(base);
            if (desp) { c->I(desp); c->O(W_SUMA); }
            c->Pon(Tmp(T_DIR));
            EscribeMem(op, ay, false, 0, [&]() { Lee(rt); if (der) { c->I(der); c->O(W_SHR_U); } });
        };
        auto caso = [&](u32 q, const std::function<void()>& f) {
            c->Lee(base);
            c->I(3);
            c->O(W_Y);
            c->I(q);
            c->O(W_EQ);
            c->O(W_SI, 0x40);
            f();
            c->O(W_SINO);
        };
        if (izq) {
            caso(3, [&]() { pieza(-3u, W_E32, A_G32, 0); });
            caso(0, [&]() { pieza(0, W_E8, A_G8, 24); });
            caso(1, [&]() { pieza(-1u, W_E16, A_G16, 16); });
            pieza(-2u, W_E16, A_G16, 8);
            pieza(0, W_E8, A_G8, 24);
        } else {
            caso(0, [&]() { pieza(0, W_E32, A_G32, 0); });
            caso(3, [&]() { pieza(0, W_E8, A_G8, 0); });
            caso(2, [&]() { pieza(0, W_E16, A_G16, 0); });
            pieza(0, W_E8, A_G8, 0);
            pieza(1, W_E16, A_G16, 8);
        }
        c->O(W_FIN);
        c->O(W_FIN);
        c->O(W_FIN);
    }

    //---- GTE ----

    bool sinEspera = false;    //ya se ha esperado a la última orden y no ha habido otra
    bool sinBanderas = false;    //nadie va a leer las banderas que deja la orden
    /// Espera a la orden anterior; la de ahora tarda `ciclos`
    void EsperaGte(u32 ciclos = 0) {
        if (!esperas || (sinEspera && !ciclos)) return;
        if (!sinEspera) {
        //left = gteBusyCycle - cycle; si es 44 o menos, se espera; gteBusyCycle = cycle + ciclos
        c->I(0);
        c->M(W_L32, Puntero(&R.gteBusyCycle));
        LeeCiclo();
        c->O(W_RESTA);
        c->PonYLee(Tmp(T_AUX));
        c->I(44);
        c->O(W_LE_U);
        c->O(W_SI, 0x40);
        c->Lee(V_D);
        c->Lee(Tmp(T_AUX));
        c->O(W_EXT_U);
        c->L(16);
        c->O(W_SHL64);
        c->O(W_SUMA64);
        c->Pon(V_D);
        c->O(W_FIN);
        }
        sinEspera = !ciclos;
        c->I(Codigo::Alta(Puntero(&R.gteBusyCycle)));
        LeeCiclo();
        if (ciclos) { c->I(ciclos); c->O(W_SUMA); }
        c->M(W_E32, Codigo::Baja(Puntero(&R.gteBusyCycle)));
    }
    void DelGte(u32 r) {
        const u32 p = Puntero(&R.CP2D.r[r]);
        switch (r) {
        case 1: case 3: case 5: case 8: case 9: case 10: case 11: case 7: case 16: case 17: case 18: case 19: case 15: case 28: case 29:
            c->I(r);
            c->L(0);
            Llama(A_MFC2);
            return;
        }
        c->I(0);
        c->M(W_L32, p);
    }
    template<class Fn>
    void AlGte(u32 r, Fn&& valor) {
        if (r == 31) return;
        if (r == 15 || r == 28 || r == 30) {
            c->I(r);
            valor();
            c->Lee(V_D);
            Llama(A_MTC2);
            c->Pon(V_D);
            return;
        }
        c->I(Codigo::Alta(Puntero(&R.CP2D.r[r])));
        valor();
        c->M(W_E32, Codigo::Baja(Puntero(&R.CP2D.r[r])));
    }
    void Gte(u32 i, bool retrasa) {
        const u32 rt = RT(i), rd = RD(i);
        if (RS(i) & 16) {
            EsperaGte(gte_cycletab[FN(i)]);
            gte_handler* const h = sinBanderas ? gteGetHandler_nf(i) : gteGetHandler(i);
            if (!h) return;
            c->I(Puntero(&R.CP2));
            c->I(i);
            c->I(Puntero(reinterpret_cast<const void*>(h)));
            c->O(W_LLAMA_IND, 3);
            c->U(0);
            return;
        }
        //El intérprete mira los ciclos de los 6 bits de abajo también aquí; en estas son 0
        if (FN(i)) {
            c->I(i); c->I(0); LeeD(); Llama(A_ESPERA); PonD();
        } else EsperaGte();
        switch (RS(i)) {
        case 0: DelGte(rd); Carga(rt, retrasa); break;
        case 2: c->I(0); c->M(W_L32, Puntero(&R.CP2C.r[rd])); Carga(rt, retrasa); break;
        case 4: AlGte(rd, [&]() { Lee(rt); }); break;
        case 6:
            if (rd == 4 || rd == 12 || rd == 20 || rd == 26 || rd == 27 || rd == 29 || rd == 30 || rd == 31) {
                c->I(rd);
                Lee(rt);
                c->Lee(V_D);
                Llama(A_CTC2);
                c->Pon(V_D);
            } else {
                c->I(Codigo::Alta(Puntero(&R.CP2C.r[rd])));
                Lee(rt);
                c->M(W_E32, Codigo::Baja(Puntero(&R.CP2C.r[rd])));
            }
            break;
        }
    }

    /// Una instrucción con todo lo suyo: ciclos, carga pendiente y retraso de la que hace
    void Paso(u32 i, u32 pc, bool hueco, bool retrasa) {
        pend++;
        escritos = 0;
        npr = 0;
        Instruccion(i, pc, hueco, retrasa);
        if (pr && !((escritos >> pr) & 1) && npr != pr) LlegaCarga();
        pr = npr;
        pl = npl;
        npr = 0;
    }

#include "Flujo.inc"
};

static bool Modulo(Traduccion& t, Codigo& m) {
    m.b = {0, 'a', 's', 'm', 1, 0, 0, 0};
    Codigo s;
    auto tipo = [&](std::initializer_list<u8> p, u8 r) {
        s.O(0x60);
        s.U(static_cast<u32>(p.size()));
        for (u8 x : p) s.O(x);
        s.U(1);
        s.O(r);
    };
    s.U(4);
    tipo({I64, I32}, I64);
    tipo({I32, I64}, I32);
    tipo({I32, I32, I64}, I64);
    //Una orden del GTE
    for (int x : {0x60, 2, static_cast<int>(I32), static_cast<int>(I32), 0}) s.O(static_cast<u8>(x));
    m.Seccion(1, s);
    s.b.clear();
    s.U(AYUDAS + 2);
    s.Nombre("e");
    s.Nombre("m");
    s.O(2);
    s.O(0);
    s.U(1);
    s.Nombre("e");
    s.Nombre("t");
    s.O(1);
    s.O(0x70);
    s.O(0);
    s.U(0);
    for (u32 i = 0; i < AYUDAS; i++) {
        char nom[8];
        snprintf(nom, sizeof(nom), "a%u", static_cast<unsigned>(i));
        s.Nombre("e");
        s.Nombre(nom);
        s.O(0);
        s.U(g_tipos[i]);
    }
    m.Seccion(2, s);
    s.b.clear();
    s.U(1);
    s.U(0);
    m.Seccion(3, s);
    s.b.clear();
    s.U(1);
    s.Nombre("f");
    s.O(0);
    s.U(AYUDAS);
    m.Seccion(7, s);
    s.b.clear();
    s.U(1);
    Codigo fn;
    fn.U(static_cast<u32>(t.tipos.size()));
    for (u8 x : t.tipos) { fn.U(1); fn.O(x); }
    fn.Mete(t.cuerpo);
    s.Trozo(fn);
    m.Seccion(10, s);
    return true;
}

static s64 Ay_VeCarga(u32 r, u32 dir, s64) {
    const u32* c = Codigo_(dir);
    return !c || VeViejo(*c, r);
}

//---- Quitar lo que ha cambiado ----

static void QuitaRegion(Region& r) {
    if (!r.viva) return;
    r.viva = false;
    g_m.quitadas++;
    g_m.vivas--;
    puchi_psx_suelta(static_cast<int>(r.casilla), DirFalta());
    if (u32* u = Uso(r.pc)) *u = 0;
}
/// Un bit por palabra de la RAM: si alguna región la ha traducido
static u32 g_palabras[0x200000 / 4 / 32];
static bool HayCodigo(u32 ini, u32 fin) {
    for (u32 a = ini & ~3u; a < fin; a += 4) {
        if (!(a & 127) && a + 128 <= fin && !g_palabras[a >> 7]) { a += 124; continue; }
        if (g_palabras[a >> 7] >> ((a >> 2) & 31) & 1) return true;
    }
    return false;
}
/// Si la parte del tramo que está en [ini, fin) ya no es el código del que salió la región
static bool HaCambiado(const Region& r, const Tramo& t, u32 ini, u32 fin) {
    const u32 a = std::max(ini & ~3u, t.ini), b = std::min(fin, t.ini + t.n * 4);
    return memcmp(R.ptrs.psxM + a, &r.copia[t.desde + (a - t.ini) / 4], b - a) != 0;
}
static void Marca(u32 ini, u32 fin) {
    for (u32 a = ini; a < fin; a += 4) {
        g_palabras[a >> 7] |= 1u << ((a >> 2) & 31);
        puchi_marcas[a >> 6] = 1;
    }
}
/// Quita las regiones con código en [ini, fin) que ya no es el mismo
static void Comprueba(u32 ini, u32 fin) {
    bool alguna = false;
    g_m.comprobadas++;
    if (!HayCodigo(ini, fin)) return;
    g_m.conCodigo++;
    for (u32 p = ini >> 12; p <= (fin - 1) >> 12; p++)
        for (Region* r : g_paginas[p]) {
            if (!r->viva) continue;
            for (auto& t : r->tramos)
                if (t.ini < fin && t.ini + t.n * 4 > ini && HaCambiado(*r, t, ini, fin)) {
                    QuitaRegion(*r);
                    alguna = true;
                    break;
                }
        }
    if (!alguna) return;
    //Fuera de las listas, y las marcas de sus líneas si nadie más tiene código en ellas
    for (u32 p = 0; p < 512; p++) {
        auto& l = g_paginas[p];
        const size_t antes = l.size();
        l.erase(std::remove_if(l.begin(), l.end(), [](Region* r) { return !r->viva; }), l.end());
        if (l.size() == antes) continue;
        memset(puchi_marcas + p * 64, 0, 64);
        memset(g_palabras + p * 32, 0, 128);
        for (Region* r : l)
            for (auto& t : r->tramos) Marca(std::max(t.ini, p << 12), std::min(t.ini + t.n * 4, (p + 1) << 12));
    }
    g_regiones.erase(std::remove_if(g_regiones.begin(), g_regiones.end(), [](auto& r) { return !r->viva; }), g_regiones.end());
}

static bool Traduce(u32 pc) {
    const double t0 = emscripten_get_now();
    if (!g_nada[0]) {
        for (auto& x : g_nada) x = static_cast<u32>(DirFalta());
        for (auto& p : g_mapa) p = g_nada;
    }
    auto t = std::make_unique<Traduccion>();
    t->paso = R.subCycleStep;
    t->ram = Puntero(R.ptrs.psxM);
    t->scratch = Puntero(R.ptrs.psxH);
    t->esperas = !Config.DisableStalls;
    if (!t->Descubre(pc)) return false;
    t->Ordena();
    t->Resume();
    t->Genera_();
    Codigo m;
    Modulo(*t, m);
    auto r = std::make_unique<Region>();
    r->pc = pc;
    r->casilla = CasillaDe(pc);
    const double t1 = emscripten_get_now();
    if (!puchi_psx_modulo(m.b.data(), static_cast<int>(m.b.size()), g_ayudas, AYUDAS, static_cast<int>(r->casilla))) return false;
    for (s32 k : t->rpo) {
        const Nodo& x = t->n[k];
        const u32 f = x.dir & 0x1FFFFFFF;
        if (f >= 0x800000) continue;
        r->tramos.push_back({f & 0x1FFFFF, x.n, static_cast<u32>(r->copia.size())});
        r->copia.insert(r->copia.end(), x.cod, x.cod + x.n);
    }
    for (auto& x : r->tramos) {
        Marca(x.ini, x.ini + x.n * 4);
        for (u32 p = x.ini >> 12; p <= (x.ini + x.n * 4 - 1) >> 12 && p < 512; p++)
            if (std::find(g_paginas[p].begin(), g_paginas[p].end(), r.get()) == g_paginas[p].end()) g_paginas[p].push_back(r.get());
    }
    r->instrucciones = t->total;
    *Uso(pc) = REGION | r->casilla;
    g_m.regiones++;
    g_m.vivas++;
    g_m.instrucciones += t->total;
    g_m.kb += static_cast<double>(m.b.size()) / 1024;
    g_regiones.push_back(std::move(r));
    const double t2 = emscripten_get_now();
    g_m.ms += t2 - t0;
    g_m.msModulos += t2 - t1;
    return true;
}

//---- El bucle ----

#ifdef PUCHI_PSX_DIAG
#include "Azar.inc"
#endif
static double g_credito = 150, g_reloj = 0;
static u32 g_saltar = 0;
/// Traducir para el juego: como mucho, una parte del tiempo. Lo que no cabe espera en el intérprete
static bool HayTiempo() {
    if (!g_o.presupuesto) return true;
    if (g_saltar) { g_saltar--; return false; }
    const double t = emscripten_get_now();
    g_credito = std::min(g_credito + (t - g_reloj) * 0.35, g_m.regiones < 300 ? 60.0 : 8.0);
    g_reloj = t;
    if (g_credito > 0) return true;
    g_saltar = 200;
    return false;
}

/// Hay una interrupción pendiente y se acaba de permitir: la mira el siguiente salto
static inline bool ConInterrupcion() { return Pendientes() && (R.CP0.n.SR & 0x401) == 0x401; }

/// El siguiente suceso, sin saltarse los que ya tocan (schedule_timeslice los deja fuera)
static void Programa() {
    u32 irqs = R.interrupt;
    s32 min = PSXCLK;
    for (u32 i = 0; irqs; i++, irqs >>= 1)
        if (irqs & 1) min = std::min(min, static_cast<s32>(R.event_cycles[i] - R.cycle));
    min = std::min(min, static_cast<s32>(R.psxNextsCounter + R.psxNextCounter - R.cycle));
    if (ConInterrupcion()) min = std::min(min, 0);
    R.next_interupt = R.cycle + static_cast<u32>(min);
}

static u32 g_vigilada = ~0u;    //biosBranchCheck con la que se ha traducido
static bool g_cop2 = false;     //si el GTE estaba permitido

}    // namespace PuchiPsx

using namespace PuchiPsx;

extern "C" {

void puchi_salto(unsigned pc, unsigned destino) {
    auto& v = g_saltos[pc];
    if (v.size() < 24 && std::find(v.begin(), v.end(), destino) == v.end()) v.push_back(destino);
}

void puchi_olvida(void) {
    for (auto& r : g_regiones) QuitaRegion(*r);
    g_regiones.clear();
    for (auto& p : g_paginas) p.clear();
    for (auto& u : g_usos)
        if (u) memset(u, 0, sizeof(*u));
    memset(puchi_marcas, 0, sizeof(puchi_marcas));
    memset(g_palabras, 0, sizeof(g_palabras));
    g_saltos.clear();
}

void puchi_limpia(unsigned dir, unsigned palabras) {
    const u32 ini = dir & 0x1FFFFF;
    if ((dir & 0x1FFFFFFF) >= 0x800000 || !palabras || g_regiones.empty()) return;
    u32 fin = ini + palabras * 4;
    if (fin > 0x200000) {
        Comprueba(0, std::min(fin - 0x200000, 0x200000u));
        fin = 0x200000;
    }
    Comprueba(ini, fin);
}

#ifdef PUCHI_PSX_DIAG
struct Rastro { u32 pc, ciclo, regs, extra, sig, desde, dentro, irqs; };
static Rastro* g_rastro = nullptr;
static u32 g_nrastro = 0;
extern "C" EMSCRIPTEN_KEEPALIVE Rastro* puchi_rastro_psx() { if (!g_rastro) g_rastro = new Rastro[1 << 20]; g_nrastro = 0; return g_rastro; }
extern "C" EMSCRIPTEN_KEEPALIVE u32 puchi_rastro_n() { return g_nrastro; }
#endif
static inline void Paso_() {
#ifdef PUCHI_PSX_DIAG
    if (g_rastro && g_nrastro < 1u << 20) {
        u32 h = 0;
        for (u32 r = 0; r < 34; r++) h = (h ^ R.GPR.r[r]) * 16777619u;
        g_rastro[g_nrastro++] = {R.pc, R.cycle, h, R.subCycle, R.next_interupt, R.psxNextsCounter, R.psxNextCounter, R.interrupt};
    }
#endif
    const u32 pc = R.pc;
    const bool cop2 = (R.CP0.n.SR >> 30) & 1;
    if (g_vigilada != R.biosBranchCheck || g_cop2 != cop2) {
        //Un juego que lo encienda y lo apague sin parar no puede tirarlo todo cada vez: se queda permitido
        if (g_vigilada != R.biosBranchCheck || g_cambiosCop2 < 16) {
            if (g_cop2 != cop2) g_cambiosCop2++;
            puchi_olvida();
        }
        g_vigilada = R.biosBranchCheck;
        g_cop2 = cop2;
    }
    //Una carga en el hueco del último salto: llega ya si la instrucción siguiente no ve el valor viejo
    bool libre = !(R.CP0.n.SR & (1u << 16));
    if (const u32 r = R.dloadReg[0] | R.dloadReg[1]) {
        const u32* cod = Codigo_(pc);
        if ((R.dloadReg[0] && R.dloadReg[1]) || !cod || VeViejo(*cod, r)) libre = false;
        else {
            R.GPR.r[r] = R.dloadVal[0] | R.dloadVal[1];
            R.dloadReg[0] = R.dloadReg[1] = 0;
            R.dloadVal[0] = R.dloadVal[1] = 0;
        }
    }
    u32* uso = libre ? Uso(pc) : nullptr;
    if (uso) {
        s64 d = Toma();
        if (*uso < NUNCA && ++*uso >= g_o.umbral && HayTiempo()) {
            const double antes = g_m.ms;
            if (!Traduce(pc)) { *uso = NUNCA; g_m.fallidas++; }
            g_credito -= g_m.ms - antes;
        } else if (*uso >= NUNCA && *uso < REGION && ++*uso > NUNCA + REINTENTO) *uso = 0; //v0.105.0: ahí puede haber ya otro código
        if ((*uso & REGION) && d < 0) {
            typedef s64 (*Fn)(s64, u32);
            g_m.entradas++;
            d = reinterpret_cast<Fn>(*uso & ~REGION)(d, 0);
            const u32 salida = g_salida;
            g_salida = 0;
            if (salida) d -= Traduccion::CORTE;
            CUENTA(1 + salida, pc);
            Suelta(d);
            if (salida == 0 || salida == 3) {
                if (d >= 0) {
                    psxBranchTest(&R);
                    Programa();
                } else if (R.pc == R.biosBranchCheck) {
                psxBiosCheckBranch();
                Programa();
            }
                if (R.biosFuncsHooked && (R.pc & 0x1FFFFF) <= 0xC0) psxBiosJumpTest(&R);
                return;
            }
            if (salida == 1) {
                if (ConInterrupcion()) R.next_interupt = R.cycle;
                return;
            }
        }
    }
    g_m.interpretados++;
    CUENTA(0, pc);
    puchi_interpreta(&R);
    Programa();
}

void puchi_ejecuta(struct psxRegisters* regs) {
    Programa();
    while (!R.stop) {
#ifdef PUCHI_PSX_DIAG
        if (g_parar && R.pc == g_parar) break;
#endif
        Paso_();
    }
}
void puchi_bloque(struct psxRegisters* regs) {
    Programa();
    Paso_();
}

#ifdef PUCHI_PSX_DIAG
EMSCRIPTEN_KEEPALIVE void puchi_diag_psx(int borra) {
    static const char* const n[5] = {"interpretados", "salidas normales", "a mitad", "al intérprete", "con carga"};
    for (int k = 0; k < 5; k++) {
        if (!borra) {
            std::vector<std::pair<u32, u32>> v;
            u64 t = 0;
            for (auto& x : g_quien[k]) { v.push_back({x.second, x.first}); t += x.second; }
            std::sort(v.rbegin(), v.rend());
            printf("%s %llu:", n[k], t);
            for (size_t i = 0; i < v.size() && i < 14; i++) {
                const u32* c = Codigo_(v[i].second);
                printf(" %08x x%u [%08x %08x %08x %08x]", v[i].second, v[i].first, c ? c[0] : 0, c ? c[1] : 0, c ? c[2] : 0, c ? c[3] : 0);
            }
            printf("\n");
        }
        g_quien[k].clear();
    }
}
#endif
EMSCRIPTEN_KEEPALIVE double puchi_medida(int cual) {
    switch (cual) {
    case 0: return g_m.regiones;
    case 1: return g_m.vivas;
    case 2: return g_m.quitadas;
    case 3: return g_m.fallidas;
    case 4: return g_m.instrucciones;
    case 5: return g_m.kb;
    case 6: return g_m.ms;
    case 7: return g_m.msModulos;
    case 8: return static_cast<double>(g_m.entradas);
    case 9: return static_cast<double>(g_m.interpretados);
    case 10: return g_m.comprobadas;
    case 11: return g_m.conCodigo;
    }
    return 0;
}
#ifdef PUCHI_PSX_DIAG
EMSCRIPTEN_KEEPALIVE void puchi_ajuste_psx(int cual, int valor) {
    switch (cual) {
    case 0: puchi_traductor = valor; break;
    case 1: g_o.umbral = static_cast<u32>(valor); break;
    case 2: g_o.maxInstrucciones = static_cast<u32>(valor); break;
    case 3: g_o.presupuesto = valor != 0; break;
    }
}
#endif
}
