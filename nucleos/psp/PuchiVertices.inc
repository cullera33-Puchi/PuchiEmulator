// PuchiEmulator (v0.218.0): los vértices, por columnas. Sin el traductor de PPSSPP, que no hay para WebAssembly, cada vértice pasaba por
// hasta cinco funciones llamadas por puntero. Aquí cada paso recorre todos los vértices con su propio bucle, y los del esqueleto, que
// dependen unos de otros, van juntos. Dan lo mismo bit a bit que los pasos de siempre, que hacen lo que no esté en la tabla.
// Se incluye al final de VertexDecoderCommon.cpp. Lo comprueba nucleos/psp/prueba_vertices.cpp, con todos los formatos
//
// Ningún lote puede escribir fuera de lo suyo: el paso de una posición de decimales guarda cuatro números y el cuarto cae en el
// vértice siguiente, que de uno en uno se pisaba después y por columnas no

#ifdef __wasm_simd128__
#include <wasm_simd128.h>

bool g_puchiLotes = true;

namespace {

typedef VertexDecoder::Lote Lote;

inline void guarda3(void *d, v128_t v) {
	wasm_v128_store64_lane(d, v, 0);
	wasm_v128_store32_lane((u8 *)d + 8, v, 2);
}

// Tres números de la memoria de la consola, como los pasos: los enteros, entre -1 y 1
template <int TIPO> inline v128_t lee3(const u8 *p) {
	if constexpr (TIPO == 1)
		return wasm_f32x4_mul(wasm_f32x4_convert_i32x4(wasm_i32x4_extend_low_i16x8(wasm_i16x8_extend_low_i8x16(wasm_v128_load32_zero(p)))), wasm_f32x4_const_splat(1.0f / 128.0f));
	else if constexpr (TIPO == 2)
		return wasm_f32x4_mul(wasm_f32x4_convert_i32x4(wasm_i32x4_load16x4(p)), wasm_f32x4_const_splat(1.0f / 32768.0f));
	else
		return wasm_v128_load(p);
}

// Lo que no gana nada escrito a mano: la función de siempre, metida en su bucle
template <StepFunction PASO> void paso(const VertexDecoder *dec, const u8 *p, u8 *d, int n) {
	const int de = dec->size, a = dec->decFmt.stride;
	for (; n; n--, p += de, d += a)
		PASO(dec, p, d);
}

void nada(const VertexDecoder *, const u8 *, u8 *, int) {}

// TIPO: 1, bytes; 2, de 16 bits; 3, decimales; 4, de 16 bits con el doble de alcance
template <int TIPO> void textura(const VertexDecoder *dec, const u8 *p, u8 *d, int n) {
	const int de = dec->size, a = dec->decFmt.stride;
	const UVScale &uv = *dec->prescaleUV_;
	const v128_t escala = wasm_f32x4_make(uv.uScale, uv.vScale, 0, 0), mas = wasm_f32x4_make(uv.uOff, uv.vOff, 0, 0);
	const v128_t k = wasm_f32x4_splat(TIPO == 1 ? 1.f / 128.f : TIPO == 2 ? 1.f / 32768.f : 1.f / 16384.f);
	p += dec->tcoff;
	d += dec->decFmt.uvoff;
	for (; n; n--, p += de, d += a) {
		v128_t v;
		if constexpr (TIPO == 3)
			v = wasm_v128_load64_zero(p);
		else {
			if constexpr (TIPO == 1)
				v = wasm_u32x4_extend_low_u16x8(wasm_u16x8_extend_low_u8x16(wasm_i32x4_make(*(const u16 *)p, 0, 0, 0)));
			else
				v = wasm_u32x4_extend_low_u16x8(wasm_v128_load32_zero(p));
			v = wasm_f32x4_mul(wasm_f32x4_convert_i32x4(v), k);
		}
		wasm_v128_store64_lane(d, wasm_f32x4_add(wasm_f32x4_mul(v, escala), mas), 0);
	}
}

// TIPO: 0, 565; 1, 5551; 2, 4444; 3, 8888
template <int TIPO> void color(const VertexDecoder *dec, const u8 *p, u8 *d, int n) {
	const int de = dec->size, a = dec->decFmt.stride;
	u32 todos = 0xFFFFFFFF;
	p += dec->coloff;
	d += dec->decFmt.c0off;
	for (; n; n--, p += de, d += a) {
		u32 c;
		if constexpr (TIPO == 3)
			memcpy(&c, p, 4);
		else if constexpr (TIPO == 2)
			c = RGBA4444ToRGBA8888(*(const u16 *)p);
		else if constexpr (TIPO == 1)
			c = RGBA5551ToRGBA8888(*(const u16 *)p);
		else
			c = RGB565ToRGBA8888(*(const u16 *)p);
		todos &= c;
		memcpy(d, &c, 4);
	}
	if (TIPO != 0 && todos < 0xFF000000)
		gstate_c.vertexFullAlpha = false;
}

// La normal tal cual: de bytes o de 16 bits, con el cuarto a cero
void normal8(const VertexDecoder *dec, const u8 *p, u8 *d, int n) {
	const int de = dec->size, a = dec->decFmt.stride;
	p += dec->nrmoff;
	d += dec->decFmt.nrmoff;
	for (; n; n--, p += de, d += a)
		*(u32 *)d = (p[0] | p[1] << 8) | (u32)p[2] << 16;
}

void normal16(const VertexDecoder *dec, const u8 *p, u8 *d, int n) {
	const int de = dec->size, a = dec->decFmt.stride;
	p += dec->nrmoff;
	d += dec->decFmt.nrmoff;
	for (; n; n--, p += de, d += a) {
		const u32 xy = *(const u32 *)p, z = *(const u16 *)(p + 4);
		((u32 *)d)[0] = xy;
		((u32 *)d)[1] = z;
	}
}

template <int TIPO> void normalDecimal(const VertexDecoder *dec, const u8 *p, u8 *d, int n) {
	const int de = dec->size, a = dec->decFmt.stride;
	p += dec->nrmoff;
	d += dec->decFmt.nrmoff;
	for (; n; n--, p += de, d += a)
		guarda3(d, lee3<TIPO>(p));
}

template <int TIPO> void posicion(const VertexDecoder *dec, const u8 *p, u8 *d, int n) {
	const int de = dec->size, a = dec->decFmt.stride;
	p += dec->posoff;
	d += dec->decFmt.posoff;
	for (; n; n--, p += de, d += a) {
		if constexpr (TIPO == 3)
			Vec4F32::Load((const float *)p).CleanNaNInfs().Store3((float *)d);
		else
			guarda3(d, lee3<TIPO>(p));
	}
}

// Los pesos, la normal y la posición de un vértice con esqueleto. Si los pesos son los del vértice de antes, la matriz también
template <int PESOS, int NORMAL, int POSICION> void esqueleto(const VertexDecoder *dec, const u8 *p, u8 *d, int n) {
	const int de = dec->size, a = dec->decFmt.stride, cuantos = dec->nweights;
	const int noff = dec->nrmoff, poff = dec->posoff, dn = dec->decFmt.nrmoff, dp = dec->decFmt.posoff;
	constexpr int ancho = PESOS == 1 ? 1 : PESOS == 2 ? 2 : 4;
	const int bytes = cuantos * ancho;
	v128_t c0, c1, c2, c3;
	const u8 *antes = nullptr;
	for (; n; n--, p += de, d += a) {
		bool igual = antes != nullptr;
		if (igual) {
			int i = 0;
			for (; igual && i + 4 <= bytes; i += 4)
				igual = *(const u32 *)(p + i) == *(const u32 *)(antes + i);
			for (; igual && i < bytes; i++)
				igual = p[i] == antes[i];
		}
		if (!igual) {
			antes = p;
			v128_t s0 = wasm_f32x4_const_splat(0), s1 = s0, s2 = s0;
			for (int j = 0; j < cuantos; j++) {
				float w;
				if constexpr (PESOS == 1)
					w = p[j] * (1.0f / 128.0f);
				else if constexpr (PESOS == 2)
					w = ((const u16 *)p)[j] * (1.0f / 32768.0f);
				else
					w = ((const float *)p)[j];
				if (w != 0.0f) {
					const float *hueso = &gstate.boneMatrix[j * 12];
					const v128_t k = wasm_f32x4_splat(w);
					s0 = wasm_f32x4_add(s0, wasm_f32x4_mul(wasm_v128_load(hueso), k));
					s1 = wasm_f32x4_add(s1, wasm_f32x4_mul(wasm_v128_load(hueso + 4), k));
					s2 = wasm_f32x4_add(s2, wasm_f32x4_mul(wasm_v128_load(hueso + 8), k));
				}
			}
			c0 = s0;
			c1 = wasm_i32x4_shuffle(s0, s1, 3, 4, 5, 6);
			c2 = wasm_i32x4_shuffle(s1, s2, 2, 3, 4, 5);
			c3 = wasm_i32x4_shuffle(s2, s2, 1, 2, 3, 3);
		}
		if constexpr (NORMAL != 0) {
			const v128_t v = lee3<NORMAL>(p + noff);
			guarda3(d + dn, wasm_f32x4_add(wasm_f32x4_add(wasm_f32x4_mul(c0, wasm_i32x4_shuffle(v, v, 0, 0, 0, 0)), wasm_f32x4_mul(c1, wasm_i32x4_shuffle(v, v, 1, 1, 1, 1))),
				wasm_f32x4_mul(c2, wasm_i32x4_shuffle(v, v, 2, 2, 2, 2))));
		}
		const v128_t v = lee3<POSICION>(p + poff);
		guarda3(d + dp, wasm_f32x4_add(wasm_f32x4_add(wasm_f32x4_mul(c0, wasm_i32x4_shuffle(v, v, 0, 0, 0, 0)), wasm_f32x4_mul(c1, wasm_i32x4_shuffle(v, v, 1, 1, 1, 1))),
			wasm_f32x4_add(wasm_f32x4_mul(c2, wasm_i32x4_shuffle(v, v, 2, 2, 2, 2)), c3)));
	}
}

#define ESQ(w) { { esqueleto<w, 0, 1>, esqueleto<w, 0, 2>, esqueleto<w, 0, 3> }, { esqueleto<w, 1, 1>, esqueleto<w, 1, 2>, esqueleto<w, 1, 3> }, \
	{ esqueleto<w, 2, 1>, esqueleto<w, 2, 2>, esqueleto<w, 2, 3> }, { esqueleto<w, 3, 1>, esqueleto<w, 3, 2>, esqueleto<w, 3, 3> } }
const Lote ESQUELETOS[3][4][3] = { ESQ(1), ESQ(2), ESQ(3) };
#undef ESQ

#define PASO(x) { &VertexDecoder::x, paso<&VertexDecoder::x> }
const struct { StepFunction de; Lote a; } LOTES[] = {
	{ &VertexDecoder::Step_TcU8Prescale, textura<1> },
	{ &VertexDecoder::Step_TcU16Prescale, textura<2> },
	{ &VertexDecoder::Step_TcFloatPrescale, textura<3> },
	{ &VertexDecoder::Step_TcU16DoublePrescale, textura<4> },
	PASO(Step_TcU8ToFloat), PASO(Step_TcU16ToFloat), PASO(Step_TcU16DoubleToFloat), PASO(Step_TcFloat),
	PASO(Step_TcU16ThroughToFloat), PASO(Step_TcU16ThroughDoubleToFloat), PASO(Step_TcFloatThrough),
	{ &VertexDecoder::Step_ColorInvalid, nada },
	{ &VertexDecoder::Step_Color565, color<0> },
	{ &VertexDecoder::Step_Color5551, color<1> },
	{ &VertexDecoder::Step_Color4444, color<2> },
	{ &VertexDecoder::Step_Color8888, color<3> },
	{ &VertexDecoder::Step_NormalS8, normal8 },
	{ &VertexDecoder::Step_NormalS16, normal16 },
	{ &VertexDecoder::Step_NormalFloat, normalDecimal<3> },
	{ &VertexDecoder::Step_NormalS8ToFloat, normalDecimal<1> },
	{ &VertexDecoder::Step_PosS8, posicion<1> },
	{ &VertexDecoder::Step_PosS16, posicion<2> },
	{ &VertexDecoder::Step_PosFloat, posicion<3> },
	PASO(Step_PosS8Through), PASO(Step_PosS16Through), PASO(Step_PosFloatThrough), PASO(Step_PosInvalid),
};
#undef PASO

}

// Un lote por paso; los del esqueleto, uno para los tres. Si alguno no tiene lote (las mezclas de formas), ninguno
void VertexDecoder::PuchiPreparar() {
	numLotes_ = 0;
	int n = 0;
	const bool conEsqueleto = numSteps_ > 0 && weighttype != 0 && skinInDecode;
	// En el modo directo la normal pasa por el esqueleto y la posición no: no merece un lote
	if (conEsqueleto && (morphcount != 1 || pos == 0 || throughmode))
		return;
	for (int i = conEsqueleto ? 1 : 0; i < numSteps_; i++) {
		if (conEsqueleto && ((nrm != 0 && i == numSteps_ - 2) || i == numSteps_ - 1))
			continue;
		const auto *l = std::find_if(std::begin(LOTES), std::end(LOTES), [&](const auto &x) { return x.de == steps_[i]; });
		if (l == std::end(LOTES))
			return;
		lotes_[n++] = l->a;
	}
	if (conEsqueleto)
		lotes_[n++] = ESQUELETOS[weighttype - 1][nrm][pos - 1];
	numLotes_ = n;
}
#endif
