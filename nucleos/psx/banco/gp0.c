/* PuchiEmulator: órdenes sueltas a la tarjeta gráfica, para banco/dibujo.mjs. Solo con PUCHI_PSX_DIAG=1 */
#include <emscripten.h>
#include "plugins/gpulib/gpu.h"
void GPUwriteDataMem(uint32_t *mem, int count);
void GPUwriteStatus(uint32_t data);
EMSCRIPTEN_KEEPALIVE void az_gp0(uint32_t *p, int n) { GPUwriteDataMem(p, n); }
EMSCRIPTEN_KEEPALIVE void az_gp1(uint32_t v) { GPUwriteStatus(v); }
EMSCRIPTEN_KEEPALIVE uint16_t *az_vram(void)
{
	renderer_flush_queues();
	return gpu.vram;
}
