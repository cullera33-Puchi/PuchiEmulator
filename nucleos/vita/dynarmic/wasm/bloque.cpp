/* PuchiEmulator: dynarmic en WebAssembly.
 * SPDX-License-Identifier: GPL-2.0-or-later
 *
 * De código ARM a la forma compacta: el lector y los pasos de dynarmic, y
 * después el reparto de los valores entre registros del juego, ranuras y
 * constantes.
 */

#include "dynarmic/backend/wasm/bloque.h"

#include <algorithm>
#include <cstdlib>
#include <cstring>
#include <vector>

#include <boost/variant/get.hpp>
#include <mcl/assert.hpp>

#include "dynarmic/frontend/A32/a32_ir_emitter.h"
#include "dynarmic/frontend/A32/a32_types.h"
#include "dynarmic/frontend/A32/translate/a32_translate.h"
#include "dynarmic/ir/opt/passes.h"

namespace Dynarmic::Backend::Wasm {

using IR::Opcode;

namespace {

/// Largo máximo de un bloque: acota las ranuras y el paso del presupuesto.
constexpr u32 kMaxInstrBloque = 64;

/// Lee el código por las funciones del usuario y corta donde conviene: a las
/// 64 instrucciones y al acabar un tramo condicional. Lo segundo evita tener
/// dos veces lo que va detrás (dynarmic lo pega al bloque condicional y además
/// hace otro bloque para cuando no se cumple).
class Lector final : public A32::TranslateCallbacks {
public:
    explicit Lector(A32::UserCallbacks* cb)
            : cb(cb) {}

    std::optional<std::uint32_t> MemoryReadCode(A32::VAddr dir) override {
        return cb->MemoryReadCode(dir);
    }

    bool PreCodeReadHook(bool thumb, A32::VAddr pc, A32::IREmitter& ir) override {
        if (n > 0 && (n >= kMaxInstrBloque || AcabaTramo(thumb, pc, ir) || EsSvc(thumb, pc))) {
            ir.SetTerm(IR::Term::LinkBlockFast{ir.current_location});
            return false;
        }
        n++;
        return cb->PreCodeReadHook(thumb, pc, ir);
    }

    void PreCodeTranslationHook(bool thumb, A32::VAddr pc, A32::IREmitter& ir) override {
        cb->PreCodeTranslationHook(thumb, pc, ir);
    }

    std::uint64_t GetTicksForCode(bool, A32::VAddr, std::uint32_t) override {
        return 1;
    }

private:
    bool AcabaTramo(bool thumb, u32 pc, const A32::IREmitter& ir) {
        const IR::Cond cond = ir.block.GetCondition();
        if (cond == IR::Cond::AL)
            return false;
        if (A32::LocationDescriptor{ir.block.ConditionFailedLocation()} != ir.current_location)
            return true;
        if (thumb)
            return !ir.current_location.IT().IsInITBlock() || ir.current_location.IT().Cond() != cond;
        const auto palabra = cb->MemoryReadCode(pc);
        return !palabra || (*palabra >> 28) != static_cast<u32>(cond);
    }

    /// Las llamadas al sistema van solas: su bloque no se traduce.
    bool EsSvc(bool thumb, u32 pc) {
        const auto palabra = cb->MemoryReadCode(pc & ~3u);
        if (!palabra)
            return false;
        if (thumb)
            return ((*palabra >> ((pc & 2) * 8)) & 0xFF00) == 0xDF00;
        return (*palabra & 0x0F000000) == 0x0F000000;
    }

    A32::UserCallbacks* cb;
    u32 n = 0;
};

u32 UpperDe(const IR::LocationDescriptor& l) {
    return static_cast<u32>(A32::LocationDescriptor{l}.SetSingleStepping(false).UniqueHash() >> 32) & 0xFFFF;
}

Destino HazDestino(const IR::LocationDescriptor& l, const OpcionesA32& op) {
    Destino d;
    d.pc = A32::LocationDescriptor{l}.PC();
    d.upper = UpperDe(l) & (op.siempre_le ? ~2u : ~0u);
    return d;
}

constexpr u32 PosReg(size_t r) {
    return static_cast<u32>(offsetof(Estado, regs) / 4 + r);
}

struct Tramo {
    u32 desde = 0, hasta = 0;
    bool Toca(const Tramo& o) const { return desde < o.hasta && o.desde < hasta; }
};

Tramo TramoExt(A32::ExtReg r) {
    constexpr u32 base = offsetof(Estado, ext) / 4;
    const u32 n = static_cast<u32>(A32::RegNumber(r));
    if (A32::IsSingleExtReg(r))
        return {base + n, base + n + 1};
    if (A32::IsDoubleExtReg(r))
        return {base + n * 2, base + n * 2 + 2};
    return {base + n * 4, base + n * 4 + 4};
}

constexpr Tramo kTramoNzcv{offsetof(Estado, cpsr.a) / 4, offsetof(Estado, cpsr.a) / 4 + 1};
constexpr Tramo kTramoFpscr{offsetof(Estado, fpscr.a) / 4, offsetof(Estado, fpscr.a) / 4 + 1};

class Compactador {
public:
    Compactador(IR::Block& ir, Bloque& b, const OpcionesA32& op)
            : ir(ir), b(b), op(op) {}

    void Haz() {
        Numera();
        for (u32 i = 0; i < insts.size(); i++) {
            pos = i;
            Una(*insts[i]);
            for (u32 r : muere[i])
                libres.push_back(r);
        }
        Termina();
    }

    std::vector<Op> ops;
    std::vector<u32> consts;

private:
    IR::Block& ir;
    Bloque& b;
    const OpcionesA32& op;

    struct Info {
        u32 ultimo = 0;    ///< Última operación que lo lee.
        u32 lecturas = 0;  ///< Veces que se lee de verdad (sin contar las derivadas).
        s32 sitio = -1;
        s32 ranura = -1;
        u32 hechos = 0;
    };
    struct Escritura {
        u32 pos;
        Tramo t;
    };
    struct Lectura {
        u32 pos;
        u32 inst;
        Tramo t;
        bool directa;  ///< Quien use el valor lee el registro, no una copia.
    };

    std::vector<IR::Inst*> insts;
    std::vector<Info> info;
    std::vector<Escritura> escrituras;
    std::vector<Lectura> lecturas;
    std::vector<std::vector<u32>> muere;
    std::vector<u32> libres;
    std::vector<bool> hecha;  ///< SetRegister que ya hizo la propia operación.
    u32 ranuras = 0;
    u32 pos = 0;

    static bool EsDerivada(Opcode o) {
        return o == Opcode::GetCarryFromOp || o == Opcode::GetOverflowFromOp || o == Opcode::GetGEFromOp || o == Opcode::GetNZCVFromOp;
    }

    void Numera() {
        // Lo que se deriva de otra operación (acarreo, NZCV) se calcula antes
        // que ella: así el resultado puede ir directo al registro que lee.
        std::vector<IR::Inst*> orden;
        for (auto& inst : ir) {
            inst.SetName(0);
            orden.push_back(&inst);
        }
        for (IR::Inst* x : orden)
            if (EsDerivada(x->GetOpcode()) && !x->GetArg(0).IsImmediate())
                x->GetArg(0).GetInst()->SetName(1);
        for (size_t i = 0; i < orden.size(); i++) {
            IR::Inst* x = orden[i];
            if (EsDerivada(x->GetOpcode()) && !x->GetArg(0).IsImmediate())
                continue;
            if (x->GetName() == 1)
                for (size_t j = i + 1; j < orden.size(); j++)
                    if (EsDerivada(orden[j]->GetOpcode()) && !orden[j]->GetArg(0).IsImmediate() && orden[j]->GetArg(0).GetInst() == x)
                        insts.push_back(orden[j]);
            insts.push_back(x);
        }
        for (size_t i = 0; i < insts.size(); i++)
            insts[i]->SetName(static_cast<unsigned>(i));
        info.resize(insts.size());
        muere.resize(insts.size());
        hecha.resize(insts.size());
        for (u32 i = 0; i < insts.size(); i++) {
            const IR::Inst& inst = *insts[i];
            const Opcode o = inst.GetOpcode();
            const IR::Inst* de = &inst;
            if (EsDerivada(o) && !inst.GetArg(0).IsImmediate())
                de = inst.GetArg(0).GetInst();
            for (size_t k = 0; k < de->NumArgs(); k++) {
                const IR::Value v = de->GetArg(k);
                if (!v.IsImmediate() && !v.IsEmpty()) {
                    Info& x = info[v.GetInst()->GetName()];
                    x.ultimo = i;
                    x.lecturas++;
                }
            }
            switch (o) {
            case Opcode::A32SetRegister:
                escrituras.push_back({i, {PosReg(A32::RegNumber(inst.GetArg(0).GetA32RegRef())), PosReg(A32::RegNumber(inst.GetArg(0).GetA32RegRef())) + 1}});
                break;
            case Opcode::A32SetExtendedRegister32:
            case Opcode::A32SetExtendedRegister64:
            case Opcode::A32SetVector:
                escrituras.push_back({i, TramoExt(inst.GetArg(0).GetA32ExtRegRef())});
                break;
            case Opcode::A32BXWritePC:
                escrituras.push_back({i, {PosReg(15), PosReg(15) + 1}});
                break;
            case Opcode::A32GetRegister:
                lecturas.push_back({i, i, {PosReg(A32::RegNumber(inst.GetArg(0).GetA32RegRef())), PosReg(A32::RegNumber(inst.GetArg(0).GetA32RegRef())) + 1}, true});
                break;
            case Opcode::A32GetExtendedRegister32:
            case Opcode::A32GetExtendedRegister64:
            case Opcode::A32GetVector:
                lecturas.push_back({i, i, TramoExt(inst.GetArg(0).GetA32ExtRegRef()), true});
                break;
            case Opcode::A32SetCpsrNZ:
            case Opcode::A32SetCpsrNZC:
                lecturas.push_back({i, i, kTramoNzcv, false});
                escrituras.push_back({i, kTramoNzcv});
                break;
            case Opcode::A32SetCpsrNZCV:
            case Opcode::A32SetCpsrNZCVRaw:
            case Opcode::A32SetCpsrNZCVQ:
            case Opcode::A32SetCpsr:
                escrituras.push_back({i, kTramoNzcv});
                break;
            case Opcode::A32GetCFlag:
            case Opcode::A32GetCpsr:
            case Opcode::ConditionalSelect32:
            case Opcode::ConditionalSelect64:
            case Opcode::ConditionalSelectNZCV:
            case Opcode::A32CallSupervisor:
            case Opcode::A32ExceptionRaised:
                lecturas.push_back({i, i, kTramoNzcv, false});
                break;
            case Opcode::A32SetFpscrNZCV:
            case Opcode::A32SetFpscr:
                escrituras.push_back({i, kTramoFpscr});
                break;
            case Opcode::A32GetFpscrNZCV:
            case Opcode::A32GetFpscr:
                lecturas.push_back({i, i, kTramoFpscr, false});
                break;
            default:
                break;
            }
        }
    }

    u16 Pon(u32 cod, u32 d = 0, u32 a = 0, u32 bb = 0, u32 c = 0, u32 e = 0) {
        ops.push_back({static_cast<u16>(cod), static_cast<u16>(d), static_cast<u16>(a), static_cast<u16>(bb), static_cast<u16>(c), static_cast<u16>(e)});
        return static_cast<u16>(d);
    }

    u16 Const32(u32 v) {
        for (size_t i = 0; i < consts.size(); i++)
            if (consts[i] == v)
                return static_cast<u16>(kConstante | i);
        consts.push_back(v);
        return static_cast<u16>(kConstante | (consts.size() - 1));
    }

    u16 Const64(u64 v) {
        const u32 lo = static_cast<u32>(v), hi = static_cast<u32>(v >> 32);
        for (size_t i = 0; i + 1 < consts.size(); i++)
            if (consts[i] == lo && consts[i + 1] == hi)
                return static_cast<u16>(kConstante | i);
        consts.push_back(lo);
        consts.push_back(hi);
        return static_cast<u16>(kConstante | (consts.size() - 2));
    }

    u16 Const128Cero() {
        for (size_t i = 0; i + 3 < consts.size(); i++)
            if ((consts[i] | consts[i + 1] | consts[i + 2] | consts[i + 3]) == 0)
                return static_cast<u16>(kConstante | i);
        consts.insert(consts.end(), 4, 0);
        return static_cast<u16>(kConstante | (consts.size() - 4));
    }

    u16 Arg(const IR::Value& v) {
        if (v.IsEmpty())
            return Const32(0);
        if (!v.IsImmediate()) {
            const Info& x = info[v.GetInst()->GetName()];
            ASSERT(x.sitio >= 0);
            return static_cast<u16>(x.sitio);
        }
        switch (v.GetType()) {
        case IR::Type::U64:
            return Const64(v.GetU64());
        case IR::Type::CoprocInfo: {
            const auto c = v.GetCoprocInfo();
            u64 n;
            std::memcpy(&n, c.data(), 8);
            return Const64(n);
        }
        case IR::Type::NZCVFlags:
            return Const32(0);
        default:
            return Const32(static_cast<u32>(v.GetImmediateAsU64()));
        }
    }

    u32 NuevaRanura(u32 tam) {
        // Las tablas (32 bytes) piden dos seguidas: siempre nuevas.
        if (tam <= 16 && !libres.empty()) {
            const u32 r = libres.back();
            libres.pop_back();
            return r;
        }
        const u32 r = ranuras;
        ranuras += tam > 16 ? 2 : 1;
        ASSERT_MSG(ranuras <= kRanuras, "Sin ranuras para los valores del bloque");
        return r;
    }

    static u32 PosRanura(u32 r) {
        return static_cast<u32>(offsetof(Estado, ranuras) / 4 + r * 4);
    }

    /// ¿Puede la operación `i` escribir directamente en el registro de destino?
    s32 DirectoA(u32 i) {
        const Info& x = info[i];
        for (u32 j = i + 1; j <= x.ultimo && j < insts.size(); j++) {
            const IR::Inst& s = *insts[j];
            const Opcode o = s.GetOpcode();
            Tramo t;
            size_t arg = 1;
            if (o == Opcode::A32SetCpsrNZCV || o == Opcode::A32SetFpscrNZCV) {
                t = o == Opcode::A32SetCpsrNZCV ? kTramoNzcv : kTramoFpscr;
                arg = 0;
            } else if (o == Opcode::A32SetRegister) {
                const u32 r = PosReg(A32::RegNumber(s.GetArg(0).GetA32RegRef()));
                t = {r, r + 1};
            } else if (o == Opcode::A32SetExtendedRegister32 || o == Opcode::A32SetExtendedRegister64) {
                t = TramoExt(s.GetArg(0).GetA32ExtRegRef());
            } else if (o == Opcode::A32SetVector && A32::IsQuadExtReg(s.GetArg(0).GetA32ExtRegRef())) {
                t = TramoExt(s.GetArg(0).GetA32ExtRegRef());
            } else {
                continue;
            }
            const IR::Value v = s.GetArg(arg);
            if (v.IsImmediate() || v.IsEmpty() || v.GetInst() != insts[i])
                continue;
            bool bien = true;
            for (const Escritura& w : escrituras)
                if (w.pos != j && w.pos > i && w.pos <= std::max(j, x.ultimo) && w.t.Toca(t))
                    bien = false;
            for (const Lectura& l : lecturas) {
                if (!l.t.Toca(t))
                    continue;
                if (l.pos > i && l.pos < j)
                    bien = false;
                if (l.pos < i && l.directa && info[l.inst].ultimo > i && info[l.inst].ranura < 0)
                    bien = false;
            }
            if (!bien)
                continue;
            hecha[j] = true;
            return static_cast<s32>(t.desde);
        }
        return -1;
    }

    /// Sitio donde dejar el resultado de la operación en curso.
    u16 Destina(IR::Inst& inst, u32 tam, bool directo = true) {
        const u32 i = inst.GetName();
        Info& x = info[i];
        SueltaArgs(inst);
        if (directo) {
            const s32 s = DirectoA(i);
            if (s >= 0) {
                x.sitio = s;
                return static_cast<u16>(s);
            }
        }
        const u32 r = NuevaRanura(tam);
        x.ranura = static_cast<s32>(r);
        x.sitio = static_cast<s32>(PosRanura(r));
        if (tam <= 16)
            muere[std::max(x.ultimo, i)].push_back(r);
        return static_cast<u16>(x.sitio);
    }

    /// Las ranuras que se leen por última vez aquí ya valen para el resultado:
    /// todas las operaciones leen los operandos antes de escribir.
    void SueltaArgs(const IR::Inst&) {
        for (u32 r : muere[pos])
            libres.push_back(r);
        muere[pos].clear();
    }

    void Marca(u8 m) {
        b.banderas |= m;
    }

    static bool EsConst(const IR::Value& v, u64 n) {
        return v.IsImmediate() && !v.IsEmpty() && v.GetType() != IR::Type::NZCVFlags && v.GetImmediateAsU64() == n;
    }

    void Desplaza(IR::Inst& inst, u16 inmediato, u16 variable) {
        const u16 a = Arg(inst.GetArg(0));
        const IR::Value n = inst.GetArg(1);
        if (n.IsImmediate()) {
            u32 k = n.GetU8();
            if (inmediato == X_ROR_I)
                k &= 31;
            if (inmediato == X_ASR_I && k > 31)
                k = 31;
            if (k == 0) {
                Pon(X_MOV32, Destina(inst, 4), a);
            } else if (k > 31) {
                Pon(X_MOV32, Destina(inst, 4), Const32(0));
            } else {
                Pon(inmediato, Destina(inst, 4), a, k);
            }
        } else {
            const u16 bb = Arg(n);
            Pon(variable, Destina(inst, 4), a, bb);
        }
    }

    void Derivada(IR::Inst& inst) {
        const Opcode o = inst.GetOpcode();
        IR::Inst& p = *inst.GetArg(0).GetInst();
        const Opcode po = p.GetOpcode();
        u16 v[4]{};
        for (size_t k = 0; k < p.NumArgs(); k++)
            v[k] = Arg(p.GetArg(k));
        if (o == Opcode::GetNZCVFromOp && (po == Opcode::Add32 || po == Opcode::Sub32)) {
            const bool suma = po == Opcode::Add32;
            if (EsConst(p.GetArg(2), suma ? 0 : 1)) {
                Pon(suma ? X_NZCV_CMN : X_NZCV_CMP, Destina(inst, 4), v[0], v[1]);
            } else {
                Pon(suma ? X_NZCV_ADD : X_NZCV_SUB, Destina(inst, 4), v[0], v[1], v[2]);
            }
            return;
        }
        ASSERT_MSG(o != Opcode::GetNZCVFromOp, "NZCV de una operación que no se conoce");
        Pon(kOpDerivada + static_cast<u32>(po), Destina(inst, 4), v[0], v[1], v[2], v[3]);
    }

    void Memoria(IR::Inst& inst, u32 rapida, u32 lenta, bool escribe) {
        // La dirección «registro más constante» va dentro de la operación.
        const IR::Value dir = inst.GetArg(1);
        u16 a = Arg(dir);
        const u32 cod = op.memoria_directa ? rapida : lenta;
        if (!op.memoria_directa)
            Marca(BLOQUE_LLAMA);
        if (escribe) {
            const u16 v = Arg(inst.GetArg(2));
            Pon(cod, 0, a, v);
        } else {
            const u32 tam = rapida == X_LD64 ? 8 : 4;
            Pon(cod, Destina(inst, tam), a);
        }
    }

    void Una(IR::Inst& inst) {
        const Opcode o = inst.GetOpcode();
        const u32 i = inst.GetName();
        if (EsDerivada(o)) {
            if (inst.GetArg(0).IsImmediate()) {
                Pon(X_MOV32, Destina(inst, 4), Const32(0));
                return;
            }
            Derivada(inst);
            return;
        }
        switch (o) {
        case Opcode::Void:
        case Opcode::PushRSB:
        case Opcode::A32DataSynchronizationBarrier:
        case Opcode::A32DataMemoryBarrier:
            return;
        case Opcode::Identity:
            info[i].sitio = Arg(inst.GetArg(0));
            // La ranura del original no se suelta antes de tiempo: los pasos
            // de dynarmic no dejan identidades con lecturas pendientes.
            return;
        case Opcode::Breakpoint:
            return;
        case Opcode::CallHostFunction: {
            Marca(BLOQUE_LLAMA | BLOQUE_NO_TRADUCIBLE);
            u32 n = 0;
            u16 v[4]{};
            for (size_t k = 0; k < 4; k++) {
                if (inst.GetArg(k).IsEmpty())
                    break;
                v[k] = Arg(inst.GetArg(k));
                n++;
            }
            Pon(X_ANFITRION, n - 1, v[0], v[1], v[2], v[3]);
            return;
        }

        case Opcode::A32GetRegister:
        case Opcode::A32GetExtendedRegister32:
        case Opcode::A32GetExtendedRegister64:
        case Opcode::A32GetVector: {
            Tramo t;
            const bool vec = o == Opcode::A32GetVector;
            if (o == Opcode::A32GetRegister) {
                const u32 r = PosReg(A32::RegNumber(inst.GetArg(0).GetA32RegRef()));
                t = {r, r + 1};
            } else {
                t = TramoExt(inst.GetArg(0).GetA32ExtRegRef());
            }
            const u32 n = t.hasta - t.desde;
            if (vec && n == 2) {
                Pon(X_MOV64Z, Destina(inst, 16, false), t.desde);
                return;
            }
            bool vale = true;
            for (const Escritura& w : escrituras)
                if (w.pos > i && w.pos < info[i].ultimo && w.t.Toca(t))
                    vale = false;
            if (vale) {
                info[i].sitio = static_cast<s32>(t.desde);
                return;
            }
            Pon(n == 1 ? X_MOV32 : n == 2 ? X_MOV64 : X_MOV128, Destina(inst, 16, false), t.desde);
            return;
        }
        case Opcode::A32SetRegister:
            if (!hecha[i])
                Pon(X_MOV32, PosReg(A32::RegNumber(inst.GetArg(0).GetA32RegRef())), Arg(inst.GetArg(1)));
            return;
        case Opcode::A32SetExtendedRegister32:
            if (!hecha[i])
                Pon(X_MOV32, TramoExt(inst.GetArg(0).GetA32ExtRegRef()).desde, Arg(inst.GetArg(1)));
            return;
        case Opcode::A32SetExtendedRegister64:
            if (!hecha[i])
                Pon(X_MOV64, TramoExt(inst.GetArg(0).GetA32ExtRegRef()).desde, Arg(inst.GetArg(1)));
            return;
        case Opcode::A32SetVector:
            if (!hecha[i]) {
                const Tramo t = TramoExt(inst.GetArg(0).GetA32ExtRegRef());
                Pon(t.hasta - t.desde == 4 ? X_MOV128 : X_MOV64, t.desde, Arg(inst.GetArg(1)));
            }
            return;

        case Opcode::A32GetCpsr:
            Marca(BLOQUE_NO_TRADUCIBLE);
            Pon(X_LEE_CPSR, Destina(inst, 4));
            return;
        case Opcode::A32SetCpsr:
            Marca(BLOQUE_NO_TRADUCIBLE);
            Pon(X_PON_CPSR, 0, Arg(inst.GetArg(0)));
            return;
        case Opcode::A32SetCpsrNZCV:
            if (!hecha[i])
                Pon(X_MOV32, offsetof(Estado, cpsr.a) / 4, Arg(inst.GetArg(0)));
            return;
        case Opcode::A32SetCpsrNZCVRaw:
            Pon(X_PON_NZCV_CRUDO, offsetof(Estado, cpsr.a) / 4, Arg(inst.GetArg(0)));
            return;
        case Opcode::A32SetCpsrNZCVQ:
            Pon(X_PON_NZCVQ, 0, Arg(inst.GetArg(0)));
            return;
        case Opcode::A32SetCpsrNZ:
            Pon(X_PON_NZ, 0, Arg(inst.GetArg(0)));
            return;
        case Opcode::A32SetCpsrNZC: {
            const u16 nz = Arg(inst.GetArg(0));
            Pon(X_PON_NZC, 0, nz, Arg(inst.GetArg(1)));
            return;
        }
        case Opcode::A32GetCFlag:
            Pon(X_LEE_C, Destina(inst, 4));
            return;
        case Opcode::A32OrQFlag:
            Pon(X_O_Q, 0, Arg(inst.GetArg(0)));
            return;
        case Opcode::A32GetGEFlags:
            Pon(X_MOV32, Destina(inst, 4), offsetof(Estado, ge) / 4);
            return;
        case Opcode::A32SetGEFlags:
            Pon(X_MOV32, offsetof(Estado, ge) / 4, Arg(inst.GetArg(0)));
            return;
        case Opcode::A32SetGEFlagsCompressed:
            Pon(X_PON_GEC, 0, Arg(inst.GetArg(0)));
            return;
        case Opcode::A32SetCheckBit:
            Pon(X_MOV32, offsetof(Estado, comprueba) / 4, Arg(inst.GetArg(0)));
            return;
        case Opcode::A32BXWritePC:
            Pon(X_BX, 0, Arg(inst.GetArg(0)), UpperDe(ir.EndLocation()) & 0xFFFE);
            return;
        case Opcode::A32UpdateUpperLocationDescriptor:
            for (const IR::Inst* x : insts)
                if (x->GetOpcode() == Opcode::A32BXWritePC)
                    return;
            Pon(X_UPPER, UpperDe(ir.EndLocation()) & (op.siempre_le ? ~2u : ~0u));
            return;
        case Opcode::A32CallSupervisor:
            Marca(BLOQUE_LLAMA | BLOQUE_NO_TRADUCIBLE);
            Pon(X_SVC, 0, Arg(inst.GetArg(0)));
            return;
        case Opcode::A32ExceptionRaised: {
            Marca(BLOQUE_LLAMA | BLOQUE_NO_TRADUCIBLE);
            const u16 p = Arg(inst.GetArg(0));
            Pon(X_EXCEPCION, 0, p, Arg(inst.GetArg(1)));
            return;
        }
        case Opcode::A32InstructionSynchronizationBarrier:
            if (op.isb) {
                Marca(BLOQUE_LLAMA | BLOQUE_NO_TRADUCIBLE);
                Pon(X_ISB);
            }
            return;
        case Opcode::A32GetFpscr:
            Marca(BLOQUE_NO_TRADUCIBLE);
            Pon(X_LEE_FPSCR, Destina(inst, 4));
            return;
        case Opcode::A32SetFpscr:
            Marca(BLOQUE_NO_TRADUCIBLE);
            Pon(X_PON_FPSCR, 0, Arg(inst.GetArg(0)));
            return;
        case Opcode::A32GetFpscrNZCV:
            Pon(X_MOV32, Destina(inst, 4), offsetof(Estado, fpscr.a) / 4);
            return;
        case Opcode::A32SetFpscrNZCV:
            if (!hecha[i])
                Pon(X_MOV32, offsetof(Estado, fpscr.a) / 4, Arg(inst.GetArg(0)));
            return;

        case Opcode::GetNZFromOp: {
            const u16 a = Arg(inst.GetArg(0));
            const bool largo = !inst.GetArg(0).IsImmediate() ? inst.GetArg(0).GetInst()->GetType() == IR::Type::U64 : false;
            Pon(largo ? X_NZ64 : X_NZ, Destina(inst, 4), a);
            return;
        }
        case Opcode::NZCVFromPackedFlags:
            info[i].sitio = -1;
            Pon(X_PON_NZCV_CRUDO, Destina(inst, 4), Arg(inst.GetArg(0)));
            return;
        case Opcode::GetCFlagFromNZCV: {
            const u16 a = Arg(inst.GetArg(0));
            Pon(X_LSR_I, Destina(inst, 4), a, 29);
            ops.push_back({static_cast<u16>(Opcode::And32), static_cast<u16>(info[i].sitio), static_cast<u16>(info[i].sitio), Const32(1), 0, 0});
            return;
        }

        case Opcode::ConditionalSelect32:
        case Opcode::ConditionalSelectNZCV:
        case Opcode::ConditionalSelect64: {
            const u16 a = Arg(inst.GetArg(1)), c = Arg(inst.GetArg(2));
            const u32 cond = static_cast<u32>(inst.GetArg(0).GetCond());
            const bool largo = o == Opcode::ConditionalSelect64;
            Pon(largo ? X_ELIGE64 : X_ELIGE32, Destina(inst, largo ? 8 : 4), a, c, cond);
            return;
        }

        case Opcode::Add32:
        case Opcode::Sub32: {
            if (info[i].lecturas == 0)
                return;  // Solo se querían las marcas.
            const bool suma = o == Opcode::Add32;
            const u16 a = Arg(inst.GetArg(0)), bb = Arg(inst.GetArg(1));
            if (EsConst(inst.GetArg(2), suma ? 0 : 1)) {
                Pon(suma ? X_ADD : X_SUB, Destina(inst, 4), a, bb);
            } else {
                const u16 c = Arg(inst.GetArg(2));
                Pon(suma ? X_ADC : X_SBC, Destina(inst, 4), a, bb, c);
            }
            return;
        }
        case Opcode::LogicalShiftLeft32:
            if (info[i].lecturas)
                Desplaza(inst, X_LSL_I, X_LSL);
            return;
        case Opcode::LogicalShiftRight32:
            if (info[i].lecturas)
                Desplaza(inst, X_LSR_I, X_LSR);
            return;
        case Opcode::ArithmeticShiftRight32:
            if (info[i].lecturas)
                Desplaza(inst, X_ASR_I, X_ASR);
            return;
        case Opcode::RotateRight32:
            if (info[i].lecturas)
                Desplaza(inst, X_ROR_I, X_ROR);
            return;
        case Opcode::RotateRightExtended: {
            if (!info[i].lecturas)
                return;
            const u16 a = Arg(inst.GetArg(0)), c = Arg(inst.GetArg(1));
            Pon(X_RRX, Destina(inst, 4), a, c);
            return;
        }

        case Opcode::A32ReadMemory8:
            Memoria(inst, X_LD8, X_LDL8, false);
            return;
        case Opcode::A32ReadMemory16:
            Memoria(inst, X_LD16, X_LDL16, false);
            return;
        case Opcode::A32ReadMemory32:
            Memoria(inst, X_LD32, X_LDL32, false);
            return;
        case Opcode::A32ReadMemory64:
            Memoria(inst, X_LD64, X_LDL64, false);
            return;
        case Opcode::A32WriteMemory8:
            Memoria(inst, X_ST8, X_STL8, true);
            return;
        case Opcode::A32WriteMemory16:
            Memoria(inst, X_ST16, X_STL16, true);
            return;
        case Opcode::A32WriteMemory32:
            Memoria(inst, X_ST32, X_STL32, true);
            return;
        case Opcode::A32WriteMemory64:
            Memoria(inst, X_ST64, X_STL64, true);
            return;
        case Opcode::A32ClearExclusive:
            Pon(X_CLREX);
            return;
        case Opcode::A32ExclusiveReadMemory8:
        case Opcode::A32ExclusiveReadMemory16:
        case Opcode::A32ExclusiveReadMemory32:
        case Opcode::A32ExclusiveReadMemory64: {
            const u32 tam = 1u << (static_cast<u32>(o) - static_cast<u32>(Opcode::A32ExclusiveReadMemory8));
            if (!op.memoria_directa)
                Marca(BLOQUE_LLAMA);
            const u16 a = Arg(inst.GetArg(1));
            Pon(X_LDEX, Destina(inst, 8), a, tam);
            return;
        }
        case Opcode::A32ExclusiveWriteMemory8:
        case Opcode::A32ExclusiveWriteMemory16:
        case Opcode::A32ExclusiveWriteMemory32:
        case Opcode::A32ExclusiveWriteMemory64: {
            const u32 tam = 1u << (static_cast<u32>(o) - static_cast<u32>(Opcode::A32ExclusiveWriteMemory8));
            if (!op.memoria_directa)
                Marca(BLOQUE_LLAMA);
            const u16 a = Arg(inst.GetArg(1)), v = Arg(inst.GetArg(2));
            Pon(X_STEX, Destina(inst, 4), a, tam, v);
            return;
        }

        case Opcode::A32CoprocGetOneWord: {
            const int hilo = RegistroDeHilo(inst.GetArg(0).GetCoprocInfo());
            if (hilo) {
                Pon(X_MOV32, Destina(inst, 4), (hilo == 1 ? offsetof(Estado, tpidruro) : offsetof(Estado, tpidrurw)) / 4);
                return;
            }
            Marca(BLOQUE_LLAMA | BLOQUE_NO_TRADUCIBLE);
            const u16 a = Arg(inst.GetArg(0));
            Pon(X_COP_LEE1, Destina(inst, 4), a);
            return;
        }
        case Opcode::A32CoprocSendOneWord: {
            const int hilo = RegistroDeHilo(inst.GetArg(0).GetCoprocInfo());
            if (hilo) {
                Pon(X_MOV32, (hilo == 1 ? offsetof(Estado, tpidruro) : offsetof(Estado, tpidrurw)) / 4, Arg(inst.GetArg(1)));
                return;
            }
            [[fallthrough]];
        }
        case Opcode::A32CoprocInternalOperation:
        case Opcode::A32CoprocSendTwoWords:
        case Opcode::A32CoprocGetTwoWords:
        case Opcode::A32CoprocLoadWords:
        case Opcode::A32CoprocStoreWords: {
            Marca(BLOQUE_LLAMA | BLOQUE_NO_TRADUCIBLE);
            const u16 a = Arg(inst.GetArg(0));
            const u16 v1 = inst.NumArgs() > 1 ? Arg(inst.GetArg(1)) : u16(0);
            const u16 v2 = inst.NumArgs() > 2 ? Arg(inst.GetArg(2)) : u16(0);
            const u32 cod = o == Opcode::A32CoprocInternalOperation ? X_COP_INTERNA
                          : o == Opcode::A32CoprocSendOneWord       ? X_COP_PON1
                          : o == Opcode::A32CoprocSendTwoWords      ? X_COP_PON2
                          : o == Opcode::A32CoprocGetTwoWords       ? X_COP_LEE2
                          : o == Opcode::A32CoprocLoadWords         ? X_COP_CARGA
                                                                    : X_COP_GUARDA;
            Pon(cod, o == Opcode::A32CoprocGetTwoWords ? Destina(inst, 8) : 0, a, v1, v2);
            return;
        }

        case Opcode::ZeroVector:
            info[i].sitio = Const128Cero();
            return;

        case Opcode::VectorTable: {
            u16 v[4];
            for (size_t k = 0; k < 4; k++)
                v[k] = inst.GetArg(k).IsEmpty() ? u16(0xFFFF) : Arg(inst.GetArg(k));
            Pon(X_TABLA, Destina(inst, 32, false), v[0], v[1], v[2], v[3]);
            return;
        }
        case Opcode::VectorTableLookup64: {
            const IR::Inst& t = *inst.GetArg(1).GetInst();
            u32 n = 0;
            for (size_t k = 0; k < 4; k++)
                n += t.GetArg(k).IsEmpty() ? 0 : 1;
            const u16 a = Arg(inst.GetArg(0)), tb = Arg(inst.GetArg(1)), c = Arg(inst.GetArg(2));
            Pon(X_BUSCA64, Destina(inst, 8), a, tb, c, n * 8);
            return;
        }

        case Opcode::LeastSignificantWord: {
            // Los 32 bits de abajo de un valor de 64: basta con leerlos.
            const u16 a = Arg(inst.GetArg(0));
            Pon(X_MOV32, Destina(inst, 4), a);
            return;
        }

        default:
            break;
        }

        const u32 tam = TamDe(inst);
        if (tam == 0)
            ASSERT_MSG(false, "Operación sin ayuda: {}", IR::GetNameOf(o));
        if (info[i].lecturas == 0)
            return;
        u16 v[4]{};
        for (size_t k = 0; k < std::min<size_t>(inst.NumArgs(), 4); k++)
            v[k] = Arg(inst.GetArg(k));
        Pon(static_cast<u32>(o), Destina(inst, tam), v[0], v[1], v[2], v[3]);
    }

    static u32 TamDe(const IR::Inst& inst) {
        switch (inst.GetType()) {
        case IR::Type::U1:
        case IR::Type::U8:
        case IR::Type::U16:
        case IR::Type::U32:
        case IR::Type::NZCVFlags:
            return 4;
        case IR::Type::U64:
            return 8;
        case IR::Type::U128:
            return 16;
        default:
            return 0;
        }
    }

    void PonFinal(const IR::Terminal& t) {
        if (const auto* x = boost::get<IR::Term::LinkBlock>(&t)) {
            b.fin = FIN_SALTO;
            b.si = HazDestino(x->next, op);
        } else if (const auto* y = boost::get<IR::Term::LinkBlockFast>(&t)) {
            b.fin = FIN_SALTO;
            b.si = HazDestino(y->next, op);
        } else if (const auto* z = boost::get<IR::Term::If>(&t)) {
            b.fin = FIN_CONDICION;
            b.cond_final = static_cast<u8>(z->if_);
            b.si = HazDestino(boost::get<IR::Term::LinkBlock>(z->then_).next, op);
            b.no = HazDestino(boost::get<IR::Term::LinkBlock>(z->else_).next, op);
        } else if (const auto* w = boost::get<IR::Term::CheckBit>(&t)) {
            b.fin = FIN_COMPRUEBA;
            b.si = HazDestino(boost::get<IR::Term::LinkBlock>(w->then_).next, op);
            b.no = HazDestino(boost::get<IR::Term::LinkBlock>(w->else_).next, op);
        } else if (const auto* h = boost::get<IR::Term::CheckHalt>(&t)) {
            Marca(BLOQUE_LLAMA);
            PonFinal(h->else_);
        } else if (const auto* n = boost::get<IR::Term::Interpret>(&t)) {
            Marca(BLOQUE_LLAMA | BLOQUE_NO_TRADUCIBLE);
            b.fin = FIN_INTERPRETE;
            b.si = HazDestino(n->next, op);
        } else {
            b.fin = FIN_DINAMICO;
        }
    }

    void Termina() {
        const IR::Terminal t = ir.GetTerminal();
        PonFinal(t);
        if (ir.GetCondition() != IR::Cond::AL) {
            b.cond = static_cast<u8>(ir.GetCondition());
            b.falla = HazDestino(ir.ConditionFailedLocation(), op);
            b.n_falla = static_cast<u16>(ir.ConditionFailedCycleCount());
        }
        b.n_inst = static_cast<u16>(ir.CycleCount());
        const bool vuelve = boost::get<IR::Term::PopRSBHint>(&t) != nullptr;
        const IR::Inst* empuja = nullptr;
        for (const IR::Inst* x : insts)
            if (x->GetOpcode() == Opcode::PushRSB)
                empuja = x;
        if (vuelve && !empuja)
            Marca(BLOQUE_VUELTA);
        if (empuja && !(b.banderas & BLOQUE_NO_TRADUCIBLE) && !vuelve) {
            const A32::LocationDescriptor l{IR::LocationDescriptor{empuja->GetArg(0).GetU64()}};
            Marca(BLOQUE_LLAMADA);
            b.vuelta = l.PC() | (l.TFlag() ? 1 : 0);
        }
    }
};

}  // namespace

int RegistroDeHilo(const IR::Value::CoprocessorInfo& i) {
    if (i[0] == 15 && i[1] == 0 && i[2] == 0 && i[3] == 13 && i[4] == 0)
        return i[5] == 3 ? 1 : i[5] == 2 ? 2 : 0;
    return 0;
}

u32 Bloque::Bytes() const {
    return static_cast<u32>(sizeof(Bloque) + n_ops * sizeof(Op));
}

IR::Block Decodifica(u64 clave, A32::UserCallbacks* cb, const OpcionesA32& op, bool un_paso) {
    Lector lector{cb};
    A32::LocationDescriptor l{IR::LocationDescriptor{clave}};
    if (un_paso)
        l = l.SetSingleStepping(true);
    IR::Block ir = A32::Translate(l, &lector, {op.version, op.impredecible, op.avisos, op.wfi});
    Optimization::A32GetSetElimination(ir, {.convert_nz_to_nzc = true});
    Optimization::DeadCodeElimination(ir);
    Optimization::A32ConstantMemoryReads(ir, cb);
    Optimization::ConstantPropagation(ir);
    Optimization::DeadCodeElimination(ir);
    Optimization::IdentityRemovalPass(ir);
    return ir;
}

Bloque* Compacta(IR::Block& ir, u64 clave, const OpcionesA32& op) {
    Bloque b;
    b.clave = clave;
    b.fpscr = static_cast<u32>(clave >> 32) & 0xFFFF0000;
    Compactador c{ir, b, op};
    c.Haz();
    const u32 pc = static_cast<u32>(clave);
    b.tam = static_cast<u16>(std::clamp<s64>(s64(A32::LocationDescriptor{ir.EndLocation()}.PC()) - s64(pc), 2, 0xFFFF));

    // Una sola reserva de memoria: el bloque, las operaciones y las constantes.
    const size_t total = sizeof(Bloque) + c.ops.size() * sizeof(Op) + c.consts.size() * 4;
    char* p = static_cast<char*>(std::malloc(total));
    ASSERT_MSG(p, "Sin memoria para los bloques");
    b.n_ops = static_cast<u16>(c.ops.size());
    b.ops = reinterpret_cast<Op*>(p + sizeof(Bloque));
    b.consts = reinterpret_cast<const u32*>(p + sizeof(Bloque) + c.ops.size() * sizeof(Op));
    std::memcpy(p + sizeof(Bloque), c.ops.data(), c.ops.size() * sizeof(Op));
    std::memcpy(p + sizeof(Bloque) + c.ops.size() * sizeof(Op), c.consts.data(), c.consts.size() * 4);
    return new (p) Bloque(b);
}

void Libera(Bloque* b) {
    delete b->vistos;
    std::free(b);
}

}  // namespace Dynarmic::Backend::Wasm
