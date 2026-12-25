#pragma once
#include "MIPS.h"

//PuchiEmulator (v0.138.0): traductor propio del procesador secundario de la PS2 (IOP) a WebAssembly, por regiones. Hasta ahora,
//cada bloque que se repetía era un módulo de WebAssembly (unos mil por juego, y crear uno cuesta de 0,5 a 1,6 ms en el
//iPhone) y el bucle de Play! pasaba de uno a otro. Los bloques del IOP son de cuatro o cinco instrucciones: casi todo el
//tiempo se iba en ese paso. Aquí, el código que más se usa va en regiones de hasta MAX_BLOQUES bloques, varias en cada módulo,
//y lo demás se interpreta (IopInterprete.h).
//
//Cada bloque hace lo mismo que el de Play!, con los mismos ciclos, y acaba donde el suyo: ahí se mira si se han acabado los
//ciclos. Los registros se escriben siempre en el estado del procesador, así que se puede salir en cualquier sitio; las
//variables solo ahorran volver a leerlos. Lo que no está en la RAM (los registros de los aparatos) sale de la región y lo hace
//el intérprete, que acaba el bloque
namespace PuchiIop
{
	//ps2_ajuste 70: con regiones; 71: veces que se usa un bloque antes de traducirlo. Y las porciones que se espera a
	//que haya más, para no hacer un módulo por cada uno (hay unas 1.800 por campo)
	extern bool g_regiones;
	extern uint32 g_calor, g_paciencia;
	//Los KB de WebAssembly que puede haber a la vez
	extern uint32 g_topeKb;
#ifdef PUCHI_EE_COMPARA
	extern uint32 g_rompe;
#endif

	//Y lo que hay alrededor (v0.138.0), en el parche de Play!. 72: el reposo, sin pasar por el procesador (CSubSystem::
	//PuchiReposo); 73: el módulo de cada llamada, apuntado (CIopBios::HandleException); 74: los contadores, solo cuando
	//alguno llega a su tope o el juego los mira (CRootCounters::PuchiPasa), y con 2 más, los atajos del sonido (Iop_SpuBase.cpp)
	extern bool g_reposo, g_llamadas, g_contadores, g_sonido;

	struct Medidas
	{
		uint32 regiones, vivas, modulos, reusadas, kb, instrucciones;
		double ms;
		uint32 entradas, interpretados;
	};
	extern Medidas g_medidas;

	//Sigue desde el PC hasta que haya una excepción (o se acaben los ciclos). false: el bloque del PC lo tiene que hacer Play!
	bool Corre(CMIPS&);
	//El código de [ini, fin] ha cambiado o puede cambiar
	void Olvida(uint32 ini, uint32 fin);
	//Una consola nueva
	void Vacia();
}
