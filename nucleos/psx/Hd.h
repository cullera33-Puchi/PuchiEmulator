/*
 * PuchiEmulator: apuntes de lo que recibe la tarjeta gráfica de la PlayStation, para dibujarlo otra vez con WebGL a más
 * resolución y con los packs de texturas (v0.103.0, src/emulador/dibujoPsx.ts). El dibujo por software de siempre sigue debajo:
 * es el que ve el juego si lee la memoria de vídeo, y del que salen los estados.
 *
 * Los apuntes van en un bloque de palabras de 32 bits que la app lee y vacía después de cada fotograma. Cada uno empieza
 * por su tipo (8 bits) y lo que ocupa en palabras, sin contar esa (24 bits).
 */
#ifndef PUCHI_HD_H
#define PUCHI_HD_H

#include <stddef.h>
#include <stdint.h>

enum {
	HD_LISTA = 1,    /* órdenes de dibujo, tal como llegan (GP0) */
	HD_ENVIO = 2,    /* x | y << 16, ancho | alto << 16, suma (2 palabras) y los puntos, fila a fila */
	HD_COPIA = 3,    /* de, a, medidas: x | y << 16 */
	HD_TODO = 4,     /* los registros E0 a E7, la memoria de vídeo entera y la lista de envíos: al cargar un estado */
	HD_PANTALLA = 5  /* lo que se enseña: ver puchi_hd_pantalla */
};

extern int puchi_hd;
struct puchi_foto;
void puchi_foto_hd(struct puchi_foto *f);

/* En gpu.c: empezar a apuntar, o hacerlo de nuevo después de cambiar la memoria de vídeo de golpe (un estado) */
void puchi_hd_activar(int si);

void puchi_hd_lista(const uint32_t *l, int n);
void puchi_hd_envio(const uint16_t *vram, int x, int y, int w, int h);
void puchi_hd_copia(uint32_t de, uint32_t a, uint32_t medidas);
void puchi_hd_relleno(int x, int y, int w, int h);
void puchi_hd_todo(const uint16_t *vram, const uint32_t *registros);
void puchi_hd_pantalla(int apagada, int x, int y, int w, int h, int ancho, int alto, int vx, int vy, int color24);

/* XXH3 de 64 bits, sin semilla: la suma con la que DuckStation nombra las texturas */
uint64_t puchi_xxh3(const uint8_t *p, size_t n);

#endif
