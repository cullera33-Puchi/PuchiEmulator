// Compara bit a bit vfpu_dot y vfpu_multi_dot de PuchiPunto.h con la de referencia de PPSSPP, con números al azar y con los raros.
// Desde la carpeta de PPSSPP ya preparada por compilar_psp.sh:
//   em++ -O2 -msimd128 -msse4.1 -I. -Iext -sERROR_ON_UNDEFINED_SYMBOLS=0 ../ruta/prueba_punto.cpp -o punto.cjs && node punto.cjs
#include "Core/MIPS/MIPSVFPUUtils.cpp"
#include <chrono>
#include <cstdio>

static uint64_t semilla = 88172645463325252ull;
static uint32_t azar() {
	semilla ^= semilla << 13;
	semilla ^= semilla >> 7;
	semilla ^= semilla << 17;
	return (uint32_t)(semilla >> 16);
}
static const uint32_t RAROS[] = {0, 0x80000000, 1, 0x807FFFFF, 0x00800000, 0x80800001, 0x7F7FFFFF, 0xFF7FFFFF, 0x7F800000, 0xFF800000,
	0x7F800001, 0xFFC00000, 0x3F800000, 0xBF800000, 0x3F7FFFFF, 0x3F800001, 0x4B000001, 0x1FFFFFFF, 0x20000000, 0x5F800000};
static uint32_t numero(int modo) {
	const uint32_t r = azar();
	switch (modo) {
	case 0: return r;                                                     // cualquiera
	case 1: return (r & 0x807FFFFF) | (azar() % 24 + 116) << 23;         // de la escala de un juego
	case 2: return (r & 0x80000000) | (azar() % 4 + 125) << 23 | (azar() & 7) << 20 | (azar() % 3 - 1 & 0xF); // se anulan o casi
	case 3: return (r & 0x807FFFFF) | (azar() % 12 + 58) << 23;          // alrededor del menor
	case 4: return (r & 0x807FFFFF) | (azar() % 8 + 187) << 23;          // alrededor del mayor
	default: return azar() % 3 ? (r & 0x807FFFFF) | (azar() % 30 + 110) << 23 : RAROS[r % (sizeof(RAROS) / 4)];
	}
}
static uint32_t bitsDe(float f) {
	uint32_t u;
	memcpy(&u, &f, 4);
	return u;
}

int main() {
	long malas = 0, n = 0;
	for (int i = 0; i < 24000000; i++) {
		const int modo = i % 6;
		uint32_t a[16], b[4];
		for (auto &x : a)
			x = numero(modo);
		for (auto &x : b)
			x = numero(modo);
		if (i % 5 == 0) { // el mismo término con el signo cambiado, para que la suma se anule
			a[1] = a[0] ^ 0x80000000;
			b[1] = b[0];
		}
		const float *fa = (const float *)a, *fb = (const float *)b;
		const uint32_t q = bitsDe(vfpu_dot_reference(fa, fb)), r = bitsDe(vfpu_dot(fa, fb));
		n++;
		if (q != r && malas++ < 8)
			printf("punto %08X %08X %08X %08X por %08X %08X %08X %08X: %08X y es %08X\n", a[0], a[1], a[2], a[3], b[0], b[1], b[2], b[3], r, q);
		if (i % 4)
			continue;
		const int terminos = azar() % 4 + 1;
		const bool tr = azar() & 1;
		float s[16];
		memcpy(s, a, sizeof(s));
		float *out = azar() & 1 ? s : s + 4; // encima de lo que lee
		vfpu_multi_dot(out, s, fb, terminos, tr);
		for (int k = 0; k < 4; k++) {
			float u[4]{}, w[4]{};
			for (int j = 0; j < terminos; j++) {
				u[j] = tr ? fa[4 * k + j] : fa[4 * j + k];
				w[j] = fb[j];
			}
			const uint32_t z = bitsDe(vfpu_dot_reference(u, w));
			n++;
			if (z != bitsDe(out[k]) && malas++ < 8)
				printf("varios, %d términos, traspuesta %d, el %d: %08X y es %08X\n", terminos, tr, k, bitsDe(out[k]), z);
		}
	}
	printf("casos %ld, malas %ld\n", n, malas);
	float m[16], v[4], r[4], acum = 0;
	uint32_t um[16], uv[4];
	for (auto &x : um)
		x = numero(1);
	for (auto &x : uv)
		x = numero(1);
	memcpy(m, um, sizeof(m));
	memcpy(v, uv, sizeof(v));
	const auto mide = [&](const char *que, auto f) {
		const auto t0 = std::chrono::steady_clock::now();
		for (int i = 0; i < 20000000; i++) {
			v[i & 3] = (float)(i & 1023) * 0.37f + 1.0f;
			acum += f();
		}
		printf("%s: %.2f ns\n", que, std::chrono::duration<double, std::nano>(std::chrono::steady_clock::now() - t0).count() / 2e7);
	};
	mide("punto", [&] { return vfpu_dot(m, v); });
#if PPSSPP_ARCH(SSE2)
	mide("punto, la de antes", [&] { return vfpu_dot_sse2(m, v); });
#endif
	mide("matriz por vector", [&] { vfpu_multi_dot(r, m, v, 4, false); return r[0] + r[3]; });
	printf("%g\n", acum);
	return malas != 0;
}
