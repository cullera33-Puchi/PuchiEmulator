// Hilos cooperativos sobre un solo hilo del navegador, con las pilas de JSPI, y reloj virtual
#pragma once
#include <cstddef>
#include <cstdint>

// Nanosegundos de la consola desde que se abrió
uint64_t pv_reloj();
// Trabajo hecho por el procesador emulado: adelanta el reloj
void pv_gastar(uint64_t ns);
// Deja paso a los demás hilos que estén listos
void pv_ceder();
void pv_dormir_hasta(uint64_t ns);
// Zonas de memoria que son de cada hilo («thread_local» en un solo hilo es una variable global)
void pv_local_de_hilo(void *zona, size_t bytes);
int pv_hilo_actual();
void pv_nombre_hilo(const char *nombre);
// Lo que hace cada hilo, para el registro
void pv_volcar_hilos();
struct PvCuentas { uint64_t cambios, saltos_reloj; int vivos, maximo; };
extern PvCuentas pv_cuentas;
