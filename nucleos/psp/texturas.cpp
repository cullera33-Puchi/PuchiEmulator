// PuchiEmulator: descodificador de las texturas en HD de PSP (v0.90.0). Va en su propio módulo de WebAssembly y en su
// propio hilo (src/emulador/texturas.worker.ts), para que el juego no se pare mientras se prepara cada imagen.
// Entiende lo mismo que PPSSPP (PNG, DDS, KTX2 de Basis Universal y ZIM) y lo da siempre en RGBA de 8 bits, con sus
// niveles, reducido a la mitad las veces que haga falta. Usa libpng, zlib, zstd y basis_universal, los de PPSSPP, y
// bcdec (Sergii Kudlai, MIT o dominio público) para los DDS, que Safari no admite enteros.
#include <algorithm>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>

#include <png.h>
#include <zlib.h>
#include <zstd.h>
#include "ext/basis_universal/basisu_transcoder.h"
#define BCDEC_IMPLEMENTATION
#include "bcdec.h"

#define EXPORTA(n) extern "C" __attribute__((used, export_name(#n)))

struct Nivel {
	int w, h;
	std::vector<uint8_t> d;
};
static std::vector<Nivel> niveles;
static std::string motivo;
constexpr int MAX_NIVELES = 12;
constexpr int MAX_LADO = 8192;

static bool Falla(const char *t) {
	motivo = t;
	niveles.clear();
	return false;
}
static uint32_t U32(const uint8_t *p) {
	uint32_t v;
	memcpy(&v, p, 4);
	return v;
}
static bool Medida(int w, int h) { return w > 0 && h > 0 && w <= MAX_LADO && h <= MAX_LADO; }

static bool Png(const uint8_t *p, size_t n) {
	png_image png = {};
	png.version = PNG_IMAGE_VERSION;
	if (!png_image_begin_read_from_memory(&png, p, n))
		return Falla(png.message);
	if (!Medida(png.width, png.height)) {
		png_image_free(&png);
		return Falla("medida");
	}
	png.format = PNG_FORMAT_RGBA;
	Nivel v{(int)png.width, (int)png.height, {}};
	v.d.resize((size_t)v.w * v.h * 4);
	if (!png_image_finish_read(&png, nullptr, v.d.data(), v.w * 4, nullptr))
		return Falla(png.message);
	png_image_free(&png);
	niveles.push_back(std::move(v));
	return true;
}

static bool Dds(const uint8_t *p, size_t n) {
	if (n < 128)
		return Falla("DDS cortado");
	int h = U32(p + 12), w = U32(p + 16), cuantos = std::max(1u, U32(p + 28));
	if (!Medida(w, h))
		return Falla("medida");
	size_t i = 128;
	int tipo = 0;
	const uint32_t cc = U32(p + 84);
	if (!(U32(p + 80) & 4))
		return Falla("DDS sin comprimir");
	if (cc == U32((const uint8_t *)"DX10")) {
		if (n < 148)
			return Falla("DDS cortado");
		const uint32_t f = U32(p + 128);
		i = 148;
		tipo = f == 71 || f == 72 ? 1 : f == 74 || f == 75 ? 2 : f == 77 || f == 78 ? 3 : f == 98 || f == 99 ? 7 : 0;
	} else {
		tipo = cc == U32((const uint8_t *)"DXT1") ? 1 : cc == U32((const uint8_t *)"DXT3") ? 2 : cc == U32((const uint8_t *)"DXT5") ? 3 : 0;
	}
	if (!tipo)
		return Falla("formato del DDS");
	const int bloque = tipo == 1 ? 8 : 16;
	for (int k = 0; k < std::min(cuantos, MAX_NIVELES); k++) {
		const int bw = (w + 3) / 4, bh = (h + 3) / 4;
		if (i + (size_t)bw * bh * bloque > n)
			break;
		Nivel v{w, h, {}};
		v.d.resize((size_t)w * h * 4);
		uint8_t t[64];
		for (int y = 0; y < bh; y++)
			for (int x = 0; x < bw; x++, i += bloque) {
				if (tipo == 1)
					bcdec_bc1(p + i, t, 16);
				else if (tipo == 2)
					bcdec_bc2(p + i, t, 16);
				else if (tipo == 3)
					bcdec_bc3(p + i, t, 16);
				else
					bcdec_bc7(p + i, t, 16);
				for (int f = 0; f < 4 && y * 4 + f < h; f++)
					memcpy(&v.d[((size_t)(y * 4 + f) * w + x * 4) * 4], t + f * 16, std::min(4, w - x * 4) * 4);
			}
		niveles.push_back(std::move(v));
		w = std::max(1, w / 2);
		h = std::max(1, h / 2);
	}
	return niveles.empty() ? Falla("DDS cortado") : true;
}

static bool Ktx2(const uint8_t *p, size_t n) {
	static bool listo = false;
	if (!listo)
		basist::basisu_transcoder_init();
	listo = true;
	basist::ktx2_transcoder t;
	if (!t.init(p, (uint32_t)n))
		return Falla("KTX2");
	if (!Medida(t.get_width(), t.get_height()) || !(t.is_etc1s() || t.is_uastc()) || !t.start_transcoding())
		return Falla("formato del KTX2");
	for (int k = 0; k < std::min((int)t.get_levels(), MAX_NIVELES); k++) {
		basist::ktx2_image_level_info f;
		if (!t.get_image_level_info(f, k, 0, 0))
			break;
		Nivel v{(int)f.m_orig_width, (int)f.m_orig_height, {}};
		v.d.resize((size_t)v.w * v.h * 4);
		if (!t.transcode_image_level(k, 0, 0, v.d.data(), v.w * v.h, basist::transcoder_texture_format::cTFRGBA32, 0, v.w, v.h))
			break;
		niveles.push_back(std::move(v));
	}
	return niveles.empty() ? Falla("KTX2") : true;
}

// ZIM, de PPSSPP: medida, formato y los puntos, comprimidos con zlib o zstd. Solo el primer nivel, como él
static bool Zim(const uint8_t *p, size_t n) {
	if (n < 16)
		return Falla("ZIM cortado");
	const int w = U32(p + 4), h = U32(p + 8), f = U32(p + 12);
	if (!Medida(w, h) || (f & 15) != 0)
		return Falla("formato del ZIM");
	Nivel v{w, h, {}};
	v.d.resize((size_t)w * h * 4);
	p += 16;
	n -= 16;
	if (f & 0x100) {
		uLongf m = v.d.size();
		if (uncompress(v.d.data(), &m, p, n) != Z_OK || m != v.d.size())
			return Falla("ZIM dañado");
	} else if (f & 0x1000) {
		const size_t uno = ZSTD_findFrameCompressedSize(p, n);
		if (ZSTD_isError(uno) || ZSTD_decompress(v.d.data(), v.d.size(), p, uno) != v.d.size())
			return Falla("ZIM dañado");
	} else {
		if (n < v.d.size())
			return Falla("ZIM cortado");
		memcpy(v.d.data(), p, v.d.size());
	}
	niveles.push_back(std::move(v));
	return true;
}

// La mitad de ancho y de alto: la media de cada cuatro puntos, con el color pesado por lo opaco de cada uno (si no,
// el color de lo transparente mancha los bordes)
static void Mitad(Nivel &v) {
	const int w = v.w / 2, h = v.h / 2;
	std::vector<uint8_t> d((size_t)w * h * 4);
	for (int y = 0; y < h; y++) {
		const uint8_t *a = &v.d[(size_t)y * 2 * v.w * 4], *b = a + (size_t)v.w * 4;
		uint8_t *o = &d[(size_t)y * w * 4];
		for (int x = 0; x < w; x++, a += 8, b += 8, o += 4) {
			const int s = a[3] + a[7] + b[3] + b[7];
			for (int c = 0; c < 3; c++)
				o[c] = s ? (a[c] * a[3] + a[c + 4] * a[7] + b[c] * b[3] + b[c + 4] * b[7] + s / 2) / s : (a[c] + a[c + 4] + b[c] + b[c + 4] + 2) / 4;
			o[3] = (s + 2) / 4;
		}
	}
	v = {w, h, std::move(d)};
}

EXPORTA(tx_sitio) uint8_t *tx_sitio(int n) { return (uint8_t *)malloc(n); }
EXPORTA(tx_soltar) void tx_soltar(uint8_t *p) {
	free(p);
	niveles.clear();
	niveles.shrink_to_fit();
}
// Los niveles que salen, o 0 si no se ha podido (tx_motivo). `w`, lo que mide de ancho la textura original, y
// `escala`, cuántas veces más grande puede ser como mucho (0, sin límite)
EXPORTA(tx_decodificar) int tx_decodificar(const uint8_t *p, int n, int w, int escala) {
	niveles.clear();
	motivo.clear();
	bool bien = false;
	if (n < 16)
		Falla("vacía");
	else if (p[0] == 0x89 && !memcmp(p + 1, "PNG", 3))
		bien = Png(p, n);
	else if (!memcmp(p, "DDS ", 4))
		bien = Dds(p, n);
	else if (!memcmp(p, "\xabKTX", 4))
		bien = Ktx2(p, n);
	else if (!memcmp(p, "ZIMG", 4))
		bien = Zim(p, n);
	else
		Falla("formato desconocido");
	if (!bien)
		return 0;
	while (escala > 0 && w > 0 && niveles[0].w > w * escala && !(niveles[0].w & 1) && !(niveles[0].h & 1)) {
		if (niveles.size() > 1)
			niveles.erase(niveles.begin());
		else
			Mitad(niveles[0]);
	}
	return (int)niveles.size();
}
EXPORTA(tx_ancho) int tx_ancho(int i) { return niveles[i].w; }
EXPORTA(tx_alto) int tx_alto(int i) { return niveles[i].h; }
EXPORTA(tx_datos) const uint8_t *tx_datos(int i) { return niveles[i].d.data(); }
EXPORTA(tx_motivo) const char *tx_motivo() { return motivo.c_str(); }
