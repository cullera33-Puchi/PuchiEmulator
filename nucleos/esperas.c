/* PuchiEmulator (v0.204.0): ningún hilo de un núcleo duerme sin plazo.
 *
 * En Safari, un hilo dormido en Atomics.wait sin plazo puede no morir con terminate(). Las esperas de Emscripten van casi
 * todas en trozos de 100 ms, pero no las de los cerrojos. Aquí van en trozos todas; quien duerme no nota la diferencia, y
 * entre uno y otro el navegador puede acabar con el hilo. Para la PlayStation 2, además, ps2_salir (ps2/main.cpp).
 * Se enlaza con -Wl,--wrap=emscripten_futex_wait en los núcleos con hilos. */
#include <errno.h>
#include <math.h>
#include <stdint.h>

#define TROZO_MS 250.0

int __real_emscripten_futex_wait(volatile void* sitio, uint32_t valor, double ms);

int __wrap_emscripten_futex_wait(volatile void* sitio, uint32_t valor, double ms)
{
	if (ms >= 0 && ms != INFINITY) return __real_emscripten_futex_wait(sitio, valor, ms);
	for (;;)
	{
		const int r = __real_emscripten_futex_wait(sitio, valor, TROZO_MS);
		if (r != -ETIMEDOUT) return r;
	}
}
