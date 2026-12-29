#pragma once
#include <cstddef>
#include <cstdint>

struct PvGlCuentas {
    uint64_t dibujos = 0, bytes = 0, texturas = 0, lecturas = 0, copias = 0, preguntas = 0, sombreadores = 0, completados = 0, lotes = 0, ordenes = 0, unidos = 0;
    bool volcar = false;
};
extern PvGlCuentas pv_gl;
extern "C" {
void *pv_gl_funcion(const char *nombre);
// El sitio de los datos de un dibujo en su búfer, el aviso de que el dibujo está apuntado y la cola a WebGL (cola.inc)
void *pv_gl_reserva(unsigned bufer, unsigned destino, size_t bytes, size_t alinea, size_t *desde);
void pv_gl_dibujo_hecho();
void pv_gl_vacia();
// En la biblioteca de JavaScript: WebGL lee un búfer con getBufferSubData, que Emscripten no ofrece
void emscripten_glGetBufferSubData_puchi(unsigned destino, intptr_t desde, intptr_t bytes, void *datos);
}
