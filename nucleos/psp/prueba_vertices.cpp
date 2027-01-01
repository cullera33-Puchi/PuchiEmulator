// Compara PuchiVertices.inc con los pasos de PPSSPP: todos los formatos de vértice, con datos al azar y de una a sesenta y tantas filas.
// Desde la carpeta de PPSSPP ya preparada por compilar_psp.sh:
//   em++ -O2 -std=c++20 -w -msimd128 -msse4.1 -I. -Iext -Iext/fmt/include -sERROR_ON_UNDEFINED_SYMBOLS=0 -sALLOW_MEMORY_GROWTH=1 \
//     ruta/prueba_vertices.cpp -o vertices.cjs && node vertices.cjs
#include "GPU/Common/VertexDecoderCommon.cpp"
#include "Common/Log/LogManager.h"
#include <chrono>
#include <cstdio>
#include <vector>

alignas(16) GEState gstate;
static bool conRegistro = false;
bool *g_bLogEnabledSetting = &conRegistro;
LogChannel g_log[(size_t)Log::NUMBER_OF_LOGS];
StringWriter &StringWriter::F(const char *, ...) { return *this; }
void GenericLog(Log, LogLevel, const char *, int, const char *, ...) {}
GPUStateCache gstate_c;
bool g_DoubleTextureCoordinates = false;

static uint64_t semilla = 88172645463325252ull;
static uint32_t azar() {
	semilla ^= semilla << 13;
	semilla ^= semilla >> 7;
	semilla ^= semilla << 17;
	return (uint32_t)(semilla >> 16);
}
static float decimal() {
	const uint32_t r = azar();
	if (r % 97 == 0)
		return std::numeric_limits<float>::infinity();
	if (r % 101 == 0)
		return std::numeric_limits<float>::quiet_NaN();
	return ((int)(azar() % 20001) - 10000) * 0.0137f;
}
static bool distinto(const u8 *a, const u8 *b, int n) { // dos que no son números valen como iguales
	for (int i = 0; i < n; i += 4) {
		uint32_t x, y;
		memcpy(&x, a + i, 4);
		memcpy(&y, b + i, 4);
		if (x != y && !((x & 0x7FFFFFFF) > 0x7F800000 && (y & 0x7FFFFFFF) > 0x7F800000))
			return true;
	}
	return false;
}

int main() {
	long casos = 0, malas = 0, conLote = 0;
	std::vector<u8> mem(64 * 1024), r1(64 * 128 + 64), r2(64 * 128 + 64);
	double t[2] = {};
	for (int vuelta = 0; vuelta < 2; vuelta++) {
		g_DoubleTextureCoordinates = vuelta;
		for (uint32_t f = 0; f < 1 << 9; f++)
			for (int pesos = 0; pesos < 4; pesos++)
				for (int k = 0; k < (pesos ? 8 : 1); k++)
					for (int modo = 0; modo < 8; modo++) {
						const uint32_t fmt = f | pesos << 9 | k << 14 | (modo & 1 ? GE_VTYPE_THROUGH : 0) | (modo & 2 ? 1 << 18 : 0) | (modo & 4 ? 1 << 24 : 0);
						VertexDecoderOptions o{};
						o.expand8BitNormalsToFloat = azar() & 1;
						VertexDecoder d;
						d.SetVertexType(fmt, o, nullptr);
						d.jitted_ = nullptr; // los que tienen su propia función también, por los pasos
						if (d.decFmt.stride == 0)
							continue;
						for (int veces = 0; veces < 3; veces++) {
							const int n = veces ? azar() % 60 + 1 : 1;
							for (size_t i = 0; i + 4 <= mem.size() && i < (size_t)(n + 1) * d.size + 16; i += 4)
								*(uint32_t *)&mem[i] = azar();
							// Los decimales, con sentido; y pesos repetidos, que es lo que se ahorra
							for (int v = 0; v < n * d.morphcount; v++) {
								u8 *p = &mem[v * d.onesize_];
								if (d.tc == 3) for (int j = 0; j < 2; j++) ((float *)(p + d.tcoff))[j] = decimal();
								if (d.nrm == 3) for (int j = 0; j < 3; j++) ((float *)(p + d.nrmoff))[j] = decimal();
								if (d.pos == 3) for (int j = 0; j < 3; j++) ((float *)(p + d.posoff))[j] = decimal();
								if (d.weighttype == 3) for (int j = 0; j < d.nweights; j++) ((float *)p)[j] = azar() % 3 ? (azar() % 256) / 128.0f : 0.0f;
								if (d.weighttype && v && azar() % 2) memcpy(p, p - d.onesize_, d.nweights * (d.weighttype == 3 ? 4 : d.weighttype));
								if (d.col > 3 && azar() % 8) p[d.coloff + (d.col == 7 ? 3 : 1)] |= 0xFF;
							}
							for (auto &x : gstate.boneMatrix) x = ((int)(azar() % 2001) - 1000) * 0.0031f;
							for (auto &x : gstate_c.morphWeights) x = (azar() % 100) * 0.01f;
							const UVScale uv{decimal(), decimal(), decimal(), decimal()};
							KnownVertexBounds lim[2];
							bool alfa[2];
							for (int i = 0; i < 2; i++) {
								g_puchiLotes = i;
								auto &r = i ? r2 : r1;
								memset(r.data(), 0xA5, r.size());
								gstate_c.vertexFullAlpha = true;
								gstate_c.vertBounds = KnownVertexBounds{65535, 65535, 0, 0};
								d.DecodeVerts(r.data(), mem.data(), &uv, n);
								lim[i] = gstate_c.vertBounds;
								alfa[i] = gstate_c.vertexFullAlpha;
							}
							if (d.col && d.col < 4) // un color que no existe: no lo escribe nadie, y quedaba lo que cayera del vértice de antes
								for (int i = 0; i < n; i++) memset(&r1[i * d.decFmt.stride + d.decFmt.c0off], 0, 4), memset(&r2[i * d.decFmt.stride + d.decFmt.c0off], 0, 4);
							casos++;
							conLote += d.numLotes_ != 0;
							// Detrás del último: los lotes, nada; los pasos, el cuarto número de una posición
							bool fuera = false;
							for (int i = 0; i < 16; i++) fuera |= r2[n * d.decFmt.stride + i] != 0xA5 && d.numLotes_;
							if (distinto(r1.data(), r2.data(), n * d.decFmt.stride) || memcmp(lim, lim + 1, sizeof(lim[0])) || alfa[0] != alfa[1] || fuera)
								if (malas++ < 10) printf("mal %08X, %d filas, paso %d, alfa %d %d, fuera %d\n", fmt, n, d.decFmt.stride, alfa[0], alfa[1], fuera), [&] {
									for (int i = 0; i < n * d.decFmt.stride; i += 4)
										if (distinto(&r1[i], &r2[i], 4))
											return (void)printf("  en el %d: %08X %g, y es %08X %g\n", i, *(u32 *)&r2[i], *(float *)&r2[i], *(u32 *)&r1[i], *(float *)&r1[i]);
								}();
						}
					}
	}
	printf("casos %ld, con lotes %ld, malas %ld\n", casos, conLote, malas);
	g_DoubleTextureCoordinates = false;
	const struct { const char *que; uint32_t fmt; } M[] = {
		{"textura de bytes, normal de bytes, posición de 16, un peso de bytes", 1 | 1 << 5 | 2 << 7 | 1 << 9},
		{"textura de 16, color 4444, normal de bytes, posición de 16", 2 | 6 << 2 | 1 << 5 | 2 << 7},
		{"textura, color 8888 y posición decimales", 3 | 7 << 2 | 3 << 7}};
	for (const auto &m : M) {
		VertexDecoder d;
		d.SetVertexType(m.fmt, VertexDecoderOptions{}, nullptr);
		d.jitted_ = nullptr;
		const UVScale uv{1.5f, 1.2f, 0.1f, 0.2f};
		for (int i = 0; i < 2; i++) {
			g_puchiLotes = i;
			const auto t0 = std::chrono::steady_clock::now();
			for (int k = 0; k < 40000; k++) d.DecodeVerts(r1.data(), mem.data(), &uv, 48);
			t[i] = std::chrono::duration<double, std::nano>(std::chrono::steady_clock::now() - t0).count() / 40000 / 48;
		}
		printf("%s: %.1f ns por vértice, antes %.1f\n", m.que, t[1], t[0]);
	}
	return malas != 0;
}
