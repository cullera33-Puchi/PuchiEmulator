// PuchiEmulator: descodificador de las texturas en HD (v0.90.0, para PSP). Va en su propio módulo de WebAssembly y en su
// propio hilo (src/emulador/texturas.worker.ts), para que el juego no se pare mientras se prepara cada imagen.
// Entiende lo mismo que PPSSPP (PNG, DDS, KTX2 de Basis Universal y ZIM) y lo da en RGBA de 8 bits, con sus niveles,
// reducido a la mitad las veces que haga falta. Usa libpng, zlib, zstd y basis_universal, los de PPSSPP, y bcdec (Sergii
// Kudlai, MIT o dominio público) para los DDS.
//
// Desde la v0.133.0, para PlayStation 2 y GameCube, la imagen sale lista para la tarjeta gráfica (tx_preparar): con todos
// sus niveles y comprimida, que ocupa entre la cuarta y la octava parte. Un DDS va tal cual si la tarjeta gráfica lo lee; lo
// demás se comprime en ETC2 con etcpak (Bartosz Taudul, BSD de 3 cláusulas).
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
#include "ProcessRGB.hpp"

#define EXPORTA(n) extern "C" __attribute__((used, export_name(#n)))

struct Nivel {
	int w, h;
	std::vector<uint8_t> d;
};
static std::vector<Nivel> niveles;
// Los mismos números que PuchiHd::Formato (nucleos/hd/PuchiHd.h)
enum { RGBA8 = 0, ETC2_RGB = 1, ETC2_RGBA = 2, BC1 = 3, BC3 = 4, BC7 = 5 };
static int formato = RGBA8;
// Lo que ponen los ficheros que no traen alfa: 255, o 128 en PlayStation 2, donde es el entero
static int opaco = 255;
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
	const bool conAlfa = png.format & PNG_FORMAT_FLAG_ALPHA;
	png.format = PNG_FORMAT_RGBA;
	Nivel v{(int)png.width, (int)png.height, {}};
	v.d.resize((size_t)v.w * v.h * 4);
	if (!png_image_finish_read(&png, nullptr, v.d.data(), v.w * 4, nullptr))
		return Falla(png.message);
	png_image_free(&png);
	if (!conAlfa && opaco != 255)
		for (size_t i = 3; i < v.d.size(); i += 4)
			v.d[i] = opaco;
	niveles.push_back(std::move(v));
	return true;
}

// Lo que lleva un DDS: el formato (1, 2, 3 o 7, los BC; 0, sin comprimir) y dónde está cada nivel
struct FicheroDds {
	int tipo = 0;
	int bytes = 0;  // por punto, sin comprimir
	uint32_t mascara[4] = {};
	bool azulArriba = false;
	struct Uno {
		int w, h;
		size_t desde, cuanto;
	};
	std::vector<Uno> niveles;
};
static bool LeeDds(const uint8_t *p, size_t n, FicheroDds &f) {
	if (n < 128)
		return Falla("DDS cortado");
	int h = U32(p + 12), w = U32(p + 16), cuantos = std::max(1u, U32(p + 28));
	if (!Medida(w, h))
		return Falla("medida");
	size_t i = 128;
	const uint32_t cc = U32(p + 84);
	if (!(U32(p + 80) & 4)) {
		// Sin comprimir: de 24 o 32 bits, con cada color en su byte
		f.bytes = U32(p + 88) / 8;
		if (f.bytes != 3 && f.bytes != 4)
			return Falla("DDS sin comprimir");
		for (int c = 0; c < 4; c++)
			f.mascara[c] = c == 3 && !(U32(p + 80) & 1) ? 0 : U32(p + 92 + c * 4);
		f.azulArriba = f.mascara[2] == 0xFF0000;
	} else if (cc == U32((const uint8_t *)"DX10")) {
		if (n < 148)
			return Falla("DDS cortado");
		const uint32_t g = U32(p + 128);
		i = 148;
		f.tipo = g == 71 || g == 72 ? 1 : g == 74 || g == 75 ? 2 : g == 77 || g == 78 ? 3 : g == 98 || g == 99 ? 7 : 0;
		if (g == 28 || g == 29 || g == 87 || g == 91) {
			f.bytes = 4;
			const bool rgba = g < 30;
			f.mascara[0] = rgba ? 0xFF : 0xFF0000;
			f.mascara[1] = 0xFF00;
			f.mascara[2] = rgba ? 0xFF0000 : 0xFF;
			f.mascara[3] = 0xFF000000;
		}
	} else {
		f.tipo = cc == U32((const uint8_t *)"DXT1") ? 1 : cc == U32((const uint8_t *)"DXT3") ? 2 : cc == U32((const uint8_t *)"DXT5") ? 3 : 0;
	}
	if (!f.tipo && !f.bytes)
		return Falla("formato del DDS");
	for (int k = 0; k < std::min(cuantos, MAX_NIVELES + 2); k++) {
		const size_t cuanto = f.tipo ? (size_t)((w + 3) / 4) * ((h + 3) / 4) * (f.tipo == 1 ? 8 : 16) : (size_t)w * h * f.bytes;
		if (i + cuanto > n)
			break;
		f.niveles.push_back({w, h, i, cuanto});
		i += cuanto;
		if (w == 1 && h == 1)
			break;
		w = std::max(1, w / 2);
		h = std::max(1, h / 2);
	}
	return f.niveles.empty() ? Falla("DDS cortado") : true;
}
static Nivel PuntosDds(const uint8_t *p, const FicheroDds &f, const FicheroDds::Uno &u) {
	Nivel v{u.w, u.h, {}};
	v.d.resize((size_t)u.w * u.h * 4);
	p += u.desde;
	if (!f.tipo) {
		int sitio[4];
		for (int c = 0; c < 4; c++)
			sitio[c] = f.mascara[c] ? __builtin_ctz(f.mascara[c]) / 8 : -1;
		const uint8_t lleno = f.azulArriba ? opaco : 255;
		for (size_t i = 0; i < (size_t)u.w * u.h; i++, p += f.bytes)
			for (int c = 0; c < 4; c++)
				v.d[i * 4 + c] = sitio[c] >= 0 && sitio[c] < f.bytes ? p[sitio[c]] : c == 3 ? lleno : 0;
		return v;
	}
	const int bw = (u.w + 3) / 4, bh = (u.h + 3) / 4;
	uint8_t t[64];
	for (int y = 0; y < bh; y++)
		for (int x = 0; x < bw; x++, p += f.tipo == 1 ? 8 : 16) {
			if (f.tipo == 1)
				bcdec_bc1(p, t, 16);
			else if (f.tipo == 2)
				bcdec_bc2(p, t, 16);
			else if (f.tipo == 3)
				bcdec_bc3(p, t, 16);
			else
				bcdec_bc7(p, t, 16);
			for (int k = 0; k < 4 && y * 4 + k < u.h; k++)
				memcpy(&v.d[((size_t)(y * 4 + k) * u.w + x * 4) * 4], t + k * 16, std::min(4, u.w - x * 4) * 4);
		}
	return v;
}
static bool Dds(const uint8_t *p, size_t n) {
	FicheroDds f;
	if (!LeeDds(p, n, f))
		return false;
	for (const auto &u : f.niveles)
		if (niveles.size() < MAX_NIVELES)
			niveles.push_back(PuntosDds(p, f, u));
	return true;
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
static Nivel LaMitad(const Nivel &v) {
	// Con un solo punto de ancho o de alto, se repite
	const int w = std::max(1, v.w / 2), h = std::max(1, v.h / 2);
	const Nivel *origen = &v;
	Nivel doble;
	if (v.w == 1 || v.h == 1) {
		doble = {w * 2, h * 2, std::vector<uint8_t>((size_t)w * h * 16)};
		for (int y = 0; y < h * 2; y++)
			for (int x = 0; x < w * 2; x++)
				memcpy(&doble.d[((size_t)y * w * 2 + x) * 4], &v.d[((size_t)std::min(y, v.h - 1) * v.w + std::min(x, v.w - 1)) * 4], 4);
		origen = &doble;
	}
	std::vector<uint8_t> d((size_t)w * h * 4);
	for (int y = 0; y < h; y++) {
		const uint8_t *a = &origen->d[(size_t)y * 2 * origen->w * 4], *b = a + (size_t)origen->w * 4;
		uint8_t *o = &d[(size_t)y * w * 4];
		for (int x = 0; x < w; x++, a += 8, b += 8, o += 4) {
			const int s = a[3] + a[7] + b[3] + b[7];
			for (int c = 0; c < 3; c++)
				o[c] = s ? (a[c] * a[3] + a[c + 4] * a[7] + b[c] * b[3] + b[c + 4] * b[7] + s / 2) / s : (a[c] + a[c + 4] + b[c] + b[c + 4] + 2) / 4;
			o[3] = (s + 2) / 4;
		}
	}
	return {w, h, std::move(d)};
}
static void Mitad(Nivel &v) { v = LaMitad(v); }

// En ETC2, por bloques de 4 x 4; los lados que no llegan, repitiendo el último punto. etcpak los quiere en BGRA
static Nivel Etc2(const Nivel &v, bool conAlfa) {
	const int bw = (v.w + 3) / 4, bh = (v.h + 3) / 4;
	std::vector<uint32_t> fila((size_t)bw * 16);
	Nivel o{v.w, v.h, std::vector<uint8_t>((size_t)bw * bh * (conAlfa ? 16 : 8))};
	uint8_t *sale = o.d.data();
	for (int y = 0; y < bh; y++) {
		for (int k = 0; k < 4; k++) {
			const uint32_t *a = (const uint32_t *)&v.d[(size_t)std::min(y * 4 + k, v.h - 1) * v.w * 4];
			uint32_t *b = &fila[(size_t)k * bw * 4];
			for (int x = 0; x < bw * 4; x++) {
				const uint32_t c = a[std::min(x, v.w - 1)];
				b[x] = (c & 0xFF00FF00) | ((c & 0xFF) << 16) | ((c >> 16) & 0xFF);
			}
		}
		(conAlfa ? CompressEtc2Rgba : CompressEtc2Rgb)(fila.data(), (uint64_t *)sale, bw, bw * 4, true);
		sale += (size_t)bw * (conAlfa ? 16 : 8);
	}
	return o;
}

EXPORTA(tx_sitio) uint8_t *tx_sitio(int n) { return (uint8_t *)malloc(n); }
EXPORTA(tx_soltar) void tx_soltar(uint8_t *p) {
	free(p);
	niveles.clear();
	niveles.shrink_to_fit();
}
static bool Lee(const uint8_t *p, int n) {
	niveles.clear();
	motivo.clear();
	formato = RGBA8;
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
	return bien;
}
// Los niveles que salen, o 0 si no se ha podido (tx_motivo). `w`, lo que mide de ancho la textura original, y
// `escala`, cuántas veces más grande puede ser como mucho (0, sin límite)
EXPORTA(tx_decodificar) int tx_decodificar(const uint8_t *p, int n, int w, int escala) {
	opaco = 255;
	if (!Lee(p, n))
		return 0;
	while (escala > 0 && w > 0 && niveles[0].w > w * escala && !(niveles[0].w & 1) && !(niveles[0].h & 1)) {
		if (niveles.size() > 1)
			niveles.erase(niveles.begin());
		else
			Mitad(niveles[0]);
	}
	return (int)niveles.size();
}
// Lista para la tarjeta gráfica (v0.133.0): con todos sus niveles y en tx_formato. `lleno`, el alfa entero de la consola
// (255, o 128 en PlayStation 2); `lee`, lo que lee la tarjeta gráfica: 1, ETC2; 2, BC1 y BC3; 4, BC7
EXPORTA(tx_preparar) int tx_preparar(const uint8_t *p, int n, int w, int escala, int lleno, int lee) {
	opaco = lleno;
	const int tope = escala > 0 && w > 0 ? w * escala : MAX_LADO;
	FicheroDds f;
	niveles.clear();
	motivo.clear();
	if (n >= 16 && !memcmp(p, "DDS ", 4)) {
		if (!LeeDds(p, n, f))
			return 0;
		size_t k = 0;
		while (k + 1 < f.niveles.size() && f.niveles[k].w > tope && f.niveles[k + 1].w * 2 == f.niveles[k].w)
			k++;
		const auto &u = f.niveles[k];
		const auto &ultimo = f.niveles.back();
		const bool directo = (f.tipo == 1 || f.tipo == 3) ? (lee & 2) : f.tipo == 7 ? (lee & 4) : false;
		// Tal cual, si trae sus niveles y WebGL lo admite (medidas de cuatro en cuatro)
		if (directo && u.w <= tope && !(u.w & 3) && !(u.h & 3) && std::max(ultimo.w, ultimo.h) <= 16) {
			formato = f.tipo == 1 ? BC1 : f.tipo == 3 ? BC3 : BC7;
			for (; k < f.niveles.size() && niveles.size() < MAX_NIVELES + 2; k++) {
				const auto &x = f.niveles[k];
				niveles.push_back({x.w, x.h, std::vector<uint8_t>(p + x.desde, p + x.desde + x.cuanto)});
			}
			return (int)niveles.size();
		}
		niveles.push_back(PuntosDds(p, f, u));
	} else if (!Lee(p, n)) {
		return 0;
	}
	niveles.resize(1);
	while (niveles[0].w > tope && !(niveles[0].w & 1) && !(niveles[0].h & 1))
		Mitad(niveles[0]);
	while (niveles.back().w > 1 || niveles.back().h > 1)
		niveles.push_back(LaMitad(niveles.back()));
	formato = RGBA8;
	if (lee & 1) {
		// Sin transparencias ocupa la mitad: el alfa lo pone quien la dibuja
		bool conAlfa = false;
		const auto &d = niveles[0].d;
		for (size_t i = 3; i < d.size() && !conAlfa; i += 4)
			conAlfa = d[i] != opaco;
		formato = conAlfa ? ETC2_RGBA : ETC2_RGB;
		for (auto &v : niveles)
			v = Etc2(v, conAlfa);
	}
	return (int)niveles.size();
}
EXPORTA(tx_formato) int tx_formato() { return formato; }
EXPORTA(tx_bytes) int tx_bytes(int i) { return (int)niveles[i].d.size(); }
EXPORTA(tx_ancho) int tx_ancho(int i) { return niveles[i].w; }
EXPORTA(tx_alto) int tx_alto(int i) { return niveles[i].h; }
EXPORTA(tx_datos) const uint8_t *tx_datos(int i) { return niveles[i].d.data(); }
EXPORTA(tx_motivo) const char *tx_motivo() { return motivo.c_str(); }
