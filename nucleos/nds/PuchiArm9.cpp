// PuchiEmulator: traductor del ARM9 de la Nintendo DS a WebAssembly, sobre el intérprete de melonDS (GPLv3)
//
// La consola queda igual que con el intérprete, ciclo a ciclo:
// - Lo frío lo hace el intérprete, que cuenta las veces que llega a cada bloque. Con lo que se repite se traduce
//   una región: ese bloque y los que alcanza con saltos fijos y ya se han ejecutado, en una sola función con los
//   registros en variables locales.
// - El procesador va por tramos de 128 ciclos. Antes de pasar a cada bloque se mira si cabe entero (con el tope de lo
//   que puede costar); si no, la región acaba y el tramo se remata instrucción a instrucción.
// - Cada región lleva otra función, la lenta, en la que se puede entrar y salir en cualquier instrucción, con los
//   registros en su sitio de la memoria. Hace los extremos de cada tramo: lo que queda de un bloque a medias y los
//   bloques que no caben enteros.
// - La memoria va por dos tablas de páginas (leer y escribir), con el coste del acceso en los dos bits de abajo. Lo
//   que no está en ellas (registros de la consola, vídeo, páginas con código, memoria sin caché) lo hacen las funciones
//   de melonDS, con el reloj al día. Detrás se mira si el tramo se ha acortado, si hay una interrupción o si el
//   procesador se ha parado; si es así, se sale en esa misma instrucción.
// - La función nunca llama a otra región (cerraría Safari en el iPhone).
#include "PuchiArm9.h"
#include "NDS.h"
#include "ARM.h"
#include "ARMInterpreter.h"

#include <emscripten.h>
#include <algorithm>
#include <cstddef>
#include <cstring>
#include <deque>
#include <map>
#include <memory>
#include <unordered_map>
#include <vector>

// En PuchiModulo.c: melonDS se enlaza en dos pasos y ahí se perdería el JavaScript
extern "C"
{
void puchi_modulo_quitar(const u32* casillas, int n);
int puchi_modulo_poner(const u8* p, int n, const u32* ayudas, int nAyudas, int tabla);
int puchi_modulo_tabla();
}

namespace PuchiArm9
{
bool Activo = false;
u8 Paginas[kFin >> 12];
u16 Lineas[kFin >> 4];
u8* Marcas = nullptr;

namespace
{
// 0: traducir, 1: veces, 2: bloques por región, 3: instrucciones por región, 4: tope de código (MB), 5: ms por fotograma
int ajustes[8] = {1, 60, 64, 700, 12, 3};
struct
{
    u32 regiones, vivas, bloques, instrucciones, invalidadas, modulos, bytes, entradas, vaciados, rechazados, lentas, pasos, cortes;
    u32 lentasE;
    double ms, ciclos, ciclosL;
} medidas;

// ---- Memoria ----

ARMv5* cpu = nullptr;
u32* tabL = nullptr;  // por página: dónde está menos la dirección de la página, con el coste (1 o 3) en los dos bits de abajo
u32* tabE = nullptr;
bool sucio = true;    // hay que rehacer las tablas
u8 tiempos[0x1000][4];
u32 huella[4];

struct Desc
{
    u8 tipo;     // 0: en una instrucción fija; 1: salto a donde diga «pc»; 2: igual, y detrás se cobra la lectura;
                 // 3: en una fija que tiene que hacer el intérprete
    bool pulgar;
    u32 actual, r15, n0, n1;
};
struct
{
    const Desc* desc;
    u32 pc;
    s32 restante;
    bool tirada; // se ha quitado una región mientras se ejecutaba
    u32 f[4];    // N, Z, C y V en la función lenta, como en las locales
} sal;

constexpr int cero(u32 v) { return __builtin_ctz(v); }
constexpr int bits(u32 v) { return __builtin_popcount(v); }
constexpr u32 techo(u32 v) { return v <= 1 ? 1 : 1u << (32 - __builtin_clz(v - 1)); }

const s32 kFuera = (s32)0x80000000;

constexpr s32 coste(s32 c, s32 d)
{
    return std::max(c + d - 6, std::max(c, d));
}

// Dónde está el código de una dirección, o kFin si de ahí no se traduce
u32 fisica(u32 dir)
{
    if (dir < cpu->ITCMSize) return kItcm + (dir & 0x7FFF);
    if ((dir >> 24) == 0x02) return dir & NDS::MainRAMMask;
    if ((dir >> 12) == 0xFFFF0) return kBios + (dir & 0xFFF);
    return kFin;
}
u32 palabra(u32 dir)
{
    dir &= ~3;
    const u32 f = fisica(dir);
    if (f < kItcm) return *(u32*)&NDS::MainRAM[f];
    if (f < kBios) return *(u32*)&cpu->ITCM[f - kItcm];
    return *(u32*)&NDS::ARM9BIOS[f - kBios];
}

u32 paraEscribir(u32 pag)
{
    const u32 e = tabL[pag];
    if (!e) return 0;
    const u32 dir = pag << 12;
    if (dir >= cpu->DTCMBase && dir < cpu->DTCMBase + cpu->DTCMSize && dir >= cpu->ITCMSize) return e;
    return Paginas[fisica(dir) >> 12] ? 0 : e;
}

template <typename F> void porPaginasDe(u32 fis, F f) // las direcciones por las que se ve una página
{
    if (fis < kItcm)
    {
        for (u32 d = 0x02000000 + fis; d < 0x03000000; d += NDS::MainRAMMask + 1) f(d >> 12);
    }
    else if (fis < kBios)
        for (u32 d : {0x00000000u, 0x01000000u, 0x01FF8000u}) f((d + fis - kItcm) >> 12);
}
void paginaCambia(u32 fis)
{
    porPaginasDe(fis & ~0xFFF, [](u32 p) { tabE[p] = paraEscribir(p); });
}

void rehazTablas()
{
    sucio = false;
    u32 nueva[4] = {cpu->ITCMSize, cpu->DTCMBase, cpu->DTCMSize, NDS::MainRAMMask};
    if (memcmp(nueva, huella, sizeof(huella)) || memcmp(tiempos, cpu->MemTimings[0x02000], sizeof(tiempos)))
    {
        Vacia();
        // Lo de antes puede estar en cualquier sitio donde hubiera una TCM
        for (u32 d = 0; d < 0x4000 && huella[2]; d += 0x1000) tabL[(huella[1] + d) >> 12] = tabE[(huella[1] + d) >> 12] = 0;
        memcpy(huella, nueva, sizeof(huella));
        memcpy(tiempos, cpu->MemTimings[0x02000], sizeof(tiempos));
    }
    for (u32 p = 0; p < 0x1000; p++)
    {
        const u8* t = cpu->MemTimings[0x02000 + p];
        tabL[0x02000 + p] = t[1] == 3 && t[2] == 3 && t[3] == 1 ? ((u32)(uintptr_t)&NDS::MainRAM[(p << 12) & NDS::MainRAMMask] - ((0x02000 + p) << 12)) | 3 : 0;
    }
    for (u32 b : {0x00000000u, 0x01000000u, 0x01FF8000u})
        for (u32 d = b; d < b + 0x8000; d += 0x1000)
            tabL[d >> 12] = d < cpu->ITCMSize ? ((u32)(uintptr_t)&cpu->ITCM[d & 0x7FFF] - d) | 1 : 0;
    // La DTCM manda sobre la RAM; la ITCM, sobre la DTCM. Menos de una página, por el camino largo
    for (u32 d = 0; d < cpu->DTCMSize; d += 0x1000)
    {
        const u32 dir = cpu->DTCMBase + d;
        if (dir < cpu->ITCMSize) continue;
        if (d < 0x4000 && cpu->DTCMSize >= 0x1000) tabL[dir >> 12] = ((u32)(uintptr_t)&cpu->DTCM[d] - dir) | 1;
        else if ((dir >> 24) == 2) tabL[dir >> 12] = 0;
        else if (d >= 0x4000) break;
    }
    for (u32 p = 0; p < 0x1000; p++) tabE[0x02000 + p] = paraEscribir(0x02000 + p);
    for (u32 b : {0x00000u, 0x01000u, 0x01FF8u})
        for (u32 p = b; p < b + 8; p++) tabE[p] = paraEscribir(p);
    for (u32 d = 0; d < 0x4000 && cpu->DTCMSize; d += 0x1000) tabE[(cpu->DTCMBase + d) >> 12] = paraEscribir((cpu->DTCMBase + d) >> 12);
}

// ---- Funciones que llama el código traducido ----

// Tras una instrucción hecha aquí: lo que queda de tramo, o kFuera si hay que salir
s32 acaba(s32 gasto)
{
    if (cpu->Halted)
    {
        cpu->Cycles = gasto;
        return kFuera;
    }
    NDS::ARM9Timestamp += gasto;
    sal.restante = (s32)(s64)(NDS::ARM9Target - NDS::ARM9Timestamp);
    if ((cpu->IRQ && !(cpu->CPSR & 0x80)) || sal.tirada || sucio) return kFuera;
    return sal.restante;
}
void enHora(s32 restante)
{
    medidas.lentas++;
    NDS::ARM9Timestamp = NDS::ARM9Target - (s64)restante;
}
constexpr u64 junta(u32 v, s32 r)
{
    return ((u64)(u32)r << 32) | v;
}

extern "C"
{
u64 pdL8(u32 a, s32 r, s32 c)
{
    enHora(r);
    u32 v; cpu->DataRead8(a, &v);
    return junta(v, acaba(coste(c, cpu->DataCycles)));
}
u64 pdL16(u32 a, s32 r, s32 c)
{
    enHora(r);
    u32 v; cpu->DataRead16(a, &v);
    return junta(v, acaba(coste(c, cpu->DataCycles)));
}
u64 pdL32(u32 a, s32 r, s32 c)
{
    enHora(r);
    u32 v; cpu->DataRead32(a, &v);
    return junta(v, acaba(coste(c, cpu->DataCycles)));
}
s32 pdE8(u32 a, u32 v, s32 r, s32 c)
{
    enHora(r);
    cpu->DataWrite8(a, v);
    return acaba(coste(c, cpu->DataCycles));
}
s32 pdE16(u32 a, u32 v, s32 r, s32 c)
{
    enHora(r);
    cpu->DataWrite16(a, v);
    return acaba(coste(c, cpu->DataCycles));
}
s32 pdE32(u32 a, u32 v, s32 r, s32 c)
{
    enHora(r);
    cpu->DataWrite32(a, v);
    return acaba(coste(c, cpu->DataCycles));
}
// Varios registros, que están (o se dejan) en los del procesador
s32 pdLm(u32 a, u32 lista, s32 r, s32 c)
{
    enHora(r);
    bool primero = true;
    for (u32 l = lista; l; l &= l - 1, a += 4)
    {
        if (primero) cpu->DataRead32(a, &cpu->R[cero(l)]);
        else cpu->DataRead32S(a, &cpu->R[cero(l)]);
        primero = false;
    }
    return acaba(coste(c, cpu->DataCycles));
}
s32 pdSm(u32 a, u32 lista, s32 r, s32 c)
{
    enHora(r);
    bool primero = true;
    for (u32 l = lista; l; l &= l - 1, a += 4)
    {
        const u32 v = cpu->R[cero(l)];
        if (primero) cpu->DataWrite32(a, v);
        else cpu->DataWrite32S(a, v);
        primero = false;
    }
    return acaba(coste(c, cpu->DataCycles));
}
// Una instrucción rara, con la función del intérprete
s32 pdPaso(u32 instr, u32 pc, s32 r, s32 c)
{
    enHora(r);
    medidas.pasos++;
    cpu->CurInstr = instr;
    cpu->R[15] = pc + 8;
    cpu->CodeCycles = c;
    ARMInterpreter::ARMInstrTable[((instr >> 4) & 0xF) | ((instr >> 16) & 0xFF0)](cpu);
    const s32 g = cpu->Cycles;
    cpu->Cycles = 0;
    return acaba(g);
}
s32 pdMcr(u32 id, u32 v, s32 r, s32 c)
{
    enHora(r);
    cpu->CP15Write(id, v);
    return acaba(c + 2);
}
u32 pdMrc(u32 id)
{
    return cpu->CP15Read(id);
}
}

enum Ayuda { A_L8, A_L16, A_L32, A_E8, A_E16, A_E32, A_LM, A_SM, A_PASO, A_MCR, A_MRC, A_TOTAL };
// Tipos: 0 (i32 i32 i32) i32 [las regiones], 1 (i32 i32 i32) i64, 2 (i32 i32 i32 i32) i32, 3 (i32) i32
const u8 tipoAyuda[A_TOTAL] = {1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 3};

// ---- Emisor de WebAssembly ----

enum Tipo : u8 { I32 = 0x7F, I64 = 0x7E };

struct Codigo
{
    std::vector<u8> b;
    void op(u8 o) { b.push_back(o); }
    void u(u32 v)
    {
        do
        {
            u8 x = v & 0x7F;
            v >>= 7;
            b.push_back(v ? x | 0x80 : x);
        } while (v);
    }
    void s(s64 v)
    {
        for (;;)
        {
            u8 x = v & 0x7F;
            v >>= 7;
            if ((v == 0 && !(x & 0x40)) || (v == -1 && (x & 0x40)))
            {
                b.push_back(x);
                return;
            }
            b.push_back(x | 0x80);
        }
    }
    void op(u8 o, u32 v) { op(o); u(v); }
    void i32(u32 v) { op(0x41); s((s32)v); }
    void i64(s64 v) { op(0x42); s(v); }
    void mem(u8 o, u32 desp) { op(o); u(0); u(desp); }
    void bloque(const Codigo& c)
    {
        u(c.b.size());
        b.insert(b.end(), c.b.begin(), c.b.end());
    }
};

enum : u8
{
    LGET = 0x20, LSET = 0x21, LTEE = 0x22, CALL = 0x10, BR = 0x0C, BRTABLE = 0x0E, SI = 0x04, SINO = 0x05, FIN = 0x0B, BLOQUE = 0x02,
    BUCLE = 0x03, VACIO = 0x40, SELECT = 0x1B, DROP = 0x1A, UNREACH = 0x00,
    L32 = 0x28, L8S = 0x2C, L8U = 0x2D, L16S = 0x2E, L16U = 0x2F, E32 = 0x36, E8 = 0x3A, E16 = 0x3B,
    EQZ = 0x45, EQ = 0x46, NE = 0x47, LT_S = 0x48, LT_U = 0x49, GT_S = 0x4A, GT_U = 0x4B, LE_S = 0x4C, LE_U = 0x4D, GE_S = 0x4E, GE_U = 0x4F,
    EQZ64 = 0x50, CLZ = 0x67, ADD = 0x6A, SUB = 0x6B, MUL = 0x6C, AND = 0x71, OR = 0x72, XOR = 0x73, SHL = 0x74, SHR_S = 0x75, SHR_U = 0x76,
    ROTR = 0x78, ADD64 = 0x7C, MUL64 = 0x7E, OR64 = 0x84, SHL64 = 0x86, SHR_S64 = 0x87, SHR_U64 = 0x88,
    WRAP = 0xA7, EXT_S = 0xAC, EXT_U = 0xAD, EXT8 = 0xC0, EXT16 = 0xC1
};

// ---- Instrucciones ----

// Las 16 primeras, con el número que llevan en ARM. Las de Thumb se pasan a su equivalente
enum Op : u8
{
    AND_, EOR_, SUB_, RSB_, ADD_, ADC_, SBC_, RSC_, TST_, TEQ_, CMP_, CMN_, ORR_, MOV_, BIC_, MVN_,
    MUL_, MLA_, UMULL_, UMLAL_, SMULL_, SMLAL_, SMLAXY, SMLAW, SMULXY, SMULW, CLZ_,
    LEE, GUARDA, LDM_, STM_, SALTO, BX_, BLXR, MRS_, MSR_, MCR_, MRC_, PASO, NUNCA
};
enum : u8 { LSL_, LSR_, ASR_, ROR_ };

struct Ins
{
    Op op = NUNCA;
    u8 cond = 14;
    bool s = false;      // pone indicadores
    u8 rd = 0, rn = 0, rm = 0, rs = 0;
    bool inm = false, porReg = false;
    u8 tipo = LSL_, n = 0;
    s8 c = -1;           // el acarreo de una constante girada
    u32 imm = 0;
    // memoria
    u8 tam = 4;
    bool signo = false, gira = false, pre = true, escribeBase = false, arriba = true, vuelve = false;
    u32 lista = 0;
    s32 desde = 0, base2 = 0; // LDM y STM: de rn a la primera palabra y a lo que queda en rn
    bool enlace = false;      // el salto deja la vuelta en r14
    u32 destino = 0;          // clave
    u32 cruda = 0, pc = 0;
    s32 cod = 0;              // lo que cuesta leer el código
    s32 mas = 0;              // ciclos internos
};

struct Lector
{
    u32 rc; // MemTimings de la página del salto
    s32 fetch(u32 dir, bool salto) const
    {
        if (dir < cpu->ITCMSize) return 1;
        if (rc == 0xFF) return salto || !(dir & 0x1F) ? 3 : 1;
        return rc;
    }
    // Lo que cuesta saltar a una clave, y lo que cuesta leer el código en la cuenta que viene detrás
    s32 salto(u32 clave, s32& detras) const
    {
        const u32 dir = clave & ~1u;
        if (clave & 1)
        {
            if (dir & 2)
            {
                detras = fetch(dir + 2, false);
                return fetch(dir - 2, true) + detras;
            }
            detras = 0; // R15 acaba en 2
            return fetch(dir, true);
        }
        detras = fetch(dir + 4, false);
        return fetch(dir, true) + detras;
    }
    bool vale(u32 dir) const // ¿se puede traducir lo que hay aquí?
    {
        return fisica(dir) != kFin && fisica(dir + 8) != kFin && cpu->MemTimings[dir >> 12][0] == rc;
    }

    Ins arm(u32 pc) const;
    Ins pulgar(u32 pc) const;
    Ins lee(u32 pc, bool t) const { return t ? pulgar(pc) : arm(pc); }
};

Ins Lector::arm(u32 pc) const
{
    const u32 w = palabra(pc);
    Ins i;
    i.pc = pc;
    i.cruda = w;
    i.cod = fetch(pc + 8, false);
    i.cond = w >> 28;
    const u32 alto = (w >> 20) & 0xFF, bajo = (w >> 4) & 0xF;
    const u8 r16 = (w >> 16) & 15, r12 = (w >> 12) & 15, r8 = (w >> 8) & 15, r0 = w & 15;
    if (i.cond == 15)
    {
        if ((w & 0xFE000000) != 0xFA000000) return i; // NV: se salta. Muy raro
        i.cond = 14;
        i.op = SALTO;
        i.enlace = true;
        i.destino = (pc + 8 + ((s32)(w << 8) >> 6) + ((w >> 23) & 2)) | 1;
        return i;
    }
    auto nunca = [&] { i.op = NUNCA; return i; };
    switch (alto >> 5)
    {
    case 0:
        if ((bajo & 9) == 9)
        {
            if (bajo == 9)
            {
                if (alto < 0x10)
                {
                    static const Op ops[8] = {MUL_, MLA_, NUNCA, NUNCA, UMULL_, UMLAL_, SMULL_, SMLAL_};
                    i.op = ops[alto >> 1];
                    i.s = alto & 1;
                    i.rd = r16; i.rn = r12; i.rs = r8; i.rm = r0;
                    i.mas = i.s ? 3 : 1;
                    if (i.rd == 15 || i.rn == 15 || i.rs == 15 || i.rm == 15) return i.op == MUL_ && i.rd != 15 && i.rs != 15 && i.rm != 15 ? i : nunca();
                    return i;
                }
                if (alto == 0x10 || alto == 0x14)
                {
                    if (r16 == 15 || r12 == 15 || r0 == 15) return nunca();
                    i.op = PASO; i.rn = r16; i.rd = r12; i.rm = r0; i.rs = r12;
                    i.mas = coste(i.cod, 6) - i.cod;
                    return i;
                }
                return i;
            }
            // Medias palabras y dobles
            const bool lee = alto & 1;
            i.rn = r16; i.rd = r12;
            i.pre = alto & 0x10; i.arriba = alto & 8;
            i.escribeBase = !i.pre || (alto & 2);
            if (!i.pre && (alto & 2)) return nunca();
            if (alto & 4) { i.inm = true; i.imm = (w & 0xF) | ((w >> 4) & 0xF0); }
            else i.rm = r0;
            if (!lee && bajo != 0xB)
            {
                if (r12 >= 14 || r16 == 15 || (!i.inm && r0 == 15)) return nunca();
                i.op = PASO;
                i.rs = i.rd ^ 1;
                i.mas = coste(i.cod, 4) - i.cod;
                return i;
            }
            i.op = lee ? LEE : GUARDA;
            i.tam = bajo == 0xD ? 1 : 2;
            i.signo = lee && bajo != 0xB;
            if ((lee && i.rd == 15) || (i.escribeBase && i.rn == 15)) return nunca();
            return i;
        }
        if ((alto & 0x19) == 0x10)
        {
            if (bajo & 8)
            {
                i.rd = r16; i.rn = r12; i.rs = r8; i.rm = r0;
                if (i.rd == 15 || i.rn == 15 || i.rs == 15 || i.rm == 15) if (alto != 0x16 || i.rd == 15 || i.rs == 15 || i.rm == 15) return nunca();
                if (alto == 0x10) i.op = SMLAXY;
                else if (alto == 0x12) i.op = bajo & 2 ? SMULW : SMLAW;
                else if (alto == 0x16) i.op = SMULXY;
                else { i.op = PASO; i.mas = 1; i.rs = r8; }
                return i;
            }
            if (alto == 0x12 && (bajo == 1 || bajo == 3))
            {
                i.op = bajo == 1 ? BX_ : BLXR;
                i.rm = r0;
                return i;
            }
            if (alto == 0x16 && bajo == 1)
            {
                if (r12 == 15 || r0 == 15) return nunca();
                i.op = CLZ_; i.rd = r12; i.rm = r0;
                return i;
            }
            if (bajo == 5)
            {
                if (r12 == 15 || r0 == 15 || r16 == 15) return nunca();
                i.op = PASO; i.rd = r12; i.rm = r0; i.rn = r16; i.rs = r12;
                return i;
            }
            if (bajo == 0 && alto == 0x10 && r12 != 15) { i.op = MRS_; i.rd = r12; return i; }
            if (bajo == 0 && alto == 0x12 && r0 != 15) { i.op = MSR_; i.rm = r0; i.lista = r16; return i; }
            return i;
        }
        i.op = Op(alto >> 1);
        i.s = alto & 1;
        i.rn = r16; i.rd = r12; i.rm = r0; i.tipo = (w >> 5) & 3;
        if (bajo & 1) { i.porReg = true; i.rs = r8; i.mas = 1; }
        else i.n = (w >> 7) & 31;
        break;
    case 1:
        if ((alto & 0x19) == 0x10)
        {
            if (alto != 0x32) return i;
            i.op = MSR_; i.inm = true; i.imm = ROR(w & 0xFF, (w >> 7) & 0x1E); i.lista = r16;
            return i;
        }
        i.op = Op((alto >> 1) & 15);
        i.s = alto & 1;
        i.rn = r16; i.rd = r12; i.inm = true;
        i.imm = ROR(w & 0xFF, (w >> 7) & 0x1E);
        if ((w >> 7) & 0x1E) i.c = i.imm >> 31;
        break;
    case 3:
        if (bajo & 1) return i;
        [[fallthrough]];
    case 2:
        i.op = alto & 1 ? LEE : GUARDA;
        i.tam = alto & 4 ? 1 : 4;
        i.gira = i.op == LEE && i.tam == 4;
        i.rn = r16; i.rd = r12;
        i.pre = alto & 0x10; i.arriba = alto & 8;
        i.escribeBase = !i.pre || (alto & 2);
        if (alto & 0x20) { i.rm = r0; i.tipo = (w >> 5) & 3; i.n = (w >> 7) & 31; }
        else { i.inm = true; i.imm = w & 0xFFF; }
        if ((i.escribeBase && i.rn == 15) || (i.op == LEE && i.rd == 15 && i.tam == 1)) return nunca();
        return i;
    case 4:
    {
        i.op = alto & 1 ? LDM_ : STM_;
        i.lista = w & 0xFFFF;
        i.rn = r16;
        i.escribeBase = alto & 2;
        if ((alto & 4) || !i.lista || i.rn == 15) return nunca();
        const s32 n = bits(i.lista) * 4;
        i.base2 = alto & 8 ? n : -n;
        i.desde = (alto & 8 ? 0 : -n) + (((alto & 0x10) != 0) == ((alto & 8) != 0) ? 4 : 0);
        if (i.op == LDM_ && i.escribeBase && (i.lista >> i.rn) & 1)
            i.escribeBase = !(i.lista & ~(1u << i.rn)) || (i.lista & ~((2u << i.rn) - 1));
        return i;
    }
    case 5:
        i.op = SALTO;
        i.enlace = alto & 0x10;
        i.destino = pc + 8 + ((s32)(w << 8) >> 6);
        return i;
    case 7:
        if ((alto & 0x10) || !(bajo & 1) || r8 != 15 || r12 == 15) return i;
        i.op = alto & 1 ? MRC_ : MCR_;
        i.rd = r12;
        i.imm = (r16 << 8) | (r0 << 4) | ((w >> 5) & 7);
        i.mas = alto & 1 ? 3 : 2;
        return i;
    default:
        return i;
    }
    // Aritmética
    const bool compara = i.op >= TST_ && i.op <= CMN_;
    if (compara && !i.s) return nunca();
    if (!compara && i.rd == 15 && i.s) return nunca(); // recupera CPSR
    if (i.op == MOV_ || i.op == MVN_) i.rn = 0;
    return i;
}

Ins Lector::pulgar(u32 pc) const
{
    const u32 w = (palabra(pc) >> ((pc & 2) * 8)) & 0xFFFF;
    Ins i;
    i.pc = pc;
    i.cruda = w;
    i.cod = (pc + 4) & 2 ? 0 : fetch(pc + 4, false);
    const u8 r0 = w & 7, r3 = (w >> 3) & 7, r6 = (w >> 6) & 7, r8 = (w >> 8) & 7;
    auto memoria = [&](bool lee, int tam) {
        i.op = lee ? LEE : GUARDA;
        i.tam = tam;
        i.rd = r0; i.rn = r3;
    };
    switch (w >> 12)
    {
    case 0: case 1:
        i.s = true;
        i.rd = r0;
        if ((w >> 11) == 3)
        {
            i.op = w & 0x200 ? SUB_ : ADD_;
            i.rn = r3; i.rm = r6;
            if (w & 0x400) { i.inm = true; i.imm = r6; }
            return i;
        }
        i.op = MOV_; i.rm = r3; i.tipo = w >> 11; i.n = (w >> 6) & 31;
        return i;
    case 2: case 3:
        i.op = (Op[]){MOV_, CMP_, ADD_, SUB_}[(w >> 11) & 3];
        i.s = true; i.rd = i.rn = r8; i.inm = true; i.imm = w & 0xFF;
        return i;
    case 4:
        if (w & 0x800)
        {
            i.op = LEE; i.rd = r8; i.rn = 15; i.inm = true; i.imm = (w & 0xFF) << 2;
            return i;
        }
        if (!(w & 0x400))
        {
            const int k = (w >> 6) & 15;
            static const Op ops[16] = {AND_, EOR_, MOV_, MOV_, MOV_, ADC_, SBC_, MOV_, TST_, RSB_, CMP_, CMN_, ORR_, MUL_, BIC_, MVN_};
            i.op = ops[k]; i.s = true; i.rd = i.rn = r0; i.rm = r3;
            if (i.op == MOV_) { i.porReg = true; i.rm = r0; i.rs = r3; i.tipo = k == 7 ? ROR_ : k - 2; i.mas = 1; }
            else if (i.op == RSB_) { i.rn = r3; i.inm = true; i.imm = 0; }
            else if (i.op == MUL_) { i.rm = r0; i.rs = r3; i.mas = 3; }
            return i;
        }
        i.rm = (w >> 3) & 15;
        i.rd = i.rn = r0 | ((w >> 4) & 8);
        switch ((w >> 8) & 3)
        {
        case 0: i.op = ADD_; return i;
        case 1: i.op = CMP_; i.s = true; return i;
        case 2: i.op = MOV_; return i;
        default: i.op = w & 0x80 ? BLXR : BX_; return i;
        }
    case 5:
    {
        static const u8 k[8] = {4, 2, 1, 0x91, 0xC4, 0x82, 0x81, 0x92}; // STR STRH STRB LDRSB LDR LDRH LDRB LDRSH
        const u8 x = k[(w >> 9) & 7];
        memoria(x & 0x80, x & 15);
        i.signo = x & 0x10; i.gira = x & 0x40; i.rm = r6;
        return i;
    }
    case 6: memoria(w & 0x800, 4); i.gira = w & 0x800; i.inm = true; i.imm = (w >> 4) & 0x7C; return i;
    case 7: memoria(w & 0x800, 1); i.inm = true; i.imm = (w >> 6) & 0x1F; return i;
    case 8: memoria(w & 0x800, 2); i.inm = true; i.imm = (w >> 5) & 0x3E; return i;
    case 9: memoria(w & 0x800, 4); i.rd = r8; i.rn = 13; i.inm = true; i.imm = (w & 0xFF) << 2; return i;
    case 10:
        i.rd = r8; i.inm = true;
        if (w & 0x800) { i.op = ADD_; i.rn = 13; i.imm = (w & 0xFF) << 2; }
        else { i.op = MOV_; i.imm = ((pc + 4) & ~2) + ((w & 0xFF) << 2); }
        return i;
    case 11:
        if ((w & 0xF00) == 0) { i.op = w & 0x80 ? SUB_ : ADD_; i.rd = i.rn = 13; i.inm = true; i.imm = (w & 0x7F) << 2; return i; }
        if ((w & 0x600) == 0x400)
        {
            const bool lee = w & 0x800;
            i.op = lee ? LDM_ : STM_;
            i.lista = (w & 0xFF) | (w & 0x100 ? (lee ? 0x8000 : 0x4000) : 0);
            if (!i.lista) { i.op = NUNCA; return i; }
            i.rn = 13; i.escribeBase = true;
            const s32 n = bits(i.lista) * 4;
            i.desde = lee ? 0 : -n;
            i.base2 = lee ? n : -n;
        }
        return i;
    case 12:
        i.op = w & 0x800 ? LDM_ : STM_;
        i.lista = w & 0xFF;
        if (!i.lista) { i.op = NUNCA; return i; }
        i.rn = r8; i.base2 = bits(i.lista) * 4;
        i.escribeBase = i.op == STM_ || !((i.lista >> r8) & 1);
        return i;
    case 13:
        if ((w & 0xF00) >= 0xE00) return i;
        i.op = SALTO; i.cond = (w >> 8) & 15;
        i.destino = (pc + 4 + ((s32)(w << 24) >> 23)) | 1;
        return i;
    case 14:
        if (w & 0x800) return i;
        i.op = SALTO;
        i.destino = (pc + 4 + ((s32)((w & 0x7FF) << 21) >> 20)) | 1;
        return i;
    default:
        if (!(w & 0x800)) // primera mitad de BL
        {
            i.op = MOV_; i.rd = 14; i.inm = true; i.imm = pc + 4 + ((s32)((w & 0x7FF) << 21) >> 9);
            i.enlace = true;
        }
        return i; // la segunda la arregla quien junta el bloque
    }
}

struct Bloque
{
    u32 clave = 0;
    std::vector<Ins> ins;
    u32 siguiente = 0;
    s32 cota = 0; // con esto o menos, no se puede empezar
};

bool terminal(const Ins& i)
{
    switch (i.op)
    {
    case SALTO: case BX_: case BLXR: return true;
    case LDM_: return i.lista >> 15;
    case LEE: return i.rd == 15;
    default: return i.op <= MVN_ && !(i.op >= TST_ && i.op <= CMN_) && i.rd == 15;
    }
}
bool llamada(const Ins& i) { return i.op == BLXR || (i.op == SALTO && i.enlace); }

// Lo más que puede costar si todo va por las tablas
s32 tope(const Ins& i)
{
    switch (i.op)
    {
    case LEE: case GUARDA: return coste(i.cod, 3);
    case LDM_: case STM_: return coste(i.cod, 2 + bits(i.lista));
    case SALTO: case BX_: case BLXR: return i.cod;
    default: return i.cod + i.mas;
    }
}

enum : u32 { F_N = 1, F_Z = 2, F_C = 4, F_V = 8, F_TODO = 15 };

u32 leeCondicion(u8 cond)
{
    static const u8 t[16] = {F_Z, F_Z, F_C, F_C, F_N, F_N, F_V, F_V, F_C | F_Z, F_C | F_Z, F_N | F_V, F_N | F_V, F_TODO & ~F_C, F_TODO & ~F_C, 0, 0};
    return t[cond];
}
bool puedeSalir(const Ins& i)
{
    return i.op >= LEE && i.op != MRC_ && i.op != SALTO && i.op != MRS_ && i.op != BX_ && i.op != BLXR;
}
bool rrx(const Ins& i) { return !i.inm && !i.porReg && i.tipo == ROR_ && i.n == 0 && (i.op <= MVN_ || i.op == LEE || i.op == GUARDA); }

void indicadores(const Ins& i, u32& lee, u32& pone)
{
    lee = rrx(i) ? F_C : 0;
    pone = 0;
    if (i.op == MRS_) lee = F_TODO;
    if (i.op == MSR_ && (i.lista & 8)) pone = F_TODO;
    if (i.op == ADC_ || i.op == SBC_ || i.op == RSC_) lee |= F_C;
    if (!i.s) return;
    switch (i.op)
    {
    case SUB_: case RSB_: case ADD_: case ADC_: case SBC_: case RSC_: case CMP_: case CMN_:
        pone = F_TODO;
        break;
    case AND_: case EOR_: case TST_: case TEQ_: case ORR_: case MOV_: case BIC_: case MVN_:
        pone = F_N | F_Z;
        if (i.inm) { if (i.c >= 0) pone |= F_C; }
        else if (i.porReg) { pone |= F_C; lee |= F_C; }
        else if (i.tipo != LSL_ || i.n) pone |= F_C;
        break;
    default:
        pone = F_N | F_Z;
        break;
    }
}

// ---- Regiones ----

struct Entrada
{
    u32 clave = 0xFFFFFFFF, casilla = 0, numero = 0;
    s32 cota = 0;
    u32 rc = 0, n0 = 0, n1 = 0;
};
struct Region
{
    u32 casilla = 0;
    std::vector<u32> entradas, dentro;
    std::vector<std::pair<u32, u32>> rangos; // físicos
    std::vector<u32> paginas;
    std::deque<Desc> descs;
    std::unique_ptr<u32[]> tabla;
    struct Trozo { u32 clave, hasta, primera; }; // instrucciones de la función lenta
    std::vector<Trozo> trozos;
    u32 lenta = 0, rc = 0;
    u32 sitio = 0;
    double nacida = 0;
    void rango(u32 dir, u32 largo)
    {
        const u32 f = fisica(dir);
        if (f == kFin) return;
        rangos.push_back({f, f + largo});
        for (u32 p = f >> 12; p <= (f + largo - 1) >> 12; p++)
            if (std::find(paginas.begin(), paginas.end(), p) == paginas.end()) paginas.push_back(p);
    }
    void cuentaLineas(int n) const
    {
        for (const auto& [a, b] : rangos)
            for (u32 l = a >> 4; l <= (b - 1) >> 4; l++) Lineas[l] += n;
    }
};
constexpr u32 kRapida = 1 << 13;
Entrada rapida[kRapida], medio[kRapida]; // las de la función rápida y las de la lenta
std::unordered_map<u32, Entrada> todas;
std::vector<std::unique_ptr<Region>> regiones, muertas;
std::unordered_map<u32, std::vector<Region*>> porPagina;
std::unordered_map<u32, u32> tiradas, veces;
std::vector<u32> calientes, casillasLibres, casillasMuertas;
u32 espera = 0;

constexpr u32 hueco(u32 k) { return ((k >> 1) ^ (k >> 14)) & (kRapida - 1); }

// ---- El código de una región ----

struct Valor
{
    bool fijo = true;
    u32 v = 0; // la constante o el número de la local
};

struct Traductor
{
    Region* region = nullptr;
    bool lento = false;
    Lector lector{0};
    std::vector<Bloque> bloques;
    std::map<u32, int> porClave;

    Codigo c;
    std::vector<u8> locales;
    static constexpr int lEstado = 0, lEntrada = 1, lRest = 2;
    int locR[15], lN, lZ, lC, lV, lA, lB, lE, lD, lPc, lTabL, lTabE, lDesc, lReg, lL;
    u32 usaR = 0, ponR = 0;
    bool usaFlags = false, usaL = false, usaE = false;
    int hondo = 0, etqBucle = 0;
    std::vector<int> etqBloque, etqVuelta, cierra;
    std::vector<u32> vivos;
    std::vector<bool> entrada;
    u32 vivosTabla = 0, mascaraTabla = 0, multiplicador = 0, dirTabla = 0;
    int actual = 0;
    bool pulgar = false;
    s32 pend = 0; // ciclos ya gastados que aún no se han quitado de lRest

    std::vector<int> reserva;
    std::size_t enUso = 0;

    int local(Tipo t = I32)
    {
        locales.push_back(t);
        return (int)locales.size() + 2;
    }
    int temporal()
    {
        if (enUso == reserva.size()) reserva.push_back(local());
        return reserva[enUso++];
    }
    void abrir(u8 o, u8 tipo = VACIO) { c.op(o); c.op(tipo); hondo++; }
    void sino() { c.op(SINO); }
    void cerrar() { c.op(FIN); hondo--; }
    void br(int etq) { c.op(BR, hondo - etq); }
    // En la función lenta, los indicadores también están en memoria
    int enMemoria(int l) const { return !lento ? -1 : l == lN ? 0 : l == lZ ? 1 : l == lC ? 2 : l == lV ? 3 : -1; }
    void get(int l)
    {
        const int m = enMemoria(l);
        if (m < 0) { c.op(LGET, l); return; }
        c.i32((u32)(uintptr_t)&sal.f[m]);
        c.mem(L32, 0);
    }
    void set(int l)
    {
        const int m = enMemoria(l);
        if (m < 0) { c.op(LSET, l); return; }
        c.op(LSET, lReg);
        c.i32((u32)(uintptr_t)&sal.f[m]);
        c.op(LGET, lReg);
        c.mem(E32, 0);
    }
    void tee(int l)
    {
        if (enMemoria(l) < 0) { c.op(LTEE, l); return; }
        set(l);
        c.op(LGET, lReg);
    }
    void val(const Valor& x) { if (x.fijo) c.i32(x.v); else get(x.v); }
    Valor guardarTmp()
    {
        const int t = temporal();
        set(t);
        return {false, (u32)t};
    }
    static Valor cte(u32 v) { return {true, v}; }
    void mas(u32 n) { if (n) { c.i32(n); c.op(ADD); } }

    // ---- Registros ----
    u32 r15 = 0;
    void gr(int r)
    {
        if (r == 15) c.i32(r15);
        else if (lento) { get(lEstado); c.mem(L32, dR + r * 4); }
        else { usaR |= 1u << r; get(locR[r]); }
    }
    void pr(int r)
    {
        if (lento)
        {
            set(lReg);
            get(lEstado);
            get(lReg);
            c.mem(E32, dR + r * 4);
            return;
        }
        ponR |= 1u << r;
        set(locR[r]);
    }
    Valor copia(int r)
    {
        if (r == 15) return cte(r15);
        gr(r);
        return guardarTmp();
    }

    // ---- Indicadores: de dónde sale cada uno. LOCAL: lN (signo), lZ (cero si Z), lC y lV (0 o 1) ----
    enum Fuente : u8 { LOCAL, RESTA, SUMA, RES, TMP };
    struct Pieza
    {
        Fuente f = LOCAL;
        Valor a, b, r;
        int id = 0;
    };
    Pieza fNZ, fC, fV;
    int cuentaId = 0;
    bool condicional = false;

    void bN(const Pieza& p)
    {
        if (p.f == LOCAL) get(lN); else val(p.r);
        c.i32(31);
        c.op(SHR_U);
    }
    void bZ(const Pieza& p)
    {
        if (p.f == LOCAL) get(lZ);
        else if (p.f == RESTA)
        {
            val(p.a);
            if (!(p.b.fijo && p.b.v == 0)) { val(p.b); c.op(EQ); return; }
        }
        else val(p.r);
        c.op(EQZ);
    }
    void bC(const Pieza& p)
    {
        switch (p.f)
        {
        case LOCAL: get(lC); return;
        case RESTA: val(p.a); val(p.b); c.op(GE_U); return;
        case SUMA: val(p.r); val(p.a); c.op(LT_U); return;
        default: val(p.r); return;
        }
    }
    void bV(const Pieza& p)
    {
        switch (p.f)
        {
        case LOCAL: get(lV); return;
        case RESTA: val(p.a); val(p.b); c.op(XOR); val(p.a); val(p.r); c.op(XOR); break;
        case SUMA: val(p.a); val(p.r); c.op(XOR); val(p.b); val(p.r); c.op(XOR); break;
        default: val(p.r); return;
        }
        c.op(AND);
        c.i32(31);
        c.op(SHR_U);
    }
    void condicion(u8 cond)
    {
        if (fNZ.id && fNZ.id == fC.id && fNZ.id == fV.id && fNZ.f == RESTA)
        {
            static const u8 ops[14] = {EQ, NE, GE_U, LT_U, 0, 0, 0, 0, GT_U, LE_U, GE_S, LT_S, GT_S, LE_S};
            if (ops[cond])
            {
                val(fNZ.a);
                val(fNZ.b);
                c.op(ops[cond]);
                return;
            }
        }
        switch (cond)
        {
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
    void asentar(u32 que)
    {
        // C y V pueden salir de los mismos valores que N y Z, que no cambian aunque se asienten
        if ((que & F_C) && fC.f != LOCAL) { bC(fC); set(lC); fC = {}; }
        if ((que & F_V) && fV.f != LOCAL) { bV(fV); set(lV); fV = {}; }
        if ((que & (F_N | F_Z)) && fNZ.f != LOCAL) { val(fNZ.r); tee(lN); set(lZ); fNZ = {}; }
    }
    void trasPoner(u32 que)
    {
        usaFlags = true;
        if (condicional) asentar(que);
    }
    void ponerResta(Valor a, Valor b, Valor r) { fNZ = fC = fV = {RESTA, a, b, r, ++cuentaId}; trasPoner(F_TODO); }
    void ponerSuma(Valor a, Valor b, Valor r) { fNZ = fC = fV = {SUMA, a, b, r, ++cuentaId}; trasPoner(F_TODO); }
    void ponerNZ(Valor r) { fNZ = {RES, {}, {}, r, ++cuentaId}; trasPoner(F_N | F_Z); }
    void ponerC(Valor v) { fC = {TMP, {}, {}, v, ++cuentaId}; trasPoner(F_C); }
    void ponerV(Valor v) { fV = {TMP, {}, {}, v, ++cuentaId}; trasPoner(F_V); }

    // ---- Ciclos ----
    void volcar()
    {
        if (pend) { get(lRest); c.i32(pend); c.op(SUB); set(lRest); }
        pend = 0;
    }

    // ---- Salidas ----
    struct Foto { Pieza nz, c, v; s32 pend; };
    Foto foto() const { return {fNZ, fC, fV, pend}; }
    void vuelve(const Foto& f) { fNZ = f.nz; fC = f.c; fV = f.v; pend = f.pend; }

    // Lo que hay en CurInstr y en los dos huecos de lectura cuando el procesador va a ejecutar una dirección
    static u32 leida(u32 pc, bool t)
    {
        if (!t) return palabra(pc);
        return pc & 2 ? palabra(pc) >> 16 : palabra(pc);
    }
    const Desc* descFija(u32 pc, bool t, u32 actual)
    {
        Desc d{0, t, actual, pc + (t ? 2 : 4), leida(pc, t), 0};
        if (!t) d.n1 = palabra(pc + 4);
        else d.n1 = pc & 2 ? palabra(pc + 2) : d.n0 >> 16;
        region->descs.push_back(d);
        return &region->descs.back();
    }
    void salir(const Desc* d) // con lo gastado y los indicadores al día. No cambia lo que se sabe
    {
        const Foto f = foto();
        volcar();
        asentar(F_TODO);
        c.i32((u32)(uintptr_t)d);
        set(lDesc);
        br(1);
        vuelve(f);
    }
    void salirEn(u32 pc, u32 actual) { salir(descFija(pc, pulgar, actual)); }
    void salirAntes(const Ins& i)
    {
        descFija(i.pc, pulgar, 0);
        region->descs.back().tipo = 3;
        salir(&region->descs.back());
    }
    u32 actualDe(const Ins& i) const { return leida(i.pc, pulgar); }
    u32 detras(const Ins& i) const { return i.pc + (pulgar ? 2 : 4); }

    // Salto a una clave conocida desde una instrucción (acaba siempre en br)
    void saltar(u32 k, u32 actualI)
    {
        const auto it = porClave.find(k);
        if (it == porClave.end())
        {
            c.i32(k);
            set(lPc);
            salirSalto(1, actualI);
            return;
        }
        const Foto f = foto();
        s32 d;
        pend += lector.salto(k, d);
        if (lento) salir(descFija(k & ~1u, k & 1, actualI));
        else seguir(it->second, actualI);
        vuelve(f);
    }
    // Al bloque j, con el salto ya cobrado
    void seguir(int j, u32 actualI)
    {
        const Bloque& b = bloques[j];
        volcar();
        get(lRest);
        c.i32(b.cota);
        c.op(LE_S);
        abrir(SI);
        salir(descFija(b.clave & ~1u, b.clave & 1, actualI));
        cerrar();
        asentar(vivos[j]);
        if (j > actual && etqBloque[j] > 0) br(etqBloque[j]);
        else if (j <= actual && etqVuelta[j] > 0) br(etqVuelta[j]);
        else
        {
            c.i32(j);
            set(lEntrada);
            br(etqBucle);
        }
    }
    void cpsrDeLocales() // N, Z, C y V en su sitio de CPSR
    {
        get(lN); c.i32(0x80000000); c.op(AND);
        get(lZ); c.op(EQZ); c.i32(30); c.op(SHL); c.op(OR);
        get(lC); c.i32(29); c.op(SHL); c.op(OR);
        get(lV); c.i32(28); c.op(SHL); c.op(OR);
    }
    void salirSalto(int tipo, u32 actualI)
    {
        region->descs.push_back({(u8)tipo, pulgar, actualI, r15, 0, 0});
        salir(&region->descs.back());
    }
    // Salto a la dirección de lPc (con el bit 0 en Thumb). Tipo 2: detrás se cobra la lectura, lD
    void saltarPorTabla(int tipo, u32 actualI)
    {
        const Foto f = foto();
        if (mascaraTabla)
        {
            volcar();
            get(lPc);
            c.i32(multiplicador);
            c.op(MUL);
            c.i32(32 - bits(mascaraTabla));
            c.op(SHR_U);
            c.i32(5);
            c.op(SHL);
            mas(dirTabla);
            tee(lA);
            c.mem(L32, 0);
            get(lPc);
            c.op(EQ);
            abrir(SI);
            get(lRest);
            get(lA);
            c.mem(L32, 8);
            c.op(SUB);
            if (tipo == 2)
            {
                // coste(detrás, lD)
                get(lA);
                c.mem(L32, 12);
                set(lB);
                get(lB); get(lD); get(lB); get(lD); c.op(GT_S); c.op(SELECT);
                set(lE);
                get(lB); get(lD); c.op(ADD); c.i32(6); c.op(SUB);
                tee(lB);
                get(lE);
                get(lB); get(lE); c.op(GT_S); c.op(SELECT);
                c.op(SUB);
            }
            tee(lB);
            get(lA);
            c.mem(L32, 16);
            c.op(GT_S);
            abrir(SI);
            get(lB);
            set(lRest);
            asentar(vivosTabla);
            get(lA);
            c.mem(L32, 4);
            set(lEntrada);
            br(etqBucle);
            cerrar();
            cerrar();
        }
        vuelve({f.nz, f.c, f.v, mascaraTabla ? 0 : f.pend});
        if (tipo == 2)
        {
            get(lEstado);
            get(lD);
            c.mem(E32, dCiclosDatos);
        }
        salirSalto(tipo, actualI);
        vuelve(f);
    }
    u32 dR = 0, dCiclosDatos = 0, dCpsr = 0, dIrq = 0; // dónde está cada cosa en el procesador

    // ---- Operandos ----
    void bit(int r, int n)
    {
        gr(r);
        if (n) { c.i32(n); c.op(SHR_U); }
        if (n != 31) { c.i32(1); c.op(AND); }
    }
    void desplazarFijo(int t, int n)
    {
        switch (t)
        {
        case LSL_: if (n) { c.i32(n); c.op(SHL); } break;
        case LSR_: if (n) { c.i32(n); c.op(SHR_U); } else { c.op(DROP); c.i32(0); } break;
        case ASR_: c.i32(n ? n : 31); c.op(SHR_S); break;
        default:
            if (n) { c.i32(n); c.op(ROTR); }
            else
            {
                c.i32(1);
                c.op(SHR_U);
                bC(fC);
                c.i32(31);
                c.op(SHL);
                c.op(OR);
            }
        }
    }
    bool hayC = false;
    Valor nuevoC;
    Valor op2(const Ins& i, bool acarreo)
    {
        hayC = false;
        if (i.inm)
        {
            if (acarreo && i.c >= 0) { hayC = true; nuevoC = cte(i.c); }
            return cte(i.imm);
        }
        if (!i.porReg)
        {
            if (acarreo && (i.tipo != LSL_ || i.n))
            {
                bit(i.rm, i.tipo == LSL_ ? 32 - i.n : i.n ? i.n - 1 : i.tipo == ROR_ ? 0 : 31);
                nuevoC = guardarTmp();
                hayC = true;
            }
            if (i.tipo == LSL_ && !i.n) return copia(i.rm);
            gr(i.rm);
            desplazarFijo(i.tipo, i.n);
            return guardarTmp();
        }
        const Valor v = i.rm == 15 ? cte(r15 + 4) : copia(i.rm);
        gr(i.rs);
        c.i32(0xFF);
        c.op(AND);
        const Valor n = guardarTmp();
        val(v);
        Valor r;
        switch (i.tipo)
        {
        case LSL_: case LSR_:
            val(n);
            c.op(i.tipo == LSL_ ? SHL : SHR_U);
            c.i32(0);
            val(n);
            c.i32(32);
            c.op(LT_U);
            c.op(SELECT);
            break;
        case ASR_:
            val(n);
            c.i32(31);
            val(n);
            c.i32(31);
            c.op(LT_U);
            c.op(SELECT);
            c.op(SHR_S);
            break;
        default:
            val(n);
            c.op(ROTR);
        }
        r = guardarTmp();
        if (acarreo)
        {
            if (i.tipo == ROR_) { val(r); c.i32(31); c.op(SHR_U); }
            else
            {
                val(v);
                if (i.tipo == LSL_) { c.i32(32); val(n); }
                else { val(n); c.i32(1); }
                c.op(SUB);
                if (i.tipo == ASR_) { c.i32(31); val(n); c.i32(32); c.op(LE_U); c.op(SELECT); }
                c.op(SHR_U);
                c.i32(1);
                c.op(AND);
                if (i.tipo != ASR_) { c.i32(0); val(n); c.i32(32); c.op(LE_U); c.op(SELECT); }
            }
            bC(fC);
            val(n);
            c.op(SELECT);
            nuevoC = guardarTmp();
            hayC = true;
        }
        return r;
    }

    void ponerRegistros(u32 mascara) // de las locales al estado
    {
        if (lento) return;
        for (u32 l = mascara; l; l &= l - 1)
        {
            const int r = cero(l);
            get(lEstado);
            gr(r);
            c.mem(E32, dR + r * 4);
        }
    }
    void leerRegistros(u32 mascara)
    {
        if (lento) return;
        for (u32 l = mascara; l; l &= l - 1)
        {
            const int r = cero(l);
            get(lEstado);
            c.mem(L32, dR + r * 4);
            pr(r);
        }
    }

    s32 resto = 0; // cota de lo que viene detrás de la instrucción, en su bloque
    void trasLenta(const Ins& i, int ciclos) // con lo que queda en una local; se sale si no hay para más
    {
        get(ciclos);
        c.i32(resto);
        c.op(LE_S);
        abrir(SI);
        const Foto f = foto();
        pend = 0;
        get(ciclos);
        set(lRest);
        salirEn(detras(i), actualDe(i));
        vuelve(f);
        cerrar();
        get(ciclos);
        mas(pend);
        set(lRest);
    }

    void pagina(bool escribe) // con la dirección en la pila: la deja en lA, y el puntero de su página, en lE y en la pila
    {
        (escribe ? usaE : usaL) = true;
        tee(lA);
        c.i32(10);
        c.op(SHR_U);
        c.i32(0x3FFFFC);
        c.op(AND);
        get(escribe ? lTabE : lTabL);
        c.op(ADD);
        c.mem(L32, 0);
        tee(lE);
    }
    void cobraPagina(s32 cod, s32 extra) // lo que cuesta el acceso, con el coste de la página en lE
    {
        // coste(c, d + extra), con d = 1 o 3
        const s32 uno = coste(cod, 1 + extra), tres = coste(cod, 3 + extra);
        if (uno == tres) { pend += uno; return; }
        get(lRest);
        get(lE);
        c.i32(3);
        c.op(AND);
        if (tres - uno == 2) pend += uno - 1;
        else { c.i32(1); c.op(SHR_U); pend += uno; } // 0 o 1
        c.op(SUB);
        set(lRest);
    }

    void aritmetica(const Ins& i);
    void multiplica(const Ins& i);
    void memoria(const Ins& i);
    void varios(const Ins& i);
    void sistema(const Ins& i);
    void instruccion(const Ins& i);
    void acabaBloque(const Ins& i);
    void bloque(int n);
    void rango(int desde, int hasta, bool esBucle);
    void bucles();
    void vida();
    void hacerTabla();
    void reparteLento();
    Codigo funcion();
};

void Traductor::aritmetica(const Ins& i)
{
    const bool logica = i.op == AND_ || i.op == EOR_ || i.op == TST_ || i.op == TEQ_ || i.op == ORR_ || i.op == MOV_ || i.op == BIC_ || i.op == MVN_;
    const bool compara = i.op >= TST_ && i.op <= CMN_;
    const bool salta = !compara && i.rd == 15;
    auto deja = [&](Valor r) {
        val(r);
        if (!salta) { pr(i.rd); return; }
        // En ARM, siempre a ARM; en Thumb, siempre a Thumb
        if (pulgar) { c.i32(1); c.op(OR); }
        else { c.i32(~3u); c.op(AND); }
        set(lPc);
    };
    if (logica)
    {
        if (!i.s && i.op == MOV_ && !salta && (i.inm || (!i.porReg && i.tipo != ROR_)))
        {
            if (i.inm) c.i32(i.imm);
            else { gr(i.rm); desplazarFijo(i.tipo, i.n); }
            pr(i.rd);
            return;
        }
        const Valor b = op2(i, i.s);
        if (i.op == MOV_) val(b);
        else if (i.op == MVN_) { val(b); c.i32(~0u); c.op(XOR); }
        else
        {
            gr(i.rn);
            val(b);
            if (i.op == BIC_) { c.i32(~0u); c.op(XOR); }
            c.op(i.op == EOR_ || i.op == TEQ_ ? XOR : i.op == ORR_ ? OR : AND);
        }
        const Valor r = guardarTmp();
        if (!compara) deja(r);
        if (i.s)
        {
            ponerNZ(r);
            if (hayC) ponerC(nuevoC);
        }
        return;
    }
    const Valor b = op2(i, false);
    const Valor a = copia(i.rn);
    switch (i.op)
    {
    case SUB_: case CMP_: case RSB_: case ADD_: case CMN_:
    {
        const bool suma = i.op == ADD_ || i.op == CMN_;
        const Valor x = i.op == RSB_ ? b : a, y = i.op == RSB_ ? a : b;
        val(x);
        val(y);
        c.op(suma ? ADD : SUB);
        const Valor r = guardarTmp();
        if (!compara) deja(r);
        if (!i.s) return;
        if (suma) ponerSuma(x, y, r);
        else ponerResta(x, y, r);
        return;
    }
    default:
    {
        // Como melonDS: el desbordamiento es el de cualquiera de los dos pasos
        const bool suma = i.op == ADC_;
        const Valor x = i.op == RSC_ ? b : a, y = i.op == RSC_ ? a : b;
        bC(fC);
        if (!suma) c.op(EQZ);
        const Valor k = guardarTmp();
        val(x);
        val(y);
        c.op(suma ? ADD : SUB);
        const Valor t = guardarTmp();
        val(t);
        val(k);
        c.op(suma ? ADD : SUB);
        const Valor r = guardarTmp();
        deja(r);
        if (!i.s) return;
        if (suma) { val(t); val(x); c.op(LT_U); val(r); val(t); c.op(LT_U); c.op(OR); }
        else { val(x); val(y); c.op(GE_U); val(t); val(k); c.op(GE_U); c.op(AND); }
        const Valor nc = guardarTmp();
        val(x); val(y); c.op(XOR);
        if (suma) { c.i32(~0u); c.op(XOR); }
        val(x); val(t); c.op(XOR); c.op(AND);
        if (suma) { val(r); val(t); }
        else { val(t); val(r); }
        c.i32(~0u); c.op(XOR); c.op(AND);
        c.op(OR);
        c.i32(31);
        c.op(SHR_U);
        const Valor nv = guardarTmp();
        ponerNZ(r);
        ponerC(nc);
        ponerV(nv);
    }
    }
}

void Traductor::multiplica(const Ins& i)
{
    auto media = [&](int r, bool alta) {
        gr(r);
        if (alta) { c.i32(16); c.op(SHR_S); }
        else c.op(EXT16);
    };
    // Suma a la que se le mira el desbordamiento, que se queda en CPSR (Q)
    auto acumula = [&] {
        const Valor m = guardarTmp(), a = copia(i.rn);
        val(m);
        val(a);
        c.op(ADD);
        const Valor r = guardarTmp();
        val(r);
        pr(i.rd);
        val(m); val(r); c.op(XOR); val(a); val(r); c.op(XOR); c.op(AND);
        c.i32(0);
        c.op(LT_S);
        abrir(SI);
        get(lEstado);
        get(lEstado);
        c.mem(L32, dCpsr);
        c.i32(0x08000000);
        c.op(OR);
        c.mem(E32, dCpsr);
        cerrar();
    };
    switch (i.op)
    {
    case MUL_: case MLA_:
        gr(i.rm);
        gr(i.rs);
        c.op(MUL);
        if (i.op == MLA_) { gr(i.rn); c.op(ADD); }
        if (!i.s) { pr(i.rd); return; }
        {
            const Valor r = guardarTmp();
            val(r);
            pr(i.rd);
            ponerNZ(r);
        }
        return;
    case UMULL_: case UMLAL_: case SMULL_: case SMLAL_:
    {
        const u8 ext = i.op == SMULL_ || i.op == SMLAL_ ? EXT_S : EXT_U;
        gr(i.rm);
        c.op(ext);
        gr(i.rs);
        c.op(ext);
        c.op(MUL64);
        if (i.op == UMLAL_ || i.op == SMLAL_)
        {
            gr(i.rd);
            c.op(EXT_U);
            c.i64(32);
            c.op(SHL64);
            gr(i.rn);
            c.op(EXT_U);
            c.op(OR64);
            c.op(ADD64);
        }
        tee(lL);
        c.op(WRAP);
        const Valor bajo = guardarTmp();
        get(lL);
        c.i64(32);
        c.op(SHR_U64);
        c.op(WRAP);
        const Valor alto = guardarTmp();
        val(bajo);
        pr(i.rn);
        val(alto);
        pr(i.rd);
        if (i.s)
        {
            // melonDS pone N con (res >> 63), que no es cero si es negativo, y Z con los 64 bits
            val(alto);
            val(bajo);
            c.i32(0);
            c.op(NE);
            c.op(OR);
            ponerNZ(guardarTmp());
        }
        return;
    }
    case SMULXY: case SMLAXY:
        media(i.rm, i.cruda & 0x20);
        media(i.rs, i.cruda & 0x40);
        c.op(MUL);
        if (i.op == SMULXY) pr(i.rd);
        else acumula();
        return;
    case SMULW: case SMLAW:
        gr(i.rm);
        c.op(EXT_S);
        media(i.rs, i.cruda & 0x40);
        c.op(EXT_S);
        c.op(MUL64);
        c.i64(16);
        c.op(SHR_S64);
        c.op(WRAP);
        if (i.op == SMULW) pr(i.rd);
        else acumula();
        return;
    default:
        gr(i.rm);
        c.op(CLZ);
        pr(i.rd);
        return;
    }
}

void Traductor::memoria(const Ins& i)
{
    const bool lee = i.op == LEE;
    // Una constante metida entre el código
    if (lee && i.rn == 15 && i.inm && i.pre && i.rd != 15)
    {
        const u32 dir = (pulgar ? r15 & ~2 : r15) + (i.arriba ? i.imm : -i.imm), pag = dir >> 12;
        const bool enDtcm = dir >= cpu->DTCMBase && dir < cpu->DTCMBase + cpu->DTCMSize;
        if (tabL[pag] && !enDtcm && fisica(dir) != kFin && !(dir & (i.tam - 1)))
        {
            u32 v = palabra(dir) >> ((dir & 3) * 8);
            if (i.tam == 1) v = i.signo ? (u32)(s8)v : v & 0xFF;
            if (i.tam == 2) v = i.signo ? (u32)(s16)v : v & 0xFFFF;
            region->rango(dir & ~3, 4);
            c.i32(v);
            pr(i.rd);
            pend += coste(i.cod, tabL[pag] & 3);
            return;
        }
    }
    // Lo que se suma a la base
    Valor suma = cte(0);
    if (i.inm) suma = cte(i.arriba ? i.imm : -i.imm);
    else
    {
        suma = op2(i, false);
        if (!i.arriba)
        {
            c.i32(0);
            val(suma);
            c.op(SUB);
            suma = guardarTmp();
        }
    }
    const u32 base = pulgar && i.rn == 15 ? r15 & ~2 : r15;
    Valor dir, nueva;
    if (i.rn == 15) c.i32(base); else gr(i.rn);
    if (i.pre)
    {
        if (suma.fijo) mas(suma.v);
        else { val(suma); c.op(ADD); }
        nueva = dir = guardarTmp();
    }
    else
    {
        dir = guardarTmp();
        val(dir);
        if (suma.fijo) mas(suma.v);
        else { val(suma); c.op(ADD); }
        nueva = guardarTmp();
    }
    auto escribeBase = [&] { if (i.escribeBase) { val(nueva); pr(i.rn); } };
    static const u8 opL[5] = {0, L8U, L16U, 0, L32}, opE[5] = {0, E8, E16, 0, E32};
    static const int ayL[5] = {0, A_L8, A_L16, 0, A_L32}, ayE[5] = {0, A_E8, A_E16, 0, A_E32};
    const bool salta = lee && i.rd == 15;
    const Valor dato = lee ? cte(0) : copia(i.rd);
    const s32 antes = pend;
    val(dir);
    pagina(!lee);
    abrir(SI);
    // Por la tabla
    cobraPagina(i.cod, 0);
    const s32 despues = pend;
    get(lE);
    c.i32(~3u);
    c.op(AND);
    get(lA);
    if (i.tam > 1) { c.i32(-(u32)i.tam); c.op(AND); }
    c.op(ADD);
    if (lee)
    {
        c.mem(i.signo ? (i.tam == 1 ? L8S : L16S) : opL[i.tam], 0);
        if (i.gira) { get(lA); c.i32(3); c.op(SHL); c.op(ROTR); }
        if (salta) set(lPc);
        else if (i.escribeBase) { const Valor v = guardarTmp(); escribeBase(); val(v); pr(i.rd); }
        else pr(i.rd);
        if (salta) escribeBase();
    }
    else
    {
        val(dato);
        c.mem(opE[i.tam], 0);
        escribeBase();
    }
    sino();
    // Por melonDS
    pend = antes;
    if (salta) salirAntes(i); // que la haga el intérprete
    else
    {
        get(lA);
        if (!lee) val(dato);
        get(lRest);
        mas(-pend);
        c.i32(i.cod);
        c.op(CALL, lee ? ayL[i.tam] : ayE[i.tam]);
        Valor v;
        if (lee)
        {
            tee(lL);
            c.op(WRAP);
            if (i.gira) { get(lA); c.i32(3); c.op(SHL); c.op(ROTR); }
            if (i.signo) c.op(i.tam == 1 ? EXT8 : EXT16);
            v = guardarTmp();
            get(lL);
            c.i64(32);
            c.op(SHR_U64);
            c.op(WRAP);
        }
        const Valor quedan = guardarTmp();
        escribeBase();
        if (lee) { val(v); pr(i.rd); }
        pend = despues;
        trasLenta(i, quedan.v);
    }
    cerrar();
    pend = despues;
}

void Traductor::varios(const Ins& i)
{
    const bool lee = i.op == LDM_;
    const int n = bits(i.lista);
    const bool salta = lee && (i.lista >> 15);
    const u32 bajos = i.lista & 0x7FFF;
    const Valor base = copia(i.rn);
    val(base);
    mas(i.desde);
    const Valor dir = guardarTmp();
    auto escribeBase = [&] { if (i.escribeBase) { val(base); mas(i.base2); pr(i.rn); } };
    const s32 antes = pend;
    val(dir);
    c.i32(~3u);
    c.op(AND);
    pagina(!lee);
    c.op(EQZ);
    if (n > 1)
    {
        get(lA);
        get(lA);
        c.i32(n * 4 - 4);
        c.op(ADD);
        c.op(XOR);
        c.i32(12);
        c.op(SHR_U);
        c.op(OR);
        c.op(EQZ);
    }
    else c.op(EQZ);
    abrir(SI);
    if (salta) { get(lE); c.i32(3); c.op(AND); mas(n - 1); set(lD); }
    else cobraPagina(i.cod, n - 1);
    const s32 despues = pend;
    get(lE);
    c.i32(~3u);
    c.op(AND);
    get(lA);
    c.op(ADD);
    set(lB);
    int k = 0;
    for (u32 l = i.lista; l; l &= l - 1, k++)
    {
        const int r = cero(l);
        get(lB);
        if (lee)
        {
            c.mem(L32, k * 4);
            if (r == 15) set(lPc); else pr(r);
        }
        else
        {
            if (r == i.rn) val(base); else gr(r);
            c.mem(E32, k * 4);
        }
    }
    escribeBase();
    sino();
    pend = antes;
    if (salta) salirAntes(i);
    else
    {
        if (!lee) ponerRegistros(bajos); // r15 no hace falta dejarlo
        if (!lee && (i.lista >> 15)) { get(lEstado); c.i32(r15); c.mem(E32, dR + 60); }
        val(dir);
        c.i32(i.lista);
        get(lRest);
        mas(-pend);
        c.i32(i.cod);
        c.op(CALL, lee ? A_LM : A_SM);
        const Valor quedan = guardarTmp();
        if (lee) leerRegistros(bajos);
        escribeBase();
        pend = despues;
        trasLenta(i, quedan.v);
    }
    cerrar();
    pend = despues;
}

void Traductor::sistema(const Ins& i)
{
    switch (i.op)
    {
    case MRS_:
        asentar(F_TODO);
        usaFlags = true;
        get(lEstado);
        c.mem(L32, dCpsr);
        c.i32(0x0FFFFFDF); // el bit de Thumb solo se pone al salir, y MRS es de ARM
        c.op(AND);
        cpsrDeLocales();
        c.op(OR);
        pr(i.rd);
        pend += i.cod;
        return;
    case MSR_:
    {
        u32 mascara = 0;
        for (int k = 0; k < 4; k++) if (i.lista >> k & 1) mascara |= 0xFFu << (8 * k);
        mascara &= ~0x20u;
        const Valor v = i.inm ? cte(i.imm) : copia(i.rm);
        get(lEstado);
        c.mem(L32, dCpsr);
        const Valor viejo = guardarTmp();
        if (mascara & 0x1F)
        {
            // Cambiar de modo cambia de registros: que lo haga el intérprete. En modo usuario, también
            val(v); val(viejo); c.op(XOR); c.i32(0x1F); c.op(AND);
            val(viejo); c.i32(0x1F); c.op(AND); c.i32(0x10); c.op(EQ);
            c.op(OR);
            abrir(SI);
            salirAntes(i);
            cerrar();
        }
        get(lEstado);
        val(viejo);
        c.i32(~mascara);
        c.op(AND);
        val(v);
        c.i32(mascara);
        c.op(AND);
        c.op(OR);
        const Valor nuevo = guardarTmp();
        val(nuevo);
        c.mem(E32, dCpsr);
        if (mascara >> 24)
        {
            val(v);
            set(lN);
            val(v); c.i32(~0u); c.op(XOR); c.i32(1u << 30); c.op(AND); set(lZ);
            val(v); c.i32(29); c.op(SHR_U); c.i32(1); c.op(AND); set(lC);
            val(v); c.i32(28); c.op(SHR_U); c.i32(1); c.op(AND); set(lV);
            fNZ = fC = fV = {};
            usaFlags = true;
        }
        pend += i.cod;
        if (mascara & 0x80)
        {
            // Si había una interrupción esperando, entra detrás de esta instrucción
            get(lEstado);
            c.mem(L8U, dIrq);
            val(nuevo);
            c.i32(0x80);
            c.op(AND);
            c.op(EQZ);
            c.op(AND);
            abrir(SI);
            salirEn(detras(i), actualDe(i));
            cerrar();
        }
        return;
    }
    case MRC_:
        c.i32(i.imm);
        c.op(CALL, A_MRC);
        pr(i.rd);
        pend += i.cod + i.mas;
        return;
    default: // MCR_ y PASO
    {
        const s32 antes = pend;
        s32 fijo = i.cod + i.mas;
        const u32 regs = i.op == PASO ? (1u << i.rn) | (1u << i.rd) | (1u << i.rs) | (i.inm ? 0 : 1u << i.rm) : 0;
        if (i.op == PASO)
        {
            ponerRegistros(regs);
            c.i32(i.cruda);
            c.i32(i.pc);
        }
        else
        {
            c.i32(i.imm);
            gr(i.rd);
        }
        get(lRest);
        mas(-antes);
        c.i32(i.cod);
        c.op(CALL, i.op == PASO ? A_PASO : A_MCR);
        const Valor quedan = guardarTmp();
        if (i.op == PASO) leerRegistros(regs);
        pend += fijo;
        trasLenta(i, quedan.v);
    }
    }
}

void Traductor::instruccion(const Ins& i)
{
    if (i.op <= MVN_) { aritmetica(i); pend += i.cod + i.mas; }
    else if (i.op <= CLZ_) { multiplica(i); pend += i.cod + i.mas; }
    else if (i.op == LEE || i.op == GUARDA) memoria(i);
    else if (i.op == LDM_ || i.op == STM_) varios(i);
    else sistema(i);
}

// La última de un bloque que salta (dentro de su condición, si la tiene)
void Traductor::acabaBloque(const Ins& i)
{
    const u32 yo = actualDe(i);
    switch (i.op)
    {
    case SALTO:
        if (i.enlace) { c.i32(pulgar ? (i.pc + 2) | 1 : i.pc + 4); pr(14); }
        saltar(i.destino, yo);
        return;
    case BX_: case BLXR:
        gr(i.rm);
        set(lPc);
        if (i.op == BLXR) { c.i32(pulgar ? (i.pc + 2) | 1 : i.pc + 4); pr(14); }
        saltarPorTabla(1, yo);
        return;
    default:
        instruccion(i);
        saltarPorTabla(i.op == LDM_ ? 2 : 1, yo);
        return;
    }
}

void Traductor::bloque(int n)
{
    const Bloque& b = bloques[n];
    actual = n;
    pulgar = b.clave & 1;
    enUso = 0;
    fNZ = fC = fV = {};
    condicional = false;
    pend = 0;
    std::vector<s32> restos(b.ins.size(), 0);
    s32 suma = 0;
    for (std::size_t k = b.ins.size(); k-- > 0;)
    {
        // Lo que tiene que quedar para llegar a la última: lo de todas las de en medio
        restos[k] = suma;
        if (k + 1 < b.ins.size()) suma += tope(b.ins[k]);
    }
    auto una = [&](std::size_t k) {
        const Ins& i = b.ins[k];
        r15 = i.pc + (pulgar ? 4 : 8);
        resto = restos[k];
        if (terminal(i)) acabaBloque(i);
        else instruccion(i);
    };
    auto fija = [&](const Ins& i) { return i.op <= CLZ_ && !i.mas; }; // cuesta lo mismo se haga o no
    for (std::size_t k = 0; k < b.ins.size();)
    {
        const u8 cond = b.ins[k].cond;
        if (cond >= 14)
        {
            una(k);
            if (terminal(b.ins[k])) return;
            k++;
            continue;
        }
        std::size_t m = k;
        u32 mascara = 0;
        bool fin = false, iguales = true;
        s32 saltadas = 0;
        while (m < b.ins.size() && b.ins[m].cond == cond && !fin)
        {
            const Ins& i = b.ins[m];
            u32 lee, pone;
            indicadores(i, lee, pone);
            mascara |= pone;
            iguales &= fija(i) || terminal(i);
            saltadas += i.cod;
            fin = pone || terminal(i);
            m++;
        }
        const bool salta = terminal(b.ins[m - 1]);
        condicion(cond);
        if (mascara) asentar(mascara);
        const s32 antes = pend;
        if (!iguales) volcar();
        const s32 entra = pend;
        abrir(SI);
        condicional = true;
        for (; k < m; k++) una(k);
        condicional = false;
        if (salta) { cerrar(); pend = entra + saltadas; }
        else if (iguales) { cerrar(); pend = antes + saltadas; }
        else
        {
            volcar();
            sino();
            pend = saltadas;
            volcar();
            cerrar();
        }
    }
    // Sin salto: al siguiente
    const Ins& u = b.ins.back();
    const auto it = porClave.find(b.siguiente);
    if (it == porClave.end()) salirEn(b.siguiente & ~1u, actualDe(u));
    else seguir(it->second, actualDe(u));
}

// Los bloques [desde, hasta). Si es un bucle, su primer bloque es el principio del bucle
void Traductor::rango(int desde, int hasta, bool esBucle)
{
    std::vector<int> partes;
    for (int i = desde; i < hasta;)
    {
        partes.push_back(i);
        i = (i == desde && esBucle) || cierra[i] < 0 ? i + 1 : cierra[i] + 1;
    }
    for (std::size_t k = partes.size(); k-- > (esBucle ? 1 : 0);)
    {
        abrir(BLOQUE);
        etqBloque[partes[k]] = hondo;
    }
    if (!esBucle)
    {
        get(lEntrada);
        c.op(BRTABLE);
        c.u((u32)bloques.size() - 1);
        for (std::size_t i = 0; i < bloques.size(); i++) c.u(hondo - etqBloque[entrada[i] ? (int)i : partes[0]]);
    }
    for (std::size_t k = 0; k < partes.size(); k++)
    {
        const int p = partes[k];
        const bool cabeza = esBucle && k == 0;
        if (!cabeza)
        {
            cerrar();
            etqBloque[p] = 0;
        }
        if (!cabeza && cierra[p] >= 0)
        {
            abrir(BUCLE);
            etqVuelta[p] = hondo;
            rango(p, cierra[p] + 1, true);
            cerrar();
            c.op(UNREACH);
            etqVuelta[p] = 0;
        }
        else bloque(p);
    }
}

void Traductor::bucles()
{
    const int n = (int)bloques.size();
    cierra.assign(n, -1);
    entrada.assign(n, true);
    std::vector<std::pair<int, int>> saltos;
    std::vector<bool> vuelta(n, false);
    auto a = [&](int de, u32 k) {
        const auto it = porClave.find(k);
        if (it != porClave.end()) saltos.push_back({de, it->second});
    };
    for (int i = 0; i < n; i++)
    {
        const Bloque& b = bloques[i];
        const Ins& u = b.ins.back();
        const bool t = terminal(u);
        if (u.op == SALTO) a(i, u.destino);
        if (!t || u.cond < 14) a(i, b.siguiente);
        if (t && llamada(u))
        {
            const auto it = porClave.find(b.siguiente);
            if (it != porClave.end()) vuelta[it->second] = true;
        }
    }
    for (const auto& [de, x] : saltos) if (x <= de) cierra[x] = std::max(cierra[x], de);
    // Solo los de más adentro: en los demás hay que poder entrar a mitad, al empezar un tramo
    for (int j = 0; j < n; j++)
        for (int k = j + 1; k <= cierra[j]; k++) if (cierra[k] >= 0) { cierra[j] = -1; break; }
    for (int j = 0; j < n; j++)
    {
        if (cierra[j] < 0) continue;
        bool vale = true;
        for (const auto& [de, x] : saltos) if (x > j && x <= cierra[j] && (de < j || de > cierra[j])) vale = false;
        for (int k = j + 1; k <= cierra[j]; k++) if (vuelta[k]) vale = false;
        if (!vale) cierra[j] = -1;
    }
    for (bool cambia = true; cambia;)
    {
        cambia = false;
        for (int j = 0; j < n; j++)
            for (const auto& [de, x] : saltos)
                if (cierra[j] >= 0 && x <= de && x > j && x <= cierra[j] && cierra[x] < 0) { cierra[j] = -1; cambia = true; }
    }
    for (int j = 0; j < n; j++) for (int k = j + 1; k <= cierra[j]; k++) entrada[k] = false;
}

// Qué indicadores hacen falta al entrar en cada bloque. Una salida los necesita todos
void Traductor::vida()
{
    const std::size_t n = bloques.size();
    std::vector<u32> lee(n, 0), mata(n, 0);
    std::vector<std::vector<int>> sig(n);
    vivos.assign(n, 0);
    for (std::size_t i = 0; i < n; i++)
    {
        const Bloque& b = bloques[i];
        for (const Ins& x : b.ins)
        {
            u32 l, p;
            indicadores(x, l, p);
            if (x.cond < 14) l |= leeCondicion(x.cond);
            if (l || p) usaFlags = true;
            if (puedeSalir(x)) l = F_TODO;
            lee[i] |= l & ~mata[i];
            if (x.cond >= 14 && !(x.op == MSR_)) mata[i] |= p;
        }
        lee[i] |= F_TODO & ~mata[i]; // al acabar puede no quedar tramo
        vivos[i] = lee[i];
        if (entrada[i]) vivosTabla |= vivos[i];
    }
}

void Traductor::hacerTabla()
{
    bool hace = false;
    for (const Bloque& b : bloques)
    {
        const Ins& u = b.ins.back();
        hace |= terminal(u) && u.op != SALTO;
    }
    if (!hace) return;
    std::vector<std::pair<u32, u32>> pares;
    for (std::size_t i = 0; i < bloques.size(); i++) if (entrada[i]) pares.push_back({bloques[i].clave, (u32)i});
    u32 tam = techo((u32)std::max<std::size_t>(pares.size() * 2, 4));
    u32 semilla = 0x9E3779B1;
    for (;; tam *= 2)
    {
        const int despl = 32 - cero(tam);
        for (int intento = 0; intento < 400; intento++)
        {
            semilla = semilla * 1664525u + 1013904223u;
            const u32 m = semilla | 1;
            std::vector<bool> lleno(tam, false);
            bool bien = true;
            for (const auto& p : pares)
            {
                const u32 h = (p.first * m) >> despl;
                if (lleno[h]) { bien = false; break; }
                lleno[h] = true;
            }
            if (!bien) continue;
            region->tabla = std::make_unique<u32[]>(tam * 8);
            for (u32 i = 0; i < tam; i++) region->tabla[i * 8] = 0xFFFFFFFF;
            for (const auto& p : pares)
            {
                u32* t = &region->tabla[((p.first * m) >> despl) * 8];
                s32 detras;
                t[0] = p.first;
                t[1] = p.second;
                t[2] = lector.salto(p.first, detras);
                t[3] = detras;
                t[4] = bloques[p.second].cota;
            }
            mascaraTabla = tam - 1;
            multiplicador = m;
            dirTabla = (u32)(uintptr_t)region->tabla.get();
            return;
        }
    }
}

// La función lenta: todas las instrucciones seguidas, cada una con su entrada. Al acabar un bloque se sale
void Traductor::reparteLento()
{
    std::size_t n = 0;
    for (const Bloque& b : bloques) n += b.ins.size();
    for (std::size_t k = 0; k < n; k++) abrir(BLOQUE);
    get(lEntrada);
    c.op(BRTABLE);
    c.u((u32)n - 1);
    for (std::size_t k = 0; k < n; k++) c.u((u32)k);
    for (const Bloque& b : bloques)
    {
        pulgar = b.clave & 1;
        for (std::size_t k = 0; k < b.ins.size(); k++)
        {
            cerrar();
            const Ins& i = b.ins[k];
            const bool ultima = k + 1 == b.ins.size();
            r15 = i.pc + (pulgar ? 4 : 8);
            enUso = 0;
            pend = 0;
            resto = 0;
            fNZ = fC = fV = {};
            condicional = i.cond < 14;
            if (condicional) { condicion(i.cond); abrir(SI); }
            if (terminal(i)) acabaBloque(i);
            else instruccion(i);
            asentar(F_TODO);
            if (condicional)
            {
                if (!terminal(i)) volcar();
                sino();
                pend = i.cod;
                volcar();
                cerrar();
            }
            else if (terminal(i)) continue;
            condicional = false;
            volcar();
            if (ultima) { salirEn(detras(i), actualDe(i)); continue; }
            get(lRest);
            c.i32(0);
            c.op(LE_S);
            abrir(SI);
            salirEn(detras(i), actualDe(i));
            cerrar();
        }
    }
}

Codigo Traductor::funcion()
{
    if (!lento)
    {
        bucles();
        vida();
        hacerTabla();
    }
    const u8* yo = (const u8*)cpu;
    dR = (const u8*)&cpu->R[0] - yo;
    dCpsr = (const u8*)&cpu->CPSR - yo;
    dIrq = (const u8*)&cpu->IRQ - yo;
    dCiclosDatos = (const u8*)&cpu->DataCycles - yo;
    for (int& l : locR) l = local();
    for (int* l : {&lN, &lZ, &lC, &lV, &lA, &lB, &lE, &lD, &lPc, &lTabL, &lTabE, &lDesc, &lReg}) *l = local();
    lL = local(I64);
    etqBloque.assign(bloques.size(), 0);
    etqVuelta.assign(bloques.size(), 0);
    abrir(BLOQUE); // 1: la salida
    abrir(BUCLE);  // 2: el reparto
    etqBucle = hondo;
    if (lento) { c.b.clear(); hondo = 0; abrir(BLOQUE); reparteLento(); }
    else
    {
        rango(0, (int)bloques.size(), false);
        cerrar();
    }
    c.op(UNREACH);
    cerrar();

    Codigo f, l;
    int grupos = 0;
    for (std::size_t i = 0; i < locales.size();)
    {
        std::size_t j = i;
        while (j < locales.size() && locales[j] == locales[i]) j++;
        l.u((u32)(j - i));
        l.op(locales[i]);
        grupos++;
        i = j;
    }
    f.u(grupos);
    f.b.insert(f.b.end(), l.b.begin(), l.b.end());
    for (int r = 0; r < 15; r++)
        if (((usaR | ponR) >> r) & 1) { f.op(LGET, lEstado); f.mem(L32, dR + r * 4); f.op(LSET, locR[r]); }
    if (usaL) { f.i32((u32)(uintptr_t)tabL); f.op(LSET, lTabL); }
    if (usaE) { f.i32((u32)(uintptr_t)tabE); f.op(LSET, lTabE); }
    if (usaFlags && !lento)
    {
        f.op(LGET, lEstado);
        f.mem(L32, dCpsr);
        f.op(LTEE, lN);
        f.i32(~0u);
        f.op(XOR);
        f.i32(1u << 30);
        f.op(AND);
        f.op(LSET, lZ);
        for (const auto& [loc, n] : {std::pair{lC, 29}, {lV, 28}})
        {
            f.op(LGET, lN);
            f.i32(n);
            f.op(SHR_U);
            f.i32(1);
            f.op(AND);
            f.op(LSET, loc);
        }
    }
    f.b.insert(f.b.end(), c.b.begin(), c.b.end());
    for (int r = 0; r < 15; r++)
        if ((ponR >> r) & 1) { f.op(LGET, lEstado); f.op(LGET, locR[r]); f.mem(E32, dR + r * 4); }
    if (usaFlags && !lento)
    {
        f.op(LGET, lEstado);
        f.op(LGET, lEstado);
        f.mem(L32, dCpsr);
        f.i32(0x0FFFFFFF);
        f.op(AND);
        std::swap(c, f);
        cpsrDeLocales();
        std::swap(c, f);
        f.op(OR);
        f.mem(E32, dCpsr);
    }
    f.i32((u32)(uintptr_t)&sal);
    f.op(LGET, lDesc);
    f.mem(E32, offsetof(decltype(sal), desc));
    f.i32((u32)(uintptr_t)&sal);
    f.op(LGET, lPc);
    f.mem(E32, offsetof(decltype(sal), pc));
    f.op(LGET, lRest);
    f.op(FIN);
    return f;
}

// ---- Módulos ----

void seccion(Codigo& m, u8 id, const Codigo& c)
{
    m.op(id);
    m.bloque(c);
}

u32 nuevaCasilla()
{
    if (casillasLibres.empty())
    {
        const u32 desde = std::max<u32>(puchi_modulo_tabla(), 1);
        static u32 siguiente = 0;
        siguiente = std::max(siguiente, desde);
        for (u32 i = 0; i < 256; i++) casillasLibres.push_back(siguiente + 255 - i);
        siguiente += 256;
    }
    const u32 c = casillasLibres.back();
    casillasLibres.pop_back();
    return c;
}

bool instanciar(const std::vector<Codigo>& cuerpos, const std::vector<u32>& casillas)
{
    Codigo m, s;
    static const u8 cabecera[8] = {0, 'a', 's', 'm', 1, 0, 0, 0};
    m.b.assign(cabecera, cabecera + 8);
    s.u(4);
    for (const auto& [n, sale] : {std::pair{3, I32}, {3, I64}, {4, I32}, {1, I32}})
    {
        s.op(0x60);
        s.u(n);
        for (int i = 0; i < n; i++) s.op(I32);
        s.u(1);
        s.op(sale);
    }
    seccion(m, 1, s);
    s = {};
    s.u(A_TOTAL + 2);
    auto nombre = [&](const std::string& n) {
        s.u(1);
        s.op('e');
        s.u(n.size());
        for (char x : n) s.op(x);
    };
    for (int i = 0; i < A_TOTAL; i++)
    {
        nombre("f" + std::to_string(i));
        s.op(0);
        s.u(tipoAyuda[i]);
    }
    nombre("m");
    s.op(2); s.op(0); s.u(0);
    nombre("t");
    s.op(1); s.op(0x70); s.op(0); s.u(0);
    seccion(m, 2, s);
    s = {};
    s.u(cuerpos.size());
    for (std::size_t i = 0; i < cuerpos.size(); i++) s.u(0);
    seccion(m, 3, s);
    s = {};
    s.u(cuerpos.size());
    u32 mayor = 0;
    for (std::size_t i = 0; i < cuerpos.size(); i++)
    {
        s.u(0);
        s.i32(casillas[i]);
        s.op(FIN);
        s.u(1);
        s.u((u32)(A_TOTAL + i));
        mayor = std::max(mayor, casillas[i]);
    }
    seccion(m, 9, s);
    s = {};
    s.u(cuerpos.size());
    for (const Codigo& f : cuerpos) s.bloque(f);
    seccion(m, 10, s);

#define A(x) (u32)(uintptr_t)&x
    static const u32 ayudas[A_TOTAL] = {A(pdL8), A(pdL16), A(pdL32), A(pdE8), A(pdE16), A(pdE32), A(pdLm), A(pdSm), A(pdPaso), A(pdMcr), A(pdMrc)};
#undef A
    medidas.modulos++;
    medidas.bytes += (u32)m.b.size();
    return puchi_modulo_poner(m.b.data(), (int)m.b.size(), ayudas, A_TOTAL, mayor + 1);
}

// ---- Las regiones ----

u8& marca(u32 clave) { return Marcas[fisica(clave & ~1u) >> 1]; }

std::vector<u32> nuncas;
u32 olvido = 0;
void nunca(u32 clave)
{
    marca(clave) = kNunca;
    nuncas.push_back(clave);
}

// Las instrucciones desde una clave hasta un salto, algo que no se traduce u otro bloque de la región
bool junta(const Lector& l, u32 k, Bloque& b, const std::map<u32, Bloque>* cortes)
{
    const bool t = k & 1;
    u32 pc = k & ~1u;
    const u32 alto = pc >> 24;
    b.clave = k;
    b.cota = 0;
    while (b.ins.size() < 100 && (pc >> 24) == alto && l.vale(pc))
    {
        if (cortes && !b.ins.empty() && cortes->count(pc | t)) break;
        Ins i = l.lee(pc, t);
        if (t && !b.ins.empty() && b.ins.back().op == MOV_ && b.ins.back().enlace && (i.cruda & 0xE800) == 0xE800)
        {
            i.op = SALTO;
            i.enlace = true;
            i.destino = b.ins.back().imm + ((i.cruda & 0x7FF) << 1);
            i.destino = i.cruda & 0x1000 ? i.destino | 1 : i.destino & ~3u;
        }
        if (i.op == NUNCA) break;
        if (!b.ins.empty()) b.cota += tope(b.ins.back());
        b.ins.push_back(i);
        pc += t ? 2 : 4;
        if (terminal(i)) break;
    }
    b.siguiente = pc | t;
    return !b.ins.empty();
}

void quitar(Region& r)
{
    medidas.invalidadas++;
    medidas.vivas--;
    const bool pronto = emscripten_get_now() - r.nacida < 3000;
    for (u32 k : r.entradas)
    {
        const auto it = todas.find(k);
        if (it == todas.end() || it->second.casilla != r.casilla) continue;
        todas.erase(it);
        rapida[hueco(k)] = {};
        // Lo que cambia a cada momento se queda en el intérprete
        if (!pronto) tiradas.erase(k);
        marca(k) = 1;
        if (pronto && ++tiradas[k] > 4) nunca(k);
    }
    for (u32 k : r.dentro) if (marca(k) == kDentro) marca(k) = 1;
    for (const Region::Trozo& x : r.trozos)
        for (u32 k = x.clave; k < x.hasta; k += k & 1 ? 2 : 4)
        {
            if (medio[hueco(k)].clave == k) medio[hueco(k)] = {};
            if (marca(k) == kMedio) marca(k) = 0;
        }
    casillasMuertas.push_back(r.lenta);
    for (u32 p : r.paginas)
    {
        auto& v = porPagina[p];
        v.erase(std::remove(v.begin(), v.end(), &r), v.end());
        Paginas[p] = std::min<std::size_t>(v.size(), 255);
        if (v.empty()) paginaCambia(p << 12);
    }
    r.cuentaLineas(-1);
    casillasMuertas.push_back(r.casilla);
    sal.tirada = true;
    const u32 s = r.sitio;
    muertas.push_back(std::move(regiones[s]));
    if (s + 1 != regiones.size())
    {
        regiones[s] = std::move(regiones.back());
        regiones[s]->sitio = s;
    }
    regiones.pop_back();
}

void entierra() // fuera del código traducido
{
    puchi_modulo_quitar(casillasMuertas.data(), (int)casillasMuertas.size());
    casillasLibres.insert(casillasLibres.end(), casillasMuertas.begin(), casillasMuertas.end());
    casillasMuertas.clear();
    muertas.clear();
}

u32 resumen(const Region& r) // de su código
{
    u32 h = 0x811C9DC5;
    for (const auto& [a, b] : r.rangos)
        for (u32 f = a & ~3u; f < b; f += 4)
        {
            const u32 v = f < kItcm ? *(u32*)&NDS::MainRAM[f & NDS::MainRAMMask] : f < kBios ? *(u32*)&cpu->ITCM[(f - kItcm) & 0x7FFF] : 0;
            h = (h ^ v) * 0x01000193;
            h ^= h >> 15;
        }
    return h;
}
std::unordered_map<const Region*, u32> resumenes;

double msFotograma = 0; // lo que se lleva traducido en este fotograma, para no pararlo al entrar en una zona nueva
u32 fotograma = 0;

void traduce()
{
    const double t0 = emscripten_get_now();
    espera = 0;
    const std::size_t van8 = std::min<std::size_t>(calientes.size(), 8);
    const std::vector<u32> lote(calientes.begin(), calientes.begin() + van8);
    calientes.erase(calientes.begin(), calientes.begin() + van8);
    std::vector<Codigo> cuerpos;
    std::vector<u32> casillas;
    std::vector<std::unique_ptr<Region>> nuevas;
    for (u32 primera : lote)
    {
        if (fisica(primera & ~1u) == kFin || todas.count(primera)) continue;
        Lector l{cpu->MemTimings[primera >> 12][0]};
        // 1. Qué bloques: los que se alcanzan con saltos fijos y ya se han ejecutado
        std::map<u32, Bloque> juntos;
        std::vector<u32> porMirar{primera};
        int cuantas = 0;
        for (std::size_t i = 0; i < porMirar.size() && (int)juntos.size() < ajustes[2] && cuantas < ajustes[3]; i++)
        {
            const u32 k = porMirar[i], f = fisica(k & ~1u);
            if (juntos.count(k) || (k >> 24) != (primera >> 24) || f == kFin || (i && (!Marcas[f >> 1] || Marcas[f >> 1] == kNunca))) continue;
            if (i && tiradas.count(k) && tiradas[k] > 4) continue;
            Bloque b;
            if (!junta(l, k, b, nullptr)) continue;
            cuantas += (int)b.ins.size();
            const Ins& u = b.ins.back();
            if (u.op == SALTO) porMirar.push_back(u.destino);
            if (!terminal(u) || u.cond < 14 || llamada(u)) porMirar.push_back(b.siguiente);
            juntos.emplace(k, std::move(b));
        }
        if (!juntos.count(primera))
        {
            nunca(primera); // empieza por algo que no se traduce
            continue;
        }
        // 2. Otra vez, cortando donde empieza otro
        Traductor t;
        t.lector = l;
        auto r = std::make_unique<Region>();
        t.region = r.get();
        for (auto& [k, b] : juntos)
        {
            Bloque corto;
            junta(l, k, corto, &juntos);
            t.porClave[k] = (int)t.bloques.size();
            r->rango(k & ~1u, (corto.siguiente & ~1u) - (k & ~1u) + 8);
            t.bloques.push_back(std::move(corto));
        }
        Traductor q;
        q.lento = true;
        q.lector = l;
        q.region = r.get();
        q.bloques = t.bloques;
        q.porClave = t.porClave;
        r->rc = l.rc;
        r->casilla = nuevaCasilla();
        r->lenta = nuevaCasilla();
        cuerpos.push_back(t.funcion());
        casillas.push_back(r->casilla);
        cuerpos.push_back(q.funcion());
        casillas.push_back(r->lenta);
        u32 van = 0;
        for (const Bloque& b : t.bloques)
        {
            r->trozos.push_back({b.clave, b.siguiente, van});
            van += (u32)b.ins.size();
            for (u32 k = b.clave; k < b.siguiente; k += k & 1 ? 2 : 4) if (marca(k) < kMedio) marca(k) = kMedio;
        }
        for (std::size_t i = 0; i < t.bloques.size(); i++)
        {
            const Bloque& b = t.bloques[i];
            medidas.instrucciones += (u32)b.ins.size();
            if (!t.entrada[i])
            {
                r->dentro.push_back(b.clave);
                if (marca(b.clave) != kEntrada) marca(b.clave) = kDentro;
                continue;
            }
            r->entradas.push_back(b.clave);
            const Desc& d = *t.descFija(b.clave & ~1u, b.clave & 1, 0);
            todas.try_emplace(b.clave, Entrada{b.clave, r->casilla, (u32)i, b.cota, l.rc, d.n0, d.n1});
            marca(b.clave) = kEntrada;
        }
        medidas.bloques += (u32)t.bloques.size();
        nuevas.push_back(std::move(r));
    }
    if (!nuevas.empty())
    {
        medidas.regiones += (u32)nuevas.size();
        const bool bien = instanciar(cuerpos, casillas);
        const double ahora = emscripten_get_now();
        for (auto& r : nuevas)
        {
            medidas.vivas++;
            r->nacida = ahora;
            r->sitio = (u32)regiones.size();
            for (u32 p : r->paginas)
            {
                auto& v = porPagina[p];
                v.push_back(r.get());
                Paginas[p] = std::min<std::size_t>(v.size(), 255);
                paginaCambia(p << 12);
            }
            r->cuentaLineas(1);
            resumenes[r.get()] = resumen(*r);
            regiones.push_back(std::move(r));
        }
        if (!bien)
        {
            // No debería pasar. Ese código se queda en el intérprete
            medidas.rechazados++;
            for (std::size_t n = cuerpos.size() / 2; n-- > 0;)
            {
                Region& r = *regiones.back();
                const std::vector<u32> suyas = r.entradas;
                quitar(r);
                for (u32 k : suyas) { nunca(k); tiradas[k] = 100; }
            }
        }
    }
    const double tarda = emscripten_get_now() - t0;
    medidas.ms += tarda;
    msFotograma += tarda;
}
} // namespace

void Cambia(u32 f)
{
    // De una palabra. Lo que está entre las regiones de la página no toca a ninguna
    const auto it = porPagina.find(f >> 12);
    if (it == porPagina.end()) return;
    const u32 a = f & ~3u, b = a + 4;
    for (std::size_t i = 0; i < it->second.size();)
    {
        Region& r = *it->second[i];
        bool toca = false;
        for (const auto& [x, y] : r.rangos) if (x < b && y > a) { toca = true; break; }
        if (!toca) { i++; continue; }
        resumenes.erase(&r);
        quitar(r);
    }
}

void Sucio()
{
    sucio = true;
}

void Vacia()
{
    if (!Marcas || !cpu) return;
    while (!regiones.empty()) quitar(*regiones.back());
    resumenes.clear();
    calientes.clear();
    tiradas.clear();
    veces.clear();
    nuncas.clear();
    memset(Marcas, 0, kFin >> 1);
    medidas.vaciados++;
    medidas.bytes = 0;
}

void Repasa() // la memoria ha cambiado de golpe (un estado): se queda lo que sigue igual
{
    if (!Marcas || !cpu) return;
    for (std::size_t i = regiones.size(); i-- > 0;)
    {
        Region& r = *regiones[i];
        const auto it = resumenes.find(&r);
        if (it != resumenes.end() && it->second == resumen(r)) continue;
        if (it != resumenes.end()) resumenes.erase(it);
        r.nacida = 0;
        quitar(r);
    }
    // Los que esperaban vuelven a contar: ya no llegarían justo al número y no volverían a la cola (v0.181.0)
    for (u32 k : calientes)
    {
        if (marca(k) == ajustes[1]) marca(k) = 0;
        veces.erase(k);
    }
    calientes.clear();
    sucio = true;
}

void Pon(int ajuste, int valor)
{
    if (ajuste >= 0 && ajuste < 8) ajustes[ajuste] = valor;
}

void Empieza(ARMv5* a)
{
    if (!ajustes[0] || !NDS::RunningGame || NDS::ConsoleType)
    {
        Activo = false;
        return;
    }
    if (!Marcas)
    {
        Marcas = (u8*)calloc((kFin >> 1) + 1, 1);
        tabL = (u32*)calloc(1 << 20, 4);
        tabE = (u32*)calloc(1 << 20, 4);
        if (!Marcas || !tabL || !tabE) { ajustes[0] = 0; return; }
    }
    cpu = a;
    Activo = true;
    if (sucio) rehazTablas();
    if (medidas.bytes > (u32)ajustes[4] << 20) Vacia();
    if (!casillasMuertas.empty()) entierra();
    if (calientes.empty()) return;
    if (fotograma != NDS::NumFrames)
    {
        fotograma = NDS::NumFrames;
        msFotograma = 0;
        // Lo que no se podía traducir se mira otra vez cada medio minuto: el juego puede haber cargado ahí otra cosa (v0.181.0)
        if (fotograma - olvido >= 1800)
        {
            olvido = fotograma;
            for (u32 k : nuncas) if (marca(k) == kNunca) marca(k) = 0;
            nuncas.clear();
            tiradas.clear();
        }
    }
    if (msFotograma < ajustes[5] && (calientes.size() >= 8 || ++espera > 2000)) traduce();
}

void Cuenta(ARMv5* a)
{
    const u32 t = (a->CPSR >> 5) & 1, pc = a->R[15] - (t ? 2 : 4), f = fisica(pc);
    if (f == kFin) return;
    u8& m = Marcas[f >> 1];
    if (m < ajustes[1]) { if (++m == ajustes[1]) calientes.push_back(pc | t); }
    // Un salto a mitad de un bloque ya traducido: si se repite, será el principio de otra región
    else if (m == kMedio && ++veces[pc | t] == (u32)ajustes[1] * 4) calientes.push_back(pc | t);
}

namespace
{
const Entrada* aMedias(u32 k, u32 f)
{
    Entrada& e = medio[hueco(k)];
    if (e.clave == k) return &e;
    const auto it = porPagina.find(f >> 12);
    if (it == porPagina.end()) return nullptr;
    for (const Region* r : it->second)
    {
        auto x = std::upper_bound(r->trozos.begin(), r->trozos.end(), k, [](u32 a, const Region::Trozo& b) { return a < b.clave; });
        if (x == r->trozos.begin()) continue;
        --x;
        if (k >= x->hasta || ((k ^ x->clave) & 1)) continue;
        const u32 pc = k & ~1u;
        const bool t = k & 1;
        const u32 n0 = Traductor::leida(pc, t);
        e = {k, r->lenta, x->primera + (k - x->clave) / (t ? 2 : 4), 0, r->rc, n0, !t ? palabra(pc + 4) : pc & 2 ? palabra(pc + 2) : n0 >> 16};
        return &e;
    }
    return nullptr;
}
}

bool Entra(ARMv5* a)
{
    const u32 t = (a->CPSR >> 5) & 1, pc = a->R[15] - (t ? 2 : 4), f = fisica(pc);
    if (f == kFin) return false;
    const u8 m = Marcas[f >> 1];
    if (m < kMedio) return false;
    if (a->Cycles || (a->IRQ && !(a->CPSR & 0x80)) || sucio) return false;
    const u32 k = pc | t;
    const s32 queda = (s32)(s64)(NDS::ARM9Target - NDS::ARM9Timestamp);
    const Entrada* e = nullptr;
    bool lenta = false;
    if (m == kEntrada)
    {
        Entrada& x = rapida[hueco(k)];
        if (x.clave != k)
        {
            const auto it = todas.find(k);
            if (it != todas.end()) x = it->second;
        }
        if (x.clave == k && queda > x.cota) e = &x;
    }
    if (!e)
    {
        lenta = true;
        e = aMedias(k, f);
        if (!e) return false;
    }
    if (e->n0 != a->NextInstr[0] || e->n1 != a->NextInstr[1] || e->rc != (u32)a->RegionCodeCycles) return false;
    sal.tirada = false;
    const u64 antes = NDS::ARM9Timestamp;
    s32 r;
    if (lenta)
    {
        medidas.lentasE++;
        const u32 p = a->CPSR;
        sal.f[0] = p;
        sal.f[1] = ~p & 0x40000000;
        sal.f[2] = p >> 29 & 1;
        sal.f[3] = p >> 28 & 1;
        r = ((s32(*)(u32, u32, s32))(uintptr_t)e->casilla)((u32)(uintptr_t)a, e->numero, queda);
        a->CPSR = (a->CPSR & 0x0FFFFFFF) | (sal.f[0] & 0x80000000) | (sal.f[1] ? 0 : 0x40000000) | sal.f[2] << 29 | sal.f[3] << 28;
    }
    else
    {
        medidas.entradas++;
        r = ((s32(*)(u32, u32, s32))(uintptr_t)e->casilla)((u32)(uintptr_t)a, e->numero, queda);
    }
    const Desc& d = *sal.desc;
    a->CurInstr = d.actual;
    a->R[15] = d.r15;
    if (d.tipo == 0 || d.tipo == 3)
    {
        a->NextInstr[0] = d.n0;
        a->NextInstr[1] = d.n1;
        a->CPSR = d.pulgar ? a->CPSR | 0x20 : a->CPSR & ~0x20;
    }
    if (a->Halted) return true; // el reloj está en el principio de la instrucción y lo suyo, en Cycles
    if (r == kFuera) r = sal.restante;
    NDS::ARM9Timestamp = NDS::ARM9Target - (s64)r;
    if (d.tipo == 1 || d.tipo == 2)
    {
        a->JumpTo(sal.pc);
        if (d.tipo == 2) a->AddCycles_CDI();
        Cuenta(a);
    }
    if (a->IRQ) a->TriggerIRQ();
    NDS::ARM9Timestamp += a->Cycles;
    a->Cycles = 0;
    const double g = (double)(NDS::ARM9Timestamp - antes);
    medidas.ciclos += g;
    if (lenta) medidas.ciclosL += g;
    return d.tipo != 3;
}

#ifdef PUCHI_DIAG
// Lo que sigue haciendo el intérprete, por dirección (nucleos/nds/banco/frio.mjs)
u32* Frias = nullptr;
void Fria(ARMv5* a)
{
    if (!Marcas) return;
    if (!Frias) Frias = (u32*)calloc((kFin >> 1) + 1, 4);
    const u32 f = fisica(a->R[15] - (a->CPSR & 0x20 ? 2 : 4));
    Frias[f == kFin ? kFin >> 1 : f >> 1]++;
}
// Cómo acaba cada tramo, para encontrar el primero distinto (nucleos/nds/banco/tramo.mjs): instante, CPSR y registros
u32 *rastro = nullptr, rastroDesde = 0, rastroHasta = 0, tramos = 0;
u32 *pasos = nullptr, tramoPasos = 0, nPasos = 0; // y cada paso de un tramo
void Tramo(ARMv5* a)
{
    if (tramos >= rastroDesde && tramos < rastroHasta)
    {
        u32* p = rastro + (tramos - rastroDesde) * 20;
        p[0] = (u32)NDS::ARM9Timestamp;
        p[1] = a->CPSR;
        memcpy(p + 2, a->R, 64);
        for (u32 i = 0; i < 0x1000; i++) p[18] += ((u32*)a->DTCM)[i] * (i * 2 + 1);
        p[19] = a->NextInstr[0] ^ a->NextInstr[1];
    }
    tramos++;
}
void PasoDe(ARMv5* a)
{
    if (!pasos || tramos != tramoPasos || nPasos >= 2000) return;
    u32* p = pasos + nPasos++ * 20;
    p[0] = (u32)NDS::ARM9Timestamp;
    p[1] = a->CPSR;
    memcpy(p + 2, a->R, 64);
    for (u32 i = 0; i < 0x1000; i++) p[18] += ((u32*)a->DTCM)[i] * (i * 2 + 1);
}
extern "C" __attribute__((used, visibility("default"))) u32 puchi_pasos(u32 tramo)
{
    tramoPasos = tramo;
    return (u32)(uintptr_t)(pasos = (u32*)calloc(2000, 80));
}
extern "C" __attribute__((used, visibility("default"))) u32 puchi_rastro(u32 desde, u32 n)
{
    rastroDesde = desde;
    rastroHasta = desde + n;
    return (u32)(uintptr_t)(rastro = (u32*)calloc(n, 80));
}
extern "C" __attribute__((used, visibility("default"))) u32 puchi_frias(int que) { return que ? (u32)(uintptr_t)Marcas : (u32)(uintptr_t)Frias; }
#endif

double Medida(int i)
{
    switch (i)
    {
    case 0: return medidas.vivas;
    case 1: return medidas.regiones;
    case 2: return medidas.instrucciones;
    case 3: return medidas.bytes / 1024.0;
    case 4: return medidas.ms;
    case 5: return medidas.entradas;
    case 6: return medidas.ciclos;
    case 7: return medidas.lentas;
    case 8: return medidas.invalidadas;
    case 9: return medidas.vaciados;
    case 10: return medidas.rechazados;
    case 11: return medidas.pasos;
    case 12: return medidas.lentasE;
    case 13: return medidas.ciclosL;
    default: return 0;
    }
}
}
