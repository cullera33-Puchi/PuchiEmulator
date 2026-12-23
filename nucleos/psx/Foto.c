/* PuchiEmulator: sacar una foto de la consola y volver a ella (Foto.h) */
#include <emscripten.h>
#include <stdlib.h>
#include "psxcommon.h"
#include "r3000a.h"
#include "psxmem.h"
#include "cheat.h"
#include "Foto.h"
#include "Hd.h"
#include "Traductor.h"

#define FOTOS 17
static struct { uint8_t *p; size_t tam; } g_fotos[FOTOS];

static void recorre(struct puchi_foto *f)
{
	int trucos = NumCodes;
	puchi_trozo(f, psxRegs.ptrs.psxM, 0x200000);
	puchi_foto_gpu(f);
	puchi_foto_hd(f);
	puchi_foto_spu(f);
	puchi_trozo(f, psxRegs.ptrs.psxH, 0x10000);
	puchi_foto_sio(f);
	puchi_foto_cpu(f);
	puchi_foto_interprete(f);
	puchi_foto_contadores(f);
	puchi_foto_cdrom(f);
	puchi_foto_mdec(f);
	puchi_foto_mandos(f);
	puchi_foto_bios(f);
	/* lo que había antes de que los trucos lo cambiaran: la app no vuelve a una foto de antes de ponerlos o quitarlos */
	puchi_dato(f, trucos);
	if (trucos > 0 && trucos == NumCodes)
		puchi_trozo(f, CheatCodes, sizeof(CheatCodes[0]) * trucos);
}

EMSCRIPTEN_KEEPALIVE int puchi_foto_sacar(int i)
{
	struct puchi_foto f = { NULL, 0, PUCHI_MEDIR };
	if (i < 0 || i >= FOTOS)
		return 0;
	recorre(&f);
	if (g_fotos[i].tam < f.n) {
		free(g_fotos[i].p);
		g_fotos[i].p = malloc(f.n);
		g_fotos[i].tam = g_fotos[i].p ? f.n : 0;
		if (!g_fotos[i].p)
			return 0;
	}
	f = (struct puchi_foto){ g_fotos[i].p, 0, PUCHI_SACAR };
	recorre(&f);
	return 1;
}

EMSCRIPTEN_KEEPALIVE int puchi_foto_volver(int i)
{
	struct puchi_foto f = { NULL, 0, PUCHI_VOLVER };
	if (i < 0 || i >= FOTOS || !g_fotos[i].p)
		return 0;
	f.p = g_fotos[i].p;
	recorre(&f);
	/* el código que ya no es el mismo, fuera de lo traducido */
	puchi_limpia(0, 0x200000 / 4);
	return 1;
}

/* Dónde está la foto, para las pruebas: empieza por la memoria principal y la de vídeo */
EMSCRIPTEN_KEEPALIVE uint8_t *puchi_foto(int i)
{
	return i < 0 || i >= FOTOS ? NULL : g_fotos[i].p;
}

EMSCRIPTEN_KEEPALIVE void puchi_fotos_soltar(void)
{
	int i;
	for (i = 0; i < FOTOS; i++) {
		free(g_fotos[i].p);
		g_fotos[i].p = NULL;
		g_fotos[i].tam = 0;
	}
}

/* Los fotogramas que se rehacen y no se ven, sin preparar la imagen (gpulib/gpu.c) */
extern int puchi_sin_imagen;
EMSCRIPTEN_KEEPALIVE void puchi_sin_ver(int si)
{
	puchi_sin_imagen = si;
}
