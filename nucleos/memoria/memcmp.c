// memcmp con vectores (v0.215.0): la de Emscripten compara de cuatro en cuatro bytes si van alineados y, si no, de uno en uno. En
// Play! se llevaba hasta un 13 % de las instrucciones del dibujo. Se enlaza con el núcleo y gana a la de la biblioteca. No lee nunca fuera de los n bytes.
#include <stddef.h>
#include <stdint.h>
#include <wasm_simd128.h>

static inline uint64_t ocho(const unsigned char* p)
{
	uint64_t v;
	__builtin_memcpy(&v, p, 8);
	return v;
}

int memcmp(const void* izq, const void* der, size_t n)
{
	const unsigned char *a = izq, *b = der;
	while(n >= 16)
	{
		if(wasm_v128_any_true(wasm_v128_xor(wasm_v128_load(a), wasm_v128_load(b)))) break;
		a += 16;
		b += 16;
		n -= 16;
	}
	if((n >= 8) && (ocho(a) == ocho(b)))
	{
		a += 8;
		b += 8;
		n -= 8;
	}
	if(n >= 8)
	{
		uint64_t x = __builtin_bswap64(ocho(a)), y = __builtin_bswap64(ocho(b));
		if(x != y) return x < y ? -1 : 1;
		a += 8;
		b += 8;
		n -= 8;
	}
	for(; n && (*a == *b); n--, a++, b++) {}
	return n ? *a - *b : 0;
}
