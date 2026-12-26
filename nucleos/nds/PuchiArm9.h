// PuchiEmulator: traductor del ARM9 de la Nintendo DS a WebAssembly, sobre el intérprete de melonDS (GPLv3)
#pragma once
#include "types.h"

class ARMv5;

namespace PuchiArm9
{
// Memoria «física» de la que puede salir código: RAM principal, ITCM y BIOS, una detrás de otra
const u32 kItcm = 0x1000000, kBios = kItcm + 0x8000, kFin = kBios + 0x1000;

extern bool Activo;
extern u8 Paginas[kFin >> 12];  // regiones que hay en cada página
extern u16 Lineas[kFin >> 4];   // y en cada 16 bytes: los datos de al lado no molestan
extern u8* Marcas;              // por cada dos bytes: veces que se ha llegado ahí, o lo de abajo
// Desde kMedio, ya está traducido: a mitad de un bloque, un bloque por el que solo se entra con la función lenta o
// una entrada de la rápida. kNunca: no se traduce
const u8 kNunca = 252, kMedio = 253, kDentro = 254, kEntrada = 255;

void Empieza(ARMv5* cpu);       // al principio de cada tramo: tablas al día y traducir lo pendiente
bool Entra(ARMv5* cpu);         // ejecuta código traducido desde donde está el procesador, si lo hay. No si toca interpretar una instrucción
void Cuenta(ARMv5* cpu);        // se acaba de llegar aquí con un salto (o no se ha tomado uno condicional)
void Cambia(u32 fisica);        // se ha escrito donde hay código traducido
void Sucio();                   // han cambiado los tiempos de la memoria o el sitio de las TCM
void Vacia();                   // se tira todo
void Repasa();                  // se ha cargado un estado: se queda lo que sigue igual
void Pon(int ajuste, int valor);
double Medida(int i);
#ifdef PUCHI_DIAG
void Fria(ARMv5* cpu);
void Tramo(ARMv5* cpu);
void PasoDe(ARMv5* cpu);
#endif

inline void Escrito(u32 dir, u32 mascara)
{
    if (Lineas[(dir & mascara) >> 4]) Cambia(dir & mascara);
}
inline void EscritoItcm(u32 dir)
{
    const u32 f = kItcm + (dir & 0x7FFF);
    if (Lineas[f >> 4]) Cambia(f);
}
}
