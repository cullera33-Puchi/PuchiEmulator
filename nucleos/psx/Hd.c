/* PuchiEmulator: ver Hd.h */
#include <emscripten.h>
#include <stdlib.h>
#include <string.h>

#include "Foto.h"
#include "Hd.h"

int puchi_hd;

/*
 * Qué ha mandado el juego a la memoria de vídeo y sigue en ella (v0.104.0): por esas sumas se reconocen las texturas de los
 * packs en HD. Se lleva siempre, también sin pack y con el dibujo por software, para que cada estado guardado lo tenga:
 * si no, tras cargarlo las texturas no volverían hasta que el juego las mandara otra vez.
 */
struct envio {
	uint16_t x, y, w, h;
	uint32_t suma[2]; /* baja y alta; 0, algo que tapa: una copia o un relleno */
};
#define ENVIOS 2048
static struct envio s_envios[ENVIOS];
static int s_cuantos;

static void anotar(int x, int y, int w, int h, uint64_t suma)
{
	int n = 0;
	if (w <= 0 || h <= 0)
		return;
	for (int i = 0; i < s_cuantos; i++) {
		const struct envio *e = &s_envios[i];
		/* lo tapado entero, fuera */
		if (e->x >= x && e->y >= y && e->x + e->w <= x + w && e->y + e->h <= y + h)
			continue;
		if (n != i)
			s_envios[n] = *e;
		n++;
	}
	/* algo que tapa sin nada debajo no hace falta */
	int debajo = suma != 0;
	for (int i = 0; i < n && !debajo; i++) {
		const struct envio *e = &s_envios[i];
		debajo = e->x < x + w && e->x + e->w > x && e->y < y + h && e->y + e->h > y;
	}
	if (debajo) {
		if (n == ENVIOS) {
			/* sin sitio: el más antiguo */
			memmove(s_envios, s_envios + 1, sizeof(*s_envios) * (ENVIOS - 1));
			n--;
		}
		s_envios[n++] = (struct envio){(uint16_t)x, (uint16_t)y, (uint16_t)w, (uint16_t)h, {(uint32_t)suma, (uint32_t)(suma >> 32)}};
	}
	s_cuantos = n;
}

/* Las palabras de la lista (4 por envío) y dónde está; con `n`, la deja preparada para escribirla */
EMSCRIPTEN_KEEPALIVE int puchi_hd_envios(void) { return s_cuantos * 4; }
EMSCRIPTEN_KEEPALIVE struct envio *puchi_hd_envios_poner(int n)
{
	if (n >= 0)
		s_cuantos = n / 4 > ENVIOS ? ENVIOS : n / 4;
	return s_envios;
}

void puchi_foto_hd(struct puchi_foto *f)
{
	puchi_dato(f, s_cuantos);
	puchi_trozo(f, s_envios, sizeof(*s_envios) * (size_t)s_cuantos);
}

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
	static uint16_t aparte[1024 * 512];
	if (x + w > 1024)
		w = 1024 - x;
	if (w <= 0 || h <= 0 || h > 512)
		return;
	const size_t puntos = (size_t)w * h;
	uint32_t *p = sitio(HD_ENVIO, 4 + (puntos + 1) / 2);
	uint16_t *d = p ? (uint16_t *)(p + 4) : aparte;
	for (int i = 0; i < h; i++)
		memcpy(d + (size_t)i * w, vram + ((y + i) & 511) * 1024 + x, (size_t)w * 2);
	const uint64_t suma = puchi_xxh3((const uint8_t *)d, puntos * 2);
	if (y + h <= 512)
		/* una fila sola es una paleta: solo cuenta por lo que tapa */
		anotar(x, y, w, h, h > 1 ? suma : 0);
	else {
		anotar(x, y, w, 512 - y, 0);
		anotar(x, 0, w, y + h - 512, 0);
	}
	if (!p)
		return;
	p[0] = x | y << 16;
	p[1] = w | h << 16;
	p[2] = (uint32_t)suma;
	p[3] = (uint32_t)(suma >> 32);
}

void puchi_hd_copia(uint32_t de, uint32_t a, uint32_t medidas)
{
	const int x = (int)(a & 1023), y = (int)(a >> 16 & 511), w = (int)((medidas - 1) & 1023) + 1, h = (int)(((medidas >> 16) - 1) & 511) + 1;
	anotar(x, y, x + w > 1024 ? 1024 - x : w, y + h > 512 ? 512 - y : h, 0);
	uint32_t *p = sitio(HD_COPIA, 3);
	if (p)
		p[0] = de, p[1] = a, p[2] = medidas;
}

/* Solo para la lista de envíos: al dibujo le llega con las órdenes */
void puchi_hd_relleno(int x, int y, int w, int h)
{
	anotar(x, y, x + w > 1024 ? 1024 - x : w, y + h > 512 ? 512 - y : h, 0);
}

void puchi_hd_todo(const uint16_t *vram, const uint32_t *registros)
{
	if (!puchi_hd || !vram)
		return;
	/* Lo de antes ya no hace falta */
	s_n = 0;
	s_perdido = 0;
	uint32_t *p = sitio(HD_TODO, 8 + 1024 * 512 / 2 + (size_t)s_cuantos * 4);
	if (!p)
		return;
	memcpy(p, registros, 32);
	memcpy(p + 8, vram, 1024 * 512 * 2);
	memcpy(p + 8 + 1024 * 512 / 2, s_envios, sizeof(*s_envios) * (size_t)s_cuantos);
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

/*
 * Para los packs de texturas (v0.104.0, src/emulador/texturasPsx.ts): la memoria de vídeo sin lo dibujado, que lleva la app
 * (`puchi_hd_espejo`), y las sumas de sus trozos y de sus paletas. Los resultados van en `puchi_hd_hueco`.
 */
static uint16_t s_espejo[1024 * 512];
static uint32_t s_hueco[1024];
EMSCRIPTEN_KEEPALIVE uint16_t *puchi_hd_espejo(void) { return s_espejo; }
EMSCRIPTEN_KEEPALIVE uint32_t *puchi_hd_hueco(void) { return s_hueco; }

static uint64_t zona(int x, int y, int w, int h)
{
	static uint16_t d[1024 * 512];
	if (w <= 0 || h <= 0 || x < 0 || y < 0 || x + w > 1024 || y + h > 512)
		return 0;
	for (int i = 0; i < h; i++)
		memcpy(d + i * w, s_espejo + (y + i) * 1024 + x, (size_t)w * 2);
	return puchi_xxh3((const uint8_t *)d, (size_t)w * h * 2);
}

/* La suma de un trozo; tiene que caber entero */
EMSCRIPTEN_KEEPALIVE void puchi_hd_zona(int x, int y, int w, int h)
{
	const uint64_t v = zona(x, y, w, h);
	s_hueco[0] = (uint32_t)v;
	s_hueco[1] = (uint32_t)(v >> 32);
}

/*
 * Qué entradas de un pack llevan esta paleta. `t` son grupos: desde | hasta << 16, cuántas, y de cada una la suma (2
 * palabras) y su número. Los packs hechos con versiones antiguas de DuckStation sumaban los mismos colores contados
 * desde el primero. Devuelve cuántas hay; en el hueco, las primeras 1024
 */
EMSCRIPTEN_KEEPALIVE int puchi_hd_paleta(const uint32_t *t, int n, int x, int y)
{
	const uint8_t *p = (const uint8_t *)(s_espejo + y * 1024 + x);
	int hay = 0;
	for (int i = 0; i < n;) {
		const int desde = t[i] & 0xFFFF, hasta = t[i] >> 16, cuantas = (int)t[i + 1];
		i += 2;
		if (desde <= hasta && x + hasta < 1024) {
			const uint64_t a = puchi_xxh3(p + desde * 2, (size_t)(hasta - desde + 1) * 2);
			const uint64_t b = desde ? puchi_xxh3(p, (size_t)(hasta - desde + 1) * 2) : a;
			for (int k = 0; k < cuantas; k++) {
				const uint32_t *e = t + i + k * 3;
				const uint64_t v = e[0] | (uint64_t)e[1] << 32;
				if ((v == a || v == b) && hay++ < 1024)
					s_hueco[hay - 1] = e[2];
			}
		}
		i += cuantas * 3;
	}
	return hay;
}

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
