//Medir sin que medir cueste (v0.138.0): leer la hora es una llamada a JavaScript, y en el iPhone se iban unos 0,3 ms por campo
//en leerla. Se mide una vez de cada tantas, por tantas, y sin contar lo que tarda la propia lectura. Al azar, porque las partes
//se turnan siempre igual y con una de cada 64 seguidas podía tocar siempre a la misma
#pragma once

#include <emscripten.h>
#include "Types.h"

extern uint32 g_puchiReloj;     //Una vez de cada `g_puchiReloj` + 1, que tiene que ser una potencia de dos
extern double g_puchiCosteReloj; //ms de una lectura (PS2VM.cpp)

inline bool PuchiToca(uint32& vez)
{
	vez = vez * 1664525 + 1013904223;
	return ((vez >> 16) & g_puchiReloj) == 0;
}

struct PuchiMedida
{
	explicit PuchiMedida(uint32& vez)
	    : m_mide(PuchiToca(vez))
	    , m_inicio(m_mide ? emscripten_get_now() : 0)
	{
	}
	//ms desde que se creó, ya multiplicados; 0 si esta vez no toca
	double Acaba() const
	{
		return m_mide ? (emscripten_get_now() - m_inicio - g_puchiCosteReloj) * (g_puchiReloj + 1) : 0;
	}
	bool m_mide;
	double m_inicio;
};
