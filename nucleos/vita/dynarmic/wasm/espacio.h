/* PuchiEmulator: dynarmic en WebAssembly.
 * SPDX-License-Identifier: GPL-2.0-or-later
 *
 * Caché de código compartida. Hay una instancia de Jit por hilo del juego y
 * todas ejecutan el mismo programa sobre la misma memoria: los bloques y lo
 * traducido son de todas.
 */

#pragma once

#include <map>
#include <memory>
#include <unordered_map>
#include <vector>

#include <mcl/stdint.hpp>
#include <tsl/robin_map.h>

#include "dynarmic/backend/wasm/bloque.h"
#include "dynarmic/interface/A32/config.h"

namespace Dynarmic::Backend::Wasm {

/// Función de WebAssembly con varios bloques y sus entradas.
struct Region {
    u32 fn = 0;
    u32 modulo = 0;
    std::vector<Bloque*> miembros;
    std::vector<Bloque*> entradas;
};

/// Entrada de la tabla de saltos: de la dirección (con el bit de Thumb) a la
/// función traducida, con la entrada en los 8 bits de arriba.
struct Salto {
    u32 pc;
    u32 fn;
};

class Espacio {
public:
    /// El espacio de una configuración; lo crea si no existe.
    static Espacio& De(const A32::UserConfig& conf);

    /// Bloque de esa posición, decodificado si hace falta.
    Bloque* Busca(u64 clave, A32::UserCallbacks* cb) {
        Bloque* b = rapida[Indice(clave)];
        if (b && b->clave == clave) [[likely]]
            return b;
        return BuscaLento(clave, cb);
    }

    /// Solo si ya está decodificado.
    Bloque* Mira(u64 clave) const {
        const auto it = bloques.find(clave);
        return it == bloques.end() ? nullptr : it->second;
    }

    void Invalida(u32 desde, u64 largo);
    void Vacia();

    void Registra(Estado* e);
    void Olvida(Estado* e);

    /// Pone una región traducida.
    void Pon(std::unique_ptr<Region> r);

    /// Tabla de saltos de un modo del FPSCR. Vale siempre: no se mueve.
    Salto* Saltos(u32 modo);

    static constexpr u32 kSaltos = 1u << 14;
    static u32 IndiceSalto(u32 pc) { return ((pc >> 1) ^ (pc >> 14)) & (kSaltos - 1); }

    /// Apunta en su tabla un bloque traducido.
    void PonSalto(const Bloque* b);

    /// Memoria del juego: `mem + (dir & mascara)`. Nula, por funciones de vuelta.
    u8* mem = nullptr;
    u32 mascara = 0xFFFFFFFF;
    OpcionesA32 op;

    /// Bloques que esperan al traductor.
    std::vector<Bloque*> cola;

private:
    static constexpr u32 kRapida = 1u << 13;

    static u32 Indice(u64 clave) {
        const u32 pc = static_cast<u32>(clave);
        return ((pc >> 1) ^ (pc >> 14)) & (kRapida - 1);
    }

    Bloque* BuscaLento(u64 clave, A32::UserCallbacks* cb);
    void Quita(Bloque* b);
    void QuitaRegion(Region* r);
    void Barre();

    void QuitaSalto(const Bloque* b);

    std::map<u32, std::unique_ptr<Salto[]>> saltos;
    std::vector<Bloque*> rapida = std::vector<Bloque*>(kRapida, nullptr);
    tsl::robin_map<u64, Bloque*> bloques;
    std::unordered_map<u32, std::vector<Bloque*>> paginas;
    std::vector<u32> con_codigo = std::vector<u32>((1u << 20) / 32, 0);
    std::unordered_multimap<const Bloque*, Region*> de_bloque;
    std::unordered_map<Region*, std::unique_ptr<Region>> regiones;
    std::vector<Estado*> estados;
    std::vector<Bloque*> muertos;
    size_t bytes_muertos = 0;
};

/// Ejecuta hasta que alguien pida parar o se acabe el presupuesto. Devuelve los
/// motivos de Dynarmic::HaltReason.
u32 Ejecuta(Estado& e, Espacio& esp);

/// Hace la llamada a la consola del trampolín en el que está el PC y vuelve a
/// quien la pidió. Con la forma de una función traducida: devuelve el siguiente PC.
u32 Importa(Estado* e, u32);

/// Una instrucción.
void Paso(Estado& e, Espacio& esp);

/// Traduce lo que haya en la cola. Vacío si no se compila para WebAssembly.
void TraduceCola(Espacio& esp, A32::UserCallbacks* cb);

/// Libera la función de una región.
void SueltaFuncion(u32 fn, u32 modulo);

}  // namespace Dynarmic::Backend::Wasm
