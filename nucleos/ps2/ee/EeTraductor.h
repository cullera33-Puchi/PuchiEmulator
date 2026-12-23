/* PuchiEmulator: bloques y regiones del traductor propio del EE. */
#pragma once

#include <memory>
#include <vector>
#include "EeComun.h"
#include "EePuente.h"

namespace PuchiEe
{
	struct Ins
	{
		u16 id;
		u8 hueco;	//1 en el hueco de un salto
		u8 visto;	//a qué memoria ha accedido (VISTO_*), para que la región mire primero esa
		u32 op;
	};

	enum : u8 { VISTO_RAM = 1, VISTO_SPR = 2, VISTO_OTRA = 4 };

	enum Tipo : u8
	{
		T_NORMAL,
		T_PLAY,		//lo hace Play! con su traducción
		T_ESPERA,	//bucle de espera: el procesador queda inactivo al acabarlo
		T_EXACTO,	//con ADD.S y SUB.S exactas (GameConfig.xml): uno normal con otras instrucciones (PreparaBloque)
	};

	struct Region;

	//Un bloque como los de Play!: hasta un salto con su hueco, SYSCALL, ERET o VCALLMS
	struct Bloque
	{
		u32 ini = 0;		//dirección física
		u32 virt = 0;		//la del programa
		u32 n = 0;		//instrucciones
		u32 finEspera = 0;	//una espera de dos bloques: hasta dónde llega el segundo
		Tipo tipo = T_NORMAL;
		bool enCola = false;
		s16 salto = -1;		//posición del salto, si acaba en uno con hueco
		u32 usos = 0;
		u32 casilla = 0;	//función de su región en la tabla de funciones, si es entrada de una
		Region* region = nullptr;
		std::unique_ptr<Ins[]> ins;
		//Destinos vistos en un salto por registro (tablas de casos), para la región
		u32 destinos[6] = {};
		u8 cuantosDestinos = 0;

		u32 Fin() const { return ini + n * 4; }
		//Hasta dónde depende de lo que hay en la memoria
		u32 Alcance() const { return finEspera ? finEspera : Fin(); }
	};

	struct Region
	{
		u32 entrada = 0;	//dirección física
		u32 virt = 0;
		u32 casilla = 0;
		u32 modulo = 0;
		bool viva = true;
		u32 instrucciones = 0;
		std::vector<std::pair<u32, u32>> tramos;	//código que cubre, [ini, fin) físicas
		u64 suma = 0;		//de sus instrucciones, para volver a darla por buena
	};

	//Ajustes, para medir y comprobar
	struct Opciones
	{
		bool regiones = true;
		u32 exacto = 0;	//para comparar con Play!: 1, los decimales con el mismo redondeo en cada paso; 2, mira los ciclos al acabar cada bloque
		u32 umbral = 200;	//ejecuciones en el intérprete antes de traducir
		u32 maxInstrucciones = 2000;
		bool redondeo = true;
		bool comparar = false;	//banco de pruebas
		bool banderas = false;	//calcular las banderas de la unidad vectorial desde el principio, las lea el juego o no
		bool presupuesto = true;	//traducir poco a poco, para no parar el juego
	};
	extern Opciones g_opciones;

#ifdef PUCHI_EE_COMPARA
	struct Diario { u8* p; u8 b[16]; };
	extern std::vector<Diario> g_diario;
	extern bool g_diarioActivo, g_diarioLento;
	extern u32 g_comparar;
#endif

	extern CMIPS* g_ctx;
	extern u8* g_ram;
	constexpr u32 TAM_RAM = 32 << 20;

	//El bloque que empieza en una dirección física de la RAM (se prepara si no estaba)
	Bloque* BuscaBloque(u32 fisica);
	Bloque* PreparaBloque(u32 virt);
	//Traduce la región que empieza en el bloque. Nulo si no se puede
	Region* TraduceRegion(Bloque&);
	//Los ciclos con los que sale una región que no puede seguir: una excepción o un cambio en el código
	constexpr s32 CORTE = 0x40000000;
	inline s32 Corta(s32 ciclos) { return ciclos > -0x20000000 ? ciclos - CORTE : ciclos; }
	//La función de una dirección en la tabla de WebAssembly (se crea si no la tenía)
	u32 CasillaDe(u32 virt);
	//Quita de la tabla de funciones lo que ya no se usa
	void SueltaRegion(Region&);
	void ReiniciaTraductor();
	void SinCambios();
}
