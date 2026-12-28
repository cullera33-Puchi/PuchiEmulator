//PuchiEmulator: traductor propio de la VU1 (v0.97.0). Play! traduce los microprogramas bloque a bloque, con los
//registros en memoria y las tuberías (Q, P y banderas) resueltas mientras se ejecuta. Aquí cada microprograma es un
//módulo de WebAssembly entero, con los registros en variables locales y los tiempos resueltos al traducir
#pragma once
#include <cstdint>

class CMIPS;
struct MIPSSTATE;

namespace PuchiVu
{
	struct Medidas
	{
		uint32_t unidades = 0;		//microprogramas traducidos
		uint32_t programas = 0;		//ejecutados aquí
		uint32_t deVu0 = 0;			//de la VU0, ejecutados aquí (v0.148.0)
		uint32_t grandes = 0;		//los que ni recortados caben en el nivel rápido de Safari (v0.163.0)
		uint32_t cortados = 0;		//veces que se ha pasado de un trozo a otro de un programa demasiado grande (v0.165.0)
		uint32_t mayor = 0;			//bytes del más grande
		uint32_t dePlay = 0;		//los que hace Play!
		uint32_t saltos = 0;		//salidas a destinos sin traducir de saltos por registro
		uint32_t pares = 0;			//parejas de instrucciones traducidas
		uint32_t cortes = 0;		//sumas que se redondean hacia cero
		double kb = 0, ms = 0, msModulos = 0;
	};
	extern Medidas g_medidas;
	extern bool g_activo;
	extern bool g_deVu0;		//también los de la VU0
	//Tras Ejecuta: si no es 0, el programa de la VU0 se ha parado a esperar una señal del procesador; dónde sigue, con el bit
	//0 puesto (v0.169.0)
	extern uint32_t g_enEspera;
	extern bool g_exacto;	//para comparar con Play!: máximos y mínimos con su orden de los ceros
	extern uint32_t g_tope;
	//Lo que quita trabajo a los microprogramas (v0.138.0), cada cosa con su interruptor, para comparar: 90, las banderas de
	//recorte y MAC, los máximos y las divisiones; 91, los registros que se escriben a trozos; 92, las direcciones; 93, los
	//infinitos que no pueden salir; 94, la entrada y la salida
	void Ajusta(int clave, int valor);
	//ha cambiado la memoria de microprogramas
	void Cambia(int cual);
	//El juego tiene código que lee las banderas de la VU0 con el procesador principal: las MAC o, con `estado`, todas
	void LeenBanderas(bool estado);
	void Reinicia();
	//Ejecuta el microprograma. Devuelve si lo ha hecho; si no, que lo haga Play! desde el principio
	bool Ejecuta(int cual, CMIPS& ctx, const uint8_t* micro, uint32_t tamMicro, uint32_t pc, uint32_t top, uint32_t itop, bool* terminado, uint32_t& ciclos, MIPSSTATE* en = nullptr);
	const char* PorQueNo(uint32_t pc);
}
