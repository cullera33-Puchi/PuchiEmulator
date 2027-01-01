/* PuchiEmulator: lo que Play! llama del traductor propio del EE (EeDespacho.cpp y EeTraductor.cpp). */
#pragma once

#include <cstdint>
#include <vector>

class CEeExecutor;
class CMIPS;

namespace PuchiEe
{
	//Se lee al arrancar el juego y no se cambia con él en marcha
	extern bool g_activo;

	void Inicia(CEeExecutor&, CMIPS&, uint8_t* ram);
	//La BIOS imitada y a quién preguntar si hay una interrupción pendiente (CSubSystem)
	void PonConsola(const uint8_t* bios, bool (*pendiente)(void*), void* consola);
	//Un microprograma de la VU0 (VCALLMS) o una llamada al sistema en su sitio, sin salir de lo traducido (v0.112.0).
	//Devuelve falso si no la hace, y entonces la región sale con la excepción puesta
	void PonEnSuSitio(bool (*hace)(void*, bool sistema));
	//Un programa de la VU0 se ha parado a esperar una señal (v0.169.0): `hace` lo sigue cuando el juego cambia uno de sus
	//registros enteros con CTC2. AvisaCtc2 devuelve si es la primera vez: hay que salir de la región, que se tradujo sin aviso
	void PonSenal(bool (*hace)(void*));
	bool AvisaCtc2();
	extern bool g_vu0Espera;
	//Se han acabado los ciclos de la porción en medio de una región (v0.116.0): `hace` recibe los que quedan (0 o menos),
	//avanza la consola y devuelve los de la siguiente, o 0 si hay que salir (INT32_MIN, si no ha hecho nada)
	void PonPorcion(int32_t (*hace)(void*, int32_t), void* de);
	int Ejecuta(int ciclos);
	void Empieza();	//al empezar cada campo
	void Reinicia();
	//Código de Play! (bloques que no hace el traductor), para saber qué palabras de la memoria son código
	void Marca(uint32_t ini, uint32_t fin);
	//Si en [ini, fin) hay código traducido o preparado
	bool HayCodigo(uint32_t ini, uint32_t fin);
	//Quita lo traducido que toca [ini, fin)
	void Limpia(uint32_t ini, uint32_t fin);
	//Una página protegida en la que se escribe mucho sin tocar código: si ya no tiene código vivo
	void PaginasCambian(uint32_t desde, uint32_t hasta);	//se protegen o se sueltan páginas de la RAM
	bool PaginaSuelta(uint32_t pagina);

	//Lo que se ha aprendido del código del juego (v0.115.0): qué bloques son entrada de una región, a qué memoria acceden y
	//a dónde van sus saltos. La app lo guarda entre sesiones. Pone: antes de arrancar. Saca: en el hilo del procesador
	void PonAprendido(const uint8_t* datos, uint32_t bytes);
	void SacaAprendido();	//en g_sacado
	extern std::vector<uint8_t> g_sacado;
	//Con la memoria del juego recién cargada de un estado: traduce de una vez lo que ya se sabe que se usa, lo más usado
	//primero y como mucho durante esos milisegundos
	void Adelanta(double ms);

	//Ajustes, antes de arrancar el juego: 20, activado; el resto, en EeTraductor.h (Opciones)
	void Ajusta(int cual, int valor);
	struct Medidas
	{
		uint32_t bloques = 0, bloquesPlay = 0, regiones = 0, regionesVivas = 0, instrTraducidas = 0;
		double kbCodigo = 0;
		uint32_t invalidadas = 0, reactivadas = 0, fallidas = 0, modulos = 0, sabidos = 0, adelantadas = 0, sinSitio = 0, sigueSinSitio = 0, fallos = 0, rehechas = 0, copias = 0;
		uint64_t entradas = 0, interpretadas = 0, deRegiones = 0, dePlay = 0, enRegiones = 0, porciones = 0, dentro = 0;
		double msTraducir = 0, msModulos = 0;	//los de crear los módulos, incluidos en los primeros
	};
	extern Medidas g_medidas;
}
