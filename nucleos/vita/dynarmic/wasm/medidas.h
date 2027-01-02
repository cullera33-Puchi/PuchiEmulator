/* PuchiEmulator: dynarmic en WebAssembly.
 * SPDX-License-Identifier: GPL-2.0-or-later
 *
 * Presupuesto de instrucciones, contadores y ajustes. Todo son datos globales
 * sin adornos para leerlos desde JavaScript o desde el emulador.
 */

#pragma once

#include <cstdint>

namespace Dynarmic::A32 {
struct UserCallbacks;
}

/// Contadores desde el arranque (o desde la última vez que se pusieron a cero).
struct PuchiMedidasArm {
    std::uint64_t instrInterprete;      ///< Instrucciones del juego en el intérprete.
    std::uint64_t instrTraducido;       ///< Y en código traducido.
    double msTraducir;                  ///< Tiempo en generar, compilar e instanciar regiones.
    double msInterprete;                ///< Solo con PUCHI_ARM_MEDIR_TIEMPOS puesto.
    double msTraducido;                 ///< Lo mismo.
    std::uint32_t regiones;             ///< Regiones traducidas.
    std::uint32_t regionesVivas;        ///< Las que siguen puestas.
    std::uint32_t modulos;              ///< Módulos de WebAssembly creados.
    std::uint32_t bytesWasm;            ///< Bytes de WebAssembly generados.
    std::uint32_t instrRegiones;        ///< Instrucciones del juego dentro de las regiones traducidas.
    std::uint32_t entradas;             ///< Veces que se ha entrado en código traducido.
    std::uint32_t entradasInterprete;   ///< Veces que se ha pasado al intérprete.
    std::uint32_t bloques;              ///< Bloques decodificados.
    std::uint32_t bloquesVivos;         ///< Bloques decodificados que siguen en memoria.
    std::uint32_t bytesBloques;         ///< Memoria que ocupan.
    std::uint32_t invalidaciones;       ///< Avisos de código cambiado que quitaron algo.
    std::uint32_t bloquesInvalidados;
    std::uint32_t regionesInvalidadas;
    std::uint32_t fallosTraducir;       ///< Regiones que el motor no ha querido compilar.
    std::uint32_t opsConAyuda;          ///< Operaciones traducidas como llamada a C++.
    std::uint32_t limpiezas;            ///< Veces que se ha liberado memoria de bloques quitados.
    double msModulos;                   ///< De msTraducir, lo que tarda el motor en compilar e instanciar.
    std::uint32_t directas;             ///< Llamadas a la consola hechas sin salir del código traducido.
};

enum PuchiAjusteArm {
    PUCHI_ARM_TRADUCTOR = 0,      ///< 1, traducir lo que más se ejecuta; 0, todo en el intérprete.
    PUCHI_ARM_UMBRAL = 1,         ///< Ejecuciones de un bloque antes de traducirlo.
    PUCHI_ARM_MAX_BLOQUES = 2,    ///< Bloques por región.
    PUCHI_ARM_MAX_INSTR = 3,      ///< Instrucciones del juego por región.
    PUCHI_ARM_EN_LINEA = 4,       ///< Funciones pequeñas dentro de la región que las llama: máximo de bloques; 0, ninguna.
    PUCHI_ARM_MARGEN = 5,         ///< Bytes de margen a cada lado de la memoria del juego (ver config.h).
    PUCHI_ARM_PASO_EXACTO = 6,    ///< VRECPS y VRSQRTS: 1, con un solo redondeo (como dynarmic); 0, con dos, como el Cortex-A9.
    PUCHI_ARM_AVISOS_NOP = 7,     ///< PLD, PLI, YIELD, SEV y WFE no hacen nada, aunque la configuración pida avisar. WFI avisa siempre.
    PUCHI_ARM_MEDIR_TIEMPOS = 8,  ///< Medir el tiempo en el intérprete y en lo traducido (cuesta algo).
    PUCHI_ARM_LOTE = 9,           ///< Regiones por módulo como mucho.
    PUCHI_ARM_MIN_VECES = 10,     ///< Veces que tiene que haberse visto un bloque para entrar en la región de otro.
    PUCHI_ARM_NAN_FIJO = 11,      ///< Deja los NaN con el valor por defecto, para comparar en las pruebas.
    PUCHI_ARM_HONDO = 12,         ///< KB de pila para las llamadas anidadas entre regiones, contando por lo alto; 0, siempre se vuelve al bucle de C++.
    PUCHI_ARM_ESPERA = 13,        ///< Ejecuciones de más que espera un bloque pedido a que se junten otros en el mismo módulo.
    PUCHI_ARM_DIRECTAS = 14,      ///< Las llamadas a la consola que no esperan (puchi_directa), sin salir del código traducido.
    PUCHI_ARM_NUM_AJUSTES = 16,
};

/// Llamadas directas a la consola. Un programa llama a sus funciones por un
/// trampolín de ARM: SVC #0, MOV PC, LR y el número de la función. Si `puchi_directa`
/// dice que esa función no espera a nada, el trampolín es una función más de la
/// tabla de saltos y `puchi_importa` la hace con el PC detrás del SVC. Lo que
/// quede de presupuesto lo deja puesto; con false, hay que volver a quien llamó a
/// Jit::Run, y ya ha pedido parar. Con `para` no llama a nada: deja el presupuesto
/// a cero, sin contarlo como gastado, para volver también. Nulas, todas salen por CallSVC.
extern bool (*puchi_directa)(std::uint32_t funcion);
extern bool (*puchi_importa)(Dynarmic::A32::UserCallbacks* cb, bool para);

extern "C" {
/// Instrucciones que quedan antes de volver con HaltReason::Presupuesto.
extern int puchi_presupuesto;
extern PuchiMedidasArm puchi_medidas_arm;
extern int puchi_ajustes_arm[PUCHI_ARM_NUM_AJUSTES];
}
