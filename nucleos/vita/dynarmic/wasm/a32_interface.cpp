/* PuchiEmulator: dynarmic en WebAssembly.
 * SPDX-License-Identifier: GPL-2.0-or-later
 *
 * Dynarmic::A32::Jit sobre el intérprete y el traductor de WebAssembly.
 *
 * Diferencias con los otros motores:
 *  - La caché de código es de todas las instancias con la misma memoria. Las
 *    invalidaciones se aplican al momento, también desde una llamada de vuelta,
 *    y no paran la ejecución (nunca se devuelve HaltReason::CacheInvalidation).
 *  - Run() vuelve con HaltReason::Presupuesto al gastar `puchi_presupuesto`.
 *  - TPIDRURO y TPIDRURW están en la instancia (Jit::SetTpidruro) y no se
 *    preguntan al coprocesador.
 */

#include <memory>

#include <mcl/assert.hpp>
#include <mcl/scope_exit.hpp>

#include "dynarmic/backend/wasm/espacio.h"
#include "dynarmic/backend/wasm/medidas.h"
#include "dynarmic/interface/A32/a32.h"

namespace Dynarmic::A32 {

using namespace Backend::Wasm;

struct Jit::Impl {
    Impl(Jit* jit, UserConfig c)
            : jit(jit), conf(std::move(c)), espacio(Espacio::De(conf)) {
        est.cb = conf.callbacks;
        est.conf = &conf;
        est.ejecutando = &jit->is_executing;
        espacio.Registra(&est);
    }

    ~Impl() {
        espacio.Olvida(&est);
    }

    HaltReason Run() {
        ASSERT(!jit->is_executing);
        if (est.halto) {
            const u32 h = est.halto;
            est.halto = 0;
            return static_cast<HaltReason>(h);
        }
        if (puchi_presupuesto <= 0)
            return HaltReason::Presupuesto;
        jit->is_executing = true;
        SCOPE_EXIT {
            jit->is_executing = false;
        };
        return static_cast<HaltReason>(Ejecuta(est, espacio));
    }

    HaltReason Step() {
        ASSERT(!jit->is_executing);
        jit->is_executing = true;
        SCOPE_EXIT {
            jit->is_executing = false;
        };
        Paso(est, espacio);
        const u32 h = est.halto;
        est.halto = 0;
        return static_cast<HaltReason>(h) | HaltReason::Step;
    }

    Jit* jit;
    const UserConfig conf;
    Espacio& espacio;
    Estado est;
};

Jit::Jit(UserConfig conf)
        : impl(std::make_unique<Impl>(this, std::move(conf))) {}

Jit::~Jit() = default;

HaltReason Jit::Run() {
    return impl->Run();
}

HaltReason Jit::Step() {
    return impl->Step();
}

void Jit::ClearCache() {
    impl->espacio.Vacia();
}

void Jit::InvalidateCacheRange(std::uint32_t start_address, std::size_t length) {
    impl->espacio.Invalida(start_address, length);
}

void Jit::Reset() {
    ASSERT(!is_executing);
    Estado& e = impl->est;
    A32::UserCallbacks* const cb = e.cb;
    const A32::UserConfig* const conf = e.conf;
    e = {};
    e.cb = cb;
    e.conf = conf;
    e.ejecutando = &is_executing;
}

void Jit::HaltExecution(HaltReason hr) {
    impl->est.halto = impl->est.halto | static_cast<u32>(hr);
}

void Jit::ClearHalt(HaltReason hr) {
    impl->est.halto = impl->est.halto & ~static_cast<u32>(hr);
}

std::array<std::uint32_t, 16>& Jit::Regs() {
    return impl->est.regs;
}

const std::array<std::uint32_t, 16>& Jit::Regs() const {
    return impl->est.regs;
}

std::array<std::uint32_t, 64>& Jit::ExtRegs() {
    return impl->est.ext;
}

const std::array<std::uint32_t, 64>& Jit::ExtRegs() const {
    return impl->est.ext;
}

std::uint32_t Jit::Cpsr() const {
    return impl->est.Cpsr();
}

void Jit::SetCpsr(std::uint32_t value) {
    impl->est.PonCpsr(value);
}

std::uint32_t Jit::Fpscr() const {
    return impl->est.Fpscr();
}

void Jit::SetFpscr(std::uint32_t value) {
    impl->est.PonFpscr(value);
}

void Jit::ClearExclusiveState() {
    impl->est.ex_tam = 0;
}

std::uint32_t Jit::Tpidruro() const {
    return impl->est.tpidruro;
}

void Jit::SetTpidruro(std::uint32_t value) {
    impl->est.tpidruro = value;
}

std::uint32_t Jit::Tpidrurw() const {
    return impl->est.tpidrurw;
}

void Jit::SetTpidrurw(std::uint32_t value) {
    impl->est.tpidrurw = value;
}

void Jit::DumpDisassembly() const {}

std::vector<std::string> Jit::Disassemble() const {
    return {};
}

}  // namespace Dynarmic::A32
