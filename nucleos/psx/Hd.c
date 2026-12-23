/* PuchiEmulator: ver Hd.h */
#include <emscripten.h>
#include <stdlib.h>
#include <string.h>

#include "Hd.h"

int puchi_hd;

static uint32_t *s_d;
static size_t s_n, s_cabe;
/* Sin sitio, o con demasiado sin leer: lo que falta se arregla mandando la memoria de vídeo entera */
static int s_perdido;
#define TOPE (32u << 20 >> 2)

static uint32_t *sitio(int tipo, size_t n)
{
	if (!puchi_hd || s_perdido)
		return NULL;
	if (s_n + n + 1 > s_cabe) {
		size_t cabe = s_cabe ? s_cabe * 2 : 1u << 18;
		while (cabe < s_n + n + 1)
			cabe *= 2;
		uint32_t *d = cabe <= TOPE ? realloc(s_d, cabe * 4) : NULL;
		if (!d) {
			s_perdido = 1;
			return NULL;
		}
		s_d = d;
		s_cabe = cabe;
	}
	uint32_t *p = s_d + s_n;
	*p = (uint32_t)tipo | (uint32_t)n << 8;
	s_n += n + 1;
	return p + 1;
}

void puchi_hd_lista(const uint32_t *l, int n)
{
	uint32_t *p = n > 0 ? sitio(HD_LISTA, (size_t)n) : NULL;
	if (p)
		memcpy(p, l, (size_t)n * 4);
}

void puchi_hd_envio(const uint16_t *vram, int x, int y, int w, int h)
{
	if (!puchi_hd)
		return;
	if (x + w > 1024)
		w = 1024 - x;
	const size_t puntos = (size_t)w * h;
	uint32_t *p = sitio(HD_ENVIO, 4 + (puntos + 1) / 2);
	if (!p)
		return;
	uint16_t *d = (uint16_t *)(p + 4);
	for (int i = 0; i < h; i++)
		memcpy(d + (size_t)i * w, vram + ((y + i) & 511) * 1024 + x, (size_t)w * 2);
	const uint64_t suma = puchi_xxh3((const uint8_t *)d, puntos * 2);
	p[0] = x | y << 16;
	p[1] = w | h << 16;
	p[2] = (uint32_t)suma;
	p[3] = (uint32_t)(suma >> 32);
}

void puchi_hd_copia(uint32_t de, uint32_t a, uint32_t medidas)
{
	uint32_t *p = sitio(HD_COPIA, 3);
	if (p)
		p[0] = de, p[1] = a, p[2] = medidas;
}

void puchi_hd_todo(const uint16_t *vram, const uint32_t *registros)
{
	if (!puchi_hd || !vram)
		return;
	/* Lo de antes ya no hace falta */
	s_n = 0;
	s_perdido = 0;
	uint32_t *p = sitio(HD_TODO, 8 + 1024 * 512 / 2);
	if (!p)
		return;
	memcpy(p, registros, 32);
	memcpy(p + 8, vram, 1024 * 512 * 2);
}

void puchi_hd_pantalla(int apagada, int x, int y, int w, int h, int ancho, int alto, int vx, int vy, int color24)
{
	uint32_t *p = sitio(HD_PANTALLA, 5);
	if (!p)
		return;
	p[0] = (uint32_t)(apagada | color24 << 1);
	p[1] = (uint32_t)(x & 0xFFFF) | (uint32_t)y << 16;
	p[2] = (uint32_t)w | (uint32_t)h << 16;
	p[3] = (uint32_t)ancho | (uint32_t)alto << 16;
	p[4] = (uint32_t)vx | (uint32_t)vy << 16;
}

EMSCRIPTEN_KEEPALIVE void puchi_hd_pon(int si) { puchi_hd_activar(si); }
EMSCRIPTEN_KEEPALIVE uint32_t *puchi_hd_datos(void) { return s_d; }
EMSCRIPTEN_KEEPALIVE uint32_t puchi_hd_largo(void) { return (uint32_t)s_n; }
EMSCRIPTEN_KEEPALIVE int puchi_hd_perdido(void) { return s_perdido; }
EMSCRIPTEN_KEEPALIVE void puchi_hd_vaciar(void) { s_n = 0; }

/* La suma de hasta 1 KB dejado en `puchi_hd_hueco()`; vuelve en el mismo sitio */
static uint64_t s_hueco[128];
EMSCRIPTEN_KEEPALIVE void *puchi_hd_hueco(void) { return s_hueco; }
EMSCRIPTEN_KEEPALIVE void puchi_hd_suma(int n) { s_hueco[0] = puchi_xxh3((const uint8_t *)s_hueco, (size_t)n); }

/*
 * XXH3 de 64 bits, escrita a partir de su especificación pública. Los números de K son los de xxHash (de Yann Collet,
 * BSD de 2 cláusulas).
 */
#define P32_1 0x9E3779B1u
#define P32_2 0x85EBCA77u
#define P32_3 0xC2B2AE3Du
#define P64_1 0x9E3779B185EBCA87ull
#define P64_2 0xC2B2AE3D27D4EB4Full
#define P64_3 0x165667B19E3779F9ull
#define P64_4 0x85EBCA77C2B2AE63ull
#define P64_5 0x27D4EB2F165667C5ull
#define MX1 0x165667919E3779F9ull
#define MX2 0x9FB21C651E98DF25ull

static const uint8_t K[192] = {
	0xb8, 0xfe, 0x6c, 0x39, 0x23, 0xa4, 0x4b, 0xbe, 0x7c, 0x01, 0x81, 0x2c, 0xf7, 0x21, 0xad, 0x1c, 0xde, 0xd4, 0x6d, 0xe9, 0x83, 0x90, 0x97, 0xdb,
	0x72, 0x40, 0xa4, 0xa4, 0xb7, 0xb3, 0x67, 0x1f, 0xcb, 0x79, 0xe6, 0x4e, 0xcc, 0xc0, 0xe5, 0x78, 0x82, 0x5a, 0xd0, 0x7d, 0xcc, 0xff, 0x72, 0x21,
	0xb8, 0x08, 0x46, 0x74, 0xf7, 0x43, 0x24, 0x8e, 0xe0, 0x35, 0x90, 0xe6, 0x81, 0x3a, 0x26, 0x4c, 0x3c, 0x28, 0x52, 0xbb, 0x91, 0xc3, 0x00, 0xcb,
	0x88, 0xd0, 0x65, 0x8b, 0x1b, 0x53, 0x2e, 0xa3, 0x71, 0x64, 0x48, 0x97, 0xa2, 0x0d, 0xf9, 0x4e, 0x38, 0x19, 0xef, 0x46, 0xa9, 0xde, 0xac, 0xd8,
	0xa8, 0xfa, 0x76, 0x3f, 0xe3, 0x9c, 0x34, 0x3f, 0xf9, 0xdc, 0xbb, 0xc7, 0xc7, 0x0b, 0x4f, 0x1d, 0x8a, 0x51, 0xe0, 0x4b, 0xcd, 0xb4, 0x59, 0x31,
	0xc8, 0x9f, 0x7e, 0xc9, 0xd9, 0x78, 0x73, 0x64, 0xea, 0xc5, 0xac, 0x83, 0x34, 0xd3, 0xeb, 0xc3, 0xc5, 0x81, 0xa0, 0xff, 0xfa, 0x13, 0x63, 0xeb,
	0x17, 0x0d, 0xdd, 0x51, 0xb7, 0xf0, 0xda, 0x49, 0xd3, 0x16, 0x55, 0x26, 0x29, 0xd4, 0x68, 0x9e, 0x2b, 0x16, 0xbe, 0x58, 0x7d, 0x47, 0xa1, 0xfc,
	0x8f, 0xf8, 0xb8, 0xd1, 0x7a, 0xd0, 0x31, 0xce, 0x45, 0xcb, 0x3a, 0x8f, 0x95, 0x16, 0x04, 0x28, 0xaf, 0xd7, 0xfb, 0xca, 0xbb, 0x4b, 0x40, 0x7e,
};

static inline uint64_t l64(const uint8_t *p) { uint64_t v; memcpy(&v, p, 8); return v; }
static inline uint32_t l32(const uint8_t *p) { uint32_t v; memcpy(&v, p, 4); return v; }
static inline uint64_t gira(uint64_t v, int n) { return v << n | v >> (64 - n); }
static inline uint64_t plegar(uint64_t a, uint64_t b)
{
	const unsigned __int128 m = (unsigned __int128)a * b;
	return (uint64_t)m ^ (uint64_t)(m >> 64);
}
static inline uint64_t fin3(uint64_t h) { h ^= h >> 37; h *= MX1; return h ^ h >> 32; }
static inline uint64_t fin64(uint64_t h) { h ^= h >> 33; h *= P64_2; h ^= h >> 29; h *= P64_3; return h ^ h >> 32; }
static inline uint64_t mezcla16(const uint8_t *p, const uint8_t *k) { return plegar(l64(p) ^ l64(k), l64(p + 8) ^ l64(k + 8)); }

static void franja(uint64_t *a, const uint8_t *p, const uint8_t *k)
{
	for (int i = 0; i < 8; i++) {
		const uint64_t v = l64(p + i * 8), c = v ^ l64(k + i * 8);
		a[i ^ 1] += v;
		a[i] += (uint64_t)(uint32_t)c * (c >> 32);
	}
}

static uint64_t largo(const uint8_t *p, size_t n)
{
	uint64_t a[8] = {P32_3, P64_1, P64_2, P64_3, P64_4, P32_2, P64_5, P32_1};
	/* 16 franjas de 64 bytes por bloque; la última, siempre aparte */
	const size_t bloques = (n - 1) / 1024;
	for (size_t b = 0; b < bloques; b++) {
		for (int s = 0; s < 16; s++)
			franja(a, p + b * 1024 + s * 64, K + s * 8);
		for (int i = 0; i < 8; i++)
			a[i] = (a[i] ^ a[i] >> 47 ^ l64(K + 128 + i * 8)) * P32_1;
	}
	const size_t quedan = (n - 1 - bloques * 1024) / 64;
	for (size_t s = 0; s < quedan; s++)
		franja(a, p + bloques * 1024 + s * 64, K + s * 8);
	franja(a, p + n - 64, K + 192 - 64 - 7);
	uint64_t h = n * P64_1;
	for (int i = 0; i < 4; i++)
		h += plegar(a[i * 2] ^ l64(K + 11 + i * 16), a[i * 2 + 1] ^ l64(K + 11 + i * 16 + 8));
	return fin3(h);
}

uint64_t puchi_xxh3(const uint8_t *p, size_t n)
{
	if (n > 240)
		return largo(p, n);
	if (n > 128) {
		uint64_t h = n * P64_1;
		const int v = (int)(n / 16);
		for (int i = 0; i < 8; i++)
			h += mezcla16(p + i * 16, K + i * 16);
		h = fin3(h);
		for (int i = 8; i < v; i++)
			h += mezcla16(p + i * 16, K + (i - 8) * 16 + 3);
		return fin3(h + mezcla16(p + n - 16, K + 136 - 17));
	}
	if (n > 16) {
		uint64_t h = n * P64_1;
		for (int i = (int)(n - 1) / 32; i >= 0; i--)
			h += mezcla16(p + i * 16, K + i * 32) + mezcla16(p + n - 16 * (i + 1), K + i * 32 + 16);
		return fin3(h);
	}
	if (n > 8) {
		const uint64_t a = l64(p) ^ (l64(K + 24) ^ l64(K + 32)), b = l64(p + n - 8) ^ (l64(K + 40) ^ l64(K + 48));
		return fin3(n + __builtin_bswap64(a) + b + plegar(a, b));
	}
	if (n >= 4) {
		uint64_t h = (l32(p + n - 4) + ((uint64_t)l32(p) << 32)) ^ (l64(K + 8) ^ l64(K + 16));
		h ^= gira(h, 49) ^ gira(h, 24);
		h *= MX2;
		h ^= (h >> 35) + n;
		h *= MX2;
		return h ^ h >> 28;
	}
	if (n) {
		const uint32_t v = (uint32_t)p[0] << 16 | (uint32_t)p[n >> 1] << 24 | p[n - 1] | (uint32_t)n << 8;
		return fin64(v ^ (uint64_t)(l32(K) ^ l32(K + 4)));
	}
	return fin64(l64(K + 56) ^ l64(K + 64));
}
