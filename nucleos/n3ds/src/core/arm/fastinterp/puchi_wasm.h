// PuchiEmulator: traductor de ARM11 a WebAssembly sobre el intérprete FastInterp de Azahar (GPLv2 o posterior)
#pragma once

#include <array>
#include <memory>
#include <unordered_map>
#include <unordered_set>
#include <vector>
#ifdef __wasm_simd128__
#include <wasm_simd128.h>
#endif
#include "common/common_types.h"
#include "core/arm/fastinterp/fastinterp_types.h"

namespace Memory {
class MemorySystem;
struct PageTable;
} // namespace Memory

struct PuchiMedidas3ds {
    u32 regiones = 0, vivas = 0, bloques = 0, instrucciones = 0, invalidadas = 0, modulos = 0, kb = 0;
    u32 entradas = 0, interpretados = 0, vaciados = 0, pasos = 0, vectores = 0, rechazados = 0, salidas = 0, rehechas = 0, vueltas = 0;
    u32 deAntes = 0, deAntesUsadas = 0; // de la vez anterior (v0.202.0): las que se han puesto y las que han servido
    double ms = 0, mTicksTraducido = 0, mTicksInterprete = 0;
};
extern PuchiMedidas3ds puchiMedidas;
extern int puchiAjustes[16];
extern double puchiPresupuesto; // ms que quedan en este fotograma para traducir (v0.200.0)
// Cuándo se entró por última vez en cada región, por su sitio en la tabla de funciones (v0.188.0)
extern std::vector<u32> puchiUsos;
extern u32 puchiAhora;
// La instrucción en la que se ha dejado una región porque su acceso no va a la memoria corriente, o 0 (v0.190.0)
extern u32 puchiSalida;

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
    // Las regiones que se tradujeron juntas van en un módulo de WebAssembly, y Safari no suelta su código hasta que no queda ninguna
    struct Modulo {
        u32 kb = 0;
        u32 vivas = 0;
    };
    struct Region {
        std::shared_ptr<Modulo> modulo;
        u32 casilla;
        u32 primera = 0;
        std::vector<u32> entradas;             // claves
        std::vector<u32> numeros;              // de cada entrada, el bloque de la función
        std::vector<u8> codigo;                // lo que había en `rangos` al traducirla
        std::vector<std::pair<u32, u32>> rangos; // de código, para invalidar
        std::vector<std::unique_ptr<BasicBlock>> pasos;
        std::unique_ptr<u32[]> tabla;
        std::vector<u32> paginas; // las que toca, sin repetir
        u32 sitio = 0;            // en `regiones`
        double nacida = 0;        // cuándo se tradujo (ms)
        // Para guardarla entre sesiones (v0.202.0): su función y dónde lleva direcciones que cambian de una vez a otra (0, la
        // tabla; n, el paso n - 1)
        std::vector<u8> cuerpo;
        std::vector<std::pair<u32, u32>> arreglos;
        u32 tamTabla = 0; // en palabras
        bool deAntes = false;
    };
    // La tabla de los saltos entre regiones (v0.202.0): se mira unas 15.000 veces por fotograma, así que lo que cuenta es que quepa
    // en la caché. Ocho bytes por entrada y las claves cercanas, juntas. Cuatro sitios para cada clave, que se miran a la vez
    // (v0.218.0): con dos, en un combate de Super Smash Bros. muchas se echaban unas a otras
    static constexpr u32 TAM = 1 << 14;
    struct alignas(32) Rapida {
        u32 claves[4] = {0xFFFFFFFF, 0xFFFFFFFF, 0xFFFFFFFF, 0xFFFFFFFF};
        u32 juntos[4] = {}; // la casilla y, en los doce bits de abajo, el número de la entrada; 0, no está traducida
    };
    std::shared_ptr<Memory::PageTable> tablaPaginas;
    std::vector<Rapida> rapida;
    std::unordered_map<u32, Entrada> todas;
    // Por página, para que invalidar unos pocos bytes no recorra todo (v0.94.1): los módulos .cro invalidan de 4 en 4
    // bytes al colocarse, y con miles de bloques cada uno costaba más de un milisegundo
    std::unordered_map<u32, std::vector<Region*>> porPagina;
    std::unordered_map<u32, std::unordered_set<u32>> vistos; // principios de bloque ya ejecutados
    bool visto(u32 k) const {
        const auto it = vistos.find(k >> 12);
        return it != vistos.end() && it->second.count(k);
    }
    void ver(u32 k) {
        vistos[k >> 12].insert(k);
        if (!reserva.empty())
            recuperar(k);
    }
    // Lo que se quita porque el juego descarga o cambia ese código (v0.199.0) se guarda aquí, por cada una de sus entradas. Si
    // la memoria vuelve a tener lo mismo cuando se ejecuta, vale otra vez: un juego que va y viene entre menús y partida
    // carga los mismos módulos en el mismo sitio
    // De todos los procesos (v0.200.0), porque al cargar un estado se hacen de nuevo: así su código tampoco se traduce otra vez
    static std::vector<std::unique_ptr<Region>> guardadas;
    static std::unordered_map<u32, std::vector<Region*>> reserva;
    static void guardar(std::unique_ptr<Region> r);
    bool recuperar(u32 k);
    static std::unique_ptr<Region> sacar(Region& r);
    static void olvidar(std::size_t cuantas);
    std::unordered_map<u32, u32> tiradas;
    std::unordered_map<u32, u32> veces;
    std::vector<std::unique_ptr<Region>> regiones;
    std::vector<u32> calientes;
    // Cambia cuando se tira todo por no pasar del tope: cada núcleo tira entonces los bloques de su intérprete, que
    // si no, ya pasaron de la cuenta y no volverían a traducirse
    u32 generacion = 0;
    bool lleno() const;
    void quitar(Region& r, bool conReserva = false);

    PuchiEspacio();
    ~PuchiEspacio();
    static u32 hueco(u32 clave) {
        return ((clave >> 2) ^ (clave >> 15)) & (TAM / 4 - 1);
    }
    // La casilla y el número de esa clave, juntos; 0, si no está traducida
    u32 rapido(u32 clave) {
        Rapida& r = rapida[hueco(clave)];
#ifdef __wasm_simd128__
        if (const u32 m = wasm_i32x4_bitmask(wasm_i32x4_eq(wasm_v128_load(r.claves), wasm_i32x4_splat(clave))))
            return r.juntos[__builtin_ctz(m)];
#else
        for (u32 i = 0; i < 4; i++)
            if (r.claves[i] == clave)
                return r.juntos[i];
#endif
        return buscarLento(clave, r);
    }
    u32 buscarLento(u32 clave, Rapida& r);
    void olvidaRapida(u32 clave);
    const Entrada* buscar(u32 clave) {
        const u32 j = rapido(clave);
        encontrada = Entrada{clave, j >> 12, j & 0xFFF};
        return j ? &encontrada : nullptr;
    }
    Entrada encontrada{};
    // Adónde van los saltos por registro que no son vueltas de función
    void anotarSalto(const BasicBlock& b, u32 clave);
    std::unordered_map<u32, std::array<u32, 4>> destinos; // por la dirección siguiente a la del salto
    void invalidar(u32 desde, u32 largo);
    void vaciar(bool conReserva = false);
    // Al llenarse (v0.188.0), quita lo que lleva más tiempo sin usarse hasta dejar libre el 40 %
    // Dice si ha quitado algo de lo que estaba en uso
    bool aligerar();
    static void soltar(Region& r);
    void traducir(ARM_FastInterp& cpu);
    bool pequena(ARM_FastInterp& cpu, u32 k);
    void enterrar();
    static std::vector<u32> muertas;
    std::unordered_set<u32> movil; // páginas en las que alguna vez se ha cargado o descargado código
    void salida(u32 k);
    std::unordered_map<u32, u32> salidas;
    std::unordered_set<u32> lentas; // las que llevan la llamada dentro
    std::unordered_set<u32> cabezas; // la primera de varios accesos con la misma base
    std::unordered_map<u32, u8> nivelJunta;
};

std::shared_ptr<PuchiEspacio> PuchiEspacioDe(const std::shared_ptr<Memory::PageTable>& tabla);
// Lo traducido de la vez anterior que ya está compilado, a la reserva (v0.202.0). Una vez por fotograma
void PuchiRecogerCodigo();
void PuchiMemoria(Memory::MemorySystem* memoria);
} // namespace Core::FastInterp
