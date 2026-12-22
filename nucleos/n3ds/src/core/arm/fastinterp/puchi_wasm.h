// PuchiEmulator: traductor de ARM11 a WebAssembly sobre el intérprete FastInterp de Azahar (GPLv2 o posterior)
#pragma once

#include <array>
#include <memory>
#include <unordered_map>
#include <unordered_set>
#include <vector>
#include "common/common_types.h"
#include "core/arm/fastinterp/fastinterp_types.h"

namespace Memory {
class MemorySystem;
struct PageTable;
} // namespace Memory

struct PuchiMedidas3ds {
    u32 regiones = 0, vivas = 0, bloques = 0, instrucciones = 0, invalidadas = 0, modulos = 0, kb = 0;
    u32 entradas = 0, interpretados = 0, vaciados = 0, pasos = 0, vectores = 0, rechazados = 0;
    double ms = 0, mTicksTraducido = 0, mTicksInterprete = 0;
};
extern PuchiMedidas3ds puchiMedidas;
extern int puchiAjustes[16];

namespace Core::FastInterp {
class ARM_FastInterp;

struct PuchiInstr {
    DecodedInst d;
    u32 pc;
    u32 tuberia; // lo que vale r15 si la instrucción lo lee
};

struct PuchiBloque {
    u32 clave = 0; // dirección, con el bit 0 en Thumb
    std::vector<PuchiInstr> ins;
    u32 siguiente = 0; // clave de lo que viene detrás
    u32 ticks = 0;
};

// Las regiones traducidas de una tabla de páginas (un proceso), que comparten los núcleos de la consola
struct PuchiEspacio {
    struct Entrada {
        u32 clave;
        u32 casilla;
        u32 numero;
    };
    struct Region {
        u32 casilla;
        std::vector<u32> entradas;             // claves
        std::vector<std::pair<u32, u32>> rangos; // de código, para invalidar
        std::vector<std::unique_ptr<BasicBlock>> pasos;
        std::unique_ptr<u32[]> tabla;
    };
    static constexpr u32 TAM = 1 << 14;
    std::shared_ptr<Memory::PageTable> tablaPaginas;
    std::vector<Entrada> rapida;
    std::unordered_map<u32, Entrada> todas;
    std::unordered_set<u32> vistos; // principios de bloque ya ejecutados
    std::unordered_map<u32, u32> tiradas;
    std::unordered_map<u32, u32> veces;
    std::vector<std::unique_ptr<Region>> regiones;
    std::vector<u32> calientes;
    std::vector<bool> conCodigo; // páginas con algo de lo anterior

    PuchiEspacio();
    ~PuchiEspacio();
    static u32 hueco(u32 clave) {
        return ((clave >> 1) ^ (clave >> 13)) & (TAM - 1);
    }
    const Entrada* buscar(u32 clave) {
        Entrada& e = rapida[hueco(clave)];
        if (e.clave == clave)
            return e.casilla ? &e : nullptr;
        return buscarLento(clave, e);
    }
    const Entrada* buscarLento(u32 clave, Entrada& hueco);
    // Adónde van los saltos por registro que no son vueltas de función
    void anotarSalto(const BasicBlock& b, u32 clave);
    std::unordered_map<u32, std::array<u32, 4>> destinos; // por la dirección siguiente a la del salto
    void invalidar(u32 desde, u32 largo);
    void vaciar();
    void traducir(ARM_FastInterp& cpu);
    void enterrar();
    std::vector<u32> muertas;
};

std::shared_ptr<PuchiEspacio> PuchiEspacioDe(const std::shared_ptr<Memory::PageTable>& tabla);
void PuchiMemoria(Memory::MemorySystem* memoria);
} // namespace Core::FastInterp
