/* PuchiEmulator: dynarmic en WebAssembly.
 * SPDX-License-Identifier: GPL-2.0-or-later
 */

#include "dynarmic/backend/wasm/medidas.h"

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
    8,      // regiones por módulo
    2,      // veces vistas
};
}
