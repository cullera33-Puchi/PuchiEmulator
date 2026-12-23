/*
 * PuchiEmulator: fotos de la consola entera, para adelantar la imagen de la tele con una sola consola (v0.99.1).
 *
 * La consola va siempre unos fotogramas por delante y, si se toca un botón, vuelve a la foto del momento de verdad y los
 * rehace. Un estado de PCSX no vale para eso: cargarlo le dice al juego que la tarjeta de memoria es nueva (a mitad de
 * una partida que se está guardando, daría error), corta la voz y la música del disco, puede ejecutar una instrucción de
 * más y no lleva ni la tarjeta ni la imagen doble. Una foto copia tal cual todo lo que cambia de un fotograma a otro, que
 * nunca sale de la memoria de este núcleo, así que los punteros siguen valiendo.
 *
 * Cada fichero de PCSX con variables propias las apunta en su función (Foto.inc), que se recorre igual para medir, sacar
 * la foto y volver a ella. Lo que decide si algo va o no tiene que haberse apuntado antes.
 */
#ifndef PUCHI_FOTO_H
#define PUCHI_FOTO_H

#include <stddef.h>
#include <stdint.h>
#include <string.h>

enum { PUCHI_MEDIR, PUCHI_SACAR, PUCHI_VOLVER };

struct puchi_foto {
	uint8_t *p; /* por dónde va */
	size_t n;   /* lo que ocupa hasta aquí */
	int modo;
};

/* Un trozo de memoria de la consola. Alineados a 16 bytes, para compararlos deprisa */
static inline void puchi_trozo(struct puchi_foto *f, void *dato, size_t n)
{
	if (f->modo == PUCHI_SACAR)
		memcpy(f->p, dato, n);
	else if (f->modo == PUCHI_VOLVER)
		memcpy(dato, f->p, n);
	n = (n + 15) & ~(size_t)15;
	if (f->modo != PUCHI_MEDIR)
		f->p += n;
	f->n += n;
}
#define puchi_dato(f, v) puchi_trozo(f, &(v), sizeof(v))

void puchi_foto_cpu(struct puchi_foto *f);
void puchi_foto_interprete(struct puchi_foto *f);
void puchi_foto_gpu(struct puchi_foto *f);
void puchi_foto_spu(struct puchi_foto *f);
void puchi_foto_sio(struct puchi_foto *f);
void puchi_foto_cdrom(struct puchi_foto *f);
void puchi_foto_contadores(struct puchi_foto *f);
void puchi_foto_mdec(struct puchi_foto *f);
void puchi_foto_mandos(struct puchi_foto *f);
void puchi_foto_bios(struct puchi_foto *f);

#endif
