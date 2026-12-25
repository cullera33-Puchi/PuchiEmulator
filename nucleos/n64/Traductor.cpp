// PuchiEmulator: ver Traductor.h

#include "Traductor.h"
#define PUCHI_EMISOR_SUELTO
#include "../ps2/ee/EeEmisor.h"
#include <algorithm>
#include <bitset>
#include <cstdio>
#include <cstring>
#include <emscripten.h>
#include <memory>
#include <unordered_map>

using namespace PuchiEe;

extern "C" {
uint32_t* puchi_tr_paginas[0x100000];
uint8_t puchi_tr_marcas[(0x800000 >> 6) + 16];
uint32_t puchi_tr_version[0x800];
int puchi_tr_activo = 0, puchi_tr_inseguro = 0;
uint32_t puchi_tr_calor = 200, puchi_tr_pendientes = 0;
}

namespace {

constexpr u32 REGION = PUCHI_TR_REGION, VISTO = PUCHI_TR_VISTO, NUNCA = PUCHI_TR_NUNCA;

enum : u32 {
    MAX_BLOQUES = 96, // de una región
    MAX_INSTRUCCIONES = 1200,
    MAX_SEGUIDAS = 160, // de un bloque
    MAX_TANDA = 32,     // regiones en un módulo
    MAX_REPETIDAS = 200, // instrucciones que ya están en otra región
    HOJA = 24,          // una función pequeña, que se repite en quien la llama
    TROZO = 12,         // un bloque que se repite sin ser de una función pequeña
    VENTANA = 384,      // lo que cubre una comprobación de las marcas (8 líneas)
    TRAMO = 4000,       // lo que cubre una comprobación de una base
};
u32 g_paciencia = 20000, g_topeKb = 12288;
int g_quiere = 1;
u32 g_tope = ~0u; // banco de pruebas: solo las primeras regiones, para encontrar la que está mal

struct {
    double ms;
    u32 modulos, regiones, reusadas, kb, instrucciones, vivas, quitadas, fallos;
    double entradas, aMedias;
} g_medidas;

puchi_tr_sitios s;
bool s_fr; // con los 32 registros de coma flotante de 64 bits

// ---- Módulos y tabla de funciones ----

EM_JS(int, puchi_n64_casillas, (int n), {
    const base = wasmTable.length;
    wasmTable.grow(n);
    return base;
});
EM_JS(void, puchi_n64_suelta, (int casilla), { wasmTable.set(casilla, null); });
EM_JS(int, puchi_n64_modulo, (const void* p, int n, const void* casillas, int funciones), {
    try {
        const x = new WebAssembly.Instance(new WebAssembly.Module(HEAPU8.slice(p, p + n)), { e: { m: wasmMemory, a: wasmExports['puchi_tr_ayuda'] } }).exports;
        for (let i = 0; i < funciones; i++) wasmTable.set(HEAPU32[(casillas >> 2) + i], x['f' + i]);
        return 1;
    } catch (err) {
        console.error('traductor de la N64: ' + err);
        return 0;
    }
});

std::vector<u32> s_libres;
u32 Casilla() {
    if (s_libres.empty()) {
        const u32 n = 64, base = static_cast<u32>(puchi_n64_casillas(n));
        for (u32 i = n; i-- > 0;)
            s_libres.push_back(base + i);
    }
    const u32 c = s_libres.back();
    s_libres.pop_back();
    return c;
}

// ---- Lo que hay en cada dirección ----

// Un salto con su hueco; delante de algo que hace el intérprete; cortado; la vuelta de una excepción
enum Fin : u8 { SALTO, DURO, SIGUE, VUELVE };

struct Bloque {
    u32 pc, n;
    Fin fin;
    u32 fisica;
};
struct Region {
    u32 casilla;
    std::vector<Bloque> bloques;
    std::vector<u32> codigo; // el de todos los bloques, seguido, para saber si vuelve a valer
    u32 kb;
    bool puesta, conFpu, fr;
    bool varias; // con código de más de una página de la memoria virtual
};
struct Aparcada {
    u32* t;
    u32 fisica;
};

u32 s_nada[1024];  // no se escribe nunca
u32 s_nunca[1024]; // lo que no es RAM
std::vector<std::unique_ptr<Region>> s_regiones;
std::unordered_multimap<u32, Region*> s_dormidas; // las quitadas, por la dirección de cada bloque
std::vector<Region*> s_deFisica[0x800];           // las puestas que tienen código en cada página de la RAM
std::unordered_map<u32, Aparcada> s_virtuales;    // las páginas de memoria virtual con algo apuntado
bool s_descifradaVirtual[0x800];
std::unordered_map<u32, u32> s_sinFpu; // veces que no se ha podido entrar por aquí con la coma flotante apagada
constexpr u32 SIN_FPU = 50;
std::bitset<0x100000> s_cambia;   // las páginas de memoria virtual que ya se han quitado alguna vez
std::vector<u32> s_calientes; // bloques por traducir
double s_desde;
u32 s_espera, s_kb, s_fallos; // tres módulos seguidos que no ha querido el navegador: solo el intérprete
constexpr u32 FALLOS_MAX = 3;

bool Directa(u32 dir) { return dir >> 29 == 4; } // kseg0

// La página de la RAM, o ~0
u32 Fisica(u32 dir) {
    if (Directa(dir)) {
        const u32 f = dir & 0x1FFFFFFF;
        return f < s.ram_bytes ? f : ~0u;
    }
    if (dir >> 30 == 2)
        return ~0u;
    const u32 x = s.lut_r[dir >> 12];
    if (!x)
        return ~0u;
    const u32 f = (x & 0x1FFFF000) | (dir & 0xFFF);
    return f < s.ram_bytes ? f : ~0u;
}
// Una página de la memoria virtual que, por ahora, está siempre en el mismo sitio
bool Quieta(u32 dir) { return Fisica(dir) != ~0u && !s_cambia[dir >> 12]; }
u32 Palabra(u32 fisica) {
    u32 v;
    memcpy(&v, s.ram + (fisica & ~3u), 4);
    return v;
}

u32* Tabla(u32 dir) {
    u32*& p = puchi_tr_paginas[dir >> 12];
    if (p == s_nada) {
        const u32 f = Fisica(dir);
        if (f == ~0u)
            return s_nunca;
        p = new u32[1024]();
        if (!Directa(dir))
            s_virtuales[dir >> 12] = {p, f >> 12};
    }
    return p;
}
u32 Que(u32 dir) { return puchi_tr_paginas[dir >> 12][dir >> 2 & 1023]; }
void Apunta(u32 dir, u32 que) {
    u32* t = Tabla(dir);
    if (t != s_nunca)
        t[dir >> 2 & 1023] = que;
}
// También si la página está aparcada
u32* TablaDe(u32 dir) {
    if (Directa(dir))
        return puchi_tr_paginas[dir >> 12];
    auto it = s_virtuales.find(dir >> 12);
    return it == s_virtuales.end() ? s_nada : it->second.t;
}

void Marca(const Region& r, bool si) {
    for (auto& b : r.bloques)
        for (u32 l = b.fisica >> 6; l <= (b.fisica + b.n * 4 - 1) >> 6; l++) {
            if (si)
                puchi_tr_marcas[l] |= 2;
            else
                puchi_tr_marcas[l] &= ~2;
        }
}

template<class F>
void Paginas(const Region& r, F&& f) {
    u32 antes = ~0u;
    std::vector<u32> hechas;
    for (auto& b : r.bloques)
        for (u32 p = b.fisica >> 12; p <= (b.fisica + b.n * 4 - 1) >> 12; p++) {
            if (p == antes)
                continue;
            antes = p;
            if (std::find(hechas.begin(), hechas.end(), p) != hechas.end())
                continue;
            hechas.push_back(p);
            f(p);
        }
}

void Tira(Region* r) {
    for (auto& b : r->bloques) {
        auto [a, z] = s_dormidas.equal_range(b.pc);
        for (; a != z; ++a)
            if (a->second == r) {
                s_dormidas.erase(a);
                break;
            }
    }
    puchi_n64_suelta(static_cast<int>(r->casilla));
    s_libres.push_back(r->casilla);
    s_kb -= r->kb;
    s_regiones.erase(std::find_if(s_regiones.begin(), s_regiones.end(), [r](auto& x) { return x.get() == r; }));
}

void Quita(Region* r) {
    if (!r->puesta)
        return;
    r->puesta = false;
    g_medidas.vivas--;
    g_medidas.quitadas++;
    for (auto& b : r->bloques) {
        u32* t = TablaDe(b.pc);
        u32& q = t[b.pc >> 2 & 1023];
        if (q >> 10 == (REGION >> 10 | r->casilla))
            q = 0;
        s_dormidas.emplace(b.pc, r);
    }
    Marca(*r, false);
    Paginas(*r, [r](u32 p) {
        auto& v = s_deFisica[p];
        v.erase(std::find(v.begin(), v.end(), r));
        for (auto* o : v)
            Marca(*o, true);
    });
}

void Pon(Region* r) {
    r->puesta = true;
    g_medidas.vivas++;
    for (u32 i = 0; i < r->bloques.size(); i++) {
        const u32 pc = r->bloques[i].pc;
        if (!(Que(pc) & REGION))
            Apunta(pc, REGION | r->casilla << 10 | i);
        auto [a, z] = s_dormidas.equal_range(pc);
        for (; a != z; ++a)
            if (a->second == r) {
                s_dormidas.erase(a);
                break;
            }
    }
    Marca(*r, true);
    Paginas(*r, [r](u32 p) { s_deFisica[p].push_back(r); });
}

// ---- Las instrucciones ----

u32 Rs(u32 op) { return op >> 21 & 31; }
u32 Rt(u32 op) { return op >> 16 & 31; }
u32 Rd(u32 op) { return op >> 11 & 31; }
u32 Sa(u32 op) { return op >> 6 & 31; }
u32 Con(u32 op) { return static_cast<u32>(static_cast<s32>(static_cast<s16>(op))); }

bool Salta(u32 op) {
    const u32 k = op >> 26;
    if (k == 0)
        return (op & 0x3E) == 8;
    if (k == 1)
        return (Rt(op) & 0x0C) == 0;
    if (k == 0x11)
        return Rs(op) == 8;
    return (k >= 2 && k <= 7) || (k >= 0x14 && k <= 0x17);
}
bool Probable(u32 op) {
    const u32 k = op >> 26;
    return k == 1 || k == 0x11 ? Rt(op) >> 1 & 1 : k >= 0x14;
}
bool ConFpu(u32 op) {
    const u32 k = op >> 26;
    return k == 0x11 || k == 0x31 || k == 0x35 || k == 0x39 || k == 0x3D;
}

struct Acceso {
    u32 tam; // 0, no es un acceso
    bool escribe;
    u32 alinea;
    s32 desde; // el primer byte que puede tocar
    u32 bytes;
};
Acceso EsAcceso(u32 op) {
    const s32 c = static_cast<s16>(op);
    switch (op >> 26) {
    case 0x20: case 0x24: return {1, false, 1, c, 1};
    case 0x21: case 0x25: return {2, false, 2, c, 2};
    case 0x23: case 0x27: case 0x31: return {4, false, 4, c, 4};
    case 0x37: case 0x35: return {8, false, 4, c, 8};
    case 0x28: return {1, true, 1, c, 1};
    case 0x29: return {2, true, 2, c, 2};
    case 0x2B: case 0x39: return {4, true, 4, c, 4};
    case 0x3F: case 0x3D: return {8, true, 4, c, 8};
    case 0x22: case 0x26: return {4, false, 1, c - 3, 7};
    case 0x2A: case 0x2E: return {4, true, 1, c - 3, 7};
    case 0x1A: case 0x1B: return {8, false, 1, c - 7, 15};
    case 0x2C: case 0x2D: return {8, true, 1, c - 7, 15};
    }
    return {};
}

constexpr u32 ERET = 0x42000018;
// Las del coprocesador 0 que se hacen con puchi_tr_ayuda y acaban el bloque
bool Ayuda(u32 op) {
    if (op >> 26 != 0x10)
        return false;
    if (Rs(op) == 4)
        return Rd(op) == 11 || Rd(op) == 12;
    const u32 f = op & 63;
    return Rs(op) == 16 && (f == 1 || f == 2 || f == 6 || f == 8);
}

// Las que sabe hacer el traductor, que no saltan. Lo demás, el intérprete
bool Sabe(u32 op) {
    switch (op >> 26) {
    case 0:
        switch (op & 63) {
        case 0x00: case 0x02: case 0x03: case 0x04: case 0x06: case 0x07: case 0x0F:
        case 0x10: case 0x11: case 0x12: case 0x13: case 0x14: case 0x16: case 0x17:
        case 0x18: case 0x19: case 0x1A: case 0x1B: case 0x1C: case 0x1D: case 0x1E: case 0x1F:
        case 0x20: case 0x21: case 0x22: case 0x23: case 0x24: case 0x25: case 0x26: case 0x27:
        case 0x2A: case 0x2B: case 0x2C: case 0x2D: case 0x2E: case 0x2F:
        case 0x38: case 0x3A: case 0x3B: case 0x3C: case 0x3E: case 0x3F: return true;
        }
        return false;
    case 0x08: case 0x09: case 0x0A: case 0x0B: case 0x0C: case 0x0D: case 0x0E: case 0x0F: case 0x18: case 0x19: case 0x2F: return true;
    case 0x10: {
        const u32 r = Rd(op);
        if (Ayuda(op))
            return true;
        if (Rs(op) == 4)
            return r == 0 || r == 2 || r == 3 || r == 5 || r == 10 || r == 14 || r == 28 || r == 29 || r == 30;
        // Leer un registro del coprocesador 0
        if (Rs(op) != 0 || !Rt(op))
            return false;
        return r != 1 && r != 7 && r < 21;
    }
    case 0x11: {
        const u32 f = Rs(op), k = op & 63;
        switch (f) {
        case 0: case 1: return Rt(op) != 0;
        case 2: return Rt(op) != 0 && (Rd(op) == 31 || Rd(op) == 0);
        case 4: case 5: return true;
        case 6: return Rd(op) == 31;
        case 16: return k <= 0x0F || k == 0x21 || k == 0x24 || k == 0x25 || k > 0x30;
        case 17: return k <= 0x0F || k == 0x20 || k == 0x24 || k == 0x25 || k > 0x30;
        case 20: case 21: return k == 0x20 || k == 0x21;
        }
        return false;
    }
    }
    return EsAcceso(op).tam != 0;
}

// Registros que usa y que cambia: los generales, HI (32) y LO (33); los de coma flotante, de 32 y de 64 bits
struct Usos {
    u64 lee = 0, pone = 0;
    u32 leeS = 0, poneS = 0, leeD = 0, poneD = 0;
};
u32 Doble(u32 i) { return s_fr ? i : i & ~1u; }
Usos LosUsos(u32 op) {
    Usos u;
    const u64 rs = 1ull << Rs(op), rt = 1ull << Rt(op), rd = 1ull << Rd(op), hi = 1ull << 32, lo = 1ull << 33;
    const u32 k = op >> 26;
    if (k == 0) {
        const u32 f = op & 63;
        if (f == 0x0F)
            return u;
        if (f == 8 || f == 9) {
            u.lee = rs;
            if (f == 9)
                u.pone = rd;
        } else if (f == 0x10 || f == 0x12) {
            u.lee = f == 0x10 ? hi : lo;
            u.pone = rd;
        } else if (f == 0x11 || f == 0x13) {
            u.lee = rs;
            u.pone = f == 0x11 ? hi : lo;
        } else if (f >= 0x18 && f <= 0x1F) {
            u.lee = rs | rt;
            u.pone = hi | lo;
        } else {
            u.lee = rt | (f < 4 || f >= 0x38 ? 0 : rs);
            u.pone = rd;
        }
    } else if (k == 1) {
        u.lee = rs;
        if (Rt(op) & 16)
            u.pone = 1ull << 31;
    } else if (k == 2 || k == 3) {
        if (k == 3)
            u.pone = 1ull << 31;
    } else if (k <= 7 || (k >= 0x14 && k <= 0x17)) {
        u.lee = rs | ((k & 3) < 2 ? rt : 0);
    } else if (k == 0x10) {
        if (Rs(op) == 0)
            u.pone = rt;
        else if (Rs(op) == 4)
            u.lee = rt;
    } else if (k == 0x11) {
        const u32 f = Rs(op), fn = op & 63, ft = Rt(op), fs = Rd(op), fd = Sa(op);
        if (f == 0) {
            u.pone = rt;
            u.leeS = 1u << fs;
        } else if (f == 1) {
            u.pone = rt;
            u.leeD = 1u << Doble(fs);
        } else if (f == 2) {
            u.pone = rt;
        } else if (f == 4) {
            u.lee = rt;
            u.poneS = 1u << fs;
        } else if (f == 5) {
            u.lee = rt;
            u.poneD = 1u << Doble(fs);
        } else if (f == 6) {
            u.lee = rt;
        } else if (f >= 16) {
            const bool doble = f == 17 || f == 21;
            const bool dos = fn < 4 || fn >= 0x30;
            (doble ? u.leeD : u.leeS) |= doble ? 1u << Doble(fs) : 1u << fs;
            if (dos)
                (doble ? u.leeD : u.leeS) |= doble ? 1u << Doble(ft) : 1u << ft;
            if (fn < 0x30) {
                const bool sale = fn < 8 ? doble : fn < 0x0C ? true : fn < 0x10 ? false : fn == 0x21 || fn == 0x25;
                (sale ? u.poneD : u.poneS) |= sale ? 1u << Doble(fd) : 1u << fd;
            }
        }
    } else if (auto a = EsAcceso(op); a.tam) {
        u.lee = rs;
        if (ConFpu(op)) {
            const u32 ft = Rt(op);
            u32& m = a.tam == 8 ? (a.escribe ? u.leeD : u.poneD) : (a.escribe ? u.leeS : u.poneS);
            m = 1u << (a.tam == 8 ? Doble(ft) : ft);
        } else {
            if (a.escribe || (a.alinea == 1 && a.tam > 1))
                u.lee |= rt;
            if (!a.escribe)
                u.pone = rt;
        }
    } else if (k == 0x0F) {
        u.pone = rt;
    } else if (k != 0x2F) {
        u.lee = rs;
        u.pone = rt;
    }
    u.lee &= ~1ull;
    u.pone &= ~1ull;
    return u;
}

// ---- La traducción de una región ----

enum : u32 { HI = 32, LO = 33, GENERALES = 34 };
enum : u32 { CMP = 0x800000 };
enum OpMas : u8 { W_LT_U_64 = 0x54, W_ROTL64 = 0x89, W_F_DE_I64S = 0xB4, W_D_DE_I64S = 0xB9, W_L_DIV_S = 0x7F, W_L_DIV_U = 0x80, W_L_REM_S = 0x81, W_L_REM_U = 0x82 };

// Lo que se sabe de cada registro en cada punto, al traducir
struct Estado {
    u64 c = 0; // con un valor conocido
    u64 w = 0; // en su variable de 32 bits, y el de 64 es ese con su signo
    u64 l = 0; // en su variable de 64 bits
    u64 d = 0; // sin escribir en la consola
    u64 val[GENERALES] = {};
    u32 f = 0, fd = 0, g = 0, gd = 0; // coma flotante de 32 bits (f) y de 64 (g), y sin escribir
    bool cmp = false, cmpd = false;   // el resultado de la última comparación, en su variable
};
struct Validos {
    u64 l = 0;
    u32 f = 0, g = 0;
};
struct Grupo {
    s32 lo, hi, slo, shi;
    u32 m;       // la base más «lo» es múltiplo de esto
    bool escribe, juntas, hecho;
};

struct Traduccion : Codigo {
    enum { CONSOLA, ENTRADA };
    Region& r;
    std::vector<u8> tipos; // de las variables, por orden
    std::unordered_map<u32, u32> indice;
    std::vector<Validos> entran, vivos;
    std::vector<bool> visto;
    Estado e, foto;
    bool enHueco = false;
    u32 etiquetas, hechas = 0, dentro = 0;
    int v32[GENERALES], v64[GENERALES], vf[32], vg[32], vQuedan, vSale, vT, vSalto, vCmp, vL = -1, vL2 = -1, vF = -1, vD = -1;
    std::vector<int> vBase;
    std::vector<Grupo> grupos;
    std::vector<int> grupoDe;
    u32 pc0 = 0, donde = 0; // el principio del bloque y la instrucción por la que va

    explicit Traduccion(Region& reg) : r(reg) {
        memset(v32, -1, sizeof(v32));
        memset(v64, -1, sizeof(v64));
        memset(vf, -1, sizeof(vf));
        memset(vg, -1, sizeof(vg));
        vQuedan = Variable(I32);
        vSale = Variable(I32);
        vT = Variable(I32);
        vSalto = Variable(I32);
        vCmp = Variable(I32);
        for (u32 i = 0; i < r.bloques.size(); i++)
            indice.emplace(r.bloques[i].pc, i);
        entran.resize(r.bloques.size());
        vivos.resize(r.bloques.size());
        visto.resize(r.bloques.size());
        etiquetas = static_cast<u32>(r.bloques.size()) * 2;
    }

    int Variable(u8 tipo) {
        tipos.push_back(tipo);
        return static_cast<int>(tipos.size()) + 1;
    }
    int V(int& v, u8 tipo) {
        if (v < 0)
            v = Variable(tipo);
        return v;
    }
    using Codigo::V;
    void Si() {
        O(W_SI);
        O(0x40);
        dentro++;
    }
    void SiNo() { O(W_SINO); }
    void FinSi() {
        O(W_FIN);
        dentro--;
    }

    // Un sitio fijo de la consola
    static u32 Dir(const void* p) { return static_cast<u32>(reinterpret_cast<uintptr_t>(p)); }
    void Alto(const void* p) { I(Alta(Dir(p))); }
    void Bajo(u8 op, const void* p) {
        O(op);
        O(0);
        U(Baja(Dir(p)));
    }
    void LeeDe(u8 op, const void* p) {
        Alto(p);
        Bajo(op, p);
    }

    // ---- Registros generales ----
    static u32 Desp(u32 x) { return x == HI ? Dir(s.hi) - Dir(s.regs) : x == LO ? Dir(s.lo) - Dir(s.regs) : x * 8; }
    void Consola(u8 op, u32 desp) {
        O(op);
        O(0);
        U(desp);
    }
    void G64(u32 x) {
        if (!x)
            return L(0);
        const u64 b = 1ull << x;
        if (e.c & b)
            return L(e.val[x]);
        if (e.l & b)
            return Lee(v64[x]);
        if (e.w & b) {
            Lee(v32[x]);
            O(W_EXT_S);
        } else {
            Lee(CONSOLA);
            Consola(W_L64, Desp(x));
        }
        PonYLee(V(v64[x], I64));
        e.l |= b;
    }
    void G32(u32 x) {
        if (!x)
            return I(0);
        const u64 b = 1ull << x;
        if (e.c & b)
            return I(static_cast<u32>(e.val[x]));
        if (e.w & b)
            return Lee(v32[x]);
        G64(x);
        O(W_BAJA);
    }
    // El de 64 bits es el de 32 con su signo
    bool Corto(u32 x) const { return !x || (e.w >> x & 1) || ((e.c >> x & 1) && static_cast<s64>(e.val[x]) == static_cast<s32>(e.val[x])); }
    bool Fijo(u32 x) const { return !x || (e.c >> x & 1); }
    u64 Valor(u32 x) const { return x ? e.val[x] : 0; }
    void Pon32(u32 x) {
        const u64 b = 1ull << x;
        Lee_o_Pon(V(v32[x], I32));
        e.w |= b;
        e.d |= b;
        e.l &= ~b;
        e.c &= ~b;
    }
    void Pon64(u32 x) {
        const u64 b = 1ull << x;
        Lee_o_Pon(V(v64[x], I64));
        e.l |= b;
        e.d |= b;
        e.w &= ~b;
        e.c &= ~b;
    }
    void Lee_o_Pon(int v) { Pon(static_cast<u32>(v)); }
    void PonFijo(u32 x, u64 v) {
        if (!x)
            return;
        const u64 b = 1ull << x;
        e.c |= b;
        e.d |= b;
        e.l &= ~b;
        e.w &= ~b;
        e.val[x] = v;
    }
    static u64 Signo(u32 v) { return static_cast<u64>(static_cast<s64>(static_cast<s32>(v))); }
    void Copia(u32 a, u32 de) {
        if (!a || a == de)
            return;
        if (Fijo(de))
            return PonFijo(a, Valor(de));
        if (e.w >> de & 1) {
            Lee(v32[de]);
            return Pon32(a);
        }
        G64(de);
        Pon64(a);
    }

    // ---- Coma flotante ----
    const void* DirF(u32 i) const { return static_cast<u8*>(s.cp1) + (r.fr ? i * 8 : (i & ~1u) * 8 + (i & 1) * 4); }
    const void* DirG(u32 d) const { return static_cast<u8*>(s.cp1) + d * 8; }
    u32 Medias(u32 d) const { return r.fr ? 1u << d : 3u << d; } // los de 32 bits que hay en uno de 64
    void VuelcaF(u32 i) {
        Alto(DirF(i));
        Lee(vf[i]);
        Bajo(W_EF32, DirF(i));
        e.fd &= ~(1u << i);
    }
    void VuelcaG(u32 d) {
        Alto(DirG(d));
        Lee(vg[d]);
        Bajo(W_EF64, DirG(d));
        e.gd &= ~(1u << d);
    }
    // Lo que hay en la consola vale para leer este de 32 bits
    void AlDiaF(u32 i) {
        const u32 d = Doble(i);
        if (e.gd >> d & 1)
            VuelcaG(d);
    }
    void AlDiaG(u32 d) {
        for (u32 i = d; i < d + 2 && i < 32; i++)
            if (e.fd & Medias(d) & 1u << i)
                VuelcaF(i);
    }
    void F32(u32 i) {
        if (e.f >> i & 1)
            return Lee(vf[i]);
        AlDiaF(i);
        LeeDe(W_LF32, DirF(i));
        PonYLee(V(vf[i], TipoW::F32));
        e.f |= 1u << i;
    }
    void F64(u32 i) {
        const u32 d = Doble(i);
        if (e.g >> d & 1)
            return Lee(vg[d]);
        AlDiaG(d);
        LeeDe(W_LF64, DirG(d));
        PonYLee(V(vg[d], TipoW::F64));
        e.g |= 1u << d;
    }
    void PonF(u32 i) {
        const u32 d = Doble(i);
        AlDiaF(i);
        e.g &= ~(1u << d);
        Pon(V(vf[i], TipoW::F32));
        e.f |= 1u << i;
        e.fd |= 1u << i;
    }
    void PonG(u32 i) {
        const u32 d = Doble(i);
        e.f &= ~Medias(d);
        e.fd &= ~Medias(d);
        Pon(V(vg[d], TipoW::F64));
        e.g |= 1u << d;
        e.gd |= 1u << d;
    }
    // Uno de 32 o de 64 bits como número entero
    void F32Entero(u32 i) {
        if (e.f >> i & 1) {
            Lee(vf[i]);
            return O(W_I_COMO_F);
        }
        AlDiaF(i);
        LeeDe(W_L32, DirF(i));
    }
    void F64Entero(u32 i) {
        const u32 d = Doble(i);
        if (e.g >> d & 1) {
            Lee(vg[d]);
            return O(W_L_COMO_D);
        }
        AlDiaG(d);
        LeeDe(W_L64, DirG(d));
    }

    // ---- Lo que falta por escribir ----
    void Suelta(const Estado& x) {
        for (u64 m = x.d; m; m &= m - 1) {
            const u32 i = static_cast<u32>(__builtin_ctzll(m));
            Lee(CONSOLA);
            if (x.c >> i & 1)
                L(x.val[i]);
            else if (x.l >> i & 1)
                Lee(v64[i]);
            else {
                Lee(v32[i]);
                O(W_EXT_S);
            }
            Consola(W_E64, Desp(i));
        }
        for (u32 m = x.fd; m; m &= m - 1) {
            const u32 i = static_cast<u32>(__builtin_ctz(m));
            Alto(DirF(i));
            Lee(vf[i]);
            Bajo(W_EF32, DirF(i));
        }
        for (u32 m = x.gd; m; m &= m - 1) {
            const u32 i = static_cast<u32>(__builtin_ctz(m));
            Alto(DirG(i));
            Lee(vg[i]);
            Bajo(W_EF64, DirG(i));
        }
        if (x.cmpd)
            SueltaCmp();
    }
    void SueltaCmp() {
        Alto(s.fcr31);
        LeeDe(W_L32, s.fcr31);
        I(~static_cast<u32>(CMP));
        O(W_Y);
        Lee(vCmp);
        I(23);
        O(W_SHL);
        O(W_O);
        Bajo(W_E32, s.fcr31);
    }
    // Todo, al acabar un bloque: queda en sus variables de 64 bits
    void Vuelca() {
        for (u64 m = e.d; m; m &= m - 1) {
            const u32 i = static_cast<u32>(__builtin_ctzll(m));
            Lee(CONSOLA);
            G64(i);
            Consola(W_E64, Desp(i));
        }
        e.d = 0;
        for (u32 m = e.fd; m; m &= m - 1)
            VuelcaF(static_cast<u32>(__builtin_ctz(m)));
        for (u32 m = e.gd; m; m &= m - 1)
            VuelcaG(static_cast<u32>(__builtin_ctz(m)));
        if (e.cmpd)
            SueltaCmp();
        e.cmpd = false;
    }

    // ---- Salidas ----
    u32 A(u32 bloque) const { return bloque * 2 + 1 - hechas + dentro; }
    u32 Bucle() const { return etiquetas - hechas + dentro; }
    u32 Salida() const { return Bucle() + 1; }
    enum { FUERA, SIN_CICLOS, A_MEDIAS, NO_ENTRA };

    void Ciclos(u32 n) {
        Lee(vQuedan);
        I(n * s.por_instruccion);
        O(W_SUMA);
    }
    // El intérprete sigue desde esta instrucción o, en el hueco de un salto, desde el salto
    void AMedias() {
        const u32 i = enHueco ? donde - 1 : donde;
        Suelta(enHueco ? foto : e);
        if (i) {
            Ciclos(i);
            Pon(vQuedan);
        }
        I((pc0 + i * 4) | A_MEDIAS);
        Pon(vSale);
        O(W_BR, Salida());
    }
    void AMediasSi() {
        CasiNunca();
        Si();
        AMedias();
        FinSi();
    }

    // ---- Memoria ----
    u32 Dram() const { return Dir(s.ram); }
    // La base de un grupo de accesos: dentro de la RAM, alineada y, si se escribe, sin código en esas líneas
    void Comprueba(u32 rs, Grupo& g, int k) {
        g.hecho = true;
        while (static_cast<int>(vBase.size()) <= k)
            vBase.push_back(-1);
        G32(rs);
        I(0x80000000u + static_cast<u32>(g.lo));
        O(W_SUMA);
        PonYLee(vT);
        const u32 bits = g.m == 4 ? 2 : g.m == 2 ? 1 : 0;
        if (bits) {
            I(bits);
            O(W_ROTR);
        }
        I((s.ram_bytes - static_cast<u32>(g.hi - g.lo)) >> bits);
        O(W_GT_U);
        AMediasSi();
        if (g.escribe && g.juntas) {
            Marcas(static_cast<u32>(g.slo - g.lo));
            AMediasSi();
        }
        Lee(vT);
        I(Dram());
        O(W_SUMA);
        Pon(V(vBase[k], I32));
    }
    // Si hay código en las 8 líneas desde vT + «mas»
    void Marcas(u32 mas) {
        Lee(vT);
        if (mas) {
            I(mas);
            O(W_SUMA);
        }
        I(6);
        O(W_SHR_U);
        M(W_L64, Dir(puchi_tr_marcas));
        L(0);
        O(W_NE64);
    }
    // Prepara el acceso y deja la dirección en la pila. Devuelve lo que falta por sumarle, o -1 si aquí se sale siempre.
    // «gira»: lo que hay que cambiar en los bits bajos por ir la memoria al revés dentro de cada palabra
    s32 Donde(u32 op, u32 gira, bool cruda = false) {
        const Acceso a = EsAcceso(op);
        const u32 rs = Rs(op);
        const s32 c = static_cast<s16>(op);
        if (Fijo(rs)) {
            const u32 d = static_cast<u32>(Valor(rs)) + static_cast<u32>(c);
            const u32 f = d & 0x1FFFFFFF;
            if (!Directa(d) || (f & ~7u) + 16 > s.ram_bytes || (d & (a.alinea - 1))) {
                AMedias();
                return -1;
            }
            if (a.escribe) {
                I(Alta(Dir(puchi_tr_marcas) + (f >> 6)));
                O(W_L8U);
                O(0);
                U(Baja(Dir(puchi_tr_marcas) + (f >> 6)));
                if ((f >> 6) != ((f + a.tam - 1) >> 6)) {
                    I(Dir(puchi_tr_marcas) + (f >> 6) + 1);
                    O(W_L8U);
                    O(0);
                    U(0);
                    O(W_O);
                }
                AMediasSi();
            }
            if (cruda) {
                I(Dram() + f);
                return 0;
            }
            const u32 p = Dram() + (f ^ gira);
            I(Alta(p));
            return static_cast<s32>(Baja(p));
        }
        const int k = grupoDe[donde];
        Grupo& g = grupos[k];
        if (!g.hecho)
            Comprueba(rs, g, k);
        const u32 mas = static_cast<u32>(c - g.lo);
        if (a.escribe && !g.juntas) {
            Lee(vBase[k]);
            I(static_cast<u32>(a.desde - g.lo) - Dram());
            O(W_SUMA);
            Pon(vT);
            Marcas(0);
            AMediasSi();
        }
        Lee(vBase[k]);
        if (cruda) {
            if (mas) {
                I(mas);
                O(W_SUMA);
            }
            return 0;
        }
        if (!gira || g.m == 4)
            return static_cast<s32>(mas ^ gira);
        if (mas) {
            I(mas);
            O(W_SUMA);
        }
        I(gira);
        O(W_OX);
        return 0;
    }
    void Acc(u8 op, s32 desp) {
        O(op);
        O(0);
        U(static_cast<u32>(desp));
    }

    // Las que leen o escriben solo una parte de una palabra (o de dos)
    bool Partida(u32 op) {
        const u32 k = op >> 26, rt = Rt(op);
        const bool larga = k == 0x1A || k == 0x1B || k == 0x2C || k == 0x2D;
        const bool izquierda = k == 0x22 || k == 0x2A || k == 0x1A || k == 0x2C, escribe = k >= 0x2A;
        const u32 tope = larga ? 7 : 3;
        if (Donde(op, 0, true) < 0)
            return true;
        PonYLee(vT);
        // Cuánto se desplaza
        if (!izquierda) {
            I(~0u);
            O(W_OX);
        }
        I(tope);
        O(W_Y);
        I(3);
        O(W_SHL);
        Pon(vSalto2());
        auto cuanto = [&] {
            Lee(vSalto2());
            if (larga)
                O(W_EXT_U);
        };
        auto dir = [&] {
            Lee(vT);
            I(~tope);
            O(W_Y);
        };
        auto palabra = [&] {
            dir();
            Acc(larga ? W_L64 : W_L32, 0);
            if (larga) {
                L(32);
                O(W_ROTR64);
            }
        };
        const u8 shl = larga ? W_SHL64 : W_SHL, shr = larga ? W_SHR_U64 : W_SHR_U, y = larga ? W_Y64 : W_Y, o = larga ? W_O64 : W_O, ox = larga ? W_OX64 : W_OX;
        auto unos = [&] {
            if (larga)
                L(~0ull);
            else
                I(~0u);
        };
        auto reg = [&] {
            if (larga)
                G64(rt);
            else
                G32(rt);
        };
        if (!escribe) {
            // Lo que se conserva del registro
            reg();
            unos();
            cuanto();
            O(izquierda ? shl : shr);
            unos();
            O(ox);
            O(y);
            palabra();
            cuanto();
            O(izquierda ? shl : shr);
            O(o);
            if (larga)
                Pon64(rt);
            else
                Pon32(rt);
            return false;
        }
        dir();
        palabra();
        unos();
        cuanto();
        O(izquierda ? shr : shl);
        unos();
        O(ox);
        O(y);
        reg();
        cuanto();
        O(izquierda ? shr : shl);
        O(o);
        if (larga) {
            L(32);
            O(W_ROTR64);
        }
        Acc(larga ? W_E64 : W_E32, 0);
        return false;
    }
    int vT2 = -1;
    u32 vSalto2() { return static_cast<u32>(V(vT2, I32)); }

    bool DeMemoria(u32 op) {
        const u32 k = op >> 26, rt = Rt(op);
        // Una lectura al registro cero no se hace
        if ((k < 0x28 || k == 0x37) && !rt)
            return false;
        if (EsAcceso(op).alinea == 1 && EsAcceso(op).tam > 1)
            return Partida(op);
        s32 d;
        switch (k) {
        case 0x20: case 0x24:
            if ((d = Donde(op, 3)) < 0)
                return true;
            Acc(k == 0x20 ? W_L8S : W_L8U, d);
            Pon32(rt);
            return false;
        case 0x21: case 0x25:
            if ((d = Donde(op, 2)) < 0)
                return true;
            Acc(k == 0x21 ? W_L16S : W_L16U, d);
            Pon32(rt);
            return false;
        case 0x23:
            if ((d = Donde(op, 0)) < 0)
                return true;
            Acc(W_L32, d);
            Pon32(rt);
            return false;
        case 0x27:
            if ((d = Donde(op, 0)) < 0)
                return true;
            Acc(W_L64_32U, d);
            Pon64(rt);
            return false;
        case 0x37:
            if ((d = Donde(op, 0)) < 0)
                return true;
            Acc(W_L64, d);
            L(32);
            O(W_ROTR64);
            Pon64(rt);
            return false;
        case 0x28:
            if ((d = Donde(op, 3)) < 0)
                return true;
            G32(rt);
            Acc(W_E8, d);
            return false;
        case 0x29:
            if ((d = Donde(op, 2)) < 0)
                return true;
            G32(rt);
            Acc(W_E16, d);
            return false;
        case 0x2B:
            if ((d = Donde(op, 0)) < 0)
                return true;
            G32(rt);
            Acc(W_E32, d);
            return false;
        case 0x3F:
            if ((d = Donde(op, 0)) < 0)
                return true;
            G64(rt);
            L(32);
            O(W_ROTR64);
            Acc(W_E64, d);
            return false;
        case 0x31:
            if ((d = Donde(op, 0)) < 0)
                return true;
            Acc(W_LF32, d);
            PonF(rt);
            return false;
        case 0x35:
            if ((d = Donde(op, 0)) < 0)
                return true;
            Acc(W_L64, d);
            L(32);
            O(W_ROTR64);
            O(W_D_COMO_L);
            PonG(rt);
            return false;
        case 0x39:
            if ((d = Donde(op, 0)) < 0)
                return true;
            if (e.f >> rt & 1) {
                Lee(vf[rt]);
                Acc(W_EF32, d);
            } else {
                F32Entero(rt);
                Acc(W_E32, d);
            }
            return false;
        case 0x3D:
            if ((d = Donde(op, 0)) < 0)
                return true;
            F64Entero(rt);
            L(32);
            O(W_ROTR64);
            Acc(W_E64, d);
            return false;
        }
        return false;
    }

    // ---- Una instrucción que no salta. true: el bloque se acaba aquí ----
    bool Una(u32 op, u32 pc) {
        if (!op)
            return false;
        const u32 k = op >> 26, rs = Rs(op), rt = Rt(op), rd = Rd(op), sa = Sa(op), con = Con(op), sin = op & 0xFFFF;
        if (EsAcceso(op).tam)
            return DeMemoria(op);
        auto en32 = [&](u8 w) {
            G32(rs);
            G32(rt);
            O(w);
            Pon32(rd);
        };
        auto en64 = [&](u8 w) {
            G64(rs);
            G64(rt);
            O(w);
            Pon64(rd);
        };
        switch (k) {
        case 0: {
            const u32 f = op & 63;
            if (f == 0x0F)
                return false;
            if (!rd && f < 0x18 && f != 0x11 && f != 0x13)
                return false;
            if (!rd && f >= 0x20)
                return false;
            switch (f) {
            case 0x00:
                if (Fijo(rt)) {
                    PonFijo(rd, Signo(static_cast<u32>(Valor(rt)) << sa));
                    return false;
                }
                G32(rt);
                if (sa) {
                    I(sa);
                    O(W_SHL);
                }
                Pon32(rd);
                return false;
            case 0x02:
                G32(rt);
                if (sa) {
                    I(sa);
                    O(W_SHR_U);
                }
                Pon32(rd);
                return false;
            case 0x03:
                if (Corto(rt)) {
                    G32(rt);
                    I(sa);
                    O(W_SHR_S);
                } else {
                    G64(rt);
                    L(sa);
                    O(W_SHR_S64);
                    O(W_BAJA);
                }
                Pon32(rd);
                return false;
            case 0x04: case 0x06:
                G32(rt);
                G32(rs);
                O(f == 4 ? W_SHL : W_SHR_U);
                Pon32(rd);
                return false;
            case 0x07:
                if (Corto(rt)) {
                    G32(rt);
                    G32(rs);
                    O(W_SHR_S);
                } else {
                    G64(rt);
                    G64(rs);
                    L(31);
                    O(W_Y64);
                    O(W_SHR_S64);
                    O(W_BAJA);
                }
                Pon32(rd);
                return false;
            case 0x14: case 0x16: case 0x17:
                G64(rt);
                G64(rs);
                O(f == 0x14 ? W_SHL64 : f == 0x16 ? W_SHR_U64 : W_SHR_S64);
                Pon64(rd);
                return false;
            case 0x38: case 0x3A: case 0x3B: case 0x3C: case 0x3E: case 0x3F: {
                const u32 n = sa + (f >= 0x3C ? 32 : 0), q = f & 3;
                G64(rt);
                if (n) {
                    L(n);
                    O(q == 0 ? W_SHL64 : q == 2 ? W_SHR_U64 : W_SHR_S64);
                }
                Pon64(rd);
                return false;
            }
            case 0x10: Copia(rd, HI); return false;
            case 0x12: Copia(rd, LO); return false;
            case 0x11: Mueve(HI, rs); return false;
            case 0x13: Mueve(LO, rs); return false;
            case 0x18: case 0x19: {
                auto uno = [&](u32 x) {
                    if (f == 0x18 && Corto(x))
                        return G64(x);
                    G32(x);
                    O(f == 0x18 ? W_EXT_S : W_EXT_U);
                };
                uno(rs);
                uno(rt);
                O(W_MUL64);
                PonYLee(V(vL, I64));
                O(W_BAJA);
                Pon32(LO);
                Lee(vL);
                L(32);
                O(W_SHR_S64);
                O(W_BAJA);
                Pon32(HI);
                return false;
            }
            case 0x1A: case 0x1B: Divide(op); return false;
            case 0x1C: case 0x1D: MultiplicaLargo(rs, rt, f == 0x1C); return false;
            case 0x1E: case 0x1F: DivideLargo(rs, rt, f == 0x1E); return false;
            case 0x20: case 0x21:
                if (Fijo(rs) && Fijo(rt)) {
                    PonFijo(rd, Signo(static_cast<u32>(Valor(rs) + Valor(rt))));
                    return false;
                }
                if (!rt || !rs) {
                    const u32 x = rt ? rt : rs;
                    if (Corto(x))
                        Copia(rd, x);
                    else {
                        G32(x);
                        Pon32(rd);
                    }
                    return false;
                }
                en32(W_SUMA);
                return false;
            case 0x22: case 0x23: en32(W_RESTA); return false;
            case 0x2C: case 0x2D:
                if (!rt || !rs)
                    Copia(rd, rt ? rt : rs);
                else
                    en64(W_SUMA64);
                return false;
            case 0x2E: case 0x2F: en64(W_RESTA64); return false;
            case 0x24: case 0x25: case 0x26:
                if (f != 0x24 && (!rt || !rs)) {
                    Copia(rd, rt ? rt : rs);
                    return false;
                }
                if (!rt || !rs)
                    PonFijo(rd, 0);
                else if (Corto(rs) && Corto(rt))
                    en32(f == 0x24 ? W_Y : f == 0x25 ? W_O : W_OX);
                else
                    en64(f == 0x24 ? W_Y64 : f == 0x25 ? W_O64 : W_OX64);
                return false;
            case 0x27:
                if (Corto(rs) && Corto(rt)) {
                    G32(rs);
                    G32(rt);
                    O(W_O);
                    I(~0u);
                    O(W_OX);
                    Pon32(rd);
                } else {
                    G64(rs);
                    G64(rt);
                    O(W_O64);
                    L(~0ull);
                    O(W_OX64);
                    Pon64(rd);
                }
                return false;
            case 0x2A: case 0x2B:
                if (Corto(rs) && Corto(rt)) {
                    G32(rs);
                    G32(rt);
                    O(f == 0x2A ? W_LT_S : W_LT_U);
                } else {
                    G64(rs);
                    G64(rt);
                    O(f == 0x2A ? W_LT_S64 : W_LT_U64);
                }
                Pon32(rd);
                return false;
            }
            return false;
        }
        case 0x08: case 0x09:
            if (!rt)
                return false;
            if (Fijo(rs)) {
                PonFijo(rt, Signo(static_cast<u32>(Valor(rs)) + con));
                return false;
            }
            if (!con && Corto(rs)) {
                Copia(rt, rs);
                return false;
            }
            G32(rs);
            if (con) {
                I(con);
                O(W_SUMA);
            }
            Pon32(rt);
            return false;
        case 0x18: case 0x19:
            if (!rt)
                return false;
            if (Fijo(rs)) {
                PonFijo(rt, Valor(rs) + Signo(con));
                return false;
            }
            if (!con) {
                Copia(rt, rs);
                return false;
            }
            G64(rs);
            L(Signo(con));
            O(W_SUMA64);
            Pon64(rt);
            return false;
        case 0x0A: case 0x0B:
            if (!rt)
                return false;
            if (Corto(rs)) {
                G32(rs);
                I(con);
                O(k == 0x0A ? W_LT_S : W_LT_U);
            } else {
                G64(rs);
                L(Signo(con));
                O(k == 0x0A ? W_LT_S64 : W_LT_U64);
            }
            Pon32(rt);
            return false;
        case 0x0C:
            if (!rt)
                return false;
            G32(rs);
            I(sin);
            O(W_Y);
            Pon32(rt);
            return false;
        case 0x0D: case 0x0E:
            if (!rt)
                return false;
            if (Fijo(rs)) {
                PonFijo(rt, k == 0x0D ? Valor(rs) | sin : Valor(rs) ^ sin);
                return false;
            }
            if (Corto(rs)) {
                G32(rs);
                I(sin);
                O(k == 0x0D ? W_O : W_OX);
                Pon32(rt);
            } else {
                G64(rs);
                L(sin);
                O(k == 0x0D ? W_O64 : W_OX64);
                Pon64(rt);
            }
            return false;
        case 0x0F: PonFijo(rt, Signo(op << 16)); return false;
        case 0x10:
            if (Rs(op))
                return DelSistema(op);
            if (rd == 9) {
                // La hora: con los ciclos de esta porción que aún no se han apuntado
                LeeDe(W_L32, s.cp0 + 9);
                Ciclos(donde);
                O(W_SUMA);
                LeeDe(W_L32, s.ciclos);
                O(W_RESTA);
            } else
                LeeDe(W_L32, s.cp0 + rd);
            Pon32(rt);
            return false;
        case 0x11: return DeComaFlotante(op);
        }
        return false;
    }
    void Mueve(u32 a, u32 de) {
        if (!de)
            PonFijo(a, 0);
        else
            Copia(a, de);
    }

    void Divide(u32 op) {
        const u32 rs = Rs(op), rt = Rt(op);
        const bool signo = (op & 63) == 0x1A;
        // Con 64 bits no hay desbordamiento
        auto uno = [&](u32 x) {
            G32(x);
            O(signo ? W_EXT_S : W_EXT_U);
        };
        V(v32[LO], I32);
        V(v32[HI], I32);
        G32(rs);
        Pon(vT);
        G32(rt);
        O(W_EQZ);
        CasiNunca();
        Si();
        if (signo) {
            I(1);
            I(~0u);
            Lee(vT);
            I(0);
            O(W_LT_S);
            O(W_ELIGE);
        } else
            I(~0u);
        Pon(v32[LO]);
        Lee(vT);
        Pon(v32[HI]);
        SiNo();
        const Estado antes = e;
        uno(rs);
        uno(rt);
        O(signo ? W_L_DIV_S : W_L_DIV_U);
        O(W_BAJA);
        Pon(v32[LO]);
        uno(rs);
        uno(rt);
        O(signo ? W_L_REM_S : W_L_REM_U);
        O(W_BAJA);
        Pon(v32[HI]);
        e = antes;
        FinSi();
        Puestos32();
    }
    void Puestos32() {
        const u64 b = 3ull << 32;
        e.w |= b;
        e.d |= b;
        e.l &= ~b;
        e.c &= ~b;
    }
    void Puestos64() {
        const u64 b = 3ull << 32;
        e.l |= b;
        e.d |= b;
        e.w &= ~b;
        e.c &= ~b;
    }
    void DivideLargo(u32 rs, u32 rt, bool signo) {
        V(v64[LO], I64);
        V(v64[HI], I64);
        G64(rs);
        Pon(V(vL, I64));
        G64(rt);
        PonYLee(V(vL2, I64));
        O(W_EQZ64);
        CasiNunca();
        Si();
        if (signo) {
            L(1);
            L(~0ull);
            Lee(vL);
            L(0);
            O(W_LT_S64);
            O(W_ELIGE);
        } else
            L(~0ull);
        Pon(v64[LO]);
        Lee(vL);
        Pon(v64[HI]);
        SiNo();
        if (signo) {
            // Entre -1 desborda con el menor de todos
            Lee(vL2);
            L(~0ull);
            O(W_EQ64);
            CasiNunca();
            Si();
            L(0);
            Lee(vL);
            O(W_RESTA64);
            Pon(v64[LO]);
            L(0);
            Pon(v64[HI]);
            SiNo();
        }
        Lee(vL);
        Lee(vL2);
        O(signo ? W_L_DIV_S : W_L_DIV_U);
        Pon(v64[LO]);
        Lee(vL);
        Lee(vL2);
        O(signo ? W_L_REM_S : W_L_REM_U);
        Pon(v64[HI]);
        if (signo)
            FinSi();
        FinSi();
        Puestos64();
    }
    // La parte alta de una multiplicación de 64 por 64, por partes
    void MultiplicaLargo(u32 rs, u32 rt, bool signo) {
        V(v64[LO], I64);
        V(v64[HI], I64);
        G64(rs);
        Pon(V(vL, I64));
        G64(rt);
        Pon(V(vL2, I64));
        auto parte = [&](int v, bool alta) {
            Lee(static_cast<u32>(v));
            if (alta) {
                L(32);
                O(W_SHR_U64);
            } else {
                L(0xFFFFFFFF);
                O(W_Y64);
            }
        };
        auto por = [&](bool a, bool b) {
            parte(vL, a);
            parte(vL2, b);
            O(W_MUL64);
        };
        // hi = a1*b1 + (t2 >> 32) + (medio >> 32), con t = a0*b0 >> 32, t2 = a1*b0 + t, medio = a0*b1 + (t2 & 32 bits)
        const int t2 = V(vL3, I64);
        por(true, false);
        por(false, false);
        L(32);
        O(W_SHR_U64);
        O(W_SUMA64);
        Pon(static_cast<u32>(t2));
        por(true, true);
        Lee(static_cast<u32>(t2));
        L(32);
        O(W_SHR_U64);
        O(W_SUMA64);
        por(false, true);
        Lee(static_cast<u32>(t2));
        L(0xFFFFFFFF);
        O(W_Y64);
        O(W_SUMA64);
        L(32);
        O(W_SHR_U64);
        O(W_SUMA64);
        if (signo)
            for (int v = 0; v < 2; v++) {
                Lee(static_cast<u32>(v ? vL2 : vL));
                L(63);
                O(W_SHR_S64);
                Lee(static_cast<u32>(v ? vL : vL2));
                O(W_Y64);
                O(W_RESTA64);
            }
        Pon(v64[HI]);
        Lee(vL);
        Lee(vL2);
        O(W_MUL64);
        Pon(v64[LO]);
        Puestos64();
    }
    int vL3 = -1;

    bool DeComaFlotante(u32 op) {
        const u32 f = Rs(op), k = op & 63, rt = Rt(op), fs = Rd(op), fd = Sa(op);
        switch (f) {
        case 0:
            F32Entero(fs);
            Pon32(rt);
            return false;
        case 1:
            F64Entero(fs);
            Pon64(rt);
            return false;
        case 2:
            if (fs == 0)
                LeeDe(W_L32, s.fcr0);
            else {
                if (e.cmpd)
                    SueltaCmp();
                e.cmpd = false;
                LeeDe(W_L32, s.fcr31);
            }
            Pon32(rt);
            return false;
        case 4:
            G32(rt);
            O(W_F_COMO_I);
            PonF(fs);
            return false;
        case 5:
            G64(rt);
            O(W_D_COMO_L);
            PonG(fs);
            return false;
        case 6:
            Alto(s.fcr31);
            G32(rt);
            Bajo(W_E32, s.fcr31);
            e.cmp = e.cmpd = false;
            return false;
        }
        if (f >= 20) {
            // De entero
            if (f == 20) {
                F32Entero(fs);
                O(k == 0x20 ? W_F_DE_I32S : W_D_DE_I32S);
            } else {
                F64Entero(fs);
                O(k == 0x20 ? static_cast<u8>(W_F_DE_I64S) : static_cast<u8>(W_D_DE_I64S));
            }
            if (k == 0x20)
                PonF(fd);
            else
                PonG(fd);
            return false;
        }
        const bool d = f == 17;
        auto lee = [&](u32 i) {
            if (d)
                F64(i);
            else
                F32(i);
        };
        auto pon = [&](bool doble) {
            if (doble)
                PonG(fd);
            else
                PonF(fd);
        };
        if (k < 8) {
            static const u8 cuales[2][8] = {{W_FSUMA, W_FRESTA, W_FMUL, W_FDIV, W_FRAIZ, W_FABS, 0, W_FNEG}, {W_DSUMA, W_DRESTA, W_DMUL, W_DDIV, W_DRAIZ, W_DABS, 0, W_DNEG}};
            // Las sumas y los productos, en el orden en que los deja el compilador en el intérprete: con dos datos que no son
            // un número, sale el primero
            const bool alReves = k == 0 || k == 2;
            lee(alReves ? rt : fs);
            if (k < 4)
                lee(alReves ? fs : rt);
            if (k != 6)
                O(cuales[d][k]);
            pon(d);
            return false;
        }
        if (k == 0x20 || k == 0x21) {
            lee(fs);
            O(k == 0x20 ? W_F_DE_F64 : W_D_DE_F32);
            pon(k == 0x21);
            return false;
        }
        if (k < 0x10 || k == 0x24 || k == 0x25) {
            // A entero: 8 a 11, de 64 bits; 12 a 15, de 32; redondear, truncar, hacia arriba y hacia abajo
            const bool larga = k < 0x0C || k == 0x25;
            static const u8 modos[2][4] = {{W_FCERCA, W_FTRUNCA, W_FARRIBA, W_FABAJO}, {W_DCERCA, W_DTRUNCA, W_DARRIBA, W_DABAJO}};
            if (k < 0x10) {
                lee(fs);
                if ((k & 3) != 1)
                    O(modos[d][k & 3]);
            } else {
                // Como diga el registro de control
                const u32 v = static_cast<u32>(d ? V(vD, TipoW::F64) : V(vF, TipoW::F32));
                lee(fs);
                Pon(v);
                LeeDe(W_L32, s.fcr31);
                I(3);
                O(W_Y);
                Pon(vT);
                for (u32 m = 0; m < 3; m++) {
                    Lee(vT);
                    I(m);
                    O(W_EQ);
                    O(W_SI);
                    O(d ? TipoW::F64 : TipoW::F32);
                    Lee(v);
                    O(modos[d][m]);
                    O(W_SINO);
                }
                Lee(v);
                O(modos[d][3]);
                for (u32 m = 0; m < 3; m++)
                    O(W_FIN);
            }
            O(W_VARIAS);
            U((d ? 2u : 0u) + (larga ? 4u : 0u));
            O(larga ? W_D_COMO_L : W_F_COMO_I);
            pon(larga);
            return false;
        }
        // Comparaciones
        const u32 c = k & 15;
        if (c & 8) {
            // Con algo que no es un número, avisan: el intérprete
            lee(fs);
            lee(rt);
            O(d ? W_DSUMA : W_FSUMA);
            const u32 v = static_cast<u32>(d ? V(vD, TipoW::F64) : V(vF, TipoW::F32));
            PonYLee(v);
            Lee(v);
            O(d ? W_DNE : W_FNE);
            AMediasSi();
        }
        // Menor (4), igual (2) y sin orden (1)
        auto dos = [&](u8 w) {
            lee(fs);
            lee(rt);
            O(w);
        };
        const u32 q = c >> 1 & 3;
        if ((c & 1) && !(c & 8)) {
            // Sin orden también vale: lo contrario de lo contrario
            if (q == 0) {
                lee(fs);
                lee(fs);
                O(d ? W_DNE : W_FNE);
                lee(rt);
                lee(rt);
                O(d ? W_DNE : W_FNE);
                O(W_O);
            } else if (q == 1) {
                dos(d ? W_DLT : W_FLT);
                dos(d ? W_DGT : W_FGT);
                O(W_O);
                O(W_EQZ);
            } else {
                dos(q == 2 ? (d ? W_DGE : W_FGE) : (d ? W_DGT : W_FGT));
                O(W_EQZ);
            }
        } else if (q == 0)
            I(0);
        else
            dos(q == 1 ? (d ? W_DEQ : W_FEQ) : q == 2 ? (d ? W_DLT : W_FLT) : (d ? W_DLE : W_FLE));
        Pon(vCmp);
        e.cmp = e.cmpd = true;
        return false;
    }

    // ---- Los saltos ----
    // Deja en la pila si se salta
    void Condicion(u32 op) {
        const u32 k = op >> 26, rs = Rs(op), rt = Rt(op);
        if (k == 0x11) {
            if (e.cmp)
                Lee(vCmp);
            else {
                LeeDe(W_L32, s.fcr31);
                I(CMP);
                O(W_Y);
            }
            if (!(rt & 1))
                O(W_EQZ);
            return;
        }
        const u32 q = k == 1 ? 8 + (rt & 1) : k & 3;
        if (q < 2) {
            if (Corto(rs) && Corto(rt)) {
                G32(rs);
                G32(rt);
                O(q ? W_NE : W_EQ);
            } else {
                G64(rs);
                G64(rt);
                O(q ? W_NE64 : W_EQ64);
            }
            return;
        }
        const bool corto = Corto(rs);
        if (corto)
            G32(rs);
        else
            G64(rs);
        if (corto)
            I(0);
        else
            L(0);
        if (q == 2)
            O(corto ? W_LE_S : W_LE_S64);
        else if (q == 3)
            O(corto ? W_GT_S : W_GT_S64);
        else if (q == 8)
            O(corto ? W_LT_S : W_LT_S64);
        else
            O(corto ? W_GE_S : W_GE_S64);
    }

    void Llega(u32 k) {
        Validos& x = entran[k];
        if (visto[k]) {
            x.l &= e.l;
            x.f &= e.f;
            x.g &= e.g;
        } else
            x = {e.l, e.f, e.g};
        visto[k] = true;
    }
    // Lo del coprocesador 0 que no es leer. Verdadero si no se sigue por aquí
    void LlamaAyuda(u32 op, u32 hechasYa) {
        Lee(CONSOLA);
        I(op);
        if (op >> 26 == 0x10 && Rs(op) == 4)
            G32(Rt(op));
        else
            I(0);
        Ciclos(hechasYa);
        O(W_LLAMA);
        U(0);
    }
    bool DelSistema(u32 op) {
        const u32 rt = Rt(op), rd = Rd(op);
        if (!Ayuda(op)) {
            // Escribir un registro que no hace nada más
            static const u32 mascara[] = {0x8000003F, 0, 0x3FFFFFFF, 0x3FFFFFFF, 0, 0x01FFE000};
            Alto(s.latch);
            G32(rt);
            O(W_EXT_S);
            Bajo(W_E64, s.latch);
            Alto(s.cp0 + rd);
            G32(rt);
            const u32 m = rd < 6 ? mascara[rd] : rd == 10 ? 0xFFFFE0FF : rd == 28 ? 0x0FFFFFC0 : rd == 29 ? 0 : ~0u;
            if (m != ~0u) {
                I(m);
                O(W_Y);
            }
            Bajo(W_E32, s.cp0 + rd);
            return false;
        }
        // El intérprete cuenta los ciclos con el de cambiar el estado y, en las demás, antes
        const bool estado = Rs(op) == 4 && rd == 12;
        const u32 ya = donde + estado;
        LlamaAyuda(op, ya);
        I(ya * s.por_instruccion);
        O(W_RESTA);
        Pon(vQuedan);
        if (!estado)
            return false;
        // Puede tocar una interrupción
        Ciclos(ya);
        I(0);
        O(W_GE_S);
        CasiNunca();
        Si();
        Suelta(e);
        Ciclos(ya);
        Pon(vQuedan);
        I((pc0 + ya * 4) | SIN_CICLOS);
        Pon(vSale);
        O(W_BR, Salida());
        FinSi();
        if (r.conFpu) {
            LeeDe(W_L32, s.cp0 + 12);
            I(0x24000000);
            O(W_Y);
            I(0x20000000 | (r.fr ? 0x04000000 : 0));
            O(W_NE);
            CasiNunca();
            Si();
            Suelta(e);
            Ciclos(ya);
            Pon(vQuedan);
            I(pc0 + ya * 4);
            Pon(vSale);
            O(W_BR, Salida());
            FinSi();
        }
        return false;
    }
    // La vuelta de una excepción
    void Vuelta(u32 op) {
        Vuelca();
        LlamaAyuda(op, donde);
        PonYLee(vT);
        I(0x7FFFFFFF);
        O(W_EQ);
        AMediasSi();
        Lee(vT);
        Pon(vQuedan);
        LeeDe(W_L32, s.cp0 + 14);
        Lee(vQuedan);
        I(0);
        O(W_GE_S);
        O(W_O);
        Pon(vSale);
        O(W_BR, Salida());
    }

    // Al bloque de esa dirección. «si»: con la condición ya en la pila
    void Arista(u32 pc, u32 yo) {
        auto it = indice.find(pc);
        if (it == indice.end()) {
            I(pc);
            Pon(vSale);
            O(W_BR, Salida());
        } else if (it->second > yo) {
            Llega(it->second);
            O(W_BR, A(it->second));
        } else {
            I(it->second);
            Pon(ENTRADA);
            O(W_BR, Bucle());
        }
    }
    void Trae(const Validos& x) {
        for (u64 m = x.l & ~e.l; m; m &= m - 1) {
            const u32 i = static_cast<u32>(__builtin_ctzll(m));
            G64(i);
            if (e.c >> i & 1) {
                Pon(V(v64[i], I64));
                e.l |= 1ull << i;
            } else
                O(W_TIRA);
        }
        for (u32 m = x.f & ~e.f; m; m &= m - 1) {
            F32(static_cast<u32>(__builtin_ctz(m)));
            O(W_TIRA);
        }
        for (u32 m = x.g & ~e.g; m; m &= m - 1) {
            F64(static_cast<u32>(__builtin_ctz(m)));
            O(W_TIRA);
        }
    }
    void SumaCiclos(u32 n) {
        Ciclos(n);
        Pon(vQuedan);
    }
    // Tras un salto: si toca una interrupción, se sale. El destino, si no es fijo, lo deja «adonde»
    template<class T>
    void Interrupcion(T&& adonde) {
        Lee(vQuedan);
        I(0);
        O(W_GE_S);
        CasiNunca();
        Si();
        adonde();
        I(SIN_CICLOS);
        O(W_O);
        Pon(vSale);
        O(W_BR, Salida());
        FinSi();
    }

    // Los accesos de un bloque que van con la misma base sin que cambie, con una sola comprobación
    void Agrupa(const u32* codigo, u32 n) {
        grupos.clear();
        grupoDe.assign(n, -1);
        int actual[32];
        memset(actual, -1, sizeof(actual));
        for (u32 i = 0; i < n; i++) {
            const Acceso a = EsAcceso(codigo[i]);
            if (a.tam) {
                const u32 rs = Rs(codigo[i]);
                const s32 c = static_cast<s16>(codigo[i]);
                int k = actual[rs];
                if (k >= 0) {
                    Grupo& g = grupos[k];
                    // Con qué alineación se queda la base
                    const u32 menor = std::min(g.m, a.alinea);
                    if (static_cast<u32>(c - g.lo) & (menor - 1))
                        k = -1;
                    else {
                        s32 lo = std::min(g.lo, a.desde), hi = std::max(g.hi, a.desde + static_cast<s32>(a.bytes));
                        const u32 m = std::max(g.m, a.alinea);
                        const s32 ref = g.m >= a.alinea ? g.lo : c;
                        lo -= static_cast<s32>(static_cast<u32>(lo - ref) & (m - 1));
                        if (hi - lo > static_cast<s32>(TRAMO))
                            k = -1;
                        else {
                            g.lo = lo;
                            g.hi = hi;
                            g.m = m;
                        }
                    }
                }
                if (k < 0) {
                    k = static_cast<int>(grupos.size());
                    Grupo g = {a.desde, a.desde + static_cast<s32>(a.bytes), 0, 0, a.alinea, false, true, false};
                    if (a.alinea > 1)
                        g.lo = c;
                    grupos.push_back(g);
                }
                if (a.escribe) {
                    Grupo& g = grupos[k];
                    const s32 fin = a.desde + static_cast<s32>(a.bytes);
                    g.slo = g.escribe ? std::min(g.slo, a.desde) : a.desde;
                    g.shi = g.escribe ? std::max(g.shi, fin) : fin;
                    g.escribe = true;
                    if (g.shi - g.slo > static_cast<s32>(VENTANA))
                        g.juntas = false;
                }
                actual[rs] = grupoDe[i] = k;
            }
            for (u64 m = LosUsos(codigo[i]).pone & 0xFFFFFFFF; m; m &= m - 1)
                actual[__builtin_ctzll(m)] = -1;
        }
    }

    void HazBloque(u32 yo, const u32* codigo) {
        const Bloque& b = r.bloques[yo];
        const u32 pc = b.pc, n = b.n, sigue = pc + n * 4;
        pc0 = pc;
        enHueco = false;
        // Quien entra desde fuera, o desde más abajo, trae los registros en la memoria
        O(W_FIN);
        hechas++;
        Validos x = {};
        if (visto[yo])
            x = {entran[yo].l & vivos[yo].l, entran[yo].f & vivos[yo].f, entran[yo].g & vivos[yo].g};
        e = Estado();
        Trae(x);
        O(W_FIN);
        hechas++;
        Agrupa(codigo, n);
        const u32 s0 = b.fin == SALTO ? n - 2 : b.fin == VUELVE ? n - 1 : n;
        const u32 op = b.fin == SALTO ? codigo[s0] : 0, k = op >> 26, pcS = pc + s0 * 4;
        // El salto: a dónde va y de qué clase es
        bool condicional = false, registro = false;
        u32 si = 0;
        if (b.fin == SALTO) {
            if (k == 0)
                registro = true;
            else if (k == 2 || k == 3)
                si = ((pcS + 4) & 0xF0000000) | (op & 0x03FFFFFF) << 2;
            else {
                si = pcS + 4 + (Con(op) << 2);
                const u32 q = k & 3;
                condicional = !(((k == 4 || k == 0x14) && Rs(op) == Rt(op)) || (k == 1 && (Rt(op) & 1) && !Rs(op)) || (k != 1 && k != 0x11 && q == 2 && !Rs(op)));
            }
        }
        const bool vuelve = b.fin == SALTO && !registro && si == pc;
        Validos bucle = {};
        if (vuelve) {
            bucle = usa[yo];
            Trae(bucle);
            bucle = {e.l, e.f, e.g};
            O(W_BUCLE);
            O(0x40);
            dentro++;
            e.w = e.c = 0;
            e.cmp = false;
        }
        const u32 alBucle = dentro;
        for (u32 i = 0; i < s0; i++) {
            donde = i;
            if (Una(codigo[i], pc + i * 4)) {
                if (vuelve) {
                    O(W_FIN);
                    dentro--;
                    O(W_INALCANZABLE);
                }
                return;
            }
        }
        donde = s0;
        if (b.fin == VUELVE)
            return Vuelta(codigo[s0]);
        if (b.fin != SALTO) {
            Vuelca();
            SumaCiclos(n);
            if (b.fin == DURO) {
                I(sigue | A_MEDIAS);
                Pon(vSale);
                O(W_BR, Salida());
            } else if (!Directa(pc) && n && codigo[n - 1] >> 26 == 0x10 && Rs(codigo[n - 1]) == 16) {
                // Ha podido cambiar la página en la que está
                I(sigue);
                Pon(vSale);
                O(W_BR, Salida());
            } else
                Arista(sigue, yo);
            return;
        }
        auto otra = [&] {
            // Otra vuelta: lo que se espera al principio, en sus variables
            Trae(bucle);
            O(W_BR, dentro - alBucle);
        };
        const u32 hueco = codigo[n - 1];
        if (condicional && Probable(op)) {
            Vuelca();
            const bool enlaza = k == 1 && (Rt(op) & 16);
            Condicion(op);
            Si();
            {
                const Estado antes = e;
                foto = e;
                if (enlaza)
                    PonFijo(31, Signo(pcS + 8));
                enHueco = true;
                donde = n - 1;
                const bool fin = Una(hueco, pcS + 4);
                enHueco = false;
                if (!fin) {
                    Vuelca();
                    SumaCiclos(n);
                    Interrupcion([&] { I(si); });
                    if (vuelve)
                        otra();
                    else
                        Arista(si, yo);
                }
                e = antes;
            }
            FinSi();
            if (enlaza) {
                PonFijo(31, Signo(pcS + 8));
                Vuelca();
            }
            SumaCiclos(n);
            Interrupcion([&] { I(sigue); });
            Arista(sigue, yo);
        } else {
            foto = e;
            // La condición se mira después del hueco, si no la cambia
            bool guardada = false;
            const Usos uh = LosUsos(hueco), us = LosUsos(op);
            if (condicional) {
                const bool cambia = (uh.pone & us.lee) || (k == 0x11 && hueco >> 26 == 0x11 && (Rs(hueco) == 6 || (Rs(hueco) >= 16 && (hueco & 63) >= 0x30)));
                if (cambia) {
                    Condicion(op);
                    Pon(vSalto);
                    guardada = true;
                }
            } else if (registro) {
                G32(Rs(op));
                I(~3u);
                O(W_Y);
                Pon(vSalto);
            }
            foto = e;
            if (us.pone >> 31 & 1 && k)
                PonFijo(31, Signo(pcS + 8));
            else if (k == 0 && (op & 63) == 9)
                PonFijo(Rd(op), Signo(pcS + 8));
            enHueco = true;
            donde = n - 1;
            const bool fin = Una(hueco, pcS + 4);
            enHueco = false;
            if (!fin) {
                Vuelca();
                SumaCiclos(n);
                auto cond = [&] {
                    if (guardada)
                        Lee(vSalto);
                    else
                        Condicion(op);
                };
                if (vuelve)
                    Trae(bucle);
                Interrupcion([&] {
                    if (registro)
                        return Lee(vSalto);
                    I(si);
                    if (condicional) {
                        I(sigue);
                        const Estado antes = e;
                        cond();
                        e = antes;
                        O(W_ELIGE);
                    }
                });
                if (registro)
                    PorRegistro();
                else if (!condicional) {
                    if (vuelve)
                        otra();
                    else
                        Arista(si, yo);
                } else {
                    cond();
                    auto it = indice.find(si);
                    if (vuelve)
                        O(W_BR_SI, dentro - alBucle);
                    else if (it != indice.end() && it->second > yo) {
                        Llega(it->second);
                        O(W_BR_SI, A(it->second));
                    } else {
                        Si();
                        Arista(si, yo);
                        FinSi();
                    }
                    Arista(sigue, yo);
                }
            }
        }
        if (vuelve) {
            O(W_FIN);
            dentro--;
            O(W_INALCANZABLE);
        }
    }
    // Casi siempre, la vuelta de una función: si el destino está en esta región, sin salir
    void PorRegistro() {
        Lee(vSalto);
        I(12);
        O(W_SHR_U);
        I(2);
        O(W_SHL);
        M(W_L32, Dir(puchi_tr_paginas));
        Lee(vSalto);
        I(0xFFC);
        O(W_Y);
        O(W_SUMA);
        O(W_L32);
        O(0);
        U(0);
        PonYLee(vT);
        I(10);
        O(W_SHR_U);
        I(REGION >> 10 | r.casilla);
        O(W_EQ);
        Si();
        Lee(vT);
        I(1023);
        O(W_Y);
        Pon(ENTRADA);
        O(W_BR, Bucle());
        FinSi();
        Lee(vSalto);
        Pon(vSale);
        O(W_BR, Salida());
    }

    // Qué registros se usan en cada bloque, o detrás, antes de que alguien los cambie
    std::vector<Validos> usa;
    void Vivos() {
        const u32 n = static_cast<u32>(r.bloques.size());
        usa.resize(n);
        std::vector<Validos> pone(n);
        std::vector<std::vector<u32>> van(n);
        const u32* v = r.codigo.data();
        for (u32 i = 0; i < n; i++) {
            const Bloque& b = r.bloques[i];
            for (u32 j = 0; j < b.n; j++) {
                const Usos u = LosUsos(v[j]);
                usa[i].l |= u.lee & ~pone[i].l;
                usa[i].f |= u.leeS & ~pone[i].f;
                usa[i].g |= u.leeD & ~pone[i].g;
                // Tras un salto «likely» puede no hacerse
                if (b.fin == SALTO && j == b.n - 1 && Probable(v[j - 1]))
                    continue;
                pone[i].l |= u.pone;
                pone[i].f |= u.poneS;
                pone[i].g |= u.poneD;
            }
            Siguientes(b, v, [&](u32 d) {
                auto it = indice.find(d);
                if (it != indice.end())
                    van[i].push_back(it->second);
            });
            v += b.n;
        }
        vivos = usa;
        for (bool cambia = true; cambia;) {
            cambia = false;
            for (u32 i = n; i-- > 0;)
                for (u32 k : van[i]) {
                    const Validos x = {vivos[i].l | (vivos[k].l & ~pone[i].l), vivos[i].f | (vivos[k].f & ~pone[i].f), vivos[i].g | (vivos[k].g & ~pone[i].g)};
                    if (x.l != vivos[i].l || x.f != vivos[i].f || x.g != vivos[i].g) {
                        vivos[i] = x;
                        cambia = true;
                    }
                }
        }
    }

    // Las direcciones a las que va un bloque, sin contar las de un registro. Lo que se visita lo último queda delante
    template<class T>
    static void Siguientes(const Bloque& b, const u32* c, T&& va) {
        const u32 sigue = b.pc + b.n * 4;
        if (b.fin == VUELVE)
            return;
        if (b.fin != SALTO) {
            // Tras una instrucción del intérprete, se vuelve detrás de ella
            va(b.fin == DURO ? sigue + 4 : sigue);
            return;
        }
        const u32 op = c[b.n - 2], k = op >> 26, pcS = b.pc + (b.n - 2) * 4;
        if (k == 0) {
            if ((op & 63) == 9)
                va(sigue);
        } else if (k == 2 || k == 3) {
            if (k == 3)
                va(sigue);
            va(((pcS + 4) & 0xF0000000) | (op & 0x03FFFFFF) << 2);
        } else {
            va(pcS + 4 + (Con(op) << 2));
            va(sigue);
        }
    }

    void Haz() {
        const u32 n = static_cast<u32>(r.bloques.size());
        Vivos();
        if (r.conFpu) {
            // Con la coma flotante apagada, la excepción la da el intérprete
            LeeDe(W_L32, s.cp0 + 12);
            I(0x24000000);
            O(W_Y);
            I(0x20000000 | (r.fr ? 0x04000000 : 0));
            O(W_NE);
            CasiNunca();
            O(W_SI);
            O(0x40);
            I(NO_ENTRA);
            O(W_VUELVE);
            O(W_FIN);
        }
        LeeDe(W_L32, s.ciclos);
        Pon(vQuedan);
        O(W_BLOQUE);
        O(0x40);
        O(W_BUCLE);
        O(0x40);
        for (u32 i = 0; i < n * 2; i++) {
            O(W_BLOQUE);
            O(0x40);
        }
        Lee(ENTRADA);
        O(W_BR_TABLA);
        U(n - 1);
        for (u32 i = 0; i < n; i++)
            U(i * 2);
        const u32* v = r.codigo.data();
        for (u32 i = 0; i < n; i++) {
            HazBloque(i, v);
            v += r.bloques[i].n;
        }
        O(W_FIN);
        O(W_INALCANZABLE);
        O(W_FIN);
        // La hora y los ciclos, y por dónde se sigue
        Alto(s.cp0 + 9);
        LeeDe(W_L32, s.cp0 + 9);
        Lee(vQuedan);
        O(W_SUMA);
        LeeDe(W_L32, s.ciclos);
        O(W_RESTA);
        Bajo(W_E32, s.cp0 + 9);
        Alto(s.ciclos);
        Lee(vQuedan);
        Bajo(W_E32, s.ciclos);
        Lee(vSale);
        O(W_FIN);
    }
    Codigo Variables() const {
        Codigo c;
        c.U(static_cast<u32>(tipos.size()));
        for (u8 t : tipos) {
            c.U(1);
            c.O(t);
        }
        return c;
    }
};

// El módulo con una tanda de regiones
bool Modulo(const std::vector<std::unique_ptr<Traduccion>>& f) {
    const u32 n = static_cast<u32>(f.size());
    Codigo m, c;
    m.b = {0, 'a', 's', 'm', 1, 0, 0, 0};
    c.b = {2, 0x60, 2, I32, I32, 1, I32, 0x60, 4, I32, I32, I32, I32, 1, I32};
    m.Seccion(1, c);
    c.b.clear();
    c.U(2);
    c.Nombre("e");
    c.Nombre("m");
    c.O(2);
    c.O(0);
    c.U(1);
    c.Nombre("e");
    c.Nombre("a");
    c.O(0);
    c.U(1);
    m.Seccion(2, c);
    c.b.clear();
    c.U(n);
    for (u32 i = 0; i < n; i++)
        c.U(0);
    m.Seccion(3, c);
    c.b.clear();
    c.U(n);
    std::vector<u32> casillas;
    for (u32 i = 0; i < n; i++) {
        char nom[12];
        snprintf(nom, sizeof(nom), "f%u", static_cast<unsigned>(i));
        c.Nombre(nom);
        c.O(0);
        c.U(i + 1);
        casillas.push_back(f[i]->r.casilla);
    }
    m.Seccion(7, c);
    std::vector<Codigo> variables;
    std::vector<std::pair<const Codigo*, u32>> pistas;
    for (auto& t : f)
        variables.push_back(t->Variables());
    for (u32 i = 0; i < n; i++)
        pistas.emplace_back(f[i].get(), static_cast<u32>(variables[i].b.size()));
    Pistas(m, pistas, 0);
    c.b.clear();
    c.U(n);
    for (u32 i = 0; i < n; i++) {
        Codigo fn = variables[i];
        fn.Mete(*f[i]);
        c.Trozo(fn);
        f[i]->r.kb = static_cast<u32>(fn.b.size() + 1023) / 1024;
        s_kb += f[i]->r.kb;
    }
    m.Seccion(10, c);
#ifdef PUCHI_N64_DIAG
    // Banco de pruebas: el nombre de cada región, para los perfiles
    c.b.clear();
    c.Nombre("name");
    Codigo nombres;
    nombres.U(n);
    for (u32 i = 0; i < n; i++) {
        char nom[20];
        snprintf(nom, sizeof(nom), "n64_%08x", static_cast<unsigned>(f[i]->r.bloques[0].pc));
        nombres.U(i + 1);
        nombres.Nombre(nom);
    }
    c.Seccion(1, nombres);
    m.Seccion(0, c);
#endif
    g_medidas.modulos++;
    g_medidas.kb += static_cast<u32>(m.b.size() / 1024);
    return puchi_n64_modulo(m.b.data(), static_cast<int>(m.b.size()), casillas.data(), static_cast<int>(n)) != 0;
}

// Si dos direcciones de páginas distintas se pueden traducir juntas: en la memoria virtual, si no cambian de sitio
bool Juntas(u32 a, u32 b) { return a >> 12 == b >> 12 || Directa(a) || (Quieta(a) && Quieta(b)); }
bool Seguidas(u32 a, u32 b) { return a >> 12 == b >> 12 || Directa(a) || (Juntas(a, b) && Fisica(b) == Fisica(a) + (b - a)); }
// Una función de pocas instrucciones que no llama a nadie
bool Hoja(u32 pc) {
    const u32 f = Fisica(pc);
    if (f == ~0u || (pc & 0xFFF) + HOJA * 4 + 4 > 0x1000)
        return false;
    for (u32 i = 0; i < HOJA; i++) {
        const u32 op = Palabra(f + i * 4), k = op >> 26;
        if (op == 0x03E00008)
            return true;
        if (k == 2 || k == 3 || (!k && Salta(op)) || (Salta(op) && k == 1 && (Rt(op) & 16)))
            return false;
    }
    return false;
}

// Un bloque: hasta un salto con su hueco o hasta algo que hace el intérprete
Bloque Corta(u32 pc) {
    Bloque b = {pc, 0, SIGUE, Fisica(pc)};
    if (b.fisica == ~0u)
        return b;
    for (u32 i = 0;; i++) {
        const u32 d = pc + i * 4, f = b.fisica + i * 4;
        b.n = i;
        if (i >= MAX_SEGUIDAS || f + 8 > s.ram_bytes || !Seguidas(pc, d))
            return b;
        const u32 op = Palabra(f);
        if (!Salta(op)) {
            if (op == ERET || Ayuda(op)) {
                b.n = i + 1;
                b.fin = op == ERET ? VUELVE : SIGUE;
                return b;
            }
            if (Sabe(op))
                continue;
            b.fin = DURO;
            return b;
        }
        b.fin = DURO;
        const u32 k = op >> 26, hueco = Palabra(f + 4);
        if (!Seguidas(pc, d + 4) || Salta(hueco) || Ayuda(hueco) || !Sabe(hueco))
            return b;
        // Un salto a sí mismo sin nada que hacer: el intérprete adelanta el reloj
        if (!hueco) {
            if ((k == 2 || k == 3) && (((d + 4) & 0xF0000000) | (op & 0x03FFFFFF) << 2) == d)
                return b;
            if (k > 3 || k == 1)
                if ((op & 0xFFFF) == 0xFFFF)
                    return b;
        }
        // Los que enlazan con el registro del que sale la dirección
        if (k == 1 && (Rt(op) & 16) && Rs(op) == 31)
            return b;
        b.n = i + 2;
        b.fin = SALTO;
        return b;
    }
}

// Los bloques a los que se llega desde el primero sin salir de lo que ya se ha ejecutado alguna vez y no está en otra
// región, en un orden en el que casi todos los saltos van hacia delante
std::unique_ptr<Region> Forma(u32 pc) {
    auto r = std::make_unique<Region>();
    std::unordered_map<u32, Bloque> hay;
    // Con el bit más bajo, detrás de uno cortado: aunque el intérprete no lo haya visto como principio. Con el siguiente, una
    // función a la que se llama
    std::vector<u32> cola = {pc};
    std::vector<u32> codigo;
    auto trae = [&](const Bloque& b) {
        codigo.resize(b.n);
        for (u32 i = 0; i < b.n; i++)
            codigo[i] = Palabra(b.fisica + i * 4);
    };
    u32 instrucciones = 0, repetidas = 0;
    // Con la coma flotante apagada no se entra en una región que la use: aquí se llega así, y se hace sin esos bloques
    auto veces = s_sinFpu.find(pc);
    const bool sinFpu = veces != s_sinFpu.end() && veces->second >= SIN_FPU;
    for (size_t i = 0; i < cola.size() && hay.size() < MAX_BLOQUES && instrucciones < MAX_INSTRUCCIONES; i++) {
        const u32 d = cola[i] & ~3u, detras = cola[i] & 1, funcion = cola[i] & 2;
        if ((d & 3) || hay.count(d) || (!Directa(d) && d >> 30 == 2) || (d != pc && !detras && !(Que(d) & (VISTO | REGION))) || (Que(d) & NUNCA && !(Que(d) & REGION)))
            continue;
        if (!Juntas(pc, d))
            continue;
        if (Directa(pc) && !Directa(d))
            continue;
        const Bloque b = Corta(d);
        if (!b.n)
            continue;
        trae(b);
        if (sinFpu && d != pc && std::any_of(codigo.begin(), codigo.end(), ConFpu))
            continue;
        // Lo que ya está en otra región se repite si es poco: ir y volver cuesta más
        if (Que(d) & REGION) {
            if (repetidas + b.n > MAX_REPETIDAS || !(funcion ? Hoja(d) : b.n <= TROZO))
                continue;
            repetidas += b.n;
        }
        hay.emplace(d, b);
        instrucciones += b.n;
        Traduccion::Siguientes(b, codigo.data(), [&](u32 x) {
            if (x & 3)
                return;
            const bool llama = b.fin == SALTO && codigo[b.n - 2] >> 26 == 3 && x != b.pc + b.n * 4;
            cola.push_back(x | (b.fin == SIGUE) | llama << 1);
        });
    }
    if (!hay.count(pc))
        return nullptr;
    // Un bloque que tiene dentro el principio de otro acaba ahí, salvo que sea su hueco
    std::vector<u32> principios;
    for (auto& x : hay)
        principios.push_back(x.first);
    std::sort(principios.begin(), principios.end());
    for (auto& [d, b] : hay) {
        auto it = std::upper_bound(principios.begin(), principios.end(), d);
        if (it != principios.end() && *it < d + (b.fin == SALTO ? b.n - 1 : b.n) * 4) {
            b.n = (*it - d) / 4;
            b.fin = SIGUE;
        }
    }
    // El orden
    struct Paso {
        u32 pc, cual;
        std::vector<u32> van;
    };
    std::vector<Paso> pila;
    std::unordered_map<u32, bool> puesto;
    std::vector<u32> orden;
    auto entra = [&](u32 d) {
        if (!hay.count(d) || puesto[d])
            return;
        puesto[d] = true;
        Paso x = {d, 0, {}};
        const Bloque& b = hay[d];
        trae(b);
        Traduccion::Siguientes(b, codigo.data(), [&](u32 y) { x.van.push_back(y); });
        pila.push_back(std::move(x));
    };
    auto recorre = [&](u32 d) {
        entra(d);
        while (!pila.empty()) {
            Paso& x = pila.back();
            if (x.cual < x.van.size()) {
                const u32 y = x.van[x.cual++];
                entra(y);
                continue;
            }
            orden.push_back(x.pc);
            pila.pop_back();
        }
    };
    // Los que no salen del primero (tras algo del intérprete), detrás
    for (size_t i = principios.size(); i-- > 0;)
        if (principios[i] != pc && principios[i] > pc)
            recorre(principios[i]);
    for (size_t i = principios.size(); i-- > 0;)
        if (principios[i] < pc)
            recorre(principios[i]);
    recorre(pc);
    r->conFpu = r->varias = false;
    r->fr = s_fr;
    for (size_t i = orden.size(); i-- > 0;) {
        const Bloque& b = hay[orden[i]];
        r->bloques.push_back(b);
        trae(b);
        for (u32 op : codigo)
            r->conFpu |= ConFpu(op);
        r->varias |= !Directa(pc) && (b.pc >> 12 != pc >> 12 || (b.pc + b.n * 4 - 4) >> 12 != pc >> 12);
        r->codigo.insert(r->codigo.end(), codigo.begin(), codigo.end());
    }
    r->puesta = false;
    r->kb = 0;
    return r;
}

} // namespace

extern "C" {

// «corriente»: toda la RAM se lee y se escribe sin avisar a nadie
void puchi_tr_olvida(int corriente) {
    for (auto& r : s_regiones)
        Quita(r.get());
    for (auto& [v, a] : s_virtuales) {
        if (puchi_tr_paginas[v] == a.t)
            puchi_tr_paginas[v] = s_nada;
        delete[] a.t;
    }
    s_virtuales.clear();
    for (u32 v = 0x80000; v < 0x80000 + 0x800; v++) {
        if (puchi_tr_paginas[v] && puchi_tr_paginas[v] != s_nada && puchi_tr_paginas[v] != s_nunca)
            delete[] puchi_tr_paginas[v];
        puchi_tr_paginas[v] = v - 0x80000 < s.ram_bytes >> 12 ? s_nada : s_nunca;
    }
    s_calientes.clear();
    puchi_tr_pendientes = 0;
    memset(puchi_tr_marcas, 0, sizeof(puchi_tr_marcas));
    memset(s_descifradaVirtual, 0, sizeof(s_descifradaVirtual));
    s_cambia.reset();
    s_sinFpu.clear();
    for (auto& v : puchi_tr_version)
        v++;
    // La RAM, de un tamaño que quepa en una comprobación
    puchi_tr_activo = g_quiere && corriente && s.ram && (s.ram_bytes == 0x400000 || s.ram_bytes == 0x800000);
}

void puchi_tr_empieza(const struct puchi_tr_sitios* sitios) {
    if (!puchi_tr_paginas[0]) {
        for (u32 i = 0; i < 1024; i++)
            s_nunca[i] = NUNCA;
        for (u32 v = 0; v < 0x100000; v++)
            puchi_tr_paginas[v] = v >= 0x80000 && v < 0xC0000 ? s_nunca : s_nada;
    }
    s = *sitios;
    puchi_tr_olvida(0);
    while (!s_regiones.empty())
        Tira(s_regiones.back().get());
    s_kb = s_fallos = s_espera = 0;
    g_medidas = {};
    puchi_tr_olvida(s.corriente);
}

// Una dirección que no se había visto, o cuyo código puede haber cambiado
void puchi_tr_mira(uint32_t dir) {
    if (dir & 3)
        return;
    const u32 f = Fisica(dir);
    if (f == ~0u || (!Directa(dir) && dir >> 30 == 2))
        return;
    auto [a, z] = s_dormidas.equal_range(dir);
    std::vector<Region*> candidatas;
    for (; a != z; ++a)
        candidatas.push_back(a->second);
    for (Region* r : candidatas) {
        bool igual = r->fr == s_fr || !r->conFpu;
        const u32* v = r->codigo.data();
        std::vector<u32> fisicas;
        for (auto& b : r->bloques) {
            const u32 p = Fisica(b.pc);
            if (r->varias && !(Quieta(b.pc) && Quieta(b.pc + b.n * 4 - 4)))
                igual = false;
            if (!igual || p == ~0u || p + b.n * 4 > s.ram_bytes || Fisica(b.pc + b.n * 4 - 4) != p + b.n * 4 - 4 || memcmp(v, s.ram + p, b.n * 4)) {
                igual = false;
                break;
            }
            fisicas.push_back(p);
            v += b.n;
        }
        if (!igual)
            continue;
        for (size_t i = 0; i < fisicas.size(); i++)
            r->bloques[i].fisica = fisicas[i];
        Pon(r);
        g_medidas.reusadas++;
        if (Que(dir) & REGION)
            return;
        break;
    }
    Apunta(dir, Corta(dir).n ? VISTO : NUNCA);
}

void puchi_tr_caliente(uint32_t dir) {
    if (s_fallos >= FALLOS_MAX)
        return;
    s_calientes.push_back(dir);
    puchi_tr_pendientes++;
}

// No se ha podido entrar en la región de esta dirección
void puchi_tr_no_entra(uint32_t dir) {
    if (++s_sinFpu[dir] != SIN_FPU)
        return;
    const u32 casilla = Que(dir) >> 10 & 0x1FFFFF;
    for (auto& r : s_regiones)
        if (r->casilla == casilla && r->puesta) {
            Region* const x = r.get();
            Quita(x);
            Tira(x);
            return;
        }
}

void puchi_tr_traduce(void) {
    // Se juntan unas cuantas en cada módulo; si el juego hace tan poco que tardarían, a los 300 ms (el reloj, de vez en cuando)
    if (++s_espera < g_paciencia && s_calientes.size() < MAX_TANDA) {
        if (s_espera & 31)
            return;
        const double ahora = emscripten_get_now();
        if (s_espera == 32)
            s_desde = ahora;
        if (ahora - s_desde < 300)
            return;
    }
    const double t0 = emscripten_get_now();
    s_espera = 0;
    s_fr = s.cp0[12] >> 26 & 1;
    // Sin sitio: fuera las que se quitaron y no han vuelto a hacer falta
    if (s_kb >= g_topeKb)
        for (size_t i = s_regiones.size(); i-- > 0;)
            if (!s_regiones[i]->puesta)
                Tira(s_regiones[i].get());
    std::vector<std::unique_ptr<Region>> nuevas;
    std::vector<std::unique_ptr<Traduccion>> f;
    size_t vistos = 0;
    for (; vistos < s_calientes.size() && f.size() < MAX_TANDA && s_kb < g_topeKb; vistos++) {
        const u32 pc = s_calientes[vistos];
        // Ya dentro de otra, o su código ha cambiado mientras esperaba
        if (!(Que(pc) & VISTO) || (Que(pc) & REGION))
            continue;
        if (g_medidas.regiones + f.size() >= g_tope)
            continue;
        auto r = Forma(pc);
        if (!r)
            continue;
        if (g_medidas.regiones + f.size() + 1 == g_tope)
            for (auto& b : r->bloques)
                emscripten_log(EM_LOG_CONSOLE, "la última: %08x, %u instrucciones, fin %d", static_cast<unsigned>(b.pc), static_cast<unsigned>(b.n), b.fin);
        r->casilla = Casilla();
        auto t = std::make_unique<Traduccion>(*r);
        t->Haz();
        g_medidas.instrucciones += static_cast<u32>(r->codigo.size());
        // Desde ya, para que las siguientes no la repitan
        Pon(r.get());
        nuevas.push_back(std::move(r));
        f.push_back(std::move(t));
    }
    if (s_kb >= g_topeKb)
        vistos = s_calientes.size();
    s_calientes.erase(s_calientes.begin(), s_calientes.begin() + static_cast<std::ptrdiff_t>(vistos));
    puchi_tr_pendientes = static_cast<u32>(s_calientes.size());
    if (f.empty())
        return;
    const bool bien = Modulo(f);
    s_fallos = bien ? 0 : s_fallos + 1;
    g_medidas.fallos += !bien;
    g_medidas.regiones += static_cast<u32>(f.size());
    for (auto& r : nuevas) {
        if (!bien)
            Quita(r.get());
        s_regiones.push_back(std::move(r));
        if (!bien)
            Tira(s_regiones.back().get());
    }
    g_medidas.ms += emscripten_get_now() - t0;
}

// Se escribe en la RAM, en líneas con código
void puchi_tr_cambia(uint32_t fisica, uint32_t bytes) {
    if (fisica >= s.ram_bytes || !bytes)
        return;
    const u32 fin = std::min(fisica + bytes, s.ram_bytes);
    bool alguna = false;
    for (u32 l = fisica >> 6; l <= (fin - 1) >> 6; l++)
        alguna |= puchi_tr_marcas[l] != 0;
    if (!alguna)
        return;
    for (u32 p = fisica >> 12; p <= (fin - 1) >> 12; p++) {
        puchi_tr_version[p]++;
        auto lista = s_deFisica[p];
        for (Region* r : lista)
            for (auto& b : r->bloques)
                if (b.fisica < fin && b.fisica + b.n * 4 > fisica) {
                    Quita(r);
                    break;
                }
        // Lo que no se podía empezar puede que ahora sí
        u32* t = puchi_tr_paginas[0x80000 + p];
        if (t != s_nada && t != s_nunca) {
            const u32 ini = std::max(fisica, p << 12), hasta = std::min(fin, (p + 1) << 12);
            for (u32 d = ini & ~3u; d < hasta; d += 4)
                if (!(t[d >> 2 & 1023] & REGION))
                    t[d >> 2 & 1023] = 0;
        }
    }
}

void puchi_tr_descifrado(uint32_t fisica, uint32_t bytes) {
    if (fisica + bytes > s.ram_bytes || !bytes)
        return;
    for (u32 l = fisica >> 6; l <= (fisica + bytes - 1) >> 6; l++)
        puchi_tr_marcas[l] |= 1;
}
void puchi_tr_sin_descifrar(uint32_t fisica) {
    if (fisica >= s.ram_bytes || s_descifradaVirtual[fisica >> 12])
        return;
    for (u32 l = (fisica & ~0xFFFu) >> 6, i = 0; i < 64; i++)
        puchi_tr_marcas[l + i] &= ~1;
}
void puchi_tr_descifrada_virtual(uint32_t fisica) {
    if (fisica < s.ram_bytes)
        s_descifradaVirtual[fisica >> 12] = true;
}

void puchi_tr_quita_pagina(uint32_t v) {
    if (v >= 0x80000 && v < 0xC0000)
        return;
    if (!s_cambia[v]) {
        // Desde ahora, sus regiones no salen de ella
        s_cambia[v] = true;
        std::vector<Region*> fuera;
        for (auto& r : s_regiones)
            if (r->varias && std::any_of(r->bloques.begin(), r->bloques.end(), [v](auto& b) { return b.pc >> 12 <= v && v <= (b.pc + b.n * 4 - 4) >> 12; }))
                fuera.push_back(r.get());
        for (Region* r : fuera) {
            Quita(r);
            Tira(r);
        }
    }
    puchi_tr_paginas[v] = s_nada;
}
void puchi_tr_pon_pagina(uint32_t v) {
    if (v >= 0x80000 && v < 0xC0000)
        return;
    auto it = s_virtuales.find(v);
    if (it == s_virtuales.end())
        return;
    const u32 f = Fisica(v << 12);
    if (f == ~0u) {
        puchi_tr_paginas[v] = s_nada;
        return;
    }
    if (f >> 12 != it->second.fisica) {
        // La misma página en otro sitio de la RAM: cada región se vuelve a comparar
        for (u32 i = 0; i < 1024; i++) {
            const u32 q = it->second.t[i];
            if (!(q & REGION))
                continue;
            for (auto& r : s_regiones)
                if (r->casilla == (q >> 10 & 0x1FFFFF)) {
                    Quita(r.get());
                    break;
                }
        }
        memset(it->second.t, 0, 4096);
        it->second.fisica = f >> 12;
    }
    puchi_tr_paginas[v] = it->second.t;
}

void puchi_tr_entradas(uint32_t cuantas, uint32_t a_medias) {
    g_medidas.entradas += cuantas;
    g_medidas.aMedias += a_medias;
}

EMSCRIPTEN_KEEPALIVE double puchi_tr_medida(int que) {
    switch (que) {
    case 0: return g_medidas.ms;
    case 1: return g_medidas.modulos;
    case 2: return g_medidas.regiones;
    case 3: return g_medidas.reusadas;
    case 4: return g_medidas.kb;
    case 5: return g_medidas.instrucciones;
    case 6: return g_medidas.vivas;
    case 7: return g_medidas.quitadas;
    case 8: return g_medidas.entradas;
    case 9: return g_medidas.aMedias;
    case 10: return s_kb;
    case 11: return g_medidas.fallos;
    }
    return 0;
}

EMSCRIPTEN_KEEPALIVE void puchi_tr_ajuste(int que, int valor) {
    if (que == 0) {
        // También con el juego en marcha: se vuelve a empezar desde lo que hay en la memoria
        g_quiere = valor;
        puchi_tr_de_nuevo();
    }
    if (que == 1) puchi_tr_calor = static_cast<u32>(valor);
    if (que == 2) g_paciencia = static_cast<u32>(valor);
    if (que == 3) g_topeKb = static_cast<u32>(valor);
    if (que == 4) g_tope = static_cast<u32>(valor);
}

}

#ifdef PUCHI_N64_PORQUE
#include <map>
#include <string>
static std::map<std::string, u32> s_porque;
static std::map<u32, u32> s_sitios[8];
static std::map<u32, u32> s_adonde;
extern "C" void puchi_tr_diag_paso(uint32_t desde, uint32_t r) { if (!(r & 3)) s_adonde[r]++; }
extern "C" void puchi_tr_diag(uint32_t dir, uint32_t que) {
    std::string t;
    u32 clase = 0;
    if (que == 3) t = "no entra (coma flotante)";
    else if (que == 1) t = "interrupción";
    else {
        const u32 f = Fisica(dir), op = f == ~0u ? 0 : Palabra(f);
        Acceso a = EsAcceso(op);
        if (!a.tam && Salta(op)) { const u32 h = Palabra(f + 4); if (EsAcceso(h).tam) { a = EsAcceso(h); t = "hueco: "; s_sitios[7][dir]++; const u32 d = static_cast<u32>(s.regs[Rs(h)]) + Con(h); t += d >> 30 != 2 ? "virtual" : d >> 29 == 5 ? "sin caché o registros" : Fisica(d) == ~0u ? "fuera" : "código"; s_porque[t]++; return; } }
        if (a.tam) {
            const u32 d = static_cast<u32>(s.regs[Rs(op)]) + Con(op);
            t = a.escribe ? "escribe: " : "lee: ";
            if (d >> 30 != 2) { t += (s.lut_r[d >> 12] ? "virtual" : "virtual sin página"); clase = 1; char x[20]; snprintf(x, 20, " %x", d >> 24); t += x; }
            else if (d >> 29 == 5) { t += (d & 0x1FFFFFFF) < s.ram_bytes ? "sin caché" : "registros"; clase = 2; }
            else if (Fisica(d) == ~0u) t += "fuera";
            else { t += puchi_tr_marcas[(d & 0x1FFFFFFF) >> 6] & 2 ? "código traducido" : puchi_tr_marcas[(d & 0x1FFFFFFF) >> 6] ? "código descifrado" : "la base, no"; clase = 3; }
        } else { char x[40]; snprintf(x, 40, "instrucción %02x.%02x.%02x", op >> 26, op >> 26 == 0x10 || op >> 26 == 0x11 ? Rs(op) : op & 63, op >> 26 == 0x10 ? (Rs(op) & 16 ? op & 63 : Rd(op)) : 0); t = x; if (Salta(op)) { char y[40]; snprintf(y, 40, " con hueco %08x", Palabra(f + 4)); t += Palabra(f + 4) ? y : " y hueco vacío"; } }
        s_sitios[clase][dir]++;
    }
    s_porque[t]++;
}
extern "C" EMSCRIPTEN_KEEPALIVE void puchi_tr_diag_di() {
    std::vector<std::pair<u32, std::string>> v;
    for (auto& [k, n] : s_porque) v.push_back({n, k});
    std::sort(v.rbegin(), v.rend());
    std::vector<std::pair<u32, u32>> w;
    double total = 0;
    for (auto& [k, n] : s_adonde) { w.push_back({n, k}); total += n; }
    std::sort(w.rbegin(), w.rend());
    double van = 0;
    for (size_t i = 0; i < w.size() && i < 30; i++) {
        van += w[i].first;
        const u32 pc = w[i].second;
        // Clase: qué hay justo antes (una llamada con su hueco: es una vuelta) y cómo es de largo hasta jr ra
        const u32 f = Fisica(pc);
        const bool vuelta = f != ~0u && f >= 8 && (Palabra(f - 8) >> 26 == 3 || ((Palabra(f - 8) & 0xFC00003F) == 9));
        u32 n = 0;
        while (f != ~0u && n < 400 && Palabra(f + n * 4) != 0x03E00008) n++;
        EM_ASM({ console.log('a', ($0 >>> 0).toString(16), $1, $2 ? 'vuelta' : '', 'hasta jr', $3, 'en', $4, $5.toFixed(3)); }, pc, w[i].first, vuelta, n, Que(pc) >> 10 & 0x1FFFFF, van / total);
    }
    EM_ASM({ console.log('destinos', $0, 'pasos', $1); }, w.size(), total);
    for (size_t i = 0; i < v.size() && i < 14; i++) EM_ASM({ console.log($0, UTF8ToString($1)); }, v[i].first, v[i].second.c_str());
}
#endif
