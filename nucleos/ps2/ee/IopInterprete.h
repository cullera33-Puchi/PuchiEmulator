#pragma once
#include "MIPS.h"

//PuchiEmulator: intérprete del procesador secundario de la PS2 (IOP). Play! compilaba cada bloque la primera vez que se
//ejecutaba, en su propio módulo de WebAssembly, aunque no se volviera a usar: al entrar en una zona nueva son cientos, y
//con Safari ocupado optimizando el resto, cada uno espera su turno. Desde la v0.102.0, un bloque empieza aquí y solo se
//compila cuando se ha repetido
namespace PuchiIop
{
	//Veces que se interpreta un bloque antes de compilarlo; 0, compilar siempre
	extern uint32 g_umbral;
	//Para el registro
	extern uint32 g_interpretados, g_compilados;
	//Si todas las instrucciones del bloque [ini, fin] las hace el intérprete
	bool Vale(CMIPS&, uint32 ini, uint32 fin);
	void Ejecuta(CMIPS&, uint32 ini, uint32 fin);
}
