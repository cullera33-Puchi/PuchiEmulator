#pragma once

// PuchiEmulator (v0.218.0): vfpu_dot y vfpu_multi_dot con las instrucciones de WebAssembly. La de PPSSPP que se compilaba era la
// de SSE2, que aquí sale a unas cuatro veces más instrucciones; y una matriz por un vector eran cuatro llamadas. Dan lo mismo bit a bit que
// vfpu_dot_reference, que sigue haciendo los infinitos y los que no son números. Lo comprueba nucleos/psp/prueba_punto.cpp

#include <wasm_simd128.h>

namespace PuchiPunto {

// El exponente de cada producto (0, si uno de los dos es cero o subnormal; 0x7FF, si no es finito) y el producto de las dos mantisas
// con dos bits de más, con el último a uno si se ha perdido algo
inline void producto(v128_t x, v128_t y, v128_t &e, v128_t &p) {
	const v128_t bits = wasm_u32x4_const_splat(0x7F800000);
	const v128_t xe = wasm_v128_and(x, bits), ye = wasm_v128_and(y, bits);
	const v128_t vale = wasm_i32x4_ne(wasm_i32x4_min(xe, ye), wasm_i32x4_const_splat(0));
	const v128_t raro = wasm_i32x4_eq(wasm_i32x4_max(xe, ye), bits);
	e = wasm_v128_or(wasm_v128_and(wasm_u32x4_shr(wasm_i32x4_add(xe, ye), 23), vale), wasm_u32x4_shr(raro, 21));
	// 24 bits arriba del todo por 24 bits tres más arriba: lo que se queda es justo la palabra alta, y lo que se pierde, la baja
	const v128_t mx = wasm_v128_or(wasm_i32x4_shl(x, 8), wasm_u32x4_const_splat(0x80000000));
	const v128_t my = wasm_i32x4_shl(wasm_v128_or(wasm_v128_and(y, wasm_u32x4_const_splat(0x007FFFFF)), wasm_u32x4_const_splat(0x00800000)), 3);
	const v128_t a = wasm_u64x2_extmul_low_u32x4(mx, my), b = wasm_u64x2_extmul_high_u32x4(mx, my);
	const v128_t resto = wasm_u32x4_min(wasm_i32x4_shuffle(a, b, 0, 2, 4, 6), wasm_u32x4_const_splat(1));
	p = wasm_v128_and(wasm_v128_or(wasm_i32x4_shuffle(a, b, 1, 3, 5, 7), resto), vale);
}

// El producto, a la altura del mayor y con su signo. WebAssembly no mueve cada número lo suyo: se multiplica por una potencia de dos
// y se coge la palabra alta (p no llega a 2^27)
inline v128_t alinea(v128_t x, v128_t y, v128_t e, v128_t p, v128_t mayor) {
	const v128_t d = wasm_i32x4_min(wasm_i32x4_sub(mayor, e), wasm_i32x4_const_splat(28));
	const v128_t k = wasm_i32x4_trunc_sat_f32x4(wasm_i32x4_shl(wasm_i32x4_sub(wasm_i32x4_const_splat(127 + 28), d), 23));
	const v128_t q = wasm_i32x4_shl(p, 4);
	const v128_t v = wasm_i32x4_shuffle(wasm_u64x2_extmul_low_u32x4(q, k), wasm_u64x2_extmul_high_u32x4(q, k), 1, 3, 5, 7);
	const v128_t signo = wasm_i32x4_shr(wasm_v128_xor(x, y), 31);
	return wasm_i32x4_sub(wasm_v128_xor(v, signo), signo);
}

// La suma exacta, a número: se quitan los dos bits de más y se redondea a 24 al par más cercano, que es lo que hace pasarla a decimal
inline v128_t acaba(v128_t suma, v128_t mayor) {
	const v128_t m = wasm_u32x4_shr(wasm_i32x4_abs(suma), 2);
	const v128_t f = wasm_f32x4_convert_i32x4(m);
	const v128_t mas = wasm_i32x4_sub(mayor, wasm_i32x4_const_splat(277));
	const v128_t exp = wasm_i32x4_add(wasm_u32x4_shr(f, 23), mas);
	const v128_t cero = wasm_v128_or(wasm_i32x4_lt(exp, wasm_i32x4_const_splat(1)), wasm_i32x4_eq(m, wasm_i32x4_const_splat(0)));
	const v128_t r = wasm_v128_bitselect(wasm_u32x4_const_splat(0x7F800000), wasm_i32x4_add(f, wasm_i32x4_shl(mas, 23)), wasm_i32x4_gt(exp, wasm_i32x4_const_splat(254)));
	return wasm_v128_or(wasm_v128_andnot(r, cero), wasm_v128_and(suma, wasm_u32x4_const_splat(0x80000000)));
}

inline bool finitos(v128_t mayor) {
	return !wasm_v128_any_true(wasm_i32x4_ge(mayor, wasm_i32x4_const_splat(0x7FF)));
}

inline bool punto(const float *a, const float *b, float &r) {
	const v128_t x = wasm_v128_load(a), y = wasm_v128_load(b);
	v128_t e, p;
	producto(x, y, e, p);
	v128_t mayor = wasm_i32x4_max(e, wasm_i32x4_shuffle(e, e, 2, 3, 0, 1));
	mayor = wasm_i32x4_max(mayor, wasm_i32x4_shuffle(mayor, mayor, 1, 0, 3, 2));
	if (wasm_i32x4_extract_lane(mayor, 0) >= 0x7FF)
		return false;
	v128_t v = alinea(x, y, e, p, mayor);
	v = wasm_i32x4_add(v, wasm_i32x4_shuffle(v, v, 2, 3, 0, 1));
	v = wasm_i32x4_add(v, wasm_i32x4_shuffle(v, v, 1, 0, 3, 2));
	r = wasm_f32x4_extract_lane(acaba(v, mayor), 0);
	return true;
}

// Los cuatro resultados a la vez, sumando de término en término
template <int N> inline bool varios(float *out, const float *bloque, const float *v, bool transpuesta) {
	v128_t f[4];
	for (int i = 0; i < 4; i++)
		f[i] = wasm_v128_load(bloque + 4 * i);
	if (transpuesta) {
		const v128_t a = wasm_i32x4_shuffle(f[0], f[1], 0, 4, 1, 5), b = wasm_i32x4_shuffle(f[2], f[3], 0, 4, 1, 5);
		const v128_t c = wasm_i32x4_shuffle(f[0], f[1], 2, 6, 3, 7), d = wasm_i32x4_shuffle(f[2], f[3], 2, 6, 3, 7);
		f[0] = wasm_i64x2_shuffle(a, b, 0, 2);
		f[1] = wasm_i64x2_shuffle(a, b, 1, 3);
		f[2] = wasm_i64x2_shuffle(c, d, 0, 2);
		f[3] = wasm_i64x2_shuffle(c, d, 1, 3);
	}
	v128_t y[4], e[4], p[4], mayor = wasm_i32x4_const_splat(0);
	for (int i = 0; i < N; i++) {
		y[i] = wasm_v128_load32_splat(v + i);
		producto(f[i], y[i], e[i], p[i]);
		mayor = wasm_i32x4_max(mayor, e[i]);
	}
	if (!finitos(mayor))
		return false;
	v128_t suma = wasm_i32x4_const_splat(0);
	for (int i = 0; i < N; i++)
		suma = wasm_i32x4_add(suma, alinea(f[i], y[i], e[i], p[i], mayor));
	wasm_v128_store(out, acaba(suma, mayor)); // out puede ser uno de los de entrada, que ya están leídos
	return true;
}

inline bool varios(float *out, const float *bloque, const float *v, int n, bool transpuesta) {
	switch (n) {
	case 2: return varios<2>(out, bloque, v, transpuesta);
	case 3: return varios<3>(out, bloque, v, transpuesta);
	case 4: return varios<4>(out, bloque, v, transpuesta);
	}
	return false;
}

}
