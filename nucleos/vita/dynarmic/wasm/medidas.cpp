/* PuchiEmulator: dynarmic en WebAssembly.
 * SPDX-License-Identifier: GPL-2.0-or-later
 */

#include "dynarmic/backend/wasm/medidas.h"

bool (*puchi_directa)(std::uint32_t) = nullptr;
bool (*puchi_importa)(Dynarmic::A32::UserCallbacks*, bool) = nullptr;

extern "C" {
int puchi_presupuesto = 0;
PuchiMedidasArm puchi_medidas_arm{};
int puchi_ajustes_arm[PUCHI_ARM_NUM_AJUSTES] = {
    1,      // traductor
    100,    // umbral
    64,     // bloques por región
    1200,   // instrucciones por región
    24,     // bloques de una función en línea
    65536,  // margen
    0,      // paso exacto
    1,      // avisos sin efecto
    0,      // medir tiempos
    1,      // regiones por módulo: juntar varias no ha salido a cuenta
    2,      // veces vistas
    0,      // NaN fijo
    64,     // KB para llamadas anidadas
    32,     // espera
    1,      // llamadas directas a la consola
};
}
