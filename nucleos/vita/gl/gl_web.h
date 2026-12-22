#pragma once
#include <cstddef>
#include <cstdint>

struct PvGlCuentas {
    uint64_t dibujos = 0, bytes = 0, texturas = 0, lecturas = 0, copias = 0, preguntas = 0, sombreadores = 0, completados = 0;
    bool volcar = false;
};
extern PvGlCuentas pv_gl;
extern "C" {
void *pv_gl_funcion(const char *nombre);
// En la biblioteca de JavaScript: WebGL lee un búfer con getBufferSubData, que Emscripten no ofrece
void emscripten_glGetBufferSubData_puchi(unsigned destino, intptr_t desde, intptr_t bytes, void *datos);
}
