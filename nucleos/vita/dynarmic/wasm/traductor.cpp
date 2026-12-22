/* PuchiEmulator: dynarmic en WebAssembly.
 * SPDX-License-Identifier: GPL-2.0-or-later
 *
 * Traductor a WebAssembly. Junta los bloques que se ejecutan seguidos (bucles,
 * condiciones y funciones pequeñas en línea) en una región, que es una función
 * de WebAssembly: los registros del juego van en variables locales y solo se
 * leen y escriben en el Estado al entrar y al salir. De una región se sale
 * siempre volviendo al bucle de Ejecuta con el siguiente PC; nunca se llama a
 * otra (Safari se cierra en el iPhone con llamadas de cola entre módulos).
 */

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <map>
#include <memory>
#include <vector>

#ifdef __EMSCRIPTEN__
#    include <emscripten.h>
#endif

#include <boost/variant/get.hpp>
#include <mcl/assert.hpp>

#include "dynarmic/backend/wasm/ayudas.h"
#include "dynarmic/backend/wasm/emisor.h"
#include "dynarmic/backend/wasm/espacio.h"
#include "dynarmic/backend/wasm/medidas.h"
#include "dynarmic/common/fp/rounding_mode.h"
#include "dynarmic/frontend/A32/a32_types.h"

#ifdef __EMSCRIPTEN__
// clang-format off
EM_JS_DEPS(puchi_traductor_arm, "$wasmTable");
EM_JS(void, puchiArmQuita, (int casilla), {
    wasmTable.set(casilla, null);
});
EM_JS(int, puchiArmTabla, (), { return wasmTable.length; });
EM_JS(int, puchiArmPon, (const unsigned char* p, int n, int tabla), {
    try {
        if (wasmTable.length < tabla) wasmTable.grow(tabla - wasmTable.length + 1024);
        new WebAssembly.Instance(new WebAssembly.Module(HEAPU8.slice(p, p + n)), { e: { m: wasmMemory, t: wasmTable } });
        return 1;
    } catch (x) {
        err('[traductor ARM] ' + x);
        if (Module.puchiArmMalo) Module.puchiArmMalo(HEAPU8.slice(p, p + n));
        return 0;
    }
});
EM_JS(void, puchiArmGuarda, (const unsigned char* p, int n, unsigned pc), {
    if (Module.puchiArmMira) Module.puchiArmMira(HEAPU8.slice(p, p + n), pc >>> 0);
});
// clang-format on
#else
static void puchiArmQuita(int) {}
static int puchiArmTabla() { return 1; }
static int puchiArmPon(const unsigned char*, int, int) { return 0; }
static void puchiArmGuarda(const unsigned char*, int, unsigned) {}
static double emscripten_get_now() { return 0; }
#endif

namespace Dynarmic::Backend::Wasm {

using IR::Opcode;

namespace {

// ---- Lo que llama el código traducido ------------------------------------

u32 LeeMarcas(Marcas* m) {
    return m->Lee();
}

/// Marcas de tipo solo conocido al ejecutar: los operandos llegan en `mezcla`.
u32 LeeMezcla(Estado* e, u32 tipo, u32 fp) {
    Marcas t = e->mezcla;
    if ((tipo & MARCAS_BASE) == MARCAS_INTACTAS) {
        t.a = (fp ? e->fpscr : e->cpsr).Lee();
        t.tipo = tipo & ~MARCAS_BASE;
    } else {
        t.tipo = tipo;
    }
    return t.Calcula();
}

void GuardaMezcla(Estado* e, u32 tipo, u32 fp) {
    Marcas& m = fp ? e->fpscr : e->cpsr;
    if ((tipo & MARCAS_BASE) == MARCAS_INTACTAS) {
        if (tipo & MARCAS_CON_NZ)
            m.r = e->mezcla.r;
        if (tipo & MARCAS_CON_C)
            m.c = e->mezcla.c;
        m.tipo |= tipo & (MARCAS_CON_NZ | MARCAS_CON_C);
        return;
    }
    m = e->mezcla;
    m.tipo = tipo;
}

template<class Fn>
u32 Puntero(Fn* f) {
    return static_cast<u32>(reinterpret_cast<std::uintptr_t>(f));
}

/// Tipos de función del módulo.
enum TipoFn : u8 {
    T_REGION,     // (estado, entrada) -> siguiente
    T_AYUDA,      // (fpscr, d, a, b, c, e)
    T_LEE,        // (marcas) -> nzcv
    T_MEZCLA_L,   // (estado, tipo, fp) -> nzcv
    T_MEZCLA_G,   // (estado, tipo, fp)
    T_TIPOS,
};

// ---- Casillas de la tabla de funciones -----------------------------------

std::vector<u32> casillas_libres;

u32 NuevaCasilla() {
    if (casillas_libres.empty()) {
        static u32 siguiente = 0;
        // Otro traductor del mismo programa podría haber crecido la tabla.
        siguiente = std::max(siguiente, static_cast<u32>(puchiArmTabla()));
        for (u32 i = 0; i < 256; i++)
            casillas_libres.push_back(siguiente + 255 - i);
        siguiente += 256;
    }
    const u32 c = casillas_libres.back();
    casillas_libres.pop_back();
    return c;
}

// ---- Marcas ---------------------------------------------------------------

/// Los tipos posibles en un punto, un bit por tipo: base * 4 + añadidos.
using Tipos = u32;

constexpr u32 IndiceTipo(u32 tipo) {
    return (tipo & MARCAS_BASE) * 4 + (tipo >> 4);
}
constexpr Tipos UnTipo(u32 tipo) {
    return 1u << IndiceTipo(tipo);
}
constexpr bool Unico(Tipos t) {
    return std::has_single_bit(t);
}
inline u32 TipoDe(Tipos t) {
    const u32 i = static_cast<u32>(std::countr_zero(t));
    return (i / 4) | ((i & 3) << 4);
}
inline Tipos Anade(Tipos t, u32 mas) {
    Tipos r = 0;
    for (u32 i = 0; i < 24; i++)
        if ((t >> i) & 1)
            r |= 1u << (i | (mas >> 4));
    return r;
}

enum Suceso : u8 {
    SUC_BASE = 0,       // + tipo
    SUC_NZ = 16,
    SUC_NZC = 17,
    SUC_DE_FPSCR = 18,
    SUC_FBASE = 32,     // + tipo
};

// ---- Regiones --------------------------------------------------------------

struct Arista {
    int n = -1;  ///< Nodo; -1, fuera de la región.
    u32 pc = 0;
    u32 upper = 0;
};

struct Nodo {
    Bloque* b = nullptr;
    int ctx = 0;
    bool entrada = false;
    bool cabeza = false;  ///< Principio de un bucle: aquí se mira el presupuesto.
    std::unique_ptr<IR::Block> ir;
    Arista si, no, falla;
    bool con_adivina = false;
    u32 valor_adivina = 0;
    Arista adivina;
    std::vector<int> sucs;
    std::vector<int> preds;
    std::vector<u8> sucesos;
    std::vector<size_t> sin_acarreo;  ///< SetCpsrNZC que dejan C como estaba.
    Tipos marcas = 0, fmarcas = 0;  ///< Al entrar en el nodo.
};

/// Función del juego metida en línea.
struct Contexto {
    u32 funcion = 0;
    u32 vuelta = 0;
    int padre = -1;
    int prof = 0;
};

class Armador {
public:
    Armador(Espacio& esp, A32::UserCallbacks* cb)
            : esp(esp)
            , cb(cb)
            , max_bloques(static_cast<size_t>(std::max(1, puchi_ajustes_arm[PUCHI_ARM_MAX_BLOQUES])))
            , max_instr(static_cast<u32>(std::max(1, puchi_ajustes_arm[PUCHI_ARM_MAX_INSTR])))
            , en_linea(static_cast<u32>(std::max(0, puchi_ajustes_arm[PUCHI_ARM_EN_LINEA])))
            , min_veces(static_cast<u32>(std::max(0, puchi_ajustes_arm[PUCHI_ARM_MIN_VECES]))) {}

    std::vector<Nodo> nodos;
    std::vector<Contexto> ctxs;
    u32 instrucciones = 0;

    void Haz(Bloque* cabeza) {
        modo = cabeza->clave & (u64(0xFFFF0000) << 32);
        ctxs.push_back({});
        nodos.reserve(max_bloques + 1);
        Mete(cabeza, 0);
        nodos[0].entrada = true;
        for (size_t i = 0; i < nodos.size(); i++)
            Sigue(static_cast<int>(i));
        Ordena();
        for (size_t i = 0; i < nodos.size(); i++) {
            Nodo& n = nodos[i];
            const auto sucesor = [&](const Arista& a) {
                if (a.n >= 0) {
                    n.sucs.push_back(a.n);
                    nodos[static_cast<size_t>(a.n)].preds.push_back(static_cast<int>(i));
                }
            };
            if (n.b->cond != static_cast<u8>(IR::Cond::AL))
                sucesor(n.falla);
            if (n.b->fin == FIN_DINAMICO) {
                if (n.con_adivina)
                    sucesor(n.adivina);
            } else {
                sucesor(n.si);
                if (n.b->fin != FIN_SALTO)
                    sucesor(n.no);
            }
        }
    }

private:
    Espacio& esp;
    A32::UserCallbacks* cb;
    const size_t max_bloques;
    const u32 max_instr;
    const u32 en_linea;
    const u32 min_veces;
    u64 modo = 0;
    std::map<std::pair<Bloque*, int>, int> puestos;

    Bloque* Visto(u32 pc, u32 upper) {
        if (upper & 2)
            return nullptr;
        const u64 clave = modo | (u64(upper) << 32) | pc;
        Bloque* b = min_veces == 0 ? esp.Busca(clave, cb) : esp.Mira(clave);
        if (!b || b->veces < min_veces)
            return nullptr;
        return b;
    }

    int Mete(Bloque* b, int ctx) {
        const auto it = puestos.find({b, ctx});
        if (it != puestos.end())
            return it->second;
        if (nodos.size() >= max_bloques || (instrucciones + b->n_inst > max_instr && !nodos.empty()))
            return -1;
        instrucciones += b->n_inst;
        const int i = static_cast<int>(nodos.size());
        nodos.emplace_back();
        nodos.back().b = b;
        nodos.back().ctx = ctx;
        puestos.emplace(std::make_pair(b, ctx), i);
        return i;
    }

    Arista Une(u32 pc, u32 upper, int ctx) {
        Arista a;
        a.pc = pc;
        a.upper = upper;
        Bloque* b = Visto(pc, upper);
        if (!b)
            return a;
        if (b->banderas & BLOQUE_NO_TRADUCIBLE) {
            // Lo hace el intérprete; se vuelve a la región justo después.
            if (b->fin == FIN_SALTO)
                Entra(b->si.pc, b->si.upper, ctx);
            return a;
        }
        a.n = Mete(b, ctx);
        return a;
    }

    /// Punto por el que se vuelve a la región desde fuera.
    void Entra(u32 pc, u32 upper, int ctx) {
        Bloque* b = Visto(pc, upper);
        if (!b || b->fn || (b->banderas & BLOQUE_NO_TRADUCIBLE))
            return;
        const int i = Mete(b, ctx);
        if (i < 0)
            return;
        for (const Nodo& n : nodos)
            if (n.entrada && n.b == b)
                return;
        nodos[static_cast<size_t>(i)].entrada = true;
    }

    /// Bloques de una función, sin contar las que llama. Muy grande o sin
    /// ver todavía, 0.
    u32 Mide(u32 pc, u32 upper) {
        std::vector<Bloque*> vistos;
        const auto mira = [&](u32 p, u32 u) {
            Bloque* b = Visto(p, u);
            if (b && std::find(vistos.begin(), vistos.end(), b) == vistos.end())
                vistos.push_back(b);
        };
        mira(pc, upper);
        bool vuelve = false;
        for (size_t i = 0; i < vistos.size(); i++) {
            if (vistos.size() > en_linea)
                return 0;
            const Bloque* b = vistos[i];
            if (b->cond != static_cast<u8>(IR::Cond::AL))
                mira(b->falla.pc, b->falla.upper);
            if (b->banderas & BLOQUE_VUELTA)
                vuelve = true;
            if (b->banderas & BLOQUE_LLAMADA) {
                mira(b->vuelta & ~1u, b->vuelta & 1);
            } else if (b->fin == FIN_SALTO) {
                mira(b->si.pc, b->si.upper);
            } else if (b->fin == FIN_CONDICION || b->fin == FIN_COMPRUEBA) {
                mira(b->si.pc, b->si.upper);
                mira(b->no.pc, b->no.upper);
            }
        }
        return vuelve ? static_cast<u32>(vistos.size()) : 0;
    }

    /// Contexto para meter en línea la función, o -1.
    int EnLinea(u32 pc, u32 upper, u32 vuelta, int ctx) {
        if (en_linea == 0 || ctxs[static_cast<size_t>(ctx)].prof >= 3)
            return -1;
        for (int c = ctx; c > 0; c = ctxs[static_cast<size_t>(c)].padre)
            if (ctxs[static_cast<size_t>(c)].funcion == (pc | (upper & 1)))
                return -1;
        const u32 n = Mide(pc, upper);
        if (n == 0 || nodos.size() + n > max_bloques)
            return -1;
        ctxs.push_back({pc | (upper & 1), vuelta, ctx, ctxs[static_cast<size_t>(ctx)].prof + 1});
        return static_cast<int>(ctxs.size() - 1);
    }

    void Sigue(int i) {
        // `nodos` tiene sitio reservado: las referencias valen.
        Nodo& n = nodos[static_cast<size_t>(i)];
        Bloque* const b = n.b;
        const int ctx = n.ctx;
        const auto fuera = [](const Destino& d) {
            Arista a;
            a.pc = d.pc;
            a.upper = d.upper;
            return a;
        };
        if (b->cond != static_cast<u8>(IR::Cond::AL))
            n.falla = Une(b->falla.pc, b->falla.upper, ctx);
        switch (b->fin) {
        case FIN_SALTO:
            if (b->banderas & BLOQUE_LLAMADA) {
                const int c = EnLinea(b->si.pc, b->si.upper, b->vuelta, ctx);
                if (c >= 0) {
                    n.si = Une(b->si.pc, b->si.upper, c);
                } else {
                    n.si = fuera(b->si);
                    Entra(b->vuelta & ~1u, b->vuelta & 1, ctx);
                }
            } else {
                n.si = Une(b->si.pc, b->si.upper, ctx);
            }
            break;
        case FIN_CONDICION:
        case FIN_COMPRUEBA:
            n.si = Une(b->si.pc, b->si.upper, ctx);
            n.no = Une(b->no.pc, b->no.upper, ctx);
            break;
        default: {
            const u32 sabe = b->aprendido;
            if (b->banderas & BLOQUE_VUELTA) {
                if (ctx > 0) {
                    const Contexto x = ctxs[static_cast<size_t>(ctx)];
                    n.valor_adivina = x.vuelta;
                    n.adivina = Une(x.vuelta & ~1u, x.vuelta & 1, x.padre);
                    n.con_adivina = n.adivina.n >= 0;
                }
            } else if (b->banderas & BLOQUE_LLAMADA) {
                const int c = sabe ? EnLinea(sabe & ~1u, sabe & 1, b->vuelta, ctx) : -1;
                if (c >= 0) {
                    n.valor_adivina = sabe;
                    n.adivina = Une(sabe & ~1u, sabe & 1, c);
                    n.con_adivina = n.adivina.n >= 0;
                }
                Entra(b->vuelta & ~1u, b->vuelta & 1, ctx);
            } else if (sabe) {
                n.valor_adivina = sabe;
                n.adivina = Une(sabe & ~1u, sabe & 1, ctx);
                n.con_adivina = n.adivina.n >= 0;
            }
            break;
        }
        }
    }

    /// Las entradas, delante.
    void Ordena() {
        std::vector<int> orden, donde(nodos.size());
        for (int v = 1; v >= 0; v--)
            for (size_t i = 0; i < nodos.size(); i++)
                if (nodos[i].entrada == (v == 1))
                    orden.push_back(static_cast<int>(i));
        for (size_t i = 0; i < orden.size(); i++)
            donde[static_cast<size_t>(orden[i])] = static_cast<int>(i);
        std::vector<Nodo> nuevos;
        nuevos.reserve(nodos.size());
        for (int i : orden)
            nuevos.push_back(std::move(nodos[static_cast<size_t>(i)]));
        for (Nodo& n : nuevos)
            for (Arista* a : {&n.si, &n.no, &n.falla, &n.adivina})
                if (a->n >= 0)
                    a->n = donde[static_cast<size_t>(a->n)];
        nodos = std::move(nuevos);
    }
};

// ---- Valores ----------------------------------------------------------------

enum ClaseVal : u8 {
    VAL_NADA,
    VAL_CTE,
    VAL_EXPR,    ///< Código que deja el valor en la pila.
    VAL_CARGA,   ///< Lectura de memoria pendiente: el código es la dirección.
    VAL_CARRIL,  ///< Trozo de 32 o 64 bits de un vector.
    VAL_PAR,     ///< 64 bits en dos registros de 32 (`carril` y el siguiente).
    VAL_PSEUDO,  ///< Se resuelve donde se usa.
};

constexpr u32 kDepMarcas = 1u << 15;
constexpr u32 kDepFmarcas = 1u << 16;

struct Val {
    ClaseVal k = VAL_NADA;
    TipoW t = I32;
    u8 tam = 0;
    bool signo = false;
    bool sucio = false;   ///< U8 o U16 con basura por encima.
    bool barato = false;  ///< Vale repetirlo en lugar de guardarlo.
    bool dep_mem = false;
    u8 carril = 0;
    s32 quedan = 0;
    u32 dep = 0;
    u32 suma = 0;  ///< Constante que falta por sumar (I32).
    u32 desp = 0;
    u64 dep_s = 0;
    u64 cte = 0;
    Codigo c;
};

/// Cómo se reparte un registro Q en variables locales.
enum ClaseQ : u8 {
    Q_NADA,
    Q_F4,  ///< Cuatro f32.
    Q_D2,  ///< Dos f64.
    Q_V1,  ///< Un v128.
    Q_W2,  ///< Dos v128, uno por registro D (la mitad de arriba no vale).
};

class Emisor {
public:
    Emisor(Espacio& esp, A32::UserCallbacks* cb, Armador& arm)
            : esp(esp)
            , cb(cb)
            , nodos(arm.nodos)
            , mem(static_cast<u32>(reinterpret_cast<std::uintptr_t>(esp.mem)))
            , mascara(esp.mascara)
            , margen(puchi_ajustes_arm[PUCHI_ARM_MARGEN])
            , nan_fijo(puchi_ajustes_arm[PUCHI_ARM_NAN_FIJO] != 0)
            , paso_exacto(puchi_ajustes_arm[PUCHI_ARM_PASO_EXACTO] != 0) {}

    /// Cuerpo de la función, con sus variables locales.
    Codigo Haz() {
        Prepara();
        Locales();
        Entrada();
        o.O(W_BLOQUE, 0x40);
        pila.push_back({ETI_SALIDA, {}, false});
        std::vector<int> todos, entradas;
        for (size_t i = 0; i < nodos.size(); i++) {
            todos.push_back(static_cast<int>(i));
            if (nodos[i].entrada)
                entradas.push_back(static_cast<int>(i));
        }
        en_cabeza.assign(nodos.size(), 0);
        Zona(todos, entradas, {}, {}, true);
        o.O(W_INALCANZABLE);
        o.O(W_FIN);
        Salida();

        Codigo f;
        std::vector<std::pair<u32, TipoW>> grupos;
        for (size_t i = 2; i < tipos_locales.size(); i++) {
            if (grupos.empty() || grupos.back().second != tipos_locales[i])
                grupos.push_back({0, tipos_locales[i]});
            grupos.back().first++;
        }
        f.U(static_cast<u32>(grupos.size()));
        for (const auto& [n, t] : grupos) {
            f.U(n);
            f.O(t);
        }
        f.Mete(o);
        f.O(W_FIN);
        return f;
    }

private:
    Espacio& esp;
    A32::UserCallbacks* cb;
    std::vector<Nodo>& nodos;
    const u32 mem;
    const u32 mascara;
    const s32 margen;
    const bool nan_fijo;
    const bool paso_exacto;

    Codigo o;
    std::vector<TipoW> tipos_locales{I32, I32};
    std::vector<u32> libres[5];
    std::vector<std::pair<TipoW, u32>> del_nodo;

    static constexpr u32 L_EST = 0;
    static constexpr u32 L_SEL = 1;
    u32 l_reg[15]{};
    u32 l_pres = 0, l_ret = 0;
    u32 fl_tipo = 0, fl_a = 0, fl_b = 0, fl_r = 0, fl_c = 0, fl_fa = 0, fl_fb = 0, fl_da = 0, fl_db = 0;
    u32 ff_tipo = 0, ff_a = 0, ff_fa = 0, ff_fb = 0, ff_da = 0, ff_db = 0;

    u32 regs_usados = 0, regs_escritos = 0;
    u64 ext_usados = 0, ext_escritos = 0;
    ClaseQ clase[16]{};
    u32 l_s[64]{};
    u32 l_d[32]{};
    u32 l_q[16]{};

    // ---- Etiquetas ----

    enum TipoEti : u8 { ETI_SALIDA,
                        ETI_NODOS,
                        ETI_BUCLE,
                        ETI_OTRA };
    struct Etiqueta {
        TipoEti t;
        std::vector<int> nodos;
        bool elige;  ///< Hay que dejar en L_SEL a cuál se va.
    };
    std::vector<Etiqueta> pila;
    std::vector<int> en_cabeza;

    // ---- Estado mientras se emite un nodo ----

    Nodo* n = nullptr;
    u32 fpscr = 0;
    Tipos marcas = 0, fmarcas = 0;
    std::vector<Val> vals;
    std::vector<s32> cuenta;
    std::vector<u8> prefiere;  ///< Tipo con el que se quiere el valor (coma flotante).
    std::vector<IR::Inst*> insts;
    size_t suceso = 0;
    bool pc_puesto = false;
    IR::Value comprueba;

    static size_t IndTipo(TipoW t) { return static_cast<size_t>(I32 - t); }

    u32 NuevaVar(TipoW t) {
        tipos_locales.push_back(t);
        return static_cast<u32>(tipos_locales.size() - 1);
    }

    /// Variable que solo vale hasta el final del nodo.
    u32 Temporal(TipoW t) {
        auto& l = libres[IndTipo(t)];
        u32 v;
        if (l.empty()) {
            v = NuevaVar(t);
        } else {
            v = l.back();
            l.pop_back();
        }
        del_nodo.push_back({t, v});
        return v;
    }

    // ==== Preparación =========================================================

    static u32 NumReg(const IR::Value& v) { return static_cast<u32>(A32::RegNumber(v.GetA32RegRef())); }

    /// Registros S que ocupa, como máscara.
    static u64 MascaraExt(A32::ExtReg r) {
        const u32 k = static_cast<u32>(A32::RegNumber(r));
        if (A32::IsSingleExtReg(r))
            return u64(1) << k;
        if (A32::IsDoubleExtReg(r))
            return u64(3) << (k * 2);
        return u64(15) << (k * 4);
    }

    void Prepara() {
        double peso[16][5]{};  // S, D suelto, D de doble precisión, D vector, Q vector
        for (Nodo& x : nodos) {
            if (!x.ir)
                x.ir = std::make_unique<IR::Block>(Decodifica(x.b->clave, cb, esp.op, false));
            const double w = std::max(1u, x.b->veces);
            u32 i = 0;
            for (auto& inst : *x.ir)
                inst.SetName(i++);
            std::vector<u32> c_en(i, 0);  // Cambios de marcas vistos al leer C.
            for (auto& inst : *x.ir) {
                const Opcode op = inst.GetOpcode();
                switch (op) {
                case Opcode::A32GetRegister:
                    regs_usados |= 1u << NumReg(inst.GetArg(0));
                    break;
                case Opcode::A32SetRegister: {
                    const u32 r = NumReg(inst.GetArg(0));
                    if (r < 15) {
                        regs_usados |= 1u << r;
                        regs_escritos |= 1u << r;
                    }
                    break;
                }
                case Opcode::A32GetExtendedRegister32:
                case Opcode::A32SetExtendedRegister32:
                case Opcode::A32GetExtendedRegister64:
                case Opcode::A32SetExtendedRegister64:
                case Opcode::A32GetVector:
                case Opcode::A32SetVector: {
                    const A32::ExtReg r = inst.GetArg(0).GetA32ExtRegRef();
                    const u64 m = MascaraExt(r);
                    ext_usados |= m;
                    if (op == Opcode::A32SetExtendedRegister32 || op == Opcode::A32SetExtendedRegister64 || op == Opcode::A32SetVector)
                        ext_escritos |= m;
                    const int q = std::countr_zero(m) / 4;
                    int c = 0;
                    if (op == Opcode::A32GetVector || op == Opcode::A32SetVector) {
                        c = A32::IsQuadExtReg(r) ? 4 : 3;
                    } else if (!A32::IsSingleExtReg(r)) {
                        c = 1;
                        if (op == Opcode::A32SetExtendedRegister64 && !inst.GetArg(1).IsImmediate() && EsDoble(inst.GetArg(1).GetInst()->GetOpcode()))
                            c = 2;
                    }
                    peso[q][c] += w;
                    break;
                }
                case Opcode::FPAdd64:
                case Opcode::FPSub64:
                case Opcode::FPMul64:
                case Opcode::FPDiv64:
                case Opcode::FPSqrt64:
                case Opcode::FPNeg64:
                case Opcode::FPAbs64:
                case Opcode::FPCompare64:
                case Opcode::FPDoubleToSingle:
                case Opcode::FPDoubleToFixedS32:
                case Opcode::FPDoubleToFixedU32:
                    for (size_t k = 0; k < std::min<size_t>(inst.NumArgs(), 3); k++) {
                        const IR::Value v = inst.GetArg(k);
                        if (!v.IsImmediate() && !v.IsEmpty() && v.GetInst()->GetOpcode() == Opcode::A32GetExtendedRegister64)
                            peso[std::countr_zero(MascaraExt(v.GetInst()->GetArg(0).GetA32ExtRegRef())) / 4][2] += w;
                    }
                    break;
                case Opcode::A32GetCFlag:
                    c_en[inst.GetName()] = static_cast<u32>(x.sucesos.size());
                    break;
                case Opcode::A32SetCpsrNZCV:
                    x.sucesos.push_back(static_cast<u8>(SUC_BASE + TipoNzcv(inst.GetArg(0))));
                    break;
                case Opcode::A32SetCpsrNZCVRaw: {
                    const IR::Value v = inst.GetArg(0);
                    const bool copia = !v.IsImmediate() && v.GetInst()->GetOpcode() == Opcode::A32GetFpscrNZCV;
                    x.sucesos.push_back(copia ? SUC_DE_FPSCR : static_cast<u8>(SUC_BASE + MARCAS_EMPAQUETADAS));
                    break;
                }
                case Opcode::A32SetCpsrNZCVQ:
                    x.sucesos.push_back(SUC_BASE + MARCAS_EMPAQUETADAS);
                    break;
                case Opcode::A32SetCpsrNZ:
                    x.sucesos.push_back(SUC_NZ);
                    break;
                case Opcode::A32SetCpsrNZC: {
                    const IR::Value c = inst.GetArg(1);
                    const bool igual = !c.IsImmediate() && c.GetInst()->GetOpcode() == Opcode::A32GetCFlag && c_en[c.GetInst()->GetName()] == x.sucesos.size();
                    x.sucesos.push_back(igual ? SUC_NZ : SUC_NZC);
                    if (igual)
                        x.sin_acarreo.push_back(inst.GetName());
                    break;
                }
                case Opcode::A32SetFpscrNZCV: {
                    const IR::Value v = inst.GetArg(0);
                    u32 t = MARCAS_EMPAQUETADAS;
                    if (!v.IsImmediate() && v.GetInst()->GetOpcode() == Opcode::FPCompare32)
                        t = MARCAS_F32;
                    if (!v.IsImmediate() && v.GetInst()->GetOpcode() == Opcode::FPCompare64)
                        t = MARCAS_F64;
                    x.sucesos.push_back(static_cast<u8>(SUC_FBASE + t));
                    break;
                }
                default:
                    break;
                }
            }
        }
        // Lo que cuesta cada acceso según el reparto del registro.
        static constexpr double coste[4][5] = {
            {0, 3, 4, 5, 6},          // F4
            {2, 0, 0, 2, 3},          // D2
            {1.5, 1, 1.2, 0.6, 0},    // V1
            {1.5, 0.5, 1, 0, 1.5},    // W2
        };
        static constexpr ClaseQ clases[4] = {Q_F4, Q_D2, Q_V1, Q_W2};
        for (int q = 0; q < 16; q++) {
            if (((ext_usados >> (q * 4)) & 15) == 0)
                continue;
            double mejor = 1e300;
            for (int c = 0; c < 4; c++) {
                double s = 0;
                for (int k = 0; k < 5; k++)
                    s += coste[c][k] * peso[q][k];
                if (s < mejor) {
                    mejor = s;
                    clase[q] = clases[c];
                }
            }
        }
        Marcados();
    }

    static bool EsDoble(Opcode op) {
        switch (op) {
        case Opcode::FPAdd64:
        case Opcode::FPSub64:
        case Opcode::FPMul64:
        case Opcode::FPDiv64:
        case Opcode::FPSqrt64:
        case Opcode::FPNeg64:
        case Opcode::FPAbs64:
        case Opcode::FPSingleToDouble:
        case Opcode::FPFixedS32ToDouble:
        case Opcode::FPFixedU32ToDouble:
            return true;
        default:
            return false;
        }
    }

    /// Tipo de las marcas que pone un valor NZCV.
    static u32 TipoNzcv(const IR::Value& v) {
        if (v.IsImmediate())
            return MARCAS_EMPAQUETADAS;
        const IR::Inst* i = v.GetInst();
        if (i->GetOpcode() != Opcode::GetNZCVFromOp || i->GetArg(0).IsImmediate())
            return MARCAS_EMPAQUETADAS;
        const IR::Inst* p = i->GetArg(0).GetInst();
        const bool suma = p->GetOpcode() == Opcode::Add32;
        if (!suma && p->GetOpcode() != Opcode::Sub32)
            return MARCAS_EMPAQUETADAS;
        const IR::Value c = p->GetArg(2);
        if (!c.IsImmediate() || c.GetU1() == suma)
            return MARCAS_EMPAQUETADAS;
        return suma ? MARCAS_SUMA : MARCAS_RESTA;
    }

    static void Aplica(u8 s, Tipos& m, Tipos& f) {
        if (s >= SUC_FBASE)
            f = UnTipo(s - SUC_FBASE);
        else if (s == SUC_NZ)
            m = Anade(m, MARCAS_CON_NZ);
        else if (s == SUC_NZC)
            m = Anade(m, MARCAS_CON_NZ | MARCAS_CON_C);
        else if (s == SUC_DE_FPSCR)
            m = f == UnTipo(MARCAS_F32) || f == UnTipo(MARCAS_F64) ? f : f == 0 ? 0 : UnTipo(MARCAS_EMPAQUETADAS);
        else
            m = UnTipo(s);
    }

    /// Qué tipos de marcas pueden llegar a cada nodo.
    void Marcados() {
        for (int fase = 0; fase < 2; fase++) {
            // Primero las del FPSCR, que no dependen de las otras.
            for (Nodo& x : nodos)
                if (x.entrada) {
                    x.marcas |= UnTipo(MARCAS_INTACTAS);
                    x.fmarcas |= UnTipo(MARCAS_INTACTAS);
                } else if (fase == 1) {
                    x.marcas = 0;
                }
            bool cambia = true;
            while (cambia) {
                cambia = false;
                for (Nodo& x : nodos) {
                    if (!x.marcas && !x.fmarcas)
                        continue;
                    Tipos m = x.marcas, f = x.fmarcas;
                    const auto lleva = [&](const Arista& a) {
                        if (a.n < 0)
                            return;
                        Nodo& y = nodos[static_cast<size_t>(a.n)];
                        if ((y.marcas | m) != y.marcas || (y.fmarcas | f) != y.fmarcas) {
                            y.marcas |= m;
                            y.fmarcas |= f;
                            cambia = true;
                        }
                    };
                    if (x.b->cond != static_cast<u8>(IR::Cond::AL))
                        lleva(x.falla);
                    for (u8 s : x.sucesos)
                        Aplica(s, m, f);
                    if (x.b->fin == FIN_DINAMICO) {
                        if (x.con_adivina)
                            lleva(x.adivina);
                    } else {
                        lleva(x.si);
                        if (x.b->fin != FIN_SALTO)
                            lleva(x.no);
                    }
                }
            }
        }
    }

    // ==== Entrada y salida ======================================================

    static constexpr u32 kExt = offsetof(Estado, ext);
    static constexpr u32 kRegs = offsetof(Estado, regs);

    void Locales() {
        for (u32 r = 0; r < 15; r++)
            if ((regs_usados >> r) & 1)
                l_reg[r] = NuevaVar(I32);
        l_pres = NuevaVar(I32);
        l_ret = NuevaVar(I32);
        for (u32* p : {&fl_tipo, &fl_a, &fl_b, &fl_r, &fl_c, &ff_tipo, &ff_a})
            *p = NuevaVar(I32);
        for (u32* p : {&fl_fa, &fl_fb, &ff_fa, &ff_fb})
            *p = NuevaVar(F32);
        for (u32* p : {&fl_da, &fl_db, &ff_da, &ff_db})
            *p = NuevaVar(F64);
        for (u32 q = 0; q < 16; q++) {
            const u32 m = static_cast<u32>(ext_usados >> (q * 4)) & 15;
            switch (clase[q]) {
            case Q_F4:
                for (u32 k = 0; k < 4; k++)
                    if ((m >> k) & 1)
                        l_s[q * 4 + k] = NuevaVar(F32);
                break;
            case Q_D2:
            case Q_W2:
                for (u32 k = 0; k < 2; k++)
                    if ((m >> (k * 2)) & 3)
                        l_d[q * 2 + k] = NuevaVar(clase[q] == Q_D2 ? F64 : V128);
                break;
            case Q_V1:
                l_q[q] = NuevaVar(V128);
                break;
            default:
                break;
            }
        }
    }

    static u32 DirPresupuesto() {
        return static_cast<u32>(reinterpret_cast<std::uintptr_t>(&puchi_presupuesto));
    }

    void Entrada() {
        o.I(0);
        o.M(W_L32, DirPresupuesto());
        o.Pon(l_pres);
        o.I(MARCAS_INTACTAS);
        o.PonYLee(fl_tipo);
        o.Pon(ff_tipo);
        for (u32 r = 0; r < 15; r++) {
            if ((regs_usados >> r) & 1) {
                o.Lee(L_EST);
                o.M(W_L32, kRegs + r * 4);
                o.Pon(l_reg[r]);
            }
        }
        for (u32 q = 0; q < 16; q++) {
            const u32 m = static_cast<u32>(ext_usados >> (q * 4)) & 15;
            const u32 base = kExt + q * 16;
            if (clase[q] == Q_F4) {
                for (u32 k = 0; k < 4; k++) {
                    if ((m >> k) & 1) {
                        o.Lee(L_EST);
                        o.M(W_LF32, base + k * 4);
                        o.Pon(l_s[q * 4 + k]);
                    }
                }
            } else if (clase[q] == Q_D2 || clase[q] == Q_W2) {
                for (u32 k = 0; k < 2; k++) {
                    if ((m >> (k * 2)) & 3) {
                        o.Lee(L_EST);
                        if (clase[q] == Q_D2)
                            o.M(W_LF64, base + k * 8);
                        else
                            o.MV(V_load64_zero, base + k * 8);
                        o.Pon(l_d[q * 2 + k]);
                    }
                }
            } else if (clase[q] == Q_V1) {
                o.Lee(L_EST);
                o.MV(V_load, base);
                o.Pon(l_q[q]);
            }
        }
    }

    void Salida() {
        for (u32 r = 0; r < 15; r++) {
            if ((regs_escritos >> r) & 1) {
                o.Lee(L_EST);
                o.Lee(l_reg[r]);
                o.M(W_E32, kRegs + r * 4);
            }
        }
        for (u32 q = 0; q < 16; q++) {
            const u32 m = static_cast<u32>(ext_escritos >> (q * 4)) & 15;
            if (!m)
                continue;
            const u32 base = kExt + q * 16;
            if (clase[q] == Q_F4) {
                for (u32 k = 0; k < 4; k++) {
                    if ((m >> k) & 1) {
                        o.Lee(L_EST);
                        o.Lee(l_s[q * 4 + k]);
                        o.M(W_EF32, base + k * 4);
                    }
                }
            } else if (clase[q] == Q_D2 || clase[q] == Q_W2) {
                for (u32 k = 0; k < 2; k++) {
                    if ((m >> (k * 2)) & 3) {
                        o.Lee(L_EST);
                        o.Lee(l_d[q * 2 + k]);
                        if (clase[q] == Q_D2) {
                            o.M(W_EF64, base + k * 8);
                        } else {
                            o.MV(V_store64_lane, base + k * 8);
                            o.O(0);
                        }
                    }
                }
            } else {
                o.Lee(L_EST);
                o.Lee(l_q[q]);
                o.MV(V_store, base);
            }
        }
        o.I(0);
        o.Lee(l_pres);
        o.M(W_E32, DirPresupuesto());
        o.Lee(l_ret);
    }

    // ==== Estructura ============================================================

    /// Componentes conexas en orden: cada una, después de las que llegan a ella.
    std::vector<std::vector<int>> Componentes(const std::vector<int>& zona, const std::vector<int>& cortadas) {
        const size_t total = nodos.size();
        std::vector<u8> dentro(total, 0);
        for (int x : zona)
            dentro[static_cast<size_t>(x)] = 1;
        std::vector<u8> corta(total, 0);
        for (int x : cortadas)
            corta[static_cast<size_t>(x)] = 1;
        std::vector<int> indice(total, -1), bajo(total, 0), monton;
        std::vector<u8> en_monton(total, 0);
        std::vector<std::vector<int>> comps;
        int siguiente = 0;
        struct Marco {
            int v;
            size_t i;
            std::vector<int> sucs;
        };
        std::vector<Marco> llamadas;
        const auto abre = [&](int v) {
            indice[static_cast<size_t>(v)] = bajo[static_cast<size_t>(v)] = siguiente++;
            monton.push_back(v);
            en_monton[static_cast<size_t>(v)] = 1;
            Marco m{v, 0, {}};
            for (int s : nodos[static_cast<size_t>(v)].sucs)
                if (dentro[static_cast<size_t>(s)] && !corta[static_cast<size_t>(s)])
                    m.sucs.push_back(s);
            // Lo que más se ejecuta, lo último: queda justo detrás.
            std::stable_sort(m.sucs.begin(), m.sucs.end(), [&](int a, int b) {
                return nodos[static_cast<size_t>(a)].b->veces < nodos[static_cast<size_t>(b)].b->veces;
            });
            llamadas.push_back(std::move(m));
        };
        for (auto it = zona.rbegin(); it != zona.rend(); ++it) {
            if (indice[static_cast<size_t>(*it)] >= 0)
                continue;
            abre(*it);
            while (!llamadas.empty()) {
                Marco& m = llamadas.back();
                const size_t v = static_cast<size_t>(m.v);
                if (m.i < m.sucs.size()) {
                    const int s = m.sucs[m.i++];
                    if (indice[static_cast<size_t>(s)] < 0)
                        abre(s);
                    else if (en_monton[static_cast<size_t>(s)])
                        bajo[v] = std::min(bajo[v], indice[static_cast<size_t>(s)]);
                    continue;
                }
                if (bajo[v] == indice[v]) {
                    comps.emplace_back();
                    int x;
                    do {
                        x = monton.back();
                        monton.pop_back();
                        en_monton[static_cast<size_t>(x)] = 0;
                        comps.back().push_back(x);
                    } while (x != m.v);
                }
                const int b = bajo[v];
                llamadas.pop_back();
                if (!llamadas.empty()) {
                    const size_t p = static_cast<size_t>(llamadas.back().v);
                    bajo[p] = std::min(bajo[p], b);
                }
            }
        }
        std::reverse(comps.begin(), comps.end());
        return comps;
    }

    static bool Esta(const std::vector<int>& v, int x) {
        return std::find(v.begin(), v.end(), x) != v.end();
    }

    /// Emite un grupo de nodos. Se llega a él por `entradas` y, si nadie salta,
    /// después sigue lo que haya en `detras`.
    void Zona(const std::vector<int>& zona, const std::vector<int>& entradas, const std::vector<int>& cortadas, const std::vector<int>& detras, bool principal) {
        const auto comps = Componentes(zona, cortadas);
        const size_t total = comps.size();
        std::vector<std::vector<int>> cabezas(total);
        std::vector<u8> bucle(total, 0), eti(total, 0);
        for (size_t i = 0; i < total; i++) {
            const auto& c = comps[i];
            bucle[i] = c.size() > 1;
            if (c.size() == 1) {
                const auto& s = nodos[static_cast<size_t>(c[0])].sucs;
                bucle[i] = Esta(s, c[0]) && !Esta(cortadas, c[0]);
            }
            for (int x : c) {
                bool es = Esta(entradas, x);
                for (int p : nodos[static_cast<size_t>(x)].preds)
                    es = es || !Esta(c, p);
                if (es)
                    cabezas[i].push_back(x);
            }
            // ¿Se puede llegar sin saltar, cayendo del anterior?
            bool cae = false;
            if (entradas.size() == 1 && i == 0) {
                cae = true;
                for (int x : c)
                    for (int p : nodos[static_cast<size_t>(x)].preds)
                        if (!Esta(c, p) && Esta(zona, p) && !Esta(cortadas, x))
                            cae = false;
            } else if (i > 0 && !(entradas.size() > 1 && std::any_of(c.begin(), c.end(), [&](int x) { return Esta(entradas, x); })) && comps[i - 1].size() == 1 && !bucle[i - 1]) {
                const int u = comps[i - 1][0];
                const Nodo& nu = nodos[static_cast<size_t>(u)];
                cae = true;
                int llegan = 0;
                for (int x : c)
                    for (int p : nodos[static_cast<size_t>(x)].preds)
                        if (!Esta(c, p)) {
                            llegan++;
                            cae = cae && p == u;
                        }
                if (llegan != 1 || (nu.b->cond != static_cast<u8>(IR::Cond::AL) && nu.falla.n >= 0 && Esta(c, nu.falla.n)))
                    cae = false;
                if (nu.b->fin == FIN_DINAMICO)
                    cae = false;
            }
            eti[i] = !cae;
        }
        for (size_t i = total; i-- > 0;) {
            if (eti[i]) {
                o.O(W_BLOQUE, 0x40);
                pila.push_back({ETI_NODOS, cabezas[i], bucle[i] && cabezas[i].size() > 1});
            }
        }
        if (entradas.size() > 1) {
            if (principal) {
                o.Lee(L_SEL);
                o.O(W_BR_TABLA);
                o.U(static_cast<u32>(entradas.size() - 1));
                for (int e : entradas)
                    o.U(Hondo(e));
            } else {
                for (size_t k = 1; k < entradas.size(); k++) {
                    o.Lee(L_SEL);
                    o.I(static_cast<u32>(entradas[k]));
                    o.O(W_EQ);
                    o.O(W_BR_SI, Hondo(entradas[k]));
                }
                o.O(W_BR, Hondo(entradas[0]));
            }
        }
        for (size_t i = 0; i < total; i++) {
            if (eti[i]) {
                o.O(W_FIN);
                pila.pop_back();
            }
            const std::vector<int>& sigue = i + 1 < total ? cabezas[i + 1] : detras;
            const bool elige = i + 1 < total ? bucle[i + 1] && cabezas[i + 1].size() > 1 : elige_detras;
            if (!bucle[i]) {
                UnNodo(comps[i][0], sigue, elige);
                continue;
            }
            o.O(W_BUCLE, 0x40);
            pila.push_back({ETI_BUCLE, cabezas[i], cabezas[i].size() > 1});
            for (int x : cabezas[i])
                nodos[static_cast<size_t>(x)].cabeza = true;
            const bool antes = elige_detras;
            elige_detras = elige;
            Zona(comps[i], cabezas[i], cabezas[i], sigue, false);
            elige_detras = antes;
            o.O(W_FIN);
            pila.pop_back();
        }
    }
    bool elige_detras = false;

    /// Bloques que hay que cruzar para llegar al nodo.
    u32 Hondo(int x) const {
        for (size_t i = pila.size(); i-- > 0;)
            if ((pila[i].t == ETI_NODOS || pila[i].t == ETI_BUCLE) && Esta(pila[i].nodos, x))
                return static_cast<u32>(pila.size() - 1 - i);
        ASSERT_MSG(false, "Salto a un nodo sin etiqueta");
        return 0;
    }

    u32 HondoSalida() const { return static_cast<u32>(pila.size() - 1); }

    void AbreSi() {
        o.O(W_SI, 0x40);
        pila.push_back({ETI_OTRA, {}, false});
    }
    void CierraSi() {
        o.O(W_FIN);
        pila.pop_back();
    }

    /// Deja el tipo de las marcas donde lo espera el destino.
    void Ajusta(const Nodo& d) {
        if (Unico(marcas) && !Unico(d.marcas)) {
            o.I(TipoDe(marcas));
            o.Pon(fl_tipo);
        }
        if (Unico(fmarcas) && !Unico(d.fmarcas)) {
            o.I(TipoDe(fmarcas));
            o.Pon(ff_tipo);
        }
    }

    bool HayQueAjustar(const Nodo& d) const {
        return (Unico(marcas) && !Unico(d.marcas)) || (Unico(fmarcas) && !Unico(d.fmarcas));
    }

    /// ¿Hay que decir a cuál de las cabezas se va?
    bool Elige(int x) const {
        for (size_t i = pila.size(); i-- > 0;)
            if ((pila[i].t == ETI_NODOS || pila[i].t == ETI_BUCLE) && Esta(pila[i].nodos, x))
                return pila[i].elige;
        return false;
    }

    void Va(const Arista& a) {
        if (a.n < 0) {
            Sale(a.pc, a.upper);
            return;
        }
        Ajusta(nodos[static_cast<size_t>(a.n)]);
        if (Elige(a.n)) {
            o.I(static_cast<u32>(a.n));
            o.Pon(L_SEL);
        }
        o.O(W_BR, Hondo(a.n));
    }

    /// Lo último del nodo: si el destino va justo detrás, no hace falta saltar.
    void VaAlFinal(const Arista& a, const std::vector<int>& detras, bool elige) {
        if (a.n >= 0 && Esta(detras, a.n) && !EsCabezaAbierta(a.n)) {
            Ajusta(nodos[static_cast<size_t>(a.n)]);
            if (elige) {
                o.I(static_cast<u32>(a.n));
                o.Pon(L_SEL);
            }
            return;
        }
        Va(a);
    }

    bool EsCabezaAbierta(int x) const {
        for (const Etiqueta& e : pila)
            if (e.t == ETI_BUCLE && Esta(e.nodos, x))
                return true;
        return false;
    }

    /// Con la condición ya en la pila.
    void VaSi(const Arista& a) {
        if (a.n >= 0 && !HayQueAjustar(nodos[static_cast<size_t>(a.n)]) && !Elige(a.n)) {
            o.O(W_BR_SI, Hondo(a.n));
            return;
        }
        AbreSi();
        Va(a);
        CierraSi();
    }

    void Sale(u32 pc, u32 upper) {
        GuardaMarcas();
        if (upper & ~1u) {
            o.Lee(L_EST);
            o.I(pc);
            o.M(W_E32, kRegs + 60);
            o.Lee(L_EST);
            o.I(upper);
            o.M(W_E32, offsetof(Estado, upper));
            o.I(1);
        } else {
            o.I(pc | upper);
        }
        o.Pon(l_ret);
        o.O(W_BR, HondoSalida());
    }

    void Gasta(u32 k) {
        if (k == 0)
            return;
        o.Lee(l_pres);
        o.I(k);
        o.O(W_RESTA);
        o.Pon(l_pres);
    }

#include "dynarmic/backend/wasm/traductor_marcas.inc"
#include "dynarmic/backend/wasm/traductor_ops.inc"
};

// ---- Módulo ------------------------------------------------------------------

bool PonModulo(const std::vector<Codigo>& cuerpos, const std::vector<u32>& casillas, u32 pc) {
    Codigo m;
    static constexpr u8 cabecera[8] = {0, 'a', 's', 'm', 1, 0, 0, 0};
    m.b.assign(cabecera, cabecera + 8);
    Codigo s;
    const auto tipo = [&](u32 entran, bool sale) {
        s.O(0x60);
        s.U(entran);
        for (u32 i = 0; i < entran; i++)
            s.O(I32);
        s.U(sale ? 1 : 0);
        if (sale)
            s.O(I32);
    };
    s.U(T_TIPOS);
    tipo(2, true);   // T_REGION
    tipo(6, false);  // T_AYUDA
    tipo(1, true);   // T_LEE
    tipo(3, true);   // T_MEZCLA_L
    tipo(3, false);  // T_MEZCLA_G
    m.Seccion(1, s);
    s = {};
    s.U(2);
    s.Nombre("e");
    s.Nombre("m");
    s.O(2);
    s.O(0);
    s.U(0);
    s.Nombre("e");
    s.Nombre("t");
    s.O(1);
    s.O(0x70);
    s.O(0);
    s.U(0);
    m.Seccion(2, s);
    s = {};
    s.U(static_cast<u32>(cuerpos.size()));
    for (size_t i = 0; i < cuerpos.size(); i++)
        s.U(T_REGION);
    m.Seccion(3, s);
    s = {};
    s.U(static_cast<u32>(cuerpos.size()));
    u32 mayor = 0;
    for (size_t i = 0; i < cuerpos.size(); i++) {
        s.U(0);
        s.I(casillas[i]);
        s.O(W_FIN);
        s.U(1);
        s.U(static_cast<u32>(i));
        mayor = std::max(mayor, casillas[i]);
    }
    m.Seccion(9, s);
    s = {};
    s.U(static_cast<u32>(cuerpos.size()));
    for (const Codigo& c : cuerpos)
        s.Trozo(c);
    m.Seccion(10, s);
    puchi_medidas_arm.bytesWasm += static_cast<u32>(m.b.size());
    puchiArmGuarda(m.b.data(), static_cast<int>(m.b.size()), pc);
    const bool bien = puchiArmPon(m.b.data(), static_cast<int>(m.b.size()), static_cast<int>(mayor + 1)) != 0;
    if (bien)
        puchi_medidas_arm.modulos++;
    return bien;
}

void TraduceUno(Espacio& esp, A32::UserCallbacks* cb, Bloque* cabeza) {
    Armador arm{esp, cb};
    arm.Haz(cabeza);
    Emisor em{esp, cb, arm};
    const Codigo f = em.Haz();
    const u32 casilla = NuevaCasilla();
    if (!PonModulo({f}, {casilla}, cabeza->Pc())) {
        casillas_libres.push_back(casilla);
        if (puchi_medidas_arm.fallosTraducir++ == 0)
            std::fprintf(stderr, "Región que no compila, en %08x:\n%s\n", cabeza->Pc(), IR::DumpBlock(*arm.nodos[0].ir).c_str());
        return;
    }
    auto r = std::make_unique<Region>();
    r->fn = casilla;
    for (size_t i = 0; i < arm.nodos.size(); i++) {
        const Nodo& n = arm.nodos[i];
        r->miembros.push_back(n.b);
        if (n.entrada) {
            n.b->fn = casilla;
            n.b->entrada = static_cast<u32>(i);
            n.b->banderas |= BLOQUE_PEDIDO;
            r->entradas.push_back(n.b);
        }
    }
    puchi_medidas_arm.instrRegiones += arm.instrucciones;
    esp.Pon(std::move(r));
}

}  // namespace

void TraduceCola(Espacio& esp, A32::UserCallbacks* cb) {
    const double hora = emscripten_get_now();
    // Mientras se arma una región pueden decodificarse bloques, pero no se
    // quita ninguno: los punteros de la cola valen.
    std::vector<Bloque*> cola;
    cola.swap(esp.cola);
    for (Bloque* b : cola)
        if (!b->fn && !(b->banderas & BLOQUE_MUERTO))
            TraduceUno(esp, cb, b);
    puchi_medidas_arm.msTraducir += emscripten_get_now() - hora;
}

void SueltaFuncion(u32 fn, u32) {
    if (!fn)
        return;
    puchiArmQuita(static_cast<int>(fn));
    casillas_libres.push_back(fn);
}

}  // namespace Dynarmic::Backend::Wasm
