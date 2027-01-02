/* PuchiEmulator: dynarmic en WebAssembly.
 * SPDX-License-Identifier: GPL-2.0-or-later
 */

#include "dynarmic/backend/wasm/espacio.h"

#include <algorithm>
#include <cstring>

#include "dynarmic/backend/wasm/medidas.h"

namespace Dynarmic::Backend::Wasm {

Espacio& Espacio::De(const A32::UserConfig& conf) {
    static std::vector<std::unique_ptr<Espacio>> todos;
    OpcionesA32 op;
    op.version = conf.arch_version;
    op.impredecible = conf.define_unpredictable_behaviour;
    op.avisos = conf.hook_hint_instructions && !puchi_ajustes_arm[PUCHI_ARM_AVISOS_NOP];
    op.wfi = conf.hook_hint_instructions;
    op.isb = conf.hook_isb;
    op.siempre_le = conf.always_little_endian;
    op.memoria_directa = conf.fastmem_pointer.has_value();
    u8* mem = conf.fastmem_pointer ? reinterpret_cast<u8*>(*conf.fastmem_pointer) : nullptr;
    for (auto& e : todos)
        if (e->op == op && e->mem == mem && e->mascara == conf.fastmem_mask)
            return *e;
    auto e = std::make_unique<Espacio>();
    e->op = op;
    e->mem = mem;
    e->mascara = conf.fastmem_mask;
    todos.push_back(std::move(e));
    return *todos.back();
}

Bloque* Espacio::BuscaLento(u64 clave, A32::UserCallbacks* cb) {
    Bloque* b;
    const auto it = bloques.find(clave);
    if (it != bloques.end()) {
        b = it->second;
    } else {
        IR::Block ir = Decodifica(clave, cb, op, false);
        b = Compacta(ir, clave, op);
        bloques.emplace(clave, b);
        const u32 pc = b->Pc();
        for (u32 p = pc >> 12; p <= (pc + b->tam - 1) >> 12; p++) {
            paginas[p].push_back(b);
            con_codigo[p >> 5] |= 1u << (p & 31);
        }
        puchi_medidas_arm.bloques++;
        puchi_medidas_arm.bloquesVivos++;
        puchi_medidas_arm.bytesBloques += b->Bytes();
        // Dos páginas: el trampolín entero tiene que estar en la misma.
        if (puchi_importa && puchi_directa && mem && puchi_ajustes_arm[PUCHI_ARM_DIRECTAS] && puchi_ajustes_arm[PUCHI_ARM_TRADUCTOR] && b->Upper() == 0 && (pc & 0xFFF) <= 0xFF4) {
            u32 p[3];
            std::memcpy(p, mem + (pc & mascara), sizeof p);
            if (p[0] == 0xEF000000 && (p[1] == 0xE1A0F00E || p[1] == 0xE12FFF1E) && puchi_directa(p[2])) {
                b->banderas |= BLOQUE_DIRECTO;
                b->fn = static_cast<u32>(reinterpret_cast<std::uintptr_t>(&Importa));
                b->entrada = 0;
                b->tam = 12;  // Si cambia cualquiera de las tres palabras, deja de valer.
                PonSalto(b);
            }
        }
    }
    rapida[Indice(clave)] = b;
    return b;
}

Salto* Espacio::Saltos(u32 modo) {
    auto& t = saltos[modo & kModoFpscr];
    if (!t) {
        t = std::make_unique<Salto[]>(kSaltos);
        // Ninguna dirección es ~0 con el bit de Thumb y alineada.
        for (u32 i = 0; i < kSaltos; i++)
            t[i] = {0xFFFFFFFE, 0};
    }
    return t.get();
}

void Espacio::PonSalto(const Bloque* b) {
    if (b->Upper() > 1 || b->entrada > 255)
        return;
    const u32 pc = b->Pc() | b->Upper();
    if (pc == 1)
        return;  // Es lo que devuelve una región que deja el estado escrito.
    Saltos(static_cast<u32>(b->clave >> 32))[IndiceSalto(pc)] = {pc, b->fn | (b->entrada << 24)};
}

void Espacio::QuitaSalto(const Bloque* b) {
    const u32 pc = b->Pc() | b->Upper();
    Salto& s = Saltos(static_cast<u32>(b->clave >> 32))[IndiceSalto(pc)];
    if (s.pc == pc)
        s = {0xFFFFFFFE, 0};
}

void Espacio::QuitaRegion(Region* r) {
    for (Bloque* b : r->entradas) {
        if (b->fn == r->fn) {
            QuitaSalto(b);
            b->fn = 0;
            b->veces = 0;
            b->banderas &= ~BLOQUE_PEDIDO;
        }
    }
    for (Bloque* b : r->miembros) {
        b->banderas &= ~BLOQUE_DENTRO;
        auto [i, f] = de_bloque.equal_range(b);
        while (i != f)
            i = i->second == r ? de_bloque.erase(i) : std::next(i);
    }
    SueltaFuncion(r->fn, r->modulo);
    puchi_medidas_arm.regionesVivas--;
    puchi_medidas_arm.regionesInvalidadas++;
    regiones.erase(r);
}

void Espacio::Quita(Bloque* b) {
    std::vector<Region*> suyas;
    for (auto [i, f] = de_bloque.equal_range(b); i != f; ++i)
        if (std::find(suyas.begin(), suyas.end(), i->second) == suyas.end())
            suyas.push_back(i->second);
    for (Region* r : suyas)
        QuitaRegion(r);
    if (b->banderas & BLOQUE_DIRECTO) {
        QuitaSalto(b);
        b->fn = 0;
    }
    if (rapida[Indice(b->clave)] == b)
        rapida[Indice(b->clave)] = nullptr;
    bloques.erase(b->clave);
    cola.erase(std::remove(cola.begin(), cola.end(), b), cola.end());
    b->banderas |= BLOQUE_MUERTO;
    muertos.push_back(b);
    bytes_muertos += b->Bytes();
    puchi_medidas_arm.bloquesVivos--;
    puchi_medidas_arm.bytesBloques -= b->Bytes();
    puchi_medidas_arm.bloquesInvalidados++;
}

void Espacio::Invalida(u32 desde, u64 largo) {
    if (largo == 0)
        return;
    const u32 hasta = static_cast<u32>(std::min<u64>(u64(desde) + largo - 1, 0xFFFFFFFF));
    bool algo = false;
    for (u32 p = desde >> 12; p <= hasta >> 12; p++) {
        if (con_codigo[p >> 5] == 0) {
            p |= 31;
            continue;
        }
        if (!((con_codigo[p >> 5] >> (p & 31)) & 1))
            continue;
        const auto it = paginas.find(p);
        if (it == paginas.end())
            continue;
        // Los bloques de esta página que toca el rango. Uno puede estar en dos.
        std::vector<Bloque*> fuera;
        auto& lista = it->second;
        for (size_t i = 0; i < lista.size();) {
            Bloque* b = lista[i];
            const bool muerto = (b->banderas & BLOQUE_MUERTO) != 0;
            if (muerto || (b->Pc() <= hasta && b->Pc() + (b->tam - 1) >= desde)) {
                if (!muerto)
                    fuera.push_back(b);
                lista[i] = lista.back();
                lista.pop_back();
            } else {
                i++;
            }
        }
        if (lista.empty()) {
            paginas.erase(it);
            con_codigo[p >> 5] &= ~(1u << (p & 31));
        }
        for (Bloque* b : fuera)
            Quita(b);
        algo = algo || !fuera.empty();
    }
    if (algo) {
        puchi_medidas_arm.invalidaciones++;
        if (bytes_muertos > (1u << 20))
            Barre();
    }
}

void Espacio::Vacia() {
    std::vector<Bloque*> todos;
    todos.reserve(bloques.size());
    for (const auto& [c, b] : bloques)
        todos.push_back(b);
    for (Bloque* b : todos)
        Quita(b);
    paginas.clear();
    std::fill(con_codigo.begin(), con_codigo.end(), 0);
    puchi_medidas_arm.invalidaciones++;
    Barre();
}

/// Libera los bloques quitados. Nadie puede quedarse con su dirección: ni los
/// saltos de los que siguen vivos, ni las listas por página, ni el intérprete
/// de una instancia que esté dentro de una llamada de vuelta.
void Espacio::Barre() {
    puchi_medidas_arm.limpiezas++;
    const auto muerto = [](const Bloque* b) { return b && (b->banderas & BLOQUE_MUERTO); };
    for (const auto& [c, b] : bloques) {
        if (muerto(b->si.b))
            b->si.b = nullptr;
        if (muerto(b->no.b))
            b->no.b = nullptr;
        if (muerto(b->falla.b))
            b->falla.b = nullptr;
    }
    for (auto& [p, lista] : paginas)
        lista.erase(std::remove_if(lista.begin(), lista.end(), muerto), lista.end());
    std::vector<Bloque*> quedan;
    bytes_muertos = 0;
    for (Bloque* b : muertos) {
        const bool en_uso = std::any_of(estados.begin(), estados.end(), [b](const Estado* e) { return e->actual == b; });
        if (en_uso) {
            // Sus saltos podrían llevar a otro que sí se libera.
            b->si.b = b->no.b = b->falla.b = nullptr;
            quedan.push_back(b);
            bytes_muertos += b->Bytes();
        } else {
            Libera(b);
        }
    }
    muertos = std::move(quedan);
}

void Espacio::Registra(Estado* e) {
    estados.push_back(e);
}

void Espacio::Olvida(Estado* e) {
    estados.erase(std::remove(estados.begin(), estados.end(), e), estados.end());
}

void Espacio::Pon(std::unique_ptr<Region> r) {
    Region* p = r.get();
    for (Bloque* b : r->miembros) {
        bool ya = false;
        for (auto [i, f] = de_bloque.equal_range(b); i != f; ++i)
            ya = ya || i->second == p;
        if (!ya)
            de_bloque.emplace(b, p);
    }
    puchi_medidas_arm.regiones++;
    puchi_medidas_arm.regionesVivas++;
    regiones.emplace(p, std::move(r));
}

}  // namespace Dynarmic::Backend::Wasm
