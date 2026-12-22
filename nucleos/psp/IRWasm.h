// PuchiEmulator: traductor del código intermedio (IR) de PPSSPP a WebAssembly (GPLv2 o posterior, como PPSSPP)
#pragma once
#if defined(__EMSCRIPTEN__)
#include <unordered_map>
#include <unordered_set>
#include <vector>
#include "Core/MIPS/IR/IRJit.h"

struct PuchiMedidas
{
	u32 regiones;		// traducidas desde que se abrió
	u32 vivas;			// las que hay ahora
	u32 bloques, instrucciones;	// bloques e instrucciones intermedias traducidos
	u32 invalidadas;	// bloques traducidos que el juego ha cambiado
	u32 modulos, kb;	// módulos de WebAssembly y lo que ocupan
	double ms;			// tiempo traduciendo y compilando
	u32 entradas;		// entradas en código traducido
	u32 interpretados;	// entradas en el intérprete
	u32 vaciados;		// veces que se ha empezado de cero
};
extern PuchiMedidas puchiMedidas;
// Ajustes: 0 traducir, 1 veces que se interpreta antes de traducir, 2 bloques por región
extern int puchiAjustes[8];

namespace MIPSComp
{
struct Region;

// El intérprete avisa de un bloque que se repite
void puchiCaliente(const IRInst *inst, const IRInst *deLaArena);

class IRWasmJit : public IRInterpreterJit
{
public:
	IRWasmJit(MIPSState *mipsState);
	~IRWasmJit();
	void RunLoopUntil(u64 globalticks) override;
	void RunDowncount() override;
	void ClearCache() override;

protected:
	CompileResult CompileTargetBlock(int num, const std::vector<IRInst> &instructions) override;
	void InvalidateTargetBlock(int num) override;

private:
	static constexpr u32 NO_TRADUCIR = 0xFFFF;
	void tramo();
	void traducir();
	void contar(int num);
	void quitar(Region *r, bool restaurar);
	void quitarTodas();
	void enterrar();

	std::vector<u16> ciclos_;	// por número de bloque, los de su primera instrucción
	std::unordered_set<Region *> regiones_;
	std::unordered_map<int, std::vector<Region *>> porBloque_;
	std::unordered_map<u32, u32> tiradas_;	// veces que se ha tirado lo traducido de una dirección
	std::vector<Region *> muertas_;
	bool dentro_ = false;	// hay una región en marcha
	int espera_ = 0;
};
}
#endif
